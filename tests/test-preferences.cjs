'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const code=fs.readFileSync(path.join(__dirname,'../extension/endpoint-access.js'),'utf8')+'\n'+fs.readFileSync(path.join(__dirname,'../extension/preference-io.js'),'utf8')+'\n'+fs.readFileSync(path.join(__dirname,'../extension/background.js'),'utf8');
function harness(){let listener,installed,stored={},secret={},sent=[],synced={},response={ok:true,state:"queued",jobId:"fixture"};const chrome={storage:{sync:{get:(d,cb)=>cb({...d,...synced}),set:(d,cb)=>{Object.assign(synced,d);cb?.()}},local:{get:(d,cb)=>cb({...d,...structuredClone(stored)}),set:(d,cb)=>{Object.assign(stored,structuredClone(d));cb?.()}}},runtime:{getURL:p=>"chrome-extension://fixture/"+p,onInstalled:{addListener:x=>installed=x},onMessage:{addListener:x=>listener=x}}};vm.runInNewContext(code,{BoothVault:{create:()=>({read:async()=>structuredClone(secret),editor:async()=>({ok:true,credentials:structuredClone(secret)}),save:async next=>{Object.assign(secret,next);return {ok:true}}})},URL,chrome,console,setTimeout,clearTimeout,Date,Promise,Set,AbortController,TextEncoder,crypto:require("node:crypto").webcrypto,fetch:async(url,opt)=>{sent.push({url,opt});return {ok:true,json:async()=>response}}});return {stored,secret,sent,synced,respond:r=>response=r,install:reason=>installed?.({reason}),send:(m,sender={})=>new Promise((r,j)=>{if(!listener(m,sender,r))j(Error('no handler'))})}};
const product={id:'1',title:'Synthetic',shop:'Shop',price:'100',category:'3D',pageShopCount:1,pageSameTitleCount:1};
test('explicit 3-way vote separate from automatic/manual verdict and newest wins',async()=>{let h=harness();await h.send({type:'manualAction',action:'vote',choice:'show',item:product});await h.send({type:'manualAction',action:'hide',id:'1'});assert.equal(h.stored.preferenceVotes['1'].choice,'show');await h.send({type:'manualAction',action:'vote',choice:'borderline',item:product});assert.equal(h.stored.preferenceVotes['1'].choice,'borderline');assert.equal(h.stored.manualLabels['1'].verdict,'hidden');assert.equal(h.stored.preferenceVotes['1'].item.title,'Synthetic');});
test('unknown invalid votes rejected, no data written',async()=>{let h=harness();let res=await h.send({type:'manualAction',action:'vote',choice:'model',item:product});assert.equal(res.ok,false);assert.equal(h.stored.preferenceVotes,undefined)});
test('apply sends only explicit votes to fixed loopback and requires user setup token',async()=>{let h=harness();await h.send({type:'manualAction',action:'vote',choice:'show',item:product});await h.send({type:'manualAction',action:'hide',id:'2'});let absent=await h.send({type:'applyPreferences'});assert.equal(absent.ok,false);assert.equal(h.sent.length,0);h.secret.preferenceToken='fixture-secret';let res=await h.send({type:'applyPreferences'});assert.equal(res.ok,true);assert.equal(h.sent[0].url,'http://127.0.0.1:8765/preferences/train');const body=JSON.parse(h.sent[0].opt.body);assert.equal(body.votes.length,1);assert.equal(body.votes[0].choice,'show');assert.ok(!('manualLabels' in body));});

test('active personal generation switches once and inference never calls external endpoint',async()=>{let h=harness();h.secret.preferenceToken='fixture-secret';h.respond({ok:true,state:'active',model:'booth-personal-0123456789ab'});let res=await h.send({type:'preferenceStatus'});assert.equal(res.state,'active');assert.equal(h.synced.backend,'laya');assert.equal(h.synced.layaModel,'booth-personal-0123456789ab');assert.equal(h.synced.mode,'personal');h.respond({ok:true,verdicts:[{id:'1',verdict:'hidden',confidence:.8,reason:'fixture'}]});let r=await h.send({type:'judgeModel',items:[product]});assert.equal(r.verdicts[0].verdict,'hidden');assert.equal(h.sent.at(-1).url,'http://127.0.0.1:8765/preferences/judge');});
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
 h.secret.preferenceToken="synthetic-only";
 assert.equal((await h.send({type:"applyPreferences"})).ok,true);
 assert.equal(h.sent[0].url,"http://127.0.0.1:8765/preferences/train");
 assert.equal(JSON.parse(h.sent[0].opt.body).votes.length,2);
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
test('personal setup saves just local token without contacting or switching model, only from options',async()=>{let h=harness();h.secret.jevApiKey='keep';let x=await h.send({type:'savePersonalSetup',token:'new'});assert.equal(x.ok,false);assert.equal(h.secret.preferenceToken,undefined);x=await h.send({type:'savePersonalSetup',token:'new'},{url:'chrome-extension://fixture/options.html'});assert.equal(x.ok,true);assert.equal(h.secret.preferenceToken,'new');assert.equal(h.secret.jevApiKey,'keep');assert.equal(h.sent.length,0);assert.deepEqual(h.synced,{});});
