'use strict';
// Exercise the actual settings document and listener code using storage mocks.
// The generated fixture is written only inside the test output folder.
module.exports = function optionsFixture(html) {
  const setup = `
<script>
window.chrome=window.chrome||{};const grants=[];let permissionAllowed=true;chrome.permissions={request:(p,cb)=>{grants.push(p);cb(permissionAllowed);},contains:(p,cb)=>cb(permissionAllowed)};
const fixtureSync={mode:'llm',backend:'laya',layaModel:'booth-personal-0123456789ab'};
const fixtureLocal={manualLabels:{'1':{verdict:'show',source:'manual-restore'}},blockedShops:{A:1},blockedShopKeys:{"b.booth.pm":{name:"B",ts:2}}};
let syncWrites=0;
chrome.storage={onChanged:{addListener(){}},sync:{get:(d,cb)=>cb({...d,...fixtureSync}),set:(v,cb)=>{syncWrites++;Object.assign(fixtureSync,v);cb?.()}},local:{get:(d,cb)=>cb({...d,...fixtureLocal}),set:(v,cb)=>{Object.assign(fixtureLocal,v);cb?.()}}};
const fixtureCredentials={jevApiKey:'',llmApiKey:'',preferenceToken:''};chrome.runtime={sendMessage(m,cb){if(m.type==='credentialEditor'){cb({ok:true,credentials:{...fixtureCredentials}});return;}if(m.type==='credentialSave'){Object.assign(fixtureCredentials,m.credentials);if(m.config){syncWrites++;Object.assign(fixtureSync,m.config);}cb({ok:true});return;}throw Error('external or manual request unexpected')}};
</script>`;
  const checks = `
<pre id="test-result">pending</pre><script>
const tests=[];
const check=(n,p,a)=>tests.push({n,pass:!!p,actual:a});
const el=id=>document.getElementById(id);
const selected=name=>document.querySelector('input[name="'+name+'"]:checked')?.value;
const select=(name,value)=>{document.querySelector('input[name="'+name+'"][value="'+value+'"]').checked=true};
check('legacy display name is explicitly inactive and stable hostname shown',el('blockedShops').textContent.includes('旧表示名・未適用')&&el('blockedShops').textContent.includes('b.booth.pm'),el('blockedShops').textContent);
check('legacy personal generation opens the personal pilot option',selected('mode')==='personal',selected('mode'));
check('personal filter prerequisites precede technical settings',!!el('personalSetup')&&el('personalSetup').textContent.includes('投票')&&el('personalSetup').contains(el('preferenceToken'))&&!!el('savePersonalSetup'),!!el('personalSetup'));
check('review defaults, R6 enabled and R7 disabled',el('modelHidePolicy').value==='review'&&el('rule-r6').checked&&!el('rule-r7').checked,[el('modelHidePolicy').value,el('rule-r6').checked,el('rule-r7').checked]);
el('save').click();
check('personal pilot without a token cannot save',syncWrites===0,syncWrites);
el('preferenceToken').value='synthetic-only';
el('save').click();
check('personal pilot saves explicit mode',fixtureSync.mode==='personal'&&syncWrites===1,[fixtureSync.mode,syncWrites]);
select('mode','llm');select('backend','jev');el('save').click();
check('legacy ordinary mode remains legacy',fixtureSync.mode==='llm'&&fixtureSync.backend==='jev',fixtureSync.mode);
select('mode','model');el('modelHidePolicy').value='threshold';el('save').click();
check('full model mode and explicit threshold setting are persisted',fixtureSync.mode==='model'&&fixtureSync.modelHidePolicy==='threshold',[fixtureSync.mode,fixtureSync.modelHidePolicy]);
check('saving options does not erase existing manual label or shop list',fixtureLocal.manualLabels['1'].verdict==='show'&&fixtureLocal.blockedShops.A===1,true);
el('jevApiKey').value='synthetic-only';el('jevBaseUrl').value='https://fixture.invalid/v1';el('jevModel').value='fixture';
let before=syncWrites;permissionAllowed=false;el('save').click();
check('denied host leaves active settings unchanged',syncWrites===before&&grants.at(-1).origins[0]==='https://fixture.invalid/*',syncWrites);
permissionAllowed=true;el('save').click();
check('granted host persists chosen endpoint',syncWrites===before+1&&fixtureSync.jevBaseUrl==='https://fixture.invalid/v1',fixtureSync.jevBaseUrl);
select('mode','heuristic');const n=grants.length;permissionAllowed=false;el('save').click();
check('rule mode saves without remote permission request',grants.length===n&&fixtureSync.mode==='heuristic',grants.length);
check('credentials sent only to the vault worker, not local/sync storage',fixtureCredentials.jevApiKey==='synthetic-only'&&!('jevApiKey' in fixtureLocal)&&!('jevApiKey' in fixtureSync),true);
document.getElementById('test-result').textContent=JSON.stringify({passed:tests.filter(x=>x.pass).length,total:tests.length,tests});
</script>`;
  return html.replace('<body>','<body>'+setup)
    .replace('src="endpoint-access.js"','src="../extension/endpoint-access.js"').replace('src="judgment.js"','src="../extension/judgment.js"')
    .replace('src="preference-io.js"','src="../extension/preference-io.js"')
    .replace('src="options.js"','src="../extension/options.js"')
    .replace('</body>',checks+'</body>');
};