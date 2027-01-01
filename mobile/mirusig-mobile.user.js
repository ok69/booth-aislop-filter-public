// ==UserScript==
// @name ミルシグ for BOOTH (モバイル試用版)
// @namespace https://github.com/ok69/mirusig-booth-assist
// @version 0.1.5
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
    if (x.profileHidden) return result("hidden","profile",x.profileReasons || ["目的別フィルター"]);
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
// MiruSig data-only filter profiles. No DOM, network, credentials, executable rules or preference votes.
(function(root){
  "use strict";
  const SCHEMA="mirusig-filter-profile-v1",KEY="mirusigFilterProfiles",MAX=20;
  const RULES={r1:true,r2:true,r3:true,r4:true,r5:true,r6:true,r7:false};
  const LISTS=["includeCategories","excludeCategories","includeKeywords","excludeKeywords"];
  const FIELDS=new Set(["schema","name","rules","r6Threshold","borderlineBehavior",...LISTS]);
  const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
  const obj=v=>v!==null&&typeof v==="object"&&!Array.isArray(v);
  const fold=s=>String(s||"").normalize("NFKC").trim().replace(/\s+/g," ").toLowerCase();
  function str(v,len,label){if(typeof v!=="string"||!v.trim()||v.trim().length>len||/[\u0000-\u001f\u007f]/.test(v))throw Error(label+"を確認してください。");return v.trim();}
  function validate(v){
    if(!obj(v)||v.schema!==SCHEMA)throw Error("ミルシグのプロファイルJSONではありません。");
    if(Object.keys(v).some(k=>!FIELDS.has(k)))throw Error("未対応の設定項目があります。");
    const p={schema:SCHEMA,name:str(v.name,48,"名前"),rules:{...RULES},r6Threshold:8,borderlineBehavior:"hide"};
    if(own(v,"rules")){
      if(!obj(v.rules)||Object.keys(v.rules).some(k=>!own(RULES,k)||typeof v.rules[k]!=="boolean"))throw Error("ルールはR1〜R7のtrue/falseです。");
      for(const k of Object.keys(v.rules))p.rules[k]=v.rules[k];
    }
    if(own(v,"r6Threshold")){if(!Number.isInteger(v.r6Threshold)||v.r6Threshold<2||v.r6Threshold>30)throw Error("ショップ件数は2〜30です。");p.r6Threshold=v.r6Threshold;}
    if(own(v,"borderlineBehavior")){if(!["badge","hide"].includes(v.borderlineBehavior))throw Error("要確認の扱いはbadgeかhideです。");p.borderlineBehavior=v.borderlineBehavior;}
    for(const k of LISTS){
      if(!own(v,k)){p[k]=[];continue;}
      if(!Array.isArray(v[k])||v[k].length>30)throw Error(k+"は30項目以内の文字列配列です。");
      const found=new Set();p[k]=[];
      for(const raw of v[k]){const x=str(raw,80,k);const f=fold(x);if(!found.has(f)){found.add(f);p[k].push(x);}}
    }
    return p;
  }
  function parse(s){if(typeof s!=="string"||s.length>65536)throw Error("JSONは64KB相当以内です。");let data;try{data=JSON.parse(s);}catch(_){throw Error("JSONの形式を確認してください。");}return validate(data);}
  function exportJSON(p){return JSON.stringify(validate(p),null,2);}
  function examples(){return [
    validate({schema:SCHEMA,name:"衣装・アバター探し",includeCategories:["3D衣装","3Dキャラクター"]}),
    validate({schema:SCHEMA,name:"ワールド制作",rules:{r3:false,r4:false,r6:false},includeKeywords:["ワールド","world","環境","建物","家具","背景","ステージ"]}),
    validate({schema:SCHEMA,name:"ソフトウェア探し",includeCategories:["ソフトウェア","ツール・スクリプト"]}),
    validate({schema:SCHEMA,name:"アバター本体",includeCategories:["3Dキャラクター"]}),
    validate({schema:SCHEMA,name:"衣装だけ",includeCategories:["3D衣装"]}),
    validate({schema:SCHEMA,name:"髪型・ヘア",includeCategories:["3D髪型","3D装飾品","3D衣装","3Dキャラクター","3Dモデル（その他）"],includeKeywords:["ヘア","髪型","hair","前髪","ボブ","ポニーテール","ウィッグ","wig","ツインテール"]}),
    validate({schema:SCHEMA,name:"アクセサリー・装飾品",includeCategories:["3D装飾品"]}),
    validate({schema:SCHEMA,name:"メイク・テクスチャ",includeCategories:["3Dテクスチャ"]}),
    validate({schema:SCHEMA,name:"ポーズ・モーション",includeCategories:["3Dモーション・アニメーション"]}),
    validate({schema:SCHEMA,name:"ギミック・エフェクト",includeCategories:["3Dツール・システム","3D小道具","3D装飾品","3Dモーション・アニメーション"],includeKeywords:["ギミック","gimmick","エフェクト","effect","パーティクル","particle","udon"]}),
    validate({schema:SCHEMA,name:"小道具・家具",includeCategories:["3D小道具"]}),
    validate({schema:SCHEMA,name:"ワールド・環境素材",includeCategories:["3D環境・ワールド"]}),
    validate({schema:SCHEMA,name:"Unity・Blender制作ツール",includeCategories:["ソフトウェア","3Dツール・システム","ツール・スクリプト"],includeKeywords:["Unity","Blender","エディタ拡張","editor extension","アドオン","add-on","addon"]})
  ];}
  function cleanStore(v){
    if(v==null)return {active:"",profiles:examples()};
    const profiles=[],names=new Set();
    if(obj(v)&&Array.isArray(v.profiles))for(const p of v.profiles.slice(0,MAX)){try{const x=validate(p);if(!names.has(x.name)){profiles.push(x);names.add(x.name);}}catch(_){}}
    return {active:obj(v)&&names.has(v.active)?v.active:"",profiles};
  }
  // Explicit add: never overwrite custom profiles, change selection, or resurrect a removed preset automatically.
  function addExamples(store){
    const s=cleanStore(store),names=new Set(s.profiles.map(p=>p.name));
    for(const p of examples()){
      if(s.profiles.length>=MAX)break;
      if(!names.has(p.name)){s.profiles.push(p);names.add(p.name);}
    }
    return s;
  }
  const active=s=>s.profiles.find(p=>p.name===s.active)||null;
  function select(store,name){const s=cleanStore(store);if(name!==""&&!s.profiles.some(p=>p.name===name))throw Error("プロファイルが見つかりません。");s.active=name;return s;}
  function upsert(store,v){const s=cleanStore(store),p=validate(v),idx=s.profiles.findIndex(x=>x.name===p.name);if(idx<0&&s.profiles.length>=MAX)throw Error("保存できるプロファイルは20件までです。");if(idx<0)s.profiles.push(p);else s.profiles[idx]=p;s.active=p.name;return s;}
  function remove(store,name){const s=cleanStore(store);s.profiles=s.profiles.filter(p=>p.name!==name);if(s.active===name)s.active="";return s;}
  function withStrength(store,threshold,border){const s=cleanStore(store),p=active(s);if(!p)return s;return upsert(s,{...p,r6Threshold:threshold,borderlineBehavior:border});}
  function evaluate(p,it){
    const pass={hidden:false,reasons:[]};if(!p)return pass;
    const cat=fold(it.category),text=fold((it.title||"")+" "+(it.category||""));
    const matched=(list,fn)=>list.find(x=>fn(fold(x)));
    const catHit=matched(p.excludeCategories,x=>cat===x);
    if(catHit)return {hidden:true,reasons:["目的別：対象外カテゴリ「"+catHit+"」"]};
    const wordHit=matched(p.excludeKeywords,x=>text.includes(x));
    if(wordHit)return {hidden:true,reasons:["目的別：除外語「"+wordHit+"」"]};
    if(p.includeCategories.length&&cat&&!matched(p.includeCategories,x=>cat===x))return {hidden:true,reasons:["目的別：選択カテゴリ以外"]};
    if(p.includeKeywords.length&&text&&!matched(p.includeKeywords,x=>text.includes(x)))return {hidden:true,reasons:["目的別：検索語に一致しない"]};
    return pass;
  }
  const api={SCHEMA,KEY,MAX,validate,parse,exportJSON,cleanStore,addExamples,active,select,upsert,remove,withStrength,evaluate};
  root.BoothFilterProfile=api;if(typeof module!=="undefined"&&module.exports)module.exports=api;
})(typeof globalThis!=="undefined"?globalThis:this);
// Shared, local-only manager UI. No user-supplied markup, no automatic LLM calls.
(function(root){
  "use strict";
  const P=root.BoothFilterProfile;
  const node=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
  function fillSelect(el,state){
    const rows=[["","普段用（今の設定）"],...state.profiles.map(p=>[p.name,p.name])];
    const sig=JSON.stringify(rows);
    if(el.dataset.profileChoices!==sig){el.replaceChildren();for(const [v,t] of rows){const o=node("option",t);o.value=v;el.append(o);}el.dataset.profileChoices=sig;}
    el.value=state.active;
  }
  function mount(host,{read,mutate,base}){
    let state=P.cleanStore(null),busy=false;
    const select=node("select");select.setAttribute("aria-label","管理するプロファイル");select.dataset.profileAction="select";
    const label=node("label","現在のプロファイル");label.append(select);
    const help=node("p","JSONを貼り付けるか、ファイルを選んでください。同じ名前は更新されます。APIキー・投票・ショップ非表示設定は取り込みません。");
    const text=node("textarea");text.rows=6;text.maxLength=65536;text.spellcheck=false;text.setAttribute("autocapitalize","none");text.setAttribute("autocorrect","off");text.setAttribute("aria-label","プロファイルJSON");
    const field=node("label","プロファイルJSON");field.append(text);
    const file=node("input");file.type="file";file.accept=".json,application/json";const fileLabel=node("label","JSONファイルを選択");fileLabel.append(file);
    const status=node("div");status.setAttribute("role","status");
    const row=node("div");row.className="mirusig-profile-actions";
    function button(id,t,fn){const b=node("button",t);b.type="button";b.dataset.profileAction=id;b.addEventListener("click",fn);row.append(b);return b;}
    const save=button("save","取り込み・切替",async()=>{let doc;try{doc=P.parse(text.value);text.removeAttribute("aria-invalid");}catch(e){text.setAttribute("aria-invalid","true");status.textContent=e.message;text.focus();return;}await run(s=>P.upsert(s,doc),"保存して切り替えました。");});
    const exp=button("export","JSONを書き出す",()=>{try{text.value=P.exportJSON(P.active(state)||base());text.removeAttribute("aria-invalid");status.textContent="JSONをコピーしてLLMや別端末に渡せます。";}catch(e){status.textContent=e.message;}});
    button("download","JSONファイル保存",()=>{try{const json=P.exportJSON(P.active(state)||base());text.value=json;const url=URL.createObjectURL(new Blob([json],{type:"application/json"}));const a=node("a");a.href=url;a.download="mirusig-filter-profile.json";host.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);status.textContent="JSONファイルを書き出しました。";}catch(e){status.textContent=e.message||"コピーで保存してください。";}});
    const copy=button("copy","コピー",async()=>{try{await navigator.clipboard.writeText(text.value);status.textContent="コピーしました。";}catch(_){text.focus();text.select();status.textContent="選択した内容をコピーしてください。";}});
    const prompt=button("prompt","LLMへの依頼文",()=>{try{const json=P.exportJSON(P.active(state)||base());text.value="私のBOOTHでの閲覧目的を質問しながら、次のミルシグ用JSONを編集してください。実行コード・正規表現は不要です。schemaは固定し、nameを付け、rulesはr1〜r7のtrue/false。R1=同一ショップの連番シリーズ、R2=連番かつ大量点数、R3=キーワード詰め込み、R4=30点以上の大量パック、R5=同一ショップの連投テンプレート、R6=直近60商品で同じショップが閾値以上、R7=似たタイトル連投（試験）。r6Thresholdは2〜30、borderlineBehaviorはbadge（要確認を表示）かhide（非表示）。目的に合う商品まで消さないようにルールを選んでください。includeCategories/excludeCategoriesはBOOTHの実際のカテゴリ表記の完全一致、includeKeywords/excludeKeywordsは商品名・カテゴリのリテラル部分一致。同一配列はOR、include条件同士はAND、exclude優先。空配列は指定なし。各配列30項目、名前48文字以内、語80文字以内。JSONのみを返してください。\n"+json;status.textContent="この依頼文をコピーし、使いたいLLMに貼り付けてください。";}catch(e){status.textContent=e.message;}});
    const presets=button("add-presets","未登録のプリセットを追加",()=>run(s=>P.addExamples(s),"追加しました。既存の設定はそのままです（上限20件）。"));
    const del=button("delete","選択中を削除",()=>{const p=P.active(state);if(p)run(s=>P.remove(s,p.name),"削除しました。");});
    host.append(label,help,field,fileLabel,row,status);
    function refresh(next){state=P.cleanStore(next);fillSelect(select,state);del.disabled=busy||!P.active(state);presets.disabled=busy||P.addExamples(state).profiles.length===state.profiles.length;}
    async function run(change,message){if(busy)return;busy=true;save.disabled=true;select.disabled=true;del.disabled=true;presets.disabled=true;
      try{refresh(await mutate(change));status.textContent=message;}catch(e){status.textContent=e.message||"設定を保存できませんでした。";refresh(state);}
      finally{busy=false;save.disabled=false;select.disabled=false;del.disabled=!P.active(state);presets.disabled=P.addExamples(state).profiles.length===state.profiles.length;}
    }
    select.addEventListener("change",()=>{const n=select.value;run(s=>P.select(s,n),"切り替えました。");});
    text.addEventListener("input",()=>text.removeAttribute("aria-invalid"));
    file.addEventListener("change",async()=>{const f=file.files?.[0];if(!f)return;try{if(f.size>65536)throw Error("JSONファイルが大きすぎます。");text.value=await f.text();text.removeAttribute("aria-invalid");status.textContent="内容を確認して取り込んでください。";}catch(e){status.textContent=e.message;}});
    Promise.resolve().then(read).then(refresh).catch(()=>{status.textContent="設定を読み出せませんでした。";});
    return {refresh};
  }
  root.BoothFilterProfileUI={mount,fillSelect};
})(typeof globalThis!=="undefined"?globalThis:this);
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
  if(typeof module!=="undefined"&&module.exports)module.exports=root.MiruSigAchievement;
})(typeof globalThis!=="undefined"?globalThis:this);
// Public BOOTH 3D-model popularity sample; observed 2026-12-31 UTC. Not exhaustive. No votes.
globalThis.MiruSigAchievementSeed=Object.freeze({"yamirin.booth.pm":{"id":"7657840","count":56720,"observedAt":"2026-12-31T19:42:00.372853+00:00"},"mukumi.booth.pm":{"id":"5813187","count":55058,"observedAt":"2026-12-31T19:42:00.372853+00:00"},"ponderogen.booth.pm":{"id":"6106863","count":54825,"observedAt":"2026-12-31T19:42:00.372853+00:00"},"jingo1016.booth.pm":{"id":"5058077","count":53117,"observedAt":"2026-12-31T19:42:00.372853+00:00"},"lilxyzw.booth.pm":{"id":"3087170","count":52521,"observedAt":"2026-12-31T19:42:00.372853+00:00"},"yunisaki.booth.pm":{"id":"5479202","count":47701,"observedAt":"2026-12-31T19:42:00.372853+00:00"},"dolosart.booth.pm":{"id":"6538026","count":46850,"observedAt":"2026-12-31T19:42:00.372853+00:00"},"paryi.booth.pm":{"id":"5957830","count":44724,"observedAt":"2026-12-31T19:42:00.372853+00:00"},"nharuka.booth.pm":{"id":"4493526","count":44580,"observedAt":"2026-12-31T19:42:00.372853+00:00"},"logilabo.booth.pm":{"id":"2280136","count":40618,"observedAt":"2026-12-31T19:42:00.372853+00:00"},"wataame89.booth.pm":{"id":"4511536","count":40008,"observedAt":"2026-12-31T19:42:00.372853+00:00"},"suzuryg.booth.pm":{"id":"4915091","count":33021,"observedAt":"2026-12-31T19:42:00.372853+00:00"},"noem.booth.pm":{"id":"7065708","count":32997,"observedAt":"2026-12-31T19:42:00.372853+00:00"},"anatawa12.booth.pm":{"id":"4885109","count":32656,"observedAt":"2026-12-31T19:42:00.372853+00:00"},"lura.booth.pm":{"id":"1969082","count":32605,"observedAt":"2026-12-31T19:42:00.372853+00:00"},"chocolaterice.booth.pm":{"id":"5650156","count":32329,"observedAt":"2026-12-31T19:42:00.372853+00:00"},"komado.booth.pm":{"id":"6405390","count":31776,"observedAt":"2026-12-31T19:42:00.372853+00:00"},"septem47.booth.pm":{"id":"7328764","count":31719,"observedAt":"2026-12-31T19:42:00.372853+00:00"},"zerofactory.booth.pm":{"id":"5989814","count":31718,"observedAt":"2026-12-31T19:42:00.372853+00:00"},"minminmart.booth.pm":{"id":"2886739","count":31544,"observedAt":"2026-12-31T19:42:00.372853+00:00"},"mk22.booth.pm":{"id":"6571299","count":31429,"observedAt":"2026-12-31T19:42:00.372853+00:00"},"superneko.booth.pm":{"id":"5354575","count":30987,"observedAt":"2026-12-31T19:42:00.372853+00:00"},"mochis-factory.booth.pm":{"id":"4864776","count":30025,"observedAt":"2026-12-31T19:42:00.372853+00:00"},"ravii.booth.pm":{"id":"5068109","count":29942,"observedAt":"2026-12-31T19:42:00.372853+00:00"},"siromori.booth.pm":{"id":"4590436","count":29342,"observedAt":"2026-12-31T19:42:00.372853+00:00"},"saturnianshop.booth.pm":{"id":"4835743","count":29262,"observedAt":"2026-12-31T19:42:00.372853+00:00"},"brn.booth.pm":{"id":"6305948","count":28174,"observedAt":"2026-12-31T19:42:00.372853+00:00"},"hyuuganatu.booth.pm":{"id":"5260363","count":27778,"observedAt":"2026-12-31T19:42:00.372853+00:00"},"yorshkasencho.booth.pm":{"id":"4118550","count":27713,"observedAt":"2026-12-31T19:42:00.372853+00:00"},"tonomaoo.booth.pm":{"id":"3741802","count":27532,"observedAt":"2026-12-31T19:42:00.372853+00:00"},"rednightworksvrc.booth.pm":{"id":"6174567","count":26784,"observedAt":"2026-12-31T19:42:00.372853+00:00"},"lemoneru.booth.pm":{"id":"7074770","count":26018,"observedAt":"2026-12-31T19:42:00.372853+00:00"},"extension.booth.pm":{"id":"6714930","count":26014,"observedAt":"2026-12-31T19:42:00.372853+00:00"},"velvetsky.booth.pm":{"id":"6447797","count":25891,"observedAt":"2026-12-31T19:42:00.372853+00:00"},"simplepeal.booth.pm":{"id":"7599798","count":25720,"observedAt":"2026-12-31T19:42:00.372853+00:00"},"arkax.booth.pm":{"id":"8672657","count":25528,"observedAt":"2026-12-31T19:42:00.372853+00:00"},"metasukavr.booth.pm":{"id":"5203007","count":25361,"observedAt":"2026-12-31T19:42:00.372853+00:00"},"ryuku256.booth.pm":{"id":"5385176","count":25314,"observedAt":"2026-12-31T19:42:00.372853+00:00"},"tempasta.booth.pm":{"id":"6110958","count":24439,"observedAt":"2026-12-31T19:42:00.372853+00:00"},"maisondarc.booth.pm":{"id":"5572679","count":24135,"observedAt":"2026-12-31T19:42:00.372853+00:00"},"ene-0919.booth.pm":{"id":"3143286","count":24080,"observedAt":"2026-12-31T19:42:00.372853+00:00"},"knives.booth.pm":{"id":"6535704","count":24077,"observedAt":"2026-12-31T19:42:00.372853+00:00"},"emolab.booth.pm":{"id":"7699667","count":23962,"observedAt":"2026-12-31T19:42:00.372853+00:00"},"hamini.booth.pm":{"id":"7328789","count":23840,"observedAt":"2026-12-31T19:42:00.372853+00:00"},"kujishift.booth.pm":{"id":"4993931","count":23726,"observedAt":"2026-12-31T19:42:00.372853+00:00"},"keenooshop.booth.pm":{"id":"4825073","count":23548,"observedAt":"2026-12-31T19:42:00.372853+00:00"},"franada.booth.pm":{"id":"3290806","count":23384,"observedAt":"2026-12-31T19:42:00.372853+00:00"},"adpx.booth.pm":{"id":"8426340","count":23069,"observedAt":"2026-12-31T19:42:00.372853+00:00"}});
(async function () {
  "use strict";
  const P=BoothSlopShopPolicy, J=BoothSlopJudgment, R=BoothSlopRules, FP=BoothFilterProfile, UI=BoothFilterProfileUI,A=MiruSigAchievement,seed=MiruSigAchievementSeed;
  if(window.top!==window.self || !P.isListUrl(location.href))return;
  if(document.readyState==="loading")await new Promise(r=>document.addEventListener("DOMContentLoaded",r,{once:true}));
  if(document.getElementById("mirusig-mobile-toolbar"))return;
  const version="0.1.5";
  const key="mirusig-mobile-v1", sel="li.item-card[data-product-id]", lev={mild:[8,"badge"],standard:[8,"hide"],strong:[6,"hide"]};
  const css=".mirusig-mobile-hidden{display:none!important} #mirusig-mobile-toolbar,#mirusig-mobile-hidden{box-sizing:border-box;margin:8px 0;padding:10px;border:1px solid #aaa;border-radius:8px;background:#fff;color:#222;overflow-wrap:anywhere;font:14px/1.5 system-ui,sans-serif;max-width:100%} #mirusig-mobile-toolbar{display:flex;gap:8px;align-items:center;flex-wrap:wrap} #mirusig-mobile-toolbar button,#mirusig-mobile-toolbar select,#mirusig-mobile-hidden button,.mirusig-mobile-actions button{box-sizing:border-box;cursor:pointer;min-height:44px;min-width:44px;padding:5px 8px;border:1px solid #888;border-radius:6px;background:white;color:#222;font:inherit;max-width:100%} #mirusig-mobile-hidden summary{cursor:pointer;min-height:44px;display:flex;align-items:center} .mirusig-mobile-actions{display:flex;flex-wrap:wrap;gap:4px;margin:5px 0;max-width:100%;font:12px system-ui,sans-serif} .mirusig-mobile-actions button{flex:1 1 auto} .mirusig-mobile-actions[hidden]{display:none!important} #mirusig-mobile-hidden ul{padding:0;list-style:none} #mirusig-mobile-hidden li{padding:8px 0;border-top:1px solid #ddd} #mirusig-mobile-hidden small{display:block;color:#555} #mirusig-mobile-toggle{display:inline-flex;flex-direction:column;align-items:center;justify-content:center;line-height:1.3} #mirusig-mobile-version{font-size:12px;font-weight:650;line-height:1.2} #mirusig-mobile-toggle[aria-pressed=true]{background:#126b63;color:white}";
  const thumbnailCSS=" #mirusig-mobile-hidden .mirusig-mobile-hidden-row{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;align-items:start;padding:10px 0} #mirusig-mobile-hidden .mirusig-mobile-has-thumb{grid-template-columns:80px minmax(0,1fr)} #mirusig-mobile-hidden .mirusig-mobile-thumb{box-sizing:border-box;width:80px;height:80px;object-fit:contain;border-radius:5px;background:#f1f3f4;display:block} #mirusig-mobile-hidden .mirusig-mobile-hidden-desc{min-width:0;overflow-wrap:anywhere} #mirusig-mobile-hidden .mirusig-mobile-hidden-desc button{margin-top:4px}";
  const profileCSS=" #mirusig-mobile-profile{min-width:0;max-width:100%;font-size:16px} #mirusig-mobile-profile-manager{box-sizing:border-box;max-width:100%;padding:8px 10px;margin:8px 0;background:white;color:#222;border:1px solid #aaa;border-radius:8px;overflow-wrap:anywhere;font:14px/1.5 system-ui,sans-serif} #mirusig-mobile-profile-manager summary{min-height:44px;cursor:pointer;display:flex;align-items:center;justify-content:space-between} #mirusig-mobile-profile-manager summary::after{content:' ▾'} #mirusig-mobile-profile-manager[open] summary::after{content:' ▴'} #mirusig-mobile-profile-manager label{display:block;margin:8px 0} #mirusig-mobile-profile-manager textarea,#mirusig-mobile-profile-manager select,#mirusig-mobile-profile-manager input{box-sizing:border-box;display:block;max-width:100%;width:100%;min-height:48px;font-size:16px;border:1px solid #888;border-radius:6px} #mirusig-mobile-profile-manager textarea{min-height:110px;padding:8px} #mirusig-mobile-profile-manager button{min-height:48px;padding:6px 10px;border:1px solid #888;border-radius:6px;background:#fff;color:#222;font-size:16px} #mirusig-mobile-profile-manager .mirusig-profile-actions{display:flex;flex-wrap:wrap;gap:6px}";
  const achievementCSS=" .mirusig-achievement-badge{display:inline-block;padding:1px 5px;margin:2px 0 2px 4px;font-size:11px;line-height:1.5;white-space:nowrap;border:1px solid #a6c6b5;border-radius:4px;background:#f1f7f3;color:#275845} #mirusig-mobile-achievement{background:white;border:1px solid #aaa;border-radius:8px;padding:8px 10px;margin:8px 0;font:14px/1.5 system-ui,sans-serif;color:#222} #mirusig-mobile-achievement summary{min-height:44px;display:flex;align-items:center;cursor:pointer} #mirusig-mobile-achievement label{display:flex;align-items:center;gap:8px;min-height:44px} #mirusig-mobile-achievement input[type=number]{width:120px;max-width:100%;font-size:16px;min-height:44px;border:1px solid #aaa;border-radius:6px} #mirusig-mobile-achievement button{font-size:16px;min-height:44px;border:1px solid #aaa;border-radius:6px;background:white;padding:6px 12px}";
  function clean(v){
    const s={enabled:true,level:"standard",achievementEnabled:true,achievementThreshold:A.DEFAULT,overrides:Object.create(null),blocked:Object.create(null)};
    if(!v||typeof v!=="object")return s;
    s.enabled=v.enabled!==false;s.achievementEnabled=v.achievementEnabled!==false;s.achievementThreshold=A.threshold(v.achievementThreshold);s.level=Object.hasOwn(lev,v.level)?v.level:"standard";
    for(const [id,o] of Object.entries(v.overrides||{}))if(/^\d+$/.test(id)&&o&&["manual-show","manual-hide"].includes(o.kind))s.overrides[id]={kind:o.kind,shopKey:P.isShopKey(o.shopKey)?o.shopKey:null};
    for(const [k,name] of Object.entries(v.blocked||{}))if(P.isShopKey(k))s.blocked[k]=typeof name==="string"?name.slice(0,200):k;
    return s;
  }
  const achievementKey="mirusig-mobile-achievement-v1";
  function cleanEvidence(v){const docs=Object.create(null);if(v&&typeof v==="object")for(const [k,r] of Object.entries(v))if(P.isShopKey(k)&&A.stronger(null,r))docs[k]=r;return docs;}
  let state,profileState,evidence;
  try {state=clean(await GM.getValue(key,null));profileState=FP.cleanStore(await GM.getValue(FP.KEY,null));evidence=cleanEvidence(await GM.getValue(achievementKey,null));await GM.addStyle(css+thumbnailCSS+profileCSS+achievementCSS);}
  catch(e){console.warn("MiruSig mobile: storage or style unavailable",e);return;}
  const occ=P.createOccupancy(60);
  let list=null,scheduled=false,queue=Promise.resolve(),observer=null,lastHidden=new Map();
  const node=(tag,txt)=>{const e=document.createElement(tag);if(txt!==undefined)e.textContent=txt;return e;};
  const button=(txt,fn)=>{const e=node("button",txt);e.type="button";e.addEventListener("click",ev=>{ev.preventDefault();ev.stopPropagation();fn();});return e;};
  const toolbar=node("section");toolbar.id="mirusig-mobile-toolbar";toolbar.setAttribute("aria-label","ミルシグ");
  const toggle=button("ミルシグ ON",()=>commit(s=>{s.enabled=!s.enabled;}));toggle.id="mirusig-mobile-toggle";const toggleLabel=node("span","ミルシグ ON"),versionLabel=node("small","v"+version);versionLabel.id="mirusig-mobile-version";toggle.replaceChildren(toggleLabel,versionLabel);
  const level=node("select");level.setAttribute("aria-label","非表示の強さ");
  for(const [v,t] of Object.entries({mild:"控えめ",standard:"標準",strong:"強め"})){const o=node("option",t);o.value=v;level.append(o);}
  const customLevel=node("option","カスタム");customLevel.value="custom";customLevel.disabled=true;level.append(customLevel);
  level.addEventListener("change",()=>{const v=level.value;if(!lev[v])return;if(FP.active(profileState))commitProfile(s=>FP.withStrength(s,...lev[v]));else commit(s=>{s.level=v;});});
  const purpose=node("select");purpose.id="mirusig-mobile-profile";purpose.setAttribute("aria-label","フィルタープロファイル");purpose.addEventListener("change",()=>{const n=purpose.value;commitProfile(s=>FP.select(s,n));});
  const manager=node("details");manager.id="mirusig-mobile-profile-manager";manager.append(node("summary","プロファイル管理"),node("div"));
  const managerUI=UI.mount(manager.lastChild,{read:async()=>profileState,mutate:commitProfile,base:()=>FP.validate({schema:FP.SCHEMA,name:"自分用",r6Threshold:lev[state.level][0],borderlineBehavior:lev[state.level][1]})});
  const achievement=node("details");achievement.id="mirusig-mobile-achievement";achievement.append(node("summary","実績表示の設定"));
  const enabledField=node("input");enabledField.type="checkbox";enabledField.id="mirusig-achievement-enabled";enabledField.checked=state.achievementEnabled;
  const enabledLabel=node("label","実績ありの目印を表示");enabledLabel.prepend(enabledField);
  const countField=node("input");countField.type="number";countField.id="mirusig-achievement-threshold";countField.min="1";countField.max=String(A.MAX);countField.step="1";countField.value=state.achievementThreshold;
  const countLabel=node("label","1商品のスキ！数");countLabel.append(countField);
  const badgeStatus=node("p");badgeStatus.setAttribute("role","status");
  const badgeSave=button("保存",()=>{const n=Number(countField.value);if(A.threshold(n)!==n){badgeStatus.textContent="1以上の整数を入力してください。";return;}commit(s=>{s.achievementEnabled=enabledField.checked;s.achievementThreshold=n;}).then(()=>{badgeStatus.textContent="保存しました。";}).catch(()=>{badgeStatus.textContent="保存できませんでした。";});});
  achievement.append(enabledLabel,countLabel,badgeSave,node("p","既定5,000以上。確認済み商品のスキ！数を参考にした目印です。品質・販売数ではなく、非表示判定には使いません。"),badgeStatus);
  const status=node("span");status.setAttribute("aria-live","polite");
  const details=node("details");details.id="mirusig-mobile-hidden";const summary=node("summary"),body=node("div");details.append(summary,body);
  const jump=button("非表示一覧",()=>{details.open=true;details.scrollIntoView({block:"start"});});
  toolbar.append(toggle,level,status,jump,purpose);
  details.addEventListener("toggle",renderHidden);
  function commit(change){
    const task=queue.then(async()=>{const next=clean(await GM.getValue(key,null));change(next);await GM.setValue(key,next);state=next;render();return state;});
    queue=task.catch(()=>{status.textContent="設定の保存に失敗しました";});return task;
  }
  function commitProfile(change){
    const task=queue.then(async()=>{const next=change(FP.cleanStore(await GM.getValue(FP.KEY,null)));await GM.setValue(FP.KEY,next);profileState=next;render();return profileState;});
    queue=task.catch(()=>{status.textContent="プロファイルの保存に失敗しました";});return task;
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
  let evidenceSaveQueued=false,evidenceDirty=false;
  function storeEvidence(){
    evidenceDirty=true;if(evidenceSaveQueued)return;
    evidenceSaveQueued=true;evidenceDirty=false;
    const task=queue.then(async()=>{const merged=cleanEvidence(await GM.getValue(achievementKey,null));for(const [k,r] of Object.entries(evidence))merged[k]=A.stronger(merged[k],r);await GM.setValue(achievementKey,merged);for(const [k,r] of Object.entries(merged))evidence[k]=A.stronger(evidence[k],r);});
    queue=task.catch(()=>{}).finally(()=>{evidenceSaveQueued=false;if(evidenceDirty)storeEvidence();});
  }
  function collectBadgeEvidence(all){
    if(!state.enabled||!state.achievementEnabled)return;
    let changed=false;
    for(const x of all){
      const b=x.el.querySelector(".l-item-card-favorite button");
      if(!x.shopKey||!b||!b.getClientRects().length||getComputedStyle(b).visibility==="hidden")continue;
      const count=A.parseCount(b.textContent),old=A.stronger(evidence[x.shopKey],seed[x.shopKey]);
      if(count!==null&&count>0&&(!old||count>old.count)){
        evidence[x.shopKey]={id:x.id,count,observedAt:new Date().toISOString()};changed=true;
      }
    }
    if(changed)storeEvidence();
  }
  function paintBadge(x){
    let b=x.el.querySelector(".mirusig-achievement-badge");
    const r=A.stronger(evidence[x.shopKey],seed[x.shopKey]);
    if(!state.enabled||!state.achievementEnabled||!A.qualifies(r,state.achievementThreshold)){b?.remove();return;}
    if(!b){const anchor=x.el.querySelector(".item-card__shop-name");if(!anchor)return;b=node("span","実績あり");b.className="mirusig-achievement-badge";anchor.insertAdjacentElement("afterend",b);}
    b.title="確認済み商品：スキ！ "+r.count.toLocaleString("ja-JP")+" 件（"+r.observedAt.slice(0,10)+" 観測）";b.setAttribute("aria-label",b.title);
  }
  function render(){
    if(!list?.isConnected||!P.isListUrl(location.href))return;
    const all=Array.from(list.querySelectorAll(sel),extract).filter(x=>/^\d+$/.test(x.id));
    const uniq=Array.from(new Map(all.map(x=>[x.id,x])).values());
    collectBadgeEvidence(all);
    const profile=FP.active(profileState);
    const [threshold,border]=profile?[profile.r6Threshold,profile.borderlineBehavior]:lev[state.level];const rules=new Map(R.judgeAll(uniq,{rules:profile?profile.rules:{r7:false}}).map(x=>[x.id,x]));
    occ.observe(P.generationKey(location.href)+"|"+(profile?profile.name:""),uniq,threshold);
    const hidden=new Map();let total=0;
    for(const x of all){
      actions(x);paintBadge(x);
      const purposeResult=FP.evaluate(profile,x);
      const r=J.resolveDisplay({enabled:state.enabled,mode:"heuristic",modelConfigured:false,override:state.overrides[x.id]?.kind||"none",shopBlocked:!!state.blocked[x.shopKey],profileHidden:purposeResult.hidden,profileReasons:purposeResult.reasons,burst:(!profile||profile.rules.r6)&&occ.isSuppressed(x.shopKey),rule:rules.get(x.id),borderlineBehavior:border});
      const h=r.verdict==="hidden";x.el.classList.toggle("mirusig-mobile-hidden",h);if(h){hidden.set(x.id,{x,r});total++;}
    }
    toggleLabel.textContent="ミルシグ "+(state.enabled?"ON":"OFF");toggle.setAttribute("aria-pressed",String(state.enabled));level.value=profile?(Object.keys(lev).find(k=>lev[k][0]===threshold&&lev[k][1]===border)||"custom"):state.level;UI.fillSelect(purpose,profileState);managerUI.refresh(profileState);status.textContent=total+" / "+all.length+"件非表示";summary.textContent="非表示の商品 "+hidden.size+"件";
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
    list.before(toolbar,manager,achievement);list.after(details);
    observer=new MutationObserver(ms=>{if(ms.some(m=>{const t=m.target.nodeType===1?m.target:m.target.parentElement;if(t?.closest(".mirusig-mobile-actions"))return false;if(m.type==="attributes"||m.type==="characterData")return !!t?.closest(sel);return [...m.addedNodes,...m.removedNodes].some(n=>n.nodeType===1&&(n.matches(sel)||n.querySelector(sel)))||!!t?.closest(".item-card__title-anchor--multiline,.item-card__shop-name,.price,.item-card__category-anchor,.l-item-card-favorite");}))schedule();});
    observer.observe(list,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:["data-product-id","data-product-brand","href"]});
  }
  const rootObserver=new MutationObserver(()=>{if(!list?.isConnected)schedule();});
  rootObserver.observe(document.body,{childList:true,subtree:true});
  window.addEventListener("focus",()=>{queue=queue.then(async()=>{state=clean(await GM.getValue(key,null));profileState=FP.cleanStore(await GM.getValue(FP.KEY,null));evidence=cleanEvidence(await GM.getValue(achievementKey,null));enabledField.checked=state.achievementEnabled;countField.value=state.achievementThreshold;render();}).catch(()=>{});});
  attach();render();
})().catch(e=>console.warn("MiruSig mobile:",e));
