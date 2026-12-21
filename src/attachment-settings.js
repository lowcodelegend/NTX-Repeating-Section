// SPDX-License-Identifier: GPL-3.0-only
// Ask the Designer for metadata in the signed-in user's session.
async function attachmentMetadata(endpoint,data,root){
  let raw;
  try{raw=await jQuery.ajax({url:endpoint+"/AJAXCall.ashx",type:"POST",data,dataType:"text",timeout:15000})}
  catch{throw Error("K2 Designer could not load SmartObject metadata. Try again.")}
  const xml=new DOMParser().parseFromString(raw,"application/xml");
  if(xml.documentElement.tagName!==root)throw Error("K2 did not return the expected SmartObject metadata.");
  return xml;
}
function attachmentPicker(storage,{node,action,input,main,view}){
  const panel=node(main,"div",null,"stack");
  const selected=node(panel,"p",storage.smartObject?.label||"Select the list's Attachments SmartObject.");
  const search=input(panel,"Find SmartObjects",view.SelectedSmartObjectName||"Attachments",()=>{});
  const result=node(panel,"div"),status=node(panel,"small");
  status.setAttribute("role","status");
  let ticket=0;
  const find=async()=>{
    const request=++ticket;
    result.replaceChildren();
    const criteria=search.value.trim();
    if(!criteria){status.textContent="Enter part of the list name.";return}
    status.textContent="Searching…";
    try{
      const xml=await attachmentMetadata("AppStudio",{action:"search",criteria,scope:"smartobject",match:"contains",systemobjects:false},"results");
      if(request!==ticket)return;
      const options=Array.from(xml.querySelectorAll("item")).filter(i=>i.querySelector("datatype")?.textContent==="smartobject")
        .map(i=>[i.querySelector("guid").textContent,i.querySelector("name").textContent])
        .sort((a,b)=>Number(/attachment/i.test(b[1]))-Number(/attachment/i.test(a[1])));
      status.textContent=options.length?"":"No matches. Search for Attachments or the list name.";
      if(!options.length)return;
      const pick=input(result,"Attachments SmartObject","",async id=>{
        const check=++ticket;
        delete storage.smartObject;selected.textContent="";
        if(!id){status.textContent="Choose an Attachments SmartObject.";return}
        status.textContent="Checking attachment methods…";
        try{
          const meta=await attachmentMetadata("Views",{tofire:"getSmartObjectPropertiesAndMethods",soguid:id,islisting:false},"SOData");
          if(check!==ticket)return;
          const definition=new DOMParser().parseFromString(meta.querySelector("soxml")?.textContent||"","application/xml");
          const root=definition.querySelector("smartobjectroot");
          if(root?.getAttribute("guid")?.toLowerCase()!==id.toLowerCase())throw Error("Check the selected SmartObject.");
          const provider=attachmentProviders.get(storage.provider);
          provider.verify(root);
          const label=root.querySelector("metadata > display > displayname").textContent;
          storage.smartObject={id,name:root.getAttribute("name"),label};
          selected.textContent=label;
          status.textContent=provider.actions.map(a=>a.caption).join(" · ");
        }catch(e){if(check===ticket)status.textContent=e.message}
      },{list:[["","Select a SmartObject"],...options]});
      pick.focus();
    }catch(e){if(request===ticket)status.textContent=e.message}
  };
  action(panel,"Search",find,"secondary");
  search.addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();find()}});
}

// The two events declare dependencies for K2 to resolve on save. They are
// never raised by the repeater. Runtime calls the resolved actions directly.
function applyAttachmentBindings(view,wrapper,controls,fields,apply){
  const doc=view.viewDefinitionXML,owner=doc.querySelector("Views > View"),events=owner?.querySelector(":scope > Events")||doc.createElement("Events");
  const marker=wrapper.id,read=id=>view.ViewDesigner._getControlPropertyValue(id,"ControlName");
  const field=controls.find(c=>fields[c.name]?.storage?.provider);
  const cfg=field&&fields[field.name].storage;
  const ops=Array.from(attachmentProviders.values()).flatMap(p=>p.actions);
  const old=Array.from(events?.children||[]).filter(e=>e.getAttribute("SourceID")===marker&&ops.some(op=>op.event===e.querySelector("Name")?.textContent));
  if(!field&&!old.length)return apply();
  if(!owner||!read(marker))throw Error("Save and reopen the View before configuring attachments.");
  const prefix="NTX attachment binding · ";
  if(old.some(e=>!e.querySelector('Properties > Property > Name')||
      !Array.from(e.querySelectorAll(":scope > Properties > Property")).some(p=>p.querySelector("Name")?.textContent==="RuleFriendlyName"&&p.querySelector("Value")?.textContent.startsWith(prefix))||
      e.querySelectorAll("Handler").length!==1||e.querySelectorAll("Action").length!==1||e.querySelector("Condition,Result")||
      e.getAttribute("IsEnabled")==="false"||e.querySelector("Action")?.getAttribute("Type")!=="Execute"))
    throw Error("Check the existing attachment binding rules before changing the provider.");
  const created=[];
  const make=(parent,tag,attributes={},text)=>{
    const el=doc.createElement(tag);
    for(const [key,value] of Object.entries(attributes))el.setAttribute(key,value);
    if(text!==undefined)el.textContent=text;
    parent.appendChild(el);return el;
  };
  const props=(parent,entries)=>{
    const properties=make(parent,"Properties");
    for(const [key,value,label,name] of entries){
      const p=make(properties,"Property");
      make(p,"Name",{},key);
      if(label){make(p,"DisplayValue",{},label);make(p,"NameValue",{},name||label)}
      make(p,"Value",{},value);
    }
  };
  if(cfg){
    const viewName=owner.querySelector(":scope > Name").textContent;
    const peers=Array.from(view.element[0].querySelectorAll(".controlwrapper"));
    const control=name=>{
      const found=peers.filter(el=>read(el.id)===name);
      if(found.length!==1)throw Error("Check the control name "+name+".");
      return {SourceType:"Control",SourceID:found[0].id,SourceName:name,SourceDisplayName:name};
    };
    const so=cfg.smartObject;
    for(const op of attachmentProviders.get(cfg.provider).actions){
      const prior=old.find(e=>e.querySelector("Name").textContent===op.event);
      const ids=tag=>{
        const previous=tag?prior?.querySelector(tag):prior;
        const ID=previous?.getAttribute("ID")||crypto.randomUUID();
        return {ID,DefinitionID:previous?.getAttribute("DefinitionID")||ID};
      };
      const e=make(doc.createDocumentFragment(),"Event",{...ids(),Type:"User",SourceType:"Control",SourceID:marker,SourceName:read(marker),SourceDisplayName:read(marker)});
      make(e,"Name",{},op.event);
      props(e,[["ViewID",owner.getAttribute("ID"),viewName],["RuleFriendlyName",prefix+read(marker)+" · "+op.caption],["Location",viewName]]);
      const handler=make(make(e,"Handlers"),"Handler",ids("Handler"));
      props(handler,[["HandlerName","IfLogicalHandler"],["Location","control"]]);
      const a=make(make(handler,"Actions"),"Action",{...ids("Action"),Type:"Execute",ExecutionType:"Synchronous"});
      props(a,[["Location","Control"],["ObjectID",so.id,so.label,so.name],["Method",op.method,op.caption,op.method]]);
      const params=make(a,"Parameters");
      const param=(name,label,from)=>make(params,"Parameter",{...from,TargetID:name,TargetName:name,TargetDisplayName:label,TargetType:"ObjectProperty",IsRequired:"True"});
      param("ID","List Item ID",control(cfg.record));
      if(op.input==="FileLeafRef")param(op.input,"File",control(field.name));
      else make(param(op.input,"Name",{SourceType:"Value"}),"SourceValue",{},"attachment");
      created.push(e);
    }
  }
  const previous=Array.from(events.childNodes),added=!events.parentNode;
  try{
    if(added)owner.appendChild(events);
    for(const e of old)e.remove();
    for(const e of created)events.appendChild(e);
    apply();
    view.isViewChanged=true;
  }catch(error){
    if(added)events.remove();
    else events.replaceChildren(...previous);
    throw error;
  }
}
