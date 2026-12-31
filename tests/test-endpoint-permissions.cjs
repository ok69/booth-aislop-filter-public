"use strict";
const test=require("node:test"),A=require("node:assert/strict"),E=require("../extension/endpoint-access.js");
test("only exact HTTPS host or loopback HTTP origins are eligible",()=>{
 A.equal(E.pattern("https://api.example.org:443/v1"),"https://api.example.org/*");
 A.equal(E.pattern("https://api.example.org:8443/v1"),"https://api.example.org/*");
 A.equal(E.pattern("http://127.0.0.1:8765/v1"),"http://127.0.0.1/*");
 A.equal(E.pattern("http://localhost:8000/v1"),"http://localhost/*");
 for(const x of ["http://remote.example/v1","file:///tmp/a","https://u:p@api.example/v1","https://api.example/v1?key=x","https://api.example/v1#x","https://*/v1","https://*.example/v1","http://127.0.0.1.evil.test/v1"])A.equal(E.pattern(x),null,x);
});
test("request is tied to exactly the host and not to a blanket permission",async()=>{
 let calls=[];const chrome={permissions:{request:(arg,cb)=>{calls.push(arg);cb(true);}}};
 A.equal(await new Promise(r=>E.requestFor("https://custom.invalid/v1",chrome,r)),true);
 A.deepEqual(calls,[{origins:["https://custom.invalid/*"]}]);
 A.equal(await new Promise(r=>E.requestFor("http://127.0.0.1:8765",chrome,r)),true);
 A.equal(await new Promise(r=>E.requestFor("http://remote.invalid/v1",chrome,r)),false);
 A.equal(calls.length,1);
});
test("remote permission missing is fail-closed while loopback is available",async()=>{
 const calls=[];const chrome={permissions:{contains:(arg,cb)=>{calls.push(arg);cb(false);}}};
 A.equal(await new Promise(r=>E.hasFor("https://example.invalid/v1",chrome,r)),false);
 A.equal(await new Promise(r=>E.hasFor("http://localhost:8000/v1",chrome,r)),true);
 A.equal(await new Promise(r=>E.hasFor("https://example.invalid/v1",{},r)),false);
 A.deepEqual(calls,[{origins:["https://example.invalid/*"]}]);
});
