// SPDX-License-Identifier: GPL-3.0-only
const pad=x=>String(x).padStart(2,"0");
function iso(s){
 if(!s)return "";
 const m=/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?: 00:00:00)?$/.exec(s);
 if(m)return m[3]+"-"+pad(m[1])+"-"+pad(m[2]);
 if(/^\d{4}-\d\d-\d\d$/.test(s))return s;
 throw Error("Unrecognized date");
}
function nfDate(s){return s?s.slice(5,7)+"/"+s.slice(8,10)+"/"+s.slice(0,4)+" 00:00:00":""}
const decode=s=>s.replace(/&(amp|lt|gt|quot|apos|#39);/g,(_,k)=>({amp:"&",lt:"<",gt:">",quot:'"',apos:"'","#39":"'"}[k]));
const encode=s=>s.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
