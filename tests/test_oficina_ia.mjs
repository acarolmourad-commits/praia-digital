import test from 'node:test';
import assert from 'node:assert/strict';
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
