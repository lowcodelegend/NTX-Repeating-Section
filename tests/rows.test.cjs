// SPDX-License-Identifier: GPL-3.0-only
"use strict";
const {JSDOM}=require("jsdom");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const {test}=require("node:test");
const read=path=>fs.readFileSync(__dirname+"/"+path,"utf8");
const src=read("../control/control-runtime.js");
const {DOMParser,XMLSerializer}=new JSDOM("").window;
const RowCodec=new Function("DOMParser","XMLSerializer",read("../src/xml-values.js")+"\n"+read("../src/row-codec.js")+";return RowCodec")(DOMParser,XMLSerializer);
test("distribution is independent of the host application",()=>{
 assert.doesNotMatch(src,/https?:\/\/[^\s"']*\.internal|location\.search|bindForm|loadedID|[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}/i);
 assert.throws(()=>new RowCodec("",'{"form":{}}'));
});
test("date and product round trip with a native calculated label",()=>{
 const c=new RowCodec("",JSON.stringify({fields:{
   Units:{key:"Units",type:"System.Int32",required:true,min:1},
   Rate:{key:"Rate",type:"System.Double",scale:2},
   Cost:{key:"Cost",type:"System.Double",product:["Units","Rate"]}
 }}));
 const controls=[{name:"Day",kind:"Calendar",value:"2026-03-15"},{name:"Units",value:"3"},{name:"Rate",value:"1.25"},{name:"Cost",widget:"SFCLabel",el:{textContent:"3.75"}}];
 c.configure(controls);
 c.read=f=>f.value;
 const row={row:{querySelector:()=>null},item:c.add(),fields:controls};
 const xml=c.serialize([row],true);
 assert.match(xml,/03\/15\/2026 00:00:00/);
 assert.match(xml,/>3\.75<\/Cost>/);
 controls[3].el.textContent="0";
 assert.throws(()=>c.serialize([row],true));
});
const controls=[{name:"Time spent"},{name:"Job"},{name:"Echo",widget:"SFCLabel"}];
const config={min:0,max:2,fields:{"Time spent":{key:"Hours",type:"System.Int32"},Job:"Task"}};
const mapped=(raw="",cfg=config)=>{
 const codec=new RowCodec(raw,JSON.stringify(cfg));
 codec.configure(controls);
 return codec;
};
const mockRow=(item,hours,task)=>({item,row:{querySelector:()=>null},fields:[
 {name:"Time spent",value:hours},{name:"Job",value:task}
]});
test("mapped XML keeps metadata attached when rows move and adds typed elements",()=>{
 const c=mapped('<RepeaterData><Version>1</Version><Items><Item id="x"><Hours>1</Hours><Task/><Extra>keep</Extra></Item></Items></RepeaterData>');
 const first=c.items.firstElementChild;
 c.read=f=>f.value;
 const xml=c.serialize([mockRow(c.add(),"2","第二"),mockRow(first,"3","A & B")]);
 const copy=mapped(xml);
 assert.equal(copy.items.lastElementChild.getAttribute("id"),"x");
 assert.equal(copy.items.lastElementChild.querySelector("Extra").textContent,"keep");
 assert.equal(copy.items.lastElementChild.querySelector("Task").textContent,"A &amp; B");
 assert.equal(copy.items.firstElementChild.querySelector("Hours").getAttribute("type"),"System.Int32");
 assert.equal(copy.items.querySelector("Echo"),null);
 assert.equal(mapped(c.serialize([])).items.children.length,0);
});
test("reject unknown editors, duplicate and invalid keys, unsupported types and invalid limits",()=>{
 for(const cfg of [{min:3,max:2},{max:1.5},{max:0},{min:1.5},{fields:{Missing:"X"}},{fields:{Job:"Time_spent"}},{fields:{Job:"bad key"}},{fields:{Job:{key:"Task",type:"System.DateTime"}}}])
   assert.throws(()=>mapped("",cfg));
});
test("automatic names, type inheritance, schema mismatch and row limit",()=>{
 const raw='<RepeaterData><Items><Item><Time_spent type="System.Double">1.5</Time_spent><Job/></Item></Items></RepeaterData>';
 const c=mapped(raw,{});
 assert.equal(c.add().firstElementChild.getAttribute("type"),"System.Double");
 for(const bad of [raw.replace("<Job/>",""),raw.replace("<Job/>","<Job/><Job/>"),raw.replace("<Job/>","<Job><Nested/></Job>"),raw.replace("</Items>","</Items><Items/>")])
   assert.throws(()=>mapped(bad,{}));
 assert.throws(()=>mapped(raw.replace("</Items>","<Item><Time_spent/><Job/></Item></Items>"),{max:1}));
});
test("large sections round trip without implicit row or XML limits",()=>{
 const c=mapped("",{}),text="x".repeat(700);
 c.read=f=>f.value;
 const rows=Array.from({length:101},(_,i)=>mockRow(c.add(),String(i),text+i));
 const xml=c.serialize(rows);
 assert.ok(xml.length>63000);
 for(const cfg of [{},{max:101},{min:100}]){
   const copy=mapped(xml,cfg);
   assert.equal(copy.items.children.length,101);
   assert.equal(copy.items.lastElementChild.querySelector("Job").textContent,text+"100");
 }
 assert.throws(()=>mapped(xml,{max:100}),/too many rows/);
});
test("invalid values leave the source document unchanged",()=>{
 const c=mapped(),item=c.add();
 c.read=f=>f.value;
 for(const value of ["2147483648","1.1","three"])assert.throws(()=>c.serialize([mockRow(item,value,"x")]));

 assert.equal(item.textContent,"");
});




test("new fields can opt into missing XML and conditional requirements",()=>{
 const cfg={fields:{Job:{key:"Job",allowMissing:true,requiredWhen:{field:"Time spent",atLeast:8}}}};
 const c=mapped("<RepeaterData><Items><Item><Time_spent>2</Time_spent></Item></Items></RepeaterData>",cfg);
 const r=mockRow(c.items.firstElementChild,"8","");
 r.row.dataset={line:"1"};
 c.read=f=>f.value;
 assert.throws(()=>c.serialize([r]),/Complete Job/);
 r.fields[1].value="Site visit";
 assert.match(c.serialize([r]),/Site visit/);
 assert.throws(()=>mapped("",{fields:{Job:{key:"Job",requiredWhen:{field:"Missing",equals:"Yes"}}}}));
});


test("multiply the unrounded rate then round each extended amount to cents",()=>{
 const codec=new RowCodec("","");
 assert.equal(codec.productCents("5","12.345"),6173);
 assert.equal(codec.productCents("1","12.345"),1235);
 assert.equal(codec.productCents("1","1.005"),101);
 assert.equal(codec.productCents("1","1.004999"),100);
 assert.ok(Number.isNaN(codec.productCents("1","1.0000001")));
});


test("strict input and mapping checks reject ambiguous XML and invalid limits",()=>{
 const text="<RepeaterData><Items><Item><Time_spent/><Job/></Item></Items></RepeaterData>";
 for(const xml of [text.replace("<Items>",'<Items xmlns="urn:unexpected">'),text.replace("<Item>",'<Item xmlns="urn:unexpected">'),"<!DOCTYPE RepeaterData>"+text])
   assert.throws(()=>mapped(xml,{}));
 for(const spec of [{required:"false"},{scale:-1},{min:10,max:1},{enabledWhen:{field:"Ghost",equals:"Yes"}}])
   assert.throws(()=>mapped("",{fields:{Job:{key:"Job",...spec}}}));
 const c=mapped(),item=c.add();
 c.read=f=>f.value;
 for(const text of ["bad\u0000","\ud800","\uffff"])assert.throws(()=>c.serialize([mockRow(item,"2",text)]),/XML character/);
 assert.match(c.serialize([mockRow(item,"2","Café 🚲")]),/Café 🚲/);
 assert.throws(()=>c.serialize([mockRow(item,"2","test"),mockRow(item,"2","duplicate")]));
 assert.throws(()=>c.serialize([mockRow(mapped().add(),"2","foreign")]));
});

test("save guard applies only to the owning view, fails closed and detaches",()=>{
 const dom=new JSDOM('<div class="panel"><x-marker></x-marker><button name="Save"><span>Go</span></button><button name="Cancel"></button></div><div class="panel"><button name="Save"></button></div>');
 const {document,AbortController,MouseEvent}=dom.window;
 const marker=document.querySelector("x-marker");
 marker.SaveButtons="Save; Create";
 marker._status=document.createElement("div");
 marker.append(marker._status);
 const install=new Function("AbortController",read("../src/repeater.js")+";return installSaveGuard")(AbortController);
 const hit=e=>e.dispatchEvent(new MouseEvent("click",{bubbles:true,cancelable:true}));
 const [save,cancel,other]=document.querySelectorAll("button");
 install(marker);
 assert.equal(hit(save),false);
 marker.validate=()=>false;
 assert.equal(hit(save.firstChild),false);
 assert.equal(hit(other),true);
 assert.equal(hit(cancel),true);
 marker.validate=()=>{throw Error("unavailable")};
 assert.equal(hit(save),false);
 let checks=0;
 marker.validate=()=>{checks++;assert.equal(hit(save),false);return true};
 install(marker);
 assert.equal(hit(save),true);
 assert.equal(checks,1);
 marker.validate=()=>false;
 marker._guard.abort();
 assert.equal(hit(save),true);
 dom.window.close();
});

test("Designer and runtime both bind configured properties",()=>{
 for(const file of ["control-designtime.js","control-runtime.js"]){
   const dom=new JSDOM("<body/>",{runScripts:"outside-only"});
   const {window}=dom;
   window.K2BaseControl=class extends window.HTMLElement {attributeChangedCallback(){}};
   window.eval(read("../control/"+file));
   const m=window.document.createElement("rsx-table-rows");
   m.setAttribute("savebuttons","Create; Update");
   m.setAttribute("rowschema",'{"min":0}');
   assert.equal(m.SaveButtons,"Create; Update");
   assert.equal(m.RowSchema,'{"min":0}');
   dom.window.close();
 }
});


test("daily and combined totals use decimal hundredths and independent row values",()=>{
 const fields={A:{key:"A",type:"System.Double",scale:2},B:{key:"B",type:"System.Double",scale:2}};
 const codec=new RowCodec("",JSON.stringify({fields,summaries:[{name:"First",fields:["A"]},{name:"Both",fields:["A","B"]}]}));
 codec.configure([{name:"A"},{name:"B"}]);
 codec.read=f=>f.value;
 const row=(a,b)=>({fields:[{name:"A",value:a},{name:"B",value:b}]});
 const out=codec.present([row("1.25","2.20"),row("3.75","0.10")],true);
 assert.deepEqual(out.summaries.map(s=>s.value),[500,730]);
});
test("unique keys reject trimmed case variations without changing the saved source",()=>{
 const codec=mapped("",{fields:{Job:{key:"Job",unique:true}}});
 codec.read=f=>f.value;
 const rows=[mockRow(codec.add(),"1"," A "),mockRow(codec.add(),"2","a")];
 rows[1].row.dataset={line:2};
 assert.throws(()=>codec.serialize(rows),/Duplicate Job on row 2/);
 rows[1].fields[1].value="B";
 assert.match(codec.serialize(rows),/>B</);
});
test("reject missing summary fields, repeated outputs and unsafe assignment targets",()=>{
 for(const summaries of [[{name:"X",fields:["Missing"]}],[{name:"X",fields:["Time spent"],output:"T"},{name:"Y",fields:["Time spent"],output:"T"}]])
  assert.throws(()=>mapped("",{...config,summaries}),/summary/);
 assert.throws(()=>mapped("",{fields:{Job:{key:"Job",assign:{target:"Missing",values:{}}}}}),/static choice/);
});


test("Designer stages settings, infers numeric fields and refuses stale writes",()=>{
 const {document,HTMLDialogElement,Event}=new JSDOM("").window;
 HTMLDialogElement.prototype.showModal=function(){this.open=true};
 HTMLDialogElement.prototype.close=function(){this.onclose()};
 const open=new Function("document","RowCodec",read("../src/settings.js")+";return openSettings")(document,RowCodec);
 const marker=document.createElement("div"),root=marker.attachShadow({mode:"open"});
 document.body.append(marker);
 const values={RowSchema:"",SaveButtons:""};
 const view={IsViewEdit:true,ViewCheckedOutStatus:1,ViewDesigner:{_getControlPropertyValue:(_,key)=>values[key]},
 propertyGrid:{controlid:"x",container:{find(selector){
   const key=selector.includes("rowschema")?"RowSchema":"SaveButtons";
   let val=values[key];
   return {length:1,prop:()=>false,val(v){if(v===undefined)return val;val=v;return this},trigger(){values[key]=val}};
 }}}};
 let displayed;
 marker._refresh=()=>{displayed=marker._schema};
 const start=()=>open(marker,{id:"x"},view,{buttons:["Save"],outputs:[],
   controls:[{name:"Units",kind:"TextBox",widget:"SFCTextBox",inferred:"System.Int32"}]});
 const click=text=>Array.from(root.querySelectorAll("button")).find(b=>b.textContent===text).click();
 const max=value=>{const el=root.querySelectorAll("input")[1];el.value=value;el.dispatchEvent(new Event("input"))};
 start();max(9);click("Cancel");assert.equal(values.RowSchema,"");
 start();max(0);click("Apply changes");assert.ok(root.querySelector(".error").textContent);
 max(180);click("Use K2 types for 1 unmapped field");root.querySelector("input[type=checkbox]").click();
 click("Apply changes");assert.equal(root.querySelector("dialog"),null);
 assert.equal(JSON.parse(values.RowSchema).fields.Units.type,"System.Int32");
 assert.equal(JSON.parse(values.RowSchema).max,180);assert.equal(values.SaveButtons,"Save");
 assert.equal(displayed,values.RowSchema);assert.equal(marker._saveButtons,"Save");
 start();assert.equal(root.querySelectorAll("input")[1].value,"180");
 assert.ok(root.querySelector("input[type=checkbox]").checked);
 max("");click("Apply changes");assert.equal(Object.hasOwn(JSON.parse(values.RowSchema),"max"),false);
 start();max(6);values.SaveButtons="Changed";click("Apply changes");
 assert.match(root.querySelector(".error").textContent,/refresh/);assert.equal(Object.hasOwn(JSON.parse(values.RowSchema),"max"),false);
});
