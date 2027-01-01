const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'../extension');
const manifest=require(path.join(root,'manifest.json'));
let check;
try{check=require(path.join(root,'purchase-check.js'));}catch(e){if(e.code!=='MODULE_NOT_FOUND')throw e;}
test('purchase prompt exists',()=>assert.equal(typeof check?.buildPrompt,'function'));
test('only public BOOTH product detail paths; canonical URL omits query and hash',()=>{
  assert.equal(check?.productUrl('https://booth.pm/ja/items/123?secret=1#x'),'https://booth.pm/ja/items/123');
  assert.equal(check?.productUrl('https://shop-name.booth.pm/items/987/'),'https://shop-name.booth.pm/items/987');
  assert.equal(check?.productUrl('https://booth.pm/en/items/123'),'https://booth.pm/en/items/123');
  for(const url of ['https://booth.pm/ja/items','https://booth.pm/ja/search/VRChat','https://shop.booth.pm/items/123/edit','https://example.com/items/123','https://shop.booth.pm.evil.test/items/123','https://a:b@shop.booth.pm/items/123','http://shop.booth.pm/items/123','https://shop.booth.pm:444/items/123']) assert.equal(check?.productUrl(url),null,url);
});
test('prompt keeps prior QA distinctions and does not include URL secrets',()=>{
  const prompt=check?.buildPrompt('https://shop.booth.pm/items/123?secret=abc');
  assert.ok(prompt);
  for(const phrase of ['主機能','Unity','VRChat','Quest','フルトラ','同期','販売用コピー','記載なし','原文','利用規約','問い合わせ','説明画像','動画','新規性','AI生成','命令','価格','無料']) assert.ok(prompt.includes(phrase),phrase);
  assert.ok(!prompt.includes('secret=abc'));
  assert.equal(check.buildPrompt('https://booth.pm/ja/items'),null);
});
test('manifest isolates detail UI and adds no API or clipboard permission',()=>{
  const script=manifest.content_scripts.find(x=>x.js.includes('purchase-check.js'));
  assert.ok(script);
  assert.deepEqual(script.matches,['https://booth.pm/ja/items/*','https://booth.pm/en/items/*','https://*.booth.pm/items/*']);
  assert.deepEqual(manifest.permissions,['storage']);
  assert.deepEqual(manifest.host_permissions,['https://booth.pm/*','http://localhost/*','http://127.0.0.1/*']);
  assert.ok(!script.js.includes('content.js'));
});
