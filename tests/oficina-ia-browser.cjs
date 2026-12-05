// Offline regression: no real customer data or network submissions.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
const origin = 'https://oficina.test';
const appUrl = `${origin}/apps/oficina-ia-imobiliaria/`;
const moduleVersion = '?v=' + createHash('sha256').update(fs.readFileSync(path.join(root, 'apps/oficina-ia-imobiliaria/app.mjs'))).digest('hex').slice(0, 12);
const coreVersion = '?v=' + createHash('sha256').update(fs.readFileSync(path.join(root, 'apps/oficina-ia-imobiliaria/core.mjs'))).digest('hex').slice(0, 12);
const networkStyleVersion = '?v=' + createHash('sha256').update(fs.readFileSync(path.join(root, 'css/app-network.css'))).digest('hex').slice(0, 12);

async function fixture(browser, { javaScriptEnabled = true, failModule = false, width = 390, legacyMarkup = false, handoff = false } = {}) {
  const context = await browser.newContext({ javaScriptEnabled, viewport: { width, height: 844 } });
  const page = await context.newPage();
  const documents = [];
  const unexpected = [];
  page.on('request', request => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) documents.push(request.url());
  });
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    const versionedModule = url.pathname === '/apps/oficina-ia-imobiliaria/app.mjs' && url.search === moduleVersion;
    const versionedCore = url.pathname === '/apps/oficina-ia-imobiliaria/core.mjs' && url.search === coreVersion;
    const versionedStyle = url.pathname === '/css/app-network.css' && url.search === networkStyleVersion;
    const versionedHandoffAsset = handoff && /^\/apps\/revisor-anuncios\/(?:styles\.css|app\.js|accommodation\.js)$/.test(url.pathname) && /^\?v=[a-z0-9-]+$/i.test(url.search);
    if (url.origin !== origin || (url.search && !versionedModule && !versionedCore && !versionedStyle && !versionedHandoffAsset) || route.request().method() !== 'GET') {
      unexpected.push({ url: url.href, method: route.request().method() });
      return route.abort();
    }
    if (failModule && url.pathname.endsWith('/core.mjs')) return route.abort();
    // A cached legacy URL must never satisfy a fresh page's module request.
    if ((url.pathname.endsWith('/app.mjs') && !versionedModule) || (url.pathname.endsWith('/core.mjs') && !versionedCore)) {
      return route.fulfill({ contentType: 'text/javascript', body: '// Simulated stale cached module: no new handlers.' });
    }
    const rel = url.pathname.endsWith('/') ? `${url.pathname}index.html` : url.pathname;
    const file = path.resolve(root, `.${rel}`);
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      return route.fulfill({ status: 404, body: '' });
    }
    const contentType = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css' }[path.extname(file)] || 'application/octet-stream';
    const body = legacyMarkup && file.endsWith('oficina-ia-imobiliaria/index.html')
      ? fs.readFileSync(file, 'utf8').replace(/<span id="result-kind">.*?<\/span>/, '').replace('<a id="result-source" hidden></a>', '')
      : fs.readFileSync(file);
    return route.fulfill({ contentType, body });
  });
  await page.goto(appUrl, { waitUntil: 'networkidle' });
  assert.equal(await page.locator('.pd-route-link a').evaluate(el => getComputedStyle(el).minHeight), '44px', 'The current shared style must load for the route link.');
  return { context, page, documents, unexpected };
}

async function assertNoNavigation(page, documents, unexpected) {
  // Give an accidental native navigation a frame to begin before checking it.
  await page.waitForTimeout(100);
  assert.equal(page.url(), appUrl);
  assert.deepEqual(documents, [appUrl]);
  assert.deepEqual(unexpected, []);
}

function assertPublishedSourceReturnInstructions() {
  const caseHtml = fs.readFileSync(path.join(root, 'cases/rede-aplicativos-praia-digital.html'), 'utf8');
  const caseSection = caseHtml.match(/<section aria-labelledby="oficina-revisao-sem-fechar">[\s\S]*?<\/section>/)?.[0] ?? '';
  assert(caseSection.includes('<a href="/apps/oficina-ia-imobiliaria/#result-handoff">escolher o próximo aplicativo</a>'));
  const title = '<h3 id="oficina-voltar-ao-formulario" tabindex="-1" style="scroll-margin-top:7rem">Volte ao formulário de origem sem perder a revisão</h3>';
  assert.equal(caseHtml.split(title).length, 2, 'unique documented anchor with visible focus');
  const exercise = caseSection.split(title, 2)[1];
  assert(exercise, 'the exercise belongs to the case about keeping the current draft');
  assert.deepEqual([...exercise.matchAll(/href="([^"]+)"/g)].map(m=>m[1]), ['/apps/oficina-ia-imobiliaria/#listing']);
  assert.match(exercise, /Exercício fictício.*sem destinatário real.*Montar briefing e prompt.*Voltar aos campos do imóvel.*a nota continua/s);
  assert.match(exercise, /Preparar modelo de e-mail.*cancele para conferir que o briefing continua.*confirmar, o novo modelo substitui.*Voltar aos campos do modelo de e-mail.*A nota permanece/s);
  assert.match(exercise, /Voltar aos campos não gera outro texto nem envia mensagens/);
  console.log('PASS: public instructions explain both local return routes and the replacement confirmation');
}

async function assertGeneratedSourceReturn(browser, width) {
  const { context, page, documents, unexpected } = await fixture(browser, { width });
  try {
    const source = page.locator('#result-source');
    const output = page.locator('#output');
    const goBackToSource = async (hash, label, firstField) => {
      assert.equal(await source.getAttribute('href'), hash);
      assert.equal(await source.textContent(), label);
      await output.focus();
      await page.keyboard.press('Tab');
      assert(await source.evaluate(el => el === document.activeElement));
      await Promise.all([page.waitForURL(appUrl + hash), page.keyboard.press('Enter')]);
      const original = page.locator(hash + ':target');
      assert(await original.evaluate(el => el === document.activeElement));
      await page.waitForFunction(target => {
        const rectangle = document.querySelector(target).getBoundingClientRect();
        const sticky = document.querySelector('.pd-site-header')?.getBoundingClientRect().bottom ?? 0;
        return rectangle.top >= Math.max(0, sticky - 1) && rectangle.top < innerHeight;
      }, hash);
      await page.keyboard.press('Tab');
      assert(await original.getByLabel(firstField,{exact:true}).evaluate(el => el === document.activeElement));
    };
    assert(await source.isHidden());
    assert.equal(await source.getAttribute('href'), null);
    await page.getByLabel('Tipo do imóvel',{exact:true}).fill('Casa fictícia');
    await page.getByLabel('Cidade',{exact:true}).fill('Bertioga');
    await page.getByLabel('Finalidade',{exact:true}).fill('Locação');
    await page.getByRole('button',{name:'Montar briefing e prompt',exact:true}).press('Enter');
    const briefing = await output.inputValue() + '\nRascunho manual de comparação.';
    await output.fill(briefing);
    await goBackToSource('#listing','Voltar aos campos do imóvel','Tipo do imóvel');
    assert.equal(await output.inputValue(), briefing);
    await page.getByLabel('Cidade',{exact:true}).fill('Cidade fictícia revisada');
    assert.equal(await output.inputValue(), briefing);
    assert.match(await page.locator('#status').textContent(), /foram alterados/);
    assert.equal(await source.getAttribute('href'), '#listing');

    await page.getByLabel('Contexto confirmado',{exact:true}).fill('Contexto fictício de navegação.');
    const stage = page.locator('#followup select[name="etapa"]');
    assert.equal(await stage.count(), 1);
    await stage.selectOption('interesse');
    const email = page.getByRole('button',{name:'Preparar modelo de e-mail',exact:true});
    page.once('dialog', dialog=>dialog.dismiss());
    await email.press('Enter');
    assert.equal(await source.getAttribute('href'), '#listing');
    assert.equal(await output.inputValue(), briefing);
    page.once('dialog', dialog=>dialog.accept());
    await email.press('Enter');
    const draft = await output.inputValue() + '\nNota manual de revisão.';
    await output.fill(draft);
    await goBackToSource('#followup','Voltar aos campos do modelo de e-mail','Empresa destinatária (opcional)');
    assert.equal(await output.inputValue(), draft);
    assert.equal(await stage.inputValue(), 'interesse');
    assert.equal(await page.getByLabel('Cidade',{exact:true}).inputValue(), 'Cidade fictícia revisada');
    const reset = page.getByRole('button',{name:'Limpar tudo',exact:true});
    page.once('dialog', dialog=>dialog.dismiss());
    await reset.press('Enter');
    assert.equal(await output.inputValue(), draft);
    assert.equal(await source.getAttribute('href'), '#followup');
    page.once('dialog', dialog=>dialog.accept());
    await reset.press('Enter');
    assert(await source.isHidden());
    assert.equal(await source.getAttribute('href'), null);
    assert.equal(await output.inputValue(), '');
    assert.deepEqual(documents, [appUrl]);
    assert.deepEqual(unexpected, []);
    console.log(`PASS: ${width}px — return by keyboard to both specific Oficina forms, draft and selection preserved, clear hides link`);
  } finally { await context.close(); }
}

async function assertCurrentExports(browser, width) {
  const { context, page, documents, unexpected } = await fixture(browser, { width });
  const downloads = [];
  page.on('download', download => downloads.push(download));
  try {
    // Intercept only the local clipboard; no permission prompts or real contacts.
    await page.evaluate(() => {
      window.testCopies = [];
      window.rejectCopy = false;
      window.deferCopy = false;
      window.pendingCopies = [];
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        writeText: async text => {
          if (window.rejectCopy) throw new Error('Synthetic clipboard denial');
          if (window.deferCopy) await new Promise((resolve, reject) => { window.pendingCopies.push({resolve, reject}); });
          window.testCopies.push(text);
        }
      } });
    });
    const copy = page.getByRole('button', { name: 'Copiar texto', exact: true });
    const download = page.getByRole('button', { name: 'Baixar TXT', exact: true });
    const generate = page.getByRole('button', { name: 'Montar briefing e prompt', exact: true });
    const output = page.locator('#output');
    const status = page.locator('#status');
    await copy.click();
    assert.match(await status.textContent(), /Gere um resultado antes de copiar/);
    await page.getByLabel('Tipo do imóvel', { exact: true }).fill('Apartamento fictício');
    await page.getByLabel('Cidade', { exact: true }).fill('Bertioga');
    await page.getByLabel('Finalidade', { exact: true }).fill('Venda fictícia');
    const price = page.getByLabel('Preço e periodicidade', { exact: true });
    await price.fill('R$ 600.000 — teste');
    await generate.click();
    const oldText = await output.inputValue();
    await price.fill('R$ 700.000 — teste');
    assert.match(await status.textContent(), /foram alterados/);
    assert.equal(await output.inputValue(), oldText, 'preserve the draft for review');
    await copy.click();
    await download.click();
    await page.waitForTimeout(100);
    assert.deepEqual(await page.evaluate(() => window.testCopies), []);
    assert.equal(downloads.length, 0, 'outdated result must not create a download');

    // Editing the old output alone must not bypass the changed source fields.
    await output.fill('Revisão manual fictícia');
    await copy.click();
    assert.deepEqual(await page.evaluate(() => window.testCopies), []);
    page.once('dialog', dialog => dialog.dismiss());
    await generate.click();
    assert.equal(await output.inputValue(), 'Revisão manual fictícia');
    assert.match(await status.textContent(), /foram alterados/);
    page.once('dialog', dialog => dialog.accept());
    await generate.click();
    assert.match(await output.inputValue(), /R\$ 700\.000/);
    assert.doesNotMatch(await output.inputValue(), /R\$ 600\.000/);
    await copy.click();
    assert.equal(await page.evaluate(() => window.testCopies.at(-1)), await output.inputValue());

    // Editing the other form does not invalidate a briefing.
    await page.getByLabel('Contexto confirmado', { exact: true }).fill('Contexto fictício.');
    await copy.click();
    assert.match(await status.textContent(), /Texto copiado/);
    const edited = (await output.inputValue()) + '\nRevisão manual fictícia.';
    await output.fill(edited);
    const downloadEvent = page.waitForEvent('download');
    await download.click();
    const file = await downloadEvent;
    assert.equal(fs.readFileSync(await file.path(), 'utf8'), edited);
    assert.equal(file.suggestedFilename(), 'praia-digital-briefing.txt');
    assert.equal(await page.locator('#result-kind').textContent(), 'Briefing e prompt');

    // A rejected clipboard request keeps the manual-copy fallback functional.
    await page.evaluate(() => { window.rejectCopy = true; });
    await copy.click();
    assert.match(await status.textContent(), /Selecionei o texto/);
    assert.deepEqual(await output.evaluate(el => [el.selectionStart, el.selectionEnd]), [0, edited.length]);
    await page.evaluate(() => { window.rejectCopy = false; window.deferCopy = true; });
    const settle = (index, accepted) => page.evaluate(async ({index, accepted}) => {
      const pending = window.pendingCopies[index];
      if (accepted) pending.resolve();
      else pending.reject(new Error('Synthetic delayed clipboard denial'));
      // Wait through the stub and application promise reactions before reading status/focus.
      await new Promise(resolve => setTimeout(resolve, 0));
    }, {index, accepted});
    await copy.press('Enter');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'download');
    await settle(0, false);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'download', 'late denial must not steal keyboard focus');
    assert.match(await status.textContent(), /Não foi possível copiar automaticamente.*Resultado editável/);
    assert.doesNotMatch(await status.textContent(), /Selecionei/);

    await copy.press('Enter');
    await copy.press('Enter');
    await settle(2, true);
    assert.match(await status.textContent(), /Texto copiado/);
    await settle(1, false);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'copy');
    assert.match(await status.textContent(), /Texto copiado/, 'older attempt must not erase newer success');

    await copy.press('Enter');
    const whileCopying = page.waitForEvent('download');
    await download.press('Enter');
    const exportWhileCopying = await whileCopying;
    assert.equal(fs.readFileSync(await exportWhileCopying.path(), 'utf8'), edited);
    await settle(3, true);
    assert.match(await status.textContent(), /Arquivo preparado para download/, 'late success must not overwrite download feedback');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'download');

    await copy.press('Enter');
    await price.fill('R$ 800.000 — teste');
    await settle(4, true);
    assert.match(await status.textContent(), /foram alterados/, 'pending copy cannot erase a newer warning');
    await copy.press('Enter');
    assert.match(await status.textContent(), /foram alterados/);
    await price.fill('R$ 700.000 — teste');
    await copy.press('Enter');
    await output.fill(edited + '\nOutra revisão fictícia.');
    await output.fill(edited);
    await settle(5, false);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'output');
    assert.doesNotMatch(await status.textContent(), /Selecionei|Não foi possível copiar/, 'restoring identical text does not resurrect an old attempt');
    await copy.press('Enter');
    await page.getByLabel('Contexto confirmado', { exact: true }).fill('   ');
    await page.getByRole('button', { name: 'Preparar modelo de e-mail', exact: true }).press('Enter');
    assert.match(await status.textContent(), /Descreva o contexto confirmado/);
    await settle(6, true);
    assert.match(await status.textContent(), /Descreva o contexto confirmado/, 'the other form’s error stays visible after pending copy');
    assert.equal(await page.evaluate(() => document.activeElement.form?.id), 'followup');
    await page.getByLabel('Contexto confirmado', { exact: true }).fill('Contexto fictício.');
    await page.evaluate(() => { window.deferCopy = false; });

    // Reverting the source values restores the existing manually reviewed text.
    await price.fill('R$ 700.000 — teste');
    await copy.click();
    assert.equal(await page.evaluate(() => window.testCopies.at(-1)), edited);
    const checklist = page.getByRole('button', { name: 'Conferir campos faltantes', exact: true });
    page.once('dialog', dialog => dialog.dismiss());
    await checklist.click();
    assert.equal(await output.inputValue(), edited);
    assert.equal(await page.locator('#result-kind').textContent(), 'Briefing e prompt');
    page.once('dialog', dialog => dialog.accept());
    await checklist.click();
    const checklistEvent = page.waitForEvent('download');
    await download.click();
    const checklistFile = await checklistEvent;
    assert.equal(checklistFile.suggestedFilename(), 'praia-digital-checklist.txt');
    assert.equal(fs.readFileSync(await checklistFile.path(), 'utf8'), await output.inputValue());
    await price.fill('');
    await copy.click();
    assert.match(await status.textContent(), /foram alterados/);

    // Each valid email stage still generates a draft; switching stages invalidates it.
    const stages = ['primeiro', 'retorno', 'interesse', 'encerrar'];
    const email = page.getByRole('button', { name: 'Preparar modelo de e-mail', exact: true });
    await output.fill('Conferência manual fictícia.');
    page.once('dialog', dialog => dialog.dismiss());
    await email.click();
    assert.equal(await output.inputValue(), 'Conferência manual fictícia.');
    assert.equal(await page.locator('#result-kind').textContent(), 'Checklist de completude');
    page.once('dialog', dialog => dialog.accept());
    for (const stage of stages) {
      await page.locator('#followup select').selectOption(stage);
      await email.click();
      assert.match(await output.inputValue(), /MODELO PARA REVISAR — NÃO ENVIADO/);
      assert.match(await page.locator('#result-kind').textContent(), /^Modelo de e-mail:/);
      const emailEvent = page.waitForEvent('download');
      await download.click();
      const emailFile = await emailEvent;
      assert.equal(emailFile.suggestedFilename(), `praia-digital-email-${stage}.txt`);
      assert.equal(fs.readFileSync(await emailFile.path(), 'utf8'), await output.inputValue());
      await page.getByLabel('Cidade', { exact: true }).fill('Santos');
      await copy.click();
      assert.match(await status.textContent(), /Texto copiado/);
      const count = await page.evaluate(() => window.testCopies.length);
      await page.locator('#followup select').selectOption(stage === 'primeiro' ? 'retorno' : 'primeiro');
      await copy.click();
      assert.equal(await page.evaluate(() => window.testCopies.length), count);
      assert.match(await status.textContent(), /foram alterados/);
    }
    const generatedEmail = await output.inputValue();
    page.once('dialog', dialog => dialog.dismiss());
    await page.getByRole('button', { name: 'Limpar tudo', exact: true }).click();
    assert.equal(await output.inputValue(), generatedEmail);
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name: 'Limpar tudo', exact: true }).click();
    assert.equal(await output.inputValue(), '');
    assert.equal(await page.locator('#result-kind').textContent(), 'Nenhum resultado gerado');
    assert(await page.getByLabel('Tipo do imóvel', { exact: true }).evaluate(element => element === document.activeElement));
    await output.fill('   ');
    await download.click();
    assert.match(await status.textContent(), /Gere um resultado antes de baixar/);
    assert.equal(downloads.length, 7, 'includes the legitimate TXT download while copy is pending');
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `no horizontal overflow at ${width}px`);
    await assertNoNavigation(page, documents, unexpected);
    console.log(`PASS: ${width}px — stale drafts blocked, manual edits protected, TXT and copy work, source isolation, clipboard fallback, four stages and reset`);
  } finally { await context.close(); }
}

async function assertFictitiousExerciseShortcut(page, { draft, width }) {
  const route = '/cases/rede-aplicativos-praia-digital.html#oficina-voltar-ao-formulario';
  const link = page.getByRole('link', { name: 'Veja como voltar aos campos sem perder a revisão (abre em nova aba)', exact: true });
  assert.equal(await page.locator('a[href="' + route + '"]').count(), 1);
  assert.equal(await link.getAttribute('href'), route);
  assert.equal(await link.getAttribute('target'), '_blank');
  assert.equal(await link.getAttribute('rel'), 'noopener noreferrer');
  assert.equal(await link.locator('xpath=ancestor::form').count(), 0);
  assert.match(await link.locator('xpath=..').innerText(), /dados fictícios.*rascunho editado permanece nesta aba; nenhum dado é transferido/s);
  const lastToolLink = page.locator('#result-handoff').getByRole('link', { name: 'campos de evidências do Relatório do imóvel (abre em nova aba)', exact: true });
  await lastToolLink.focus();
  await page.keyboard.press('Tab');
  assert(await link.evaluate(el => el === document.activeElement), 'exercise shortcut is next in the keyboard sequence');
  const [exercise] = await Promise.all([page.waitForEvent('popup'), page.keyboard.press('Enter')]);
  try {
    await exercise.waitForURL(origin + route);
    const title = exercise.locator('#oficina-voltar-ao-formulario:target');
    assert.equal(await title.innerText(), 'Volte ao formulário de origem sem perder a revisão');
    assert.match(await title.locator('xpath=following-sibling::p[1]').innerText(), /Exercício fictício/);
    assert.equal(await exercise.evaluate(() => window.opener), null);
    assert(!((await exercise.locator('body').textContent()).includes('MARCADOR-OFICINA-SEM-TRANSFERENCIA')));
  } finally { await exercise.close(); }
  assert.equal(page.url(), appUrl);
  if (draft !== undefined) assert.equal(await page.locator('#output').inputValue(), draft);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `no horizontal overflow at ${width}px`);
  console.log(`PASS: ${width}px — local Oficina → fictional exercise by keyboard in separate tab, ${draft === undefined ? 'available without JavaScript' : 'manual edit kept without data transfer'}`);
}

async function assertSecondaryHandoff(page, { edited, width }) {
  const section = page.locator('section').filter({
    has: page.getByRole('heading', { name: 'Confira e compartilhe a ficha', exact: true }),
  });
  for (const [index, [name, href, title, field]] of [
    ['revisor de anúncios (abre em nova aba)', '/apps/revisor-anuncios/', 'Revisor de anúncios imobiliários', '#property'],
    ['relatório do imóvel (abre em nova aba)', '/apps/relatorio-imovel/', 'Relatório do imóvel', '#pending'],
  ].entries()) {
    const link = section.getByRole('link', { name, exact: true });
    assert(await link.isVisible());
    assert.equal(await link.getAttribute('href'), href);
    assert.equal(await link.getAttribute('target'), '_blank');
    assert.equal(await link.getAttribute('rel'), 'noopener noreferrer');
    if (index === 0) await link.focus();
    else await page.keyboard.press('Tab');
    assert(await link.evaluate(el => el === document.activeElement));
    const [destination] = await Promise.all([page.waitForEvent('popup'), page.keyboard.press('Enter')]);
    try {
      await destination.waitForURL(origin + href, { waitUntil: 'domcontentloaded' });
      await destination.getByRole('heading', { level: 1, name: title, exact: true }).waitFor({ state: 'visible' });
      assert.equal(await destination.locator(field).inputValue(), '');
      assert.deepEqual(await destination.evaluate(() => [window.opener, document.referrer, location.search, location.hash]), [null, '', '', '']);
      assert.equal(page.url(), appUrl);
    } finally { await destination.close(); }
    assert(await link.evaluate(el => el === document.activeElement), 'return to the originating link');
    if (edited !== undefined) {
      assert.equal(await page.locator('#output').inputValue(), edited);
      assert.equal(await page.locator('#result-source').getAttribute('href'), '#listing');
      assert.equal(await page.getByLabel('Tipo do imóvel', { exact: true }).inputValue(), 'Apartamento fictício para teste');
    }
  }
  console.log(`PASS: ${width}px — native secondary handoff by keyboard, protected exact URLs, ${edited === undefined ? 'JavaScript disabled' : 'manual draft and focus preserved'}`);
}

async function assertResultHandoff(browser, width) {
  const { context, page, documents, unexpected } = await fixture(browser, { width, handoff: true });
  try {
    const handoff = page.locator('#result-handoff');
    assert.match(await handoff.innerText(), /Guarde uma cópia do briefing revisado/);
    assert.match(await handoff.innerText(), /transcreva modalidade, área, quartos, vagas e preço/);
    assert.match(await handoff.innerText(), /descrição e fotos.*leitura manual/);
    assert.match(await handoff.innerText(), /Nenhum dado passa de um aplicativo para o outro/);

    const output = page.locator('#output');
    await page.getByLabel('Tipo do imóvel', { exact: true }).fill('Apartamento fictício para teste');
    await page.getByLabel('Cidade', { exact: true }).fill('Bertioga');
    await page.getByLabel('Finalidade', { exact: true }).fill('Venda fictícia');
    await page.getByRole('button', { name: 'Montar briefing e prompt', exact: true }).press('Enter');
    const generated = await output.inputValue();
    assert.match(generated, /Apartamento fictício para teste/);
    const edited = generated + '\nRevisão manual fictícia: MARCADOR-OFICINA-SEM-TRANSFERENCIA.';
    await output.fill(edited);

    for (const [name, fragment, target, field] of [
      ['ficha do Revisor de anúncios (abre em nova aba)', '/apps/revisor-anuncios/#input-heading', '#input-heading', '#property'],
      ['campos de evidências do Relatório do imóvel (abre em nova aba)', '/apps/relatorio-imovel/#evidencias-da-visita', '#evidencias-da-visita', '#pending'],
    ]) {
      const link = handoff.getByRole('link', { name, exact: true });
      assert.equal(await link.getAttribute('href'), fragment);
      assert.equal(await link.getAttribute('target'), '_blank');
      assert.equal(await link.getAttribute('rel'), 'noopener noreferrer');
      const [destination] = await Promise.all([page.waitForEvent('popup'), link.press('Enter')]);
      try {
        await destination.waitForURL(origin + fragment);
        await destination.locator(target + ':target').waitFor({ state: 'visible' });
        await destination.waitForFunction(selector => {
          const input = document.querySelector(selector);
          return input && !input.matches(':disabled');
        }, field);
        assert.equal(await destination.locator(field).inputValue(), '');
        assert.equal(await destination.evaluate(() => window.opener === null), true);
        assert.equal(page.url(), appUrl);
        assert.deepEqual(documents, [appUrl]);
        assert.equal(await output.inputValue(), edited);
      } finally { await destination.close(); }
      assert.equal(await output.inputValue(), edited);
    }
    await assertSecondaryHandoff(page, { edited, width });
    await assertFictitiousExerciseShortcut(page, { draft: edited, width });
    assert.deepEqual(documents, [appUrl]);
    assert.deepEqual(unexpected.filter(request => request.method !== 'GET' || request.url.includes('MARCADOR-OFICINA-SEM-TRANSFERENCIA')), []);
    console.log(`PASS: ${width}px — both keyboard links open a separate tab and keep the edited Oficina draft in its original tab`);
  } finally { await context.close(); }
}

(async () => {
  const browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.CHROMIUM_EXECUTABLE_PATH } : {}) });
  try {
    for (const mode of [{ javaScriptEnabled: false }, { failModule: true }]) {
      const { context, page, documents, unexpected } = await fixture(browser, { ...mode, handoff: mode.javaScriptEnabled === false });
      try {
        assert.equal(await page.locator('[data-oficina-control]:enabled').count(), 0);
        assert(await page.locator('#startup-status').isVisible());
        assert(await page.locator('#startup-status a').isVisible());
        if (mode.javaScriptEnabled === false) {
          assert(await page.locator('noscript').isVisible());
          await assertFictitiousExerciseShortcut(page, { width: 390 });
          await assertSecondaryHandoff(page, { width: 390 });
          await assertNoNavigation(page, documents, unexpected);
        }
        assert(await page.locator('#result-source').isHidden());
        assert.equal(await page.locator('#result-source').getAttribute('href'), null);
        // Exercise the second defense independently, including submit() which bypasses listeners.
        await page.evaluate(() => {
          for (const control of document.querySelectorAll('[data-oficina-control]')) control.disabled = false;
          for (const control of document.querySelectorAll('input, textarea')) control.value = 'Synthetic privacy regression';
        });
        for (const id of ['listing', 'followup']) {
          await page.locator(`#${id} button[type=submit]`).click();
          await assertNoNavigation(page, documents, unexpected);
          await page.locator(`#${id}`).evaluate(form => HTMLFormElement.prototype.requestSubmit.call(form));
          await assertNoNavigation(page, documents, unexpected);
          await page.locator(`#${id}`).evaluate(form => HTMLFormElement.prototype.submit.call(form));
          await assertNoNavigation(page, documents, unexpected);
        }
        await page.locator('#listing input[name=tipo]').press('Enter');
        await assertNoNavigation(page, documents, unexpected);
        console.log(`PASS: ${mode.javaScriptEnabled === false ? 'JavaScript disabled' : 'module import failed'} — disabled controls, visible help, no native submission or query string`);
      } finally { await context.close(); }
    }

    const { context, page, documents, unexpected } = await fixture(browser);
    try {
      assert.equal(await page.locator('[data-oficina-control]:disabled').count(), 0);
      assert.equal(await page.locator('#startup-status').isVisible(), false);
      await page.getByLabel('Tipo do imóvel', { exact: true }).fill('Apartamento');
      await page.getByLabel('Cidade', { exact: true }).fill('Bertioga');
      await page.getByLabel('Finalidade', { exact: true }).fill('Venda');
      const literal = '<img src="x" onerror="alert(1)">';
      await page.getByLabel('Diferenciais confirmados', { exact: true }).fill(literal);
      await page.getByRole('button', { name: 'Montar briefing e prompt', exact: true }).click();
      const output = await page.locator('#output').inputValue();
      assert.match(output, /4 de 12 campos preenchidos/);
      assert.match(output, /NÃO INFORMADO/);
      assert(output.includes(literal));
      assert.equal(await page.locator('img[src="x"]').count(), 0);
      assert(await page.locator('#output').evaluate(element => element === document.activeElement));
      await page.getByRole('button', { name: 'Conferir campos faltantes', exact: true }).click();
      assert.match(await page.locator('#output').inputValue(), /REVISÃO DE COMPLETUDE/);
      // Fill the remaining fields so the area warning cannot be confused with a blank field.
      for (const input of await page.locator('#listing input, #listing textarea').all()) {
        if (!(await input.inputValue())) await input.fill('Dado fictício');
      }
      const area = page.getByLabel('Área e tipo de área', { exact: true });
      const diagnose = page.getByRole('button', { name: 'Conferir campos faltantes', exact: true });
      await area.fill('82 m², tipo não informado');
      await diagnose.click();
      assert.match(await page.locator('#output').inputValue(), /12 de 12 campos preenchidos/);
      assert.match(await page.locator('#output').inputValue(), /Confirmar:\n• Área e tipo de área: confirme o tipo de área com a fonte/);
      assert.doesNotMatch(await page.locator('#output').inputValue(), /Todos os campos estão preenchidos/);
      await page.getByRole('button', { name: 'Montar briefing e prompt', exact: true }).click();
      assert.match(await page.locator('#output').inputValue(), /Área e tipo de área: 82 m², tipo não informado/);
      assert.match(await page.locator('#output').inputValue(), /Pendências: Área e tipo de área: confirme/);
      await area.fill('82 m² de área útil');
      await diagnose.click();
      assert.doesNotMatch(await page.locator('#output').inputValue(), /confirme o tipo de área/);
      assert.match(await page.locator('#output').inputValue(), /Confira a veracidade com a fonte/);
      await page.getByLabel('Contexto confirmado', { exact: true }).fill('Teste fictício de encerramento.');
      await page.locator('#followup select[name="etapa"]').selectOption('encerrar');
      await page.getByRole('button', { name: 'Preparar modelo de e-mail', exact: true }).click();
      assert.match(await page.locator('#output').inputValue(), /NÃO ENVIADO/);
      assert.match(await page.locator('#output').inputValue(), /não enviar novas mensagens/);
      page.once('dialog', dialog => dialog.accept());
      await page.getByRole('button', { name: 'Limpar tudo', exact: true }).click();
      assert.equal(await page.locator('#output').inputValue(), '');
      assert.equal(await page.getByLabel('Cidade', { exact: true }).inputValue(), '');
      assert.equal(await page.getByLabel('Contexto confirmado', { exact: true }).inputValue(), '');
      assert(await page.getByLabel('Tipo do imóvel', { exact: true }).evaluate(element => element === document.activeElement));
      assert.equal(await page.locator('[data-oficina-control]:disabled').count(), 0);
      await assertNoNavigation(page, documents, unexpected);
      console.log('PASS: initialized app — briefing, literal rendering, missing fields, follow-up draft, focus and reset stay local');
    } finally { await context.close(); }
    for (const width of [320, 390, 1280]) await assertCurrentExports(browser, width);
    assertPublishedSourceReturnInstructions();
    for (const width of [320, 390, 1280]) await assertGeneratedSourceReturn(browser, width);
    for (const width of [320, 1280]) await assertResultHandoff(browser, width);
    const legacy = await fixture(browser, { legacyMarkup: true });
    try {
      await legacy.page.getByLabel('Tipo do imóvel', { exact: true }).fill('Apartamento fictício');
      await legacy.page.getByLabel('Cidade', { exact: true }).fill('Bertioga');
      await legacy.page.getByLabel('Finalidade', { exact: true }).fill('Venda fictícia');
      await legacy.page.getByRole('button', { name: 'Montar briefing e prompt', exact: true }).click();
      assert.match(await legacy.page.locator('#status').textContent(), /Resultado pronto/);
      legacy.page.once('dialog', dialog => dialog.accept());
      await legacy.page.getByRole('button', { name: 'Limpar tudo', exact: true }).click();
      assert.equal(await legacy.page.locator('#output').inputValue(), '');
      await assertNoNavigation(legacy.page, legacy.documents, legacy.unexpected);
      console.log('PASS: versioned module bypasses stale URL; legacy markup can generate and reset');
    } finally { await legacy.context.close(); }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
