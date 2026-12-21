// SPDX-License-Identifier: GPL-3.0-only
// The native rich text control uses a server-generated RadEditor. Keep that
// instance in the template. Repeated notes use a small, inert HTML subset.
function richFragment(html){
  const allowed=new Set(["b","strong","i","em","u","s","br","p","div","ol","ul","li","blockquote","sub","sup"]);
  const tree=document.createDocumentFragment(),stack=[tree];
  let restricted=false;
  for(const token of html.split(/(<\/?[a-z][^>]*>)/i)){
    const tag=/^<(\/?)([a-z]+)\s*\/?>(?:)$/i.exec(token);
    if(!tag||!allowed.has(tag[2].toLowerCase())){
      if(/^<\/?[a-z]/i.test(token)){restricted=true;continue}
      stack.at(-1).append(document.createTextNode(decode(token.replaceAll("&nbsp;","\u00a0"))));
      continue;
    }
    const name=tag[2].toLowerCase();
    if(tag[1]){
      if(stack.length>1&&stack.at(-1).localName===name)stack.pop();
      else restricted=true;
    }else{
      const e=document.createElement(name);
      stack.at(-1).append(e);
      if(name!=="br")stack.push(e);
    }
  }
  return {tree,restricted:restricted||stack.length>1};
}
function attachRichText(c,f,notify){
  const bar=node("div"),editor=node("div");
  const label=f.def.getAttribute("Name");
  bar.setAttribute("role","group");bar.setAttribute("aria-label",label+" formatting");
  bar.style.cssText="display:flex;gap:4px;flex-wrap:wrap;padding:5px 0";
  editor.contentEditable="true";
  editor.setAttribute("role","textbox");editor.setAttribute("aria-label",label);
  editor.setAttribute("aria-multiline","true");
  editor.style.cssText="min-height:6em;max-height:22em;overflow:auto;overflow-wrap:anywhere;border:1px solid #9cb2c2;border-radius:4px;background:white;padding:8px";
  let restrictedNote=false;
  f.review=active=>{
    editor.contentEditable=active||restrictedNote?"false":c.plainText?"plaintext-only":"true";
    editor.setAttribute("aria-readonly",String(active||restrictedNote));
    for(const b of bar.querySelectorAll("button"))b.disabled=active;
  };
  if(c.plainText){
    editor.contentEditable="plaintext-only";editor.style.whiteSpace="pre-wrap";
    f.el.append(editor);f.input=editor;
    let edited=false;
    editor.addEventListener("input",()=>{edited=true});
    editor.addEventListener("drop",e=>e.preventDefault());
    f.set=text=>{editor.textContent=text};
    f.read=()=>edited?editor.innerText:f.original;
    return;
  }
  let changed=false;
  editor.addEventListener("input",()=>{changed=true});
  editor.addEventListener("drop",e=>e.preventDefault());
  editor.addEventListener("paste",e=>{
    e.preventDefault();
    document.execCommand("insertText",false,e.clipboardData.getData("text/plain"));
  });
  for(const [text,cmd] of [["Bold","bold"],["Italic","italic"],["Underline","underline"],["Bullets","insertUnorderedList"],["Numbers","insertOrderedList"]]){
    const b=node("button",text);b.type="button";b.style.cssText="padding:3px 6px";
    b.onmousedown=e=>e.preventDefault();
    b.onclick=()=>{editor.focus();document.execCommand(cmd,false,null);changed=true;notify()};
    bar.append(b);
  }
  f.el.append(bar,editor);f.input=editor;
  f.set=html=>{
    const {tree,restricted}=richFragment(html);
    editor.replaceChildren(tree);
    if(restricted){
      restrictedNote=true;
      bar.hidden=true;bar.style.display="none";
      editor.contentEditable="false";
      f.el.prepend(node("small","This note contains additional formatting. The original is preserved read-only."));
    }
  };
  f.read=()=>{
    if(!changed)return f.original;
    if(!editor.textContent.trim())return "";
    const {tree}=richFragment(editor.innerHTML);
    const out=node("div");out.append(tree);return out.innerHTML;
  };
}
function fileNames(value){
  if(!value)return [];
  const names=value.split(";");
  if(names.some(n=>!n||n==="."||n===".."||/[\\/\u0000-\u001f]/.test(n)))throw Error("Invalid row attachment name.");
  return names;
}
// A real template File Attachment stages the upload through K2. No file
// contents, paths or temporary K2 tokens go into the repeating value.
const fileJobs=new WeakMap(),linkedFiles=new WeakMap();
function attachRowFiles(c,f,notify){
  const cfg=c.storage,root=f.el,items=node("ul"),message=node("small");
  items.style.cssText="margin:0;list-style:none;padding:0;overflow-wrap:anywhere";
  message.setAttribute("role","status");message.style.display="block";
  root.append(items);
  f.files=[];
  const scope=root.closest(".view,.panel")||root.closest(".root-table")?.parentElement||root;
  let fields=linkedFiles.get(scope);
  if(!fields)linkedFiles.set(scope,fields=new Set());
  const action=(label,fn)=>{
    const b=node("button",label);
    b.type="button";b.style.cssText="color:#124e85;background:white;border:1px solid #abc2d6;padding:5px 9px;border-radius:4px;margin:3px 6px 3px 0;overflow-wrap:anywhere";
    b.onclick=fn;return b;
  };
  const text=(input,value)=>value===undefined?String($(input).SFCTextBox("option","text")??"").trim():$(input).SFCTextBox("option","text",value);
  let record,names,upload,download,job;
  const editButton=(title,fn)=>{
    const b=action(title,fn);
    b.dataset.fileEdit="";b.disabled=!!f.reviewing;
    return b;
  };
  f.review=active=>{
    for(const b of root.querySelectorAll("button[data-file-edit]"))b.disabled=active;
  };
  if(cfg){
    record=localControl(root,cfg.record,"TextBox");
    names=localControl(root,cfg.fileName,"TextBox");
    if(cfg.upload)upload=buttonMethod(localControl(root,cfg.upload,"Button"),[record.id,c.id],names.id);
    if(cfg.download)download=buttonMethod(localControl(root,cfg.download,"Button"),[record.id,names.id],c.id);
    if(upload)root.append(editButton("Attach file",()=>run()));
  }
  root.append(message);
  function paint(){
    items.replaceChildren();
    for(const name of f.files){
      const li=node("li");
      if(download)li.append(action(name,()=>run(name)));else li.textContent=name;
      if(cfg?.unlink){
        const detach=editButton("Unlink",()=>{
          if(job||f.reviewing||!window.confirm("Remove the link to "+name+" from this row? The stored file will remain."))return;
          f.files=f.files.filter(n=>n!==name);paint();notify();
          message.textContent="Save to keep the changed links.";
        });
        detach.setAttribute("aria-label","Unlink "+name);
        li.append(detach);
      }
      items.append(li);
    }
    if(!f.files.length)items.append(node("li","No attachments"));
  }
  const source=c.source;
  function active(work){
    if(job!==work||!root.isConnected||text(record)!==work.key)throw Error("Record changed. Check the files before saving.");
  }
  function choose(work){
    const input=document.getElementById(c.id+"_file-inputId");
    if(!input||source._isControlChangeAllowed?.()===false)throw Error("K2 file selection is unavailable.");
    return new Promise((resolve,reject)=>{
      const stop=new AbortController();
      const finish=(value,error)=>{
        stop.abort();work.cancel=null;
        if(error)reject(error);else resolve(value);
      };
      work.cancel=()=>finish("");
      input.addEventListener("cancel",work.cancel,{signal:stop.signal});
      input.addEventListener("change",e=>{
        const file=input.files?.[0];
        try{
          if(!file){finish("");return}
          active(work);
          const key=file.name.toLowerCase();
          if(file.name.trim()!==file.name)throw Error("Remove spaces at the start and end of the file name.");
          if(fileNames(file.name).length!==1||Array.from(fields).some(field=>field.files.some(n=>n.toLowerCase()===key)))
            throw Error("Choose a unique file name without semicolons.");
          finish(file.name);
        }catch(err){
          e.stopImmediatePropagation();e.preventDefault();input.value="";finish(null,err);
        }
      },{capture:true,signal:stop.signal});
      input.value="";
      try{input.click()}catch(err){finish(null,err)}
    });
  }
  async function run(existing){
    if(job||(!existing&&f.reviewing)||root.closest("[inert]"))return;
    const key=text(record);
    if(!key){message.textContent="Save the record and load its ID first.";return}
    if(fileJobs.get(source)?.uncertain){message.textContent="Reload before using this file field again.";return}
    if(fileJobs.has(source)){message.textContent="Finish the current file operation first.";return}
    const work=job={key};
    fileJobs.set(source,work);
    f.pending=true;root.setAttribute("aria-busy","true");
    try{
      setEditor(c,"");
      text(names,existing||"");
      if(existing){
        message.textContent="Retrieving file…";
        await invokeMethod(download.id,90000);
        active(work);
        if(source.get_fileName()!==existing||!readEditor(c))throw Error("K2 could not retrieve this file.");
        c.el.click();
        message.textContent="";
      }else{
        message.textContent="Choose a file…";
        const name=await choose(work);
        if(!name){message.textContent="";return}
        message.textContent="Uploading "+name+"…";
        const start=Date.now();
        while(!readEditor(c)){
          active(work);
          if(source._errorStateInfo?.hasError||Date.now()-start>90000)throw Error("K2 could not stage this file.");
          await new Promise(ok=>setTimeout(ok,100));
        }
        active(work);
        if(source.get_fileName()!==name)throw Error("The staged file name changed.");
        await invokeMethod(upload.id,90000);
        active(work);
        if(text(names)!==name)throw Error("Check the stored file name. No link was added.");
        f.files.push(name);paint();
        message.textContent="File stored. Save to keep the row link.";
      }
    }catch(error){
      work.uncertain=!!error.uncertain;
      message.textContent=error.message;
    }finally{
      work.cancel?.();
      if(!work.uncertain)fileJobs.delete(source);
      job=null;f.pending=false;root.removeAttribute("aria-busy");
      if(root.isConnected)notify();
    }
  }
  f.set=value=>{f.files=fileNames(value);paint()};
  f.read=()=>f.files.join(";");
  fields.add(f);
  f.release=()=>{job?.cancel?.();fields.delete(f)};
}
