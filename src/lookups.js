// SPDX-License-Identifier: GPL-3.0-only
// Leave the original K2 population rule on the hidden template. Only the
// keys and captions go to row dropdowns. Keep mapped properties separately.
const lookupSources=new WeakMap(),lookupContainers=new WeakMap();
function lookupData(c){
  return c.kind==="MultiSelect"?c.lookup.options.jsonData:c.lookup.jqDropDown.dropdown("option","items");
}
function lookupValue(c){
  return c.kind==="MultiSelect"?readEditor(c):c.lookup.getValue();
}
function parentLoading(lookup){
  return lookup._dataSourceType==="SmartObject"&&lookup._doneSetItems===false;
}
// K2 can assign a value to the outer control before its SmartObject returns.
// That assignment need not fire change. Keep every dependent row pending
// until the outer selection is available. Share one wait across those rows.
function waitForParent(c){
  return c.parentWait??=(async()=>{
    for(let i=0;i<400;i++){
      if(!c.subscribers||!parentLoading(c.parent.lookup))return;
      await new Promise(resolve=>setTimeout(resolve,50));
    }
    throw Error("Could not load the shared filter for "+c.name+". Reload the form.");
  })().finally(()=>{c.parentWait=null});
}
function lookupEvents(controls,events,externalEvents=[]){
  const sources=controls.filter(c=>c.lookup);
  if(!sources.length)return events;
  const find=id=>sources.find(c=>c.id===id);
  const requireShape=ok=>{if(!ok)throw Error("Use one Designer parent join per child and avoid circular filters.")};
  const link=(parent,action)=>{
    const child=find(action.getAttribute("ControlID"));
    const param=action.querySelector("Parameter"),result=action.querySelector("Result");
    requireShape(parent.kind!=="MultiSelect"&&action.getAttribute("Type")==="Execute"&&child&&!child.parent&&
      action.getAttribute("ExecutionType")==="Synchronous"&&action.getAttribute("ObjectID")===(child.kind==="MultiSelect"?child.lookup.options.associationSO:child.lookup._associationSO)&&
      action.querySelectorAll("Parameter").length===1&&param.matches('[SourceType="Control"][TargetType="ObjectProperty"]')&&
      param.getAttribute("SourceID")===parent.id&&action.querySelectorAll("Result").length===1&&
      result.matches('[SourceType="Result"][TargetType="Control"]')&&result.getAttribute("TargetID")===child.id&&
      result.getAttribute("SourceID")===action.getAttribute("ObjectID"));
    for(let p=parent;p;p=p.parent)requireShape(p!==child);
    child.parent=parent;
    (parent.children??=[]).push(child);
  };
  // Outside parents belong to K2. Observe their values without copying or firing their rules.
  for(const event of externalEvents){
    if(event.querySelector("Name")?.textContent!=="OnChange")continue;
    for(const action of event.querySelectorAll('Action[Type="Execute"]')){
      const child=find(action.getAttribute("ControlID"));
      if(!child)continue;
      const id=event.getAttribute("SourceID");
      requireShape(id&&id.split("_")[0]===child.id.split("_")[0]&&!event.querySelector("Condition")&&event.getAttribute("IsEnabled")!=="false");
      const lookup=$find(id),el=lookup?.get_element();
      requireShape(el?.matches('select[id$="_DropDown"]')&&el.isConnected);
      link({external:true,id,lookup,el},action);
      child.externalKey=parentLoading(lookup)?"":String(lookup.getValue()??"");
      child.lastItems=lookupData(child);
    }
  }
  const rowEvents=[];
  for(const event of events){
    const parent=find(event.getAttribute("SourceID"));
    if(!parent){rowEvents.push(event);continue}
    requireShape(event.querySelector("Name")?.textContent==="OnChange"&&!event.querySelector("Condition"));
    const copy=event.cloneNode(true);
    for(const action of copy.querySelectorAll("Action")){
      const param=action.querySelector("Parameter");
      const kind=action.getAttribute("Type");
      if(event.getAttribute("Type")==="System"){
        if(kind!=="Transfer")continue;
        requireShape(action.querySelectorAll("Parameter").length===1&&param.matches('[SourceType="Control"][TargetType="ViewField"]')&&
          param.getAttribute("SourceID")===parent.id&&param.getAttribute("TargetID")===parent.def.getAttribute("FieldID"));
        action.remove();
      }else{
        requireShape(event.getAttribute("IsEnabled")!=="false"&&copy.querySelectorAll("Handler").length===1);
        link(parent,action);
        action.remove();
      }
    }
    if(copy.querySelector("Action")){
      // The adapter appends row copies alongside the original binding.
      rowEvents.push(copy);lookupContainers.set(copy,event.parentNode||lookupContainers.get(event));
    }
  }
  return rowEvents;
}
const lookupRecords=new WeakMap();
function lookupOptions(control){
  const source=control.lookup;
  const items=lookupData(control);
  if(control.kind==="MultiSelect"){
    if(!Array.isArray(items?.collection))throw Error("K2 Multi-Select data unavailable for "+control.name+".");
    return items;
  }
  if(!Array.isArray(items))throw Error("K2 lookup items unavailable.");
  const list=items.filter(i=>i.value!=="").map(i=>({value:String(i.value),display:i.text,isDefault:false}));
  if(control.populate&&list.length){
    const [owner,context]=control.id.split("_");
    const info=returnFieldAttributeObject(control.def.getAttribute("FieldID"),owner);
    const data=info&&getViewHiddenHash(info.viewID,info.instanceID);
    const records=new Map(),wanted=new Set(list.map(i=>i.value));
    if(wanted.size!==list.length)throw Error("Use unique IDs for "+control.name+".");
    for(const row of data||[]){
      if(row.controlid!==control.id||row.contextid!==context||row.parentid!==source._associationSO)continue;
      const key=String(row.fields[source._valueproperty]?.value??"");
      if(!wanted.has(key))continue;
      if(records.has(key))throw Error("Ambiguous record in "+control.name+".");
      const record=new Map();
      for(const {property} of control.populate){
        if(!Object.hasOwn(row.fields,property))throw Error(control.name+" did not return "+property+".");
        const value=row.fields[property]?.value??"";
        if(!["number","string","boolean"].includes(typeof value))throw Error("Choose a simple property for "+control.name+".");
        record.set(property,String(value));
      }
      records.set(key,record);
    }
    if(records.size!==wanted.size)throw Error("Check the SmartObject data for "+control.name+".");
    lookupRecords.set(list,records);
  }
  return list;
}
// K2 executes sibling population actions sequentially. A later sibling can
// still report "done" for the previous selection until its own action starts.
function lookupList(c,path){
  let root=c;
  while(root.parent&&!root.parent.external)root=root.parent;
  let state=lookupSources.get(root.lookup);
  if(!state){
    state={cache:new Map(),tail:Promise.resolve()};
    lookupSources.set(root.lookup,state);
  }
  const keyFor=(control,branch)=>JSON.stringify([control.id,branch,control.populate?.map(item=>item.property)]);
  const key=keyFor(c,path);
  if(state.cache.has(key))return state.cache.get(key);
  const task=state.tail.then(async()=>{
    if(state.failed)throw state.failed;
    if(state.cache.has(key)&&state.cache.get(key)!==task)return state.cache.get(key);
    const current=()=>!root.parent||String(root.parent.lookup.getValue()??"")===path[0];
    async function waitFor(list,previous){
      for(let i=0;i<400;i++){
        const multi=list.kind==="MultiSelect";
        if(!current()||!(multi?list.el:list.lookup.get_element())?.isConnected)return false;
        const done=multi?list.lookup.options.hasSetItems&&!list.lookup.options.settingItems:list.lookup._doneSetItems;
        if(done&&(!previous||previous!==lookupData(list)))return true;
        await new Promise(resolve=>setTimeout(resolve,50));
      }
      throw Error("Could not load "+list.name+". Reload the form.");
    }
    if(!await waitFor(root,root.previousItems))return [];
    if(root.parent){
      root.previousItems=null;
      root.lastItems=lookupData(root);
    }
    // Clearing an intermediate template selection can itself trigger a query
    // for an empty key. Drain it before setting the next ancestor.
    function snapshot(parent){
      return (parent.children||[]).map(child=>({
        child,items:lookupData(child),value:lookupValue(child),nested:snapshot(child)
      }));
    }
    async function settle(branch){
      for(const {child,items,value,nested} of branch){
        if(!await waitFor(child,items))return false;
        if(value&&value!==lookupValue(child)&&!await settle(nested))return false;
      }
      return true;
    }
    // Replay the ancestor keys on the hidden controls. Another row may
    // have moved the template to a different branch since the last query.
    const chain=[];
    for(let node=c;node!==root;node=node.parent)chain.unshift(node.parent);
    for(const [i,parent] of chain.entries()){
      const index=i+(root.parent?1:0),value=path[index];
      if(String(parent.lookup.getValue()??"")!==value){
        const before=snapshot(parent);
        executeControlFunction(parent.def,"SetValue",new PopulateObject(null,value,parent.id));
        if(String(parent.lookup.getValue()??"")!==value)throw Error("Check the K2 filter for "+parent.name+".");
        if(!await settle(before))return [];
        for(const child of parent.children){
          state.cache.set(keyFor(child,path.slice(0,index+1)),Promise.resolve(lookupOptions(child)));
        }
      }
    }
    return current()?lookupOptions(c):[];
  });
  state.tail=task.catch(error=>{state.failed=error});
  state.cache.set(key,task);
  return task;
}
// Native K2 can return two externally triggered requests out of order.
// Keep the visible parent stable until the child has received its options.
const externalLocks=new WeakMap();
function externalChange(c,key){
  if(c.externalKey===key)return;
  c.externalKey=key;
  c.previousItems=c.lastItems;
  lookupSources.delete(c.lookup);
  const control=document.getElementById(c.parent.id);
  const active=externalLocks.get(control);
  const lock=active||{inert:control.inert,requests:new Set()};
  externalLocks.set(control,lock);
  control.inert=true;
  c.overlap=lock.requests.has(c);
  lock.requests.add(c);
  const request=c.request={};
  const release=()=>{
    if(c.request!==request)return;
    lock.requests.delete(c);
    if(!lock.requests.size){
      control.inert=lock.inert;
      externalLocks.delete(control);
    }
  };
  lookupList(c,[key]).then(release,release);
  c.unlock=release;
}
function connectLookups(row,notify){
  const fields=new Map(row.fields.filter(f=>f.lookup).map(f=>[f.lookup,f]));
  const box=f=>f.el.closest("[data-field]");
  const busy=f=>{
    f.ticket={};f.pending=true;f.problem="";
    box(f).inert=true;box(f).setAttribute("aria-busy","true");
    for(const child of f.lookup.children||[])busy(fields.get(child));
  };
  function descend(f,initial){
    const key=f.last===f.unavailable?"":f.last;
    for(const child of f.lookup.children||[])load(fields.get(child),[...f.path,key],initial);
  }
  function load(f,path,initial){
    busy(f);
    const ticket=f.ticket,c=f.lookup,wanted=initial?f.initial:"";
    f.path=path;
    if(!initial)f.edited=true;
    const current=()=>f.ticket===ticket&&row.row.isConnected;
    const done=()=>{
      f.pending=false;box(f).inert=!!f.problem;box(f).removeAttribute("aria-busy");
      notify();
    };
    const values=c.overlap?Promise.reject(Error("The shared filter changed during loading. Select it again.")):
      path.includes("")?Promise.resolve([]):lookupList(c,path);
    values.then(items=>{
      if(!current())return;
      if(f.setChoices){
        f.setChoices(wanted,items,initial);
        done();return;
      }
      f.records=lookupRecords.get(items);
      f.unavailable=wanted&&!items.some(i=>i.value===wanted)?wanted:null;
      if(f.unavailable)items=[...items,{value:wanted,display:"Unavailable selection",isDefault:false}];
      f.behavior._fixedListItems=JSON.stringify(items);
      f.behavior.setItems({});
      executeControlFunction(f.def,"SetValue",new PopulateObject(null,wanted,f.def.getAttribute("ID")));
      if(readEditor(f)!==wanted)throw Error("Cannot display "+f.name);
      f.last=wanted;
      descend(f,initial);
      done();
    }).catch(error=>{
      if(!current())return;
      f.problem=error.message;
      done();
    });
  }
  for(const [c,f] of fields){
    if(c.children||c.populate)$(f.el).on("change.ntx",()=>{
      const key=readEditor(f);
      if(!f.pending&&f.last!==key){
        f.last=key;f.edited=true;
        descend(f,false);
        notify();
      }
    });
    if(!c.parent)load(f,[],true);
    else if(c.parent.external){
      const parent=c.parent,read=()=>String(parent.lookup.getValue()??"");
      let last=read(),starting=parentLoading(parent.lookup);
      f.currentFilter=()=>!parentLoading(parent.lookup)&&last===read();
      const changed=()=>{
        if(starting)return;
        const key=read();
        if(last===key)return;
        last=key;
        // Each external change starts a new native K2 query, including
        // returning to a previously selected key after cancelling a load.
        externalChange(c,key);
        load(f,[key],false);
        notify();
      };
      $(parent.el).on("change.ntx",changed);
      c.subscribers=(c.subscribers||0)+1;
      f.releaseParent=()=>{
        $(parent.el).off("change.ntx",changed);
        if(!--c.subscribers)c.unlock?.();
      };
      if(!starting){load(f,[last],true);continue}
      busy(f);
      const ticket=f.ticket;
      const current=()=>ticket===f.ticket&&row.row.isConnected;
      waitForParent(c).then(()=>{
        if(!current())return;
        starting=false;
        last=read();
        if(last!==c.externalKey)externalChange(c,last);
        load(f,[last],true);
      }).catch(error=>{
        if(!current())return;
        starting=false;
        f.pending=false;f.problem=error.message;
        box(f).removeAttribute("aria-busy");notify();
      });
    }
  }
}
