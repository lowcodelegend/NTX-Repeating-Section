// SPDX-License-Identifier: GPL-3.0-only
const fs=require("node:fs");
const path=require("node:path");
const modules=["component","xml-values","native-editors","extended-editors","methods","attachment-providers","row-content","sections","lookups","table-layout","expressions","row-logic","row-codec","validation-groups","row-adapter","summaries","repeater"];
const read=name=>fs.readFileSync(path.join(__dirname,"src",name+".js"),"utf8").replace(/^\uFEFF/,"").replaceAll("\r","").trimEnd();
const manifest=JSON.parse(fs.readFileSync(path.join(__dirname,"control","manifest.json"),"utf8"));
const labels=Object.fromEntries(manifest.events.map(e=>[e.id,e.displayname]));
const code="// SPDX-License-Identifier: GPL-3.0-only\n"+modules.map(name=>read(name).replace("/* EVENT_LABELS */{}",()=>JSON.stringify(labels)).replace(/^\/\/ SPDX-License-Identifier: GPL-3\.0-only\n/,"")).join("\n")+"\n}());\n";
new Function(code);
fs.writeFileSync(path.join(__dirname,"control","control-runtime.js"),code);


const designer=read("designer").replace("/* SETTINGS_EDITOR */",()=>["xml-values","expressions","row-logic","row-codec","formula-input","attachment-providers","attachment-settings","settings"].map(read).join("\n"));
new Function(designer);
fs.writeFileSync(path.join(__dirname,"control","control-designtime.js"),designer+"\n");
