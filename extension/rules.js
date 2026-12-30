// Shared heuristic rules R1-R5 for AISLOP detection.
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
    var shopCounts = {};
    var digitlessCounts = {};
    var pairCounts = {};

    items.forEach(function (it) {
      shopCounts[it.shop] = (shopCounts[it.shop] || 0) + 1;
      var d = digitless(it.title);
      digitlessCounts[it.shop] = digitlessCounts[it.shop] || {};
      digitlessCounts[it.shop][d] = (digitlessCounts[it.shop][d] || 0) + 1;
      var pp = pairParts(it.title);
      if (pp) {
        var pk = pairKey(pp);
        pairCounts[it.shop] = pairCounts[it.shop] || {};
        pairCounts[it.shop][pk] = (pairCounts[it.shop][pk] || 0) + 1;
      }
    });

    return items.map(function (it) {
      var strong = [];
      var borderline = [];

      if (enabled.r1 && (shopCounts[it.shop] || 0) >= 4) {
        var d = digitless(it.title);
        if ((digitlessCounts[it.shop][d] || 0) >= 3) {
          strong.push(
            "R1 連番シリーズ：タイトルが番号以外同一（" + shopCounts[it.shop] + "件同時投稿）"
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
      if (enabled.r5 && (shopCounts[it.shop] || 0) >= 4) {
        var pp2 = pairParts(it.title);
        if (pp2 && ((pairCounts[it.shop] || {})[pairKey(pp2)] || 0) >= 3) {
          borderline.push(
            "R5 連投テンプレート（" + shopCounts[it.shop] + "件・同一書式" +
            pp2[0] + "＋" + pp2[1] + "）"
          );
        }
      }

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
    var shopCounts = {};
    items.forEach(function (it) {
      shopCounts[it.shop] = (shopCounts[it.shop] || 0) + 1;
    });
    return verdicts.map(function (v, i) {
      var n = shopCounts[items[i].shop] || 0;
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
