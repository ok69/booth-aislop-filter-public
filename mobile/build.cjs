const fs=require("node:fs"),path=require("node:path");
const root=path.join(__dirname,"..");
const header="// ==UserScript==\n// @name ミルシグ for BOOTH (モバイル試用版)\n// @namespace https://github.com/ok69/mirusig-booth-assist\n// @version 0.1.0\n// @description BOOTHの商品一覧を見やすくする端末内のルールフィルター\n// @match https://booth.pm/ja/items*\n// @match https://booth.pm/ja/search/*\n// @match https://booth.pm/ja/browse/*\n// @inject-into content\n// @run-at document-idle\n// @noframes\n// @grant GM.getValue\n// @grant GM.setValue\n// @grant GM.addStyle\n// ==/UserScript==\n";
const files=["extension/rules.js","extension/shop-policy.js","extension/judgment.js","mobile/runtime.js"];
fs.writeFileSync(path.join(__dirname,"mirusig-mobile.user.js"),header+"\n"+files.map(f=>fs.readFileSync(path.join(root,f),"utf8").replace(/\r\n/g,"\n").trimEnd()).join("\n")+"\n","utf8");
