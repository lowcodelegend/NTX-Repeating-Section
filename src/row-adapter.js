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
  const describe=el=>{
    const native=nativeEditor(el);
    if(native){
      check(native.lookup||native.external||!native.def.hasAttribute("FieldID"),"Use unbound native template editors.");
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
  };
  const controls=fields.map(describe);
  for(const c of controls)c.state=templateState(c);
  for(const c of controls)if(c.kind==="rsx-table-rows")c.layout=layout?.sections.get(c.el);
  const ids=new Set(controls.map(e=>e.id));
  const bindings=Array.from(formBindingXml.querySelectorAll("Event"));
  for(const c of controls)if(c.simpleComponent&&bindings.some(event=>[event,...event.querySelectorAll("[SourceID],[TargetID],[ControlID]")].some(n=>
    ["SourceID","TargetID","ControlID"].some(k=>attr(n,k)===c.id))))
    throw Error("Use Configure for row rules. Remove native rules on "+c.name+".");
  const resolving=[];
  const local=bindings.filter(n=>ids.has(attr(n,"SourceID"))&&!controls.some(c=>c.id===attr(n,"SourceID")&&c.kind==="Picture"));
  codec.configure(controls,layout?.groups);
  for(const c of controls)if(c.storage?.provider){
    if(marker._nested)throw Error("Use attachment providers on the outer section.");
    c.provider=attachmentProviders.get(c.storage.provider).connect(marker,c);
  }
  if(marker._nested&&controls.some(c=>c.storage?.defer))throw Error("Use deferred uploads on the outer section only.");
  const methods=rowMethods(controls,local,codec);
  const others=local.filter(ev=>!methods.some(m=>m.event===ev));
  const events=lookupEvents(controls,editorBindings(controls,others,resolving),
    bindings.filter(n=>!ids.has(attr(n,"SourceID"))));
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
  const validators=marker._nested?layout.validators:rowValidationGroups(viewControllerDefinition,ids);
  const membership=[];
  function prepare(section){
    for(const sub of section?.sections.values()||[]){
      sub.validators=rowValidationGroups(viewControllerDefinition,new Set(sub.fields.map(el=>describe(el).id)));
      membership.push(sub.validators);prepare(sub);
    }
  }
  if(!marker._nested){membership.push(validators);prepare(layout)}
  const min=codec?.min??1,max=codec?.max??Infinity;
  const host=document.createElement("div");
  host.className="rsx-native-rows";
  if(codec.options.sectionClass)host.classList.add(codec.options.sectionClass);
  host.style.width="100%";
  marker.after(host);
  const rows=new Set();
  let mounting=true,releaseLogic;
  let queued=false;
  function lookupChanged(){
    if(queued)return;
    queued=true;
    queueMicrotask(()=>{
      queued=false;
      if(!host.isConnected)return;
      if(!marker._value&&marker._status?.getAttribute("role")==="status"&&
        !Array.from(rows).some(r=>r.fields.some(f=>f.problem||f.unavailable||f.edited)))return;
      notify();
    });
  }
  const button=(title,fn)=>{
    const b=document.createElement("button");b.type="button";b.textContent=title;b.dataset.ntxAction="";
    b.style.cssText="background:white;border:1px solid #abc2d6;color:#164e85;border-radius:4px;padding:6px 10px;cursor:pointer";b.onclick=fn;return b;
  };
  const structureChanged=name=>{
    if(marker._nested||marker._raisingRow){notify();return}
    // A K2 Changed or RowAdded handler can invoke Add a row synchronously.
    // Keep the guard active for both events and reset it on failed handlers.
    marker._raisingRow=true;
    try{
      notify();
      if(host.isConnected)raiseSectionEvent(marker,name);
    }finally{marker._raisingRow=false}
  };
  const addButton=button(codec.options.addText||"+ Add line",()=>{if(rows.size<max&&!host.inert&&!addButton.disabled&&codec.can("allowAdd")){
      const item=codec?.add();
      try{add(item)}catch(error){
        item?.remove();
        marker._status.setAttribute("role","alert");
        marker._status.textContent="Could not add a row. "+error.message;
        return;
      }
      structureChanged("RowAdded");
      addButton.previousElementSibling?.querySelector('input:not([disabled],[type="hidden"]),textarea,.dropdown-box')?.focus();
    }});
  host.append(addButton);
  // K2 can replace its icon after initialization. Avoid the default 300px SVG width.
  const style=document.createElement("style");
  style.textContent=".rsx-native-rows [data-template-grid] svg.svg-icon-dropdown-expand{width:14px;height:14px;display:block}.rsx-native-rows [data-field] small.required::after{content:' *';color:#ad2921}"+
    ".rsx-native-rows button[data-ntx-action]:disabled{background:#eef3f7!important;color:#617180!important;border-color:#d0dbe4!important;cursor:default!important}";
  host.append(style);
  let count=0;
  function dispose(r){
    // K2 handles blur with the active widget. Blur it before tearing down
    // the widget, including a focused child inside a nested section.
    const focused=r.row.ownerDocument.activeElement;
    if(focused&&r.row.contains(focused))focused.blur?.();
    r.members?.forEach(member=>member.remove());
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
      field.releaseParent?.();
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
  function numberRow(r,position){
    // data-line and the cloned control IDs are stable for the row's lifetime.
    // Labels and validation errors follow its current position on screen.
    if(Number(r.row.dataset.position)===position)return;
    const before=r.title.textContent,label="Line "+position;
    r.row.dataset.position=position;
    r.title.textContent=label;r.row.setAttribute("aria-label",label);
    r.remove.setAttribute("aria-label","Remove "+label);
    r.up.setAttribute("aria-label","Move "+label+" up");
    for(const f of r.fields){
      const name=label+" "+f.name,oldName=before+" "+f.name;
      f.def.setAttribute("Name",name);
      f.el.setAttribute("aria-label",name);
      if(f.kind==="rsx-table-rows")continue;
      const input=f.box.querySelector('[role="combobox"]')||f.input||f.el.querySelector("textarea");
      if(input)input.setAttribute("aria-label",name);
      for(const e of f.box.querySelectorAll(".accessibility-label,[id$='_AccessibilityLabel'],[id$='_MultiSelectGroupLabel']")){
        if(e.textContent===oldName)e.textContent=name;
      }
      for(const e of f.box.querySelectorAll('[role="group"][aria-label]')){
        if(e.getAttribute("aria-label")===oldName+" formatting")e.setAttribute("aria-label",name+" formatting");
      }
    }
    if(before!==label)r.showErrors?.();
  }
  let inheritedReview=false;
  function sync(parentReview=inheritedReview){
    inheritedReview=parentReview;
    host.hidden=marker.IsVisible===false;
    const readOnly=marker.IsReadOnly===true||inheritedReview;
    const locked=marker.IsEnabled===false||readOnly;
    host.inert=marker.IsEnabled===false||!!marker._uploading;
    host.toggleAttribute("data-ntx-review",readOnly);
    addButton.hidden=!codec.can("allowAdd");
    addButton.disabled=rows.size>=max||locked;
    const order=Array.from(host.children).filter(e=>e.hasAttribute("data-line"));
    const positions=new Map(order.map((e,i)=>[e,i]));
    for(const r of rows)if(r.remove){
      for(const f of r.fields)reviewEditor(f,readOnly||f.templateReadOnly);
      numberRow(r,positions.get(r.row)+1);
      r.remove.hidden=!codec.can("allowDelete");
      r.remove.disabled=rows.size<=min||locked;
      r.up.hidden=!codec.can("allowMove");
      r.up.disabled=order[0]===r.row||locked;
      const even=positions.get(r.row)%2===1;
      if(codec.options.alternate)r.row.style.background=even?codec.options.alternate:"#f3f7fb";
      if(codec.options.alternateClass)r.row.classList.toggle(codec.options.alternateClass,even);
    }
    for(const b of host.querySelectorAll("button,input,textarea,select"))
      if(b.closest(".rsx-native-rows")===host)b.tabIndex=Number(marker.TabIndex)||0;
  }
  function add(item){
    const row=document.createElement("div");
    const label="Line "+(++count);
    row.dataset.line=count;
    if(codec.options.itemClass)row.classList.add(codec.options.itemClass);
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
      const title=r.title=document.createElement("strong");title.textContent=label;title.tabIndex=-1;row.append(title);
      for(const c of controls){
        const el=c.simpleComponent?document.createElement(c.kind):c.kind==="Button"?document.createElement("button"):["rsx-table-rows","FilePostBack","HTMLEditor"].includes(c.kind)?document.createElement("div"):c.el.cloneNode(!!c.area || c.kind==="Calendar"||!!c.deep);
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
        box.style.cssText="flex:1 1 78px;min-width:0";caption.style.cssText="display:block;color:#3a536d;font:600 12px Segoe UI;margin-bottom:5px";box.append(caption);if(!c.simpleComponent)box.append(el);row.append(box);
        const def=copy(c.def);
        if(c.lookup||c.external)def.removeAttribute("FieldID");
        def.setAttribute("Name",label+" "+c.name);
        c.def.parentNode.appendChild(def);
        const field={el,box,def,time:c.time,lookup:c.lookup?c:null,widget:c.widget,name:c.name,kind:c.kind,...c.state};
        if(field.templateHidden)box.hidden=true;
        if(field.templateDisabled){box.inert=true;box.setAttribute("aria-disabled","true");box.style.opacity="0.6"}
        if(field.templateReadOnly&&c.kind==="Button")box.setAttribute("data-ntx-review","");
        r.fields.push(field);
        box.dataset.field=c.name;
        if(c.area)box.style.flexBasis="158px";
        if(c.simpleComponent){attachTextComponent(c,field,notify);continue}
        if(c.kind==="rsx-table-rows"){nestedSection(c,field,notify);continue}
        if(c.kind){attachEditor(c,field,notify);continue}
        $(el)[c.widget]({...c.options,useEventing:true});
        if(c.area)$create(SourceCode.Forms.Controls.Web.TextAreaBehavior,{id:el.id},null,null,el.querySelector("textarea"));
      }
      for(const [sources,target] of [[expressions,r.expressions],[[...events,...resolving,...methods.map(x=>x.event)],r.events]]){
        for(const source of sources){
          const n=copy(source);
          (source.parentNode||lookupContainers.get(source)).appendChild(n);target.push(n);
        }
      }
      validators.attach(r,copy);
      codec?.populate(r);
      connectLookups(r,lookupChanged);
      connectMethods(methods,r,codec,notify);
      codec?.assignChoices?.([r]);
      layout?.render(r,controls,codec);
      for(const field of r.fields)field.attach?.();
      if(!codec.logic)codec.present([r]);
      const up=button("↑",()=>{if(!host.inert&&!up.disabled&&codec.can("allowMove")&&row.previousElementSibling?.matches("[data-line]")){host.insertBefore(row,row.previousElementSibling);sync();structureChanged("RowMoved");(up.disabled?title:up).focus()}});
      up.setAttribute("aria-label","Move "+label+" up");
      const remove=button("Remove",()=>{if(!host.inert&&!remove.disabled&&codec.can("allowDelete")&&rows.size>min&&!row.querySelector('[aria-busy="true"]')){const next=row.nextElementSibling?.matches("[data-line]")?row.nextElementSibling:row.previousElementSibling;
        dispose(r);item?.remove();sync();structureChanged("RowRemoved");
        (next?.querySelector(":scope > strong")||addButton).focus()}});
      remove.setAttribute("aria-label","Remove "+label);
      up.style.order=remove.style.order="9";r.remove=remove;r.up=up;row.append(up,remove);
      const message=document.createElement("div");
      message.setAttribute("role","alert");
      message.style.cssText="flex-basis:100%;color:#a12021;font:13px Segoe UI";
      message.style.order="10";message.hidden=true;
      row.append(message);
      const validate=r.showErrors=()=>{
        const invalid=[];
        for(const {el,def,input,kind} of r.fields){
          if(kind==="rsx-table-rows")continue;
          // Calendar and dropdown widgets flag a wrapper, not the input itself.
          const box=el.closest("[data-field]");
          const bad=!!box?.querySelector(".invalid")||el.classList.contains("invalid");
          if(bad)invalid.push(attr(def,"Name"));
          const editor=box?.querySelector('[role="combobox"]')||input||el.querySelector("textarea")||el;
          editor.setAttribute("aria-invalid",String(bad));
          if(el!==editor)el.setAttribute("aria-invalid",String(bad));
        }
        message.hidden=!invalid.length;
        message.textContent=invalid.length?"Check "+invalid.join(", ")+".":"";
      };
      r.observer=new MutationObserver(validate);
      r.observer.observe(row,{subtree:true,attributes:true,attributeFilter:["class"]});
      if(!mounting)sync();
    }catch(err){dispose(r);throw err}
  }
  // K2 commits a typed Text Box value during blur, after the change event.
  function onFocusOut(event){
    if(event.target.matches("input,textarea"))notify();
  }
  function destroy(){
    releaseLogic?.();
    for(const group of membership)group.restore();
    host.removeEventListener("change",notify);
    host.removeEventListener("input",notify);
    host.removeEventListener("focusout",onFocusOut);
    for(const r of rows)dispose(r);
    host.remove();
    if(marker._nested)return;
    layout?.restore();
    for(const c of controls){c.el.hidden=c.hidden;c.el.style.setProperty("display",c.display,c.priority)}
  }
  try{
    releaseLogic=connectRowLogic(marker,codec,notify);
    for(const group of membership)group.start();
    while(codec.items.children.length<(codec.newRecord?codec.initialRows:min))codec.add();
    for(const item of Array.from(codec.items.children))add(item);
    mounting=false;
    sync();
    if(codec.logic)codec.present(rows);
    host.addEventListener("change",notify);
    host.addEventListener("input",notify);
    host.addEventListener("focusout",onFocusOut);
    if(!marker._nested){
      layout?.hide();
      for(const c of controls){c.el.hidden=true;c.el.style.setProperty("display","none","important")}
    }
  }catch(err){destroy();throw err}
  return {destroy,sync,host,rows,addRow(){
    if(!host.isConnected||host.inert||host.hidden||addButton.disabled||addButton.hidden)return;
    addButton.click();
  }};
}
