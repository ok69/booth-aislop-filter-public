// Shared, pure preference-v1 file validation for settings UI and service worker.
// No I/O; only explicit human preference labels are eligible.
(function(root){
  "use strict";
  var MAX_ROWS=1000, MAX_FILE_BYTES=256*1024;
  function normalizeRow(v,now){
    if(!v||v.source!=="explicit-preference"||!["show","hidden","borderline"].includes(v.choice)||!Number.isSafeInteger(v.ts)||v.ts<0||v.ts>now+300000)
      throw new Error("Invalid preference label or time");
    var it=v.item;
    if(!it||typeof it.id!=="string"||!/^\d{1,12}$/.test(it.id))throw new Error("Invalid product ID");
    var item={id:it.id};
    ["title","shop","shopKey","price","category"].forEach(function(k){
      var value=it[k]==null?"":it[k];
      if(typeof value!=="string"||value.length>1000)throw new Error("Invalid product field");
      item[k]=value;
    });
    if(!item.title.trim()||!item.shop.trim())throw new Error("Missing title or shop");
    if(item.shopKey&&!/^(?!www\.)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)\.booth\.pm$/.test(item.shopKey))throw new Error("Invalid shop key");
    ["pageShopCount","pageSameTitleCount"].forEach(function(k){
      var value=it[k]==null?null:it[k];
      if(value!==null&&(!Number.isSafeInteger(value)||value<0||value>100000))throw new Error("Invalid page context");
      item[k]=value;
    });
    return {choice:v.choice,item:item,ts:v.ts,source:"explicit-preference"};
  }
  function same(a,b){return JSON.stringify(a)===JSON.stringify(b);}
  function normalizeFile(doc,now){
    now=typeof now==="number"?now:Date.now();
    if(!doc||doc.version!=="preference-v1"||!Array.isArray(doc.votes)||!doc.votes.length||doc.votes.length>MAX_ROWS)
      throw new Error("Invalid preference-v1 file");
    var len=new TextEncoder().encode(JSON.stringify(doc)).length;
    if(len>MAX_FILE_BYTES)throw new Error("Preference file too large");
    var latest=new Map(),duplicates=0;
    doc.votes.forEach(function(row){
      var v=normalizeRow(row,now),id=v.item.id,prev=latest.get(id);
      if(prev){
        duplicates++;
        if(prev.ts===v.ts&&!same(prev,v))throw new Error("Conflicting rows at same timestamp");
      }
      if(!prev||prev.ts<v.ts)latest.set(id,v);
    });
    return {votes:Array.from(latest.values()),duplicates:duplicates};
  }
  function merge(current,normalized){
    var votes=Object.assign(Object.create(null),current||{}),changed=0,unchanged=0,conflicts=0;
    normalized.votes.forEach(function(v){
      var old=votes[v.item.id];
      if(!old||v.ts>old.ts){votes[v.item.id]=v;changed++;}
      else if(v.ts===old.ts){
        var equivalent=false;
        try{equivalent=same(normalizeRow(old,Date.now()),v);}catch{}
        if(equivalent)unchanged++;else conflicts++;
      }else unchanged++;
    });
    return {votes:votes,changed:changed,unchanged:unchanged,conflicts:conflicts,duplicates:normalized.duplicates};
  }
  function exportFile(stored,now){
    now=typeof now==="number"?now:Date.now();
    var votes=Object.keys(stored||{}).sort().map(function(id){
      var row=normalizeRow(stored[id],now);
      if(row.item.id!==id)throw new Error("Invalid stored vote");
      return row;
    });
    if(votes.length>MAX_ROWS)throw new Error("Too many votes for one file");
    return {version:"preference-v1",generated_at:new Date(now).toISOString(),votes:votes};
  }
  // Local shop-list exchange is additive and independent of votes and labels.
  function normalizeBlocklist(doc,now){
    now=typeof now==="number"?now:Date.now();
    if(!doc||!["mirusig-blocklist-v1","0.3.0"].includes(doc.version)||!Array.isArray(doc.blockedShopKeys)||doc.blockedShopKeys.length>10000)
      throw new Error("Invalid shop-list file");
    if(new TextEncoder().encode(JSON.stringify(doc)).length>MAX_FILE_BYTES)throw new Error("Shop-list file too large");
    if(doc.blockedShops!=null&&(!Array.isArray(doc.blockedShops)||doc.blockedShops.some(x=>typeof x!=="string")))throw new Error("Invalid legacy shop list");
    var entries=new Map(),duplicates=0;
    doc.blockedShopKeys.forEach(function(row){
      if(!row||typeof row.key!=="string"||!/^(?!www\.)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)\.booth\.pm$/.test(row.key)||
         typeof row.name!=="string"||!row.name.trim()||row.name.length>300||!Number.isSafeInteger(row.ts)||row.ts<0||row.ts>now+300000)
        throw new Error("Invalid shop entry");
      var item={key:row.key,name:row.name,ts:row.ts},old=entries.get(item.key);
      if(old){if(!same(old,item))throw new Error("Conflicting shop entries");duplicates++;}
      else entries.set(item.key,item);
    });
    return {entries:Array.from(entries.values()),duplicates:duplicates,legacyIgnored:(doc.blockedShops||[]).length};
  }
  function exportBlocklist(blocked,now){
    now=typeof now==="number"?now:Date.now();
    var entries=Object.keys(blocked||{}).sort().map(function(key){var row=blocked[key]||{};return {key:key,name:row.name||key,ts:row.ts};});
    var doc={version:"mirusig-blocklist-v1",generated_at:new Date(now).toISOString(),blockedShopKeys:entries};
    normalizeBlocklist(doc,now);
    return doc;
  }
  root.BoothPreferenceIO={MAX_FILE_BYTES:MAX_FILE_BYTES,normalizeFile:normalizeFile,merge:merge,exportFile:exportFile,normalizeBlocklist:normalizeBlocklist,exportBlocklist:exportBlocklist};
  if(typeof module!=="undefined"&&module.exports)module.exports=root.BoothPreferenceIO;
})(typeof globalThis!=="undefined"?globalThis:this);
