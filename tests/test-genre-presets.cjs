const T=require("node:test"),assert=require("node:assert/strict"),P=require("../extension/filter-profile.js");
T("fresh install offers 13 distinct useful genre presets from BOOTH categories",()=>{
 const s=P.cleanStore(null);assert.equal(s.active,"");assert.equal(s.profiles.length,13);assert.equal(new Set(s.profiles.map(x=>x.name)).size,13);
 const checks=[
  ["アバター本体","3Dキャラクター","Original Avatar","3D衣装","Jacket"],
  ["衣装だけ","3D衣装","Coat","3Dキャラクター","Avatar"],
  ["髪型・ヘア","3D装飾品","Short Hair","3D装飾品","Necklace"],
  ["髪型・ヘア","3D髪型","Silk Bob","3D装飾品","Necklace"],
  ["アクセサリー・装飾品","3D装飾品","Ring","3D衣装","Coat"],
  ["メイク・テクスチャ","3Dテクスチャ","Eye texture","3D小道具","Cup"],
  ["ポーズ・モーション","3Dモーション・アニメーション","Pose","3D衣装","Coat"],
  ["ギミック・エフェクト","3D小道具","光るギミック","3D小道具","普通の家具"],
  ["小道具・家具","3D小道具","Chair","3D衣装","Jacket"],
  ["ワールド・環境素材","3D環境・ワールド","Garden","3Dキャラクター","Avatar"],
  ["Unity・Blender制作ツール","3Dツール・システム","Blender アドオン","3Dツール・システム","生活ギミック"]
 ];
 for(const [name,cat,title,other,t2] of checks){const p=s.profiles.find(x=>x.name===name);assert.ok(p,name);assert.equal(P.evaluate(p,{category:cat,title}).hidden,false,name);assert.equal(P.evaluate(p,{category:other,title:t2}).hidden,true,name);assert.deepEqual(P.parse(P.exportJSON(p)),p);}
});
T("explicit add fills missing presets without changing custom profile, selection, or deleted items before action",()=>{
 const old=P.validate({schema:P.SCHEMA,name:"衣装・アバター探し",rules:{r1:false},r6Threshold:19});
 const start={active:old.name,profiles:[old]};
 assert.deepEqual(P.cleanStore(start),start);
 const added=P.addExamples(start);
 assert.equal(added.active,old.name);assert.deepEqual(added.profiles[0],old);assert.equal(added.profiles.length,13);
 assert.deepEqual(P.addExamples(added),added);
 const removed=P.remove(added,"髪型・ヘア");assert.equal(P.cleanStore(removed).profiles.length,12);
 const full={active:"",profiles:Array.from({length:19},(_,i)=>P.validate({schema:P.SCHEMA,name:"custom"+i}))};
 const limited=P.addExamples(full);assert.equal(limited.profiles.length,20);assert.deepEqual(limited.profiles.slice(0,19),full.profiles);assert.equal(limited.active,"");
});