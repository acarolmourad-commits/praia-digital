const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('js/pd-analytics.js','utf8');
const id = 'G-TEST123456';
function visit(store, query='', existing=false) {
  const clicks=[], scripts=[];
  const el=()=>({style:{},append(){},setAttribute(){},focus(){},addEventListener(k,fn){clicks.push(fn)}});
  const window={addEventListener(){}}; window.top=window;
  const document={head:{append(s){scripts.push(s.src)}},body:el(),createElement:el,documentElement:{lang:'pt'},
    currentScript:{dataset:{ga:id}},getElementById(){},querySelector(q){return q.startsWith('link')?{href:'https://praia.digital/'}:existing}};
  vm.runInNewContext(source,{window,document,location:{origin:'https://praia.digital',pathname:'/',search:query},
    localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)}});
  return {clicks,scripts,window};
}
test('no analytics requests before consent or after refusal',()=>{
  const store=new Map(), a=visit(store);
  assert.equal(a.scripts.length,0);
  a.clicks[1]();
  assert.equal(visit(store).scripts.length,0);
});
test('one load after opt-in, advertising denied, revocation persists',()=>{
  const store=new Map(), a=visit(store);
  a.clicks[0](); a.clicks[0]();
  assert.equal(a.scripts.length,1);
  assert.equal(a.window.pdAnalyticsLayer[0][2].ad_user_data,'denied');
  assert.equal(a.window.pdAnalyticsLayer[2][1],id);
  assert.equal(visit(store).scripts.length,1);
  assert.equal(visit(store,'?private=1').scripts.length,0);
  assert.equal(visit(store,'',true).scripts.length,0);
  a.clicks[1]();
  assert.equal(a.window['ga-disable-'+id],true);
  assert.equal(visit(store).scripts.length,0);
});
test('blocked local storage fails closed',()=>{
  const a=visit(null); a.clicks[0](); assert.equal(a.scripts.length,0);
});
