// Offline regression checks: no external forms, WhatsApp or payments are submitted.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const contact = fs.readFileSync(path.join(root, 'contato.html'), 'utf8');
const contactForm = contact.match(/<form class="contact-form" aria-label="Formulário de contato" action="mailto:comercial@praia\.digital" method="post" enctype="text\/plain">([\s\S]*?)<\/form>/);
const contactHelp = contact.match(/<p class="small" id="contact-draft-help">([\s\S]*?)<\/p>/);
assert(contactForm && contactHelp && contactHelp.index < contactForm.index, 'draft guidance precedes the native mailto form');
assert.match(contactHelp[1], /abre um rascunho no seu aplicativo de e-mail.*Revise a mensagem e envie por lá.*nada é enviado automaticamente/);
assert.match(contactHelp[1], /Se o aplicativo não abrir, copie <a href="mailto:comercial@praia\.digital[^"]*"[^>]*>comercial@praia\.digital<\/a> e escreva pelo webmail/);
assert.match(contactForm[1], /<button type="submit" aria-describedby="contact-draft-help">Abrir rascunho de e-mail<\/button>/);
assert.deepEqual([...contactForm[1].matchAll(/<(?:input|select|textarea)\b[^>]*\bname="([^"]+)"/g)].map(match => match[1]),
  ['nome', 'email', 'telefone', 'interesse', 'mensagem']);
const labelsByControlId = [...contactForm[1].matchAll(/<label class="sr-only" for="([^"]+)">([^<]+)<\/label>\s*<(?:input|select|textarea) id="\1"/g)]
  .map(([, id, name]) => [id, name]);
assert.deepEqual(labelsByControlId, [
  ['contact-nome', 'Seu nome'], ['contact-email', 'Seu e-mail'], ['contact-telefone', 'Seu telefone'],
  ['contact-interesse', 'Interesse'], ['contact-mensagem', 'Sua mensagem'],
]);
for (const [id] of labelsByControlId) assert.equal(contact.split('id="' + id + '"').length, 2, 'label targets one unique ID');

const html = fs.readFileSync(path.join(root, 'interesse.html'), 'utf8');
const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].at(-1)[1];
const productHtml = html.match(/<select id="produto"[^>]*>([\s\S]*?)<\/select>/)[1];
const options = [...productHtml.matchAll(/<option value="([^"]*)">([^<]*)<\/option>/g)].map(m => ({ value: m[1], textContent: m[2] }));
function setup(search) {
  const elements = {};
  for (const id of ['nome', 'tel', 'cidade', 'produto', 'pagto', 'mensagem', 'contexto-produto', 'pagamento-opcional']) elements[id] = { value: '', hidden: false, disabled: false, textContent: '', listeners: {}, addEventListener(event, fn) { this.listeners[event] = fn; } };
  elements.produto.options = options;
  Object.defineProperty(elements.produto, 'selectedOptions', {get() {
    return options.filter(option => option.value === this.value);
  }});
  let inserted = false;
  const fallback = {hidden: false};
  const form = {
    listeners: {},
    querySelector(selector) { return elements[selector.slice(1)]; },
    cloneNode() { return this; },
    reportValidity() { return true; },
    addEventListener(event, fn) { this.listeners[event] = fn; }
  };
  const template = {
    content: {querySelector: selector => selector === 'form' ? form : null},
    replaceWith(node) {
      assert.equal(node, form);
      assert.equal(typeof form.listeners.submit, 'function', 'install draft-only handler before exposing the form');
      inserted = true;
    }
  };
  elements['interest-form-template'] = template;
  elements['interest-fallback'] = fallback;
  const location = { search };
  const window = { location, listeners: {}, addEventListener(event, fn) { this.listeners[event] = fn; } };
  vm.runInNewContext(script, { document: { getElementById: id => elements[id] }, window, location, URLSearchParams });
  assert(inserted, 'the draft-only form is inserted');
  assert.equal(fallback.hidden, false, 'manual webmail fallback stays available after the form is inserted');
  assert.equal(location.href, undefined, 'load does not navigate');
  return { elements, window, location, form };
}
for (const value of ['', 'avaliacao', 'comprar', 'investir', 'outro']) {
  const { elements } = setup('?produto=' + value);
  assert.equal(elements.produto.value, value);
  assert.equal(elements['pagamento-opcional'].hidden, true);
  assert.equal(elements.pagto.disabled, true);
}
for (const value of ['airbnb-booking', 'implantacao-airbnb', 'pricelabs', 'anunciar', 'temporada', 'planos', 'automacao']) {
  const { elements } = setup('?produto=' + value);
  assert.equal(elements.produto.value, value);
  assert.equal(elements['pagamento-opcional'].hidden, false);
  assert.equal(elements.pagto.disabled, false);
  elements.pagto.value = 'Pix';
  elements.produto.value = 'avaliacao';
  elements.produto.listeners.change();
  assert.equal(elements.pagto.value, '');
  assert.equal(elements['pagamento-opcional'].hidden, true);
}
const invalid = setup('?produto=%3Cscript%3E');
assert.equal(invalid.elements.produto.value, '');
assert(!invalid.elements['contexto-produto'].textContent.includes('<script>'));
const history = setup('?produto=pricelabs');
history.location.search = '?produto=airbnb-booking';
history.window.listeners.popstate();
assert.equal(history.elements.produto.value, 'airbnb-booking');
history.location.search = '';
history.window.listeners.popstate();
assert.equal(history.elements.produto.value, '');
assert.equal(history.elements['pagamento-opcional'].hidden, true);
const inert = html.match(/<template id="interest-form-template">([\s\S]*?)<\/template>/)?.[0];
assert(inert && /<form id="f">/.test(inert));
assert.doesNotMatch(html.replace(inert, ''), /<form\b|<button[^>]*type="submit"/i);
assert.doesNotMatch(inert, /\bname="|\bonsubmit=/i);
const manualFallback = html.replace(inert, '').match(/<p id="interest-fallback">([^<]*(?:<a[^>]*>[^<]*<\/a>)[^<]*)<\/p>/)?.[1];
assert(manualFallback, 'manual fallback is rendered without JavaScript');
assert.match(manualFallback, /<a href="mailto:comercial@praia\.digital">comercial@praia\.digital<\/a>/);
assert.match(manualFallback, /copie[\s\S]*webmail[\s\S]*Nada é enviado automaticamente\./);
const draft = setup('?produto=avaliacao');
draft.elements.nome.value = 'Pessoa fictícia';
draft.elements.cidade.value = 'Bertioga';
draft.elements.mensagem.value = 'Mensagem fictícia';
let canceled = false;
draft.form.listeners.submit({preventDefault() { canceled = true; }});
assert(canceled);
const address = new URL(draft.location.href);
assert.equal(address.protocol, 'mailto:');
assert.equal(address.pathname, 'comercial@praia.digital');
assert.match(address.searchParams.get('body'), /Pessoa fictícia[\s\S]+Mensagem fictícia/);
assert(!/<select id="pagto"[^>]*\brequired\b/.test(html));
for (const id of ['nome', 'tel', 'cidade', 'produto', 'pagto', 'mensagem']) assert(html.includes(`for="${id}"`));
assert(!html.includes('href="//"'));
assert(html.includes('Esta consulta não gera cobrança nem contratação'));
const cases = fs.readFileSync(path.join(root, 'cases.html'), 'utf8');
assert(cases.includes('<title>Cases e experiências | Praia Digital</title>'));
assert(cases.includes('<h1>Cases e experiências no litoral</h1>'));
const realCase = cases.match(/<section id="experiencia-real-anonimizada"[\s\S]*?<\/section>/)?.[0] || '';
assert(realCase, 'The anonymized real case section must be present');
assert(realCase.includes('Nomes, endereço, valores, instituição financeira, datas e documentos foram omitidos.'));
assert(realCase.includes('href="cases/case-venda-financiada-entrega-formalizada-2026.html"'));
const realArticle = fs.readFileSync(path.join(root, 'cases', 'case-venda-financiada-entrega-formalizada-2026.html'), 'utf8');
const anonymousAttribution = 'Este relato descreve uma experiência profissional real e anonimizada. Não é apresentado como resultado de um produto ou serviço da Praia Digital, não é depoimento de cliente e não garante resultados em outras operações.';
for (const surface of [realCase, realArticle]) {
  assert(surface.includes(anonymousAttribution), 'Professional experience must not be attributed to a Praia Digital product, service or testimonial');
  assert.doesNotMatch(surface, /não representa necessariamente uma contratação/i, 'Use an explicit attribution statement');
}
assert(realCase.includes('<p>Alinhar o cronograma bancário, as obrigações das partes e as condições de posse.</p>'), 'The challenge should be summarized without additional contract details');
assert(realCase.includes('<p>Organizar a documentação, acompanhar as etapas do financiamento, alinhar cláusulas com a assessoria jurídica e preparar a formalização da entrega.</p>'), 'The conduct should be summarized without additional contract details');
assert.doesNotMatch(realCase, /R\$\s?[\d.,]+|\b\d{3}\.\d{3}\.\d{3}-\d{2}\b|\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/i, 'The real case must not expose prices or Brazilian personal/company IDs');
assert.doesNotMatch(realCase, /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i, 'The real case must not expose email addresses');
assert(!/métricas verificáveis|Ver como|Quero um resultado assim|Piloto sem custo inicial|Cases e resultados/.test(cases));
assert.equal((cases.match(/<div class="metric">Métrica a observar:/g) || []).length, 5);
assert(cases.includes('<main class="container" id="main">'));
assert(!cases.includes('SearchAction'));
assert.doesNotMatch(cases, /https?:\/\/github\.com\/[^\s"<>]+\/(?:pulls?|issues|actions)(?:\/|["?#])/i, 'Internal work references must stay out of the public examples page');
assert.doesNotMatch(cases, /https?:\/\/search\.google\.com\/search-console/i, 'Search Console is an internal control');
assert.doesNotMatch(cases, /https?:\/\/(?:wa\.me|api\.whatsapp\.com)/i, 'The public contact channel is email');
const academyCase = cases.match(/<section id="caso-academy-amostras"[\s\S]*?<\/section>/)?.[0] || '';
assert(academyCase, 'The technical Academy discovery case must be present');
assert.match(academyCase, /Caso técnico da própria Praia Digital/);
assert.match(academyCase, /catálogo de nove amostras/);
assert.match(academyCase, /Os acessos aos cursos e materiais da Academy foram mantidos/);
assert.match(academyCase, /por teclado[\s\S]*usamos Voltar[\s\S]*busca de imóveis continuou disponível/);
assert.match(academyCase, /320, 390 e 1\.280 pixels, incluindo 320 pixels sem JavaScript/);
assert.match(academyCase, /não resultados comerciais ou de clientes/);
assert.deepEqual([...academyCase.matchAll(/href="([^"]+)"/g)].map(match => match[1]), ['/#home-academy-amostras','/education/ebooks/#catalogo']);
assert.doesNotMatch(academyCase, /R\$|\.pdf\b|drive\.google|stripe|hotmart|checkout/i);
assert.match(fs.readFileSync(path.join(root, 'index.html'), 'utf8'), /id="home-academy-amostras"[\s\S]*?<a href="\/education\/ebooks\/#catalogo">Ler amostras grátis de e-books<\/a>/);
assert.match(fs.readFileSync(path.join(root, 'education', 'ebooks', 'index.html'), 'utf8'), /<h2 id="catalogo"[^>]*>Escolha seu próximo assunto<\/h2>/);
const schemas = [...cases.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(match => JSON.parse(match[1]));
const organization = schemas.find(schema => schema['@type'] === 'Organization');
assert.equal(organization.contactPoint.email, 'comercial@praia.digital');
assert.equal(organization.contactPoint.telephone, undefined);
console.log('Contact/cases: no-JS isolation, simulated email draft, contextual choices, optional payment, reset/history, labels, anonymized real case and illustrative copy passed. No submissions.');
