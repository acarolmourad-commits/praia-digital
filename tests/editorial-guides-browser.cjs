// Offline mobile checks against a disposable copy built by the deployment script.
// No form is submitted; every request is fulfilled locally or blocked.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const origin = 'https://praia.digital';
const output = path.resolve(process.env.EDITORIAL_QA_OUTPUT || path.join(os.tmpdir(), 'praia-editorial-qa'));
const pages = [
  'blog/index.html',
  'anfitrioes/index.html',
  'blog/diagnostico-anuncio-temporada-litoral-2026.html',
  'blog/sincronizar-calendario-airbnb-booking-ical.html',
  'blog/briefing-criacao-anuncio-airbnb-booking.html',
  'blog/google-sheets-gestao-imoveis-litoral.html',
  'blog/mensuracao-attribution-marketing-imobiliario-local-litoral-2026.html',
  'blog/como-gerar-avaliacoes-google-imobiliarias-litoral-2026.html',
];
const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'application/javascript', '.mjs': 'application/javascript', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2' };

function prepare() {
  const preview = fs.mkdtempSync(path.join(os.tmpdir(), 'praia-editorial-preview-'));
  for (const file of [...pages, 'dados-ocupacao-temporada-litoral-sp-2026.html', 'anfitrioes/central-priceplabs.html', 'index.html', 'temas/airbnb-e-temporada.html', 'apps/guia-de-uso.html', 'anfitrioes/central-stays.html', 'curso/index.html', 'blog/ocupacao-gestao-automatica-locacao-temporada-litoral-2026.html', 'blog/simulados-gratis-creci-2026.html', 'blog/simulado-tti-questoes-gabarito-comentado.html', 'blog/uma-ficha-tres-anuncios-imobiliarios.html', 'apps/revisor-anuncios/index.html', 'anfitrioes/checklists-anfitrioes.html', 'servicos/guia-aluguel-temporada.html', 'partials/header.html']) {
    const destination = path.join(preview, file);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(path.join(root, file), destination);
  }
  fs.mkdirSync(output, { recursive: true });
  execFileSync('python3', [path.join(root, 'scripts/build-navigation.py'), '--root', preview, '--report', path.join(output, 'navigation.json')], { stdio: 'inherit' });
  return preview;
}

async function offlineContext(browser, preview, width, options = {}) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', ...options });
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
    let relative = decodeURIComponent(url.pathname).replace(/^\/+/, '');
    if (!relative || relative.endsWith('/')) relative += 'index.html';
    let filename = path.resolve(root, relative);
    if (!filename.startsWith(root + path.sep)) return route.fulfill({ status: 403, body: 'Forbidden' });
    if (fs.existsSync(filename) && fs.statSync(filename).isDirectory()) relative += '/index.html';
    filename = path.join(fs.existsSync(path.join(preview, relative)) ? preview : root, relative);
    if (!fs.existsSync(filename) || !fs.statSync(filename).isFile()) return route.fulfill({ status: 404, body: 'Not found' });
    return route.fulfill({ status: 200, contentType: mime[path.extname(filename)] || 'application/octet-stream', body: fs.readFileSync(filename) });
  });
  return { context, sideEffects };
}

async function listingModeMismatch(browser, preview, width, scripts = true) {
  const { context, sideEffects } = await offlineContext(browser, preview, width, { javaScriptEnabled: scripts });
  try {
    const page = await context.newPage();
    const article = '/blog/uma-ficha-tres-anuncios-imobiliarios.html#modalidade-vitrine-ficha';
    const comparison = '/apps/revisor-anuncios/#input-heading';
    const response = await page.goto(origin + article, { waitUntil: 'load' });
    assert.equal(response.status(), 200);
    const checklist = page.locator('section[aria-labelledby="checklist-antes-de-publicar"]');
    const heading = checklist.getByRole('heading', { name: 'Quando a vitrine e a ficha indicam modalidades diferentes', exact: true }).and(page.locator('#modalidade-vitrine-ficha:target'));
    const paragraph = heading.locator('xpath=following-sibling::p[1]');
    const link = paragraph.getByRole('link', { name: 'Revisor para comparar as modalidades informadas', exact: true });
    assert.equal(await link.getAttribute('href'), comparison);
    assert.match(await paragraph.innerText(), /Exemplo fictício:.*cobrança mensal.*temporada por diária.*fonte e a data.*qual modalidade foi autorizada.*antes de publicar.*não lê a vitrine nem valida a oferta/s);

    async function headingBelowMenu(locator) {
      let layout;
      for (let attempts = 0; attempts < 20; attempts++) {
        layout = await locator.evaluate(el => {
          const rect = el.getBoundingClientRect();
          return { top: rect.top, bottom: rect.bottom, menuBottom: document.querySelector('.pd-site-header')?.getBoundingClientRect().bottom, viewport: innerHeight };
        });
        if (layout.top >= layout.menuBottom - 1 && layout.bottom <= layout.viewport + 1) return;
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      assert.fail(`heading covered at ${width}px (JS ${scripts}): ${JSON.stringify(layout)}`);
    }
    await headingBelowMenu(heading);
    await noOverflow(page, 'fictional listing example ' + width);
    await page.keyboard.press('Tab');
    assert(await link.evaluate(el => el === document.activeElement), 'Tab from the example heading reaches the reviewer');
    await Promise.all([page.waitForURL(origin + comparison, {waitUntil: 'load'}), page.keyboard.press('Enter')]);
    const compareTitle = page.locator('h2#input-heading:target');
    assert.equal(await compareTitle.innerText(), 'Ficha e versões do anúncio');
    await headingBelowMenu(compareTitle);
    const fields = page.locator('#review-controls');
    const workspace = page.locator('section[aria-labelledby="input-heading"]');
    const note = workspace.locator('noscript > p.notice');
    const guide = note.getByRole('link', {name: 'guia de briefing imobiliário',exact:true});
    const demo = page.locator('#example');
    assert(await page.locator('#report').isHidden(), 'navigation never compares or populates a report');
    if (scripts) {
      assert.equal(await note.count(), 0, 'no added visible notice when scripts run');
      for (const id of ['ref-mode', 'v1-mode', 'v2-mode']) {
        const mode = fields.locator('#' + id);
        assert.equal(await mode.inputValue(), '');
        assert.deepEqual(await mode.locator('option').allTextContents(), ['Não informado', 'Venda', 'Locação mensal', 'Temporada · por diária']);
      }
      await demo.press('Enter');
      assert(await page.locator('#report').isHidden(), 'loading a sample is not itself a comparison');
      await fields.getByRole('button', {name:'Comparar as versões',exact:true}).press('Enter');
      await page.locator('#report').waitFor({state:'visible'});
      assert.equal(await page.locator('#different-count').textContent(), '3');
      assert.match(await page.locator('#report-demo').innerText(), /DADOS FICTÍCIOS/);
    } else {
      const verifyManual = async () => {
        assert.equal(await page.locator('.intro noscript > p.notice').count(), 0, 'the same notice was moved, not copied');
        assert.equal(await workspace.locator(':scope > noscript + #format-help').count(), 1, 'notice precedes typing instructions');
        assert.match(await note.innerText(), /Ative o JavaScript do navegador para preencher e comparar os campos/);
        assert.equal(await guide.getAttribute('href'), 'https://praia.digital/blog/briefing-imobiliario-para-ia.html');
        await headingBelowMenu(note);
        assert.notEqual(await fields.getAttribute('disabled'), null, 'the no-JS fieldset stays natively disabled');
        assert(await fields.locator('#property').isDisabled(), 'the first data field is also effectively disabled');
        assert(await demo.isDisabled(), 'the separate example button never activates without JS');
        assert.equal(await fields.locator('select').count(), 0, 'no comparison controls are mounted without JS');
        assert(await page.locator('#report').isHidden());
      };
      await verifyManual();
      await page.goto(origin + '/apps/revisor-anuncios/');
      const start = page.getByRole('link', {name:'Começar a revisão',exact:true});
      assert.equal(await start.getAttribute('href'), '#input-heading');
      await Promise.all([page.waitForURL(origin + comparison), start.press('Enter')]);
      await headingBelowMenu(compareTitle);
      await verifyManual();
      await page.keyboard.press('Tab');
      assert(await guide.evaluate(el => el === document.activeElement), 'the manual guide is the first keyboard stop after the heading');
    }
    await noOverflow(page, 'listing mode comparison ' + width);
    const briefingPath = '/blog/briefing-imobiliario-para-ia.html';
    await page.goto(origin + briefingPath, {waitUntil:'load'});
    const checklistTitle = page.getByRole('heading', {name:'Checklist antes da publicação', exact:true});
    const briefingChecklist = checklistTitle.locator('xpath=..');
    const directReview = briefingChecklist.getByRole('link', {name:'compare os campos no Revisor de anúncios',exact:true});
    assert.equal(await directReview.getAttribute('href'), comparison);
    assert.equal(await page.locator('a[href="' + comparison + '"]').count(), 1);
    assert.match(await directReview.locator('xpath=..').innerText(), /a conferência do texto e das fotos continua manual/);
    const workshop = page.getByRole('link', {name:'oficina gratuita',exact:true});
    await workshop.focus();
    await page.keyboard.press('Tab');
    assert(await directReview.evaluate(el => el === document.activeElement), 'next Tab after briefing creation reaches field comparison');
    await noOverflow(page, 'briefing checklist ' + width);
    await Promise.all([page.waitForURL(origin + comparison, {waitUntil:'load'}), page.keyboard.press('Enter')]);
    assert.equal(await compareTitle.innerText(), 'Ficha e versões do anúncio');
    await headingBelowMenu(compareTitle);
    assert.equal(await fields.locator('#property').inputValue(), '', 'navigation never fills property data');
    assert(await page.locator('#report').isHidden(), 'no comparison starts automatically');
    if (!scripts) {
      assert(await fields.locator('#property').isDisabled());
      assert.equal(await guide.getAttribute('href'), origin + briefingPath, 'manual fallback still returns to the source');
    }
    await noOverflow(page, 'briefing → reviewer ' + width);
    console.log(`PASS: ${width}px — briefing → comparação local por teclado (JS ${scripts}), sem preencher nem enviar`);
    assert.deepEqual(sideEffects, []);
    console.log(`${width}px: Revisor por teclado (JS ${scripts}) — ${scripts ? 'exemplo fictício e comparação locais' : 'aviso e alternativa manual nas duas entradas'}, sem requisições mutáveis`);
  } finally { await context.close(); }
}

function practicesReloadWait() {
  const html = fs.readFileSync(path.join(root, 'anfitrioes/checklists-anfitrioes.html'), 'utf8');
  const source = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(match => match[1])
    .find(body => body.includes("window.addEventListener('pageshow'"));
  assert(source, 'production reload handler');
  function fixture({kind = 'reload', persisted = false, hash = '#boas-praticas', visibility = 'visible'} = {}) {
    let now = 0, next = 0, restore;
    let rect = {top:930,bottom:1020,height:90};
    const events = new Map(), frames = new Map(), timers = new Map(), focused = [];
    const body = {};
    const capture = (name, listener, options) => {
      if (name === 'pageshow') { restore = listener; return; }
      events.set(name, listener);
      options.signal.addEventListener('abort', () => events.delete(name), {once:true});
    };
    const window = {
      location:{hash}, innerHeight:900, addEventListener:capture,
      requestAnimationFrame(fn) { frames.set(++next,fn); return next; },
      cancelAnimationFrame(id) { frames.delete(id); },
      setTimeout(fn,delay) { timers.set(++next,{fn,deadline:now+delay}); return next; },
      clearTimeout(id) { timers.delete(id); },
    };
    const document = {
      activeElement:body, body, visibilityState:visibility, addEventListener:capture,
      getElementById(id) { return id==='boas-praticas' ? {focus(opts){focused.push(opts.preventScroll);}} : {getBoundingClientRect:()=>rect}; },
      querySelector(){return {getBoundingClientRect:()=>({bottom:65})};},
    };
    const navigator = {userActivation:{hasBeenActive:false}};
    require('node:vm').runInNewContext(source,{window,document,navigator,AbortController,performance:{
      now:()=>now,getEntriesByType:()=>[{type:kind}],
    }});
    restore({persisted});
    return {
      window, document, navigator, events, focused,
      position(top) { rect={top,bottom:top+90,height:90}; },
      tick(time) {
        now=time;
        for (const [id,timer] of timers) if (timer.deadline<=now) { timers.delete(id);timer.fn(); }
        for (const [id,frame] of [...frames]) if (frames.delete(id)) frame(now);
      },
      isIdle() { return !events.size && !frames.size && !timers.size; },
    };
  }
  const late = fixture();
  late.tick(16);
  assert.deepEqual(late.focused, [], 'outside viewport immediately after pageshow');
  late.position(755); late.tick(250); late.position(759); late.tick(270);
  assert.deepEqual(late.focused, [], 'visible but still moving');
  late.position(759); late.tick(285);
  assert.deepEqual(late.focused, [true], 'restores only after stable visibility and never scrolls');
  assert(late.isIdle(), 'successful restore disposes every temporary listener, timer and frame');
  for (const enter of [{hash:'#pre-arrival-title'}, {kind:'back_forward'}, {persisted:true}, {visibility:'hidden'}]) {
    const instance = fixture(enter);
    assert(instance.isIdle());
    assert.deepEqual(instance.focused,[]);
  }
  for (const stop of [
    x => {x.document.activeElement={};},
    x => {x.navigator.userActivation.hasBeenActive=true;},
    x => {x.events.get('wheel')();},
    x => {x.document.visibilityState='hidden'; x.events.get('visibilitychange')();},
    x => {x.window.location.hash='#listas';},
  ]) {
    const instance=fixture();
    instance.position(90); instance.tick(16);
    stop(instance); instance.tick(32);
    assert.deepEqual(instance.focused,[]);
    assert(instance.isIdle(),'cancelled restore disposes all resources');
  }
  const expired=fixture();
  expired.tick(500); expired.position(90); expired.tick(516);
  assert.deepEqual(expired.focused,[]);
  assert(expired.isIdle(),'bounded restore disposes all resources at timeout');
  const frameCap=fixture();
  for(let frame=1;frame<=121;frame++) frameCap.tick(frame);
  assert.deepEqual(frameCap.focused,[]);
  assert(frameCap.isIdle(),'frame ceiling disposes all resources before wall-clock deadline');
  console.log('PASS: simulated late restored scroll, stable timing and abort/cleanup for boas práticas');
}

async function hostChecklistPracticesAnchor(browser, preview, width, scripts) {
  const {context,sideEffects} = await offlineContext(browser, preview, width, {
    javaScriptEnabled:scripts,isMobile:width<1000,hasTouch:width<1000,
  });
  const start = origin + '/anfitrioes/checklists-anfitrioes.html';
  const target = start + '#boas-praticas';
  const firstLink = '/apps/relatorio-imovel/#evidencias-da-visita';
  const label = `${width}px JS ${scripts ? 'on' : 'off'}`;
  if (scripts) await context.addInitScript(() => {
    window.practicesReloadFocusCalls = 0;
    // Observe real focus without a Playwright DOM query, which synthesizes user activation.
    window.addEventListener('pageshow', event => {
      if (event.persisted || location.hash !== '#boas-praticas' ||
          performance.getEntriesByType('navigation')[0]?.type !== 'reload') return;
      let frame, timer, reported = false;
      function report() {
        if (reported) return;
        reported = true;
        cancelAnimationFrame(frame);
        clearTimeout(timer);
        console.debug('qa:boas-praticas-reload-observed');
      }
      function observe() {
        if (document.activeElement?.id === 'boas-praticas') report();
        else frame = requestAnimationFrame(observe);
      }
      timer = setTimeout(report, 520);
      frame = requestAnimationFrame(observe);
    });
    const original = HTMLElement.prototype.focus;
    HTMLElement.prototype.focus = function (options) {
      if (this.id === 'boas-praticas' && options?.preventScroll) window.practicesReloadFocusCalls++;
      return original.call(this, options);
    };
  });
  async function assertLanding(page, step, requireFocus = true) {
    const section = page.locator('#boas-praticas:target');
    const title = section.getByRole('heading',{name:'Boas práticas para uma operação mais profissional',exact:true});
    await title.waitFor({state:'visible'});
    const measure = () => title.evaluate(el => {
      const box = el.getBoundingClientRect(), nav = document.querySelector('.pd-site-header').getBoundingClientRect();
      return {top:box.top,bottom:box.bottom,navBottom:nav.bottom,viewport:innerHeight,
        scrollBehavior:getComputedStyle(document.documentElement).scrollBehavior,
        focused:document.activeElement === document.querySelector('#boas-praticas')};
    });
    const landed = b => b.top >= b.navBottom - 1 && b.bottom <= b.viewport + 1 && (!requireFocus || b.focused);
    let layout = await measure();
    // Fragment navigation smoothly scrolls when motion is enabled; wait for the actual final geometry.
    for (let tries = 0; !landed(layout) && tries < 25; tries++) {
      await new Promise(resolve => setTimeout(resolve, 100));
      layout = await measure();
    }
    assert(landed(layout), `${label} ${step}: fully visible heading${requireFocus ? " and focused section" : ""} ${JSON.stringify(layout)}`);
    assert.equal(layout.scrollBehavior, 'auto', 'the targeted heading uses native immediate scrolling');
  }
  async function assertFirstTab(page) {
    const first = page.locator('#boas-praticas').getByRole('link', {
      name:'campos de evidências do Relatório do imóvel (abre em nova aba)',exact:true,
    });
    await page.keyboard.press('Tab');
    assert(await first.evaluate(el => el === document.activeElement), `${label}: first Tab reaches the existing report link`);
    assert.equal(await first.getAttribute('href'), firstLink);
    assert.equal(await page.locator('.task-list input[type="checkbox"]').count(), 33);
  }
  try {
    const direct = await context.newPage();
    await direct.goto(target, {waitUntil:'load'});
    await assertLanding(direct, 'direct');
    const observedReload = scripts ? direct.waitForEvent('console',{
      predicate: message => message.text() === 'qa:boas-praticas-reload-observed', timeout: 5000,
    }) : Promise.resolve();
    await Promise.all([observedReload,direct.reload({waitUntil:'load'})]);
    await assertLanding(direct, 'reload', scripts);
    await assertFirstTab(direct);
    await direct.close();
    const viaLink = await context.newPage();
    await viaLink.goto(start, {waitUntil:'load'});
    const link = viaLink.getByRole('link',{name:'Ver boas práticas',exact:true});
    assert.equal(await link.getAttribute('href'),'#boas-praticas');
    await Promise.all([viaLink.waitForURL(target),link.press('Enter')]);
    await assertLanding(viaLink, 'Enter');
    await assertFirstTab(viaLink);
    if (scripts && width === 390) {
      await viaLink.goto(origin + '/servicos/guia-aluguel-temporada.html', {waitUntil:'load'});
      await viaLink.goBack({waitUntil:'load'});
      await viaLink.waitForURL(target);
      assert.equal(await viaLink.evaluate(() => window.practicesReloadFocusCalls), 0, 'history return must not run the reload-only focus fix');
      await viaLink.goto(start + '#pre-arrival-title', {waitUntil:'load'});
      const arrival = viaLink.locator('#pre-arrival-title:target');
      await arrival.waitFor({state:'visible'});
      assert.deepEqual(await arrival.evaluate(el => [
        getComputedStyle(document.documentElement).scrollBehavior, getComputedStyle(el).scrollMarginTop,
      ]), ['smooth','88px'], 'changing to the before-arrival anchor keeps its original scrolling and offset');
      await viaLink.goto(start, {waitUntil:'load'});
      await viaLink.reload({waitUntil:'load'});
      assert.equal(await viaLink.evaluate(() => window.practicesReloadFocusCalls), 0, 'reload without the covered fragment must not move focus');
    }
    assert.deepEqual(sideEffects, []);
    console.log(`PASS: ${label} — boas práticas: direct, reload and Enter reveal the heading; first Tab reaches Relatório`);
  } finally { await context.close(); }
}

async function checkoutMaintenanceAgenda(browser, preview, width, scripts) {
  const {context, sideEffects} = await offlineContext(browser, preview, width, {javaScriptEnabled:scripts, isMobile:width<720, hasTouch:width<720});
  try {
    const page = await context.newPage();
    const checkoutPath = '/anfitrioes/checklists-anfitrioes.html#checkout-title';
    const reportPath = '/apps/relatorio-imovel/#pauta-de-retorno';
    await page.goto(origin + '/temas/airbnb-e-temporada.html');
    const entry = page.getByRole('link',{name:'abra as tarefas de check-out e próxima reserva',exact:true});
    assert.equal(await entry.getAttribute('href'), checkoutPath);
    await Promise.all([page.waitForURL(origin + checkoutPath), entry.press('Enter')]);
    const checkout = page.locator('section[aria-labelledby="checkout-title"]');
    const allTasks = page.locator('.task-list input[type="checkbox"]');
    const tasks = checkout.getByRole('checkbox');
    assert.equal(await allTasks.count(), 33);
    assert.equal(await tasks.count(), 9);
    const maintenance = checkout.getByRole('checkbox',{name:'Registrar manutenção necessária e acompanhar a conclusão antes da próxima entrada.',exact:true});
    assert.equal(await maintenance.isChecked(), false, 'an open maintenance item remains unchecked');
    await tasks.first().press('Space');
    assert.equal(await tasks.first().isChecked(), true);
    const link = checkout.getByRole('link',{name:'abra a pauta de retorno no Relatório (abre em nova aba)',exact:true});
    assert.equal(await page.locator('a[href="' + reportPath + '"]').count(), 1);
    assert.equal(await link.getAttribute('href'), reportPath);
    assert.equal(await link.getAttribute('target'), '_blank');
    assert.equal(await link.getAttribute('rel'), 'noopener noreferrer');
    assert.match(await link.locator('xpath=..').innerText(), /o que falta confirmar e quem dará retorno.*marcações do checklist não são transferidas/s);
    await tasks.last().focus();
    await page.keyboard.press('Tab');
    assert(await link.evaluate(el => el === document.activeElement));
    await noOverflow(page, 'checkout maintenance ' + width);
    const [report] = await Promise.all([page.waitForEvent('popup'), page.keyboard.press('Enter')]);
    try {
      await report.waitForURL(origin + reportPath);
      const agenda = report.locator('details#pauta-de-retorno:target');
      assert.equal(await agenda.locator('summary').innerText(), 'Pauta de retorno para copiar');
      assert.equal(await report.locator('#pending').inputValue(), '');
      if (scripts) {
        await agenda.locator('textarea#agenda-text').waitFor({state:'visible'});
        assert.equal(await agenda.locator('textarea#agenda-text').inputValue(), '');
        assert(await agenda.getByRole('button',{name:'Copiar pauta completa',exact:true}).isDisabled());
      } else {
        assert.equal(await agenda.getAttribute('open'), null);
        await agenda.locator('summary').press('Enter');
        assert.equal(await agenda.getAttribute('open'), '');
        assert.match(await agenda.locator('noscript').innerText(), /anote a referência do imóvel.*pergunta pendente e quem fará o retorno/s);
      }
      assert(await report.evaluate(() => !window.opener && !document.referrer && !location.search));
      await noOverflow(report, 'maintenance agenda ' + width);
    } finally { await report.close(); }
    await page.bringToFront();
    assert.equal(page.url(), origin + checkoutPath);
    assert.equal(await allTasks.count(), 33);
    assert.equal(await tasks.first().isChecked(), true);
    assert.equal(await maintenance.isChecked(), false);
    assert.deepEqual(sideEffects, []);
    console.log(`${width}px: checkout → pauta vazia, original intacto e sem transferência (JS ${scripts})`);
  } finally { await context.close(); }
}

async function hostChecklistToolbar(browser, preview, width, scripts) {
  const storageKey = 'praiaDigitalChecklistAnfitriaoV2';
  const previous = JSON.stringify(Array.from({length:33}, (_, i) => i === 1));
  const options = scripts ? {} : { javaScriptEnabled:false, storageState:{cookies:[],origins:[
    {origin,localStorage:[{name:storageKey,value:previous}]},
  ]} };
  const {context, sideEffects} = await offlineContext(browser, preview, width, options);
  try {
    if (scripts) await context.addInitScript(() => {
      window.checklistPrintCount = 0;
      window.print = () => { window.checklistPrintCount++; };
    });
    const page = await context.newPage();
    await page.goto(origin + '/servicos/guia-aluguel-temporada.html');
    const card = page.getByRole('link',{name:'Checklist do anfitrião antes da chegada',exact:true});
    const arrivalURL = origin + '/anfitrioes/checklists-anfitrioes.html#pre-arrival-title';
    await Promise.all([page.waitForURL(arrivalURL), card.press('Enter')]);
    const arrival = page.locator('section[aria-labelledby="pre-arrival-title"]');
    const title = arrival.locator('#pre-arrival-title:target');
    await title.waitFor({state:'visible'});
    const boxes = page.locator('.task-list input[type="checkbox"]');
    const first = arrival.getByRole('checkbox').first();
    const toolbar = page.locator('#checklist-toolbar');
    const progress = page.locator('#progress-text');
    const note = arrival.locator('noscript > p.hint');
    const print = page.locator('#print-button');
    const reset = page.locator('#reset-button');
    const stored = () => page.evaluate(key => localStorage.getItem(key), storageKey);
    assert.equal(await boxes.count(), 33);
    if (!scripts) {
      assert.equal(await page.locator('noscript > p.hint').filter({hasText:'o progresso não é atualizado nem salvo'}).count(), 1);
      assert.match(await note.innerText(), /as tarefas podem ser marcadas nesta página.*não é atualizado nem salvo.*menu de impressão do navegador/s);
      const measureNote = () => note.evaluate(el => {
        const rect = el.getBoundingClientRect();
        const nav = document.querySelector('.pd-site-header');
        return {top:rect.top,bottom:rect.bottom,navBottom:nav?.getBoundingClientRect().bottom,viewport:innerHeight};
      });
      const noteIsVisible = layout => layout.top >= layout.navBottom - 1 && layout.bottom <= layout.viewport + 1;
      let noteLayout = await measureNote();
      // The deployed checklist smooth-scrolls to fragments; wait for the same full visibility criterion.
      for (let attempts = 0; !noteIsVisible(noteLayout) && attempts < 20; attempts++) {
        await new Promise(resolve => setTimeout(resolve, 100));
        noteLayout = await measureNote();
      }
      assert(noteIsVisible(noteLayout), 'the warning is visible at the actual destination, without scrolling back up: ' + JSON.stringify(noteLayout));
      assert.equal(await toolbar.getAttribute('hidden'), '');
      assert.equal(await toolbar.evaluate(el => getComputedStyle(el).display), 'none');
      assert(await progress.isHidden());
      assert(await print.isHidden());
      assert(await reset.isHidden());
      assert.equal(await stored(), previous);
      await page.keyboard.press('Tab');
      assert(await first.evaluate(el => document.activeElement === el), 'first Tab reaches the native task');
      await page.keyboard.press('Space');
      assert(await first.isChecked(), 'native marking works without JavaScript');
      assert.equal(await stored(), previous, 'native marks do not read or overwrite the older saved checklist');
    } else {
      assert.equal(await note.count(), 0);
      assert(await toolbar.isVisible());
      assert(await print.isEnabled());
      assert(await reset.isEnabled());
      assert.equal(await progress.innerText(), '0 de 33 tarefas');
      await first.press('Space');
      assert.equal(await progress.innerText(), '1 de 33 tarefas');
      assert.match(await page.locator('#checklist-storage').innerText(), /Alterações salvas neste navegador/);
      assert.deepEqual(JSON.parse(await stored()), Array.from({length:33}, (_, i) => i === 0));
      await page.reload();
      assert(await first.isChecked());
      assert.equal(await progress.innerText(), '1 de 33 tarefas');
      await print.press('Enter');
      assert.equal(await page.evaluate(() => window.checklistPrintCount), 1);
      const confirmEvent = page.waitForEvent('dialog');
      const clicked = reset.press('Enter');
      const confirmation = await confirmEvent;
      assert.equal(confirmation.type(), 'confirm');
      assert.match(confirmation.message(), /Deseja desmarcar todas as tarefas/);
      await confirmation.accept();
      await clicked;
      assert.equal(await progress.innerText(), '0 de 33 tarefas');
      assert.equal(await boxes.evaluateAll(list => list.filter(el => el.checked).length), 0);
      assert.deepEqual(JSON.parse(await stored()), Array(33).fill(false));
    }
    await noOverflow(page, `pre-arrival toolbar ${width}px`);
    assert.deepEqual(sideEffects, []);
    console.log(`${width}px: checklist de chegada (JS ${scripts}) — ${scripts ? 'contador, armazenamento, PDF simulado e reset locais' : 'aviso visível, marcação nativa e nenhum controle fantasma'}`);
  } finally { await context.close(); }
}

async function occupancyArticleFromBlog(page, width) {
  const articlePath = '/dados-ocupacao-temporada-litoral-sp-2026.html';
  const curatedCard = page.locator('main article.card').filter({
    has: page.getByRole('heading', { name: 'Investimento e Yield', exact: true }),
  });
  // The deferred blog search also indexes this label; follow the curated link.
  const lead = curatedCard.locator('.actions').getByRole('link', { name: 'Como medir a ocupação de temporada', exact: true });
  assert.equal(await lead.count(), 1, 'one curated occupancy link');
  assert.equal(await lead.getAttribute('href'), articlePath);
  await Promise.all([page.waitForURL(origin + articlePath), lead.press('Enter')]);
  await page.getByRole('heading', {name:'Ocupação de temporada no litoral paulista: como medir as noites disponíveis',exact:true}).waitFor();
  const article = page.locator('main article');
  const text = await article.innerText();
  assert.match(text, /Nota editorial:.*não apresenta uma média do litoral paulista/is);
  assert.match(text, /Exemplo fictício:.*12 ÷ 24 × 100 = 50%.*12 ÷ 30 × 100 = 40%/s);
  assert.doesNotMatch(text, /Ranking de Ocupação|Variação 2026→2026/);
  await noOverflow(page, 'occupancy method article ' + width);
  const tool = '/anfitrioes/central-priceplabs.html#ocupacao-do-periodo';
  const link = article.getByRole('link', {name:'abra a calculadora de ocupação do período',exact:true});
  assert.equal(await link.getAttribute('href'), tool);
  await Promise.all([page.waitForURL(origin + tool), link.press('Enter')]);
  const form = page.locator('#ocupacao-do-periodo:target');
  for (const [label,value] of [['Noites do período','30'],['Noites bloqueadas','6'],['Noites reservadas','12']]) {
    await form.getByLabel(label, {exact:true}).fill(value);
  }
  await form.getByRole('button', {name:'Calcular ocupação do período',exact:true}).press('Enter');
  assert.equal(await form.locator('#periodo-resultado').textContent(),
    'Noites disponíveis para venda: 24. Noites reservadas: 12. Ocupação do período: 50%.');
  await noOverflow(page, 'occupancy period calculator ' + width);
  console.log(`${width}px: Blog → método de ocupação → calculadora (exemplo fictício 12 de 24 = 50%)`);
}

function installTestClipboard(context) {
  // Exercise the page's real copy handler without sharing the OS clipboard.
  return context.addInitScript(() => Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: async text => { window.testClipboard = text; } },
  }));
}

async function checkManualCopy(page, message, text, status) {
  await page.evaluate(() => {
    navigator.clipboard.writeText = async () => { throw new DOMException('Denied', 'NotAllowedError'); };
  });
  await page.keyboard.press('Space');
  await status.filter({ hasText: 'copie o texto destacado manualmente' }).waitFor();
  const selected = await message.evaluate(el => {
    const selection = window.getSelection();
    const range = selection.getRangeAt(0);
    return {
      text: selection.toString(),
      insideMessage: el.contains(range.startContainer) && el.contains(range.endContainer),
    };
  });
  assert.deepEqual(selected, { text, insideMessage: true });
}

async function arrivalMessage(browser, preview, width) {
  const { context, sideEffects } = await offlineContext(browser, preview, width);
  try {
    await installTestClipboard(context);
    const page = await context.newPage();
    const guidePath = '/apps/guia-de-uso.html#troca-no-mesmo-dia';
    const response = await page.goto(origin + '/anfitrioes/checklists-anfitrioes.html#intervalo-entre-reservas');
    assert.equal(response.status(), 200);
    const turnover = page.locator('#intervalo-entre-reservas');
    const guide = turnover.getByRole('link', { name: 'Veja como repassar uma reposição pendente ou ajustar as noites disponíveis', exact: true });
    assert.equal(await turnover.locator('a[href="' + guidePath + '"]').count(), 1);
    assert.equal(await guide.getAttribute('href'), guidePath);
    await guide.press('Enter');
    await page.waitForURL(origin + guidePath);
    const example = page.locator('#troca-no-mesmo-dia:target');
    assert.match(await example.innerText(), /O segundo jogo foi reposto\?/);
    const next = example.getByRole('link', { name: 'copie o modelo de mensagem de chegada' });
    await next.press('Enter');
    assert.equal(page.url(), origin + '/anfitrioes/central-stays.html#msg-checkin');
    const message = page.locator('#msg-checkin');
    const text = (await message.innerText()).trim();
    assert.match(text, /das \[início\] às \[fim\]/);
    assert.match(text, /\[horário previsto\].*confirmá-lo/);
    assert.match(text, /atraso.*fora da janela.*\[canal confirmado\]/);
    assert.match(text, /instruções de acesso separadamente/);
    await page.waitForFunction(() => {
      const target = document.getElementById('msg-checkin').getBoundingClientRect();
      const header = document.querySelector('.pd-site-header').getBoundingClientRect();
      return target.top >= header.bottom && target.top < innerHeight;
    });
    const card = page.locator('.template').filter({ has: message });
    const copy = card.getByRole('button', { name: 'Copiar mensagem', exact: true });
    const checklist = card.getByRole('note').getByRole('link', { name: 'confira o acesso no checklist Antes da chegada', exact: true });
    const waterExercise = card.getByRole('note').getByRole('link', { name: 'veja o que confirmar antes do check-in', exact: true });
    assert.equal(await waterExercise.getAttribute('href'), '/anfitrioes/checklists-anfitrioes.html#sem-agua-antes-do-check-in');
    const faq = card.getByRole('note').getByRole('link', { name: 'Consulte as perguntas frequentes sobre a FNRH Digital', exact: true });
    assert.equal(await checklist.getAttribute('href'), '/anfitrioes/checklists-anfitrioes.html#pre-arrival-title');
    assert.equal(await faq.getAttribute('href'), 'https://www.gov.br/turismo/pt-br/acesso-a-informacao/acoes-e-programas/programas-projetos-acoes-obras-e-atividades/ficha-nacional-de-registro-de-hospedes/faq');
    assert.match(await faq.evaluate(el => getComputedStyle(el).textDecorationLine), /underline/);
    const status = page.getByRole('status').and(page.locator('#copy-status'));
    assert.equal(await status.getAttribute('aria-live'), 'polite');
    await page.keyboard.press('Tab');
    assert(await copy.evaluate(el => el === document.activeElement), 'first Tab from the arrival anchor reaches Copy');
    await page.keyboard.press('Enter');
    await status.filter({ hasText: 'Mensagem copiada' }).waitFor();
    assert.equal(await page.evaluate(() => window.testClipboard), text);

    await page.keyboard.press('Tab');
    assert(await checklist.evaluate(el => el === document.activeElement), 'Tab after Copy reaches the arrival checklist');
    await keyboardFocus(page, checklist, 'Arrival checklist');
    await page.keyboard.press('Tab');
    assert(await waterExercise.evaluate(el => el === document.activeElement), 'Tab after the arrival checklist reaches the water readiness exercise');
    await keyboardFocus(page, waterExercise, 'Water readiness exercise');
    await page.keyboard.press('Tab');
    assert(await faq.evaluate(el => el === document.activeElement), 'Tab after the water readiness exercise reaches the official FAQ');
    await keyboardFocus(page, faq, 'FNRH FAQ');
    await page.keyboard.press('Shift+Tab');
    assert(await waterExercise.evaluate(el => el === document.activeElement), 'Shift+Tab from the official FAQ returns to the exercise');
    await page.keyboard.press('Shift+Tab');
    assert(await checklist.evaluate(el => el === document.activeElement), 'Shift+Tab from the exercise returns to the arrival checklist');
    await page.keyboard.press('Shift+Tab');
    assert(await copy.evaluate(el => el === document.activeElement), 'Shift+Tab from the arrival checklist returns to Copy');
    await checkManualCopy(page, message, text, status);
    assert.deepEqual(sideEffects, [], 'no transmitting messages or navigating off site');
    await noOverflow(page, 'arrival template after copying');
    await page.goto(origin + '/anfitrioes/central-stays.html#guias');
    const accommodationPath = '/apps/revisor-anuncios/#conferencia-hospedagem';
    const nextStep = page.locator('#guias').getByRole('link', { name: 'Registre a conferência por acomodação no Revisor', exact: true });
    assert.equal(await page.locator('a[href="' + accommodationPath + '"]').count(), 1);
    assert.equal(await nextStep.getAttribute('href'), accommodationPath);
    await nextStep.press('Enter');
    await page.waitForURL(origin + accommodationPath);
    const accommodation = page.locator('#conferencia-hospedagem:target');
    await accommodation.getByRole('heading', { name: 'Conferência por acomodação', exact: true }).waitFor({ state: 'visible' });
    assert.match(await accommodation.locator('#conferencia-hospedagem-ajuda').innerText(), /conferência manual, sem acessar os canais/);
    assert.deepEqual(sideEffects, [], 'no messages, platform or other off-site access');
    console.log(`guia → chegada: cópia, nota, foco e seleção manual: ${width}px passed`);
  } finally {
    await context.close();
  }
}

async function pendingRequest(browser, preview, width) {
  const { context, sideEffects } = await offlineContext(browser, preview, width);
  try {
    await installTestClipboard(context);
    const page = await context.newPage();
    const themeUrl = origin + '/temas/airbnb-e-temporada.html';
    const pendingPath = '/anfitrioes/central-stays.html#msg-pedido-recebido';
    assert.equal((await page.goto(origin + '/')).status(), 200);
    const main = page.getByRole('main');
    assert.equal(await main.locator(`a[href="${pendingPath}"]`).count(), 0, 'detail belongs on the topic page');
    const topic = main.getByRole('link', { name: /^Airbnb e temporada/ });
    await keyboardFocus(page, topic, 'tema Airbnb e temporada');
    await page.keyboard.press('Enter');
    await page.waitForURL(themeUrl);
    assert(await main.getByRole('heading', { name: 'Airbnb e temporada', level: 1 }).isVisible());
    const link = main.getByRole('link', { name: 'modelo de resposta a um pedido de reserva ainda não confirmado', exact: true });
    await keyboardFocus(page, link, 'link para o pedido recebido');
    await noOverflow(page, 'tema Airbnb e temporada');
    await page.keyboard.press('Enter');
    await page.waitForURL(origin + pendingPath);
    const heading = page.getByRole('heading', { name: 'Pedido recebido (reserva ainda não confirmada)', exact: true });
    assert.equal(await page.locator('#msg-pedido-recebido').count(), 1);
    assert(await heading.evaluate(el => el === document.activeElement));
    await page.waitForFunction(() => {
      const target = document.activeElement.getBoundingClientRect();
      const header = document.querySelector('.pd-site-header').getBoundingClientRect();
      return target.top >= header.bottom && target.bottom <= innerHeight;
    });
    const card = page.locator('.template').filter({ has: heading });
    const message = card.locator('#texto-pedido-recebido');
    const text = (await message.innerText()).trim();
    assert.match(text, /A reserva ainda não está confirmada/);
    assert.match(text, /retorno por este canal até \[data e horário\]\?/);
    const copy = card.getByRole('button', { name: 'Copiar mensagem de pedido recebido', exact: true });
    await page.keyboard.press('Tab');
    assert(await copy.evaluate(el => el === document.activeElement), 'first Tab reaches Copy');
    await keyboardFocus(page, copy, 'copiar mensagem de pedido recebido');
    const status = page.getByRole('status').and(page.locator('#copy-status'));
    assert.equal(await status.getAttribute('aria-live'), 'polite');
    await page.keyboard.press('Enter');
    await status.filter({ hasText: 'Mensagem copiada' }).waitFor();
    assert.equal(await page.evaluate(() => window.testClipboard), text);
    await checkManualCopy(page, message, text, status);
    assert.deepEqual(sideEffects, [], 'no sending a reservation request or a message');
    await noOverflow(page, 'pedido recebido');
    console.log(`home → Airbnb e temporada → pedido recebido: navegação, foco, cópia e seleção manual: ${width}px passed`);
  } finally {
    await context.close();
  }
}

async function studyGuide(browser, preview, width) {
  const { context, sideEffects } = await offlineContext(browser, preview, width);
  try {
    const page = await context.newPage();
    const route = origin + '/curso/index.html';
    assert.equal((await page.goto(route)).status(), 200);
    assert.match(await page.title(), /^Roteiro de estudo para corretores de imóveis/);
    const study = page.getByRole('main');
    assert(await study.getByRole('heading', {name:'Roteiro de estudo para corretores de imóveis', exact:true}).isVisible());
    assert.equal(await study.getByRole('list', {name:'Temas de estudo'}).getByRole('listitem').count(), 7);
    assert.match(await study.innerText(), /não oferece aulas, prova final nem certificado/);
    assert.equal(await page.locator('link[rel="canonical"]').getAttribute('href'), route);
    await study.getByRole('link', {name:'Ler a síntese em sete temas', exact:true}).press('Enter');
    assert.equal(new URL(page.url()).pathname, '/curso/apostila-completa.html');
    const firstModule = page.getByRole('heading', {name:'Módulo 1 — Legislação e ética', exact:true});
    await firstModule.waitFor({state:'visible'});
    assert(await firstModule.isVisible());
    await page.goBack();
    await study.getByRole('link', {name:'simulado autoral de TTI com gabarito comentado', exact:true}).press('Enter');
    assert.equal(new URL(page.url()).pathname, '/blog/simulado-tti-questoes-gabarito-comentado.html');
    assert(await page.getByRole('heading', {name:'Simulado de TTI: 10 questões com gabarito comentado', exact:true}).isVisible());
    await page.goBack();
    await study.getByRole('link', {name:'Guia de Uso dos aplicativos para estudo de corretagem', exact:true}).press('Enter');
    assert.equal(new URL(page.url()).pathname, '/apps/guia-de-uso.html');
    assert.equal(new URL(page.url()).hash, '#estudo-corretagem');
    assert(await page.locator('#estudo-corretagem').getByRole('heading', {name:'Apostilas de corretagem: por onde começar?', exact:true}).isVisible());
    await page.goBack();
    const readingLink = page.locator('footer #pdFlBoletim').getByRole('link',{name:'Ver o boletim e como acompanhar por RSS',exact:true});
    await readingLink.waitFor({state:'visible'});
    assert.equal(await readingLink.getAttribute('href'), '/docs/inteligencia/boletim-diario.html#acompanhar');
    assert.equal(await page.locator('footer #pdFlNome, footer #pdFlEmail, footer #pdFlForm').count(), 0);
    await noOverflow(page, `roteiro de estudos ${width}px`);
    assert.deepEqual(sideEffects, []);
    const practicePath = '/blog/simulado-tti-questoes-gabarito-comentado.html#praticar-rascunho-anuncio';
    await page.goto(origin + '/blog/simulados-gratis-creci-2026.html');
    const practiceLink = page.getByRole('link', {name:'Prática de 5 minutos: prepare um rascunho sem publicar', exact:true});
    assert.equal(await practiceLink.getAttribute('href'), practicePath);
    await practiceLink.press('Enter');
    await page.waitForURL(origin + practicePath);
    const exercise = page.locator('#praticar-rascunho-anuncio:target');
    await exercise.getByRole('heading', {name:'Prática opcional de 5 minutos: da ficha ao rascunho', exact:true}).waitFor({state:'visible'});
    await page.waitForFunction(() => {
      const destination = document.querySelector('#praticar-rascunho-anuncio:target h4');
      const header = document.querySelector('.pd-site-header');
      if (!destination || !header) return false;
      const position = destination.getBoundingClientRect();
      return position.top >= header.getBoundingClientRect().bottom && position.bottom <= innerHeight;
    });
    assert.match(await exercise.innerText(), /não verifica documentos, não valida autorizações e não publica anúncios/);
    await exercise.getByText('Ver a resolução da prática', {exact:true}).press('Enter');
    assert.match(await exercise.locator('details[open]').innerText(), /confirmar separadamente/);
    await noOverflow(page, 'prática de rascunho TTI');
    await exercise.getByRole('link', {name:'Oficina de IA para montar o briefing', exact:true}).press('Enter');
    await page.waitForURL(origin + '/apps/oficina-ia-imobiliaria/#listing');
    const briefing = page.locator('#listing:target');
    await briefing.getByLabel('Tipo do imóvel', {exact:true}).fill('Apartamento');
    await briefing.getByLabel('Cidade', {exact:true}).fill('Bertioga');
    await briefing.getByLabel('Finalidade', {exact:true}).fill('Venda');
    await briefing.getByLabel('Área e tipo de área', {exact:true}).fill('62 m² de área privativa');
    await briefing.getByLabel('Dormitórios', {exact:true}).fill('2');
    await briefing.getByLabel('Fonte e autorização', {exact:true}).fill('Ficha fictícia; autorização do anúncio e uso das fotos pendentes');
    await briefing.getByRole('button', {name:'Montar briefing e prompt', exact:true}).press('Enter');
    assert.match(await page.locator('#output').inputValue(), /62 m² de área privativa/);
    assert.match(await page.locator('#output').inputValue(), /autorização do anúncio e uso das fotos pendentes/);
    assert.deepEqual(sideEffects, [], 'nothing is sent or published');
    console.log(`roteiro de corretagem, síntese, TTI, Oficina e Guia de Uso: ${width}px passed`);
  } finally { await context.close(); }
}

async function seasonalOperations(browser, preview, width) {
  const {context, sideEffects} = await offlineContext(browser, preview, width);
  try {
    const page = await context.newPage();
    const canonical = origin + '/blog/ocupacao-gestao-automatica-locacao-temporada-litoral-2026.html';
    assert.equal((await page.goto(canonical)).status(), 200);
    const headline = 'Locação de temporada no litoral paulista: como acompanhar a operação';
    assert.equal(await page.getByRole('heading', {name:headline, exact:true}).count(), 1);
    assert.equal(await page.locator('link[rel="canonical"]').getAttribute('href'), canonical);
    const schema = await page.locator('script[type="application/ld+json"]').allTextContents();
    assert.equal(schema.length, 1);
    assert.equal(JSON.parse(schema[0]).headline, headline);
    assert.equal(await page.locator('article .affiliate-block').count(), 1);
    assert.equal(await page.locator('article .affiliate-cta').count(), 4);
    assert.equal(await page.locator('article .affiliate-disclosure').count(), 1);
    assert.equal(await page.locator('article [data-ad-id]').count(), 2);
    await page.getByRole('link', {name:'Vá ao roteiro ilustrativo', exact:true}).press('Enter');
    assert.equal(new URL(page.url()).hash, '#exemplo-ilustrativo');
    const example = page.locator('[aria-labelledby="exemplo-ilustrativo"]');
    assert.match(await example.innerText(), /hipotético.*não retrata um cliente/);
    await example.getByRole('link', {name:'modelo da mensagem de chegada na Central Stays', exact:true}).press('Enter');
    await page.waitForURL(origin + '/anfitrioes/central-stays.html#msg-checkin');
    assert(await page.locator('#msg-checkin').isVisible());
    await page.goBack();
    await example.getByRole('link', {name:'checklist antes da chegada', exact:true}).press('Enter');
    await page.waitForURL(origin + '/anfitrioes/checklists-anfitrioes.html#pre-arrival-title');
    assert(await page.getByRole('heading', {name:'1. Antes da chegada', exact:true}).isVisible());
    await page.goBack();
    await page.getByRole('link', {name:'simulador de ROI de temporada', exact:true}).press('Enter');
    await page.waitForURL(origin + '/apps/simulador-roi-temporada/');
    assert(await page.getByRole('button', {name:'Calcular rentabilidade', exact:true}).isVisible());
    assert.deepEqual(sideEffects, []);
    console.log(`artigo → roteiro → Central Stays, checklist e ROI: ${width}px passed`);
  } finally { await context.close(); }
}

async function noOverflow(page, label) {
  const sizes = await page.evaluate(() => ({ viewport: innerWidth, document: document.documentElement.scrollWidth, body: document.body.scrollWidth }));
  const expectedWidth = page.viewportSize().width;
  assert(sizes.viewport <= expectedWidth + 1 && sizes.document <= expectedWidth + 1 && sizes.body <= expectedWidth + 1, `${label}: horizontal overflow ${JSON.stringify(sizes)}`);
  return sizes;
}

async function keyboardFocus(page, locator, label) {
  // Tab out and back uses real keyboard modality rather than forcing :focus-visible.
  await locator.focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await locator.scrollIntoViewIfNeeded();
  const result = await locator.evaluate(element => {
    const style = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    return {
      active: element === document.activeElement,
      focusVisible: element.matches(':focus-visible'),
      outlineStyle: style.outlineStyle,
      outlineWidth: parseFloat(style.outlineWidth),
      outlineColor: style.outlineColor,
      visible: rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < innerHeight,
      text: element.textContent.trim().slice(0, 90),
    };
  });
  assert(result.active && result.focusVisible && result.visible, `${label}: keyboard focus not visible ${JSON.stringify(result)}`);
  assert(!['none', 'hidden'].includes(result.outlineStyle) && result.outlineWidth >= 2, `${label}: missing focus outline`);
  return { label, ...result };
}

async function mobileMenu(page) {
  const toggle = page.locator('.pd-site-toggle');
  await toggle.click();
  assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
  await page.locator('.pd-site-label').first().click();
  assert.equal(await page.locator('.pd-site-submenu').first().isVisible(), true);
  await noOverflow(page, 'expanded mobile menu');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
}

async function search(page) {
  const input = page.locator('#pdBlogSearch');
  const list = page.locator('#pdBlogList li:not([hidden])');
  const total = await list.count();
  assert(total > 100, 'the deferred search indexes the full selected catalog');
  await input.fill('sao vicente');
  assert((await list.count()) > 0 && (await list.count()) < total, 'unaccented city search filters guides');
  await input.fill('zzzz-sem-correspondencia-qa');
  assert.equal(await list.count(), 0);
  assert(await page.locator('#pdBlogEmpty').isVisible());
  await page.locator('#pdBlogClear').click();
  assert.equal(await input.inputValue(), '');
  assert.equal(await input.evaluate(element => element === document.activeElement), true);
  assert.equal(await list.count(), total);
  await input.fill('calendario booking');
  const result = list.locator('a[href="/blog/sincronizar-calendario-airbnb-booking-ical.html"]');
  assert.equal(await result.count(), 1);
  await result.click();
  await page.waitForURL(origin + '/blog/sincronizar-calendario-airbnb-booking-ical.html');
  assert.match(await page.locator('h1').innerText(), /Airbnb e Booking/);
  return total;
}

(async () => {
  const preview = prepare();
  if (process.argv.includes('--prepare-only')) {
    console.log(`Prepared ${pages.length} navigation-built pages successfully`);
    fs.rmSync(preview, { recursive: true, force: true });
    return;
  }
  const { chromium } = require('playwright');
  const results = [];
  const failures = [];
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    await hostChecklistToolbar(browser, preview, 320, false);
    await hostChecklistToolbar(browser, preview, 390, true);
    practicesReloadWait();
    await checkoutMaintenanceAgenda(browser, preview, 320, false);
    await checkoutMaintenanceAgenda(browser, preview, 390, true);
    await checkoutMaintenanceAgenda(browser, preview, 1280, true);
    await hostChecklistPracticesAnchor(browser, preview, 320, false);
    await hostChecklistPracticesAnchor(browser, preview, 390, true);
    await hostChecklistPracticesAnchor(browser, preview, 1280, false);
    await hostChecklistPracticesAnchor(browser, preview, 1280, true);
    await listingModeMismatch(browser, preview, 320, false);
    await listingModeMismatch(browser, preview, 390);
    for (const width of [320, 390, 768]) await pendingRequest(browser, preview, width);
    for (const width of [390, 768]) {
      await arrivalMessage(browser, preview, width);
      await studyGuide(browser, preview, width);
      await seasonalOperations(browser, preview, width);
      for (const file of pages) {
        const { context, sideEffects } = await offlineContext(browser, preview, width);
        const page = await context.newPage();
        page.setDefaultTimeout(7000);
        const record = { file, width, focus: [] };
        try {
          const response = await page.goto(origin + '/' + file, { waitUntil: 'load' });
          assert.equal(response.status(), 200);
          assert.equal(await page.locator('.pd-site-header').count(), 1, 'official navigation is present');
          assert.equal(await page.locator('main').count(), 1);
          assert.equal(await page.locator('h1').count(), 1);
          await page.locator('footer nav a').first().waitFor();
          record.dimensions = await noOverflow(page, `${file} ${width}px`);
          await mobileMenu(page);
          record.focus.push(await keyboardFocus(page, page.locator('main a').first(), 'main link'));
          if (file === 'anfitrioes/index.html') {
            const clients = page.locator('#clientes');
            assert.equal(await clients.getByRole('article').count(), 2, 'onboarding and a single email card');
            assert.equal(await clients.getByRole('link', { name: 'Acessar onboarding →', exact: true }).getAttribute('href'), '../assets/onboarding-proprietario.html');
            const contact = clients.getByRole('article', { name: 'Contato por e-mail', exact: true });
            assert(await contact.getByText('comercial@praia.digital', { exact: true }).isVisible());
            const email = contact.getByRole('link', { name: 'Escrever e-mail →', exact: true });
            const mailto = new URL(await email.getAttribute('href'));
            assert.equal(mailto.protocol, 'mailto:');
            assert.equal(mailto.pathname, 'comercial@praia.digital');
            assert.deepEqual([...mailto.searchParams], [
              ['subject', 'Contato — Área do Anfitrião | Airbnb, Booking, PriceLabs e Stays — Praia Digital'],
              ['body', 'Olá, quero informações sobre os serviços para anfitriões.'],
            ]);
            assert.doesNotMatch(await clients.innerText(), /whatsapp/i);
            record.focus.push(await keyboardFocus(page, email, 'email contact without opening the mail client'));
            record.focus.push(await keyboardFocus(page, page.locator('.hero a').first(), 'dark hero'));
            record.focus.push(await keyboardFocus(page, page.locator('.cta a').first(), 'dark CTA'));
            const summary = page.locator('details summary').first();
            await summary.focus();
            await page.keyboard.press('Enter');
            assert.equal(await summary.evaluate(element => element.parentElement.open), true);
            const hostUrl = origin + '/anfitrioes/index.html';
            const briefing = '/blog/briefing-criacao-anuncio-airbnb-booking.html';
            const worksheet = '/blog/uma-ficha-tres-anuncios-imobiliarios.html#ficha-por-acomodacao';
            const card = page.locator('section[aria-labelledby="guias-operacao"] article').filter({ hasText: 'Briefing para criação de anúncio' });
            for (const [url, label] of [
              [briefing, 'Preparar meu briefing'],
              [worksheet, 'Ficha por categoria de acomodação'],
            ]) {
              const link = card.getByRole('link', { name: label, exact: true });
              assert.equal(await link.getAttribute('href'), url);
              record.focus.push(await keyboardFocus(page, link, label));
              await link.press('Enter');
              await page.waitForURL(origin + url);
              if (url === worksheet) {
                assert.match(await page.locator('h2#ficha-por-acomodacao').innerText(), /categoria de acomodação/);
              }
              await page.goBack();
              assert.equal(page.url(), hostUrl);
              await noOverflow(page, 'host briefing card after back navigation');
            }
          } else if (file !== 'blog/index.html') {
            record.focus.push(await keyboardFocus(page, page.locator('.toc a').first(), 'table of contents'));
            record.focus.push(await keyboardFocus(page, page.locator('.cta-box .button'), 'article CTA'));
            const anchor = page.locator('.toc a').first();
            const fragment = await anchor.getAttribute('href');
            assert(await page.locator(fragment).count(), `missing target ${fragment}`);
            await anchor.click();
            assert.equal(new URL(page.url()).hash, fragment);
            await noOverflow(page, 'article after anchor navigation');
          }
          record.focus.push(await keyboardFocus(page, page.locator('footer nav a').first(), 'dark footer'));
          if (file === 'blog/index.html') {
            record.searchGuides = await search(page);
            await page.goto(origin + '/' + file, { waitUntil: 'load' });
            await occupancyArticleFromBlog(page, width);
            await page.goto(origin + '/' + file, { waitUntil: 'load' });
          }
          await noOverflow(page, `${file} after interactions`);
          await page.screenshot({ path: path.join(output, `${file.replace(/[^a-z0-9-]/gi, '_')}-${width}.png`), fullPage: true });
          assert.deepEqual(sideEffects, [], 'no external navigation or mutating request');
          record.status = 'passed';
          console.log(`${file}: ${width}px passed`);
        } catch (error) {
          record.status = 'failed';
          record.error = String(error.message);
          failures.push(`${file} ${width}px: ${error.message}`);
          await page.screenshot({ path: path.join(output, `failure-${file.replace(/[^a-z0-9-]/gi, '_')}-${width}.png`), fullPage: true }).catch(() => {});
        } finally {
          results.push(record);
          await context.close();
        }
      }
    }
    assert.equal(failures.length, 0, failures.join('\n'));
  } finally {
    fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify({ pages: pages.length, widths: [390, 768], results, failures }, null, 2));
    await browser?.close();
    fs.rmSync(preview, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exit(1); });
