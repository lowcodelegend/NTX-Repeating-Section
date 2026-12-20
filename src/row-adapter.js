// SPDX-License-Identifier: GPL-3.0-only
function mount(marker,codec,notify,layout=null) {
  const check=(ok,msg)=>{if(!ok)throw Error(msg)};
  const attr=(n,k)=>n.getAttribute(k);
  const uid=()=>crypto.randomUUID();
  const instance=marker.id.split("_")[0];
  const widgets={TextBox:"SFCTextBox",DataLabel:"SFCLabel",TextArea:"textbox"};
  const children=Array.from(marker.parentElement.children);
  const fields=layout?.fields||children.slice(children.indexOf(marker)+1).filter(e=>!e.id.endsWith("_AccessibilityLabel"));
  check(fields.length,"Drop native controls after the marker.");
  const controls=fields.map(el=>{
    const native=nativeEditor(el);
    if(native){
      check(!native.def.hasAttribute("FieldID"),"Use unbound native template editors.");
      return native;
    }
    const area=el.querySelector("textarea");
    const id=area?area.id.replace(/_TextArea$/,""):el.id;
    const def=_runtimeControllerFindObject({controlID:id});
    const widget=def&&widgets[attr(def,"Type")];
    check(widget && $(el).data(area?"uiTextbox":"sfc-"+widget),"Unsupported or uninitialized row control.");
    const options=JSON.parse((area||el).dataset.options);
    check(!options.literalval && !def.hasAttribute("FieldID"),"Literal or field-bound controls are unsupported.");
    return {el,id,area,def,widget,options,name:attr(def,"Name"),hidden:el.hidden,display:el.style.display,priority:el.style.getPropertyPriority("display")};
  });
  const ids=new Set(controls.map(e=>e.id));
  const events=Array.from(formBindingXml.querySelectorAll("Event")).filter(n=>ids.has(attr(n,"SourceID")));
  const expressions=Array.from(new Set(controls.map(c=>attr(c.def,"ExpressionID")).filter(Boolean))).map(id=>{
    const expr=viewControllerDefinition.querySelector('Expression[ID="'+id+'"]');
    check(expr && expr.firstElementChild?.tagName==="Multiply" && expr.querySelectorAll("*").length===3 &&
      expr.querySelectorAll('Multiply > Item[SourceType="Control"]').length===2,"Only multiplication of two row controls is supported.");
    return expr;
  });
  for(const event of events){
    check(event.querySelector("Name")?.textContent==="OnChange" && (event.querySelectorAll("Handler").length===1 && !event.querySelector("Condition") ||
        event.querySelectorAll("Handler").length===2 && event.querySelectorAll("Condition").length===1 &&
        event.querySelector('Handler[Type="if"] Condition > GreaterThan > Item[SourceType="Control"]') &&
        event.querySelector('GreaterThan > Item[SourceType="Value"]') && event.querySelector('Handler[Type="else"]')),"Unsupported event or condition.");
    for(const a of event.querySelectorAll("Action")){
      const kind=attr(a,"Type");
      const allowed=attr(event,"Type")==="System"?["Calculate","ApplyStyle","Validate"]:["Transfer"];
      check(allowed.includes(kind) && attr(a,"ExecutionType")==="Synchronous","Unsupported action "+kind);
      if(kind==="Transfer")check(a.querySelectorAll("Parameter").length===1 &&
        a.querySelector('Parameter[SourceType="Control"][TargetType="Control"],Parameter[SourceType="Value"][TargetType="Control"]'),"Only local transfers are supported.");
    }
  }
  const refs=["ControlID","SourceID","TargetID"];
  for(const n of [...events,...expressions]){
    for(const e of [n,...n.querySelectorAll("*")])for(const k of refs)
      if(e.hasAttribute(k)&&!(k==="SourceID"&&attr(e,"SourceType")==="Value"&&attr(e,k)==="sources"))check(ids.has(attr(e,k)),"Rule refers outside this row.");
  }
  codec?.configure(controls);
  const min=codec?.min??1,max=codec?.max??Infinity;
  const host=document.createElement("div");
  host.className="rsx-native-rows";
  host.style.width="100%";
  marker.after(host);
  const rows=new Set();
  const button=(title,fn)=>{
    const b=document.createElement("button");b.type="button";b.textContent=title;
    b.style.cssText="background:white;border:1px solid #abc2d6;color:#164e85;border-radius:4px;padding:6px 10px;cursor:pointer";b.onclick=fn;return b;
  };
  const addButton=button("+ Add line",()=>{if(rows.size<max){
      const item=codec?.add();
      try{add(item)}catch(error){
        item?.remove();
        marker._status.setAttribute("role","alert");
        marker._status.textContent="Could not add a row. "+error.message;
        return;
      }
      notify();
      addButton.previousElementSibling?.querySelector('input:not([disabled],[type="hidden"]),textarea,.dropdown-box')?.focus();
    }});
  host.append(addButton);
  // K2 can replace its icon after initialization. Avoid the default 300px SVG width.
  const style=document.createElement("style");
  style.textContent=".rsx-native-rows [data-template-grid] svg.svg-icon-dropdown-expand{width:14px;height:14px;display:block}.rsx-native-rows [data-field] small.required::after{content:' *';color:#ad2921}";
  host.append(style);
  let count=0;
  function dispose(r){
    rows.delete(r);
    r.observer?.disconnect();
    r.resize?.disconnect();
    // Standalone Views use an empty bucket even with a zero GUID prefix.
    const forget=(kind,key)=>{
      const buckets=window._runtimeUpdateCalculatedControlsHash?._hash?.[kind]||{};
      for(const bucket of Object.values(buckets))if(bucket)delete bucket[key];
    };
    r.events.forEach(n=>n.remove());
    for(const expr of r.expressions){
      expr.remove();
      const id=attr(expr,"ID");
      delete window.expressionHash?._hash?.[id];
      forget("source","Expression_"+id);
      forget("expression",id);
    }
    for(const field of r.fields){
      const {el,def,widget}=field;
      const id=attr(def,"ID");
      if(field.kind)releaseEditor(field);
      if(widget==="textbox")$find(el.id)?.dispose();
      if(!field.kind && (widget==="textbox" || $(el).data("sfc-"+widget)))$(el)[widget]("destroy");
      // These entries belong only to this clone. K2 retains its style XML after DOM removal.
      delete window._runtimeControlBaseStyleCache?.[id];
      delete window._runtimeControlConditionalStyleCache?.[id];
      delete window._runtimeControlInfoCache?.[id];
      delete window._runtimeRelatedControlsCache?._hash?.[id];
      def.remove();
      _runtimeNodeCache.remove(["control",id]);
      delete _runtimeNodeCache._hash.control[id];
      forget("control",id);
      for(const k of Object.keys(executeControlFunctionHash))if(k.startsWith(id+"_"))delete executeControlFunctionHash[k];
    }
    r.row.remove();
  }
  function sync(){
    host.hidden=marker.IsVisible===false;
    const locked=marker.IsEnabled===false||marker.IsReadOnly===true;
    host.inert=locked;
    addButton.disabled=rows.size>=max;
    for(const r of rows)if(r.remove)r.remove.disabled=rows.size<=min;
    for(const b of host.querySelectorAll("button,input,textarea,select"))b.tabIndex=Number(marker.TabIndex)||0;
  }
  function add(item){
    const row=document.createElement("div");
    const label="Line "+(++count);
    row.dataset.line=count;
    row.style.cssText="display:flex;align-items:center;flex-wrap:wrap;gap:12px;padding:12px;background:#f3f7fb;border:1px solid #d5e2ee;border-radius:6px;margin:8px 0";
    row.setAttribute("role","group");row.setAttribute("aria-label",label);
    const r={row,item,fields:[],events:[],expressions:[]};
    rows.add(r);
    addButton.before(row);
    const map=new Map(controls.map(el=>[el.id,instance+"_"+uid()]));
    for(const expr of expressions)map.set(attr(expr,"ID"),uid());
    function copy(source){
      const n=source.cloneNode(true);
      for(const e of [n,...n.querySelectorAll("*")]){
        for(const k of [...refs,"ExpressionID"])if(map.has(attr(e,k)))e.setAttribute(k,map.get(attr(e,k)));
        for(const k of ["ID","DefinitionID"])if(e.hasAttribute(k))e.setAttribute(k,map.get(attr(e,k))||uid());
      }
      return n;
    }
    try{
      const title=document.createElement("strong");title.textContent=label;row.append(title);
      for(const c of controls){
        const el=c.el.cloneNode(!!c.area || c.kind==="Calendar");
        el.hidden=false;el.style.display=c.display;el.id=map.get(c.id);
        el.removeAttribute("aria-labelledby");
        el.setAttribute("aria-label",label+" "+c.name);
        if(el.name)el.name=el.id;
        if(c.area){
          for(const sub of el.querySelectorAll("[id]"))sub.id=sub.id.replace(c.id,el.id);
          const area=el.querySelector("textarea");
          area.setAttribute("aria-labelledby",el.id+"_AccessibilityLabel");
          area.name=el.id;
        }
        const box=document.createElement("div");
        const caption=document.createElement("small");caption.textContent=codec?.caption?.(c.name)??c.name;
        box.style.cssText="flex:1 1 78px;min-width:0";caption.style.cssText="display:block;color:#3a536d;font:600 12px Segoe UI;margin-bottom:5px";box.append(caption,el);row.append(box);
        const def=copy(c.def);
        def.setAttribute("Name",label+" "+c.name);
        c.def.parentNode.appendChild(def);
        const field={el,def,widget:c.widget,name:c.name,kind:c.kind};
        r.fields.push(field);
        box.dataset.field=c.name;
        if(c.area)box.style.flexBasis="158px";
        if(c.kind){attachEditor(c,field,notify);continue}
        $(el)[c.widget]({...c.options,useEventing:true});
        if(c.area)$create(SourceCode.Forms.Controls.Web.TextAreaBehavior,{id:el.id},null,null,el.querySelector("textarea"));
      }
      for(const [sources,target] of [[expressions,r.expressions],[events,r.events]]){
        for(const source of sources){
          const n=copy(source);
          source.parentNode.appendChild(n);target.push(n);
        }
      }
      codec?.populate(r);
      codec?.assignChoices?.([r]);
      layout?.render(r,controls);
      codec?.present?.([r]);
      const up=button("↑",()=>{if(row.previousElementSibling?.matches("[data-line]")){host.insertBefore(row,row.previousElementSibling);notify();up.focus()}});
      up.setAttribute("aria-label","Move "+label+" up");
      const remove=button("Remove",()=>{if(rows.size>min){dispose(r);item?.remove();sync();notify();addButton.focus()}});
      remove.setAttribute("aria-label","Remove "+label);
      up.style.order=remove.style.order="9";r.remove=remove;row.append(up,remove);
      const message=document.createElement("div");
      message.setAttribute("role","alert");
      message.style.cssText="flex-basis:100%;color:#a12021;font:13px Segoe UI";
      message.style.order="10";message.hidden=true;
      row.append(message);
      const validate=()=>{
        const invalid=[];
        for(const {el,def} of r.fields){
          const bad=el.classList.contains("invalid");
          if(bad)invalid.push(attr(def,"Name"));
          el.setAttribute("aria-invalid",String(bad));
        }
        message.hidden=!invalid.length;
        message.textContent=invalid.length?"Check "+invalid.join(", ")+".":"";
      };
      r.observer=new MutationObserver(validate);
      r.observer.observe(row,{subtree:true,attributes:true,attributeFilter:["class"]});
      sync();
    }catch(err){dispose(r);throw err}
  }
  // K2 commits a typed Text Box value during blur, after the change event.
  function onFocusOut(event){
    if(event.target.matches("input,textarea"))notify();
  }
  function destroy(){
    host.removeEventListener("focusout",onFocusOut);
    for(const r of rows)dispose(r);
    host.remove();
    layout?.restore();
    for(const c of controls){c.el.hidden=c.hidden;c.el.style.setProperty("display",c.display,c.priority)}
  }
  try{
    while(codec.items.children.length<min)codec.add();
    for(const item of Array.from(codec.items.children))add(item);
    host.addEventListener("change",notify);
    host.addEventListener("input",notify);
    host.addEventListener("focusout",onFocusOut);
    layout?.hide();
    for(const c of controls){c.el.hidden=true;c.el.style.setProperty("display","none","important")}
  }catch(err){destroy();throw err}
  return {destroy,sync,host,rows};
}
