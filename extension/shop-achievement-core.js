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
