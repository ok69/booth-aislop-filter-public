'use strict';
const test=require('node:test'), assert=require('node:assert/strict'), vm=require('node:vm'), fs=require('node:fs'), path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../extension/background.js'),'utf8');
function worker(initial={}){
 let store=structuredClone(initial), listener;
 const chrome={storage:{local:{get:(defaults,cb)=>setTimeout(()=>cb({...defaults,...structuredClone(store)}),1),set:(values,cb)=>setTimeout(()=>{Object.assign(store,structuredClone(values));cb?.()},1)}},runtime:{onMessage:{addListener:x=>listener=x}}};
 vm.runInNewContext(source,{chrome,console,setTimeout,clearTimeout,Date,Promise,Set});
 function send(action){return new Promise((resolve,reject)=>{let ok=listener({type:'manualAction',...action},{},resolve);if(!ok)reject(Error('manualAction not handled'));});}
 return {send,state:()=>structuredClone(store)};
}
test('concurrent tab mutations preserve both item labels and shop blocks',async()=>{
 const w=worker(); await Promise.all([w.send({action:'hide',id:'1'}),w.send({action:'hide',id:'2'}),w.send({action:'block',shopKey:'a.booth.pm',shopName:'A',ids:['3']}),w.send({action:'block',shopKey:'b.booth.pm',shopName:'B',ids:['4']})]);
 assert.deepEqual(Object.keys(w.state().manualLabels).sort(),['1','2','3','4']);assert.deepEqual(Object.keys(w.state().blockedShopKeys).sort(),['a.booth.pm','b.booth.pm']);
});
test('latest explicit action wins across block, restore, and re-hide',async()=>{
 const w=worker();await w.send({action:'restore',id:'1',shopKey:'a.booth.pm'});await w.send({action:'block',shopKey:'a.booth.pm',shopName:'A',ids:['1','2']});assert.ok(!w.state().userShown.includes('1'));assert.equal(w.state().manualLabels['1'].source,'shop-block');assert.equal(w.state().manualLabels['2'].source,'shop-block');
 await w.send({action:'restore',id:'1',shopKey:'a.booth.pm'});assert.ok(w.state().userShown.includes('1'));assert.equal(w.state().manualLabels['1'].verdict,'show');
 await w.send({action:'hide',id:'1'});assert.ok(!w.state().userShown.includes('1'));assert.equal(w.state().manualLabels['1'].source,'manual');assert.equal(w.state().manualOverrides['1'].kind,'manual-hide');
});
test('new block revokes known-shop restores outside the current page but preserves other shops',async()=>{
 const w=worker();await w.send({action:'restore',id:'10',shopKey:'a.booth.pm'});await w.send({action:'restore',id:'11',shopKey:'b.booth.pm'});
 await w.send({action:'block',shopKey:'a.booth.pm',shopName:'A',ids:['2']});assert.deepEqual(w.state().userShown,['11']);assert.equal(w.state().manualOverrides['10'],undefined);
 assert.equal(w.state().manualLabels['10'].source,'manual-restore');assert.equal(w.state().manualLabels['2'].source,'shop-block');
 await w.send({action:'restore',id:'10',shopKey:'a.booth.pm'});assert.ok(w.state().userShown.includes('10'));
});
test('legacy conflicting state resolves from newest explicit label',async()=>{
 const w=worker({userShown:['1'],manualLabels:{1:{verdict:'hidden',source:'manual',ts:1}}});await w.send({action:'hide',id:'2'});assert.ok(!w.state().userShown.includes('1'));assert.equal(w.state().manualOverrides['1'].kind,'manual-hide');
});
test('settings changes are serialized and stale clients cannot resurrect cleared data',async()=>{
 const w=worker();await w.send({action:'block',shopKey:'a.booth.pm',shopName:'A',ids:['1']});await w.send({action:'unblock',shopKey:'a.booth.pm'});await w.send({action:'clearLabels'});await w.send({action:'hide',id:'2'});assert.deepEqual(Object.keys(w.state().blockedShopKeys),[]);assert.deepEqual(Object.keys(w.state().manualLabels),['2']);
});
test('clear restore does not erase historical gold labels; explicit state is deterministic',async()=>{
 const w=worker();await w.send({action:'restore',id:'9'});await w.send({action:'clearShown'});assert.deepEqual(w.state().userShown,[]);assert.equal(w.state().manualLabels['9'].verdict,'show');
});

test('stable keyed list persists without applying legacy names',async()=>{const w=worker({blockedShops:{A:1}});const x=await w.send({action:'block',shopKey:'a.booth.pm',shopName:'A',ids:['1']});assert.equal(x.ok,true);assert.equal(w.state().blockedShopKeys['a.booth.pm'].name,'A');assert.equal(w.state().blockedShops.A,1);const bad=await w.send({action:'block',shopKey:'foo.evil.example',shopName:'A',ids:['2']});assert.equal(bad.ok,false);assert.equal(w.state().manualLabels['2'],undefined);await w.send({action:'unblock',shop:'A'});assert.deepEqual(w.state().blockedShops,{});assert.ok(w.state().blockedShopKeys['a.booth.pm'])});
