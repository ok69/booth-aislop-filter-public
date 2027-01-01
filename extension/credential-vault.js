// Credentials are encrypted with a per-installation, non-extractable
// WebCrypto key kept in the extension origin's IndexedDB. This prevents
// plaintext in extension storage, not compromise of the browser profile.
(function(root){
  "use strict";
  var NAMES=["jevApiKey","llmApiKey","preferenceToken"];
  var DB="booth-filter-credential-key", STORE="keys", SLOT="aes-gcm-v2";
  function clean(input){var o={};NAMES.forEach(function(k){o[k]=typeof(input||{})[k]==="string"?input[k].slice(0,16384):"";});
    // Origin bindings live inside the same encrypted record as the keys.
    // Legacy envelopes have no binding. Never infer one from synced settings.
    ["jev","llm"].forEach(function(kind){
      var origin=(input||{})[kind+"Origin"];
      if(o[kind+"ApiKey"] && typeof origin==="string" && origin)o[kind+"Origin"]=origin;
    });
    return o;
  }
  function any(o){return NAMES.some(function(k){return !!o[k];});}
  function bytes(a,n){return Array.isArray(a)&&(n===undefined||a.length===n)&&a.every(function(x){return Number.isInteger(x)&&x>=0&&x<=255;});}
  function valid(v){return v&&v.version===2&&bytes(v.iv,12)&&bytes(v.ciphertext)&&v.ciphertext.length>=16&&v.ciphertext.length<=70000&&typeof v.id==="string"&&/^[a-f0-9]{32}$/.test(v.id);}
  function idbKeys(idb,crypto){
    function open(){return new Promise(function(resolve,reject){
      var req=idb.open(DB,1);
      req.onupgradeneeded=function(){if(!req.result.objectStoreNames.contains(STORE))req.result.createObjectStore(STORE);};
      req.onsuccess=function(){resolve(req.result);};req.onerror=function(){reject(new Error("Key storage unavailable"));};req.onblocked=function(){reject(new Error("Key storage blocked"));};
    });}
    async function transact(mode,action){
      var db=await open();
      try{return await new Promise(function(resolve,reject){
        var tx=db.transaction(STORE,mode),r=action(tx.objectStore(STORE));
        tx.oncomplete=function(){resolve(r.result);};tx.onabort=tx.onerror=function(){reject(new Error("Key storage transaction failed"));};
      });}finally{db.close();}
    }
    return {get:function(){return transact("readonly",function(s){return s.get(SLOT);});},
      create:async function(){
        var existing=await this.get();if(existing)return existing;
        var key=await crypto.subtle.generateKey({name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
        try{await transact("readwrite",function(s){return s.add(key,SLOT);});}
        catch(err){var found=await this.get();if(found)return found;throw err;}
        return key;
      }};
  }
  function create(chrome,crypto,keyStore){
    var queue=Promise.resolve(),enc=new TextEncoder(),dec=new TextDecoder("utf-8",{fatal:true});
    keyStore=keyStore||idbKeys(root.indexedDB,crypto);
    function run(fn){var p=queue.then(fn);queue=p.catch(function(){});return p;}
    function call(method,arg){return new Promise(function(resolve,reject){var area=chrome.storage.local;
      if(!area||typeof area[method]!=="function")return reject(new Error("Storage unavailable"));
      area[method](arg,function(x){if(chrome.runtime&&chrome.runtime.lastError)reject(new Error("Storage failure"));else resolve(x);});
    });}
    function rand(n){return Array.from(crypto.getRandomValues(new Uint8Array(n)));}
    function id(){return rand(16).map(function(x){return x.toString(16).padStart(2,"0");}).join("");}
    function aad(v){return enc.encode("booth-credential-v2:"+v.id);}
    function usable(k){return k&&k.type==="secret"&&!k.extractable&&k.algorithm.name==="AES-GCM"&&k.algorithm.length===256;}
    async function seal(secrets,key){
      if(!usable(key))throw new Error("Invalid encryption key");
      var v={version:2,iv:rand(12),id:id()};
      v.ciphertext=Array.from(new Uint8Array(await crypto.subtle.encrypt({name:"AES-GCM",iv:new Uint8Array(v.iv),additionalData:aad(v),tagLength:128},key,enc.encode(JSON.stringify(clean(secrets))))));
      return v;
    }
    async function unseal(v,key){
      if(!valid(v)||!usable(key))throw new Error("Credential vault unavailable");
      var b=await crypto.subtle.decrypt({name:"AES-GCM",iv:new Uint8Array(v.iv),additionalData:aad(v),tagLength:128},key,new Uint8Array(v.ciphertext));
      return clean(JSON.parse(dec.decode(b)));
    }
    function summary(s,error){return {ok:!error,error:!!error,jev:!!s.jevApiKey,chat:!!s.llmApiKey,personal:!!s.preferenceToken};}
    async function persist(s,k){
      var v=await seal(s,k);
      await call("set",{credentialVault:v,credentialStatusRevision:id()});
      // Verify the durable envelope before deleting any plaintext legacy data.
      var stored=await call("get",{credentialVault:null});
      if(JSON.stringify(await unseal(stored.credentialVault,k))!==JSON.stringify(clean(s)))throw new Error("Credential vault verification failed");
      await call("remove",NAMES);return clean(s);
    }
    async function readCore(){
      var l=await call("get",{credentialVault:null,jevApiKey:"",llmApiKey:"",preferenceToken:""});
      var legacy=clean(l);
      if(l.credentialVault){
        var s=await unseal(l.credentialVault,await keyStore.get());
        if(any(legacy))await call("remove",NAMES);
        return s;
      }
      if(!any(legacy))return clean(null);
      var k=await keyStore.get()||await keyStore.create();return persist(legacy,k);
    }
    return {
      read:function(){return run(async function(){try{return await readCore();}catch{return clean(null);}});},
      status:function(){return run(async function(){try{return summary(await readCore(),false);}catch{return summary(clean(null),true);}});},
      editor:function(){return run(async function(){try{var s=await readCore();return Object.assign(summary(s,false),{credentials:s});}catch{return Object.assign(summary(clean(null),true),{credentials:clean(null)});}});},
      save:function(input,reset){return run(async function(){
        var s=clean(input),l=await call("get",{credentialVault:null,jevApiKey:"",llmApiKey:"",preferenceToken:""});
        var k;
        if(l.credentialVault&&!reset){
          k=await keyStore.get();var prev=await unseal(l.credentialVault,k);
          if(JSON.stringify(prev)===JSON.stringify(s)){if(any(clean(l)))await call("remove",NAMES);return summary(s,false);}
        }
        if(!l.credentialVault&&!any(s)&&!any(clean(l)))return summary(s,false);
        k=k||await keyStore.get()||await keyStore.create();
        await persist(s,k);return summary(s,false);
      });}
    };
  }
  root.BoothVault={create:create};
  if(typeof module!=="undefined"&&module.exports)module.exports=root.BoothVault;
})(typeof globalThis!=="undefined"?globalThis:this);
