const assert=require('node:assert/strict');
const s=require('../js/property-search.js');
const parsed=s.parse('comprar apartamento em Santos 2 quartos até R$ 500 mil');
assert.equal(parsed.cidade,'Santos'); assert.equal(parsed.tipo,'apartamento'); assert.equal(parsed.quartos,'2'); assert.equal(parsed.preco_max,500000); assert.deepEqual(parsed.terms,[]);
for(const [text,n] of [['R$ 1.250.000,50',1250000.5],['1,5 milhão',1500000],['1.5 mi',1500000],['500 mil',500000],['700.000',700000],['500',500]]) assert.equal(s.money(text),n,text);
for(const city of s.cities) assert.equal(s.parse(s.normalize(city)).cidade,city);
assert.equal(s.parse('casa em Riviera de São Lourenço').cidade,'Bertioga');
assert.equal(s.parse('casa com 12 quartos').quartos,'12');
const p={title:'Apartamento vista mar',city:'Santos',type:'Venda',price:'R$ 450.000,00',bedrooms:'2',tags:['Vista mar']};
assert.equal(s.matches(p,parsed),true);
assert.equal(s.matches({...p,price:'R$ 600.000'},parsed),false);
assert.equal(s.matches({...p,city:'Bertioga'},parsed),false);
assert.equal(s.matches({...p,bedrooms:1},parsed),false);
assert.equal(s.matches(p,s.parse('casa em Santos')),false);
assert.equal(s.matches(p,s.parse('apartamento piscina')),false);
assert.equal(s.matches(p,s.parse('apartamento vista mar')),true);
assert.equal(s.matches(p,s.parse('temporada')),false);
assert.equal(s.matches(p,s.parse('')),true);
let explicit=s.fromParams(new URLSearchParams('q=casa+em+Santos&cidade=Bertioga&tipo=apartamento&preco_max=500000'));
assert.equal(explicit.cidade,'Bertioga');assert.equal(explicit.tipo,'apartamento');
assert.equal(s.fromParams(new URLSearchParams('q=Santos&cidade=')).cidade,'');
assert.equal(s.fromParams(new URLSearchParams('preco_max=nope')).preco_max,'');
assert.equal(s.matches(p,s.fromParams(new URLSearchParams('tipo=%5B'))),false);
assert.deepEqual(s.parse('<script>alert(1)</script>').terms,['script','alert','1','script']);
const ambiguous=s.parse('apartamento de 2 quartos até R$ 700 mil em Bertioga');
const rental={...p,city:'Bertioga',type:'Aluguel',price:'R$ 8.900/mês'};
assert.equal(ambiguous.finalidade,'');
assert.equal(s.matches(rental,ambiguous),false);
assert.equal(s.matches({...rental,type:'Venda',price:'R$ 600.000'},ambiguous),false);
assert.equal(s.matches(rental,{...ambiguous,finalidade:'Venda'}),false);
assert.equal(s.matches(rental,{...ambiguous,finalidade:'Aluguel',preco_max:9000}),true);
assert.equal(s.matches({...rental,price:'R$ 500/dia'},{...ambiguous,finalidade:'Aluguel'}),false);
assert.equal(s.matches({...p,type:'Lançamento'},parsed),true);
assert.equal(s.parse('comprar ou alugar apartamento').finalidade,'');
assert.equal(s.parse('alugar apartamento aluguel até R$ 9 mil por mês').finalidade,'Aluguel');
assert.deepEqual(s.parse('alugar apartamento até R$ 9 mil/mês').terms,[]);
console.log('Property search parser/filter assertions passed');
const conflicting=s.fromParams(new URLSearchParams('q=comprar+apartamento+em+Bertioga+ate+R%24+700+mil&finalidade=Aluguel'));
assert.equal(conflicting.finalidade,'Aluguel');
assert.equal(conflicting.preco_max,'');
assert.equal(conflicting.budgetCleared,true);
assert(!conflicting.q.includes('700'));
const monthly=s.fromParams(new URLSearchParams('q=alugar+apartamento+ate+R%24+9+mil+por+mes&finalidade=Aluguel'));
assert.equal(monthly.preco_max,9000);

// Issue #177: suites must never be silently treated as total bedrooms.
for (const query of ['2 suítes', '2 suites', 'duas suítes', 'com suíte', 'sem suíte']) {
  const state=s.parse(query);
  assert.equal(state.quartos,'',query);
  assert.equal(state.unsupportedSuites,true,query);
  assert.equal(s.matches({...p,bedrooms:7,tags:['2 suítes']},state),false,query);
}
const mixed=s.parse('comprar casa em Bertioga com 3 quartos e 2 suítes até R$ 600 mil');
assert.equal(mixed.quartos,'3');
assert.equal(mixed.preco_max,600000);
assert.equal(mixed.unsupportedSuites,true);
assert.equal(s.fromParams(new URLSearchParams('q=2+su%C3%ADtes&quartos=2')).unsupportedSuites,true);
assert.equal(s.parse('2 quartos').unsupportedSuites,false);
assert.equal(s.matches(p,s.parse('2 quartos')),true);
console.log('Issue #177 suite limitation assertions passed');

const {readFileSync}=require('node:fs');
const page=readFileSync(require.resolve('../encontrar-imovel.html'),'utf8');
const guidePath='/blog/indice-preco-m2-litoral-paulista-tabela-tendencias-2026.html';
const market=page.match(/<section aria-labelledby="mercado-referencia"[\s\S]*?<\/section>/)[0];
assert.equal(market.split(guidePath).length,2);
assert.match(market,/anúncios de apartamentos prontos nas cidades monitoradas/);
assert.match(market,/não informa o preço que foi pago numa transação/);
assert.match(market,/não substitui a avaliação/);
assert.match(market,/mês de referência/);
assert.doesNotMatch(market,/<table|R\$|2 (?:dorms|dormitórios)|\d+%|out\/2026/);
for(const href of ['/apps/valor-imovel/','/apps/comparador-cidades/','/apps/renda-para-financiar/','/bairros/']){
  assert(market.includes('href="'+href+'"'),href);
}
assert.match(page,/rel="canonical" href="https:\/\/praia\.digital\/encontrar-imovel\.html"/);
const guide=readFileSync(require.resolve('..'+guidePath),'utf8');
assert(guide.includes('rel="canonical" href="https://praia.digital'+guidePath+'"'));
console.log('Buyer page links to dated market methodology without publishing unsupported prices');
const max = s.parse('comprar casa em Bertioga até 2 quartos e até R$ 500 mil');
assert.equal(max.quartos, '');
assert.equal(max.quartos_max, '2');
assert.equal(max.preco_max, 500000);
assert.deepEqual(max.terms, []);
const house = {...p,title:'Casa',city:'Bertioga'};
for (const [bedrooms, expected] of [[1,true],[2,true],[3,false],[7,false],[0,true],['',false],[null,false]]) {
  assert.equal(s.matches({...house,bedrooms},max),expected,String(bedrooms));
}
const range = s.parse('casa em Bertioga com pelo menos 2 dormitórios e no máximo 3 quartos');
assert.equal(range.quartos,'2');
assert.equal(range.quartos_max,'3');
assert.deepEqual(range.terms,[]);
for (const [bedrooms, expected] of [[1,false],[2,true],[3,true],[4,false]]) assert.equal(s.matches({...house,bedrooms},range),expected);
assert.equal(s.parse('casa com máximo de 0 dormitórios').quartos_max,'0');
assert.equal(s.parse('casa com até 7 quartos e até 3 dormitórios').quartos_max,'3');
assert.equal(s.parse('2 quartos').quartos_max,'');
assert.equal(s.fromParams(new URLSearchParams('q=casa+at%C3%A9+3+quartos&quartos=3')).quartos,'');
assert.equal(s.fromParams(new URLSearchParams('q=casa+at%C3%A9+3+quartos&quartos=3&quartos_max=4')).quartos,'3');
assert.equal(s.fromParams(new URLSearchParams('quartos_max=0')).quartos_max,'0');
for (const value of ['-1','100','1.5','abc']) assert.equal(s.fromParams(new URLSearchParams({quartos_max:value})).quartos_max,'');
assert.equal(s.withoutBudget('casa até 2 dormitórios e até R$ 500 mil'), 'casa até 2 dormitórios e');
assert.equal(s.withoutBudget('casa até R$ 500 mil com até 2 quartos'), 'casa com até 2 quartos');
const afterUnitChange = s.fromParams(new URLSearchParams({q:'comprar casa até 2 quartos até R$ 500 mil',finalidade:'Aluguel'}));
assert.equal(afterUnitChange.quartos_max,'2');
assert.equal(afterUnitChange.preco_max,'');
assert.equal(s.parse(afterUnitChange.q).quartos_max,'2');
assert.equal(s.updateMaximumBedroomsQuery('casa até 2 quartos até R$ 500 mil','3'),'casa até 3 quartos até R$ 500 mil');
assert.equal(s.updateMaximumBedroomsQuery('casa até 2 quartos até R$ 500 mil',''),'casa até R$ 500 mil');
console.log('Maximum-bedroom searches and independent budget assertions passed');

const fs = require('node:fs');
const home = fs.readFileSync(require.resolve('../index.html'), 'utf8');
const inventoryPage = fs.readFileSync(require.resolve('../imoveis.html'), 'utf8');
const listingSource = fs.readFileSync(require.resolve('../js/main.js'), 'utf8');
assert.match(home, /action="\/imoveis\.html"[^>]+method="get"/);
assert.match(inventoryPage, /id="quartos-max-filtro"[^>]+max="99"/);
const inventory = JSON.parse(listingSource.match(/const properties = (\[[\s\S]+?\n\s*\]);/)[1]);
const fromHome = s.fromParams(new URLSearchParams({finalidade:'Venda',q:'casa em Bertioga até 2 quartos'}));
const eligibleHouses = inventory.filter(item => s.matches(item,{...fromHome,quartos_max:''}));
assert.deepEqual(inventory.filter(item => s.matches(item,fromHome)), eligibleHouses.filter(item => String(item.bedrooms ?? '').trim() !== '' && Number(item.bedrooms) <= 2));

const vm = require('node:vm');
assert.match(inventoryPage, /id="contato-form"[^>]+aria-describedby="contato-rascunho-ajuda"/);
assert.match(inventoryPage, /id="contato-rascunho-ajuda"[^>]*>O botão abre um rascunho[^<]+Revise a mensagem/);
assert.match(inventoryPage, /<button type="submit">Abrir rascunho de e-mail<\/button>/);
assert.match(inventoryPage, /<noscript><p>Para escrever sem este formulário, <a href="mailto:comercial@praia\.digital">/);
assert.match(inventoryPage, /src="js\/main\.js\?v=catalogo-imobiliario-20261208"/);
assert.match(listingSource, /const url = `mailto:comercial@praia\.digital\?/);

const fakeFields = {
  nome: ' Pessoa fictícia ',
  email: ' visita@example.invalid ',
  telefone: '',
  interesse: 'alugar',
  mensagem: ' Conferir & revisar? ',
};
const events = {};
const drafts = [];
const feedback = [];
const form = { addEventListener(type, fn) { events[type] = fn; } };
function forbidden() { assert.fail('draft preparation must not use network APIs'); }
const fakeDocument = {
  getElementById(id) {
    if (id === 'contato-form') return form;
    if (Object.hasOwn(fakeFields, id)) return { value: fakeFields[id] };
    return null;
  },
  addEventListener(type, fn) { events[type] = fn; },
  createElement: forbidden,
};
vm.runInNewContext(listingSource.replaceAll('comercial@praia.digital', 'vitrine@example.invalid'), {
  document: fakeDocument,
  window: { location: { set href(url) { drafts.push(url); } } },
  alert: msg => feedback.push(msg),
  Image: forbidden,
  fetch: forbidden,
  XMLHttpRequest: forbidden,
  navigator: { sendBeacon: forbidden },
}, { filename: 'listing-contact-offline.js' });
events.DOMContentLoaded();
let prevented = 0;
const submit = { preventDefault() { prevented++; } };
events.submit(submit);
assert.equal(prevented, 1);
assert.equal(drafts.length, 1, 'one manual draft handoff only');
const draft = new URL(drafts[0]);
assert.equal(draft.protocol, 'mailto:');
assert.equal(draft.pathname, 'vitrine@example.invalid');
assert.equal(draft.searchParams.get('body'),
  'Nome: Pessoa fictícia\nE-mail: visita@example.invalid\nTelefone: \nInteresse: alugar\nMensagem: Conferir & revisar?');
assert.equal(feedback.length, 0);

fakeFields.interesse = '';
events.submit(submit);
assert.equal(prevented, 2);
assert.equal(drafts.length, 1, 'no draft or network for missing required field');
assert.match(feedback[0], /campos obrigatórios/);
console.log('Listing contact opens a reviewable draft only; network blocked in the test harness');


const catalogControls = Object.fromEntries(
  ['busca', 'cidade-filtro', 'tipo-filtro', 'categoria-filtro', 'quartos-filtro', 'quartos-max-filtro',
    'preco-filtro', 'preco-label', 'lista-imoveis', 'search-status', 'limpar-busca']
    .map(id => [id, { tagName: 'INPUT', value: '', addEventListener() {} }])
);
let renderCatalog;
vm.runInNewContext(listingSource, {
  document: {
    getElementById: id => catalogControls[id] || null,
    addEventListener(type, handler) { if (type === 'DOMContentLoaded') renderCatalog = handler; },
  },
  window: { PDPropertySearch: s, addEventListener() {} },
  location: { search: '' },
  URL, URLSearchParams,
  fetch: forbidden,
}, { filename: 'listing-catalog-offline.js' });
renderCatalog();
const listingCards = catalogControls['lista-imoveis'].innerHTML;
assert.equal((listingCards.match(/<article class="property-card">/g) || []).length, inventory.length);
assert.doesNotMatch(listingCards, /\b(?:itemscope|itemtype|itemprop)\b|https?:\/\/schema\.org\/(?:Product|Offer|InStock)/);
const sampleListing = inventory.find(item => item.slug === 'sobrado-indaia-94m2');
assert.ok(sampleListing && sampleListing.availabilityUnconfirmed);
assert.ok(listingCards.includes(sampleListing.title));
assert.ok(listingCards.includes(sampleListing.price));
assert.ok(listingCards.includes('href="imoveis/sobrado-indaia-94m2.html"'));
assert.match(listingCards, /href="mailto:comercial@praia\.digital\?/);
assert.match(catalogControls['search-status'].textContent, /imóvel\(is\) encontrado\(s\)/);
console.log('Property catalog preserves cards and contact routes without retail microdata');
