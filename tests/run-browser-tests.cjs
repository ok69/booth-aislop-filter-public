const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const root = path.resolve(__dirname, '..');
const browserCandidates = [process.env.CHROME_PATH,
  process.platform === 'win32' ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' : '/usr/bin/chromium',
  process.platform === 'win32' ? 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe' : '/usr/bin/google-chrome'].filter(Boolean);
const chrome = browserCandidates.find(p => fs.existsSync(p));
if (!chrome) { console.error('Chrome/Chromium not found; set CHROME_PATH to a test browser executable.'); process.exit(2); }
const output = fs.mkdtempSync(path.join(root, '.test-output-'));
const results = [];
const optionsFixture = require('./options-fixture.cjs');
const optionsPath = path.join(output,'options-input.html');
const preferencesPath=path.join(output,'preferences-input.html');
const popupPath=path.join(output,'popup-input.html');
fs.writeFileSync(popupPath,require('./popup-fixture.cjs')(fs.readFileSync(path.join(root,'extension','popup.html'),'utf8')));
fs.writeFileSync(preferencesPath,require('./preference-file-fixture.cjs')(fs.readFileSync(path.join(root,'extension','options.html'),'utf8')));
fs.writeFileSync(optionsPath,optionsFixture(fs.readFileSync(path.join(root,'extension','options.html'),'utf8')));
function decode(s) { return s.replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&amp;/g,'&'); }
for (const name of ['fixture', 'fixture-model', 'fixture-manual', 'fixture-judgment', 'fixture-cache-generation', 'fixture-layout', 'fixture-bottom', 'fixture-options', 'fixture-popup', 'fixture-preference-file', 'fixture-purchase-check', 'fixture-profile', 'fixture-native-menu']) {
  const profile = path.join(output, name + '-profile');
  const child = spawnSync(chrome, ['--headless', '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
    '--user-data-dir=' + profile, '--virtual-time-budget=6500', '--dump-dom', pathToFileURL(name === 'fixture-options' ? optionsPath : name === 'fixture-popup' ? popupPath : name === 'fixture-preference-file' ? preferencesPath : path.join(__dirname,name+'.html')).href],
    {encoding:'utf8', timeout:45000, maxBuffer:4*1024*1024, windowsHide:true});
  fs.writeFileSync(path.join(output,name+'.html'), child.stdout || '');
  if (child.error || child.status !== 0) { console.error(name, 'browser launch failed', child.error?.message || child.status); process.exit(2); }
  const m = /<pre id="test-result">([\s\S]*?)<\/pre>/.exec(child.stdout);
  if (!m) { console.error(name, 'missing test result'); process.exit(2); }
  const r = JSON.parse(decode(m[1])); results.push({fixture:name,...r});
  console.log(name + ': ' + r.passed + '/' + r.total);
  for (const t of r.tests) if (!t.pass) console.error('FAIL',t.n,t.actual);
}
fs.writeFileSync(path.join(output,'results.json'),JSON.stringify(results,null,2)+'\n');
console.log('Total: '+results.reduce((n,r)=>n+r.passed,0)+'/'+results.reduce((n,r)=>n+r.total,0));
console.log('Evidence: '+output);
process.exitCode=results.some(r=>r.passed!==r.total)?1:0;
