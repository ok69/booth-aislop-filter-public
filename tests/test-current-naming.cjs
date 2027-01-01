const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const read=p=>fs.readFileSync(path.join(__dirname,"..",p),"utf8");
test("MiruSig current names are used by list UI and model messages",()=>{
  for(const file of ["extension/background.js","extension/content.js","extension/content.css","extension/popup.js"]){
    assert.doesNotMatch(read(file),/booth-slop|judgeLLM|rejudgeLLM|BOOTH AISLOPフィルター/,file);
  }
  assert.match(read("extension/background.js"),/SYSTEM_ONE_INSTRUCTIONS/);
  assert.match(read("extension/background.js"),/judgeModel/);
  assert.match(read("extension/content.js"),/rejudgeModel/);
});
test("user labels and chat prompt match current list and AI terminology",()=>{
  assert.doesNotMatch(read("extension/background.js"),/3Dモデル新着の一覧整理|LLM HTTP|label:"LLM"/);
  assert.doesNotMatch(read("extension/filter-profile-ui.js"),/LLMへの依頼文|使いたいLLM|コピーしてLLM/);
  assert.doesNotMatch(read("extension/content.js"),/return "LLM"/);
  assert.doesNotMatch(read("extension/popup.js"),/\? "LLM"/);
});
test("System One result uses readable Japanese status without changing verdicts",()=>{
  const {systemOneVerdicts}=require("../extension/background.js");
  const rows=systemOneVerdicts([{id:1},{id:2},{id:3}],{answers:{item_1:{choice:"hide",confidence:0.82},item_2:"borderline",item_3:"show"}},"Jev");
  assert.deepEqual(rows.map(r=>r.verdict),["hidden","borderline","show"]);
  assert.deepEqual(rows.map(r=>r.reason),["Jev: 非表示候補（確信度0.82）","Jev: 要確認","Jev: 表示"]);
});
test("alternative model modes describe what they do rather than legacy names",()=>{
  assert.doesNotMatch(read("extension/options.html"),/旧方式|Chatの確信度なし判定/);
  assert.doesNotMatch(read("extension/judgment.js"),/旧方式/);
});
