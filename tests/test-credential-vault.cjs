const test=require("node:test"),assert=require("node:assert/strict"),{webcrypto}=require("node:crypto");
const V=require("../extension/credential-vault.js");
const key={jevApiKey:"fixture-jev-secret",llmApiKey:"fixture-chat-secret",preferenceToken:"fixture-personal-secret"},empty={jevApiKey:"",llmApiKey:"",preferenceToken:""};
function harness(seed={}){
 let local=structuredClone(seed),installedKey=null,created=0;
 const chrome={storage:{local:{get:(d,cb)=>cb({...d,...structuredClone(local)}),set:(v,cb)=>{Object.assign(local,structuredClone(v));cb?.()},remove:(keys,cb)=>{for(const k of [].concat(keys))delete local[k];cb?.()}}},runtime:{}};
 const keyStore={get:async()=>installedKey,create:async()=>{created++;installedKey=await webcrypto.subtle.generateKey({name:"AES-GCM",length:256},false,["encrypt","decrypt"]);return installedKey;}};
 return {chrome,local:()=>structuredClone(local),key:()=>installedKey,created:()=>created,loseKey:()=>installedKey=null,store:()=>V.create(chrome,webcrypto,keyStore)};
}
test("encrypted durable secrets auto-decrypt after worker and browser restart without prompt",async()=>{
 const h=harness(),v=h.store();await v.save(key);assert.deepEqual(await v.read(),key);
 let disk=JSON.stringify(h.local());for(const x of Object.values(key))assert(!disk.includes(x));assert(!Object.hasOwn(h.local(),"jevApiKey"));
 assert.equal(h.key().extractable,false);await assert.rejects(webcrypto.subtle.exportKey("raw",h.key()));assert.equal(h.created(),1);
 assert.deepEqual(await h.store().read(),key);assert.equal((await h.store().status()).jev,true);
});
test("migration encrypts existing keys automatically and removes legacy fields only after success",async()=>{
 const h=harness(key);assert.deepEqual(await h.store().read(),key);for(const k of Object.keys(key))assert(!Object.hasOwn(h.local(),k));assert.deepEqual(await h.store().read(),key);
});
test("updated credentials use fresh IV; independently created profiles cannot decrypt copied envelope",async()=>{
 const h=harness();await h.store().save(key);const iv=h.local().credentialVault.iv;await h.store().save({...key,jevApiKey:"replacement"});assert.notDeepEqual(h.local().credentialVault.iv,iv);assert.equal(h.created(),1);
 const other=harness(h.local());assert.deepEqual(await other.store().read(),empty);assert.equal((await other.store().status()).error,true);assert.equal(other.created(),0);
});
test("corrupted data or missing key fails closed and does not overwrite existing record",async()=>{
 const h=harness();await h.store().save(key);const old=h.local().credentialVault;const corrupted=structuredClone(old);corrupted.ciphertext[0]^=1;h.chrome.storage.local.set({credentialVault:corrupted});
 assert.deepEqual(await h.store().read(),empty);assert.equal((await h.store().status()).error,true);await assert.rejects(h.store().save(key));assert.deepEqual(h.local().credentialVault,corrupted);
 h.loseKey();assert.deepEqual(await h.store().read(),empty);
 await h.store().save(key,true);assert.deepEqual(await h.store().read(),key);
});
test("rule-only fresh install creates no key or encrypted envelope",async()=>{
 const h=harness();assert.deepEqual(await h.store().read(),empty);await h.store().save(empty);assert.equal(h.local().credentialVault,undefined);assert.equal(h.created(),0);
});
