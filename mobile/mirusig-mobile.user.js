// ==UserScript==
// @name ミルシグ for BOOTH (モバイル試用版)
// @namespace https://github.com/ok69/mirusig-booth-assist
// @version 0.1.1
// @updateURL https://raw.githubusercontent.com/ok69/mirusig-booth-assist/mobile-trial/mobile/mirusig-mobile.user.js
// @downloadURL https://raw.githubusercontent.com/ok69/mirusig-booth-assist/mobile-trial/mobile/mirusig-mobile.user.js
// @description BOOTHの商品一覧を見やすくする端末内のルールフィルター
// @match https://booth.pm/ja/items*
// @match https://booth.pm/ja/search/*
// @match https://booth.pm/ja/browse/*
// @inject-into content
// @run-at document-idle
// @noframes
// @grant GM.getValue
// @grant GM.setValue
// @grant GM.addStyle
// ==/UserScript==

// Shared heuristic rules R1-R5 for browsing-volume and title-pattern organization.
// Ported 1:1 from the Python judge used for the 2026-12-31 one-off HTML
// (workspace/booth-filter/parse_judge.py). Same verdicts on the same items:
// hidden 5 / borderline 6 / show 49 on the 2026-12-31 00:20 JST fetch.
//
// R1 serial-template : same shop >= 4 items on the page AND >= 3 of them have
//   titles identical after removing digits (numbered series like
//   "1/150 Nゲージ建築物4/5/6/7").
// R2 serial-series  : title has a serial marker (Vol.<n>, 第<n>弾, ...) AND a
//   bulk count (48種 / 144 PNG / 96枚 ...).
// R3 keyword-stuff  : title >= 60 chars with >= 4 separators (｜/・/、), or
//   free-sample bait ("無料お試し") + serial or bulk.
// R4 bulk-pack      : title sells a large point count (>= 30点).
// R5 template-burst : (borderline only) same shop >= 4 items, with >= 3
//   items sharing the SAME bracketed prefix AND the SAME parenthesised
//   suffix (uniform template). Only the items in the shared-template group
//   are flagged — the old code counted prefix and suffix totals
//   independently and flagged every item of the shop. The price is NOT
//   part of the rule: the observed template groups have varied prices
//   (e.g. ¥280–¥420 in one group), so the old reason's "same price band"
//   claim was wrong and is dropped (fixed in v0.2.1, re-baselined).
//
// Hide: R1, or any 2+ of R2/R3/R4. Borderline: exactly 1 of R2/R3/R4, or R5.
(function (root) {
  "use strict";

  var SERIAL_RE = /(Vol\.?\s*\d+|第\d+弾|その\d+|パート\d+|第\d+期)/i;
  var BULK_RE = /(\d{2,})\s*(種|PNG|点|枚)/;

  function templateKey(title) {
    var m = title.match(/^(【[^】]{1,20}】)/);
    if (m) return m[1];
    m = title.match(/(【[^】]{1,20}】)$/);
    return m ? m[1] : null;
  }

  function suffixKey(title) {
    var m = title.match(/(（[^）]{1,30}）)\s*$/);
    return m ? m[1] : null;
  }

  function digitless(title) {
    return title.replace(/\d+/g, "#");
  }

  // (templateKey, suffixKey) pair. Both parts must be present: a prefix
  // without a suffix (or vice versa) is not a shared template. The map
  // key is the JSON of the pair, so it cannot collide with the parts.
  function pairParts(title) {
    var t = templateKey(title);
    var s = suffixKey(title);
    if (!t || !s) return null;
    return [t, s];
  }
  function pairKey(parts) {
    return JSON.stringify(parts);
  }

  // Experimental R7: near-duplicate titles, not just numbered exact matches.
  // NFKC brings full/half-width letters/digits together. Trigrams preserve
  // Japanese phrase structure without relying on language-specific tokenizers.
  // Only a mutually similar group of at least three distinct products in
  // one shop's current page can flag a card; transitive chains don't count.
  // A match only adds a borderline reason and is opt-in pending real labels.
  function similarTitleGrams(title) {
    var normalized = String(title || "").normalize("NFKC").toLowerCase()
      .replace(/\p{N}+/gu, "#").replace(/[\p{P}\p{Z}\s]/gu, "");
    var chars = Array.from(normalized);
    if (chars.length < 16) return null;
    var grams = new Set();
    for (var i = 0; i + 2 < chars.length; i++) grams.add(chars.slice(i, i + 3).join(""));
    return grams.size >= 12 ? grams : null;
  }
  function titleDice(a, b) {
    if (!a || !b) return 0;
    var common = 0;
    a.forEach(function (gram) { if (b.has(gram)) common++; });
    return 2 * common / (a.size + b.size);
  }
  // New DOM callers always supply shopKey (null means unknown). Offline legacy
  // snapshots without the field retain their historic name-based behavior.
  function groupKey(it) {
    return Object.prototype.hasOwnProperty.call(it,"shopKey") ? (it.shopKey || null) : (it.shop || null);
  }
  function nearDuplicateGroups(items) {
    var shops = new Map(), matched = new Set();
    items.forEach(function (item, index) {
      var key=groupKey(item); if (!key) return;
      var group = shops.get(key);
      if (!group) { group = []; shops.set(key, group); }
      group.push({ index: index, id: String(item.id), grams: similarTitleGrams(item.title) });
    });
    shops.forEach(function (group) {
      if (new Set(group.map(function (g) { return g.id; })).size < 4) return;
      var adj = group.map(function () { return new Set(); });
      for (var i = 0; i < group.length; i++) {
        for (var j = i + 1; j < group.length; j++) {
          if (group[i].id !== group[j].id && titleDice(group[i].grams, group[j].grams) >= 0.78) {
            adj[i].add(j); adj[j].add(i);
          }
        }
      }
      for (var x = 0; x < group.length; x++) {
        var neighbors = Array.from(adj[x]);
        for (var a = 0; a < neighbors.length; a++) {
          for (var b = a + 1; b < neighbors.length; b++) {
            if (adj[neighbors[a]].has(neighbors[b])) { matched.add(group[x].index); break; }
          }
          if (matched.has(group[x].index)) break;
        }
      }
    });
    return matched;
  }

  // items: [{id, title, shop}]
  // returns: [{id, verdict: "hidden"|"borderline"|"show", reasons: [string]}]
  //
  // opts.rules (optional): {r1..r5} — a rule set to false is skipped. With
  // no opts every rule is on and the output is identical to v0.1.
  function judgeAll(items, opts) {
    var enabled = { r1: true, r2: true, r3: true, r4: true, r5: true };
    if (opts && opts.rules) {
      ["r1", "r2", "r3", "r4", "r5"].forEach(function (k) {
        if (opts.rules[k] === false) enabled[k] = false;
      });
    }
    var shopCounts = Object.create(null);
    var digitlessCounts = Object.create(null);
    var pairCounts = Object.create(null);

    items.forEach(function (it) {
      var key=groupKey(it); if(!key)return;
      shopCounts[key] = (shopCounts[key] || 0) + 1;
      var d = digitless(it.title);
      digitlessCounts[key] = digitlessCounts[key] || Object.create(null);
      digitlessCounts[key][d] = (digitlessCounts[key][d] || 0) + 1;
      var pp = pairParts(it.title);
      if (pp) {
        var pk = pairKey(pp);
        pairCounts[key] = pairCounts[key] || Object.create(null);
        pairCounts[key][pk] = (pairCounts[key][pk] || 0) + 1;
      }
    });

    var r7Matches = opts && opts.rules && opts.rules.r7 === true ? nearDuplicateGroups(items) : new Set();
    return items.map(function (it, index) {
      var strong = [];
      var borderline = [];
      var shop = groupKey(it);

      if (enabled.r1 && shop && (shopCounts[shop] || 0) >= 4) {
        var d = digitless(it.title);
        if ((digitlessCounts[shop][d] || 0) >= 3) {
          strong.push(
            "R1 連番シリーズ：タイトルが番号以外同一（" + shopCounts[shop] + "件表示中）"
          );
        }
      }

      var serial = SERIAL_RE.test(it.title);
      var bulk = BULK_RE.test(it.title);
      if (enabled.r2 && serial && bulk) {
        strong.push("R2 連番シリーズ＋大量点数（Vol.／48種／96枚など）");
      }

      var seps = (it.title.match(/[｜・、]/g) || []).length;
      var bait = it.title.indexOf("無料お試し") !== -1;
      if (enabled.r3 && ((it.title.length >= 60 && seps >= 4) || (bait && (serial || bulk)))) {
        strong.push("R3 キーワード詰め込み型タイトル");
      }

      var m = it.title.match(/(\d+)\s*点/);
      if (enabled.r4 && m && parseInt(m[1], 10) >= 30) {
        strong.push("R4 大量点数パック（" + m[1] + "点）");
      }

      // R5: only items that belong to a (prefix, suffix) pair shared by
      // >= 3 items of this shop. The old code flagged every item of the
      // shop when the prefix total and the suffix total were each >= 3,
      // even when no three items shared both.
      if (enabled.r5 && shop && (shopCounts[shop] || 0) >= 4) {
        var pp2 = pairParts(it.title);
        if (pp2 && ((pairCounts[shop] || {})[pairKey(pp2)] || 0) >= 3) {
          borderline.push(
            "R5 連投テンプレート（" + shopCounts[shop] + "件・同一書式" +
            pp2[0] + "＋" + pp2[1] + "）"
          );
        }
      }

      if (r7Matches.has(index)) borderline.push("R7 類似タイトルの連投（同じショップの3件以上が近いタイトル）");
      var reasons = strong.concat(borderline);
      var verdict = "show";
      if (
        strong.length > 0 &&
        (strong.some(function (r) { return r.indexOf("R1") === 0; }) || strong.length >= 2)
      ) {
        verdict = "hidden";
      } else if (reasons.length > 0) {
        verdict = "borderline";
      }
      return { id: it.id, verdict: verdict, reasons: reasons };
    });
  }

  // R6 burst (page-level): same shop >= threshold items on the page -> hide.
  // Decided by the user 2026-12-31 01:56 JST: threshold 8, hide. Quality is a
  // separate axis; burst volume itself is the nuisance. R6 is evaluated per
  // page load, never as a shop blocklist (the page turns over fast).
  //
  // Applied AFTER judgeAll, on the whole page's item list. It only upgrades
  // verdicts to hidden and appends an R6 reason; it never changes R1-R5
  // verdicts or reasons. Neither Jev nor Laya can see bursts (per-item
  // judging), so R6 stays a deterministic page-level rule on top of any model.
  // items and verdicts must be parallel arrays (same order, same length).
  function applyR6(items, verdicts, threshold) {
    var t = typeof threshold === "number" && threshold > 0 ? threshold : 8;
    var shopCounts = Object.create(null);
    items.forEach(function (it) {
      var key=groupKey(it); if(key)shopCounts[key] = (shopCounts[key] || 0) + 1;
    });
    return verdicts.map(function (v, i) {
      var key=groupKey(items[i]);
      var n = key ? (shopCounts[key] || 0) : 0;
      if (n < t) return v;
      var reasons = (v.reasons || []).slice();
      reasons.push(
        "R6 連投（大量）：同一ショップがこのページに" + n + "件（しきい値" + t + "件）"
      );
      return { id: v.id, verdict: "hidden", reasons: reasons };
    });
  }

  root.BoothSlopRules = { judgeAll: judgeAll, applyR6: applyR6 };
  if (typeof module !== "undefined" && module.exports) {
    module.exports = root.BoothSlopRules;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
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
// Pure display and request policy. Input facts are extracted by the caller;
// persistence, network, and DOM mutation are deliberately outside this module.
(function (root) {
  "use strict";
  function isPersonal(settings) {
    return settings.backend === "laya" && /^booth-personal-[a-f0-9]{12}$/.test(settings.layaModel || "");
  }
  function modeFor(settings) {
    if (settings.mode === "personal" || isPersonal(settings)) return "heuristic";
    return ["heuristic","hybrid","llm","model"].indexOf(settings.mode) >= 0 ? settings.mode : "heuristic";
  }
  function modeLabel(mode) {
    return ({heuristic:"ルールのみ",hybrid:"ルール優先＋補助モデル",llm:"従来互換・ルール優先＋全未確定",model:"モデル優先・全件",personal:"ルールのみ"})[mode] || "ルールのみ";
  }
  function result(verdict, source, reasons) {
    return {verdict:verdict,source:source,reasons:reasons || []};
  }
  function show(source) {return result("show",source,[]);}
  function manualOrShop(x) {
    if (!x.enabled) return show("off");
    if (x.override === "manual-show") return show("manual-show");
    if (x.override === "manual-hide") return result("hidden","manual-hide",["手動で非表示"]);
    if (x.shopBlocked) return result("hidden","shop-block",[x.shopBlockedReason || "ショップをブロック中"]);
    if (x.burst) return result("hidden","shop-burst",x.burstReasons || ["同一ショップの商品が多数表示されています"]);
    return null;
  }
  function usesContentRules(mode) {return mode === "heuristic" || mode === "hybrid" || mode === "llm";}
  function eligibleByMode(x) {
    var rule = x.rule || {verdict:"show"};
    if (x.mode === "hybrid") return rule.verdict === "borderline";
    if (x.mode === "llm") return rule.verdict !== "hidden";
    return x.mode === "model";
  }
  function ruleDisplay(x) {
    var r = x.rule || {verdict:"show"};
    if (!usesContentRules(x.mode) || r.verdict === "show") return show("rule");
    return result(r.verdict === "borderline" && x.borderlineBehavior === "hide" ? "hidden" : r.verdict,"rule",r.reasons);
  }
  function modelDisplay(x) {
    var m = x.model;
    if (m.verdict === "show") return show("model");
    if (m.verdict !== "hidden") return result("borderline","model",[m.reason || "モデル判定：要確認"]);
    var valid = typeof m.confidence === "number" && Number.isFinite(m.confidence) && m.confidence >= 0 && m.confidence <= 1;
    var threshold = Number.isFinite(x.autoHideConfidence) && x.autoHideConfidence >= 0.5 && x.autoHideConfidence <= 0.95 ? x.autoHideConfidence : 0.7;
    var allow = x.modelHidePolicy === "threshold" ? m.gated && valid && m.confidence >= threshold
      : x.modelHidePolicy === "legacy-chat" && m.gated === false;
    if (allow) return result("hidden","model",[m.reason || "モデル判定"]);
    return result("borderline","model",[(m.reason || "モデル判定") + "（自動非表示の条件を満たさないため要確認）"]);
  }
  function resolveDisplay(x) {
    if(x.mode==="personal")x=Object.assign({},x,{mode:"heuristic",modelConfigured:false});
    var fixed = manualOrShop(x);
    if (fixed) return fixed;
    if (x.modelConfigured && eligibleByMode(x) && x.model) return modelDisplay(x);
    return ruleDisplay(!x.modelConfigured && x.mode==="model" ? Object.assign({},x,{mode:"heuristic"}) : x);
  }
  function shouldRequestModel(x) {
    return !manualOrShop(x) && !!x.modelConfigured && eligibleByMode(x) && !x.model && !x.modelPending;
  }
  root.BoothSlopJudgment={modeFor:modeFor,modeLabel:modeLabel,isPersonal:isPersonal,resolveDisplay:resolveDisplay,shouldRequestModel:shouldRequestModel};
  if (typeof module !== "undefined" && module.exports) module.exports=root.BoothSlopJudgment;
})(typeof globalThis !== "undefined" ? globalThis : this);
(async function () {
  "use strict";
  const P=BoothSlopShopPolicy, J=BoothSlopJudgment, R=BoothSlopRules;
  if(window.top!==window.self || !P.isListUrl(location.href))return;
  if(document.readyState==="loading")await new Promise(r=>document.addEventListener("DOMContentLoaded",r,{once:true}));
  if(document.getElementById("mirusig-mobile-toolbar"))return;
  const key="mirusig-mobile-v1", sel="li.item-card[data-product-id]", lev={mild:[8,"badge"],standard:[8,"hide"],strong:[6,"hide"]};
  const css=".mirusig-mobile-hidden{display:none!important} #mirusig-mobile-toolbar,#mirusig-mobile-hidden{box-sizing:border-box;margin:8px 0;padding:10px;border:1px solid #aaa;border-radius:8px;background:#fff;color:#222;overflow-wrap:anywhere;font:14px/1.5 system-ui,sans-serif;max-width:100%} #mirusig-mobile-toolbar{display:flex;gap:8px;align-items:center;flex-wrap:wrap} #mirusig-mobile-toolbar button,#mirusig-mobile-toolbar select,#mirusig-mobile-hidden button,.mirusig-mobile-actions button{box-sizing:border-box;cursor:pointer;min-height:44px;min-width:44px;padding:5px 8px;border:1px solid #888;border-radius:6px;background:white;color:#222;font:inherit;max-width:100%} #mirusig-mobile-hidden summary{cursor:pointer;min-height:44px;display:flex;align-items:center} .mirusig-mobile-actions{display:flex;flex-wrap:wrap;gap:4px;margin:5px 0;max-width:100%;font:12px system-ui,sans-serif} .mirusig-mobile-actions button{flex:1 1 auto} .mirusig-mobile-actions[hidden]{display:none!important} #mirusig-mobile-hidden ul{padding:0;list-style:none} #mirusig-mobile-hidden li{padding:8px 0;border-top:1px solid #ddd} #mirusig-mobile-hidden small{display:block;color:#555} #mirusig-mobile-toggle[aria-pressed=true]{background:#126b63;color:white}";
  const thumbnailCSS=" #mirusig-mobile-hidden .mirusig-mobile-hidden-row{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;align-items:start;padding:10px 0} #mirusig-mobile-hidden .mirusig-mobile-has-thumb{grid-template-columns:80px minmax(0,1fr)} #mirusig-mobile-hidden .mirusig-mobile-thumb{box-sizing:border-box;width:80px;height:80px;object-fit:contain;border-radius:5px;background:#f1f3f4;display:block} #mirusig-mobile-hidden .mirusig-mobile-hidden-desc{min-width:0;overflow-wrap:anywhere} #mirusig-mobile-hidden .mirusig-mobile-hidden-desc button{margin-top:4px}";
  function clean(v){
    const s={enabled:true,level:"standard",overrides:Object.create(null),blocked:Object.create(null)};
    if(!v||typeof v!=="object")return s;
    s.enabled=v.enabled!==false;s.level=Object.hasOwn(lev,v.level)?v.level:"standard";
    for(const [id,o] of Object.entries(v.overrides||{}))if(/^\d+$/.test(id)&&o&&["manual-show","manual-hide"].includes(o.kind))s.overrides[id]={kind:o.kind,shopKey:P.isShopKey(o.shopKey)?o.shopKey:null};
    for(const [k,name] of Object.entries(v.blocked||{}))if(P.isShopKey(k))s.blocked[k]=typeof name==="string"?name.slice(0,200):k;
    return s;
  }
  let state;
  try {state=clean(await GM.getValue(key,null));await GM.addStyle(css+thumbnailCSS);}
  catch(e){console.warn("MiruSig mobile: storage or style unavailable",e);return;}
  const occ=P.createOccupancy(60);
  let list=null,scheduled=false,queue=Promise.resolve(),observer=null,lastHidden=new Map();
  const node=(tag,txt)=>{const e=document.createElement(tag);if(txt!==undefined)e.textContent=txt;return e;};
  const button=(txt,fn)=>{const e=node("button",txt);e.type="button";e.addEventListener("click",ev=>{ev.preventDefault();ev.stopPropagation();fn();});return e;};
  const toolbar=node("section");toolbar.id="mirusig-mobile-toolbar";toolbar.setAttribute("aria-label","ミルシグ");
  const toggle=button("ミルシグ ON",()=>commit(s=>{s.enabled=!s.enabled;}));toggle.id="mirusig-mobile-toggle";
  const level=node("select");level.setAttribute("aria-label","非表示の強さ");
  for(const [v,t] of Object.entries({mild:"控えめ",standard:"標準",strong:"強め"})){const o=node("option",t);o.value=v;level.append(o);}
  level.addEventListener("change",()=>{const v=level.value;commit(s=>{s.level=v;});});
  const status=node("span");status.setAttribute("aria-live","polite");
  const details=node("details");details.id="mirusig-mobile-hidden";const summary=node("summary"),body=node("div");details.append(summary,body);
  const jump=button("非表示一覧",()=>{details.open=true;details.scrollIntoView({block:"start"});});
  toolbar.append(toggle,level,status,jump);
  details.addEventListener("toggle",renderHidden);
  function commit(change){
    queue=queue.then(async()=>{const next=clean(await GM.getValue(key,null));change(next);await GM.setValue(key,next);state=next;render();}).catch(()=>{status.textContent="設定の保存に失敗しました";});
  }
  function extract(el){
    const get=s=>(el.querySelector(s)?.textContent||"").trim();
    return {el,id:el.dataset.productId,title:get(".item-card__title-anchor--multiline").replace(/\s+/g," "),shop:get(".item-card__shop-name"),shopKey:P.shopKey(el.querySelector(".item-card__shop-name-anchor")?.getAttribute("href"),el.dataset.productBrand),price:get(".price"),category:get(".item-card__category-anchor")};
  }
  // Use the public thumbnail already carried by the BOOTH card, not a new item-page lookup.
  function thumbnailURL(x){
    const a=x.el.querySelector(".item-card__thumbnail-image");
    const img=x.el.querySelector(".item-card__thumbnail img");
    const raw=a?.getAttribute("data-original")||img?.currentSrc||img?.getAttribute("data-src")||img?.getAttribute("src");
    if(!raw)return null;
    try{
      const u=new URL(raw);
      if(u.protocol!=="https:"||u.hostname!=="booth.pximg.net"||u.port||u.username||u.password||!u.pathname.split("/").some((v,i,p)=>v==="i"&&p[i+1]===x.id))return null;
      return u.href;
    }catch(_){return null;}
  }
  function restore(x){commit(s=>{s.overrides[x.id]={kind:"manual-show",shopKey:x.shopKey};});}
  function hide(x){commit(s=>{s.overrides[x.id]={kind:"manual-hide",shopKey:x.shopKey};});}
  function block(x){if(!x.shopKey)return;commit(s=>{for(const [id,o] of Object.entries(s.overrides))if(o.shopKey===x.shopKey&&o.kind==="manual-show")delete s.overrides[id];s.blocked[x.shopKey]=x.shop||x.shopKey;});}
  const actionMap=new WeakMap();
  function actions(x){
    let a=actionMap.get(x.el);
    if(!a||!a.isConnected){a=node("div");a.className="mirusig-mobile-actions";const h=button("隠す",()=>hide(extract(x.el)));h.dataset.hide="";const b=button("店ごと隠す",()=>block(extract(x.el)));b.dataset.shopBlock="";a.append(h,b);x.el.append(a);actionMap.set(x.el,a);}
    a.hidden=!state.enabled;a.querySelector("[data-shop-block]").disabled=!x.shopKey;
  }
  function render(){
    if(!list?.isConnected||!P.isListUrl(location.href))return;
    const all=Array.from(list.querySelectorAll(sel),extract).filter(x=>/^\d+$/.test(x.id));
    const uniq=Array.from(new Map(all.map(x=>[x.id,x])).values());
    const [threshold,border]=lev[state.level];const rules=new Map(R.judgeAll(uniq,{rules:{r7:false}}).map(x=>[x.id,x]));
    occ.observe(P.generationKey(location.href),uniq,threshold);
    const hidden=new Map();let total=0;
    for(const x of all){
      actions(x);
      const r=J.resolveDisplay({enabled:state.enabled,mode:"heuristic",modelConfigured:false,override:state.overrides[x.id]?.kind||"none",shopBlocked:!!state.blocked[x.shopKey],burst:occ.isSuppressed(x.shopKey),rule:rules.get(x.id),borderlineBehavior:border});
      const h=r.verdict==="hidden";x.el.classList.toggle("mirusig-mobile-hidden",h);if(h){hidden.set(x.id,{x,r});total++;}
    }
    toggle.textContent="ミルシグ "+(state.enabled?"ON":"OFF");toggle.setAttribute("aria-pressed",String(state.enabled));level.value=state.level;status.textContent=total+" / "+all.length+"件非表示";summary.textContent="非表示の商品 "+hidden.size+"件";
    jump.disabled=!state.enabled;details.hidden=!state.enabled;
    lastHidden=hidden;renderHidden();
  }
  function renderHidden(){
    body.replaceChildren();
    if(!details.open||!state.enabled)return;
    const back=button("一覧へ戻る",()=>toolbar.scrollIntoView({block:"start"}));
    body.append(back);
    const ul=node("ul");
    for(const {x,r} of lastHidden.values()){
      const li=node("li");li.className="mirusig-mobile-hidden-row";
      const src=thumbnailURL(x);
      if(src){
        const img=node("img");img.className="mirusig-mobile-thumb";img.alt="";img.width=80;img.height=80;img.loading="lazy";img.setAttribute("fetchpriority","low");img.decoding="async";
        li.classList.add("mirusig-mobile-has-thumb");
        img.addEventListener("error",()=>{img.remove();li.classList.remove("mirusig-mobile-has-thumb");},{once:true});
        img.src=src;li.append(img);
      }
      const desc=node("div");desc.className="mirusig-mobile-hidden-desc";
      desc.append(node("div",x.title||"商品 "+x.id),node("small",x.shop+"："+r.reasons.join(" / ")));
      const b=button("戻す",()=>restore(x));b.dataset.restore=x.id;b.setAttribute("aria-label",(x.title||"商品 "+x.id)+"を戻す");desc.append(b);
      li.append(desc);ul.append(li);
    }
    body.append(ul);
    if(Object.keys(state.blocked).length){body.append(node("h3","非表示のショップ"));for(const [k,name] of Object.entries(state.blocked)){const row=node("div",name+" ");const b=button("解除",()=>commit(s=>{delete s.blocked[k];}));b.dataset.shopUnblock=k;row.append(b);body.append(row);}}
  }
  function schedule(){if(scheduled)return;scheduled=true;requestAnimationFrame(()=>{scheduled=false;attach();render();});}
  function attach(){
    if(list?.isConnected)return;
    observer?.disconnect();const first=document.querySelector(sel);list=first?.closest("div.market-items")||first?.closest("ul")||null;
    if(!list?.parentElement)return;
    list.before(toolbar);list.after(details);
    observer=new MutationObserver(ms=>{if(ms.some(m=>{const t=m.target.nodeType===1?m.target:m.target.parentElement;if(t?.closest(".mirusig-mobile-actions"))return false;if(m.type==="attributes"||m.type==="characterData")return !!t?.closest(sel);return [...m.addedNodes,...m.removedNodes].some(n=>n.nodeType===1&&(n.matches(sel)||n.querySelector(sel)))||!!t?.closest(".item-card__title-anchor--multiline,.item-card__shop-name,.price,.item-card__category-anchor");}))schedule();});
    observer.observe(list,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:["data-product-id","data-product-brand","href"]});
  }
  const rootObserver=new MutationObserver(()=>{if(!list?.isConnected)schedule();});
  rootObserver.observe(document.body,{childList:true,subtree:true});
  window.addEventListener("focus",()=>{queue=queue.then(async()=>{state=clean(await GM.getValue(key,null));render();}).catch(()=>{});});
  attach();render();
})().catch(e=>console.warn("MiruSig mobile:",e));
