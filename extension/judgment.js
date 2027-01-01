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
    return ({heuristic:"ルールのみ",hybrid:"ルール優先＋補助モデル",llm:"ルール優先＋未確定はモデルへ",model:"モデル優先・全件",personal:"ルールのみ"})[mode] || "ルールのみ";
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
    return result("borderline","model",[(m.reason || "モデル判定") + "（自動で非表示にする条件に合わないため要確認）"]);
  }
  function resolveDisplay(x) {
    if(x.mode==="personal")x=Object.assign({},x,{mode:"heuristic",modelConfigured:false});
    var fixed = manualOrShop(x);
    if (fixed) return fixed;
    if (x.modelConfigured && eligibleByMode(x) && x.model) return modelDisplay(x);
    return ruleDisplay((!x.modelConfigured || x.modelFailed) && x.mode==="model" ? Object.assign({},x,{mode:"heuristic"}) : x);
  }
  function shouldRequestModel(x) {
    return !manualOrShop(x) && !!x.modelConfigured && eligibleByMode(x) && !x.model && !x.modelPending && !x.modelFailed;
  }
  root.BoothSlopJudgment={modeFor:modeFor,modeLabel:modeLabel,isPersonal:isPersonal,resolveDisplay:resolveDisplay,shouldRequestModel:shouldRequestModel};
  if (typeof module !== "undefined" && module.exports) module.exports=root.BoothSlopJudgment;
})(typeof globalThis !== "undefined" ? globalThis : this);