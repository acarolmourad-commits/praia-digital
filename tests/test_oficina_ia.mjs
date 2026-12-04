import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {assess,briefing,fields,followup} from '../apps/oficina-ia-imobiliaria/core.mjs';
test('missing data remains missing rather than invented',()=>{const d={tipo:'Apartamento',cidade:'Bertioga',finalidade:'Venda'};const a=assess(d);assert.equal(a.filled,3);assert.equal(a.missing.length,9);const b=briefing(d);assert.match(b,/Preço e periodicidade: NÃO INFORMADO/);assert.match(b,/Disponibilidade e data da conferência: NÃO INFORMADO/);assert.doesNotMatch(b,/R\$|vista para o mar/i);});
test('zero bedrooms is retained and empty whitespace excluded',()=>{assert.equal(assess({quartos:0,custos:'  '}).filled,1);assert.match(briefing({tipo:'Studio',cidade:'Santos',finalidade:'Locação',quartos:0}),/Dormitórios: 0/);});
test('briefing keeps supplied values and rejects incomplete minimum',()=>{assert.throws(()=>briefing({cidade:'Santos'}),/Preencha/);assert.match(briefing({tipo:'Casa',cidade:'Guarujá',finalidade:'Venda',area:'80 m² privativos',preco:'R$ 700.000'}),/Área e tipo de área: 80 m² privativos/);});
test('all outreach stages are drafts and refusal closes contact',()=>{for(const etapa of ['primeiro','retorno','interesse','encerrar']) assert.match(followup({contexto:'Contexto confirmado.',etapa}),/NÃO ENVIADO/);assert.match(followup({contexto:'Não desejam contato.',etapa:'encerrar'}),/não enviar novas mensagens/);assert.throws(()=>followup({contexto:'',etapa:'primeiro'}));assert.throws(()=>followup({contexto:'x',etapa:'unknown'}));});

test('followup rejects missing, unknown and inherited stages',()=>{
  for (const etapa of [undefined,null,'','unknown','constructor','toString','__proto__','hasOwnProperty']) {
    assert.throws(()=>followup({contexto:'Contexto fictício confirmado.',etapa}),/Escolha uma etapa válida\./,String(etapa));
  }
});

test('area supplied without a clear type still needs human confirmation', () => {
  const base = Object.fromEntries(fields.map(([key]) => [key, 'Dado fictício']));
  for (const area of ['82 m², tipo não informado', '82 m²', '82 m²: área útil ou total', '82 m²: área útil/total', '82 m² privativos?', '82 m², tipo a confirmar']) {
    const data = {...base, area};
    const result = assess(data);
    assert.equal(result.filled, 12);
    assert.deepEqual(result.missing, []);
    assert.equal(result.confirm.length, 1, area);
    assert.match(result.confirm[0], /confirme o tipo de área com a fonte/);
    const text = briefing(data);
    assert.ok(text.includes('Área e tipo de área: ' + area + '\n'));
    assert.match(text, /Pendências: Área e tipo de área: confirme o tipo de área/);
    assert.doesNotMatch(text, /Pendências: nenhum campo vazio/);
  }
  for (const area of ['82 m² de área útil', '80 m² privativos', '82 m² de área útil e 95 m² de área total', 'Terreno de 1.000 m²', '82 m² úteis sem varanda ou garagem']) {
    assert.deepEqual(assess({...base, area}).confirm, [], area);
  }
  assert.deepEqual(assess({...base, area:' '}).missing, ['Área e tipo de área']);
  assert.deepEqual(assess({...base, area:' '}).confirm, []);
});

test('generated result points to its own form without changing the draft',()=>{
  const moduleSource=fs.readFileSync(new URL('../apps/oficina-ia-imobiliaria/app.mjs',import.meta.url),'utf8').replace(/^import [^\n]+\n/,'');
  function element(id){
    return {id,events:{},attrs:{},hidden:id==='result-source',textContent:'',value:'',values:{},
      addEventListener(name,handler){this.events[name]=handler;},
      setAttribute(name,value){this.attrs[name]=value;},
      removeAttribute(name){delete this.attrs[name];},
      querySelector(){return {focus(){},selectedOptions:[{textContent:'Interesse recebido'}]};},
      focus(){this.focused=true;},reset(){this.values={};}
    };
  }
  const ids=['listing','followup','output','status','result-kind','result-source','diagnose','copy','download','clear','startup-status'];
  const nodes=Object.fromEntries(ids.map(id=>[id,element(id)]));
  const target=nodes['result-source'];
  const formData=class {constructor(form){this.values=Object.entries(form.values);} [Symbol.iterator](){return this.values[Symbol.iterator]();}};
  let approve=false;
  vm.runInNewContext(moduleSource,{assess,briefing,followup,FormData:formData,
    document:{getElementById:id=>nodes[id],querySelectorAll:()=>[]},window:{confirm:()=>approve}});
  assert(target.hidden);assert.equal(target.attrs.href,undefined);
  nodes.listing.values={tipo:'Apartamento fictício',cidade:'Bertioga',finalidade:'Locação'};
  nodes.listing.events.submit({preventDefault(){}});
  assert.equal(target.attrs.href,'#listing','listing result must point back to its own form');
  assert.equal(target.textContent,'Voltar aos campos do imóvel');
  assert.equal(target.hidden,false);
  assert.equal(target.events.click,undefined,'the return remains native navigation');
  nodes.output.value+='\nRevisão manual fictícia.';
  const original=nodes.output.value;
  nodes.listing.values.cidade='Cidade fictícia revisada';
  nodes.listing.events.input();
  assert.equal(target.attrs.href,'#listing');
  assert.equal(nodes.output.value,original);
  nodes.followup.values={contexto:'Contexto fictício confirmado.',etapa:'interesse'};
  const generateEmail=()=>nodes.followup.events.submit({target:nodes.followup,preventDefault(){}});
  generateEmail();
  assert.equal(target.attrs.href,'#listing');
  assert.equal(nodes.output.value,original);
  approve=true;generateEmail();
  assert.equal(target.attrs.href,'#followup');
  assert.equal(target.textContent,'Voltar aos campos do modelo de e-mail');
  assert.equal(nodes.output.focused,true);
  nodes.clear.events.click();
  assert(target.hidden);
  assert.equal(target.attrs.href,undefined);
  assert.equal(nodes.output.value,'');
});
