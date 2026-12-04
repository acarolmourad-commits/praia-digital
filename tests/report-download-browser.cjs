// Read-only local routes and fictitious input; no provider or email requests.
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const deadline = setTimeout(() => { console.error('Report download test timed out'); process.exit(1); }, 120000);
(async () => {
  const browser = await chromium.launch({headless:true});
  try {
    for (const width of [320, 390, 1280]) {
      const context = await browser.newContext({viewport:{width,height:900}});
      await context.route('**/*', route => {
        const url = new URL(route.request().url());
        assert.equal(route.request().method(), 'GET');
        if (url.origin !== 'https://praia.digital') return route.abort();
        const file = path.resolve(root, '.' + url.pathname + (url.pathname.endsWith('/') ? 'index.html' : ''));
        if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) return route.fulfill({status:404,body:'Missing'});
        const types = {'.html':'text/html','.css':'text/css','.js':'application/javascript','.json':'application/json'};
        return route.fulfill({body:fs.readFileSync(file),contentType:types[path.extname(file)] || 'application/octet-stream'});
      });
      const checklist = await context.newPage();
      checklist.setDefaultTimeout(15000);
      const errors = [];
      checklist.on('pageerror', e => errors.push(e.message));
      await checklist.addInitScript(() => {
        if (location.pathname !== '/apps/checklist-vistoria/') return;
        Object.defineProperty(window, 'localStorage', {
          configurable: true,
          get() { throw new DOMException('Disabled in the test', 'SecurityError'); },
        });
      });
      await checklist.goto('https://praia.digital/apps/checklist-vistoria/#pendencias-da-vistoria');
      await checklist.getByText(/Modo sessão: não foi possível ler o armazenamento/).waitFor({state:'visible'});
      const marked = checklist.locator('#groups').getByRole('button', {name:/Problema.*Vagas de garagem conforme anúncio/});
      await marked.press('Enter');
      assert.equal(await marked.getAttribute('aria-pressed'), 'true');
      const stepsLink = checklist.getByRole('link', {name:'Veja como levar suas observações para o relatório do imóvel (abre em nova aba)',exact:true});
      const directReport = checklist.getByRole('link', {name:'abra os campos do Relatório do imóvel (abre em nova aba)',exact:true});
      assert.match(await stepsLink.locator('xpath=..').innerText(), /as marcações não são importadas/);
      for (const [link, relative, anchor] of [[stepsLink, '/apps/guia-de-uso.html#vistoria-para-relatorio', 'vistoria-para-relatorio'], [directReport, '/apps/relatorio-imovel/#evidencias-da-visita', 'evidencias-da-visita']]) {
        assert.equal(await link.getAttribute('href'), relative);
        assert.equal(await link.getAttribute('rel'), 'noopener noreferrer');
        const [nextPage] = await Promise.all([checklist.waitForEvent('popup'), link.press('Enter')]);
        await nextPage.waitForURL('https://praia.digital'+relative);
        await nextPage.locator('#'+anchor+':target').waitFor({state:'visible'});
        if (link === directReport) assert.equal(await nextPage.locator('#pending').inputValue(), '');
        assert.equal(await marked.getAttribute('aria-pressed'), 'true');
        assert.match(await checklist.locator('#visit-problems-list').innerText(), /Vagas de garagem conforme anúncio/);
        await nextPage.close();
      }
      assert.equal(checklist.url(), 'https://praia.digital/apps/checklist-vistoria/#pendencias-da-vistoria');
      const openReport = checklist.getByRole('link', {name:'Pontos a confirmar no Relatório do imóvel (abre em nova aba)',exact:true});
      const [page] = await Promise.all([checklist.waitForEvent('popup'), openReport.press('Enter')]);
      page.setDefaultTimeout(15000);
      page.on('pageerror', e => errors.push(e.message));
      assert.equal(checklist.url(), 'https://praia.digital/apps/checklist-vistoria/#pendencias-da-vistoria');
      await page.waitForURL('**/apps/relatorio-imovel/#pending');
      await page.waitForFunction(() => {
        const field = document.querySelector('#pending:target');
        if (!field || field.disabled) return false;
        const label = field.closest('label').querySelector('span').getBoundingClientRect();
        const bounds = field.getBoundingClientRect();
        const headerBottom = document.querySelector('.pd-site-header')?.getBoundingClientRect().bottom ?? 0;
        return label.top >= Math.max(0, headerBottom) && bounds.bottom <= innerHeight;
      });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      const review = page.getByRole('link', {name:'Compare os anúncios com a ficha de referência (abre em nova aba)',exact:true});
      assert.equal(await review.getAttribute('href'), '/apps/revisor-anuncios/#input-heading');
      const [reviewPage] = await Promise.all([page.waitForEvent('popup'), review.press('Enter')]);
      await reviewPage.waitForURL('**/apps/revisor-anuncios/#input-heading');
      const reviewHeading = reviewPage.locator('#input-heading:target');
      assert.equal(await reviewHeading.innerText(), 'Ficha e versões do anúncio');
      await reviewPage.waitForFunction(() => {
        const heading = document.querySelector('#input-heading:target');
        if (!heading) return false;
        const bounds = heading.getBoundingClientRect();
        return bounds.top >= 0 && bounds.bottom <= innerHeight;
      });
      await reviewPage.close();
      assert.equal(new URL(page.url()).hash, '#pending');
      await page.getByRole('link', {name:'Conferir a pauta de retorno'}).press('Enter');
      await page.waitForURL('**/#pauta-de-retorno');
      const copy = page.getByRole('button', {name:'Copiar pauta completa'});
      await copy.waitFor({state:'visible'});
      assert.ok(await copy.isDisabled());
      await page.getByRole('link', {name:'Voltar aos campos de fontes e pendências'}).press('Enter');
      await page.waitForURL('**/#evidencias-da-visita');
      await page.locator('#pending').fill('A vaga atende à unidade em visita?');
      await page.locator('#contact').fill('Contato de teste');
      const pdf = await page.pdf({preferCSSPageSize:true});
      assert.equal((pdf.toString('latin1').match(/\/Type \/Page\b/g) || []).length,1);
      await context.grantPermissions(['clipboard-read','clipboard-write']);
      await copy.focus();
      await copy.press('Enter');
      await page.waitForFunction(()=>document.getElementById('agenda-copy-status').textContent === 'Pauta copiada.');
      assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),'Pauta de retorno\n\nPontos a confirmar\nA vaga atende à unidade em visita?');
      await page.locator('#sources').fill('Fonte de teste');
      await page.locator('#nextSteps').fill('Etapa interna de teste');
      const scope = page.getByRole('checkbox', {name:'Mostrar apenas os pontos a confirmar'});
      await scope.press('Space');
      assert.ok(await scope.isChecked());
      const agendaHelp=page.locator('#agenda-help');
      assert.match(await agendaHelp.innerText(),/preencha “Pontos a confirmar”\. Fontes e próximos passos não entram/);
      const pendingCopy = page.getByRole('button', {name:'Copiar pendências'});
      await pendingCopy.click();
      await page.waitForFunction(() => document.getElementById('agenda-copy-status').textContent === 'Pendências copiadas.');
      assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'A vaga atende à unidade em visita?');
      assert.equal(await page.locator('#agenda-text').inputValue(), 'A vaga atende à unidade em visita?');
      await page.locator('#pending').fill(' ');
      assert.ok(await pendingCopy.isDisabled());
      const agendaText=page.locator('#agenda-text');
      assert.equal(await agendaText.inputValue(),'');
      assert.match(await agendaText.getAttribute('placeholder'),/Registre uma pergunta em “Pontos a confirmar”/);
      assert.equal(await agendaText.getAttribute('aria-describedby'),'agenda-help');
      assert.equal(await scope.getAttribute('aria-describedby'),'agenda-help');
      await scope.focus();
      await page.keyboard.press('Tab');
      assert.equal(await agendaText.evaluate(el=>el===document.activeElement),true);
      await scope.press('Space');
      assert.ok(!await scope.isChecked());
      assert.match(await agendaHelp.innerText(),/Preencha as fontes, as dúvidas ou os próximos passos/);
      assert.match(await agendaText.getAttribute('placeholder'),/A pauta aparece quando você registra uma fonte/);
      assert.match(await page.locator('#agenda-text').inputValue(), /Fonte de teste/);
      assert.match(await page.locator('#agenda-text').inputValue(), /Etapa interna de teste/);
      await page.locator('#sources').fill('');
      await page.locator('#nextSteps').fill('');
      await page.locator('#pending').fill('A vaga atende à unidade em visita?');
      await page.evaluate(() => Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
        writeText: () => new Promise((_resolve, reject) => { window.denyAgendaClipboard = () => reject(new Error('denied')); })
      }}));
      await copy.press('Enter');
      await page.keyboard.press('Tab');
      const continued = page.locator('#report a[href="https://praia.digital/ferramentas/"]');
      assert.equal(await continued.evaluate(el=>el===document.activeElement),true);
      await page.evaluate(() => window.denyAgendaClipboard());
      await page.waitForFunction(() => document.getElementById('agenda-copy-status').textContent === 'Não foi possível copiar. Selecione o texto da pauta para copiá-lo manualmente.');
      assert.equal(await continued.evaluate(el=>el===document.activeElement),true,'an async rejection must not pull focus back to the agenda');
      await page.evaluate(() => Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
        writeText: () => new Promise(resolve => { window.finishAgendaClipboard = resolve; })
      }}));
      await copy.press('Enter');
      await scope.check();
      await scope.uncheck();
      await page.evaluate(async () => { window.finishAgendaClipboard(); await Promise.resolve(); });
      assert.equal(await page.locator('#agenda-copy-status').textContent(),'','an earlier copy does not report success for a later agenda mode');
      await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:undefined,configurable:true}));
      await copy.click();
      assert.equal(await page.locator('#agenda-text').evaluate(el=>el===document.activeElement && el.selectionEnd-el.selectionStart===el.value.length),true);
      await page.locator('#pending').fill('');
      assert.ok(await copy.isDisabled());
      assert.equal(await page.locator('#agenda-copy-status').textContent(),'');
      page.once('dialog',dialog=>dialog.accept());
      await page.locator('#load-example').click();
      await page.locator('#pending').fill('Confirmar área privativa\nResponsável: equipe fictícia');
      const downloadText = async () => {
        const waiting = page.waitForEvent('download');
        await page.locator('#download-report').click();
        const file = await waiting;
        assert.equal(await file.failure(), null);
        return {name:file.suggestedFilename(),text:fs.readFileSync(await file.path(),'utf8')};
      };
      const example = await downloadText();
      assert.equal(example.name, 'relatorio-imovel-exemplo-ficticio.txt');
      assert.match(example.text,/EXEMPLO FICTÍCIO/);
      assert.match(example.text,/Confirmar área privativa\nResponsável: equipe fictícia/);
      assert.match(example.text,/America\/Sao_Paulo/);
      assert.match(example.text,/Fontes e datas de confirmação/);
      page.once('dialog', dialog => dialog.accept());
      await page.locator('#clear-report').click();
      const blank = await downloadText();
      assert.equal(blank.name,'relatorio-imovel.txt');
      assert.equal((blank.text.match(/\nA confirmar/g)||[]).length,17);
      assert.doesNotMatch(blank.text,/EXEMPLO FICTÍCIO|equipe fictícia/);
      assert.deepEqual(errors,[]);
      const disabledPage = await context.newPage();
      await disabledPage.goto('https://praia.digital/apps/relatorio-imovel/#perguntas-para-encaminhar');
      assert.ok(await disabledPage.locator('#only-pending').isChecked());
      assert.ok(await disabledPage.locator('#pauta-de-retorno').evaluate(el => el.open));
      await disabledPage.locator('#load-example').click();
      assert.match(await disabledPage.locator('#agenda-text').inputValue(), /^Exemplo fictício/);
      await disabledPage.goto('https://praia.digital/');
      const appTopic = disabledPage.locator('.topic-card[href="/temas/aplicativos.html"]');
      assert.equal(await appTopic.count(),1);
      await appTopic.press('Enter');
      await disabledPage.waitForURL('**/temas/aplicativos.html');
      const reportLink = disabledPage.getByRole('link', {name:'baixe o Relatório do imóvel em texto',exact:true});
      assert.equal(await reportLink.count(),1);
      assert.match(await reportLink.textContent(),/em texto/);
      assert.equal(await reportLink.getAttribute('href'),'/apps/relatorio-imovel/#guardar-relatorio');
      await reportLink.press('Enter');
      await disabledPage.waitForURL('**/apps/relatorio-imovel/#guardar-relatorio');
      await disabledPage.waitForFunction(() => document.getElementById('download-report')?.disabled === false);
      assert.ok(await disabledPage.locator('#download-report').isEnabled());
      await context.close();
      console.log(`TXT content, reset and homepage-to-topic link passed at ${width}px`);
    }
  } finally { await browser.close(); clearTimeout(deadline); }
})().catch(error => { clearTimeout(deadline); console.error(error); process.exit(1); });
