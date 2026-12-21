# SPDX-License-Identifier: GPL-3.0-only
<#
.SYNOPSIS
Check the installed repeating section before and after a K2 upgrade.
.DESCRIPTION
Use a test form with one valid, populated section. The default, -Headless,
uses a private Edge session with automatic Windows sign-in and playwright-core
installed in the current directory. Specify -Port only for a dedicated Edge
test profile. Optionally supply an Item View ID to check Configure in Designer.
-Server selects the project's six demo forms and requires the Equipment
Request Details View ID. Only that mode exercises the demo save buttons.
#>
[CmdletBinding(DefaultParameterSetName='Form')]
param(
    [Parameter(Mandatory,ParameterSetName='Form')][uri]$FormUrl,
    [Parameter(Mandatory,ParameterSetName='Demo')][uri]$Server,
    [Parameter(Mandatory,ParameterSetName='Demo')]
    [Parameter(ParameterSetName='Form')][guid]$ViewId,
    [switch]$Headless,
    [ValidateRange(1024,65535)][int]$Port,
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
if($Headless -and $PSBoundParameters.ContainsKey('Port')){throw 'Choose either -Headless or -Port.'}
if(!$PSBoundParameters.ContainsKey('Port')){
    $connection="headless"
    Write-Host "Checking installed NTX Repeating Section on $($target.Host) in private headless Edge"
}else{
  $connection=$Port
  try {
    $edge=Invoke-RestMethod "http://127.0.0.1:$Port/json/version" -TimeoutSec 5
  } catch {
    throw "Start a dedicated Edge test profile with remote debugging on localhost port $Port and sign in to K2."
  }
  Write-Host "Checking installed NTX Repeating Section on $($target.Host) with $($edge.Browser)"
}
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
// A test owns exactly one page. Never select, reuse or close an existing tab.
let edge,context;
async function withPage(run){
  if(port==="headless"){
    if(!context){
      let chromium;
      try{({chromium}=require("playwright-core"))}
      catch{throw Error("Install playwright-core in the current test folder for -Headless, or use a signed-in Edge test profile.")}
      edge=await chromium.launch({channel:"msedge",headless:true,chromiumSandbox:true,timeout:20000});
      context=await edge.newContext({viewport:{width:1440,height:1000}});
    }
    assert.equal(context.pages().length,0,"Unexpected page in the private test session");
    const page=await context.newPage(),closing=[];
    const popup=other=>{
      if(other!==page)closing.push(other.close().catch(e=>{if(!other.isClosed())throw e}));
    };
    context.on("page",popup);
    try{
      const session=await context.newCDPSession(page);
      let timer;
      try{
        await Promise.race([run((m,p)=>session.send(m,p),(m,fn)=>session.on(m,fn)),new Promise((_,reject)=>{
          timer=setTimeout(()=>reject(Error("Timed out checking the test page.")),50000);
        })]);
      }finally{clearTimeout(timer)}
    }finally{
      try{await page.close();await Promise.all(closing)}finally{context.off("page",popup)}
      assert.equal(context.pages().length,0,"Temporary Edge page still open");
    }
    return;
  }
  const endpoint="http://127.0.0.1:"+port+"/json/";
  const get=path=>fetch(endpoint+path,{signal:AbortSignal.timeout(5000)});
  const ws=new URL((await (await get("version")).json()).webSocketDebuggerUrl);
  assert.equal(ws.origin,"ws://127.0.0.1:"+port,"Use a local Edge test profile");
  const socket=new WebSocket(ws),pending=new Map(),events=new Map();
  let targetId,sessionId,seq=0;
  const timeout=setTimeout(()=>socket.close(),50000);
  try{
    await new Promise((ok,fail)=>{
      socket.onopen=ok;
      socket.onclose=socket.onerror=()=>fail(Error("Cannot connect to the Edge test profile."));
    });
    socket.onclose=()=>{for(const {fail} of pending.values())fail(Error("Edge closed or the check timed out."))};
    socket.onmessage=e=>{
      const m=JSON.parse(e.data);
      const task=pending.get(m.id);
      if(task){
        pending.delete(m.id);
        if(m.error)task.fail(Error(m.error.message));else task.ok(m.result);
      }else if(sessionId&&m.sessionId===sessionId)events.get(m.method)?.(m.params);
    };
    const send=(method,params={})=>new Promise((ok,fail)=>{
      if(socket.readyState!==WebSocket.OPEN)throw Error("Edge disconnected.");
      pending.set(++seq,{ok,fail});
      socket.send(JSON.stringify({id:seq,method,params,sessionId}));
    });
    ({targetId}=await send("Target.createTarget",{url:"about:blank",background:true}));
    ({sessionId}=await send("Target.attachToTarget",{targetId,flatten:true}));
    await run(send,(method,fn)=>events.set(method,fn));
  }finally{
    clearTimeout(timeout);
    socket.close();
    if(targetId){
      const response=await get("close/"+encodeURIComponent(targetId));
      if(!response.ok&&response.status!==404)throw Error("Could not close the temporary Edge test tab.");
    }
  }
}
function sectionState(validate){
  // Nested template markers have no rows of their own. Their actual children
  // are checked through each parent. An uninitialized top-level marker fails.
  return Array.from(document.querySelectorAll("rsx-table-rows"))
    .filter(m=>m._rowTemplate!==true)
    .map(m=>{
      const section=m._rows,host=section?.host;
      const children=Array.from(host?.querySelectorAll(".rsx-native-rows")||[]);
      const ready=!!host?.isConnected&&!host.querySelector('[aria-busy="true"]');
      return {rows:section?.rows?.size,ready,valid:validate&&ready&&m.validate?.()===true,
        nested:children.map(h=>h.querySelectorAll(":scope > [data-line]").length)};
    });
}
async function check(name){
  const designer=name==="Designer";
  const url=designer?base+"/Designer/#action=edit&datatype=view&guid="+view:
    demo?base+"/Runtime/Runtime/Form/"+name.replaceAll(" ","+")+"+Form/"+(name.startsWith("RSX")?"?claim=4":"?item=1"):target;
  await withPage(async(send,on)=>{
    async function evaluate(expression){
      const r=await send("Runtime.evaluate",{expression,awaitPromise:true,returnByValue:true});
      if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description);
      return r.result.value;
    }
    const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
    const assets=new Map();
    on("Network.responseReceived",params=>{
      const {url,status}=params.response;
      const q=new URL(url).searchParams;
      if(q.get("controlName")==="rsx-table-rows")assets.set(url,status);
    });
    await send("Network.enable");
    await send("Network.setCacheDisabled",{cacheDisabled:true});
    const run=(fn,arg)=>evaluate("("+fn.toString()+")("+JSON.stringify(arg)+")");
    if(designer){
      // Initial Windows authentication can discard the View fragment.
      await send("Page.navigate",{url:base+"/Designer/"});
      for(let i=0;i<65;i++){
        await sleep(200);
        if(await run(()=>location.pathname.toLowerCase()==="/designer/"&&document.readyState==="complete"))break;
      }
      await sleep(1000);
    }
    await send("Page.navigate",{url});
    for(let i=0;i<100;i++){
      if(designer){
        if(await run(()=>document.querySelector("rsx-table-rows")?.shadowRoot?.querySelector(".configure")?.offsetWidth))break;
      }else{
        const sections=await run(sectionState,false);
        if(sections.some(m=>m.rows>0)&&sections.every(m=>m.ready)&&
           (!demo||await run(()=>document.getElementsByName("Loaded record ID")[0]?.textContent)))break;
      }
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
      const info=await run(sectionState,true);
      assert.ok(info.length,"No repeating section found");
      assert.ok(info.some(m=>m.rows>0),"Use a test record with a populated section");
      for(const section of info){
        assert.ok(section.ready,"Wait for the section and its choices to finish loading");
        assert.ok(section.valid,"Check the sample data and repeating section validation");
      }
      console.log("Validated "+info.length+" section(s). Row counts "+info.map(m=>m.rows).join(", ")+
        ". Nested row counts "+(info.flatMap(m=>m.nested).join(", ")||"none")+".");
      return;
    }
    const posts=[];
    on("Network.requestWillBeSent",params=>{
      if(params.request.method==="POST"&&params.request.url.includes("AjaxCall.ashx"))posts.push(params.request.postData||"");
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
  });
}
(async()=>{
  const tests=demo?Object.keys(expected):["Form"];
  if(view!=="none")tests.unshift("Designer");
  try{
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
  }finally{await edge?.close()}
})().catch(e=>{console.error(e.message);process.exitCode=1});
'@ | & $Node - $mode $target.AbsoluteUri $connection $view
if($LASTEXITCODE){throw 'Upgrade check failed. Review the reported check and test data.'}
