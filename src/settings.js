// SPDX-License-Identifier: GPL-3.0-only
// K2 stores the settings on the marker. The dialog edits a private draft.
// Suggest a connection only for a unique native upload rule. The runtime
// validates the actual K2 bindings again before executing anything.
function attachmentRules(xml,field,outputs,buttons){
  const candidates=[];
  for(const e of xml.querySelectorAll('Event[Type="User"][SourceType="Control"]')){
    const button=e.getAttribute("SourceName"),a=e.querySelector("Action");
    if(!buttons.includes(button)||e.getAttribute("IsEnabled")==="false"||e.querySelector("Name")?.textContent!=="OnClick"||
       e.querySelector("Condition")||e.querySelectorAll("Handler").length!==1||e.querySelectorAll("Action").length!==1||
       a.getAttribute("Type")!=="Execute"||a.getAttribute("ExecutionType")!=="Synchronous"||
       a.querySelectorAll("Result").length!==1||a.querySelectorAll("Parameter").length!==2)continue;
    const inputs=Array.from(a.querySelectorAll('Parameter[SourceType="Control"][TargetType="ObjectProperty"]'),p=>p.getAttribute("SourceName"));
    const output=a.querySelector('Result[TargetType="Control"][SourceType="ObjectProperty"]')?.getAttribute("TargetName");
    if(inputs.length===2&&output)candidates.push({button,inputs,output});
  }
  const uploads=candidates.filter(c=>c.inputs.includes(field)&&outputs.includes(c.output));
  if(uploads.length!==1)return;
  const {button:upload,inputs,output:fileName}=uploads[0],record=inputs.find(n=>n!==field);
  if(!outputs.includes(record)||record===fileName)return;
  const downloads=candidates.filter(c=>c.output===field&&c.inputs.includes(record)&&c.inputs.includes(fileName));
  return {record,fileName,upload,...(downloads.length===1?{download:downloads[0].button}:{})};
}
function templateInfo(view,wrapper){
  const get=(el,key)=>view.ViewDesigner._getControlPropertyValue(el.id,key);
  const name=el=>get(el,"ControlName");
  const type=el=>el.getAttribute("controltype");
  const items=Array.from(wrapper.parentElement.children).filter(el=>el.matches(".controlwrapper"));
  const rest=items.slice(items.indexOf(wrapper)+1);
  const table=rest.find(el=>type(el)==="Table");
  if(table&&rest.length!==1)throw Error("Place all template controls inside the Table.");
  const own=table?templateDescendants(table):rest;
  const groups=own.filter(el=>type(el)==="Table").map(name);
  const controls=own.filter(el=>!["Label","Picture","Hyperlink","Table"].includes(type(el))).map(el=>{
      const kind=type(el),data=(get(el,"DataType")||"").toLowerCase();
      const widget={TextBox:"SFCTextBox",DataLabel:"SFCLabel",TextArea:"textbox"}[kind];
      const simpleComponent=isComponentTag(kind)&&!!el.querySelector(kind);
      if(!simpleComponent&&!widget&&!["Button","Calendar","DropDown","CheckBox","RadioButtonList","MultiSelectCheckBox","MultiSelect","Picker","FilePostBack","HTMLEditor","rsx-table-rows"].includes(kind))throw Error("Unsupported template control: "+kind);
      const expr=get(el,"ControlExpression");
      if(simpleComponent&&(expr||get(el,"DataSourceType")))throw Error("Use an unbound text component for "+name(el)+".");
      const expression=Array.from(view.viewDefinitionXML.querySelectorAll("Expression")).find(e=>e.getAttribute("ID")===expr);
      const product=Array.from(expression?.querySelectorAll("Multiply > Item")||[],x=>x.getAttribute("SourceName"));
      const lookup=["DropDown","MultiSelect"].includes(kind)&&get(el,"DataSourceType")==="SmartObject";
      const choices=kind==="CheckBox"?["True","False"]:["DropDown","RadioButtonList","MultiSelectCheckBox"].includes(kind)&&!lookup?JSON.parse(get(el,"FixedListItems")||"[]").map(x=>String(x.value)):[];
      const inferred=kind==="CheckBox"?"System.Boolean":kind==="Calendar"?"System.DateTime":data==="number"?"System.Int32":data==="decimal"?"System.Double":"System.String";
      if(!name(el))throw Error("Name each row control in Designer first.");
      const source=lookup?Array.from(view.viewDefinitionXML.querySelectorAll('Source[ContextType="External"]')).find(s=>s.getAttribute("ContextID")===el.id):null;
      const properties=Array.from(source?.querySelectorAll("Fields > Field")||[])
        .filter(f=>!/^(file|image)$/i.test(f.getAttribute("DataType")))
        .map(f=>[f.querySelector("FieldName")?.textContent,f.querySelector("FieldDisplayName")?.textContent])
        .filter(([id])=>id).map(([id,name])=>[id,name||id]);
      const time=kind==="Calendar"&&/^datetimepicker$/i.test(get(el,"CalendarPicker")||"");
      return {name:name(el),kind,widget,hasExpression:!!expr,inferred:simpleComponent?"System.String":inferred,product,choices,lookup,properties,time,simpleComponent};
    });
  const peerControls=Array.from(view.element[0].querySelectorAll(".controlwrapper"));
  const rowTables=peerControls.filter(el=>type(el)==="Table"&&Array.from(el.parentElement.children).some(x=>type(x)==="rsx-table-rows"));
  const peers=peerControls.filter(el=>!rowTables.some(t=>t.contains(el))&&!rest.includes(el));
  const outside=kind=>peers.filter(el=>type(el)===kind).map(name).filter(Boolean);
  for(const c of controls)if(c.kind==="FilePostBack")
    c.attachmentRules=attachmentRules(view.viewDefinitionXML,c.name,outside("TextBox"),outside("Button"));
  return {controls,groups,nested:rowTables.some(t=>t.contains(wrapper)),outputs:outside("TextBox"),buttons:outside("Button"),viewNames:["TextBox","CheckBox","DropDown"].flatMap(outside)};
}

function applySettings(view,wrapper,changes){
  // Use the same native change handler as typing in the K2 property panel.
  const grid=view.propertyGrid;
  const read=key=>view.ViewDesigner._getControlPropertyValue(wrapper.id,key)||"";
  function input(key){
    const el=grid.container.find("."+key.toLowerCase()+"-property .propertyGridPropertyEdit");
    if(grid.controlid!==wrapper.id||el.length!==1||el.prop("disabled")||el.prop("readOnly"))
      throw Error("Select the repeating section and open its Properties tab.");
    return el;
  }
  if(view.IsViewEdit&&view.ViewCheckedOutStatus!==1)throw Error("Check out this View before applying changes.");
  for(const [key,before] of changes){
    if(read(key)!==before||input(key).val()!==before)throw Error("The properties changed. Reopen Configure to refresh.");
  }
  const applied=[];
  try{
    for(const [key,before,value] of changes){
      if(value===before)continue;
      applied.push([key,before]);
      input(key).val(value).trigger("change");
      if(read(key)!==value)throw Error("Designer did not accept "+key+".");
    }
    if(applied.length)view.isViewChanged=true;
  }catch(error){
    for(const [key,old] of applied.reverse())input(key).val(old).trigger("change");
    throw error;
  }
}

function addSettings(marker,wrapper){
  const button=document.createElement("button");
  button.type="button";button.className="configure";button.textContent="Configure";
  marker._header.append(button);
  for(const event of ["pointerdown","mousedown","mouseup","dblclick"])button.addEventListener(event,e=>e.stopPropagation());
  button.onclick=e=>{
    e.stopPropagation();
    const view=window.SourceCode?.Forms?.Designers?.View;
    try{
      if(!view?.ViewDesigner?._getControlPropertyValue)throw Error("Open the Item View in K2 Designer.");
      if(view.propertyGrid.controlid!==wrapper.id)wrapper.querySelector(".controloverlay")?.click();
      if(view.IsViewEdit&&view.ViewCheckedOutStatus!==1)throw Error("Check out the View and choose Configure again.");
      if(view.propertyGrid.controlid!==wrapper.id)throw Error("Select the section, then choose Configure.");
      openSettings(marker,wrapper,view,templateInfo(view,wrapper));
    }catch(error){marker._header.querySelector("small").textContent=error.message}
  };
}

function openSettings(marker,wrapper,view,{controls,outputs,buttons,viewNames=outputs,groups=[],nested=false}){
  // Change Control can leave a newly created marker detached from property updates.
  // Read Designer's model and mirror accepted values without raising a second change.
  const sync=()=>{
    const read=key=>view.ViewDesigner._getControlPropertyValue(wrapper.id,key)||"";
    marker._schema=read("RowSchema");
    marker._saveButtons=read("SaveButtons");
    marker._refresh?.();
  };
  sync();
  const original=marker._schema,originalButtons=marker._saveButtons;
  let draft;
  try{draft=JSON.parse(original||"{}")}catch{throw Error("Correct the invalid Row schema in Properties before configuring.")}
  if(!draft||typeof draft!=="object"||Array.isArray(draft))throw Error("Check Row schema in Properties.");
  const fields=Object.assign(Object.create(null),draft.fields||{});
  const totals=draft.summaries||[],rules=draft.rules||[];
  const panels=groups.map(table=>draft.groups?.find(g=>g.table===table)||{table});
  if(!Array.isArray(rules)||rules.some(r=>!r||typeof r!=="object")||draft.actions&&!Array.isArray(draft.actions))
    throw Error("Check the configured rules and actions.");
  if(!Array.isArray(totals)||totals.some(t=>!t||!Array.isArray(t.fields))||
    Object.values(fields).some(f=>typeof f!=="string"&&(!f||typeof f!=="object"||Array.isArray(f))))
    throw Error("Check the field or total definitions in Row schema.");
  const saves=new Set(nested?[]:originalButtons.split(";").map(n=>n.trim()).filter(Boolean));
  const rowInputs=controls.filter(c=>c.kind!=="Button");
  const names=rowInputs.map(c=>c.name);
  const actions=controls.filter(c=>c.kind==="Button");
  const infer=c=>{
    const result={key:c.name.replace(/\s+/g,"_"),type:c.inferred};
    if(c.inferred==="System.Double")result.scale=2;
    return result;
  };
  const nativeProduct=c=>c.kind==="DataLabel"&&c.product?.length===2?c.product:null;
  const mapProduct=c=>{
    const product=nativeProduct(c),old=fields[c.name];
    const existing=typeof old==="string"?{key:old}:old;
    fields[c.name]={key:c.name.replace(/\s+/g,"_"),...(!existing&&{allowMissing:true}),...existing,
      type:existing?.type==="System.Decimal"?"System.Decimal":"System.Double",product};
    for(const name of product){
      const source=rowInputs.find(f=>f.name===name);
      if(source&&!fields[name])fields[name]=infer(source);
    }
  };
  const node=(parent,tag,text,cls)=>{
    const el=document.createElement(tag);
    if(text!=null)el.textContent=text;
    if(cls)el.className=cls;
    parent.append(el);
    return el;
  };
  const action=(parent,text,handler,cls)=>{
    const b=node(parent,"button",text,cls);
    b.type="button";b.onclick=handler;
    return b;
  };
  const dialog=marker._dialog=node(marker.shadowRoot,"dialog",null,"settings");
  dialog.setAttribute("aria-label","Configure repeating section");
  for(const event of ["mousedown","mouseup","click","dblclick","keydown","keyup","pointerdown","input","change"])
    dialog.addEventListener(event,e=>e.stopPropagation());
  dialog.onclose=()=>{dialog.remove();marker._dialog=null};
  const title=node(dialog,"div",null,"bar");
  node(title,"h2","Configure repeating section");
  node(title,"div",view.ViewDesigner._getControlPropertyValue(wrapper.id,"ControlName"),"subtle");
  const body=node(dialog,"div",null,"body");
  const nav=node(body,"nav"),main=node(body,"section");
  const footer=node(dialog,"footer");
  const error=node(footer,"div",null,"error");error.setAttribute("role","alert");
  action(footer,"Cancel",()=>dialog.close());
  action(footer,"Apply changes",()=>{
    try{
      if(main.querySelector(":invalid")){main.querySelector(":invalid").reportValidity();return}
      if(Object.keys(fields).length)draft.fields=fields;else delete draft.fields;
      if(totals.length)draft.summaries=totals;else delete draft.summaries;
      if(rules.length)draft.rules=rules;else delete draft.rules;
      const configured=panels.filter(p=>p.heading||p.border);
      if(configured.length)draft.groups=configured;else delete draft.groups;
      const schema=Object.keys(draft).length?JSON.stringify(draft):"";
      const codec=new RowCodec("",schema);
      if(controls.length)codec.configure(controls,groups);
      else if(totals.length||draft.fields||rules.length||draft.actions?.length)throw Error("Add the missing row controls first.");
      for(const key of codec.logic?.external||[])if(!viewNames.includes(key))throw Error("Missing View input "+key+".");
      for(const col of codec.columns||[])if(col.storage){
        if(nested&&col.storage.defer)throw Error("Use deferred uploads on the outer section only.");
        const {record,fileName,upload,download}=col.storage;
        if(col.storage.provider){
          if(nested||!outputs.includes(record))throw Error("Choose an item ID Text Box outside the outer section.");
          continue;
        }
        if(![record,fileName].every(n=>outputs.includes(n))||[upload,download].some(n=>n&&(!buttons.includes(n)||saves.has(n))))
          throw Error("Use separate storage buttons and Text Boxes outside the section.");
      }
      if(nested&&totals.some(t=>t.output))throw Error("Clear the View output on the inner total. Each parent has its own total.");
      for(const total of totals)for(const key of ["output","limit"])
        if(total[key]&&!outputs.includes(total[key]))throw Error("Check the host field for "+total.name);
      for(const name of saves)if(!buttons.includes(name))throw Error("Check the save button named "+name);
      const apply=()=>applySettings(view,wrapper,[["RowSchema",original,schema],["SaveButtons",originalButtons,[...saves].join("; ")]]);
      if(view.viewDefinitionXML&&controls.some(c=>c.kind==="FilePostBack"))applyAttachmentBindings(view,wrapper,controls,fields,apply);
      else apply();
      sync();
      dialog.close();
    }catch(err){error.textContent=err.message}
  },"primary");
  const group=(label,cls="grid")=>{node(main,"h3",label);return node(main,"div",null,cls)};
  const put=(obj,key,value)=>{if(value===undefined||value==="")delete obj[key];else obj[key]=value};
  function input(parent,label,value,change,options={}){
    const wrap=node(parent,"label",null,options.check?"check":"");
    const caption=node(wrap,"b",label);
    const el=node(wrap,options.list?"select":"input");
    if(options.list){
      const choices=options.list.slice();
      if(value&&!choices.some(x=>(Array.isArray(x)?x[0]:x)===value))choices.push([value,value+" (missing)"]);
      for(const entry of choices){
        const [val,text]=Array.isArray(entry)?entry:[entry,entry];
        node(el,"option",text).value=val;
      }
    }else if(options.check){
      el.type="checkbox";el.checked=!!value;wrap.insertBefore(el,caption);
    }else if(options.number){el.type="number";el.step=options.step||"any"}
    else if(options.date){el.type=options.date;if(el.type==="datetime-local")el.step="1"}
    if(!options.check)el.value=value??"";
    if(options.placeholder)el.placeholder=options.placeholder;
    el.addEventListener(options.check||options.list?"change":"input",()=>{
      error.textContent="";
      change(options.check?el.checked:options.number?(el.value===""?undefined:el.valueAsNumber):el.value);
    });
    return el;
  }
  const edit=(parent,obj,key,label,options={})=>input(parent,label,obj[key],v=>put(obj,key,v),options);
  const pick=(parent,obj,key,label,choices,blank="None")=>edit(parent,obj,key,label,{list:[["",blank],...choices]});
  const numeric={number:true},whole={number:true,step:"1"},check={check:true};
  function general(){
    node(main,"h2","Section");
    const limits=group("Row limits");
    edit(limits,draft,"min","Minimum rows",{...whole,placeholder:"1"});
    edit(limits,draft,"max","Maximum rows",{...whole,placeholder:"No limit"});
    edit(limits,draft,"initialRows","Default rows",{...whole,placeholder:"Same as minimum"});
    edit(limits,draft,"addText","Add button text",{placeholder:"+ Add line"});
    node(main,"p","Set the minimum to 0 to allow an empty section. Leave the maximum blank for no row limit.");
    const modes=group("Row actions");
    const access=[["new","New sections only"],["edit","Existing sections only"],["never","Never"]];
    for(const [key,label] of [["allowAdd","Add rows"],["allowDelete","Remove rows"],["allowMove","Reorder rows"]])
      pick(modes,draft,key,label,access,"Always");
    node(main,"p","An empty source starts a new section. Loading saved XML uses existing-section settings. Row actions do not change permission to edit fields.");
    const stripe=group("Appearance");
    input(stripe,"Alternate row colour",!!draft.alternate,on=>{
      if(on)draft.alternate="#e6f1fb";else delete draft.alternate;
      show("section");
    },check);
    if(draft.alternate)edit(stripe,draft,"alternate","Even rows").type="color";
    const css=node(main,"details");
    node(css,"summary","CSS classes (optional)");
    const options=node(css,"div",null,"three");
    for(const [key,label] of [["sectionClass","Section"],["itemClass","Each row"],["alternateClass","Even rows"]])
      edit(options,draft,key,label);
    node(css,"p","Enter a class name from your site stylesheet, without the dot.");
    const unmapped=rowInputs.filter(c=>!c.simpleComponent&&c.kind!=="DataLabel"&&!Object.hasOwn(fields,c.name));
    if(unmapped.length){
      const g=group("Automatic fields","stack");
      action(g,"Use K2 types for "+unmapped.length+" unmapped field"+(unmapped.length===1?"":"s"),()=>{
        for(const c of unmapped)fields[c.name]=infer(c);
        show("section");
      },"secondary");
      node(main,"p","Review the suggested types before applying. Keep inherited types when existing records use different XML types.");
    }
    if(nested){
      node(main,"p","Choose the save buttons on the outer section. Saving checks all of its child rows.");
    }else{
      const save=group("Validate before saving","stack");
      for(const name of new Set([...buttons,...saves]))
        input(save,name+(buttons.includes(name)?"":" (missing)"),saves.has(name),v=>v?saves.add(name):saves.delete(name),check);
      node(main,"p",buttons.length?"Choose the buttons in this View that save the record. Leave load and cancel actions unchecked.":"Add native save buttons to the View to enable validation on click.");
    }
    if(!controls.length)node(main,"p","Drop native editors into the template, then reopen Configure.");
    for(const name of Object.keys(fields).filter(n=>!names.includes(n))){
      const row=group("Missing field · "+name);
      action(row,"Remove mapping",()=>{delete fields[name];show("section")});
    }
  }
  function expression(label,value,set,condition,exclude){
    const mapped=rowInputs.filter(f=>f.name!==exclude&&(f.kind!=="DataLabel"||fields[f.name])).map(f=>f.name);
    return editExpression({node,main,input,action,names:mapped,viewNames},label,value,set,condition);
  }
  const ruleLabels=[["require","Require a field"],["hide","Hide a field"],["disable","Disable a field"],
    ["highlight","Highlight a field"],["reject","Reject a row"],["rejectSection","Reject the section"]];
  function rulePage(r){
    node(main,"h2","Rule "+(rules.indexOf(r)+1));
    const g=group("When the condition is true");
    input(g,"Action",r.action,v=>{
      r.action=v;
      if(v==="rejectSection")delete r.field;else r.field??=names[0];
      if(!v.startsWith("reject")&&v!=="highlight")delete r.message;
      show(r);
    },{list:ruleLabels});
    const targets=names.slice();
    if(["hide","disable","highlight"].includes(r.action))targets.push(...groups.map(n=>[n,"Group · "+n]));
    if(r.action!=="rejectSection")pick(g,r,"field","Field",targets,"Select a field");
    if(r.action?.startsWith("reject")||r.action==="highlight")
      edit(g,r,"message","Message",{placeholder:r.action==="highlight"?"Optional":"Explain how to fix it"});
    if(r.action==="rejectSection")node(main,"p","Use a total, count or other aggregate to evaluate the whole section, even when it has no rows.");
    expression("Condition",r.when,v=>r.when=v,true);
    action(main,"Remove rule",()=>{rules.splice(rules.indexOf(r),1);show("section")},"link");
  }
  function panelPage(panel){
    node(main,"h2",panel.table);
    const g=group("Layout group");
    edit(g,panel,"heading","Group heading");
    edit(g,panel,"border","Show border",check);
    node(main,"p","The Table keeps these fields together in each row. To hide, disable or highlight the group, add a rule and choose this Table as the field.");
  }
  function method(c){
    node(main,"h2",c.name);
    node(main,"p","In Designer, give this Button one Click rule with a single synchronous Execute a SmartObject method action. Choose inputs and return values in this row. Return to separate Text Boxes or Text Areas.");
    const g=group("Run the button rule");
    const when=draft.actions?.find(a=>a.button===c.name)?.when;
    const editable=rowInputs.filter(f=>["TextBox","DropDown","CheckBox"].includes(f.kind));
    input(g,"Also run when this value changes",when,v=>{
      const next=(draft.actions||[]).filter(a=>a.button!==c.name);
      if(v)next.push({button:c.name,when:v});
      put(draft,"actions",next.length?next:undefined);
    },{list:[["","On click only"],...editable.map(f=>f.name)]});
    node(main,"p","For automatic lookups, choose a method that only reads data. Use the selected control as a method input. Loading a saved value does not run the button rule. Clearing the selection clears the returned fields.");
  }
  function field(c){
    node(main,"h2",c.name);
    const hints={
      CheckBox:"Stores a True or False value. Choose a default for new rows.",
      Calendar:"Set Date or Date and Time in the Calendar's Picker Type property.",
      Picker:"Use the SharePoint login name as the identifier. Turn off Save as XML. For several people, enable Allow Multiple and use a semicolon delimiter.",
      MultiSelectCheckBox:"Choose a fixed list. Existing multiple choices are restored when the row opens.",
      MultiSelect:"SmartObject choices store both the ID and the display text.",
      "rsx-table-rows":"Open Configure on the inner section to change its columns and rules.",
      HTMLEditor:"Use basic formatting and lists. Content with other formatting opens read-only.",
      FilePostBack:"Rows store filenames. Choose a storage provider to enable file selection."
    };
    node(main,"p",hints[c.kind]||c.kind+" · "+c.inferred.slice(7));
    const label=c.kind==="DataLabel",calculated=label&&!!fields[c.name]?.product;
    const defaultKey=c.name.replace(/\s+/g,"_");
    if(c.simpleComponent){
      node(main,"p","Use an unbound component with a text Value and a Changed event. Test each component before use. Custom properties, data sources and K2 rules on this control are outside the supported set.");
      if(fields[c.name]?.componentTag!==c.kind){
        action(main,"Repeat text value",()=>{
          const old=fields[c.name];
          fields[c.name]={...infer(c),...(typeof old==="string"?{key:old}:old),type:"System.String",componentTag:c.kind};
          show(c);
        },"secondary");
        return;
      }
    }
    if(c.kind==="FilePostBack"&&!fields[c.name]?.storage){
      if(!nested)action(main,"Use SharePoint attachments",()=>{
        const old=fields[c.name];
        fields[c.name]={...infer(c),...(typeof old==="string"?{key:old}:old),storage:{provider:"sharepoint"}};
        show(c);
      },"secondary");
      if(c.attachmentRules)action(main,"Use detected attachment rules",()=>{
        const old=fields[c.name];
        fields[c.name]={...infer(c),...(typeof old==="string"?{key:old}:old),storage:{...c.attachmentRules}};
        show(c);
      },"secondary");
      else node(main,"p","For K2 button rules, add a button outside the section with one synchronous SmartObject action. Map the record key and this File Attachment to the method, then return the stored name to a separate Text Box.");
    }
    if(!Object.hasOwn(fields,c.name)){
      const g=group(label?"Display only":"Automatic mapping");
      node(main,"p",label?"Customize this label to save a row value, calculate it or include it in a total.":"XML field name: "+defaultKey+". Existing types are inherited from the XML.");
      const product=nativeProduct(c);
      if(label&&c.hasExpression&&!product){
        node(main,"p","Remove the native expression to use a section formula. Native calculations support multiplication of two row controls.");
        return;
      }
      action(g,product?"Map calculated value":"Customize field",()=>{
        if(product)mapProduct(c);
        else fields[c.name]=infer(c);
        show(c);
      },"secondary");
      return;
    }
    if(nativeProduct(c)&&!calculated&&!fields[c.name]?.formula){
      action(main,"Map calculated value",()=>{mapProduct(c);show(c)},"secondary");
    }
    if(typeof fields[c.name]==="string"){
      node(main,"p","Current XML name: "+fields[c.name]);
      action(main,"Customize field",()=>{fields[c.name]={key:fields[c.name]};show(c)},"secondary");
      return;
    }
    const obj=fields[c.name],g=group("Field mapping");
    edit(g,obj,"caption","Display label",{placeholder:c.name});
    edit(g,obj,"key","XML field name");
    if(!calculated&&["TextBox","TextArea","DropDown","DataLabel"].includes(c.kind))pick(g,obj,"type","Stored type",[
      ["System.String","Text"],["System.Int32","Whole number"],["System.Double","Number"],["System.Decimal","Decimal"]
    ],"Inherit from XML").addEventListener("change",()=>{
      if(["System.Double","System.Decimal"].includes(obj.type))obj.scale??=2;
      else if(label||obj.type==="System.String")delete obj.scale;
      show(c);
    });
    if(c.kind==="HTMLEditor"){
      edit(g,obj,"plainText","Use plain text for Nintex",check);
      node(main,"p","Nintex edits repeated multiline fields as plain text. Choose this setting to keep line breaks and prevent formatting tags appearing in shared records.");
    }
    if(c.kind==="CheckBox")pick(g,obj,"default","Default value",["True","False"],"False");
    else if(c.kind==="Calendar"){
      // Keep an invalid older default visible for repair rather than blanking it.
      let value;
      try{value=iso(String(obj.default??""),c.time)}catch{}
      if(value===undefined)edit(g,obj,"default","Default value");
      else input(g,"Default value",value,v=>put(obj,"default",c.time&&v.length===16?v+":00":v),
        {date:c.time?"datetime-local":"date"});
    }else if(!label&&obj.formula===undefined&&!["rsx-table-rows","FilePostBack","MultiSelect","Picker"].includes(c.kind))edit(g,obj,"default","Default value");
    const flags=group("Validation","checks");
    if(!calculated){
      edit(flags,obj,"required","Always required",check);
      edit(flags,obj,"unique","Unique across rows",check);
      edit(flags,obj,"singleLine","Single line",check);
    }
    edit(flags,obj,"allowMissing","Allow older rows without this field",check);
    if(calculated){
      node(main,"p","Native calculation: "+(obj.product||[]).join(" × ")+". Both inputs can contain decimals. Each result is rounded to two decimal places.");
      if(nativeProduct(c)&&c.product.some((n,i)=>n!==obj.product[i]))
        action(main,"Update calculation from K2",()=>{mapProduct(c);show(c)},"secondary");
      const style=group("Highlight");
      edit(style,obj,"highlightAt","At or above",numeric);
      edit(style,obj,"notice","Message");
    }else{
      if((label||c.kind==="TextBox")&&(["System.Double","System.Decimal","System.Int32"].includes(obj.type||c.inferred)||obj.min!=null||obj.max!=null||obj.scale!=null)){
        const range=group("Number limits","three");
        edit(range,obj,"min","Minimum",numeric);edit(range,obj,"max","Maximum",numeric);
        edit(range,obj,"scale","Decimal places",whole);
      }
      if(label||c.kind==="TextBox"){
        const calc=group("Calculation","stack");
        input(calc,"Calculate this field",obj.formula!==undefined,on=>{
          if(on){delete obj.default;obj.formula=""}else delete obj.formula;
          show(c);
          main.querySelector("textarea")?.focus();
        },check);
        if(obj.formula!==undefined){
          expression("Formula",obj.formula,v=>obj.formula=v,false,c.name);
          node(main,"p","The result is read-only and saved with the row. Choose a numeric stored type and decimal places for prices.");
        }
      }
      node(main,"h3","Row conditions");
      for(const [key,label] of [["requiredWhen","Required when"],["visibleWhen","Visible when"],["enabledWhen","Enabled when"]]){
        const line=node(main,"div",null,"rule"),rule=obj[key];
        input(line,label,rule?.field,n=>{
          if(n)obj[key]={field:n,equals:""};else delete obj[key];
          show(c);
        },{list:[["","No condition"],...names.filter(n=>n!==c.name&&(!controls.find(f=>f.name===n&&f.kind==="DataLabel")||fields[n]))]});
        if(!rule)continue;
        const op="equals" in rule?"equals":"atLeast";
        input(line,"Comparison",op,n=>{obj[key]={field:rule.field,[n]:n==="equals"?"":0};show(c)},
          {list:[["equals","Equals"],["atLeast","At least"]]});
        const choices=controls.find(f=>f.name===rule.field)?.choices;
        input(line,"Value",rule[op],v=>rule[op]=v,op==="atLeast"?numeric:choices?.length?{list:[["","Empty"],...choices]}:{});
      }
      if(c.kind==="FilePostBack"){
        const storage=group("Attachment storage","stack");
        const direct=!!obj.storage?.provider;
        if(!nested)input(storage,"Storage provider",obj.storage?(direct?obj.storage.provider:"rules"):"",choice=>{
          if(!choice)delete obj.storage;
          else obj.storage=choice==="rules"?{...c.attachmentRules}:{provider:choice};
          show(c);
        },{list:[["","Names only"],["sharepoint","SharePoint list"],["rules","K2 button rules"]]});
        else input(storage,"Connect attachment rules",!!obj.storage,on=>{
          if(on)obj.storage={...c.attachmentRules};else delete obj.storage;
          show(c);
        },check);
        if(obj.storage){
          if(direct){
            attachmentPicker(obj.storage,{node,action,input,main,view});
            node(main,"p","Apply adds two method bindings to this View. Save the View to activate them. No helper buttons are needed.");
          }
          const box=group("Controls outside the row");
          pick(box,obj.storage,"record","Record key",outputs,"Select a Text Box");
          if(!direct){
            pick(box,obj.storage,"fileName","File name",outputs,"Select a separate Text Box");
            pick(box,obj.storage,"upload","Upload button",buttons).addEventListener("change",()=>{
              if(!obj.storage.upload)delete obj.storage.defer;
              show(c);
            });
            pick(box,obj.storage,"download","Download button",buttons);
          }
          if(!nested&&(direct||obj.storage.upload)){
            edit(storage,obj.storage,"defer","Allow file selection before the first save",check).addEventListener("change",()=>show(c));
            if(obj.storage.defer)node(main,"p","On Create, return the ID to the record key and run Upload pending attachments. On Attachments ready, update the row XML before closing. Keep this View open until the update finishes.");
          }
          edit(storage,obj.storage,"unlink","Allow removing the row link only",check);
          if(!direct)node(main,"p","Give each button one synchronous SmartObject action. Upload takes the record key and this File Attachment and returns the stored name. Download takes the key and name and returns a file to this File Attachment. These helper controls can be hidden.");
          if(!obj.storage.defer)node(main,"p","Save a new record before uploading. Save again to keep the links.");
          node(main,"p","Removing a link or a row leaves its files in storage.");
        }
      }
      if(c.kind==="DropDown"&&c.lookup){
        node(main,"h3","Copy from the selected record");
        node(main,"p","Selecting a record fills the Text Boxes in this row. Clearing the selection clears those fields. Opening an existing row keeps its saved values.");
        const targets=controls.filter(f=>f.kind==="TextBox").map(f=>f.name);
        for(const pair of obj.populate||[]){
          const line=node(main,"div",null,"rule");
          pick(line,pair,"property","SmartObject property",c.properties,"Choose a property");
          pick(line,pair,"target","Row field",targets,"Choose a field");
          action(line,"Remove",()=>{
            obj.populate.splice(obj.populate.indexOf(pair),1);
            if(!obj.populate.length)delete obj.populate;
            show(c);
          },"link");
        }
        if(c.properties.length&&targets.length)action(main,"+ Copy a property",()=>{
          (obj.populate??=[]).push({property:"",target:""});show(c);
        },"secondary");
        else node(main,"p","Connect a SmartObject list and add a Text Box in the same row.");
      }
      if(c.kind==="DropDown"&&!c.lookup){
        const assign=group("Set a value when selection changes");
        input(assign,"Target field",obj.assign?.target,n=>{
          if(n)obj.assign={target:n,values:{}};else delete obj.assign;
          show(c);
        },{list:[["","None"],...controls.filter(x=>x.kind==="TextBox").map(x=>x.name)]});
        if(obj.assign){
          obj.assign.values=Object.assign(Object.create(null),obj.assign.values);
          for(const choice of new Set([...c.choices,...Object.keys(obj.assign.values)]))
            edit(assign,obj.assign.values,choice, {placeholder:"Keep current value"});
        }
      }
    }
    action(main,c.simpleComponent?"Clear component mapping":label?"Use display only":"Use automatic mapping",()=>{delete fields[c.name];show(c)},"link");
  }
  const summedFields=new WeakMap();
  function summary(total){
    node(main,"h2","Total");
    const g=group("Destination");
    edit(g,total,"name","Name").addEventListener("input",()=>{nav.querySelector("[aria-current]").textContent=total.name||"New total"});
    if(!nested||total.output)pick(g,total,"output","Write to View field",nested?[]:outputs);
    if(nested)node(main,"p","Each parent row has its own total. Show it inside the child section.");
    edit(g,total,"show","Show below the header",check);
    input(g,"Calculation",total.count?"count":"sum",mode=>{
      if(mode==="count"){
        summedFields.set(total,total.fields);total.fields=[];total.count=true;
      }else{
        total.fields=summedFields.get(total)||[];delete total.count;
      }
      show(total);
    },{list:[["sum","Sum fields"],["count","Count rows"]]});
    if(!total.count){
      edit(g,total,"integer","Whole number",check);
      const from=group("Sum these fields","checks");
      const available=rowInputs.filter(c=>nativeProduct(c)||fields[c.name]?.product||
        ["System.Double","System.Int32","System.Decimal"].includes(fields[c.name]?.type));
      for(const c of available){
        const name=c.name;
        input(from,name,total.fields.includes(name),v=>{
          if(v&&nativeProduct(c)&&!fields[name]?.formula)mapProduct(c);
          total.fields=v?[...total.fields,name]:total.fields.filter(n=>n!==name);
        },check);
      }
      node(main,"p",available.length?"Choose whole numbers, prices with up to two decimal places, or calculated amounts.":"No numeric fields yet. Select a field on the left, choose Customize field and set Stored type to Number. Then return here to select it.");
    }else node(main,"p","Counts every row in this section, including rows with blank fields.");
    const notice=group("Threshold and balance");
    edit(notice,total,"above","Show message above",numeric);
    edit(notice,total,"message","Message");
    pick(notice,total,"limit","Compare against",outputs.filter(n=>n!==total.output));
    edit(notice,total,"remaining","Remaining label");
    edit(notice,total,"exceeded","Exceeded label");
    action(main,"Remove total",()=>{totals.splice(totals.indexOf(total),1);show("section")},"link");
  }
  function show(page){
    const offset=nav.scrollTop;
    nav.replaceChildren();main.replaceChildren();error.textContent="";
    const item=(key,title)=>{
      const b=action(nav,title,()=>show(key));
      if(key===page)b.setAttribute("aria-current","page");
    };
    item("section","Section");
    node(nav,"h3","Fields");
    for(const c of rowInputs)item(c,c.name);
    if(panels.length)node(nav,"h3","Groups");
    for(const p of panels)item(p,p.table);
    if(actions.length)node(nav,"h3","Actions");
    for(const c of actions)item(c,c.name);
    node(nav,"h3","Rules");
    rules.forEach((r,i)=>item(r,(i+1)+". "+(ruleLabels.find(([v])=>v===r.action)?.[1]||"Rule")));
    action(nav,"+ Add rule",()=>{
      const r={action:"require",field:names[0],when:""};rules.push(r);show(r);
    },"link");
    node(nav,"h3","Totals");
    for(const t of totals)item(t,t.name||"New total");
    action(nav,"+ Add total",()=>{const t={name:"",fields:[],show:true};totals.push(t);show(t)},"link");
    if(page==="section")general();
    else if(panels.includes(page))panelPage(page);
    else if(rules.includes(page))rulePage(page);
    else if(actions.includes(page))method(page);
    else if(rowInputs.includes(page))field(page);
    else summary(page);
    nav.scrollTop=offset;
    main.scrollTop=0;
  }
  show("section");
  try{dialog.showModal()}catch(err){dialog.remove();throw err}
}
