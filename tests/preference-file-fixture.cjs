"use strict";
module.exports=function(html){
 const setup=`<script>
window.chrome=window.chrome||{};chrome.permissions={request:(p,cb)=>cb(true),contains:(p,cb)=>cb(true)};
const votes={},blocks={},messages=[], downloads=[];
chrome.storage={onChanged:{addListener(){}},sync:{get:(d,cb)=>cb(d),set:(v,cb)=>cb?.()},local:{get:(d,cb)=>cb({...d,preferenceVotes:structuredClone(votes),blockedShopKeys:structuredClone(blocks)}),set:(v,cb)=>cb?.()}};
chrome.runtime={sendMessage:(m,cb)=>{if(m.type==="credentialEditor"){cb({ok:true,credentials:{}});return;}messages.push(m); if(m.type==="manualAction"&&m.action==="importBlocklist"){const list=BoothPreferenceIO.normalizeBlocklist(m.document);let added=0,existing=0;list.entries.forEach(x=>{if(blocks[x.key])existing++;else{blocks[x.key]={name:x.name,ts:x.ts};added++;}});cb({ok:true,added,existing});return;} if(m.type!=="manualAction"||m.action!=="importPreferences"){cb({ok:false});return;}const normalized=BoothPreferenceIO.normalizeFile(m.document),res=BoothPreferenceIO.merge(votes,normalized);Object.assign(votes,res.votes);cb({ok:true,changed:res.changed,unchanged:res.unchanged,conflicts:res.conflicts,duplicates:res.duplicates});}};
const original=URL.createObjectURL;URL.createObjectURL=(blob)=>{downloads.push(blob);return original(blob);};const clickOriginal=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){if(!this.download)return clickOriginal.call(this);};
</script>`;
const checks=`<pre id="test-result">pending</pre><script>
const tests=[],check=(n,p,a)=>tests.push({n,pass:!!p,actual:a}),el=id=>document.getElementById(id),pause=()=>new Promise(r=>setTimeout(r,30)); async function until(p){for(let i=0;i<50;i++){if(p())return;await pause();}throw Error("file preview did not settle");}
function file(doc){const d=new DataTransfer();d.items.add(new File([JSON.stringify(doc)],"booth-preference-v1.json",{type:"application/json"}));el("importPreferencesFile").files=d.files;el("importPreferencesFile").dispatchEvent(new Event("change"));}
(async()=>{
 const v={source:"explicit-preference",choice:"show",ts:1,item:{id:"1",title:"Fixture",shop:"Shop",price:"100",category:"3D",pageShopCount:null,pageSameTitleCount:null}};
 check("new preference controls separate from manual labels",!!el("exportPreferences")&&!!el("exportLabels")&&el("importPreferences").disabled,true);
 file({version:"preference-v1",votes:[v]});await until(()=>!el("importPreferences").disabled);
 check("select file previews one vote, no message",el("preferencePreview").textContent.includes("1")&&messages.length===0&&!el("importPreferences").disabled,messages.length);
 el("importPreferences").click();await pause();
 check("explicit import stores only preference, no model request",messages.length===1&&messages[0].action==="importPreferences"&&votes["1"].choice==="show",messages.map(x=>x.action));
 check("count displayed after import",el("preferenceStats").textContent.includes("1"),el("preferenceStats").textContent);
 const beforePrompt=messages.length;const helper=el("copyPreferencePrompt");check("preference consultation control is available",!!helper,true);
 if(helper){helper.click();await until(()=>el("preferenceAiPrompt")?.value.includes("preference-v1"));const prompt=el("preferenceAiPrompt").value;check("separate vote file and current profile in local consultation prompt",prompt.includes("mirusig-filter-profile-v1")&&prompt.includes("無投票")&&!prompt.includes("Fixture")&&messages.length===beforePrompt&&downloads.length===0,prompt.slice(0,100));check("prompt preview is readonly, no automatic import",el("preferenceAiPrompt").readOnly&&votes["1"].choice==="show",el("preferenceAiPrompt").readOnly);}
 el("exportPreferences").click();await pause();const doc=JSON.parse(await downloads[0].text());check("export matches preference-v1",doc.version==="preference-v1"&&doc.votes.length===1&&doc.votes[0].source==="explicit-preference",doc.version);
 file({version:"preference-v1",votes:[{...v,source:"shop-block"}]});await pause();
 check("invalid source blocks confirm",el("importPreferences").disabled&&messages.length===1,messages.length);
 const bf={version:"mirusig-blocklist-v1",blockedShopKeys:[{key:"demo.booth.pm",name:"Demo",ts:1}]};
 function blockFile(doc){const d=new DataTransfer();d.items.add(new File([JSON.stringify(doc)],"mirusig-blocklist-v1.json",{type:"application/json"}));el("importBlocklistFile").files=d.files;el("importBlocklistFile").dispatchEvent(new Event("change"));}
 blockFile(bf);await until(()=>!el("importBlocklist").disabled);check("blocklist preview waits for confirmation",el("blocklistPreview").textContent.includes("1")&&messages.length===1&&!el("importBlocklist").disabled,messages.length);
 el("importBlocklist").click();await pause();check("blocklist confirmed only local import",messages[1].action==="importBlocklist"&&blocks["demo.booth.pm"].name==="Demo",messages.map(x=>x.action));
 el("exportBlocklist").click();await pause();const list=JSON.parse(await downloads[1].text());check("dedicated export contains no preference votes",list.version==="mirusig-blocklist-v1"&&list.blockedShopKeys.length===1&&!list.votes,list.version);
 blockFile({version:"mirusig-blocklist-v1",blockedShopKeys:[{key:"evil.example",name:"bad",ts:1}]});await pause();check("invalid blocklist not confirmable",el("importBlocklist").disabled&&messages.length===2,messages.length);
 document.querySelector("#test-result").textContent=JSON.stringify({passed:tests.filter(x=>x.pass).length,total:tests.length,tests});
})().catch(e=>{check("fixture exception",false,e.message);document.querySelector("#test-result").textContent=JSON.stringify({passed:tests.filter(x=>x.pass).length,total:tests.length,tests});});
</script>`;
return html.replace("<body>","<body>"+setup).replace('src="endpoint-access.js"','src="../extension/endpoint-access.js"').replace('src="judgment.js"','src="../extension/judgment.js"').replace('src="preference-io.js"','src="../extension/preference-io.js"').replace('src="filter-profile.js"','src="../extension/filter-profile.js"').replace('src="filter-profile-ui.js"','src="../extension/filter-profile-ui.js"').replace('src="vote-display.js"','src="../extension/vote-display.js"').replace('src="options.js"','src="../extension/options.js"').replace("</body>",checks+"</body>");
};
