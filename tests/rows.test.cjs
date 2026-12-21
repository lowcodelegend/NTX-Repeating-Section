// SPDX-License-Identifier: GPL-3.0-only
"use strict";
const {JSDOM}=require("jsdom");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const {test}=require("node:test");
const read=path=>fs.readFileSync(__dirname+"/"+path,"utf8");
const src=read("../control/control-runtime.js");
const {DOMParser,XMLSerializer}=new JSDOM("").window;
const RowCodec=new Function("DOMParser","XMLSerializer",["xml-values","expressions","attachment-providers","row-logic","row-codec"].map(n=>read("../src/"+n+".js")).join("\n")+";return RowCodec")(DOMParser,XMLSerializer);
test("K2 Designer event labels fire once and only on the bound control instance",()=>{
 const {document,Event}=new JSDOM("").window;
 const binding=new DOMParser().parseFromString("<Events/>","application/xml");
 const source=src.slice(src.indexOf("const eventLabels="),src.indexOf("function starterChanged"));
 const emit=new Function("Event","formBindingXml",source+";return raiseSectionEvent")(Event,binding);
 const marker=document.body.appendChild(document.createElement("div"));marker.id="one_test";
 const manifest=JSON.parse(read("../control/manifest.json"));
 const seen=[];
 for(const {id,displayname} of manifest.events){
   for(const name of new Set([id,displayname]))marker.addEventListener(name,()=>seen.push(name));
   const rule=key=>{
     const event=binding.createElement("Event");
     event.setAttribute("SourceID",key);event.appendChild(binding.createElement("Name")).textContent=displayname;
     binding.documentElement.append(event);
   };
   rule("different_test");
   emit(marker,id);
   assert.deepEqual(seen.splice(0),[id]);
   rule("one_test");rule("one_test");
   emit(marker,id);
   assert.deepEqual(seen.splice(0),Array.from(new Set([id,displayname])));
 }
});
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
test("new Calendar defaults use the Nintex date format even if the user never edits the row",()=>{
 const fields={Trip:{key:"Day",default:"2028-02-29"},At:{key:"Visit",default:"2028-02-29T07:45:03"},
   Empty:{key:"Empty",default:"01/01/1900 00:00:00"}};
 const codec=new RowCodec("",JSON.stringify({fields}));
 const controls=Object.keys(fields).map(name=>({name,kind:"Calendar",time:name!=="Trip"}));
 codec.configure(controls);
 const item=codec.add();
 assert.equal(item.querySelector("Day").textContent,"02/29/2028 00:00:00");
 assert.equal(item.querySelector("Visit").textContent,"02/29/2028 07:45:03");
 assert.equal(item.querySelector("Empty").textContent,"01/01/1900 00:00:00");
 const values=controls.map((c,i)=>({...c,original:i===2?"":fields[c.name].default}));
 codec.read=f=>f.original;
 const xml=codec.serialize([{item,fields:values,row:{querySelector:()=>null}}],true);
 assert.match(xml,/>02\/29\/2028 07:45:03<\/Visit>/);
});
test("configuration catches a bad Calendar default before a new row is added",()=>{
 for(const value of ["2026-02-29","2028-02-29T10:01:00"]){
   const codec=new RowCodec("",JSON.stringify({fields:{Trip:{key:"Day",default:value}}}));
   assert.throws(()=>codec.configure([{name:"Trip",kind:"Calendar"}]),/default for Trip/);
 }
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
 assert.equal(codec.productCents("1","1.0000001"),100);
 assert.equal(codec.productCents("-1.5","0.67"),-101);
 assert.equal(codec.productCents("0.67","1.5"),101);
 assert.ok(Number.isNaN(codec.productCents("1","1."+"0".repeat(29))));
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

test("Table links use fixed read-only URLs and never copy editor markup",()=>{
 const {document}=new JSDOM("<a>Help &amp; information</a>",{url:"https://example.org/view/"}).window;
 const el=document.querySelector("a"),def=document.createElement("control");
 def.setAttribute("Type","Hyperlink");
 const parse=new Function(read("../src/table-layout.js")+";return staticLink")();
 const source={_url:"/help?a=1&b=2",_target:"_blank",_isReadOnly:true};
 const link=parse(el,def,source);
 assert.equal(link.text,"Help & information");
 assert.equal(link.href,"https://example.org/help?a=1&b=2");
 assert.ok(link.blank&&!link.disabled&&!link.hidden);
 assert.ok(parse(el,def,{...source,_isEnabled:false}).disabled);
 for(const url of ["","javascript:void(0)","data:text/html,hello","https://name@example.com/"])
   assert.throws(()=>parse(el,def,{...source,_url:url}),/Hyperlink/);
 assert.throws(()=>parse(el,def,{...source,_isReadOnly:false}),/Hyperlink/);
 for(const key of ["FieldID","ExpressionID"]){
   def.setAttribute(key,"bound");
   assert.throws(()=>parse(el,def,source),/Hyperlink/);
   def.removeAttribute(key);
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


function designerFixture(){
 const {document,HTMLDialogElement,Event}=new JSDOM("").window;
 HTMLDialogElement.prototype.showModal=function(){this.open=true};
 HTMLDialogElement.prototype.close=function(){this.onclose()};
 const open=new Function("document","RowCodec",["expressions","formula-input","settings"].map(n=>read("../src/"+n+".js")).join("\n")+";return openSettings")(document,RowCodec);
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
 return {open,marker,view,root,values,Event,get displayed(){return displayed}};
}
test("Designer offers native products directly in totals and retains XML mappings",()=>{
 for(const existing of [true,false]){
   const {open,marker,view,root,values,Event}=designerFixture();
   const controls=[{name:"Amount",widget:"SFCTextBox",kind:"TextBox",inferred:"System.Double"},
     {name:"Qty",widget:"SFCTextBox",kind:"TextBox",inferred:"System.Int32"},
     {name:"LineTotal",widget:"SFCLabel",kind:"DataLabel",hasExpression:true,product:["Amount","Qty"]}];
   if(existing)values.RowSchema=JSON.stringify({fields:{Amount:{key:"Price",type:"System.String"},Qty:"Quantity"}});
   open(marker,{id:"x"},view,{buttons:[],outputs:[],controls});
   const click=text=>Array.from(root.querySelectorAll("button")).find(b=>b.textContent===text).click();
   const field=name=>Array.from(root.querySelectorAll("label")).find(l=>l.textContent===name).querySelector("input");
   click("+ Add total");field("Name").value="Total";field("Name").dispatchEvent(new Event("input"));
   field("LineTotal").click();click("Apply changes");
   assert.equal(root.querySelector("dialog"),null);
   const cfg=JSON.parse(values.RowSchema);
   assert.deepEqual(cfg.summaries[0].fields,["LineTotal"]);
   assert.deepEqual(cfg.fields.LineTotal.product,["Amount","Qty"]);
   assert.equal(cfg.fields.LineTotal.allowMissing,true);
   assert.deepEqual(cfg.fields.Amount,existing?{key:"Price",type:"System.String"}:{key:"Amount",type:"System.Double",scale:2});
   assert.deepEqual(cfg.fields.Qty,existing?"Quantity":{key:"Qty",type:"System.Int32"});
 }
});
test("native products accept either order, numeric Text Boxes and fractional quantities",()=>{
 for(const a of ["System.Int32","System.Double","System.Decimal","System.String"])
 for(const b of ["System.Int32","System.Double","System.Decimal","System.String"]){
   const fields={Amount:{key:"Amount",type:a},Qty:{key:"Qty",type:b},
     LineTotal:{key:"LineTotal",type:"System.Double",allowMissing:true,product:["Amount","Qty"]}};
   const c=new RowCodec("",JSON.stringify({fields,summaries:[{name:"Total",fields:["LineTotal"]}]}));
   const amount=a==="System.Int32"?"2":"0.67",qty=b==="System.Int32"?"3":"1.5";
   const cents=amount==="2"?(qty==="3"?600:300):(qty==="3"?201:101);
   const controls=[{name:"Amount",widget:"SFCTextBox",read:()=>amount},{name:"Qty",widget:"SFCTextBox",read:()=>qty},
     {name:"LineTotal",widget:"SFCLabel",el:{textContent:String(Number(amount)*Number(qty))}}];
   c.configure(controls);
   const rows=[1,2].map(()=>({item:c.add(),fields:controls,row:{querySelector:()=>null}}));
   assert.equal(c.present(rows,true).summaries[0].value,2*cents);
   const xml=c.serialize(rows,true);
   assert.equal(new DOMParser().parseFromString(xml,"application/xml").querySelector("LineTotal").textContent,(cents/100).toFixed(2));
   controls[1].read=()=>"oops";
   assert.throws(()=>c.serialize(rows,true),/Qty.*LineTotal.*row 1/);
 }
});
test("Designer maps a plain Data Label before a calculation exists and offers it for totals",()=>{
 const {open,marker,view,root,values,Event}=designerFixture();
 const controls=[{name:"LineTotal",kind:"DataLabel",widget:"SFCLabel",inferred:"System.String",product:[]}];
 open(marker,{id:"x"},view,{buttons:[],outputs:["Total Text Box"],controls});
 const click=text=>Array.from(root.querySelectorAll("button")).find(b=>b.textContent===text).click();
 const field=name=>Array.from(root.querySelectorAll("label")).find(l=>l.firstElementChild.textContent===name||l.textContent===name).querySelector("input,select");
 const change=(el,value)=>{el.value=value;el.dispatchEvent(new Event(el.tagName==="SELECT"?"change":"input"))};
 click("+ Add total");assert.match(root.textContent,/No numeric fields/);
 change(field("Name"),"Total");change(field("Write to View field"),"Total Text Box");
 click("Apply changes");assert.match(root.querySelector(".error").textContent,/Select at least one numeric field/);
 click("LineTotal");click("Customize field");change(field("Stored type"),"System.Double");
 assert.equal(field("Decimal places").value,"2");
 click("Total");field("LineTotal").click();click("Apply changes");
 assert.equal(root.querySelector("dialog"),null);
 const cfg=JSON.parse(values.RowSchema);
 assert.deepEqual(cfg.fields.LineTotal,{key:"LineTotal",type:"System.Double",scale:2});
 assert.deepEqual(cfg.summaries[0].fields,["LineTotal"]);
 assert.equal(cfg.summaries[0].output,"Total Text Box");
 controls.push(...["Qty","Unit"].map(name=>({name,kind:"TextBox",widget:"SFCTextBox",inferred:"System.Int32"})));
 open(marker,{id:"x"},view,{buttons:[],outputs:["Total Text Box"],controls,viewNames:[]});
 click("LineTotal");field("Calculate this field").click();
 change(root.querySelector("textarea"),"[Qty] * [Unit]");
 click("Apply changes");
 assert.equal(JSON.parse(values.RowSchema).fields.LineTotal.formula,"[Qty] * [Unit]");
 const codec=new RowCodec("",values.RowSchema);
 assert.throws(()=>codec.configure([{...controls[0],hasExpression:true},...controls.slice(1)]),/native calculation/);
 cfg.fields.LineTotal.scale=3;
 assert.throws(()=>new RowCodec("",JSON.stringify(cfg)).configure(controls),/Decimal places.*LineTotal/);
});
test("Designer stages settings, infers numeric fields and refuses stale writes",()=>{
 const fixture=designerFixture(),{open,marker,view,root,values,Event}=fixture;
 const start=()=>open(marker,{id:"x"},view,{buttons:["Save"],outputs:[],
   controls:[{name:"Units",kind:"TextBox",widget:"SFCTextBox",inferred:"System.Int32"}]});
 const click=text=>Array.from(root.querySelectorAll("button")).find(b=>b.textContent===text).click();
 const setting=label=>Array.from(root.querySelectorAll("label")).find(e=>e.textContent===label).querySelector("input");
 const max=value=>{const el=setting("Maximum rows");el.value=value;el.dispatchEvent(new Event("input"))};
 start();max(9);click("Cancel");assert.equal(values.RowSchema,"");
 start();max(0);click("Apply changes");assert.ok(root.querySelector(".error").textContent);
 max(180);click("Use K2 types for 1 unmapped field");setting("Save").click();
 click("Apply changes");assert.equal(root.querySelector("dialog"),null);
 assert.equal(JSON.parse(values.RowSchema).fields.Units.type,"System.Int32");
 assert.equal(JSON.parse(values.RowSchema).max,180);assert.equal(values.SaveButtons,"Save");
 assert.equal(fixture.displayed,values.RowSchema);assert.equal(marker._saveButtons,"Save");
 start();assert.equal(setting("Maximum rows").value,"180");
 assert.ok(setting("Save").checked);
 max("");click("Apply changes");assert.equal(Object.hasOwn(JSON.parse(values.RowSchema),"max"),false);
 start();max(6);values.SaveButtons="Changed";click("Apply changes");
 assert.match(root.querySelector(".error").textContent,/refresh/);assert.equal(Object.hasOwn(JSON.parse(values.RowSchema),"max"),false);
});

test("Designer requires explicit text component mapping, including after a control is replaced",()=>{
 const {document,HTMLDialogElement}=new JSDOM("").window;
 HTMLDialogElement.prototype.showModal=function(){this.open=true};
 HTMLDialogElement.prototype.close=function(){this.onclose()};
 const open=new Function("document","RowCodec",read("../src/settings.js")+";return openSettings")(document,RowCodec);
 const marker=document.createElement("div"),root=marker.attachShadow({mode:"open"});
 document.body.append(marker);
 const values={RowSchema:"",SaveButtons:""};
 const view={ViewDesigner:{_getControlPropertyValue:(_,key)=>values[key]},propertyGrid:{controlid:"m",container:{find(selector){
   const key=selector.includes("rowschema")?"RowSchema":"SaveButtons";
   let val=values[key];
   return {length:1,prop:()=>false,val(v){if(v===undefined)return val;val=v;return this},trigger(){values[key]=val}};
 }}}};
 const control={kind:"lab-part-code",name:"Part",simpleComponent:true,inferred:"System.String"};
 open(marker,{id:"m"},view,{buttons:[],outputs:[],controls:[control]});
 const button=name=>Array.from(root.querySelectorAll("button")).find(b=>b.textContent===name);
 assert.ok(!button("Use K2 types for 1 unmapped field"));
 button("Apply changes").click();
 assert.match(root.querySelector(".error").textContent,/Repeat text value/);
 assert.equal(values.RowSchema,"");
 button("Part").click();
 button("Repeat text value").click();
 button("Apply changes").click();
 const saved=JSON.parse(values.RowSchema);
 assert.deepEqual(saved.fields.Part,{key:"Part",type:"System.String",componentTag:"lab-part-code"});
 const setup=c=>new RowCodec("",values.RowSchema).configure([c]);
 assert.doesNotThrow(()=>setup(control));
 assert.throws(()=>setup({...control,kind:"other-component"}),/Repeat text value/);
 assert.throws(()=>setup({...control,simpleComponent:false,kind:"TextBox"}),/changed/);
 assert.throws(()=>setup({...control,kind:"rsx-table-rows"}),/Repeat text value/);
});

// Validation groups contain full instance IDs in both View and Form rules.
const projectValidation=new Function(read("../src/validation-groups.js")+";return rowValidationGroups")();
test("native groups keep unrelated fields, handle zero rows and restore original definitions",()=>{
 const group=(id,required)=>'<ValidationGroup ID="'+id+'"><ValidationGroupControls>'+
  '<ValidationGroupControl ID="member-'+id+'" ControlID="v_employee" IsRequired="'+required+'"/>'+
  '<ValidationGroupControl ID="other-'+id+'" ControlID="other_employee" IsRequired="true"/>'+
  '</ValidationGroupControls></ValidationGroup>';
 const doc=new DOMParser().parseFromString('<Controllers>'+group("form",true)+group("view",false)+'</Controllers>',"application/xml");
 const before=doc.documentElement.outerHTML;
 const link=projectValidation(doc,new Set(["v_employee"]));
 const ids=()=>Array.from(doc.querySelectorAll("ValidationGroupControl"),n=>n.getAttribute("ControlID"));
 link.start();
 assert.deepEqual(ids(),["other_employee","other_employee"]);
 const add=id=>{
   const row={};
   link.attach(row,template=>{
     const entry=template.cloneNode(true);
     entry.setAttribute("ControlID",id);
     entry.setAttribute("ID",crypto.randomUUID());
     return entry;
   });
   return row;
 };
 const a=add("row1"),b=add("row2");
 assert.deepEqual(ids(),["row1","row2","other_employee","row1","row2","other_employee"]);
 assert.deepEqual(b.members.map(n=>n.getAttribute("IsRequired")),["true","false"]);
 a.members.forEach(n=>n.remove());
 assert.deepEqual(ids(),["row2","other_employee","row2","other_employee"]);
 b.members.forEach(n=>n.remove());
 link.restore();
 assert.equal(doc.documentElement.outerHTML,before);
});
test("conditional group entries fail before changing any membership",()=>{
 const doc=new DOMParser().parseFromString('<ValidationGroupControls><ValidationGroupControl ControlID="x"/><ValidationGroupControl ControlID="y"><Condition/></ValidationGroupControl></ValidationGroupControls>',"application/xml");
 const before=doc.documentElement.outerHTML;
 assert.throws(()=>projectValidation(doc,new Set(["x","y"])),/Conditional/);
 assert.equal(doc.documentElement.outerHTML,before);
});
test("lookup reads share keys within one source and preserve duplicate captions",async()=>{
 const {lookupList}=new Function(read("../src/lookups.js")+";return {lookupList}")();
 let reads=0;
 const make=()=>({lookup:{get_element:()=>({isConnected:true}),_doneSetItems:true,jqDropDown:{dropdown(){
   reads++;
   return [{value:"",text:""},{value:3,text:"Stand"},{value:"6",text:"Stand"}];
 }}}});
 const source=make();
 const lists=await Promise.all(Array.from({length:40},()=>lookupList(source,[])));
 assert.equal(reads,1);
 assert.deepEqual(lists[0].map(x=>[x.value,x.display]),[["3","Stand"],["6","Stand"]]);
 await lookupList(make(),[]);
 assert.equal(reads,2);
});
test("lookup templates only accept a direct row join and keep the K2 event intact",()=>{
 const events=new DOMParser().parseFromString('<Event SourceID="p" Type="User"><Name>OnChange</Name><Handler><Action Type="Execute" ExecutionType="Synchronous" ControlID="c" ObjectID="list"><Parameter SourceType="Control" SourceID="p" TargetType="ObjectProperty" TargetID="Category"/><Result SourceType="Result" SourceID="list" TargetType="Control" TargetID="c"/></Action></Handler></Event>',"application/xml");
 const run=new Function(read("../src/lookups.js")+";return lookupEvents")();
 const controls=()=>[{id:"p",lookup:{}},{id:"c",lookup:{_associationSO:"list"}}];
 const pair=controls();
 assert.deepEqual(run(pair,[events.documentElement]),[]);
 assert.equal(pair[1].parent,pair[0]);
 events.querySelector("Result").setAttribute("TargetID","outside");
 assert.throws(()=>run(controls(),[events.documentElement]),/parent join/);
});
function joinRule(parent,...children){
 const actions=children.map(child=>`<Action Type="Execute" ExecutionType="Synchronous" ControlID="${child}" ObjectID="list"><Parameter SourceType="Control" SourceID="${parent}" TargetType="ObjectProperty" TargetID="Key"/><Result SourceType="Result" SourceID="list" TargetType="Control" TargetID="${child}"/></Action>`).join("");
 return new DOMParser().parseFromString(`<Event SourceID="${parent}" Type="User"><Name>OnChange</Name><Handler>${actions}</Handler></Event>`,"application/xml").documentElement;
}
const lookupControls=(...ids)=>ids.map(id=>({id,lookup:{_associationSO:"list"}}));
const bindLookups=new Function(read("../src/lookups.js")+";return lookupEvents")();
test("a row parent supports both a chain and sibling lists in any rule order",()=>{
 const controls=lookupControls("country","city","district","branch");
 const first=joinRule("country","city","branch");
 assert.deepEqual(bindLookups(controls,[joinRule("city","district"),first]),[]);
 assert.deepEqual(controls[0].children.map(c=>c.id),["city","branch"]);
 assert.equal(controls[2].parent.parent,controls[0]);
 assert.equal(first.querySelectorAll("Action").length,2);
});
test("cycles and multiple parents for one child fail before mounting",()=>{
 for(const rules of [[joinRule("a","b"),joinRule("b","c"),joinRule("c","a")],
                     [joinRule("a","c"),joinRule("b","c")],[joinRule("a","a")]])
   assert.throws(()=>bindLookups(lookupControls("a","b","c"),rules),/parent join/);
});
test("external parents must belong to the same view instance",()=>{
 assert.throws(()=>bindLookups(lookupControls("one_child"),[],[joinRule("two_parent","one_child")]),/parent join/);
});


test("shared filters wait once for late parent choices and release the wait after teardown",async()=>{
 const ticks=[];
 const {parentLoading,waitForParent}=new Function("setTimeout",read("../src/lookups.js")+";return {parentLoading,waitForParent}")(resolve=>ticks.push(resolve));
 const lookup={_dataSourceType:"SmartObject",_doneSetItems:false},c={subscribers:2,parent:{lookup}};
 assert.equal(parentLoading(lookup),true);
 assert.equal(parentLoading({_dataSourceType:"Static",_doneSetItems:false}),false);
 const a=waitForParent(c),b=waitForParent(c);
 assert.equal(a,b);assert.equal(ticks.length,1);
 lookup._doneSetItems=true;ticks.shift()();
 await a;assert.equal(c.parentWait,null);
 lookup._doneSetItems=false;
 const later=waitForParent(c);
 c.subscribers=0;ticks.shift()();
 await later;
 assert.equal(c.parentWait,null);assert.equal(ticks.length,0);
});
test("a silent change of a shared lookup blocks stale child values at save time",()=>{
 const check=new Function(read("../src/sections.js")+";return readyRows")();
 const row={fields:[{name:"Product",currentFilter:()=>false}]};
 assert.throws(()=>check([row]),/shared filter for Product/);
 row.fields[0].currentFilter=()=>true;
 assert.doesNotThrow(()=>check([row]));
});

// Designer settings and XML value contracts. These use isolated XML and no K2 server.
const tools=new Function("DOMParser","XMLSerializer","document",
  ["xml-values","expressions","extended-editors","row-content","methods"].map(n=>read("../src/"+n+".js")).join("\n")+
  ";return {iso,nfDate,checkedText,choiceParts,listCollection,listValue,encode,decode,pickerSelection,pickerPanel,pickerSearchFields,fileNames,richFragment,parseFormula,formulaReader,formulaText,Amount,rowMethods,singleMethod}")(DOMParser,XMLSerializer,new JSDOM("").window.document);

test("preserve wall-clock time and reject impossible or lossy dates",()=>{
 const {iso,nfDate}=tools;
 assert.equal(iso("12/21/2026 14:35:09",true),"2026-12-21T14:35:09");
 assert.equal(nfDate("2024-02-29T10:07:00",true),"02/29/2024 10:07:00");
 assert.equal(nfDate("",true),"01/01/1900 00:00:00");
 assert.equal(iso(nfDate("",true),true),"");
 assert.equal(iso("5/2/2026 00:00:00"),"2026-05-02");
 assert.throws(()=>iso("12/21/2026 14:35:09"),/Date and Time/);
 for(const s of ["12/31/2026 24:00:00","2026-02-29","2026-01-01T04:00:00Z","2026-13-01"])assert.throws(()=>iso(s,true));
});

test("boolean, radio and multi-value strings keep their separate Nintex encodings",()=>{
 const {checkedText,choiceParts,listCollection,listValue}=tools;
 for(const item of ["",false,"false","False"])assert.equal(checkedText(item),"False");
 assert.equal(checkedText("TRUE"),"True");
 assert.throws(()=>checkedText("yes"));
 assert.equal(listValue(listCollection("A & B;#Office;#<review>")),"A & B;#Office;#<review>");
 assert.equal(listValue(listCollection("")),"");
 assert.deepEqual(choiceParts("3;#Stand;#6;#Stand",true),[{key:"3",text:"Stand"},{key:"6",text:"Stand"}]);
 assert.throws(()=>choiceParts("3;#Stand;#6",true));
 assert.throws(()=>choiceParts("3;#Stand;#3;#Stand",true));
 assert.throws(()=>listCollection("Store;#;#Office"));
 assert.throws(()=>listValue("<!DOCTYPE collection><collection/>"));
 const cfg=new RowCodec("",JSON.stringify({fields:{Overnight:{key:"Overnight",default:"True"}}}));
 cfg.configure([{name:"Overnight",kind:"CheckBox"},{name:"Arrival",kind:"Calendar",time:true}]);
 const item=cfg.add();
 assert.equal(item.querySelector("Overnight").getAttribute("type"),"System.Boolean");
 assert.equal(item.querySelector("Overnight").textContent,"True");
 assert.equal(item.querySelector("Arrival").textContent,"01/01/1900 00:00:00");
});

test("typed nested RepeaterData survives two layers of escaping without exposing markup",()=>{
 const row=(codec,name,value)=>({row:{querySelector:()=>null},item:codec.add(),fields:[{name,value}]});
 const child=mapped(),parent=new RowCodec("","{}");
 parent.configure([{name:"Work",kind:"rsx-table-rows"}]);
 parent.read=child.read=f=>f.value;
 const notes="Jack's \"A & B\" <review> &amp; 文書";
 const xml=child.serialize([mockRow(child.add(),"2",notes),mockRow(child.add(),"0","")]);
 const value=parent.serialize([row(parent,"Work",xml)],true);
 assert.match(value,/&amp;lt;RepeaterData/);
 const parsed=new RowCodec(value,"{}");
 const work=parsed.items.querySelector("Work");
 assert.equal(work.children.length,0);
 assert.equal(work.getAttribute("type"),"System.String");
 assert.equal(tools.decode(work.textContent),xml);
 assert.equal(tools.decode(mapped(tools.decode(work.textContent)).items.querySelector("Task").textContent),notes);
});

test("row defaults, alternate styles, groups and permissions distinguish saved empty data",()=>{
 const cfg={min:0,initialRows:3,addText:"Another",alternate:"#dce3ee",allowAdd:"new",allowMove:"never",allowDelete:"edit",
   sectionClass:"rows",alternateClass:"even",itemClass:"row-item",groups:[{table:"Urgent",heading:"Contact",border:true}]};
 const saved=new RowCodec("<RepeaterData><Items/></RepeaterData>",JSON.stringify(cfg));
 const fresh=new RowCodec("",JSON.stringify(cfg));
 assert.deepEqual([fresh.can("allowAdd"),fresh.can("allowDelete"),saved.can("allowAdd"),saved.can("allowDelete")],[true,false,false,true]);
 assert.equal(saved.can("allowMove"),false);assert.equal(fresh.initialRows,3);
 assert.throws(()=>fresh.configure(controls),/Table/);
 fresh.configure(controls,["Urgent"]);
 for(const bad of [{max:1},{min:4},{addText:" "},{allowAdd:"form"},{initialRows:2.5},{alternate:"url(a)"},{itemClass:"a b"},{groups:[{},{}]}])
   assert.throws(()=>new RowCodec("",JSON.stringify({...cfg,...bad})));
});

test("preserve working accounts when a group resolves only partially",()=>{
 const {pickerSelection}=tools;
 const a="i:0#.w|lab\\example",b="i:0#.w|lab\\example2",both=a+";"+b;
 assert.ok(pickerSelection(both,b.toUpperCase()+";"+a).match);
 assert.deepEqual(pickerSelection(both,b),{match:false,kept:b,missing:1});
 assert.deepEqual(pickerSelection(a,b),{match:false,kept:"",missing:1});
 assert.equal(pickerSelection(both,a+";"+a).match,false);
 assert.ok(pickerSelection("","").match);
});

test("rich notes allow basic formatting and preserve other content as read-only",()=>{
 const {richFragment}=tools;
 const clean=richFragment('<p><b>Sign</b> &amp; <i>go</i></p><ul><li>One</li></ul>');
 assert.equal(clean.restricted,false);assert.equal(clean.tree.querySelector("b").textContent,"Sign");
 assert.equal(clean.tree.textContent,"Sign & goOne");
 for(const html of ['<div class="special">custom</div>',"<p>unclosed","<img src='x'>",'<a href="x">text</a>',"<script>untrusted()</script>"]){
   const {tree,restricted}=richFragment(html);assert.ok(restricted);assert.equal(tree.querySelector("script,img,a,[class]"),null);
 }
 const literal=richFragment('&lt;b&gt;literal&lt;/b&gt;');
 assert.equal(literal.tree.textContent,"<b>literal</b>");assert.equal(literal.tree.children.length,0);
});

test("file associations use names only and require distinct View helpers",()=>{
 const {fileNames}=tools;
 assert.deepEqual(fileNames("order.pdf;notes & comments.txt"),["order.pdf","notes & comments.txt"]);
 assert.deepEqual(fileNames(""),[]);
 for(const bad of ["../file","a;;b","b;","a\\b","\u0000",".."])assert.throws(()=>fileNames(bad));
 const storage={record:"Record",fileName:"Name",upload:"Store",download:"Get",unlink:true};
 const link=opts=>{
    const c=new RowCodec("",JSON.stringify({fields:{Proof:{key:"Proof",storage:opts}}}));
    c.configure([{name:"Proof",kind:"FilePostBack"}]);
    return c;
 };
 assert.equal(link(storage).columns.length,1);
 assert.equal(link({...storage,defer:true}).columns[0].storage.defer,true);
 for(const bad of [{defer:"yes"},{defer:true,upload:""}])assert.throws(()=>link({...storage,...bad}),/storage/);
 for(const bad of [{record:"Name"},{download:"Store"},{record:""},{unlink:"on"},{upload:"",download:""}])
    assert.throws(()=>link({...storage,...bad}),/file|storage/i);
});


const businessRows=[
 {Id:"3",Task:"Roof",Urgent:"False",Hours:"4.5",Price:"10.05",Discount:"0"},
 {Id:"6",Task:"Roof",Urgent:"True",Hours:"2",Price:"1.01",Discount:"25"},
 {Id:"3",Task:"Doors",Urgent:"False",Hours:"",Price:"2.50",Discount:"0"}
];
function evaluateFixture(text,i=0){
 const columns=Object.keys(businessRows[0]).map(name=>({name,type:["Hours","Price","Discount"].includes(name)?"System.Decimal":"System.String"}));
 const {root}=tools.parseFormula(text,new Set(columns.map(c=>c.name)));
 const evaluate=tools.formulaReader(columns,businessRows.map(r=>new Map(Object.entries(r))),key=>key==="Budget"?"20.00":"");
 return tools.formulaText(evaluate(root,i));
}
test("arithmetic, comparisons and IF use decimal ties and short-circuit rules",()=>{
 const ev=evaluateFixture;
 assert.equal(ev("ROUND([Price] * [Hours], 2)"),"45.23");
 assert.equal(ev("ROUND(-0.105, 2)"),"-0.11");
 assert.equal(ev("1 + 2 * 3 - 4 / (2 + 2)"),"6");
 assert.equal(ev("IF([Urgent] OR [Hours] > 4 AND NOT EMPTY([Task]), [Hours], 1 / 0)"),"4.5");
 assert.equal(ev("IF(FALSE, 1/0, ABS(-2))"),"2");
 assert.equal(ev("0.1 + 0.2 = 0.3"),"True");
 assert.equal(ev("0.1 + 0.2 > 0.3"),"False");
 assert.equal(ev('IF(EMPTY([Hours]), "none", [Task] & " / " & ROW())',2),"none");
 assert.equal(ev('CONTAINS([Task], "oo") AND LENGTH([Task]) = 4'),"True");
 assert.equal(ev("MIN(MAX([Hours], 5), 6)"),"5");
 assert.equal(ev('"" = 0'),"False");
 assert.throws(()=>ev("[Price]/0"),/zero/);
 assert.throws(()=>ev('ROUND("USD", 2)'),/decimal/);
});
test("aggregates, multi-column duplicates and external inputs use all rows",()=>{
 const ev=evaluateFixture;
 assert.equal(ev("SUM([Hours])"),"6.5");assert.equal(ev("AVERAGE([Hours])"),"3.25");
 assert.equal(ev("COUNT([Hours])"),"2");assert.equal(ev("ROWS()"),"3");
 assert.equal(ev('SUMIF([Price], [Task], "Roof")'),"11.06");
 assert.equal(ev("SUMIF([Price], [Id], [Id])",2),"12.55");
 assert.equal(ev("COUNTIF([Urgent], TRUE)"),"1");
 assert.equal(ev("COUNTIF([Task], [Task])",0),"2");
 assert.equal(ev("SUM([Price]) < [View.Budget]"),"True");
 assert.equal(ev("MIN([Price])"),"1.01");assert.equal(ev("MAX([Hours])"),"4.5");
 assert.equal(ev("DUPLICATE([Id],[Urgent])",2),"True");
 assert.equal(ev("DUPLICATE([Id],[Urgent])",1),"False");
 assert.equal(ev("DUPLICATE([Id],[Task])",0),"False");
});
test("unknown names, arbitrary calls and incomplete expressions are rejected",()=>{
 for(const expr of ["","[Missing] + 1","[View.]","alert(2)","[Task].toString()","window.x","a => 3",
   "IF(1,2)","SUM(1)","MIN()","1 2","(","1 +","COUNTIF([Id])","[Id] /* note */","3; 4"])
   assert.throws(()=>evaluateFixture(expr),undefined,expr);
 assert.equal(evaluateFixture('"A ""quote"""'),'A "quote"');
 const parsed=tools.parseFormula("[Qty]]left]+[View.Price]",new Set(["Qty]left"]));
 assert.deepEqual([...parsed.local],["Qty]left"]);assert.deepEqual([...parsed.external],["Price"]);
});
function calculationFixture(overrides={}){
 const fields={After:{key:"After",type:"System.Decimal",scale:2,formula:"[Before] / SUM([Before]) * 100"},
   Before:{key:"Before",type:"System.Decimal",scale:2,formula:"[Qty]*[Rate]"},
   Rate:{key:"Rate",type:"System.Decimal",scale:3},Qty:{key:"Qty",type:"System.Int32"},Name:"Name"};
 const rules=[{when:"[Qty] > 1 AND [Before] > 0",field:"Name",action:"require"},
     {when:"[Qty] > 1",field:"Details",action:"highlight",message:"Check quantities"},
     {when:"SUM([Before]) > [View.Budget]",action:"rejectSection",message:"Over budget"}];
 const cfg={fields,rules,...overrides};
 const c=new RowCodec("",JSON.stringify(cfg));
 const controls=Object.keys(cfg.fields).map(name=>({name,widget:"SFCTextBox"}));
 c.configure(controls,["Details"]);c.read=f=>f.value;
 let budget="10";
 if(c.logic)c.logic.readView=()=>budget;
 function row(n,v){
   return {row:{dataset:{line:n},querySelector:()=>null},item:c.add(),fields:controls.map(f=>({...f,value:v[f.name]||""}))};
 }
 const rows=[row("1",{Qty:"2",Rate:"1.025"}),row("2",{Qty:"3",Rate:"2.000",Name:"work"})];
 return {c,fields,rows,setBudget:v=>budget=v};
}
test("dependent formulas resolve before cross-row totals and rejection never rewrites source XML",()=>{
 const {c,rows,setBudget}=calculationFixture();
 const original=c.doc.documentElement.outerHTML;
 const state=c.present(rows);
 assert.equal(state.calculation.results.get(rows[0]).values.get("After"),"25.47");
 assert.equal(state.calculation.results.get(rows[1]).values.get("After"),"74.53");
 assert.equal(state.calculation.results.get(rows[0]).effects.get("Details").message,"Check quantities");
 assert.throws(()=>c.serialize(rows,true),/Complete Name on row 1/);
 rows[0].fields.find(f=>f.name==="Name").value="fuel";
 const xml=c.serialize(rows,true);
 assert.match(xml,/>2\.05<\/Before>/);assert.match(xml,/>74\.53<\/After>/);
 setBudget("7");assert.throws(()=>c.serialize(rows,true),/Over budget/);
 assert.equal(c.doc.documentElement.outerHTML,original);
 rows[0].fields.find(f=>f.name==="Rate").value="abc";
 assert.throws(()=>c.serialize(rows),/decimal/);
});
test("cycles and row references outside aggregates are authoring errors",()=>{
 const {fields}=calculationFixture();
 assert.throws(()=>calculationFixture({fields:{...fields,Before:{...fields.Before,formula:"[After] + 1"}}}),/Circular/);
 for(const when of ["[Qty] = 0","COUNTIF([Qty], [Qty]) = 1","ROW() > 2","DUPLICATE([Name])"]){
   assert.throws(()=>calculationFixture({rules:[{when,action:"rejectSection",message:"bad scope"}]}),/aggregates/);
 }
 assert.throws(()=>calculationFixture({rules:[{when:"TRUE",field:"Missing",action:"hide"}]}),/choose a field/);
 assert.throws(()=>calculationFixture({summaries:[{name:"Total",fields:["Before"],output:"Budget"}]}),/total output/);
});
test("automatic row actions only allow local parameters and separate outputs on one K2 action",()=>{
 const source='<Event SourceID="get" SourceType="Control" Type="User"><Name>OnClick</Name><Handler>'+
   '<Action Type="Execute" ExecutionType="Synchronous" ObjectID="demo" Method="Read">'+
   '<Parameter SourceID="id" SourceType="Control" TargetType="ObjectProperty" IsRequired="true"/>'+
   '<Result SourceType="ObjectProperty" TargetType="Control" TargetID="out"/></Action></Handler></Event>';
 const parse=xml=>new DOMParser().parseFromString(xml,"application/xml").documentElement;
 const resolve=xml=>{
   const controls=[{id:"get",name:"Load",kind:"Button"},{id:"id",name:"Product",kind:"DropDown"},{id:"out",name:"Price",widget:"SFCTextBox"}];
   const c=new RowCodec("",JSON.stringify({actions:[{button:"Load",when:"Product"}]}));
   c.configure(controls);
   return tools.rowMethods(controls,[parse(xml)],c);
 };
 const [action]=resolve(source);assert.deepEqual(action.outputs,["Price"]);
 assert.deepEqual(action.inputs,[{name:"Product",required:true}]);assert.equal(action.trigger,"Product");
 for(const bad of [source.replace('TargetID="out"','TargetID="id"'),source.replace('SourceID="id"','SourceID="elsewhere"'),
    source.replace("Synchronous","Async"),source.replace("<Action ","<Condition/><Action "),source.replace("</Handler>","<Action/></Handler>")])
   assert.throws(()=>resolve(bad));
});


test("cross-row comparisons distinguish high precision rates before display rounding",()=>{
 const cols=[{name:"Rate",type:"System.Decimal"},{name:"Value",type:"System.Int32"}];
 const data=["0.1000000000001","0.1000000000002"].map((v,i)=>new Map([["Rate",v],["Value",String(i+1)]]));
 const read=tools.formulaReader(cols,data);
 const expr=t=>tools.parseFormula(t,new Set(["Rate","Value"])).root;
 const dup=expr("DUPLICATE([Rate])"),total=expr("SUMIF([Value], [Rate], [Rate])");
 assert.equal(read(dup,0),false);
 assert.equal(String(read(total,0)),"1");assert.equal(String(read(total,1)),"2");
});


test("Count rows summaries include blank rows and allow a zero-row section",()=>{
 const sum={name:"Lines",show:true,count:true,fields:[]};
 const tally=mapped("",{min:0,summaries:[sum]});
 tally.read=f=>f.value;
 assert.equal(tally.present([],true).summaries[0].value,0);
 const rows=[mockRow(tally.add(),"",""),mockRow(tally.add(),"3","entry")];
 assert.equal(tally.present(rows,true).summaries[0].value,200);
 assert.throws(()=>mapped("",{summaries:[{...sum,fields:["Time spent"]}]}),/summary/);
});
test("the original tag, Value and Changed stay available alongside row methods and events",()=>{
 const manifest=JSON.parse(read("../control/manifest.json"));
 assert.equal(manifest.tagName,"rsx-table-rows");assert.equal(manifest.valuePropertyID,"Value");
 assert.deepEqual(manifest.methods.map(m=>m.id),["addRow","validateRows","uploadAttachments"]);
 assert.deepEqual(manifest.events.map(e=>e.id),["Changed","RowAdded","RowRemoved","RowMoved","RowsValid","RowsInvalid","AttachmentsReady","AttachmentsFailed","SharePointUploadBinding","SharePointDownloadBinding"]);
 assert.match(src,/Validate\(\)\{/);
 assert.match(src,/execute\(info\)/);
});


test("the upgrade checker opens one background tab and cleans it up even on attach or validation failure",async()=>{
 const script=read("../K2ReleaseCompatibilityTest.ps1").replaceAll("\r","");
 const part=script.slice(script.indexOf("let edge,context;"),script.indexOf("function sectionState"));
 for(const fail of ["","attach","validation"]){
   const log=[];
   class TestSocket{
     static OPEN=1;
     constructor(url){
       assert.equal(url.href,"ws://127.0.0.1:9999/devtools/browser/example");
       this.readyState=1;queueMicrotask(()=>this.onopen());
     }
     send(data){
       const {id,params,method}=JSON.parse(data);log.push(method);
       const emit=value=>this.onmessage({data:JSON.stringify({id,...value})});
       if(method==="Target.createTarget"){
         assert.deepEqual(params,{url:"about:blank",background:true});
         emit({result:{targetId:"new-test-tab"}});
       }else{
         assert.equal(method,"Target.attachToTarget");
         assert.equal(params.targetId,"new-test-tab");
         if(fail==="attach")emit({error:{message:"attach failed"}});
         else emit({result:{sessionId:"test-session"}});
       }
     }
     close(){this.readyState=3}
   }
   const get=async url=>{
     const p=new URL(url).pathname;
     if(p==="/json/version")return {json:()=>({webSocketDebuggerUrl:"ws://127.0.0.1:9999/devtools/browser/example"})};
     assert.equal(p,"/json/close/new-test-tab");
     log.push("close");return {ok:true};
   };
   const use=new Function("port","fetch","WebSocket","assert",part+";return withPage")("9999",get,TestSocket,assert);
   const work=use(async()=>{if(fail==="validation")throw Error("validation failed")});
   if(fail)await assert.rejects(work,new RegExp(fail+" failed"));else await work;
   assert.deepEqual(log,["Target.createTarget","Target.attachToTarget","close"]);
 }
});


test("mapped Data Labels load XML and total row-local transfers or calculated values",()=>{
 const {document}=new JSDOM("").window;
 const Codec=new Function("DOMParser","XMLSerializer","executeControlFunction","PopulateObject",
   ["xml-values","expressions","native-editors","row-logic","row-codec"].map(n=>read("../src/"+n+".js")).join("\n")+";return RowCodec")(
   DOMParser,XMLSerializer,(def,op,arg)=>{
     if(op==="GetValue")return def.value;
     assert.equal(op,"SetValue");def.value=arg.value;
   },class{constructor(_,value){this.value=value}});
 const fields={Qty:{key:"Qty",type:"System.Int32"},Unit:{key:"Unit",type:"System.Double",scale:2},
   LineTotal:{key:"LineTotal",type:"System.Double",scale:2}};
 const controls=Object.keys(fields).map(name=>({name,widget:name==="LineTotal"?"SFCLabel":"SFCTextBox"}));
 let xml="";
 for(const calculate of [false,true]){
   if(calculate)fields.LineTotal.formula="[Qty]*[Unit]";
   const c=new Codec(xml,JSON.stringify({fields,summaries:[{name:"Total",fields:["LineTotal"]}]}));
   c.configure(controls);
   const rows=[0,1].map(i=>{
     const row=document.createElement("div");row.dataset.field="LineTotal";
     const r={row,item:calculate?c.items.children[i]:c.add(),fields:controls.map(({name,widget})=>{
       const el=row.appendChild(document.createElement("span"));
       const def={getAttribute:()=>name+i};
       return {name,widget,el,def,...(name==="LineTotal"?{}:{read:()=>def.value,set:value=>def.value=value})};
     })};
     c.populate(r);return r;
   });
   const labels=()=>rows.map(r=>r.fields[2].def.value);
   if(!calculate){
     assert.equal(c.present(rows,true).summaries[0].value,0);
     rows.forEach((r,i)=>{r.fields[0].def.value=String(i+1);r.fields[1].def.value="1.25";r.fields[2].def.value="4.10"});
   }
   assert.deepEqual(labels(),["4.10","4.10"]);
   assert.equal(c.present(rows,true).summaries[0].value,calculate?375:820);
   if(calculate)assert.deepEqual(labels(),["1.25","2.50"]);
   xml=c.serialize(rows,true);
   assert.match(xml,calculate?/>2\.50<\/LineTotal>/:/>4\.10<\/LineTotal>/);
 }
});


test("queued attachments follow row order, retry only failed files and never cross record keys",async()=>{
 const {document,Event,AbortController}=new JSDOM('<div class="view"><input id="proof_file-inputId"></div>').window;
 const node=(tag,text)=>{const el=document.createElement(tag);el.textContent=text||"";return el};
 const scope=document.querySelector(".view"),input=document.querySelector("input");
 const calls=[],events=[],controls={ID:{value:""},Name:{value:""},Upload:{id:"store"}};
 let selected,staged,failOnce=true;
 input.click=()=>{input.files=[{name:selected}];input.dispatchEvent(new Event("change"))};
 Object.defineProperty(input,"files",{writable:true,value:[]});
 input.addEventListener("change",()=>{staged=input.files[0].name});
 const simulate=async()=>{
   calls.push(staged);
   if(failOnce&&staged==="second.txt"){failOnce=false;throw Error("Upload failed")}
   controls.Name.value=staged;
 };
 const deps={document,node,AbortController,Event,
   DataTransfer:class{files=[];items={add:file=>this.files.push(file)}},
   localControl:(_,name)=>controls[name],buttonMethod:button=>button,
   $:el=>({SFCTextBox:(_,key,...args)=>args.length?(el.value=args[0]):el.value}),
   setEditor:()=>staged="",readEditor:()=>staged,invokeMethod:simulate,
   raiseSectionEvent:(_,name)=>events.push(name)};
 const {attach,upload}=new Function(...Object.keys(deps),read("../src/sections.js")+read("../src/row-content.js")+
   ";return {attach:attachRowFiles,upload:uploadPendingFiles}")(...Object.values(deps));
 const source={get_fileName:()=>staged,_isDenied:ext=>ext.toLowerCase()==="exe",_invalidMediaTypeFilter:ext=>ext==="zip"},host=scope.appendChild(node("div"));
 const section={rows:new Set(),host,sync(){}};
 const marker={_rows:section,isConnected:true,IsEnabled:true,Validate:()=>true,_status:node("span")};
 const field=()=>{
   const row=host.appendChild(node("div"));row.dataset.line="1";
   const f={el:row.appendChild(node("div"))};
   attach({id:"proof",source,name:"Proof",storage:{record:"ID",fileName:"Name",upload:"Upload",defer:true}},f,()=>{});
   f.set("");section.rows.add({row,fields:[f]});return f;
 };
 const a=field(),b=field();
 const pick=async(f,name)=>{selected=name;f.el.querySelector(":scope > button[data-file-edit]").click();await Promise.resolve()};
 for(const name of ["blocked.EXE","blocked.zip","missing"]){
   await pick(a,name);
   const alert=a.el.querySelector('[role="alert"]').textContent;
   assert.ok(alert.includes(name)&&alert.includes("not attached"));
   assert.equal(a.queued.length,0);assert.equal(staged,undefined);
 }
 controls.ID.value="10";await pick(a,"blocked.exe");
 assert.equal(staged,"");assert.deepEqual(calls,[]);
 assert.match(a.el.querySelector('[role="alert"]').textContent,/does not allow/);
 controls.ID.value="";staged=undefined;
 await pick(a,"second.txt");assert.equal(a.el.querySelector('[role="alert"]').textContent,"");await pick(b,"first.txt");await pick(a,"FIRST.txt");
 assert.equal(a.queued.length,1);assert.equal(a.read(),"");assert.equal(staged,undefined);
 await upload(marker);assert.deepEqual(calls,[]);assert.equal(events.at(-1),"AttachmentsFailed");
 host.prepend(host.lastElementChild);controls.ID.value="10";
 await Promise.all([upload(marker),upload(marker)]);
 assert.deepEqual(calls,["first.txt","second.txt"]);
 assert.equal(events.at(-1),"AttachmentsFailed");assert.equal(b.read(),"first.txt");assert.equal(a.read(),"");
 controls.ID.value="11";await upload(marker);assert.equal(calls.length,2);
 controls.ID.value="10";await upload(marker);assert.equal(events.at(-1),"AttachmentsReady");
 assert.deepEqual(calls,["first.txt","second.txt","second.txt"]);
 assert.equal(a.read(),"second.txt");assert.equal(a.queued.length,0);
 controls.ID.value="";await pick(a,"discard.txt");
 a.el.querySelector('[aria-label="Remove pending discard.txt"]').click();
 assert.equal(a.queued.length,0);assert.equal(a.read(),"second.txt");
 await pick(a,"removed-row.txt");a.release();assert.equal(a.queued.length,0);
});

test("a queued required file satisfies validation without exposing a filename or contents in XML",()=>{
 const codec=new RowCodec("",JSON.stringify({fields:{Proof:{key:"Evidence",required:true,
   storage:{record:"ID",fileName:"Name",upload:"Store",defer:true}}}}));
 const f={name:"Proof",kind:"FilePostBack",read:()=>"",queued:[]};
 codec.configure([f]);
 const r={item:codec.add(),fields:[f],row:{querySelector:()=>null}};
 assert.throws(()=>codec.serialize([r],true),/Complete Proof/);
 f.queued.push({name:"receipt.txt",data:"private"});
 assert.doesNotMatch(codec.serialize([r],true),/receipt|private/);
});


test("Designer suggests only unambiguous attachment actions for the selected field",()=>{
 const detect=new Function(read("../src/settings.js")+";return attachmentRules")();
 const rule=(name,a,b,out)=>`<Event Type="User" SourceType="Control" SourceName="${name}"><Name>OnClick</Name>
   <Handler><Action Type="Execute" ExecutionType="Synchronous">
   <Parameter SourceType="Control" SourceName="${a}" TargetType="ObjectProperty"/>
   <Parameter SourceType="Control" SourceName="${b}" TargetType="ObjectProperty"/>
   <Result SourceType="ObjectProperty" TargetType="Control" TargetName="${out}"/>
   </Action></Handler></Event>`;
 const upload=rule("Upload","Proof","ID","Name"),download=rule("Download","ID","Name","Proof");
 const run=xml=>detect(new DOMParser().parseFromString("<View>"+xml+"</View>","application/xml"),
    "Proof",["ID","Name"],["Upload","Download","Other"]);
 assert.deepEqual(run(download+upload),{record:"ID",fileName:"Name",upload:"Upload",download:"Download"});
 assert.equal(run(upload+rule("Other","ID","Proof","Name")),undefined);
 assert.equal(run(upload.replace("Synchronous","Asynchronous")),undefined);
 assert.equal(run(upload.replace("Proof","Other field")),undefined);
});


test("SharePoint provider reads directly through scoped K2 actions without mutating the View",async()=>{
 const xml=new DOMParser().parseFromString("<Events/>","application/xml");
 const calls=[],file={storage:{provider:"sharepoint",record:"Parent",smartObject:{
   id:"12345678-1234-1234-1234-123456789abc",name:"Attachments",label:"Attachments"}},id:"upload"};
 const provider=new Function("formBindingXml","executeEventAction","confirmedMethod","setEditor",
   read("../src/attachment-providers.js")+";return attachmentProviders.get('sharepoint')")(
   xml,a=>{
     calls.push(a);
     return {c:[{collection:[{fields:{ID:{value:"15"},LinkFilename:{value:"a & b.txt"},FileLeafRef:{value:"file value"}}}]}]};
   },task=>task,(c,value)=>c.value=value);
 provider.validate(file.storage);
 assert.throws(()=>provider.validate({...file.storage,upload:"wrong"}));
 assert.throws(()=>provider.verify(xml),/SharePoint/);
 const marker={id:"section"};
 assert.throws(()=>provider.connect(marker,file),/binding/);
 for(const op of provider.actions){
   const event=xml.createElement("Event");
   event.setAttribute("SourceID","section");event.setAttribute("Type","User");
   event.innerHTML=`<Name>${op.event}</Name><Handler><Action Type="Execute" ExecutionType="Synchronous" ObjectID="${file.storage.smartObject.id}" Method="bound">
     <Parameters><Parameter TargetType="ObjectProperty" TargetID="ID"/><Parameter TargetType="ObjectProperty" TargetID="${op.input}"/></Parameters>
   </Action></Handler>`;
   xml.documentElement.appendChild(event);
 }
 const before=xml.documentElement.outerHTML;
 const link=provider.connect(marker,file);
 await assert.rejects(link.upload("0","a & b.txt"),/item ID/);
 assert.equal(calls.length,0);
 assert.equal(await link.upload("15","a & b.txt"),"a & b.txt");
 assert.equal(calls[0].querySelector('[TargetID="FileLeafRef"]').getAttribute("SourceID"),"upload");
 await link.download("15","a & b.txt");
 assert.equal(calls[1].querySelector('[TargetID="LinkFilename"] SourceValue').textContent,"a & b.txt");
 assert.equal(file.value,"file value");
 await assert.rejects(link.upload("16","a & b.txt"),/confirm/);
 await assert.rejects(link.download("15","other.txt"),/confirm/);
 assert.equal(xml.documentElement.outerHTML,before);
 xml.querySelector("Event").setAttribute("IsEnabled","false");
 assert.throws(()=>provider.connect(marker,file),/binding/);
});


test("Picker rows inherit independent filters and skip SharePoint input parameters",()=>{
 const fields=["LoginName","Email","Title","UserIds","groupTitle","groupID"];
 const source={_getFilterPropertyArray:()=>fields,_smartObjectMethod:"GetUsers",_identifier:"LoginName",
  _filterProperty:'<FilterProps AllSelected="true"/>',
  _display:'<Template><Item SourceType="ObjectProperty" SourceID="Title"/></Template>'};
 const first=tools.pickerSearchFields(source);
 assert.deepEqual(first,fields.slice(0,3));
 first.pop();
 assert.equal(tools.pickerSearchFields(source).length,3);
 const other=tools.pickerSearchFields({...source,_smartObjectMethod:"List"});
 assert.deepEqual(other,fields);
 assert.notEqual(other,fields);
 const explicit={...source,_filterProperty:'<FilterProps><Item Id="Alias"/></FilterProps>',_getFilterPropertyArray:()=>["Alias"]};
 assert.deepEqual(tools.pickerSearchFields(explicit),["Alias"]);
});
test("every Picker gets independent search controls, labels and icons",()=>{
 const {document}=new JSDOM(`<div id="rtSearchConfig_secondPage_original_Primary_pickerSearch">
   <div id="rtSearchConfig_secondPageInternal_original" data-searchokbutton="OK" data-searchcancelbutton="Cancel"></div>
   <label id="label_original" for="find_original">Find</label>
   <input id="find_original" aria-labelledby="label_original">
   <svg><symbol id="icon"></symbol><use xlink:href="#icon"></use></svg></div>`).window;
 const original=document.body.firstElementChild;
 const left=tools.pickerPanel(original,"original","left"),right=tools.pickerPanel(original,"original","right");
 document.body.append(left,right);
 assert.equal(left.id,"rtSearchConfig_secondPage_left_Primary_pickerSearch");
 assert.equal(left.querySelector("#rtSearchConfig_secondPageInternal_left").dataset.searchokbutton,"OK");
 assert.equal(right.querySelector("label").control,right.querySelector("input"));
 assert.equal(right.querySelector("input").getAttribute("aria-labelledby"),"label_right");
 assert.equal(right.querySelector("use").getAttribute("xlink:href"),"#icon_right");
 const ids=Array.from(document.querySelectorAll("[id]"),e=>e.id);
 assert.equal(new Set(ids).size,ids.length);
 left.remove();
 assert.ok(document.getElementById("find_original")&&document.getElementById("find_right"));
});
