// SPDX-License-Identifier: GPL-3.0-only
function orderedRows(section){
  const byRow=new Map(Array.from(section.rows,r=>[r.row,r]));
  const rows=Array.from(section.host.children).filter(el=>el.hasAttribute("data-line")).map(el=>byRow.get(el));
  if(rows.length!==byRow.size||rows.some(r=>!r))throw Error("Inconsistent row layout.");
  return rows;
}
function readyRows(rows){
  for(const row of rows)for(const f of row.fields){
    if(f.problem)throw Error(f.problem);
    if(f.pending||f.behavior?._isResolving)throw Error("Loading "+f.name+"…");
    if(f.currentFilter&&!f.currentFilter())throw Error("Check the shared filter for "+f.name+" before saving.");
    if(f.unavailable&&readEditor(f)===f.unavailable)throw Error("Replace the unavailable selection in "+f.def.getAttribute("Name")+".");
    if(f.check)f.check();
  }
}
function nestedSection(c,f,notify){
  const template=c.el,marker=f.el;
  marker._nested=true;
  for(const key of ["IsReadOnly","IsVisible","IsEnabled","TabIndex"])marker[key]=template[key];
  f.section=()=>section;
  marker._status=document.createElement("div");
  marker._status.setAttribute("role","status");
  marker.append(marker._status);
  c.layout??=tableLayout(template);
  if(!c.layout)throw Error("Add a Table to the inner repeating section "+c.name+".");
  let section,codec,totals,value,changed=false,loading=true;
  const status=message=>{
    marker._status.setAttribute("role",message?"alert":"status");
    marker._status.textContent=message||"Rows · "+section.rows.size;
  };
  const update=()=>{
    if(loading||!section?.host.isConnected)return;
    changed=true;
    notify();
  };
  f.set=raw=>{
    value=raw;
    codec=new RowCodec(raw,template.RowSchema);
    if(codec.summaries.some(s=>s.output))throw Error("A nested total cannot overwrite a shared View field.");
    section=mount(marker,codec,update,c.layout);
    totals=connectSummaries(marker,codec,update);
    if(totals)totals(codec.present(section.rows,true).summaries);
    loading=false;
    status();
  };
  // Rendering an outer rule must never destroy a blank, required child
  // before the user can edit it. Validate children during the save check.
  f.read=()=>value;
  f.check=()=>{
    if(!section)throw Error("Waiting for "+c.name+".");
    try{
      const rows=orderedRows(section);
      codec.assignChoices(rows);
      changedMethods(rows);
      readyRows(rows);
      const state=codec.present(rows,!!codec.summaries.length);
      if(totals)totals(state.summaries);
      if(state?.errors.length)throw Error(state.errors.join(". "));
      const xml=codec.serialize(rows,true,state?.calculation);
      status();
      value=!changed&&f.original?f.original:xml;
    }catch(error){
      status(error.message);
      throw Error(c.name+" — "+error.message);
    }
  };
  f.release=()=>{marker._releaseSummaries?.();section?.destroy()};
}
