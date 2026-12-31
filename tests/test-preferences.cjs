'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const code=fs.readFileSync(path.join(__dirname,'../extension/endpoint-access.js'),'utf8')+'\n'+fs.readFileSync(path.join(__dirname,'../extension/preference-io.js'),'utf8')+'\n'+fs.readFileSync(path.join(__dirname,'../extension/background.js'),'utf8');
function harness(){let listener,installed,stored={},secret={},sent=[],synced={},response={ok:true,state:"queued",jobId:"fixture"};const chrome={storage:{sync:{get:(d,cb)=>cb({...d,...synced}),set:(d,cb)=>{Object.assign(synced,d);cb?.()}},local:{get:(d,cb)=>cb({...d,...structuredClone(stored)}),set:(d,cb)=>{Object.assign(stored,structuredClone(d));cb?.()}}},runtime:{getURL:p=>"chrome-extension://fixture/"+p,onInstalled:{addListener:x=>installed=x},onMessage:{addListener:x=>listener=x}}};vm.runInNewContext(code,{BoothVault:{create:()=>({read:async()=>structuredClone(secret),editor:async()=>({ok:true,credentials:structuredClone(secret)}),save:async next=>{Object.assign(secret,next);return {ok:true}}})},URL,chrome,console,setTimeout,clearTimeout,Date,Promise,Set,AbortController,TextEncoder,crypto:require("node:crypto").webcrypto,fetch:async(url,opt)=>{sent.push({url,opt});return {ok:true,json:async()=>response}}});return {stored,secret,sent,synced,respond:r=>response=r,install:reason=>installed?.({reason}),send:(m,sender={})=>new Promise((r,j)=>{if(!listener(m,sender,r))j(Error('no handler'))})}};
const product={id:'1',title:'Synthetic',shop:'Shop',price:'100',category:'3D',pageShopCount:1,pageSameTitleCount:1};
test('explicit two-way vote separate from automatic/manual verdict and newest wins',async()=>{let h=harness();await h.send({type:'manualAction',action:'vote',choice:'show',item:product});await h.send({type:'manualAction',action:'hide',id:'1'});assert.equal(h.stored.preferenceVotes['1'].choice,'show');await h.send({type:'manualAction',action:'vote',choice:'hidden',item:product});assert.equal(h.stored.preferenceVotes['1'].choice,'hidden');assert.equal(h.stored.manualLabels['1'].verdict,'hidden');assert.equal(h.stored.preferenceVotes['1'].item.title,'Synthetic');});
test('unknown invalid votes rejected, no data written',async()=>{let h=harness();let res=await h.send({type:'manualAction',action:'vote',choice:'model',item:product});assert.equal(res.ok,false);assert.equal(h.stored.preferenceVotes,undefined)});
test('first release never accepts training requests or transfers collected votes',async()=>{let h=harness();await h.send({type:'manualAction',action:'vote',choice:'show',item:product});h.secret.preferenceToken='fixture-only';for(const type of ['applyPreferences','preferenceStatus','savePersonalSetup']){await assert.rejects(h.send({type,token:'test'}),/no handler/);}assert.equal(h.sent.length,0);assert.equal(h.stored.preferenceVotes['1'].choice,'show');});
test('legacy personal mode falls back without contacting local trainer',async()=>{let h=harness();Object.assign(h.synced,{mode:'personal',backend:'laya',layaModel:'booth-personal-0123456789ab'});h.secret.preferenceToken='fixture-only';let r=await h.send({type:'judgeModel',items:[product]});assert.equal(r.verdicts.length,0);assert.equal(h.sent.length,0);});
test("MiruSig preference-v1 import merges explicit votes locally and never trains automatically",async()=>{
 const h=harness();
 await h.send({type:"manualAction",action:"vote",choice:"hidden",item:product});
 const direct=h.stored.preferenceVotes["1"];
 const imported={version:"preference-v1",votes:[{source:"explicit-preference",choice:"show",ts:direct.ts-1000,item:product},{source:"explicit-preference",choice:"borderline",ts:Date.now()-1000,item:{...product,id:"2",pageShopCount:null,pageSameTitleCount:null}},{source:"explicit-preference",choice:"borderline",ts:Date.now()-1000,item:{...product,id:"2",pageShopCount:null,pageSameTitleCount:null}}]};
 // Match duplicate timestamps intentionally.
 imported.votes[2].ts=imported.votes[1].ts;
 const r=await h.send({type:"manualAction",action:"importPreferences",document:imported});
 assert.equal(r.ok,true);assert.equal(r.changed,1);assert.equal(r.unchanged,1);assert.equal(r.duplicates,1);
 assert.equal(h.stored.preferenceVotes["1"].choice,"hidden");assert.equal(h.stored.preferenceVotes["2"].choice,"borderline");
 assert.equal(h.stored.preferenceVotes["2"].item.pageShopCount,null);assert.equal(h.sent.length,0);
 assert.equal(Object.keys(h.stored.manualLabels||{}).length,0);
 assert.equal(h.sent.length,0);
});
test("invalid or non-explicit import is atomic and rejected",async()=>{
 const h=harness();const d={version:"preference-v1",votes:[{source:"explicit-preference",choice:"show",ts:1,item:product},{source:"shop-block",choice:"hidden",ts:2,item:{...product,id:"2"}}]};
 const r=await h.send({type:"manualAction",action:"importPreferences",document:d});assert.equal(r.ok,false);assert.equal(h.stored.preferenceVotes,undefined);
});
test("import may replace older vote but cannot overwrite conflicting same timestamp",async()=>{
 const h=harness();const v={source:"explicit-preference",choice:"show",ts:100,item:product};
 assert.equal((await h.send({type:"manualAction",action:"importPreferences",document:{version:"preference-v1",votes:[v]}})).changed,1);
 assert.equal((await h.send({type:"manualAction",action:"importPreferences",document:{version:"preference-v1",votes:[{...v,choice:"hidden",ts:101}]}})).changed,1);
 const r=await h.send({type:"manualAction",action:"importPreferences",document:{version:"preference-v1",votes:[{...v,choice:"borderline",ts:101}]}});
 assert.equal(r.conflicts,1);assert.equal(r.changed,0);assert.equal(h.stored.preferenceVotes["1"].choice,"hidden");assert.equal(h.sent.length,0);
});

test("file export follows MiruSig preference-v1 and omits unrelated metadata",()=>{let IO=require("../extension/preference-io.js");const v={source:"explicit-preference",choice:"hidden",ts:123,item:{...product,apiKey:"must-not-export",pageShopCount:null}};let doc=IO.exportFile({"1":v},1000);assert.equal(doc.version,"preference-v1");assert.equal(doc.votes[0].item.pageShopCount,null);assert(!JSON.stringify(doc).includes("must-not-export"));assert.equal(IO.normalizeFile(doc,1000).votes.length,1);});

test('fresh install sets stronger standard only when preferences are absent',()=>{let h=harness();h.install('install');assert.equal(h.synced.r6Threshold,8);assert.equal(h.synced.borderlineBehavior,'hide');let existing=harness();existing.synced.borderlineBehavior='badge';existing.synced.r6Threshold=12;existing.install('install');assert.equal(existing.synced.borderlineBehavior,'badge');assert.equal(existing.synced.r6Threshold,12);let upgrade=harness();upgrade.install('update');assert.equal(upgrade.synced.borderlineBehavior,undefined);});

test('new uncertain votes are rejected, legacy uncertain imports remain intact',async()=>{
 const h=harness(),v={source:"explicit-preference",choice:"borderline",ts:1,item:product};
 assert.equal((await h.send({type:"manualAction",action:"importPreferences",document:{version:"preference-v1",votes:[v]}})).ok,true);
 const before=structuredClone(h.stored.preferenceVotes);
 assert.equal((await h.send({type:"manualAction",action:"vote",choice:"borderline",item:{...product,id:"2"}})).ok,false);
 assert.deepEqual(h.stored.preferenceVotes,before);
});
test('explicitly cancel a vote without creating a negative label or touching manual state',async()=>{
 const h=harness();await h.send({type:"manualAction",action:"hide",id:"1"});
 await h.send({type:"manualAction",action:"vote",choice:"show",item:product});
 assert.equal((await h.send({type:"manualAction",action:"clearVote",id:"1"})).ok,true);
 assert.equal(h.stored.preferenceVotes["1"],undefined);
 assert.equal(h.stored.manualLabels["1"].verdict,"hidden");
});
test('blocklist import merges stable shops without generating votes and preserves existing exceptions',async()=>{
 const h=harness();
 await h.send({type:"manualAction",action:"block",shopKey:"old.booth.pm",shopName:"Old",ids:[]});
 await h.send({type:"manualAction",action:"restore",id:"1",shopKey:"old.booth.pm"});
 await h.send({type:"manualAction",action:"restore",id:"2",shopKey:"new.booth.pm"});
 const labels=structuredClone(h.stored.manualLabels);
 const file={version:"mirusig-blocklist-v1",blockedShopKeys:[{key:"old.booth.pm",name:"Do not overwrite",ts:1},{key:"new.booth.pm",name:"New",ts:2}],labels:[{itemId:"999",verdict:"hidden"}]};
 const res=await h.send({type:"manualAction",action:"importBlocklist",document:file});
 assert.equal(res.ok,true);assert.equal(res.added,1);assert.equal(res.existing,1);
 assert.equal(h.stored.blockedShopKeys["old.booth.pm"].name,"Old");assert.equal(h.stored.blockedShopKeys["new.booth.pm"].name,"New");
 assert.deepEqual(h.stored.userShown,["1"]);assert.deepEqual(h.stored.manualLabels,labels);assert.equal(Object.keys(h.stored.preferenceVotes).length,0);
});
test('invalid key rejects entire blocklist and never promotes legacy name',async()=>{
 const h=harness();const doc={version:"0.3.0",blockedShops:["Display only"],blockedShopKeys:[{key:"ok.booth.pm",name:"OK",ts:1},{key:"evil.example",name:"Bad",ts:2}]};
 assert.equal((await h.send({type:"manualAction",action:"importBlocklist",document:doc})).ok,false);assert.equal(h.stored.blockedShopKeys,undefined);
 doc.blockedShopKeys.pop();const res=await h.send({type:"manualAction",action:"importBlocklist",document:doc});
 assert.equal(res.ok,true);assert.equal(res.added,1);assert.equal(res.legacyIgnored,1);assert.equal(h.stored.blockedShops["Display only"],undefined);
});
test('standalone list export is clean and import round-trips canonical keys',()=>{
 const io=require("../extension/preference-io.js");assert.equal(typeof io.exportBlocklist,"function");
 const file=io.exportBlocklist({"shop.booth.pm":{name:"Shop",ts:123,privateField:"must-not-export"}},1000);
 assert.equal(file.version,"mirusig-blocklist-v1");assert(!JSON.stringify(file).includes("must-not-export"));
 const normalized=io.normalizeBlocklist(file,1000);assert.deepEqual(normalized.entries,[{key:"shop.booth.pm",name:"Shop",ts:123}]);
});
