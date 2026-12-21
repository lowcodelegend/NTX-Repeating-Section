// SPDX-License-Identifier: GPL-3.0-only
// A blank schema derives XML names from the saved K2 controls.
class RowCodec {
  constructor(raw,schema){
    const cfg=JSON.parse(schema||"{}");
    const object=o=>o&&typeof o==="object"&&!Array.isArray(o);
    if(!object(cfg)||Object.keys(cfg).some(k=>!["min","max","initialRows","addText","allowAdd","allowDelete","allowMove","alternate","fields","summaries","actions","rules","groups","itemClass","alternateClass","sectionClass"].includes(k))||
       ("fields" in cfg&&!object(cfg.fields)))throw Error("Expected a row schema with min, max, fields or summaries.");
    this.rules=cfg.rules??[];
    if(!Array.isArray(this.rules))throw Error("Check section rules.");
    this.actions=cfg.actions??[];
    if(!Array.isArray(this.actions)||this.actions.some(a=>!object(a)||Object.keys(a).length!==2||!a.button||!a.when))
      throw Error("Choose a button and a row input for each automatic action.");
    this.summaries=cfg.summaries??[];
    if(!Array.isArray(this.summaries)||this.summaries.length>32)throw Error("Expected up to 32 summaries.");
    this.min=cfg.min??1;this.max=cfg.max??Infinity;this.mapping=cfg.fields??{};
    if(!Number.isSafeInteger(this.min)||this.min<0||
       (cfg.max!=null&&!Number.isSafeInteger(this.max))||this.max<1||this.min>this.max)
      throw Error("Use a whole minimum of zero or more. Leave the maximum blank or enter a positive whole number at least as large as the minimum.");

    this.options=cfg;
    this.groups=cfg.groups??[];
    if(!Array.isArray(this.groups)||this.groups.some(g=>!object(g)||typeof g.table!=="string"||
        Object.keys(g).some(k=>!["table","heading","border"].includes(k))||
        "heading" in g&&typeof g.heading!=="string"||"border" in g&&typeof g.border!=="boolean")||
        new Set(this.groups.map(g=>g.table)).size!==this.groups.length)throw Error("Check the layout groups.");
    for(const k of ["itemClass","alternateClass","sectionClass"])
      if(k in cfg&&(typeof cfg[k]!=="string"||!/^[A-Za-z_][A-Za-z0-9_-]*$/.test(cfg[k])))throw Error("Use one CSS class name without a leading dot.");
    this.newRecord=!raw;
    this.initialRows=cfg.initialRows??this.min;
    if(!Number.isSafeInteger(this.initialRows)||this.initialRows<this.min||this.initialRows>this.max)
      throw Error("Default rows must be a whole number between the minimum and maximum.");
    if(cfg.addText!==undefined&&(typeof cfg.addText!=="string"||!cfg.addText.trim())||
       cfg.alternate!==undefined&&!/^#[0-9a-f]{6}$/i.test(cfg.alternate)||
       ["allowAdd","allowDelete","allowMove"].some(k=>k in cfg&&!["always","new","edit","never"].includes(cfg[k])))
      throw Error("Check the add caption, alternating colour and row permissions.");
    this.can=action=>[undefined,"always",this.newRecord?"new":"edit"].includes(cfg[action]);

    if(/<!DOCTYPE|<!ENTITY/i.test(raw))throw Error("Unsupported XML");
    this.doc=new DOMParser().parseFromString(raw||"<RepeaterData><Version/><Items/></RepeaterData>","application/xml");
    const root=this.doc.documentElement;
    const containers=Array.from(root.children).filter(n=>n.nodeName==="Items");
    this.items=containers[0];
    if(root.nodeName!=="RepeaterData"||root.namespaceURI||containers.length!==1||this.items.namespaceURI||this.doc.querySelector("parsererror")||
       this.items.children.length>this.max)throw Error("Invalid RepeaterData or too many rows.");
  }
  configure(controls,groups=[]){
    this.groupNames=new Set(groups);
    for(const def of this.groups)if(!this.groupNames.has(def.table))throw Error("Missing layout Table "+def.table+".");
    const keys=new Set(),names=new Set();
    this.columns=[];
    for(const c of controls){
      if(c.kind==="Picture"||c.kind==="Button")continue;
      if(c.widget==="SFCLabel"&&!Object.hasOwn(this.mapping,c.name))continue;
      if(!c.name||names.has(c.name))throw Error("Each editor needs a unique name.");
      names.add(c.name);
      const spec=Object.hasOwn(this.mapping,c.name)?this.mapping[c.name]:c.name.replace(/\s+/g,"_");
      const key=typeof spec==="string"?spec:spec?.key;
      const type=typeof spec==="string"?undefined:spec?.type;
      const date=c.kind==="Calendar",time=date&&!!c.time,boolean=c.kind==="CheckBox";
      const inferred=boolean?"System.Boolean":date?"System.DateTime":"System.String";
      if(typeof key!=="string"||!/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(key)||keys.has(key)||
         (typeof spec!=="string"&&Object.keys(spec).some(k=>!["key","type","min","max","scale","caption","required","singleLine","allowMissing","requiredWhen","default","product","visibleWhen","enabledWhen","highlightAt","notice","unique","assign","populate","storage","formula","plainText","componentTag"].includes(k))))throw Error("Check XML mapping for "+c.name);
      keys.add(key);
      const col={...(typeof spec==="string"?{}:spec),key,name:c.name,date,type,time,boolean,kind:c.kind};
      if(c.simpleComponent){
        if(col.componentTag!==c.kind||!isComponentTag(c.kind)||col.type!=="System.String")
          throw Error("Open Configure and choose Repeat text value for "+c.name+".");
      }else if("componentTag" in col)throw Error("The control type for "+c.name+" changed. Check its mapping.");
      if(c.widget==="SFCLabel"&&!col.product&&(c.hasExpression||c.def?.getAttribute("ExpressionID")))
        throw Error("Choose Use display only on "+c.name+" and map its native calculation, or remove the native expression.");
      if("product" in col&&(c.widget!=="SFCLabel"||!Array.isArray(col.product)||col.product.length!==2))
        throw Error("Mapped Data Labels require two product inputs.");
      for(const item of this.items.children){
        if(item.nodeName!=="Item"||item.namespaceURI)throw Error("Expected Item rows.");
        if(col.allowMissing===true&&!Array.from(item.children).some(e=>e.nodeName===key)){
          const added=this.doc.createElement(key);
          added.setAttribute("type",col.type??inferred);
          item.append(added);
        }
        const field=this.element(item,key);
        if(field.hasAttribute("type")){
          const actual=field.getAttribute("type");
          col.type??=actual;
          if(actual!==col.type)throw Error("Inconsistent XML type for "+key);
        }
      }
      col.type??=inferred;
      if(!(boolean?col.type==="System.Boolean":date?col.type==="System.DateTime":["System.String","System.Int32","System.Double","System.Decimal"].includes(col.type)))
        throw Error("Unsupported XML type for "+key);
      this.columns.push(col);
    }
    for(const col of this.columns){
      for(const key of ["required","singleLine","unique"])if(key in col&&typeof col[key]!=="boolean")throw Error("Invalid "+key+" for "+col.name);
      if(("min" in col&&!Number.isFinite(col.min))||("max" in col&&!Number.isFinite(col.max))||col.min>col.max||
        ("scale" in col&&(!Number.isInteger(col.scale)||col.scale<0||col.scale>28)))throw Error("Invalid numeric limits for "+col.name);
      if(col.date&&col.default){
        try{iso(String(col.default),col.time)}
        catch(error){throw Error("Check the default for "+col.name+". "+error.message)}
      }
      if(col.boolean&&col.default)checkedText(String(col.default));
      if("plainText" in col&&(col.kind!=="HTMLEditor"||typeof col.plainText!=="boolean"))throw Error("Check the text setting for "+col.name+".");
      if(col.kind==="HTMLEditor")controls.find(c=>c.name===col.name).plainText=!!col.plainText;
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
         !controls.some(f=>f.name===col.name&&f.kind==="DropDown"&&!f.lookup)||
         !controls.some(f=>f.name===target.name&&f.widget==="SFCTextBox"))
        throw Error("Expected a static choice and a distinct text box for assignment.");
      targets.add(target.name);
    }
    for(const col of this.columns)if("populate" in col){
      const source=controls.find(c=>c.name===col.name);
      if(source.kind!=="DropDown"||!source.lookup||!Array.isArray(col.populate)||!col.populate.length)
        throw Error("Choose a SmartObject dropdown to populate row fields.");
      for(const item of col.populate){
        const target=this.columns.find(c=>c.name===item?.target);
        if(!item||Object.keys(item).length!==2||!item.property||typeof item.property!=="string"||
           source.properties&&!source.properties.some(([id])=>id===item.property)||
           !target||target.formula||targets.has(target.name)||!controls.some(f=>f.name===item.target&&f.widget==="SFCTextBox"))
          throw Error("Choose an available property and a separate Text Box for each mapping from "+col.name+".");
        targets.add(target.name);
      }
      source.populate=col.populate;
    }
    const fileBindings=new Set();
    let providerStorage;
    for(const col of this.columns)if("storage" in col){
      const source=controls.find(c=>c.name===col.name),opt=col.storage;
      if(opt?.provider){
        const provider=attachmentProviders.get(opt.provider);
        if(!provider||source.kind!=="FilePostBack"||col.type!=="System.String"||col.default)
          throw Error("Check the attachment provider on "+col.name+".");
        provider.validate(opt);
        if(providerStorage&&(opt.provider!==providerStorage.provider||opt.smartObject.id!==providerStorage.smartObject.id||opt.record!==providerStorage.record))
          throw Error("Use one attachment store and parent key per section.");
        providerStorage=source.storage=opt;
        continue;
      }
      const names=[opt?.upload,opt?.download].filter(Boolean);
      if(source.kind!=="FilePostBack"||!opt||typeof opt!=="object"||!names.length||
         [opt.record,opt.fileName,...names].some(n=>typeof n!=="string"||!n.trim())||
         opt.record===opt.fileName||col.default||Object.keys(opt).some(k=>!["record","fileName","upload","download","unlink","defer"].includes(k))||
         ("defer" in opt&&(typeof opt.defer!=="boolean"||opt.defer&&!opt.upload))||
         ("unlink" in opt&&typeof opt.unlink!=="boolean"))
        throw Error("Choose a record key, file name and storage rule for "+col.name+".");
      for(const n of [opt.fileName,...names]){
        if(fileBindings.has(n))throw Error("Give each file field its own storage controls.");
        fileBindings.add(n);
      }
      source.storage=opt;
    }
    const triggers=new Set();
    for(const {button,when} of this.actions){
      const trigger=controls.find(c=>c.name===when);
      if(!controls.some(c=>c.kind==="Button"&&c.name===button)||triggers.has(when)||targets.has(when)||
         ["DropDown","CheckBox","TextBox"].indexOf(trigger?.kind)<0&&trigger?.widget!=="SFCTextBox")
        throw Error("Choose one action per editable row input.");
      triggers.add(when);
    }
    if(new Set(this.actions.map(a=>a.button)).size!==this.actions.length)throw Error("Choose one trigger per button.");
    this.targets=targets;
    const outputs=new Set(),labels=new Set();
    for(const sum of this.summaries){
      if(sum?.name&&!sum.count&&Array.isArray(sum.fields)&&!sum.fields.length)
        throw Error("Select at least one numeric field under Sum these fields for "+sum.name+".");
      if(!sum?.count&&Array.isArray(sum?.fields))for(const name of sum.fields){
        const c=this.columns.find(c=>c.name===name);
        if(!c?.product&&["System.Double","System.Decimal"].includes(c?.type)&&![0,1,2].includes(c.scale))
          throw Error("Set Decimal places to 0, 1 or 2 for "+name+" before adding it to a total.");
      }
      if(!sum||typeof sum.name!=="string"||!sum.name.trim()||labels.has(sum.name)||
         !Array.isArray(sum.fields)||("count" in sum&&typeof sum.count!=="boolean")||
         (sum.count?sum.fields.length!==0:!sum.fields.length)||new Set(sum.fields).size!==sum.fields.length||
         sum.fields.some(n=>!this.columns.some(c=>c.name===n&&(c.product||c.type==="System.Int32"||
            ["System.Double","System.Decimal"].includes(c.type))))||
         (sum.output!==undefined&&(typeof sum.output!=="string"||!sum.output||outputs.has(sum.output)))||
         (sum.above!==undefined&&!Number.isFinite(sum.above))||
         (sum.limit!==undefined&&(typeof sum.limit!=="string"||!sum.limit))||
         (sum.integer&&sum.fields.some(n=>this.columns.find(c=>c.name===n).type!=="System.Int32"))||
         Object.keys(sum).some(k=>!["name","fields","output","integer","count","show","above","message","limit","remaining","exceeded"].includes(k)))
        throw Error("Check summary names, numeric fields and output mappings.");
      if(sum.output)outputs.add(sum.output);
      labels.add(sum.name);
    }
    if(this.summaries.some(s=>outputs.has(s.limit)))throw Error("A summary limit cannot be an output.");
    this.caption=name=>this.columns.find(c=>c.name===name)?.caption??name;
    for(const col of this.columns)if(col.product){
      for(const name of col.product){
        const input=this.columns.find(c=>c.name===name);
        const control=controls.find(c=>c.name===name);
        const numeric=["System.Int32","System.Double","System.Decimal"].includes(input?.type);
        // A Text Box may store numbers as strings in existing Nintex XML.
        const numericText=input?.type==="System.String"&&control?.widget==="SFCTextBox";
        if(!input||input.product||input.formula||!(numeric||numericText))
          throw Error("For "+col.name+", choose a numeric row input instead of "+name+".");
      }
    }
    if(!names.size||Object.keys(this.mapping).some(n=>!names.has(n)))throw Error("Check row editor names in the schema.");
    if(this.rules.length||this.columns.some(c=>"formula" in c))this.logic=new RowLogic(this,controls);
  }
  element(item,key){
    const matches=Array.from(item.children).filter(e=>e.nodeName===key);
    if(matches.length!==1||matches[0].children.length||matches[0].namespaceURI)throw Error("Expected one simple XML field "+key);
    return matches[0];
  }
  add(){
    const item=this.doc.createElement("Item");
    for(const c of this.columns){
      const field=this.doc.createElement(c.key);field.setAttribute("type",c.type);const value=String(c.default??"");
      field.textContent=c.date?nfDate(value,c.time):c.boolean?checkedText(value):c.type==="System.String"?encode(value):value;
      item.append(field);
    }
    this.items.append(item);return item;
  }
  populate(r){
    for(const c of this.columns){
      const f=r.fields.find(f=>f.name===c.name);
      if(c.product)continue;
      const raw=this.element(r.item,c.key).textContent;
      const value=c.date?iso(raw,c.time):c.boolean?checkedText(raw):c.type==="System.String"?decode(raw):raw;
      f.original=value;
      if(f.lookup){f.previousChoice=f.initial=value;continue}
      const id=f.def.getAttribute("ID");
      if(f.set){f.set(value);continue}
      const native=c.date&&value?k2Date(value):c.boolean?value.toLowerCase():f.kind==="MultiSelectCheckBox"?listCollection(value):value;
      executeControlFunction(f.def,"SetValue",new PopulateObject(null,native,id));
      if(f.kind&&value&&this.read(f)!==value){
        if(f.kind!=="MultiSelectCheckBox"||JSON.stringify(this.read(f).split(";#").sort())!==JSON.stringify(value.split(";#").sort()))
          throw Error("Cannot display "+c.name);
      }
    }
  }
  assignChoices(rows){
    for(const col of this.columns.filter(c=>c.assign||c.populate)){
      for(const row of rows){
        const choice=row.fields.find(f=>f.name===col.name);
        if(choice.pending||choice.problem)continue;
        const value=this.read(choice),old=choice.previousChoice;
        if(old!==undefined&&old!==value){
          const apply=(name,text)=>{
            const target=row.fields.find(f=>f.name===name);
            executeControlFunction(target.def,"SetValue",new PopulateObject(null,text,target.def.getAttribute("ID")));
            target.el.dispatchEvent(new Event("change",{bubbles:true}));
          };
          if(col.populate){
            const record=choice.records?.get(value);
            if(value&&!record)throw Error("No matching record in "+col.name+".");
            for(const {target,property} of col.populate)apply(target,value?record.get(property):"");
          }else if(Object.hasOwn(col.assign.values,value))apply(col.assign.target,col.assign.values[value]);
        }
        choice.previousChoice=value;
      }
    }
  }
  read(f){
    if(f.read)return f.read();
    if(f.kind==="Calendar")return calendarDay(readEditor(f),f.time);
    if(f.kind==="CheckBox")return checkedText(readEditor(f));
    if(f.kind==="MultiSelectCheckBox")return listValue(readEditor(f));
    if(f.kind||f.widget==="SFCLabel")return readEditor(f);
    if(f.widget==="textbox")return f.el.querySelector("textarea").value;
    return String($(f.el).SFCTextBox("option","text")??"");
  }
  productCents(left,right){
    // Keep both factors exact until rounding the line amount, including negative ties.
    try{
      const amount=Amount.from(left).op("*",right).fixed(2);
      return Number(amount.replace(".",""));
    }catch{return NaN}
  }
  checkedProduct(column,values,row){
    const factors=column.product.map(name=>{
      const value=values.get(name);
      try{return Amount.from(value)}
      catch{throw Error("Enter a number in "+name+" for "+column.name+" on row "+row+".")}
    });
    const cents=this.productCents(...factors);
    if(!Number.isSafeInteger(cents))throw Error(column.name+" exceeds the supported range on row "+row+".");
    return cents;
  }
  present(rows,includeSums=false){
    if(!includeSums&&!this.logic&&!this.columns.some(c=>c.visibleWhen||c.enabledWhen||c.requiredWhen||c.required||c.highlightAt!==undefined))return null;
    rows=Array.from(rows);
    const calculation=this.logic?.calculate(rows);
    const sums=new Map();
    const errors=calculation?.errors.slice()||[];
    const cents=new Map();
    const summed=new Set(this.summaries.flatMap(s=>s.fields));
    for(const r of rows){
      const result=calculation?.results.get(r);
      if(result)this.logic.displayGroups(r,result);
      const values=result?.values||new Map(r.fields.filter(f=>this.columns.some(c=>c.name===f.name&&!c.product)).map(f=>[f.name,this.read(f)]));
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
        const effect=result?.effects.get(c.name)||{},actions=this.logic?.effects.get(c.name);
        this.logic?.display(f,c,values.get(c.name),box,effect);
        if(c.visibleWhen||actions?.has("hide"))box.hidden=!!f.templateHidden||!!effect.hide||!!c.visibleWhen&&!matches(c.visibleWhen);
        if(c.enabledWhen||actions?.has("disable")){
          const disabled=!!f.templateDisabled||!!effect.disable||!!c.enabledWhen&&!matches(c.enabledWhen);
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
        if(!c.product&&(c.required||c.requiredWhen||actions?.has("require"))){
          const needed=!!(c.required||effect.require||c.requiredWhen&&matches(c.requiredWhen));
          (f.input||f.el.querySelector("textarea")||f.el).setAttribute("aria-required",String(needed));
          box.querySelector("small")?.classList.toggle("required",needed);
          if((c.requiredWhen||effect.require)&&needed&&!values.get(c.name).trim()&&!f.queued?.length)errors.push("Complete "+(c.caption||c.name)+" on row "+(r.row.dataset?.position||r.row.dataset?.line));
        }
      }
    }
    const summaries=this.summaries.map(def=>{
      const value=def.count?rows.length*100:def.fields.reduce((total,n)=>total+(cents.get(n)??0),0);
      if(!Number.isSafeInteger(value))throw Error("Summary exceeds the supported range.");
      return {def,value};
    });
    return {sums,errors,summaries,calculation};
  }
  serialize(rows,commit=false,calculation=null){
    calculation??=this.logic?.calculate(rows);
    if(calculation?.errors.length)throw Error(calculation.errors.join(". "));
    if(rows.length<this.min||rows.length>this.max||
       new Set(rows.map(r=>r.item)).size!==rows.length||rows.some(r=>r.item.parentNode!==this.items))
      throw Error("Inconsistent repeating section rows.");
    const totals=new Map(),seen=new Map();
    const root=this.doc.documentElement.cloneNode(true);
    const output=Array.from(root.children).find(e=>e.nodeName==="Items");
    output.replaceChildren();
    let position=0;
    for(const r of rows){
      position++;
      const item=r.item.cloneNode(true);
      const result=calculation?.results.get(r);
      const values=result?.values||new Map(this.columns.filter(c=>!c.product).map(c=>[c.name,this.read(r.fields.find(f=>f.name===c.name))]));
      const products=new Map();
      for(const product of this.columns.filter(c=>c.product)){
        const cents=this.checkedProduct(product,values,position);
        products.set(product.name,cents);
        values.set(product.name,new Amount(BigInt(cents),100n).fixed(2));
      }
      for(const c of this.columns){
        const f=r.fields.find(f=>f.name===c.name);
        let v=values.get(c.name);
        if(c.product){
          const cents=products.get(c.name);
          if(commit){
            const shown=f.el.textContent.trim().replaceAll(",","");
            if(!shown||this.productCents(shown,"1")!==cents)
              throw Error("Check the calculated value for "+c.name+" on row "+position+".");
          }
          const sum=(totals.get(c.name)??0)+cents;
          if(!Number.isSafeInteger(sum))throw Error("Total exceeds the supported range.");
          totals.set(c.name,sum);
        }
        const rule=c.requiredWhen;
        const required=c.required||result?.effects.get(c.name)?.require||rule&&(rule.equals!==undefined?values.get(rule.field)===rule.equals:
          values.get(rule.field)!==""&&Number(values.get(rule.field))>=rule.atLeast);
        if(rule&&f.el){
          const input=f.input||f.el.querySelector("textarea")||f.el;
          input.setAttribute("aria-required",String(!!required));
          f.el.closest("[data-field]")?.querySelector("small")?.classList.toggle("required",!!required);
        }
        if(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uD800-\uDFFF\uFFFE\uFFFF]/u.test(v))
          throw Error("Unsupported XML character in "+c.name);
        if(required&&!v.trim()&&!f.queued?.length)throw Error("Complete "+(c.caption||c.name)+" on row "+(r.row.dataset?.position||r.row.dataset?.line));
        if(c.unique&&v.trim()){
          const key=v.trim().toLowerCase();
          if(!seen.has(c.name))seen.set(c.name,new Set());
          if(seen.get(c.name).has(key))throw Error("Duplicate "+(c.caption||c.name)+" on row "+(r.row.dataset?.position||r.row.dataset?.line));
          seen.get(c.name).add(key);
        }
        if(c.singleLine&&/[\r\n]/.test(v))throw Error("Keep "+c.name+" to one line.");
        if(v&&(Number(v)<c.min||Number(v)>c.max||(c.scale!=null&&(v.split(".")[1]?.length||0)>c.scale)))
          throw Error("Check the range and precision of "+(c.caption||c.name)+" on row "+(r.row.dataset?.position||r.row.dataset?.line));
        if(v&&c.type==="System.Int32"&&(!/^-?\d+$/.test(v)||Number(v)<-2147483648||Number(v)>2147483647))
          throw Error("Expected a whole number for "+c.name);
        if(v&&["System.Double","System.Decimal"].includes(c.type)&&(!/^-?\d+(\.\d+)?$/.test(v)||!Number.isFinite(Number(v))))
          throw Error("Expected a number for "+c.name);
        const el=this.element(item,c.key);
        if(f.original!==undefined&&v===f.original&&!c.product)continue;
        const encoded=c.date?nfDate(v,c.time):c.boolean?checkedText(v):c.type==="System.String"?encode(v):v;
        if(el.textContent!==encoded)el.textContent=encoded;
      }
      if(r.row.querySelector(".invalid"))throw Error("Check the highlighted values.");
      output.append(item);
    }
    const xml='<?xml version="1.0" encoding="utf-8"?>'+new XMLSerializer().serializeToString(root);

    this.totals=totals;
    return xml;
  }
}
