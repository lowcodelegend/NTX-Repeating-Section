// SPDX-License-Identifier: GPL-3.0-only
// A text-only custom editor is opt-in by exact tag. Never create a tag from
// row XML or copy the original control's markup, listeners or data bindings.
function textComponent(el){
  const kind=el.localName,id=el.id;
  if(!isComponentTag(kind))return null;
  const def=id&&_runtimeControllerFindObject({controlID:id});
  const name=def?.getAttribute("Name")||kind;
  const supported=new Set(["GetValue","SetValue","SaveStateMethod","LoadStateMethod","SetProperty","GetProperty",
    "ControlName","ControlType","Value","IsVisible","IsEnabled","IsReadOnly","Width","Height","TabIndex","ControlStyle"]);
  if(!def||def.getAttribute("Type")!==kind||!(el instanceof K2BaseControl)||
    def.hasAttribute("FieldID")||def.hasAttribute("ExpressionID")||typeof el.listItemsChangedCallback==="function"||
    typeof el.Value!=="string"||typeof el.IsReadOnly!=="boolean"||typeof el.IsEnabled!=="boolean"||
    Array.from(def.querySelectorAll("Properties > Property > Name")).some(n=>!supported.has(n.textContent)))
    throw Error("Use an unbound K2 text component with standard properties for "+name+".");
  return {el,def,id,name,kind,simpleComponent:true,hidden:el.hidden,display:el.style.display,priority:el.style.getPropertyPriority("display")};
}
function attachTextComponent(c,f,notify){
  const el=f.el;
  let value="",attached=false;
  const read=()=>{
    const result=attached?el.Value:value;
    if(typeof result!=="string")throw Error("Expected a text value for "+c.name+".");
    return result;
  };
  const changed=()=>{if(attached&&el.isConnected)notify()};
  f.read=read;
  f.set=initial=>{value=initial};
  f.release=()=>{attached=false;el.removeEventListener("Changed",changed);el.remove()};
  f.review=active=>{el.IsReadOnly=active;el.inert=active};
  // Attach only after the Table cells and the controller definition exist.
  f.attach=()=>{
    el.ControlType=c.kind;
    for(const key of ["RuntimeStyleFileNames","RuntimeScriptFileNames"])
      if(Array.isArray(c.el[key]))el[key]=c.el[key].slice();
    for(const key of ["ControlStyle","Width","Height","TabIndex","IsEnabled","IsVisible","IsReadOnly"])
      if(["string","boolean","number"].includes(typeof c.el[key]))el[key]=c.el[key];
    f.box.append(el);
    el.Value=value;
    attached=true;
    if(read()!==value)throw Error("Cannot restore the text in "+c.name+".");
    el.addEventListener("Changed",changed);
  };
}
// Discover controls by their server-rendered nodes, then verify the K2 type.
// A template keeps its own behavior. Every interactive copy gets a new ID.
function extendedEditor(el){
  const component=textComponent(el);
  if(component)return component;
  const types=[
    ['a.SourceCode-Forms-Controls-Web-Button[role="button"]',""],[".checkbox-outer-panel","_CheckBox"],[".control-group-container","_MultiSelectPanel"],
    [".picker","_Primary"],[".file-wrapper","_FilePanel"],["img[id$=_Picture]","_Picture"],
    ["rsx-table-rows,[data-widget=SFCMultiChoice],[data-widget=SFCHtmlEditor]",""]
  ];
  const match=types.find(([selector])=>el.matches(selector));
  if(!match)return null;
  const suffix=match[1],target=suffix&&!el.id.endsWith(suffix)?el.querySelector('[id$="'+suffix+'"]'):el;
  const id=target?.id.slice(0,target.id.length-suffix.length);
  const def=id&&_runtimeControllerFindObject({controlID:id});
  if(!def)throw Error("Cannot find the K2 editor definition.");
  const kind=def.getAttribute("Type"),name=def.getAttribute("Name"),source=$find(id);
  const behavior=["CheckBox","RadioButtonList","MultiSelectCheckBox","Picker"];
  if(![...behavior,"Button","Picture","FilePostBack","HTMLEditor","MultiSelect","rsx-table-rows"].includes(kind)||
      behavior.includes(kind)&&!source)throw Error("Unsupported or uninitialized editor "+name);
  const list=["RadioButtonList","MultiSelectCheckBox"].includes(kind);
  if(list&&source._dataSourceType!=="Static")throw Error("Use fixed choices or a SmartObject Multi-Select for "+name+".");
  const external=["Picker","MultiSelect"].includes(kind);
  if(def.hasAttribute("FieldID")){
    const field=Array.from(viewControllerDefinition.querySelectorAll('Field[ContextType="External"]')).find(f=>f.getAttribute("ID")===def.getAttribute("FieldID"));
    if(!external||field?.getAttribute("ContextID")!==id.split("_").at(-1))throw Error("Use an unbound template control for "+name+".");
  }
  let lookup=null;
  if(kind==="MultiSelect"){
    const control=$(el).data("sfc-SFCMultiChoice");
    if(!control)throw Error("The Multi-Select is not ready.");
    const opts=control.options;
    if(opts.dataSourceType==="SmartObject"){
      if(!opts.associationSO||opts.displaySO||opts.defaultSOProperty)throw Error("Use a direct SmartObject list without a default property for "+name+".");
      lookup=control;
    }else if(opts.dataSourceType!=="Static")throw Error("Choose a static or SmartObject Multi-Select for "+name+".");
  }
  return {el,def,id,name,kind,source,suffix,list,external,lookup,extended:true,deep:list||kind==="MultiSelect"||kind==="CheckBox"||kind==="Picker",
    hidden:el.hidden,display:el.style.display,priority:el.style.getPropertyPriority("display")};
}
function editorBindings(controls,events,resolving){
  const keep=[];
  for(const event of events){
    const c=controls.find(c=>c.external&&c.id===event.getAttribute("SourceID"));
    if(!c){keep.push(event);continue}
    const kind=event.querySelector("Name")?.textContent;
    if(kind==="Resolving"&&c.kind==="Picker"){
      const a=event.querySelector("Action"),result=a?.querySelector("Result");
      if(event.querySelectorAll("Action").length!==1||event.querySelector("Condition,Parameter")||
          a.getAttribute("Type")!=="Execute"||a.getAttribute("ControlID")!==c.id||
          a.getAttribute("ObjectID")!==c.source._smartObject||a.querySelectorAll("Result").length!==1||
          result.getAttribute("TargetID")!==c.id||result.getAttribute("TargetType")!=="Control")
        throw Error("Keep the generated Picker resolving rule for "+c.name+".");
      resolving.push(event);
      continue;
    }
    if(event.getAttribute("Type")!=="System"){keep.push(event);continue}
    const copy=event.cloneNode(true);
    for(const action of copy.querySelectorAll('Action[Type="Transfer"]')){
      const param=action.querySelector("Parameter");
      if(action.querySelectorAll("Parameter").length!==1||param.getAttribute("SourceID")!==c.id||
         param.getAttribute("TargetType")!=="ViewField"||param.getAttribute("TargetID")!==c.def.getAttribute("FieldID"))
        throw Error("Unexpected external data mapping for "+c.name+".");
      action.remove();
    }
    lookupContainers.set(copy,event.parentNode);
    keep.push(copy);
  }
  return keep;
}
function attachExtended(c,f,notify){
  const {el,def}=f,id=def.getAttribute("ID"),web=SourceCode.Forms.Controls.Web;
  const source=c.source;
  if(c.kind==="rsx-table-rows"){f.template=c.el;return}
  if(c.kind==="Button"){
    el.type="button";el.textContent=c.el.textContent.trim()||c.name;
    el.style.cssText="padding:6px 11px;border-radius:4px;background:#185988;color:white;border:1px solid #14496f;cursor:pointer;max-width:100%;overflow-wrap:anywhere";
    f.box.querySelector("small").remove();
    return;
  }
  if(c.kind==="Picture"){el.alt=c.el.alt||c.name;return}
  if(c.kind==="HTMLEditor"){attachRichText(c,f,notify);return}
  if(c.kind==="FilePostBack"){attachRowFiles(c,f,notify);return}
  for(const sub of el.querySelectorAll("*")){
    for(const attr of ["id","aria-labelledby","aria-describedby","for","name"])
      if(sub.hasAttribute(attr))sub.setAttribute(attr,sub.getAttribute(attr).replaceAll(c.id,id));
  }
  if(c.kind==="MultiSelect"){
    for(const list of el.querySelectorAll(".optioninnerwrapper,[aria-live]"))list.replaceChildren();
    el.querySelector(".disable-overlay")?.remove();
    attachMulti(c,f,notify);return;
  }
  if(c.kind==="Picker"){
    el.id=id+c.suffix;
    attachPicker(c,f,notify);return;
  }
  let input=el.querySelector('input[type="checkbox"]'),options={};
  if(c.list){
    const panel=el.querySelector(".input-control-wrapper");
    panel.removeAttribute("id");
    panel.removeAttribute("tabindex");
    panel.className="input-control-wrapper";
    input=source.get_element().cloneNode(false);
    input.id=id+c.suffix;
    const watermark=node("div",source._waterMarkText);
    watermark.className="input-control-watermark";
    panel.replaceChildren(input,watermark);
    const label=document.createElement("span");
    label.id=id+(c.kind==="RadioButtonList"?"_AccessibilityLabel":"_MultiSelectGroupLabel");
    label.hidden=true;label.textContent=def.getAttribute("Name");f.box.prepend(label);
    options={_dataSourceType:"Static",_fixedListItems:source._fixedListItems,_waterMarkText:source._waterMarkText};
  }else{
    input.name=input.id;input.checked=false;
    const label=el.querySelector(".accessibility-label");
    if(label)label.textContent=def.getAttribute("Name");
    $(input).checkbox();
  }
  f.input=input;
  f.behavior=$create(web[c.kind+"Behavior"],{...options,id,_tabIndex:0},null,null,input);
  f.behavior.notifyPostInit?.();
  $(el).on("change.ntx click.ntx",()=>queueMicrotask(()=>{if(el.isConnected)notify()}));
  f.release=()=>{
    $(el).off(".ntx");
    f.behavior?.dispose();
    if(!c.list&&$(input).data("uiCheckbox"))$(input).checkbox("destroy");
    $(el).remove();
  };
}
function setEditor(f,value){
  executeControlFunction(f.def,"SetValue",new PopulateObject(null,value,f.def.getAttribute("ID")));
}
function attachMulti(c,f,notify){
  const el=f.el,opts=JSON.parse(c.el.dataset.options),widget="SFCMultiChoice";
  const source=$(c.el).data("sfc-SFCMultiChoice");
  if(!source)throw Error("The Multi-Select is not ready.");
  const id=f.def.getAttribute("ID");
  opts.Id=id;opts.useEventing=true;
  const smart=!!c.lookup,delimiter=source.options.delimiter||";";
  $(el)[widget](opts);
  let labels=new Map(),old=[],last,note,clear;
  f.read=()=>{
    if(f.pending||f.problem)return f.original||"";
    const raw=readEditor(f);
    const selected=raw?raw.split(delimiter):[];
    const ids=new Set(selected),prior=new Set(old);
    const keys=[...old.filter(key=>ids.has(key)),...selected.filter(key=>!prior.has(key))];
    return keys.map(key=>{
      if(key.includes(";#")||!key)throw Error("Check the selection in "+c.name+".");
      if(!smart)return key;
      const caption=labels.get(key);
      if(caption==null||caption.includes(";#"))throw Error("Check the selected record in "+c.name+".");
      return key+";#"+caption;
    }).join(";#");
  };
  function reset(){
    note?.remove();clear?.remove();delete f.check;
  }
  function apply(value,data,initial){
    reset();
    const choices=choiceParts(value,smart);
    old=choices.map(i=>i.key);
    labels=new Map();
    if(smart){
      const collection=data?.collection||[];
      for(const record of collection){
        const key=String(record.fields[opts.valueProperty]?.value??"");
        const caption=String(UtilitiesHelper.setDisplayTemplateValueFromJson(opts.displayTemplate,record.fields));
        if(!key||key.includes(delimiter)||labels.has(key))throw Error("Ambiguous ID in "+c.name+".");
        labels.set(key,caption);
      }
      const arg=new PopulateObject(null,null,id);
      arg.JsonData={...data,collection:[...collection]};
      executeControlFunction(f.def,"SetItems",arg);
    }
    // K2 gives the Available and Selected copies the same option IDs.
    // Distinguish the two lists within this clone, leaving the template alone.
    for(const e of el.querySelectorAll(".selectDestination .option[id]"))
      e.id=e.id.replace("_option_src_","_option_dst_");
    const missing=smart?old.filter(key=>!labels.has(key)):[];
    if(missing.length){
      note=node("div","Some saved choices are unavailable. Your saved IDs have been kept.");
      clear=node("button","Remove unavailable choices");clear.type="button";
      clear.dataset.editChoice="";clear.disabled=!!f.reviewing;
      f.box.append(note,clear);
      f.check=()=>{throw Error("Review the unavailable choices in "+f.def.getAttribute("Name")+".")};
      old=old.filter(key=>labels.has(key));
      clear.onclick=()=>{reset();notify()};
    }
    setEditor(f,old.join(delimiter));
    const loaded=last=readEditor(f);
    if(JSON.stringify(loaded?loaded.split(delimiter).sort():[])!==JSON.stringify([...old].sort()))
      throw Error("Cannot display all saved selections in "+c.name+".");
    // Only hydration can define the original. A cleared cascade must write
    // an empty value even when the source XML still has child selections.
    if(initial&&!missing.length&&smart)f.original=old.map(key=>key+";#"+labels.get(key)).join(";#");
  }
  if(smart)f.setChoices=apply;
  else f.set=value=>apply(value,null,true);
  const changed=()=>{
    if(f.pending||f.problem||!el.isConnected)return;
    const key=readEditor(f);
    if(last!==key){last=key;notify()}
  };
  // A native double-click can be consumed by K2 before it bubbles.
  const selected=new MutationObserver(changed);
  selected.observe(el,{subtree:true,childList:true,attributes:true,attributeFilter:["class"]});
  $(el).on("change.ntx",changed);
  f.release=()=>{selected.disconnect();$(el).off(".ntx")[widget]("destroy")};
}
// SharePoint stores login identifiers separated by semicolons. A resolver
// may reorder a group or return only the accounts that still exist.
function pickerSelection(saved,resolved){
  const ids=s=>s?s.split(";"):[];
  const key=s=>s.toLowerCase();
  const original=new Set(ids(saved).map(key)),actual=new Set(ids(resolved).map(key));
  const kept=ids(saved).filter(s=>actual.has(key(s)));
  return {kept:kept.join(";"),missing:ids(saved).length-kept.length,
    match:kept.length===ids(saved).length&&ids(resolved).length===kept.length&&
       ids(resolved).every(s=>original.has(key(s)))&&actual.size===kept.length};
}
// K2 renders search outside the Picker. initialize() looks up that sibling
// by the row's primary element ID and retains its search controls.
function pickerPanel(template,original,id){
  if(!template)throw Error("The K2 Picker search panel is missing.");
  const panel=template.cloneNode(true);
  const ids=new Map();
  for(const el of [panel,...panel.querySelectorAll("[id]")]){
    if(!el.id)continue;
    const next=el.id.includes(original)?el.id.replaceAll(original,id):el.id+"_"+id;
    ids.set(el.id,next);el.id=next;
  }
  for(const el of panel.querySelectorAll("[aria-labelledby],[aria-describedby],[for],use")){
    for(const key of ["aria-labelledby","aria-describedby","for"]){
      if(el.hasAttribute(key))el.setAttribute(key,el.getAttribute(key).split(" ").map(k=>ids.get(k)||k).join(" "));
    }
    for(const attr of el.attributes)if(attr.localName==="href"&&attr.value.startsWith("#")&&ids.has(attr.value.slice(1)))
      attr.value="#"+ids.get(attr.value.slice(1));
  }
  return panel;
}
function pickerSearchFields(source){
  const xml=value=>new DOMParser().parseFromString(value||"<empty/>","application/xml");
  const fields=source._getFilterPropertyArray();
  if(source._smartObjectMethod!=="GetUsers"||source._identifier!=="LoginName"||
     xml(source._filterProperty).querySelector("FilterProps Item[Id]"))return fields.slice();
  // SharePoint's All fields can include input-only properties that the list method cannot filter.
  const names=new Set([source._identifier,"Email"]);
  for(const item of xml(source._display).querySelectorAll('Item[SourceType="ObjectProperty"]'))
    names.add(item.getAttribute("SourceID"));
  return fields.filter(name=>names.has(name));
}
function attachPicker(c,f,notify){
  const source=c.source,options={};
  const multiple=!!source._allowMultipleSelections;
  if(multiple&&source._delimiter!==";")throw Error("Use a semicolon as the Picker delimiter for "+c.name+".");
  if(source._saveXML||!source._smartObject)throw Error("Use a Picker with a SmartObject identifier and turn off Save as XML.");
  for(const key of ["__serverType","_allowMultipleSelections","_dataSourceType","_display","_filterProperty","_identifier","_smartObject","_smartObjectMethod","_delimiter","_maxRows","_searchLimit","_pageSize"])
    if(source[key]!=null)options[key]=source[key];
  const id=f.def.getAttribute("ID"),el=f.el;
  // K2 expands “all fields” using the template ID in the View definition.
  // Generated row IDs have no matching field metadata.
  const searchFields=pickerSearchFields(source);
  const panel=pickerPanel(source._searchPopup?.[0],c.id,id);
  document.body.append(panel);
  let b;
  try{
    b=f.behavior=$create(SourceCode.Forms.Controls.Web.PickerBehavior,{...options,id,_tabIndex:0},null,null,el);
    b._filterPropertyArray=searchFields;
  }finally{panel.remove()}
  let timer,initial="",missing=false,started=0;
  const note=node("div"),clear=node("button","Clear unavailable person");
  clear.type="button";clear.hidden=true;clear.dataset.editChoice="";
  note.setAttribute("role","status");f.box.append(note,clear);
  function problem(on){
    missing=on;clear.hidden=!on;
    const group=f.original?.includes(";");
    clear.textContent=group?"Remove unavailable people":"Clear unavailable person";
    note.textContent=!on?"":group?"Some saved people are unavailable. Review the resolved people before removing missing entries.":
      "The saved person is unavailable. Choose another person or clear this value.";
  }
  const settled=()=>!b._isResolving&&b._lastSetValue==null;
  const check=()=>{
    clearTimeout(timer);
    if(!el.isConnected)return;
    if(!settled()){
      if(!started)started=Date.now();
      if(Date.now()-started<25000){timer=setTimeout(check,90);return}
      f.problem="K2 did not resolve "+c.name+". Reload the record.";
    }else{
      started=0;
      const resolved=readEditor(f);
      if(initial){
        const result=pickerSelection(initial,resolved);
        problem(!result.match);
        initial="";
        if(!result.match&&!pickerSelection(result.kept,resolved).match)setEditor(f,result.kept);
      }else if(missing&&resolved&&(!f.original.includes(";")||pickerSelection(f.original,resolved).match)){
        problem(false);
      }
    }
    f.pending=false;f.box.removeAttribute("aria-busy");
    notify();
  };
  clear.onclick=()=>{
    if(!settled())return;
    problem(false);notify();
  };
  f.check=()=>{
    if(missing)throw Error("Resolve or clear the unavailable person in "+f.def.getAttribute("Name")+".");
    const raw=Array.from(el.querySelector(".editable-area")?.childNodes||[]).some(e=>
      !e.classList?.contains("entity")&&e.textContent.replace(/[\s\u200b]/g,""));
    if(!settled()||raw||el.querySelector(".unresolved"))throw Error("Resolve the person in "+f.def.getAttribute("Name")+".");
  };
  f.read=()=>{
    if(initial||missing||!settled())return f.original||"";
    const value=readEditor(f);
    return f.original&&pickerSelection(f.original,value).match?f.original:value;
  };
  f.set=value=>{
    if(!value)return;
    if(!multiple&&value.includes(";"))throw Error("Enable Allow Multiple on the Picker for "+c.name+".");
    if(value.split(";").some(s=>!s.trim())||!pickerSelection(value,value).match)
      throw Error("Check the saved people in "+c.name+".");
    initial=value;started=Date.now();f.pending=true;f.box.setAttribute("aria-busy","true");
    setEditor(f,value);
    timer=setTimeout(check,100);
  };
  const schedule=()=>{clearTimeout(timer);timer=setTimeout(check,100)};
  const changes=new MutationObserver(schedule);
  changes.observe(el.querySelector(".editable-area"),{childList:true,subtree:true,characterData:true});
  $(el).on("change.ntx input.ntx focusout.ntx",schedule);
  f.release=()=>{
    clearTimeout(timer);changes.disconnect();$(el).off(".ntx");
    panel.closest(".id-picker-search")?.querySelector("a.close")?.click();
    b.dispose();$(panel).remove();$(el).remove();
  };
}
