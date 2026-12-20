// SPDX-License-Identifier: GPL-3.0-only
// K2 date-only and static-choice controls. The rendered widget and controller have distinct IDs.
function nativeEditor(el){
  const input=el.matches(".calendar-control")?el.querySelector('input[id$="_TextBox"]'):null;
  const dropdown=el.matches('select[id$="_DropDown"]');
  if(!input&&!dropdown)return null;
  const id=(input||el).id.replace(/_(TextBox|DropDown)$/,"");
  const def=_runtimeControllerFindObject({controlID:id}),source=$find(id);
  const kind=def?.getAttribute("Type");
  if(!source||kind!==(input?"Calendar":"DropDown"))throw Error("Native editor unavailable");
  const options=input?{_format:source._format}:{_fixedListItems:source._fixedListItems,_dataSourceType:source._dataSourceType,_waterMarkText:source._waterMarkText};
  if(input&&source._calendarPicker.toLowerCase()!=="datepicker")throw Error("Use date-only Calendar");
  if(dropdown&&options._dataSourceType!=="Static")throw Error("Use a fixed Drop-Down List");
  return {el,id,def,kind,options,name:def.getAttribute("Name"),hidden:el.hidden,display:el.style.display,priority:el.style.getPropertyPriority("display")};
}
function attachEditor(c,field,notify){
  const {el,def}=field,id=def.getAttribute("ID"),web=SourceCode.Forms.Controls.Web;
  if(c.kind==="Calendar"){
    el.removeAttribute("id");
    for(const e of el.querySelectorAll("*")){
      for(const k of ["id","aria-labelledby","aria-describedby","for","name"])
        if(e.hasAttribute(k))e.setAttribute(k,e.getAttribute(k).replaceAll(c.id,id));
    }
    const input=el.querySelector("input"),button=el.querySelector('[id$="_Image"]');
    $(el).lookupbox();
    field.behavior=$create(web.CalendarBehavior,{...c.options,id,button,_tabIndex:0},null,null,input);
    field.input=input;
    $(button).on("calendarChanged.ntx",notify);
    $(input).on("change.ntx blur.ntx calendarChanged.ntx",notify);
  }else{
    el.id=id+"_DropDown";el.name=el.id;el.style.display="";
    field.behavior=$create(web.DropDownBehavior,{...c.options,id,_tabIndex:0},null,null,el);
    field.behavior.notifyPostInit();
    field.input=el;
    $(el).on("change.ntx",notify);
  }
}
function releaseEditor(field){
  const {input,behavior,el}=field;
  if(input)$(input).off(".ntx");
  if(field.kind==="Calendar"){
    $(behavior?._button).off(".ntx");
    const item=calendarWidget.calendarUpdateObjects.find(o=>o.textbox[0]===input);
    if(item)calendarWidget.removeCalendarUpdateObject(item.textbox,item.button);
    if($(el).data("uiLookupbox"))$(el).lookupbox("destroy");
  }else if($(el).data("uiDropdown"))$(el).dropdown("destroy");
  behavior?.dispose();
}
function readEditor(field){
  const id=field.def.getAttribute("ID");
  const value=executeControlFunction(field.def,"GetValue",new PopulateObject(null,null,id));
  return value==null?"":String(value);
}


function k2Date(day){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day))throw Error("Invalid date.");
  const local=new Date(day+"T00:00:00");
  if(!Number.isFinite(local.getTime())||calendarDay(local)!==day)throw Error("Invalid date.");
  return local.toISOString().slice(0,19).replace("T"," ")+"Z";
}
function calendarDay(value){
  if(!value)return "";
  const date=value instanceof Date?value:new Date(String(value).replace(" ","T"));
  if(!Number.isFinite(date.getTime()))return "";
  return date.getFullYear()+"-"+pad(date.getMonth()+1)+"-"+pad(date.getDate());
}
