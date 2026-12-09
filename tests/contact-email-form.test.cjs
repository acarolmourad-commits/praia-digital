const assert = require('node:assert/strict');
const {test} = require('node:test');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const vm = require('node:vm');

test('a migrated form prepares exactly one email with the reviewed fields', () => {
  const source = readFileSync(join(__dirname, '../js/contact-email-form.js'), 'utf8');
  const navigations = [], listeners = [];
  const action = 'mailto:comercial@praia.digital?subject=Interesse%20em%20Bertioga';
  const field = (name, value, type = 'text') => ({name, value, type, tagName: 'INPUT'});
  const form = {
    dataset: {},
    elements: [field('name', 'Ana & João'), field('city', 'Bertioga'), field('token', 'private', 'password'),
      {...field('desmarcado', 'não enviar', 'checkbox'), checked: false}],
    getAttribute: () => action,
    querySelector: () => null,
    addEventListener: (event, fn, capture) => {assert.equal(event, 'submit'); assert.equal(capture, true); listeners.push(fn);},
    append() {},
  };
  const ctx = vm.createContext({
    URL, document: {querySelectorAll: () => [form], getElementById: () => null, createElement: () => ({append() {}})},
    window: {location: {set href(url) {navigations.push(new URL(url));}}},
  });
  vm.runInContext(source, ctx);
  vm.runInContext(source, ctx);
  assert.equal(listeners.length, 1);
  assert.equal(navigations.length, 0);
  listeners[0]({preventDefault() {}, stopImmediatePropagation() {}});
  assert.equal(navigations.length, 1);
  const [draft] = navigations;
  assert.equal(draft.protocol, 'mailto:');
  assert.equal(draft.pathname, 'comercial@praia.digital');
  assert.equal(draft.searchParams.get('subject'), 'Interesse em Bertioga');
  assert.equal(draft.searchParams.get('body'), 'Nome: Ana & João\r\nCidade: Bertioga');
});


const {execFileSync} = require('node:child_process');
const root = join(__dirname, '..');

for (const [relative, title, intro] of [
  ['servicos/captacao.html', 'Captação Digital — Praia Digital',
    'Olá! Quero captação digital para divulgar meu imóvel.'],
  ['servicos/avaliacao.html', 'Avaliação de Imóveis — Praia Digital',
    'Olá! Quero avaliação de imóveis.'],
]) {
  test(relative + ' prepares the public quick inquiry with optional phone', () => {
    const raw = readFileSync(join(root, relative), 'utf8');
    const page = execFileSync('python3', ['-B', '-c', [
      'from pathlib import Path',
      'import sys',
      "sys.path.insert(0, 'scripts')",
      'from build_contact_email import transform',
      'path = Path(sys.argv[1])',
      "print(transform(path.read_text(encoding='utf-8'), path), end='')",
    ].join('\n'), relative], {cwd: root, encoding: 'utf8'});
    const quick = text => text.match(/<h2>Consulta rápida<\/h2>[\s\S]*?<\/script>/)?.[0];
    const block = quick(page);
    assert.ok(block, 'Quick inquiry exists in the Pages output');
    assert.equal(block, quick(raw), 'Quick inquiry is native to the source');
    const field = id => block.match(new RegExp('<(?:input|select)\\b[^>]*\\bid="' + id + '"[^>]*>'))?.[0];
    assert.match(field('consulta-nome'), /\brequired\b/);
    assert.match(field('consulta-cidade'), /\brequired\b/);
    assert.doesNotMatch(field('consulta-telefone'), /\brequired\b/);
    assert.match(field('consulta-telefone'), /\(opcional\)/);
    assert.match(block, /Abrir rascunho de e-mail/);
    const fallback = block.match(/id="consulta-email"\s+href="([^"]+)"/)[1];
    const subject = 'Contato — ' + title;
    assert.equal(new URL(fallback).searchParams.get('subject'), subject);

    // The existing, separate lead form still gets the ordinary deploy migration.
    const lead = page.match(/<form\b[^>]*\bid="leadForm"[^>]*>/)?.[0];
    assert.match(lead, /\bdata-pd-email-form\b/);
    assert.match(lead, /\baction="mailto:comercial@praia\.digital/);
    assert.match(page, /\/js\/contact-email-form\.js/);
    assert.doesNotMatch(page, /academy\.praia\.digital\/leads/);

    function simulate(nome, cidade, telefone) {
      const navigations = [], alerts = [], listeners = [];
      const values = {
        'consulta-rapida': {addEventListener(event, fn) {
          assert.equal(event, 'submit');
          listeners.push(fn);
        }},
        'consulta-nome': {value: nome},
        'consulta-cidade': {value: cidade},
        'consulta-telefone': {value: telefone},
        'consulta-email': {href: fallback},
      };
      // This VM has no browser, network, email application, or real property data.
      const context = vm.createContext({
        document: {getElementById: id => values[id]},
        window: {location: {set href(url) {navigations.push(new URL(url));}}},
        alert: message => alerts.push(message),
      });
      vm.runInContext(block.match(/<script>([\s\S]*?)<\/script>/)[1], context);
      assert.equal(listeners.length, 1);
      assert.equal(navigations.length, 0);
      let prevented = false;
      listeners[0]({preventDefault() {prevented = true;}});
      assert.equal(prevented, true);
      return {navigations, alerts};
    }

    const baseBody = [intro, 'Nome: Ana & João', 'Cidade: Bertioga'].join('\r\n');
    for (const [phone, expected] of [['', baseBody], ['  ', baseBody],
      [' +55 11 00000-0000 ', baseBody + '\r\nTelefone: +55 11 00000-0000']]) {
      const {navigations, alerts} = simulate(' Ana & João ', 'Bertioga', phone);
      assert.deepEqual(alerts, []);
      assert.equal(navigations.length, 1);
      const [draft] = navigations;
      assert.equal(draft.protocol, 'mailto:');
      assert.equal(draft.pathname, 'comercial@praia.digital');
      assert.equal(draft.searchParams.get('subject'), subject);
      assert.equal(draft.searchParams.get('body'), expected);
    }
    for (const [nome, cidade] of [['  ', 'Bertioga'], ['Ana', '']]) {
      assert.deepEqual(simulate(nome, cidade, ''), {
        navigations: [], alerts: ['Preencha nome e cidade.'],
      });
    }
  });
}
