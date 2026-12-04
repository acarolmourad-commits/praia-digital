const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {calculate:c}=require('../apps/calculadora-valorizacao/calculadora.js');
const base={valor:500000,taxa:0,anos:10,cdi:0};
test('zero rates are valid and tie',()=>{const r=c(base);assert.equal(r.property,500000);assert.equal(r.propertyGain,0);assert.equal(r.outcome,'tie');});
test('minus 100 is total loss, minus 200 invalid in either column',()=>{for(const key of ['taxa','cdi']){assert(c({...base,[key]:-200}).error);const r=c({...base,[key]:-100});assert.equal(r[key==='taxa'?'property':'comparison'],0);assert.equal(r[key==='taxa'?'propertyGain':'comparisonGain'],-500000);}assert.equal(c({...base,taxa:-100,cdi:-100}).outcome,'tie');});
test('compounding, losses, positive values and comparisons',()=>{const r=c({valor:100,taxa:10,anos:2,cdi:-10});assert(Math.abs(r.property-121)<1e-10);assert(Math.abs(r.comparison-81)<1e-10);assert.equal(r.outcome,'property');assert.equal(c({...base,taxa:-5}).outcome,'comparison');assert.equal(c({...base,taxa:5,cdi:5}).outcome,'tie');});
test('required blanks, nonfinite values and limits rejected',()=>{for(const key of Object.keys(base))for(const val of ['', ' ',null,undefined,NaN,Infinity,'bad'])assert(c({...base,[key]:val}).error,key);for(const [key,val] of [['valor',0],['valor',-1],['valor',1e9+1],['anos',0],['anos',1.5],['anos',51],['taxa',-100.01],['taxa',100.01],['cdi',-100.01],['cdi',100.01]])assert(c({...base,[key]:val}).error);});
test('finite boundaries, tiny rates and no negative future balances',()=>{for(const valor of [.01,1e9])for(const anos of [1,50])for(const taxa of [-100,-99.999999,0,1e-12,100]){const r=c({valor,anos,taxa,cdi:taxa});assert.equal(r.outcome,'tie');assert(r.property>=0);for(const n of Object.values(r).filter(v=>typeof v==='number'))assert(Number.isFinite(n));}assert(c({...base,taxa:1e-12}).propertyGain>0);});
test('DOM all edits, preset/custom, error recovery and repeated flows',()=>{
 const es={};for(const id of [...Object.keys(base),'cenario','res','erro','calcular','projection-result-title','prazo','vfImo','vfCdi','gImo','gCdi','dica'])es[id]={value:String(base[id]??'0'),hidden:true,textContent:'',attrs:{},events:{},addEventListener(n,f){(this.events[n]??=[]).push(f);},setAttribute(k,v){this.attrs[k]=v;},removeAttribute(k){delete this.attrs[k];},focus(){for(const e of Object.values(es))e.focused=false;this.focused=true;}};
 vm.runInNewContext(fs.readFileSync(require.resolve('../apps/calculadora-valorizacao/calculadora.js'),'utf8'),{document:{getElementById:id=>es[id]}});
 const fire=(id,event)=>es[id].events[event].forEach(f=>f()),click=()=>fire('calcular','click');click();assert.match(es.dica.textContent,/mesmo valor/);assert(es['projection-result-title'].focused);
 for(const id of [...Object.keys(base),'cenario'])for(const event of ['input','change']){const values={valor:'600000',taxa:'1',anos:'12',cdi:'2',cenario:'0'};es[id].value=es[id].value===values[id]?(id==='cenario'?'custom':String(base[id])):values[id];fire(id,event);assert.equal(es.res.hidden,true);click();assert.equal(es.res.hidden,false);}
 es.cenario.value='5';fire('cenario','change');assert.equal(es.taxa.value,'5');assert.equal(es.res.hidden,true);es.taxa.value='-100';fire('taxa','input');assert.equal(es.cenario.value,'custom');click();assert.match(es.vfImo.textContent,/0,00/);
 es.taxa.value='';click();assert.equal(es.res.hidden,true);assert.equal(es.erro.hidden,false);assert.equal(es.taxa.attrs['aria-invalid'],'true');assert(es.taxa.focused);es.taxa.value='0';fire('taxa','input');click();click();assert.equal(es.res.hidden,false);assert.equal(es.erro.hidden,true);
 click();fire('taxa','change');assert.equal(es.res.hidden,false,'committing the same inputs must not hide a fresh result');
 const enter=(id,flags={})=>{
  let prevented=0;
  const event={key:'Enter',target:es[id],currentTarget:es[id],preventDefault(){++prevented;},...flags};
  for(const callback of es[id].events.keydown??[])callback(event);
  return prevented;
 };
 fire('cenario','change'); // Commit the active preset/custom state before testing a new value.
 es.anos.value='15';fire('anos','input');assert(es.res.hidden);
 for(const flags of [{isComposing:true},{keyCode:229},{repeat:true},{altKey:true},{ctrlKey:true},{metaKey:true},{shiftKey:true},{target:es.cenario},{key:' '}])assert.equal(enter('anos',flags),0);
 assert.equal(enter('cenario'),0);assert(es.res.hidden);
 for(const id of Object.keys(base)){assert.equal(enter(id),1);assert.equal(es.res.hidden,false);assert(es['projection-result-title'].focused);assert.equal(es.prazo.textContent,15);}
 fire('anos','change');assert.equal(es.res.hidden,false);
 es.anos.value='';fire('anos','input');assert.equal(enter('anos'),1);assert.equal(es.res.hidden,true);assert(es.anos.focused);assert.equal(es.anos.attrs['aria-invalid'],'true');
});
