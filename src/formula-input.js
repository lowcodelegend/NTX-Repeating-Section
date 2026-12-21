// SPDX-License-Identifier: GPL-3.0-only
// Store the expression as text. Insert values through DOM properties only.
function editExpression(ctx,label,value,set,condition){
  const {main,node,action,input,names,viewNames}=ctx;
  const box=node(main,"div",null,"expression");
  const wrap=node(box,"label");
  node(wrap,"b",label);
  const area=node(wrap,"textarea");
  area.rows=3;area.spellcheck=false;area.value=value||"";
  area.placeholder=condition?"Choose a comparison below, or enter a condition.":"Insert fields below, then choose an operation.";
  const feedback=node(box,"p");
  feedback.setAttribute("role","status");
  const valid=()=>{
    try{
      const parsed=parseFormula(area.value,new Set(names));
      for(const n of parsed.external)if(!viewNames.includes(n))throw Error("Unknown View input "+n+".");
      feedback.textContent="Expression understood";
      feedback.className="valid";
    }catch(error){
      feedback.textContent=area.value?error.message:"";
      feedback.className="problem";
    }
  };
  const changed=()=>{set(area.value);valid()};
  area.addEventListener("input",changed);valid();
  area.setSelectionRange(area.value.length,area.value.length);
  const token=name=>"["+name.replaceAll("]","]]")+"]";
  const sources=[...names.map(n=>[token(n),n]),...viewNames.map(n=>[token("View."+n),"View · "+n])];
  function insert(s){
    area.focus();
    const start=area.selectionStart;
    const cursor=s.indexOf("|");
    area.setRangeText(cursor<0?s:s.slice(0,cursor)+s.slice(cursor+1),start,area.selectionEnd,"end");
    if(cursor!==-1)area.setSelectionRange(start+cursor,start+cursor);
    changed();
  }
  if(condition){
    const test=node(box,"div",null,"three");
    const left=input(test,"Compare",sources[0]?.[0],()=>{},{list:sources});
    const op=input(test,"Comparison","=",toggle,{list:[["=","Equals"],["<>","Does not equal"],[">","Greater than"],[">=","At least"],["<","Less than"],["<=","At most"],["empty","Is blank"],["filled","Has a value"],["duplicate","Repeats in another row"],["true","Is checked"],["false","Is unchecked"]]});
    const right=input(test,"Value","",()=>{},{placeholder:"Number or text"});
    function toggle(){right.disabled=/^[a-z]/.test(op.value)}
    const comparison=combine=>{
      const x=left.value,y=right.value;
      const term=op.value==="empty"?"EMPTY("+x+")":op.value==="filled"?"NOT EMPTY("+x+")":
        op.value==="duplicate"?"DUPLICATE("+x+")":op.value==="true"?x+" = True":op.value==="false"?x+" = False":
        x+" "+op.value+" "+(/^-?\d+(?:\.\d+)?$/.test(y)?y:'"'+y.replaceAll('"','""')+'"');
      const current=area.value.trim();
      area.value=current?"("+current+") "+combine+" "+term:term;
      changed();area.focus();
    };
    const buttons=node(box,"div",null,"tokens");
    action(buttons,"Add with AND",()=>comparison("AND"));
    action(buttons,"Add with OR",()=>comparison("OR"));
  }
  const tools=node(box,"div",null,"grid");
  const select=(caption,items)=>{
    const el=input(tools,caption,"",v=>{if(v){insert(v);el.value=""}},{list:[["","Choose…"],...items]});
  };
  select("Insert a field",sources);
  select("Insert a function",[
    ["SUM(|)","Sum a field across rows"],["COUNT(|)","Count non-empty values"],["AVERAGE(|)","Average"],
    ["MIN(|)","Minimum"],["MAX(|)","Maximum"],["ROWS()","Number of rows"],["ROW()","Row number"],
    ["DUPLICATE(|)","Duplicate field or combination"],["SUMIF(|, , )","Sum when a field matches"],
    ["COUNTIF(|, )","Count matching rows"],["ROUND(|, 2)","Round to two decimals"],["ABS(|)","Absolute value"],
    ["IF(|, , )","If, then, else"],["EMPTY(|)","Is blank"],["CONTAINS(|, )","Contains text"],["LENGTH(|)","Text length"]
  ]);
  const operators=node(box,"div",null,"tokens");
  for(const sign of ["+","-","*","/","&","(",")",",","=","<",">","AND","OR","NOT"])
    action(operators,sign,()=>insert(["(",")"].includes(sign)?sign:" "+sign+" "));
  node(box,"p",'Use double quotes for text. SUMIF takes a value field, a matching field and the value to match. COUNTIF uses only the last two.');
  return area;
}
