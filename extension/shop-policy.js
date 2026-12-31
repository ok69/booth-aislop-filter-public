// BOOTH shop identity and list-local occupancy. No DOM or storage dependency.
(function(root) {
  "use strict";
  var SHOP_HOST=/^(?!www\.)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)\.booth\.pm$/;
  function isShopKey(value) { return typeof value === "string" && SHOP_HOST.test(value); }
  function shopKey(href, brand) {
    if (typeof href !== "string" || !href) return null;
    try {
      var url = new URL(href);
      var host = url.hostname.toLowerCase();
      if (url.protocol !== "https:" || url.username || url.password || url.port || url.pathname !== "/" || !isShopKey(host)) return null;
      if (brand && (String(brand).toLowerCase() + ".booth.pm") !== host) return null;
      return host;
    } catch (_) { return null; }
  }
  function isListUrl(href) {
    try {
      var u=new URL(href);
      return u.origin==="https://booth.pm"&&!u.username&&!u.password&&
        (u.pathname==="/ja/items"||u.pathname.startsWith("/ja/browse/")||u.pathname.startsWith("/ja/search/"));
    } catch (_) { return false; }
  }
  function generationKey(href) {
    try { var url = new URL(href); return url.origin + url.pathname + url.search; }
    catch (_) { return String(href || "").split("#")[0]; }
  }
  function createOccupancy(size) {
    var limit=Number.isInteger(size)&&size>0?size:60;
    var generation=null, threshold=8, seen=new Map(), queue=[], counts=new Map(), latched=new Map();
    function reset(next,t) { generation=next;threshold=t;seen.clear();queue.length=0;counts.clear();latched.clear(); }
    function add(key) {
      if (!isShopKey(key))return;
      var count=(counts.get(key)||0)+1;counts.set(key,count);
      if (count>=threshold && !latched.has(key))latched.set(key,count);
    }
    function remove(key) {
      if (!isShopKey(key))return;
      var n=(counts.get(key)||0)-1;
      if(n>0)counts.set(key,n);else counts.delete(key);
    }
    function observe(next,items,t) {
      t=Number.isInteger(t)&&t>0?t:8;
      if(next!==generation||t!==threshold)reset(next,t);
      items.forEach(function(it){
        if (!it || it.id==null || !String(it.id))return;
        var id=String(it.id),key=isShopKey(it.shopKey)?it.shopKey:null;
        if (seen.has(id)) {
          // A temporarily incomplete card can gain its identity without
          // counting the product twice. Do not reassign a known ID.
          var previous=seen.get(id);
          if(previous&&previous.inWindow&&!previous.key&&key){previous.key=key;add(key);}
          return;
        }
        var entry={key:key,inWindow:true};
        seen.set(id,entry);queue.push(entry);
        if(queue.length>limit){var old=queue.shift();old.inWindow=false;remove(old.key);}
        add(key);
      });
    }
    return {observe:observe,isSuppressed:function(k){return isShopKey(k)&&latched.has(k)},triggerCount:function(k){return latched.get(k)||0},windowSize:function(){return queue.length}};
  }
  root.BoothSlopShopPolicy={shopKey:shopKey,isShopKey:isShopKey,isListUrl:isListUrl,generationKey:generationKey,createOccupancy:createOccupancy};
  if(typeof module!=="undefined"&&module.exports)module.exports=root.BoothSlopShopPolicy;
})(typeof globalThis!=="undefined"?globalThis:this);