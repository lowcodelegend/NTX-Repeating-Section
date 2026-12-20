// SPDX-License-Identifier: GPL-3.0-only
// K2 stores the settings on the marker. The dialog edits a private draft.
function templateInfo(view,wrapper){
  const get=(el,key)=>view.ViewDesigner._getControlPropertyValue(el.id,key);
  const name=el=>get(el,"ControlName");
  const type=el=>el.getAttribute("controltype");
  const items=Array.from(wrapper.parentElement.children).filter(el=>el.matches(".controlwrapper"));
  const rest=items.slice(items.indexOf(wrapper)+1);
  const table=rest.find(el=>type(el)==="Table");
  if(table&&rest.length!==1)throw Error("Place all template controls inside the Table.");
  const controls=(table?Array.from(table.querySelectorAll(".controlwrapper")):rest)
    .filter(el=>type(el)!=="Label").map(el=>{
      const kind=type(el),data=(get(el,"DataType")||"").toLowerCase();
      const widget={TextBox:"SFCTextBox",DataLabel:"SFCLabel",TextArea:"textbox"}[kind];
      if(!widget&&!["Calendar","DropDown"].includes(kind))throw Error("Unsupported template control: "+kind);
      const expr=get(el,"ControlExpression");
      const expression=Array.from(view.viewDefinitionXML.querySelectorAll("Expression")).find(e=>e.getAttribute("ID")===expr);
      const product=Array.from(expression?.querySelectorAll("Multiply > Item")||[],x=>x.getAttribute("SourceName"));
      const choices=kind==="DropDown"?JSON.parse(get(el,"FixedListItems")||"[]").map(x=>String(x.value)):[];
      const inferred=kind==="Calendar"?"System.DateTime":data==="number"?"System.Int32":data==="decimal"?"System.Double":"System.String";
      if(!name(el))throw Error("Name each row control in Designer first.");
      return {name:name(el),kind,widget,inferred,product,choices};
    });
  const peers=Array.from(view.element[0].querySelectorAll(".controlwrapper")).filter(el=>!table?.contains(el)&&!rest.includes(el));
  const outside=kind=>peers.filter(el=>type(el)===kind).map(name).filter(Boolean);
  return {controls,outputs:outside("TextBox"),buttons:outside("Button")};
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

function openSettings(marker,wrapper,view,{controls,outputs,buttons}){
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
  const totals=draft.summaries||[];
  if(!Array.isArray(totals)||totals.some(t=>!t||!Array.isArray(t.fields))||
    Object.values(fields).some(f=>typeof f!=="string"&&(!f||typeof f!=="object"||Array.isArray(f))))
    throw Error("Check the field or total definitions in Row schema.");
  const saves=new Set(originalButtons.split(";").map(n=>n.trim()).filter(Boolean));
  const names=controls.map(c=>c.name);
  const infer=c=>{
    const result={key:c.name.replace(/\s+/g,"_"),type:c.inferred};
    if(c.inferred==="System.Double")result.scale=2;
    return result;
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
      const schema=Object.keys(draft).length?JSON.stringify(draft):"";
      const codec=new RowCodec("",schema);
      if(controls.length)codec.configure(controls);
      else if(totals.length||draft.fields)throw Error("Add the missing row controls first.");
      for(const total of totals)for(const key of ["output","limit"])
        if(total[key]&&!outputs.includes(total[key]))throw Error("Check the host field for "+total.name);
      for(const name of saves)if(!buttons.includes(name))throw Error("Check the save button named "+name);
      applySettings(view,wrapper,[["RowSchema",original,schema],["SaveButtons",originalButtons,[...saves].join("; ")]]);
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
    node(main,"p","Set the minimum to 0 to allow an empty section. Leave the maximum blank for no row limit.");
    const unmapped=controls.filter(c=>c.kind!=="DataLabel"&&!Object.hasOwn(fields,c.name));
    if(unmapped.length){
      const g=group("Automatic fields","stack");
      action(g,"Use K2 types for "+unmapped.length+" unmapped field"+(unmapped.length===1?"":"s"),()=>{
        for(const c of unmapped)fields[c.name]=infer(c);
        show("section");
      },"secondary");
      node(main,"p","Review the suggested types before applying. Keep inherited types when existing records use different XML types.");
    }
    const save=group("Validate before saving","stack");
    for(const name of new Set([...buttons,...saves]))
      input(save,name+(buttons.includes(name)?"":" (missing)"),saves.has(name),v=>v?saves.add(name):saves.delete(name),check);
    node(main,"p",buttons.length?"Choose the buttons in this View that save the record. Leave load and cancel actions unchecked.":"Add native save buttons to the View to enable validation on click.");
    if(!controls.length)node(main,"p","Drop native editors into the template, then reopen Configure.");
    for(const name of Object.keys(fields).filter(n=>!names.includes(n))){
      const row=group("Missing field · "+name);
      action(row,"Remove mapping",()=>{delete fields[name];show("section")});
    }
  }
  function field(c){
    node(main,"h2",c.name);
    node(main,"p",c.kind+" · "+c.inferred.slice(7));
    const calculated=c.kind==="DataLabel";
    const defaultKey=c.name.replace(/\s+/g,"_");
    if(!Object.hasOwn(fields,c.name)){
      const g=group(calculated?"Display only":"Automatic mapping");
      node(main,"p",calculated?"To save a calculated value, use a native multiplication expression.":"XML field name: "+defaultKey+". Existing types are inherited from the XML.");
      const product=c.product;
      if(!calculated||product.length===2){
        action(g,calculated?"Map calculated value":"Customize field",()=>{
          fields[c.name]=calculated?{key:defaultKey,type:"System.Double",product}:infer(c);
          if(calculated)for(const name of product){
            const source=controls.find(f=>f.name===name);
            if(source&&!fields[name])fields[name]=infer(source);
          }
          show(c);
        },"secondary");
      }
      return;
    }
    if(typeof fields[c.name]==="string"){
      node(main,"p","Current XML name: "+fields[c.name]);
      action(main,"Customize field",()=>{fields[c.name]={key:fields[c.name]};show(c)},"secondary");
      return;
    }
    const obj=fields[c.name],g=group("Field mapping");
    edit(g,obj,"caption","Display label",{placeholder:c.name});
    edit(g,obj,"key","XML field name");
    if(c.kind!=="Calendar"&&!calculated)pick(g,obj,"type","Stored type",[
      ["System.String","Text"],["System.Int32","Whole number"],["System.Double","Number"],["System.Decimal","Decimal"]
    ],"Inherit from XML").addEventListener("change",()=>show(c));
    if(!calculated)edit(g,obj,"default","Default value");
    const flags=group("Validation","checks");
    if(!calculated){
      edit(flags,obj,"required","Always required",check);
      edit(flags,obj,"unique","Unique across rows",check);
      edit(flags,obj,"singleLine","Single line",check);
    }
    edit(flags,obj,"allowMissing","Allow older rows without this field",check);
    if(calculated){
      node(main,"p","Native calculation: "+(obj.product||[]).join(" × "));
      const style=group("Highlight");
      edit(style,obj,"highlightAt","At or above",numeric);
      edit(style,obj,"notice","Message");
    }else{
      if(c.kind==="TextBox"&&(["System.Double","System.Decimal","System.Int32"].includes(obj.type||c.inferred)||obj.min!=null||obj.max!=null||obj.scale!=null)){
        const range=group("Number limits","three");
        edit(range,obj,"min","Minimum",numeric);edit(range,obj,"max","Maximum",numeric);
        edit(range,obj,"scale","Decimal places",whole);
      }
      node(main,"h3","Row conditions");
      for(const [key,label] of [["requiredWhen","Required when"],["visibleWhen","Visible when"],["enabledWhen","Enabled when"]]){
        const line=node(main,"div",null,"rule"),rule=obj[key];
        input(line,label,rule?.field,n=>{
          if(n)obj[key]={field:n,equals:""};else delete obj[key];
          show(c);
        },{list:[["","No condition"],...names.filter(n=>n!==c.name&&(!controls.find(f=>f.name===n&&f.kind==="DataLabel")||fields[n]?.product))]});
        if(!rule)continue;
        const op="equals" in rule?"equals":"atLeast";
        input(line,"Comparison",op,n=>{obj[key]={field:rule.field,[n]:n==="equals"?"":0};show(c)},
          {list:[["equals","Equals"],["atLeast","At least"]]});
        const choices=controls.find(f=>f.name===rule.field)?.choices;
        input(line,"Value",rule[op],v=>rule[op]=v,op==="atLeast"?numeric:choices?.length?{list:[["","Empty"],...choices]}:{});
      }
      if(c.kind==="DropDown"){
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
    action(main,calculated?"Use display only":"Use automatic mapping",()=>{delete fields[c.name];show(c)},"link");
  }
  function summary(total){
    node(main,"h2","Total");
    const g=group("Destination");
    edit(g,total,"name","Name").addEventListener("input",()=>{nav.querySelector("[aria-current]").textContent=total.name||"New total"});
    pick(g,total,"output","Write to View field",outputs);
    edit(g,total,"show","Show below the header",check);
    edit(g,total,"integer","Whole number",check);
    const from=group("Sum these fields","checks");
    for(const name of names.filter(n=>fields[n]?.product||["System.Double","System.Int32","System.Decimal"].includes(fields[n]?.type)))
      input(from,name,total.fields.includes(name),v=>{total.fields=v?[...total.fields,name]:total.fields.filter(n=>n!==name)},check);
    node(main,"p","Choose mapped whole numbers, prices with up to two decimal places, or calculated amounts.");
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
    for(const c of controls)item(c,c.name);
    node(nav,"h3","Totals");
    for(const t of totals)item(t,t.name||"New total");
    action(nav,"+ Add total",()=>{const t={name:"",fields:[],show:true};totals.push(t);show(t)},"link");
    if(page==="section")general();
    else if(controls.includes(page))field(page);
    else summary(page);
    nav.scrollTop=offset;
    main.scrollTop=0;
  }
  show("section");
  try{dialog.showModal()}catch(err){dialog.remove();throw err}
}
