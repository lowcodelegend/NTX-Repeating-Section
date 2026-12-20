// SPDX-License-Identifier: GPL-3.0-only
const fs=require("node:fs");
const path=require("node:path");
const modules=["component","xml-values","native-editors","table-layout","row-codec","row-adapter","summaries","repeater"];
const read=name=>fs.readFileSync(path.join(__dirname,"src",name+".js"),"utf8").replace(/^\uFEFF/,"").replaceAll("\r","").trimEnd();
const code="// SPDX-License-Identifier: GPL-3.0-only\n"+modules.map(name=>read(name).replace(/^\/\/ SPDX-License-Identifier: GPL-3\.0-only\n/,"")).join("\n")+"\n}());\n";
new Function(code);
fs.writeFileSync(path.join(__dirname,"control","control-runtime.js"),code);


const designer=read("designer").replace("/* SETTINGS_EDITOR */",()=>["row-codec","settings"].map(read).join("\n"));
new Function(designer);
fs.writeFileSync(path.join(__dirname,"control","control-designtime.js"),designer+"\n");
