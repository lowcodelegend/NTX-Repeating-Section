// SPDX-License-Identifier: GPL-3.0-only
// A closed expression language. A field is a value, never code or markup.
// Keep ratios exact until the requested output or ROUND precision is known.
class Amount {
  constructor(n,d=1n){
    if(!d)throw Error("Cannot divide by zero.");
    if(d<0n){n=-n;d=-d}
    let a=n<0n?-n:n,b=d;
    while(b)[a,b]=[b,a%b];
    this.n=n/a;this.d=d/a;
    if(String(this.n).length>100||String(this.d).length>100)throw Error("Number too large.");
  }
  static from(x){
    if(x instanceof Amount)return x;
    const s=String(x??"").trim()||"0";
    if(!/^[+-]?(?:\d{1,40}(?:\.\d{0,28})?|\.\d{1,28})$/.test(s))throw Error("Expected a decimal number.");
    return new Amount(BigInt(s.replace(".","")),10n**BigInt(s.split(".")[1]?.length||0));
  }
  op(symbol,b){
    const {n,d}=Amount.from(b);
    switch(symbol){
      case "+":return new Amount(this.n*d+n*this.d,this.d*d);
      case "-":return new Amount(this.n*d-n*this.d,this.d*d);
      case "*":return new Amount(this.n*n,this.d*d);
      case "/":return new Amount(this.n*d,this.d*n);
    }
    throw Error("Unknown arithmetic operation.");
  }
  fixed(scale){
    if(!Number.isInteger(scale)||scale<0||scale>28)throw Error("Use 0 to 28 decimal places.");
    const n=(this.n<0n?-this.n:this.n)*10n**BigInt(scale);
    const rounded=n/this.d+(2n*(n%this.d)>=this.d?1n:0n);
    const s=String(rounded).padStart(scale+1,"0");
    return (this.n<0n&&rounded?"-":"")+(scale?s.slice(0,-scale)+"."+s.slice(-scale):s);
  }
  toString(){return this.fixed(12).replace(/0+$/,"").replace(/\.$/,"")}
}
const formulaFunctions=new Map([
  ["IF",[3,3]],["ROUND",[2,2]],["ABS",[1,1]],["EMPTY",[1,1]],["CONTAINS",[2,2]],["LENGTH",[1,1]],
  ["SUM",[1,1]],["COUNT",[1,1]],["AVERAGE",[1,1]],["MIN",[1,16]],["MAX",[1,16]],
  ["SUMIF",[3,3]],["COUNTIF",[2,2]],["DUPLICATE",[1,8]],["ROWS",[0,0]],["ROW",[0,0]]
]);
function parseFormula(text,fields){
  if(typeof text!=="string"||!text.trim())throw Error("Enter a formula.");
  const lexer=/\s*(?:(?:\[(?:[^\]]|\]\])+\])|"(?:[^"]|"")*"|(?:\d+(?:\.\d*)?|\.\d+)|[a-zA-Z]+|>=|<=|<>|!=|==|[-+*/&(),<>=])/y;
  const input=text.trim(),tokens=[],local=new Set(),external=new Set();
  for(let pos=0;pos<input.length;){
    lexer.lastIndex=pos;
    const m=lexer.exec(input);
    if(!m)throw Error("Check the expression at character "+(pos+1)+".");
    tokens.push(m[0].trimStart());pos=lexer.lastIndex;
    if(tokens.length>512)throw Error("Split the formula into smaller calculations.");
  }
  let index=0;
  const peek=()=>tokens[index]?.toUpperCase();
  const expect=token=>{if(tokens[index++]!==token)throw Error("Expected "+token+".")};
  const levels=new Map([["OR",1],["AND",2],["=",3],["==",3],["<>",3],["!=",3],["<",3],["<=",3],[">",3],[">=",3],
    ["&",4],["+",5],["-",5],["*",6],["/",6]]);
  function primary(){
    const raw=tokens[index++];
    if(!raw)throw Error("Expected a field or value.");
    const op=raw.toUpperCase();
    if(raw==="("){const child=expression(1);expect(")");return child}
    if(op==="-"||op==="+"||op==="NOT")return {op,args:[expression(op==="NOT"?3:7)]};
    if(op==="TRUE"||op==="FALSE")return {value:op==="TRUE"};
    if(raw[0]==='"')return {value:raw.slice(1,-1).replaceAll('""','"')};
    if(/^[0-9.]/.test(raw))return {value:Amount.from(raw)};
    if(raw[0]==="["){
      const field=raw.slice(1,-1).replaceAll("]]","]");
      if(field.startsWith("View.")){
        const key=field.slice(5);
        if(!key)throw Error("Choose a View field.");
        external.add(key);return {host:key};
      }
      if(!fields.has(field))throw Error("Unknown row field "+field+".");
      local.add(field);return {field};
    }
    const range=formulaFunctions.get(op);
    if(!range)throw Error("Unknown name "+raw+". Use [brackets] for fields.");
    expect("(");
    const args=[];
    if(peek()!==")"){
      args.push(expression(1));
      while(peek()===","){index++;args.push(expression(1))}
    }
    expect(")");
    if(args.length<range[0]||args.length>range[1])throw Error("Check the arguments of "+op+".");
    const aggregate=["COUNT","SUM","AVERAGE","SUMIF","COUNTIF","DUPLICATE"].includes(op)||
      (op==="MIN"||op==="MAX")&&args.length===1;
    if(aggregate){
      const n=op==="SUMIF"?2:op==="COUNTIF"?1:args.length;
      if(args.slice(0,n).some(x=>!x.field))throw Error(op+" needs row fields in brackets.");
    }
    return {op,args,aggregate};
  }
  function expression(priority){
    let left=primary();
    while(levels.get(peek())>=priority){
      const op=peek();index++;
      left={op,args:[left,expression(levels.get(op)+1)]};
    }
    return left;
  }
  const root=expression(1);
  if(index!==tokens.length)throw Error("Unexpected "+tokens[index]+".");
  return {root,local,external};
}
function truth(value){
  if(typeof value==="boolean")return value;
  if(typeof value==="string"&&/^(true|false)$/i.test(value))return value.toLowerCase()==="true";
  throw Error("Use a comparison or a Yes/No value.");
}
function formulaText(x){
  return typeof x==="boolean"?(x?"True":"False"):String(x??"");
}
function compareValues(x,y){
  if(x instanceof Amount||y instanceof Amount){
    if(x===""||y==="")return x===""?-1:1;
    const n=Amount.from(x).op("-",y).n;
    return n<0n?-1:n>0n?1:0;
  }
  const a=formulaText(x),b=formulaText(y);
  return a===b?0:a<b?-1:1;
}

function formulaReader(columns,values,external){
  const numeric=new Set(columns.filter(c=>!c.date&&!c.boolean&&c.type!=="System.String").map(c=>c.name));
  const read=(i,key)=>{
    const v=values[i].get(key)??"";
    return v!==""&&numeric.has(key)?Amount.from(v):v;
  };
  const cache=new Map();
  // Numeric keys use the exact reduced fraction. Display rounding must not
  // merge two distinct rates in a duplicate check or a conditional total.
  const keyOfValue=v=>v instanceof Amount?[String(v.n),String(v.d)]:formulaText(v);
  const keyOf=(args,i)=>JSON.stringify(args.map(a=>{
    const value=keyOfValue(read(i,a.field));
    return typeof value==="string"?value.trim().toLowerCase():value;
  }));
  function aggregate(expr,i){
    const {op,args}=expr;
    const test=op==="SUMIF"||op==="COUNTIF"?evaluate(args.at(-1),i):null;
    const key=JSON.stringify([op,...args.map(a=>a.field),test===null?null:keyOfValue(test)]);
    if(!cache.has(key)){
      const counts=new Map();
      let n=0,sum=Amount.from(0),best=null;
      for(let j=0;j<values.length;j++){
        if(op==="DUPLICATE"){
          const k=keyOf(args,j);
          counts.set(k,(counts.get(k)||0)+1);
          continue;
        }
        if(test!==null&&compareValues(read(j,args[op==="SUMIF"?1:0].field),test)!==0)continue;
        const v=read(j,args[0].field);
        if(op==="COUNTIF"){n++;continue}
        if(v==="")continue;
        n++;
        if(op==="COUNT")continue;
        const q=Amount.from(v);
        if(op==="MIN"||op==="MAX"){
          if(!best||compareValues(q,best)===(op==="MIN"?-1:1))best=q;
        }else sum=sum.op("+",q);
      }
      if(op==="AVERAGE"&&n)sum=sum.op("/",n);
      cache.set(key,op==="DUPLICATE"?counts:op.startsWith("COUNT")?Amount.from(n):best||sum);
    }
    if(op==="DUPLICATE")return args.some(a=>formulaText(read(i,a.field)).trim())&&cache.get(key).get(keyOf(args,i))>1;
    return cache.get(key);
  }
  function evaluate(expr,i){
    if(expr.field)return read(i,expr.field);
    if(expr.host)return external(expr.host);
    if(!expr.op)return expr.value;
    if(expr.aggregate)return aggregate(expr,i);
    const {op,args}=expr,at=n=>evaluate(args[n],i);
    if(op==="ROWS")return Amount.from(values.length);
    if(op==="ROW")return Amount.from(i+1);
    const a=at(0);
    switch(op){
      case "IF":return truth(a)?at(1):at(2);
      case "AND":return truth(a)&&truth(at(1));
      case "OR":return truth(a)||truth(at(1));
      case "NOT":return !truth(a);
      case "EMPTY":return !formulaText(a).trim();
      case "CONTAINS":return formulaText(a).includes(formulaText(at(1)));
      case "LENGTH":return Amount.from(formulaText(a).length);
      case "ABS":{const v=Amount.from(a);return v.n<0n?v.op("*",-1):v}
      case "ROUND":return Amount.from(Amount.from(a).fixed(Number(at(1))));
      case "MIN":case "MAX":
        return args.map((_,n)=>Amount.from(at(n))).reduce((x,y)=>compareValues(x,y)===(op==="MIN"?-1:1)?x:y);
      case "&":return formulaText(a)+formulaText(at(1));
      case "+":case "-":case "*":case "/":
        return args.length===1?Amount.from(0).op(op,a):Amount.from(a).op(op,at(1));
    }
    const cmp=compareValues(a,at(1));
    switch(op){
      case "=":case "==":return cmp===0;
      case "<>":case "!=":return cmp!==0;
      case "<":return cmp<0;
      case "<=":return cmp<=0;
      case ">":return cmp>0;
      case ">=":return cmp>=0;
    }
    throw Error("Unsupported expression.");
  }
  return evaluate;
}
