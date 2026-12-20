// SPDX-License-Identifier: GPL-3.0-only
// Treat one native Designer table as inert layout. Instantiate only its leaf controls.
function tableLayout(marker) {
  const problem=text=>{throw Error("Table template: "+text)};
  const siblings=Array.from(marker.parentElement.children);
  const after=siblings.slice(siblings.indexOf(marker)+1).filter(el=>!el.matches('input[type="hidden"]'));
  const selector=".SourceCode-Forms-Controls-Web-Table.Grid-Layout";
  const table=after.find(el=>el.matches(selector));
  if(!table)return null;
  if(after.length!==1||table.querySelector(selector))problem("use one table after the marker, with no nested tables or adjacent controls.");
  const cells=Array.from(table.children);
  if(!cells.length||cells.some(c=>!c.matches('.editor-cell[layouttype="cell"]')))problem("unrecognized K2 grid.");
  const fields=[], placements=[];
  const position=c=>[Number(c.getAttribute("row")),Number(c.getAttribute("col"))];
  cells.sort((a,b)=>position(a)[0]-position(b)[0]||position(a)[1]-position(b)[1]);
  for(const cell of cells){
    const entries=[];
    for(const el of cell.children){
      if(el.id.endsWith("_AccessibilityLabel")||el.matches('input[type="hidden"]'))continue;
      if(el.matches(".dropdown-box")&&el.previousElementSibling?.id===el.id+"_DropDown")continue;
      const def=el.id&&_runtimeControllerFindObject({controlID:el.id});
      if(def&&def.getAttribute("Type")==="Label"){
        entries.push({text:el.textContent});
      }else{
        fields.push(el);entries.push({field:el});
      }
    }
    placements.push({cell,entries});
  }
  const display=table.style.display,priority=table.style.getPropertyPriority("display");
  function render(r,controls){
    // Keep K2 grid tracks and styles. Never copy IDs, event handlers or widget state.
    const grid=document.createElement("div");
    grid.dataset.templateGrid="true";
    grid.style.cssText=table.style.cssText;
    Object.assign(grid.style,{display:"grid",flex:"1 0 100%",width:"100%",minWidth:"0",order:"6",overflowX:"auto",rowGap:"6px"});
    const boxes=new Map(controls.map((c,i)=>[c.el,r.fields[i].el.parentElement]));
    for(const {cell,entries} of placements){
      const slot=document.createElement("div");
      slot.style.cssText=cell.style.cssText;
      slot.dataset.cell=position(cell).join(",");
      slot.style.minWidth="0";
      slot.style.padding||="4px 8px";
      for(const entry of entries){
        if(entry.field){
          const box=boxes.get(entry.field);
          box.style.removeProperty("order");slot.append(box);
        }else{
          const literal=document.createElement("span");literal.textContent=entry.text;slot.append(literal);
        }
      }
      grid.append(slot);
    }
    r.row.append(grid);
    const tracks=grid.style.gridTemplateColumns;
    const heights=grid.style.gridTemplateRows;
    const positions=Array.from(grid.children,c=>[c,c.style.gridColumn,c.style.gridRow]);
    let stacked;
    const arrange=()=>{
      const compact=grid.clientWidth<520;
      if(compact===stacked)return;
      stacked=compact;
      grid.style.gridTemplateColumns=compact?"minmax(0,1fr)":tracks;
      grid.style.gridTemplateRows=compact?"none":heights;
      for(const [cell,col,row] of positions){
        cell.style.gridColumn=compact?"auto":col;
        cell.style.gridRow=compact?"auto":row;
      }
    };
    r.resize=new ResizeObserver(arrange);
    r.resize.observe(grid);
  }
  return {fields,render,hide(){table.style.setProperty("display","none","important")},
    restore(){table.style.setProperty("display",display,priority)}};
}
