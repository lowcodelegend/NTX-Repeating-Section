// SPDX-License-Identifier: GPL-3.0-only
// Outputs are local to the owning View. No data service, navigation or save calls.
function connectSummaries(marker,codec,refresh){
  if(!codec.summaries.length)return;
  const view=marker.closest(".view,.panel")||marker.closest(".root-table")?.parentElement;
  const listeners=new AbortController(),original=new Map();
  const find=name=>{
    const inputs=Array.from(view?.querySelectorAll("input[name]")||[]).filter(el=>
      el.name===name&&!el.closest(".rsx-native-rows")&&$(el).data("sfc-SFCTextBox"));
    if(inputs.length!==1)throw Error("Expected one numeric text box in this View: "+name);
    return inputs[0];
  };
  const bindings=codec.summaries.map(def=>({
    output:def.output?find(def.output):null,limit:def.limit?find(def.limit):null
  }));
  const summary=document.createElement("div");
  summary.setAttribute("role","status");
  summary.style.cssText="font:600 14px/1.6 Segoe UI,sans-serif;color:#234760;overflow-wrap:anywhere";
  marker._status.after(summary);
  marker._releaseSummaries=()=>{
    listeners.abort();
    for(const [input,value] of original)input.readOnly=value;
    summary.remove();
    marker._releaseSummaries=null;
  };
  for(const {output,limit} of bindings){
    if(output){
      original.set(output,output.readOnly);
      output.readOnly=true;
    }
    if(limit)for(const type of ["change","input","blur"])limit.addEventListener(type,refresh,{signal:listeners.signal});
  }
  return values=>{
    const parts=[];
    values.forEach(({def,value},i)=>{
      const {output,limit}=bindings[i];
      const text=(value/100).toFixed(def.integer||def.count?0:2);
      if(output){
        const box=$(output);
        output.readOnly=true;
        if(String(box.SFCTextBox("option","text")).replaceAll(",","")!==text)
          box.SFCTextBox("option","text",text);
      }
      if(def.show)parts.push(def.name+" "+text);
      if(def.above!==undefined&&value>def.above*100)parts.push(def.message||def.name+" "+text);
      if(limit){
        const raw=String($(limit).SFCTextBox("option","text")??"").trim().replaceAll(",","");
        if(!/^-?\d+(\.\d{1,2})?$/.test(raw))return;
        const delta=Math.round(Number(raw)*100)-value;
        if(!Number.isSafeInteger(delta))return;
        parts.push((delta<0?def.exceeded||"Over by":def.remaining||"Remaining")+" "+(Math.abs(delta)/100).toFixed(2));
      }
    });
    const label=parts.join("  ·  ");
    if(summary.textContent!==label)summary.textContent=label;
    summary.hidden=!label;
  };
}
