// SPDX-License-Identifier: GPL-3.0-only
// Native K2 editors. The rendered widget and controller have distinct IDs.
function nativeEditor(el){
  const extra=extendedEditor(el);
  if(extra)return extra;
  const input=el.matches(".calendar-control")?el.querySelector('input[id$="_TextBox"]'):null;
  const dropdown=el.matches('select[id$="_DropDown"]');
  if(!input&&!dropdown)return null;
  const id=(input||el).id.replace(/_(TextBox|DropDown)$/,"");
  const def=_runtimeControllerFindObject({controlID:id}),source=$find(id);
  const kind=def?.getAttribute("Type");
  if(!source||kind!==(input?"Calendar":"DropDown"))throw Error("Native editor unavailable");
  const options=input?{_format:source._format,_calendarPicker:source._calendarPicker}:{_fixedListItems:source._fixedListItems,_dataSourceType:source._dataSourceType,_waterMarkText:source._waterMarkText};
  const time=input&&source._calendarPicker.toLowerCase()==="datetimepicker";
  if(input&&!time&&source._calendarPicker.toLowerCase()!=="datepicker")throw Error("Use Date or Date and Time on the Calendar.");
  const lookup=dropdown&&options._dataSourceType==="SmartObject"?source:null;
  if(lookup){
    const field=Array.from(viewControllerDefinition.querySelectorAll('Field[ContextType="External"]')).find(f=>f.getAttribute("ID")===def.getAttribute("FieldID"));
    if(!field||field.getAttribute("ObjectID")!==source._associationSO||field.getAttribute("ContextID")!==id.split("_").at(-1)||
       source._displaySO||source._defaultSOProperty)throw Error("Use a direct SmartObject list with no default property.");
    options._dataSourceType="Static";options._fixedListItems="[]";
  }else if(dropdown&&options._dataSourceType!=="Static")throw Error("Use a fixed or SmartObject Drop-Down List.");
  return {el,id,def,kind,options,lookup,time,name:def.getAttribute("Name"),hidden:el.hidden,display:el.style.display,priority:el.style.getPropertyPriority("display")};
}
function attachEditor(c,field,notify){
  const {el,def}=field,id=def.getAttribute("ID"),web=SourceCode.Forms.Controls.Web;
  if(c.extended){attachExtended(c,field,notify);return}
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
  if(field.release){field.release();return}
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
  if(!/^\d{4}-\d{2}-\d{2}(T\d\d:\d\d:\d\d)?$/.test(day))throw Error("Invalid date.");
  const local=new Date(day.length===10?day+"T00:00:00":day);
  if(!Number.isFinite(local.getTime())||calendarDay(local,day.length>10)!==day)throw Error("Invalid date.");
  return local.toISOString().slice(0,19).replace("T"," ")+"Z";
}
function calendarDay(value,time=false){
  if(!value)return "";
  const date=value instanceof Date?value:new Date(String(value).replace(" ","T"));
  if(!Number.isFinite(date.getTime()))return "";
  const day=String(date.getFullYear()).padStart(4,"0")+"-"+pad(date.getMonth()+1)+"-"+pad(date.getDate());
  return time?day+"T"+pad(date.getHours())+":"+pad(date.getMinutes())+":"+pad(date.getSeconds()):day;
}


// Read the control's own saved flags before the original Table is hidden.
// A conditional rule may add restrictions, never lift a template restriction.
function templateState(c){
  if(c.simpleComponent)return {templateReadOnly:c.el.IsReadOnly,templateDisabled:!c.el.IsEnabled,templateHidden:c.el.IsVisible===false};
  const behavior=$find(c.id);
  const widget=c.widget||c.el.dataset.widget||(c.kind==="Button"?"SFCButton":"");
  const options=widget&&$(c.el).data("sfc-"+widget)?.options;
  return {
    templateReadOnly:behavior?._isReadOnly===true||options?.isReadOnly===true,
    templateDisabled:behavior?._isEnabled===false||options?.isEnabled===false,
    templateHidden:behavior?._isVisible===false||options?.isVisible===false
  };
}

// Use the widgets' parent state so a review stays readable and focusable.
// Preserve each field's own read-only setting when the section is unlocked.
function reviewEditor(f,active){
  if(f.kind==="rsx-table-rows"){f.section()?.sync(active);return}
  if(!!f.reviewing===active)return;
  f.reviewing=active;
  if(f.review){f.review(active);return}
  if(f.kind==="Button"){f.el.disabled=active||!!f.uncertain;return}
  if(f.kind==="Picture"||f.widget==="SFCLabel")return;
  const behavior=f.behavior||(f.widget==="textbox"?$find(f.el.id):null);
  if(behavior?.set_isParentReadOnly){
    if(active)f.previousLock=behavior.get_isParentReadOnly();
    behavior.set_isParentReadOnly(active||f.previousLock);
  }else if(f.kind==="MultiSelect"||f.widget==="SFCTextBox"){
    const editor=$(f.el),widget=f.widget||"SFCMultiChoice";
    if(active)f.previousLock=editor[widget]("option","isParentReadOnly");
    editor[widget]("option","isParentReadOnly",active||f.previousLock);
    if(f.calculated)f.el.readOnly=true;
  }else f.box.inert=active;
  for(const b of f.box.querySelectorAll("button[data-edit-choice]"))b.disabled=active;
}
