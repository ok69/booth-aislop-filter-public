const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const root=path.join(__dirname,".."), read=p=>fs.readFileSync(path.join(root,p),"utf8");
test("popup and settings expose bundled, offline manual links",()=>{
  for(const f of ["extension/popup.html","extension/options.html"]){
    assert.match(read(f),/<a[^>]+href="manual\.html"[^>]*>[^<]*使い方/,f);
  }
  assert(fs.existsSync(path.join(root,"extension/manual.html")),"manual must be bundled");
});
test("secondary help uses independent closed native details beneath features",()=>{
  const html=read("extension/options.html");
  for(const id of ["help-profiles","help-rules","help-shop-volume","help-display","help-blocklist","help-votes","help-ai-tuning","help-models","help-model-hide"]){
    assert.match(html,new RegExp('<details[^>]*id="'+id+'"[^>]*>\\s*<summary>[^<]+</summary>'),id);
    assert.doesNotMatch(html,new RegExp('<details[^>]*id="'+id+'"[^>]*(?:\\sopen[\\s=>]|\\sname=)'),id);
  }
});
test("manual includes install, filters, preference and optional AI with local evidence",()=>{
  const m=read("extension/manual.html");
  for(const id of ["install","basic","profile","votes","ai","purchase","trouble"])assert.match(m,new RegExp('id="'+id+'"'));
  assert.match(m,/chrome:\/\/extensions/);assert.match(m,/AIへの調整依頼文をコピー/);assert.match(m,/投票だけでは/);
  assert.doesNotMatch(m,/<script|<iframe/i);
  for(const match of m.matchAll(/<img[^>]+src="([^"]+)"/g)){
    assert(!/^(https?:|\/\/)/.test(match[1]));assert(fs.existsSync(path.join(root,"extension",match[1])),match[1]);
  }
});
