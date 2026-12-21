// SPDX-License-Identifier: GPL-3.0-only
// Compile once per template. Calculations run in dependency order for the
// whole section so totals include every row, including rows below this one.
class RowLogic {
  constructor(codec,controls){
    this.codec=codec;
    const cols=new Map(codec.columns.map(c=>[c.name,c]));
    const pending=new Map(),visiting=new Set();
    this.order=[];this.external=new Set();this.effects=new Map();
    const parse=(text,label)=>{
      try{
        const result=parseFormula(text,cols);
        for(const name of result.external){
          if(codec.summaries.some(s=>s.output===name))throw Error(name+" is a total output.");
          this.external.add(name);
        }
        return result;
      }catch(error){throw Error(label+" — "+error.message)}
    };
    for(const c of codec.columns)if("formula" in c){
      if(!controls.some(x=>x.name===c.name&&["SFCTextBox","SFCLabel"].includes(x.widget))||codec.targets.has(c.name)||
         codec.actions.some(a=>a.when===c.name)||c.product||codec.columns.some(x=>x.product?.includes(c.name))||
         c.default!==undefined)throw Error("Use a separate Text Box or Data Label with no default for "+c.name+".");
      pending.set(c.name,parse(c.formula,c.name));
    }
    const add=name=>{
      if(!pending.has(name))return;
      if(visiting.has(name))throw Error("Circular calculation involving "+name+".");
      visiting.add(name);
      const parsed=pending.get(name);
      for(const input of parsed.local)add(input);
      this.order.push({column:cols.get(name),expression:parsed.root});
      pending.delete(name);visiting.delete(name);
    };
    for(const key of pending.keys())add(key);
    this.rules=codec.rules.map((r,i)=>{
      const label="Rule "+(i+1),col=cols.get(r?.field);
      const panel=codec.groupNames.has(r?.field)&&["hide","disable","highlight"].includes(r?.action);
      if(!r||typeof r!=="object"||Object.keys(r).some(k=>!["when","action","field","message"].includes(k))||
         !["require","hide","disable","highlight","reject","rejectSection"].includes(r.action)||
         r.action!=="rejectSection"&&!col&&!panel||r.message!==undefined&&typeof r.message!=="string"||
         r.action.startsWith("reject")&&!r.message?.trim()||col?.formula&&["require","disable"].includes(r.action))
        throw Error(label+" — choose a field, action and any required message.");
      const parsed=parse(r.when,label);
      if(r.action==="rejectSection"){
        const ungrouped=node=>node.field||node.op==="ROW"||!node.aggregate&&node.args?.some(ungrouped)||
          ["SUMIF","COUNTIF"].includes(node.op)&&ungrouped(node.args.at(-1))||node.op==="DUPLICATE";
        if(ungrouped(parsed.root))throw Error(label+" — use aggregates or a View value for the section.");
      }else{
        if(!this.effects.has(r.field))this.effects.set(r.field,new Set());
        this.effects.get(r.field).add(r.action);
      }
      return {...r,label,expression:parsed.root};
    });
  }
  calculate(rows){
    const codec=this.codec,errors=[];
    const values=rows.map(r=>{
      const v=new Map();
      for(const c of codec.columns)if(!c.product&&!c.formula)
        v.set(c.name,codec.read(r.fields.find(f=>f.name===c.name)));
      for(const c of codec.columns)if(c.product)
        v.set(c.name,(codec.productCents(...c.product.map(n=>v.get(n)))/100).toFixed(2));
      return v;
    });
    const evaluate=formulaReader(codec.columns,values,key=>this.readView(key));
    const results=new Map(rows.map((row,i)=>[row,{values:values[i],effects:new Map()}]));
    for(const {column:c,expression} of this.order){
      for(let i=0;i<rows.length;i++){
        let text="";
        try{
          const value=evaluate(expression,i);
          if(c.type==="System.String")text=formulaText(value);
          else if(value!==""){
            const amount=Amount.from(value);
            if(c.type==="System.Int32"&&amount.d!==1n)throw Error("Expected a whole number.");
            text=amount.fixed(c.type==="System.Int32"?0:c.scale??2);
          }
        }catch(error){errors.push((c.caption||c.name)+" on row "+(i+1)+" — "+error.message)}
        values[i].set(c.name,text);
      }
    }
    for(const rule of this.rules){
      const section=rule.action==="rejectSection";
      for(let i=0;i<(section?1:rows.length);i++){
        try{
          if(!truth(evaluate(rule.expression,i)))continue;
          if(section){errors.push(rule.message);continue}
          const {effects}=results.get(rows[i]),state=effects.get(rule.field)||{};
          effects.set(rule.field,state);
          state[rule.action]=true;
          if(rule.action==="reject")errors.push(rule.message+" (row "+(i+1)+")");
          if(rule.message&&["highlight","reject"].includes(rule.action))state.message=rule.message;
        }catch(error){errors.push(rule.label+(section?"":" on row "+(i+1))+" — "+error.message)}
      }
    }
    return {results,errors};
  }
  displayGroups(row,result){
    for(const [name,panel] of row.groups||[]){
      const effect=result.effects.get(name)||{};
      panel.hidden=!!effect.hide;panel.inert=!!effect.disable;
      panel.setAttribute("aria-disabled",String(!!effect.disable));
      panel.style.opacity=effect.disable?"0.6":"";
      panel.style.backgroundColor=effect.highlight?"#ffe3a3":"";
      let note=panel.querySelector(":scope > [data-note]");
      if(!note&&effect.message){
        note=node("div");note.dataset.note="";note.style.padding="4px 8px";panel.append(note);
      }
      if(note){note.hidden=!effect.message;note.textContent=effect.message||""}
    }
  }
  display(f,c,value,box,effect){
    if(c.formula){
      f.calculated=true;f.el.readOnly=true;f.el.setAttribute("aria-readonly","true");
      if(this.codec.read(f)!==value){
        if(f.widget==="SFCLabel")executeControlFunction(f.def,"SetValue",new PopulateObject(null,value,f.def.getAttribute("ID")));
        else $(f.el).SFCTextBox("option","text",value);
      }
    }
    if(this.effects.get(c.name)?.has("highlight")||this.effects.get(c.name)?.has("reject")){
      box.style.backgroundColor=effect.reject?"#ffe1db":effect.highlight?"#ffe3a3":"";
      if(!f.ruleMessage){
        f.ruleMessage=node("div");
        f.ruleMessage.style.cssText="font:600 12px Segoe UI;color:#843914;padding:4px";
        box.append(f.ruleMessage);
      }
      f.ruleMessage.hidden=!effect.message;
      f.ruleMessage.textContent=effect.message||"";
    }
  }
}

// View references are read-only. Never resolve by a global name when the
// same View is used more than once on a Form.
function connectRowLogic(marker,codec,refresh){
  const logic=codec.logic;
  if(!logic?.external.size)return;
  const bound=new Map(),off=[];
  const owner=marker.id.split("_")[0]+"_";
  const scope=marker.closest(".view,.panel")||marker.closest(".root-table")?.parentElement;
  for(const key of logic.external){
    const find=Array.from(viewControllerDefinition.querySelectorAll("Control")).filter(def=>
      def.getAttribute("Name")===key&&def.getAttribute("ID")?.startsWith(owner)&&
      ["TextBox","DropDown","CheckBox"].includes(def.getAttribute("Type")));
    const def=find[0],id=def?.getAttribute("ID"),kind=def?.getAttribute("Type");
    const el=kind==="TextBox"?document.getElementById(id):id&&$find(id)?.get_element();
    if(find.length!==1||!el||!scope?.contains(el)||el.closest(".rsx-native-rows")||nestedTemplate(el))
      throw Error("Choose a View input outside the repeating section for "+key+".");
    bound.set(key,{el,def,kind});
  }
  logic.readView=key=>{
    const f=bound.get(key);
    if(f.kind==="TextBox")return String($(f.el).SFCTextBox("option","text")??"");
    const value=readEditor(f);
    return f.kind==="CheckBox"?checkedText(value):value;
  };
  for(const {el} of bound.values()){
    const events="input.ntxRule blur.ntxRule change.ntxRule";
    $(el).on(events,refresh);
    off.push(()=>$(el).off(events,refresh));
  }
  return ()=>off.forEach(fn=>fn());
}
