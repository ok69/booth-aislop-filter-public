(function(root){
  "use strict";
  const DEFAULT=5000, MAX=1000000000, PREFIX="mirusigAchievement:", CARD="li.item-card[data-product-id]", FAV=".l-item-card-favorite button", BADGE=".mirusig-achievement-badge";
  const threshold=v=>Number.isSafeInteger(v)&&v>=1&&v<=MAX?v:DEFAULT;
  function parseCount(text){
    if(typeof text!=="string")return null;
    const s=text.trim();
    if(!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(s))return null;
    const n=Number(s.replace(/,/g,""));return Number.isSafeInteger(n)&&n>=0&&n<=MAX?n:null;
  }
  const validRecord=r=>r&&typeof r.id==="string"&&/^\d{1,12}$/.test(r.id)&&Number.isSafeInteger(r.count)&&r.count>=0&&r.count<=MAX&&typeof r.observedAt==="string"&&Number.isFinite(Date.parse(r.observedAt));
  function stronger(a,b){
    a=validRecord(a)?a:null;b=validRecord(b)?b:null;
    return !a?b:!b?a:b.count>a.count||b.count===a.count&&Date.parse(b.observedAt)>Date.parse(a.observedAt)?b:a;
  }
  const qualifies=(record,value)=>!!record&&validRecord(record)&&record.count>=threshold(value);
  // UI is intentionally independent: never changes rule verdicts, votes or model requests.
  root.MiruSigAchievement={DEFAULT,MAX,PREFIX,threshold,parseCount,stronger,qualifies};
  if(typeof module!=="undefined"&&module.exports){module.exports=root.MiruSigAchievement;return;}
  if(typeof document==="undefined"||typeof chrome==="undefined"||!chrome.storage||!root.BoothSlopShopPolicy?.isListUrl(location.href))return;
  let enabled=true,show=true,cutoff=DEFAULT,pending=false,running=false,again=false;
  const cache=new Map(),stored=new Map(),readKeys=new Set();
  const seed=root.MiruSigAchievementSeed||{};
  const shopFor=card=>root.BoothSlopShopPolicy.shopKey(card.querySelector(".item-card__shop-name-anchor")?.getAttribute("href"),card.getAttribute("data-product-brand"));
  const recordFor=card=>{
    const b=card.querySelector(FAV),id=card.getAttribute("data-product-id");
    if(!b||!/^\d{1,12}$/.test(id||"")||!b.getClientRects().length||getComputedStyle(b).visibility==="hidden")return null;
    const count=parseCount(b.textContent);
    return count===null?null:{id,count,observedAt:new Date().toISOString()};
  };
  function schedule(){
    if(pending)return;
    pending=true;setTimeout(()=>{pending=false;scan();},200);
  }
  function paint(cards){
    for(const [card,shop] of cards){
      let badge=card.querySelector(BADGE);
      const record=cache.get(shop);
      if(!enabled||!show||!qualifies(record,cutoff)){
        if(badge)badge.remove();
        continue;
      }
      const anchor=card.querySelector(".item-card__shop-name");
      if(!anchor)continue;
      if(!badge){
        badge=document.createElement("span");badge.className="mirusig-achievement-badge";badge.textContent="実績あり";anchor.insertAdjacentElement("afterend",badge);
      }
      const day=record.observedAt.slice(0,10);
      badge.title="確認済み商品：スキ！ "+record.count.toLocaleString("ja-JP")+" 件（"+day+" 観測）。品質・売上を保証するものではありません。";
      badge.setAttribute("aria-label",badge.title);
    }
  }
  async function scan(){
    if(running){again=true;return;} running=true;
    try{
      if(!root.BoothSlopShopPolicy.isListUrl(location.href))return;
      ensureTarget();
      const cards=Array.from((target||document.body).querySelectorAll(CARD)).map(c=>[c,shopFor(c)]);
      if(!enabled||!show){paint(cards);return;}
      const shops=[...new Set(cards.map(x=>x[1]).filter(Boolean))];
      const needed=shops.filter(shop=>!readKeys.has(shop));
      if(needed.length){
        const values=await new Promise(resolve=>chrome.storage.local.get(needed.map(s=>PREFIX+s),r=>resolve(r||{})));
        for(const s of needed){readKeys.add(s); const r=values[PREFIX+s];if(validRecord(r))stored.set(s,r);cache.set(s,stronger(stronger(cache.get(s),seed[s]),r));}
      }
      if(!enabled||!show){paint(cards);return;}
      const updates={};
      for(const [card,shop] of cards){
        if(!shop)continue;
        const r=recordFor(card),old=cache.get(shop);
        if(r&&(!old||r.count>old.count)){cache.set(shop,r);}
        const best=cache.get(shop),prev=stored.get(shop);
        // Never persist duplicate values on each DOM scan; bundled evidence need not be copied into storage.
        if(r&&best===r&&(!prev||best.count>prev.count)&&best.count>0){updates[PREFIX+shop]=best;stored.set(shop,best);}
      }
      if(Object.keys(updates).length)chrome.storage.local.set(updates,()=>{if(chrome.runtime.lastError){for(const k of Object.keys(updates))stored.delete(k.slice(PREFIX.length));}});
      paint(cards);
    }finally{running=false;if(again){again=false;schedule();}}
  }
  function settings(){
    chrome.storage.sync.get({enabled:true,shopAchievementEnabled:true,shopAchievementThreshold:DEFAULT},s=>{
      enabled=s.enabled!==false;show=s.shopAchievementEnabled!==false;cutoff=threshold(s.shopAchievementThreshold);schedule();
    });
  }
  function relevant(m){
    const e=m.target.nodeType===1?m.target:m.target.parentElement;
    if(e?.closest(".l-item-card-favorite")&&e.closest(CARD))return true;
    return [...m.addedNodes,...m.removedNodes].some(n=>n.nodeType===1&&(n.matches?.(CARD)||n.querySelector?.(CARD)||n.matches?.(".l-item-card-favorite")||n.querySelector?.(".l-item-card-favorite")));
  }
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(area==="sync"&&["enabled","shopAchievementEnabled","shopAchievementThreshold"].some(k=>k in changes))settings();
    if(area==="local")for(const k of Object.keys(changes))if(k.startsWith(PREFIX)){
      const s=k.slice(PREFIX.length);if(!readKeys.has(s))continue;
      const r=changes[k].newValue,prev=stored.get(s),best=stronger(stronger(cache.get(s),seed[s]),r);
      if(validRecord(r)){stored.set(s,r);cache.set(s,best);
        // Concurrent tabs must not lower already observed evidence.
        if(validRecord(prev)&&prev.count>r.count){stored.set(s,prev);chrome.storage.local.set({[k]:prev});}
      }else{stored.delete(s);cache.set(s,stronger(seed[s],null));}
      schedule();
    }
  });
  let target=null;
  const observer=new MutationObserver(records=>{if(enabled&&show&&records.some(relevant))schedule();});
  function ensureTarget(){
    const first=document.querySelector(CARD);
    const next=first?.closest("div.market-items")||first?.closest("ul")||document.body;
    if(next===target)return;
    observer.disconnect();target=next;
    observer.observe(target,{subtree:true,childList:true,characterData:true});
  }
  // Only check target connectivity on unrelated document mutations.
  const replacementObserver=new MutationObserver(()=>{if(target&&!target.isConnected)schedule();});
  replacementObserver.observe(document.body,{childList:true,subtree:true});
  ensureTarget();
  window.addEventListener("popstate",schedule);
  settings();
})(typeof globalThis!=="undefined"?globalThis:this);
