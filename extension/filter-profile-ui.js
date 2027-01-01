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
  function mount(host,{read,mutate,base,reviewImport}){
    let state=P.cleanStore(null),busy=false;
    const select=node("select");select.setAttribute("aria-label","管理するプロファイル");select.dataset.profileAction="select";
    const label=node("label","現在のプロファイル");label.append(select);
    const help=node("p","JSONを貼り付けるか、ファイルを選んでください。"+(reviewImport?"同名の更新と省略項目は保存前に確認します。":"同じ名前は更新されます。")+"APIキー・投票・ショップ非表示設定は取り込みません。");
    const text=node("textarea");text.rows=6;text.maxLength=65536;text.spellcheck=false;text.setAttribute("autocapitalize","none");text.setAttribute("autocorrect","off");text.setAttribute("aria-label","プロファイルJSON");
    const field=node("label","プロファイルJSON");field.append(text);
    const file=node("input");file.type="file";file.accept=".json,application/json";const fileLabel=node("label","JSONファイルを選択");fileLabel.append(file);
    const status=node("div");status.setAttribute("role","status");
    const row=node("div");row.className="mirusig-profile-actions";
    function button(id,t,fn){const b=node("button",t);b.type="button";b.dataset.profileAction=id;b.addEventListener("click",fn);row.append(b);return b;}
    const save=button("save","取り込み・切替",async()=>{
      let doc;
      try{doc=P.parse(text.value);text.removeAttribute("aria-invalid");}
      catch(e){text.setAttribute("aria-invalid","true");status.textContent=e.message;text.focus();return;}
      const existing=s=>s.profiles.find(p=>p.name===doc.name);
      const before=existing(state);
      if(reviewImport && !reviewImport(JSON.parse(text.value),doc,before)){
        status.textContent="取り込みをキャンセルしました。保存内容は変わりません。";
        return;
      }
      await run(s=>{
        if(reviewImport && JSON.stringify(existing(s))!==JSON.stringify(before)){
          refresh(s);
          throw Error("保存内容が変わりました。確認してからもう一度取り込んでください。");
        }
        return P.upsert(s,doc);
      },"保存して切り替えました。");
    });
    const exp=button("export","JSONを書き出す",()=>{try{text.value=P.exportJSON(P.active(state)||base());text.removeAttribute("aria-invalid");status.textContent="JSONをコピーしてAIや別端末に渡せます。";}catch(e){status.textContent=e.message;}});
    button("download","JSONファイル保存",()=>{try{const json=P.exportJSON(P.active(state)||base());text.value=json;const url=URL.createObjectURL(new Blob([json],{type:"application/json"}));const a=node("a");a.href=url;a.download="mirusig-filter-profile.json";host.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);status.textContent="JSONファイルを書き出しました。";}catch(e){status.textContent=e.message||"コピーで保存してください。";}});
    const copy=button("copy","コピー",async()=>{try{await navigator.clipboard.writeText(text.value);status.textContent="コピーしました。";}catch(_){text.focus();text.select();status.textContent="選択した内容をコピーしてください。";}});
    const prompt=button("prompt","AIへの依頼文",()=>{try{const json=P.exportJSON(P.active(state)||base());text.value="私のBOOTHでの閲覧目的を質問しながら、次のミルシグ用JSONを編集してください。実行コード・正規表現は不要です。schemaは固定し、別のnameを付け、既存の項目は省略せず、rulesはr1〜r7のtrue/false。R1=同一ショップの連番シリーズ、R2=連番かつ大量点数、R3=キーワード詰め込み、R4=30点以上の大量パック、R5=同一ショップの連投テンプレート、R6=直近60商品で同じショップが閾値以上、R7=似たタイトル連投（試験）。r6Thresholdは2〜30、borderlineBehaviorはbadge（要確認を表示）かhide（非表示）。目的に合う商品まで消さないようにルールを選んでください。includeCategories/excludeCategoriesはBOOTHの実際のカテゴリ表記の完全一致、includeKeywords/excludeKeywordsは商品名・カテゴリのリテラル部分一致。同一配列はOR、include条件同士はAND、exclude優先。空配列は指定なし。各配列30項目、名前48文字以内、語80文字以内。JSONのみを返してください。\n"+json;status.textContent="この依頼文をコピーし、普段使っているAIに貼り付けてください。";}catch(e){status.textContent=e.message;}});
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
