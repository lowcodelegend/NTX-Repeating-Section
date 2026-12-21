// SPDX-License-Identifier: GPL-3.0-only
// Capture only configured native button clicks within the owning K2 View.
function installSaveGuard(marker){
  marker._guard?.abort();
  marker._guard=new AbortController();
  const owner=el=>el.closest(".view,.panel")||el.closest(".root-table")?.parentElement;
  marker.ownerDocument.addEventListener("click",event=>{
    if(!marker.SaveButtons||!marker.isConnected)return;
    const button=event.target.closest?.('[name][role="button"],button[name]');
    if(!button||!marker.SaveButtons.split(";").some(n=>n.trim()===button.getAttribute("name")))return;
    const view=owner(marker);
    if(!view||view!==owner(button))return;
    try{
      if(!marker._checkingSave){
        marker._checkingSave=true;
        try{if(marker.validate?.()===true)return}
        finally{marker._checkingSave=false}
      }
    }catch{
      marker._status.textContent="Unable to validate the repeating section.";
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    if(!marker.validate)marker._status.textContent="The repeating section is still loading.";
    marker._status.setAttribute("role","alert");
    marker._status.focus();
  },{capture:true,signal:marker._guard.signal});
}
// The host owns persistence. All row state belongs to this component instance.
function startRepeater(marker){
  function status(error){
    if(!error&&marker.SaveButtons){
      const view=marker.closest(".view,.panel")||marker.closest(".root-table")?.parentElement;
      const buttons=Array.from(view?.querySelectorAll('[name][role="button"],button[name]')||[]);
      const missing=marker.SaveButtons.split(";").map(n=>n.trim()).filter(n=>n&&buttons.filter(b=>b.getAttribute("name")===n).length!==1);
      if(missing.length)error=Error("Check Save buttons in this View. Missing or ambiguous: "+missing.join(", "));
    }
    marker._status.setAttribute("role",error?"alert":"status");
    marker._status.textContent=error?error.message:"Rows · "+marker._rows.rows.size;
    return !error;
  }
  marker.redraw=()=>{
    marker._loading=true;
    marker._releaseSummaries?.();
    marker._rows?.destroy();
    marker._rows=null;
    marker.validate=()=>false;
    try{
      const schema=marker.RowSchema;
      const codec=new RowCodec(marker._value,schema);
      let update,flushing=false;
      function flush(commit){
        if(marker._uploading||flushing||marker._loading||!marker._rows)return false;
        const {rows,host}=marker._rows;
        try{
          const ordered=orderedRows(marker._rows);
          flushing=true;
          if(schema!==marker.RowSchema)throw Error("Row schema changed. Reload the section before saving.");
          if(ordered.length!==rows.size||ordered.length!==codec.items.children.length||ordered.some(r=>!r))throw Error("Inconsistent row layout.");
          codec.assignChoices(ordered);
          changedMethods(ordered);
          readyRows(ordered);
          const state=codec.present(ordered,!!update);
          if(update)update(state.summaries);
          if(state?.errors.length)throw Error(state.errors.join(". "));
          const xml=codec.serialize(ordered,commit,state?.calculation);
          if(!status())return false;
          if(xml!==marker._value){
            marker._value=xml;
            starterChanged(marker,"Value");
            marker.dispatchEvent(new Event("Changed"));
          }
          return marker._rows?.host===host&&marker._value===xml;
        }catch(error){status(error);return false}finally{flushing=false}
      }
      marker._rows=mount(marker,codec,()=>flush(false),tableLayout(marker));
      update=connectSummaries(marker,codec,()=>flush(false));
      if(update)update(codec.present(marker._rows.rows,true).summaries);
      marker.validate=()=>flush(true);
      status();
    }catch(error){status(error)}
    finally{marker._loading=false}
  };
  marker.redraw();
}
