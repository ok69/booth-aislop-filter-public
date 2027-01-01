"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const A=require("../extension/shop-achievement.js");
test("default 5000, integer setting validation and exact inclusive boundary",()=>{
 assert.equal(A.threshold(undefined),5000);
 for(const v of [0,-1,2.5,"5000",Infinity,null]) assert.equal(A.threshold(v),5000);
 assert.equal(A.threshold(1000),1000);
 assert.equal(A.qualifies({id:"1",observedAt:"2027-01-01T00:00:00Z",count:4999},5000),false);
 assert.equal(A.qualifies({id:"1",observedAt:"2027-01-01T00:00:00Z",count:5000},5000),true);
 assert.equal(A.qualifies({id:"1",observedAt:"2027-01-01T00:00:00Z",count:5001},5000),true);
 assert.equal(A.qualifies(null,5000),false);
});
test("read only explicit numeric favorite labels",()=>{
 for(const [s,v] of [["5,000",5000],[" 1234 ",1234],["0",0],["5,00",null],["スキ！",null],["",null],["5K",null],["-5000",null],["5,000 件",null]])assert.equal(A.parseCount(s),v);
});
test("retain strongest observed individual product, never sum shop counts",()=>{
 const a={id:"1",count:3000,observedAt:"2027-01-01T00:00:00Z"};
 const b={id:"2",count:3000,observedAt:"2027-01-02T00:00:00Z"};
 const c={id:"3",count:5000,observedAt:"2027-01-02T00:00:00Z"};
 assert.equal(A.stronger(a,b).count,3000);
 assert.deepEqual(A.stronger(a,c),c);
 assert.equal(A.stronger(c,a).count,5000);
 assert.equal(A.stronger(null,{id:"bad",count:999999,observedAt:"invalid"}),null);
});
