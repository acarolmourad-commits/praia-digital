// Offline regression tests against the same navigation-built HTML that is deployed.
// Run build-navigation.py first, then NODE_PATH=... node tests/homepage-browser.cjs.
// Every browser request is intercepted; no external forms, payments or messages run.
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(process.env.HOMEPAGE_PREVIEW_ROOT || path.join(__dirname, '..'));
const output = path.resolve(process.env.HOMEPAGE_QA_OUTPUT || '/tmp/praia-homepage-qa');
const origin = 'https://praia.digital';
const results = [];
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.mjs': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };

async function offlineContext(browser, width, options = {}) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block', ...options });
  const sideEffects = [];
  await context.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (!['GET', 'HEAD'].includes(request.method())) {
      sideEffects.push(`${request.method()} ${url.origin}${url.pathname}`);
      return route.abort();
    }
    if (url.origin !== origin) {
      if (request.isNavigationRequest()) sideEffects.push(`External navigation: ${url.origin}${url.pathname}`);
      return route.abort();
    }
    let filename = path.resolve(root, '.' + decodeURIComponent(url.pathname));
    if (!filename.startsWith(root + path.sep) && filename !== root) return route.fulfill({ status: 403, body: 'Forbidden' });
    if (fs.existsSync(filename) && fs.statSync(filename).isDirectory()) filename = path.join(filename, 'index.html');
    if (!fs.existsSync(filename) || !fs.statSync(filename).isFile()) return route.fulfill({ status: 404, body: 'Not found' });
    return route.fulfill({ status: 200, contentType: mime[path.extname(filename)] || 'application/octet-stream', body: fs.readFileSync(filename) });
  });
  return { context, sideEffects };
}

async function followTopicWithKeyboard(page, link, path, description, focusSettleMs = 0) {
  assert.equal(await link.count(), 1, description + ': unique link');
  assert.equal(await link.getAttribute('href'), path, description + ': exact destination');
  await link.focus();
  let focused = await link.evaluate(el => el === document.activeElement);
  const focusDeadline = Date.now() + focusSettleMs;
  while (!focused && Date.now() < focusDeadline) {
    await new Promise(resolve => setTimeout(resolve, 50));
    focused = await link.evaluate(el => el === document.activeElement);
  }
  assert(focused, description + ': keyboard focus');
  const committed = [];
  const onNavigation = frame => { if (frame === page.mainFrame()) committed.push(frame.url()); };
  page.on('framenavigated', onNavigation);
  try {
    await Promise.all([
      page.waitForURL(origin + path, {waitUntil:'domcontentloaded'}),
      page.keyboard.press('Enter'),
    ]);
  } catch (error) {
    const state = await page.evaluate(() => document.readyState).catch(() => 'unavailable');
    throw new Error(`${description}: expected ${path}; current ${page.url()}; committed ${JSON.stringify(committed)}; document ${state}`, {cause:error});
  } finally {
    page.off('framenavigated', onNavigation);
  }
}

async function noOverflow(page, label) {
  const dimensions = await page.evaluate(() => ({ viewport: innerWidth, document: document.documentElement.scrollWidth, body: document.body.scrollWidth }));
  assert(dimensions.document <= dimensions.viewport + 1 && dimensions.body <= dimensions.viewport + 1,
    `${label} horizontal overflow: ${JSON.stringify(dimensions)}`);
}

async function academySamplesFromHome(page, width) {
  const route = '/education/ebooks/#catalogo';
  await page.goto(origin + '/', {waitUntil:'domcontentloaded'});
  const shortcut = page.locator('#home-academy-amostras').getByRole('link', {name:'Ler amostras grátis de e-books',exact:true});
  const classic = page.locator('a.topic-card#academy');
  assert.equal(await classic.getAttribute('href'), '/temas/academy.html');
  assert.equal(await shortcut.getAttribute('target'), null, 'uses the same tab');
  await noOverflow(page, 'home Academy discovery at ' + width + 'px');
  await followTopicWithKeyboard(page, shortcut, route, 'home → e-books');
  const heading = page.locator('#catalogo:target');
  await heading.waitFor({state:'visible'});
  assert.equal(await heading.innerText(), 'Escolha seu próximo assunto');
  const sample = page.locator('#primeiro-anuncio-airbnb summary');
  await sample.press('Enter');
  assert.equal(await page.locator('#primeiro-anuncio-airbnb details').evaluate(el => el.open), true);
  assert.match(await page.locator('#primeiro-anuncio-airbnb details p').innerText(), /^Exemplo fictício\./);
  await noOverflow(page, 'e-books from homepage at ' + width + 'px');
  await page.goBack({waitUntil:'domcontentloaded'});
  assert.equal(page.url(), origin + '/');
  await page.locator('#smartsearch #finalidade').waitFor({state:'visible'});
  console.log(`Home → e-books sample by keyboard (${width}px)`);
}

async function catalogGuideAnchorsFromHome(page, width, activeJs) {
  const topic = '/temas/aplicativos.html';
  const guide = '/apps/guia-de-uso.html';
  for (const [label, id, catalogPath, group] of [
    ['veja como encontrar a próxima ferramenta sem perder o objetivo', 'trocar-busca', '/apps/?objetivo=planejar#buscar-apps', 'grupo-planejar'],
    ['Veja como compartilhar o objetivo e guardar suas conferências', 'compartilhar-objetivo', '/apps/?objetivo=preparar#buscar-apps', 'grupo-preparar'],
  ]) {
    await page.goto(origin + '/', {waitUntil:'domcontentloaded'});
    await followTopicWithKeyboard(page, page.locator('a.topic-card#apps'), topic, 'home → tema de aplicativos');
    const shortcut = page.getByRole('link', {name:label, exact:true});
    await followTopicWithKeyboard(page, shortcut, guide + '#' + id, 'tema → seção ' + id);
    const section = page.locator('aside#' + id + ':target:focus');
    await section.waitFor({state:'visible'});
    const heading = section.getByRole('heading', {level:2});
    const measure = () => heading.evaluate(el => {
      const box = el.getBoundingClientRect();
      return {top:box.top,bottom:box.bottom,height:innerHeight,
        menu:document.querySelector('.pd-site-header')?.getBoundingClientRect().bottom ?? 0};
    });
    const visible = box => box.top >= box.menu && box.bottom <= box.height;
    let box = await measure();
    for (let i=0; !visible(box) && i<30; i++) {
      await new Promise(resolve => setTimeout(resolve,50));
      box = await measure();
    }
    assert(visible(box), `guia ${id} ${width}px (JS ${activeJs}): ${JSON.stringify(box)}`);
    await noOverflow(page, 'guide catalog anchor ' + id + ' at ' + width + 'px');
    await page.keyboard.press('Tab');
    assert.equal(await page.locator(':focus').getAttribute('href'), catalogPath, 'first Tab leads to the correct catalog group');
    await Promise.all([page.waitForURL(origin + catalogPath), page.keyboard.press('Enter')]);
    await page.locator('#buscar-apps:target').waitFor({state:'visible'});
    if (activeJs) {
      await page.waitForFunction(value => document.getElementById('app-goal').value === value, group);
    } else {
      assert(await page.locator('#' + group).isVisible(), 'static catalog retains the requested group');
    }
  }
  console.log(`Home → Guides’ named sections → correct catalog groups (${width}px, JS ${activeJs})`);
}

async function mongaguaAnnualExample(page, width) {
  const guide = '/blog/mongagua-rentabilidade-imoveis-2026.html';
  const roi = '/apps/simulador-roi-temporada/#roi-form-title';
  await page.goto(origin + guide, {waitUntil:'domcontentloaded'});
  await noOverflow(page, 'Mongaguá annual example');
  assert.equal(await page.locator('link[rel="canonical"]').getAttribute('href'), origin + guide);
  assert.equal(await page.locator('#pd-ads-inarticle').count(), 1);
  assert.match(await page.locator('.container').filter({has:page.getByRole('heading',{name:'Exemplo fictício: 40% ou 50% de ocupação?'})}).innerText(), /72 noites ocupadas.*R\$ 8\.100.*90 noites ocupadas.*R\$ 12\.375/s);
  const faqs = await page.locator('script[type="application/ld+json"]').allTextContents();
  const faq = faqs.map(JSON.parse).find(item=>item['@type']==='FAQPage');
  assert.equal(faq.mainEntity.length, 2);
  for (const entry of faq.mainEntity) {
    const h = page.getByRole('heading',{name:entry.name,exact:true});
    assert.equal(await h.evaluate(el=>el.nextElementSibling.innerText),entry.acceptedAnswer.text);
  }
  await followTopicWithKeyboard(page, page.getByRole('link', {name:'Abra o Simulador de ROI e reproduza os dois cenários',exact:true}), roi, 'Mongaguá → simulador de temporada');
  const heading = page.getByRole('heading',{name:'Monte seu cenário',exact:true});
  assert(await heading.evaluate(el => el===document.activeElement), 'ROI heading takes focus');
  await noOverflow(page, 'ROI calculator from Mongaguá');
  for (const [id,value] of Object.entries({valor:'300000',adr:'250',noites:'180',custos:'6000',plataforma:'5',iptu:'1000',cond:'2000',ir:'0'})) {
    await page.locator('#'+id).fill(value);
  }
  for (const [occupancy,nights,gross,balance] of [['40','72','18.000,00','8.100,00'],['50','90','22.500,00','12.375,00']]) {
    await page.locator('#ocup').fill(occupancy);
    await page.getByRole('button',{name:'Calcular rentabilidade',exact:true}).click();
    assert.equal(await page.locator('#rNoites').innerText(), nights + ' noites');
    assert((await page.locator('#rBruta').innerText()).endsWith(gross));
    assert((await page.locator('#rLiq').innerText()).endsWith(balance));
  }
  console.log(`${width}px: Mongaguá example reachable, 40%→72/R$8.100 and 50%→90/R$12.375 simulated`);
}

async function petFriendlyAnswerFirst(page, width, activeJs) {
  const guide = '/blog/guia-pet-friendly-riviera-sao-lourenco-bertioga-2026.html';
  await page.goto(origin + guide, {waitUntil:'domcontentloaded'});
  await noOverflow(page, 'Riviera com pets');
  const answer = page.getByRole('complementary', {name:'Resposta direta'});
  const toc = page.getByRole('navigation', {name:'Neste artigo'});
  assert.match(await answer.innerText(), /Antes de pagar pela hospedagem.*datas da sua reserva.*anúncio e o regulamento divergirem/);
  assert(await answer.evaluate(el => {
    const heading = document.getElementById('article-title');
    const index = document.querySelector('.pd-toc');
    const rect = el.getBoundingClientRect();
    return Boolean(heading.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) &&
      Boolean(el.compareDocumentPosition(index) & Node.DOCUMENT_POSITION_FOLLOWING) &&
      rect.top >= 0 && rect.bottom <= innerHeight;
  }), 'direct booking answer precedes the index and fits in the initial viewport');
  assert.equal(await toc.getByRole('link').count(), 9, 'all original index links remain');
  for (const [id, name] of [
    ['hospedagem', 'Como confirmar uma hospedagem pet friendly'],
    ['mensagem', 'Mensagem para confirmar as condições antes da reserva'],
  ]) {
    const link = toc.getByRole('link', {name,exact:true});
    assert.equal(await link.count(), 1, name + ': unique link');
    assert.equal(await link.getAttribute('href'), '#' + id, name + ': original same-page href');
    await link.focus();
    assert(await link.evaluate(el => el === document.activeElement), name + ': link focused');
    await Promise.all([page.waitForURL(origin + guide + '#' + id), page.keyboard.press('Enter')]);
    const heading = page.getByRole('heading', {name,exact:true});
    const visibleAndFocused = () => heading.evaluate(el => {
      const rect = el.getBoundingClientRect();
      const header = document.querySelector('.pd-site-header')?.getBoundingClientRect().bottom ?? 0;
      return document.activeElement === el && rect.top >= header - 1 && rect.bottom <= innerHeight;
    });
    const deadline = Date.now() + 3000;
    let reached = await visibleAndFocused();
    while (!reached && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 50));
      reached = await visibleAndFocused();
    }
    assert(reached, name + ': destination focused and completely visible');
  }
  console.log(`${width}px: Riviera pets direct answer before index, both booking anchors keyboard focused (JS ${activeJs})`);
}

async function guideObjectivesFocusFromHome(page, width, activeJs) {
  const routes = [
    ['Planejar a compra', 'comprar', 'Planejar antes de escolher', 'Comparador de cidades', '/apps/comparador-cidades/'],
    ['Comparar temporada e aluguel anual', 'locar', 'Compare o mesmo período', 'Simulador de ROI de temporada', '/apps/simulador-roi-temporada/'],
    ['Preparar e revisar anúncios', 'anunciar', 'Uma ficha, versões consistentes', 'Oficina de IA', '/apps/oficina-ia-imobiliaria/'],
    ['Precificar e simular descontos', 'vender', 'Confira custos antes da margem', 'Calculadora de precificação Shopee e TikTok Shop', '/apps/calculadora-precificacao-shopee/'],
  ];
  for (const [label, id, title, firstLink, href] of routes) {
    const path = '/apps/guia-de-uso.html#' + id;
    await page.goto(origin + '/', {waitUntil:'domcontentloaded'});
    const nav = page.getByRole('navigation', {name:'Roteiros dos aplicativos por objetivo', exact:true});
    const link = nav.getByRole('link', {name:label, exact:true});
    await followTopicWithKeyboard(page, link, path, 'home → roteiro ' + id);
    const section = page.locator('section#' + id + ':target');
    const heading = section.getByRole('heading', {name:title, exact:true});
    assert.equal(await section.getAttribute('aria-labelledby'), await heading.getAttribute('id'));
    const measure = () => heading.evaluate(el => {
      const box = el.getBoundingClientRect();
      return {top:box.top,bottom:box.bottom,height:innerHeight,
        menu:document.querySelector('.pd-site-header')?.getBoundingClientRect().bottom ?? 0,
        focused:el.closest('.guide-route') === document.activeElement};
    });
    const visible = b => b.focused && b.top >= b.menu && b.bottom <= b.height;
    let box = await measure();
    for (let i=0; !visible(box) && i<30; i++) {
      await new Promise(resolve => setTimeout(resolve,50));
      box = await measure();
    }
    assert(visible(box), `roteiro ${id} ${width}px (JS ${activeJs}): ${JSON.stringify(box)}`);
    const first = section.getByRole('link').first();
    assert.equal(await first.innerText(), firstLink);
    assert.equal(await first.getAttribute('href'), href);
    await page.keyboard.press('Tab');
    assert(await first.evaluate(el => el === document.activeElement), `primeiro Tab no roteiro ${id}`);
    await noOverflow(page, `roteiro ${id} em ${width}px`);
    if (id === 'anunciar') {
      const title = section.getByRole('heading',{name:'Texto revisado: a liberação vale para quais canais?',exact:true});
      const exercise = title.locator('xpath=..');
      assert.match(await exercise.innerText(), /Exercício fictício.*site autorizado, publicação ainda não conferida.*canal de reservas aguardando aprovação.*reabra a página pública/s);
      const reviewer = exercise.getByRole('link',{name:'conferência por acomodação do Revisor de anúncios',exact:true});
      await followTopicWithKeyboard(page, reviewer, '/apps/revisor-anuncios/#conferencia-hospedagem', 'aprovação por canal → Revisor');
      const reviewerTarget = page.locator('#conferencia-hospedagem:target');
      await reviewerTarget.getByRole('heading',{name:'Conferência por acomodação',exact:true}).waitFor({state:'visible'});
      assert.equal(await reviewerTarget.getByLabel('Pendências e próximo passo',{exact:true}).inputValue(), '');
      assert(await reviewerTarget.locator('#accommodation-result').isHidden());
    }
  }
  console.log(`PASS: ${width}px — quatro roteiros da home: título, foco nativo e primeiro Tab (JS ${activeJs})`);
}

async function rentalComparisonFromHome(page, width, activeJs = true) {
  await page.goto(origin + '/', {waitUntil:'domcontentloaded'});
  const nav = page.getByRole('navigation', {name:'Roteiros dos aplicativos por objetivo', exact:true});
  const link = nav.getByRole('link', {name:'Comparar temporada e aluguel anual', exact:true});
  assert(await link.isVisible());
  await noOverflow(page, `roteiros de aplicativos ${width}px`);
  await followTopicWithKeyboard(page, link, '/apps/guia-de-uso.html#locar', 'home → roteiro de locação');
  const section = page.locator('#locar:target');
  const heading = section.getByRole('heading', {name:'Compare o mesmo período', exact:true});
  await heading.waitFor({state:'visible'});
  const comparison = section.locator(':scope > .guide-steps').getByRole('link', {name:'Temporada ou aluguel anual', exact:true});
  assert.match(await comparison.locator('xpath=..').innerText(), /no mesmo mês e para o mesmo imóvel/);
  await followTopicWithKeyboard(page, comparison, '/apps/temporada-ou-anual/', 'roteiro → comparador');
  await page.getByRole('heading', {level:1, name:/Temporada ou Aluguel Anual/}).waitFor({state:'visible'});
  console.log(`PASS: ${width}px — home → roteiro de locação → comparador por teclado (JS ${activeJs ? 'on' : 'off'})`);
}

async function distinguishRentalOutputsFromHome(page, width, activeJs) {
  await page.goto(origin + '/', {waitUntil:'domcontentloaded'});
  const shortcut = page.getByRole('link', {name:'Veja os aplicativos por objetivo no catálogo', exact:true});
  await followTopicWithKeyboard(page, shortcut, '/apps/#objetivos-apps', 'home → catálogo de aplicativos');
  const rental = page.locator('.pd-network-journey li').filter({hasText:'Simulador de ROI de Temporada'});
  assert.equal(await rental.innerText(),
    'Simulador de ROI de Temporada: simule o retorno anual com suas premissas. Temporada ou Anual: compare o saldo mensal das duas modalidades.');
  await noOverflow(page, 'distinção entre saldo mensal e ROI anual ' + width);
  const annual = rental.getByRole('link', {name:'Simulador de ROI de Temporada', exact:true});
  await followTopicWithKeyboard(page, annual, '/apps/simulador-roi-temporada/', 'catálogo → retorno anual');
  await page.getByRole('heading', {level:1, name:'Simulador de ROI de aluguel por temporada', exact:true}).waitFor({state:'visible'});
  await page.goBack({waitUntil:'domcontentloaded'});
  await page.waitForURL(origin + '/apps/#objetivos-apps');
  const monthly = rental.getByRole('link', {name:'Temporada ou Anual', exact:true});
  await followTopicWithKeyboard(page, monthly, '/apps/temporada-ou-anual/', 'catálogo → saldo mensal');
  await page.getByRole('heading', {level:1, name:/Temporada ou Aluguel Anual/}).waitFor({state:'visible'});
  console.log(`PASS: ${width}px — home → catálogo → saldo mensal e retorno anual por teclado (JS ${activeJs ? 'on' : 'off'})`);
}

async function practicalListingRouteFromHome(page, width) {
  const route = '/cases/rede-aplicativos-praia-digital.html#aplicacao';
  await page.goto(origin + '/', {waitUntil:'domcontentloaded'});
  const link = page.getByRole('link', {name:'Prepare e revise um anúncio de imóvel', exact:true});
  assert.match(await link.locator('xpath=..').innerText(), /^Roteiro em três etapas:/);
  await followTopicWithKeyboard(page, link, route, 'home → roteiro em três etapas');
  const heading = page.locator('h2#aplicacao:target');
  assert.equal(await heading.innerText(), 'Uma aplicação prática');
  const readPosition = () => heading.evaluate(el => {
    const box = el.getBoundingClientRect();
    return {top:box.top,bottom:box.bottom,height:innerHeight,
      menu:document.querySelector('.pd-site-header')?.getBoundingClientRect().bottom ?? 0,
      focused:el === document.activeElement};
  });
  const ready = box => box.focused && box.top >= box.menu && box.bottom <= box.height;
  let box = await readPosition();
  for (let i=0; !ready(box) && i<30; i++) {
    await new Promise(resolve => setTimeout(resolve,50));
    box = await readPosition();
  }
  assert(ready(box), `roteiro de aplicação ${width}px: ${JSON.stringify(box)}`);
  const steps = page.locator('section[aria-labelledby="aplicacao"] > ol');
  const links = steps.getByRole('link');
  assert.deepEqual(await links.evaluateAll(items => items.map(el => el.getAttribute('href'))), [
    '/apps/oficina-ia-imobiliaria/', '/apps/revisor-anuncios/', '/apps/relatorio-imovel/',
  ]);
  await page.keyboard.press('Tab');
  assert(await links.first().evaluate(el => el === document.activeElement), 'primeiro Tab: Oficina de IA');
  await followTopicWithKeyboard(page, links.first(), '/apps/oficina-ia-imobiliaria/', 'roteiro → Oficina de IA');
  await page.getByRole('heading', {level:1, name:/Da ficha do imóvel/}).waitFor({state:'visible'});
}

async function listingPreparationFromHome(page, width, activeJs) {
  await page.goto(origin + '/', {waitUntil:'domcontentloaded'});
  const nav = page.getByRole('navigation', {name:'Roteiros dos aplicativos por objetivo', exact:true});
  assert.deepEqual(await nav.getByRole('link').allTextContents(), [
    'Planejar a compra', 'Comparar temporada e aluguel anual',
    'Preparar e revisar anúncios', 'Precificar e simular descontos',
  ]);
  const listing = nav.getByRole('link', {name:'Preparar e revisar anúncios', exact:true});
  await noOverflow(page, `roteiros para anúncios ${width}px`);
  await followTopicWithKeyboard(page, listing, '/apps/guia-de-uso.html#anunciar', 'home → preparar e revisar anúncios');
  const section = page.locator('#anunciar:target');
  await section.getByRole('heading', {name:'Uma ficha, versões consistentes', exact:true}).waitFor({state:'visible'});
  const steps = section.locator(':scope > .guide-steps');
  const briefing = steps.getByRole('link', {name:'Oficina de IA', exact:true});
  assert.match(await briefing.locator('xpath=..').innerText(), /informação confirmada/);
  await followTopicWithKeyboard(page, briefing, '/apps/oficina-ia-imobiliaria/', 'guia → preparar briefing');
  await page.getByRole('heading', {level:1, name:/Da ficha do imóvel/}).waitFor({state:'visible'});
  await page.goBack({waitUntil:'domcontentloaded'});
  await page.waitForURL(origin + '/apps/guia-de-uso.html#anunciar');
  const review = steps.getByRole('link', {name:'Revisor de anúncios', exact:true});
  assert.match(await review.locator('xpath=..').innerText(), /da ficha e de duas versões/);
  await followTopicWithKeyboard(page, review, '/apps/revisor-anuncios/', 'guia → comparar versões');
  await page.getByRole('heading', {level:1, name:'Revisor de anúncios imobiliários', exact:true}).waitFor({state:'visible'});
  await page.goBack({waitUntil:'domcontentloaded'});
  await page.waitForURL(origin + '/apps/guia-de-uso.html#anunciar');
  const comparison = section.locator('#revisao-em-duas-etapas');
  const exercise = comparison.locator('#venda-e-locacao-status-separados + p');
  assert.match(await exercise.innerText(), /Exercício fictício:.*locação mensal pausada e venda a confirmar.*uma modalidade por vez.*não consulta disponibilidade, não atualiza anúncios e não confirma negociação/s);
  const previous = comparison.getByRole('link',{name:'Relatório do imóvel',exact:true});
  const localReview = exercise.getByRole('link',{name:'Revisor de anúncios',exact:true});
  await previous.focus();
  await page.keyboard.press('Tab');
  assert(await localReview.evaluate(el => el===document.activeElement), 'Tab reaches the distinct-modalities exercise link');
  const shortcutPath = '/apps/guia-de-uso.html#venda-e-locacao-status-separados';
  await page.goto(origin + '/#destaques-titulo', {waitUntil:'domcontentloaded'});
  const homeShortcut = page.getByRole('link', {name:'Veja como registrar a venda separadamente',exact:true});
  assert.match(await homeShortcut.locator('xpath=..').innerText(), /Locação mensal pausada\? Veja como registrar a venda separadamente/);
  await followTopicWithKeyboard(page, homeShortcut, shortcutPath, 'home → situação por modalidade');
  const targetTitle = page.locator('h4#venda-e-locacao-status-separados:target:focus');
  await targetTitle.waitFor({state:'visible'});
  assert.equal(await targetTitle.innerText(), 'A locação foi pausada. E a venda?');
  const measureStatus = () => targetTitle.evaluate(h => {
    const r=h.getBoundingClientRect();
    return {top:r.top,bottom:r.bottom,menu:document.querySelector('.pd-site-header').getBoundingClientRect().bottom,viewport:innerHeight};
  });
  const visible = b => b.top >= b.menu && b.bottom <= b.viewport;
  let bounds = await measureStatus();
  for (let i=0; i<30 && !visible(bounds); i++) {
    await new Promise(resolve => setTimeout(resolve, 50));
    bounds = await measureStatus();
  }
  assert(visible(bounds), `modalidades ${width}px (JS ${activeJs}): ${JSON.stringify(bounds)}`);
  const exerciseLink = page.locator('#venda-e-locacao-status-separados + p').getByRole('link',{name:'Revisor de anúncios',exact:true});
  await page.keyboard.press('Tab');
  assert(await exerciseLink.evaluate(el => el===document.activeElement), 'primeiro Tab a partir do exercício chega ao Revisor');
  await noOverflow(page, 'guia das modalidades ' + width);
  await followTopicWithKeyboard(page, exerciseLink, '/apps/revisor-anuncios/#input-heading', 'exercício de modalidades → Revisor');
  await page.getByRole('heading',{name:'Ficha e versões do anúncio',exact:true}).and(page.locator('#input-heading:target')).waitFor({state:'visible'});
  assert.equal(await page.locator('#confirmed').isChecked(), false);
  assert.equal(await page.locator('#property').inputValue(), '');
  await noOverflow(page, 'Revisor das modalidades ' + width);
  console.log(`${width}px: Home → exercício de venda e locação mensal → Revisor, título visível, primeiro Tab e nada transferido (JS ${activeJs}) ${JSON.stringify(bounds)}`);
  console.log(`${width}px: Guia → ficha do Revisor, locação pausada e venda a confirmar sem suposição (JS ${activeJs})`);
  console.log(`PASS: ${width}px — home → guia de anúncios → Oficina e Revisor por teclado (JS ${activeJs ? 'on' : 'off'})`);
}

async function familyCapacityFromGuide(page, width, activeJs) {
  const path = '/apps/guia-de-uso.html#capacidade-da-familia-a-confirmar';
  await page.goto(origin + path, {waitUntil:'domcontentloaded'});
  const heading = page.locator('#capacidade-da-familia-a-confirmar:target:focus');
  assert.equal(await heading.innerText(), '“Até quatro” inclui as crianças?');
  await noOverflow(page, 'family capacity guide');
  const aside = page.locator('#conferencia-reservas');
  const question = 'O limite de quatro inclui todos os hóspedes, inclusive crianças?';
  assert.match(await aside.innerText(), /Exercício fictício:.*até quatro hóspedes no total.*até quatro adultos, crianças à parte.*deixe a capacidade desmarcada.*fonte e a data de cada texto/s);
  assert.equal(await aside.locator('q').filter({hasText:question}).count(), 1);
  const review = aside.getByRole('link', {name:'lista de conferência por acomodação do Revisor',exact:true});
  await followTopicWithKeyboard(page, review, '/apps/revisor-anuncios/#conferencia-hospedagem', 'guide → confirm family capacity');
  const target = page.locator('#conferencia-hospedagem:target');
  const box = target.getByRole('checkbox', {name:'A capacidade e os serviços incluídos correspondem à categoria e à oferta consultadas.',exact:true});
  const notes = target.getByRole('textbox',{name:'Pendências e próximo passo',exact:true});
  assert.equal(await box.isChecked(), false);
  assert.equal(await notes.inputValue(), '');
  if (activeJs) {
    await notes.fill(question);
    await target.getByRole('button',{name:'Gerar resumo da acomodação',exact:true}).press('Enter');
    const result = target.locator('#accommodation-result');
    await result.waitFor({state:'visible'});
    const summary = await result.getByRole('textbox',{name:'Resumo da conferência manual',exact:true}).inputValue();
    assert(summary.includes(question), 'only a manually entered fictitious question appears');
    assert.equal(await box.isChecked(), false, 'an open question never marks capacity verified');
  }
  await noOverflow(page, 'family capacity review');
  console.log(`${width}px: family capacity example → manual Revisor question, no checked capacity (JS ${activeJs})`);
}

async function appreciationHandoff(page, width, activeJs = true) {
  await page.goto(origin + '/apps/guia-de-uso.html#comprar');
  const route = page.locator('#comprar:target').getByRole('link', {name:'Valorização projetada',exact:true});
  await followTopicWithKeyboard(page, route, '/apps/calculadora-valorizacao/', 'Guia → projeção de valor');
  const sample = {price:'470000', rate:'-5', years:'4'};
  let gross;
  if (activeJs) {
    await page.locator('#valor').fill(sample.price);
    await page.locator('#taxa').fill(sample.rate);
    await page.locator('#anos').fill(sample.years);
    await page.getByRole('button', {name:'Projetar cenários',exact:true}).press('Enter');
    await page.locator('#vfImo').waitFor({state:'visible'});
    gross = (await page.locator('#vfImo').innerText()).replace(/[^\d,]/g, '');
    assert.match(gross, /\d+,\d{2}/);
  }
  const link = page.getByRole('link', {name:'abra o campo de valorização em Alugar ou Comprar',exact:true});
  assert.match(await link.locator('xpath=..').innerText(), /mesmo horizonte em anos \(não o prazo do financiamento\).*taxa efetiva anual, não a variação acumulada em reais/);
  await followTopicWithKeyboard(page, link, '/apps/alugar-ou-comprar/#valoriz', 'projeção → hipótese anual');
  const rate = page.getByLabel('Valorização anual do imóvel (%)', {exact:true});
  await rate.waitFor({state:'visible'});
  assert(await rate.evaluate(el => el === document.activeElement && el.matches(':target')));
  assert.equal(await rate.inputValue(), await rate.getAttribute('value'), 'link does not transfer the scenario');
  if (activeJs) {
    await page.locator('#valor').fill(sample.price);
    await page.getByLabel('Horizonte da comparação (anos)', {exact:true}).fill(sample.years);
    await rate.fill(sample.rate);
    await page.getByRole('button', {name:'Comparar patrimônios',exact:true}).press('Enter');
    await page.getByText('Acompanhar patrimônio ano a ano', {exact:true}).press('Enter');
    const row = page.locator('#yearly-body tr').last();
    assert.equal(await row.locator('th').innerText(), sample.years);
    assert.equal((await row.locator('td').first().innerText()).replace(/[^\d,]/g, ''), gross);
  }
  await noOverflow(page, 'valorização → comparação patrimonial ' + width);
}

async function acquisitionCostsFromHome(page, width, activeJs) {
  const source = '/apps/custo-de-compra/#valor';
  await page.goto(origin + '/');
  const routes = page.locator('details.home-app-more');
  assert.equal(await routes.getAttribute('open'), null);
  await routes.locator('summary').press('Enter');
  const purchase = routes.locator('ul[aria-labelledby="home-paths-compra"]');
  const costs = purchase.getByRole('link', {name:'Some os custos de compra informados',exact:true});
  const description = await costs.locator('xpath=..').innerText();
  assert.equal(await costs.getAttribute('aria-describedby'), 'home-itbi-fontes');
  assert.equal(await purchase.locator('#home-itbi-fontes').innerText(), '(ITBI e cartório, por exemplo; veja no app o guia com fontes oficiais de Santos e Bertioga)');
  assert.match(description, /Se a mesma reserva cobre a entrada e as despesas de fechamento, desconte os custos confirmados e informe só o saldo destinado à entrada no Planejador\. Deixe despesas desconhecidas pendentes\./);
  assert.match(description, /use a proporção dos custos, sem incluir a entrada.*estimar a renda em outra aba sem perder o orçamento/s);
  await noOverflow(page, `home → custos e renda ${width}px`);
  await followTopicWithKeyboard(page, costs, source, `home → orçamento de compra ${width}px`);
  const reference = page.locator('#valor:target:focus');
  await reference.waitFor({state:'visible'});
  assert.equal(await reference.inputValue(), '');
  const result = page.locator('#res');
  const button = page.getByRole('button', {name:'Somar custos informados', exact:true});
  const notice = page.locator('#valor + #calculo-indisponivel');
  assert(await result.isHidden(), 'landing does not calculate');
  if (activeJs) {
    await notice.waitFor({state:'hidden'});
    assert(await button.isEnabled());
  } else {
    assert(await button.isDisabled());
    await notice.waitFor({state:'visible'});
    assert.match(await notice.innerText(), /Ative JavaScript para calcular.*anote os valores separadamente/s);
  }
  const bounds = () => page.evaluate(() => {
    const field = document.getElementById('valor');
    const input = field.getBoundingClientRect();
    const message = document.getElementById('calculo-indisponivel').getBoundingClientRect();
    const header = document.querySelector('.pd-site-header');
    const headerBox = header?.getBoundingClientRect();
    const toggleBox = header?.querySelector('.pd-site-toggle')?.getBoundingClientRect();
    return {fieldTop:input.top, fieldBottom:input.bottom, noticeTop:message.top, noticeBottom:message.bottom,
      headerBottom:headerBox?.bottom ?? null, headerWidth:headerBox?.width ?? null, toggleWidth:toggleBox?.width ?? null,
      viewport:innerHeight, scrollY, scrollMargin:getComputedStyle(field).scrollMarginTop,
      focus:field === document.activeElement, target:field.matches(':target')};
  });
  const visibleAtLanding = b => b.focus && b.target && b.headerBottom !== null
    && b.fieldTop >= b.headerBottom - 1 && b.fieldBottom <= b.viewport
    && (activeJs || (b.noticeTop >= b.fieldBottom - 1 && b.noticeBottom <= b.viewport))
    && (width > 390 || (b.toggleWidth > 0 && b.toggleWidth < b.headerWidth / 2));
  let geometry = await bounds();
  for (let i = 0; i < 20 && !visibleAtLanding(geometry); i++) {
    await new Promise(resolve => setTimeout(resolve, 50));
    geometry = await bounds();
  }
  assert(visibleAtLanding(geometry), `${width}px fragment landing (JS ${activeJs}): ${JSON.stringify(geometry)}`);
  if (!activeJs) {
    for (const selector of ['#itbi', 'a[href="/blog/itbi-registro-imoveis-santos-guaruja-bertioga-2026.html#itbi-por-municipio"]', '#escritura', '#registro', '#banco', '#outros']) {
      await page.keyboard.press('Tab');
      assert.equal(await page.locator(selector + ':focus').count(), 1, 'native field and link order: ' + selector);
    }
    await page.keyboard.press('Enter');
    assert(await result.isHidden());
    await page.keyboard.press('Tab');
    assert(await page.locator('a:focus').count(), 'Tab skips calculation while unavailable');
    assert.equal(page.url(), origin + source);
  }
  console.log(`${width}px: Home → Custos de Compra: foco de entrada e estado do cálculo (JS ${activeJs}); campo ${geometry.fieldTop}px, cabeçalho ${geometry.headerBottom}px`);
  return source;
}

async function openOfficialItbiGuide(page, width, activeJs) {
  const source = page.url();
  const target = '/blog/itbi-registro-imoveis-santos-guaruja-bertioga-2026.html#itbi-por-municipio';
  const link = page.getByRole('link', {name:'Veja onde conferir o ITBI por município (abre em nova aba)', exact:true});
  assert.equal(await page.locator('a[href="' + target + '"]').count(), 1);
  assert.equal(await link.getAttribute('href'), target);
  assert.equal(await link.getAttribute('target'), '_blank');
  assert.equal(await link.getAttribute('rel'), 'noopener noreferrer');
  await page.locator('#itbi').focus();
  await page.keyboard.press('Tab');
  assert(await link.evaluate(el => el === document.activeElement), 'the ITBI link is next in native Tab order');
  const [guide] = await Promise.all([page.waitForEvent('popup'), page.keyboard.press('Enter')]);
  try {
    await guide.waitForURL(origin + target);
    const heading = guide.locator('#itbi-por-municipio:target');
    await heading.waitFor({state:'visible'});
    assert.equal(await heading.textContent(), '2) Onde consultar o ITBI em Guarujá, Bertioga e Santos');
    const geometry = () => heading.evaluate(el => {
      const box = el.getBoundingClientRect();
      return {top:box.top,bottom:box.bottom,header:document.querySelector('.pd-site-header')?.getBoundingClientRect().bottom ?? 0,
        viewport:innerHeight,focus:el===document.activeElement};
    });
    const fits = box => box.focus && box.top >= box.header && box.bottom <= box.viewport;
    let position = await geometry();
    for (let i=0; i<30 && !fits(position); i++) {
      await new Promise(resolve=>setTimeout(resolve,50));
      position = await geometry();
    }
    assert(fits(position), `ITBI heading focus and geometry ${width}px (JS ${activeJs}): ${JSON.stringify(position)}`);
    const official = heading.locator('xpath=following-sibling::ul[1]');
    assert.deepEqual(await official.getByRole('link').evaluateAll(links => links.map(a => [a.textContent,a.getAttribute('href')])), [
      ['Guia de ITBI no portal municipal SCIM', 'https://scim.guaruja.sp.gov.br/mctm_isti/add'],
      ['página do serviço na Carta de Serviços', 'https://cartadeservicos.bertioga.sp.gov.br/guiafacil/pesquisa-publica/servicos/266'],
      ['perguntas frequentes da Prefeitura', 'https://www.bertioga.sp.gov.br/itbi-perguntas-e-respostas'],
      ['página de ITBI da Prefeitura', 'https://www.santos.sp.gov.br/?q=content%2Fitbi'],
    ]);
    assert.equal(new URL(guide.url()).search, '', 'no values in the guide URL');
    assert(await guide.evaluate(() => window.opener === null && document.referrer === ''));
    await noOverflow(guide, `guia de ITBI com fontes municipais ${width}px`);
  } finally { await guide.close(); }
  await page.bringToFront();
  assert.equal(page.url(), source);
}

async function rivieraAccessFromBuyerTopic(page, width, activeJs = true) {
  const themePath = '/temas/encontrar-imovel.html';
  const guidePath = '/blog/como-chegar-na-riviera-de-sao-lourenco-rotas-dicas-2026.html';
  const section = page.locator('#imoveis');
  const checklist = section.getByRole('link',{name:'Veja o que observar na visita com o Checklist de Vistoria',exact:true});
  const guide = section.getByRole('link',{name:'guia de acesso à Riviera',exact:true});
  assert.equal(await page.locator('a[href="' + guidePath + '"]').count(),1);
  assert.match(await guide.locator('xpath=..').innerText(),/Vai visitar um imóvel na Riviera\?.*rotas e canais oficiais de pedágio/s);
  await checklist.focus();
  assert(await checklist.evaluate(a=>a===document.activeElement));
  await page.keyboard.press('Tab');
  assert(await guide.evaluate(a=>a===document.activeElement && a.matches(':focus-visible')));
  await followTopicWithKeyboard(page, guide, guidePath, 'tema de busca → guia de acesso à Riviera');
  assert.equal(await page.locator('h1').innerText(),'Como chegar na Riviera de São Lourenço — Rotas e dicas 2026');
  const cnl = page.getByRole('link',{name:'portal oficial de pedágio eletrônico da CNL',exact:true});
  assert.equal(await cnl.getAttribute('href'),'https://novolitoral.com.br/pedagio-eletronico/');
  await page.locator('#pedagio-saida-transicao-2026').getByRole('heading',{name:/Siga Fácil na Anchieta–Imigrantes/}).waitFor({state:'visible'});
  await page.goto(origin + themePath, {waitUntil:'domcontentloaded'});
  console.log(`${width}px: tema de busca → Checklist antes do guia de acesso por teclado (JS ${activeJs})`);
}

async function officeBriefingFromHome(page, width, activeJs = true) {
  const homePath = origin + '/';
  const entry = '/apps/oficina-ia-imobiliaria/#listing-title';
  await page.goto(homePath);
  const service = page.locator('#home-automacao-imobiliarias a');
  assert.equal(await service.count(), 1, 'the service callout remains separate');
  assert.equal(await service.getAttribute('href'), '/servicos/ia-para-imobiliarias.html');
  const example = page.getByRole('link', {name:'compare o Revisor gratuito e a automação sob proposta em um exemplo fictício', exact:true});
  const office = page.locator('#home-oficina-briefing').getByRole('link', {name:'Monte o briefing na Oficina gratuita', exact:true});
  assert.equal(await page.locator('a[href="'+entry+'"]').count(), 1);
  await example.focus();
  await page.keyboard.press('Tab');
  assert(await office.evaluate(el => el === document.activeElement && el.matches(':focus-visible')), 'next Tab reaches the free tool');
  await followTopicWithKeyboard(page, office, entry, 'home → briefing gratuito');
  await checkBriefingTitleAndFocus(page, 'listing-title');
  const form = page.locator('form#listing');
  const first = form.getByLabel('Tipo do imóvel', {exact:true});
  for (const field of ['tipo','cidade','finalidade']) assert.equal(await form.locator('input[name="'+field+'"]').inputValue(), '');
  assert.equal(new URL(page.url()).search, '', 'the link passes no form data');
  if (activeJs) {
    await form.locator('input[name="tipo"]:enabled').waitFor({state:'visible'});
    await page.keyboard.press('Tab');
    assert(await first.evaluate(el=>el === document.activeElement), 'first Tab reaches the empty briefing form');
  } else {
    assert(await first.isDisabled());
    assert(await form.getByRole('button', {name:'Montar briefing e prompt', exact:true}).isDisabled());
    await page.getByText(/Ative o JavaScript para usar a oficina/).waitFor({state:'visible'});
  }
  await noOverflow(page, `Oficina aberta pela home ${width}px (JS ${activeJs})`);
  console.log(`${width}px: home → Oficina gratuita com foco, sem dados preenchidos (JS ${activeJs})`);
}

async function appExamplesLayoutFromHome(page, width, activeJs = true) {
  await page.goto(origin + '/');
  const card = page.locator('article.highlight').filter({has:page.getByRole('heading', {name:'Da simulação à próxima decisão', exact:true})});
  const topics = card.getByRole('list', {name:'Exemplos por assunto', exact:true});
  const names = ["Visita e vistoria","Preparação do anúncio","Rede ASF","Capacidade na hospedagem","Renda para financiar","Móveis nas fotos"];
  assert.deepEqual(await topics.getByRole('heading', {level:4}).allTextContents(), names);
  const ax = await topics.ariaSnapshot();
  for (const name of names) assert(ax.includes('heading "' + name + '" [level=4]'), name + ': exposed as a heading');
  const rows = topics.getByRole('listitem');
  assert.equal(await rows.count(), names.length);
  const visit = rows.filter({has:page.getByRole('heading',{name:'Visita e vistoria',exact:true})});
  const phases = await visit.locator('p').evaluateAll(nodes => nodes.map(p => ({
    label:p.querySelector('strong')?.textContent,
    links:[...p.querySelectorAll('a')].map(a=>a.getAttribute('href')),
    top:p.getBoundingClientRect().top,bottom:p.getBoundingClientRect().bottom
  })));
  assert.deepEqual(phases.map(({label,links})=>[label,links]),[
    ['Antes e durante a visita.',['/ferramentas/assistente-virtual.html#buyer-visit','/apps/checklist-vistoria/#groups','/apps/relatorio-imovel/#evidencias-da-visita']],
    ['Depois da visita.',['/cases/rede-aplicativos-praia-digital.html#relatorio-voltar-da-previa','/apps/guia-de-uso.html#encaminhar-perguntas','/apps/checklist-vistoria/#pendencias-da-vistoria','/apps/guia-de-uso.html#vistoria-para-relatorio','/apps/guia-de-uso.html#retorno-parcial-da-vistoria','/apps/relatorio-imovel/#pauta-de-retorno']]
  ]);
  assert(phases[1].top-phases[0].bottom >= 6, 'the two inspection stages have a visible gap at ' + width + 'px');
  const boxes = await rows.evaluateAll(items => items.map(item => {
    const title = item.querySelector('h4').getBoundingClientRect();
    const copy = item.querySelector('p').getBoundingClientRect();
    const row = item.getBoundingClientRect();
    return {rowTop:row.top, rowEnd:row.bottom, titleEnd:title.bottom, copyStart:copy.top,
      divider:parseFloat(getComputedStyle(item).borderTopWidth)};
  }));
  assert(boxes.every((box, i) => box.titleEnd <= box.copyStart && box.divider > 0
    && (i===0 || box.rowTop >= boxes[i-1].rowEnd-1)), 'headings and text have separate rows and visible dividers');
  await card.getByRole('link', {name:'Abrir guia de uso dos apps', exact:true}).focus();
  for (const link of await topics.getByRole('link').all()) {
    await page.keyboard.press('Tab');
    assert(await link.evaluate(a => a === document.activeElement), 'example link order matches the visible groups');
  }
  const collapsed = card.locator('details.home-app-more');
  assert.equal(await collapsed.getAttribute('open'), null);
  await page.keyboard.press('Tab');
  assert(await collapsed.locator('summary').evaluate(summary => summary === document.activeElement));
  await noOverflow(page, 'home app examples ' + width + 'px, JS ' + activeJs);
  console.log(`${width}px: seis tópicos da home separados na árvore de acessibilidade, ordem de Tab preservada (JS ${activeJs})`);
  const furniture = rows.filter({has:page.getByRole('heading',{name:'Móveis nas fotos',exact:true})});
  const photoPath = '/servico-fotografia-edicao.html';
  const photos = furniture.getByRole('link',{name:'O que avaliar nas imagens',exact:true});
  assert.equal(await page.locator('a[href="'+photoPath+'"]').count(),1);
  assert.match(await furniture.innerText(), /Móveis na foto não são garantia de inclusão.*origem e as autorizações pendentes no Relatório do imóvel/s);
  await followTopicWithKeyboard(page, photos, photoPath, 'home → critérios de fotografia');
  const photoCriteria = page.locator('section').filter({has:page.getByRole('heading',{name:'O que avaliar nas imagens',exact:true})});
  const evidenceLink = photoCriteria.getByRole('link',{name:'Relatório do imóvel gratuito',exact:true});
  assert.match(await photoCriteria.innerText(), /origem e a data de cada foto.*Pontos a confirmar.*sem anexar fotos/s);
  await followTopicWithKeyboard(page, evidenceLink, '/apps/relatorio-imovel/#evidencias-da-visita', 'fotografia → registro manual');
  const evidence = page.locator('fieldset#evidencias-da-visita:target');
  const sources = evidence.getByLabel('Fontes e datas de confirmação',{exact:true});
  const pending = evidence.getByLabel('Pontos a confirmar',{exact:true});
  assert.equal(await sources.inputValue(),'');
  assert.equal(await pending.inputValue(),'');
  if (activeJs) {
    await page.keyboard.press('Tab');
    assert(await sources.evaluate(el=>el===document.activeElement), 'first Tab reaches source and date');
  } else {
    assert(await pending.isDisabled());
    assert.match(await evidence.locator('#pending-manual-note').innerText(), /Anote as perguntas fora do formulário/);
  }
  await noOverflow(page, 'Relatório para fotos ' + width + 'px');
  console.log(`${width}px: home → fotografia → Relatório por teclado, sem dados transferidos (JS ${activeJs})`);
  await page.goto(origin + '/');
  const partialPath = '/apps/guia-de-uso.html#retorno-parcial-da-vistoria';
  const partialHome = visit.getByRole('link', {name:'Veja como atualizar só a dúvida que ficou em aberto', exact:true});
  const reportPath = '/apps/relatorio-imovel/#perguntas-para-encaminhar';
  await followTopicWithKeyboard(page, partialHome, partialPath, 'home → retorno parcial da vistoria');
  const partialHeading = page.locator('h4#retorno-parcial-da-vistoria:target:focus');
  await partialHeading.waitFor({state:'visible'});
  assert.equal(await partialHeading.innerText(), 'O retorno respondeu só parte da vistoria?');
  const measure = () => partialHeading.evaluate(h => {
    const b = h.getBoundingClientRect();
    return {top:b.top,bottom:b.bottom,menu:document.querySelector('.pd-site-header').getBoundingClientRect().bottom,viewport:innerHeight};
  });
  const visible = b => b.top >= b.menu && b.bottom <= b.viewport;
  let bounds = await measure();
  for (let i = 0; !visible(bounds) && i < 30; i++) {
    await new Promise(resolve => setTimeout(resolve, 50));
    bounds = await measure();
  }
  assert(visible(bounds), `retorno parcial ${width}px (JS ${activeJs}): ${JSON.stringify(bounds)}`);
  const example = page.locator('h4#retorno-parcial-da-vistoria + p');
  assert.equal(await example.locator('q').innerText(), 'O interfone da entrada também chama esta unidade?');
  const partialReport = example.getByRole('link', {name:'revisar só os pontos a confirmar na pauta', exact:true});
  await page.keyboard.press('Tab');
  assert(await partialReport.evaluate(a => a === document.activeElement), 'o primeiro Tab chega ao link da pauta filtrada');
  await followTopicWithKeyboard(page, partialReport, reportPath, 'retorno parcial → pauta filtrada');
  assert.equal(await page.locator('#sources').inputValue(), '');
  assert.equal(await page.locator('#pending').inputValue(), '');
  if (activeJs) {
    assert(await page.locator('#only-pending').isChecked());
    assert.equal(await page.locator('#agenda-text').inputValue(), '');
  } else {
    assert(await page.locator('#agenda-fields').isHidden());
    const summary = page.locator('#pauta-de-retorno > summary');
    if (!(await page.locator('#pauta-de-retorno').evaluate(details => details.open))) await summary.press('Enter');
    await page.getByText(/Para montar a pauta manualmente/).waitFor({state:'visible'});
  }
  console.log(`${width}px: Home → retorno parcial → Relatório por teclado, sem dados transferidos (JS ${activeJs}) ${JSON.stringify(bounds)}`);

  await page.goto(origin + '/');
  const directAgenda = visit.getByRole('link', { name: 'abra a pauta de retorno no Relatório', exact: true });
  const directAgendaPath = '/apps/relatorio-imovel/#pauta-de-retorno';
  await followTopicWithKeyboard(page, directAgenda, directAgendaPath, 'home → pauta de retorno da vistoria');
  const directPanel = page.locator('details#pauta-de-retorno:target');
  const directSummary = directPanel.locator(':scope > summary');
  await directSummary.waitFor({state:'visible'});
  assert.equal(await directSummary.innerText(), 'Pauta de retorno para copiar');
  assert.equal(await page.locator('#sources').inputValue(), '');
  assert.equal(await page.locator('#pending').inputValue(), '');
  if (activeJs) {
    await page.locator('details#pauta-de-retorno[open]:target').waitFor({state:'visible'});
    assert.equal(await directPanel.getByLabel('Texto da pauta', {exact:true}).inputValue(), '');
    assert.equal(await directPanel.getByRole('button', {name:'Copiar pauta completa', exact:true}).isDisabled(), true);
  } else {
    if (!(await directPanel.evaluate(details => details.open))) await directSummary.press('Enter');
    assert(await directPanel.evaluate(details => details.open), 'o resumo nativo abre a pauta sem JavaScript');
    assert(await directPanel.locator('#agenda-fields').isHidden());
    await directPanel.getByText(/Para montar a pauta manualmente/).waitFor({state:'visible'});
  }
  await noOverflow(page, 'pauta de retorno da vistoria ' + width + 'px');
  console.log(`${width}px: Home → pauta de retorno da vistoria, sem preenchimento (JS ${activeJs})`);
}

async function incomeShortcutFromHome(page, width, activeJs = true) {
  await page.goto(origin + '/');
  const card = page.locator('article.highlight').filter({has:page.getByRole('heading', {name:'Da simulação à próxima decisão', exact:true})});
  const link = card.getByRole('link', {name:'Simule a renda indicativa em SAC e Price', exact:true});
  assert.match(await link.locator('xpath=..').innerText(), /custos de compra em outra aba, sem perder a simulação.*não é aprovação de crédito/);
  const entry = '/apps/renda-para-financiar/#tool-main';
  assert.equal(await page.locator('a[href="' + entry + '"]').count(), 1);
  await followTopicWithKeyboard(page, link, entry, 'home → renda indicativa');
  const tool = page.locator('main#tool-main:target:focus');
  await tool.getByLabel('Valor do imóvel (R$)', {exact:true}).waitFor({state:'visible'});
  if (!activeJs) await tool.getByText('Ative JavaScript para calcular. Nenhum resultado é produzido sem ele.', {exact:true}).waitFor({state:'visible'});
  const costs = tool.getByRole('link', {name:'abra o orçamento de custos de compra (abre em nova aba)', exact:true});
  assert.equal(await costs.getAttribute('href'), '/apps/custo-de-compra/#valor');
  assert.equal(await costs.getAttribute('target'), '_blank');
  assert.equal(await costs.getAttribute('rel'), 'noopener noreferrer');
  await noOverflow(page, 'home → Renda ' + width + ' (JS ' + activeJs + ')');
  await page.goBack();
  await page.waitForURL(origin + '/');
  console.log(`${width}px: atalho da home → ferramenta de renda, pelo teclado (JS ${activeJs})`);

  const plannerHref = '/apps/planejador-entrada/#comparar-aportes';
  const plannerShortcut = card.getByRole('link', {name:'Compare dois aportes no Planejador de Entrada', exact:true});
  assert.equal(await page.locator('a[href="' + plannerHref + '"]').count(), 1);
  assert.match(await plannerShortcut.locator('xpath=..').innerText(), /em outra aba, sem transferir valores/);
  await followTopicWithKeyboard(page, plannerShortcut, plannerHref, 'home → exercício do Planejador');
  const heading = page.getByRole('heading', {name:'Compare dois aportes mensais', exact:true});
  await heading.and(page.locator('#comparar-aportes:target:focus')).waitFor({state:'visible'});
  const incomeAfterPlanner = page.locator('section[aria-labelledby="comparar-aportes"]').getByRole('link', {
    name:'Estime a renda necessária para financiar (abre em nova aba)', exact:true
  });
  assert.equal(await incomeAfterPlanner.getAttribute('href'), entry);
  assert.equal(await incomeAfterPlanner.getAttribute('target'), '_blank');
  await noOverflow(page, 'home → Planejador ' + width + ' (JS ' + activeJs + ')');
  console.log(`${width}px: home leva pelo teclado ao exercício do Planejador, com atalho para renda (JS ${activeJs})`);
}

async function openSavingsFromCosts(page, link, path) {
  assert.equal(await link.count(), 1);
  assert.equal(await link.getAttribute('href'), path);
  assert.equal(await link.getAttribute('target'), '_blank');
  assert.equal(await link.getAttribute('rel'), 'noopener noreferrer');
  await link.focus();
  assert(await link.evaluate(a => a === document.activeElement), 'the Planner shortcut receives keyboard focus');
  const [planner] = await Promise.all([page.waitForEvent('popup'), page.keyboard.press('Enter')]);
  try {
    await planner.waitForURL(origin + path, {waitUntil:'domcontentloaded'});
    assert(await planner.evaluate(() => window.opener === null && !document.referrer && location.search === ''), 'protected new tab with no transferred parameters or referrer');
    return planner;
  } catch (error) {
    await planner.close();
    throw error;
  }
}

async function acquisitionCostsToIncome(page, width, activeJs = true) {
  const source = await acquisitionCostsFromHome(page, width, activeJs);
  const sample = {valor:'700000', itbi:'14000', escritura:'0', registro:'0', banco:'0', outros:'0'};
  for (const [id, value] of Object.entries(sample)) await page.locator('#' + id).fill(value);
  const result = page.locator('#res');
  let priorTotal;
  if (activeJs) {
    await page.getByRole('button', {name:'Somar custos informados', exact:true}).press('Enter');
    await result.waitFor({state:'visible'});
    priorTotal = await result.locator('#total').innerText();
  } else {
    assert(await result.isHidden());
  }
  const totalsBeforeGuide = activeJs ? await result.locator('#total, #pct').allTextContents() : [];
  await openOfficialItbiGuide(page, width, activeJs);
  for (const [id, value] of Object.entries(sample)) assert.equal(await page.locator('#' + id).inputValue(), value);
  if (activeJs) {
    assert(await result.isVisible());
    assert.deepEqual(await result.locator('#total, #pct').allTextContents(), totalsBeforeGuide);
  } else {
    assert(await result.isHidden());
  }
  console.log(`${width}px: Custos → guia de ITBI por teclado, valores originais preservados (JS ${activeJs})`);
  const planning = page.locator('.card').filter({has: page.getByRole('heading', {name:'Continue seu planejamento', exact:true})});
  const link = planning.getByRole('link', {name:'estime a renda para financiar (abre em nova aba)', exact:true});
  const target = '/apps/renda-para-financiar/#pd-app-title';
  assert.equal(await link.getAttribute('href'), target);
  assert.equal(await link.getAttribute('target'), '_blank');
  assert.match(await link.getAttribute('rel'), /\bnoopener\b/);
  assert.match(await link.locator('xpath=..').innerText(), /sem misturar gastos pontuais com a parcela mensal/);
  assert.equal(await planning.getByText(/Nenhum valor é transferido/).count(), 1);
  await link.focus();
  assert(await link.evaluate(el => el === document.activeElement));
  const [income] = await Promise.all([page.waitForEvent('popup'), page.keyboard.press('Enter')]);
  try {
    await income.waitForURL(origin + target);
    const heading = income.locator('h1#pd-app-title:target');
    await heading.waitFor({state:'visible'});
    assert.match(await heading.textContent(), /Renda para Financiar/);
    assert(await income.evaluate(() => window.opener === null));
    assert.equal(new URL(income.url()).search, '', 'no transfer through query parameters');
    for (const id of ['valor', 'entrada']) {
      const field = income.locator('#' + id);
      assert.equal(await field.inputValue(), await field.getAttribute('value'), 'the destination uses its own example defaults');
    }
    assert.notEqual(await income.locator('#valor').inputValue(), sample.valor);
    assert(await income.locator('#res').isHidden());
    await noOverflow(income, `custos de compra → renda ${width}px`);
    const incomeScenario = {valor:'620000', entrada:'32', taxa:'0'};
    for (const [id, value] of Object.entries(incomeScenario)) await income.locator('#' + id).fill(value);
    const incomeResult = income.locator('#res');
    if (activeJs) {
      await income.getByRole('button', {name:'Calcular renda indicativa', exact:true}).press('Enter');
      await incomeResult.waitFor({state:'visible'});
    }
    const expectedResult = activeJs ? await incomeResult.innerText() : null;
    const costsPath = '/apps/custo-de-compra/#valor';
    const costsLink = income.getByRole('link', {name:'abra o orçamento de custos de compra (abre em nova aba)', exact:true});
    assert.equal(await costsLink.getAttribute('href'), costsPath);
    assert.equal(await costsLink.getAttribute('target'), '_blank');
    assert.equal(await costsLink.getAttribute('rel'), 'noopener noreferrer');
    assert.match(await costsLink.locator('xpath=..').innerText(),
      /gastos pontuais da compra da parcela mensal.*manualmente o mesmo preço de referência.*custos desconhecidos pendentes.*nenhum valor é transferido/s);
    await costsLink.focus();
    assert(await costsLink.evaluate(a => a === document.activeElement));
    const [costs] = await Promise.all([income.waitForEvent('popup'), income.keyboard.press('Enter')]);
    try {
      await costs.waitForURL(origin + costsPath, {waitUntil:'domcontentloaded'});
      const price = costs.locator('input#valor:target:focus');
      await price.waitFor({state:'visible'});
      assert.equal(await price.inputValue(), '');
      assert.equal(await costs.locator('#itbi').inputValue(), '');
      assert(await costs.locator('#res').isHidden());
      assert.equal(new URL(costs.url()).search, '');
      assert(await costs.evaluate(() => window.opener === null && !document.referrer));
      await noOverflow(costs, `renda → custos pontuais ${width}px`);
    } finally { await costs.close(); }
    assert.equal(income.url(), origin + target);
    for (const [id, value] of Object.entries(incomeScenario)) assert.equal(await income.locator('#' + id).inputValue(), value);
    if (activeJs) {
      assert(await incomeResult.isVisible());
      assert.equal(await incomeResult.innerText(), expectedResult);
    } else assert(await incomeResult.isHidden());
    console.log(`${width}px: renda → custos em aba protegida, cenário de origem preservado (JS ${activeJs})`);
  } finally { await income.close(); }
  assert.equal(page.url(), origin + source);
  for (const [id, value] of Object.entries(sample)) assert.equal(await page.locator('#' + id).inputValue(), value);
  if (activeJs) {
    assert(await result.isVisible());
    assert.equal(await result.locator('#total').innerText(), priorTotal);
  } else {
    assert(await result.isHidden());
  }
  await noOverflow(page, `custos de compra após abrir renda ${width}px`);
  const savingsPath = '/apps/planejador-entrada/#pd-app-title';
  const savings = planning.getByRole('link', {name:'planejador de entrada (abre em nova aba)', exact:true});
  assert.match(await savings.locator('xpath=..').innerText(), /mesma reserva cobre entrada e custos de fechamento.*Seu orçamento fica nesta aba; preencha o Planejador manualmente\./s);
  const planner = await openSavingsFromCosts(page, savings, savingsPath);
  async function checkSavingsAnchor(tab, entry) {
    const title = tab.locator('h1#pd-app-title:target:focus');
    const related = tab.locator('a.pd-next-shortcut[href="#pd-network-title"]');
    await title.waitFor({state:'visible'});
    const geometry = () => tab.evaluate(() => {
      const header = document.querySelector('.pd-site-header').getBoundingClientRect();
      const title = document.querySelector('h1#pd-app-title').getBoundingClientRect();
      const next = document.querySelector('a.pd-next-shortcut[href="#pd-network-title"]').getBoundingClientRect();
      return {headerBottom:header.bottom, viewport:innerHeight, titleTop:title.top, titleBottom:title.bottom, nextTop:next.top, nextBottom:next.bottom};
    });
    const inView = b => b.headerBottom > 0 && b.titleTop >= b.headerBottom + 2 && b.titleBottom <= b.viewport
      && b.nextTop >= b.headerBottom + 2 && b.nextBottom <= b.viewport;
    let bounds = await geometry();
    for (let i = 0; i < 20 && !inView(bounds); i++) {
      await new Promise(resolve => setTimeout(resolve, 50));
      bounds = await geometry();
    }
    const context = `${entry} ${width}px (JS ${activeJs})`;
    assert(inView(bounds), `${context}: heading and first control below the menu: ${JSON.stringify(bounds)}`);
    await tab.keyboard.press('Tab');
    assert(await related.evaluate(a => a === document.activeElement), context + ': first Tab reaches related applications');
    bounds = await geometry();
    assert(bounds.nextTop >= bounds.headerBottom + 2 && bounds.nextBottom <= bounds.viewport,
      `${context}: focused control stays visible: ${JSON.stringify(bounds)}`);
    console.log(`${context}: Planejador título e primeiro Tab abaixo do menu ${JSON.stringify(bounds)}`);
  }
  try {
    await checkSavingsAnchor(planner, 'Home → Custos → Planejador');
    const reserved = planner.getByLabel('Saldo já reservado para a entrada (R$)', {exact:true});
    assert.equal(await reserved.inputValue(), await reserved.getAttribute('value'), 'the Planner keeps its own starting balance');
    assert.equal(await planner.locator('#valor').inputValue(), await planner.locator('#valor').getAttribute('value'));
    assert.notEqual(await planner.locator('#valor').inputValue(), sample.valor);
    assert(await planner.locator('#res').isHidden(), 'landing does not calculate a new scenario');
    assert.equal(await planner.getByRole('button', {name:'Planejar minha entrada',exact:true}).isEnabled(), activeJs);
    await noOverflow(planner, `custos → saldo da entrada ${width}px`);
  } finally { await planner.close(); }
  assert.equal(page.url(), origin + source);
  for (const [id, value] of Object.entries(sample)) assert.equal(await page.locator('#' + id).inputValue(), value);
  if (activeJs) {
    assert(await result.isVisible());
    assert.deepEqual(await result.locator('#total, #pct').allTextContents(), totalsBeforeGuide);
  } else assert(await result.isHidden());
  console.log(`${width}px: Home → Custos → Planejador em aba protegida, saldo próprio e orçamento preservado (JS ${activeJs})`);
  const directSavings = await page.context().newPage();
  try {
    await directSavings.goto(origin + savingsPath);
    await checkSavingsAnchor(directSavings, 'Âncora direta');
  } finally { await directSavings.close(); }
  await page.bringToFront();
  const study = '/cases/rede-aplicativos-praia-digital.html#custos-renda-sem-perder-orcamento';
  await page.goto(origin + '/');
  const routes = page.locator('details.home-app-more');
  const purchase = routes.locator('ul[aria-labelledby="home-paths-compra"]');
  await routes.locator('summary').press('Enter');
  const fromHome = purchase.getByRole('link', {name:'veja o exercício para estimar a renda em outra aba sem perder o orçamento', exact:true});
  await followTopicWithKeyboard(page, fromHome, study, `home → exercício de custos e renda ${width}px`);
  const exerciseTitle = page.locator('#custos-renda-sem-perder-orcamento:target');
  await exerciseTitle.waitFor({state:'visible'});
  assert.match(await exerciseTitle.textContent(), /Dos custos de compra à renda sem perder o orçamento/);
  const exercise = exerciseTitle.locator('xpath=..');
  assert.match(await exercise.innerText(), /dados fictícios.*Os dados não são transferidos.*repita as informações manualmente.*não aprovação de crédito/s);
  const studyLink = exercise.getByRole('link', {name:'abra o campo inicial de Custos de Compra', exact:true});
  const incomeExample = exercise.getByRole('link', {name:'Renda para Financiar (abre em nova aba)', exact:true});
  const example = incomeExample.locator('xpath=..');
  assert.match(await example.innerText(), /exemplo fictício.*entrada em uma linha.*custos pontuais da compra em outra.*registro.*pendente, não como zero.*primeira parcela.*principal e juros.*renda indicativa.*percentual da renda.*condomínio e contas recorrentes.*orçamento mensal/s);
  assert.doesNotMatch(await example.innerText(), /R\$|\d/);
  assert.equal(await incomeExample.getAttribute('href'), target);
  assert.equal(await incomeExample.getAttribute('target'), '_blank');
  assert.equal(await incomeExample.getAttribute('rel'), 'noopener noreferrer');
  await studyLink.focus();
  await page.keyboard.press('Tab');
  assert(await incomeExample.evaluate(el => el === document.activeElement), 'exercise reaches the new explanatory link by Tab');
  const [incomeFromCase] = await Promise.all([page.waitForEvent('popup'), page.keyboard.press('Enter')]);
  try {
    await incomeFromCase.waitForURL(origin + target);
    await incomeFromCase.locator('h1#pd-app-title:target').waitFor({state:'visible'});
    assert(await incomeFromCase.evaluate(() => window.opener === null));
    assert.equal(new URL(incomeFromCase.url()).search, '');
    await noOverflow(incomeFromCase, `exercício fictício → renda ${width}px`);
  } finally { await incomeFromCase.close(); }
  await page.bringToFront();
  assert.equal(page.url(), origin + study);
  console.log(`${width}px: exercício fictício separa compra/gastos mensais e abre Renda por teclado (JS ${activeJs})`);
  await noOverflow(page, `exercício de custos e renda ${width}px`);
  await followTopicWithKeyboard(page, studyLink, source, `exercício → orçamento de compra ${width}px`);
  await page.locator('#valor:target').waitFor({state:'visible'});
  console.log(`${width}px: Custos de Compra → Renda em nova aba, teclado e sem transferência (JS ${activeJs})`);
}

async function acquisitionCostsHandoff(page, width, activeJs = true) {
  const source = '/apps/custo-de-compra/';
  const target = '/apps/alugar-ou-comprar/#custoCompra';
  await page.goto(origin + source);
  if (activeJs) {
    for (const [id, value] of Object.entries({ valor: '700000', escritura: '0', banco: '0', outros: '0' })) {
      await page.locator('#' + id).fill(value);
    }
    const calculateCosts = page.getByRole('button', {name:'Somar custos informados',exact:true});
    const itbi = page.locator('#itbi');
    const registration = page.locator('#registro');
    const costError = page.locator('#erro');
    for (const [field, label, value] of [[itbi, /ITBI informado/, '14000'], [registration, /total de registro/, '0']]) {
      await calculateCosts.press('Enter');
      await costError.waitFor({state:'visible'});
      assert.match(await costError.innerText(), label);
      assert(await field.evaluate(el=>el===document.activeElement));
      assert.equal(await field.getAttribute('aria-invalid'), 'true');
      assert.equal(await field.getAttribute('aria-describedby'), 'erro');
      assert(await page.locator('#res').isHidden());
      await field.fill(value);
      assert.equal(await field.getAttribute('aria-describedby'), null);
      assert(await costError.isHidden());
    }
    await calculateCosts.press('Enter');
    await page.locator('#res').waitFor({state:'visible'});
    assert(await costError.isHidden());
    assert.match(await page.locator('#pct').innerText(), /2(?:,0+)?\s*%/);
  } else {
    await page.locator('#calculo-indisponivel').waitFor({ state: 'visible' });
    assert(await page.locator('#calcular').isDisabled());
  }
  const sourcePage = page;
  const sourceTotal = activeJs ? await sourcePage.locator('#total').innerText() : null;
  const link = sourcePage.getByRole('link', { name: 'abra o campo “Custos de aquisição (% do preço)” (abre em nova aba)', exact: true });
  assert.equal(await link.getAttribute('href'), target);
  assert.equal(await link.getAttribute('target'), '_blank');
  assert.match(await link.getAttribute('rel'), /\bnoopener\b/);
  assert.match(await link.locator('xpath=..').innerText(), /O orçamento fica nesta aba.*transcreva a proporção manualmente/s);
  await link.focus();
  assert(await link.evaluate(el => el === document.activeElement));
  const [comparison] = await Promise.all([sourcePage.waitForEvent('popup'), sourcePage.keyboard.press('Enter')]);
  page = comparison;
  try {
    await page.waitForURL(origin + target);
    assert(await page.evaluate(() => window.opener === null));
    assert.equal(new URL(page.url()).search, '', 'no data transferred through the URL');
    const field = page.getByLabel('Custos de aquisição (% do preço)', { exact: true });
    await field.waitFor({ state: 'visible' });
    // On a cross-document fragment, Chromium can reveal the native disclosure
    // before it assigns focus (including with page JavaScript disabled).
    await page.locator('#advanced-costs[open] #custoCompra:target:focus').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#advanced-costs[open]').count(), 1);
    assert(await field.evaluate(el => el === document.activeElement && el.matches(':target')));
    assert.equal(await field.inputValue(), await field.getAttribute('value'), 'the destination starts with its own example, not data from the source');
    await page.waitForFunction(() => {
      const a = document.getElementById('custoCompra').getBoundingClientRect();
      const top = document.querySelector('.pd-site-header')?.getBoundingClientRect().bottom || 0;
      return a.top >= top - 1 && a.bottom <= innerHeight;
    });
    await noOverflow(page, `custos de aquisição ${width}px`);
    console.log(`${width}px: Custos de Compra → campo de aquisição, teclado e foco (JS ${activeJs})`);
    const incomePath = '/apps/renda-para-financiar/#pd-app-title';
    const income = page.locator('#res a[href="' + incomePath + '"]');
    assert.equal(await income.count(), 1);
    const result = page.locator('#res');
    if (!activeJs) {
      assert(await result.isHidden());
      assert(await income.isHidden(), 'no shortcut without a comparison when JavaScript is off');
      return;
    }
    await result.waitFor({state:'visible'});
    assert(await income.isVisible(), 'the initial example is a valid result with a shortcut');
    const price = page.locator('#valor');
    const compare = page.getByRole('button', {name:'Comparar patrimônios',exact:true});
    await page.waitForFunction(() => !document.querySelector('#rent-buy-form button[type="submit"]').disabled);
    await price.fill('0');
    assert(await result.isHidden() && await income.isHidden(), 'editing clears the stale comparison');
    await compare.press('Enter');
    await page.locator('#error-summary').waitFor({state:'visible'});
    assert.equal(await price.getAttribute('aria-invalid'), 'true');
    assert(await result.isHidden() && await income.isHidden(), 'an invalid comparison has no shortcut');
    const fictitiousPrice = '610000';
    await price.fill(fictitiousPrice);
    await compare.press('Enter');
    await result.waitFor({state:'visible'});
    assert(await income.isVisible(), 'a valid custom comparison has the shortcut');
    assert.equal(await income.innerText(), 'abra Renda para Financiar (abre em nova aba)');
    const hint = income.locator('xpath=..');
    assert.match(await hint.innerText(), /informe manualmente.*entrada em percentual.*prazo em meses/);
    assert.match(await hint.innerText(), /A comparação fica nesta aba; nenhum dado é transferido/);
    assert.match(await hint.innerText(), /apenas principal e juros, sem seguros, tarifas, correção do saldo ou outros compromissos/);
    assert.equal(await income.getAttribute('target'), '_blank');
    assert.equal(await income.getAttribute('rel'), 'noopener noreferrer');
    const beforeIncome = await result.innerText();
    await income.focus();
    assert(await income.evaluate(el => el === document.activeElement));
    const [incomeTab] = await Promise.all([page.waitForEvent('popup'), page.keyboard.press('Enter')]);
    try {
      await incomeTab.waitForURL(origin + incomePath,{waitUntil:'load'});
      assert.match(await incomeTab.locator('h1#pd-app-title:target:focus').innerText(), /Renda para Financiar/);
      await incomeTab.waitForFunction(() => {
        const rect = document.querySelector('#pd-app-title').getBoundingClientRect();
        return rect.top >= (document.querySelector('.pd-site-header')?.getBoundingClientRect().bottom || 0) - 1 && rect.bottom <= innerHeight;
      });
      const incomingPrice = incomeTab.locator('#valor');
      assert.equal(await incomingPrice.inputValue(), await incomingPrice.getAttribute('value'));
      assert.notEqual(await incomingPrice.inputValue(), fictitiousPrice, 'the source scenario is not transferred');
      assert.equal(await incomeTab.evaluate(() => document.referrer), '');
      assert.equal(await incomeTab.evaluate(() => window.opener), null);
      await noOverflow(incomeTab, 'renda indicativa após comparação ' + width);
    } finally { await incomeTab.close(); }
    assert.equal(page.url(), origin + target);
    assert.equal(await price.inputValue(), fictitiousPrice);
    assert.equal(await result.innerText(), beforeIncome);
    console.log(`${width}px: patrimônio projetado → renda indicativa em outra aba; comparação intacta`);
    if (width === 390) {
      await page.goto(origin + '/cases/rede-aplicativos-praia-digital.html#do-patrimonio-a-renda-indicativa');
      const tutorial = page.locator('section[aria-labelledby="do-patrimonio-a-renda-indicativa"]');
      await tutorial.locator('h2#do-patrimonio-a-renda-indicativa:target').waitFor({state:'visible'});
      assert.match(await tutorial.innerText(), /Do patrimônio projetado à renda indicativa.*Exercício com dados fictícios, não resultado de cliente/s);
      assert.match(await tutorial.innerText(), /Capital inicial e primeiro mês.*Nenhum dado segue pelo link.*principal e juros.*Nenhuma simulação é proposta ou aprovação de crédito/s);
      assert.deepEqual(await tutorial.getByRole('link').evaluateAll(links => links.map(a=>a.getAttribute('href'))), ['/apps/alugar-ou-comprar/', incomePath]);
    }
  } finally {
    await comparison.close();
    assert.equal(sourcePage.url(), origin + source);
    if (activeJs) {
      assert.equal(await sourcePage.locator('#valor').inputValue(), '700000');
      assert.equal(await sourcePage.locator('#itbi').inputValue(), '14000');
      assert.equal(await sourcePage.locator('#total').innerText(), sourceTotal);
      assert(await sourcePage.locator('#res').isVisible());
    }
  }

}

async function financingExamplesFromTheme(page, width, activeJs = true) {
  const mode = activeJs ? '' : ' sem JS';
  await page.goto(origin + '/#analise');
  await followTopicWithKeyboard(page, page.locator('#analise'), '/temas/comprar-e-investir.html', 'home → Comprar e investir' + mode);
  const href = '/apps/guia-de-uso.html#mesmo-cenario-financiamento';
  await followTopicWithKeyboard(page, page.getByRole('link',{name:'Use o mesmo cenário em Renda para Financiar e SAC × Price',exact:true}), href, 'tema → exercício de financiamento' + mode);
  const tip = page.locator('#mesmo-cenario-financiamento:target');
  await tip.getByRole('heading',{name:'Da renda indicativa à comparação de parcelas',exact:true}).waitFor({state:'visible'});
  assert.match(await tip.innerText(), /cenário fictício/);
  assert.match(await tip.innerText(), /As ferramentas não transferem valores/);
  await noOverflow(page, 'exercício de financiamento ' + width + mode);
  await followTopicWithKeyboard(page, tip.getByRole('link',{name:'Renda para Financiar',exact:true}), '/apps/renda-para-financiar/#pd-app-title', 'exercício → Renda para Financiar' + mode);
  const cents = value => Number(value.replace(/[^0-9]/g,''));
  const inputs = {};
  let baselines;
  for (const id of ['valor','entrada','taxa','tipoTaxa','prazo','pct']) inputs[id] = await page.locator('#'+id).inputValue();
  if (activeJs) {
    const calculateIncome = page.getByRole('button',{name:'Calcular renda indicativa',exact:true});
    const propertyValue = page.locator('#valor');
    const period = page.locator('#prazo');
    const incomeError = page.locator('#erro');
    await propertyValue.fill('');
    await period.fill('');
    await calculateIncome.press('Enter');
    await incomeError.waitFor({state:'visible'});
    assert.match(await incomeError.innerText(), /Informe um valor de imóvel/);
    assert(await propertyValue.evaluate(el=>el===document.activeElement));
    assert.equal(await propertyValue.getAttribute('aria-invalid'), 'true');
    assert.equal(await propertyValue.getAttribute('aria-describedby'), 'erro');
    assert(await page.locator('#res').isHidden());
    await propertyValue.fill(inputs.valor);
    assert.equal(await propertyValue.getAttribute('aria-describedby'), null);
    assert(await incomeError.isHidden());
    const incomeUrl = page.url();
    await period.press('Enter');
    await incomeError.waitFor({state:'visible'});
    assert.equal(page.url(), incomeUrl, 'Enter in a numeric input does not navigate');
    assert.match(await incomeError.innerText(), /Informe prazo inteiro/);
    assert(await period.evaluate(el=>el===document.activeElement));
    assert.equal(await period.getAttribute('aria-describedby'), 'erro');
    assert.equal(await propertyValue.getAttribute('aria-describedby'), null);
    assert(await page.locator('#res').isHidden());
    await period.fill(inputs.prazo);
    assert.equal(await period.getAttribute('aria-describedby'), null);
    const percentage = page.locator('#pct');
    await percentage.press('Control+Enter');
    assert(await page.locator('#res').isHidden(), 'modified Enter does not calculate');
    await percentage.press('Enter');
    await page.locator('#res').waitFor({state:'visible'});
    assert.equal(page.url(), incomeUrl, 'calculation remains on the current page');
    assert(await incomeError.isHidden());
    baselines = await Promise.all(['#sac1','#price'].map(async id=>cents(await page.locator(id).innerText())));
    assert(baselines.every(v=>Number.isFinite(v)&&v>0));
  } else {
    assert.match(await page.locator('noscript p').innerText(), /Ative JavaScript para calcular/);
  }
  await page.goBack();
  await page.waitForURL(origin + href);
  await followTopicWithKeyboard(page, tip.getByRole('link',{name:'comparador SAC × Price',exact:true}), '/apps/calculadora-financiamento/#calculator', 'exercício → SAC × Price' + mode);
  const form = page.locator('#calculator:target');
  await form.getByRole('heading',{name:'Monte seu financiamento',exact:true}).waitFor({state:'visible'});
  assert.equal(await form.locator('#valor').inputValue(),await form.locator('#valor').getAttribute('value'), 'the other app did not replace the original field value');
  const submit = form.getByRole('button',{name:'Comparar SAC e Price',exact:true});
  const financeUrl = page.url();
  if (activeJs) {
    assert(await submit.isEnabled());
    const entrada = Number(inputs.valor) * Number(inputs.entrada) / 100;
    const first = page.locator('#resultado tbody tr').filter({hasText:'Primeira parcela com encargos'});
    const total = page.locator('#resultado tbody tr').filter({hasText:'Total das parcelas, sem entrada'});
    const cells = async row => (await row.locator('td').allInnerTexts()).slice(1).map(cents);
    for (const [f,v] of Object.entries({valor:inputs.valor,entrada:String(entrada),taxa:inputs.taxa,meses:inputs.prazo,seguros:'0',comprometimento:inputs.pct})) await form.locator('#'+f).fill(v);
    await form.locator('#tipo').selectOption(inputs.tipoTaxa==='efetiva'?'effective':'nominal');
    await form.locator('#valor').press('Enter');
    await first.waitFor({state:'visible'});
    assert.equal(page.url(), financeUrl);
    assert.equal(await form.locator('#valor').inputValue(), inputs.valor);
    assert(await page.locator('#result-title').evaluate(el => el === document.activeElement));
    assert.deepEqual(await cells(first),baselines);
    const originalTotal=await cells(total);
    await form.locator('#seguros').fill('40');
    await submit.press('Enter');
    await first.waitFor({state:'visible'});
    assert.deepEqual(await cells(first),baselines.map(v=>v+4000));
    assert.deepEqual(await cells(total),originalTotal.map(v=>v+4000*Number(inputs.prazo)));
  } else {
    assert.match(await page.locator('main noscript').innerText(), /Ative JavaScript para calcular/);
    assert(await submit.isDisabled());
    const priceField = form.locator('#valor');
    const enteredValue = '567890';
    assert.notEqual(await priceField.inputValue(), enteredValue, 'use a fictitious value different from the initial one');
    await priceField.fill(enteredValue);
    const navigationRequested = page.waitForEvent('request', {
      predicate: request => request.isNavigationRequest() && request.resourceType() === 'document',
      timeout: 500,
    }).then(() => true).catch(error => {
      if (error.name !== 'TimeoutError') throw error;
      return false;
    });
    await priceField.press('Enter');
    assert.equal(await navigationRequested, false, 'Enter without JS does not request a document with the entered assumptions');
    assert.equal(page.url(), financeUrl);
    assert.equal(await priceField.inputValue(), enteredValue);
    assert(await page.locator('#resultado').isHidden());
  }
  await noOverflow(page, `SAC × Price ${width}px${mode}`);
  console.log(`${width}px: Comprar e investir → mesmo cenário em Renda e SAC × Price${mode}`);
}

async function wealthToIncomeFromBuyingTheme(page, width, activeJs) {
  const topic = '/temas/comprar-e-investir.html';
  const path = '/cases/rede-aplicativos-praia-digital.html#do-patrimonio-a-renda-indicativa';
  const lead = page.locator('main p.lead').filter({has:page.locator('a[href="/apps/guia-de-uso.html#mesmo-cenario-financiamento"]')});
  const existing = lead.getByRole('link', {name:'Use o mesmo cenário em Renda para Financiar e SAC × Price', exact:true});
  const link = lead.getByRole('link', {name:'veja como repetir as premissas na estimativa de renda', exact:true});
  assert.equal(await page.locator('a[href="' + path + '"]').count(), 1);
  assert.deepEqual(await lead.getByRole('link').evaluateAll(links => links.map(el => el.getAttribute('href'))), [
    '/apps/planejador-entrada/#comparar-aportes', '/apps/guia-de-uso.html#mesmo-cenario-financiamento', path,
  ]);
  await existing.focus();
  await page.keyboard.press('Tab');
  assert(await link.evaluate(el => el === document.activeElement), 'the repeat-assumptions link follows the earlier financing example');
  await followTopicWithKeyboard(page, link, path, 'tema → premissas da estimativa de renda');
  const heading = page.locator('h2#do-patrimonio-a-renda-indicativa:target');
  await heading.waitFor({state:'visible'});
  assert.equal(await heading.innerText(), 'Do patrimônio projetado à renda indicativa');
  const measure = () => heading.evaluate(el => {
    const rect = el.getBoundingClientRect();
    const menu = document.querySelector('.pd-site-header')?.getBoundingClientRect().bottom ?? 0;
    return {top:rect.top,bottom:rect.bottom,menu,height:innerHeight,focused:document.activeElement===el};
  });
  const valid = d => d.focused && d.top >= Math.max(0, d.menu) - 1 && d.bottom <= d.height + 1;
  let landing = await measure();
  for (let i = 0; !valid(landing) && i < 15; i++) {
    await new Promise(resolve => setTimeout(resolve, 100));
    landing = await measure();
  }
  assert(valid(landing), 'case heading must be focused and below menu: ' + JSON.stringify(landing));
  const section = page.locator('section[aria-labelledby="do-patrimonio-a-renda-indicativa"]');
  assert.match(await section.innerText(), /Exercício com dados fictícios.*Nenhum dado segue pelo link.*Nenhuma simulação é proposta ou aprovação de crédito/s);
  const wealth = section.getByRole('link', {name:'Alugar ou Comprar', exact:true});
  const income = section.getByRole('link', {name:'Renda para Financiar', exact:true});
  await page.keyboard.press('Tab');
  assert(await wealth.evaluate(el => el === document.activeElement), 'first Tab reaches Alugar ou Comprar');
  assert.equal(await wealth.getAttribute('href'), '/apps/alugar-ou-comprar/');
  await page.keyboard.press('Tab');
  assert(await income.evaluate(el => el === document.activeElement), 'second Tab reaches Renda para Financiar');
  assert.equal(await income.getAttribute('href'), '/apps/renda-para-financiar/#pd-app-title');
  await noOverflow(page, `dois objetivos de cálculo ${width}px`);
  await page.goBack({waitUntil:'domcontentloaded'});
  await page.waitForURL(origin + topic);
  console.log(`PASS: ${width}px — tema compra → patrimônio e renda por teclado (JS ${activeJs ? 'on' : 'off'})`);
}

async function buyingTopicCard(page, width) {
  const original = 'Compare cidades e estime o valor. Teste dois aportes para a entrada. Separe os custos.';
  const example = 'Compare aluguel e compra e estime a renda necessária para financiar.';
  const card = page.getByRole('link', { name: 'Comprar e investir ' + original + ' Explorar tema', exact: true });
  await card.waitFor({state:'visible'});
  assert.equal(await card.getAttribute('aria-describedby'), 'home-buy-topic-example');
  assert.equal(await card.locator('p').innerText(), original + ' ' + example);
  const description = card.locator('#home-buy-topic-example');
  await description.waitFor({state:'visible'});
  assert.equal(await description.innerText(), example);
  await noOverflow(page, `comprar e investir home ${width}px`);
  return card;
}

async function mapToExploratoryComparison(page, width, activeJs = true) {
  await page.goto(origin + '/#destaques-titulo');
  const more = page.locator('details.home-app-more');
  if (await more.getAttribute('open') === null) {
    await more.getByText('Mais caminhos pelos aplicativos', {exact:true}).press('Enter');
  }
  const map = more.locator('small').getByRole('link',{name:'abra o Mapa Inteligente',exact:true});
  assert.match(await map.locator('xpath=..').innerText(),
    /praias e parques do litoral por cidade.*escolhendo onde morar ou ter uma segunda residência.*comparação exploratória por perfil, com dados históricos, não atuais\./);
  const places = '/mapa-inteligente.html#referencias-titulo';
  const listShortcut = map.locator('xpath=..').getByRole('link',{name:'consulte a lista de locais e fontes',exact:true});
  assert.equal(await page.locator('a[href="' + places + '"]').count(), 1);
  assert.equal(await listShortcut.getAttribute('href'), places);
  assert.equal(await listShortcut.evaluate(a=>a.href), origin + places);
  assert.match(await map.locator('xpath=..').innerText(), /Para comparar o entorno antes da visita, consulte a lista de locais e fontes/);
  await map.focus();
  await page.keyboard.press('Tab');
  assert(await listShortcut.evaluate(a => a === document.activeElement), 'a lista de locais vem logo depois do mapa geral');
  await followTopicWithKeyboard(page, map, '/mapa-inteligente.html', 'home → Mapa Inteligente');
  const jump = page.getByRole('link', {name:'Ir para a lista de locais e fontes',exact:true});
  const cards = page.locator('#poi-list article.poi:not([hidden])');
  if (activeJs) {
    const cityPicker = page.locator('select#city');
    assert.equal(await cityPicker.evaluate(el=>el.labels[0]?.firstChild?.textContent?.trim()), 'Cidade');
    await cityPicker.selectOption('Bertioga');
    assert.match(await page.locator('#status').innerText(), /3 de 10 referências exibidas/);
    assert.deepEqual(await cards.evaluateAll(rows=>rows.map(row=>row.getAttribute('data-city'))), ['Bertioga','Bertioga','Bertioga']);
  } else {
    const fallback = page.locator('section[aria-labelledby="explore-title"] noscript p.notice');
    assert(await fallback.isVisible(), 'orientação sem JavaScript permanece visível');
    assert.match(await fallback.innerText(), /O mapa e os filtros precisam de JavaScript\. Consulte abaixo os locais e suas fontes oficiais/);
    assert.equal(await cards.count(), 10);
  }
  assert.equal(await jump.count(), 1);
  assert.equal(await jump.getAttribute('href'), '#referencias-titulo');
  assert.equal(await jump.evaluate(a=>a.href), origin + places);
  await Promise.all([page.waitForURL(origin + places), jump.press('Enter')]);
  const sourcesTitle = page.locator('#referencias-titulo:target:focus');
  await sourcesTitle.waitFor({state:'visible'});
  assert.equal(await sourcesTitle.innerText(), 'Locais e fontes oficiais');
  const measure = () => sourcesTitle.evaluate(heading => {
    const r=heading.getBoundingClientRect();
    return {top:r.top,bottom:r.bottom,header:document.querySelector('.pd-site-header').getBoundingClientRect().bottom,viewport:innerHeight};
  });
  const inView = b => b.top >= b.header && b.bottom <= b.viewport;
  let b = await measure();
  for (let i=0; i<20 && !inView(b); i++) {
    await new Promise(resolve => setTimeout(resolve,50));
    b = await measure();
  }
  assert(inView(b), `mapa: título da lista ${width}px (JS ${activeJs}) ${JSON.stringify(b)}`);
  await page.keyboard.press('Tab');
  const firstSource = cards.first().locator('a.source');
  assert(await firstSource.evaluate(a => a === document.activeElement), 'primeiro Tab vai à fonte do primeiro local visível');
  assert.match(await firstSource.innerText(), activeJs ? /SIGAM\/SEMIL/ : /Prefeitura de Guarujá/);
  assert.equal(await cards.count(), activeJs ? 3 : 10);
  await noOverflow(page, 'mapa: lista de locais e fontes ' + width);
  console.log(`${width}px: home → mapa → lista de ${await cards.count()} locais; foco e primeira fonte (JS ${activeJs}) ${JSON.stringify(b)}`);
  const section = page.locator('section[aria-labelledby="decision-title"]');
  const link = section.getByRole('link',{name:'Abra a comparação exploratória por perfil',exact:true});
  assert.match(await link.locator('xpath=..').innerText(), /base é histórica e não auditada.*dados atuais nas fontes oficiais/);
  await followTopicWithKeyboard(page, link, '/apps/comparador-cidades/#comparador', 'mapa → comparação exploratória');
  await page.waitForLoadState('load');
  const warning = page.getByRole('heading',{name:'Referências históricas, ainda não revalidadas',exact:true});
  await warning.waitFor({state:'visible'});
  await page.waitForFunction(() => {
    const title = document.querySelector('#data-status-title');
    const rect = title?.closest('.data-warning')?.getBoundingClientRect();
    const heading = title?.getBoundingClientRect();
    const header = document.querySelector('.pd-site-header')?.getBoundingClientRect().bottom ?? 0;
    return document.activeElement === document.querySelector('#comparador:target')
      && rect && heading && rect.top >= header - 1 && rect.bottom <= innerHeight
      && heading.top >= header - 1 && heading.bottom <= innerHeight;
  });
  const method = page.getByRole('link',{name:'Confira fontes, pesos e pendências.',exact:true});
  await page.keyboard.press('Tab');
  assert.ok(await method.evaluate(el=>el===document.activeElement));
  assert.equal(await method.getAttribute('href'),'#metodologia');
  console.log(`${width}px: home → mapa → aviso da comparação exploratória → fontes por teclado`);
}

async function buyingAppsFromHome(page, width) {
  const home = '/#analise';
  const topic = '/temas/comprar-e-investir.html';
  const cities = '/apps/comparador-cidades/';
  const value = '/apps/valor-imovel/';
  await page.goto(origin + home);
  const card = await buyingTopicCard(page, width);
  await followTopicWithKeyboard(page, card, topic, `tema Comprar e investir ${width}px`);
  await noOverflow(page, `tema Comprar e investir ${width}px`);
  const topicContent = page.locator('main');
  const plannerExercise = '/apps/planejador-entrada/#comparar-aportes';
  const exerciseLink = topicContent.getByRole('link', {name:'Compare dois aportes mensais no Planejador de Entrada',exact:true});
  assert.equal(await exerciseLink.getAttribute('href'), plannerExercise);
  await followTopicWithKeyboard(page, exerciseLink, plannerExercise, `tema Compra → exemplo de dois aportes ${width}px`);
  const exercise = page.getByRole('heading', {name:'Compare dois aportes mensais',exact:true}).and(page.locator('#comparar-aportes:target'));
  await exercise.waitFor({state:'visible'});
  assert.match(await exercise.locator('xpath=..').innerText(), /30 para 15 meses/);
  await noOverflow(page, `exercício Planejador ${width}px`);
  await page.goBack();
  await page.waitForURL(origin + topic);
  console.log(`${width}px: home → tema Comprar e investir → exercício de dois aportes e retorno`);
  assert.equal(await topicContent.getByRole('link', {name:'Somar ITBI, escritura e registro informados',exact:true}).getAttribute('href'), '/apps/custo-de-compra/');
  await wealthToIncomeFromBuyingTheme(page, width, true);
  await followTopicWithKeyboard(page, topicContent.getByRole('link', { name: /Comparador de cidades/ }), cities, `Comparador de cidades ${width}px`);
  const profiles = page.locator('.profiles');
  const seasonal = profiles.getByRole('button', { name: /Renda de temporada/ });
  const housing = profiles.getByRole('button', { name: /Morar bem/ });
  await seasonal.focus();
  await page.keyboard.press('Tab');
  assert(await housing.evaluate(el => el === document.activeElement), 'profile buttons use native Tab order');
  await page.keyboard.press('Enter');
  assert.equal(await housing.getAttribute('aria-pressed'), 'true');
  assert.match(await page.locator('#ranking-status').textContent(), /Comparação atualizada para Morar bem/);
  const ranking = page.getByRole('region', { name: 'Comparação exploratória por perfil', exact: true });
  assert.equal(await ranking.count(), 1);
  const table = ranking.getByRole('region', { name: 'Tabela de cidades por perfil', exact: true });
  assert.equal(await table.count(), 1);
  await page.keyboard.press('Tab');
  assert(await table.evaluate(el => el === document.activeElement), 'the named scroll region is keyboard focusable');
  assert.equal(await table.getAttribute('aria-describedby'), 'ranking-help');
  assert.equal(await table.locator('tbody tr').count(), 12);
  assert.match(await table.innerText(), /São Sebastião/);
  assert(await table.evaluate(el => el.scrollWidth > el.clientWidth && el.scrollLeft === 0), 'the ranking starts at its first column and has more columns to the right');
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(() => document.getElementById('comparison-table').parentElement.scrollLeft > 0);
  assert(await table.evaluate(el => el === document.activeElement), 'scrolling right keeps focus inside the ranking');
  await noOverflow(page, `comparador após selecionar perfil ${width}px`);
  await page.goBack();
  await page.waitForURL(origin + topic);
  await followTopicWithKeyboard(page, topicContent.getByRole('link', { name: /Valor do imóvel Estimativa/ }), value, `Valor do imóvel ${width}px`);
  const form = page.locator('#estimador');
  const city = form.getByLabel('Cidade', { exact: true });
  const area = form.getByLabel('Área construída (m²)', { exact: true });
  await city.selectOption({ label: 'São Sebastião (R$6.500/m²)' });
  await city.focus();
  await page.keyboard.press('Tab');
  assert(await area.evaluate(el => el === document.activeElement), 'the area field follows city in native Tab order');
  await area.fill('83.5');
  await form.getByRole('button', { name: /Estimar valor/ }).press('Enter');
  const result = page.locator('#res');
  await result.waitFor({ state: 'visible' });
  assert(await result.evaluate(el => el === document.activeElement), 'keyboard focus reaches the estimate');
  assert.match(await result.locator('#valor').innerText(), /R\$/);
  const firstEstimate = await result.locator('#valor').innerText();
  const condition = form.getByLabel('Estado de conservação', { exact: true });
  assert.equal(await condition.inputValue(), '1.0', 'the exercise starts with Bom');
  assert.equal(await form.getByLabel('Quartos', { exact: true }).inputValue(), '1.05', 'the example has two bedrooms');
  assert.equal(await form.getByRole('checkbox', { checked: true }).count(), 0, 'no extras in the exercise');
  const initialInputs = await form.locator('input, select').evaluateAll(fields => Object.fromEntries(fields.map(field => [field.id, field.type === 'checkbox' ? field.checked : field.value])));
  await condition.selectOption({ label: 'Precisa reforma' });
  await form.getByRole('button', { name: /Estimar valor/ }).press('Enter');
  await result.waitFor({ state: 'visible' });
  assert.notEqual(await result.locator('#valor').innerText(), firstEstimate);
  const nextInputs = await form.locator('input, select').evaluateAll(fields => Object.fromEntries(fields.map(field => [field.id, field.type === 'checkbox' ? field.checked : field.value])));
  assert.deepEqual(nextInputs, { ...initialInputs, estado: '0.85' }, 'only the state of conservation changes');
  await noOverflow(page, `estimador com seleção e resultado ${width}px`);
  const estimateBeforeChecklist = await result.locator('#valor').innerText();
  const rangeBeforeChecklist = await result.locator('#range').innerText();
  const sourceUrl = page.url();
  const checklistPath = '/apps/checklist-vistoria/#groups';
  const checklist = result.getByRole('link', {name:'Abra os itens do Checklist de Vistoria (abre em nova aba)',exact:true});
  assert.equal(await checklist.getAttribute('href'), checklistPath);
  assert.equal(await checklist.getAttribute('target'), '_blank');
  assert.equal(await checklist.getAttribute('rel'), 'noopener noreferrer');
  assert.match(await checklist.locator('xpath=..').innerText(), /Mantenha esta simulação aberta.*só o que conferir na visita.*não são transferidos/s);
  assert.equal(await page.evaluate(() => localStorage.getItem('pd-vistoria-v1')), null, 'the fresh test context has no saved visit');
  await page.keyboard.press('Tab');
  assert(await checklist.evaluate(el => el === document.activeElement), 'result leads directly to the checklist link by Tab');
  const [visit] = await Promise.all([page.waitForEvent('popup'), checklist.press('Enter')]);
  await visit.waitForURL(origin + checklistPath);
  const visitItems = visit.locator('#groups:target');
  await visitItems.getByRole('button').first().waitFor({state:'visible'});
  assert.equal(await visitItems.locator('button[aria-pressed="true"]').count(), 0);
  assert.equal(visit.url(), origin + checklistPath);
  assert(await visit.evaluate(() => window.opener === null));
  assert.equal(page.url(), sourceUrl);
  assert(await result.isVisible());
  assert.equal(await result.locator('#valor').innerText(), estimateBeforeChecklist);
  assert.equal(await result.locator('#range').innerText(), rangeBeforeChecklist);
  assert.deepEqual(await form.locator('input, select').evaluateAll(fields => Object.fromEntries(fields.map(field => [field.id, field.type === 'checkbox' ? field.checked : field.value]))), nextInputs, 'the original estimate and inputs remain in the original tab');
  await noOverflow(visit, `Checklist após Estimador ${width}px`);
  await visit.close();
  console.log(`${width}px: Estimador → Checklist em nova aba sem alterar a simulação`);
  const sourcesPath = '/apps/relatorio-imovel/#evidencias-da-visita';
  const sourcesLink = result.getByRole('link', {name:'Registre as fontes e dúvidas no Relatório do imóvel (abre em nova aba)',exact:true});
  const forecastLink = result.getByRole('link', {name:'Compare taxas hipotéticas na Calculadora de Valorização (abre em nova aba)',exact:true});
  assert.equal(await sourcesLink.getAttribute('href'), sourcesPath);
  assert.equal(await sourcesLink.getAttribute('target'), '_blank');
  assert.equal(await sourcesLink.getAttribute('rel'), 'noopener noreferrer');
  assert.match(await sourcesLink.locator('xpath=..').innerText(), /link do anúncio, a data da consulta e o tipo de área.*preço pedido.*preço de venda comprovado/s);
  await forecastLink.focus();
  await page.keyboard.press('Tab');
  assert(await sourcesLink.evaluate(el => el === document.activeElement), 'the new link follows the existing Calculator shortcut');
  const [sourcesPage] = await Promise.all([page.waitForEvent('popup'),sourcesLink.press('Enter')]);
  try {
    await sourcesPage.waitForURL(origin + sourcesPath);
    const evidence = sourcesPage.locator('#evidencias-da-visita:target');
    assert.equal(await evidence.getByLabel('Fontes e datas de confirmação',{exact:true}).inputValue(), '');
    assert.equal(await evidence.getByLabel('Pontos a confirmar',{exact:true}).inputValue(), '');
    assert.equal(await sourcesPage.evaluate(() => document.referrer), '');
    assert.equal(await sourcesPage.evaluate(() => window.opener), null);
    await noOverflow(sourcesPage, `Relatório após Estimador ${width}px`);
  } finally { await sourcesPage.close(); }
  assert.equal(page.url(),sourceUrl);
  assert.equal(await area.inputValue(),'83.5');
  assert.equal(await result.locator('#valor').innerText(),estimateBeforeChecklist);
  assert.equal(await result.locator('#range').innerText(),rangeBeforeChecklist);
  console.log(`${width}px: Estimador → evidências no Relatório sem perder o cenário nem transferir dados`);
  const areaHelp = form.locator('#area-ajuda').getByRole('link',{name:'Veja qual medida usar antes de estimar',exact:true});
  await area.focus();
  await page.keyboard.press('Tab');
  assert(await areaHelp.evaluate(el=>el===document.activeElement), 'the field is followed by its area guide link');
  await followTopicWithKeyboard(page, areaHelp, '/apps/guia-de-uso.html#conferir-metragem', 'Estimador → qual metragem usar');
  const areaGuide = page.locator('aside#conferir-metragem:target');
  await areaGuide.getByRole('heading',{name:'Qual metragem usar para comparar dois imóveis?',exact:true}).waitFor({state:'visible'});
  await page.waitForFunction(() => {
    const target = document.querySelector('#conferir-metragem');
    const rect = target.querySelector('h3').getBoundingClientRect();
    const headerBottom = document.querySelector('.pd-site-header')?.getBoundingClientRect().bottom ?? 0;
    return document.activeElement===target && rect.top>=headerBottom && rect.bottom<=innerHeight;
  });
  await noOverflow(page, 'guia de metragem ' + width);
  console.log(`${width}px: home → Comprar e investir → Comparador e Estimador por teclado, sem transbordo`);
}

async function valueEstimatorWithoutJs(page, width) {
  await page.goto(origin + '/apps/valor-imovel/');
  const result = page.locator('section#res');
  assert(await result.isHidden());
  assert(await result.locator('a[href="/apps/checklist-vistoria/#groups"]').isHidden());
  const fallback = page.getByRole('link', {name:'Consultar a tabela de referências históricas',exact:true});
  assert.match(await fallback.locator('xpath=..').innerText(), /Sem ele, o formulário não calcula/);
  assert.equal(await fallback.getAttribute('href'), '#tabela-nota');
  await fallback.focus();
  assert(await fallback.evaluate(el => el === document.activeElement), 'the native table fallback receives keyboard focus');
  await Promise.all([page.waitForURL(origin + '/apps/valor-imovel/#tabela-nota'), page.keyboard.press('Enter')]);
  assert.match(await page.locator('#tabela-nota:target').innerText(), /não comprovam preços atuais/);
  await noOverflow(page, 'estimador sem JavaScript ' + width);
}

async function financingPracticeFromHome(page, width) {
  const home = origin + '/temas/academy.html';
  const path = '/blog/simulado-tti-questoes-gabarito-comentado.html#questao-7';
  await page.goto(home);
  const academy = page.locator('#academy');
  assert.equal(await academy.getByRole('link').count(), 4, 'original three Academy links and one practice link');
  const feature = academy.getByRole('link', {name:'responda às questões de SAC e Price', exact:true});
  assert.equal(await feature.getAttribute('href'), path);
  assert.equal(await page.locator(`a[href="${path}"]`).count(), 1);
  await noOverflow(page, `home Academy ${width}px`);
  await feature.press('Enter');
  await page.waitForURL(origin + path);
  await page.waitForFunction(() => {
    const title = document.querySelector('#questao-7').getBoundingClientRect();
    const header = document.querySelector('.pd-site-header').getBoundingClientRect();
    return title.top >= header.bottom && title.bottom < innerHeight;
  });
  assert(await page.getByRole('heading', {name:'8. Price', exact:true}).isVisible());
  const footerReading = page.locator('footer #pdFlBoletim');
  const bulletinPath = '/docs/inteligencia/boletim-diario.html#acompanhar';
  const bulletin = footerReading.getByRole('link',{name:'Ver o boletim e como acompanhar por RSS',exact:true});
  await bulletin.waitFor({state:'visible'});
  assert.equal(await bulletin.getAttribute('href'), bulletinPath);
  assert.equal(await footerReading.locator('form,input,button,[onclick]').count(), 0);
  assert.equal(await page.locator('footer #pdFlForm, footer #pdFlEmail, footer #pdFlNome, footer #pdFlOk').count(), 0);
  assert.equal(await page.locator('footer a[href*="politica-de-privacidade"]').count(), 1);
  await noOverflow(page, `rodapé sem cadastro ${width}px`);
  await bulletin.press('Enter');
  await page.waitForURL(origin + bulletinPath);
  const rss = page.locator('#acompanhar:target');
  assert(await rss.getByRole('heading',{name:'Receba novas edições no seu leitor de RSS',exact:true}).isVisible());
  assert.equal(await rss.getByRole('link',{name:'Abrir o arquivo RSS (XML)',exact:true}).getAttribute('href'), '/docs/inteligencia/feed.xml');
  assert.match(await rss.innerText(), /A assinatura por e-mail ainda não está ativa/);
  await page.goBack();
  await page.waitForURL(origin + path);
  await noOverflow(page, `simulado de TTI ${width}px`);
  await page.locator('#praticar-sac-price').getByRole('link', {name:'Simulador de financiamento: SAC × Price', exact:true}).press('Enter');
  await page.waitForURL(origin + '/apps/calculadora-financiamento/');
  assert(await page.getByRole('button', {name:'Comparar SAC e Price', exact:true}).isVisible());
  await page.goBack();
  await page.waitForURL(origin + path);
  await page.goBack();
  await page.waitForURL(home);
  console.log(`${width}px: home Academy → questões de TTI → simulador SAC e Price → voltar`);
}

async function freeHostingToolsShortcut(page, width) {
  const targetPath = '/temas/airbnb-e-temporada.html#ferramentas-temporada';
  const freeShortcut = page.getByRole('link', {name:'Ver ferramentas gratuitas', exact:true});
  assert.equal(await freeShortcut.count(), 1, 'a única chamada para o conjunto de ferramentas');
  assert.equal(await freeShortcut.getAttribute('href'), '#ferramentas-temporada');
  await freeShortcut.focus();
  assert(await freeShortcut.evaluate(el => el === document.activeElement));
  await Promise.all([page.waitForURL(origin + targetPath), page.keyboard.press('Enter')]);
  const target = page.locator('#ferramentas-temporada:target');
  const isFocusedAndVisible = () => target.evaluate(el => {
    const header = document.querySelector('.pd-site-header')?.getBoundingClientRect().bottom ?? 0;
    const rect = el.getBoundingClientRect();
    return el === document.activeElement && rect.top >= header - 1 && rect.top < innerHeight && rect.bottom > header;
  });
  let landed = false;
  for (let i = 0; i < 40; i++) {
    if ((landed = await isFocusedAndVisible())) break;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert(landed, 'the free resources receive focus and stay below the header');
  const firstResource = target.getByRole('link', {name:'Guias do anfitrião', exact:true});
  await page.keyboard.press('Tab');
  assert(await firstResource.evaluate(el => el === document.activeElement), 'first Tab remains in the list of free resources');
  assert.equal(await firstResource.getAttribute('href'), '/anfitrioes/index.html');
  await noOverflow(page, 'atalho de ferramentas gratuitas do tema ' + width);
  console.log(`${width}px: atalho do tema → ferramentas gratuitas, foco e primeiro Tab`);
  await page.goBack({waitUntil:'domcontentloaded'});
  await page.waitForURL(origin + '/temas/airbnb-e-temporada.html');
}

async function turnoverFromHome(page, width) {
  const home = origin + '/temas/airbnb-e-temporada.html';
  const path = '/anfitrioes/checklists-anfitrioes.html#intervalo-entre-reservas';
  await page.goto(home);
  const feature = page.locator('#central-airbnb-booking').getByRole('link', {name:'Calcule quanto tempo sobra entre reservas', exact:true});
  assert.equal(await page.locator(`a[href="${path}"]`).count(), 1);
  assert.equal(await feature.getAttribute('href'), path);
  assert(await feature.isVisible());
  await feature.press('Enter');
  await page.waitForURL(origin + path);
  assert(await page.getByRole('heading', {name:'Planeje o intervalo entre reservas', exact:true}).isVisible());
  assert(await page.getByRole('button', {name:'Calcular intervalo', exact:true}).isEnabled());
  await noOverflow(page, `intervalo entre reservas ${width}px`);
  await page.goBack();
  assert.equal(page.url(), home);
  console.log(`${width}px: home → estimativa de intervalo entre reservas → voltar`);
  if (width === 390 || width === 1280) {
    const landing = '/#destaques-titulo';
    await page.goto(origin + landing);
    const seasonal = page.locator('.highlight').filter({has:page.getByRole('heading',{name:'Prepare a chegada dos hóspedes',exact:true})});
    const teaser = seasonal.getByRole('link',{name:'estime o tempo entre reservas',exact:true});
    assert.match(await teaser.locator('xpath=..').innerText(),
      /estime o tempo entre reservas antes de combinar a chegada\. Depois de confirmar a janela com a equipe, abra pelo planejador o modelo de chegada em outra aba, sem perder a estimativa\./);
    await followTopicWithKeyboard(page, teaser, path, 'home inicial → intervalo entre reservas');
    await page.getByRole('button',{name:'Preencher exemplo',exact:true}).press('Enter');
    const buffer = page.getByLabel('Margem para imprevistos (min)',{exact:true});
    await buffer.fill('31');
    await page.getByRole('button',{name:'Calcular intervalo',exact:true}).press('Enter');
    const result = page.getByRole('region',{name:'Resultado da estimativa',exact:true});
    const estimate = await result.innerText();
    assert.match(estimate,/Sobram 59 min/);

    const shortcut = page.getByRole('link',{name:'abra o modelo de mensagem de chegada (abre em nova aba)',exact:true});
    const modelPath = '/anfitrioes/central-stays.html#instrucoes-checkin';
    assert.equal(await shortcut.getAttribute('href'),modelPath);
    assert.equal(await shortcut.getAttribute('rel'),'noopener noreferrer');
    const [model] = await Promise.all([page.waitForEvent('popup'),shortcut.press('Enter')]);
    try {
      await model.waitForURL(origin + modelPath,{waitUntil:'load'});
      const anchor = model.locator('#instrucoes-checkin:target:focus');
      assert.match(await anchor.innerText(),/Instruções de chegada/);
      await model.waitForFunction(() => {
        const heading = document.getElementById('instrucoes-checkin').getBoundingClientRect();
        return heading.top >= (document.querySelector('.pd-site-header')?.getBoundingClientRect().bottom ?? 0) - 1
          && heading.bottom <= innerHeight;
      });
      assert.match(await model.locator('#msg-checkin').innerText(),/\[início\].*\[fim\].*\[horário previsto\]/);
      assert.equal(await model.evaluate(() => document.referrer),'');
      assert.equal(await model.evaluate(() => window.opener),null);
      await model.keyboard.press('Tab');
      assert(await model.locator('button[data-copy="msg-checkin"]').evaluate(el=>el===document.activeElement));
    } finally { await model.close(); }
    assert.equal(page.url(),origin + path);
    assert.equal(await buffer.inputValue(),'31');
    assert.equal(await result.innerText(),estimate);
    await page.goBack({waitUntil:'domcontentloaded'});
    await page.waitForURL(origin + landing);
    await page.goto(home);
    console.log(`${width}px: home inicial → estimativa de intervalo → modelo de chegada por teclado, sem perder a estimativa`);
  }

  if (width === 390 || width === 1280) {
    await page.goto(origin + '/#temas');
    const topic = page.locator('a#central-airbnb-booking');
    assert.match(await topic.locator('p').innerText(),
      /Depois de conferir o check-out, abra pelo checklist o modelo de agradecimento em outra aba, sem perder as marcações\./);
    await followTopicWithKeyboard(page, topic, '/temas/airbnb-e-temporada.html', 'home → tema Airbnb e temporada');
    await freeHostingToolsShortcut(page, width);
  }
  const checkoutPath = '/anfitrioes/checklists-anfitrioes.html#checkout-title';
  const checkoutLink = page.locator('#central-airbnb-booking').getByRole('link', {name:'abra as tarefas de check-out e próxima reserva', exact:true});
  await followTopicWithKeyboard(page, checkoutLink, checkoutPath, `atalho check-out ${width}px`);
  const checkout = page.getByRole('region', {name:'4. Check-out e próxima reserva', exact:true});
  const heading = checkout.locator('#checkout-title:target');
  await heading.waitFor({state:'visible'});
  await page.waitForFunction(() => {
    const target = document.getElementById('checkout-title').getBoundingClientRect();
    const header = document.querySelector('.pd-site-header')?.getBoundingClientRect();
    return target.top >= (header?.bottom ?? 0) && target.bottom <= innerHeight;
  });
  assert(await checkout.getByRole('checkbox',{name:'Confirmar devolução de chaves ou encerramento do acesso digital.'}).isVisible());
  assert(await checkout.getByRole('checkbox',{name:'Inspecionar ambientes e comparar o inventário com o registro anterior.'}).isVisible());
  if (width === 390 || width === 1280) {
    const task = checkout.getByRole('checkbox',{name:/^Confirmar devolução de chaves ou encerramento do acesso digital\.(?: — concluída)?$/});
    const wasChecked = await task.isChecked();
    if (!wasChecked) await task.press('Space');
    assert(await task.isChecked());
    const thanks = checkout.getByRole('link',{name:'abra o modelo de agradecimento pós-estadia (abre em nova aba)',exact:true});
    const thanksPath = '/anfitrioes/central-stays.html#agradecimento-pos-estadia';
    assert.equal(await thanks.getAttribute('href'),thanksPath);
    assert.equal(await thanks.getAttribute('rel'),'noopener noreferrer');
    const [model] = await Promise.all([page.waitForEvent('popup'),thanks.press('Enter')]);
    try {
      await model.waitForURL(origin + thanksPath,{waitUntil:'load'});
      const title = model.locator('#agradecimento-pos-estadia:target:focus');
      assert.equal(await title.innerText(),'4. Agradecimento pós-estadia');
      await model.waitForFunction(() => {
        const rect = document.querySelector('#agradecimento-pos-estadia').getBoundingClientRect();
        return rect.top >= (document.querySelector('.pd-site-header')?.getBoundingClientRect().bottom || 0) - 1 && rect.bottom <= innerHeight;
      });
      assert.match(await model.locator('#msg-checkout').innerText(),/\[nome\].*Obrigado por se hospedar conosco/);
      assert.equal(await model.evaluate(()=>document.referrer),'');
      assert.equal(await model.evaluate(()=>window.opener),null);
      await model.keyboard.press('Tab');
      assert(await model.locator('button[data-copy="msg-checkout"]').evaluate(el=>el===document.activeElement));
    } finally { await model.close(); }
    assert.equal(page.url(),origin + checkoutPath);
    assert(await task.isChecked());
    if (!wasChecked) await task.press('Space');
    console.log(`${width}px: home → tema Airbnb → checklist de saída → agradecimento pós-estadia, sem perder marcação`);
  }
  await noOverflow(page, `tarefas de check-out ${width}px`);
  await page.goBack({waitUntil:'domcontentloaded'});
  assert.equal(page.url(), home);
  console.log(`${width}px: tema Airbnb → tarefas de check-out → voltar`);
}

async function pendingHostArrivalExercise(page, width) {
  await page.goto(origin + '/#destaques-titulo');
  const seasonal = page.locator('.highlight').filter({has:page.getByRole('heading',{name:'Prepare a chegada dos hóspedes',exact:true})});
  await followTopicWithKeyboard(page, seasonal.getByRole('link',{name:'estime o tempo entre reservas',exact:true}),
    '/anfitrioes/checklists-anfitrioes.html#intervalo-entre-reservas', 'home → planejar troca');
  const planner = page.locator('#intervalo-entre-reservas');
  const guide = planner.getByRole('link',{name:'Veja como repassar uma reposição pendente ou ajustar as noites disponíveis',exact:true});
  await followTopicWithKeyboard(page, guide, '/apps/guia-de-uso.html#troca-no-mesmo-dia', 'planejador → guia da troca');
  const caseText = page.locator('#troca-no-mesmo-dia:target').getByText('Exercício fictício: o intervalo é suficiente, mas a janela ainda não foi confirmada.',{exact:true});
  assert(await caseText.isVisible());
  assert.match(await caseText.locator('xpath=..').innerText(),
    /quem entrega as chaves ainda não confirmou o horário.*“Pode chegar às 14h30”.*“Recebi seu pedido de chegada\. Vou confirmar com a equipe e aviso quando tiver um horário”\?.*segunda diz que o pedido foi recebido, sem confirmar a chegada.*não copie nem envie a resposta/s);
  console.log(`${width}px: home → planejador → exercício de chegada ainda não confirmada por teclado`);
}

async function seasonalOperationsFromHome(page, width) {
  const home = origin + '/temas/airbnb-e-temporada.html';
  const target = '/blog/ocupacao-gestao-automatica-locacao-temporada-litoral-2026.html#exemplo-ilustrativo';
  await page.goto(home);
  const description = "Calcule a diária com seus custos, compare temporada com aluguel anual e use o checklist para preparar a chegada dos hóspedes.";
  assert.equal(await page.locator('meta[name="description"]').getAttribute('content'), description);
  assert.equal(await page.locator('meta[property="og:description"]').getAttribute('content'), description);
  assert.equal(JSON.parse(await page.locator('script[type="application/ld+json"]').textContent()).description, description);
  assert.equal(await page.locator('link[rel="canonical"]').getAttribute('href'), home);
  const routes = [
    '/ferramentas/calculadora-diaria-ideal-airbnb-2026.html', '/apps/temporada-ou-anual/',
    '/anfitrioes/checklists-anfitrioes.html#safety-title',
  ];
  for (const href of routes) {
    assert(await page.locator('main a[href="' + href + '"]').isVisible(), 'description names an available resource');
  }
  const feature = page.locator('#central-airbnb-booking').getByRole('link', {name:'Acompanhe ocupação e dúvidas de chegada', exact:true});
  assert.equal(await feature.getAttribute('href'), target);
  assert.equal(await page.locator(`a[href="${target}"]`).count(), 1);
  await noOverflow(page, `recursos de anfitriões ${width}px`);
  await feature.press('Enter');
  await page.waitForURL(origin + target);
  const example = page.locator('[aria-labelledby="exemplo-ilustrativo"]');
  assert(await example.getByRole('heading', {name:'Exemplo ilustrativo: como testar a rotina de temporada', exact:true}).isVisible());
  await page.waitForFunction(() => {
    const title = document.getElementById('exemplo-ilustrativo').getBoundingClientRect();
    const header = document.querySelector('.pd-site-header').getBoundingClientRect();
    return title.top >= header.bottom && title.bottom < innerHeight;
  });
  await example.getByRole('link', {name:'modelo da mensagem de chegada na Central Stays', exact:true}).press('Enter');
  await page.waitForURL(origin + '/anfitrioes/central-stays.html#msg-checkin');
  assert(await page.locator('#msg-checkin').isVisible());
  await page.goBack();
  await page.waitForURL(origin + target);
  await page.goBack();
  await page.waitForURL(home);
  console.log(`${width}px: home → roteiro ilustrativo da temporada → Central Stays → voltar`);
}

async function monthlyStaysFromHome(page, width, activeJs = true) {
  const home = origin + '/';
  const destination = '/anfitrioes/central-stays.html#calculadora';
  await page.goto(home);
  const card = page.locator('.highlight').filter({has:page.getByRole('heading',{name:'Prepare a chegada dos hóspedes',exact:true})});
  const shortcut = card.getByRole('link',{name:'estime a receita e o resultado da locação na Central Stays',exact:true});
  assert.equal(await page.locator(`a[href="${destination}"]`).count(), 1);
  assert.match(await shortcut.locator('xpath=..').innerText(), /noites efetivamente ocupadas.*campo de noites traz um atalho para conferir o calendário/s);
  assert.match(await shortcut.locator('xpath=..').innerText(), /atalho do cenário mensal: a Calculadora de Diária abre em outra aba, sem transferir valores\./);
  await noOverflow(page, `home da Central Stays ${width}px`);
  await followTopicWithKeyboard(page, shortcut, destination, `home → Central Stays ${width}px; JS: ${activeJs}`);
  const calculator = page.locator('#calculadora:target');
  await calculator.getByRole('heading',{name:'Calculadora de cenário mensal',exact:true}).waitFor({state:'visible'});
  // Poll from Node so the browser can finish the anchor scroll even with page JavaScript off.
  const readGeometry = () => page.evaluate(() => {
    const heading = document.querySelector('#calculator-title').getBoundingClientRect();
    const header = document.querySelector('.pd-site-header')?.getBoundingClientRect();
    return {top: heading.top, bottom: heading.bottom, headerBottom: header?.bottom ?? null,
      viewportHeight: innerHeight, scrollY, scrollMargin: getComputedStyle(document.querySelector('#calculadora')).scrollMarginTop};
  });
  const headingInView = rect => rect.headerBottom !== null && rect.top >= rect.headerBottom && rect.bottom <= rect.viewportHeight;
  let geometry = await readGeometry();
  const deadline = Date.now() + 3000;
  while (!headingInView(geometry) && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 50));
    geometry = await readGeometry();
  }
  assert(headingInView(geometry), `Central Stays title obscured at ${width}px (JS: ${activeJs}): ${JSON.stringify(geometry)}`);
  const nights = calculator.getByRole('spinbutton',{name:'Noites ocupadas no mês',exact:true});
  assert.ok(await nights.isVisible());
  if (activeJs) {
    await nights.fill('1');
    assert.match(await calculator.locator('#gross').innerText(), /R\$\s*350,00/);
    assert.match(await calculator.locator('#net').innerText(), /-R\$\s*902,50/);
  }
  if (!activeJs) await nights.fill('1');
  assert.equal(await nights.getAttribute('aria-describedby'), 'nights-help nights-error');
  const help = calculator.locator('#nights-help');
  assert.match(await help.innerText(), /mesmo imóvel e mês.*número de noites efetivamente ocupadas, não a porcentagem.*Exclua cancelamentos e reservas em que o hóspede não compareceu.*Nenhum dado é transferido/s);
  const calendarPath = '/anfitrioes/central-priceplabs.html#ocupacao-do-periodo';
  const calendarLink = help.getByRole('link', {name:'confira o calendário na calculadora de ocupação (abre em nova aba)', exact:true});
  assert.equal(await calendarLink.getAttribute('href'), calendarPath);
  assert.equal(await calendarLink.getAttribute('target'), '_blank');
  assert.match(await calendarLink.getAttribute('rel'), /\bnoopener\b/);
  assert.equal(await calculator.locator('a[href="' + calendarPath + '"]').count(), 1);
  const monthlyResult = await calculator.locator('#calc-result').innerText();
  await nights.focus();
  await page.keyboard.press('Tab');
  assert(await calendarLink.evaluate(el => el === document.activeElement));
  const [calendar] = await Promise.all([page.waitForEvent('popup'), page.keyboard.press('Enter')]);
  try {
    await calendar.waitForURL(origin + calendarPath);
    const period = calendar.locator('#ocupacao-do-periodo:target');
    await period.getByRole('heading', {name:'Qual foi a ocupação do período?', exact:true}).waitFor({state:'visible'});
    assert(await calendar.evaluate(() => window.opener === null));
    assert.equal(new URL(calendar.url()).search, '');
    for (const id of ['periodo-total', 'periodo-bloqueadas', 'periodo-reservadas']) {
      assert.equal(await period.locator('#' + id).inputValue(), '', 'no monthly data prefilled in calendar');
    }
    const reversePath = '/anfitrioes/central-stays.html#calculadora';
    const reverse = period.getByRole('link',{name:'abra a calculadora mensal da Central Stays (abre em nova aba)',exact:true});
    assert.equal(await period.locator('a[href="' + reversePath + '"]').count(),1);
    assert.equal(await reverse.getAttribute('href'),reversePath);
    assert.equal(await reverse.getAttribute('target'),'_blank');
    assert.equal(await reverse.getAttribute('rel'),'noopener noreferrer');
    assert.match(await reverse.locator('xpath=..').innerText(), /mesmo imóvel e mês.*noites efetivamente ocupadas.*cancelamentos.*não informe o percentual.*Nenhum dado é transferido/s);
    const sourceResult = period.locator('#periodo-resultado');
    if (activeJs) {
      for (const [id,value] of [['periodo-total','30'], ['periodo-bloqueadas','5'], ['periodo-reservadas','10']]) {
        await period.locator('#' + id).fill(value);
      }
      await period.getByRole('button',{name:'Calcular ocupação do período',exact:true}).press('Enter');
      assert.match(await sourceResult.innerText(), /40%/);
    }
    const sourceBefore = await sourceResult.innerText();
    const [monthly] = await Promise.all([calendar.waitForEvent('popup'), reverse.press('Enter')]);
    try {
      await monthly.waitForURL(origin + reversePath);
      const monthlyForm = monthly.locator('#calculadora:target');
      await monthlyForm.getByRole('heading',{name:'Calculadora de cenário mensal',exact:true}).waitFor({state:'visible'});
      const occupied = monthlyForm.getByLabel('Noites ocupadas no mês',{exact:true});
      assert.equal(await occupied.inputValue(),'15','new calculator keeps its example instead of receiving the calendar counts');
      assert.equal(new URL(monthly.url()).search,'');
      assert.ok(await monthly.evaluate(()=>window.opener===null));
      if (activeJs) {
        await occupied.fill('8');
        assert.match(await monthlyForm.locator('#gross').innerText(), /R\$\s*2\.800,00/);
      } else assert.ok(await monthlyForm.locator('#calc-result').isHidden());
      assert.equal(await sourceResult.innerText(),sourceBefore);
    } finally { await monthly.close(); }
    await noOverflow(calendar, `ocupação do período após Central Stays ${width}px`);
  } finally { await calendar.close(); }
  assert.equal(page.url(), origin + destination);
  assert.equal(await nights.inputValue(), '1');
  assert.equal(await calculator.locator('#calc-result').innerText(), monthlyResult);
  const dailyPath = '/ferramentas/calculadora-diaria-ideal-airbnb-2026.html#form-calculo';
  const dailyLink = calculator.getByRole('link', {name:'Estime a diária com seus custos e sua hipótese de ocupação (abre em nova aba)',exact:true});
  assert.equal(await dailyLink.getAttribute('href'), dailyPath);
  assert.equal(await dailyLink.getAttribute('target'), '_blank');
  assert.equal(await dailyLink.getAttribute('rel'), 'noopener noreferrer');
  assert.match(await dailyLink.locator('xpath=..').innerText(), /não é preço de mercado.*manualmente.*nenhum dado é transferido/);
  const inputsBeforeDaily = await calculator.locator('input').evaluateAll(inputs => inputs.map(input => input.value));
  await page.bringToFront();
  await calculator.getByLabel('Outros custos mensais (R$)',{exact:true}).focus();
  await page.keyboard.press('Tab');
  if (activeJs) {
    assert(await calculator.locator('#calculate').evaluate(el => el === document.activeElement));
    await page.keyboard.press('Tab');
  }
  assert(await dailyLink.evaluate(el => el === document.activeElement));
  const [daily] = await Promise.all([page.waitForEvent('popup'), page.keyboard.press('Enter')]);
  try {
    await daily.waitForURL(origin + dailyPath);
    const dailyForm = daily.locator('#form-calculo:target:focus');
    await dailyForm.getByRole('spinbutton',{name:'Ocupação esperada (%)',exact:true}).waitFor({state:'visible'});
    assert.equal(new URL(daily.url()).search, '');
    assert(await daily.evaluate(() => window.opener === null && !document.referrer));
    assert(await daily.locator('#resultado').isHidden(), 'no calculation was triggered by navigation');
  } finally { await daily.close(); }
  await page.bringToFront();
  assert.equal(page.url(), origin + destination);
  assert.deepEqual(await calculator.locator('input').evaluateAll(inputs => inputs.map(input => input.value)), inputsBeforeDaily);
  assert.equal(await calculator.locator('#calc-result').innerText(), monthlyResult);

  const roiPath = '/apps/simulador-roi-temporada/#roi-form-title';
  const roiLink = page.locator('#guias').getByRole('link',{name:'simulador de retorno da temporada (abre em nova aba)',exact:true});
  assert.equal(await page.locator('a[href="' + roiPath + '"]').count(),1);
  assert.equal(await roiLink.getAttribute('href'),roiPath);
  assert.equal(await roiLink.getAttribute('target'),'_blank');
  assert.equal(await roiLink.getAttribute('rel'),'noopener noreferrer');
  assert.match(await roiLink.locator('xpath=..').innerText(),/Noites disponíveis por ano.*Não use as noites ocupadas nem o saldo de um único mês.*Nenhum valor é transferido/s);
  await roiLink.focus();
  assert(await roiLink.evaluate(el => el===document.activeElement));
  const [annual] = await Promise.all([page.waitForEvent('popup'),page.keyboard.press('Enter')]);
  try {
    await annual.waitForURL(origin + roiPath);
    const annualHeading = annual.locator('#roi-form-title:target');
    await annualHeading.waitFor({state:'visible'});
    const readAnnual = () => annualHeading.evaluate(heading => {
      const box=heading.getBoundingClientRect(), nav=document.querySelector('.pd-site-header');
      return {focused:heading===document.activeElement,top:box.top,bottom:box.bottom,
        header:nav?.getBoundingClientRect().bottom ?? null,height:innerHeight};
    });
    const reachedAnnual = rect => rect.focused && rect.header!==null && rect.top>=rect.header-1 && rect.bottom<=rect.height;
    const end = Date.now() + 3000;
    let rect = await readAnnual();
    while (!reachedAnnual(rect) && Date.now() < end) {
      await new Promise(resolve => setTimeout(resolve,50));
      rect = await readAnnual();
    }
    assert(reachedAnnual(rect),`ROI por ano no destino em ${width}px (JS ${activeJs}): ${JSON.stringify(rect)}`);
    assert.equal(await annual.getByRole('spinbutton',{name:'Noites disponíveis por ano',exact:true}).inputValue(),'200');
    assert.equal(await annual.getByRole('spinbutton',{name:'Ocupação das noites disponíveis (%)',exact:true}).inputValue(),'55');
    assert.equal(await annual.getByRole('spinbutton',{name:'Custos operacionais anuais (R$)',exact:true}).inputValue(),'38000');
    assert(await annual.evaluate(() => window.opener===null && !document.referrer));
    assert.equal(new URL(annual.url()).search,'');
    await noOverflow(annual,`ROI por ano vindo da Central Stays ${width}px`);
  } finally { await annual.close(); }
  await page.bringToFront();
  assert(await roiLink.evaluate(el => el===document.activeElement));
  assert.equal(page.url(),origin + destination);
  assert.equal(await nights.inputValue(),'1');
  assert.equal(await calculator.locator('#calc-result').innerText(),monthlyResult);
  console.log(`${width}px: cenário mensal → ROI anual em aba protegida; entradas e resultado preservados (JS ${activeJs})`);
  await noOverflow(page, `calculadora mensal da Central Stays ${width}px`);
  await page.goBack({waitUntil:'domcontentloaded'});
  await page.waitForURL(home);
  assert.ok(await shortcut.isVisible());
  console.log(`${width}px: home → calculadora mensal da Central Stays → voltar (JS: ${activeJs})`);
}

async function staysDiagnosticRefresh(page, width, activeJs = true) {
  const subject = '/cases/rede-aplicativos-praia-digital.html#diagnostico-hospedagem';
  await page.goto(origin + subject);
  const entry = page.locator('section[aria-labelledby="diagnostico-hospedagem"]').getByRole('link',{name:'diagnóstico da Central Stays',exact:true});
  const path = '/anfitrioes/central-stays.html#diagnostico';
  // The previous journey may have closed a popup; restore the source tab first.
  if (!activeJs) await page.bringToFront();
  await followTopicWithKeyboard(page, entry, path, 'caso → diagnóstico da Central Stays', activeJs ? 0 : 1500);
  await page.locator('#diagnostico:target').getByRole('heading',{name:'Diagnóstico operacional guiado',exact:true}).waitFor({state:'visible'});
  await page.goto(origin + '/');
  const seasonal = page.locator('article.highlight').filter({has:page.getByRole('heading',{name:'Prepare a chegada dos hóspedes',exact:true})});
  const homeEntry = seasonal.getByRole('link',{name:'faça o diagnóstico operacional da Central Stays',exact:true});
  assert.equal(await page.locator('a[href="' + path + '"]').count(),1);
  assert.match(await homeEntry.locator('xpath=..').innerText(), /Ainda não revisa as tarifas com frequência/);
  const weeklyPath = '/anfitrioes/central-priceplabs.html#checklist';
  const weeklyEntry = seasonal.getByRole('link',{name:'Revise tarifas e calendário no checklist semanal',exact:true});
  assert.equal(await page.locator('a[href="' + weeklyPath + '"]').count(),1);
  assert.match(await homeEntry.locator('xpath=..').innerText(), /Já tem uma rotina\? Revise tarifas e calendário no checklist semanal\./);
  await homeEntry.focus();
  await page.keyboard.press('Tab');
  assert.ok(await weeklyEntry.evaluate(el=>el===document.activeElement));
  await followTopicWithKeyboard(page, weeklyEntry, weeklyPath, 'home → checklist semanal de tarifas');
  const directWeekly = page.locator('section#checklist:target');
  const weeklyTitle = directWeekly.getByRole('heading',{name:'Checklist semanal do anfitrião',exact:true});
  await weeklyTitle.waitFor({state:'visible'});
  assert.ok(await directWeekly.evaluate(el=>el===document.activeElement));
  const checks=directWeekly.getByRole('checkbox');
  assert.equal(await checks.count(),8);
  assert.equal(await directWeekly.locator('input:checked').count(),0);
  await page.keyboard.press('Tab');
  assert.ok(await checks.first().evaluate(el=>el===document.activeElement));
  await noOverflow(page, 'checklist semanal de tarifas pela home ' + width);
  await page.goBack({waitUntil:'domcontentloaded'});
  await page.waitForURL(origin + '/');
  console.log(`${width}px: home → checklist semanal vazio por teclado (JS ${activeJs})`);
  const monthly = seasonal.getByRole('link',{name:'estime a receita e o resultado da locação na Central Stays',exact:true});
  const samplePath = '/cases/rede-aplicativos-praia-digital.html#ocupacao-e-cenario-mensal';
  const sampleLink = seasonal.getByRole('link',{name:'Veja um exercício fictício para levar as noites ocupadas ao cenário mensal', exact:true});
  assert.equal(await page.locator('a[href="' + samplePath + '"]').count(),1);
  await monthly.focus();
  await page.keyboard.press('Tab');
  assert.ok(await sampleLink.evaluate(el=>el===document.activeElement));
  await page.keyboard.press('Tab');
  assert.ok(await homeEntry.evaluate(el=>el===document.activeElement));
  await followTopicWithKeyboard(page, sampleLink, samplePath, 'home → exemplo fictício de noites e cenário mensal');
  const sampleHeading = page.locator('#ocupacao-e-cenario-mensal:target');
  await sampleHeading.waitFor({state:'visible'});
  const readSample = () => sampleHeading.evaluate(heading => {
    const rect = heading.getBoundingClientRect();
    const header = document.querySelector('.pd-site-header');
    return {focus: document.activeElement === heading, top: rect.top, bottom: rect.bottom,
      headerBottom: header?.getBoundingClientRect().bottom ?? null, viewport: innerHeight};
  });
  const sampleVisible = g => g.focus && g.headerBottom !== null && g.top >= g.headerBottom - 1 && g.bottom <= g.viewport;
  let position = await readSample();
  const sampleDeadline = Date.now() + 3000;
  while (!sampleVisible(position) && Date.now() < sampleDeadline) {
    await new Promise(resolve => setTimeout(resolve, 50));
    position = await readSample();
  }
  assert(sampleVisible(position), `exercício oculto ou sem foco em ${width}px (JS: ${activeJs}): ${JSON.stringify(position)}`);
  assert.equal(await sampleHeading.innerText(), 'Quais noites passam para o cenário mensal?');
  assert.match(await sampleHeading.locator('xpath=following-sibling::p[1]').innerText(), /Exercício fictício.*30 noites.*24 disponíveis.*12 noites efetivamente ocupadas/s);
  assert.match(await sampleHeading.locator('xpath=following-sibling::ol[1]').innerText(), /12 de 24 noites disponíveis, ou 50%.*digite 12.*não 50%.*Nada é transferido/s);
  const sampleCalculator = sampleHeading.locator('xpath=following-sibling::ol[1]').getByRole('link',{name:'calculadora de ocupação do período', exact:true});
  await page.keyboard.press('Tab');
  assert.ok(await sampleCalculator.evaluate(el=>el===document.activeElement));
  await noOverflow(page, 'exercício de ocupação e cenário mensal ' + width);
  await page.goBack({waitUntil:'domcontentloaded'});
  await page.waitForURL(origin + '/');
  await followTopicWithKeyboard(page, homeEntry, path, 'home → diagnóstico da Central Stays');
  // Poll from Node, including contexts with JavaScript disabled on the page.
  const targetGeometry = () => page.evaluate(() => {
    const target = document.querySelector('#diagnostico:target');
    const heading = target?.querySelector('h2')?.getBoundingClientRect();
    const headerBottom = document.querySelector('.pd-site-header')?.getBoundingClientRect().bottom ?? 0;
    return {target:target?.id, active:document.activeElement?.id || document.activeElement?.tagName,
      top:heading?.top, bottom:heading?.bottom, headerBottom, viewport:innerHeight,
      scrollY, scrollMargin:target ? getComputedStyle(target).scrollMarginTop : null};
  });
  const settled = g => g.target === 'diagnostico' && g.active === 'diagnostico'
    && g.top >= g.headerBottom - 1 && g.bottom <= g.viewport;
  let geometry = await targetGeometry();
  const deadline = Date.now() + 3000;
  while (!settled(geometry) && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 50));
    geometry = await targetGeometry();
  }
  assert(settled(geometry), `diagnóstico Central Stays ${width}px (JS ${activeJs}): ${JSON.stringify(geometry)}`);
  await page.keyboard.press('Tab');
  assert.ok(await page.locator('#response-time').evaluate(el=>el===document.activeElement));
  const area = page.locator('#diagnostico:target');
  const result = area.locator('#diagnostic-result');
  const calculate = area.getByRole('button',{name:'Gerar minhas recomendações',exact:true});
  const checklist = area.getByLabel('Checklist de limpeza e vistoria',{exact:true});
  const stale = area.getByRole('status');
  assert.ok(await result.isHidden());
  if (!activeJs) {
    assert.ok(await calculate.isDisabled());
    assert.match(await area.locator('noscript').innerText(), /Ative o JavaScript/);
    return;
  }
  await checklist.press('End');
  assert.equal(await checklist.inputValue(),'0');
  await calculate.press('Enter');
  await result.waitFor({state:'visible'});
  assert.match(await result.innerText(),/83%/);
  assert.equal(await result.getByRole('listitem').first().innerText(),'Limpeza e vistoria');
  await checklist.press('Home');
  assert.equal(await checklist.inputValue(),'2');
  assert.ok(await result.isHidden());
  assert.equal(await result.getByRole('listitem').count(),0);
  assert.ok(await checklist.evaluate(el=>el===document.activeElement));
  assert.match(await stale.innerText(),/As respostas mudaram.*Gerar minhas recomendações/);
  await calculate.press('Enter');
  await result.waitFor({state:'visible'});
  assert.match(await result.innerText(),/100%/);
  assert.doesNotMatch(await result.innerText(),/Limpeza e vistoria/);
  assert.equal(await stale.textContent(),'');
  const pricePlan = result.getByRole('link',{name:'Abrir checklist semanal de tarifas e calendário (abre em nova aba)',exact:true});
  assert.equal(await pricePlan.count(),0,'no link when pricing is not a priority');
  const pricing = area.getByLabel('Revisão de preços',{exact:true});
  for (const [value,recommendation] of [['1','Precificação (padronizar)'],['0','Precificação']]) {
    await pricing.selectOption(value);
    assert.ok(await result.isHidden());
    await calculate.press('Enter');
    await result.waitFor({state:'visible'});
    assert.equal(await pricePlan.count(),1);
    assert.ok((await pricePlan.locator('xpath=..').innerText()).startsWith(recommendation + '.'));
  }
  const checklistPath = '/anfitrioes/central-priceplabs.html#checklist';
  assert.equal(await pricePlan.getAttribute('href'),checklistPath);
  assert.equal(await pricePlan.getAttribute('target'),'_blank');
  assert.equal(await pricePlan.getAttribute('rel'),'noopener noreferrer');
  const resultBefore = await result.innerText();
  const [weekly] = await Promise.all([page.waitForEvent('popup'),pricePlan.press('Enter')]);
  try {
    await weekly.waitForURL(origin + checklistPath);
    const weeklyList = weekly.locator('#checklist:target');
    await weeklyList.getByRole('heading',{name:'Checklist semanal do anfitrião',exact:true}).waitFor({state:'visible'});
    assert.equal(await weeklyList.getByRole('checkbox').count(),8);
    assert.equal(await weeklyList.locator('input:checked').count(),0);
    assert.equal(new URL(weekly.url()).search,'','no responses in the destination URL');
    await weekly.waitForFunction(() => {
      const section = document.querySelector('#checklist:target');
      const heading = section?.querySelector('h2')?.getBoundingClientRect();
      const bottom = document.querySelector('.pd-site-header')?.getBoundingClientRect().bottom ?? 0;
      return section === document.activeElement && heading && heading.top >= bottom - 1 && heading.bottom <= innerHeight;
    });
    await weekly.keyboard.press('Tab');
    assert.ok(await weeklyList.getByRole('checkbox').first().evaluate(el=>el===document.activeElement));
  } finally { await weekly.close(); }
  assert.equal(page.url(),origin + path);
  assert.equal(await pricing.inputValue(),'0');
  assert.equal(await result.innerText(),resultBefore,'diagnosis stays on the original tab');
  await noOverflow(page,'diagnóstico da Central Stays ' + width);
}

async function lateCheckoutFromHome(page, width) {
  await page.goto(origin + '/');
  const target = '/cases/rede-aplicativos-praia-digital.html#troca-e-mensagem-de-chegada';
  const card = page.locator('article.highlight').filter({has:page.getByRole('heading',{name:'Prepare a chegada dos hóspedes',exact:true})});
  const planner = card.getByRole('link',{name:'estime o tempo entre reservas',exact:true});
  const example = card.getByRole('link',{name:'Veja como avaliar o pedido sem confirmar um novo horário',exact:true});
  assert.equal(await page.locator('a[href="' + target + '"]').count(), 1);
  await planner.focus();
  await page.keyboard.press('Tab');
  assert(await example.evaluate(el => el === document.activeElement));
  await followTopicWithKeyboard(page, example, target, `home → pedido de saída tardia ${width}px`);
  const heading = page.locator('h3#troca-e-mensagem-de-chegada:target');
  assert.equal(await heading.innerText(), 'Da troca no mesmo dia à mensagem de chegada');
  const section = page.locator('section[aria-labelledby="progresso-do-anfitriao"]');
  assert.match(await section.innerText(), /Pedido de saída tardia no mesmo exemplo fictício.*faltam 60 minutos.*ainda não confirmado/s);
  const cleaningSection = section.locator('xpath=following-sibling::section[1]');
  assert.equal(await cleaningSection.getAttribute('aria-labelledby'), 'pedido-de-arrumacao-pendente');
  assert.equal(await cleaningSection.locator('#pedido-de-arrumacao-pendente').innerText(), 'Pedido de arrumação recebido, horário ainda pendente');
  await page.goBack();
  await page.waitForURL(origin + '/');

  const cleaningCasePath = '/cases/rede-aplicativos-praia-digital.html#pedido-de-arrumacao-pendente';
  const laundry = card.getByRole('link', {name:'Diferencie a troca de enxoval prevista, confirmada e realizada',exact:true});
  const cleaning = card.getByRole('link', {name:'Veja o que fica pendente no pedido de arrumação',exact:true});
  assert.equal(await page.locator('a[href="' + cleaningCasePath + '"]').count(), 1);
  assert.match(await cleaning.locator('xpath=..').innerText(), /Já durante a estadia\?/);
  await laundry.focus();
  await page.keyboard.press('Tab');
  assert(await cleaning.evaluate(link => link === document.activeElement), 'the new case follows the pre-arrival linen exercise');
  await noOverflow(page, 'home housekeeping shortcut ' + width);
  await followTopicWithKeyboard(page, cleaning, cleaningCasePath, 'home → caso de arrumação ' + width);
  const cleaningTitle = page.locator('h2#pedido-de-arrumacao-pendente:target');
  assert.equal(await cleaningTitle.innerText(), 'Pedido de arrumação recebido, horário ainda pendente');
  const setup = cleaningTitle.locator('xpath=following-sibling::p[1]');
  const nextStep = cleaningTitle.locator('xpath=following-sibling::p[2]');
  assert.match(await setup.innerText(), /Exemplo fictício:.*quer estar presente.*confirma que recebeu o pedido.*Receber o pedido não confirma horário nem autoriza acesso/s);
  assert.match(await nextStep.innerText(), /anote manualmente:.*A equipe consegue atender com o hóspede presente\?.*sem nomes nem dados da reserva.*não transfere dados, não agenda e não envia mensagens/s);
  const report = nextStep.getByRole('link',{name:'Pontos a confirmar do Relatório do imóvel',exact:true});
  assert.equal(await report.getAttribute('href'), '/apps/relatorio-imovel/#pending');
  await page.waitForFunction(() => {
    const title = document.querySelector('h2#pedido-de-arrumacao-pendente:target');
    const bounds = title?.getBoundingClientRect();
    const header = document.querySelector('.pd-site-header')?.getBoundingClientRect().bottom ?? 0;
    return title === document.activeElement && bounds?.top >= header - 1 && bounds.bottom <= innerHeight + 1;
  });
  await page.keyboard.press('Tab');
  assert(await report.evaluate(el => el === document.activeElement));
  await noOverflow(page, 'pedido de arrumação ' + width);
  await followTopicWithKeyboard(page, report, '/apps/relatorio-imovel/#pending', 'exercício de arrumação → Relatório');
  const notes = page.getByRole('textbox', {name:'Pontos a confirmar',exact:true}).and(page.locator('textarea#pending:target'));
  assert.equal(await notes.inputValue(), '');
  assert.equal(new URL(page.url()).search, '');
  if (await notes.isDisabled()) assert.match(await page.locator('#pending-manual-note').innerText(), /Anote as perguntas fora do formulário/);
  await page.goto(origin + '/', {waitUntil:'domcontentloaded'});
  console.log(`${width}px: caso fictício de arrumação → campo de pendências por teclado, sem transferir dados`);
}

async function availabilityBetweenChannelsFromHome(page, width) {
  await page.goto(origin + '/');
  const host = page.locator('article.highlight').filter({has:page.getByRole('heading',{name:'Prepare a chegada dos hóspedes',exact:true})});
  const source = host.getByRole('link',{name:'Veja como registrar a pendência e combinar a próxima checagem',exact:true});
  const examplePath = '/cases/rede-aplicativos-praia-digital.html#disponibilidade-em-dois-canais';
  const next = host.getByRole('link',{name:'Veja um exercício fictício de conferência da disponibilidade',exact:true});
  const monthly = host.getByRole('link',{name:'estime a receita e o resultado da locação na Central Stays',exact:true});
  assert.equal(await source.getAttribute('href'), '/cases.html#caso-divergencia-ical');
  assert.equal(await page.locator('a[href="' + examplePath + '"]').count(), 1);
  await source.focus();
  await page.keyboard.press('Tab');
  assert(await next.evaluate(el => el === document.activeElement));
  await page.keyboard.press('Tab');
  const lateArrival = host.getByRole('link',{name:'Veja por que receber o aviso não confirma a chegada',exact:true});
  assert(await lateArrival.evaluate(el => el === document.activeElement));
  await page.keyboard.press('Tab');
  assert(await monthly.evaluate(el => el === document.activeElement));
  await noOverflow(page, 'chamada de disponibilidade na home ' + width);
  await followTopicWithKeyboard(page, next, examplePath, 'home → disponibilidade entre canais ' + width);
  const heading = page.locator('h2#disponibilidade-em-dois-canais:target');
  await heading.waitFor({state:'visible'});
  assert.equal(await heading.innerText(), 'Quando dois canais discordam sobre a disponibilidade');
  const section = page.locator('section[aria-labelledby="disponibilidade-em-dois-canais"]');
  assert.match(await section.innerText(), /Exercício fictício.*dois adultos.*mesma categoria.*mesma categoria, ocupação e datas.*recepção que confirme/s);
  const readPosition = () => heading.evaluate(el => {
    const box=el.getBoundingClientRect(), sticky=document.querySelector('.pd-site-header');
    return {top:box.top, bottom:box.bottom, header:sticky?.getBoundingClientRect().bottom ?? 0, viewport:innerHeight};
  });
  const inView = g => g.top >= g.header - 1 && g.bottom <= g.viewport;
  let placement = await readPosition();
  const until = Date.now() + 3000;
  while (!inView(placement) && Date.now() < until) {
    await new Promise(resolve => setTimeout(resolve, 50));
    placement = await readPosition();
  }
  assert(inView(placement), 'availability case title must be visible: '+JSON.stringify(placement));
  await noOverflow(page, 'caso de disponibilidade ' + width);
  const route = section.getByRole('link',{name:'Abra o roteiro com os três aplicativos',exact:true});
  await followTopicWithKeyboard(page, route, '/apps/guia-de-uso.html#validade-disponibilidade', 'exercício → Guia de conferência');
  const guide = page.locator('#validade-disponibilidade:target');
  await guide.getByRole('heading',{name:'A disponibilidade ainda vale para estas datas?',exact:true}).waitFor({state:'visible'});
  assert.deepEqual(await guide.locator('ol').getByRole('link').evaluateAll(links=>links.map(a=>a.getAttribute('href'))), [
    '/apps/oficina-ia-imobiliaria/','/apps/revisor-anuncios/#conferencia-hospedagem','/apps/relatorio-imovel/#pauta-de-retorno',
  ]);
  console.log(width + 'px: home → exercício de disponibilidade → Guia com três aplicativos');
}

async function linensBeforeArrivalFromHome(page, width, activeJs) {
  const arrive = '/apps/guia-de-uso.html#ficha-de-chegada';
  const report = '/apps/relatorio-imovel/#evidencias-da-visita';
  const question = 'As toalhas de praia estão incluídas para esta unidade nas datas da reserva?';
  await page.goto(origin + '/', {waitUntil:'domcontentloaded'});
  const arrival = page.locator('article.highlight').filter({has:page.getByRole('heading',{name:'Prepare a chegada dos hóspedes',exact:true})});
  const route = arrival.getByRole('link',{name:'Oriente o trajeto e veja um exemplo de teste do Wi-Fi',exact:true});
  const linenRoute = '/apps/guia-de-uso.html#enxoval-incluso-na-chegada';
  const model = arrival.getByRole('link',{name:'adapte o modelo de mensagem de check-in',exact:true});
  const linen = arrival.getByRole('link',{name:'Veja um exercício fictício sobre o que o enxoval inclui',exact:true});
  assert.equal(await route.getAttribute('href'), arrive);
  assert.equal(await model.getAttribute('href'), '/anfitrioes/central-stays.html#instrucoes-checkin');
  assert.equal(await page.locator('a[href="'+linenRoute+'"]').count(), 1);
  await model.focus();
  await page.keyboard.press('Tab');
  assert(await linen.evaluate(el => el === document.activeElement), 'linen exercise follows the check-in model');
  await noOverflow(page, 'pre-arrival linen link');
  await followTopicWithKeyboard(page, linen, linenRoute, 'home → exercício de enxoval antes da chegada');
  const guide = page.locator('#ficha-de-chegada');
  const exampleHeading = guide.getByRole('heading',{name:'Quais itens do enxoval vão estar na acomodação?',exact:true});
  assert.equal(await exampleHeading.getAttribute('id'),'enxoval-incluso-na-chegada');
  const heading = page.locator('#enxoval-incluso-na-chegada:target:focus');
  await heading.waitFor({state:'visible'});
  const readLanding = () => {
    const box = document.querySelector('#enxoval-incluso-na-chegada').getBoundingClientRect();
    const header = document.querySelector('.pd-site-header')?.getBoundingClientRect();
    return {top:box.top, bottom:box.bottom, headerBottom:header?.bottom ?? 0, viewport:innerHeight};
  };
  const headingVisible = box => box.top >= box.headerBottom && box.bottom <= box.viewport;
  const deadline = Date.now() + 3000;
  let landing = await page.evaluate(readLanding);
  while (!headingVisible(landing) && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 50));
    landing = await page.evaluate(readLanding);
  }
  assert(headingVisible(landing), 'linen heading clear of the header: ' + JSON.stringify(landing));
  assert.match(await guide.innerText(), /mesma unidade e as mesmas datas.*lençóis e toalhas de banho, mas ainda não confirmou as de praia.*Nas instruções de check-in, mencione só o que foi confirmado/s);
  assert.equal(await guide.locator('q').filter({hasText:question}).count(), 1);
  await noOverflow(page, 'enxoval arrival guide');
  const link = guide.getByRole('link',{name:'campos de fontes e pendências do Relatório do imóvel',exact:true});
  await followTopicWithKeyboard(page, link, report, 'guia do enxoval → fontes e pendências');
  const evidence = page.locator('#evidencias-da-visita:target');
  const sources = evidence.getByRole('textbox',{name:'Fontes e datas de confirmação',exact:true});
  const pending = evidence.getByRole('textbox',{name:'Pontos a confirmar',exact:true});
  assert.equal(await sources.inputValue(), '');
  assert.equal(await pending.inputValue(), '', 'the example does not prefill the report');
  if (activeJs) {
    await sources.fill('Exercício fictício: site e canal de reservas, consultados na data da revisão.');
    await pending.fill(question);
    await page.getByText('Pauta de retorno para copiar',{exact:true}).press('Enter');
    const agenda = await page.getByRole('textbox',{name:'Texto da pauta',exact:true}).inputValue();
    assert(agenda.includes(question));
  }
  await noOverflow(page, 'enxoval arrival report');
  console.log(`${width}px: linen inclusion from home → manual report, no automatic transfer (JS ${activeJs})`);
}

async function arrivalWifiFromHome(page, width, activeJs = true) {
  await page.goto(origin + '/', {waitUntil:'domcontentloaded'});
  const route = '/apps/guia-de-uso.html#ficha-de-chegada';
  const card = page.locator('article.highlight').filter({has:page.getByRole('heading',{name:'Prepare a chegada dos hóspedes',exact:true})});
  const link = card.getByRole('link', {name:'Oriente o trajeto e veja um exemplo de teste do Wi-Fi', exact:true});
  assert.equal(await page.locator(`a[href="${route}"]`).count(), 1);
  assert.match(await link.locator('xpath=..').innerText(), /O hóspede segue a pé após estacionar\?/);
  await link.focus();
  assert(await link.evaluate(el => {
    const bounds = el.getBoundingClientRect();
    return el === document.activeElement && bounds.left >= -1 && bounds.right <= innerWidth + 1;
  }), 'the existing arrival link remains keyboard reachable and fits the viewport');
  await noOverflow(page, `home arrival guide ${width}px`);
  const modelPath = '/anfitrioes/central-stays.html#instrucoes-checkin';
  const modelName = 'adapte o modelo de mensagem de check-in';
  const model = card.getByRole('link', {name:modelName, exact:true});
  assert.equal(await page.locator('a[href="' + modelPath + '"]').count(), 1);
  assert.equal(await model.getAttribute('href'), modelPath);
  assert.equal(await model.getAttribute('target'), null);
  await page.keyboard.press('Tab');
  assert(await model.evaluate(el => el === document.activeElement));
  const priorPages = page.context().pages().length;
  const nonReadRequests = [];
  const track = req => { if (!['GET', 'HEAD'].includes(req.method())) nonReadRequests.push(req.method()); };
  page.on('request', track);
  try {
    await Promise.all([page.waitForURL(origin + modelPath, {waitUntil:'domcontentloaded'}), page.keyboard.press('Enter')]);
    const title = page.locator('h3#instrucoes-checkin:target');
    const template = page.getByRole('article').filter({has:title});
    assert.equal(await title.innerText(), '2. Instruções de chegada');
    assert.equal(await template.locator('p#msg-checkin').count(), 1);
    const measure = () => title.evaluate(el => {
      const heading = el.getBoundingClientRect();
      const message = el.closest('article').querySelector('p#msg-checkin');
      const top = message.getBoundingClientRect().top;
      const line = parseFloat(getComputedStyle(message).lineHeight) || parseFloat(getComputedStyle(message).fontSize) * 1.3;
      return {headingTop:heading.top, headingBottom:heading.bottom, start:top, firstLineEnd:top + line,
        header:document.querySelector('.pd-site-header')?.getBoundingClientRect().bottom ?? 0,
        end:innerHeight, focused:el === document.activeElement};
    });
    const visible = box => box.focused && box.headingTop >= box.header && box.headingBottom <= box.end
      && box.start >= box.header && box.firstLineEnd <= box.end;
    let box = await measure();
    for (let i=0; !visible(box) && i<30; i++) {
      await new Promise(resolve => setTimeout(resolve, 50));
      box = await measure();
    }
    assert(visible(box), `modelo ${width}px (JS ${activeJs}) com foco e início visível: ${JSON.stringify(box)}`);
    await page.keyboard.press('Tab');
    const copy = template.getByRole('button', {name:'Copiar mensagem', exact:true});
    assert(await copy.evaluate(el => el === document.activeElement), 'after the template, the next Tab reaches Copy without triggering it');
    const access = template.getByRole('link', {name:'confira o acesso no checklist Antes da chegada',exact:true});
    const waterPath = '/anfitrioes/checklists-anfitrioes.html#sem-agua-antes-do-check-in';
    const water = template.getByRole('link', {name:'veja o que confirmar antes do check-in',exact:true});
    assert.equal(await water.getAttribute('href'), waterPath);
    assert.equal(await page.locator('a[href="' + waterPath + '"]').count(), 1);
    assert.match(await water.locator('xpath=..').innerText(), /Faltou água depois da vistoria\?.*exercício fictício/);
    await page.keyboard.press('Tab');
    assert(await access.evaluate(el => el === document.activeElement), 'checklist de acesso continua em primeiro lugar');
    await page.keyboard.press('Tab');
    assert(await water.evaluate(el => el === document.activeElement), 'Tab seguinte alcança o exercício de abastecimento');
    await Promise.all([page.waitForURL(origin + waterPath), page.keyboard.press('Enter')]);
    const waterHeading = page.locator('h3#sem-agua-antes-do-check-in:target:focus');
    assert.equal(await waterHeading.innerText(), 'Faltou água entre a vistoria e o check-in?');
    assert.match(await waterHeading.locator('xpath=..').innerText(), /O teste de ontem não confirma a situação de hoje.*não é uma previsão de restabelecimento/s);
    console.log(`PASS: ${width}px — modelo de check-in → exercício do abastecimento sem envio (JS ${activeJs ? 'on' : 'off'})`);
    assert.equal(page.context().pages().length, priorPages, 'opens in the existing tab');
    assert.deepEqual(nonReadRequests, [], 'does not submit or send anything');
    await noOverflow(page, `modelo de mensagem de check-in ${width}px`);
  } finally {
    page.off('request', track);
  }
  await page.goto(origin + '/', {waitUntil:'domcontentloaded'});
  console.log(`PASS: ${width}px — home → modelo de check-in por teclado, mesma aba e sem envio (JS ${activeJs ? 'on' : 'off'})`);
  await followTopicWithKeyboard(page, link, route, 'home → ficha de chegada');
  const guide = page.locator('#ficha-de-chegada:target');
  const title = guide.getByRole('heading', {name:'Como explicar a chegada quando o trajeto tem duas etapas',exact:true});
  await title.waitFor({state:'visible'});
  const measureArrival = () => title.evaluate(el => {
    const box = el.getBoundingClientRect();
    const topMenu = document.querySelector('.pd-site-header')?.getBoundingClientRect().bottom ?? 0;
    return {focused:document.activeElement===el.closest('#ficha-de-chegada'),top:box.top,
      bottom:box.bottom,menu:topMenu,viewport:innerHeight};
  });
  const canReadArrival = g => g.focused && g.top >= g.menu && g.bottom <= g.viewport;
  let landing = await measureArrival();
  const deadline = Date.now() + 3000;
  while (!canReadArrival(landing) && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 50));
    landing = await measureArrival();
  }
  assert(canReadArrival(landing), `${width}px: arrival title visible and its section focused (JS ${activeJs}): ${JSON.stringify(landing)}`);
  const tool = guide.getByRole('link',{name:'Checklist de vistoria',exact:true});
  await page.keyboard.press('Tab');
  assert(await tool.evaluate(el => document.activeElement===el), 'first Tab from the arrival section reaches the inspection checklist');
  const checklist = guide.getByRole('link',{name:'checklist Antes da chegada',exact:true});
  assert.match(await checklist.locator('xpath=..').innerText(), /Exemplo fictício:.*Wi-Fi ainda não foi confirmado.*dados móveis/);
  const checklistPath = '/anfitrioes/checklists-anfitrioes.html#pre-arrival-title';
  await followTopicWithKeyboard(page, checklist, checklistPath, 'exemplo fictício de Wi-Fi → checklist');
  await page.locator('#pre-arrival-title:target').waitFor({state:'visible'});
  const internet = page.locator('section[aria-labelledby="pre-arrival-title"]').getByRole('checkbox', {
    name:'Testar iluminação, tomadas essenciais, chuveiro, água quente e internet.', exact:true,
  });
  await internet.waitFor({state:'visible'});
  assert.equal(await internet.isChecked(), false);
  console.log(`PASS: ${width}px — home → guia de chegada e exemplo de Wi-Fi → checklist (JS ${activeJs ? 'on' : 'off'})`);
}

async function hostMaintenanceExerciseFromHome(page, width, activeJs) {
  await page.goto(origin + '/', {waitUntil:'domcontentloaded'});
  const more = page.locator('details.home-app-more');
  const summary = more.getByText('Mais caminhos pelos aplicativos', {exact:true});
  const path = '/anfitrioes/checklists-anfitrioes.html#boas-praticas';
  const links = more.locator('ul[aria-labelledby="home-paths-checklist"] a');
  assert.equal(await more.getAttribute('open'), null);
  await summary.press('Enter');
  const hrefs = await links.evaluateAll(nodes => nodes.map(node => node.getAttribute('href')));
  const resumePath = '/apps/checklist-vistoria/#retomar-vistoria';
  assert.deepEqual(hrefs, ['/apps/guia-de-uso.html#salvar-conferencias', '/apps/checklist-vistoria/#entrega-das-chaves', path, resumePath]);
  const link = more.getByRole('link', {name:'Veja como registrar o que foi conferido e o que falta', exact:true});
  assert.match(await link.locator('xpath=..').innerText(), /exercício fictício/);
  await noOverflow(page, 'exercício de manutenção na home ' + width);
  await followTopicWithKeyboard(page, link, path, 'home → exemplo de manutenção no checklist');
  const practice = page.locator('#boas-praticas:target');
  const title = practice.getByRole('heading', {name:'Boas práticas para uma operação mais profissional', exact:true});
  await title.waitFor({state:'visible'});
  assert(await title.evaluate(el => {
    const box = el.getBoundingClientRect();
    const nav = document.querySelector('.pd-site-header').getBoundingClientRect();
    return el.closest('section') === document.activeElement && box.top >= nav.bottom - 1 && box.bottom <= innerHeight;
  }), 'checklist heading is fully visible and its section focused');
  const report = practice.getByRole('link', {name:'campos de evidências do Relatório do imóvel (abre em nova aba)', exact:true});
  assert.match(await report.locator('xpath=..').innerText(), /No quarto A o chuveiro foi testado; no B ainda não\.\s*Nos .*anote manualmente.*Nenhum dado do checklist é transferido\./);
  await page.keyboard.press('Tab');
  assert(await report.evaluate(el => el === document.activeElement), 'first Tab reaches the existing protected Relatório link');
  const [popup] = await Promise.all([page.waitForEvent('popup'), page.keyboard.press('Enter')]);
  try {
    await popup.waitForURL(origin + '/apps/relatorio-imovel/#evidencias-da-visita', {waitUntil:'domcontentloaded'});
    await popup.locator('#evidencias-da-visita:target').waitFor({state:'visible'});
    assert(await popup.evaluate(() => !window.opener && !document.referrer && !location.search));
    assert.equal(page.url(), origin + path);
  } finally { await popup.close(); }
  console.log(`PASS: ${width}px — home → exercício de manutenção → Relatório por teclado (JS ${activeJs ? 'on' : 'off'})`);
  await page.goto(origin + '/', {waitUntil:'domcontentloaded'});
  await summary.press('Enter');
  const resume = more.getByRole('link',{name:'Retome pelo primeiro item sem marcação',exact:true});
  assert.equal(await page.locator('a[href="'+resumePath+'"]').count(),1);
  assert.match(await resume.locator('xpath=..').innerText(),/só é recuperado se as marcações estiverem salvas neste navegador/);
  await link.focus();
  await page.keyboard.press('Tab');
  assert(await resume.evaluate(a=>a===document.activeElement && a.matches(':focus-visible')));
  await followTopicWithKeyboard(page, resume, resumePath, 'home → retomar vistoria');
  const progress = page.locator('h2#retomar-vistoria:target');
  await progress.waitFor({state:'visible'});
  assert.equal(await progress.innerText(),'Progresso do registro');
  const targetFits = () => progress.evaluate(el => {
    const box = el.getBoundingClientRect();
    const menu = document.querySelector('.pd-site-header').getBoundingClientRect();
    return document.activeElement===el && box.top>=menu.bottom-1 && box.bottom<=innerHeight;
  });
  let visible = await targetFits();
  for (let i=0; !visible && i<30; i++) {
    await new Promise(resolve=>setTimeout(resolve,50));
    visible = await targetFits();
  }
  assert(visible,'progress title and focus remain below sticky header');
  const shortcut = page.locator('#visit-next');
  if (activeJs) {
    const nextItem = page.locator('#groups .item:not(.ok):not(.bad) .opts button:first-child').first();
    await nextItem.waitFor({state:'visible'});
    const id = await nextItem.getAttribute('id');
    await page.keyboard.press('Tab');
    assert(await shortcut.evaluate(a=>a===document.activeElement));
    assert.equal(await shortcut.getAttribute('href'),'#'+id);
    await page.keyboard.press('Enter');
    await page.waitForURL(origin+'/apps/checklist-vistoria/#'+id);
    assert(await nextItem.evaluate(el=>el===document.activeElement && el.matches(':focus-visible')));
  } else {
    assert(await shortcut.isHidden());
    assert.match(await page.locator('#visit-startup').innerText(),/só ficam disponíveis quando o JavaScript do checklist carrega/);
  }
  console.log(`${width}px: Home → progresso do Checklist por teclado (JS ${activeJs}); sem editar marcações`);
}

async function waterCheckFromHome(page, width, activeJs = true) {
  const hostPath = '/anfitrioes/checklists-anfitrioes.html#sem-agua-antes-do-check-in';
  const reportPath = '/apps/relatorio-imovel/#evidencias-da-visita';
  await page.goto(origin + '/', {waitUntil:'domcontentloaded'});
  const card = page.locator('.highlight').filter({has:page.getByRole('heading',{name:'Prepare a chegada dos hóspedes',exact:true})});
  const start = card.getByRole('link',{name:'Veja o que confirmar se faltar água antes do check-in',exact:true});
  assert.equal(await page.locator('a[href="' + hostPath + '"]').count(), 1);
  assert.match(await start.locator('xpath=..').innerText(), /exercício fictício/);
  await followTopicWithKeyboard(page, start, hostPath, 'home → exercício do abastecimento');
  const heading = page.locator('h3#sem-agua-antes-do-check-in:target');
  const article = heading.locator('xpath=..');
  assert.equal(await heading.innerText(), 'Faltou água entre a vistoria e o check-in?');
  assert.match(await article.innerText(), /Exemplo fictício.*teste de ontem não confirma a situação de hoje.*horário e a fonte.*aplicável ao endereço.*não é uma previsão de restabelecimento/s);
  const measure = () => heading.evaluate(el => {
    const box = el.getBoundingClientRect();
    const nav = document.querySelector('.pd-site-header')?.getBoundingClientRect();
    return {focus:document.activeElement === el, top:box.top,bottom:box.bottom,nav:nav?.bottom ?? null,height:innerHeight};
  });
  const ready = box => box.focus && box.nav !== null && box.top >= box.nav && box.bottom <= box.height;
  let box = await measure();
  const deadline = Date.now() + 8000;
  while (!ready(box) && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve,50));
    box = await measure();
  }
  assert(ready(box), `exercício do abastecimento ${width}px (JS ${activeJs}): ${JSON.stringify(box)}`);
  assert.equal(await page.locator('.task-list input[type="checkbox"]').count(), 33);
  await noOverflow(page, 'exercício do abastecimento ' + width);
  const link = article.getByRole('link',{name:'campos de evidências para o relato de falta de água (abre o Relatório do imóvel em nova aba)',exact:true});
  assert.equal(await link.getAttribute('href'), reportPath);
  assert.equal(await link.getAttribute('target'), '_blank');
  assert.equal(await link.getAttribute('rel'), 'noopener noreferrer');
  await page.keyboard.press('Tab');
  assert(await link.evaluate(el => el === document.activeElement), 'o primeiro Tab vai ao Relatório');
  const [report] = await Promise.all([page.waitForEvent('popup'), page.keyboard.press('Enter')]);
  try {
    await report.waitForURL(origin + reportPath);
    assert.equal(page.url(), origin + hostPath, 'o checklist permanece aberto');
    const pending = report.locator('#pending');
    if (!activeJs) {
      assert.equal(await pending.isEnabled(), false, 'o Relatório sem JS não edita a prévia');
      return;
    }
    const sample = 'A falta de água relatada pela limpeza afeta outros pontos da unidade?';
    assert.equal(await pending.inputValue(), '', 'o checklist não transfere dados');
    await pending.fill(sample);
    const preview = report.getByRole('link',{name:'Ir para a prévia do relatório',exact:true});
    assert.equal(await preview.getAttribute('href'), '#report');
    await Promise.all([
      report.waitForURL(origin + '/apps/relatorio-imovel/#report'),
      preview.press('Enter'),
    ]);
    const text = report.locator('#report [data-field="pending"]');
    assert.equal(await text.innerText(), sample, 'a transcrição manual aparece só na prévia local');
    await pending.fill('');
    assert.equal(await text.innerText(), 'A confirmar');
  } finally {
    await report.close();
  }
}

async function hostSafetyFromHome(page, width) {
  await availabilityBetweenChannelsFromHome(page, width);
  await lateCheckoutFromHome(page, width);
  await page.goto(origin + '/');
  const arrivalPath = '/anfitrioes/checklists-anfitrioes.html#pre-arrival-title';
  const card = page.locator('.highlight').filter({has:page.getByRole('heading',{name:'Prepare a chegada dos hóspedes',exact:true})});
  const ferryPath = '/anfitrioes/checklists-anfitrioes.html#chegada-pela-travessia';
  const ferry = card.getByRole('link',{name:'Use o modelo de mensagem de chegada pela balsa',exact:true});
  await followTopicWithKeyboard(page, ferry, ferryPath, `home → chegada pela balsa ${width}px`);
  const ferryHeading = page.locator('#chegada-pela-travessia:target');
  assert.equal(await ferryHeading.innerText(), 'Se o trajeto até o imóvel inclui uma balsa');
  const arrivalFerry = page.locator('.arrival-ferry');
  assert.match(await arrivalFerry.innerText(), /não garante um tempo de espera/);
  assert.match(await arrivalFerry.innerText(), /Modelo para adaptar:.*avise pelo canal da reserva/);
  assert.equal(await arrivalFerry.locator('a[href="https://acquavias.com.br/"]').count(), 1);
  assert.equal(await page.locator('.task-list input[type="checkbox"]').count(), 33);
  await noOverflow(page, `checklist de chegada pela balsa ${width}px`);
  await page.goBack({waitUntil:'domcontentloaded'});
  await page.waitForURL(origin + '/');
  console.log(`${width}px: home → modelo de chegada pela balsa → voltar`);
  const beforeArrival = card.getByRole('link',{name:'confira chaves, acesso e enxoval',exact:true});
  assert.equal(await card.getByRole('link',{name:'Ver checklist de segurança',exact:true}).getAttribute('href'), '/anfitrioes/checklists-anfitrioes.html#safety-title');
  await followTopicWithKeyboard(page, beforeArrival, arrivalPath, `home → preparação antes do check-in ${width}px`);
  const arrivalHeading = page.locator('#pre-arrival-title:target');
  assert.equal(await arrivalHeading.innerText(), '1. Antes da chegada');
  const arrival = page.locator('section[aria-labelledby="pre-arrival-title"]');
  assert.match(await arrival.innerText(), /Conferir chaves, fechaduras, senha de acesso e plano alternativo de entrada/);
  assert.match(await arrival.innerText(), /Verificar enxoval limpo/);
  await noOverflow(page, `checklist antes da chegada ${width}px`);
  const home = origin + '/temas/airbnb-e-temporada.html';
  const path = '/anfitrioes/checklists-anfitrioes.html#safety-title';
  await page.goto(home);
  const feature = page.locator('#central-airbnb-booking').getByRole('link', {name:'Abra a seção de segurança do checklist', exact:true});
  assert.equal(await page.locator(`a[href="${path}"]`).count(), 1);
  assert.equal(await feature.getAttribute('href'), path);
  assert(await feature.isVisible());
  await feature.press('Enter');
  await page.waitForURL(origin + path);
  const safety = page.locator('section[aria-labelledby="safety-title"]');
  assert(await safety.getByRole('heading', {name:'3. Segurança e funcionamento', exact:true}).isVisible());
  assert(await safety.locator('a[href="/blog/alertas-defesa-civil-cep-imovel-temporada-litoral.html#check-in"]').isVisible());
  assert(await safety.locator('a[href="/blog/balneabilidade-litoral-paulista-como-consultar-cetesb.html#hospedes"]').isVisible());
  await noOverflow(page, `checklist de segurança dos anfitriões ${width}px`);
  await page.goBack();
  assert.equal(page.url(), home);
  console.log(`${width}px: home → seção de segurança do checklist → voltar`);
}

async function visitNotesFromHome(page, width) {
  const home = origin + '/';
  const path = '/apps/relatorio-imovel/#evidencias-da-visita';
  await page.goto(home);
  const card = page.locator('article.highlight').filter({has:page.getByRole('heading', {name:'Da simulação à próxima decisão', exact:true})});
  const checklist = card.getByRole('link', {name:'Abra os itens do Checklist de Vistoria', exact:true});
  assert.equal(await checklist.getAttribute('href'), '/apps/checklist-vistoria/#groups');
  const report = card.getByRole('link', {name:'registre as dúvidas no Relatório do imóvel', exact:true});
  await followTopicWithKeyboard(page, report, path, 'home → registro de dúvidas da visita');
  const evidence = page.locator('fieldset#evidencias-da-visita:target');
  await evidence.getByLabel('Fontes e datas de confirmação', {exact:true}).waitFor({state:'visible'});
  const pending = evidence.getByLabel('Pontos a confirmar', {exact:true});
  await pending.fill('A vaga é vinculada a esta unidade?');
  assert.equal(await pending.inputValue(), 'A vaga é vinculada a esta unidade?');
  await noOverflow(page, `registro de dúvidas no relatório ${width}px`);
  await page.goBack({waitUntil:'domcontentloaded'});
  await page.waitForURL(home);
  assert(await report.isVisible());
  assert.equal(await page.locator('#temas .topic-card').count(), 8);
  const previewExample = card.getByRole('link', {name:'veja como voltar da prévia ao preenchimento',exact:true});
  assert.match(await previewExample.locator('xpath=..').innerText(), /Em um exemplo fictício/);
  await followTopicWithKeyboard(page, previewExample, '/cases/rede-aplicativos-praia-digital.html#relatorio-voltar-da-previa', 'home → exemplo de retorno da prévia');
  const caseSection = page.locator('section[aria-labelledby="relatorio-voltar-da-previa"]');
  await caseSection.getByRole('heading', {name:'Volte da prévia e continue de onde parou',exact:true}).and(page.locator('h2#relatorio-voltar-da-previa:target')).waitFor({state:'visible'});
  assert.equal(await caseSection.getByRole('link', {name:'abra os campos de evidências do Relatório do Imóvel',exact:true}).getAttribute('href'), '/apps/relatorio-imovel/#evidencias-da-visita');
  assert.match(await caseSection.innerText(), /fechar ou recarregar.*não é salvo automaticamente/s);
  await noOverflow(page, 'exemplo de retorno da prévia ' + width);
  console.log(`${width}px: home → Relatório do imóvel → voltar → exemplo de retorno da prévia`);
}

async function visitQuestionFromHome(page, width, scripts = true) {
  const mode = scripts ? '' : ' sem JavaScript';
  const home = origin + '/';
  const guidePath = '/apps/guia-de-uso.html#encaminhar-perguntas';
  await page.goto(home);
  const card = page.locator('article.highlight').filter({has:page.getByRole('heading', {name:'Da simulação à próxima decisão', exact:true})});
  const previous = card.getByRole('link', {name:'veja como voltar da prévia ao preenchimento',exact:true});
  const next = card.getByRole('link', {name:'Veja que pergunta encaminhar ao proprietário',exact:true});
  assert.equal(await page.locator('a[href="' + guidePath + '"]').count(), 1);
  assert.match(await next.locator('xpath=..').innerText(), /Ficou dúvida sobre a vaga\?/);
  await noOverflow(page, 'atalho para registrar a dúvida da vistoria na home ' + width + mode);
  await previous.focus();
  await page.keyboard.press('Tab');
  assert(await next.evaluate(el => el === document.activeElement), 'Tab leva do exemplo da prévia ao exemplo de vistoria');
  await followTopicWithKeyboard(page, next, guidePath, 'home → pergunta sobre a vaga' + mode);
  const target = page.locator('#encaminhar-perguntas:target');
  const heading = target.getByRole('heading', {name:'O que encaminhar ao proprietário depois da visita?',exact:true});
  await heading.waitFor({state:'visible'});
  await page.waitForFunction(() => {
    const title = document.getElementById('encaminhar-perguntas-titulo');
    const nav = document.querySelector('.pd-site-header');
    return title && nav && title.getBoundingClientRect().top >= nav.getBoundingClientRect().bottom - 1;
  }, null, {timeout:8000});
  assert.match(await target.innerText(), /A vaga vista na visita pertence a esta unidade\?.*origem da informação/s);
  assert.equal(await target.getByRole('link', {name:'pendências da vistoria',exact:true}).getAttribute('href'), '/apps/checklist-vistoria/#pendencias-da-vistoria');
  await noOverflow(page, 'exemplo de pergunta sobre a vaga ' + width + mode);
  await page.goBack({waitUntil:'domcontentloaded'});
  await page.waitForURL(home);
  assert(await next.isVisible());
  console.log(`${width}px: home → pergunta sobre a vaga → voltar${mode}`);
}

async function postLeaseFromHome(page, width, scripts = true) {
  const mode = scripts ? '' : ' sem JS';
  await page.goto(origin + '/');
  const topic = page.locator('#profissionais');
  assert.match(await topic.innerText(), /Veja exemplos fictícios de contestação de vistoria e manutenção não emergencial, com registro manual no Relatório do imóvel\./);
  const theme = '/temas/profissionais-e-empresas.html';
  await followTopicWithKeyboard(page, topic, theme, 'home → tema Profissionais' + mode);
  const details = page.locator('details#atendimento-pos-locacao');
  const summary = details.locator('summary');
  await summary.focus();
  assert.equal(await summary.evaluate(el => el === document.activeElement), true);
  await page.keyboard.press('Enter');
  assert.equal(await details.evaluate(el => el.open), true);
  assert.match(await details.innerText(), /exemplos fictícios/);
  assert.match(await details.innerText(), /não abrem chamados, autorizam reparos ou enviam mensagens/);
  await noOverflow(page, 'pós-locação no tema ' + width + mode);
  const demo = '/ia/ia-atendimento.html';
  const dispute = '#triagem-contestacao-vistoria';
  const maintenance = '#triagem-manutencao-locacao';
  const disputeLink = details.getByRole('link', {name:'Organizar uma contestação de vistoria', exact:true});
  await followTopicWithKeyboard(page, disputeLink, demo + dispute, 'pós-locação → contestação' + mode);
  const disputeTarget = page.locator(dispute + ':target');
  await disputeTarget.getByRole('heading', {name:'Como organizar uma contestação de vistoria', exact:true}).waitFor({state:'visible'});
  assert.match(await disputeTarget.innerText(), /Exemplo fictício/);
  assert.match(await disputeTarget.innerText(), /não aprova contestações nem modifica laudos/);
  const disputeChecklist = disputeTarget.getByRole('link', {name:'perguntas do Checklist de Vistoria', exact:true});
  assert.equal(await disputeChecklist.getAttribute('href'), '/apps/checklist-vistoria/#perguntas-da-visita');
  const disputeReportPath = '/apps/relatorio-imovel/#evidencias-da-visita';
  const disputeReport = disputeTarget.getByRole('link', {name:'registre a evidência no Relatório do imóvel', exact:true});
  assert.equal(await disputeTarget.locator('a[href="' + disputeReportPath + '"]').count(), 1);
  assert.match(await disputeReport.locator('xpath=..').innerText(), /a foto não mostra se a janela fecha.*Pontos a confirmar.*manual, sem anexos ou dados pessoais.*nenhum dado é transferido/s);
  await disputeChecklist.focus();
  await page.keyboard.press('Tab');
  assert(await disputeReport.evaluate(el => el === document.activeElement));
  await Promise.all([page.waitForURL(origin + disputeReportPath, {waitUntil:'domcontentloaded'}), page.keyboard.press('Enter')]);
  const disputeEvidence = page.locator('fieldset#evidencias-da-visita:target');
  await disputeEvidence.getByText('Evidências e encaminhamento', {exact:true}).waitFor({state:'visible'});
  assert.equal(await disputeEvidence.getByLabel('Fontes e datas de confirmação', {exact:true}).inputValue(), '');
  assert.equal(await disputeEvidence.getByLabel('Pontos a confirmar', {exact:true}).inputValue(), '');
  await noOverflow(page, 'contestação → Relatório vazio ' + width + mode);
  console.log(`PASS: ${width}px — contestação fictícia → Relatório sem transferir dados${mode}`);
  await page.goBack();
  await page.waitForURL(origin + demo + dispute);
  await page.goBack();
  await page.waitForURL(origin + theme);
  if (!(await details.evaluate(el => el.open))) await summary.press('Enter');
  const maintenanceLink = details.getByRole('link', {name:'Resumir um pedido de manutenção não emergencial', exact:true});
  await followTopicWithKeyboard(page, maintenanceLink, demo + maintenance, 'pós-locação → manutenção' + mode);
  const maintenanceTarget = page.locator(maintenance + ':target');
  await maintenanceTarget.getByRole('heading', {name:'Como resumir um pedido de manutenção não emergencial', exact:true}).waitFor({state:'visible'});
  assert.match(await maintenanceTarget.innerText(), /Exemplo fictício/);
  assert.match(await maintenanceTarget.innerText(), /canal de emergência da administradora/);
  assert.match(await maintenanceTarget.innerText(), /O registro é manual e não abre um chamado/);
  await noOverflow(page, 'demonstração de manutenção ' + width + mode);
  const report = maintenanceTarget.getByRole('link', {name:'registre o relato e as perguntas no Relatório do imóvel', exact:true});
  await followTopicWithKeyboard(page, report, '/apps/relatorio-imovel/#evidencias-da-visita', 'demonstração → Relatório' + mode);
  const evidence = page.locator('fieldset#evidencias-da-visita:target');
  const pending = evidence.getByLabel('Pontos a confirmar', {exact:true});
  await pending.waitFor({state:'visible'});
  assert.equal(await pending.inputValue(), '', 'nenhum relato foi transferido');
  if (scripts) {
    await pending.fill('Quando começou o desalinhamento?');
    assert.equal(await pending.inputValue(), 'Quando começou o desalinhamento?');
  }
  const reverse = evidence.getByRole('link',{name:'veja um exemplo fictício de manutenção não emergencial (abre em nova aba)',exact:true});
  assert.equal(await reverse.getAttribute('href'), demo + maintenance);
  assert.equal(await reverse.getAttribute('target'),'_blank');
  assert.match(await reverse.getAttribute('rel'), /\bnoopener\b/);
  const [exampleTab] = await Promise.all([page.waitForEvent('popup'), reverse.press('Enter')]);
  try {
    await exampleTab.waitForURL(origin + demo + maintenance);
    const example = exampleTab.locator(maintenance + ':target');
    await example.getByRole('heading', {name:'Como resumir um pedido de manutenção não emergencial', exact:true}).waitFor({state:'visible'});
    assert(await exampleTab.evaluate(() => window.opener === null));
    assert.equal(page.url(), origin + '/apps/relatorio-imovel/#evidencias-da-visita');
  } finally {
    await exampleTab.close();
  }
  assert.equal(await pending.inputValue(), scripts ? 'Quando começou o desalinhamento?' : '');
  await noOverflow(page, 'Relatório no fluxo pós-locação ' + width + mode);
  console.log(`${width}px: home → tema Profissionais → duas demonstrações e Relatório${mode}`);
}

async function checkBriefingTitleAndFocus(page, fragmentId) {
  const heading = page.getByRole('heading',{name:'1. Briefing e revisão de completude',exact:true});
  const measure = () => heading.evaluate((el,id) => {
    const rect = el.getBoundingClientRect();
    const header = document.querySelector('.pd-site-header')?.getBoundingClientRect().bottom ?? 0;
    const target = document.getElementById(id);
    return {focused:target === document.activeElement && target.matches(':target'), top:rect.top, bottom:rect.bottom, header, viewport:innerHeight};
  },fragmentId);
  const uncovered = p => p.focused && p.top >= p.header - 1 && p.bottom <= p.viewport;
  let position = await measure();
  const deadline = Date.now() + 3000;
  while (!uncovered(position) && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve,50));
    position = await measure();
  }
  assert(uncovered(position),'briefing title must be visible with focus on ' + fragmentId + ': ' + JSON.stringify(position));
}

async function retiredListingFromHome(page, width, activeJs = true) {
  await page.goto(origin + '/#anunciar');
  const theme = '/temas/anunciar-imovel.html';
  const card = page.getByRole('link',{name:'Anunciar meu imóvel Monte a ficha do imóvel e revise o texto antes de divulgar. Explorar tema',exact:true});
  await card.waitFor({state:'visible'});
  assert.equal(await card.getAttribute('aria-describedby'), 'home-owner-retirada');
  const note = card.locator('#home-owner-retirada');
  await note.waitFor({state:'visible'});
  assert.equal(await note.innerText(), 'Anúncio encerrado? Veja como conferir a retirada.');
  await noOverflow(page, 'home → anúncio encerrado ' + width);
  await followTopicWithKeyboard(page, card, theme, 'home → Anunciar meu imóvel');
  const start = page.getByRole('link',{name:'Oficina de IA Imobiliária',exact:true});
  const revisionPath = '/apps/oficina-ia-imobiliaria/#revisao-do-resultado';
  const revision = page.getByRole('link',{name:'confira como gerar de novo antes de copiar na Oficina',exact:true});
  assert.equal(await start.getAttribute('href'),'/apps/oficina-ia-imobiliaria/#listing-title');
  const briefingPath = '/apps/oficina-ia-imobiliaria/#listing-title';
  await followTopicWithKeyboard(page,start,briefingPath,'tema Anunciar → briefing da Oficina ' + width);
  await checkBriefingTitleAndFocus(page,'listing-title');
  const firstBriefingField = page.getByRole('textbox',{name:'Tipo do imóvel',exact:true});
  assert.equal(await firstBriefingField.inputValue(),'');
  if (activeJs) {
    await page.waitForFunction(() => !document.querySelector('#listing input[name="tipo"]').disabled);
    await page.keyboard.press('Tab');
    assert(await firstBriefingField.evaluate(el => el === document.activeElement), 'first Tab goes to the property type');
  } else {
    assert(await firstBriefingField.isDisabled());
    assert.match(await page.locator('noscript').innerText(), /Ative o JavaScript para usar a oficina.*guias continuam disponíveis/s);
  }
  await noOverflow(page,'briefing da Oficina ' + width);
  console.log(`${width}px: home → tema Anunciar → título do briefing com foco e visível (JS ${activeJs})`);
  await page.goBack({waitUntil:'domcontentloaded'});
  await page.waitForURL(origin + theme);
  assert.equal(await page.locator('a[href="' + revisionPath + '"]').count(),1);
  assert.match(await revision.locator('xpath=..').innerText(), /A Oficina não publica anúncios|a Oficina não publica anúncios/);
  await start.focus();
  await page.keyboard.press('Tab');
  assert(await revision.evaluate(el=>el===document.activeElement));
  await noOverflow(page, 'tema de anúncio antes da revisão ' + width);
  await followTopicWithKeyboard(page,revision,revisionPath,'tema Anunciar → revisão da Oficina ' + width);
  const review = page.locator('#revisao-do-resultado:target:focus');
  await review.getByRole('heading',{name:'Leve a versão certa para o próximo passo',exact:true}).waitFor({state:'visible'});
  assert.match(await review.innerText(), /Se mudar os dados de origem, gere novamente.*nova geração substitui o texto atual.*reaplique sua revisão manual/s);
  const measure = () => review.evaluate(el => {
    const rect=el.querySelector('h2').getBoundingClientRect();
    const header=document.querySelector('.pd-site-header')?.getBoundingClientRect().bottom ?? 0;
    return {top:rect.top,bottom:rect.bottom,header,viewport:innerHeight};
  });
  const uncovered = p => p.top >= p.header-1 && p.bottom <= p.viewport;
  let placement=await measure();
  const end=Date.now()+3000;
  while(!uncovered(placement) && Date.now()<end) {
    await new Promise(r=>setTimeout(r,50));
    placement=await measure();
  }
  assert(uncovered(placement),'the sticky header must not obscure the checklist heading: '+JSON.stringify(placement));
  const output = page.getByLabel('Resultado editável',{exact:true});
  assert.equal(await output.inputValue(),'','the link does not generate a result');
  if (!activeJs) {
    assert(await output.isDisabled());
    assert.match(await page.locator('noscript').innerText(),/Ative o JavaScript para usar a oficina.*guias continuam disponíveis/s);
  }
  await noOverflow(page, 'revisão do rascunho da Oficina ' + width);
  console.log(width + 'px: home → tema Anunciar → revisão da Oficina (JS ' + activeJs + ')');
  await page.goBack({waitUntil:'domcontentloaded'});
  await page.waitForURL(origin + theme);
  const route = '/apps/guia-de-uso.html#retirada-de-anuncio';
  await followTopicWithKeyboard(page, page.getByRole('link',{name:'Conferir a retirada de um anúncio já encerrado',exact:true}), route, 'tema → retirada do anúncio');
  const guide = page.locator('#retirada-de-anuncio:target');
  const heading = guide.getByRole('heading',{name:'Como confirmar a retirada de um anúncio',exact:true});
  await heading.waitFor({state:'visible'});
  const landing = () => heading.evaluate(el => {
    const rect = el.getBoundingClientRect();
    return {top:rect.top,bottom:rect.bottom,header:document.querySelector('.pd-site-header')?.getBoundingClientRect().bottom ?? 0,
      viewport:innerHeight,focused:el.parentElement===document.activeElement};
  });
  const visible = p => p.focused && p.top >= p.header && p.bottom <= p.viewport;
  let position = await landing();
  for (let i=0; i<30 && !visible(position); i++) {
    await new Promise(resolve => setTimeout(resolve,50));
    position = await landing();
  }
  assert(visible(position), `retirada: foco e título abaixo do cabeçalho (${width}px, JS ${activeJs}) ${JSON.stringify(position)}`);
  const firstLink = guide.getByRole('link',{name:'Oficina de IA',exact:true});
  await page.keyboard.press('Tab');
  assert(await firstLink.evaluate(el => el === document.activeElement), 'first Tab from withdrawal exercise reaches Oficina');
  assert.equal(await firstLink.getAttribute('href'), '/apps/oficina-ia-imobiliaria/');
  assert.equal(await guide.getByRole('link',{name:'revise a pauta de retorno',exact:true}).getAttribute('href'), '/apps/relatorio-imovel/#pauta-de-retorno');
  const edit = guide.getByRole('link',{name:'campos de evidências do Relatório do imóvel',exact:true});
  await followTopicWithKeyboard(page, edit, '/apps/relatorio-imovel/#evidencias-da-visita', 'retirada do anúncio → campos editáveis');
  const evidence = page.locator('#evidencias-da-visita:target');
  const pending = evidence.getByLabel('Pontos a confirmar',{exact:true});
  await pending.waitFor({state:'visible'});
  assert.equal(await pending.inputValue(),'');
  if (activeJs) {
    const fictional = 'Canal de exemplo: conferir se o anúncio fictício saiu do catálogo.';
    await pending.fill(fictional);
    const agenda = evidence.getByRole('link',{name:'Conferir a pauta de retorno',exact:true});
    assert.equal(await agenda.getAttribute('href'), '#pauta-de-retorno', 'atalho interno para a pauta');
    await agenda.focus();
    assert(await agenda.evaluate(el => el === document.activeElement));
    await Promise.all([
      page.waitForURL(origin + '/apps/relatorio-imovel/#pauta-de-retorno'),
      page.keyboard.press('Enter'),
    ]);
    const text = page.locator('#pauta-de-retorno:target').getByLabel('Texto da pauta',{exact:true});
    await text.waitFor({state:'visible'});
    assert.equal(await text.getAttribute('readonly'),'');
    assert((await text.inputValue()).includes(fictional));
    const panel = page.locator('#pauta-de-retorno:target');
    const summary = panel.locator('summary');
    const option = panel.getByRole('checkbox', {name:'Mostrar apenas os pontos a confirmar',exact:true});
    const fields = page.locator('#evidencias-da-visita');
    const reportLink = fields.getByRole('link',{name:'Conferir a pauta de retorno',exact:true});
    const source = fields.getByLabel('Fontes e datas de confirmação',{exact:true});
    const note = 'Fonte inteiramente fictícia: captura de demonstração.';
    await source.fill(note);
    await option.check();
    await summary.press('Enter');
    assert.equal(await panel.evaluate(node => node.open), false);
    await fields.getByLabel('Pontos a confirmar',{exact:true}).fill(fictional + ' Registrar a data.');
    const snapshot = await reportLink.evaluate(link => {
      const observed = [];
      const spy = event => { observed.push(event.defaultPrevented); event.preventDefault(); };
      document.addEventListener('click', spy);
      try {
        for (const modifier of ['altKey','ctrlKey','metaKey','shiftKey']) {
          link.dispatchEvent(new MouseEvent('click', {bubbles:true,cancelable:true,button:0,[modifier]:true}));
        }
      } finally { document.removeEventListener('click', spy); }
      return observed;
    });
    assert.deepEqual(snapshot, [false, false, false, false], 'modified clicks retain browser defaults');
    assert.equal(await panel.evaluate(node => node.open), false);
    const current = page.url();
    const historyBefore = await page.evaluate(() => history.length);
    await reportLink.press('Enter');
    assert.equal(await panel.evaluate(node => node.open), true);
    assert(await summary.evaluate(node => node === document.activeElement));
    await page.waitForFunction(() => {
      const target = document.querySelector('#pauta-de-retorno summary').getBoundingClientRect();
      const sticky = document.querySelector('.pd-site-header')?.getBoundingClientRect().bottom ?? 0;
      return target.top >= sticky - 1 && target.bottom <= innerHeight;
    });
    assert.equal(page.url(), current);
    assert.equal(await page.evaluate(() => history.length), historyBefore);
    assert.equal(await option.isChecked(), true);
    assert.equal(await source.inputValue(), note);
    assert.match(await text.inputValue(), /Registrar a data\./);
    assert.doesNotMatch(await text.inputValue(), /Fonte inteiramente fictícia/);
    await page.keyboard.press('Tab');
    assert(await panel.getByRole('link',{name:'Voltar aos campos de fontes e pendências',exact:true}).evaluate(node => node === document.activeElement));
    console.log(`${width}px: voltar à pauta no mesmo hash reabre o painel sem perder foco, filtro ou campos`);
  } else {
    assert.equal(await pending.isEnabled(),false);
  }
  await noOverflow(page,'retirada de anúncio ' + width);
  console.log(`${width}px: anúncio encerrado → guia → evidências e pauta (JS ${activeJs})`);
}

async function keyHandoffToReport(page, width, activeJs = true) {
  const checklist = await page.context().newPage();
  if (activeJs) await checklist.addInitScript(() => {
    const getItem = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key) {
      if (key === 'pd-vistoria-v1') throw new DOMException('Checklist storage unavailable for this test', 'SecurityError');
      return getItem.call(this, key);
    };
  });
  try {
    const handoverPath = '/apps/checklist-vistoria/#entrega-das-chaves';
    const source = origin + handoverPath;
    await checklist.goto(origin + '/');
    const more = checklist.locator('details.home-app-more');
    assert.equal(await more.getAttribute('open'), null);
    await more.locator('summary').press('Enter');
    const steps = more.locator('ul[aria-labelledby="home-paths-checklist"]');
    assert.equal(await steps.getByRole('link', {name:'Salve o checklist do seu roteiro em texto ou PDF', exact:true}).getAttribute('href'), '/apps/guia-de-uso.html#salvar-conferencias');
    const handover = steps.getByRole('link', {name:'compare a vistoria de entrada com a de saída', exact:true});
    await noOverflow(checklist, `home → entrega das chaves ${width}px`);
    await followTopicWithKeyboard(checklist, handover, handoverPath, `home → entrega das chaves ${width}px`);
    const heading = checklist.locator('#entrega-das-chaves:target');
    await heading.waitFor({state:'visible'});
    assert(await heading.evaluate(el => el === document.activeElement));
    const section = heading.locator('xpath=..');
    const mark = checklist.locator('#groups').getByRole('button', {name:/Problema Vagas de garagem conforme anúncio/});
    const status = checklist.locator('#storage-status');
    let score;
    if (activeJs) {
      await status.waitFor({state:'visible'});
      assert.match(await status.innerText(), /Modo sessão/);
      await mark.press('Enter');
      assert.equal(await mark.getAttribute('aria-pressed'), 'true');
      score = await checklist.locator('#score').innerText();
    } else {
      assert.equal(await mark.count(), 0);
    }
    const link = section.getByRole('link', {name:'Relatório do imóvel (abre em nova aba)', exact:true});
    const destination = '/apps/relatorio-imovel/#evidencias-da-visita';
    assert.equal(await link.getAttribute('href'), destination);
    assert.equal(await link.getAttribute('target'), '_blank');
    assert.match(await link.getAttribute('rel'), /\bnoopener\b/);
    assert.match(await link.getAttribute('rel'), /\bnoreferrer\b/);
    assert.match(await link.locator('xpath=..').innerText(), /transcreva manualmente as duas observações/);
    await link.focus();
    assert(await link.evaluate(el => el === document.activeElement));
    const [report] = await Promise.all([checklist.waitForEvent('popup'), checklist.keyboard.press('Enter')]);
    try {
      await report.waitForURL(origin + destination);
      const evidence = report.locator('fieldset#evidencias-da-visita:target');
      await evidence.waitFor({state:'visible'});
      assert(await report.evaluate(() => window.opener === null));
      assert.equal(new URL(report.url()).search, '', 'no checklist data in the destination URL');
      for (const field of ['#sources', '#pending', '#nextSteps']) assert.equal(await evidence.locator(field).inputValue(), '');
      await noOverflow(report, `entrega das chaves → Relatório ${width}px`);
    } finally { await report.close(); }
    assert.equal(checklist.url(), source);
    if (activeJs) {
      assert.equal(await mark.getAttribute('aria-pressed'), 'true');
      assert.equal(await checklist.locator('#score').innerText(), score);
    }
    await noOverflow(checklist, `Checklist após Relatório ${width}px`);
  } finally { await checklist.close(); }
}

async function visitPreparationFromHome(page, width, activeJs = true) {
  const source = '/#destaques-titulo';
  const editor = '/ferramentas/assistente-virtual.html#buyer-visit';
  const checklist = '/apps/checklist-vistoria/#perguntas-da-visita';
  await page.goto(origin + source);
  const link = page.getByRole('link', {name:'Prepare uma pergunta sobre o anúncio',exact:true});
  const after = page.getByRole('link', {name:'Abra os itens do Checklist de Vistoria',exact:true});
  assert.equal(await link.getAttribute('href'), editor);
  assert.equal(await after.getAttribute('href'), '/apps/checklist-vistoria/#groups');
  assert.equal(await page.locator('a[href="' + editor + '"]').count(), 1);
  await link.focus();
  await page.keyboard.press('Tab');
  assert(await after.evaluate(el=>el===document.activeElement), 'the Checklist remains the next keyboard stop');
  await followTopicWithKeyboard(page, link, editor, 'home → preparar pergunta da visita');
  await page.getByRole('textbox', {name:'Pergunta para a visita (opcional)',exact:true}).and(page.locator('#buyer-visit:target')).waitFor({state:'visible'});
  assert.equal(await page.getByRole('button',{name:'Preparar resumo',exact:true}).isEnabled(),activeJs);
  assert.equal(await page.locator('#buyer-profile-fallback').isVisible(),!activeJs);
  assert(await page.locator('#buyer-preview').isHidden(), 'navigating into the tool does not prepare or send a summary');
  const question = page.locator('#buyer-visit');
  const preview = page.locator('#buyer-preview');
  const summary = page.locator('#buyer-summary');
  const sample = 'VISITA FICTICIA: confirmar a largura da vaga.';
  await question.fill(sample);
  let prepared = '';
  if (activeJs) {
    await page.getByRole('button',{name:'Preparar resumo',exact:true}).press('Enter');
    await preview.waitFor({state:'visible'});
    prepared = await summary.inputValue();
    assert(prepared.includes(`Pergunta para a visita: ${sample}`));
    assert(await summary.evaluate(el => el === document.activeElement));
  } else {
    assert(await preview.isHidden());
    assert.equal(await summary.inputValue(), '');
  }
  const next = page.getByRole('link', {name:'Consultar perguntas do checklist (abre em nova aba)',exact:true});
  assert.equal(await next.count(), 1);
  assert.equal(await next.getAttribute('href'), checklist);
  assert.equal(await next.getAttribute('target'), '_blank');
  assert.equal(await next.getAttribute('rel'), 'noopener noreferrer');
  await question.focus();
  await page.keyboard.press('Tab');
  assert(await next.evaluate(el => el === document.activeElement), 'Tab leads from the visit question to the Checklist help');
  const [help] = await Promise.all([page.waitForEvent('popup'), page.keyboard.press('Enter')]);
  try {
    await help.waitForURL(origin + checklist);
    await help.locator('#perguntas-da-visita:target').getByRole('heading', {name:'Perguntas frequentes',exact:true}).waitFor({state:'visible'});
    assert(await help.evaluate(() => window.opener === null && !document.referrer));
    assert.equal(new URL(help.url()).search, '');
    assert(!((await help.locator('body').innerText()).includes(sample)), 'the visit question is not on the Checklist');
    await noOverflow(help,`perguntas da vistoria ${width}px (JS ${activeJs})`);
  } finally { await help.close(); }
  assert.equal(page.url(), origin + editor);
  assert.equal(await question.inputValue(), sample);
  assert.equal(await preview.isVisible(), activeJs);
  assert.equal(await summary.inputValue(), prepared);
  assert(await next.evaluate(el => el === document.activeElement), 'closing the Checklist leaves focus at the help link');
  console.log(`${width}px: home → pergunta da visita → Checklist protegido, preserva pergunta e prévia (JS ${activeJs})`);
}

async function evidenceExampleFromHome(page, width, activeJs = true) {
  const guidePath = '/apps/guia-de-uso.html#vistoria-para-relatorio';
  const evidencePath = '/apps/relatorio-imovel/#evidencias-da-visita';
  await page.goto(origin + '/', {waitUntil:'domcontentloaded'});
  const guideLink = page.getByRole('link', {name:'veja como transformar uma pendência da vistoria em pergunta', exact:true});
  await followTopicWithKeyboard(page, guideLink, guidePath, 'home → exemplo da vistoria');
  const title = page.locator('h3#vistoria-para-relatorio:target');
  const target = title.locator('xpath=..');
  assert.equal(await title.innerText(), 'Da vistoria ao relatório do imóvel');
  assert.equal(await target.getAttribute('aria-labelledby'), await title.getAttribute('id'));
  const measure = () => title.evaluate(heading => {
    const box = heading.getBoundingClientRect();
    const active = document.activeElement;
    const nav = document.querySelector('.pd-site-header')?.getBoundingClientRect();
    return {focused:active===heading, active:active?.tagName, activeId:active?.id,
      top:box.top,bottom:box.bottom,menuTop:nav?.top,menuBottom:nav?.bottom ?? null,height:innerHeight};
  });
  const ready = box => box.focused && box.menuBottom !== null && box.top >= box.menuBottom && box.bottom <= box.height;
  let box = await measure();
  const deadline = Date.now() + 8000;
  while (!ready(box) && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve,50));
    box = await measure();
  }
  assert(ready(box), `exemplo da vistoria ${width}px (JS ${activeJs}): ${JSON.stringify(box)}`);
  const photoExample = target.locator('#foto-vistoria-sem-identificacao');
  assert.match(await photoExample.innerText(), /Exemplo fictício:.*PDF de entrada de 03\/11\/2026 não lista uma foto da varanda.*05\/12\/2026.*IMG_073\.jpg.*não identifica o cômodo.*Não conclua que houve dano.*não substitui o laudo/);
  const photoQuestion = await photoExample.locator('q').innerText();
  const partial = target.locator('#retorno-parcial-da-vistoria + p');
  assert.match(await partial.innerText(), /Exercício fictício:.*chamou a portaria, mas não testou a chamada para a unidade.*cópia original do Checklist.*Nenhuma informação é transferida/s);
  const partialLink = partial.getByRole('link',{name:'revisar só os pontos a confirmar na pauta',exact:true});
  assert.equal(await partialLink.getAttribute('href'),'/apps/relatorio-imovel/#perguntas-para-encaminhar');
  const partialQuestion = await partial.locator('q').innerText();
  assert.equal(partialQuestion,'O interfone da entrada também chama esta unidade?');
  await noOverflow(page, 'exemplo da vistoria ' + width);
  const checklist = target.getByRole('link', {name:'Checklist de vistoria',exact:true});
  const report = target.getByRole('link', {name:'campos de evidências do Relatório do imóvel',exact:true});
  await page.keyboard.press('Tab');
  assert(await checklist.evaluate(el => el === document.activeElement), 'primeiro Tab: Checklist');
  await page.keyboard.press('Tab');
  assert(await report.evaluate(el => el === document.activeElement), 'segundo Tab: Relatório');
  await followTopicWithKeyboard(page, report, evidencePath, 'exemplo da vistoria → Relatório');
  const pending = page.locator('#pending');
  if (!activeJs) {
    assert.equal(await pending.isEnabled(), false, 'relatório sem JS: edição desabilitada');
    return;
  }
  const example = 'O desnível observado junto à porta da sala já foi avaliado?';
  await pending.fill(example);
  const preview = page.getByRole('link', {name:'Ir para a prévia do relatório',exact:true});
  assert.equal(await preview.count(), 1, 'atalho único para a prévia');
  assert.equal(await preview.getAttribute('href'), '#report', 'a prévia fica no mesmo documento');
  await preview.focus();
  assert(await preview.evaluate(el => el === document.activeElement), 'foco no atalho para a prévia');
  await Promise.all([
    page.waitForURL(origin + '/apps/relatorio-imovel/#report'),
    page.keyboard.press('Enter'),
  ]);
  await page.locator('#report').getByText(example, {exact:true}).waitFor({state:'visible'});
  await pending.fill('');
  assert.equal(await page.locator('#report').getByText(example, {exact:true}).count(), 0);
  const sources = 'PDF de entrada (03/11/2026): índice sem foto identificada da varanda. Pasta de saída (05/12/2026): IMG_073.jpg sem cômodo identificado.';
  await page.getByLabel('Fontes e datas de confirmação',{exact:true}).fill(sources);
  await pending.fill(photoQuestion);
  const reportPreview = page.locator('#report');
  await reportPreview.getByText(sources,{exact:true}).waitFor({state:'visible'});
  await reportPreview.getByText(photoQuestion,{exact:true}).waitFor({state:'visible'});
  console.log(`${width}px: fontes datadas e pergunta da foto fictícia aparecem separadamente na prévia do Relatório`);
  const partialSource = '08/12/2026 — retorno da equipe: o interfone chamou a portaria; chamada para a unidade não testada.';
  const sourceField = page.locator('#sources');
  await sourceField.fill(partialSource);
  await pending.fill('O interfone da entrada chama a portaria?\n' + partialQuestion);
  await pending.fill(partialQuestion);
  await page.getByText('Pauta de retorno para copiar',{exact:true}).press('Enter');
  const agenda = page.locator('#agenda-text');
  assert((await agenda.inputValue()).includes(partialSource));
  const pendingFilter = page.locator('#only-pending');
  await pendingFilter.press('Space');
  const filtered = await agenda.inputValue();
  assert(filtered.includes(partialQuestion));
  assert(!filtered.includes(partialSource) && !filtered.includes('O interfone da entrada chama a portaria?'));
  assert.equal(await sourceField.inputValue(),partialSource);
  console.log(`${width}px: retorno parcial permanece como fonte; pauta filtrada inclui só a dúvida sobre a unidade`);
}

async function inspectionQuestionGuide(page, width, activeJs = true) {
  const checklist = origin + '/apps/checklist-vistoria/#pendencias-da-vistoria';
  const guidePath = '/apps/guia-de-uso.html#encaminhar-perguntas';
  await page.goto(origin + '/');
  const source = page.getByRole('link', {name:'Revise os itens marcados como problema no Checklist',exact:true});
  assert.equal(await page.locator('a[href="/apps/checklist-vistoria/#pendencias-da-vistoria"]').count(), 1);
  assert.match(await source.locator('xpath=..').innerText(), /Depois da visita\..*Revise os itens marcados como problema no Checklist.*veja como transformar uma pendência da vistoria em pergunta/);
  await followTopicWithKeyboard(page, source, '/apps/checklist-vistoria/#pendencias-da-vistoria', 'home → pendências da vistoria ' + width);
  const section = page.locator('#pendencias-da-vistoria:target');
  await section.getByRole('heading', {name:'Itens marcados como problema',exact:true}).waitFor({state:'visible'});
  const next = section.getByRole('link', {name:'Veja como registrar a fonte e encaminhar a pergunta (abre em nova aba)',exact:true});
  const report = section.getByRole('link', {name:'Pontos a confirmar no Relatório do imóvel (abre em nova aba)',exact:true});
  assert.equal(await report.getAttribute('href'), '/apps/relatorio-imovel/#pending');
  assert.equal(await page.locator('a[href="' + guidePath + '"]').count(), 1);
  assert.equal(await next.getAttribute('target'), '_blank');
  assert.match(await next.getAttribute('rel'), /\bnoopener\b/);
  const mark = page.locator('#groups').getByRole('button', {name:/Problema Vagas de garagem conforme anúncio/});
  const marked = section.locator('#visit-problems-list').getByRole('link', {name:/Vagas de garagem conforme anúncio/});
  if (activeJs) {
    if (await mark.getAttribute('aria-pressed') !== 'true') await mark.press('Enter');
    await marked.waitFor({state:'visible'});
    assert.equal(await mark.getAttribute('aria-pressed'), 'true');
  } else {
    assert.equal(await mark.count(), 0);
  }
  await report.focus();
  await page.keyboard.press('Tab');
  assert(await next.evaluate(el => el === document.activeElement));
  const [guide] = await Promise.all([page.waitForEvent('popup', {timeout:15000}), page.keyboard.press('Enter')]);
  try {
    await guide.waitForURL(origin + guidePath, {waitUntil:'domcontentloaded',timeout:15000});
    const target = guide.locator('#encaminhar-perguntas:target');
    const title = target.getByRole('heading', {name:'O que encaminhar ao proprietário depois da visita?',exact:true});
    await title.waitFor({state:'visible',timeout:15000});
    await guide.waitForFunction(() => {
      const heading = document.getElementById('encaminhar-perguntas-titulo');
      const nav = document.querySelector('.pd-site-header');
      return heading && nav && heading.getBoundingClientRect().top >= nav.getBoundingClientRect().bottom - 1;
    }, null, {timeout:8000});
    assert.match(await target.innerText(), /A vaga vista na visita pertence a esta unidade\?.*origem da informação.*confirmação e a data/s);
    assert.equal(await target.getByRole('link', {name:'pendências da vistoria',exact:true}).getAttribute('href'), '/apps/checklist-vistoria/#pendencias-da-vistoria');
    assert.equal(await target.getByRole('link', {name:'pauta com apenas as pendências',exact:true}).getAttribute('href'), '/apps/relatorio-imovel/#perguntas-para-encaminhar');
    await noOverflow(guide, 'pendências → exemplo de registro ' + width);
  } finally {
    await guide.close();
  }
  assert.equal(page.url(), checklist);
  if (activeJs) {
    assert.equal(await mark.getAttribute('aria-pressed'), 'true');
    assert(await marked.isVisible());
  }
  console.log(`${width}px: Checklist → exemplo de fonte e pergunta em nova aba (JS ${activeJs})`);
  // The new adjacent home link takes the visitor directly to a separate Guide example.
  await page.goto(origin + '/');
  const previous = page.getByRole('link',{name:'Revise os itens marcados como problema no Checklist',exact:true});
  const route = '/apps/guia-de-uso.html#vistoria-para-relatorio';
  const direct = previous.locator('xpath=..').getByRole('link',{name:'veja como transformar uma pendência da vistoria em pergunta',exact:true});
  assert.equal(await page.locator('a[href="' + route + '"]').count(),1);
  assert.equal(await direct.getAttribute('href'),route);
  await previous.focus();
  await page.keyboard.press('Tab');
  assert(await direct.evaluate(el => el===document.activeElement));
  await Promise.all([page.waitForURL(origin + route),page.keyboard.press('Enter')]);
  const heading = page.locator('h3#vistoria-para-relatorio:target');
  const directTarget = heading.locator('xpath=..');
  assert.equal(await heading.innerText(), 'Da vistoria ao relatório do imóvel');
  await heading.waitFor({state:'visible'});
  const measure = () => heading.evaluate(el => {
    const r=el.getBoundingClientRect(), nav=document.querySelector('.pd-site-header');
    return {top:r.top,bottom:r.bottom,nav:nav?.getBoundingClientRect().bottom ?? null,height:innerHeight};
  });
  const deadline = Date.now()+2000;
  let rect;
  do {
    rect = await measure();
    if (rect.nav!==null && rect.top>=Math.max(0,rect.nav)-1 && rect.bottom<=rect.height) break;
    await new Promise(resolve => setTimeout(resolve,50));
  } while (Date.now()<deadline);
  assert(rect.nav!==null && rect.top>=Math.max(0,rect.nav)-1 && rect.bottom<=rect.height,
    `Guia da vistoria em ${width}px (JS ${activeJs}): ${JSON.stringify(rect)}`);
  assert.match(await directTarget.innerText(),/Exemplo fictício:.*O desnível observado junto à porta da sala já foi avaliado\?/s);
  const first = directTarget.getByRole('link',{name:'Checklist de vistoria',exact:true});
  await page.keyboard.press('Tab');
  assert(await first.evaluate(el => el===document.activeElement),'the first Tab from the fragment enters the Guide example');
  await noOverflow(page,`home → exemplo de pergunta da vistoria ${width}px`);
  console.log(`${width}px: home → exemplo de pergunta da vistoria (JS ${activeJs}), título abaixo do menu e primeiro Tab no exemplo ${JSON.stringify(rect)}`);
}

async function pendingReportFromApps(page, width, activeJs = true) {
  const destination = '/apps/relatorio-imovel/#pending';
  const sources = [
    ['/apps/revisor-anuncios/#conferencia-hospedagem', 'Abrir pontos a confirmar no relatório (abre em nova aba)'],
    ['/apps/checklist-vistoria/#pendencias-da-vistoria', 'Pontos a confirmar no Relatório do imóvel (abre em nova aba)'],
  ];
  for (const [source, label] of sources) {
    await page.goto(origin + source, {waitUntil:'load'});
    if (source.startsWith('/apps/revisor-anuncios/')) {
      if (!activeJs) {
        const generatedLink = page.locator('#accommodation-pending-panel a[href="' + destination + '"]');
        assert.equal(await generatedLink.count(), 1);
        assert(await generatedLink.isHidden(), 'the generated Revisor link is unavailable without JavaScript');
        continue;
      }
      await page.locator('#accommodation-name').fill('Categoria fictícia');
      await page.getByRole('button', {name:'Gerar resumo da acomodação',exact:true}).press('Enter');
    }
    const link = page.getByRole('link', {name:label,exact:true});
    assert.equal(await link.getAttribute('href'), destination);
    assert.equal(await link.getAttribute('target'), '_blank');
    assert.equal(await link.getAttribute('rel'), 'noopener noreferrer');
    const [report] = await Promise.all([page.waitForEvent('popup'), link.press('Enter')]);
    try {
      await report.waitForURL(origin + destination, {waitUntil:'load'});
      assert(await report.evaluate(() => window.opener === null));
      const pending = report.getByRole('textbox', {name:'Pontos a confirmar',exact:true}).and(report.locator('#pending:target'));
      await pending.waitFor({state:'visible'});
      assert.equal(await pending.inputValue(), '');
      assert.equal(await pending.isEnabled(), activeJs);
      const note = report.locator('#pending-manual-note');
      if (activeJs) {
        assert.equal(await note.count(), 0, 'regular flow does not render fallback text');
      } else {
        await note.waitFor({state:'visible'});
        assert.match(await note.innerText(), /campo está desabilitado.*fora do formulário.*uma por linha.*fonte.*data da consulta.*quem pode responder/s);
        const deadline = Date.now() + 2500;
        let visible;
        do {
          visible = await note.evaluate(el => {
            const nav = document.querySelector('.pd-site-header').getBoundingClientRect();
            const rect = el.getBoundingClientRect();
            return rect.top >= nav.bottom - 1 && rect.bottom <= innerHeight;
          });
          if (visible) break;
          await new Promise(resolve => setTimeout(resolve, 50));
        } while (Date.now() < deadline);
        assert(visible, 'manual fallback is in view at the pending-field deep link without scrolling');
      }
      const quotePath = '/blog/riviera-sao-lourenco-seguranca-infraestrutura-valorizacao-2026.html#comparar-orcamentos-condominio';
      const help = report.getByRole('link', {name:'Veja como registrar o que o orçamento não informou (exemplo fictício; abre em nova aba)',exact:true});
      assert.equal(await help.getAttribute('href'), quotePath);
      assert.equal(await help.getAttribute('target'), '_blank');
      assert.equal(await help.getAttribute('rel'), 'noopener noreferrer');
      const source = report.getByLabel('Fontes e datas de confirmação', {exact:true});
      if (activeJs) {
        await source.fill('Proposta de teste, versão fictícia');
        await pending.fill('O registro fotográfico faz parte do escopo?');
        await pending.focus();
        await report.keyboard.press('Tab');
        assert(await help.evaluate(link => link === document.activeElement), 'the example follows the pending field by keyboard');
      }
      const before = [await source.inputValue(), await pending.inputValue()];
      const [quote] = await Promise.all([report.waitForEvent('popup'), help.press('Enter')]);
      try {
        await quote.waitForURL(origin + quotePath, {waitUntil:'domcontentloaded'});
        const heading = quote.locator('h3#comparar-orcamentos-condominio:target');
        await heading.waitFor({state:'visible'});
        assert.match(await heading.innerText(), /Exemplo fictício.*dois orçamentos/);
        assert(await quote.evaluate(() => window.opener === null));
      } finally { await quote.close(); }
      assert.equal(report.url(), origin + destination);
      assert.deepEqual([await source.inputValue(), await pending.inputValue()], before);
      console.log(`${width}px: Relatório → exercício de orçamento por teclado (JS ${activeJs}); campos preservados`);
      if (label.startsWith('Pontos a confirmar no Relatório')) {
        const roiPath = '/apps/simulador-roi-temporada/#roi-form-title';
        const roiLink = report.getByRole('link',{name:'Simule receitas, despesas e retorno (abre em nova aba)',exact:true});
        assert.equal(await roiLink.getAttribute('href'), roiPath);
        assert.equal(await roiLink.getAttribute('target'), '_blank');
        assert.equal(await roiLink.getAttribute('rel'), 'noopener noreferrer');
        assert.match(await roiLink.locator('xpath=..').innerText(), /relatório fica aberto e nenhum dado vai para o simulador/);
        const [roi] = await Promise.all([report.waitForEvent('popup'), roiLink.press('Enter')]);
        try {
          await roi.waitForURL(origin + roiPath,{waitUntil:'load'});
          const heading = roi.locator('#roi-form-title:target');
          assert.equal(await heading.innerText(),'Monte seu cenário');
          assert(await heading.evaluate(h=>h===document.activeElement));
          assert(await roi.evaluate(() => window.opener===null && document.referrer===''));
          const initialValue = roi.locator('#valor');
          assert.equal(await initialValue.inputValue(),await initialValue.getAttribute('value'));
          assert.match(await roi.locator('#roi-example').innerText(), /exemplos editáveis/);
          await roi.keyboard.press('Tab');
          assert(await initialValue.evaluate(el=>el===document.activeElement && el.matches(':focus-visible')));
        } finally { await roi.close(); }
        await report.bringToFront();
        assert.equal(report.url(),origin + destination);
        assert.deepEqual([await source.inputValue(),await pending.inputValue()],before);
        if(activeJs) assert.equal(await report.locator('#report [data-field="pending"]').innerText(),before[1]);
        console.log(`${width}px: Relatório → ROI em aba protegida, sem transferir dados (JS ${activeJs})`);
      }
      await noOverflow(report, `pendências ${width}px (JS ${activeJs})`);
    } finally { await report.close(); }
    assert.equal(page.url(), origin + source);
  }
  console.log(`${width}px: Pontos a confirmar via ${activeJs ? "Revisor e Checklist" : "Checklist"}; fallback ${activeJs ? "oculto" : "visível"}`);
}

async function revisitInspection(page, width) {
  const checklist = origin + '/apps/checklist-vistoria/#pendencias-da-vistoria';
  const report = origin + '/apps/relatorio-imovel/#pending';
  await page.goto(origin + '/temas/aplicativos.html#jornadas-apps');
  await page.getByRole('link', {name:'retome os itens marcados como problema', exact:true}).press('Enter');
  await page.waitForURL(checklist);
  const toReport = page.getByRole('link', {name:'Pontos a confirmar no Relatório do imóvel (abre em nova aba)', exact:true});
  const directions = await toReport.locator('xpath=..').innerText();
  assert.match(directions, /use os critérios copiados como referência: escreva uma pergunta por linha.*até 1\.000 caracteres.*Imprimir \/ salvar PDF.*transcreva só as perguntas prioritárias/);
  assert.match(directions, /Acrescente a observação de cada item e indique quem pode esclarecer a dúvida.*Confira se o texto ficou inteiro antes de abrir a pauta/);
  await noOverflow(page, `orientação de capacidade do checklist ${width}px`);
  await page.locator('#groups .item').first().waitFor({state:'visible'});
  const labels = await page.locator('#groups .item > span').allTextContents();
  assert.equal(labels.length, 26);
  const longest = ['Itens a conferir na vistoria', ...labels.map(label => '• ' + label)].join('\n');
  const criterion = 'Piso nivelado, sem partes ocas';
  const sample = 'O desnível observado junto à porta da sala já foi avaliado?';
  const mark = page.getByRole('button', {name:'✗ Problema ' + criterion,exact:true});
  const ok = page.getByRole('button', {name:'✓ OK ' + criterion,exact:true});
  const wasProblem = (await mark.getAttribute('aria-pressed')) === 'true';
  const wasOK = (await ok.getAttribute('aria-pressed')) === 'true';
  if (!wasProblem) await mark.press('Enter');
  const restoreClipboard = await page.evaluateHandle(() => {
    const descriptor = Object.getOwnPropertyDescriptor(navigator,'clipboard');
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:undefined});
    return () => descriptor ? Object.defineProperty(navigator,'clipboard',descriptor) : delete navigator.clipboard;
  });
  try {
    await page.getByRole('button',{name:'Copiar itens a conferir',exact:true}).press('Enter');
    const manual = page.getByRole('textbox',{name:'Itens para copiar',exact:true});
    await manual.waitFor({state:'visible'});
    assert((await manual.inputValue()).split('\n').includes('• ' + criterion));
  } finally {
    await restoreClipboard.evaluate(restore => restore());
    await restoreClipboard.dispose();
  }
  const guidePath = '/apps/guia-de-uso.html#vistoria-para-relatorio';
  const guideLink = page.getByRole('link',{name:'Veja como levar suas observações para o relatório do imóvel (abre em nova aba)',exact:true});
  assert.equal(await guideLink.getAttribute('href'),guidePath);
  const [guide] = await Promise.all([page.waitForEvent('popup'),guideLink.press('Enter')]);
  try {
    await guide.waitForURL(origin + guidePath);
    const target = guide.locator('h3#vistoria-para-relatorio:target').locator('xpath=..');
    const exercise = target.locator('p').filter({hasText:sample});
    await exercise.waitFor({state:'visible'});
    assert.match(await exercise.innerText(),/uma por linha.*Exemplo fictício:.*Piso nivelado, sem partes ocas.*1\.000 caracteres.*PDF do checklist/s);
    await noOverflow(guide,`exemplo de encaminhamento da vistoria ${width}px`);
  } finally { await guide.close(); }
  const [reportPage] = await Promise.all([page.waitForEvent('popup'), toReport.press('Enter')]);
  try {
    await reportPage.waitForURL(report);
    assert.equal(page.url(), checklist);
    assert(await reportPage.evaluate(() => window.opener === null));
    const question = reportPage.getByLabel('Pontos a confirmar', {exact:true});
    assert.equal(await question.inputValue(), '', 'the link does not import checklist data');
    const limit = await question.evaluate(field => field.maxLength);
    assert.equal(limit, 1000);
    assert(longest.length > limit, 'the full set of 26 public criteria does not fit; no personal or live data used');
    await question.focus();
    await reportPage.keyboard.insertText(longest);
    assert.equal(await question.inputValue(), longest.slice(0, limit), 'native text-entry limit does not retain the full list');
    await question.fill('');
    await question.focus();
    await reportPage.keyboard.insertText(sample);
    assert.equal(await question.inputValue(),sample);
    const revisit = reportPage.getByRole('link', {name:'Consultar pendências da vistoria (abre em nova aba)', exact:true});
    assert.equal(await revisit.getAttribute('target'), '_blank');
    assert.match(await revisit.getAttribute('rel'), /noopener/);
    await noOverflow(reportPage, `retorno à vistoria ${width}px`);
    const [inspection] = await Promise.all([reportPage.waitForEvent('popup'), revisit.press('Enter')]);
    try {
      await inspection.waitForURL(checklist);
      assert(await inspection.getByRole('heading', {name:'Itens marcados como problema', exact:true}).isVisible());
      assert(await inspection.evaluate(() => window.opener === null));
      assert.equal(reportPage.url(), report);
      assert.equal(await question.inputValue(), sample);
    } finally { await inspection.close(); }
    assert.equal(await question.inputValue(), sample);
    const agendaLink = reportPage.getByRole('link',{name:'Conferir a pauta de retorno',exact:true});
    await agendaLink.press('Enter');
    await reportPage.waitForURL(origin + '/apps/relatorio-imovel/#pauta-de-retorno');
    const scope = reportPage.getByRole('checkbox',{name:'Mostrar apenas os pontos a confirmar',exact:true});
    await scope.press('Space');
    assert(await scope.isChecked());
    const agenda = await reportPage.getByRole('textbox',{name:'Texto da pauta',exact:true}).inputValue();
    assert(agenda.includes(sample) && !agenda.includes(criterion), 'the agenda includes the manual question only, not the rubric');
  } finally {
    await reportPage.close();
    if (!wasProblem) await (wasOK ? ok : mark).press('Enter');
  }
  console.log(`${width}px: tema Aplicativos → checklist → guia e relatório; limite de 1.000, cópia manual, pergunta e pauta confirmados`);
}

async function summerAndArchive(page, width) {
  const summer = origin + '/compras/verao.html';
  const special = origin + '/compras/black-friday.html';
  await page.goto(origin + '/#especial-black-friday');
  const feature = page.locator('#especial-black-friday').getByRole('link', { name: 'Ver o guia de compras de verão' });
  assert.equal(await feature.getAttribute('href'), '/compras/verao.html');
  assert.equal(await feature.getAttribute('aria-describedby'), 'aviso-afiliados-verao');
  await page.keyboard.press('Tab');
  await feature.focus();
  assert.deepEqual(await feature.evaluate(el => {
    const style = getComputedStyle(el);
    return [document.activeElement === el, style.outlineStyle, style.outlineColor];
  }), [true, 'solid', 'rgb(172, 101, 0)'], 'homepage spotlight has the scoped high-contrast focus color');
  await page.screenshot({ path: path.join(output, `summer-focus-${width}.png`) });
  await page.keyboard.press('Enter');
  await page.waitForURL(summer);
  assert.equal(await page.locator('a[rel~="sponsored"]').count(), 152);
  assert.match(await page.locator('main p.notice').innerText(), /receber comissão/);
  await noOverflow(page, `Summer guide ${width}px`);
  const occasions = page.getByRole('navigation', { name: 'Sugestões por ocasião' });
  for (const id of ['natal', 'reveillon', 'carnaval-2027']) {
    await occasions.locator(`a[href="#${id}"]`).focus();
    await page.keyboard.press('Enter');
    await page.waitForURL(summer + '#' + id);
    await page.waitForFunction(target => {
      const title = document.getElementById(target);
      const header = document.querySelector('.pd-site-header');
      return !!title && !!header && title.getBoundingClientRect().top >= header.getBoundingClientRect().bottom;
    }, id, {timeout: 5000});
  }
  await followTopicWithKeyboard(page, page.getByRole('link', { name: 'Arquivo da Black Friday 2026' }),
    '/compras/black-friday.html', 'summer guide to archive');
  assert.equal(await page.locator('.hero .buy').getAttribute('href'), '/compras/verao.html');

  const disclosure = page.locator('.hero .affiliate-disclosure');
  const campaign = page.getByRole('link', { name: 'página de Black Friday da Amazon Brasil (link de afiliado, abre nova aba)' });
  assert(await disclosure.isVisible() && await campaign.isVisible());
  assert.match(await disclosure.innerText(), /pode receber comissão por compras qualificadas/);
  const order = await disclosure.evaluate(el => {
    const first = el.ownerDocument.querySelector('a[rel~="sponsored"]');
    return !!first && !!(el.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING) &&
      el.getBoundingClientRect().bottom <= first.getBoundingClientRect().top;
  });
  assert(order, 'disclosure appears visually and in reading order before the first affiliate link');
  assert.equal(await page.locator('a[rel~="sponsored"]').count(), 49, 'one campaign and 48 products');
  assert.equal(await page.locator('.summer .item').count(), 48);
  assert.equal(await page.getByRole('link', { name: /^Comparar na Amazon Brasil — .+ \(abre nova aba\)$/ }).count(), 48);
  await noOverflow(page, `Black Friday ${width}px`);
  await page.locator('.summer .hero').screenshot({ path: path.join(output, `black-friday-disclosure-${width}.png`) });

  // Focus the campaign link, but never follow a retailer link.
  await campaign.focus();
  assert.equal(await campaign.evaluate(el => el === document.activeElement && getComputedStyle(el).outlineStyle === 'solid'), true);
  const themes = page.getByRole('navigation', { name: 'Temas da Black Friday' });
  const ids = ['viagens', 'praia', 'temporada', 'presentes', 'decoracao', 'festas', 'comparar'];
  assert.deepEqual(await themes.locator('a').evaluateAll(nodes => nodes.map(a => a.hash)), ids.map(id => '#' + id));
  for (const id of ids) {
    const jump = themes.locator(`a[href="#${id}"]`);
    await jump.focus();
    await page.keyboard.press('Enter');
    await page.waitForURL(special + '#' + id);
    await page.waitForFunction(target => {
      const title = document.getElementById(target);
      const header = document.querySelector('.pd-site-header');
      if (!title || !header) return false;
      const bounds = title.getBoundingClientRect();
      return getComputedStyle(title).scrollMarginTop === '110px' &&
        bounds.top >= header.getBoundingClientRect().bottom && bounds.bottom <= innerHeight;
    }, id, { timeout: 5000 });
  }
  await page.screenshot({ path: path.join(output, `black-friday-anchor-${width}.png`) });
}

async function appCatalog(browser, page, width) {
  await page.goto(origin + '/apps/');
  assert.equal(await page.locator('main').count(), 1);
  const catalog = page.locator('#catalogo-apps');
  const cards = catalog.locator('.pd-catalog-group a.card[href^="/apps/"]');
  assert.equal(await cards.count(), 16);
  assert.equal(await catalog.locator('a.card[href="/apps/guia-de-uso.html"]').count(), 1);
  await page.keyboard.press('Tab');
  assert.equal(await page.locator('.pd-skip').evaluate(el => {
    const box = el.getBoundingClientRect();
    return el === document.activeElement && box.top >= 0 && box.bottom < innerHeight &&
      document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === el;
  }), true, 'first keyboard target is visible above the header');
  await page.screenshot({path:path.join(output,`app-catalog-skip-${width}.png`)});
  await page.keyboard.press('Enter');
  assert.equal(await catalog.evaluate(el => el === document.activeElement), true);
  for (const group of ['grupo-planejar', 'grupo-comparar', 'grupo-preparar', 'grupo-marketplaces']) {
    const jump = page.locator('#objetivos-apps a[href="#' + group + '"]');
    await jump.focus();
    assert.equal(await jump.evaluate(el => getComputedStyle(el).outlineStyle), 'solid');
    assert((await jump.boundingBox()).height >= 44);
    await page.keyboard.press('Enter');
    await page.waitForURL(origin + '/apps/#' + group);
    const title = page.locator('#' + group);
    const bounds = await title.boundingBox();
    const headerBottom = await page.locator('.pd-site-header').evaluate(el => el.getBoundingClientRect().bottom);
    assert(bounds.y >= headerBottom && bounds.y + bounds.height < 900, 'objective heading is visible below sticky header');
    assert.equal(await title.evaluate(el => el === document.activeElement), true, 'fragment transfers keyboard focus to heading');
    const section = page.locator('.pd-catalog-group').filter({has:title});
    await page.keyboard.press('Tab');
    assert.equal(await section.locator('.card').first().evaluate(el => el === document.activeElement), true, 'next Tab enters the selected group');
    await section.locator('.catalog-return a').focus();
    await page.keyboard.press('Enter');
    await page.waitForURL(origin + '/apps/#objetivos-apps');
    assert.equal(await page.locator('#objetivos-apps').evaluate(el => el === document.activeElement), true);
  }
  const query = page.locator('#app-query');
  const marketplaces = page.locator('#objetivos-apps a[href="#grupo-marketplaces"]');
  for (const startingHash of ['#objetivos-apps', '#grupo-marketplaces']) {
    await page.goto(origin + '/apps/' + startingHash);
    await page.reload();
    await query.fill('ITBI');
    assert.match(await page.locator('#app-results').innerText(), /^1 de 16/);
    await marketplaces.press('Enter');
    await page.waitForURL(origin + '/apps/#grupo-marketplaces');
    assert.equal(await page.locator('#grupo-marketplaces').evaluate(el => el === document.activeElement), true);
    assert.match(await page.locator('#app-results').innerText(), /^16 de 16/);
    if (startingHash === '#objetivos-apps') await page.evaluate(() => {
      // Reproduce the interactive browser's late native fragment focus.
      window.addEventListener('popstate', () => {
        document.getElementById('objetivos-apps').focus({preventScroll: true});
      }, {once: true});
    });
    await page.goBack();
    await page.waitForURL(origin + '/apps/' + startingHash);
    assert.equal(await query.inputValue(), 'ITBI');
    assert.match(await page.locator('#app-results').innerText(), /^1 de 16/);
    await page.waitForFunction(() => document.activeElement === document.querySelector('#objetivos-apps a[href="#grupo-marketplaces"]'));
    assert.equal(await marketplaces.evaluate(el => new Promise(resolve => requestAnimationFrame(() => resolve(el === document.activeElement)))), true, 'Back restores focus to the activated objective after native fragment navigation');
    for (const href of ['/assets/ferramentas/checklist-automatizacao-corretores-litoral-2026.html', '/blog/networking-corretores-litoral-parcerias-indicacoes-2026.html']) {
      await page.keyboard.press('Tab');
      assert.equal(await page.locator('#parcerias-apps + p a[href="' + href + '"]').evaluate(el => el === document.activeElement), true, 'Tab follows the links directly after the restored objective');
    }
    await page.keyboard.press('Tab');
    assert.equal(await query.evaluate(el => el === document.activeElement), true, 'the next Tab enters the search');
    assert.equal(new URL(page.url()).searchParams.has('busca'), false);
  }
  await query.press('Escape');
  const columns = await page.locator('.pd-catalog-group:first-child .card').evaluateAll(nodes => nodes.map(n => n.getBoundingClientRect().x));
  assert.equal(columns[0] === columns[1], width < 640, 'catalog stacks on mobile');
  await noOverflow(page, 'app catalog ' + width);
  await catalog.screenshot({path:path.join(output,`app-catalog-${width}.png`)});
  await page.locator('#catalogo-apps a[href="/apps/comparador-cidades/"]').click();
  await page.waitForURL(origin + '/apps/comparador-cidades/');
  await page.locator('.pd-network-nav a[href="/apps/"]').click();
  await page.waitForURL(origin + '/apps/');
  assert.equal(await cards.count(),16,'return from app keeps complete catalog');
  const offline = await offlineContext(browser, width, {javaScriptEnabled:false});
  try {
    const plain = await offline.context.newPage();
    await plain.goto(origin + '/apps/');
    assert.equal(await plain.locator('#catalogo-apps .pd-catalog-group a.card[href^="/apps/"]').count(),16);
    assert.equal(await plain.locator('a.card[href="/apps/guia-de-uso.html"]').count(),1);
    await plain.locator('#objetivos-apps a[href="#grupo-marketplaces"]').focus();
    await plain.keyboard.press('Enter');
    await plain.waitForURL(origin + '/apps/#grupo-marketplaces');
    await plain.locator('.pd-catalog-group').filter({has:plain.locator('#grupo-marketplaces')}).locator('.card').click();
    await plain.waitForURL(origin + '/apps/calculadora-precificacao-shopee/');
    assert.deepEqual(offline.sideEffects,[]);
  } finally { await offline.context.close(); }
}

async function marketplaceAffiliateSwitch(page, width) {
  const calculator = '/apps/calculadora-precificacao-shopee/';
  if (width === 390) {
    const path = '/cases/rede-aplicativos-praia-digital.html';
    const hash = '#troca-de-plataforma-marketplace';
    const theme = '/temas/aplicativos.html';
    await page.goto(origin + '/#apps');
    await followTopicWithKeyboard(page,page.locator('a#apps'),theme,'Home → tema Aplicativos');
    const entryFromTheme = page.getByRole('link',{name:'confira o teste do campo de comissão ao trocar de plataforma',exact:true});
    const paragraph = page.locator('p').filter({has:entryFromTheme});
    assert.deepEqual(await paragraph.getByRole('link').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('href'))),[
      calculator, path + hash, path + '#conferir-repasse', '/apps/?busca=Shopee#buscar-apps',
    ]);
    await followTopicWithKeyboard(page,entryFromTheme,path + hash,'tema Aplicativos → caso de troca entre canais');
    await page.getByRole('heading',{name:'Trocar de plataforma sem misturar validações',exact:true}).and(page.locator(hash + ':target')).waitFor({state:'visible'});
    await page.goto(origin + path);
    const index = page.getByRole('navigation',{name:'Exemplos por tarefa',exact:true});
    await index.getByText('Encontrar um exemplo por tarefa',{exact:true}).press('Enter');
    const entry = index.getByRole('link',{name:'Testar a troca entre Shopee e TikTok Shop',exact:true});
    assert.equal(await entry.getAttribute('href'),hash);
    await Promise.all([page.waitForURL(origin + path + hash),entry.press('Enter')]);
    const title = page.locator(hash + ':target');
    assert.equal(await title.innerText(),'Trocar de plataforma sem misturar validações');
    const section = page.locator('section[aria-labelledby="troca-de-plataforma-marketplace"]');
    assert.match(await section.innerText(), /dados fictícios/);
    await noOverflow(page, 'caso de troca de plataforma ' + width);
    await followTopicWithKeyboard(page,section.getByRole('link',{name:'Calculadora de Precificação Shopee e TikTok Shop',exact:true}),calculator,'case → calculadora de precificação');
  } else {
    await page.goto(origin + calculator);
  }
  const platform = page.getByLabel('Plataforma', { exact: true });
  const affiliate = page.getByLabel('Comissão de afiliado TikTok (%), se aplicável', { exact: true });
  const calculate = page.getByRole('button', { name: 'Calcular', exact: true });
  const result = page.locator('#res');
  const dialogs = [];
  const recordDialog = async dialog => {
    dialogs.push(dialog.message());
    await dialog.dismiss();
  };
  page.on('dialog', recordDialog);
  try {
    await platform.selectOption('tiktok');
    await affiliate.waitFor({ state: 'visible' });
    await page.locator('#custo').fill('41');
    await page.locator('#preco').fill('69.90');
    await affiliate.fill('101');
    await calculate.press('Enter');
    assert.equal(dialogs.length, 1, 'TikTok rejects the out-of-range commission');
    assert.match(dialogs[0], /afiliado de 0 a 100%/);
    assert.equal(await result.isVisible(), false);

    await platform.selectOption('shopee');
    await affiliate.waitFor({ state: 'hidden' });
    await calculate.press('Enter');
    assert.equal(dialogs.length, 1, 'a hidden TikTok commission must not block Shopee');
    await result.waitFor({ state: 'visible' });
    assert.equal(await page.locator('#kLucro').innerText(), 'R$ 10,42');
    assert.doesNotMatch(await page.locator('#detalheBody').innerText(), /Comissão de afiliado/);
    assert(await calculate.evaluate(el => el === document.activeElement));

    await platform.selectOption('tiktok');
    await affiliate.waitFor({ state: 'visible' });
    assert.equal(await affiliate.inputValue(), '101', 'switching platform preserves the typed TikTok value');
    assert.equal(await result.isVisible(), false, 'switching removes the previous platform result');
    await calculate.press('Enter');
    assert.equal(dialogs.length, 2);
    assert.match(dialogs[1], /afiliado de 0 a 100%/);
    assert.equal(await result.isVisible(), false);
    console.log(`${width}px: comissão TikTok oculta não bloqueia Shopee`);
    await platform.selectOption('shopee');
    const salePrice = page.getByLabel('Preço de venda (R$)', {exact:true});
    const saleDetail = result.getByRole('row').filter({hasText:'Preço de venda'});
    const platformFee = page.locator('#kTaxa');
    await salePrice.fill('79.99');
    await calculate.press('Enter');
    await result.waitFor({state:'visible'});
    assert.match(await saleDetail.innerText(), /R\$ 79,99/);
    assert.equal(await platformFee.innerText(), 'R$ 20,50');

    await salePrice.fill('79.999');
    assert(await salePrice.evaluate(el=>el.validity.stepMismatch));
    await calculate.press('Enter');
    assert(await result.isHidden(), 'a sub-cent price must not show a rounded or stale result');
    assert.equal(await page.locator('#detalheBody tr').count(), 0);
    assert.equal(await platformFee.textContent(), '');
    assert.equal(await salePrice.getAttribute('aria-invalid'), 'true');
    assert.equal(await salePrice.getAttribute('aria-describedby'), 'calc-status');
    assert(await salePrice.evaluate(el=>el===document.activeElement));
    assert.match(await page.locator('#calc-status').innerText(), /preço de venda em centavos.*Nenhum resultado foi calculado/);
    assert.equal(dialogs.length, 2, 'Shopee explains invalid price inline; TikTok dialogs are unchanged');

    await salePrice.fill('80.00');
    assert.equal(await salePrice.getAttribute('aria-invalid'), null);
    assert.equal(await salePrice.getAttribute('aria-describedby'), null);
    await calculate.press('Enter');
    await result.waitFor({state:'visible'});
    assert.match(await saleDetail.innerText(), /R\$ 80,00/);
    assert.equal(await platformFee.innerText(), 'R$ 27,20');
    console.log(`${width}px: Shopee rejeita fração de centavo e preserva ambas as faixas`);
  } finally {
    page.off('dialog', recordDialog);
  }
}

async function occupancyCrossFieldErrors(page, width) {
  const occupancy = '/anfitrioes/central-priceplabs.html#ocupacao-do-periodo';
  await page.goto(origin + occupancy);
  const total = page.getByLabel('Noites do período', { exact: true });
  const blocked = page.getByLabel('Noites bloqueadas', { exact: true });
  const booked = page.getByLabel('Noites reservadas', { exact: true });
  const calculate = page.getByRole('button', { name: 'Calcular ocupação do período', exact: true });
  const error = page.locator('#periodo-erro');
  const result = page.locator('#periodo-resultado');

  async function expectError(field, message) {
    await calculate.press('Enter');
    assert.equal(await error.getAttribute('role'), 'alert');
    assert.equal(await error.innerText(), message);
    assert.equal(await result.textContent(), '');
    assert.equal(await field.getAttribute('aria-describedby'), 'periodo-erro');
    assert.equal(await field.getAttribute('aria-invalid'), 'true');
    assert(await field.evaluate(el => document.activeElement === el && !el.validity.valid));
    await page.keyboard.press('Tab');
    assert.equal(await error.innerText(), message, 'the message does not disappear on blur');
  }

  await total.fill('30');
  await blocked.fill('31');
  await booked.fill('23');
  await expectError(blocked, 'Os bloqueios não podem superar as noites do período.');
  await blocked.fill('8');
  assert.equal(await blocked.getAttribute('aria-invalid'), null);
  assert.equal(await blocked.getAttribute('aria-describedby'), null);
  assert.equal(await error.textContent(), '');
  await expectError(booked, 'As reservas não podem superar as noites disponíveis para venda.');
  await booked.fill('11');
  assert.equal(await booked.getAttribute('aria-invalid'), null);
  assert.equal(await booked.getAttribute('aria-describedby'), null);
  assert.equal(await error.textContent(), '');
  await calculate.press('Enter');
  assert.match(await result.innerText(), /Noites disponíveis para venda: 22.*Noites reservadas: 11.*Ocupação do período: 50\s*%/);

  await total.fill('');
  await calculate.press('Enter');
  assert(await total.evaluate(el => !el.validity.valid && el.validity.valueMissing && document.activeElement === el));
  assert.equal(await result.textContent(), '', 'an edit removes the previous result');
  await total.fill('30');
  await blocked.fill('30');
  await booked.fill('0');
  await calculate.press('Enter');
  assert.match(await result.innerText(), /Todas as noites estavam bloqueadas/);
  assert.equal(await error.textContent(), '');
  await noOverflow(page, 'occupancy validation ' + width);
  console.log(`${width}px: occupancy errors persist and recovery preserves calculation and native constraints`);
}

async function beddingQuestion(page, width) {
  const pagePath = '/ia/ia-atendimento.html';
  const theme = '/temas/airbnb-e-temporada.html';
  await page.goto(origin + '/#central-airbnb-booking');
  const topic = page.locator('a#central-airbnb-booking');
  await followTopicWithKeyboard(page, topic, theme, 'home → tema de hospedagem para pergunta de roupa de cama');
  const promo = page.getByRole('link', {name:'veja três respostas fictícias sobre roupa de cama',exact:true});
  const context = page.locator('p').filter({has:promo});
  const existing = context.getByRole('link', {name:'Confira como registrar as comodidades por categoria',exact:true});
  assert.equal(await existing.getAttribute('href'),'/apps/guia-de-uso.html#comodidade-por-categoria');
  await followTopicWithKeyboard(page, promo, pagePath + '#triagem-enxoval', 'tema → três respostas fictícias');
  const publishedExample = page.locator('#triagem-enxoval:target');
  await publishedExample.getByRole('heading',{name:'Roupa de cama: a resposta depende da acomodação',exact:true}).waitFor({state:'visible'});
  await page.goto(origin + pagePath);
  const menu = page.getByRole('link',{name:'Roupa de cama por acomodação',exact:true});
  assert.equal(await menu.getAttribute('href'),'#triagem-enxoval');
  await menu.focus();
  assert(await menu.evaluate(el => el === document.activeElement));
  await Promise.all([page.waitForURL(origin + pagePath + '#triagem-enxoval'),page.keyboard.press('Enter')]);
  const demo = page.locator('#triagem-enxoval:target');
  await demo.getByRole('heading',{name:'Roupa de cama: a resposta depende da acomodação',exact:true}).waitFor({state:'visible'});
  assert.match(await demo.innerText(), /Exemplo fictício.*Preciso levar roupa de cama\?/s);
  const options = demo.getByRole('listitem');
  assert.equal(await options.count(),3);
  assert.match(await options.nth(0).innerText(), /Não incluída.*equipe pode verificar se há uma opção externa/s);
  assert.match(await options.nth(1).innerText(), /Kit inicial incluído.*Ainda precisamos verificar se há troca extra/s);
  assert.match(await options.nth(2).innerText(), /Acomodação não identificada.*referência do imóvel ou a categoria/s);
  assert.match(await demo.innerText(), /não consulta nem contrata fornecedores e não envia mensagens/);
  await noOverflow(page, 'pergunta sobre roupa de cama ' + width);
  const guide = demo.getByRole('link',{name:'Confira como registrar comodidades por categoria',exact:true});
  await followTopicWithKeyboard(page, guide, '/apps/guia-de-uso.html#comodidades-por-categoria', 'exemplo de enxoval → guia por categoria');
  await page.locator('#comodidades-por-categoria:target').getByRole('heading',{name:'A comodidade pertence ao quarto ou à pousada?',exact:true}).waitFor({state:'visible'});
  console.log(width + 'px: roupa de cama fictícia por acomodação → guia');
}

async function linenChangeFromHostChecklist(page, width, activeJs = true, fromHome = false) {
  const root = fromHome ? '/' : '/cases/rede-aplicativos-praia-digital.html#diagnostico-hospedagem';
  const source = '/anfitrioes/central-stays.html' + (fromHome ? '#exercicio-troca-de-enxoval' : '#checklist');
  await page.goto(origin + root);
  let entry;
  if (fromHome) {
    const card = page.locator('article.highlight').filter({has:page.getByRole('heading',{name:'Prepare a chegada dos hóspedes',exact:true})});
    entry = card.getByRole('link',{name:'Diferencie a troca de enxoval prevista, confirmada e realizada',exact:true});
    assert.equal(await page.locator('a[href="' + source + '"]').count(),1);
    assert.match(await entry.locator('xpath=..').innerText(), /realizada em um exercício fictício/);
    for (const href of ['/ferramentas/assistente-virtual.html#buyer-visit','/ferramentas/calculadora-diaria-ideal-airbnb-2026.html#form-calculo']) {
      assert.equal(await page.locator('a[href="' + href + '"]').count(),1);
    }
    const late = card.getByRole('link',{name:'Veja como avaliar o pedido sem confirmar um novo horário',exact:true});
    await late.focus();
    await page.keyboard.press('Tab');
    assert(await entry.evaluate(el=>el===document.activeElement),'the exercise follows the previous same-day case');
    await noOverflow(page,'chamada sobre troca de enxoval na home ' + width);
  } else {
    entry = page.locator('section[aria-labelledby="diagnostico-hospedagem"]').getByRole('link',
      {name:'checklist de preparação do imóvel',exact:true});
  }
  await followTopicWithKeyboard(page, entry, source, fromHome ? 'home → exercício de enxoval' : 'caso de hospedagem → checklist operacional');
  const checklist = page.locator(fromHome ? '#checklist' : '#checklist:target');
  const options = checklist.getByRole('checkbox');
  assert.equal(await options.count(), 8);
  const exercise = checklist.locator('details#exercicio-troca-de-enxoval');
  const summary = exercise.locator('summary');
  assert.equal(await summary.innerText(),'Exercício fictício: troca de enxoval prevista, confirmada e realizada');
  assert.equal(await exercise.getAttribute('open'),null);
  const before = checklist.getByRole('link',{name:'veja três exemplos fictícios de resposta sobre enxoval',exact:true});
  assert.equal(await before.getAttribute('href'),'/ia/ia-atendimento.html#triagem-enxoval');
  if (fromHome) {
    await page.locator('#exercicio-troca-de-enxoval:target').waitFor({state:'visible'});
    const bounds = () => summary.evaluate(el=>{
      const b = el.getBoundingClientRect(), header = document.querySelector('.pd-site-header')?.getBoundingClientRect();
      return {top:b.top, bottom:b.bottom, header:header?.bottom ?? null, height:innerHeight, scrollY};
    });
    const visible = b => b.header !== null && b.top >= b.header - 1 && b.bottom <= b.height;
    let landed = await bounds();
    for (let i=0; i<30 && !visible(landed); i++) {
      await new Promise(resolve=>setTimeout(resolve,50));
      landed = await bounds();
    }
    assert(visible(landed),`${width}px (JS ${activeJs}): directo ao exercício ${JSON.stringify(landed)}`);
  } else {
    await before.focus();
  }
  await page.keyboard.press('Tab');
  assert(await summary.evaluate(el=>el===document.activeElement),'the native summary is reached by the next Tab');
  await page.keyboard.press('Enter');
  const expanded = checklist.locator('details#exercicio-troca-de-enxoval[open]');
  await expanded.waitFor({state:'visible'});
  const rows = expanded.getByRole('listitem');
  assert.equal(await rows.count(),3);
  assert.match(await rows.nth(0).innerText(), /Prevista: terça-feira, dia 10.*pendente/s);
  assert.match(await rows.nth(1).innerText(), /Confirmada: quinta-feira, dia 12.*quarta-feira, dia 11/s);
  assert.match(await rows.nth(2).innerText(), /Realizada: marque a tarefa só depois de verificar.*deixe em aberto/s);
  const next = expanded.getByRole('link',{name:'Pontos a confirmar no Relatório do imóvel (abre em nova aba)',exact:true});
  const destination = '/apps/relatorio-imovel/#pending';
  assert.equal(await next.getAttribute('href'),destination);
  assert.equal(await next.getAttribute('target'),'_blank');
  assert.equal(await next.getAttribute('rel'),'noopener noreferrer');
  assert.match(await expanded.innerText(),/registre manualmente a pergunta.*As datas e marcações não passam para o Relatório; nada é enviado/s);
  assert.equal(await expanded.locator('input, button, form').count(), 0);
  await noOverflow(page,'exercício sobre troca de enxoval '+width);
  await page.keyboard.press('Tab');
  assert(await next.evaluate(el=>el===document.activeElement),'the report is the next Tab stop');
  const [report] = await Promise.all([page.waitForEvent('popup'),page.keyboard.press('Enter')]);
  try {
    await report.waitForURL(origin + destination);
    assert(await report.evaluate(() => window.opener === null && location.search === ''));
    const pending = report.getByRole('textbox',{name:'Pontos a confirmar',exact:true}).and(report.locator('#pending:target'));
    await pending.waitFor({state:'visible'});
    assert.equal(await pending.inputValue(),'');
    if (activeJs) assert(await pending.isEnabled());
    else {
      assert(await pending.isDisabled());
      await report.locator('#pending-manual-note').waitFor({state:'visible'});
    }
    await noOverflow(report,'Relatório → pontos a confirmar '+width);
  } finally { await report.close(); }
  assert.equal(page.url(),origin + source);
  assert.equal(await expanded.count(),1);
  assert.equal(await checklist.getByRole('checkbox',{checked:true}).count(),0,'read-only exercise does not mark tasks');
  console.log(`${width}px: ${fromHome ? 'Home → exercício direto' : 'checklist Central Stays'} → três estados de troca de enxoval → Relatório vazio por teclado (JS ${activeJs})`);
}

async function lateArrivalExampleFromHome(page, width, activeJs = true) {
  await page.goto(origin + '/');
  const path = '/anfitrioes/central-stays.html#exemplo-chegada-fora-da-janela';
  const card = page.locator('article.highlight').filter({has:page.getByRole('heading',{name:'Prepare a chegada dos hóspedes',exact:true})});
  const existing = card.getByRole('link', {name:'Veja um exercício fictício de conferência da disponibilidade', exact:true});
  const link = card.getByRole('link', {name:'Veja por que receber o aviso não confirma a chegada', exact:true});
  assert.equal(await page.locator('a[href="' + path + '"]').count(), 1);
  assert.equal(await link.getAttribute('href'), path);
  assert.equal(await link.getAttribute('target'), null);
  await existing.focus();
  await page.keyboard.press('Tab');
  assert(await link.evaluate(a => a === document.activeElement));
  await Promise.all([page.waitForURL(origin + path, {waitUntil:'domcontentloaded'}), page.keyboard.press('Enter')]);
  const example = page.locator('details#exemplo-chegada-fora-da-janela:target');
  const summary = example.getByText('Exemplo fictício em português e espanhol: chegada após o horário', {exact:true});
  await summary.waitFor({state:'visible'});
  await summary.press('Enter');
  await example.locator('p[lang="pt-BR"]').waitFor({state:'visible'});
  assert.match(await example.locator('p[lang="pt-BR"]').innerText(), /Recebemos sua consulta.*ainda precisa verificar.*a reserva ainda não estão confirmados/is);
  assert.match(await example.innerText(), /não envia mensagens nem transmite dados/);
  assert.equal(await example.locator('form,button,input').count(), 0);
  await noOverflow(page, 'home → exemplo de chegada tardia ' + width + ' (JS ' + activeJs + ')');
}

async function accessQuestionFromHostingTopic(page, width, activeJs = true) {
  const mode = activeJs ? '' : ' sem JS';
  await page.goto(origin + '/');
  const theme = '/temas/airbnb-e-temporada.html';
  await followTopicWithKeyboard(page, page.locator('#central-airbnb-booking'), theme, 'home → Airbnb e temporada' + mode);
  const latePath = '/anfitrioes/central-stays.html#exemplo-chegada-fora-da-janela';
  const lateExample = page.getByRole('link', {name:'veja um exemplo fictício em português e espanhol', exact:true});
  const pendingModel = page.getByRole('link', {name:'modelo de resposta a um pedido de reserva ainda não confirmado', exact:true});
  assert.equal(await pendingModel.getAttribute('href'), '/anfitrioes/central-stays.html#msg-pedido-recebido');
  await pendingModel.focus();
  await page.keyboard.press('Tab');
  assert(await lateExample.evaluate(el => el === document.activeElement), 'the late arrival example follows the original model by keyboard');
  await followTopicWithKeyboard(page, lateExample, latePath, 'temporada → chegada após o horário' + mode);
  const late = page.locator('details#exemplo-chegada-fora-da-janela:target');
  const summary = late.locator('summary');
  await summary.waitFor({state:'visible'});
  assert.equal(await late.getAttribute('open'), null);
  let summaryBounds;
  const geometryDeadline = Date.now() + 3000;
  do {
    summaryBounds = await summary.evaluate(el => {
      const box = el.getBoundingClientRect();
      const header = document.querySelector('.pd-site-header');
      return {top:box.top, bottom:box.bottom, headerBottom:header?.getBoundingClientRect().bottom ?? 0, viewport:innerHeight};
    });
    if (summaryBounds.top >= summaryBounds.headerBottom && summaryBounds.bottom <= summaryBounds.viewport) break;
    await new Promise(resolve => setTimeout(resolve, 50));
  } while (Date.now() < geometryDeadline);
  assert(summaryBounds.top >= summaryBounds.headerBottom && summaryBounds.bottom <= summaryBounds.viewport,
    'the late arrival summary is not covered by the sticky header: ' + JSON.stringify(summaryBounds));
  if (!(await summary.evaluate(el => el === document.activeElement))) await page.keyboard.press('Tab');
  assert(await summary.evaluate(el => el === document.activeElement), 'the incoming fragment leads to the example control by keyboard');
  await page.keyboard.press('Enter');
  assert.equal(await late.getAttribute('open'), '');
  assert.match(await late.locator('p[lang="pt-BR"]').innerText(), /o horário de chegada e a reserva ainda não estão confirmados/i);
  assert.match(await late.locator('p[lang="es"]').innerText(), /la reserva aún no están confirmadas/);
  await noOverflow(page, 'chegada após o horário ' + width + mode);
  await page.goBack();
  await page.waitForURL(origin + theme);
  const demo = '/ia/ia-atendimento.html#triagem-pre-reserva';
  const example = page.getByRole('link', {name:'veja o exemplo fictício de resposta antes da reserva', exact:true});
  await followTopicWithKeyboard(page, example, demo, 'temporada → pergunta de acesso' + mode);
  const triage = page.locator('#triagem-pre-reserva:target');
  await triage.getByRole('heading', {name:'Triagem de uma dúvida antes da reserva', exact:true}).waitFor({state:'visible'});
  const copy = await triage.innerText();
  assert.match(copy, /Exemplo fictício/);
  assert.match(copy, /categoria da acomodação e o ponto de desembarque/);
  assert.match(copy, /não atesta acessibilidade, não consulta disponibilidade, não faz reservas e não envia mensagens/);
  assert.equal(await triage.locator('a[href="/anfitrioes/central-stays.html#msg-pedido-recebido"]').count(), 1);
  const guidePath = '/apps/guia-de-uso.html#acesso-por-categoria';
  const itinerary = triage.getByRole('link', {name:'Use o roteiro de conferência por acomodação', exact:true});
  await followTopicWithKeyboard(page, itinerary, guidePath, 'pergunta de acesso → roteiro' + mode);
  const guide = page.locator('#acesso-por-categoria:target');
  assert.equal(await guide.getAttribute('tabindex'), '-1');
  const heading = guide.getByRole('heading', {name:'O anúncio descreve como chegar a cada acomodação?', exact:true});
  await heading.waitFor({state:'visible'});
  // Poll from the test runner so this geometry check also works without page JavaScript.
  let bounds;
  const deadline = Date.now() + 3000;
  do {
    bounds = await heading.evaluate(el => {
      const box = el.getBoundingClientRect();
      const header = document.querySelector('.pd-site-header');
      return {top:box.top, bottom:box.bottom, headerBottom:header?.getBoundingClientRect().bottom ?? 0, viewport:innerHeight};
    });
    if (bounds.top >= bounds.headerBottom && bounds.bottom <= bounds.viewport) break;
    await new Promise(resolve => setTimeout(resolve, 50));
  } while (Date.now() < deadline);
  assert(bounds.top >= bounds.headerBottom && bounds.bottom <= bounds.viewport,
    `título da âncora fora da área visível em ${width}px${mode}: ${JSON.stringify(bounds)}`);
  await noOverflow(page, 'roteiro de acesso ' + width + mode);
  const revisor = guide.getByRole('link', {name:'conferência por acomodação do Revisor', exact:true});
  await followTopicWithKeyboard(page, revisor, '/apps/revisor-anuncios/#conferencia-hospedagem', 'roteiro → Revisor' + mode);
  const comparison = page.locator('#conferencia-hospedagem:target');
  await comparison.getByRole('checkbox',{name:/O percurso até a acomodação/}).waitFor({state:'visible'});
  await page.goBack();
  await page.waitForURL(origin + guidePath);
  const report = guide.getByRole('link', {name:'Relatório do imóvel', exact:true});
  await followTopicWithKeyboard(page, report, '/apps/relatorio-imovel/#evidencias-da-visita', 'roteiro → Relatório' + mode);
  const pending = page.locator('#evidencias-da-visita:target').getByLabel('Pontos a confirmar',{exact:true});
  await pending.waitFor({state:'visible'});
  assert.equal(await pending.inputValue(),'');
  console.log(`${width}px: pergunta de acesso antes da reserva → roteiro → Revisor e Relatório${mode}`);
}

async function separateServicesAnchorFromRevisor(page, width, activeJs = true) {
  await page.goto(origin + '/apps/revisor-anuncios/');
  const mode = activeJs ? '' : ' sem JS';
  const link = page.locator('#conferencia-hospedagem').getByRole('link', {name:'consulte a ficha de serviços',exact:true});
  await followTopicWithKeyboard(page, link, '/apps/guia-de-uso.html#reservas-separadas', 'Revisor → ficha de serviços' + mode);
  const target = page.locator('aside#reservas-separadas:target');
  await target.getByRole('heading', {name:'Quem confirma cada parte da viagem?',exact:true}).waitFor({state:'visible'});
  assert.equal(await target.getAttribute('tabindex'), '-1');
  // Poll from the test runner because this must also pass without page JavaScript.
  const deadline = Date.now() + 3000;
  let landing;
  do {
    landing = await target.evaluate(el => {
      const title = el.querySelector('h3').getBoundingClientRect();
      const header = document.querySelector('.pd-site-header').getBoundingClientRect();
      return { focused: document.activeElement === el, top: title.top, bottom: title.bottom,
        bannerBottom: header.bottom, viewport: innerHeight };
    });
    if (landing.focused && landing.top >= landing.bannerBottom && landing.bottom <= landing.viewport) break;
    await new Promise(resolve => setTimeout(resolve, 50));
  } while (Date.now() < deadline);
  assert(landing.focused && landing.top >= landing.bannerBottom && landing.bottom <= landing.viewport,
    `ficha de serviços encoberta ou sem foco em ${width}px${mode}: ${JSON.stringify(landing)}`);
  const sheet = target.getByRole('link', {name:'ficha de acomodação em texto',exact:true});
  assert.equal(await sheet.getAttribute('href'), '/downloads/ficha-acomodacao.txt');
  await page.keyboard.press('Tab');
  assert(await sheet.evaluate(el => document.activeElement === el), 'first Tab targets the TXT link, without downloading');
  await noOverflow(page, 'ficha de serviços ' + width + mode);
}

async function checkInLanguagesFromHostingTopic(page, width, activeJs) {
  await page.goto(origin + '/', {waitUntil:'domcontentloaded'});
  await followTopicWithKeyboard(page, page.locator('#central-airbnb-booking'), '/temas/airbnb-e-temporada.html', 'home → Airbnb e temporada');
  const guidePath = '/apps/guia-de-uso.html#conferencia-reservas';
  const shortcut = page.getByRole('link', {name:'Compare uma categoria de acomodação nos dois canais', exact:true});
  await followTopicWithKeyboard(page, shortcut, guidePath, 'tema → conferência por categoria');
  const article = page.locator('#conferencia-reservas:target');
  await article.getByRole('heading', {name:'Confira uma categoria no site e no canal de reservas', exact:true}).waitFor({state:'visible'});
  const example = article.locator('p').filter({hasText:'Exemplo fictício: a forma de entrada difere entre idiomas.'});
  await example.waitFor({state:'visible'});
  assert.match(await example.innerText(), /português.*chave na recepção.*inglês.*entrada autônoma.*não traduz nem detecta.*cada fonte e a data.*transcreva manualmente.*Não inclua senhas nem códigos de acesso/);
  await noOverflow(page, 'conferência de instruções entre idiomas ' + width);
  const revisor = article.getByRole('link', {name:'lista de conferência por acomodação do Revisor', exact:true});
  await followTopicWithKeyboard(page, revisor, '/apps/revisor-anuncios/#conferencia-hospedagem', 'guia → conferência manual no Revisor');
  await page.locator('#conferencia-hospedagem:target').getByLabel('Pendências e próximo passo', {exact:true}).waitFor({state:'visible'});
  await page.goBack({waitUntil:'domcontentloaded'});
  await page.waitForURL(origin + guidePath);
  const report = article.getByRole('link', {name:'Pontos a confirmar', exact:true});
  await followTopicWithKeyboard(page, report, '/apps/relatorio-imovel/#pending', 'guia → pontos a confirmar no Relatório');
  const pending = page.getByLabel('Pontos a confirmar', {exact:true});
  await pending.and(page.locator('#pending:target')).waitFor({state:'visible'});
  assert.equal(await pending.inputValue(), '', 'no information carries over');
  console.log(`PASS: ${width}px — exemplo fictício entre idiomas → Revisor e Relatório por teclado (JS ${activeJs ? 'on' : 'off'})`);
}

async function parkingAndCheckinFromHostingTopic(page, width) {
  await page.goto(origin + '/');
  const theme = '/temas/airbnb-e-temporada.html';
  const guidePath = '/apps/guia-de-uso.html#confirmar-vaga';
  await followTopicWithKeyboard(page, page.locator('#central-airbnb-booking'), theme, 'Home → Airbnb e temporada, chegada');
  const subject = page.locator('p').filter({has:page.getByRole('link', {name:'Veja um exemplo com estacionamento parceiro',exact:true})});
  const shortcut = subject.getByRole('link', {name:'compare as orientações de check-in e estacionamento',exact:true});
  await followTopicWithKeyboard(page, shortcut, guidePath, 'Airbnb e temporada → divergência de chegada');
  const guide = page.locator('#confirmar-vaga:target');
  await guide.getByRole('heading', {name:'A vaga de estacionamento está confirmada para a estadia?',exact:true}).waitFor({state:'visible'});
  assert.equal(await guide.getAttribute('tabindex'), '-1');
  const copy = await guide.innerText();
  assert.match(copy, /Exemplo fictício:.*14h e vaga garantida.*16h e vaga por ordem de chegada/s);
  assert.match(copy, /duas fontes e as datas de consulta.*peça à recepção que confirme o horário e a regra da vaga.*Enquanto a vaga estiver pendente, não a prometa/s);
  await noOverflow(page, 'conferência de chegada ' + width);
  const example = guide.locator('p').filter({hasText:'Exemplo fictício:'});
  const review = example.getByRole('link', {name:'Revisor de anúncios',exact:true});
  await followTopicWithKeyboard(page, review, '/apps/revisor-anuncios/#conferencia-hospedagem', 'divergência de chegada → Revisor');
  await page.locator('#conferencia-hospedagem:target').getByLabel('Pendências e próximo passo', {exact:true}).waitFor({state:'visible'});
  await page.goto(origin + guidePath);
  const model = guide.getByRole('link', {name:'modelo de instruções de chegada na Central Stays',exact:true});
  await followTopicWithKeyboard(page, model, '/anfitrioes/central-stays.html#msg-checkin', 'divergência de chegada → modelo de chegada');
  assert.match(await page.locator('#msg-checkin:target').innerText(), /o check-in é das \[início\] às \[fim\]/);
  assert.equal(await page.locator('button[data-copy="msg-checkin"]').count(), 1);
  await page.goto(origin + guidePath);
  const visitor = guide.locator('p').filter({has:page.getByText('Recebeu o anúncio e ainda não reservou?',{exact:true})});
  assert.match(await visitor.innerText(), /não confirma uma vaga.*acomodação e as datas.*vaga reservada.*ordem de chegada.*outro endereço.*canal oficial da reserva, sem placa ou documentos.*não consulta vagas nem envia mensagens/s);
  const ask = visitor.getByRole('link',{name:'registre a dúvida em Pontos a confirmar no Relatório do imóvel', exact:true});
  await model.focus();
  await page.keyboard.press('Tab');
  assert(await ask.evaluate(el=>el===document.activeElement), 'the guest note follows the existing host model by keyboard');
  await noOverflow(page, 'pergunta do hóspede antes de reservar ' + width);
  const reportPath = '/apps/relatorio-imovel/#evidencias-da-visita';
  await followTopicWithKeyboard(page, ask, reportPath, 'hóspede → campos de evidências e dúvidas ' + width);
  const evidence = page.locator('#evidencias-da-visita:target:focus');
  await evidence.getByText('Evidências e encaminhamento',{exact:true}).waitFor({state:'visible'});
  assert.equal(await evidence.getByRole('textbox',{name:'Pontos a confirmar',exact:true}).inputValue(),'');
  await noOverflow(page, 'registro manual da dúvida de estacionamento ' + width);
  console.log(width + 'px: divergência entre canais → conferência manual e modelo de chegada');
}

async function oneTimeDepositFromBuyingGuide(page, width, activeJs = true, direct = false) {
  const guide = '/apps/guia-de-uso.html#' + (direct ? 'aporte-pontual-confirmado' : 'comprar');
  await page.goto(origin + '/');
  let entry;
  if (direct) {
    const more = page.locator('details.home-app-more');
    const buy = more.getByRole('list',{name:'Orçamento e escolha do imóvel',exact:true});
    entry = buy.getByRole('link',{name:'Veja quando atualizar o saldo da entrada',exact:true});
    assert.equal(await page.locator('a[href="' + guide + '"]').count(),1);
    assert(await entry.isHidden());
    await more.locator('summary').press('Enter');
    await entry.waitFor({state:'visible'});
    assert.match(await entry.locator('xpath=..').innerText(), /Recebeu um aporte extra\?.*em um exercício fictício/);
    const previousCosts = buy.getByRole('link',{name:'Some os custos de compra informados',exact:true});
    await entry.focus();
    await page.keyboard.press('Tab');
    assert(await previousCosts.evaluate(el=>el===document.activeElement),'the old costs link follows the new exercise');
    await noOverflow(page,'novo atalho de entrada na home ' + width);
  } else {
    entry = page.getByRole('navigation',{name:'Roteiros dos aplicativos por objetivo'}).getByRole('link',
      {name:'Planejar a compra',exact:true});
  }
  await followTopicWithKeyboard(page,entry,guide,direct ? 'home → exercício de aporte extra' : 'home → roteiro de compra');
  const block = page.locator(direct ? '#aporte-pontual-confirmado:target' : '#comprar:target #aporte-pontual-confirmado');
  const title = block.getByRole('heading',{name:'Aporte extra entrou: qual saldo usar?',exact:true});
  await title.waitFor({state:'visible'});
  if (direct) {
    const position = () => title.evaluate(el=>{
      const b = el.getBoundingClientRect(), header = document.querySelector('.pd-site-header')?.getBoundingClientRect();
      return {top:b.top,bottom:b.bottom,header:header?.bottom ?? null,viewport:innerHeight,
        focus:el.parentElement===document.activeElement};
    });
    const visible = b => b.focus && b.header!==null && b.top>=b.header-1 && b.bottom<=b.viewport;
    let landed = await position();
    for (let i=0; i<30 && !visible(landed); i++) {
      await new Promise(resolve=>setTimeout(resolve,50));
      landed = await position();
    }
    assert(visible(landed), `${width}px: título/foco direto do aporte extra (JS ${activeJs}): ${JSON.stringify(landed)}`);
  }
  const copy = await block.innerText();
  assert.match(copy,/Exercício fictício: no dia 10.*ainda não tinha entrado.*No dia 12, o extrato confirmou.*separado para a entrada/s);
  assert.match(copy,/fonte e a data do saldo.*atualizando apenas “Saldo já reservado para a entrada”.*Mantenha meta, aporte mensal e rendimento.*cada um começa na data do saldo usado/s);
  assert.match(copy,/despesas pontuais separadamente.*desconhecidas como pendências, não como zero.*Não some esses custos ao saldo reservado.*não transferem dados/s);
  assert.doesNotMatch(copy,/R\$|%/);
  await noOverflow(page,'aporte extra no roteiro ' + width);
  const planner = '/apps/planejador-entrada/#pd-app-title', costs = '/apps/custo-de-compra/#valor';
  const plannerLink = block.getByRole('link',{name:'Planejador de Entrada',exact:true});
  const costsLink = block.getByRole('link',{name:'Custos de Compra',exact:true});
  assert.equal(await block.getByRole('link').count(),2);
  if (direct) {
    await page.keyboard.press('Tab');
    assert(await plannerLink.evaluate(el=>el===document.activeElement),'the first Tab from the direct exercise reaches the planner');
  } else await plannerLink.focus();
  await page.keyboard.press('Tab');
  assert(await costsLink.evaluate(el=>el===document.activeElement),'the separate costs link follows the planner by keyboard');
  await followTopicWithKeyboard(page,plannerLink,planner,'roteiro → Planejador de Entrada');
  await page.locator('#pd-app-title:target').waitFor({state:'visible'});
  for (const id of ['valor','pct','guardado','mensal','rend']) {
    const input = page.locator('#'+id);
    assert.equal(await input.inputValue(),await input.getAttribute('value'),'no data transferred to '+id);
  }
  assert(await page.locator('#res').isHidden());
  await page.goBack();
  await page.waitForURL(origin + guide);
  await followTopicWithKeyboard(page,costsLink,costs,'roteiro → Custos de Compra separado');
  const value = page.locator('#valor:target');
  await value.waitFor({state:'visible'});
  assert.equal(await value.inputValue(),'');
  assert(await page.locator('#res').isHidden());
  await noOverflow(page,'custos separados sem dados recebidos ' + width);
  console.log(`${width}px: ${direct ? 'Home → exercício direto' : 'Guia → aporte extra confirmado'} → Planejador e Custos separados por teclado (JS ${activeJs})`);
}

async function buyingGuideKeepsLocalScenarios(page, width, activeJs = true) {
  const guidePath = '/apps/guia-de-uso.html#comprar';
  const routes = [
    { slug:'planejador-entrada', entry:'Planejador de entrada', button:'Planejar minha entrada', output:'#res',
      example:{ valor:'313713.57', mensal:'3571.23' }, guideLinks:1 },
    { slug:'calculadora-financiamento', entry:'Financiamento SAC e Price', button:'Comparar SAC e Price', output:'#resultado',
      example:{ valor:'314713.57', entrada:'43651.23' }, guideLinks:1 },
    { slug:'calculadora-consorcio', entry:'Consórcio', button:'Simular consórcio', output:'#result',
      example:{ credito:'315713.57', lance:'7.41' }, guideLinks:2 },
  ];
  for (const {slug,entry,button,output,example,guideLinks} of routes) {
    await page.goto(origin + guidePath);
    const purchase = page.locator('#comprar:target');
    const source = '/apps/' + slug + '/';
    await followTopicWithKeyboard(page,purchase.getByRole('link',{name:entry,exact:true}),source,
      'Guia de compra → '+slug);
    for (const [id,value] of Object.entries(example)) await page.locator('#'+id).fill(value);
    const result = page.locator(output);
    let snapshot;
    if (activeJs) {
      await page.getByRole('button',{name:button,exact:true}).press('Enter');
      await result.waitFor({state:'visible'});
      snapshot = await result.innerText();
      assert.match(snapshot,/R\$/);
    } else assert(await result.isHidden());

    const links = page.locator('a[href="' + guidePath + '"]');
    assert.equal(await links.count(),guideLinks);
    const title = links.filter({hasText:'Abrir roteiro: Planejar uma compra (abre em nova aba)'});
    assert.equal(await title.count(),1);
    for (const link of await links.all()) {
      assert.match(await link.innerText(), /\(abre em nova aba\)$/);
      assert.equal(await link.getAttribute('target'),'_blank');
      assert.equal(await link.getAttribute('rel'),'noopener noreferrer');
      await link.focus();
      assert(await link.evaluate(el=>el===document.activeElement));
      const [guidePage] = await Promise.all([page.waitForEvent('popup'),page.keyboard.press('Enter')]);
      try {
        await guidePage.waitForURL(origin + guidePath);
        const originalGuide = guidePage.locator('#comprar:target');
        await originalGuide.getByRole('heading',{name:'Planejar antes de escolher',exact:true}).waitFor({state:'visible'});
        assert(await guidePage.evaluate(()=>window.opener===null && location.search === '' && location.hash === '#comprar'));
        const text = await originalGuide.innerText();
        for (const value of Object.values(example)) {
          assert(!text.includes(value) && !text.includes(value.replace('.',',')), 'scenario values do not reach the guide');
        }
        await noOverflow(guidePage, 'guia de compra novamente '+width);
      } finally { await guidePage.close(); }
      await page.bringToFront();
      assert.equal(page.url(),origin + source);
      assert(await link.evaluate(el=>el===document.activeElement),'closing the guide restores the originating link');
      for (const [id,value] of Object.entries(example)) assert.equal(await page.locator('#'+id).inputValue(),value);
      if (activeJs) {
        assert(await result.isVisible());
        assert.equal(await result.innerText(),snapshot);
      } else assert(await result.isHidden());
    }
    console.log(`${width}px: Guia → ${slug} → Guia (${guideLinks} link(s)); cenário e foco preservados (JS ${activeJs})`);
  }
}

async function incomeCalculatorFromHome(page, width, activeJs = true) {
  await page.goto(origin + '/');
  const more = page.locator('details.home-app-more');
  const shortcut = more.getByRole('link', {name:'abra Renda para Financiar',exact:true});
  assert.equal(await more.getAttribute('open'), null);
  assert(await shortcut.isHidden(), 'the income shortcut stays inside the disclosure');
  await more.locator('summary').press('Enter');
  await shortcut.waitFor({state:'visible'});
  const costDestination = '/apps/custo-de-compra/#valor';
  const planning = more.getByRole('link', {name:'Some os custos de compra informados',exact:true});
  assert.equal(await planning.getAttribute('href'), costDestination);
  const exercise = more.getByRole('link', {name:'veja o exercício para estimar a renda em outra aba sem perder o orçamento',exact:true});
  assert.equal(await exercise.getAttribute('href'), '/cases/rede-aplicativos-praia-digital.html#custos-renda-sem-perder-orcamento');
  await planning.focus();
  await page.keyboard.press('Tab');
  assert(await exercise.evaluate(el => el === document.activeElement), 'the first Tab reaches the budget exercise');
  await page.keyboard.press('Tab');
  assert(await shortcut.evaluate(el => el === document.activeElement), 'the second Tab reaches the income shortcut');
  const destination = '/apps/renda-para-financiar/#pd-app-title';
  assert.equal(await shortcut.getAttribute('href'), destination);
  assert.match(await shortcut.locator('xpath=..').innerText(), /Para estimar a renda indicativa com a primeira parcela e o percentual escolhido,/);
  assert.equal(await page.locator('a[href="' + destination + '"]').count(), 1);
  await noOverflow(page, 'home income calculator shortcut ' + width);
  await Promise.all([page.waitForURL(origin + destination), page.keyboard.press('Enter')]);
  const heading = page.locator('h1#pd-app-title:target');
  await heading.waitFor({state:'visible'});
  assert.match(await heading.innerText(), /Renda para Financiar/);
  const measureIncomeLanding = () => heading.evaluate(el => {
    const box = el.getBoundingClientRect();
    const header = document.querySelector('.pd-site-header');
    return {top:box.top,bottom:box.bottom,viewport:innerHeight,focused:document.activeElement===el,
      header:header?.getBoundingClientRect().bottom ?? null};
  });
  const headingClear = g => g.focused && g.header !== null && g.top >= g.header - 1 && g.bottom <= g.viewport;
  let landing = await measureIncomeLanding();
  for (let attempt = 0; attempt < 30 && !headingClear(landing); attempt++) {
    await new Promise(resolve => setTimeout(resolve,50));
    landing = await measureIncomeLanding();
  }
  assert(headingClear(landing), `${width}px income heading below sticky menu (JS ${activeJs}): ${JSON.stringify(landing)}`);
  const related = page.getByRole('link', {name:'Ver aplicativos relacionados',exact:true});
  await page.keyboard.press('Tab');
  assert(await related.evaluate(el => el === document.activeElement), 'first Tab after the title reaches related apps');
  const calculateIncome = page.getByRole('button', {name:'Calcular renda indicativa',exact:true});
  await calculateIncome.waitFor({state:'visible'});
  if (!activeJs) assert.match(await page.locator('noscript p').innerText(), /Ative JavaScript para calcular/);
  await noOverflow(page, 'income calculator entry ' + width);
  console.log(`${width}px: Home → Renda para Financiar por teclado (JS ${activeJs})`);

  const sample = {valor:'333211.57',entrada:'28.43',pct:'27.51'};
  for (const [id,value] of Object.entries(sample)) await page.locator('#'+id).fill(value);
  const incomeResult = page.locator('#res');
  let incomeSnapshot;
  if (activeJs) {
    await calculateIncome.press('Enter');
    await incomeResult.waitFor({state:'visible'});
    assert.match(await incomeResult.locator('#rsac').innerText(), /R\$/);
    const resultTitle = incomeResult.getByRole('heading', {name:'Resultado da renda indicativa',exact:true});
    const visibleResult = await resultTitle.evaluate(el => {
      const box=el.getBoundingClientRect();
      return {focused:document.activeElement===el,visibleFocus:el.matches(':focus-visible'),
        top:box.top,bottom:box.bottom,viewport:innerHeight,
        header:document.querySelector('.pd-site-header')?.getBoundingClientRect().bottom ?? null};
    });
    assert(visibleResult.focused && visibleResult.visibleFocus && visibleResult.header !== null &&
      visibleResult.top >= visibleResult.header && visibleResult.bottom <= visibleResult.viewport,
      `${width}px visible focus on the income result: ${JSON.stringify(visibleResult)}`);
    await page.keyboard.press('Shift+Tab');
    assert(await calculateIncome.evaluate(el=>el===document.activeElement),'Shift+Tab returns to calculation');
    await page.locator('#pct').fill('0');
    await page.locator('#pct').press('Enter');
    assert(await incomeResult.isHidden());
    assert(await page.locator('#pct').evaluate(el=>el===document.activeElement && el.getAttribute('aria-invalid')==='true'));
    await page.locator('#pct').fill(sample.pct);
    await page.locator('#pct').press('Enter');
    assert(await resultTitle.evaluate(el=>el===document.activeElement),'Enter in an input focuses the result as well');
    incomeSnapshot = await incomeResult.innerText();
  } else assert(await incomeResult.isHidden());
  const guidePath = '/apps/guia-de-uso.html#comprar';
  const routeToGuide = page.getByRole('link', {name:'Abrir roteiro: Planejar uma compra (abre em nova aba)',exact:true});
  assert.equal(await page.locator('a[href="' + guidePath + '"]').count(), 1);
  assert.equal(await routeToGuide.getAttribute('href'), guidePath);
  assert.equal(await routeToGuide.getAttribute('target'), '_blank');
  assert.equal(await routeToGuide.getAttribute('rel'), 'noopener noreferrer');
  await routeToGuide.focus();
  assert(await routeToGuide.evaluate(el=>el===document.activeElement));
  const [guidePage] = await Promise.all([page.waitForEvent('popup'), page.keyboard.press('Enter')]);
  try {
    await guidePage.waitForURL(origin + guidePath);
    const buyGuide = guidePage.locator('#comprar:target');
    await buyGuide.getByRole('heading',{name:'Planejar antes de escolher',exact:true}).waitFor({state:'visible'});
    assert(await guidePage.evaluate(() => window.opener === null && location.search === '' && location.hash === '#comprar'));
    assert.doesNotMatch(await buyGuide.innerText(), /333[.]?211[.,]57|28[.,]43|27[.,]51/, 'financial scenario values did not enter the guide');
    await noOverflow(guidePage, 'guia de compra na aba separada '+width);
  } finally { await guidePage.close(); }
  await page.bringToFront();
  assert.equal(page.url(), origin + destination);
  assert(await routeToGuide.evaluate(el=>el===document.activeElement),'closing the guide restores the originating link');
  for (const [id,value] of Object.entries(sample)) assert.equal(await page.locator('#'+id).inputValue(),value);
  if (activeJs) {
    assert(await incomeResult.isVisible());
    assert.equal(await incomeResult.innerText(),incomeSnapshot);
  } else assert(await incomeResult.isHidden());
  console.log(`${width}px: Renda → Guia em aba separada; valores e foco preservados (JS ${activeJs})`);
  await page.goto(origin + '/');
  assert.equal(await page.getByRole('link', {name:'Planejar a compra',exact:true}).getAttribute('href'), '/apps/guia-de-uso.html#comprar');
  assert.equal(await page.getByRole('link', {name:'Veja os aplicativos por objetivo no catálogo',exact:true}).getAttribute('href'), '/apps/#objetivos-apps');
  assert(await planning.isHidden());
  await more.locator('summary').press('Enter');
  await planning.waitFor({state:'visible'});
  assert.match(await planning.locator('xpath=..').innerText(), /Separe a entrada e os custos pontuais do que você vai pagar todo mês\..*ITBI e cartório.*sem incluir a entrada/s);
  await followTopicWithKeyboard(page, planning, costDestination, 'Home → campo inicial do Orçamento de Compra');
  const reference = page.locator('#valor:target');
  assert.equal(await page.locator('#valor').count(), 1);
  await reference.waitFor({state:'visible'});
  assert.equal(await page.getByLabel('Preço de referência do imóvel (R$), apenas para calcular a proporção', {exact:true}).getAttribute('id'), 'valor');
  assert.equal(await reference.inputValue(), '');
  assert.match(await page.locator('main').innerText(), /Não calcula tributos, aplica tabelas de cartório/);
  if (!activeJs) assert.match(await page.locator('#calculo-indisponivel').innerText(), /Ative JavaScript para calcular/);
  await noOverflow(page, `Orçamento de Compra pela home ${width}px (JS ${activeJs})`);

  await page.goto(origin + '/');
  const comparisonDestination = '/apps/calculadora-financiamento/#calculator';
  const comparison = more.getByRole('link', {name:'Compare as parcelas em SAC e Price',exact:true});
  assert(await comparison.isHidden(), 'the comparison shortcut stays inside the disclosure');
  await more.locator('summary').press('Enter');
  await comparison.waitFor({state:'visible'});
  assert.equal(await page.locator('a[href="' + comparisonDestination + '"]').count(), 1);
  assert.match(await comparison.locator('xpath=..').innerText(), /Já tem valor do imóvel, entrada, juros e prazo/);
  assert.match(await comparison.locator('xpath=..').innerText(), /O simulador também dá acesso à Calculadora de Consórcio em outra aba, sem transferir valores/);
  await shortcut.focus();
  await page.keyboard.press('Tab');
  assert(await comparison.evaluate(el => el === document.activeElement), 'the next Tab after income reaches SAC and Price');
  assert.equal(await comparison.getAttribute('href'), comparisonDestination);
  await Promise.all([page.waitForURL(origin + comparisonDestination), page.keyboard.press('Enter')]);
  const comparisonForm = page.locator('#calculator:target');
  await comparisonForm.waitFor({state:'visible'});
  for (const label of ['Valor do imóvel (R$)', 'Entrada (R$)', 'Juros do financiamento (% a.a.)', 'Prazo (meses)']) {
    await comparisonForm.getByLabel(label, {exact:true}).waitFor({state:'visible'});
  }
  if (!activeJs) assert.match(await page.locator('main noscript').innerText(), /JavaScript/);
  await noOverflow(page, `Home → SAC e Price ${width}px (JS ${activeJs})`);
  const acquisition = page.getByRole('link', {name:'Organizar os custos de aquisição (abre em nova aba)',exact:true});
  const financingResult = page.locator('#resultado');
  const propertyAmount = comparisonForm.getByLabel('Valor do imóvel (R$)', {exact:true});
  let financingSnapshot;
  if (activeJs) {
    await propertyAmount.fill('470000');
    const compare = comparisonForm.getByRole('button', {name:'Comparar SAC e Price',exact:true});
    await page.waitForFunction(() => !document.querySelector('#calculator button[type="submit"]')?.disabled);
    await compare.press('Enter');
    await financingResult.waitFor({state:'visible'});
    assert.match(await financingResult.innerText(), /Primeira parcela com encargos/);
    financingSnapshot = await financingResult.innerText();
  }
  assert.equal(await acquisition.getAttribute('href'), '/apps/custo-de-compra/');
  assert.equal(await acquisition.getAttribute('target'), '_blank');
  assert.equal(await acquisition.getAttribute('rel'), 'noopener noreferrer');
  assert.match(await acquisition.locator('xpath=..').innerText(), /nenhum valor é transferido/);
  await acquisition.focus();
  assert(await acquisition.evaluate(el=>el===document.activeElement));
  const [costTab] = await Promise.all([page.waitForEvent('popup'), page.keyboard.press('Enter')]);
  try {
    await costTab.waitForURL(origin + '/apps/custo-de-compra/');
    const costReference = costTab.getByLabel('Preço de referência do imóvel (R$), apenas para calcular a proporção', {exact:true});
    await costReference.waitFor({state:'visible'});
    assert.equal(await costReference.inputValue(), '');
    assert(await costTab.evaluate(() => window.opener === null && document.referrer === '' && location.search === ''));
    await noOverflow(costTab, `Custos de Compra em outra aba ${width}px (JS ${activeJs})`);
  } finally { await costTab.close(); }
  await page.bringToFront();
  assert.equal(page.url(), origin + comparisonDestination);
  assert(await acquisition.evaluate(el=>el===document.activeElement), 'closing Costs keeps the source link focused');
  if (activeJs) {
    assert.equal(await propertyAmount.inputValue(), '470000');
    assert.equal(await financingResult.innerText(), financingSnapshot);
  }
  console.log(`${width}px: home → SAC/Price → Custos sem transferir valores (JS ${activeJs})`);
  await page.goto(origin + '/');
  const examplePath = '/apps/guia-de-uso.html#mesmo-cenario-financiamento';
  const sameTerms = more.getByRole('link',{name:'Compare os dois simuladores com as mesmas premissas em um exercício fictício',exact:true});
  assert(await sameTerms.isHidden(), 'the exercise stays in the existing disclosure');
  await more.locator('summary').press('Enter');
  await sameTerms.waitFor({state:'visible'});
  assert.equal(await page.locator('a[href="' + examplePath + '"]').count(), 1);
  await comparison.focus();
  await page.keyboard.press('Tab');
  assert(await sameTerms.evaluate(el => el === document.activeElement), 'the exercise follows the existing SAC and Price link');
  await noOverflow(page, 'home financing exercise ' + width);
  await followTopicWithKeyboard(page, sameTerms, examplePath, 'home → exercício das mesmas parcelas ' + width);
  const target = page.locator('#mesmo-cenario-financiamento:target:focus');
  await target.getByRole('heading',{name:'Da renda indicativa à comparação de parcelas',exact:true}).waitFor({state:'visible'});
  assert.match(await target.innerText(), /cenário fictício.*digite manualmente as mesmas premissas.*As ferramentas não transferem valores.*Nenhuma das simulações é oferta ou aprovação de crédito/s);
  assert.deepEqual(await target.getByRole('link').evaluateAll(links => links.map(a=>a.getAttribute('href'))), [
    '/apps/renda-para-financiar/#pd-app-title', comparisonDestination,
  ]);
  const getPlacement = () => target.evaluate(el => {
    const title = el.querySelector('h3').getBoundingClientRect();
    const header = document.querySelector('.pd-site-header')?.getBoundingClientRect().bottom ?? 0;
    return {titleTop:title.top, titleBottom:title.bottom, header, viewport:innerHeight};
  });
  const visibleTitle = g => g.titleTop >= g.header - 1 && g.titleBottom <= g.viewport;
  let placement = await getPlacement();
  const until = Date.now() + 3000;
  while (!visibleTitle(placement) && Date.now() < until) {
    await new Promise(resolve => setTimeout(resolve, 50));
    placement = await getPlacement();
  }
  assert(visibleTitle(placement), 'financing exercise heading must not be obscured: ' + JSON.stringify(placement));
  await noOverflow(page, 'same financing assumptions ' + width);

  await page.goto(origin + '/');
  const proposalsPath = '/blog/financiamento-imobiliario-litoral-guia-2026.html#comparar-propostas-de-credito';
  const proposals = more.getByRole('link', {name:'Confira CET e indexador antes de escolher',exact:true});
  assert(await proposals.isHidden(), 'credit comparison stays in the existing disclosure');
  await more.locator('summary').press('Enter');
  await sameTerms.focus();
  await page.keyboard.press('Tab');
  assert(await proposals.evaluate(el => el === document.activeElement), 'Tab after the fictional simulation reaches the real-proposal guide');
  await followTopicWithKeyboard(page, proposals, proposalsPath, 'home → comparar propostas reais ' + width);
  const proposalHeading = page.locator('h3#comparar-propostas-de-credito:target');
  assert.equal(await proposalHeading.innerText(), 'O que colocar lado a lado em duas propostas');
  assert.match(await proposalHeading.locator('xpath=following-sibling::ul[1]').innerText(), /CET e juros\..*Indexador\..*SAC ou Price/s);
  await noOverflow(page, 'credit comparison guide ' + width);
}

async function checklistExportFromHome(page, width, activeJs = true) {
  await page.goto(origin + '/');
  const more = page.locator('details.home-app-more');
  const shortcut = more.getByRole('link', {name:'Salve o checklist do seu roteiro em texto ou PDF',exact:true});
  assert.equal(await more.getAttribute('open'), null);
  assert(await shortcut.isHidden(), 'the link stays inside the closed disclosure');
  await more.locator('summary').press('Enter');
  await shortcut.waitFor({state:'visible'});
  await noOverflow(page, 'home checklist export shortcut ' + width);
  const destination = '/apps/guia-de-uso.html#salvar-conferencias';
  assert.equal(await page.locator('a[href="' + destination + '"]').count(), 1);
  await followTopicWithKeyboard(page, shortcut, destination, 'home → checklist export');
  const target = page.locator('#salvar-conferencias:target');
  await target.waitFor({state:'visible'});
  assert.equal(await target.getAttribute('tabindex'), '-1');
  if (activeJs) {
    await target.getByRole('button', {name:'Baixar checklist em texto',exact:true}).waitFor({state:'visible'});
    await target.getByRole('button', {name:'Imprimir ou salvar em PDF',exact:true}).waitFor({state:'visible'});
  } else {
    assert(await target.locator('#guide-actions').isHidden());
    assert.match(await target.innerText(), /a impressão do navegador inclui os quatro roteiros/);
  }
  console.log(`${width}px: Home → opções do checklist por teclado (JS ${activeJs})`);
}

async function roiKeyboardWithoutReload(page, width, activeJs) {
  await page.goto(origin + '/apps/simulador-roi-temporada/#roi-form-title');
  const initialUrl = page.url();
  const submit = page.getByRole('button', {name:'Calcular rentabilidade',exact:true});
  const nights = page.getByLabel('Noites disponíveis por ano', {exact:true});
  await nights.fill('180');
  if (!activeJs) {
    assert(await submit.isDisabled());
    assert.match(await page.locator('section[aria-labelledby="roi-form-title"] noscript').innerText(), /Ative o JavaScript para calcular/);
    const navigationRequested = page.waitForEvent('request', {
      predicate: request => request.isNavigationRequest() && request.resourceType()==='document',
      timeout: 500,
    }).then(() => true).catch(error => {
      if (error.name !== 'TimeoutError') throw error;
      return false;
    });
    await nights.press('Enter');
    assert.equal(await navigationRequested, false, 'Enter without JS must not request a new document');
    assert.equal(await nights.inputValue(), '180');
    assert(await page.locator('#result').isHidden());
  } else {
    assert(await submit.isEnabled());
    await nights.press('Enter');
    const heading = page.locator('#roi-result-title');
    await heading.waitFor({state:'visible'});
    assert(await heading.evaluate(el=>el===document.activeElement));
    assert.equal(await nights.inputValue(), '180');
  }
  assert.equal(page.url(), initialUrl);
  await noOverflow(page, `ROI sem recarregar ${width}px (JS ${activeJs})`);
  const guidePath = '/apps/guia-de-uso.html#meses-de-temporada';
  const next = page.locator('section[aria-labelledby="roi-next-title"]');
  assert.equal(await next.getByRole('link', {name:'Compare um mês de temporada com aluguel anual (abre em nova aba)',exact:true}).getAttribute('href'),
    '/apps/temporada-ou-anual/#tool-main');
  const handoff = next.getByRole('link', {name:'veja como consolidar a ocupação do ano (abre em nova aba)',exact:true});
  assert.equal(await page.locator('a[href="' + guidePath + '"]').count(), 1);
  assert.equal(await handoff.getAttribute('href'), guidePath);
  assert.equal(await handoff.getAttribute('target'), '_blank');
  assert.match(await handoff.getAttribute('rel'), /\bnoopener\b/);
  const shown = activeJs ? await page.locator('#rNoites').innerText() : null;
  const [guide] = await Promise.all([page.context().waitForEvent('page'), handoff.press('Enter')]);
  try {
    await guide.waitForURL(origin + guidePath, {waitUntil:'domcontentloaded'});
    const section = guide.locator('#meses-de-temporada:target');
    const title = section.getByRole('heading', {name:'Separe um mês de alta procura de um mês de baixa',exact:true});
    await title.waitFor({state:'visible'});
    await guide.waitForFunction(() => {
      const heading = document.getElementById('meses-de-temporada-titulo');
      const nav = document.querySelector('.pd-site-header');
      return heading && nav && heading.getBoundingClientRect().top >= nav.getBoundingClientRect().bottom - 1;
    });
    assert.match(await section.innerText(), /12 meses da mesma acomodação.*não para o ano.*não transferem valores/s);
    assert.equal(await section.getByRole('link', {name:'Simulador de ROI de temporada',exact:true}).getAttribute('href'),
      '/apps/simulador-roi-temporada/#roi-form-title');
    await noOverflow(guide, 'ROI → guia de ocupação ' + width);
  } finally {
    await guide.close();
  }
  assert.equal(page.url(), initialUrl);
  assert.equal(await nights.inputValue(), '180');
  if (activeJs) {
    assert(await page.locator('#roi-result-title').isVisible());
    assert.equal(await page.locator('#rNoites').innerText(), shown);
  } else {
    assert(await page.locator('#result').isHidden());
  }
  console.log(`${width}px: ROI → guia de ocupação em nova aba, sem perder dados (JS ${activeJs})`);
}

async function marketplaceDeepLinkFromHome(page, width, activeJs = true) {
  const path = '/#home-paths-marketplaces';
  await page.goto(origin + path, {waitUntil:'load'});
  const more = page.locator('details.home-app-more');
  const summary = more.locator('summary#home-paths-marketplaces:target');
  const heading = more.getByRole('heading',{name:'Marketplaces',exact:true});
  for (const stage of ['entrada', 'recarga']) {
    if (stage === 'recarga') await page.reload({waitUntil:'load'});
    await summary.waitFor({state:'visible'});
    const deadline = Date.now() + 2500;
    let state;
    do {
      state = await summary.evaluate(el => {
        const header = document.querySelector('.pd-site-header').getBoundingClientRect();
        const rect = el.getBoundingClientRect();
        const title = document.getElementById('home-paths-marketplaces-title').getBoundingClientRect();
        const visible = r => r.top >= header.bottom - 1 && r.bottom <= innerHeight;
        return {open:el.parentElement.open, summary:visible(rect), title:visible(title)};
      });
      if (state.summary && state.open === activeJs && (!activeJs || state.title)) break;
      await new Promise(resolve => setTimeout(resolve, 50));
    } while (Date.now() < deadline);
    assert(state.summary, `Marketplaces: controle atrás do cabeçalho ou fora da tela na ${stage}, ${width}px (JS ${activeJs})`);
    assert.equal(state.open, activeJs, `Marketplaces: disclosure incorreto na ${stage} (JS ${activeJs})`);
    if (activeJs) assert(state.title && await heading.isVisible(), `Marketplaces: título não visível na ${stage}`);
    else {
      await summary.press('Enter');
      await heading.waitFor({state:'visible'});
      assert(await summary.evaluate(el => el === document.activeElement), 'fallback keeps keyboard focus on disclosure');
      await summary.press('Enter');
      await heading.waitFor({state:'hidden'});
    }
  }
  await noOverflow(page, `atalho Marketplaces ${width}px (JS ${activeJs})`);
  console.log(`${width}px: atalho Marketplaces e recarga abaixo do cabeçalho (JS ${activeJs})`);
}

async function inventoryLabFromHome(page, width, activeJs = true) {
  await page.goto(origin + '/');
  const more = page.locator('details.home-app-more');
  const marketplace = more.getByRole('list', {name:'Marketplaces',exact:true});
  const link = marketplace.getByRole('link', {name:'Teste a reserva e o cancelamento de uma unidade fictícia',exact:true});
  assert.equal(await more.getAttribute('open'), null);
  assert(await link.isHidden());
  await more.locator('summary').press('Enter');
  await link.waitFor({state:'visible'});
  const tiktok = more.getByRole('link', {name:'Simule a margem de um pedido com comissão de afiliado',exact:true});
  assert.equal(await tiktok.getAttribute('href'), '/apps/calculadora-precificacao-shopee/#pd-app-title');
  assert.match(await link.locator('xpath=..').innerText(), /^Depois de estimar a margem, confira o estoque\. Teste a reserva e o cancelamento de uma unidade fictícia para distinguir saldo disponível de estoque físico\. No laboratório, abra “Exercício fictício: pacote e unidade avulsa”\. Veja um exercício fictício de troca entre TikTok Shop e Shopee\.$/);
  assert.equal(await tiktok.locator('xpath=..').getByRole('link').count(), 1, 'the stock lab is not presented as TikTok-only');
  await tiktok.focus();
  await page.keyboard.press('Tab');
  assert(await link.evaluate(el=>el===document.activeElement), 'the existing marketplace links are still adjacent in the Tab order');
  const switchPath = '/cases/rede-aplicativos-praia-digital.html#troca-de-plataforma-marketplace';
  const platformExercise = marketplace.getByRole('link', {name:'Veja um exercício fictício de troca entre TikTok Shop e Shopee',exact:true});
  assert.equal(await page.locator('a[href="' + switchPath + '"]').count(), 1);
  assert.deepEqual(await marketplace.getByRole('link').evaluateAll(links => links.map(a => a.getAttribute('href'))), [
    '/blog/como-calcular-preco-shopee-2026-taxas-margem-calculadora.html',
    '/cases/rede-aplicativos-praia-digital.html#conferir-repasse',
    '/apps/calculadora-precificacao-shopee/#pd-app-title',
    '/ia/marketplaces/piloto/#laboratorio',
    switchPath,
  ]);
  await noOverflow(page, 'home inventory shortcut ' + width);
  await followTopicWithKeyboard(page, link, '/ia/marketplaces/piloto/#laboratorio', 'home → laboratório de estoque fictício');
  const lab = page.locator('#laboratorio:target');
  await lab.getByRole('heading', {name:'Experimente o fluxo',exact:true}).waitFor({state:'visible'});
  assert.match(await lab.innerText(), /Sem conexão com produção/);
  if (!activeJs) assert.match(await lab.locator('noscript').innerText(), /Ative JavaScript para executar a demonstração/);
  const calculator = lab.getByRole('link',{name:'abra a Calculadora de Precificação Shopee e TikTok Shop (abre em nova aba)',exact:true});
  assert.equal(await calculator.getAttribute('href'), '/apps/calculadora-precificacao-shopee/#pd-app-title');
  assert.equal(await calculator.getAttribute('rel'), 'noopener noreferrer');
  assert.match(await calculator.locator('xpath=..').innerText(), /saldo aqui conta unidades, não margem por pedido.*reserva fictícia não é transferida/s);
  let recorded;
  if (activeJs) {
    await lab.getByLabel('Quantidade',{exact:true}).fill('2');
    await lab.getByRole('button',{name:'Reservar unidades',exact:true}).press('Enter');
    const reservation = lab.locator('#orders li');
    await reservation.waitFor({state:'visible'});
    recorded = await reservation.innerText();
    assert.match(recorded, /2 un\..*Reservado/);
    assert.match(await lab.locator('#event-count').innerText(), /^1 /);
  }
  const [calculatorPage] = await Promise.all([page.waitForEvent('popup'), calculator.press('Enter')]);
  await calculatorPage.waitForURL(origin + '/apps/calculadora-precificacao-shopee/#pd-app-title');
  await calculatorPage.locator('h1#pd-app-title:target').waitFor({state:'visible'});
  assert.equal(await calculatorPage.getByLabel('Custo do produto (R$)',{exact:true}).inputValue(), '', 'the demo does not populate the calculator');
  assert.equal(page.url(), origin + '/ia/marketplaces/piloto/#laboratorio');
  if (activeJs) assert.equal(await lab.locator('#orders li').innerText(), recorded, 'the simulated reservation stays in the original tab');
  let margin;
  if (activeJs) {
    await calculatorPage.getByLabel('Custo do produto (R$)',{exact:true}).fill('30');
    await calculatorPage.getByLabel('Preço de venda (R$)',{exact:true}).fill('72');
    await calculatorPage.getByRole('button',{name:'Calcular',exact:true}).press('Enter');
    await calculatorPage.locator('#kMargem').waitFor({state:'visible'});
    margin = await calculatorPage.locator('#kMargem').innerText();
    assert.match(margin, /^\d+,\d%$/);
  }
  const beforePricing = calculatorPage.locator('section[aria-labelledby="roteiro-precificacao-titulo"]');
  const lastUnit = beforePricing.getByRole('link', {name:'veja o que combinar antes de testar a reserva (abre em nova aba)',exact:true});
  assert.equal(await lastUnit.getAttribute('href'), '/ia/marketplaces/piloto/#ultima-unidade');
  assert.equal(await lastUnit.getAttribute('rel'), 'noopener noreferrer');
  assert.equal(await beforePricing.getByRole('link', {name:'Abrir roteiro de precificação (abre em nova aba)',exact:true}).getAttribute('href'), '/apps/guia-de-uso.html#vender');
  assert.match(await beforePricing.innerText(), /A margem estimada não confirma estoque.*dados da calculadora não são transferidos/s);
  await noOverflow(calculatorPage, 'precificação → roteiro de estoque ' + width);
  const [stockExample] = await Promise.all([calculatorPage.waitForEvent('popup'), lastUnit.press('Enter')]);
  await stockExample.waitForURL(origin + '/ia/marketplaces/piloto/#ultima-unidade');
  const caseSection = stockExample.locator('#ultima-unidade:target');
  await caseSection.getByRole('heading', {name:'Dois pedidos, uma unidade: o que decidir antes do teste',exact:true}).waitFor({state:'visible'});
  assert.match(await caseSection.innerText(), /não executa os cenários da tabela/);
  if (activeJs) {
    assert.equal(await calculatorPage.locator('#kMargem').innerText(), margin, 'opening the exercise preserves the current calculation');
    assert.equal(await lab.locator('#orders li').innerText(), recorded, 'the first lab tab keeps its reservation');
  }
  await stockExample.close();
  await calculatorPage.close();

  const packageCase = lab.locator('#pacote-e-avulso');
  await packageCase.getByText('Exercício fictício: pacote e unidade avulsa',{exact:true}).press('Enter');
  assert.notEqual(await packageCase.getAttribute('open'), null);
  assert.match(await packageCase.innerText(), /unidades soltas do mesmo estoque.*sem embalagens fechadas.*não cadastra pacotes nem converte quantidades/s);
  assert.match(await packageCase.innerText(), /cancele apenas a reserva de 1 unidade.*160 físicas, 10 reservadas e 150 disponíveis/s);
  await noOverflow(page, 'exemplo de pacote e avulso aberto ' + width);
  if (activeJs) {
    await lab.getByRole('button',{name:'Reiniciar demonstração',exact:true}).press('Enter');
    const stock = lab.locator('#inventory tr').filter({hasText:'DEMO-CAM-AZ-M'});
    const balance = async () => (await stock.locator('td').allTextContents()).slice(2,5).map(Number);
    assert.deepEqual(await balance(), [160,0,160]);
    const reserve = async (channel, quantity) => {
      await lab.locator('select#sku').selectOption('DEMO-CAM-AZ-M');
      await lab.locator('select#channel').selectOption(channel + ' (simulado)');
      await lab.getByLabel('Quantidade',{exact:true}).fill(String(quantity));
      await lab.getByRole('button',{name:'Reservar unidades',exact:true}).press('Enter');
    };
    await reserve('Canal A',10);
    assert.deepEqual(await balance(), [160,10,150]);
    await reserve('Canal B',1);
    assert.deepEqual(await balance(), [160,11,149]);
    const loose = lab.locator('#orders li').filter({hasText:'1 un. · Canal B'});
    await loose.getByRole('button',{name:/^Cancelar reserva /}).press('Enter');
    assert.deepEqual(await balance(), [160,10,150]);
    assert.match(await loose.innerText(), /Cancelado/);
    assert.match(await lab.locator('#orders li').filter({hasText:'10 un. · Canal A'}).innerText(), /Reservado/);
    assert.equal(await lab.locator('#reconciliation').innerText(), 'Saldo e histórico conciliados');
    console.log(`${width}px: pacote/avulso local; 160 físicas, 10 reservadas e 150 disponíveis ao cancelar só Canal B`);
  } else assert.equal(await lab.getByRole('button',{name:'Reservar unidades',exact:true}).isEnabled(), false);

  await page.goto(origin + '/');
  await more.locator('summary').press('Enter');
  await link.focus();
  await page.keyboard.press('Tab');
  assert(await platformExercise.evaluate(el => el === document.activeElement));
  await Promise.all([page.waitForURL(origin + switchPath, {waitUntil:'domcontentloaded'}), page.keyboard.press('Enter')]);
  const platformHeading = page.locator('h2#troca-de-plataforma-marketplace:target');
  assert.equal(await platformHeading.innerText(), 'Trocar de plataforma sem misturar validações');
  const measure = () => platformHeading.evaluate(el => {
    const box = el.getBoundingClientRect();
    return {top:box.top,bottom:box.bottom,height:innerHeight,
      menu:document.querySelector('.pd-site-header')?.getBoundingClientRect().bottom ?? 0,
      focused:el === document.activeElement};
  });
  const visible = b => b.focused && b.top >= b.menu && b.bottom <= b.height;
  let box = await measure();
  for (let i=0; !visible(box) && i<30; i++) {
    await new Promise(resolve => setTimeout(resolve,50));
    box = await measure();
  }
  assert(visible(box), `marketplace exercise at ${width}px (JS ${activeJs}): ${JSON.stringify(box)}`);
  const platformCase = page.locator('section[aria-labelledby="troca-de-plataforma-marketplace"]');
  assert.match(await platformCase.innerText(), /Como conferimos com dados fictícios.*Não verifica tarifas comerciais/s);
  const exerciseCalculator = platformCase.getByRole('link', {name:'Calculadora de Precificação Shopee e TikTok Shop',exact:true});
  assert.equal(await exerciseCalculator.getAttribute('href'), '/apps/calculadora-precificacao-shopee/');
  await page.keyboard.press('Tab');
  assert(await exerciseCalculator.evaluate(el => el === document.activeElement));
  await noOverflow(page, `troca de plataforma ${width}px`);
  console.log(`PASS: ${width}px — home → exercício fictício de troca de plataforma por teclado (JS ${activeJs})`);
}

async function marketplaceGuideKeepsScenario(page, width, activeJs = true) {
  const calculator = '/apps/calculadora-precificacao-shopee/#pd-app-title';
  const destination = '/apps/guia-de-uso.html#vender';
  await page.goto(origin + '/');
  const more = page.locator('details.home-app-more');
  await more.locator('summary').press('Enter');
  const entry = more.getByRole('list',{name:'Marketplaces',exact:true}).getByRole('link',
    {name:'Simule a margem de um pedido com comissão de afiliado',exact:true});
  await followTopicWithKeyboard(page,entry,calculator,'home → calculadora Shopee e TikTok Shop');
  await page.locator('h1#pd-app-title:target').waitFor({state:'visible'});
  const cost = page.locator('#custo'), price = page.locator('#preco'), result = page.locator('#res');
  const sample = {cost:'313.47',price:'592.81'};
  await cost.fill(sample.cost);
  await price.fill(sample.price);
  let snapshot;
  if (activeJs) {
    await page.getByLabel('Plataforma',{exact:true}).selectOption('tiktok');
    await page.getByLabel('Comissão de afiliado TikTok (%), se aplicável',{exact:true}).fill('7.53');
    await page.getByRole('button',{name:'Calcular',exact:true}).press('Enter');
    await result.waitFor({state:'visible'});
    snapshot = await result.innerText();
    assert.match(await result.locator('#kMargem').innerText(), /^-?\d+,\d%$/);
  } else {
    assert(await result.isHidden(),'no JS leaves the result uncalculated');
  }
  const routes = page.locator('a[href="' + destination + '"]');
  assert.equal(await routes.count(),2);
  const labels = ['Abrir roteiro de precificação (abre em nova aba)','Abrir roteiro: Precificar um produto (abre em nova aba)'];
  for (const label of labels) {
    const link = routes.and(page.getByRole('link',{name:label,exact:true}));
    assert.equal(await link.getAttribute('target'),'_blank');
    assert.equal(await link.getAttribute('rel'),'noopener noreferrer');
    await link.focus();
    assert(await link.evaluate(el=>el===document.activeElement));
    const [guide] = await Promise.all([page.waitForEvent('popup'),page.keyboard.press('Enter')]);
    try {
      await guide.waitForURL(origin + destination);
      const seller = guide.locator('#vender:target');
      await seller.getByRole('heading',{name:'Confira custos antes da margem',exact:true}).waitFor({state:'visible'});
      assert(await guide.evaluate(()=>window.opener === null && location.search === '' && location.hash === '#vender'));
      assert.doesNotMatch(await seller.innerText(), /313[.,]47|592[.,]81|7[.,]53/, 'no scenario values enter the guide');
      await noOverflow(guide,'roteiro de precificação na aba separada ' + width);
    } finally {
      await guide.close();
    }
    await page.bringToFront();
    assert.equal(page.url(),origin + calculator);
    assert(await link.evaluate(el=>el===document.activeElement), 'closing the guide returns to the original link');
    assert.equal(await cost.inputValue(),sample.cost);
    assert.equal(await price.inputValue(),sample.price);
    if (activeJs) {
      assert.equal(await page.locator('#plat').inputValue(),'tiktok');
      assert.equal(await page.locator('#afiliado').inputValue(),'7.53');
      assert.equal(await result.innerText(),snapshot);
    } else assert(await result.isHidden());
  }
  console.log(`${width}px: Home → precificação → ambos roteiros em nova aba; cenário e foco preservados (JS ${activeJs})`);
  const newPath = "/cases/rede-aplicativos-praia-digital.html#troca-de-plataforma-marketplace";
  const panel = page.locator('section[aria-labelledby="roteiro-precificacao-titulo"]');
  const practice = panel.getByRole('link',{name:"Veja o teste fictício da troca entre Shopee e TikTok Shop (abre em nova aba)",exact:true});
  assert.equal(await page.locator('a[href="' + newPath + '"]').count(),1);
  assert.equal(await practice.getAttribute('href'),newPath);
  assert.equal(await practice.getAttribute('target'),'_blank');
  assert.equal(await practice.getAttribute('rel'),'noopener noreferrer');
  await panel.getByRole('link',{name:labels[0],exact:true}).focus();
  await page.keyboard.press('Tab');
  assert(await practice.evaluate(el=>el===document.activeElement),'the exercise follows the existing pricing guide');
  const [exercise] = await Promise.all([page.waitForEvent('popup'),page.keyboard.press('Enter')]);
  try {
    await exercise.waitForURL(origin + newPath);
    await exercise.locator('h2#troca-de-plataforma-marketplace:target:focus').waitFor({state:'visible'});
    assert(await exercise.evaluate(()=>window.opener === null && location.search === ''));
    await noOverflow(exercise,'exercise in separate tab ' + width);
  } finally { await exercise.close(); }
  await page.bringToFront();
  assert.equal(page.url(),origin + calculator);
  assert(await practice.evaluate(el=>el===document.activeElement));
  assert.equal(await cost.inputValue(),sample.cost);
  assert.equal(await price.inputValue(),sample.price);
  if (activeJs) {
    assert.equal(await page.locator('#plat').inputValue(),'tiktok');
    assert.equal(await page.locator('#afiliado').inputValue(),'7.53');
    assert.equal(await result.innerText(),snapshot);
  } else assert(await result.isHidden());
  console.log(`${width}px: platform-switch case opens separately and the pricing scenario stays intact (JS ${activeJs})`);
}

async function returnNoticeFromSellerGuide(page, width, activeJs) {
  await page.goto(origin + '/', {waitUntil:'domcontentloaded'});
  const sellerGuide = '/apps/guia-de-uso.html#vender';
  const shortcut = page.getByRole('link', {name:'Precificar e simular descontos', exact:true});
  await followTopicWithKeyboard(page, shortcut, sellerGuide, 'home → guia de precificação');
  const section = page.locator('#vender:target');
  const example = section.locator('p').filter({hasText:'Exercício fictício: aviso de devolução depois da saída.'});
  await example.waitFor({state:'visible'});
  assert.match(await example.innerText(), /cancelamento depois da saída é recusado.*laboratório não simula a devolução.*aviso não torna a unidade disponível.*recebimento e a condição.*só se ele ainda não estiver em outra linha.*apps não trocam dados/);
  await noOverflow(page, 'aviso de devolução no Guia ' + width);
  const stock = example.getByRole('link', {name:'roteiro de saída do Estoque Vivo', exact:true});
  await followTopicWithKeyboard(page, stock, '/ia/marketplaces/piloto/#aceite', 'guia → roteiro de saída');
  const lab = page.locator('#aceite:target');
  await lab.getByRole('heading', {name:'Como avaliar o primeiro piloto', exact:true}).waitFor({state:'visible'});
  assert.match(await lab.innerText(), /Recusar cancelamento após saída/);
  await page.goBack({waitUntil:'domcontentloaded'});
  await page.waitForURL(origin + sellerGuide);
  const pricing = section.getByRole('link', {name:'calculadora de precificação', exact:true});
  await followTopicWithKeyboard(page, pricing, '/apps/calculadora-precificacao-shopee/#pd-app-title', 'guia → premissas de precificação');
  const extra = page.getByLabel(/Custo extra por pedido/);
  await extra.waitFor({state:'visible'});
  assert.equal(await extra.inputValue(), '0', 'no amount has been carried over');
  console.log(`PASS: ${width}px — exercício de devolução fictícia → Estoque Vivo e precificação por teclado (JS ${activeJs ? 'on' : 'off'})`);
}

async function catalogObjectivesFromHome(page, width) {
  await page.goto(origin + '/');
  const homeRoutes = page.getByRole('navigation', {name:'Roteiros dos aplicativos por objetivo',exact:true});
  assert.equal(await homeRoutes.getByRole('link').count(), 4, 'the four guide links are kept');
  const sellerGuide = '/apps/guia-de-uso.html#vender';
  const sellerShortcut = homeRoutes.getByRole('link', {name:'Precificar e simular descontos',exact:true});
  assert.equal(await page.locator('a[href="' + sellerGuide + '"]').count(), 1, 'no duplicate seller guide shortcuts');
  await noOverflow(page, 'home seller guide shortcut ' + width);
  await followTopicWithKeyboard(page, sellerShortcut, sellerGuide, 'home → exercício de desconto');
  const exercise = page.locator('#vender:target .guide-example p').filter({hasText:'TikTok Shop, exercício fictício:'});
  await exercise.waitFor({state:'visible'});
  assert.match(await exercise.innerText(), /sem desconto bancado pela loja.*não são uma confirmação do repasse/s);
  assert.equal(await exercise.getByRole('link', {name:'calculadora de precificação',exact:true}).getAttribute('href'), '/apps/calculadora-precificacao-shopee/#pd-app-title');
  await noOverflow(page, 'seller guide from home ' + width);
  await page.goto(origin + '/');
  const shortcut = page.getByRole('link', {name:'Veja os aplicativos por objetivo no catálogo',exact:true});
  assert(await shortcut.isVisible(), 'the catalogue is reachable without opening the disclosure');
  await noOverflow(page, 'home catalogue shortcut ' + width);
  await followTopicWithKeyboard(page, shortcut, '/apps/#objetivos-apps', 'home → escolha de objetivo');
  const objectives = page.locator('#objetivos-apps:target');
  assert(await objectives.evaluate(el => el === document.activeElement));
  assert.deepEqual(await objectives.getByRole('link').allTextContents(), [
    'Planejar a compra', 'Comparar cenários', 'Preparar e revisar anúncios', 'Organizar vendas em marketplaces',
  ]);
  await page.keyboard.press('Tab');
  assert(await objectives.getByRole('link').first().evaluate(el => el === document.activeElement));
  const goal = '/apps/#grupo-marketplaces';
  await Promise.all([page.waitForURL(origin + goal), objectives.getByRole('link', {name:'Organizar vendas em marketplaces',exact:true}).press('Enter')]);
  const group = page.locator('section[aria-labelledby="grupo-marketplaces"]');
  assert(await group.locator('h2#grupo-marketplaces:target').isVisible());
  const destination = '/apps/calculadora-precificacao-shopee/';
  await followTopicWithKeyboard(page, group.locator('a.card[href="' + destination + '"]'), destination, 'objetivo → app de precificação');
  assert.match(await page.locator('h1#pd-app-title').innerText(), /Shopee|Precificação/i);
}

async function seasonalComparisonFromHome(page, width, activeJs = true) {
  await page.goto(origin + '/');
  const more = page.locator('details.home-app-more');
  assert.equal(await more.getAttribute('open'), null);
  const listingModePath = '/blog/uma-ficha-tres-anuncios-imobiliarios.html#modalidade-vitrine-ficha';
  const languagesPath = '/apps/guia-de-uso.html#conferencia-reservas';
  const optionalServicePath = '/apps/guia-de-uso.html#reservas-separadas';
  const viabilityPath = '/blog/analise-viabilidade-comprar-morar-investir-litoral-2026.html';
  assert.equal(await page.locator('a[href="' + viabilityPath + '"]').count(), 1);
  assert(await more.locator('a[href="' + viabilityPath + '"]').isHidden(), 'the guide sits in the existing collapsed group');
  assert.equal(await page.locator('a[href="' + optionalServicePath + '"]').count(), 1);
  assert(await more.locator('a[href="' + optionalServicePath + '"]').isHidden(), 'the optional-service example is in the collapsed details');
  assert.equal(await page.locator('a[href="' + languagesPath + '"]').count(), 1);
  assert(await more.locator('a[href="' + languagesPath + '"]').isHidden(), 'the languages example is in the collapsed details');
  assert.equal(await more.locator('a[href="' + listingModePath + '"]').count(), 1);
  assert(await more.locator('a[href="' + listingModePath + '"]').isHidden(), 'the added example remains in the collapsed details');
  await more.locator('summary').press('Enter');
  const path = '/apps/guia-de-uso.html#meses-de-temporada';
  const link = more.getByRole('link', {name:'Compare um mês de alta procura com um de baixa',exact:true});
  await link.waitFor({state:'visible'});
  assert.equal(await more.locator('a[href="/apps/?objetivo=comparar#grupo-comparar"]').count(), 1);
  const groups = ['Marketplaces', 'Orçamento e escolha do imóvel', 'Temporada e aluguel anual', 'Cópias do checklist'];
  assert.deepEqual(await more.getByRole('heading', {level:4}).allTextContents(), groups);
  for (const [label, itemCount, linkCount] of groups.map((label, i) => [label, [3, 3, 5, 1][i], [5, 12, 16, 4][i]])) {
    const group = more.getByRole('list', {name:label,exact:true});
    assert.equal(await group.getByRole('listitem').count(), itemCount, label + ': routes in separate rows');
    assert.equal(await group.getByRole('link').count(), linkCount, label + ': expected number of links');
  }
  const checklistGroup = more.getByRole('list', {name:'Cópias do checklist',exact:true});
  assert.deepEqual(await checklistGroup.getByRole('link').evaluateAll(links => links.map(a => a.getAttribute('href'))), [
    '/apps/guia-de-uso.html#salvar-conferencias',
    '/apps/checklist-vistoria/#entrega-das-chaves',
    '/anfitrioes/checklists-anfitrioes.html#boas-praticas',
    '/apps/checklist-vistoria/#retomar-vistoria',
  ]);
  const purchaseGroup = more.getByRole('list', {name:'Orçamento e escolha do imóvel',exact:true});
  const rivieraRepairPath = '/blog/riviera-sao-lourenco-seguranca-infraestrutura-valorizacao-2026.html#conferir-reparo-predial';
  assert.deepEqual(await purchaseGroup.getByRole('link').evaluateAll(links => links.map(a => a.getAttribute('href'))), [
    '/apps/guia-de-uso.html#aporte-pontual-confirmado',
    '/apps/custo-de-compra/#valor',
    '/cases/rede-aplicativos-praia-digital.html#custos-renda-sem-perder-orcamento',
    '/apps/renda-para-financiar/#pd-app-title',
    '/apps/calculadora-financiamento/#calculator',
    '/apps/guia-de-uso.html#mesmo-cenario-financiamento',
    '/blog/financiamento-imobiliario-litoral-guia-2026.html#comparar-propostas-de-credito',
    '/cases.html#caso-cidade-e-imovel-ficticio',
    '/cases.html#caso-estimador-vistoria',
    rivieraRepairPath,
    '/apps/valor-imovel/',
    '/ferramentas/avaliacao-preco.html#main',
  ]);
  const firstLink = more.getByRole('link', {name:'Veja como calcular o preço e estimar a margem',exact:true});
  await more.locator('summary').focus();
  await page.keyboard.press('Tab');
  assert(await firstLink.evaluate(a => a === document.activeElement), 'Tab moves from disclosure summary to its first original link');
  await noOverflow(page, 'home seasonal comparison shortcut ' + width);
  const repairLink = purchaseGroup.getByRole('link', {name:'Confira se o reparo do condomínio foi executado',exact:true});
  assert.equal(await page.locator('a[href="' + rivieraRepairPath + '"]').count(), 1);
  await purchaseGroup.getByRole('link', {name:'Veja como abrir a vistoria sem perder a simulação',exact:true}).focus();
  await page.keyboard.press('Tab');
  assert(await repairLink.evaluate(el => el === document.activeElement), 'the Riviera link follows the original visit exercise by keyboard');
  await followTopicWithKeyboard(page, repairLink, rivieraRepairPath, 'home → reparo predial na Riviera');
  const repairTitle = page.locator('h3#conferir-reparo-predial:target');
  assert.equal(await repairTitle.innerText(), 'Checklist: como conferir se o reparo foi executado');
  const measureRepairHeading = () => repairTitle.evaluate(heading => {
    const rect = heading.getBoundingClientRect();
    const header = document.querySelector('.pd-site-header');
    const headerBottom = header && ['sticky', 'fixed'].includes(getComputedStyle(header).position)
      ? header.getBoundingClientRect().bottom : 0;
    return {top: rect.top, bottom: rect.bottom, headerBottom, height: innerHeight,
      focused: heading === document.activeElement, activeTag: document.activeElement?.tagName};
  });
  const readyRepairHeading = s => s.top >= Math.max(0, s.headerBottom) - 1 && s.bottom <= s.height
    && (!activeJs || s.focused);
  let repairLanding = await measureRepairHeading();
  for (let attempt = 0; !readyRepairHeading(repairLanding) && attempt < 30; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 50));
    repairLanding = await measureRepairHeading();
  }
  assert(readyRepairHeading(repairLanding), `${width}px repair heading landing (JS ${activeJs}): ${JSON.stringify(repairLanding)}`);
  if (!activeJs) console.log(`${width}px: native repair fragment landing without JavaScript: ${JSON.stringify(repairLanding)}`);
  const repairQuoteReport = page.getByRole('link', {name:'Relatório do imóvel, anote a fonte e a pergunta pendente',exact:true});
  const repairChecklist = page.getByRole('link', {name:'checklist de vistoria do imóvel',exact:true});
  assert.equal(await repairQuoteReport.getAttribute('href'), '/apps/relatorio-imovel/#evidencias-da-visita');
  assert.equal(await repairChecklist.getAttribute('href'), '/apps/checklist-vistoria/');
  await page.keyboard.press('Tab');
  assert(await repairQuoteReport.evaluate(el => el === document.activeElement), 'the first Tab at the repair heading reaches the Report fields');
  await page.keyboard.press('Tab');
  assert(await repairChecklist.evaluate(el => el === document.activeElement), 'the next Tab reaches the original Checklist app');
  console.log(`${width}px: home → reparo predial na Riviera → link do Checklist por teclado (JS ${activeJs})`);
  await page.goto(origin + '/');
  if ((await more.getAttribute('open')) === null) await more.locator('summary').press('Enter');
  const valuationEntry = purchaseGroup.getByRole('link', {name:'Abra o Estimador de Valor',exact:true});
  const comparableEntry = purchaseGroup.getByRole('link', {name:'Simule o preço com sua referência por m²',exact:true});
  const comparablePath = '/ferramentas/avaliacao-preco.html#main';
  assert.match(await page.locator('#home-preco-comparaveis').innerText(), /Separe preços de anúncio de valores de venda documentados/);
  await valuationEntry.focus();
  await page.keyboard.press('Tab');
  assert(await comparableEntry.evaluate(el => el === document.activeElement), 'Tab reaches the own-price scenario from the illustrative estimate');
  await followTopicWithKeyboard(page, comparableEntry, comparablePath, 'home → cenário de preço com referência própria');
  assert.equal(await page.locator('main#main:target h1').innerText(), 'Avaliação de imóveis online');
  assert(await page.locator('main#main:target').evaluate(el => el === document.activeElement), 'focus lands in the simulator content');
  assert(await page.getByLabel('Área privativa (m²)', {exact:true}).isVisible());
  assert(await page.getByLabel('Referência de preço (R$/m²)', {exact:true}).isVisible());
  assert(await page.getByLabel('Fonte dos seus comparáveis (opcional)', {exact:true}).isVisible());
  const evidenceEntry = page.getByRole('link', {name:'Registre os comparáveis no Relatório do imóvel (abre em nova aba)',exact:true});
  assert(await evidenceEntry.isHidden(), 'the evidence route belongs to the calculated scenario');
  if (activeJs) {
    const source = 'Exemplo fictício: anúncios, 10/12';
    await page.locator('#area').fill('100');
    await page.locator('#referencia').fill('5000');
    await page.locator('#ajuste').fill('0');
    await page.locator('#origem').fill(source);
    await page.getByRole('button', {name:'Calcular cenário de preço',exact:true}).press('Enter');
    await evidenceEntry.waitFor({state:'visible'});
    const central = await page.locator('#central').innerText();
    assert.match(central, /500\.000,00/);
    assert.match(await page.locator('#basis').innerText(), /Exemplo fictício/);
    assert.equal(await evidenceEntry.getAttribute('href'), '/apps/relatorio-imovel/#evidencias-da-visita');
    assert.equal(await evidenceEntry.getAttribute('target'), '_blank');
    assert.equal(await evidenceEntry.getAttribute('rel'), 'noopener noreferrer');
    assert(await page.locator('#result-title').evaluate(el => el === document.activeElement));
    await page.keyboard.press('Tab');
    assert(await evidenceEntry.evaluate(el => el === document.activeElement));
    const [report] = await Promise.all([page.context().waitForEvent('page'), page.keyboard.press('Enter')]);
    try {
      await report.waitForURL(origin + '/apps/relatorio-imovel/#evidencias-da-visita', {waitUntil:'domcontentloaded'});
      const target = report.locator('fieldset#evidencias-da-visita:target');
      await target.waitFor({state:'visible'});
      assert(await target.evaluate(el => el === document.activeElement));
      for (const id of ['sources', 'pending', 'nextSteps', 'contact']) {
        assert.equal(await target.locator('textarea#' + id).inputValue(), '', id + ' was not prefilled');
      }
      assert(await report.evaluate(() => window.opener === null && document.referrer === ''));
      assert.equal(await page.locator('#origem').inputValue(), source);
      assert.equal(await page.locator('#central').innerText(), central);
      console.log(`${width}px: cenário de preço → Relatório vazio por teclado com cenário preservado`);
    } finally {
      await report.close();
    }
  }
  console.log(`${width}px: home → formulário de preço com comparáveis por teclado (JS ${activeJs})`);
  await page.goto(origin + '/');
  if ((await more.getAttribute('open')) === null) await more.locator('summary').press('Enter');
  await followTopicWithKeyboard(page, valuationEntry, '/apps/valor-imovel/', 'home → estimador de valor');
  assert.match(await page.locator('h1#pd-app-title').innerText(), /Quanto Vale Meu Imóvel/);
  if (activeJs) {
    await page.getByRole('button', {name:/Estimar valor/}).press('Enter');
    const projectionLink = page.getByRole('link', {name:'Compare taxas hipotéticas na Calculadora de Valorização (abre em nova aba)',exact:true});
    await projectionLink.waitFor({state:'visible'});
    assert.equal(await projectionLink.getAttribute('href'), '/apps/calculadora-valorizacao/#pd-app-title');
    assert.equal(await projectionLink.getAttribute('target'), '_blank');
    assert.equal(await projectionLink.getAttribute('rel'), 'noopener noreferrer');
  }
  await page.goto(origin + '/');
  if ((await more.getAttribute('open')) === null) await more.locator('summary').press('Enter');
  const seasonalGroup = more.getByRole('list', {name:'Temporada e aluguel anual',exact:true});
  const occupationPath = '/anfitrioes/central-priceplabs.html#ocupacao-do-periodo';
  const dailyPath = '/ferramentas/calculadora-diaria-ideal-airbnb-2026.html#form-calculo';
  const annualAdrExamplePath = '/cases/rede-aplicativos-praia-digital.html#comparacao-mensal-diaria-media';
  const monthlyOccupancyCasePath = '/cases.html#caso-comparacao-mensal-ocupacao';
  const lodgingGuidePath = '/blog/uma-ficha-tres-anuncios-imobiliarios.html#ficha-por-acomodacao';
  assert.deepEqual(await seasonalGroup.getByRole('link').evaluateAll(links => links.map(a => a.getAttribute('href'))), [
    '/apps/?objetivo=comparar#grupo-comparar',
    viabilityPath,
    '/apps/temporada-ou-anual/#pd-app-title',
    annualAdrExamplePath,
    '/cases/rede-aplicativos-praia-digital.html#alta-e-baixa-temporada',
    monthlyOccupancyCasePath,
    '/apps/guia-de-uso.html#meses-de-temporada',
    dailyPath,
    '/apps/simulador-roi-temporada/#roi-form-title',
    occupationPath,
    '/cases/rede-aplicativos-praia-digital.html#corrigir-reservas-acima-da-disponibilidade',
    '/cases/rede-aplicativos-praia-digital.html#grupo-em-duas-categorias',
    lodgingGuidePath,
    listingModePath,
    languagesPath,
    optionalServicePath,
  ]);
  const estimate = seasonalGroup.getByRole('link', {name:'Estime uma diária com seus custos e uma hipótese de ocupação',exact:true});
  assert.match(await estimate.locator('xpath=..').innerText(), /hipótese de ocupação\. No app, confira a ocupação observada pelo calendário em outra aba, sem transferir valores\./);
  const annualShortcut = seasonalGroup.getByRole('link', {name:'simule o retorno com suas próprias premissas',exact:true});
  await link.focus();
  await page.keyboard.press('Tab');
  assert(await estimate.evaluate(el=>el===document.activeElement), 'the new daily-rate link follows the seasons exercise');
  await page.keyboard.press('Tab');
  assert(await annualShortcut.evaluate(el=>el===document.activeElement), 'annual ROI remains the next keyboard stop');
  await followTopicWithKeyboard(page, estimate, dailyPath, 'home → estimar diária de temporada');
  const daily = page.locator('#form-calculo:target');
  await daily.getByRole('spinbutton',{name:'Custos fixos mensais (R$)',exact:true}).waitFor({state:'visible'});
  assert.equal(await daily.getByRole('button',{name:'Calcular diária',exact:true}).isEnabled(),activeJs);
  assert.equal(await daily.locator('#diaria-sem-calculo').isVisible(),!activeJs);
  assert(await page.locator('#resultado').isHidden(), 'opening the calculator never calculates or sends');
  const estimateOccupancy = daily.getByRole('spinbutton',{name:'Ocupação esperada (%)',exact:true});
  await estimateOccupancy.fill('42');
  if (activeJs) await daily.getByRole('button',{name:'Calcular diária',exact:true}).press('Enter');
  const savedRate = page.locator('#resultado');
  if (activeJs) await savedRate.waitFor({state:'visible'});
  const savedRateText = await savedRate.textContent();
  const observed = page.getByRole('link',{name:'Calcule a ocupação observada da mesma acomodação (abre em nova aba)',exact:true});
  assert.equal(await observed.getAttribute('href'), occupationPath);
  assert.equal(await observed.getAttribute('target'), '_blank');
  assert.equal(await observed.getAttribute('rel'), 'noopener noreferrer');
  assert.match(await observed.locator('xpath=..').innerText(), /Um mês isolado não representa o ano, e nenhum valor é transferido/);
  const [calendar] = await Promise.all([page.waitForEvent('popup'), observed.press('Enter')]);
  try {
    await calendar.waitForURL(origin + occupationPath);
    const occupancyForm = calendar.locator('#ocupacao-do-periodo:target #form-ocupacao-periodo');
    await occupancyForm.waitFor({state:'visible'});
    // Confirm the native fragment landing before an interaction can scroll it into view.
    const periodHeading = calendar.getByRole('heading',{name:'Qual foi a ocupação do período?',exact:true});
    const readOccupancyGeometry = () => periodHeading.evaluate(el => {
      const box = el.getBoundingClientRect();
      const header = document.querySelector('.pd-site-header');
      const sticky = header && ['fixed','sticky'].includes(getComputedStyle(header).position);
      return {top:box.top,bottom:box.bottom,viewport:innerHeight,
        headerBottom:sticky ? header.getBoundingClientRect().bottom : 0,
        focused:el.closest('section')===document.activeElement};
    });
    const headingVisible = g => g.focused && g.top >= g.headerBottom && g.top <= 150 && g.bottom <= g.viewport;
    let bounds = await readOccupancyGeometry();
    const deadline = Date.now() + 3000;
    while (!headingVisible(bounds) && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve,50));
      bounds = await readOccupancyGeometry();
    }
    assert(headingVisible(bounds), `Ocupação abaixo do cabeçalho em ${width}px (JS: ${activeJs}): ${JSON.stringify(bounds)}`);
    await calendar.keyboard.press('Tab');
    const help = calendar.getByRole('link',{name:'Veja quais noites entram na taxa de ocupação',exact:true});
    assert(await help.evaluate(el=>el===document.activeElement), 'first Tab after the occupancy heading reaches the existing calendar help');
    console.log(`${width}px: foco na ocupação; título y=${Math.round(bounds.top)}, cabeçalho termina em y=${Math.round(bounds.headerBottom)}; próximo Tab no guia (JS: ${activeJs})`);
    assert.deepEqual(await occupancyForm.locator('input').evaluateAll(inputs=>inputs.map(input=>input.value)), ['', '', '']);
    assert.equal(new URL(calendar.url()).search, '');
    assert(await calendar.evaluate(()=>window.opener===null && !document.referrer));
  } finally { await calendar.close(); }
  await page.bringToFront();
  assert.equal(await estimateOccupancy.inputValue(), '42');
  assert.equal(await savedRate.textContent(), savedRateText);
  assert.equal(await savedRate.isVisible(), activeJs);
  assert(await observed.evaluate(el=>el===document.activeElement), 'returning keeps the keyboard on the original link');
  const dailyNext = page.locator('nav[aria-labelledby="proximos-passos-temporada"]');
  assert.match(await dailyNext.innerText(), /Os dados não passam automaticamente entre as ferramentas/);
  await followTopicWithKeyboard(page, dailyNext.getByRole('link',{name:'Projetar receita, despesas e retorno anual',exact:true}), '/apps/simulador-roi-temporada/', 'diária → ROI anual');
  await page.getByRole('heading',{name:'Monte seu cenário',exact:true}).waitFor({state:'visible'});
  assert(await page.locator('#result').isHidden(), 'the next tool opens without running a calculation');
  await noOverflow(page, 'ROI after opening daily-rate calculator ' + width);
  console.log(`${width}px: home → Diária → ROI por teclado (JS ${activeJs}); sem preencher, calcular ou enviar`);
  await page.goto(origin + '/');
  if ((await more.getAttribute('open')) === null) await more.locator('summary').press('Enter');
  const splitGroupPath = '/cases/rede-aplicativos-praia-digital.html#grupo-em-duas-categorias';
  const splitGroupLink = seasonalGroup.getByRole('link', {name:'Veja o exercício fictício de confirmação por categoria',exact:true});
  const occupancyCorrection = seasonalGroup.getByRole('link', {name:'Veja como corrigir o preenchimento',exact:true});
  await occupancyCorrection.focus();
  await page.keyboard.press('Tab');
  assert(await splitGroupLink.evaluate(a => a === document.activeElement), 'the new group exercise follows the original seasonal tools');
  await followTopicWithKeyboard(page, splitGroupLink, splitGroupPath, 'home → confirmação fictícia por categoria');
  const splitTitle = page.locator('h3#grupo-em-duas-categorias:target');
  assert.equal(await splitTitle.innerText(), 'Um grupo dividido entre apartamentos e chalés');
  assert.match(await splitTitle.locator('xpath=following-sibling::p[1]').innerText(), /Exercício fictício.*uma confirmação não vale para o grupo todo/i);
  await noOverflow(page, 'exercício de confirmação por categoria ' + width);

  await page.goto(origin + '/');
  if ((await more.getAttribute('open')) === null) await more.locator('summary').press('Enter');
  const lodgingGuideLink = seasonalGroup.getByRole('link', {name:'organize as fichas por categoria de acomodação',exact:true});
  assert.equal(await page.locator('a[href="' + lodgingGuidePath + '"]').count(), 1);
  await splitGroupLink.focus();
  await page.keyboard.press('Tab');
  assert(await lodgingGuideLink.evaluate(a => a === document.activeElement), 'the listing guide follows the reservation exercise by keyboard');
  await followTopicWithKeyboard(page, lodgingGuideLink, lodgingGuidePath, 'home → ficha por categoria de acomodação');
  const lodgingGuide = page.locator('section[aria-labelledby="ficha-por-acomodacao"]');
  const lodgingHeading = lodgingGuide.locator('h2#ficha-por-acomodacao:target');
  await lodgingHeading.waitFor({state:'visible'});
  assert.equal(await lodgingHeading.innerText(), 'Pousadas: uma ficha por categoria de acomodação');
  const measureLodging = () => lodgingHeading.evaluate(heading => {
    const rect = heading.getBoundingClientRect();
    const nav = document.querySelector('.pd-site-header');
    return {top:rect.top,bottom:rect.bottom,navBottom:nav?.getBoundingClientRect().bottom ?? 0,height:innerHeight};
  });
  const visibleLodging = (d) => d.top >= Math.max(0, d.navBottom) - 1 && d.bottom <= d.height + 1;
  let lodgingLayout = await measureLodging();
  for (let attempts = 0; !visibleLodging(lodgingLayout) && attempts < 15; attempts++) {
    await new Promise(resolve => setTimeout(resolve, 100));
    lodgingLayout = await measureLodging();
  }
  assert(visibleLodging(lodgingLayout), 'lodging heading must be in the viewport below the shared menu: ' + JSON.stringify(lodgingLayout));
  for (const [name, target] of [
    ['Oficina de IA:', '/apps/oficina-ia-imobiliaria/'],
    ['Revisor de anúncios:', '/apps/revisor-anuncios/'],
    ['Relatório do imóvel:', '/apps/relatorio-imovel/'],
  ]) {
    assert.equal(await lodgingGuide.getByRole('link', {name,exact:true}).getAttribute('href'), target);
  }
  await noOverflow(page, 'ficha por categoria de acomodação ' + width);
  console.log(`${width}px: home → ficha por categoria por teclado (JS ${activeJs}); sem preencher ou enviar`);

  await page.goto(origin + '/');
  if ((await more.getAttribute('open')) === null) await more.locator('summary').press('Enter');
  const listingModeLink = seasonalGroup.getByRole('link', {name:'Confira se é mensal ou por diária',exact:true});
  assert.equal(await page.locator('a[href="' + listingModePath + '"]').count(), 1);
  await lodgingGuideLink.focus();
  await page.keyboard.press('Tab');
  assert(await listingModeLink.evaluate(el => el === document.activeElement), 'the pricing-mode example follows the lodging guide');
  await noOverflow(page, 'home listing mode example ' + width);
  await followTopicWithKeyboard(page, listingModeLink, listingModePath, 'home → vitrine e ficha com modalidades diferentes');
  const modeTitle = page.locator('h3#modalidade-vitrine-ficha:target');
  await modeTitle.waitFor({state:'visible'});
  assert.equal(await modeTitle.innerText(), 'Quando a vitrine e a ficha indicam modalidades diferentes');
  const modeBelowMenu = () => modeTitle.evaluate(el => {
    const rect = el.getBoundingClientRect();
    const nav = document.querySelector('.pd-site-header');
    return nav && rect.top >= nav.getBoundingClientRect().bottom - 1 && rect.bottom <= innerHeight + 1;
  });
  let modeVisible = await modeBelowMenu();
  for (let attempts = 0; !modeVisible && attempts < 15; attempts++) {
    await new Promise(resolve => setTimeout(resolve, 100));
    modeVisible = await modeBelowMenu();
  }
  assert(modeVisible, 'the real article title is visible below the menu after opening the new home link');
  const modeExample = modeTitle.locator('xpath=following-sibling::p[1]');
  assert.match(await modeExample.innerText(), /Exemplo fictício:.*cobrança mensal.*temporada por diária.*fonte e a data.*não lê a vitrine nem valida a oferta/s);
  const modeToRevisor = modeExample.getByRole('link', {name:'Revisor para comparar as modalidades informadas',exact:true});
  assert.equal(await modeToRevisor.getAttribute('href'), '/apps/revisor-anuncios/#input-heading');
  await page.keyboard.press('Tab');
  assert(await modeToRevisor.evaluate(el => el === document.activeElement), 'Tab reaches the correct Revisor option');
  await noOverflow(page, 'article listing mode example ' + width);
  console.log(`${width}px: home → vitrine mensal × ficha por diária, teclado (JS ${activeJs})`);
  const districtExamplePath = '/blog/uma-ficha-tres-anuncios-imobiliarios.html#bairro-divergente-locacao-anual';
  await page.goto(origin + districtExamplePath);
  const districtHeading = page.locator('h3#bairro-divergente-locacao-anual:target');
  await districtHeading.waitFor({state:'visible'});
  assert.equal(await districtHeading.innerText(), 'Exemplo fictício: o título e a ficha indicam bairros diferentes');
  const districtAnnualSection = page.locator('section[aria-labelledby="versao-2-locacao-mensal"]');
  const districtCopy = districtHeading.locator('xpath=following-sibling::p[1]');
  assert.match(await districtCopy.innerText(), /locação anual.*FICT-02.*Bairro A.*Bairro B.*pendente.*não escolha automaticamente/s);
  const districtReport = districtAnnualSection.getByRole('link', {name:'Registre a dúvida nos campos de evidências do Relatório do imóvel', exact:true});
  assert.match(await districtReport.locator('xpath=..').innerText(), /manualmente.*não transfere dados nem envia mensagens/s);
  await page.keyboard.press('Tab');
  assert(await districtReport.evaluate(el => el === document.activeElement), 'Tab reaches the report from the district example');
  await noOverflow(page, 'district discrepancy example ' + width);
  await followTopicWithKeyboard(page, districtReport, '/apps/relatorio-imovel/#evidencias-da-visita', 'bairro divergente → campos de evidências do Relatório');
  const districtEvidence = page.locator('fieldset#evidencias-da-visita:target');
  const pendingDistrict = districtEvidence.getByLabel('Pontos a confirmar', {exact:true});
  await pendingDistrict.waitFor({state:'visible'});
  assert.equal(await pendingDistrict.inputValue(), '');
  assert.equal(await pendingDistrict.isEnabled(), activeJs);
  console.log(`${width}px: bairro divergente → Relatório por teclado (JS ${activeJs}); nada transferido`);
  await page.goto(origin + '/');
  if ((await more.getAttribute('open')) === null) await more.locator('summary').press('Enter');
  const languageLink = seasonalGroup.getByRole('link', {name:'veja como conferir instruções de entrada do anúncio em dois idiomas', exact:true});
  await listingModeLink.focus();
  await page.keyboard.press('Tab');
  assert(await languageLink.evaluate(el => el === document.activeElement), 'the languages example follows the existing pricing-mode example');
  await followTopicWithKeyboard(page, languageLink, languagesPath, 'home → conferência de entrada em dois idiomas');
  const languages = page.locator('#conferencia-reservas:target');
  const languageTitle = languages.getByRole('heading', {name:'Confira uma categoria no site e no canal de reservas', exact:true});
  await languageTitle.waitFor({state:'visible'});
  const measureLanguage = () => languageTitle.evaluate(el => {
    const rect = el.getBoundingClientRect();
    const menu = document.querySelector('.pd-site-header')?.getBoundingClientRect().bottom ?? 0;
    return {top:rect.top,bottom:rect.bottom,menu,height:innerHeight};
  });
  const languageVisible = d => d.top >= Math.max(0, d.menu) - 1 && d.bottom <= d.height + 1;
  let languageLayout = await measureLanguage();
  for (let i = 0; !languageVisible(languageLayout) && i < 15; i++) {
    await new Promise(resolve => setTimeout(resolve, 100));
    languageLayout = await measureLanguage();
  }
  assert(languageVisible(languageLayout), 'languages guide heading below menu: ' + JSON.stringify(languageLayout));
  assert(await languages.evaluate(el => el === document.activeElement), 'keyboard focus reaches the guide section');
  const languageExample = languages.locator('p').filter({hasText:'Exemplo fictício: a forma de entrada difere entre idiomas.'});
  assert.match(await languageExample.innerText(), /português.*chave na recepção.*inglês.*entrada autônoma.*não traduz nem detecta/);
  await noOverflow(page, 'instruções de entrada entre idiomas no Guia ' + width);
  console.log(`PASS: ${width}px — home → exercício de entrada em dois idiomas, teclado (JS ${activeJs ? 'on' : 'off'})`);
  await page.goto(origin + '/');
  if ((await more.getAttribute('open')) === null) await more.locator('summary').press('Enter');
  const optionalLink = seasonalGroup.getByRole('link', {name:'Veja o exemplo fictício da lavanderia confirmada e da retirada de roupas pendente', exact:true});
  await languageLink.focus();
  await page.keyboard.press('Tab');
  assert(await optionalLink.evaluate(el => el === document.activeElement), 'the optional-service example follows the languages example');
  await followTopicWithKeyboard(page, optionalLink, optionalServicePath, 'home → comodidade confirmada e serviço opcional pendente');
  const services = page.locator('#reservas-separadas:target');
  const servicesTitle = services.getByRole('heading', {name:'Quem confirma cada parte da viagem?', exact:true});
  await servicesTitle.waitFor({state:'visible'});
  const measureServices = () => servicesTitle.evaluate(el => {
    const rect = el.getBoundingClientRect();
    const menu = document.querySelector('.pd-site-header')?.getBoundingClientRect().bottom ?? 0;
    return {top:rect.top,bottom:rect.bottom,menu,height:innerHeight};
  });
  const servicesVisible = d => d.top >= Math.max(0, d.menu) - 1 && d.bottom <= d.height + 1;
  let servicesLayout = await measureServices();
  for (let i = 0; !servicesVisible(servicesLayout) && i < 15; i++) {
    await new Promise(resolve => setTimeout(resolve, 100));
    servicesLayout = await measureServices();
  }
  assert(servicesVisible(servicesLayout), 'service guide heading below menu: ' + JSON.stringify(servicesLayout));
  assert(await services.evaluate(el => el === document.activeElement), 'keyboard focus reaches the service guide section');
  const serviceExample = services.locator('p').filter({hasText:'Exemplo fictício: lavanderia confirmada, retirada de roupas pendente.'});
  assert.match(await serviceExample.innerText(), /lavanderia compartilhada.*prestador independente é opcional.*ainda não foi confirmada.*Não anuncie a retirada como incluída.*nem transferem dados/);
  const sheet = services.getByRole('link', {name:'ficha de acomodação em texto', exact:true});
  await page.keyboard.press('Tab');
  assert(await sheet.evaluate(el => el === document.activeElement), 'first Tab reaches existing TXT link without downloading');
  await noOverflow(page, 'serviço independente pendente no Guia ' + width);
  console.log(`PASS: ${width}px — home → exemplo de lavanderia e serviço pendente por teclado (JS ${activeJs ? 'on' : 'off'})`);
  await page.goto(origin + '/');
  if ((await more.getAttribute('open')) === null) await more.locator('summary').press('Enter');
  const twoMonthsPath = '/cases/rede-aplicativos-praia-digital.html#alta-e-baixa-temporada';
  const twoMonths = seasonalGroup.getByRole('link', {name:'Experimente variar de 18 para 6 noites ocupadas',exact:true});
  const monthlyComparison = seasonalGroup.getByRole('link', {name:'compare temporada e aluguel anual',exact:true});
  const annualAdrExample = seasonalGroup.getByRole('link', {name:'passo a passo para levar a diária média ao Simulador de ROI',exact:true});
  assert.equal(await annualAdrExample.getAttribute('href'), annualAdrExamplePath);
  await monthlyComparison.focus();
  await page.keyboard.press('Tab');
  assert(await annualAdrExample.evaluate(a => a === document.activeElement), 'the ADR example follows the direct comparison link');
  await page.keyboard.press('Tab');
  assert(await twoMonths.evaluate(a => a === document.activeElement), 'the two-month exercise remains a separate keyboard stop');
  assert.equal(await page.locator('a[href="' + twoMonthsPath + '"]').count(), 1);
  assert.match(await twoMonths.locator('xpath=..').innerText(), /18 para 6 noites.*exemplos fictícios, não uma previsão/s);
  const monthlyOccupancyCaseLink = seasonalGroup.getByRole('link', {name:'atalho do comparador para a ocupação do período',exact:true});
  assert.equal(await page.locator('a[href="' + monthlyOccupancyCasePath + '"]').count(), 1);
  await page.keyboard.press('Tab');
  assert(await monthlyOccupancyCaseLink.evaluate(el => el === document.activeElement), 'the occupancy case follows the two-month exercise');
  await followTopicWithKeyboard(page, monthlyOccupancyCaseLink, monthlyOccupancyCasePath, 'home → caso de ocupação do comparador');
  const occupancyCase = page.locator('section[aria-labelledby="caso-comparacao-mensal-ocupacao"]');
  await occupancyCase.locator('h2#caso-comparacao-mensal-ocupacao:target:focus').waitFor({state:'visible'});
  const fromCaseToApp = occupancyCase.getByRole('link',{name:'Comparador Temporada ou Aluguel Anual',exact:true});
  await page.keyboard.press('Tab');
  assert(await fromCaseToApp.evaluate(el => el === document.activeElement), 'the next Tab reaches the comparator');
  await noOverflow(page, 'cartão do caso de ocupação ' + width);
  await followTopicWithKeyboard(page, fromCaseToApp, '/apps/temporada-ou-anual/', 'caso de ocupação → comparador');
  await page.getByRole('heading',{level:1,name:/Temporada ou Aluguel Anual/}).waitFor({state:'visible'});
  assert.equal(await page.getByRole('link',{name:'Confira a ocupação observada na Central PriceLabs (abre em nova aba)',exact:true}).getAttribute('href'), occupationPath);
  console.log(`PASS: ${width}px — home → caso de ocupação → comparador (JS ${activeJs})`);
  await page.goto(origin + '/');
  if ((await more.getAttribute('open')) === null) await more.locator('summary').press('Enter');
  await followTopicWithKeyboard(page, twoMonths, twoMonthsPath, 'home → exercício de duas ocupações');
  const exercise = page.locator('section[aria-labelledby="alta-e-baixa-temporada"]');
  await exercise.locator('h2#alta-e-baixa-temporada:target').waitFor({state:'visible'});
  assert.match(await exercise.innerText(), /Exercício fictício.+25 noites disponíveis em cada um.+altere apenas.+18 noites ocupadas e depois com 6/s);
  assert.equal(await exercise.getByRole('link',{name:'Simulador de ROI anual',exact:true}).getAttribute('href'), '/apps/simulador-roi-temporada/#roi-form-title');
  assert.match(await exercise.innerText(), /outra aba sem fechar a projeção nem transferir valores.+proposta real e datada.+Dois meses não representam o ano inteiro/s);
  const exerciseApp = exercise.getByRole('link', {name:'Temporada ou aluguel anual',exact:true});
  await followTopicWithKeyboard(page, exerciseApp, '/apps/temporada-ou-anual/', 'exercício → comparação mensal');
  const monthlyResult = page.locator('#res');
  if (activeJs) {
    const saldo = [];
    for (const nights of [18, 6]) {
      await page.locator('#noites').fill(String(nights));
      await page.getByRole('button', {name:'Comparar modelos',exact:true}).press('Enter');
      await monthlyResult.waitFor({state:'visible'});
      saldo.push([await page.locator('#lt').innerText(), await page.locator('#la').innerText()]);
    }
    assert.notEqual(saldo[0][0], saldo[1][0], 'the two occupancy samples change the seasonal balance');
    assert.equal(saldo[0][1], saldo[1][1], 'the annual-contract monthly balance is unchanged');
  } else {
    assert(await monthlyResult.isHidden());
    assert(await page.locator('#calcular').isDisabled());
  }
  await page.goto(origin + '/');
  if ((await more.getAttribute('open')) === null) await more.locator('summary').press('Enter');
  const comparisonCatalogPath = '/apps/?objetivo=comparar#grupo-comparar';
  const comparisonCatalogLink = seasonalGroup.getByRole('link', {name:'veja as ferramentas de comparação',exact:true});
  await followTopicWithKeyboard(page, comparisonCatalogLink, comparisonCatalogPath, 'home → aplicativos para comparar');
  const comparisonHeading = page.locator('h2#grupo-comparar:target');
  assert.equal(await comparisonHeading.innerText(), 'Comparar cenários');
  const assertComparison = async (checkFocus) => {
    await page.waitForFunction(focus => {
      const heading = document.querySelector('h2#grupo-comparar:target');
      if (!heading || (focus && document.activeElement !== heading)) return false;
      const rect = heading.getBoundingClientRect();
      const header = document.querySelector('.pd-site-header');
      const stickyBottom = header && ['sticky', 'fixed'].includes(getComputedStyle(header).position)
        ? header.getBoundingClientRect().bottom : 0;
      return rect.top >= Math.max(0, stickyBottom) - 1 && rect.bottom <= innerHeight;
    }, checkFocus);
    const cards = page.locator('#catalogo-apps .pd-catalog-group .card:visible');
    assert.equal(await cards.count(), activeJs ? 5 : 16);
    assert.equal(await page.locator('section[aria-labelledby="grupo-comparar"] .card:visible').count(), 5);
    if (activeJs) assert.equal(await page.locator('#app-goal').inputValue(), 'grupo-comparar');
    else assert(await page.locator('#catalog-search-form').isHidden());
  };
  await assertComparison(true);
  await page.keyboard.press('Tab');
  assert(await page.locator('section[aria-labelledby="grupo-comparar"] .card').first().evaluate(el => el === document.activeElement));
  await page.reload();
  await page.waitForURL(origin + comparisonCatalogPath);
  await assertComparison(false);
  if (activeJs) {
    await page.locator('#app-goal').selectOption('grupo-planejar');
    await page.waitForURL(origin + '/apps/?objetivo=planejar#buscar-apps');
    assert.equal(await page.locator('#catalogo-apps .pd-catalog-group .card:visible').count(), 6);
  }
  await page.goto(origin + '/');
  if ((await more.getAttribute('open')) === null) await more.locator('summary').press('Enter');
  const roiPath = '/apps/simulador-roi-temporada/#roi-form-title';
  const annual = seasonalGroup.getByRole('link', {name:'simule o retorno com suas próprias premissas',exact:true});
  assert.equal(await page.locator('a[href="' + roiPath + '"]').count(), 1);
  assert.match(await annual.locator('xpath=..').innerText(), /No simulador, compare o saldo de um mesmo mês nas duas modalidades em outra aba, sem fechar a projeção nem transferir valores\. Dois meses não representam o ano inteiro/);
  await link.focus();
  await page.keyboard.press('Tab');
  assert(await estimate.evaluate(el=>el===document.activeElement), 'the daily-rate estimate follows the monthly example');
  await page.keyboard.press('Tab');
  assert(await annual.evaluate(el=>el===document.activeElement), 'annual ROI follows the daily-rate estimate');
  await followTopicWithKeyboard(page, annual, roiPath, 'home → cenário anual de temporada');
  const roiHeading = page.locator('#roi-form-title:target');
  await roiHeading.waitFor({state:'visible'});
  assert.equal(await roiHeading.innerText(), 'Monte seu cenário');
  const readRoiTarget = () => roiHeading.evaluate(el => {
    const rect = el.getBoundingClientRect();
    const header = document.querySelector('.pd-site-header');
    const offset = header && ['sticky', 'fixed'].includes(getComputedStyle(header).position)
      ? header.getBoundingClientRect().bottom : 0;
    return {top: rect.top, bottom: rect.bottom, offset, height: innerHeight,
      focused: el === document.activeElement, margin: parseFloat(getComputedStyle(el).scrollMarginTop)};
  });
  const roiTargetReady = ({top, bottom, offset, height, focused, margin}) => focused && margin > 0 && top >= offset - 1 && bottom <= height;
  let roiTarget = await readRoiTarget();
  const roiDeadline = Date.now() + 3000;
  while (!roiTargetReady(roiTarget) && Date.now() < roiDeadline) {
    await new Promise(resolve => setTimeout(resolve, 50));
    roiTarget = await readRoiTarget();
  }
  assert(roiTargetReady(roiTarget), `ROI heading not focused or obscured at ${width}px (JS: ${activeJs}): ${JSON.stringify(roiTarget)}`);
  await page.keyboard.press('Tab');
  assert(await page.locator('#roi-form #valor').evaluate(el => el === document.activeElement), 'the first Tab from the ROI heading reaches the first form field');
  const annualInputs = page.locator('#roi-form');
  for (const label of ['Noites disponíveis por ano', 'Ocupação das noites disponíveis (%)']) {
    const input = annualInputs.getByLabel(label, {exact:true});
    assert.equal(await input.inputValue(), await input.getAttribute('value'), 'no monthly example values are transferred');
  }
  const annualSubmit = annualInputs.getByRole('button', {name:'Calcular rentabilidade',exact:true});
  const annualResult = page.locator('#result');
  const annualOccupation = annualInputs.getByLabel('Ocupação das noites disponíveis (%)',{exact:true});
  await annualOccupation.fill('42');
  await annualInputs.locator('#noites').fill('137');
  await annualInputs.locator('#adr').fill('410');
  if (activeJs) {
    await annualSubmit.press('Enter');
    await annualResult.waitFor({state:'visible'});
  } else {
    assert(await annualSubmit.isDisabled());
    assert(await annualResult.isHidden());
  }
  const previousResult = await annualResult.textContent();
  const scenarioInputs = annualInputs.locator('input, select');
  const annualSnapshot = await scenarioInputs.evaluateAll(fields=>fields.map(field=>field.value));
  const periodHelp = page.locator('#ocup-help');
  const openPeriod = periodHelp.getByRole('link',{name:'calcule a ocupação pela agenda da acomodação (abre em nova aba)',exact:true});
  assert.equal(await annualInputs.locator('a[href="'+occupationPath+'"]').count(),1);
  assert.equal(await openPeriod.getAttribute('href'),occupationPath);
  assert.equal(await openPeriod.getAttribute('target'),'_blank');
  assert.equal(await openPeriod.getAttribute('rel'),'noopener noreferrer');
  assert.match(await periodHelp.innerText(), /Seu cenário fica nesta aba\. Um período isolado não representa o ano, e nenhum dado é transferido/);
  await annualOccupation.focus();
  await page.keyboard.press('Tab');
  assert.equal(await openPeriod.evaluate(el=>el===document.activeElement),true);
  const [roiPeriod] = await Promise.all([page.waitForEvent('popup'),page.keyboard.press('Enter')]);
  try {
    await roiPeriod.waitForURL(origin + occupationPath);
    const periodForm = roiPeriod.locator('#ocupacao-do-periodo:target');
    await periodForm.getByRole('heading',{name:'Qual foi a ocupação do período?',exact:true}).waitFor({state:'visible'});
    assert.equal(new URL(roiPeriod.url()).search,'');
    assert.equal(await roiPeriod.evaluate(()=>window.opener===null),true);
    for (const id of ['periodo-total','periodo-bloqueadas','periodo-reservadas']) {
      assert.equal(await periodForm.locator('#'+id).inputValue(),'','ROI values must not prefill PriceLabs');
    }
    if(activeJs) {
      for (const [id,value] of [['periodo-total','20'],['periodo-bloqueadas','5'],['periodo-reservadas','3']]) {
        await periodForm.locator('#'+id).fill(value);
      }
      await periodForm.getByRole('button',{name:'Calcular ocupação do período',exact:true}).press('Enter');
      assert.match(await periodForm.locator('#periodo-resultado').innerText(), /Ocupação do período: 20%/);
    }
    assert.equal(page.url(),origin+roiPath);
    assert.deepEqual(await scenarioInputs.evaluateAll(fields=>fields.map(field=>field.value)),annualSnapshot);
    assert.equal(await annualResult.textContent(),previousResult);
  } finally { await roiPeriod.close(); }
  assert.equal(page.url(),origin+roiPath);
  assert.deepEqual(await scenarioInputs.evaluateAll(fields=>fields.map(field=>field.value)),annualSnapshot);
  if (activeJs) assert(await annualResult.isVisible());
  else assert(await annualResult.isHidden());
  console.log('ROI → PriceLabs protected handoff passed at '+width+'px (JS '+activeJs+'): no transfer, scenario and result retained');
  {
    const destination = '/apps/temporada-ou-anual/#tool-main';
    const nextSteps = page.locator('section[aria-labelledby="roi-next-title"]');
    const compare = nextSteps.getByRole('link',{name:'Compare um mês de temporada com aluguel anual (abre em nova aba)',exact:true});
    assert.equal(await compare.getAttribute('href'),destination);
    assert.equal(await compare.getAttribute('target'),'_blank');
    assert.equal(await compare.getAttribute('rel'),'noopener noreferrer');
    assert.match(await compare.locator('..').innerText(), /Seu cenário anual fica nesta aba; nenhum valor é transferido.+no mês escolhido, não o percentual/);
    await nextSteps.getByRole('link',{name:'Qual diária cobre meus custos?',exact:true}).focus();
    await page.keyboard.press('Tab');
    assert(await compare.evaluate(el=>el===document.activeElement));
    const [month] = await Promise.all([page.waitForEvent('popup'),page.keyboard.press('Enter')]);
    try {
      await month.waitForURL(origin+destination);
      await month.locator('main#tool-main:target:focus').waitFor({state:'visible'});
      const main = month.locator('main#tool-main:target');
      const firstInput = main.getByRole('spinbutton',{name:'Valor de referência do imóvel (R$)',exact:true});
      await firstInput.waitFor({state:'visible'});
      assert.equal(new URL(month.url()).search,'');
      assert(await month.evaluate(()=>window.opener===null && document.referrer===''));
      for (const field of await main.locator('#rental-comparison-form input').all()) {
        assert.equal(await field.inputValue(),await field.getAttribute('value'),'monthly form keeps its own initial inputs');
      }
      assert(await main.locator('#res').isHidden());
      await month.keyboard.press('Tab');
      assert(await firstInput.evaluate(el=>{
        const rect=el.getBoundingClientRect();
        const header=document.querySelector('.pd-site-header').getBoundingClientRect();
        return document.activeElement===el && rect.top>=header.bottom-1 && rect.bottom<=innerHeight+1;
      }));
      await noOverflow(month,'ROI → comparação de um mês '+width);
    } finally {
      await month.close();
    }
    await page.bringToFront();
    assert.equal(page.url(),origin+roiPath);
    assert.deepEqual(await scenarioInputs.evaluateAll(fields=>fields.map(field=>field.value)),annualSnapshot);
    assert.equal(await annualResult.textContent(),previousResult);
    assert.equal(await annualResult.isVisible(),activeJs);
    assert(await compare.evaluate(el=>el===document.activeElement));
    console.log(`${width}px: Home → ROI → comparação mensal em aba protegida, sem transferência (JS ${activeJs})`);
  }

  await noOverflow(page, 'ROI anual a partir da home ' + width);
  console.log(`${width}px: home → formulário de ROI anual por teclado (JS ${activeJs})`);
  await page.goto(origin + '/');
  if ((await more.getAttribute('open')) === null) await more.locator('summary').press('Enter');
  const occupation = seasonalGroup.getByRole('link', {name:'Calcule a ocupação de um imóvel no período',exact:true});
  await followTopicWithKeyboard(page, occupation, occupationPath, 'home → ocupação do período');
  const occupancyForm = page.locator('#ocupacao-do-periodo:target');
  await occupancyForm.getByRole('heading', {name:'Qual foi a ocupação do período?',exact:true}).waitFor({state:'visible'});
  for (const label of ['Noites do período', 'Noites bloqueadas', 'Noites reservadas']) {
    assert(await occupancyForm.getByLabel(label, {exact:true}).isVisible());
  }
  await noOverflow(page, 'ocupação do período ' + width);
  await page.goto(origin + '/');
  if ((await more.getAttribute('open')) === null) await more.locator('summary').press('Enter');
  const rental = more.getByRole('link', {name:'compare temporada e aluguel anual',exact:true});
  const rentalPath = '/apps/temporada-ou-anual/#pd-app-title';
  assert.match(await rental.locator('xpath=..').innerText(), /Para um mesmo mês hipotético, compare temporada e aluguel anual/);
  await followTopicWithKeyboard(page, rental, rentalPath, 'home → temporada ou aluguel anual');
  const rentalHeading = page.locator('h1#pd-app-title:target');
  await rentalHeading.waitFor({state:'visible'});
  assert.match(await rentalHeading.innerText(), /Temporada ou Aluguel Anual/);
  assert.equal(await page.locator('#rental-comparison-form label[for="anual"]').innerText(), 'Receita bruta do contrato anual neste mês (R$)');
  let gross = 0, sold = 0;
  const amount = text => Number(text.replace(/[^\d,]/g, '').replace(',', '.'));
  if (activeJs) {
    for (const [nights, diary] of [[2, 100], [6, 500]]) {
      await page.locator('#diaria').fill(String(diary));
      await page.locator('#noites').fill(String(nights));
      await page.getByRole('button', {name:'Comparar modelos',exact:true}).press('Enter');
      await page.locator('#bt').waitFor({state:'visible'});
      gross += amount(await page.locator('#bt').innerText());
      sold += nights;
    }
    assert.equal(gross, 3200);
  }
  const reportPath = '/apps/relatorio-imovel/#evidencias-da-visita';
  const reportLink = page.getByRole('link', {name:'Abra Evidências e encaminhamento no Relatório do imóvel (abre em nova aba)',exact:true});
  assert.equal(await page.locator('a[href="' + reportPath + '"]').count(), 1);
  assert.equal(await reportLink.getAttribute('href'), reportPath);
  assert.equal(await reportLink.getAttribute('target'), '_blank');
  assert.equal(await reportLink.getAttribute('rel'), 'noopener noreferrer');
  assert.match(await reportLink.locator('xpath=..').innerText(), /fonte e a data.*Pontos a confirmar.*nenhum dado é transferido/s);
  const before = await page.locator('#noites').inputValue();
  const [report] = await Promise.all([page.waitForEvent('popup'), reportLink.press('Enter')]);
  try {
    await report.waitForURL(origin + reportPath);
    const fields = report.locator('fieldset#evidencias-da-visita:target');
    await fields.getByText('Evidências e encaminhamento',{exact:true}).waitFor({state:'visible'});
    for (const name of ['Fontes e datas de confirmação', 'Pontos a confirmar']) {
      assert.equal(await fields.getByLabel(name,{exact:true}).inputValue(), '', 'no values passed from the comparison');
    }
    assert.equal(page.url(), origin + rentalPath);
    assert.equal(await page.locator('#noites').inputValue(), before);
    if (activeJs) assert.equal(amount(await page.locator('#bt').innerText()), 3000, 'comparison result preserved');
    else assert(await page.locator('#res').isHidden());
  } finally { await report.close(); }
  const rulePath = '/apps/guia-de-uso.html#temporada-a-confirmar';
  const ruleLink = page.getByRole('link',{name:'veja como registrar essa pendência (abre em nova aba)', exact:true});
  assert.equal(await page.locator('a[href="' + rulePath + '"]').count(),1);
  assert.equal(await ruleLink.getAttribute('href'),rulePath);
  assert.equal(await ruleLink.getAttribute('target'),'_blank');
  assert.equal(await ruleLink.getAttribute('rel'),'noopener noreferrer');
  assert.match(await ruleLink.locator('xpath=..').innerText(), /regra do condomínio para esta unidade ainda não foi confirmada.*simulação não confirma a permissão.*cenário fica nesta aba.*dados não são transferidos/s);
  const premiseIds = ['diaria','noites','taxa','custos','anual','custosAnual'];
  const premisesBefore = await Promise.all(premiseIds.map(id => page.locator('#'+id).inputValue()));
  const resultBefore = await page.locator('#res').innerText();
  await reportLink.focus();
  await page.keyboard.press('Tab');
  assert(await ruleLink.evaluate(el=>el===document.activeElement));
  await noOverflow(page, 'comparador mensal antes de conferir regra do condomínio ' + width);
  const [ruleGuide] = await Promise.all([page.waitForEvent('popup'),page.keyboard.press('Enter')]);
  try {
    await ruleGuide.waitForURL(origin + rulePath);
    const example = ruleGuide.locator('aside[aria-labelledby="temporada-a-confirmar"]');
    await example.getByRole('heading',{name:'A simulação está pronta, mas a temporada ainda depende de confirmação',exact:true})
      .and(ruleGuide.locator('h3#temporada-a-confirmar:target:focus')).waitFor({state:'visible'});
    assert.match(await example.innerText(), /locação por temporada a confirmar.*Fonte:.*Data:.*Pendência:/s);
    assert.equal(new URL(ruleGuide.url()).search,'');
    assert(await ruleGuide.evaluate(()=>window.opener===null));
    assert.equal(page.url(),origin+rentalPath);
    assert.deepEqual(await Promise.all(premiseIds.map(id => page.locator('#'+id).inputValue())),premisesBefore);
    assert.equal(await page.locator('#res').innerText(),resultBefore);
    assert.equal(await page.locator('#res').isVisible(),activeJs);
    await noOverflow(ruleGuide, 'regra do condomínio ' + width);
  } finally { await ruleGuide.close(); }
  const adrPath = '/apps/simulador-roi-temporada/#adr';
  const adrLink = page.getByRole('link', {name:'Abra o campo Diária média (ADR) no Simulador de ROI (abre em nova aba)',exact:true});
  const method = page.getByRole('heading', {name:'Limitações e próximos passos',exact:true}).locator('xpath=..');
  assert.match(await method.innerText(), /sem a limpeza cobrada à parte.*noites ocupadas.*Não faça a média simples/s);
  assert.equal(await adrLink.count(), 1, 'comparador mensal → diária média anual: unique link');
  assert.equal(await adrLink.getAttribute('href'), adrPath);
  assert.equal(await adrLink.getAttribute('target'), '_blank');
  assert.equal(await adrLink.getAttribute('rel'), 'noopener noreferrer');
  assert.match(await adrLink.locator('xpath=..').innerText(), /comparação mensal fica aberta.*Digite a média.*nenhum valor é transferido/s);
  await ruleLink.focus();
  await page.keyboard.press('Tab');
  assert(await adrLink.evaluate(el => el === document.activeElement), 'the ADR handoff is next in keyboard order');
  const [annualRoi] = await Promise.all([page.waitForEvent('popup'), page.keyboard.press('Enter')]);
  try {
    await annualRoi.waitForURL(origin + adrPath, {waitUntil:'domcontentloaded'});
    const adr = annualRoi.getByLabel('Diária média — ADR (R$)', {exact:true});
    assert(await adr.evaluate(el => el.matches(':target') && el === document.activeElement));
    assert.equal(await adr.inputValue(), await adr.getAttribute('value'), 'the link does not transfer values');
    assert.equal(new URL(annualRoi.url()).search, '');
    assert(await annualRoi.evaluate(() => window.opener === null && document.referrer === ''));
    assert.equal(page.url(), origin + rentalPath);
    assert.deepEqual(await Promise.all(premiseIds.map(id => page.locator('#'+id).inputValue())), premisesBefore);
    assert.equal(await page.locator('#res').innerText(), resultBefore);
    assert.equal(await page.locator('#res').isVisible(), activeJs);
    if (activeJs) {
      // The fictitious year has no other bookings: the two simulated months contribute the eight occupied nights.
      await adr.fill(String(gross / sold));
      await annualRoi.locator('#noites').fill('16');
      await annualRoi.locator('#ocup').fill(String(sold / 16 * 100));
      await annualRoi.getByRole('button', {name:'Calcular rentabilidade',exact:true}).press('Enter');
      await annualRoi.locator('#rBruta').waitFor({state:'visible'});
      assert.equal(amount(await annualRoi.locator('#rBruta').innerText()), gross);
    }
    await noOverflow(annualRoi, 'diária média anual ' + width);
  } finally { await annualRoi.close(); }
  console.log(`${width}px: comparação mensal → diária média em aba protegida, cenário preservado (JS ${activeJs})`);

  const observedCalendarLink = page.getByRole('link', {name:'Confira a ocupação observada na Central PriceLabs (abre em nova aba)',exact:true});
  assert.equal(await observedCalendarLink.getAttribute('href'), occupationPath);
  assert.equal(await observedCalendarLink.getAttribute('target'), '_blank');
  assert.equal(await observedCalendarLink.getAttribute('rel'), 'noopener noreferrer');
  assert.match(await observedCalendarLink.locator('xpath=..').innerText(), /quantidade de noites para o mês hipotético, não a porcentagem.*nenhum dado é transferido/s);
  await adrLink.focus();
  await page.keyboard.press('Tab');
  assert(await observedCalendarLink.evaluate(el => el === document.activeElement), 'the calendar handoff follows the ADR link');
  await noOverflow(page, 'comparador mensal antes de conferir a ocupação observada ' + width);
  const [observedCalendarPopup] = await Promise.all([page.waitForEvent('popup'), page.keyboard.press('Enter')]);
  try {
    await observedCalendarPopup.waitForURL(origin + occupationPath, {waitUntil:'domcontentloaded'});
    const occupancy = observedCalendarPopup.locator('#ocupacao-do-periodo:target');
    await occupancy.getByRole('heading', {name:'Qual foi a ocupação do período?',exact:true}).waitFor({state:'visible'});
    for (const label of ['Noites do período', 'Noites bloqueadas', 'Noites reservadas']) {
      assert.equal(await occupancy.getByLabel(label, {exact:true}).inputValue(), '', 'no values passed from the comparison');
    }
    assert.equal(new URL(observedCalendarPopup.url()).search, '');
    assert(await observedCalendarPopup.evaluate(() => window.opener === null && document.referrer === ''));
    assert.equal(page.url(), origin + rentalPath);
    assert.deepEqual(await Promise.all(premiseIds.map(id => page.locator('#'+id).inputValue())), premisesBefore);
    assert.equal(await page.locator('#res').innerText(), resultBefore);
    assert.equal(await page.locator('#res').isVisible(), activeJs);
    await noOverflow(observedCalendarPopup, 'ocupação observada a partir do comparador ' + width);
  } finally { await observedCalendarPopup.close(); }

  await page.goto(origin + '/');
  await more.locator('summary').press('Enter');
  await followTopicWithKeyboard(page, link, path, 'home → months of seasonality');
  const target = page.locator('#meses-de-temporada:target');
  await target.getByRole('heading', {name:'Separe um mês de alta procura de um mês de baixa',exact:true}).waitFor({state:'visible'});
  assert.equal(await target.locator('a[href="/anfitrioes/central-priceplabs.html#ocupacao-do-periodo"]').count(), 1);
  const seasonalText = await target.innerText();
  assert.match(seasonalText, /não como entrada direta desse cálculo/);
  assert.match(seasonalText, /12 meses da mesma acomodação.*calendário menos os bloqueios.*inclui as noites que foram reservadas.*não há percentual para usar/s);
  assert.match(seasonalText, /Recorte fictício:.*13 de 30 noites, cerca de 43,3%, não 45%.*não para o ano.*em vez de presumir zero.*não transferem valores/s);
  await noOverflow(page, 'guia de ocupação anual ' + width);
  if (!activeJs || width === 390) {
    const centralPath = '/anfitrioes/central-priceplabs.html#ocupacao-do-periodo';
    await followTopicWithKeyboard(page, target.getByRole('link', {name:'calculadora de ocupação do período',exact:true}), centralPath, 'guia de temporada → ocupação');
    const section = page.locator('#ocupacao-do-periodo:target');
    const result = section.locator('#periodo-resultado');
    const submit = section.getByRole('button', {name:'Calcular ocupação do período',exact:true});
    if (activeJs) {
      for (const [blocked, reserved, available, percentage] of [[10, 8, 20, '40%'], [20, 5, 10, '50%']]) {
        await section.getByLabel('Noites do período', {exact:true}).fill('30');
        await section.getByLabel('Noites bloqueadas', {exact:true}).fill(String(blocked));
        await section.getByLabel('Noites reservadas', {exact:true}).fill(String(reserved));
        await submit.press('Enter');
        assert.equal(await result.textContent(), 'Noites disponíveis para venda: ' + available + '. Noites reservadas: ' + reserved + '. Ocupação do período: ' + percentage + '.');
      }
      await section.getByLabel('Noites reservadas', {exact:true}).fill('0');
      await section.getByLabel('Noites bloqueadas', {exact:true}).fill('30');
      await submit.press('Enter');
      assert.match(await result.textContent(), /A ocupação fica sem base de cálculo/);
    } else {
      assert(await submit.isDisabled());
      assert.match(await section.locator('noscript p').innerText(), /subtraia as noites bloqueadas do total.*porcentagem fica indefinida/s);
    }
    await page.goto(origin + path);
    await followTopicWithKeyboard(page, target.getByRole('link', {name:'Simulador de ROI de temporada',exact:true}), '/apps/simulador-roi-temporada/#roi-form-title', 'guia de temporada → ROI anual');
    const annualNights = page.getByLabel('Noites disponíveis por ano', {exact:true});
    const occupancy = page.getByLabel('Ocupação das noites disponíveis (%)', {exact:true});
    assert.equal(await annualNights.inputValue(), await annualNights.getAttribute('value'));
    assert.equal(await occupancy.inputValue(), await occupancy.getAttribute('value'));
    await noOverflow(page, 'ROI anual sem transferência ' + width);
    console.log(width + 'px: home → guia de ocupação → Central e ROI (JS ' + activeJs + ')');
  }
  await page.goto(origin + '/');
  await more.locator('summary').press('Enter');
  const correction = more.getByRole('link', {name:'Veja como corrigir o preenchimento',exact:true});
  await correction.waitFor({state:'visible'});
  const correctionPath = '/cases/rede-aplicativos-praia-digital.html#corrigir-reservas-acima-da-disponibilidade';
  await followTopicWithKeyboard(page, correction, correctionPath, 'home → corrigir alerta de ocupação');
  const example = page.locator('h3#corrigir-reservas-acima-da-disponibilidade:target');
  await page.getByRole('heading', {name:'Como corrigir reservas acima das noites disponíveis',exact:true}).and(example).waitFor({state:'visible'});
  const practice = example.locator('xpath=following-sibling::p[1]');
  assert.match(await practice.innerText(), /Exercício fictício/);
  assert.equal(await practice.getByRole('link').getAttribute('href'), '/anfitrioes/central-priceplabs.html#ocupacao-do-periodo');
  await page.goto(origin + '/');
  await more.locator('summary').press('Enter');
  const viability = seasonalGroup.getByRole('link', {name:'Consulte o guia com um exercício fictício sobre uso próprio ou locação', exact:true});
  const monthly = seasonalGroup.getByRole('link', {name:'compare temporada e aluguel anual', exact:true});
  assert.equal(await viability.getAttribute('href'), viabilityPath);
  await comparisonCatalogLink.focus();
  await page.keyboard.press('Tab');
  assert(await viability.evaluate(el => el === document.activeElement));
  await page.keyboard.press('Tab');
  assert(await monthly.evaluate(el => el === document.activeElement), 'the existing monthly comparator follows the new editorial guide');
  await page.keyboard.press('Shift+Tab');
  assert(await viability.evaluate(el => el === document.activeElement));
  await Promise.all([page.waitForURL(origin + viabilityPath, {waitUntil:'domcontentloaded'}), page.keyboard.press('Enter')]);
  await page.getByRole('heading', {level:1,name:/Análise de viabilidade: comprar para morar ou investir/}).waitFor({state:'visible'});
  const useExample = page.getByRole('heading', {name:'Exercício fictício: o mesmo imóvel para morar ou alugar', exact:true});
  await useExample.waitFor({state:'visible'});
  assert.match(await useExample.locator('xpath=following-sibling::p[1]').innerText(), /Não é um caso de cliente nem uma projeção de mercado/);
  const assumptions = page.getByRole('link', {name:'guia de cálculo de rentabilidade sem promessas',exact:true});
  const assumptionsPath = '/blog/rentabilidade-imoveis-praia-2026.html#premissas';
  await followTopicWithKeyboard(page, assumptions, assumptionsPath, 'guia de viabilidade → premissas');
  await page.locator('#premissas:target').waitFor({state:'visible'});
  console.log(`PASS: ${width}px — home → exercício fictício de uso próprio ou locação → premissas (JS ${activeJs})`);
}

async function occupancyFromHostingTopic(page, width, activeJs = true) {
  const theme = '/temas/airbnb-e-temporada.html';
  const occupancy = '/anfitrioes/central-priceplabs.html#ocupacao-do-periodo';
  await page.goto(origin + '/#temas');
  await followTopicWithKeyboard(page, page.locator('.topic-card[href="' + theme + '"]'), theme, 'Home → Airbnb e temporada ' + width);
  if (width === 320 || (activeJs && [390,1280].includes(width))) {
    const area = page.locator('#central-airbnb-booking');
    const managementPath = '/servicos/gestao-imoveis.html';
    const management = area.getByRole('link',{name:'Veja o escopo da gestão do imóvel e como pedir uma proposta',exact:true});
    const earlier = area.getByRole('link',{name:'Abrir central do proprietário',exact:true});
    const retained = area.getByRole('link',{name:'implantação do Airbnb com treinamento para o proprietário',exact:true});
    assert.equal(await area.locator('a[href="'+managementPath+'"]').count(),1);
    assert.match(await management.locator('xpath=..').innerText(),/delegar reservas e a rotina de chegada e saída dos hóspedes/);
    assert.equal(await retained.getAttribute('href'),'/servicos/implantacao-airbnb.html');
    await earlier.focus();
    await page.keyboard.press('Tab');
    assert(await management.evaluate(el=>el===document.activeElement && el.matches(':focus-visible')));
    await page.keyboard.press('Tab');
    assert(await retained.evaluate(el=>el===document.activeElement));
    await followTopicWithKeyboard(page, management, managementPath, 'temporada → gestão operacional');
    const choice = page.getByRole('region',{name:'Gestão do imóvel ou só revisão do anúncio?',exact:true});
    assert.equal(await choice.getByRole('link',{name:'veja o serviço de anúncios para Airbnb e Booking',exact:true}).getAttribute('href'),'/servicos/anuncios-airbnb-booking.html#entregaveis');
    const draft = choice.getByRole('link',{name:'Pedir proposta de gestão por e-mail',exact:true});
    assert.match(await draft.getAttribute('href'),/^mailto:comercial@praia\.digital\?subject=/);
    await noOverflow(page, 'distinção entre gestão e anúncio ' + width);
    await page.goto(origin + theme,{waitUntil:'domcontentloaded'});
    console.log(`${width}px: home → tema de temporada → gestão operacional sem enviar e-mail (JS ${activeJs})`);
  }
  const tools = page.locator('#central-airbnb-booking .hub-links');
  const link = tools.getByRole('link', { name: 'Calcular a ocupação informando as noites do calendário', exact: true });
  for (const href of ['/anfitrioes/index.html', '/ferramentas/calculadora-diaria-ideal-airbnb-2026.html',
    '/apps/simulador-roi-temporada/', '/apps/temporada-ou-anual/']) {
    assert.equal(await tools.locator('a[href="' + href + '"]').count(), 1);
  }
  await noOverflow(page, 'Airbnb e temporada resources ' + width);
  await followTopicWithKeyboard(page, link, occupancy, 'Airbnb e temporada → ocupação do período ' + width);
  const section = page.locator('#ocupacao-do-periodo:target');
  await section.getByRole('heading', { name: 'Qual foi a ocupação do período?', exact: true }).waitFor({ state: 'visible' });
  assert.equal(await section.getByRole('spinbutton').count(), 3);
  const calculate = section.getByRole('button', { name: 'Calcular ocupação do período', exact: true });
  if (activeJs) {
    await calculate.waitFor({ state: 'visible' });
    await page.waitForFunction(() => !document.getElementById('periodo-calcular').disabled);
  } else {
    assert.equal(await calculate.isEnabled(), false);
    const manual = section.locator('noscript > p');
    await manual.waitFor({ state: 'visible' });
    assert.match(await manual.innerText(), /Para fazer a conta, subtraia as noites bloqueadas do total\./);
  }
  await noOverflow(page, 'occupancy target ' + width);
  console.log(`${width}px: Home → Airbnb e temporada → calculadora / instrução manual (JS ${activeJs})`);
  const methodPath = '/dados-ocupacao-temporada-litoral-sp-2026.html';
  const method = section.getByRole('link', {name:'Veja quais noites entram na taxa de ocupação',exact:true});
  assert.equal(await page.locator(`a[href="${methodPath}"]`).count(),1);
  await followTopicWithKeyboard(page, method, methodPath, 'Calculadora → método de ocupação ' + width);
  await page.getByRole('heading',{name:'Ocupação de temporada no litoral paulista: como medir as noites disponíveis',exact:true}).waitFor({state:'visible'});
  await page.getByRole('heading',{name:'Exemplo fictício: 12 noites ocupadas em um mês',exact:true}).waitFor({state:'visible'});
  await noOverflow(page, 'método de ocupação ' + width);
  const backToCalculator = page.getByRole('link',{name:'abra a calculadora de ocupação do período',exact:true});
  await followTopicWithKeyboard(page, backToCalculator, occupancy, 'Método → calculadora ' + width);
  for (const [label,value] of [['Noites do período','30'],['Noites bloqueadas','6'],['Noites reservadas','12']]) {
    const field = section.getByLabel(label,{exact:true});
    assert.equal(await field.inputValue(),'','the article does not transfer inputs');
    if (activeJs) await field.fill(value);
  }
  if (activeJs) {
    await calculate.press('Enter');
    assert.match(await section.locator('#periodo-resultado').innerText(), /venda: 24.*reservadas: 12.*50\s*%/);
  }
  console.log(`${width}px: calculadora → método de ocupação → calculadora (JS: ${activeJs})`);
}

async function estimatorVisitCaseFromHome(page, width, activeJs = true) {
  await page.goto(origin + '/');
  const more = page.locator('details.home-app-more');
  const purchase = more.locator('ul[aria-labelledby="home-paths-compra"]');
  const casePath = '/cases.html#caso-estimador-vistoria';
  const next = purchase.getByRole('link', {name:'Veja como abrir a vistoria sem perder a simulação',exact:true});
  assert.equal(await more.getAttribute('open'), null);
  assert(await page.locator('a[href="' + casePath + '"]').isHidden());
  await more.locator('summary').press('Enter');
  const first = purchase.getByRole('link', {name:'Veja no exercício fictício como comparar cidades e estimar um imóvel',exact:true});
  assert.equal(await first.getAttribute('href'), '/cases.html#caso-cidade-e-imovel-ficticio');
  assert.equal(await page.locator('a[href="' + casePath + '"]').count(), 1);
  await next.waitFor({state:'visible'});
  await first.focus();
  await page.keyboard.press('Tab');
  assert(await next.evaluate(el => el === document.activeElement), 'the new case follows the first purchase exercise');
  await noOverflow(page, 'home → caso da vistoria ' + width);
  await followTopicWithKeyboard(page, next, casePath, 'home → caso do Estimador ' + width);
  const target = page.locator('#caso-estimador-vistoria:target');
  await target.getByRole('heading', {name:'Do Estimador à vistoria sem perder a simulação',exact:true}).waitFor({state:'visible'});
  assert.match(await target.innerText(), /outra aba.*aba original.*não são transferidos/s);
  assert.equal(await target.getByRole('link', {name:'Conferir o percurso no Estimador de Valor',exact:true}).getAttribute('href'), '/apps/valor-imovel/');
  console.log(`${width}px: home → caso da vistoria sem perder a simulação (JS ${activeJs})`);
}

async function estimatorVisitCaseFromGuide(page, width, activeJs = true) {
  await page.goto(origin + '/apps/guia-de-uso.html#comprar');
  const step = page.locator('#comprar:target .guide-steps li').filter({
    has: page.getByRole('heading', {name:'Teste a decisão e documente a inspeção',exact:true}),
  });
  assert.equal(await step.getByRole('link', {name:'Checklist de vistoria',exact:true}).getAttribute('href'),
    '/apps/checklist-vistoria/');
  const casePath = '/cases.html#caso-estimador-vistoria';
  const caseLink = step.getByRole('link', {name:'veja como abrir a vistoria sem perder a simulação',exact:true});
  assert.equal(await page.locator('main a[href="' + casePath + '"]').count(), 1);
  await followTopicWithKeyboard(page, caseLink, casePath, 'Guia de compra → caso do Estimador');
  const target = page.locator('#caso-estimador-vistoria:target');
  await target.getByRole('heading', {name:'Do Estimador à vistoria sem perder a simulação',exact:true}).waitFor({state:'visible'});
  assert.match(await target.innerText(), /outra aba.*aba original.*não são transferidos/s);
  assert.match(await target.innerText(), /não uma avaliação de mercado ou um resultado de cliente/);
  assert.equal(await target.getByRole('link', {name:'Conferir o percurso no Estimador de Valor',exact:true}).getAttribute('href'),
    '/apps/valor-imovel/');
  await noOverflow(page, 'guia de compra → caso do Estimador ' + width);
  console.log(`${width}px: guia de compra → caso do Estimador sem transferir dados (JS ${activeJs})`);
}

async function separatePurchaseBudgetFromHome(page, width, activeJs = true) {
  await page.goto(origin + '/');
  const guidePath = '/apps/guia-de-uso.html#comprar';
  const routes = page.getByRole('navigation', {name:'Roteiros dos aplicativos por objetivo'});
  await followTopicWithKeyboard(page, routes.getByRole('link', {name:'Planejar a compra',exact:true}), guidePath, 'home → guia de orçamento');
  const step = page.locator('#comprar:target .guide-steps li').filter({has:page.getByRole('heading', {name:'Monte o orçamento completo',exact:true})});
  assert.match(await step.innerText(), /“Meta da entrada”.*mesmo preço de referência.*“Soma dos custos informados”/s);
  assert.match(await step.innerText(), /sem lançar os custos de compra no campo de entrada.*marque-o como pendente e confira com os responsáveis/s);
  await noOverflow(page, 'guia de orçamento ' + width);
  await followTopicWithKeyboard(page, step.getByRole('link', {name:'Planejador de entrada',exact:true}), '/apps/planejador-entrada/', 'guia → Planejador de entrada');
  assert.equal((await page.locator('#meta').locator('xpath=../th').textContent()).trim(), 'Meta da entrada');
  if (activeJs) {
    await page.locator('#valor').fill('500000');
    await page.getByRole('button', {name:'Planejar minha entrada',exact:true}).press('Enter');
    await page.locator('#meta').waitFor({state:'visible'});
  }
  await page.goto(origin + guidePath);
  await followTopicWithKeyboard(page, step.getByRole('link', {name:'Calculador de custos de compra',exact:true}), '/apps/custo-de-compra/', 'guia → custos de compra');
  assert.match(await page.locator('#total').locator('xpath=../strong').textContent(), /^Soma dos custos informados:$/);
  assert.equal(await page.locator('#valor').inputValue(), '', 'the costs app does not receive the previous reference price');
  const otherCosts = page.getByLabel('Outros custos informados, ainda não incluídos acima (R$)', {exact:true});
  const otherHelp = page.locator('#outros-ajuda');
  const calculateCosts = page.getByRole('button', {name:'Somar custos informados',exact:true});
  assert.equal(await otherHelp.count(), 1);
  assert.equal(await otherHelp.innerText(), 'Inclua só custos pontuais da aquisição que ainda não foram informados. Mantenha IPTU e condomínio no orçamento recorrente.');
  assert.equal(await otherCosts.getAttribute('aria-describedby'), 'outros-ajuda');
  await page.locator('#banco').focus();
  await page.keyboard.press('Tab');
  assert(await otherCosts.evaluate(el => el === document.activeElement));
  await noOverflow(page, 'custos de compra separados ' + width);
  const plannerPath = '/apps/planejador-entrada/#pd-app-title';
  const plannerLink = page.locator('main').getByRole('link', {name:'planejador de entrada (abre em nova aba)',exact:true});
  assert.match(await plannerLink.locator('xpath=..').innerText(), /Soma dos custos informados.*Saldo já reservado para a entrada.*não some os custos ao percentual de entrada/s);
  const planningCard = page.locator('main .card').filter({has: page.getByRole('heading', {name:'Continue seu planejamento',exact:true})});
  const noTransferNote = planningCard.locator('p').filter({hasText:'Nenhum valor é transferido entre as ferramentas.'});
  assert.equal(await noTransferNote.count(), 1, 'the planning card has one shared no-transfer notice');
  assert(await noTransferNote.isVisible());
  const referencePrice = '500000', saved = 30000;
  let closingCosts;
  const money = value => Number(value.replace(/[^\d,]/g, '').replace(',', '.'));
  if (activeJs) {
    const sample = {valor:referencePrice, itbi:'2500', escritura:'1000', registro:'1500', banco:'600'};
    for (const [id, value] of Object.entries(sample)) await page.locator('#' + id).fill(value);
    await calculateCosts.press('Enter');
    await page.locator('#erro').waitFor({state:'visible'});
    assert(await otherCosts.evaluate(el => el === document.activeElement));
    assert.equal(await otherCosts.getAttribute('aria-describedby'), 'outros-ajuda erro');
    await otherCosts.fill('400');
    assert(await page.locator('#erro').isHidden());
    assert.equal(await otherCosts.getAttribute('aria-describedby'), 'outros-ajuda');
    await calculateCosts.press('Enter');
    await page.locator('#total').waitFor({state:'visible'});
    closingCosts = money(await page.locator('#total').innerText());
    assert.equal(closingCosts, 6000);
  }
  const costsUrl = page.url();
  const costInputs = ['valor', 'itbi', 'escritura', 'registro', 'banco', 'outros'];
  const before = await Promise.all(costInputs.map(id => page.locator('#'+id).inputValue()));
  const costsResult = page.locator('#res');
  const beforeResult = await costsResult.textContent();
  const planner = await openSavingsFromCosts(page, plannerLink, plannerPath);
  try {
    await planner.locator('h1#pd-app-title:target').waitFor({state:'visible'});
    const reserve = planner.getByLabel('Saldo já reservado para a entrada (R$)', {exact:true});
    assert.equal(await reserve.inputValue(), '15000', 'the Planner retains its own example, not the cost total');
    if (activeJs) {
      await planner.locator('#valor').fill(referencePrice);
      await reserve.fill(String(saved));
      await reserve.press('Enter');
      await planner.locator('#meta').waitFor({state:'visible'});
      const target = money(await planner.locator('#meta').innerText());
      const missing = money(await planner.locator('#falta').innerText());
      assert(target > saved && missing > 0);
      await reserve.fill(String(saved - closingCosts));
      await reserve.press('Enter');
      await planner.locator('#meta').waitFor({state:'visible'});
      assert.equal(money(await planner.locator('#meta').innerText()), target, 'the target does not include closing costs');
      assert.equal(money(await planner.locator('#falta').innerText()), missing + closingCosts, 'the amount still needed accounts for the part reserved separately');
    }
    await noOverflow(planner, 'orçamento → Planejador ' + width);
  } finally { await planner.close(); }
  assert.equal(page.url(), costsUrl);
  assert.deepEqual(await Promise.all(costInputs.map(id => page.locator('#'+id).inputValue())), before);
  assert.equal(await costsResult.textContent(), beforeResult);
  assert.equal(await costsResult.isVisible(), activeJs);
  console.log(`${width}px: home → guia separa entrada e custos em dois apps (JS ${activeJs})`);
}

async function openPurchaseCostsFromPlanner(page) {
  const sourceUrl = page.url();
  const group = page.locator('section[aria-labelledby="comparar-aportes"]');
  const target = '/apps/custo-de-compra/';
  const link = group.getByRole('link', {name:'Custos de compra (abre em nova aba)', exact:true});
  assert.equal(await group.locator('a[href="' + target + '"]').count(), 1);
  assert.equal(await link.getAttribute('href'), target);
  assert.equal(await link.getAttribute('target'), '_blank');
  assert.equal(await link.getAttribute('rel'), 'noopener noreferrer');
  assert.match(await link.locator('xpath=..').innerText(), /Nenhum valor é transferido/);
  await page.keyboard.press('Tab');
  assert(await link.evaluate(el => el === document.activeElement), 'native order reaches Costs from the planner');
  const [costs] = await Promise.all([page.waitForEvent('popup'), page.keyboard.press('Enter')]);
  try {
    await costs.waitForURL(origin + target);
    await costs.locator('h1#pd-app-title').waitFor({state:'visible'});
    assert.equal(new URL(costs.url()).search, '', 'no query transfer');
    assert(await costs.evaluate(() => window.opener === null));
    for (const id of ['valor', 'itbi', 'escritura', 'registro', 'banco', 'outros']) {
      assert.equal(await costs.locator('#' + id).inputValue(), '', 'cost fields start empty: ' + id);
    }
    assert(await costs.locator('#res').isHidden());
  } finally { await costs.close(); }
  await page.bringToFront();
  assert.equal(page.url(), sourceUrl);
}

async function openOneTimeDepositFromPlanner(page) {
  const source = page.url();
  const target = '/apps/guia-de-uso.html#aporte-pontual-confirmado';
  const group = page.locator('section[aria-labelledby="comparar-aportes"]');
  const costs = group.getByRole('link', {name:'Custos de compra (abre em nova aba)', exact:true});
  const exercise = group.getByRole('link', {name:'Veja quando atualizar o saldo no exercício fictício (abre em nova aba)', exact:true});
  assert.deepEqual(await group.getByRole('link').evaluateAll(links => links.map(link => link.getAttribute('href'))),
    ['/apps/custo-de-compra/', target, '/apps/renda-para-financiar/#tool-main', '/temas/comprar-e-investir.html#analise']);
  assert.equal(await exercise.getAttribute('target'), '_blank');
  assert.equal(await exercise.getAttribute('rel'), 'noopener noreferrer');
  await costs.focus();
  await page.keyboard.press('Tab');
  assert(await exercise.evaluate(el => el === document.activeElement), 'the one-time deposit link follows Costs in native Tab order');
  const [guide] = await Promise.all([page.waitForEvent('popup'), page.keyboard.press('Enter')]);
  try {
    await guide.waitForURL(origin + target);
    const example = guide.locator('#aporte-pontual-confirmado:target');
    await example.getByRole('heading', {name:'Aporte extra entrou: qual saldo usar?', exact:true}).waitFor({state:'visible'});
    assert.match(await example.innerText(), /Exercício fictício.*atualizando apenas “Saldo já reservado para a entrada”.*não no valor que você guarda todo mês/s);
    assert.equal(new URL(guide.url()).search, '');
    assert(await guide.evaluate(() => window.opener === null && document.referrer === ''));
  } finally { await guide.close(); }
  await page.bringToFront();
  assert.equal(page.url(), source);

  const incomeTarget = '/apps/renda-para-financiar/#tool-main';
  const incomeLink = group.getByRole('link', {name:'Estime a renda necessária para financiar (abre em nova aba)', exact:true});
  assert.equal(await incomeLink.getAttribute('href'), incomeTarget);
  assert.equal(await incomeLink.getAttribute('target'), '_blank');
  assert.equal(await incomeLink.getAttribute('rel'), 'noopener noreferrer');
  assert.match(await incomeLink.locator('xpath=..').innerText(), /valores não são transferidos.*não é aprovação de crédito/);
  await exercise.focus();
  await page.keyboard.press('Tab');
  assert(await incomeLink.evaluate(el => el === document.activeElement), 'native Tab order reaches the income calculator after the deposit exercise');
  const [income] = await Promise.all([page.waitForEvent('popup'), page.keyboard.press('Enter')]);
  try {
    await income.waitForURL(origin + incomeTarget);
    const tool = income.locator('main#tool-main:target');
    await tool.getByLabel('Entrada (%)', {exact:true}).waitFor({state:'visible'});
    assert.equal(new URL(income.url()).search, '', 'income calculator receives no planner data in the URL');
    assert(await income.evaluate(() => window.opener === null && document.referrer === ''));
    assert(await income.locator('#res').isHidden(), 'the destination stays in its initial state');
  } finally { await income.close(); }
  await page.bringToFront();
  assert.equal(page.url(), source);
}

async function downPaymentResultFocus(page, width) {
  await page.goto(origin + '/apps/guia-de-uso.html#comprar');
  const path = '/apps/planejador-entrada/';
  const planner = page.locator('#comprar').getByRole('link', { name: 'Planejador de entrada', exact: true });
  await followTopicWithKeyboard(page, planner, path, 'Guia → Planejador de entrada ' + width);
  assert(await page.getByRole('button', {name:'Planejar minha entrada',exact:true}).isEnabled());
  const initialUrl = page.url();
  const result = page.getByRole('region', { name: 'Resultado do planejamento', exact: true });
  const aporte = page.getByLabel('Aporte ao final de cada mês (R$)', { exact: true });
  const assertVisibleFocus = async () => {
    await result.waitFor({ state: 'visible' });
    assert(await result.evaluate(el => el === document.activeElement && el.getAttribute('tabindex') === '-1' &&
      getComputedStyle(el).outlineStyle === 'solid'));
    await page.waitForFunction(() => {
      const headerBottom = document.querySelector('.pd-site-header')?.getBoundingClientRect().bottom ?? 0;
      const title = document.getElementById('resultado-planejamento').getBoundingClientRect();
      return title.top >= headerBottom && title.bottom <= innerHeight;
    });
  };
  assert.equal(await result.count(), 0, 'the result does not appear or take focus on load');
  assert.equal(await page.evaluate(() => document.activeElement.id), '');
  await aporte.press('Enter');
  await assertVisibleFocus();
  assert.equal(await result.locator('#tempo').textContent(), '30 mês(es)');
  await aporte.fill('5000');
  assert.equal(await result.count(), 0);
  assert(await aporte.evaluate(el => el === document.activeElement));
  await aporte.press('Enter');
  await assertVisibleFocus();
  assert.equal(await result.locator('#tempo').textContent(), '15 mês(es)');
  await noOverflow(page, 'down-payment result ' + width);
  const fieldValues = () => page.locator('#form-entrada input').evaluateAll(fields => fields.map(field => field.value));
  const formBeforeCosts = await fieldValues();
  assert.deepEqual(formBeforeCosts, ['450000','20','15000','5000','0'], 'only the monthly contribution changed');
  const rowsBeforeCosts = await result.locator('td').allTextContents();
  await openPurchaseCostsFromPlanner(page);
  assert.deepEqual(await fieldValues(), formBeforeCosts);
  assert(await result.isVisible());
  assert.deepEqual(await result.locator('td').allTextContents(), rowsBeforeCosts);
  assert.equal(await result.locator('#tempo').textContent(), '15 mês(es)');
  console.log(`${width}px: Planejador 30→15 preservado ao abrir Custos vazio por teclado`);
  await openOneTimeDepositFromPlanner(page);
  assert.deepEqual(await fieldValues(), formBeforeCosts);
  assert(await result.isVisible());
  assert.deepEqual(await result.locator('td').allTextContents(), rowsBeforeCosts);
  await noOverflow(page, 'Planejador → exercício de aporte pontual ' + width);
  console.log(`${width}px: Planejador 30→15 preservado ao abrir exercício de aporte pontual por teclado`);
  await aporte.fill('');
  await aporte.press('Enter');
  assert.equal(await result.count(), 0);
  assert(await aporte.evaluate(el => el === document.activeElement && el.getAttribute('aria-invalid') === 'true'));
  assert(await page.getByRole('alert').isVisible());
  assert.equal(page.url(), initialUrl, 'a local simulation cannot navigate');
  console.log(`${width}px: Guia → Planejador; Enter foca resultado válido, edição e erro mantêm o campo`);
}

async function downPaymentWithoutJs(page) {
  const url = origin + '/apps/planejador-entrada/';
  await page.goto(url);
  assert(await page.getByRole('button', {name:'Planejar minha entrada',exact:true}).isDisabled());
  assert.match(await page.locator('#form-entrada noscript').innerText(), /Ative JavaScript para calcular/);
  const aporte = page.getByLabel('Aporte ao final de cada mês (R$)', {exact:true});
  await aporte.fill('5000');
  const navigationRequested = page.waitForEvent('request', {
    predicate: request=>request.isNavigationRequest() && request.resourceType()==='document',
    timeout: 500,
  }).then(()=>true).catch(error=>{
    if(error.name!=='TimeoutError') throw error;
    return false;
  });
  await aporte.press('Enter');
  assert.equal(await navigationRequested, false, 'no new document request without JavaScript');
  assert.equal(page.url(), url);
  assert.equal(await aporte.inputValue(), '5000');
  assert(await page.locator('#res').isHidden());
  await page.locator('#comparar-aportes').focus();
  await openPurchaseCostsFromPlanner(page);
  assert.equal(await aporte.inputValue(), '5000');
  assert(await page.locator('#res').isHidden());
  console.log('Planejador sem JS: Custos abre vazio e conserva o campo original');
  await openOneTimeDepositFromPlanner(page);
  assert.equal(await aporte.inputValue(), '5000');
  assert(await page.locator('#res').isHidden());
  console.log('Planejador sem JS: exercício de aporte pontual mantém o campo original');
}

async function bedsTriageFromHome(page, width, activeJs = true) {
  await page.goto(origin + '/');
  const agendaRoute = '/apps/relatorio-imovel/#pauta-de-retorno';
  const route = '/ia/ia-atendimento.html#triagem-camas-e-berco';
  const reviewRoute = '/apps/revisor-anuncios/#conferencia-hospedagem';
  const familyRoute = '/apps/guia-de-uso.html#capacidade-da-familia-a-confirmar';
  const highlight = page.locator('.highlight').filter({has:page.getByRole('heading', {name:'Da simulação à próxima decisão', exact:true})});
  const lodgingNote = highlight.getByRole('listitem').filter({has:page.getByRole('heading', {name:'Capacidade na hospedagem', exact:true})});
  const review = lodgingNote.getByRole('link', {name:'Confira a capacidade da acomodação no site e no canal de reservas', exact:true});
  const agenda = lodgingNote.getByRole('link', {name:'Pauta de retorno do Relatório', exact:true});
  const demo = lodgingNote.getByRole('link', {name:'Veja um exemplo fictício sobre camas e berço', exact:true});
  assert.deepEqual(await lodgingNote.getByRole('link').evaluateAll(links => links.map(a => a.getAttribute('href'))), [reviewRoute, agendaRoute, route, familyRoute]);
  assert.equal(await page.locator('a[href="' + route + '"]').count(), 1);
  assert.equal(await page.locator('a[href="' + agendaRoute + '"]').count(), 2);
  assert.equal(await lodgingNote.locator('a[href="' + agendaRoute + '"]').count(), 1);
  await review.focus();
  await page.keyboard.press('Tab');
  assert(await agenda.evaluate(el => el === document.activeElement), 'the return agenda comes after the listing review');
  await page.keyboard.press('Tab');
  assert(await demo.evaluate(el => el === document.activeElement));
  await noOverflow(page, 'capacidade e camas na home ' + width);
  await followTopicWithKeyboard(page, demo, route, 'home → camas e berço ' + width);
  const example = page.locator('#triagem-camas-e-berco:target:focus');
  await example.getByRole('heading', {name:'Camas e berço para um grupo', exact:true}).waitFor({state:'visible'});
  assert.match(await example.innerText(), /Exemplo fictício.*O limite anunciado não informa o tipo nem a quantidade de camas.*não confirma disponibilidade, não faz reservas nem envia mensagens/s);
  await noOverflow(page, 'demonstração de camas e berço ' + width);
  await page.goto(origin + '/');
  const family = lodgingNote.getByRole('link',{name:'Exercício fictício: crianças contam no limite de hóspedes?',exact:true});
  assert.equal(await page.locator('a[href="'+familyRoute+'"]').count(),1);
  await demo.focus();
  await page.keyboard.press('Tab');
  assert(await family.evaluate(el=>el===document.activeElement),'Family capacity follows the bedding example');
  await Promise.all([page.waitForURL(origin+familyRoute),page.keyboard.press('Enter')]);
  const title = page.locator('h4#capacidade-da-familia-a-confirmar:target:focus');
  await title.waitFor({state:'visible'});
  assert.equal(await title.innerText(),'“Até quatro” inclui as crianças?');
  const readLanding = () => {
    const box=document.querySelector('#capacidade-da-familia-a-confirmar')?.getBoundingClientRect();
    const header=document.querySelector('.pd-site-header')?.getBoundingClientRect();
    if (!box) return null;
    return {top:box.top,bottom:box.bottom,headerBottom:header?.bottom ?? 0,viewport:innerHeight};
  };
  const headingVisible = box=>box && box.top>=box.headerBottom && box.bottom<=box.viewport;
  const deadline=Date.now()+3000;
  let landing=await page.evaluate(readLanding);
  while (!headingVisible(landing) && Date.now()<deadline) {
    // Browser-page polling can stall when JavaScript is disabled.
    await new Promise(resolve=>setTimeout(resolve,50));
    landing=await page.evaluate(readLanding);
  }
  assert(headingVisible(landing),`Family capacity heading below sticky header at ${width}px: ${JSON.stringify(landing)}`);
  console.log(`Family capacity landing ${width}px:`,landing);
  assert.match(await title.locator('xpath=following-sibling::p[1]').innerText(), /Exercício fictício.*exceção que a ficha não confirma/);
  await noOverflow(page, 'exercício de capacidade da família ' + width);
  console.log(`${width}px: Home → exercício fictício sobre capacidade da família, por teclado e com foco visível`);
  await page.goto(origin + '/');
  await followTopicWithKeyboard(page, agenda, agendaRoute, 'home → pauta das pendências de hospedagem ' + width);
  const agendaPanel = page.locator('#pauta-de-retorno:target');
  const agendaSummary = agendaPanel.locator('summary');
  assert.equal(await agendaSummary.innerText(), 'Pauta de retorno para copiar');
  const agendaPosition = () => agendaSummary.evaluate(el => {
    const box = el.getBoundingClientRect();
    return { top:box.top, bottom:box.bottom, header:document.querySelector('.pd-site-header')?.getBoundingClientRect().bottom ?? 0, viewport:innerHeight };
  });
  const aboveSticky = r => r.top >= r.header - 1 && r.bottom <= r.viewport;
  const end = Date.now() + 3000;
  let agendaPlacement = await agendaPosition();
  while (!aboveSticky(agendaPlacement) && Date.now() < end) {
    await new Promise(resolve=>setTimeout(resolve,50));
    agendaPlacement = await agendaPosition();
  }
  assert(aboveSticky(agendaPlacement), `pauta abaixo do cabeçalho ${width}px (JS ${activeJs}): ` + JSON.stringify(agendaPlacement));
  if (activeJs) {
    assert(await agendaPanel.evaluate(el=>el.open), 'the direct link opens the return agenda');
    assert.equal(await agendaPanel.getByLabel('Texto da pauta',{exact:true}).inputValue(), '');
    const evidenceLink = agendaPanel.getByRole('link',{name:'Voltar aos campos de fontes e pendências',exact:true});
    assert.equal(await evidenceLink.count(), 1);
    assert.equal(await evidenceLink.getAttribute('href'), '#evidencias-da-visita');
    await evidenceLink.focus();
    assert(await evidenceLink.evaluate(el=>el===document.activeElement), 'focus the link back to the fields');
    await Promise.all([
      page.waitForURL(origin + '/apps/relatorio-imovel/#evidencias-da-visita', {waitUntil:'domcontentloaded'}),
      page.keyboard.press('Enter'),
    ]);
    assert.equal(await page.locator('#evidencias-da-visita:target').getByLabel('Pontos a confirmar',{exact:true}).inputValue(), '');
  } else {
    if (!(await agendaPanel.evaluate(el=>el.open))) await agendaSummary.press('Enter');
    assert(await agendaPanel.evaluate(el=>el.open), 'the native disclosure works without JavaScript');
    await agendaPanel.getByText(/Para montar a pauta manualmente/).waitFor({state:'visible'});
  }
  await noOverflow(page,'pauta de hospedagem '+width);
  console.log(`${width}px: Home → Pauta do Relatório sem transferir dados (JS ${activeJs})`);
  await page.goto(origin + '/');
  assert.match(await lodgingNote.innerText(), /No Revisor, abra o checklist de chaves e enxoval ou, com horário e acesso confirmados, o modelo de chegada da Central Stays\. Cada atalho abre em outra aba, sem fechar a ficha nem transferir dados\./);
  await followTopicWithKeyboard(page, review, reviewRoute, 'home → conferência por acomodação ' + width);
  const workspace = page.locator('#conferencia-hospedagem:target');
  const templatePath = '/anfitrioes/central-stays.html#instrucoes-checkin';
  const catalog = workspace.getByRole('link',{name:'Abrir catálogo de preparação de anúncios',exact:true});
  const model = workspace.getByRole('link',{name:'abra o modelo de instruções de chegada na Central Stays (abre em nova aba)',exact:true});
  assert.equal(await model.getAttribute('href'), templatePath);
  assert.equal(await model.getAttribute('target'), '_blank');
  assert.equal(await model.getAttribute('rel'), 'noopener noreferrer');
  await catalog.focus();
  await page.keyboard.press('Tab');
  assert(await model.evaluate(el => el === document.activeElement));
  const [central] = await Promise.all([page.waitForEvent('popup'), page.keyboard.press('Enter')]);
  try {
    await central.waitForURL(origin + templatePath);
    assert.equal(await central.locator('h3#instrucoes-checkin:target').innerText(), '2. Instruções de chegada');
    assert.match(await central.locator('#msg-checkin').innerText(), /\[nome\].*\[horário previsto\]/s);
    assert.equal(new URL(central.url()).search, '');
    assert.equal(page.url(), origin + reviewRoute);
    assert.equal(await workspace.locator('#accommodation-notes').inputValue(), '');
    assert(await workspace.locator('#accommodation-result').isHidden());
  } finally { await central.close(); }
  console.log(`${width}px: home → Revisor → modelo da Central Stays em outra aba, por teclado`);
  await page.bringToFront();
  const checklistPath = '/anfitrioes/checklists-anfitrioes.html#pre-arrival-title';
  const checklist = workspace.getByRole('link',{name:'use o checklist antes da chegada (abre em nova aba)',exact:true});
  assert.equal(await workspace.locator('a[href="' + checklistPath + '"]').count(), 1);
  assert.equal(await checklist.getAttribute('href'), checklistPath);
  assert.equal(await checklist.getAttribute('target'), '_blank');
  assert.equal(await checklist.getAttribute('rel'), 'noopener noreferrer');
  assert.match(await checklist.locator('xpath=..').innerText(), /confira chaves, enxoval e itens básicos.*não preenche nem envia a mensagem/);
  const category = workspace.locator('#accommodation-name');
  const notes = workspace.locator('#accommodation-notes');
  await category.fill('Acomodação fictícia');
  await notes.fill('Conferir o enxoval antes da chegada (fictício).');
  await model.focus();
  await page.keyboard.press('Tab');
  assert(await checklist.evaluate(el => el === document.activeElement));
  const [host] = await Promise.all([page.waitForEvent('popup'), page.keyboard.press('Enter')]);
  try {
    await host.waitForURL(origin + checklistPath);
    const heading = host.locator('#pre-arrival-title:target');
    assert.equal(await heading.innerText(), '1. Antes da chegada');
    const geometry = () => heading.evaluate(el => {
      const box = el.getBoundingClientRect(), menu = document.querySelector('.pd-site-header');
      return {top:box.top,bottom:box.bottom,menu:menu?.getBoundingClientRect().bottom ?? 0,height:innerHeight,active:el===document.activeElement};
    });
    const ready = s => s.active && s.top >= s.menu && s.bottom <= s.height;
    let s = await geometry();
    const deadline = Date.now() + 4000;
    while (!ready(s) && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve,50));
      s = await geometry();
    }
    assert(ready(s), `checklist antes da chegada em ${width}px: ${JSON.stringify(s)}`);
    await host.keyboard.press('Tab');
    const first = host.locator('section[aria-labelledby="pre-arrival-title"]').getByRole('checkbox',{name:'Confirmar reserva, quantidade de hóspedes e horário previsto de chegada.',exact:true});
    assert(await first.evaluate(el => el === document.activeElement));
    assert.equal(new URL(host.url()).search, '');
    assert(await host.evaluate(() => window.opener === null && !document.referrer));
    await noOverflow(host,'Revisor → checklist antes da chegada ' + width);
  } finally { await host.close(); }
  await page.bringToFront();
  assert.equal(page.url(), origin + reviewRoute);
  assert.equal(await category.inputValue(), 'Acomodação fictícia');
  assert.equal(await notes.inputValue(), 'Conferir o enxoval antes da chegada (fictício).');
  assert(await checklist.evaluate(el => el === document.activeElement));
  console.log(`${width}px: Revisor → checklist antes da chegada, foco e rascunho fictício preservados`);
}

async function visitTriageFromHome(page, width) {
  await page.goto(origin + '/');
  const demos = page.getByRole('list', {name:'Atalhos por assunto',exact:true});
  const groups = demos.getByRole('listitem');
  assert.deepEqual(await groups.locator('strong').allTextContents(), ['Hospedagem:', 'Imobiliárias:', 'Atendimento:']);
  assert.deepEqual(await groups.evaluateAll(items => items.map(item => item.querySelectorAll('a').length)), [3, 4, 2]);
  const geometry = await groups.evaluateAll(items => items.map(item => ({
    x:item.getBoundingClientRect().x,
    y:item.getBoundingClientRect().y,
    right:item.getBoundingClientRect().right,
    bottom:item.getBoundingClientRect().bottom,
  })));
  for (let i=1; i<geometry.length; i++) {
    if (width <= 720) {
      assert.equal(geometry[i].x, geometry[0].x, 'mobile groups share one visual column');
      assert.ok(geometry[i].y > geometry[i-1].bottom, 'mobile group rows do not overlap');
    } else {
      assert.equal(geometry[i].y, geometry[0].y, 'desktop groups share one visual row');
      assert.ok(geometry[i].x > geometry[i-1].right, 'desktop group columns do not overlap');
    }
  }
  const visitPath = '/ia/ia-atendimento.html#triagem-visita-sem-referencia';
  const areaPath = '/ia/ia-atendimento.html#triagem-area-excecao-elevador';
  const chatPath = '/ia/ia-atendimento.html#chatbot';
  const quotePath = '/blog/riviera-sao-lourenco-seguranca-infraestrutura-valorizacao-2026.html#comparar-orcamentos-condominio';
  const listingPath = '/servicos/ia-para-imobiliarias.html#teste-um-anuncio';
  const partnershipPath = '/servicos/ia-para-imobiliarias.html#parceria-corretores';
  assert.deepEqual(await demos.getByRole('link').evaluateAll(links => links.map(a => a.getAttribute('href'))), [
    '/ia/ia-atendimento.html#triagem-grupo-evento', '/apps/guia-de-uso.html#temporada-a-confirmar',
    '/cases.html#caso-checklist-hospedagem-bertioga', listingPath, visitPath, areaPath, partnershipPath, chatPath, quotePath,
  ]);
  const listing = demos.locator('a[href="' + listingPath + '"]');
  const visit = demos.getByRole('link', {name:'veja como identificar o imóvel antes de confirmar a visita', exact:true});
  assert.equal(await page.locator('a[href="' + visitPath + '"]').count(), 1);
  const area = demos.getByRole('link', {name:'Exercício fictício: metragem mínima, menor só com elevador', exact:true});
  assert.equal(await page.locator('a[href="' + areaPath + '"]').count(), 1);
  const partnership = demos.getByRole('link', {name:'Parceria com corretores e imobiliárias', exact:true});
  assert.equal(await page.locator('a[href="' + partnershipPath + '"]').count(), 1);
  const chat = demos.getByRole('link', {name:'Experimente uma conversa de demonstração', exact:true});
  await listing.focus();
  await page.keyboard.press('Tab');
  assert(await visit.evaluate(el => el === document.activeElement));
  await page.keyboard.press('Tab');
  assert(await area.evaluate(el => el === document.activeElement));
  await page.keyboard.press('Tab');
  assert(await partnership.evaluate(el => el === document.activeElement));
  await page.keyboard.press('Tab');
  assert(await chat.evaluate(el => el === document.activeElement));
  await noOverflow(page, `exemplos de atendimento na home ${width}px`);
  const bertiogaPath = '/cases.html#caso-checklist-hospedagem-bertioga';
  const editorialPath = '/cases.html#colaboracoes-editoriais';
  const mongaguaPath = '/cases.html#caso-diario-mongagua-hospedagem';
  await followTopicWithKeyboard(page, demos.locator('a[href="' + bertiogaPath + '"]'), bertiogaPath, 'home → colaboração Bertioga');
  const bertioga = page.locator('#caso-checklist-hospedagem-bertioga:target');
  assert.equal(await bertioga.innerText(), 'Um checklist de hospedagem com o Sobre Bertioga');
  const editorialJump = page.getByRole('navigation', {name:'Nesta página',exact:true}).getByRole('link', {name:'Colaborações editoriais',exact:true});
  assert.equal(await editorialJump.getAttribute('href'), '#colaboracoes-editoriais');
  await editorialJump.focus();
  await Promise.all([
    page.waitForURL(origin + editorialPath, {waitUntil:'domcontentloaded'}),
    page.keyboard.press('Enter'),
  ]);
  const editorialHeading = page.locator('h2#colaboracoes-editoriais:target');
  assert.equal(await editorialHeading.innerText(), 'Colaborações editoriais');
  assert(await editorialHeading.evaluate(el => el === document.activeElement), 'focus lands on section heading');
  const editorialCases = page.getByRole('region', {name:'Colaborações editoriais',exact:true});
  assert.deepEqual(await editorialCases.getByRole('heading', {level:3}).allTextContents(), [
    'Um checklist de hospedagem com o Sobre Bertioga',
    'Onde ficar em Mongaguá: Centro ou Agenor de Campos?',
  ]);
  await page.keyboard.press('Tab');
  const firstArticle = editorialCases.getByRole('link', {name:'abra o artigo no Sobre Bertioga',exact:true});
  assert(await firstArticle.evaluate(el => el === document.activeElement));
  await page.keyboard.press('Tab');
  const secondArticle = editorialCases.getByRole('link', {name:'Leia o artigo no Diário Mongaguá',exact:true});
  assert(await secondArticle.evaluate(el => el === document.activeElement));
  await noOverflow(page, `seção editorial em Cases ${width}px`);
  await page.goto(origin + mongaguaPath);
  assert.equal(await page.locator('#caso-diario-mongagua-hospedagem:target').innerText(), 'Onde ficar em Mongaguá: Centro ou Agenor de Campos?');
  console.log(`${width}px: Cases → seção editorial por teclado, com os dois atalhos diretos preservados`);
  await page.goto(origin + '/');
  await followTopicWithKeyboard(page, visit, visitPath, `home → triagem de visita ${width}px`);
  const example = page.locator('#triagem-visita-sem-referencia:target');
  await example.getByRole('heading', {name:'Pedido de visita sem identificar o imóvel', exact:true}).waitFor({state:'visible'});
  assert(await example.evaluate(el => el === document.activeElement));
  assert.match(await example.innerText(), /Exemplo fictício.*link ou código do anúncio.*data exata do sábado.*não confirma disponibilidade, não agenda visitas nem envia mensagens/s);
  await noOverflow(page, `triagem de visita ${width}px`);
  await page.goto(origin + '/');
  await visit.focus();
  await page.keyboard.press('Tab');
  assert(await area.evaluate(el => el === document.activeElement));
  await Promise.all([page.waitForURL(origin + areaPath, {waitUntil:'domcontentloaded'}), page.keyboard.press('Enter')]);
  const areaExample = page.locator('#triagem-area-excecao-elevador:target:focus');
  const areaHeading = areaExample.getByRole('heading', {name:'Área mínima com exceção a confirmar', exact:true});
  await areaHeading.waitFor({state:'visible'});
  const visibleAreaHeading = () => areaHeading.evaluate(el => {
    const box = el.getBoundingClientRect();
    const header = document.querySelector('.pd-site-header');
    return box.top >= (header?.getBoundingClientRect().bottom ?? 0) && box.bottom <= innerHeight;
  });
  let reachedAreaHeading = await visibleAreaHeading();
  const areaDeadline = Date.now() + 3000;
  while (!reachedAreaHeading && Date.now() < areaDeadline) {
    await new Promise(resolve => setTimeout(resolve, 50));
    reachedAreaHeading = await visibleAreaHeading();
  }
  assert(reachedAreaHeading, 'conditional area example heading opens below its sticky header');
  assert.match(await areaExample.innerText(), /Exemplo fictício.*Regra:.*A confirmar:/s);
  assert.equal(await areaExample.getByRole('link', {name:'Orientador para compradores', exact:true}).getAttribute('href'),
    '/ferramentas/assistente-virtual.html#buyer-visit');
  await noOverflow(page, `área mínima com exceção ${width}px`);
  await page.goto(origin + '/');
  const rentalRulePath = '/apps/guia-de-uso.html#temporada-a-confirmar';
  const rentalRule = demos.getByRole('link', {name:'Veja o que confirmar com o condomínio antes de anunciar', exact:true});
  assert.equal(await page.locator('a[href="' + rentalRulePath + '"]').count(), 1);
  await demos.getByRole('link', {name:'Triagem fictícia de grupos: pedido não é reserva', exact:true}).focus();
  await page.keyboard.press('Tab');
  assert(await rentalRule.evaluate(el => el === document.activeElement));
  await followTopicWithKeyboard(page, rentalRule, rentalRulePath, `home → temporada a confirmar ${width}px`);
  const ruleExample = page.locator('aside[aria-labelledby="temporada-a-confirmar"]');
  await ruleExample.getByRole('heading', {name:'A simulação está pronta, mas a temporada ainda depende de confirmação', exact:true})
    .and(page.locator('h3#temporada-a-confirmar:target:focus')).waitFor({state:'visible'});
  assert.match(await ruleExample.innerText(), /Exemplo fictício:.*locação por temporada a confirmar/s);
  await noOverflow(page, `temporada a confirmar ${width}px`);
  await page.goto(origin + '/');
  await area.focus();
  await page.keyboard.press('Tab');
  assert(await partnership.evaluate(el => el === document.activeElement));
  await followTopicWithKeyboard(page, partnership, partnershipPath, `home → parceria com corretores ${width}px`);
  const partnershipHeading = page.locator('h2#parceria-corretores:target:focus');
  assert.equal(await partnershipHeading.innerText(), 'Parceria com corretores e imobiliárias');
  await page.waitForFunction(() => {
    const box = document.getElementById('parceria-corretores').getBoundingClientRect();
    const header = document.querySelector('.pd-site-header');
    return box.top >= (header?.getBoundingClientRect().bottom ?? 0) && box.bottom <= innerHeight;
  });
  await noOverflow(page, `parceria com corretores ${width}px`);
  console.log(`${width}px: home → parceria com corretores por teclado`);
  await page.goto(origin + '/');
  const quote = demos.getByRole('link', {name:'compare o que dois orçamentos incluem', exact:true});
  await chat.focus();
  await page.keyboard.press('Tab');
  assert(await quote.evaluate(el => el === document.activeElement), 'the quote link follows the demo by keyboard');
  await followTopicWithKeyboard(page, quote, quotePath, `home → comparar orçamentos ${width}px`);
  const quoteHeading = page.locator('h3#comparar-orcamentos-condominio:target');
  await quoteHeading.waitFor({state:'visible'});
  assert.match(await quoteHeading.innerText(), /Exemplo fictício: compare o que dois orçamentos incluem/);
  const quoteBox = page.locator('.reading-note').filter({has:quoteHeading});
  assert.match(await quoteBox.innerText(), /inclui explicitamente.*exclui explicitamente.*não foi informado.*não transfere dados nem envia mensagens/s);
  const report = quoteBox.getByRole('link', {name:'Relatório do imóvel, anote a fonte e a pergunta pendente', exact:true});
  await noOverflow(page, `comparação de orçamentos ${width}px`);
  await followTopicWithKeyboard(page, report, '/apps/relatorio-imovel/#evidencias-da-visita', `orçamentos → relatório ${width}px`);
  const evidence = page.locator('fieldset#evidencias-da-visita:target');
  await evidence.getByText('Pontos a confirmar',{exact:true}).waitFor({state:'visible'});
  assert.equal(await evidence.getByLabel('Pontos a confirmar',{exact:true}).evaluate(field => field.value), '');
  console.log(`${width}px: home → orçamentos → Relatório por teclado; sem transferência`);
}

async function hectareExerciseFromHome(page, width) {
  const route = '/apps/guia-de-uso.html#conferir-metragem';
  const link = page.getByRole('link', { name:'Compare hectares e m² em um exercício fictício', exact:true });
  await followTopicWithKeyboard(page, link, route, 'home → exercício fictício de unidades');
  const section = page.locator('aside#conferir-metragem:target');
  const heading = section.getByRole('heading', { name:'Qual metragem usar para comparar dois imóveis?', exact:true });
  await heading.waitFor({state:'visible'});
  const onScreen = () => heading.evaluate(el => {
    const box = el.getBoundingClientRect();
    const header = document.querySelector('.pd-site-header');
    return box.top >= (header?.getBoundingClientRect().bottom ?? 0) && box.bottom <= innerHeight;
  });
  let reached = await onScreen();
  const deadline = Date.now() + 3000;
  while (!reached && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve,50));
    reached = await onScreen();
  }
  assert(reached, 'the measurement guide opens below its sticky header');
  const example = section.locator('details#exercicio-hectares-e-metros-quadrados');
  assert.equal(await example.getAttribute('open'), null);
  const summary = example.locator('summary');
  for (const next of [
    section.getByRole('link', {name:'Relatório do imóvel',exact:true}),
    section.getByRole('link', {name:'Estimador de valor',exact:true}),
    summary,
  ]) {
    await page.keyboard.press('Tab');
    const active = await page.locator(':focus').textContent();
    assert(await next.evaluate(el => el === document.activeElement), 'natural Tab in measurement guide, reached: ' + active);
  }
  await page.keyboard.press('Enter');
  assert.equal(await example.getAttribute('open'), '');
  assert.match(await example.innerText(), /3,4 ha de área total do terreno.*34\.000 m².*145 m² de área construída/s);
  assert.match(await example.innerText(), /anote manualmente.*conferir unidade na fonte/s);
  await noOverflow(page, 'exercício de hectares e metros quadrados ' + width);
  console.log(`${width}px: home → exercício fictício de hectares aberto por teclado`);
  await page.goBack();
  await page.waitForURL(origin + '/');
}

async function beachServiceExampleFromHome(page, width, activeJs = true) {
  await page.goto(origin + '/');
  const card = page.getByRole('list', {name:'Exemplos por assunto', exact:true})
    .getByRole('listitem').filter({has:page.getByRole('heading', {name:'Preparação do anúncio', exact:true})});
  const link = card.getByRole('link', {name:'Confira o serviço de praia antes de anunciar', exact:true});
  const guidePath = '/apps/guia-de-uso.html#servico-de-praia-por-periodo';
  await followTopicWithKeyboard(page, link, guidePath, 'home → serviço de praia');
  const heading = page.locator('h4#servico-de-praia-por-periodo:target');
  await heading.and(page.locator(':focus')).waitFor({state:'visible'});
  const distinction = heading.locator('xpath=following-sibling::p[1]');
  assert.match(await distinction.innerText(), /Exemplo fictício.*duas cadeiras.*condomínio.*período.*incluídas na unidade.*condicional/s);
  const question = heading.locator('xpath=following-sibling::p[2]');
  assert.match(await question.innerText(), /datas da estadia ou do direito de uso.*pendente.*anote manualmente a fonte, a data.*Não prometa.*Nenhum dado é transferido ou enviado/s);
  const report = question.getByRole('link', {name:'Registre a dúvida no Relatório do imóvel', exact:true});
  await page.keyboard.press('Tab');
  assert(await report.evaluate(a => a === document.activeElement), 'manual notes are the first Tab from the example');
  await noOverflow(page, 'serviço de praia ' + width + 'px');
  await followTopicWithKeyboard(page, report, '/apps/relatorio-imovel/#evidencias-da-visita', 'serviço de praia → registro manual');
  const fields = page.locator('fieldset#evidencias-da-visita:target');
  for (const name of ['Fontes e datas de confirmação', 'Pontos a confirmar']) {
    const field = fields.getByLabel(name, {exact:true});
    await field.waitFor({state:'visible'});
    assert.equal(await field.inputValue(), '');
  }
  assert.equal(new URL(page.url()).search, '');
  await noOverflow(page, 'Relatório do imóvel para serviço de praia ' + width + 'px');
  await page.goto(origin + '/');
  console.log(`${width}px: home → serviço de praia fictício → Relatório vazio por teclado (JS ${activeJs})`);
}

async function listingExerciseFromHome(page, width, activeJs = true) {
  const route = '/blog/uma-ficha-tres-anuncios-imobiliarios.html#exercicio-uma-base-ficticia-e-tres-condicoes-diferentes';
  const example = page.getByRole('link', {name:'Veja um exemplo fictício com uma única ficha', exact:true});
  const previous = page.getByRole('link', {name:'Veja como a Oficina sinaliza a dúvida em um exemplo fictício', exact:true});
  assert.equal(await page.locator('a[href="' + route + '"]').count(), 1);
  await previous.focus();
  await page.keyboard.press('Tab');
  assert(await example.evaluate(el => el === document.activeElement));
  await followTopicWithKeyboard(page, example, route, 'home → exercício fictício de venda e temporada');
  const destination = page.locator('h2#exercicio-uma-base-ficticia-e-tres-condicoes-diferentes:target');
  assert.equal(await destination.innerText(), 'Exercício: uma base fictícia e três condições diferentes');
  assert.match(await destination.locator('xpath=..').innerText(), /não são uma oferta/i);
  await page.goBack();
  await page.waitForURL(origin + '/');

  const districtFromHomePath = '/blog/uma-ficha-tres-anuncios-imobiliarios.html#bairro-divergente-locacao-anual';
  const districtFromHome = page.getByRole('link', {name:'Confira o bairro antes de publicar', exact:true});
  const officeBeforeDistrict = page.getByRole('link', {name:'teste voltar aos campos sem perder a revisão', exact:true});
  assert.equal(await page.locator('a[href="' + districtFromHomePath + '"]').count(), 1);
  await officeBeforeDistrict.focus();
  await page.keyboard.press('Tab');
  assert(await districtFromHome.evaluate(el => el === document.activeElement), 'the new district link follows the Oficina example');
  await followTopicWithKeyboard(page, districtFromHome, districtFromHomePath, 'home → bairro divergente');
  const districtFromHomeHeading = page.locator('h3#bairro-divergente-locacao-anual:target');
  await districtFromHomeHeading.waitFor({state:'visible'});
  assert.match(await districtFromHomeHeading.locator('xpath=following-sibling::p[1]').innerText(), /FICT-02.*Bairro A.*Bairro B.*pendente/s);
  const districtReport = page.getByRole('link', {name:'Registre a dúvida nos campos de evidências do Relatório do imóvel', exact:true});
  await followTopicWithKeyboard(page, districtReport, '/apps/relatorio-imovel/#evidencias-da-visita', 'bairro divergente → Relatório');
  const districtReportPending = page.locator('fieldset#evidencias-da-visita:target').getByLabel('Pontos a confirmar',{exact:true});
  await districtReportPending.waitFor({state:'visible'});
  assert.equal(await districtReportPending.inputValue(), '');
  await noOverflow(page, 'home → bairro divergente → Relatório ' + width);
  await page.goto(origin + '/', {waitUntil:'domcontentloaded'});

  const roomsPath = '/apps/revisor-anuncios/#input-heading';
  const roomsLink = page.getByRole('link', {name:'Compare a contagem de quartos no Revisor', exact:true});
  assert.match(await roomsLink.locator('xpath=..').innerText(), /carregue o exemplo fictício do mesmo imóvel \(2 na ficha, 3 no anúncio\)/);
  assert.equal(await page.locator('a[href="' + roomsPath + '"]').count(), 1);
  await districtFromHome.focus();
  await page.keyboard.press('Tab');
  const modalityStatus = page.getByRole('link', {name:'Veja como registrar a venda separadamente',exact:true});
  assert.equal(await modalityStatus.getAttribute('href'), '/apps/guia-de-uso.html#venda-e-locacao-status-separados');
  assert(await modalityStatus.evaluate(a => a === document.activeElement), 'the modalities shortcut follows the existing district example');
  await page.keyboard.press('Tab');
  assert(await roomsLink.evaluate(a => a === document.activeElement), 'Revisor follows the modalities shortcut');
  await followTopicWithKeyboard(page, roomsLink, roomsPath, 'home → comparação de quartos');
  const entry = page.locator('#input-heading:target');
  assert.equal(await entry.innerText(), 'Ficha e versões do anúncio');
  const loadSample = page.getByRole('button', {name:'Carregar exemplo fictício', exact:true});
  const report = page.locator('#report');
  assert(await report.isHidden(), 'the report only appears after comparison');
  if (activeJs) {
    await loadSample.press('Enter');
    assert.equal(await page.locator('#ref-rooms').inputValue(), '2');
    assert.equal(await page.locator('#v1-rooms').inputValue(), '3');
    await page.getByRole('button', {name:'Comparar as versões', exact:true}).press('Enter');
    await report.waitFor({state:'visible'});
    assert.match(await report.locator('.report-note p.no-print').innerText(), /Exemplo fictício.*2 dormitórios, sendo 1 suíte.*3 quartos.*dependência separadamente.*Trate a divergência como pendente/s);
  } else {
    assert(await loadSample.isDisabled(), 'no-JS does not offer a nonfunctional demo');
    assert.match(await page.locator('.workspace noscript').innerText(), /Ative o JavaScript do navegador para preencher e comparar os campos/);
  }
  await noOverflow(page, 'home → comparação de quartos ' + width + ' (JS ' + activeJs + ')');
  await page.goto(origin + '/', {waitUntil:'domcontentloaded'});
  const briefingRoute = '/blog/briefing-imobiliario-para-ia.html';
  const briefing = page.getByRole('link',{name:'consulte o checklist do Guia de briefing',exact:true});
  const beach = page.getByRole('link',{name:'Confira o serviço de praia antes de anunciar',exact:true});
  assert.equal(await page.locator('a[href="' + briefingRoute + '"]').count(), 1);
  await beach.focus();
  await page.keyboard.press('Tab');
  assert(await briefing.evaluate(a => a === document.activeElement), 'the checklist follows the last existing preparation example');
  await followTopicWithKeyboard(page, briefing, briefingRoute, 'home → checklist do Guia de briefing');
  const briefingChecklist = page.getByRole('heading', {name:'Checklist antes da publicação',exact:true}).locator('xpath=..');
  const reviewer = briefingChecklist.getByRole('link', {name:'compare os campos no Revisor de anúncios',exact:true});
  assert.match(await briefingChecklist.innerText(), /autorizado.*conferência do texto e das fotos continua manual/s);
  await noOverflow(page, 'Guia de briefing ' + width);
  await followTopicWithKeyboard(page, reviewer, roomsPath, 'checklist do briefing → Revisor');
  assert.equal(await page.locator('h2#input-heading:target').innerText(), 'Ficha e versões do anúncio');
  assert.equal(await page.locator('#property').inputValue(), '');
  assert(await page.locator('#report').isHidden(), 'no report opens automatically');
  await page.goto(origin + '/', {waitUntil:'domcontentloaded'});
  console.log(`${width}px: home → checklist do Guia de briefing → Revisor, por teclado (JS ${activeJs})`);

  const approvalPath = '/apps/guia-de-uso.html#aprovar-por-canal';
  const approval = page.getByRole('link',{name:'Veja como registrar a aprovação por canal',exact:true});
  assert.equal(await page.locator('a[href="' + approvalPath + '"]').count(),1);
  await briefing.focus();
  await page.keyboard.press('Tab');
  assert(await approval.evaluate(a => a===document.activeElement && a.matches(':focus-visible')));
  await followTopicWithKeyboard(page, approval, approvalPath, 'home → exercício de aprovação por canal');
  const title = page.locator('#aprovar-por-canal:target');
  await title.and(page.locator(':focus')).waitFor({state:'visible'});
  assert.equal(await title.innerText(),'Texto revisado: a liberação vale para quais canais?');
  const box = () => title.evaluate(el=>{
    const r=el.getBoundingClientRect();
    return {top:r.top,bottom:r.bottom,height:innerHeight,menu:document.querySelector('.pd-site-header')?.getBoundingClientRect().bottom ?? 0};
  });
  const inView = r => r.top>=r.menu && r.bottom<=r.height;
  let r=await box();
  for(let i=0;i<30 && !inView(r);i++) {
    await new Promise(resolve=>setTimeout(resolve,50));
    r=await box();
  }
  assert(inView(r), `${width}px: aprovação por canal visível (JS ${activeJs}): ${JSON.stringify(r)}`);
  const section = title.locator('xpath=..');
  assert.match(await section.innerText(), /Exercício fictício.*site autorizado, publicação ainda não conferida.*canal de reservas aguardando aprovação/s);
  const next = section.getByRole('link',{name:'conferência por acomodação do Revisor de anúncios',exact:true});
  await page.keyboard.press('Tab');
  assert(await next.evaluate(a=>a===document.activeElement), 'primeiro Tab leva ao Revisor');
  await followTopicWithKeyboard(page, next, '/apps/revisor-anuncios/#conferencia-hospedagem', 'aprovação por canal → Revisor');
  assert.equal(await page.locator('#conferencia-hospedagem:target #accommodation-notes').inputValue(),'');
  assert(await page.locator('#accommodation-result').isHidden());
  await page.goto(origin + '/', {waitUntil:'domcontentloaded'});
  console.log(`${width}px: Home → exercício de aprovação → Revisor sem preenchimento (JS ${activeJs})`);
}

async function oficinaRevisionExerciseFromHome(page, width) {
  const route = '/cases/rede-aplicativos-praia-digital.html#oficina-voltar-ao-formulario';
  const exercise = page.getByRole('link', {name:'teste voltar aos campos sem perder a revisão', exact:true});
  const earlier = page.getByRole('link', {name:'Veja um exemplo fictício com uma única ficha', exact:true});
  await earlier.focus();
  await page.keyboard.press('Tab');
  assert(await exercise.evaluate(el => el === document.activeElement), 'the Oficina exercise follows the listing exercise');
  await followTopicWithKeyboard(page, exercise, route, 'home → exercício fictício de revisão na Oficina');
  const title = page.locator('h3#oficina-voltar-ao-formulario:target');
  assert.equal(await title.innerText(), 'Volte ao formulário de origem sem perder a revisão');
  assert.equal(await title.getAttribute('tabindex'), '-1');
  assert.match(await title.locator('xpath=following-sibling::p[1]').innerText(), /Exercício fictício.*sem destinatário real/);
  await noOverflow(page, 'exercício fictício da Oficina ' + width);
  const fields = title.locator('xpath=following-sibling::ol[1]').getByRole('link', {name:'Abra os campos do imóvel na Oficina', exact:true});
  await followTopicWithKeyboard(page, fields, '/apps/oficina-ia-imobiliaria/#listing', 'exercício fictício → campos do imóvel');
  await page.locator('#listing:target').waitFor({state:'visible'});
  await page.goto(origin + '/', {waitUntil:'load'});
}

async function checklistUndoHintFromHome(page, width, appHighlight) {
  const visitPath = '/apps/checklist-vistoria/#groups';
  const visitLink = appHighlight.getByRole('link', { name: 'Abra os itens do Checklist de Vistoria', exact: true });
  assert.match(await visitLink.locator('xpath=..').innerText(),/Marcou por engano\? Dá para desfazer só aquele item\./);
  assert.equal(await page.locator('a[href="' + visitPath + '"]').count(), 1);
  assert.equal(await visitLink.getAttribute('href'), visitPath);
  assert.match(await appHighlight.locator('.home-inspection-after').innerText(), /Ver a vaga não confirma que ela pertence à unidade\. Confirme a quantidade com o responsável e siga do Checklist ao Revisor para comparar as duas versões do anúncio\./);
  await visitLink.focus();
  assert(await visitLink.evaluate(link => link === document.activeElement));
  await page.keyboard.press('Enter');
  await page.waitForURL(origin + visitPath);
  const visitItems = page.locator('#groups:target').and(page.getByRole('region', { name: 'Itens da vistoria' }));
  await visitItems.getByRole('heading', { name: /Maresia & Umidade/ }).waitFor({ state: 'visible' });
  assert.equal(await visitItems.getAttribute('aria-describedby'),'visit-toggle-hint');
  const review = page.getByRole('link',{name:'Compare a quantidade nas duas versões do anúncio no Revisor (abre em nova aba)',exact:true});
  assert.equal(await review.getAttribute('href'), '/apps/revisor-anuncios/#input-heading');
  const hint = page.locator('#visit-toggle-hint');
  assert.equal(await hint.innerText(),'Para desfazer a marcação de um item, acione novamente o botão selecionado.');
  const geometry = () => page.evaluate(() => {
    const hint = document.getElementById('visit-toggle-hint').getBoundingClientRect();
    const nav = document.querySelector('.pd-site-header');
    return {top:hint.top,bottom:hint.bottom,header:nav?.getBoundingClientRect().bottom ?? null,
      height:innerHeight,focus:document.activeElement.id,scrollY};
  });
  await page.waitForFunction(() => {
    const target = document.querySelector('#groups:target');
    const nav = document.querySelector('.pd-site-header');
    const hint = document.getElementById('visit-toggle-hint').getBoundingClientRect();
    return target===document.activeElement && !!nav
      && hint.top>=Math.max(0,nav.getBoundingClientRect().bottom) && hint.bottom<=innerHeight;
  }).catch(async error => { throw new Error(`${width}px: aviso da vistoria/foco após Enter ${JSON.stringify(await geometry())}`, {cause:error}); });
  console.log(`${width}px: home → itens da vistoria; instrução inteira acima da lista, abaixo do menu; foco no destino ${JSON.stringify(await geometry())}`);
  return visitLink;
}

async function listingPilotScope(page, width) {
  const practice = page.getByRole('region', {name:'Como começamos', exact:true});
  const scope = practice.locator('h3 + p');
  await scope.waitFor({state:'visible'});
  assert.deepEqual(await scope.locator('strong').allTextContents(), ['Análise inicial gratuita:', 'Piloto pago:']);
  assert.match(await scope.innerText(), /link público.*não ativa o piloto.*escopo e orçamento acordados.*divergências entre o anúncio e a ficha de referência.*campos combinados.*Sua equipe valida o que está confirmado e o que segue pendente.*Não acessamos contas nem editamos anúncios automaticamente/);
  await noOverflow(page, 'free listing review and paid pilot ' + width);
}

async function homepage(page, width) {
  await page.goto(origin + '/', { waitUntil: 'load' });
  const header = page.locator('.pd-site-header');
  await header.waitFor();
  assert.equal(await header.count(), 1, 'use the navigation-built artifact');
  assert.equal(await page.locator('main').count(), 1);
  assert.equal(await page.locator('h1').count(), 1);
  assert.equal(await page.locator('#produtos-comparacao').count(), 1);
  assert.equal(await page.locator('#planos-praia-digital').count(), 0, 'legacy plan injection must not duplicate comparison');
  const topics = page.locator('.topic-card');
  assert.equal(await topics.count(), 8);
  const highlights = page.locator('.highlight-grid > .highlight');
  assert.equal(await page.locator('.highlight-grid > *').count(), 4);
  for (const path of ['/apps/guia-de-uso.html', '/anfitrioes/checklists-anfitrioes.html#safety-title', '/compras/verao.html']) {
    assert.equal(await highlights.locator('a[href="' + path + '"]').count(), 1, `preserve the existing highlight for ${path}`);
  }
  const anonymizedCase = highlights.filter({ has: page.getByRole('heading', { name: 'Venda financiada com entrega formalizada', exact: true }) });
  assert.equal(await anonymizedCase.count(), 1);
  const anonymizedTag = anonymizedCase.locator('.tag');
  await anonymizedTag.waitFor({ state: 'visible' });
  assert.equal((await anonymizedTag.textContent()).trim(), 'Caso real anonimizado');
  await anonymizedCase.getByText('Relato anonimizado; não é promessa de resultado nem depoimento atribuído à plataforma.', { exact: true }).waitFor({ state: 'visible' });
  const anonymizedPath = '/cases/case-venda-financiada-entrega-formalizada-2026.html';
  const anonymizedLink = anonymizedCase.getByRole('link', { name: /Ler case profissional/ });
  assert.equal(await anonymizedLink.getAttribute('href'), anonymizedPath);
  await anonymizedLink.press('Enter');
  await page.waitForURL(origin + anonymizedPath);
  await page.getByRole('heading', { name: 'Venda residencial financiada: da negociação à entrega formalizada', exact: true, level: 1 }).waitFor({ state: 'visible' });
  await page.goBack();
  await page.waitForURL(origin + '/');
  const appHighlight = page.locator('.highlight').filter({ has: page.getByRole('heading', { name: 'Da simulação à próxima decisão', exact: true }) });
  assert.equal(await appHighlight.getByRole('link', { name: 'Abrir guia de uso dos apps', exact: true }).getAttribute('href'), '/apps/guia-de-uso.html');
  const visitLink = await checklistUndoHintFromHome(page, width, appHighlight);
  await page.goBack();
  await page.waitForURL(origin + '/');
  await hectareExerciseFromHome(page, width);
  await listingExerciseFromHome(page, width);
  await beachServiceExampleFromHome(page, width);
  await oficinaRevisionExerciseFromHome(page, width);
  const reviewPath = '/apps/revisor-anuncios/#conferencia-hospedagem';
  const reviewLink = appHighlight.getByRole('link', { name: 'Confira a capacidade da acomodação no site e no canal de reservas', exact: true });
  assert.equal(await page.locator('a[href="' + reviewPath + '"]').count(), 1);
  const reviewGuidance = reviewLink.locator('xpath=..');
  assert.match(await reviewGuidance.innerText(), /Confira lotação e camas separadamente; leve manualmente só as perguntas pendentes à Pauta de retorno do Relatório\./);
  assert.deepEqual(await reviewGuidance.locator('a').evaluateAll(links => links.map(link => link.getAttribute('href'))),
    [reviewPath, '/apps/relatorio-imovel/#pauta-de-retorno', '/ia/ia-atendimento.html#triagem-camas-e-berco', '/apps/guia-de-uso.html#capacidade-da-familia-a-confirmar']);
  await reviewGuidance.getByRole('link', { name: 'Veja um exemplo fictício sobre camas e berço', exact: true }).waitFor({ state: 'visible' });
  const existingGuide = appHighlight.getByRole('link', { name: 'Abrir guia de uso dos apps', exact: true });
  const networkCase = appHighlight.getByRole('link', { name: 'Veja como corrigimos sete links da rede ASF', exact: true });
  await existingGuide.focus();
  const visitNotes = appHighlight.getByRole('link', { name: 'registre as dúvidas no Relatório do imóvel', exact: true });
  const listingGuide = appHighlight.getByRole('link', { name: 'Prepare e revise um anúncio de imóvel', exact: true });
  const hectareExample = appHighlight.getByRole('link', { name:'Compare hectares e m² em um exercício fictício', exact:true });
  const areaExample = appHighlight.getByRole('link', { name: 'Veja como a Oficina sinaliza a dúvida em um exemplo fictício', exact: true });
  const previewExample = appHighlight.getByRole('link', {name:'veja como voltar da prévia ao preenchimento',exact:true});
  const parkingQuestion = appHighlight.getByRole('link', {name:'Veja que pergunta encaminhar ao proprietário',exact:true});
  const listingExercise = appHighlight.getByRole('link', {name:'Veja um exemplo fictício com uma única ficha', exact:true});
  const oficinaRevisionExercise = appHighlight.getByRole('link', {name:'teste voltar aos campos sem perder a revisão', exact:true});
  const visitProblems = appHighlight.getByRole('link', {name:'Revise os itens marcados como problema no Checklist',exact:true});
  const visitExample = appHighlight.getByRole('link',{name:'veja como transformar uma pendência da vistoria em pergunta',exact:true});
  const prepareVisit = appHighlight.getByRole('link', {name:'Prepare uma pergunta sobre o anúncio',exact:true});
  const districtExercise = appHighlight.getByRole('link', {name:'Confira o bairro antes de publicar', exact:true});
  const modeStatusExercise = appHighlight.getByRole('link', {name:'Veja como registrar a venda separadamente', exact:true});
  const roomsExercise = appHighlight.getByRole('link', {name:'Compare a contagem de quartos no Revisor', exact:true});
  const homePartialReturn = appHighlight.getByRole('link',{name:'Veja como atualizar só a dúvida que ficou em aberto',exact:true});
  const homeAgendaRoute = '/apps/relatorio-imovel/#pauta-de-retorno';
  const homeAgenda = appHighlight.getByRole('link', { name: 'abra a pauta de retorno no Relatório', exact: true });
  assert.equal(await homeAgenda.getAttribute('href'), homeAgendaRoute);
  for (const next of [prepareVisit, visitLink, visitNotes, previewExample, parkingQuestion, visitProblems, visitExample, homePartialReturn, homeAgenda, listingGuide, hectareExample, areaExample, listingExercise, oficinaRevisionExercise, districtExercise, modeStatusExercise, roomsExercise, appHighlight.getByRole('link', {name:'Confira o serviço de praia antes de anunciar', exact:true}), appHighlight.getByRole('link', {name:'consulte o checklist do Guia de briefing', exact:true}), appHighlight.getByRole('link', {name:'Veja como registrar a aprovação por canal', exact:true}), networkCase, reviewLink]) {
    await page.keyboard.press('Tab');
    assert.equal(await next.evaluate(el => el === document.activeElement), true);
  }
  await page.keyboard.press('Enter');
  await page.waitForURL(origin + reviewPath);
  const review = page.locator('#conferencia-hospedagem:target');
  await review.getByRole('heading', { name: 'Conferência por acomodação', exact: true }).waitFor({ state: 'visible' });
  assert.match(await review.locator('#conferencia-hospedagem-ajuda').innerText(), /conferência manual, sem acessar os canais/);
  const catalogPath = '/apps/?objetivo=preparar#grupo-preparar';
  const returnCatalog = review.getByRole('link', { name: 'Abrir catálogo de preparação de anúncios', exact: true });
  assert.equal(await review.locator('a[href="' + catalogPath + '"]').count(), 1);
  const originalGuide = review.getByRole('link', { name: 'Consultar roteiro de conferência (abre em nova aba)', exact: true });
  assert.equal(await originalGuide.getAttribute('href'), '/apps/guia-de-uso.html#conferencia-reservas');
  assert.equal(await originalGuide.getAttribute('target'), '_blank');
  assert.equal(await originalGuide.getAttribute('rel'), 'noopener noreferrer');
  const originalReport = review.getByRole('link', { name: 'Conferir a pauta de retorno no Relatório do imóvel (abre em nova aba)', exact: true });
  assert.equal(await originalReport.getAttribute('href'), '/apps/relatorio-imovel/#pauta-de-retorno');
  assert.equal(await originalReport.getAttribute('target'), '_blank');
  assert.equal(await originalReport.getAttribute('rel'), 'noopener noreferrer');
  await originalGuide.focus();
  for (const next of [originalReport, returnCatalog]) {
    await page.keyboard.press('Tab');
    assert.equal(await next.evaluate(el => el === document.activeElement), true);
  }
  assert.equal(page.url(), origin + reviewPath);
  await page.keyboard.press('Enter');
  await page.waitForURL(origin + catalogPath);
  await page.waitForFunction(() => document.getElementById('app-goal')?.value === 'grupo-preparar');
  assert.ok(await page.locator('#grupo-preparar:target').isVisible());
  assert.equal(await page.locator('.pd-catalog-group:visible').count(), 1);
  await page.goto(origin + '/');
  const lodgingPath = '/ia/ia-atendimento.html#triagem-grupo-evento';
  const lodgingDemo = page.locator('#temas').getByRole('link', {name:'Triagem fictícia de grupos: pedido não é reserva', exact:true});
  assert.equal(await page.locator('a[href="' + lodgingPath + '"]').count(), 1);
  assert.equal(await lodgingDemo.getAttribute('href'), lodgingPath);
  await lodgingDemo.press('Enter');
  await page.waitForURL(origin + lodgingPath);
  const lodgingSection = page.locator('#triagem-grupo-evento:target');
  await lodgingSection.getByRole('heading', {name:'Pedido de hospedagem para um grupo de evento', exact:true}).waitFor({state:'visible'});
  assert.match(await lodgingSection.innerText(), /Exemplo fictício/);
  const lodgingReplyPath = '/anfitrioes/central-stays.html#msg-pedido-recebido';
  const lodgingReply = lodgingSection.getByRole('link', {name:'abra o modelo de resposta a um pedido ainda não confirmado', exact:true});
  assert.equal(await lodgingReply.getAttribute('href'), lodgingReplyPath);
  await lodgingReply.press('Enter');
  await page.waitForURL(origin + lodgingReplyPath);
  await page.locator('#msg-pedido-recebido:target').waitFor({state:'visible'});
  assert.match(await page.locator('#texto-pedido-recebido').innerText(), /A reserva ainda não está confirmada/);
  const cardContact = page.locator('#guias article.card').filter({has:page.getByRole('heading', {name:'Dúvidas sobre serviços',exact:true})}).getByRole('link', {name:'Abrir rascunho de e-mail →',exact:true});
  const footerContact = page.getByRole('link', {name:'Falar com a equipe por e-mail',exact:true});
  assert.match(await cardContact.locator('xpath=..').innerText(), /O link abre um rascunho; nada é enviado automaticamente/);
  const contactSubject = 'Contato — Central Stays: ferramentas para anfitriões | Praia Digital';
  for (const [link, body] of [[cardContact, "Olá, acessei a Central Stays da Praia Digital e quero informações sobre os serviços."], [footerContact, "Olá, quero conhecer os serviços para anfitriões da Praia Digital."]]) {
    assert(await link.isVisible());
    const email = new URL(await link.getAttribute('href'));
    assert.equal(email.protocol, 'mailto:');
    assert.equal(email.pathname, 'comercial@praia.digital');
    assert.deepEqual([...email.searchParams], [['subject', contactSubject], ['body', body]]);
    assert.equal(await link.getAttribute('target'), null);
  }
  const faqQuestion = page.locator('#faq details').filter({has:page.getByText('Como contratar um serviço?', {exact:true})});
  await faqQuestion.locator('summary').press('Enter');
  const visibleAnswer = await faqQuestion.locator('p').innerText();
  assert.match(visibleAnswer, /comercial@praia\.digital/);
  const faqSchema = (await page.locator('script[type="application/ld+json"]').allTextContents()).map(value => JSON.parse(value)).find(value => value['@type'] === 'FAQPage');
  assert.equal(faqSchema.mainEntity.find(entry => entry.name === 'Como contratar um serviço?').acceptedAnswer.text, visibleAnswer);
  await page.goBack();
  await page.waitForURL(origin + lodgingPath);
  await page.goBack();
  await page.waitForURL(origin + '/');
  assert.equal(await page.locator('main article[aria-labelledby="roteiro-destino"]').count(), 0, 'long-form content moved out of home');
  const routes = await topics.evaluateAll(nodes => nodes.map(n => ({href:n.getAttribute('href'),title:n.querySelector('h3').textContent})));
  for (const route of routes) {
    const card = page.locator('.topic-card[href="' + route.href + '"]');
    await card.focus();
    assert.equal(await card.evaluate(el => getComputedStyle(el).outlineStyle), 'solid');
    assert((await card.boundingBox()).height >= 44);
    if (route.href === '/temas/encontrar-imovel.html') {
      assert.equal(await card.locator('p').innerText(), 'Defina critérios de busca ou consulte o checklist da visita.');
    }
    if (route.href === '/temas/profissionais-e-empresas.html') {
      assert.match(await card.innerText(), /preparar e revisar anúncios na Oficina gratuita/);
    }
    if (route.href === '/temas/aplicativos.html') {
      assert.match(await card.innerText(), /Planeje a entrada, simule o retorno da temporada ou revise um anúncio/);
      assert.equal(await card.locator('.topic-action').innerText(), 'Ver ferramentas e roteiros');
    }
    await card.press('Enter');
    await page.waitForURL(origin + route.href);
    assert.equal(await page.locator('h1').innerText(), route.title);
    await noOverflow(page, route.href + ' ' + width);
    if (route.href === '/temas/encontrar-imovel.html') {
      const buyer = page.locator('#imoveis');
      assert.equal(await buyer.getByRole('link', {name:'Veja um exercício fictício de perfil de compra',exact:true}).getAttribute('href'), '/blog/assistente-virtual-compradores-litoral-2026.html#exercicio-perfil-de-compra');
      assert.equal(await buyer.getByRole('link', {name:'Veja o que observar na visita com o Checklist de Vistoria',exact:true}).getAttribute('href'), '/apps/checklist-vistoria/#perguntas-da-visita');
      if (width === 320 || width === 390) await rivieraAccessFromBuyerTopic(page, width);
    }
    if (route.href === '/temas/profissionais-e-empresas.html') {
      const theme = origin + route.href;
      if (width === 320 || width === 390) {
        const stockPath = '/ia/marketplaces/piloto/#ultima-unidade';
        const stock = page.getByRole('link', { name: 'abra o roteiro com dados fictícios', exact: true });
        assert.equal(await page.getByRole('link', { name: 'Conheça o Estoque Vivo', exact: true }).getAttribute('href'), '/ia/marketplaces/#estoque-vivo');
        await followTopicWithKeyboard(page, stock, stockPath, `roteiro de estoque fictício ${width}px`);
        const stockDemo = page.locator('#ultima-unidade:target');
        await stockDemo.getByRole('heading', { name: 'Dois pedidos, uma unidade: o que decidir antes do teste', exact: true }).waitFor({state:'visible'});
        assert.match(await stockDemo.innerText(), /produto fictício/);
        await noOverflow(page, `roteiro de estoque fictício ${width}px`);
        await page.goBack();
        await page.waitForURL(theme);
        console.log(`${width}px: home → Profissionais → roteiro de estoque fictício por teclado e retorno`);
        const reviewer = '/apps/revisor-anuncios/#input-heading';
        const link = page.getByRole('link', {name:'compare as duas contagens no Revisor de anúncios', exact:true});
        assert.equal(await link.getAttribute('href'), reviewer);
        await link.press('Enter');
        await page.waitForURL(origin + reviewer);
        const title = page.getByRole('heading', {name:'Ficha e versões do anúncio', exact:true, level:2})
          .and(page.locator('#input-heading:target'));
        await title.waitFor({state:'visible'});
        const headingLayout = (diagnose = false) => {
          const heading = document.querySelector('#input-heading:target');
          const header = document.querySelector('.pd-site-header');
          if (!heading || !header) return diagnose ? {target:!!heading, header:!!header} : false;
          const rect = heading.getBoundingClientRect();
          const menuBottom = header.getBoundingClientRect().bottom;
          const topElement = document.elementFromPoint(rect.left + Math.min(8, rect.width / 2), rect.top + rect.height / 2);
          const uncovered = heading.contains(topElement);
          if (diagnose) return {top:rect.top, bottom:rect.bottom, menuBottom, viewport:innerHeight,
            uncovered, hit:topElement?.tagName, hitId:topElement?.id};
          return rect.top >= menuBottom && rect.bottom <= innerHeight && uncovered;
        };
        try {
          await page.waitForFunction(headingLayout, false, {timeout:5000});
        } catch (error) {
          const layout = await page.evaluate(headingLayout, true);
          throw new Error(`Revisor heading obstructed at ${width}px: ${JSON.stringify(layout)}`, {cause:error});
        }
        await noOverflow(page, `revisor #input-heading ${width}px`);
        const firstControl = page.getByRole('button', {name:'Carregar exemplo fictício', exact:true});
        await page.waitForFunction(() => document.querySelector('#example')?.disabled === false);
        await page.keyboard.press('Tab');
        assert(await firstControl.evaluate(button => button === document.activeElement),
          'first Tab after the deep link goes to the comparison section, not the site menu');
        await page.goBack();
        await page.waitForURL(theme);
        console.log(`${width}px: home → Profissionais → Revisor: título visível, sem sobreposição ou transbordo, primeiro Tab e retorno`);
      }
      const example = page.getByRole('link', {name:'Veja um exemplo com uma ficha fictícia', exact:true});
      const workshop = page.getByRole('link', {name:'monte o briefing na Oficina gratuita', exact:true});
      assert.equal(await example.getAttribute('href'), '/servicos/ia-para-imobiliarias.html#teste-um-anuncio');
      assert.equal(await workshop.getAttribute('href'), '/apps/oficina-ia-imobiliaria/#listing');
      await example.press('Enter');
      await page.waitForURL(origin + '/servicos/ia-para-imobiliarias.html#teste-um-anuncio');
      assert(await page.getByRole('heading', {name:'Teste um anúncio antes de propor um piloto', exact:true}).isVisible());
      await listingPilotScope(page, width);
      const practice = page.getByRole('region', {name:'Como começamos', exact:true});
      const fullExercisePath = '/blog/uma-ficha-tres-anuncios-imobiliarios.html';
      const fullExercise = practice.getByRole('link', {name:'Veja como usar uma ficha para venda, aluguel mensal e temporada', exact:true});
      assert.equal(await page.locator('a[href="' + fullExercisePath + '"]').count(), 1);
      assert.equal(await fullExercise.getAttribute('href'), fullExercisePath);
      await fullExercise.press('Enter');
      await page.waitForURL(origin + fullExercisePath);
      await page.getByRole('heading', {name:'Uma ficha, três anúncios: venda, locação mensal e temporada', exact:true, level:1}).waitFor({state:'visible'});
      await page.goBack();
      await page.waitForURL(origin + '/servicos/ia-para-imobiliarias.html#teste-um-anuncio');
      await page.goBack();
      await page.waitForURL(theme);
      await workshop.press('Enter');
      await page.waitForURL(origin + '/apps/oficina-ia-imobiliaria/#listing');
      const briefingForm = page.getByRole('form', {name:'1. Briefing e revisão de completude', exact:true});
      await briefingForm.waitFor({state:'visible'});
      await checkBriefingTitleAndFocus(page,'listing');
      const firstInput = briefingForm.getByLabel('Tipo do imóvel', {exact:true});
      await page.waitForFunction(() => {
        const form = document.querySelector('#listing:target');
        const nav = document.querySelector('.pd-site-header');
        const input = form?.querySelector('[name="tipo"]');
        if (!form || !nav || !input || input.disabled || form !== document.activeElement) return false;
        const range = document.createRange();
        range.selectNodeContents(input.labels[0]);
        return range.getBoundingClientRect().top >= nav.getBoundingClientRect().bottom
          && input.getBoundingClientRect().bottom <= innerHeight;
      });
      await page.keyboard.press('Tab');
      assert.ok(await firstInput.evaluate(input => document.activeElement === input));
      await page.goBack();
      await page.waitForURL(theme);
      const handoffPath = '/apps/oficina-ia-imobiliaria/#result-handoff';
      const handoffLink = page.getByRole('link', {name:'consulte o Revisor e o Relatório sem fechar a Oficina', exact:true});
      assert.equal(await page.locator('a[href="' + handoffPath + '"]').count(), 1);
      assert.equal(await handoffLink.getAttribute('href'), handoffPath);
      await handoffLink.press('Enter');
      await page.waitForURL(origin + handoffPath);
      const handoff = page.locator('#result-handoff:target');
      await handoff.waitFor({state:'visible'});
      assert.equal(await handoff.getByRole('link', {name:/abre em nova aba/}).count(), 2);
      assert.match(await handoff.innerText(), /Nenhum dado passa de um aplicativo para o outro/);
      await page.waitForFunction(() => {
        const start = document.querySelector('#result-handoff:target strong');
        const navBottom = document.querySelector('.pd-site-header')?.getBoundingClientRect().bottom ?? 0;
        if (!start) return false;
        const bounds = start.getBoundingClientRect();
        return bounds.top >= navBottom && bounds.bottom <= innerHeight;
      });
      await noOverflow(page, 'oficina handoff ' + width);
      await page.goBack();
      await page.waitForURL(theme);
      const demoPage = '/ia/ia-atendimento.html';
      const otherBusinesses = page.getByRole('region', {name:'Para outros negócios', exact:true});
      assert.equal(await otherBusinesses.getByRole('listitem').count(), 3);
      const demos = [
        ['triagem-orcamentos', 'Pedir os detalhes que faltam em um orçamento', 'Triagem de um pedido de orçamento'],
        ['triagem-pre-reserva', 'Conferir uma dúvida de hospedagem antes da reserva', 'Triagem de uma dúvida antes da reserva'],
        ['disponibilidade-do-kit', 'Calcular quantos kits podem ser montados com os itens', 'Quantos kits poderiam ser montados?'],
      ];
      for (const [anchor, label, heading] of demos) {
        const demoPath = demoPage + '#' + anchor;
        const link = otherBusinesses.getByRole('link', {name:label, exact:true});
        assert.equal(await page.locator('a[href="' + demoPath + '"]').count(), 1);
        assert.equal(await link.getAttribute('href'), demoPath);
        await link.press('Enter');
        await page.waitForURL(origin + demoPath);
        const target = page.locator('#' + anchor + ':target');
        await target.getByRole('heading', {name:heading, exact:true}).waitFor({state:'visible'});
        assert.match(await target.innerText(), /[Ee]xemplo fictício/);
        await page.goBack();
        await page.waitForURL(theme);
      }
      console.log(`${width}px: home → tema Profissionais → Oficina, anúncio e três demonstrações fictícias`);
    }
    await page.getByRole('link', {name:'Escolher outro assunto',exact:true}).press('Enter');
    await page.waitForURL(origin + '/#temas');
  }
  if (width === 320 || width === 390) {
    await postLeaseFromHome(page, width);
    if (width === 390) {
      await financingExamplesFromTheme(page, width);
      await separatePurchaseBudgetFromHome(page, width);
      await estimatorVisitCaseFromGuide(page, width);
      await retiredListingFromHome(page, width);
    }
    await buyingAppsFromHome(page, width);
    await acquisitionCostsHandoff(page, width);
    await officeBriefingFromHome(page, width);
    await appExamplesLayoutFromHome(page, width);
    await incomeShortcutFromHome(page, width);
    await acquisitionCostsToIncome(page, width);
    await appreciationHandoff(page, width);
    await downPaymentResultFocus(page, width);
    await page.goto(origin + '/apps/guia-de-uso.html#comprar');
    const consortiumPath = '/apps/calculadora-consorcio/';
    const consortium = page.locator('#comprar').getByRole('link', { name: 'Consórcio', exact: true });
    await followTopicWithKeyboard(page, consortium, consortiumPath, `calculadora de consórcio ${width}px`);
    const simulate = page.getByRole('button', { name: 'Simular consórcio', exact: true });
    const simulation = page.getByRole('region', { name: 'Resultado da simulação', exact: true });
    const credit = page.getByLabel('Crédito desejado (R$)', { exact: true });
    await simulate.press('Enter');
    await simulation.waitFor({ state: 'visible' });
    assert(await simulation.evaluate(el => el === document.activeElement && getComputedStyle(el).outlineStyle === 'solid'));
    assert.match(await simulation.innerText(), /Parcela do consórcio/);
    const nominalPrice = await simulation.locator('#rParcF').innerText();
    const example = {
      credit: await credit.inputValue(),
      term: await page.getByLabel('Prazo (meses)', {exact:true}).inputValue(),
      annualRate: await page.getByLabel('Taxa nominal do financiamento (% a.a., dividida por 12)', {exact:true}).inputValue(),
    };
    await page.waitForFunction(() => {
      const top = document.getElementById('result').getBoundingClientRect().top;
      const headerBottom = document.querySelector('.pd-site-header')?.getBoundingClientRect().bottom || 0;
      return top >= headerBottom - 1 && top < innerHeight;
    });
    await noOverflow(page, `resultado de consórcio ${width}px`);
    await credit.fill('0');
    assert(await simulation.isHidden());
    assert(await credit.evaluate(el => el === document.activeElement), 'editing keeps the field focus');
    await simulate.press('Enter');
    assert(await simulation.isHidden());
    assert(await credit.evaluate(el => el === document.activeElement && el.getAttribute('aria-invalid') === 'true'));
    assert(await page.getByRole('alert').isVisible());
    console.log(`${width}px: consórcio válido recebe foco; editar e erro mantêm foco no campo`);
    const priceExercise = page.getByRole('link', {name:'Simulador de financiamento SAC × Price',exact:true});
    assert.match(await priceExercise.locator('xpath=..').innerText(), /Exercício com dados fictícios[\s\S]+Não há transferência de dados/);
    await followTopicWithKeyboard(page, priceExercise, '/apps/calculadora-financiamento/#pd-app-title', 'Consórcio → reproduzir Price');
    const financedValue = page.getByLabel('Valor do imóvel (R$)', {exact:true});
    assert.notEqual(await financedValue.inputValue(), example.credit, 'the app loads its own example');
    await financedValue.fill(example.credit);
    await page.getByLabel('Entrada (R$)', {exact:true}).fill('0');
    await page.getByLabel('Juros do financiamento (% a.a.)', {exact:true}).fill(example.annualRate);
    await page.getByLabel('Tipo de taxa', {exact:true}).selectOption('nominal');
    await page.getByLabel('Prazo (meses)', {exact:true}).fill(example.term);
    await page.getByLabel('Seguros e tarifas mensais (R$)', {exact:true}).fill('0');
    await page.getByRole('button', {name:'Comparar SAC e Price',exact:true}).press('Enter');
    const price = page.locator('#resultado').getByRole('row', {name:/Primeira parcela com encargos/}).getByRole('cell').nth(2);
    await price.waitFor({state:'visible'});
    const money = value => Number(value.replace(/[^\d,]/g, '').replace(',', '.'));
    assert.equal(Math.round(money(await price.innerText())), money(nominalPrice), 'Price matches at the Consórcio display precision');
    await financedValue.fill('470000');
    await page.getByRole('button', {name:'Comparar SAC e Price',exact:true}).press('Enter');
    await price.waitFor({state:'visible'});
    const savedPrice = await price.innerText();
    const consortiumShortcut = page.getByRole('link', {name:'abra a Calculadora de Consórcio (em nova aba)',exact:true});
    assert.equal(await consortiumShortcut.getAttribute('href'), consortiumPath + '#tool-main');
    assert.equal(await consortiumShortcut.getAttribute('target'), '_blank');
    assert.equal(await consortiumShortcut.getAttribute('rel'), 'noopener noreferrer');
    assert.match(await page.locator('#consorcio-opcao').innerText(), /não são transferidos[\s\S]+não estima a data da contemplação/);
    const [consortiumTab] = await Promise.all([page.waitForEvent('popup'), consortiumShortcut.press('Enter')]);
    try {
      await consortiumTab.waitForURL(origin + consortiumPath + '#tool-main');
      assert.equal(await consortiumTab.getByLabel('Crédito desejado (R$)', {exact:true}).inputValue(), example.credit);
      assert(await consortiumTab.getByRole('region', {name:'Resultado da simulação',exact:true}).isHidden());
      assert(await consortiumTab.locator('#tool-main').evaluate(el => el === document.activeElement));
      assert.equal(await consortiumTab.evaluate(() => document.referrer), '');
      assert.equal(await consortiumTab.evaluate(() => window.opener), null);
    } finally { await consortiumTab.close(); }
    await page.bringToFront();
    assert.equal(await financedValue.inputValue(), '470000');
    assert.equal(await price.innerText(), savedPrice, 'opening Consórcio preserves the financing calculation');
    assert(await consortiumShortcut.evaluate(el => el === document.activeElement), 'returning to the source preserves the keyboard position');
    console.log(`${width}px: SAC/Price → Consórcio em aba protegida, sem transferir dados`);
    await page.goto(origin + '/');
    const morePaths = page.locator('details.home-app-more');
    assert.equal(await morePaths.getAttribute('open'), null);
    await morePaths.locator('summary').press('Enter');
    const exercisePath = '/cases.html#caso-cidade-e-imovel-ficticio';
    const exercise = morePaths.getByRole('link', { name: 'Veja no exercício fictício como comparar cidades e estimar um imóvel', exact: true });
    await exercise.waitFor({ state: 'visible' });
    await noOverflow(page, `home exercícios de compra ${width}px`);
    await followTopicWithKeyboard(page, exercise, exercisePath, `exercício fictício de compra ${width}px`);
    const target = page.locator('#caso-cidade-e-imovel-ficticio:target');
    await target.getByRole('heading', { name: 'Da escolha de onde pesquisar à estimativa de um imóvel', exact: true }).waitFor({ state: 'visible' });
    assert.match(await target.innerText(), /Exercício com dados fictícios/);
    await noOverflow(page, `exercício fictício de compra ${width}px`);
    console.log(`${width}px: home → descoberta do exercício fictício de compra por teclado`);
    await estimatorVisitCaseFromHome(page, width);
    await incomeCalculatorFromHome(page, width);
    await checklistExportFromHome(page, width);
    if (width === 390) {
      await marketplaceDeepLinkFromHome(page, width);
      await inventoryLabFromHome(page, width);
      await marketplaceGuideKeepsScenario(page, width);
      await roiKeyboardWithoutReload(page, width, true);
    }
    await seasonalComparisonFromHome(page, width);
    await catalogObjectivesFromHome(page, width);
  }
  // Older fragment links still land on the corresponding native topic link.
  for (const anchor of ['apps','jornadas-apps','rede-apps','central-airbnb-booking']) {
    await page.goto(origin + '/#' + anchor);
    const target = page.locator('#' + anchor);
    assert.equal(await target.count(), 1);
    await page.waitForFunction(id => document.getElementById(id).getBoundingClientRect().top >= document.querySelector('.pd-site-header').getBoundingClientRect().bottom - 1, anchor);
  }
  await page.goto(origin + '/');
  await page.screenshot({path:path.join(output,`home-topics-${width}.png`),fullPage:true});
  await noOverflow(page, `home ${width}px`);
  await page.locator('footer').scrollIntoViewIfNeeded();
  await noOverflow(page, `footer ${width}px`);
  const footerBounds = await page.locator('footer .cols').boundingBox();
  assert(footerBounds.x >= -1 && footerBounds.x + footerBounds.width <= width + 1, 'footer columns fit viewport');
  await page.screenshot({ path: path.join(output, `home-footer-${width}.png`) });
  await page.evaluate(() => scrollTo(0, 0));
  const toggle = header.locator('.pd-site-toggle');
  const firstGroup = header.locator('.pd-site-label').first();
  if (width <= 1080) {
    await toggle.click();
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
    await firstGroup.click();
    assert.equal(await firstGroup.getAttribute('aria-expanded'), 'true');
    await noOverflow(page, `open menu ${width}px`);
    await page.keyboard.press('Escape');
    assert.equal(await firstGroup.getAttribute('aria-expanded'), 'false');
    await page.keyboard.press('Escape');
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    await toggle.click();
    await toggle.click();
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false', 'repeated open/close stays consistent');
  } else {
    assert.equal(await toggle.isVisible(), false);
    await firstGroup.focus();
    assert.equal(await firstGroup.getAttribute('aria-expanded'), 'false');
    await page.keyboard.press('Enter');
    assert.equal(await firstGroup.getAttribute('aria-expanded'), 'true');
    await page.keyboard.press('Escape');
    assert.equal(await firstGroup.getAttribute('aria-expanded'), 'false');
  }
  await page.screenshot({ path: path.join(output, `home-hero-${width}.png`) });
}

async function searchJourney(page, width) {
  const query = 'apartamento em Santos com 2 quartos até R$ 500 mil';
  await page.locator('#finalidade').selectOption('Venda');
  await page.locator('#smartsearch input[name="q"]').fill(query);
  await Promise.all([page.waitForURL(url => url.pathname === '/imoveis.html'), page.locator('#smartsearch button[type="submit"]').click()]);
  await page.locator('#lista-imoveis .imoveis-empty').waitFor();
  assert.equal(new URL(page.url()).searchParams.get('q'), query);
  assert.equal(await page.locator('#busca').inputValue(), query);
  assert.equal(await page.locator('#cidade-filtro').inputValue(), 'Santos');
  assert.equal(await page.locator('#categoria-filtro').inputValue(), 'apartamento');
  assert.equal(await page.locator('#quartos-filtro').inputValue(), '2');
  assert.equal(await page.locator('#preco-filtro').inputValue(), '500000');
  assert.equal(await page.locator('#lista-imoveis .property-card').count(), 0);
  await noOverflow(page, `zero results ${width}px`);
  await page.reload({ waitUntil: 'load' });
  assert.equal(await page.locator('#busca').inputValue(), query, 'reload preserves query');
  await page.locator('#busca').fill('casa em Bertioga até R$ 3 milhões');
  await page.locator('#lista-imoveis .property-card').first().waitFor();
  assert.equal(await page.locator('#cidade-filtro').inputValue(), 'Bertioga');
  assert.equal(await page.locator('#categoria-filtro').inputValue(), 'casa');
  const positiveCount = await page.locator('#lista-imoveis .property-card').count();
  assert(positiveCount > 0, 'matching criteria should show listings');
  await page.locator('#cidade-filtro').selectOption('Santos');
  assert.equal(new URL(page.url()).searchParams.get('cidade'), 'Santos');
  await page.goBack();
  await page.waitForFunction(() => document.getElementById('cidade-filtro').value === 'Bertioga');
  assert.equal(await page.locator('#lista-imoveis .property-card').count(), positiveCount);
  await page.goForward();
  await page.waitForFunction(() => document.getElementById('cidade-filtro').value === 'Santos');
  await page.locator('#limpar-busca').click();
  assert.equal(await page.locator('#busca').inputValue(), '');
  assert.equal(await page.locator('#cidade-filtro').inputValue(), '');
  assert.equal(await page.locator('#quartos-filtro').inputValue(), '');
  assert.equal(await page.locator('#preco-filtro').inputValue(), '');
  assert((await page.locator('#lista-imoveis .property-card').count()) >= positiveCount);
  await page.locator('#limpar-busca').click();
  await noOverflow(page, `catalog ${width}px`);
  const legacyQuery = '?q=casa%20em%20Bertioga&preco_max=3000000';
  await page.goto(origin + '/encontrar-imovel.html' + legacyQuery, { waitUntil: 'load' });
  await page.waitForURL(url => url.pathname === '/imoveis.html');
  assert.equal(new URL(page.url()).searchParams.get('q'), 'casa em Bertioga');
  assert.equal(new URL(page.url()).searchParams.get('preco_max'), '3000000');
  assert.match(await page.locator('#search-status').innerText(), /Finalidade pendente/);
  await page.goto(origin+'/imoveis.html?q='+encodeURIComponent('apartamento de 2 quartos até R$ 700 mil em Bertioga'));
  assert.equal(await page.locator('.property-card').count(),0);
  await page.locator('#tipo-filtro').selectOption('Venda');
  // Five approved apartments match 2 bedrooms in Bertioga below R$ 700k.
  assert.equal(await page.locator('.property-card').count(),5);
  const matchingApartments = await page.locator('.property-card a[href^="imoveis/"]').evaluateAll(links => links.map(link => link.getAttribute('href')).sort());
  assert.deepEqual(matchingApartments, [
    'imoveis/apartamento-bertioga-70m2.html',
    'imoveis/apartamento-chacara-vista-linda-65m2.html',
    'imoveis/apartamento-vicente-carvalho-ii-saoc-45m2.html',
    'imoveis/apartamento-vista-linda-65m2.html',
    'imoveis/apartamento-vista-linda-77m2.html'
  ]);
  await page.locator('#tipo-filtro').selectOption('Aluguel');
  assert.equal(await page.locator('#preco-filtro').inputValue(),'');
  assert(!/700/.test(await page.locator('#busca').inputValue()),'old purchase budget is removed from the query');
  assert.match(await page.locator('#preco-label').innerText(), /R\$\/mês/);
  await page.locator('#preco-filtro').fill('9000');
  await page.locator('#preco-filtro').press('Tab');
  // The owner withdrew Bertioga's old rental; budget handling must still work.
  assert.equal(await page.locator('.property-card').count(),0);
  assert(await page.locator('.imoveis-empty').isVisible());
  await page.screenshot({path:path.join(output,`rental-search-${width}.png`)});
  await page.reload();
  assert.equal(await page.locator('#preco-filtro').inputValue(),'9000');
  await page.locator('#busca').fill('apartamento em Bertioga');
  assert.equal(await page.locator('#tipo-filtro').inputValue(),'Aluguel');
  await page.goto(origin+'/temas/comprar-e-investir.html');
  const questions=await page.locator('.ai-q').evaluateAll(links=>links.map(a=>({url:a.href,question:a.textContent.split('"')[1]})));
  assert.equal(new Set(questions.map(q=>q.url)).size,4);
  for(const q of questions){
    await page.goto(q.url);
    assert.equal(await page.locator('label[for="msg"]').count(),1,'one accessible label for the question');
    assert.equal(await page.getByRole('textbox',{name:'Sua pergunta',exact:true}).count(),1);
    assert.equal(await page.locator('#msg').inputValue(),q.question);
    assert.equal(await page.locator('#chat .user').count(),0,'prefill never submits');
  }
}

async function checkManualInterestFallback(page) {
  const help = page.locator('#interest-fallback');
  const email = help.getByRole('link', {name:'comercial@praia.digital',exact:true});
  await email.waitFor({state:'visible'});
  assert.equal(await email.getAttribute('href'), 'mailto:comercial@praia.digital');
  assert.match(await help.innerText(), /copie[\s\S]*webmail[\s\S]*Nada é enviado automaticamente\./);
  const before = page.url();
  await email.focus();
  assert(await email.evaluate(el => document.activeElement === el), 'email fallback accepts keyboard focus');
  assert.equal(page.url(), before, 'focus alone does not navigate or submit');
}

async function interestWithoutJavaScript(page, width) {
  const url = origin + '/interesse.html';
  await page.goto(url, {waitUntil:'load'});
  assert.equal(await page.locator('#f').count(), 0, 'no live form without JavaScript');
  assert.equal(await page.locator('main button[type=submit], main input, main select, main textarea').count(), 0, 'no native submission controls');
  await checkManualInterestFallback(page);
  assert.equal(page.url(), url);
  await noOverflow(page, `contato sem JavaScript ${width}px`);
  console.log(`${width}px: contato sem JS usa e-mail simples, sem formulário ativo`);
}

async function contactFormLabels(page, width, activeJs = true) {
  await page.goto(origin + '/contato.html', {waitUntil:'load'});
  const form = page.getByRole('form', {name:'Formulário de contato', exact:true});
  const names = [['textbox','Seu nome'], ['textbox','Seu e-mail'], ['textbox','Seu telefone'],
    ['combobox','Interesse'], ['textbox','Sua mensagem']];
  const snapshot = await form.ariaSnapshot();
  await page.locator('#contact-draft-help').getByRole('link', {name:'comercial@praia.digital', exact:true}).focus();
  for (const [role, name] of names) {
    const field = form.getByRole(role, {name, exact:true});
    await field.waitFor({state:'visible'});
    assert(snapshot.includes(role + ' "' + name + '"'), 'accessible form tree contains ' + name);
    assert(await field.evaluate(el => {
      const label = el.labels[0];
      const box = label?.getBoundingClientRect();
      return el.labels.length === 1 && label.control === el && box.width === 1 && box.height === 1;
    }), 'the associated label is exposed without changing its field layout');
    await page.keyboard.press('Tab');
    assert(await field.evaluate(el => el === document.activeElement), 'tab reaches ' + name);
  }
  await page.keyboard.press('Tab');
  assert(await form.getByRole('button', {name:'Abrir rascunho de e-mail', exact:true}).evaluate(el => el === document.activeElement));
  assert.equal(page.url(), origin + '/contato.html');
  console.log(`${width}px: 5 campos do contato com nomes na árvore de acessibilidade e Tab, sem envio (JS ${activeJs})`);
}

async function contactAndCases(page, width) {
  await contactFormLabels(page, width);
  await page.goto(origin + '/captura-leads.html', { waitUntil: 'load' });
  assert(!/Lead registrado|Finalizar pagamento/.test(await page.locator('body').innerText()));
  await page.getByRole('link', { name: 'Solicitar avaliação gratuita', exact: true }).click();
  await page.waitForURL('**/interesse.html?produto=avaliacao');
  assert.equal(await page.locator('#produto').inputValue(), 'avaliacao');
  assert.equal(await page.locator('#pagamento-opcional').isVisible(), false);
  await page.getByRole('button', {name:/Continuar por e-mail/}).waitFor({state:'visible'});
  await checkManualInterestFallback(page);
  assert.equal(await page.locator('#f [name]').count(), 0, 'interest details cannot go into a native form request');
  assert.equal(await page.locator('#f').getAttribute('onsubmit'), null);

  for (const product of ['pricelabs', 'airbnb-booking', 'avaliacao']) {
    await page.goto(origin + '/interesse.html?produto=' + product, { waitUntil: 'load' });
    assert.equal(await page.locator('#produto').inputValue(), product);
    assert.equal(await page.locator('#pagto').getAttribute('required'), null);
    assert.equal(await page.locator('#pagamento-opcional').isVisible(), product !== 'avaliacao');
    assert.equal(await page.locator('#pagto').isDisabled(), product === 'avaliacao');
    await page.locator('#nome').fill('Teste local');
    await page.locator('#cidade').selectOption('Bertioga');
    assert.equal(await page.locator('#f').evaluate(form => form.checkValidity()), true, 'payment is optional');
    // Validate only: never open the recipient's email composer from this test.
    await noOverflow(page, `contact ${product} ${width}px`);
  }
  await page.locator('#produto').selectOption('pricelabs');
  await page.locator('#pagto').selectOption('Pix');
  await page.locator('#produto').selectOption('avaliacao');
  assert.equal(await page.locator('#pagto').inputValue(), '', 'free interest clears stale payment');
  assert.equal(await page.locator('#pagto').isDisabled(), true);
  await page.goto(origin + '/interesse.html?produto=%3Cscript%3Ealert(1)%3C%2Fscript%3E', { waitUntil: 'load' });
  assert.equal(await page.locator('#produto').inputValue(), '', 'unknown context ignored');
  await page.goto(origin + '/cases.html', { waitUntil: 'load' });
  await page.getByRole('heading', { name: 'Cases e experiências no litoral', exact: true, level: 1 }).waitFor({ state: 'visible' });
  const realExperience = page.locator('#experiencia-real-anonimizada');
  await realExperience.getByText('Caso real anonimizado · experiência profissional', { exact: true }).waitFor({ state: 'visible' });
  await page.getByRole('heading', { name: 'Cenários hipotéticos de aplicação', exact: true, level: 2 }).waitFor({ state: 'visible' });
  const text = await page.locator('body').innerText();
  const indicators = page.locator('.metric').filter({ hasText: /^Métrica a observar:/i });
  assert.equal(await indicators.count(), 5, 'five illustrative scenarios describe indicators to observe');
  for (const indicator of await indicators.all()) assert(await indicator.isVisible());
  assert(!/métricas verificáveis/i.test(text), 'illustrative cases must not imply verified metrics');
  await noOverflow(page, `illustrative cases ${width}px`);
  const brokerPath = '/corretores/cadastrar-imovel.html';
  await page.goto(origin + '/');
  await followTopicWithKeyboard(page, page.getByRole('link', {name:'Corretores: solicitem a divulgação de um imóvel', exact:true}), brokerPath, 'home → cadastro de corretores');
  const steps = page.locator('ol.broker-steps');
  assert.equal(await steps.getByRole('listitem').count(), 3);
  assert.deepEqual(await steps.locator('.broker-step-number[aria-hidden="true"]').allTextContents(), ['1', '2', '3']);
  const ax = await steps.ariaSnapshot();
  assert.match(ax, /Prepare a mensagem[\s\S]*Aguarde a revisão[\s\S]*Aprove antes de publicar/);
  assert.doesNotMatch(ax, /\b([123])\s+\1\b/, 'the ordered list does not repeat its ordinal in each step');
  assert.equal(await steps.locator('li').first().evaluate(el => getComputedStyle(el, '::before').content), 'none', 'no second number is generated by CSS');
  const cta = page.getByRole('link', {name:'Abrir rascunho de e-mail',exact:true});
  assert.match(await cta.getAttribute('href'), /^mailto:comercial@praia\.digital\?subject=/);
  assert.equal(await page.locator('form').count(), 0, 'there is no submission form');
  assert((await cta.boundingBox()).height >= 44, 'the email draft target is at least 44 pixels tall');
  const layout = await page.locator('.broker-hero').evaluate(el => getComputedStyle(el).gridTemplateColumns.split(/\s+/).length);
  assert.equal(layout, width < 760 ? 1 : 2);
  await noOverflow(page, `cadastro de corretores ${width}px`);
  console.log(`${width}px: cadastro para corretores com três passos, sem ordinal repetido; e-mail não acionado`);
  const prep = page.getByRole('link', {name:'revisar os campos do anúncio',exact:true});
  assert.match(await prep.locator('xpath=..').innerText(), /ficha autorizada.*opcional e não transfere dados nem envia a solicitação/s);
  const reviewPath = '/apps/revisor-anuncios/#input-heading';
  await followTopicWithKeyboard(page, prep, reviewPath, 'cadastro de corretores → revisão opcional');
  await page.getByRole('heading',{name:'Ficha e versões do anúncio',exact:true}).and(page.locator('#input-heading:target')).waitFor({state:'visible'});
  assert.equal(new URL(page.url()).search, '', 'the review never receives broker details in the URL');
  await noOverflow(page, `cadastro → revisão opcional ${width}px`);
}

async function brokerReviewKeepsDraft(page, width, javascriptEnabled = true) {
  await page.goto(origin + '/');
  const cadastro = page.getByRole('link', {
    name:'Corretores: solicitem a divulgação de um imóvel', exact:true
  });
  assert.match(await cadastro.locator('xpath=..').innerText(),
    /você revisa e decide se quer enviar\. Antes de enviar, você pode usar o Revisor e abrir o Relatório em outra aba, sem fechar a revisão nem transferir dados\./);
  await followTopicWithKeyboard(page, cadastro, '/corretores/cadastrar-imovel.html', 'home → cadastro');
  await followTopicWithKeyboard(page, page.getByRole('link', {
    name:'revisar os campos do anúncio', exact:true
  }), '/apps/revisor-anuncios/#input-heading', 'cadastro → revisor');
  await page.waitForLoadState('load');
  const revision = page.locator('#input-heading:target');
  assert(await revision.evaluate(el =>
    el.getBoundingClientRect().top >= (document.querySelector('.pd-site-header')?.getBoundingClientRect().bottom || 0)
  ), 'the shared sticky header does not cover the review heading');
  const draft = page.locator('#property');
  if (javascriptEnabled) {
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'example');
    await draft.fill('Ficha fictícia A-087');
  }
  const shortcut = page.getByRole('link', {name:'relatório do imóvel para compartilhar (abre em nova aba)', exact:true});
  const path = '/apps/relatorio-imovel/#evidencias-da-visita';
  assert.equal(await shortcut.getAttribute('href'), path);
  assert.equal(await shortcut.getAttribute('target'), '_blank');
  assert.match(await shortcut.getAttribute('rel'), /\bnoopener\b/);
  assert.match(await shortcut.getAttribute('rel'), /\bnoreferrer\b/);
  const [report] = await Promise.all([page.waitForEvent('popup'), shortcut.press('Enter')]);
  try {
    await report.waitForURL(origin + path, {waitUntil:'load'});
    assert.equal(await report.evaluate(() => window.opener), null);
    assert.equal(await report.evaluate(() => document.referrer), '');
    assert(await report.locator('#evidencias-da-visita:target').evaluate(el =>
      el.getBoundingClientRect().top >= (document.querySelector('.pd-site-header')?.getBoundingClientRect().bottom || 0)
    ), 'the shared sticky header does not cover the report fields');
    assert.equal(await report.locator('#pending').inputValue(), '');
    await noOverflow(report, `broker → report ${width}px`);
  } finally { await report.close(); }
  assert.equal(new URL(page.url()).hash, '#input-heading');
  if (javascriptEnabled) assert.equal(await draft.inputValue(), 'Ficha fictícia A-087');
  console.log(`${width}px: Broker → Revisor → Relatório via keyboard, JS=${javascriptEnabled}`);
}

async function purposeTransitions(page) {
  const buying='comprar apartamento de 2 quartos em Bertioga até R$ 700 mil';
  const renting='alugar apartamento de 2 quartos em Bertioga até R$ 700 mil';
  for(const source of ['selector','text']) {
    await page.goto(origin+'/');
    await page.locator('#finalidade').selectOption('Venda');
    await page.locator('#q').fill(buying);
    if(source==='selector') await page.locator('#finalidade').selectOption('Aluguel');
    else await page.locator('#q').fill(renting);
    assert.equal(await page.locator('#finalidade').inputValue(),'Aluguel');
    const q=await page.locator('#q').inputValue();
    assert(!q.includes('700'),'home clears purchase budget on '+source+' change');
    assert(q.includes('Bertioga') && q.includes('2 quartos'),'home keeps city and bedrooms');
    assert.match(await page.locator('#home-search-status').innerText(),/Orçamento limpo/);
    await page.locator('#smartsearch button').click();
    await page.waitForURL('**/imoveis.html?**');
    assert.equal(await page.locator('#preco-filtro').inputValue(),'');
    assert.equal(await page.locator('#tipo-filtro').inputValue(),'Aluguel');
  }
  await page.goto(origin+'/imoveis.html?q='+encodeURIComponent(buying));
  assert.equal(await page.locator('#preco-filtro').inputValue(),'700000');
  await page.locator('#busca').fill(renting);
  assert.equal(await page.locator('#tipo-filtro').inputValue(),'Aluguel');
  assert.equal(await page.locator('#preco-filtro').inputValue(),'');
  assert.equal(new URL(page.url()).searchParams.get('preco_max'),'');
  assert.match(await page.locator('#search-status').innerText(),/Orçamento limpo/);
  await page.reload();
  assert.equal(await page.locator('#preco-filtro').inputValue(),'');
  // An initial, explicitly monthly rental query remains legitimate.
  await page.goto(origin+'/imoveis.html?q='+encodeURIComponent('alugar apartamento de 2 quartos em Bertioga até R$ 9 mil por mês'));
  assert.equal(await page.locator('#tipo-filtro').inputValue(),'Aluguel');
  assert.equal(await page.locator('#preco-filtro').inputValue(),'9000');
  assert.equal(await page.locator('.property-card').count(),0);
  assert(await page.locator('.imoveis-empty').isVisible());
  await page.locator('#busca').fill('comprar apartamento em Bertioga até R$ 9 mil');
  assert.equal(await page.locator('#tipo-filtro').inputValue(),'Venda');
  assert.equal(await page.locator('#preco-filtro').inputValue(),'');
  await page.goto(origin+'/imoveis.html?q='+encodeURIComponent(buying)+'&finalidade=Aluguel');
  assert.equal(await page.locator('#tipo-filtro').inputValue(),'Aluguel');
  assert.equal(await page.locator('#preco-filtro').inputValue(),'');
  assert.match(await page.locator('#search-status').innerText(),/texto e a finalidade do link eram diferentes/);
}


async function houseListing(page,width){
  await page.goto(origin+'/imoveis/casa-terrea-bertioga-675m2.html',{waitUntil:'load'});
  assert.equal(await page.locator('.gallery img').count(),20);
  assert.match(await page.locator('.price').innerText(),/1\.800\.000/);
  assert.match(await page.locator('#rental-results').innerText(),/44\.100,00/);
  await page.locator('#occupancy').fill('0');
  assert.match(await page.locator('#rental-results').innerText(),/-.*21\.600,00/);
  assert.match(await page.locator('#rental-results').innerText(),/Não há retorno/);
  await page.locator('#rate').fill('-3');
  assert.match(await page.locator('#value-results').innerText(),/1\.545\.721,25/);
  await page.locator('#occupancy').fill('30');
  await page.locator('#rate').fill('3');
  await noOverflow(page,`house listing ${width}px`);
  await page.locator('.gallery img').evaluateAll(images=>images.forEach(img=>{img.loading='eager';}));
  await page.waitForFunction(()=>Array.from(document.querySelectorAll('.gallery img')).every(img=>img.complete&&img.naturalWidth>0));
  const wa=await page.locator('.hero a.cta').first().getAttribute('href');
  assert(wa.startsWith('https://wa.me/5511954346288?text='));
  await page.screenshot({path:path.join(output,`house-${width}.png`)});
  await page.locator('a.back').click();
  await page.waitForURL(url => url.pathname === '/imoveis.html');
  const card = page.locator('#lista-imoveis .property-card').filter({
    has: page.locator('a[href="imoveis/casa-terrea-bertioga-675m2.html"]')
  });
  await card.first().waitFor({ state: 'visible' });
  assert.equal(await card.count(),1);assert.match(await card.innerText(),/1\.800\.000/);
}

(async () => {
  fs.mkdirSync(output, { recursive: true });
  const launch = { headless: true };
  if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE) launch.executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
  const browser = await chromium.launch(launch);
  try {
    // Add 320px coverage specifically for the redesigned home and topic pages.
    // The unchanged listing suite retains its original 375px minimum.
    const narrow = await offlineContext(browser, 320);
    try {
      const page = await narrow.context.newPage();
      await homepage(page, 320);
      await brokerReviewKeepsDraft(page, 320);
      await mapToExploratoryComparison(page, 320);
      assert.deepEqual(narrow.sideEffects, []);
    } finally { await narrow.context.close(); }
    const academyPlain = await offlineContext(browser, 320, {javaScriptEnabled:false});
    try {
      await academySamplesFromHome(await academyPlain.context.newPage(), 320);
      assert.deepEqual(academyPlain.sideEffects, []);
    } finally { await academyPlain.context.close(); }
    const purchasePlain = await offlineContext(browser, 390, {javaScriptEnabled:false});
    try {
      await acquisitionCostsFromHome(await purchasePlain.context.newPage(), 390, false);
      assert.deepEqual(purchasePlain.sideEffects, []);
    } finally { await purchasePlain.context.close(); }
    for (const activeJs of [false,true]) {
      const medium = await offlineContext(browser, 768, {javaScriptEnabled:activeJs});
      try {
        await linenChangeFromHostChecklist(await medium.context.newPage(), 768, activeJs, true);
        assert.deepEqual(medium.sideEffects, []);
      } finally { await medium.context.close(); }
    }
    for (const width of [320,1280]) {
      const plain = await offlineContext(browser, width, {javaScriptEnabled:false});
      try {
        const page = await plain.context.newPage();
        await page.goto(origin + '/');
        const routes = await page.locator('.topic-card').evaluateAll(nodes => nodes.map(n => n.getAttribute('href')));
        assert.equal(routes.length,8);
        await acquisitionCostsHandoff(page, width, false);
        await officeBriefingFromHome(page, width, false);
        await appExamplesLayoutFromHome(page, width, false);
        await incomeShortcutFromHome(page, width, false);
        await acquisitionCostsToIncome(page, width, false);
        await appreciationHandoff(page, width, false);
        if (width === 320) {
          await guideObjectivesFocusFromHome(page, width, false);
          await catalogGuideAnchorsFromHome(page, width, false);
          await brokerReviewKeepsDraft(page, width, false);
          await pendingHostArrivalExercise(page, width);
          await mapToExploratoryComparison(page, width, false);
        }
        await rentalComparisonFromHome(page, width, false);
        await page.goto(origin + '/');
        const professionalTopicPath = '/temas/profissionais-e-empresas.html';
        const servicePracticePath = '/servicos/ia-para-imobiliarias.html#teste-um-anuncio';
        await Promise.all([page.waitForURL(origin + professionalTopicPath),
          page.locator('.topic-card[href="' + professionalTopicPath + '"]').press('Enter')]);
        await Promise.all([page.waitForURL(origin + servicePracticePath),
          page.getByRole('link', {name:'Veja um exemplo com uma ficha fictícia', exact:true}).press('Enter')]);
        await listingPilotScope(page, width);
        await page.goto(origin + '/');
        const shortcuts = page.getByRole('navigation',{name:'Roteiros dos aplicativos por objetivo'});
        const routesByGoal = ['comprar', 'locar', 'anunciar', 'vender'];
        assert.deepEqual(await shortcuts.getByRole('link').evaluateAll(nodes => nodes.map(n => n.hash)),
          routesByGoal.map(goal => '#' + goal));
        await shortcuts.getByRole('link', {name:'Planejar a compra', exact:true}).press('Enter');
        await page.waitForURL(origin + '/apps/guia-de-uso.html#comprar');
        await page.locator('#comprar:target').getByRole('link', {name:'Planejador de entrada', exact:true}).waitFor({state:'visible'});
        await page.goBack();
        await page.waitForURL(origin + '/');
        const morePaths = page.locator('details.home-app-more');
        assert.equal(await morePaths.getAttribute('open'),null);
        await morePaths.locator('summary').press('Enter');
        await morePaths.getByRole('link',{name:'Some os custos de compra informados',exact:true}).waitFor({state:'visible'});
        const buyingExercise = morePaths.getByRole('link', {name:'Veja no exercício fictício como comparar cidades e estimar um imóvel',exact:true});
        assert.equal(await buyingExercise.getAttribute('href'), '/cases.html#caso-cidade-e-imovel-ficticio');
        await noOverflow(page, 'app route shortcuts without JavaScript ' + width);
        const listingPath = '/cases/rede-aplicativos-praia-digital.html#aplicacao';
        const listing = page.getByRole('link',{name:'Prepare e revise um anúncio de imóvel',exact:true});
        assert.equal(await listing.getAttribute('href'), listingPath);
        assert.equal(await page.locator('a[href="/cases.html#rede-asf-links"]').count(),1);
        await listing.press('Enter');
        await page.waitForURL(origin + listingPath);
        const steps = page.locator('section[aria-labelledby="aplicacao"] ol');
        await page.locator('#aplicacao:target').waitFor({state:'visible'});
        assert.deepEqual(await steps.getByRole('link').evaluateAll(nodes=>nodes.map(a=>a.getAttribute('href'))), [
          '/apps/oficina-ia-imobiliaria/', '/apps/revisor-anuncios/', '/apps/relatorio-imovel/'
        ]);
        await noOverflow(page, 'listing case from homepage without JavaScript ' + width);
        await page.goBack();
        await page.waitForURL(origin + '/');
        await hectareExerciseFromHome(page, width);
        await listingExerciseFromHome(page, width, false);
        await beachServiceExampleFromHome(page, width, false);
        await oficinaRevisionExerciseFromHome(page, width);
        const areaPath = '/cases/rede-aplicativos-praia-digital.html#oficina-metragem-a-confirmar';
        const areaExample = page.getByRole('link', { name: 'Veja como a Oficina sinaliza a dúvida em um exemplo fictício', exact: true });
        assert.equal(await areaExample.getAttribute('href'), areaPath);
        await areaExample.press('Enter');
        await page.waitForURL(origin + areaPath);
        await page.locator('#oficina-metragem-a-confirmar:target').waitFor({ state: 'visible' });
        const areaSection = page.locator('section[aria-labelledby="oficina-metragem-a-confirmar"]');
        await areaSection.getByRole('link', { name: 'Oficina de IA Imobiliária', exact: true }).press('Enter');
        await page.waitForURL(origin + '/apps/oficina-ia-imobiliaria/#listing');
        await page.locator('#listing:target').waitFor({state:'visible'});
        await checkBriefingTitleAndFocus(page,'listing');
        await noOverflow(page, 'Oficina example from homepage without JavaScript ' + width);
        await page.goto(origin + '/');
        const calendarCase = '/cases.html#caso-divergencia-ical';
        const hostHighlight = page.locator('.highlight').filter({has:page.getByRole('heading',{name:'Prepare a chegada dos hóspedes',exact:true})});
        const calendarLink = hostHighlight.getByRole('link',{name:'Veja como registrar a pendência e combinar a próxima checagem',exact:true});
        assert.equal(await calendarLink.count(),1);
        assert.equal(await calendarLink.getAttribute('href'), calendarCase);
        const arrivalLink = hostHighlight.getByRole('link',{name:'Oriente o trajeto e veja um exemplo de teste do Wi-Fi',exact:true});
        await arrivalLink.focus();
        await page.keyboard.press('Tab');
        const modelLink = hostHighlight.getByRole('link',{name:'adapte o modelo de mensagem de check-in',exact:true});
        assert.equal(await modelLink.evaluate(el=>el===document.activeElement),true);
        await page.keyboard.press('Tab');
        const linenLink = hostHighlight.getByRole('link',{name:'Veja um exercício fictício sobre o que o enxoval inclui',exact:true});
        assert.equal(await linenLink.evaluate(el=>el===document.activeElement),true);
        await page.keyboard.press('Tab');
        assert.equal(await calendarLink.evaluate(el=>el===document.activeElement),true);
        await page.keyboard.press('Enter');
        await page.waitForURL(origin + calendarCase);
        await page.locator('#caso-divergencia-ical:target').getByRole('heading',{name:'Da divergência do calendário à próxima conferência',exact:true}).waitFor({state:'visible'});
        await noOverflow(page, 'calendar discrepancy case from home without JavaScript ' + width);
        await arrivalWifiFromHome(page, width, false);
        if (width === 320) await linensBeforeArrivalFromHome(page, width, false);
        await lateArrivalExampleFromHome(page, width, false);
        await availabilityBetweenChannelsFromHome(page, width);
        await lateCheckoutFromHome(page, width);
        await page.goto(origin + '/');
        const groupTopic = page.locator('.topic-card[href="/temas/airbnb-e-temporada.html"]');
        assert.match(await groupTopic.innerText(), /triagem de pedidos para grupos/);
        assert.match(await groupTopic.innerText(), /conferência da capacidade anunciada/);
        await groupTopic.press('Enter');
        await page.waitForURL(origin + '/temas/airbnb-e-temporada.html');
        await freeHostingToolsShortcut(page, width);
        await page.getByRole('link',{name:'Veja como organizar um pedido fictício de hospedagem para evento',exact:true}).press('Enter');
        await page.waitForURL(origin + '/ia/ia-atendimento.html#triagem-grupo-evento');
        await page.locator('#triagem-grupo-evento:target').getByRole('heading').waitFor({state:'visible'});
        await noOverflow(page, 'group triage without JavaScript ' + width);
        await page.goBack();
        await page.waitForURL(origin + '/temas/airbnb-e-temporada.html');
        const capacityPath = '/apps/revisor-anuncios/#exemplo-capacidade';
        const capacityLink = page.getByRole('link',{name:'Veja um exemplo fictício de conferência manual da capacidade',exact:true});
        assert.equal(await capacityLink.getAttribute('href'), capacityPath);
        assert.equal(await page.locator('main a[href="' + capacityPath + '"]').count(), 1);
        await noOverflow(page, 'theme with capacity example link ' + width);
        await capacityLink.press('Enter');
        await page.waitForURL(origin + capacityPath);
        const capacity = page.locator('#exemplo-capacidade:target');
        const capacitySummary = capacity.locator('summary');
        await capacitySummary.waitFor({state:'visible'});
        await capacitySummary.press('Enter');
        assert.equal(await capacity.getAttribute('open'), '');
        assert.match(await capacity.innerText(), /A comparação é manual/);
        await noOverflow(page, 'capacity example without JavaScript ' + width);
        await page.goto(origin + '/');
        const buyerTheme = '/temas/encontrar-imovel.html';
        const buyerExercise = '/blog/assistente-virtual-compradores-litoral-2026.html#exercicio-perfil-de-compra';
        const buyerCard = page.locator('.topic-card[href="' + buyerTheme + '"]');
        assert.equal(await buyerCard.locator('p').innerText(), 'Defina critérios de busca ou consulte o checklist da visita.');
        await buyerCard.press('Enter');
        await page.waitForURL(origin + buyerTheme);
        const exercise = page.locator('#imoveis').getByRole('link',{name:'Veja um exercício fictício de perfil de compra',exact:true});
        assert.equal(await exercise.getAttribute('href'), buyerExercise);
        assert.equal(await page.locator('a[href="' + buyerExercise + '"]').count(), 1);
        await noOverflow(page, 'finding a property with the exercise link ' + width);
        await exercise.press('Enter');
        await page.waitForURL(origin + buyerExercise);
        await page.getByRole('heading',{name:'Exercício fictício: da preferência à pergunta de visita',exact:true}).and(page.locator('#exercicio-perfil-de-compra:target')).waitFor({state:'visible'});
        await page.goBack();
        await page.waitForURL(origin + buyerTheme);
        console.log(`${width}px: home → Encontrar um imóvel → exercício fictício de perfil de compra (sem JavaScript)`);
        const questionsPath = '/apps/checklist-vistoria/#perguntas-da-visita';
        const questions = page.locator('#imoveis').getByRole('link',{name:'Veja o que observar na visita com o Checklist de Vistoria',exact:true});
        assert.equal(await questions.getAttribute('href'), questionsPath);
        assert.equal(await page.locator('main a[href="' + questionsPath + '"]').count(), 1);
        if (width === 320) await rivieraAccessFromBuyerTopic(page, width, false);
        await Promise.all([
          page.waitForURL(origin + questionsPath, {waitUntil:'domcontentloaded'}),
          questions.press('Enter'),
        ]);
        const faq = page.locator('#perguntas-da-visita:target');
        await faq.getByRole('heading', {name:'Perguntas frequentes',exact:true}).waitFor({state:'visible'});
        const firstQuestion = faq.locator('summary').filter({hasText:'O que observar durante a visita a um imóvel na praia?'});
        await firstQuestion.press('Enter');
        assert.equal(await faq.locator('details[open]').count(), 1);
        await noOverflow(page, 'inspection questions without JavaScript ' + width);
        console.log(`${width}px: home → Encontrar um imóvel → perguntas de vistoria (sem JavaScript)`);
        await postLeaseFromHome(page, width, false);
        await occupancyFromHostingTopic(page, width, false);
        await monthlyStaysFromHome(page, width, false);
        await staysDiagnosticRefresh(page, width, false);
        await visitTriageFromHome(page, width);
        await bedsTriageFromHome(page, width, false);
        if (width === 320) {
          await petFriendlyAnswerFirst(page, width, false);
          await accessQuestionFromHostingTopic(page, width, false);
          await separateServicesAnchorFromRevisor(page, width, false);
          await parkingAndCheckinFromHostingTopic(page, width);
          await beddingQuestion(page, width);
          await linenChangeFromHostChecklist(page, width, false);
          await linenChangeFromHostChecklist(page, width, false, true);
          await financingExamplesFromTheme(page, width, false);
          await separatePurchaseBudgetFromHome(page, width, false);
          await estimatorVisitCaseFromGuide(page, width, false);
          await estimatorVisitCaseFromHome(page, width, false);
          await inspectionQuestionGuide(page, width, false);
          await evidenceExampleFromHome(page, width, false);
          await waterCheckFromHome(page, width, false);
          await visitPreparationFromHome(page, width, false);
          await contactFormLabels(page, width, false);
          await interestWithoutJavaScript(page, width);
          await pendingReportFromApps(page, width, false);
          await keyHandoffToReport(page, width, false);
          await visitQuestionFromHome(page, width, false);
          await retiredListingFromHome(page, width, false);
          await valueEstimatorWithoutJs(page, width);
          await incomeCalculatorFromHome(page, width, false);
          await buyingGuideKeepsLocalScenarios(page, width, false);
          await oneTimeDepositFromBuyingGuide(page, width, false);
          await oneTimeDepositFromBuyingGuide(page, width, false, true);
          await checklistExportFromHome(page, width, false);
          await marketplaceDeepLinkFromHome(page, width, false);
          await inventoryLabFromHome(page, width, false);
          await marketplaceGuideKeepsScenario(page, width, false);
          await roiKeyboardWithoutReload(page, width, false);
          await downPaymentWithoutJs(page);
          await seasonalComparisonFromHome(page, width, false);
          await catalogObjectivesFromHome(page, width);
        }
        await listingPreparationFromHome(page, width, false);
        if (width === 320) await familyCapacityFromGuide(page, width, false);
        await distinguishRentalOutputsFromHome(page, width, false);
        await hostMaintenanceExerciseFromHome(page, width, false);
        await checkInLanguagesFromHostingTopic(page, width, false);
        await returnNoticeFromSellerGuide(page, width, false);
        await page.goto(origin + '/#analise', {waitUntil:'domcontentloaded'});
        await followTopicWithKeyboard(page, await buyingTopicCard(page, width), '/temas/comprar-e-investir.html', 'home sem JS → tema de compra');
        await wealthToIncomeFromBuyingTheme(page, width, false);
        await page.close();
        for (const route of routes) {
          // Each round trip starts in a fresh document without scroll/focus/history
          // inherited from the previous topic. The offline context still records side effects.
          const routePage = await plain.context.newPage();
          const description = `no-JS ${width}px ${route}`;
          try {
            await routePage.goto(origin + '/', {waitUntil:'domcontentloaded'});
            const card = routePage.locator('.topic-card[href="' + route + '"]');
            await followTopicWithKeyboard(routePage, card, route, description);
            const heading = routePage.locator('h1');
            await heading.waitFor({state:'visible'});
            assert.equal(await heading.count(), 1, description + ': unique heading');
            await noOverflow(routePage, description);
            if (route === '/temas/comprar-e-investir.html') {
              const costs = '/apps/custo-de-compra/';
              const shortcut = routePage.getByRole('link', {name:'Somar ITBI, escritura e registro informados', exact:true});
              assert.equal(await routePage.locator('main a[href="' + costs + '"]').count(), 1);
              await followTopicWithKeyboard(routePage, shortcut, costs, description + ' → custos');
              assert.match(await routePage.locator('h1').innerText(), /Orçamento de Custos de Compra/);
              assert.ok(await routePage.getByRole('button', {name:'Somar custos informados', exact:true}).isVisible());
              await routePage.goBack({waitUntil:'domcontentloaded'});
              assert.equal(routePage.url(), origin + route);
            }
            const topics = routePage.getByRole('link',{name:'Escolher outro assunto',exact:true});
            await followTopicWithKeyboard(routePage, topics, '/#temas', description + ' → temas');
            await routePage.locator('#temas:target').waitFor({state:'visible'});
            assert.equal(await routePage.locator('.topic-card').count(), 8, description + ': 8 routes after returning');
          } finally {
            await routePage.close();
          }
        }
        assert.deepEqual(plain.sideEffects,[]);
      } finally { await plain.context.close(); }
    }
    {
      const narrow = await offlineContext(browser, 320);
      try {
        const page = await narrow.context.newPage();
        await page.goto(origin + '/');
        const highlight = page.locator('.highlight').filter({ has:page.getByRole('heading',{name:'Da simulação à próxima decisão',exact:true}) });
        await checklistUndoHintFromHome(page, 320, highlight);
        await academySamplesFromHome(page, 320);
        assert.deepEqual(narrow.sideEffects,[]);
      } finally {
        await narrow.context.close();
      }
    }
    for (const width of [375, 390, 1280]) {
      const { context, sideEffects } = await offlineContext(browser, width);
      const page = await context.newPage();
      page.setDefaultTimeout(15000);
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      try {
        await homepage(page, width);
        if (width === 390 || width === 1280) await academySamplesFromHome(page, width);
        await searchJourney(page, width);
        await purposeTransitions(page);
        await contactAndCases(page, width);
        if (width === 390) {
          await brokerReviewKeepsDraft(page, width);
          await mapToExploratoryComparison(page, width);
          await petFriendlyAnswerFirst(page, width, true);
          await mongaguaAnnualExample(page, width);
        } else if (width === 1280) {
          await mapToExploratoryComparison(page, width);
        }
        await houseListing(page,width);
        await appCatalog(browser, page, width);
        if (width === 390 || width === 1280) await catalogGuideAnchorsFromHome(page, width, true);
        await marketplaceAffiliateSwitch(page, width);
        await occupancyCrossFieldErrors(page, width);
        await occupancyFromHostingTopic(page, width);
      if (width === 390) {
        await accessQuestionFromHostingTopic(page, width);
        await separateServicesAnchorFromRevisor(page, width);
        await beddingQuestion(page, width);
        await linenChangeFromHostChecklist(page, width);
        await linenChangeFromHostChecklist(page, width, true, true);
        await parkingAndCheckinFromHostingTopic(page, width);
        await pendingReportFromApps(page, width);
        await evidenceExampleFromHome(page, width);
        await waterCheckFromHome(page, width);
      }
        await turnoverFromHome(page, width);
        if (width === 390) await pendingHostArrivalExercise(page, width);
        await financingPracticeFromHome(page, width);
        await visitNotesFromHome(page, width);
        await visitQuestionFromHome(page, width);
        await revisitInspection(page, width);
        await inspectionQuestionGuide(page, width);
        if (width === 390) {
          await visitPreparationFromHome(page, width);
          await buyingGuideKeepsLocalScenarios(page, width);
          await oneTimeDepositFromBuyingGuide(page, width);
          await oneTimeDepositFromBuyingGuide(page, width, true, true);
        }
        await keyHandoffToReport(page, width);
        await hostSafetyFromHome(page, width);
        if (width === 390 || width === 1280) {
          await arrivalWifiFromHome(page, width);
          await linensBeforeArrivalFromHome(page, width, true);
          await lateArrivalExampleFromHome(page, width);
          await hostMaintenanceExerciseFromHome(page, width, true);
          await checkInLanguagesFromHostingTopic(page, width, true);
          await returnNoticeFromSellerGuide(page, width, true);
        }
        await monthlyStaysFromHome(page, width);
        await staysDiagnosticRefresh(page, width);
        await visitTriageFromHome(page, width);
        await bedsTriageFromHome(page, width);
        await seasonalOperationsFromHome(page, width);
        if (width === 390 || width === 1280) {
          await guideObjectivesFocusFromHome(page, width, true);
          await rentalComparisonFromHome(page, width);
          await listingPreparationFromHome(page, width, true);
          await familyCapacityFromGuide(page, width, true);
          await practicalListingRouteFromHome(page, width);
          await distinguishRentalOutputsFromHome(page, width, true);
        }
        await summerAndArchive(page, width);
        assert.deepEqual(sideEffects, [], 'no external navigation or non-GET requests');
        assert.deepEqual(errors, [], 'no uncaught JavaScript errors');
        results.push({ width, status: 'passed', checks: ['app catalog objectives, keyboard, return and no-JS', 'home layout', 'interval between reservations discovery', 'home to report evidence fields', 'inspection revisit without losing report', 'host checklist safety discovery', 'summer guide and Black Friday archive links, disclosure and anchors', 'responsive footer', 'menu escape/repeat', 'single product comparison', 'search parse/zero/positive', 'reload/back/forward/reset', 'legacy query', 'contextual contact', 'optional payment', 'illustrative cases','house catalog/photos/calculators'] });
        console.log(`${width}px: homepage, search, contact and cases passed`);
      } catch (error) {
        results.push({ width, status: 'failed', message: error.message, errors });
        await page.screenshot({ path: path.join(output, `failure-${width}.png`), fullPage: true }).catch(() => {});
        throw error;
      } finally {
        fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(results, null, 2));
        await context.close();
      }
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });

