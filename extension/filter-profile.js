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
