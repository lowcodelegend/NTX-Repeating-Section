# SPDX-License-Identifier: GPL-3.0-only
<#
.SYNOPSIS
Check the installed repeating section before and after a K2 upgrade.
.DESCRIPTION
Use a signed-in Edge test profile and a test form with one valid, populated
section. Optionally supply its Item View ID to check Configure in Designer.
-Server selects the project's six demo forms and requires the Equipment
Request Details View ID. Only that mode exercises the demo save buttons.
#>
[CmdletBinding(DefaultParameterSetName='Form')]
param(
    [Parameter(Mandatory,ParameterSetName='Form')][uri]$FormUrl,
    [Parameter(Mandatory,ParameterSetName='Demo')][uri]$Server,
    [Parameter(Mandatory,ParameterSetName='Demo')]
    [Parameter(ParameterSetName='Form')][guid]$ViewId,
    [ValidateRange(1024,65535)][int]$Port=9342,
    [string]$Node='C:\Program Files\K2\Node\node.exe'
)
$ErrorActionPreference='Stop'
$mode=$PSCmdlet.ParameterSetName
$target=if($mode -eq 'Demo'){$Server}else{$FormUrl}
if(!$target.IsAbsoluteUri -or $target.Scheme -ne 'https' -or $target.UserInfo){
    throw 'Supply an HTTPS test site or form URL without credentials.'
}
if($mode -eq 'Demo' -and ($Server.PathAndQuery -ne '/' -or $Server.Fragment)){
    throw 'Supply the HTTPS origin of the K2 demo server.'
}
if(!$PSBoundParameters.ContainsKey('Node') -and !(Test-Path -LiteralPath $Node)){$Node='node'}
if([int](& $Node -p 'process.versions.node.split(".")[0]') -lt 22){throw 'Use Node 22 or newer via -Node.'}
try {
    $edge=Invoke-RestMethod "http://127.0.0.1:$Port/json/version" -TimeoutSec 5
} catch {
    throw "Start a dedicated Edge test profile with remote debugging on localhost port $Port and sign in to K2."
}
Write-Host "Checking installed NTX Repeating Section on $($target.Host) with $($edge.Browser)"
$view=if($ViewId){$ViewId.ToString()}else{'none'}
@'
"use strict";
const assert=require("node:assert/strict");
const [mode,target,port,view]=process.argv.slice(2);
const demo=mode==="Demo",base=new URL(target).origin;
const expected={"Timesheet":41,"Stock order":919.5,"Budget request":42,"Delivery request":3.5,"Equipment Request":1225,"RSX.Native Expense":147};
async function exercise(name){
 const m=document.querySelector("rsx-table-rows"),rows=[...m._rows.rows],cfg=JSON.parse(m.RowSchema);
 const target=document.getElementsByName(cfg.summaries.find(s=>s.output).output)[0];
 const read=()=>Number(target.value.replaceAll(",",""));
 const summary=()=>m._status.nextElementSibling.textContent;
 const sleep=()=>new Promise(r=>setTimeout(r,290));
 const set=async(i,key,v)=>{
   const f=rows[i].fields.find(f=>f.name===key);
   executeControlFunction(f.def,"SetValue",new PopulateObject(null,v,f.def.getAttribute("ID")));
   f.el.dispatchEvent(new Event("change",{bubbles:true}));await sleep();
 };
 const out={before:read(),readonly:!!(target.readOnly||target.disabled)};
 if(name==="Timesheet")await set(0,"numMon","8.5");
 if(name==="Stock order")await set(0,"Selection","Monitor");
 if(name==="Budget request")await set(0,"Selection","Folders");
 if(name==="Delivery request")await set(0,"Unit price","1.25");
 out.after=read();out.summary=summary();
 if(name==="Budget request"){
   const cap=document.getElementsByName("Budget (AED) Text Box")[0];
   $(cap).SFCTextBox("option","text","10");
   cap.dispatchEvent(new Event("input",{bubbles:true}));await sleep();out.over=summary();
 }
 if(name==="Stock order"||name==="Delivery request"){
   const key=name==="Stock order"?"OrderItemID":"DetailKey";
   const get=i=>$(rows[i].fields.find(f=>f.name===key).el).SFCTextBox("option","text");
   const orig=get(1);
   await set(1,key,get(0));out.duplicate=m._status.textContent;
   document.getElementsByName("Update List Item Button")[0].click();
   await set(1,key,orig);
 }
 const k=name==="Timesheet"?"numTue":"Quantity";
 const orig=$(rows[0].fields.find(f=>f.name===k).el).SFCTextBox("option","text");
 const before=m.Value;
 await set(0,k,"-1");
 for(const action of ["Create","Update"])document.getElementsByName(action+" List Item Button")[0].click();
 await sleep();
 out.blocked=m._status.getAttribute("role")==="alert"&&m.Value===before;
 await set(0,k,orig);out.restored=m.validate();out.status=m._status.textContent;
 return out;
}
async function check(name){
  const designer=name==="Designer";
  const endpoint="http://127.0.0.1:"+port+"/json/";
  const url=designer?base+"/Designer/#action=edit&datatype=view&guid="+view:
    demo?base+"/Runtime/Runtime/Form/"+name.replaceAll(" ","+")+"+Form/"+(name.startsWith("RSX")?"?claim=4":"?item=1"):target;
  const tab=await (await fetch(endpoint+"new?about:blank",{method:"PUT"})).json();
  const socket=new WebSocket(tab.webSocketDebuggerUrl);
  const timeout=setTimeout(()=>socket.close(),45000);
  try {
    await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject});
    let seq=0;
    const pending=new Map();
    socket.onclose=()=>{for(const resolve of pending.values())resolve({error:{message:"Browser connection closed or timed out"}})};
    socket.onmessage=e=>{const m=JSON.parse(e.data);if(pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id)}};
    async function send(method,params={}){
      const msg=await new Promise(resolve=>{pending.set(++seq,resolve);socket.send(JSON.stringify({id:seq,method,params}))});
      if(msg.error)throw Error(msg.error.message);
      return msg.result;
    }
    async function evaluate(expression){
      const r=await send("Runtime.evaluate",{expression,awaitPromise:true,returnByValue:true});
      if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description);
      return r.result.value;
    }
    const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
    const assets=new Map();
    socket.addEventListener("message",e=>{
      const {method,params}=JSON.parse(e.data);
      if(method!=="Network.responseReceived")return;
      const {url,status}=params.response;
      const q=new URL(url).searchParams;
      if(q.get("controlName")==="rsx-table-rows")assets.set(url,status);
    });
    await send("Network.enable");
    await send("Network.setCacheDisabled",{cacheDisabled:true});
    await send("Page.navigate",{url});
    const run=fn=>evaluate("("+fn.toString()+")()");
    for(let i=0;i<100;i++){
      if(designer){
        if(await run(()=>document.querySelector("rsx-table-rows")?.shadowRoot?.querySelector(".configure")?.offsetWidth))break;
      }else if(await run(()=>document.querySelector("rsx-table-rows")?._rows?.rows.size)&&
        (!demo||await run(()=>document.getElementsByName("Loaded record ID")[0]?.textContent)))break;
      await sleep(200);
    }
    await sleep(550);
    for(const [url,status] of assets)assert.equal(status,200,"HTTP "+status+" for "+url);
    for(const type of ["SCRIPT","STYLE"])assert.ok([...assets.keys()].some(url=>url.includes("GETCUSTOMCONTROL"+type+"FILE")),"Missing "+type+" response. Check login, K2 warm-up and the test fixture.");
    if(designer){
      const info=await run(()=>{
        const marker=document.querySelector("rsx-table-rows"),root=marker?.shadowRoot;
        const schema=JSON.parse(marker?.RowSchema||"{}");
        return {configure:!!root?.querySelector(".configure")?.offsetWidth,fields:Object.keys(schema.fields||{}).length,totals:schema.summaries?.length};
      });
      assert.ok(info.configure,"Configure is missing");
      if(demo)assert.deepEqual(info,{configure:true,fields:6,totals:2});
      return info;
    }

    await send("Network.setBlockedURLs",{urls:["*"]});
    await send("Network.emulateNetworkConditions",{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
    if(!demo){
      const info=await run(()=>{
        const sections=[...document.querySelectorAll("rsx-table-rows")];
        return sections.map(m=>({rows:m._rows?.rows.size,valid:m.validate?.()===true}));
      });
      assert.ok(info.length,"No repeating section found");
      for(const section of info){
        assert.ok(section.rows>0,"Use a test record with at least one row");
        assert.ok(section.valid,"Check the sample data and repeating section validation");
      }
      return;
    }
    const posts=[];
    socket.addEventListener("message",e=>{
      const {method,params}=JSON.parse(e.data);
      if(method==="Network.requestWillBeSent"&&params.request.method==="POST"&&params.request.url.includes("AjaxCall.ashx"))posts.push(params.request.postData||"");
    });
    const details=await run(()=>{
      const m=document.querySelector("rsx-table-rows");
      return {status:m?._status?.textContent,id:document.getElementsByName("Loaded record ID")[0]?.textContent,buttons:m?.SaveButtons,size:m?._rows?.rows.size,
       valid:m?.validate?.(),xml:m?.Value?.length};
    });
    assert.equal(details.size,2);
    assert.equal(details.valid,true);
    assert.ok(details.buttons.includes("Update List Item Button"));
    assert.equal(details.id,name.startsWith("RSX")?"4":"1");
    const result=await evaluate('('+exercise.toString()+')('+JSON.stringify(name)+')');

    assert.ok(result.readonly);
    assert.equal(result.after,expected[name]);
    if(name==="Timesheet")assert.match(result.summary,/Mon 9.00/);
    if(name==="Budget request"){assert.match(result.summary,/Remaining budget AED 7.00/);assert.match(result.over,/Over budget by AED 32.00/)}
    if(name==="Stock order"||name==="Delivery request")assert.match(result.duplicate,/Duplicate/);
    assert.equal(result.blocked,true);
    assert.equal(posts.length,0);
    assert.equal(result.restored,true);
    await evaluate('document.getElementsByName("Update List Item Button")[0].click()');
    await sleep(700);
    const attempts=posts.filter(p=>p.includes("RepeaterData"));

    assert.equal(attempts.length,1);
    assert.ok(attempts[0].includes(JSON.stringify(await run(()=>document.querySelector("rsx-table-rows").Value)).slice(1,-1)));
  }finally{
    clearTimeout(timeout);
    socket.close();
    await fetch(endpoint+"close/"+tab.id);
  }
}
(async()=>{
  const tests=demo?Object.keys(expected):["Form"];
  if(view!=="none")tests.unshift("Designer");
  for(const name of tests){
    try{
      await check(name);
      console.log("PASS  "+name);
    }catch(e){
      console.error("FAIL  "+name+"  "+e.message);
      process.exitCode=1;
      if(e.message.includes("Missing "))break;
    }
  }
})().catch(e=>{console.error(e.message);process.exitCode=1});
'@ | & $Node - $mode $target.AbsoluteUri $Port $view
if($LASTEXITCODE){throw 'Upgrade check failed. Review the reported check and test data.'}
