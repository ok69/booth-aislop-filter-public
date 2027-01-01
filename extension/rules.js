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
            "R1 連番シリーズ：タイトルが番号以外は同じ（" + shopCounts[shop] + "件表示中）"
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
        "R6 連投（大量）：同一ショップがこのページに" + n + "件（" + t + "件以上で非表示）"
      );
      return { id: v.id, verdict: "hidden", reasons: reasons };
    });
  }

  root.BoothSlopRules = { judgeAll: judgeAll, applyR6: applyR6 };
  if (typeof module !== "undefined" && module.exports) {
    module.exports = root.BoothSlopRules;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
