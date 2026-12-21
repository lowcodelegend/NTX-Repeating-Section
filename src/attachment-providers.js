// SPDX-License-Identifier: GPL-3.0-only
// A provider owns one section's storage contract. Row editing, the queue,
// validation and serialization are independent of the backing store.
const attachmentProviders=new Map();
attachmentProviders.set("sharepoint",{
  actions:[
    {event:"SharePoint upload binding",method:"AddAttachment",caption:"Add Attachment",input:"FileLeafRef"},
    {event:"SharePoint download binding",method:"GetAttachment",caption:"Get Attachment",input:"LinkFilename"}
  ],
  validate(storage){
    const so=storage.smartObject;
    if(!so||!/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(so.id)||
       ![so.name,so.label,storage.record].every(v=>typeof v==="string"&&v.trim())||
       Object.keys(storage).some(k=>!["provider","smartObject","record","defer","unlink"].includes(k))||
       ["defer","unlink"].some(k=>k in storage&&typeof storage[k]!=="boolean"))
      throw Error("Select a SharePoint Attachments SmartObject and an item ID Text Box.");
  },
  verify(root){
    for(const op of this.actions){
      const m=root.querySelector('methods > method[name="'+op.method+'"]');
      const required=Array.from(m?.querySelectorAll("requiredproperties > property")||[],p=>p.getAttribute("name"));
      const output=op.input==="FileLeafRef"?"LinkFilename":"FileLeafRef";
      if(required.length!==2||!required.includes("ID")||!required.includes(op.input)||
         !m.querySelector('returnproperties > property[name="'+output+'"]'))
        throw Error("Choose a SharePoint list Attachments SmartObject with Add Attachment and Get Attachment.");
    }
  },
  connect(marker,c){
    const storage=c.storage;
    if(typeof executeEventAction!=="function")throw Error("SmartForms method execution is unavailable.");
    // K2 resolves and authorizes each saved binding. Never synthesize
    // executable method identifiers or change a shared event definition.
    const [add,read]=this.actions.map(op=>{
      const events=Array.from(formBindingXml.querySelectorAll("Event")).filter(e=>
        e.getAttribute("SourceID")===marker.id&&e.querySelector("Name")?.textContent===op.event);
      const e=events[0],a=e?.querySelector("Action");
      if(events.length!==1||e.getAttribute("IsEnabled")==="false"||e.getAttribute("Type")!=="User"||
         e.querySelector("Condition")||e.querySelectorAll("Action").length!==1||
         a.getAttribute("Type")!=="Execute"||a.getAttribute("ExecutionType")!=="Synchronous"||
         e.querySelectorAll("Handler").length!==1||a.querySelector("Result")||
         !a.getAttribute("Method")||a.getAttribute("ObjectID")?.toLowerCase()!==storage.smartObject.id.toLowerCase()||
         a.querySelectorAll("Parameter").length!==2||!["ID",op.input].every(n=>
           a.querySelector('Parameter[TargetType="ObjectProperty"][TargetID="'+n+'"]')))
        throw Error("Check "+op.event+" for "+c.name+". Reapply the SharePoint provider in Configure.");
      return async(key,name)=>{
        if(!/^[1-9]\d*$/.test(key))throw Error("Enter a valid SharePoint item ID.");
        const action=a.cloneNode(true);
        for(const p of action.querySelectorAll("Parameter")){
          const field=p.getAttribute("TargetID");
          p.replaceChildren();
          if(field==="FileLeafRef"){
            p.setAttribute("SourceType","Control");p.setAttribute("SourceID",c.id);
          }else{
            p.removeAttribute("SourceID");p.setAttribute("SourceType","Value");
            const value=action.ownerDocument.createElement("SourceValue");
            value.textContent=field==="ID"?key:name;
            p.appendChild(value);
          }
        }
        action.querySelector("Results")?.remove();
        const task=executeEventAction(action,op.event,"Execute",false);
        const data=await confirmedMethod(task,90000);
        const collection=data?.c?.[0]?.collection;
        const fields=collection?.length===1&&collection[0].fields;
        if(!fields||fields.LinkFilename?.value!==name||fields.ID?.value!=null&&String(fields.ID.value)!==key)
          throw Error("SharePoint did not confirm the requested file. Check the item before retrying.");
        return fields;
      };
    });
    return {
      async upload(key,name){return (await add(key,name)).LinkFilename.value},
      async download(key,name){
        const value=(await read(key,name)).FileLeafRef?.value;
        if(!value)throw Error("SharePoint returned no file.");
        setEditor(c,value);
      }
    };
  }
});
