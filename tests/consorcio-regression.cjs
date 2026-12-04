const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),{test}=require('node:test');
const html=fs.readFileSync('apps/calculadora-consorcio/index.html','utf8');
const script=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]).find(s=>s.includes('function calcular'));
function setup(values){const nodes={};for(const id of ['credito','prazo','taxa','lance','taxaFin','rParc','rTotC','rParcF','rTotF','rSave','rLance','result','erro'])nodes[id]={value:String(values[id]??''),textContent:'',hidden:true,events:{},attrs:{},addEventListener(n,f){this.events[n]=f;},setAttribute(k,v){this.attrs[k]=v;},removeAttribute(k){delete this.attrs[k];},focus(){this.focused=true;}};
 const ctx={document:{getElementById:id=>nodes[id]}};vm.createContext(ctx);vm.runInContext(script,ctx);return {nodes,calculate:()=>ctx.calcular()};}
const base={credito:120000,prazo:120,taxa:20,lance:25,taxaFin:0};
test('zero interest, signed difference and separate bid',()=>{const r=setup(base);r.calculate();assert.equal(r.nodes.result.hidden,false);assert.equal(r.nodes.rTotC.textContent,'R$ 144.000');assert.equal(r.nodes.rTotF.textContent,'R$ 120.000');assert.equal(r.nodes.rLance.textContent,'R$ 30.000');assert.match(r.nodes.rSave.textContent,/-24\.000/);});
test('changing only the optional bid leaves the instalment and total unchanged',()=>{
  const r=setup({...base,lance:0});r.calculate();
  const old={bid:r.nodes.rLance.textContent,monthly:r.nodes.rParc.textContent,total:r.nodes.rTotC.textContent};
  r.nodes.lance.value='25';r.nodes.lance.events.input();
  assert.equal(r.nodes.result.hidden,true);
  r.calculate();
  assert.equal(r.nodes.result.hidden,false);
  assert.notEqual(r.nodes.rLance.textContent,old.bid);
  assert.equal(r.nodes.rParc.textContent,old.monthly);
  assert.equal(r.nodes.rTotC.textContent,old.total);
});
test('valid simulations focus the revealed result; edit and invalid simulation do not',()=>{
  const r=setup(base);
  assert.equal(r.nodes.result.focused,undefined);
  r.calculate();
  assert.equal(r.nodes.result.hidden,false);
  assert.equal(r.nodes.result.focused,true);
  r.nodes.result.focused=false;
  r.nodes.credito.value='0';
  r.nodes.credito.events.input();
  assert.equal(r.nodes.result.hidden,true);
  assert.equal(r.nodes.result.focused,false);
  r.calculate();
  assert.equal(r.nodes.credito.focused,true);
  assert.equal(r.nodes.result.focused,false);
});
test('required blanks and all invalid values are rejected with focus',()=>{for(const id of Object.keys(base)){const bad=['abc','Infinity','-1'];if(id!=='lance')bad.push('',' ');for(const value of bad){const r=setup({...base,[id]:value});r.calculate();assert.equal(r.nodes.result.hidden,true,id);assert.equal(r.nodes.erro.hidden,false,id);assert.equal(r.nodes[id].attrs['aria-invalid'],'true');assert(r.nodes[id].focused);}}for(const change of [{lance:101},{taxa:101},{taxaFin:101},{prazo:1.5},{prazo:601},{credito:0},{credito:1e9+1}]){const r=setup({...base,...change});r.calculate();assert.equal(r.nodes.erro.hidden,false);}});
test('optional empty bid is zero but never clears required validation',()=>{const r=setup({...base,lance:''});r.calculate();assert.equal(r.nodes.rLance.textContent,'R$ 0');assert.equal(r.nodes.result.hidden,false);r.nodes.taxa.value='';r.calculate();assert.equal(r.nodes.result.hidden,true);assert.equal(r.nodes.erro.hidden,false);});
test('tiny interest and finite boundary outputs',()=>{for(const taxaFin of [0,1e-12,12,100]){const r=setup({...base,credito:1e9,prazo:600,taxaFin});r.calculate();assert.equal(r.nodes.result.hidden,false);assert(!/NaN|Infinity/.test(r.nodes.rTotF.textContent));}const r=setup({...base,taxaFin:1e-12});r.calculate();assert.equal(r.nodes.rParcF.textContent,'R$ 1.000');assert.equal(r.nodes.rTotF.textContent,'R$ 120.000');});
test('positive Price matches independent expression; one-month payment',()=>{const r=setup({...base,taxaFin:12});r.calculate();const expected=120000*.01/(1-1.01**-120);assert.equal(r.nodes.rParcF.textContent,'R$ '+Math.round(expected).toLocaleString('pt-BR'));const one=setup({...base,prazo:1,taxaFin:12});one.calculate();assert.equal(one.nodes.rParcF.textContent,'R$ 121.200');});
test('every edit hides stale output and errors; recovery/repeated calculation',()=>{const r=setup(base);r.calculate();for(const id of Object.keys(base))for(const event of ['input','change']){r.nodes[id].events[event]();assert.equal(r.nodes.result.hidden,true);r.calculate();assert.equal(r.nodes.result.hidden,false);}r.nodes.taxaFin.value='';r.calculate();assert.equal(r.nodes.result.hidden,true);r.nodes.taxaFin.value='0';r.nodes.taxaFin.events.input();assert.equal(r.nodes.erro.hidden,true);assert.equal(r.nodes.taxaFin.attrs['aria-invalid'],undefined);r.calculate();r.calculate();assert.equal(r.nodes.result.hidden,false);});
