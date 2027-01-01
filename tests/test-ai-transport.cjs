"use strict";
const test=require("node:test"), A=require("node:assert/strict"), vm=require("node:vm");
const http=require("node:http"), fs=require("node:fs"), path=require("node:path");
const {webcrypto}=require("node:crypto"), vault=require("../extension/credential-vault.js");
const source=["endpoint-access","background"].map(n=>fs.readFileSync(path.join(__dirname,"../extension/"+n+".js"),"utf8")).join("\n");
const item=i=>({id:String(i),title:"fixture",price:"1",category:"3D",shop:"S"});

async function endpoint(t){
  const calls=[], replies=[];
  const server=http.createServer(async(req,res)=>{
    let raw="";
    for await (const chunk of req)raw+=chunk;
    calls.push({url:req.url,auth:req.headers.authorization,body:raw&&JSON.parse(raw)});
    const reply=replies.shift();
    if(reply==="hang")return;
    res.writeHead(typeof reply==="number"?reply:200,{"content-type":"application/json"});
    res.end(JSON.stringify(reply||{}));
  });
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  t.after(()=>{server.close();server.closeAllConnections();});
  return {calls,replies,origin:"http://127.0.0.1:"+server.address().port};
}

function worker(origin,local={},timeout=3000){
  let listener,key,interrupted=false;
  const sync={mode:"model",backend:"jev",jevBaseUrl:origin+"/v1"};
  const runtime={getURL:p=>"chrome-extension://fixture/"+p,onMessage:{addListener:l=>listener=l}};
  const chrome={runtime,storage:{
    local:{
      get:(d,cb)=>cb({...d,...structuredClone(local)}),
      set:(d,cb)=>{Object.assign(local,structuredClone(d));cb();},
      remove:(keys,cb)=>{keys.forEach(k=>delete local[k]);cb();}
    },
    sync:{
      get:(d,cb)=>cb({...d,...sync}),
      set:(d,cb)=>{
        if(interrupted)runtime.lastError={message:"interrupted"};
        else Object.assign(sync,d);
        cb();delete runtime.lastError;
      }
    }
  }};
  const keyStore={get:async()=>key,create:async()=>key=await webcrypto.subtle.generateKey({name:"AES-GCM",length:256},false,["encrypt","decrypt"])};
  const store=()=>vault.create(chrome,webcrypto,keyStore);
  const send=msg=>new Promise(resolve=>listener(msg,{url:runtime.getURL("options.html")},resolve));
  function restart(){
    vm.runInNewContext(source,{chrome,URL,AbortController,TextEncoder,crypto:webcrypto,
      console:{warn(){}},BoothVault:{create:store},clearTimeout,
      setTimeout:(f,n)=>setTimeout(f,n>=60000?timeout:5),
      fetch:(url,opts)=>{
        A.equal(new URL(url).hostname,"127.0.0.1");
        return fetch(url,opts);
      }});
  }
  restart();
  return {sync,local,send,restart,interrupt:v=>interrupted=v,
    judge:(n=1)=>send({type:"judgeModel",items:Array.from({length:n},(_,i)=>item(i+1))}),
    save:(base,secret)=>send({type:"credentialSave",credentials:{jevOrigin:base,jevApiKey:secret},config:{jevBaseUrl:base+"/v1"}})};
}

test("loopback: legacy migration, restart, sync, interrupted save and explicit re-entry",async t=>{
  const a=await endpoint(t), b=await endpoint(t);
  const h=worker(a.origin,{jevApiKey:"legacy-synthetic"});
  A.match((await h.judge()).error,/再入力/);
  A(!h.local.jevApiKey && h.local.credentialVault);
  A.equal(a.calls.length,0);
  A((await h.save(a.origin,"synthetic-A")).ok);
  h.restart();
  a.replies.push({answers:{item_1:"show"}});
  A.equal((await h.judge()).verdicts.length,1);
  A.equal(a.calls.length,1);A.equal(a.calls[0].auth,"Bearer synthetic-A");
  A.equal(a.calls[0].url,"/v1/systemone");
  h.sync.jevBaseUrl=b.origin+"/v1";
  A.match((await h.judge()).error,/再入力/);
  for(const type of ["testSystemOne","testChat"]){
    A.equal((await h.send({type,baseUrl:b.origin+"/v1",keyOrigin:a.origin,apiKey:"synthetic-A"})).ok,false);
  }
  h.interrupt(true);A.equal((await h.save(b.origin,"synthetic-B")).ok,false);
  h.restart();A((await h.judge()).error);A.equal(b.calls.length,0);
  h.interrupt(false);A((await h.save(b.origin,"synthetic-B")).ok);
  b.replies.push({answers:{item_1:"hide"}});
  A.equal((await h.judge()).verdicts.length,1);A.equal(b.calls.length,1);
  A.equal(b.calls[0].auth,"Bearer synthetic-B");A.equal(b.calls[0].url,"/v1/systemone");
  A(!JSON.stringify([h.sync,h.local]).includes("synthetic-"));
});

for(const status of [401,403,429,500,"hang"]){
  test("loopback: "+status+" does not create a verdict",async t=>{
    const a=await endpoint(t), h=worker(a.origin,{},status==="hang"?200:3000);
    await h.save(a.origin,"synthetic-A");
    const count=status===500||status==="hang"?4:1;
    a.replies.push(...Array(count).fill(status));
    const r=await h.judge();
    A.equal(a.calls.length,count);A(a.calls.every(c=>c.url==="/v1/systemone"));
    A.equal(r.verdicts.length,0);A.equal(r.errors.length,1);
    A.equal(Object.keys(h.local.verdictCache||{}).length,0);
  });
}

test("loopback: 61 items, partial answer, failed middle batch, final success",async t=>{
  const a=await endpoint(t),h=worker(a.origin);
  await h.save(a.origin,"synthetic-A");
  a.replies.push({answers:{item_1:"show",item_2:"bad"}},429,{answers:{item_1:"hide"}});
  const r=await h.judge(61);
  A.deepEqual(a.calls.map(c=>Object.keys(c.body.questions).length),[30,30,1]);
  A.deepEqual(Array.from(r.verdicts,v=>v.id),["1","61"]);
  A.match(r.errors[0],/バッチ2\/3.*429/);
  A.equal(Object.keys(h.local.verdictCache).length,2);
});

test("loopback: invalid probe is rejected, 400 fallback changes shape",async t=>{
  const a=await endpoint(t),h=worker(a.origin);
  a.replies.push(400,{answers:{}});
  const r=await h.send({type:"testSystemOne",baseUrl:a.origin+"/v1",keyOrigin:a.origin,apiKey:"synthetic-A"});
  A.equal(r.ok,false);A.equal(a.calls.length,2);
  A(a.calls[0].body.questions.item_1.options);A(!a.calls[1].body.questions.item_1.options);
});

test("loopback: first batch survives 401 and subsequent sends stop",async t=>{
  const a=await endpoint(t),h=worker(a.origin);
  await h.save(a.origin,"synthetic-A");
  a.replies.push({answers:{item_1:"show"}},401);
  const r=await h.judge(61);
  A.equal(a.calls.length,2);A.equal(r.verdicts.length,1);
  A.equal(r.verdicts[0].id,"1");A.match(r.errors[0],/401/);
});

test("chat probe checks the whole model list without inference",async t=>{
  const a=await endpoint(t),h=worker(a.origin);
  const probe=()=>h.send({type:"testChat",model:"wanted",baseUrl:a.origin+"/v1",keyOrigin:a.origin,apiKey:"synthetic-A"});
  a.replies.push({data:[...Array.from({length:20},(_,i)=>({id:String(i)})),{id:"wanted"}]},
    {data:[{id:"other"}]},{data:[{}]},404);
  const r=await probe();
  A.equal(r.listed,true);A.equal(r.models.length,20);
  A.equal((await probe()).listed,false);
  A.equal((await probe()).ok,false);A.equal((await probe()).ok,false);
  A.deepEqual(a.calls.map(c=>c.url),Array(4).fill("/v1/models"));
});

test("System One probe distinguishes requested model from returned model",async t=>{
  const a=await endpoint(t),h=worker(a.origin);
  const probe=()=>h.send({type:"testSystemOne",baseUrl:a.origin+"/v1",model:"requested",keyOrigin:a.origin,apiKey:"synthetic-A"});
  a.replies.push({answers:{item_1:"show"}},{model:"resolved",answers:{item_1:"show"}});
  const first=await probe();A.equal(first.ok,true);A.equal(first.model,null);
  A.equal((await probe()).model,"resolved");A.equal(a.calls.length,2);
});

for(const n of [60,120]){
  test("loopback: "+n+" items reuse identical batches and resend only changed input",async t=>{
    const a=await endpoint(t),h=worker(a.origin);
    await h.save(a.origin,"synthetic-A");
    const rows=Array.from({length:n},(_,i)=>item(i+1));
    const run=()=>h.send({type:"judgeModel",items:rows});
    const answers=Object.fromEntries(rows.slice(0,30).map((_,i)=>["item_"+(i+1),"show"]));
    for(let i=0;i<n/30+1;i++)a.replies.push({answers,usage:{input_tokens:10,output_tokens:2}});
    const first=await run();
    A.equal(first.verdicts.length,n);A.equal(first.usage.input,n/30*10);
    const cold=a.calls.length;
    A.equal((await run()).verdicts.length,n);
    const warm=a.calls.length-cold;
    rows[31].price="99";
    const changed=await run();
    const resent=a.calls.length-cold-warm;
    A.deepEqual([cold,warm,resent],[n/30,0,1]);
    A.equal(changed.usage.input,10);A.equal(changed.verdicts.length,n);
    A(a.calls.every(c=>Object.keys(c.body.questions).length===30));
    A.match(a.calls.at(-1).body.state,/99/);
    t.diagnostic(JSON.stringify({n,cold,warm,resent}));
  });
}
