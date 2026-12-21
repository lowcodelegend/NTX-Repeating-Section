// SPDX-License-Identifier: GPL-3.0-only
const isComponentTag=kind=>typeof kind==="string"&&kind!=="rsx-table-rows"&&/^[a-z][a-z0-9]*(?:-[a-z0-9]+)+$/.test(kind);
const pad=x=>String(x).padStart(2,"0");
const blankDate="01/01/1900 00:00:00";
function iso(s,time=false){
  if(!s||s===blankDate)return "";
  const us=/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?: (\d\d:\d\d:\d\d))?$/.exec(s);
  const local=/^(\d{4}-\d\d-\d\d)(?:[T ](\d\d:\d\d:\d\d))?$/.exec(s);
  if(!us&&!local)throw Error("Unrecognized date");
  const day=us?us[3]+"-"+pad(us[1])+"-"+pad(us[2]):local[1];
  const clock=(us?us[4]:local[2])||"00:00:00";
  if(!time&&clock!=="00:00:00")throw Error("Enable Date and Time on the Calendar to preserve hours and minutes.");
  const stamp=day+"T"+clock;
  const check=new Date(stamp+"Z");
  if(!Number.isFinite(check.getTime())||check.toISOString().slice(0,19)!==stamp)throw Error("Invalid date or time");
  return time?stamp:day;
}
function nfDate(s,time=false){
  const stamp=iso(s,time);
  if(!stamp)return time?blankDate:"";
  return stamp.slice(5,7)+"/"+stamp.slice(8,10)+"/"+stamp.slice(0,4)+" "+(stamp.slice(11)||"00:00:00");
}
const decode=s=>s.replace(/&(amp|lt|gt|quot|apos|#39);/g,(_,k)=>({amp:"&",lt:"<",gt:">",quot:'"',apos:"'","#39":"'"}[k]));
const encode=s=>s.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");
function checkedText(value){
  if(!value||/^false$/i.test(value))return "False";
  if(/^true$/i.test(value))return "True";
  throw Error("Expected True or False for a Yes/No field.");
}
function choiceParts(value,pairs=false){
  if(value==="")return [];
  const parts=value.split(";#"),out=[],seen=new Set();
  if(pairs&&parts.length%2)throw Error("Expected lookup ID and display text pairs.");
  for(let i=0;i<parts.length;i+=pairs?2:1){
    const key=parts[i];
    if(!key||seen.has(key))throw Error("Invalid or repeated selection.");
    seen.add(key);
    out.push({key,text:pairs?parts[i+1]:key});
  }
  return out;
}
function listCollection(value){
  const doc=new DOMParser().parseFromString("<collection/>","application/xml");
  for(const {key} of choiceParts(value)){
    let node=doc.documentElement;
    for(const tag of ["object","fields","field","value"])node=node.appendChild(doc.createElement(tag));
    node.textContent=key;
  }
  return new XMLSerializer().serializeToString(doc);
}
function listValue(xml){
  if(!xml)return "";
  if(/<!DOCTYPE|<!ENTITY/i.test(xml))throw Error("Unsupported choice XML.");
  const doc=new DOMParser().parseFromString(xml,"application/xml");
  if(doc.documentElement.nodeName!=="collection"||doc.querySelector("parsererror"))throw Error("Unexpected selection format.");
  return Array.from(doc.documentElement.children,obj=>{
    const value=obj.querySelector("fields > field > value")?.textContent;
    if(!value||value.includes(";#"))throw Error("Choice values must be nonempty and cannot contain ;#.");
    return value;
  }).join(";#");
}
