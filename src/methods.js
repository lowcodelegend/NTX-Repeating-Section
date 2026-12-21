// SPDX-License-Identifier: GPL-3.0-only
// Execute only an enabled, explicitly authored K2 rule. The platform owns
// authentication, the method, parameter types and result conversion.
function localControl(anchor,name,type){
  const scope=anchor.closest(".view,.panel")||anchor.closest(".root-table")?.parentElement;
  const matches=Array.from(scope?.querySelectorAll("[name]")||[]).filter(el=>
    el.getAttribute("name")===name&&!el.closest(".rsx-native-rows")&&
    (el.closest(".view,.panel")||el.closest(".root-table")?.parentElement)===scope&&
    _runtimeControllerFindObject({controlID:el.id})?.getAttribute("Type")===type);
  if(matches.length!==1)throw Error("Expected one "+type+" in this View for "+name+".");
  return matches[0];
}
function singleMethod(event){
  const a=event?.querySelector("Action");
  return a&&event.getAttribute("Type")==="User"&&event.getAttribute("IsEnabled")!=="false"&&
    event.getAttribute("SourceType")==="Control"&&event.querySelector("Name")?.textContent==="OnClick"&&
    event.querySelectorAll("Handler").length===1&&event.querySelectorAll("Action").length===1&&
    !event.querySelector("Condition")&&a.getAttribute("ExecutionType")==="Synchronous"&&
    a.getAttribute("Type")==="Execute"&&a.hasAttribute("ObjectID")&&a.hasAttribute("Method")&&a;
}
function buttonMethod(button,inputs,output){
  const events=Array.from(formBindingXml.querySelectorAll("Event")).filter(e=>
    e.getAttribute("SourceID")===button.id&&e.querySelector("Name")?.textContent==="OnClick");
  const a=events.length===1&&singleMethod(events[0]);
  const params=Array.from(a?.querySelectorAll?.("Parameter")||[]);
  const result=a&&a.querySelector("Result");
  if(!a||params.length!==inputs.length||!inputs.every(id=>params.some(p=>p.getAttribute("SourceType")==="Control"&&
     p.getAttribute("TargetType")==="ObjectProperty"&&p.getAttribute("SourceID")===id))||
     a.querySelectorAll("Result").length!==1||result.getAttribute("TargetType")!=="Control"||
     result.getAttribute("SourceType")!=="ObjectProperty"||result.getAttribute("TargetID")!==output)
    throw Error("Check the input and output mappings on "+button.getAttribute("name")+".");
  return button;
}
function invokeMethod(id,timeout=25000){
  if(typeof handleEvent!=="function")throw Error("K2 rule execution is unavailable.");
  const task=handleEvent(id,"Control","OnClick");
  return confirmedMethod(task,timeout);
}
function confirmedMethod(task,timeout){
  if(!task||typeof task.then!=="function")throw Error("K2 could not start the rule.");
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{
      const error=Error("K2 did not confirm the operation. Check the record and reload.");
      error.uncertain=true;reject(error);
    },timeout);
    task.then(data=>{clearTimeout(timer);resolve(data)},()=>{clearTimeout(timer);reject(Error("K2 did not complete the rule. Check the record."))});
  });
}


// Row action mappings use the rule as saved by Designer. Only control IDs
// local to the row can be inputs or outputs of this action.
function rowMethods(controls,bindings,codec){
  const methods=[];
  const targets=new Set(codec.targets);
  for(const c of controls.filter(f=>f.kind==="Button")){
    const events=bindings.filter(e=>e.getAttribute("SourceID")===c.id);
    const event=events.length===1&&events[0],a=event&&singleMethod(event);
    if(!a)throw Error("Give "+c.name+" one synchronous SmartObject action on Click.");
    const field=id=>controls.find(f=>f.id===id);
    const inputs=Array.from(a.querySelectorAll("Parameter"),p=>{
      const from=field(p.getAttribute("SourceID"));
      if(!from||p.getAttribute("SourceType")!=="Control"||!["ObjectProperty","MethodParameter"].includes(p.getAttribute("TargetType"))||
         ![undefined,"TextBox","DropDown","Calendar","CheckBox","RadioButtonList","Picker"].includes(from.kind)||
         !codec.columns.some(x=>x.name===from.name&&!x.product))
        throw Error("Use row inputs on "+c.name+".");
      return {name:from.name,required:p.getAttribute("IsRequired")==="true"};
    });
    const outputs=Array.from(a.querySelectorAll("Result"),r=>{
      const to=field(r.getAttribute("TargetID"));
      if(!to||r.getAttribute("SourceType")!=="ObjectProperty"||r.getAttribute("TargetType")!=="Control"||
          !["SFCTextBox","textbox"].includes(to.widget)||inputs.some(x=>x.name===to.name)||targets.has(to.name)||
          codec.actions.some(x=>x.when===to.name)||codec.columns.some(x=>x.name===to.name&&x.formula))
        throw Error("Return the results of "+c.name+" to separate row Text Boxes or Text Areas.");
      targets.add(to.name);
      return to.name;
    });
    const trigger=codec.actions.find(x=>x.button===c.name)?.when;
    if(!inputs.length||!outputs.length||trigger&&!inputs.some(x=>x.name===trigger))
      throw Error("Choose row inputs and outputs on "+c.name+". Include its automatic trigger as an input.");
    methods.push({c,event,inputs,outputs,trigger});
  }
  return methods;
}
function connectMethods(methods,row,codec,notify){
  const field=n=>row.fields.find(f=>f.name===n);
  for(const {c,inputs,outputs,trigger} of methods){
    const f=field(c.name),source=trigger&&field(trigger),message=node("small");
    f.box.append(message);
    message.style.cssText="display:block;line-height:1.5;color:#234760;overflow-wrap:anywhere";
    message.setAttribute("role","status");
    const values=()=>inputs.map(i=>codec.read(field(i.name)));
    const label=f.el.textContent;
    const owner=$(c.el).data("sfc-SFCButton");
    const run=async()=>{
      if(f.pending||f.uncertain||!f.el.isConnected||f.el.closest("[inert],[data-ntx-review]"))return;
      const opt=owner?.options;
      if(!opt||opt.isEnabled===false||opt.isParentEnabled===false||opt.isReadOnly||opt.isParentReadOnly){
        f.problem=c.name+" is disabled.";message.textContent=f.problem;notify();return;
      }
      f.pending=true;f.problem="";
      row.row.inert=true;f.el.setAttribute("aria-busy","true");
      try{
        const args=values();
        if(inputs.some((i,k)=>i.required&&!args[k].trim()))throw Error("Complete the inputs for "+label+".");
        message.textContent="Working…";
        await invokeMethod(f.def.getAttribute("ID"));
        if(!row.row.isConnected)return;
        if(values().some((v,k)=>v!==args[k]))throw Error("The inputs changed. Run "+label+" again.");
        message.textContent="Updated";
      }catch(error){
        if(error.uncertain){f.uncertain=true;f.el.disabled=true}
        f.problem=error.message;message.textContent=f.problem;
      }finally{
        f.pending=false;f.el.removeAttribute("aria-busy");row.row.inert=false;
        if(row.row.isConnected)notify();
      }
    };
    f.el.onclick=run;
    if(!source)continue;
    let last=source.initial??source.original;
    f.onEdit=()=>{
      if(source.pending||f.pending||f.uncertain||row.row.closest("[inert],[data-ntx-review]")||!row.row.isConnected)return;
      const next=codec.read(source);
      if(last===next)return;
      last=next;
      for(const n of outputs)setEditor(field(n),"");
      if(!next){
        f.problem="";message.textContent="";
      }else run();
    };
  }
}
function changedMethods(rows){
  for(const row of rows)for(const f of row.fields)f.onEdit?.();
}
