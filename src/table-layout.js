// SPDX-License-Identifier: GPL-3.0-only
function gridSelector(){return ".SourceCode-Forms-Controls-Web-Table.Grid-Layout"}
function nestedTemplate(marker){
  for(let grid=marker.closest(gridSelector());grid;grid=grid.parentElement?.closest(gridSelector())){
    if(Array.from(grid.parentElement.children).some(e=>e!==marker&&e.matches("rsx-table-rows")))return true;
  }
  return false;
}
// A read-only Hyperlink is template content. A new anchor avoids copying
// widget IDs, editing handlers or markup stored by the K2 designer.
function staticLink(el,def,source){
  const problem=()=>{throw Error("Use a read-only Hyperlink with fixed text and an HTTP or HTTPS URL in the row Table.")};
  if(def?.getAttribute("Type")!=="Hyperlink"||def.hasAttribute("FieldID")||def.hasAttribute("ExpressionID")||
     !source?._isReadOnly||!source._url||!el.textContent.trim())problem();
  let url;
  try{url=new URL(source._url,el.ownerDocument.baseURI)}catch{problem()}
  if(!["http:","https:"].includes(url.protocol)||url.username||url.password)problem();
  return {text:el.textContent,href:url.href,blank:source._target==="_blank",style:el.style.cssText,
    hidden:source._isVisible===false,disabled:source._isEnabled===false,title:el.title};
}
function tableLayout(marker) {
  const problem=text=>{throw Error("Table template: "+text)};
  const siblings=Array.from(marker.parentElement.children);
  const after=siblings.slice(siblings.indexOf(marker)+1).filter(el=>!el.matches('input[type="hidden"]'));
  const selector=gridSelector();
  const table=after.find(el=>el.matches(selector));
  if(!table)return null;
  if(after.length!==1)problem("use one Table after the marker, without adjacent controls.");
  const fields=[],groups=[],sections=new Map();
  const position=c=>[Number(c.getAttribute("row")),Number(c.getAttribute("col"))];
  function read(grid){
    const cells=Array.from(grid.children);
    if(!cells.length||cells.some(c=>!c.matches('.editor-cell[layouttype="cell"]')))problem("unrecognized K2 grid.");
    cells.sort((a,b)=>position(a)[0]-position(b)[0]||position(a)[1]-position(b)[1]);
    const placements=cells.map(cell=>{
      const entries=[];
      let nested=false;
      for(const el of cell.children){
        if(el.id.endsWith("_AccessibilityLabel")||el.id.endsWith("_MultiSelectGroupLabel")||
            el.matches('input[type="hidden"],.svg-wrapper-calendar,.svg-wrapper-picker,.style-aware-checkbox-svg,.style-aware-radio-svg,.line-break,.wrapper[id$="_pickerSearch"]'))continue;
        if(el.matches(selector)){
          if(nested)continue;
          const name=el.getAttribute("name");
          if(!name||groups.includes(name))problem("give each inner Table a unique name.");
          groups.push(name);
          entries.push({name,group:read(el)});
          continue;
        }
        if(el.matches("rsx-table-rows")){
          if(nested)problem("give each inner repeating section a separate cell.");
          nested=true;
          const section=tableLayout(el);
          if(!section)problem("add a Table after each inner repeating section.");
          sections.set(el,section);
        }
        if(el.matches(".dropdown-box")&&el.previousElementSibling?.id===el.id+"_DropDown")continue;
        if(el.matches(".hyperlinkTopPanel")){
          const anchor=el.querySelector('a[id$="_Hyperlink"]');
          if(!anchor)problem("unrecognized Hyperlink.");
          const id=anchor.id.slice(0,-"_Hyperlink".length);
          entries.push(staticLink(anchor,_runtimeControllerFindObject({controlID:id}),$find(id)));
          continue;
        }
        const def=el.id&&_runtimeControllerFindObject({controlID:el.id});
        if(def&&def.getAttribute("Type")==="Label")entries.push({text:el.textContent,style:el.style.cssText});
        else{fields.push(el);entries.push({field:el})}
      }
      return {cell,entries};
    });
    return {grid,placements};
  }
  const layout=read(table);
  const display=table.style.display,priority=table.style.getPropertyPriority("display");
  function render(r,controls,codec){
    const boxes=new Map(controls.map((c,i)=>[c.el,r.fields[i].box]));
    const sizes=new Map();
    r.groups=new Map();
    const arrange=grid=>{
      const spec=sizes.get(grid);
      if(!spec)return;
      const compact=grid.clientWidth<520;
      if(compact===spec.stacked)return;
      spec.stacked=compact;
      grid.style.gridTemplateColumns=compact?"minmax(0,1fr)":spec.tracks;
      grid.style.gridTemplateRows=compact?"none":spec.heights;
      for(const [cell,col,row] of spec.positions){
        cell.style.gridColumn=compact?"auto":col;
        cell.style.gridRow=compact?"auto":row;
      }
    };
    r.resize=new ResizeObserver(changes=>{for(const {target} of changes)arrange(target)});
    function draw(template,parent){
      // Keep K2 grid tracks and styles. Never copy IDs, handlers or widget state.
      const grid=document.createElement("div");
      grid.dataset.templateGrid="true";grid.style.cssText=template.grid.style.cssText;
      Object.assign(grid.style,{display:"grid",flex:"1 0 100%",width:"100%",minWidth:"0",order:"6",overflowX:"auto",rowGap:"6px"});
      parent.append(grid);
      for(const {cell,entries} of template.placements){
        const slot=document.createElement("div");
        slot.style.cssText=cell.style.cssText;
        slot.dataset.cell=position(cell).join(",");
        slot.style.minWidth="0";slot.style.padding||="4px 8px";
        for(const entry of entries){
          if(entry.field){
            const box=boxes.get(entry.field);
            box.style.removeProperty("order");slot.append(box);
          }else if(entry.group){
            const panel=node("div"),spec=codec.groups.find(x=>x.table===entry.name);
            panel.dataset.group=entry.name;panel.setAttribute("role","group");
            panel.style.cssText="min-width:0;max-width:100%;box-sizing:border-box;border-radius:5px";
            panel.setAttribute("aria-label",spec?.heading||entry.name);
            if(spec?.border)panel.style.border="1px solid #afc3d4";
            if(spec?.heading){
              const heading=node("strong",spec.heading);
              heading.style.cssText="display:block;color:#183e61;padding:6px 8px;overflow-wrap:anywhere";
              panel.append(heading);
            }
            slot.append(panel);r.groups.set(entry.name,panel);
            draw(entry.group,panel);
          }else if(entry.href){
            const link=node("a",entry.text);
            link.style.cssText=entry.style;link.style.overflowWrap="anywhere";
            link.style.color||=entry.disabled?"#596d7e":"#164e85";
            link.style.textDecoration||=entry.disabled?"none":"underline";
            link.style.lineHeight||="1.5";
            if(!entry.hidden){link.style.display||="inline-block";link.style.marginBlockStart||="5px"}
            link.hidden=entry.hidden;
            if(entry.title)link.title=entry.title;
            if(entry.disabled){link.setAttribute("aria-disabled","true");link.setAttribute("role","link")}
            else{
              link.href=entry.href;
              if(entry.blank){link.target="_blank";link.rel="noopener noreferrer"}
            }
            slot.append(link);
          }else{
            const literal=node("span",entry.text);literal.style.cssText=entry.style;slot.append(literal);
          }
        }
        grid.append(slot);
      }
      sizes.set(grid,{tracks:grid.style.gridTemplateColumns,heights:grid.style.gridTemplateRows,
        positions:Array.from(grid.children,c=>[c,c.style.gridColumn,c.style.gridRow])});
      r.resize.observe(grid);
    }
    draw(layout,r.row);
  }
  return {fields,groups,sections,render,hide(){table.style.setProperty("display","none","important")},
    restore(){table.style.setProperty("display",display,priority)}};
}
