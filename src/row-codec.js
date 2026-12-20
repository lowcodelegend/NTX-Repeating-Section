// SPDX-License-Identifier: GPL-3.0-only
// A blank schema derives XML names from the saved K2 controls.
class RowCodec {
  constructor(raw,schema){
    const cfg=JSON.parse(schema||"{}");
    const object=o=>o&&typeof o==="object"&&!Array.isArray(o);
    if(!object(cfg)||Object.keys(cfg).some(k=>!["min","max","fields","summaries"].includes(k))||
       ("fields" in cfg&&!object(cfg.fields)))throw Error("Expected a row schema with min, max, fields or summaries.");
    this.summaries=cfg.summaries??[];
    if(!Array.isArray(this.summaries)||this.summaries.length>32)throw Error("Expected up to 32 summaries.");
    this.min=cfg.min??1;this.max=cfg.max??80;this.mapping=cfg.fields??{};
    if(!Number.isInteger(this.min)||!Number.isInteger(this.max)||this.min<0||this.max<1||this.max>80||this.min>this.max)
      throw Error("Use whole row limits between 0 and 80, with a positive maximum.");
    if(raw.length>63000)throw Error("Repeating section exceeds 63,000 characters.");
    if(/<!DOCTYPE|<!ENTITY/i.test(raw))throw Error("Unsupported XML");
    this.doc=new DOMParser().parseFromString(raw||"<RepeaterData><Version/><Items/></RepeaterData>","application/xml");
    const root=this.doc.documentElement;
    const containers=Array.from(root.children).filter(n=>n.nodeName==="Items");
    this.items=containers[0];
    if(root.nodeName!=="RepeaterData"||root.namespaceURI||containers.length!==1||this.items.namespaceURI||this.doc.querySelector("parsererror")||
       this.items.children.length>this.max)throw Error("Invalid RepeaterData or too many rows.");
  }
  configure(controls){
    const keys=new Set(),names=new Set();
    this.columns=[];
    for(const c of controls){
      if(c.widget==="SFCLabel"&&!Object.hasOwn(this.mapping,c.name))continue;
      if(!c.name||names.has(c.name))throw Error("Each editor needs a unique name.");
      names.add(c.name);
      const spec=Object.hasOwn(this.mapping,c.name)?this.mapping[c.name]:c.name.replace(/\s+/g,"_");
      const key=typeof spec==="string"?spec:spec?.key;
      const type=typeof spec==="string"?undefined:spec?.type;
      const date=c.kind==="Calendar";
      if(typeof key!=="string"||!/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(key)||keys.has(key)||
         (typeof spec!=="string"&&Object.keys(spec).some(k=>!["key","type","min","max","scale","caption","required","singleLine","allowMissing","requiredWhen","default","product","visibleWhen","enabledWhen","highlightAt","notice","unique","assign"].includes(k))))throw Error("Check XML mapping for "+c.name);
      keys.add(key);
      const col={...(typeof spec==="string"?{}:spec),key,name:c.name,date,type};
      if((c.widget==="SFCLabel")!==!!col.product||col.product&&(!Array.isArray(col.product)||col.product.length!==2))
        throw Error("Mapped Data Labels require two product inputs.");
      for(const item of this.items.children){
        if(item.nodeName!=="Item"||item.namespaceURI)throw Error("Expected Item rows.");
        if(col.allowMissing===true&&!Array.from(item.children).some(e=>e.nodeName===key)){
          const added=this.doc.createElement(key);
          added.setAttribute("type",col.type??(date?"System.DateTime":"System.String"));
          item.append(added);
        }
        const field=this.element(item,key);
        if(field.hasAttribute("type")){
          const actual=field.getAttribute("type");
          col.type??=actual;
          if(actual!==col.type)throw Error("Inconsistent XML type for "+key);
        }
      }
      col.type??=date?"System.DateTime":"System.String";
      if(!(date?col.type==="System.DateTime":["System.String","System.Int32","System.Double","System.Decimal"].includes(col.type)))
        throw Error("Unsupported XML type for "+key);
      this.columns.push(col);
    }
    for(const col of this.columns){
      for(const key of ["required","singleLine","unique"])if(key in col&&typeof col[key]!=="boolean")throw Error("Invalid "+key+" for "+col.name);
      if(("min" in col&&!Number.isFinite(col.min))||("max" in col&&!Number.isFinite(col.max))||col.min>col.max||
        ("scale" in col&&(!Number.isInteger(col.scale)||col.scale<0||col.scale>28)))throw Error("Invalid numeric limits for "+col.name);
      if("allowMissing" in col&&typeof col.allowMissing!=="boolean")throw Error("Invalid allowMissing for "+col.name);
      if(col.highlightAt!==undefined&&(!Number.isFinite(col.highlightAt)||!col.product)||
         col.notice!==undefined&&(typeof col.notice!=="string"||col.highlightAt===undefined))
        throw Error("Invalid highlight for "+col.name);
      for(const prop of ["requiredWhen","visibleWhen","enabledWhen"]){
        const rule=col[prop];
      if(rule!==undefined&&(!rule||!names.has(rule.field)||rule.field===col.name||
         Object.keys(rule).length!==2||!(typeof rule.equals==="string"||Number.isFinite(rule.atLeast))))
        throw Error("Invalid "+prop+" for "+col.name);
      }
    }
    const targets=new Set();
    for(const col of this.columns)if("assign" in col){
      const a=col.assign;
      const target=this.columns.find(c=>c.name===a?.target);
      if(!target||target===col||target.product||target.assign||target.date||targets.has(target.name)||
         !a.values||typeof a.values!=="object"||Array.isArray(a.values)||
         Object.values(a.values).some(v=>typeof v!=="string")||
         !controls.some(f=>f.name===col.name&&f.kind==="DropDown")||
         !controls.some(f=>f.name===target.name&&f.widget==="SFCTextBox"))
        throw Error("Expected a static choice and a distinct text box for assignment.");
      targets.add(target.name);
    }
    const outputs=new Set(),labels=new Set();
    for(const sum of this.summaries){
      if(!sum||typeof sum.name!=="string"||!sum.name.trim()||labels.has(sum.name)||
         !Array.isArray(sum.fields)||!sum.fields.length||new Set(sum.fields).size!==sum.fields.length||
         sum.fields.some(n=>!this.columns.some(c=>c.name===n&&(c.product||c.type==="System.Int32"||
            (["System.Double","System.Decimal"].includes(c.type)&&[0,1,2].includes(c.scale)))))||
         (sum.output!==undefined&&(typeof sum.output!=="string"||!sum.output||outputs.has(sum.output)))||
         (sum.above!==undefined&&!Number.isFinite(sum.above))||
         (sum.limit!==undefined&&(typeof sum.limit!=="string"||!sum.limit))||
         (sum.integer&&sum.fields.some(n=>this.columns.find(c=>c.name===n).type!=="System.Int32"))||
         Object.keys(sum).some(k=>!["name","fields","output","integer","show","above","message","limit","remaining","exceeded"].includes(k)))
        throw Error("Check summary names, numeric fields and output mappings.");
      if(sum.output)outputs.add(sum.output);
      labels.add(sum.name);
    }
    if(this.summaries.some(s=>outputs.has(s.limit)))throw Error("A summary limit cannot be an output.");
    this.caption=name=>this.columns.find(c=>c.name===name)?.caption??name;
    for(const col of this.columns)if(col.product){
      const [a,b]=col.product.map(n=>this.columns.find(c=>c.name===n));
      if(a?.type!=="System.Int32"||!Number.isInteger(b?.scale)||b.scale<2||b.scale>6||b.product||a.product)throw Error("Product needs an integer and a rate with 2 to 6 decimal places.");
    }
    if(!names.size||Object.keys(this.mapping).some(n=>!names.has(n)))throw Error("Check row editor names in the schema.");
  }
  element(item,key){
    const matches=Array.from(item.children).filter(e=>e.nodeName===key);
    if(matches.length!==1||matches[0].children.length||matches[0].namespaceURI)throw Error("Expected one simple XML field "+key);
    return matches[0];
  }
  add(){
    const item=this.doc.createElement("Item");
    for(const c of this.columns){
      const field=this.doc.createElement(c.key);field.setAttribute("type",c.type);field.textContent=c.default??"";item.append(field);
    }
    this.items.append(item);return item;
  }
  populate(r){
    for(const c of this.columns){
      const f=r.fields.find(f=>f.name===c.name);
      if(c.product)continue;
      const raw=this.element(r.item,c.key).textContent;
      const value=c.date&&raw?k2Date(iso(raw)):c.type==="System.String"?decode(raw):raw;
      const id=f.def.getAttribute("ID");
      executeControlFunction(f.def,"SetValue",new PopulateObject(null,value,id));
      if(f.kind&&value&&this.read(f)!==(c.date?iso(raw):value))throw Error("Cannot display "+c.name);
    }
  }
  assignChoices(rows){
    for(const col of this.columns.filter(c=>c.assign)){
      for(const row of rows){
        const choice=row.fields.find(f=>f.name===col.name);
        const value=this.read(choice),old=choice.previousChoice;
        choice.previousChoice=value;
        if(old===undefined||old===value||!Object.hasOwn(col.assign.values,value))continue;
        const target=row.fields.find(f=>f.name===col.assign.target);
        executeControlFunction(target.def,"SetValue",new PopulateObject(null,col.assign.values[value],target.def.getAttribute("ID")));
        target.el.dispatchEvent(new Event("change",{bubbles:true}));
      }
    }
  }
  read(f){
    if(f.kind==="Calendar")return calendarDay(readEditor(f));
    if(f.kind)return readEditor(f);
    if(f.widget==="textbox")return f.el.querySelector("textarea").value;
    return String($(f.el).SFCTextBox("option","text")??"");
  }
  productCents(quantity,rate){
    // Multiply before rounding. Keep decimal ties exact even for fractional cents.
    const match=/^(-?)(\d{1,18})(?:\.(\d{1,6}))?$/.exec(rate||"0");
    if(!match||!Number.isSafeInteger(Number(quantity)))return NaN;
    const scaled=BigInt(match[2]+(match[3]||"").padEnd(6,"0"));
    const raw=BigInt(Number(quantity))*scaled*(match[1]?-1n:1n);
    return Number((raw+(raw<0n?-5000n:5000n))/10000n);
  }
  present(rows,includeSums=false){
    if(!includeSums&&!this.columns.some(c=>c.visibleWhen||c.enabledWhen||c.requiredWhen||c.required||c.highlightAt!==undefined))return null;
    const sums=new Map();
    const errors=[];
    const cents=new Map();
    const summed=new Set(this.summaries.flatMap(s=>s.fields));
    for(const r of rows){
      const values=new Map(r.fields.filter(f=>this.columns.some(c=>c.name===f.name&&!c.product)).map(f=>[f.name,this.read(f)]));
      for(const c of this.columns){
        let n=Number(values.get(c.name));
        if(c.product){
          const [a,b]=c.product.map(key=>values.get(key));
          n=this.productCents(a,b);
          values.set(c.name,String(n/100));
        }
        if(summed.has(c.name)){
          const amount=c.product?n:Math.round(n*100);
          if(Number.isFinite(amount)&&!Number.isSafeInteger(amount))throw Error("Summary exceeds the supported range.");
          const total=(cents.get(c.name)??0)+(Number.isSafeInteger(amount)?amount:0);
          if(!Number.isSafeInteger(total))throw Error("Summary exceeds the supported range.");
          cents.set(c.name,total);
        }
        if(c.type==="System.Int32"||c.product){
          const units=n;
          sums.set(c.name,(sums.get(c.name)||0)+(Number.isSafeInteger(units)?units:0));
        }
      }
      const matches=rule=>rule.equals!==undefined?values.get(rule.field)===rule.equals:
        values.get(rule.field)!==""&&Number(values.get(rule.field))>=rule.atLeast;
      for(const c of this.columns){
        const f=r.fields.find(field=>field.name===c.name);
        const box=f.el?.closest?.("[data-field]");
        if(!box)continue;
        if(c.visibleWhen)box.hidden=!matches(c.visibleWhen);
        if(c.enabledWhen){
          const disabled=!matches(c.enabledWhen);
          box.inert=disabled;
          const input=f.el.querySelector("textarea")||f.el;
          input.disabled=disabled;
          input.setAttribute("aria-disabled",String(disabled));
          box.style.opacity=disabled?"0.6":"";
        }
        if(c.highlightAt!==undefined){
          const on=Number(values.get(c.name))>=c.highlightAt;
          box.style.backgroundColor=on?"#ffe3a3":"";
          f.el.style.fontWeight=on?"700":"";
          if(c.notice){
            if(!f.notice){
              f.notice=document.createElement("div");
              f.notice.textContent=c.notice;
              f.notice.style.cssText="font:600 12px Segoe UI;color:#843914;padding:4px";
              box.append(f.notice);
            }
            f.notice.hidden=!on;
          }
        }
        if(!c.product&&(c.required||c.requiredWhen)){
          const needed=c.required||matches(c.requiredWhen);
          (f.input||f.el.querySelector("textarea")||f.el).setAttribute("aria-required",String(needed));
          box.querySelector("small")?.classList.toggle("required",needed);
          if(c.requiredWhen&&needed&&!values.get(c.name).trim())errors.push("Complete "+(c.caption||c.name)+" on row "+r.row.dataset.line);
        }
      }
    }
    const summaries=this.summaries.map(def=>{
      const value=def.fields.reduce((total,n)=>total+(cents.get(n)??0),0);
      if(!Number.isSafeInteger(value))throw Error("Summary exceeds the supported range.");
      return {def,value};
    });
    return {sums,errors,summaries};
  }
  serialize(rows,commit=false){
    if(rows.length<this.min||rows.length>this.max||
       new Set(rows.map(r=>r.item)).size!==rows.length||rows.some(r=>r.item.parentNode!==this.items))
      throw Error("Inconsistent repeating section rows.");
    const totals=new Map(),seen=new Map();
    const root=this.doc.documentElement.cloneNode(true);
    const output=Array.from(root.children).find(e=>e.nodeName==="Items");
    output.replaceChildren();
    for(const r of rows){
      const item=r.item.cloneNode(true);
      const values=new Map(this.columns.filter(c=>!c.product).map(c=>[c.name,this.read(r.fields.find(f=>f.name===c.name))]));
      for(const product of this.columns.filter(c=>c.product)){
        const [a,b]=product.product.map(n=>values.get(n));
        values.set(product.name,(this.productCents(a,b)/100).toFixed(2));
      }
      for(const c of this.columns){
        const f=r.fields.find(f=>f.name===c.name);
        let v=values.get(c.name);
        if(c.product){
          const [a,b]=c.product.map(n=>values.get(n));
          const cents=this.productCents(a,b);
          if(!Number.isSafeInteger(cents))throw Error("Invalid product for "+c.name);
          if(commit&&(!f.el.textContent.trim()||Math.round(Number(f.el.textContent.replaceAll(",",""))*100)!==cents))
            throw Error("Check the calculated value for "+c.name);
          v=(cents/100).toFixed(2);
          const sum=(totals.get(c.name)??0)+cents;
          if(!Number.isSafeInteger(sum))throw Error("Total exceeds the supported range.");
          totals.set(c.name,sum);
        }
        const rule=c.requiredWhen;
        const required=c.required||rule&&(rule.equals!==undefined?values.get(rule.field)===rule.equals:
          values.get(rule.field)!==""&&Number(values.get(rule.field))>=rule.atLeast);
        if(rule&&f.el){
          const input=f.input||f.el.querySelector("textarea")||f.el;
          input.setAttribute("aria-required",String(!!required));
          f.el.closest("[data-field]")?.querySelector("small")?.classList.toggle("required",!!required);
        }
        if(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uD800-\uDFFF\uFFFE\uFFFF]/u.test(v))
          throw Error("Unsupported XML character in "+c.name);
        if(required&&!v.trim())throw Error("Complete "+(c.caption||c.name)+" on row "+r.row.dataset.line);
        if(c.unique&&v.trim()){
          const key=v.trim().toLowerCase();
          if(!seen.has(c.name))seen.set(c.name,new Set());
          if(seen.get(c.name).has(key))throw Error("Duplicate "+(c.caption||c.name)+" on row "+r.row.dataset.line);
          seen.get(c.name).add(key);
        }
        if(c.singleLine&&/[\r\n]/.test(v))throw Error("Keep "+c.name+" to one line.");
        if(v&&(Number(v)<c.min||Number(v)>c.max||(c.scale!=null&&(v.split(".")[1]?.length||0)>c.scale)))
          throw Error("Check the range and precision of "+(c.caption||c.name)+" on row "+r.row.dataset?.line);
        if(v&&c.type==="System.Int32"&&(!/^-?\d+$/.test(v)||Number(v)<-2147483648||Number(v)>2147483647))
          throw Error("Expected a whole number for "+c.name);
        if(v&&["System.Double","System.Decimal"].includes(c.type)&&(!/^-?\d+(\.\d+)?$/.test(v)||!Number.isFinite(Number(v))))
          throw Error("Expected a number for "+c.name);
        const el=this.element(item,c.key);
        const encoded=c.date?nfDate(v):c.type==="System.String"?encode(v):v;
        if(el.textContent!==encoded)el.textContent=encoded;
      }
      if(r.row.querySelector(".invalid"))throw Error("Check the highlighted values.");
      output.append(item);
    }
    const xml='<?xml version="1.0" encoding="utf-8"?>'+new XMLSerializer().serializeToString(root);
    if(xml.length>63000)throw Error("Repeating section exceeds 63,000 characters.");
    this.totals=totals;
    return xml;
  }
}
