const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const {screenshot} = require('./screenshot.cjs');
const root = path.resolve(__dirname, '..');
const output = path.join(process.env.RUNNER_TEMP || '/tmp', 'app-guide-qa');
(async () => {
  fs.mkdirSync(output, {recursive: true});
  const browser = await chromium.launch({headless: true});
  try {
    for (const width of [320, 390, 1280]) {
      const context = await browser.newContext({viewport: {width, height: 900}});
      await context.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.hostname !== 'praia.digital' || route.request().method() !== 'GET') return route.abort();
        let file = path.resolve(root, '.' + url.pathname);
        if (file !== root && !file.startsWith(root + path.sep)) return route.abort();
        if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
        if (!fs.existsSync(file)) return route.abort();
        const ext = path.extname(file);
        return route.fulfill({body: fs.readFileSync(file), contentType: {'.css':'text/css','.js':'application/javascript','.png':'image/png','.jpg':'image/jpeg'}[ext] || 'text/html'});
      });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      const hostHome = 'https://praia.digital/temas/airbnb-e-temporada.html';
      await page.goto(hostHome);
      await page.locator('#central-airbnb-booking').getByRole('link', {name:'Prepare as instruções de chegada com três aplicativos', exact:true}).press('Enter');
      await page.waitForURL('https://praia.digital/apps/guia-de-uso.html#ficha-de-chegada');
      const arrival = page.locator('#ficha-de-chegada');
      await page.waitForFunction(() => {
        const title = document.getElementById('ficha-de-chegada-titulo').getBoundingClientRect();
        const header = document.querySelector('.pd-site-header').getBoundingClientRect();
        return title.top >= header.bottom && title.bottom < innerHeight;
      });
      await arrival.getByRole('link', {name:'confira os avisos de segurança para hóspedes', exact:true}).press('Enter');
      await page.waitForURL('https://praia.digital/anfitrioes/checklists-anfitrioes.html#safety-title');
      const safety = page.locator('section[aria-labelledby="safety-title"]');
      assert(await safety.getByRole('heading', {name:'3. Segurança e funcionamento', exact:true}).isVisible());
      assert(await safety.locator('a[href="/blog/alertas-defesa-civil-cep-imovel-temporada-litoral.html#check-in"]').isVisible());
      assert(await safety.locator('a[href="/blog/balneabilidade-litoral-paulista-como-consultar-cetesb.html#hospedes"]').isVisible());
      await page.goBack();
      await page.waitForURL('https://praia.digital/apps/guia-de-uso.html#ficha-de-chegada');
      console.log(`${width}px: home → ficha de chegada → checklist de segurança → voltar`);
      const wifiPath = '/anfitrioes/checklists-anfitrioes.html#pre-arrival-title';
      const wifi = arrival.getByRole('link', {name:'checklist Antes da chegada', exact:true});
      assert.equal(await wifi.count(), 1);
      assert.equal(await wifi.getAttribute('href'), wifiPath);
      const wifiExample = await wifi.locator('xpath=..').innerText();
      assert.match(wifiExample, /Exemplo fictício:.*Wi-Fi ainda não foi confirmado.*Os dados móveis estavam ligados/);
      assert.match(wifiExample, /não marque o teste de internet como concluído.*Religue os dados móveis.*não garante sinal em todos os cômodos.*anote manualmente.*sem registrar senhas/);
      await wifi.focus();
      assert(await wifi.evaluate(el => {
        const bounds = el.getBoundingClientRect();
        return el === document.activeElement && bounds.left >= -1 && bounds.right <= innerWidth + 1;
      }), 'the Wi-Fi checklist link fits and accepts keyboard focus');
      await Promise.all([page.waitForURL('https://praia.digital'+wifiPath), page.keyboard.press('Enter')]);
      const internet = page.locator('section[aria-labelledby="pre-arrival-title"]').getByRole('checkbox', {
        name:'Testar iluminação, tomadas essenciais, chuveiro, água quente e internet.', exact:true,
      });
      await internet.waitFor({state:'visible'});
      assert.equal(await internet.isChecked(), false);
      await page.goBack();
      await page.waitForURL('https://praia.digital/apps/guia-de-uso.html#ficha-de-chegada');
      await wifi.waitFor({state:'visible'});
      console.log(`${width}px: roteiro de chegada → teste fictício de Wi-Fi → item real do checklist`);
      const rentalGuideURL = 'https://praia.digital/servicos/guia-aluguel-temporada.html';
      const arrivalChecklistPath = '/anfitrioes/checklists-anfitrioes.html#pre-arrival-title';
      await page.goto(rentalGuideURL);
      assert.equal(await page.title(), 'Aluguel para temporada no litoral — Guia prático — Praia Digital');
      const announcePath = '/apps/guia-de-uso.html#anunciar';
      const review = page.locator('section.servicos-section').filter({
        has:page.getByRole('heading',{name:'Antes de divulgar, revise o anúncio',exact:true}),
      });
      const announceLink = review.getByRole('link',{name:'Abra o roteiro para preparar e revisar o anúncio',exact:true});
      assert.equal(await page.locator(`a[href="${announcePath}"]`).count(), 1);
      assert.equal(await announceLink.getAttribute('href'), announcePath);
      assert.equal(await page.getByRole('heading',{name:'O que dizem nossos clientes',exact:true}).count(), 0);
      assert.doesNotMatch(await page.locator('body').innerText(), /Cliente Praia Digital|checklist de compartilhamento/i);
      const disclosure = page.getByRole('heading',{name:'4) Divulgue com foco',exact:true});
      const question = page.getByRole('heading',{name:'Como divulgar para ter alta ocupação?',exact:true});
      const publishedAnswer = await question.locator('xpath=..').locator('p').innerText();
      assert.equal(publishedAnswer, 'Use fotos autorizadas, confirme as informações do imóvel e revise o anúncio antes de divulgar.');
      assert.equal(await disclosure.locator('xpath=..').locator('p').innerText(), publishedAnswer);
      const structured = await page.locator('script[type="application/ld+json"]').evaluateAll(scripts =>
        scripts.map(node => JSON.parse(node.textContent)).find(obj => obj['@type'] === 'FAQPage'));
      const faqMatches = structured.mainEntity.filter(item => item.name === 'Como divulgar para ter alta ocupação?');
      assert.equal(faqMatches.length, 1);
      assert.equal(faqMatches[0].acceptedAnswer.text, publishedAnswer);
      assert(await page.locator('a[href="mailto:comercial@praia.digital"]').count());
      await announceLink.focus();
      assert(await announceLink.evaluate(el => {
        const rect = el.getBoundingClientRect();
        return document.activeElement === el && rect.left >= -1 && rect.right <= innerWidth + 1;
      }), 'the new practical guide link accepts keyboard focus and fits the viewport');
      await Promise.all([page.waitForURL('https://praia.digital'+announcePath), page.keyboard.press('Enter')]);
      await page.locator('#anunciar:target').getByRole('heading',{name:'Uma ficha, versões consistentes',exact:true}).waitFor({state:'visible'});
      await page.waitForFunction(() => {
        const heading = document.getElementById('anunciar-titulo'), header = document.querySelector('.pd-site-header');
        if (!heading || !header) return false;
        const rect = heading.getBoundingClientRect();
        return rect.top >= header.getBoundingClientRect().bottom - 1 && rect.bottom <= innerHeight;
      });
      await page.goBack();
      await page.waitForURL(rentalGuideURL);
      console.log(`${width}px: guia de temporada → revisão de anúncio, FAQ igual ao JSON-LD e nenhuma fala atribuída`);
      const relatedService = page.locator('section.servicos-section').filter({has:page.getByRole('heading',{name:'Veja também',exact:true})});
      assert.equal(await relatedService.locator('a.servico-card').count(), 4);
      assert.equal(await relatedService.locator('a[href="/outreach/checklist-compartilhamento.html"]').count(), 0);
      const arrivalCard = relatedService.getByRole('link',{name:'Checklist do anfitrião antes da chegada',exact:true});
      assert.equal(await arrivalCard.getAttribute('href'), arrivalChecklistPath);
      await relatedService.getByRole('link',{name:/Encontrar imóvel/}).focus();
      await page.keyboard.press('Tab');
      assert(await arrivalCard.evaluate(el => {
        const bounds = el.getBoundingClientRect();
        return document.activeElement === el && bounds.left >= -1 && bounds.right <= innerWidth + 1;
      }), 'the corrected fourth card is reachable by Tab and fits the viewport');
      await Promise.all([page.waitForURL('https://praia.digital'+arrivalChecklistPath),page.keyboard.press('Enter')]);
      const arrivalTitle = page.getByRole('heading',{name:'1. Antes da chegada',exact:true}).and(page.locator('#pre-arrival-title:target'));
      await arrivalTitle.waitFor({state:'visible'});
      await page.waitForFunction(() => {
        const title = document.querySelector('#pre-arrival-title:target'), header = document.querySelector('.pd-site-header');
        if (!title || !header) return false;
        const rect = title.getBoundingClientRect();
        return document.activeElement === title && rect.top >= header.getBoundingClientRect().bottom - 1 && rect.bottom <= innerHeight;
      });
      console.log(`${width}px: guia de temporada → checklist Antes da chegada por teclado`);
      {
        const practiceURL = 'https://praia.digital/anfitrioes/checklists-anfitrioes.html#boas-praticas';
        const practice = page.getByRole('link',{name:'Ver boas práticas',exact:true});
        await Promise.all([page.waitForURL(practiceURL), practice.press('Enter')]);
        const tip = page.locator('#boas-praticas:target .tip').filter({
          has:page.getByRole('heading',{name:'Tenha um plano de manutenção',exact:true}),
        });
        const evidencePath = '/apps/relatorio-imovel/#evidencias-da-visita';
        const evidence = tip.getByRole('link',{name:'campos de evidências do Relatório do imóvel (abre em nova aba)',exact:true});
        const waterTip = page.locator('article[aria-labelledby="sem-agua-antes-do-check-in"]');
        const evidenceLink = `a[href="${evidencePath}"]`;
        const waterEvidence = waterTip.getByRole('link',{name:'campos de evidências para o relato de falta de água (abre o Relatório do imóvel em nova aba)',exact:true});
        assert.equal(await tip.locator(evidenceLink).count(),1, 'o exemplo de manutenção mantém seu link');
        assert.equal(await waterTip.locator(evidenceLink).count(),1, 'o exemplo sobre água tem um link próprio');
        assert.equal(await waterEvidence.getAttribute('href'),evidencePath);
        assert.equal(await waterEvidence.getAttribute('target'),'_blank');
        assert.equal(await waterEvidence.getAttribute('rel'),'noopener noreferrer');
        assert.equal(await page.locator(evidenceLink).count(),2, 'apenas os dois exemplos apontam aos campos de evidências');
        assert.equal(await evidence.getAttribute('href'),evidencePath);
        assert.equal(await evidence.getAttribute('target'),'_blank');
        assert.equal(await evidence.getAttribute('rel'),'noopener noreferrer');
        assert.match(await tip.innerText(), /Exemplo fictício:.*No quarto A o chuveiro foi testado; no B ainda não.*anote manualmente.*Fontes e datas de confirmação.*Pontos a confirmar.*Nenhum dado do checklist é transferido/s);
        const marks = page.locator('.task-list input:checked');
        const before = await marks.count();
        await evidence.focus();
        assert(await evidence.evaluate(el => {
          const box = el.getBoundingClientRect();
          return document.activeElement === el && box.left >= -1 && box.right <= innerWidth + 1;
        }));
        const [report] = await Promise.all([page.waitForEvent('popup'), page.keyboard.press('Enter')]);
        try {
          await report.waitForURL('https://praia.digital'+evidencePath, {waitUntil:'domcontentloaded'});
          const fields = report.locator('#evidencias-da-visita:target');
          assert.equal(await fields.locator('legend').innerText(),'Evidências e encaminhamento');
          assert.equal(await fields.getByRole('textbox',{name:'Fontes e datas de confirmação',exact:true}).inputValue(),'');
          assert.equal(await fields.getByRole('textbox',{name:'Pontos a confirmar',exact:true}).inputValue(),'');
          assert.deepEqual(await report.evaluate(() => [window.opener,document.referrer,location.search]),[null,'','']);
          assert.equal(page.url(),practiceURL);
        } finally { await report.close(); }
        assert(await evidence.evaluate(el => document.activeElement === el));
        assert.equal(await marks.count(), before);
        console.log(`${width}px: Checklist de anfitrião → boas práticas → quarto conferido e pendência manual no Relatório`);
      }
      const occupancyURL = 'https://praia.digital/anfitrioes/central-priceplabs.html#ocupacao-do-periodo';
      await page.goto(occupancyURL);
      const occupancy = page.locator('#ocupacao-do-periodo:target');
      const fields = ['periodo-total', 'periodo-bloqueadas', 'periodo-reservadas'];
      const entries = ['30', '6', '12'];
      for (const [i, field] of fields.entries()) await occupancy.locator('#' + field).fill(entries[i]);
      await occupancy.getByRole('button', {name:'Calcular ocupação do período', exact:true}).click();
      const occupancyResult = await occupancy.locator('#periodo-resultado').innerText();
      assert.match(occupancyResult, /Ocupação do período: 50\s*%/);
      const annualROI = occupancy.getByRole('link', {name:'abra o campo de ocupação no Simulador de ROI (abre em nova aba)', exact:true});
      const annualPath = '/apps/simulador-roi-temporada/#ocup';
      assert.equal(await annualROI.getAttribute('href'), annualPath);
      assert.equal(await annualROI.getAttribute('target'), '_blank');
      assert.equal(await annualROI.getAttribute('rel'), 'noopener noreferrer');
      const [roi] = await Promise.all([page.waitForEvent('popup'), annualROI.press('Enter')]);
      try {
        await roi.waitForURL('https://praia.digital' + annualPath, {waitUntil:'domcontentloaded'});
        const annualOccupancy = roi.locator('#ocup:target');
        assert.equal(await annualOccupancy.inputValue(), '55', 'keep the simulator example, not the source calculation');
        assert.deepEqual(await roi.evaluate(() => [window.opener, document.referrer, location.search]), [null, '', '']);
      } finally { await roi.close(); }
      assert.equal(page.url(), occupancyURL);
      for (const [i, field] of fields.entries()) assert.equal(await occupancy.locator('#' + field).inputValue(), entries[i]);
      assert.equal(await occupancy.locator('#periodo-resultado').innerText(), occupancyResult);
      const arrivalMessageURL = 'https://praia.digital/anfitrioes/central-stays.html#msg-checkin';
      await page.goto(arrivalMessageURL);
      const arrivalMessage = page.locator('#msg-checkin');
      const originalMessage = await arrivalMessage.innerText();
      const accessShortcut = page.getByRole('link', {name:'confira o acesso no checklist Antes da chegada', exact:true});
      assert.equal(await arrivalMessage.locator('a').count(),0,'checklist link must stay outside copied text');
      assert.equal(await accessShortcut.getAttribute('href'),'/anfitrioes/checklists-anfitrioes.html#pre-arrival-title');
      await accessShortcut.press('Enter');
      await page.waitForURL('https://praia.digital/anfitrioes/checklists-anfitrioes.html#pre-arrival-title');
      await page.waitForFunction(() => {
        const heading = document.getElementById('pre-arrival-title');
        const box = heading.getBoundingClientRect();
        const header = document.querySelector('.pd-site-header').getBoundingClientRect();
        return document.activeElement === heading && box.top >= header.bottom && box.bottom < innerHeight;
      });
      const preparation = page.locator('section[aria-labelledby="pre-arrival-title"]');
      assert.equal(await preparation.getByRole('checkbox').count(),8);
      await page.keyboard.press('Tab');
      assert.equal(await preparation.getByRole('checkbox').first().evaluate(el=>document.activeElement===el),true);
      await page.goBack();
      await page.waitForURL(arrivalMessageURL);
      assert.equal(await arrivalMessage.innerText(),originalMessage);
      const separateServicesURL = 'https://praia.digital/apps/guia-de-uso.html#reservas-separadas';
      await page.goto(separateServicesURL);
      const separateServices = page.locator('#reservas-separadas:target');
      assert.equal(await separateServices.locator('a[href="/cases/rede-aplicativos-praia-digital.html#hospedagem-e-traslado"]').count(),1);
      const transferDemo = separateServices.getByRole('link', {name:'veja respostas fictícias sobre traslado em três idiomas',exact:true});
      const transferPath = '/ia/ia-atendimento.html#triagem-traslado';
      assert.equal(await transferDemo.getAttribute('href'),transferPath);
      await Promise.all([page.waitForURL('https://praia.digital'+transferPath),transferDemo.press('Enter')]);
      const transfer = page.locator('#triagem-traslado:target');
      await transfer.getByRole('heading',{name:'Como responder a uma pergunta sobre traslado',exact:true}).waitFor({state:'visible'});
      assert.match(await transfer.innerText(), /revisão humana, sem consulta a sistemas nem envio de mensagens/);
      assert.deepEqual(await transfer.locator('li[lang]').evaluateAll(nodes => nodes.map(node => node.lang)), ['pt-BR','en','es']);
      await page.goBack();
      await page.waitForURL(separateServicesURL);
      await transferDemo.waitFor({state:'visible'});
      const saveGuideURL = 'https://praia.digital/apps/guia-de-uso.html#qual-arquivo-guardar';
      await page.goto(saveGuideURL);
      const reportExample = page.locator('#qual-arquivo-guardar').getByRole('link', {name:'Veja um exemplo fictício de conferência na prévia e na impressão', exact:true});
      await reportExample.press('Enter');
      await page.waitForURL('https://praia.digital/cases.html#caso-contraste-relatorio');
      const contrastCase = page.locator('#caso-contraste-relatorio:target');
      assert(await contrastCase.getByRole('heading', {name:/A confirmar.*Relatório do Imóvel/}).isVisible());
      await contrastCase.getByRole('link', {name:'campos de evidências do Relatório do imóvel', exact:true}).press('Enter');
      await page.waitForURL('https://praia.digital/apps/relatorio-imovel/#evidencias-da-visita');
      assert(await page.locator('#evidencias-da-visita:target').getByLabel('Pontos a confirmar', {exact:true}).isVisible());
      await page.goto('https://praia.digital/cases/rede-aplicativos-praia-digital.html#relatorio-voltar-da-previa');
      const previewCase = page.locator('section[aria-labelledby="relatorio-voltar-da-previa"]');
      assert(await previewCase.getByRole('heading', {name:'Volte da prévia e continue de onde parou',exact:true}).isVisible());
      assert.match(await previewCase.innerText(), /fechar ou recarregar.*não é salvo automaticamente/s);
      const draft = await previewCase.locator('q').innerText();
      assert.equal(draft, 'Confirmar se o interfone da entrada funciona.');
      const copyLink = previewCase.getByRole('link', {name:'guarde uma cópia em texto ou PDF',exact:true});
      assert.equal(await copyLink.getAttribute('href'), '/apps/relatorio-imovel/#guardar-relatorio');
      const previewExerciseLink = previewCase.getByRole('link', {name:'abra os campos de evidências do Relatório do Imóvel',exact:true});
      await previewExerciseLink.press('Enter');
      await page.waitForURL('https://praia.digital/apps/relatorio-imovel/#evidencias-da-visita');
      const pending = page.getByLabel('Pontos a confirmar', {exact:true});
      await pending.fill(draft);
      await page.getByRole('link', {name:'Ir para a prévia do relatório',exact:true}).press('Enter');
      await page.waitForURL('https://praia.digital/apps/relatorio-imovel/#report');
      const preview = page.locator('article#report:target');
      assert(await preview.evaluate(el => el === document.activeElement));
      assert.equal(await preview.locator('[data-field="pending"]').innerText(), draft);
      const returnLink = page.getByRole('link', {name:'Voltar ao preenchimento',exact:true});
      assert.equal(await returnLink.getAttribute('href'), '#editor-title');
      assert.equal(await preview.locator('a[href="#editor-title"]').count(), 0, 'navigation stays outside the document');
      await page.emulateMedia({media:'print'});
      assert(await returnLink.isHidden());
      await page.emulateMedia({media:'screen'});
      await returnLink.press('Enter');
      await page.waitForURL('https://praia.digital/apps/relatorio-imovel/#editor-title');
      const editor = page.getByRole('heading', {name:'Preencha o relatório',exact:true});
      assert(await editor.evaluate(el => el === document.activeElement && getComputedStyle(el).outlineStyle !== 'none'));
      assert.equal(await pending.inputValue(), draft, 'the same-document return preserves the draft');
      const checklistGuideURL = 'https://praia.digital/apps/guia-de-uso.html#salvar-conferencias';
      const checklistCaseURL = 'https://praia.digital/cases/rede-aplicativos-praia-digital.html#checklist-copia-anterior';
      await page.goto(checklistGuideURL);
      await page.locator('#salvar-conferencias:target').getByRole('link', {name:'Veja quando baixar uma nova cópia', exact:true}).press('Enter');
      await page.waitForURL(checklistCaseURL);
      const checklistCase = page.locator('section[aria-labelledby="checklist-copia-anterior"]');
      assert(await checklistCase.getByRole('heading', {name:'O checklist baixado não muda junto com a tela', exact:true}).isVisible());
      assert.equal(await checklistCase.locator('#checklist-copia-anterior:target').count(),1);
      await checklistCase.getByRole('link', {name:'controles para guardar o checklist', exact:true}).press('Enter');
      await page.waitForURL(checklistGuideURL);
      assert(await page.locator('#salvar-conferencias:target').getByLabel('Roteiros para salvar', {exact:true}).isVisible());
      await page.goto('https://praia.digital/apps/guia-de-uso.html#estudo-corretagem');
      await page.locator('#estudo-corretagem').getByRole('link', {name:'questões de SAC e Price no simulado de TTI', exact:true}).press('Enter');
      assert.equal(new URL(page.url()).pathname, '/blog/simulado-tti-questoes-gabarito-comentado.html');
      assert.equal(new URL(page.url()).hash, '#questao-7');
      assert(await page.getByRole('heading', {name:'7. SAC', exact:true}).isVisible());
      assert(await page.getByRole('heading', {name:'8. Price', exact:true}).isVisible());
      const practice = page.locator('#praticar-sac-price');
      assert.match(await practice.innerText(), /11\.200,00.*10\.661,85/s);
      await practice.getByRole('link', {name:'Simulador de financiamento: SAC × Price', exact:true}).press('Enter');
      assert.equal(new URL(page.url()).pathname, '/apps/calculadora-financiamento/');
      for (const [id, value] of Object.entries({valor:'120000', entrada:'0', taxa:'12', meses:'12', seguros:'0'})) {
        await page.locator('#' + id).fill(value);
      }
      await page.locator('#tipo').selectOption('nominal');
      await page.getByRole('button', {name:'Comparar SAC e Price', exact:true}).press('Enter');
      assert.match(await page.locator('#summary').innerText(), /Taxa mensal: 1%/);
      const firstInstallment = page.getByRole('row', {name:/Primeira parcela com encargos/}).getByRole('cell');
      assert.match(await firstInstallment.nth(1).innerText(), /11\.200,00/);
      assert.match(await firstInstallment.nth(2).innerText(), /10\.661,85/);
      console.log(`${width}px: guia de estudo → questões TTI → cálculo SAC e Price`);
      await page.goto('https://praia.digital/temas/airbnb-e-temporada.html');
      await page.locator('#central-airbnb-booking').getByRole('link', {name:'Guias do anfitrião', exact:true}).press('Enter');
      assert.equal(new URL(page.url()).pathname, '/anfitrioes/index.html');
      const hostSimulators = page.getByRole('article', {name:'Simuladores de temporada', exact:true});
      assert.equal(await hostSimulators.getByRole('link').count(), 2);
      for (const link of await hostSimulators.getByRole('link').all()) {
        const box = await link.boundingBox();
        assert(box && box.x >= 0 && box.x + box.width <= width, 'Link do simulador deve caber na largura da tela');
      }
      await hostSimulators.getByRole('link', {name:'Estimar receita, despesas e retorno anual', exact:true}).press('Enter');
      assert.equal(new URL(page.url()).pathname, '/apps/simulador-roi-temporada/');
      assert(await page.getByRole('heading', {name:'Simulador de ROI de aluguel por temporada', exact:true}).isVisible());
      await page.waitForLoadState('domcontentloaded');
      const roiButton = page.getByRole('button', {name:'Calcular rentabilidade', exact:true});
      const roiValue = page.locator('#valor');
      const roiDefault = await roiValue.inputValue();
      const roiBalance = page.getByText('Saldo líquido anual simulado', {exact:true});
      await roiValue.fill('0.001');
      await roiButton.press('Enter');
      await page.locator('#valor[aria-invalid="true"]').waitFor({state:'visible'});
      assert.equal(await roiValue.evaluate(node => node === document.activeElement), true);
      assert(await roiBalance.isHidden());
      await roiValue.fill('0.01');
      await roiButton.press('Enter');
      await roiBalance.waitFor({state:'visible'});
      await roiValue.fill(roiDefault);
      await roiButton.press('Enter');
      await roiBalance.waitFor({state:'visible'});
      assert.match(await page.locator('#rLiq').textContent(), /R\$/);
      await page.goBack();
      assert.equal(new URL(page.url()).pathname, '/anfitrioes/index.html');
      await hostSimulators.getByRole('link', {name:'Comparar autogestão e gestão completa no mês', exact:true}).press('Enter');
      assert.equal(new URL(page.url()).pathname, '/assets/simulador-roi-proprietario.html');
      assert(await page.getByRole('heading', {name:'Cenário A · Autogestão', exact:true}).isVisible());
      assert(await page.getByRole('heading', {name:'Cenário B · Gestão completa', exact:true}).isVisible());
      await page.getByRole('button', {name:'Calcular e comparar', exact:true}).press('Enter');
      assert(await page.getByRole('heading', {name:'Resultado estimado por mês', exact:true}).isVisible());
      assert.match(await page.locator('#net-a').textContent(), /R\$/);
      assert.match(await page.locator('#net-b').textContent(), /R\$/);
      console.log(`${width}px: home → Área do Anfitrião → simulação anual e comparação mensal`);
      await page.goto('https://praia.digital/temas/aplicativos.html');
      const example = page.getByRole('link', {name:'Veja um exemplo de pergunta para levar à vistoria', exact:true});
      assert.equal(await example.getAttribute('href'), '/apps/guia-de-uso.html#pedido-de-visita');
      await example.press('Enter');
      assert.equal(new URL(page.url()).pathname, '/apps/guia-de-uso.html');
      assert.equal(new URL(page.url()).hash, '#pedido-de-visita');
      const visit = page.locator('#pedido-de-visita');
      assert(await visit.getByRole('heading', {name:'Como pedir a confirmação de um detalhe antes da visita'}).isVisible());
      await page.waitForFunction(() => {
        const heading = document.getElementById('pedido-visita-titulo');
        const header = document.querySelector('.pd-site-header');
        return Boolean(heading && header && heading.getBoundingClientRect().top >= header.getBoundingClientRect().bottom
          && heading.getBoundingClientRect().top < innerHeight);
      });
      assert.equal(await visit.getByRole('link', {name:'Assistente para Compradores'}).getAttribute('href'), '/ferramentas/assistente-virtual.html#buyer-visit');
      await visit.getByRole('link', {name:'Checklist de Vistoria'}).press('Enter');
      await page.waitForURL('https://praia.digital/apps/checklist-vistoria/#perguntas-da-visita');
      await page.locator('#perguntas-da-visita:target').getByRole('heading', {
        name:'Perguntas frequentes',exact:true,
      }).waitFor({state:'visible'});
      console.log(`${width}px: home → exemplo pré-visita → perguntas no checklist`);
      await page.goto('https://praia.digital/temas/aplicativos.html');
      const buyGuide=page.locator('article[aria-labelledby="roteiro-orcamento"]').getByRole('link',{name:'abra o roteiro de compra'});
      await buyGuide.press('Enter');
      assert.equal(new URL(page.url()).pathname, '/apps/guia-de-uso.html');
      assert.equal(new URL(page.url()).hash, '#comprar');
      assert.equal(await page.locator('#comprar input[type=checkbox]').count(), 3);
      await page.waitForFunction(() => {
        const target = document.getElementById('comprar');
        const header = document.querySelector('.pd-site-header');
        return Boolean(target && header && target.getBoundingClientRect().top >= header.getBoundingClientRect().bottom
          && target.getBoundingClientRect().top < innerHeight);
      });
      await page.goto('https://praia.digital/temas/aplicativos.html#rede-apps');
      await page.getByRole('link', {name: 'Separe as comodidades de cada categoria das áreas comuns'}).press('Enter');
      assert.equal(new URL(page.url()).hash, '#comodidades-por-categoria');
      await page.waitForFunction(() => {
        const target = document.getElementById('comodidades-por-categoria');
        const header = document.querySelector('.pd-site-header');
        return Boolean(target && header && target.getBoundingClientRect().top >= header.getBoundingClientRect().bottom
          && target.getBoundingClientRect().top < innerHeight);
      });
      await page.goto('https://praia.digital/temas/aplicativos.html#rede-apps');
      await page.getByRole('link', {name:/Veja como guardar a comparação e encaminhar/}).press('Enter');
      assert.equal(new URL(page.url()).hash, '#passar-revisao');
      const handoff = page.locator('#passar-revisao');
      assert.match(await handoff.innerText(), /O link ou o PDF não restaura o formulário/);
      await handoff.getByRole('link', {name:'Relatório do imóvel',exact:true}).press('Enter');
      assert.equal(new URL(page.url()).hash, '#evidencias-da-visita');
      assert.equal(await page.locator('#evidencias-da-visita').getByRole('textbox', {name:'Pontos a confirmar'}).count(), 1);
      assert.equal(await page.locator('#pending').inputValue(), '');
      await page.goBack();
      assert.equal(new URL(page.url()).hash, '#passar-revisao');
      await handoff.getByRole('link', {name:'Revisor de anúncios',exact:true}).press('Enter');
      assert.equal(new URL(page.url()).hash, '#input-heading');
      await page.getByRole('button',{name:'Carregar exemplo fictício'}).click();
      await page.getByRole('button',{name:'Comparar as versões'}).click();
      const result = page.locator('#report');
      assert.equal(await result.getByRole('link', {name:'Registre as perguntas no Relatório do imóvel'}).getAttribute('href'), '/apps/relatorio-imovel/#evidencias-da-visita');
      const savingHelp = result.getByRole('link', {name:'veja como guardar e passar a revisão (abre em nova aba)',exact:true});
      const originalComparison = page.url();
      const originalText = await result.locator('#report-text').inputValue();
      const [savingGuide] = await Promise.all([page.waitForEvent('popup'), savingHelp.press('Enter')]);
      try {
        await savingGuide.waitForURL('https://praia.digital/apps/guia-de-uso.html#passar-revisao');
        await savingGuide.locator('#passar-revisao:target').getByRole('heading', {name:'Para passar a revisão de um anúncio a outra pessoa',exact:true}).waitFor({state:'visible'});
        assert(await savingGuide.evaluate(() => window.opener === null));
      } finally { await savingGuide.close(); }
      assert.equal(page.url(), originalComparison);
      assert.equal(new URL(page.url()).hash, '#input-heading');
      assert(await result.isVisible());
      assert.equal(await result.locator('#report-text').inputValue(), originalText);
      await page.goto('https://praia.digital/apps/guia-de-uso.html');
      assert.equal(await page.locator('.guide-route').count(), 4);
      assert.equal(await page.locator('input[type=checkbox]').count(), 12);
      await page.locator('input[type=checkbox]').first().check();
      assert.match(await page.locator('#guide-progress').innerText(), /^1 de 12/);
      // A restored document may have checked fields without a change event.
      await page.evaluate(() => {
        const boxes = document.querySelectorAll('.guide-route input[type=checkbox]');
        boxes[0].checked = false;
        boxes[1].checked = true;
        boxes[2].checked = true;
        window.dispatchEvent(new PageTransitionEvent('pageshow', {persisted:true}));
      });
      assert.match(await page.locator('#guide-progress').innerText(), /^2 de 12/);
      // Export the actual restored state, including unchecked items and route links.
      const downloadPromise = page.waitForEvent('download');
      await page.getByRole('button', {name:'Baixar checklist em texto'}).press('Enter');
      const download = await downloadPromise;
      assert.match(download.suggestedFilename(), /^praia-digital-checklist-\d{4}-\d{2}-\d{2}\.txt$/);
      const exportedPath = path.join(output, `checklist-${width}.txt`);
      await download.saveAs(exportedPath);
      const exported = fs.readFileSync(exportedPath, 'utf8');
      assert.equal((exported.match(/\[x\] Marcado nesta consulta/g) || []).length, 2);
      assert.equal((exported.match(/\[ \] A conferir \(não marcado\)/g) || []).length, 10);
      assert.match(exported, /America\/Sao_Paulo/);
      assert.match(exported, /Não comprovam aprovação, execução ou resultado/);
      for (const anchor of ['comprar','locar','anunciar','vender']) {
        assert.ok(exported.includes(`https://praia.digital/apps/guia-de-uso.html#${anchor}`));
      }
      assert.equal((exported.match(/Responsável: não identificado/g) || []).length, 4);
      const exportStatus = page.locator('#guide-download-status');
      assert.equal(await exportStatus.getAttribute('role'), 'status');
      assert.match(await exportStatus.innerText(), /Arquivo dos quatro roteiros preparado/);
      // A focused export contains just that route, while preserving all page markings.
      for (const anchor of ['comprar','locar','anunciar','vender']) {
        await page.getByLabel('Roteiros para salvar').selectOption(anchor);
        assert.match(await exportStatus.innerText(), /A seleção mudou\. Baixe uma nova cópia/);
        const focusedPromise = page.waitForEvent('download');
        await page.locator('#guide-download').press('Enter');
        const focusedDownload = await focusedPromise;
        assert.ok(focusedDownload.suggestedFilename().startsWith(`praia-digital-checklist-${anchor}-`));
        await focusedDownload.saveAs(exportedPath);
        const focused = fs.readFileSync(exportedPath, 'utf8');
        assert.equal((focused.match(/Responsável: não identificado/g) || []).length, 1);
        for (const other of ['comprar','locar','anunciar','vender']) {
          assert.equal(focused.includes(`guia-de-uso.html#${other}`), other === anchor);
        }
        assert.equal((focused.match(/Marcado nesta consulta/g) || []).length, anchor === 'comprar' ? 2 : 0);
        assert.equal((focused.match(/A conferir \(não marcado\)/g) || []).length, anchor === 'comprar' ? 1 : 3);
        assert.equal(await page.locator('input:checked').count(), 2);
        assert.match(await page.locator('#guide-selection-status').innerText(), new RegExp(`${anchor === 'comprar' ? 2 : 0} de 3 conferências marcadas para salvar`));
        assert.ok((await page.locator('#guide-download-status').innerText()).includes(await page.locator(`#${anchor} h2`).innerText()));
      }
      // Changes outside the downloaded route do not affect its contents.
      const outside = page.locator('#locar input[type=checkbox]').first();
      await outside.press('Space');
      assert.match(await exportStatus.innerText(), /Arquivo do roteiro “Confira custos antes da margem” preparado/);
      await outside.press('Space');
      const [firstSellerMark, secondSellerMark] = await page.locator('#vender input[type=checkbox]').all();
      await firstSellerMark.press('Space');
      assert.match(await exportStatus.innerText(), /A seleção mudou\. Baixe uma nova cópia/);
      const sellerDownload = page.waitForEvent('download');
      await page.locator('#guide-download').press('Enter');
      await (await sellerDownload).saveAs(exportedPath);
      assert.equal((fs.readFileSync(exportedPath, 'utf8').match(/\[x\] Marcado nesta consulta/g) || []).length, 1);
      assert.match(await exportStatus.innerText(), /Arquivo do roteiro “Confira custos antes da margem” preparado/);
      // A history restoration can change checkbox state without a change event.
      // Swap two marks while retaining the same total in the selected route.
      await page.evaluate(() => {
        const [first, second] = document.querySelectorAll('#vender input[type=checkbox]');
        first.checked = false;
        second.checked = true;
        window.dispatchEvent(new PageTransitionEvent('pageshow', {persisted:true}));
      });
      assert.match(await page.locator('#guide-selection-status').innerText(), /1 de 3 conferências marcadas para salvar/);
      assert.match(await exportStatus.innerText(), /A seleção mudou\. Baixe uma nova cópia/);
      await secondSellerMark.press('Space');
      assert.equal(await page.locator('input:checked').count(), 2);
      console.log(`${width}px: export status follows the route and included marks, not unrelated changes`);
      // Print each selected route without losing marks in the other routes.
      await page.clock.setFixedTime(new Date('2026-11-26T02:30:00Z'));
      for (const anchor of ['comprar','locar','anunciar','vender']) {
        await page.getByLabel('Roteiros para salvar').selectOption(anchor);
        await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
        await page.emulateMedia({media:'print'});
        assert.equal(await page.locator('.guide-route:visible').count(), 1);
        assert.equal(await page.locator(`#${anchor}`).isVisible(), true);
        assert.equal(await page.locator('main > .guide-example:visible').count(), 0);
        assert.equal(await page.locator('input:checked').count(), 2);
        assert.ok((await page.locator('.guide-print-scope').innerText()).includes(await page.locator(`#${anchor} h2`).innerText()));
        assert.match(await page.locator('.guide-print-scope').innerText(), /25\/11\/2026, 23:30 \(America\/Sao_Paulo\)/);
        if (width === 1280) {
          const pdf = await page.pdf({path:path.join(output, `roteiro-${anchor}.pdf`), format:'A4'});
          assert.equal(pdf.subarray(0,4).toString(), '%PDF');
          assert.ok(pdf.length > 1000);
        }
        await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
        await page.emulateMedia({media:'screen'});
        assert.equal(await page.locator('.guide-route:visible').count(), 4);
        assert.equal(await page.locator('input:checked').count(), 2);
        assert.equal(await page.locator('.guide-print-scope').isVisible(), false);
      }
      await page.getByLabel('Roteiros para salvar').selectOption('');
      assert.match(await page.locator('#guide-selection-status').innerText(), /2 de 12 conferências marcadas para salvar/);

      await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', {persisted:true})));
      assert.match(await page.locator('#guide-progress').innerText(), /^2 de 12/);
      await page.locator('#guide-reset').click();
      assert.equal(await page.locator('input:checked').count(), 0);
      assert.match(await page.locator('#guide-progress').innerText(), /^0 de 12/);
      assert.match(await page.locator('#guide-selection-status').innerText(), /0 de 12 conferências marcadas para salvar/);
      const resetDownloadPromise = page.waitForEvent('download');
      await page.locator('#guide-download').click();
      const resetDownload = await resetDownloadPromise;
      await resetDownload.saveAs(exportedPath);
      const resetExport = fs.readFileSync(exportedPath, 'utf8');
      assert.equal((resetExport.match(/\[x\]/g) || []).length, 0);
      assert.equal((resetExport.match(/\[ \] A conferir/g) || []).length, 12);
      const undo = page.getByRole('button', {name: 'Desfazer limpeza'});
      assert.match(await exportStatus.innerText(), /Arquivo dos quatro roteiros preparado/);
      await undo.press('Enter');
      assert.match(await exportStatus.innerText(), /A seleção mudou\. Baixe uma nova cópia/);
      assert.equal(await page.locator('#guide-reset').evaluate(el => el === document.activeElement), true);
      const checkedIndices = () => page.locator('.guide-route input[type=checkbox]').evaluateAll(
        boxes => boxes.flatMap((box, i) => box.checked ? [i] : [])
      );
      assert.deepEqual(await checkedIndices(), [1, 2]);
      assert.equal(await undo.isVisible(), false);
      await page.locator('#guide-reset').press('Enter');
      assert.equal(await undo.evaluate(el => el === document.activeElement), true);
      await page.locator('.guide-route input[type=checkbox]').first().check();
      assert.equal(await undo.isVisible(), false);
      assert.deepEqual(await checkedIndices(), [0]);
      await page.locator('#guide-reset').click();
      await page.evaluate(() => {window.print = () => {window.printCalled = true;};});
      await page.locator('#guide-print').click();
      assert.equal(await page.evaluate(() => window.printCalled), true);
      const groups = JSON.parse(fs.readFileSync(path.join(root, 'data/app-network.json'), 'utf8'));
      for (const app of groups.flatMap(g => g.apps)) assert.ok(await page.locator(`a[href="/apps/${app.slug}/"]`).count());
      for (const anchor of ['comprar','locar','anunciar','vender']) {
        await page.locator(`.guide-toc a[href="#${anchor}"]`).click();
        assert.equal(new URL(page.url()).hash, '#' + anchor);
        await page.waitForFunction(id => Math.abs(document.getElementById(id).getBoundingClientRect().top - 96) < 2, anchor);
        assert.ok(await page.evaluate(id => document.getElementById(id).getBoundingClientRect().top >= document.querySelector('.pd-site-header').getBoundingClientRect().bottom, anchor));
      }
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      assert.deepEqual(errors, []);
      await page.emulateMedia({media:'print'});
      assert.equal(await page.locator('.guide-route:visible').count(), 4);
      assert.equal(await page.locator('#guide-actions').isVisible(), false);
      await page.emulateMedia({media:'screen'});
      await page.goto('https://praia.digital/apps/guia-de-uso.html');
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => document.activeElement.matches('a.pd-skip[href="#conteudo"]')), true);
      await page.keyboard.press('Enter');
      await page.waitForURL('**/apps/guia-de-uso.html#conteudo');
      assert.equal(await page.locator('#conteudo').count(), 1);
      await screenshot(page, {path:path.join(output, `guide-${width}.png`),fullPage:true});

      const sellerGuide = 'https://praia.digital/apps/guia-de-uso.html#vender';
      await page.goto(sellerGuide);
      const seller = page.locator('#vender:target');
      const couponExercise = seller.locator('p').filter({hasText:'TikTok Shop, exercício fictício:'});
      assert.match(await couponExercise.innerText(), /não subtraia cupons custeados pela plataforma.*não são uma confirmação do repasse/);
      const pricingURL = 'https://praia.digital/apps/calculadora-precificacao-shopee/#pd-app-title';
      const pricing = couponExercise.getByRole('link', {name:'calculadora de precificação', exact:true});
      assert.equal(await pricing.getAttribute('href'), new URL(pricingURL).pathname + new URL(pricingURL).hash);
      await Promise.all([page.waitForURL(pricingURL), pricing.press('Enter')]);
      await page.locator('h1#pd-app-title:target').waitFor({state:'visible'});
      await page.getByLabel('Plataforma', {exact:true}).selectOption('tiktok');
      const itemPrice = page.getByLabel('Preço do item após desconto do vendedor (R$)', {exact:true});
      await itemPrice.waitFor({state:'visible'});
      await page.getByLabel('Custo do produto (R$)', {exact:true}).fill('40');
      const run = page.getByRole('button', {name:'Calcular', exact:true});
      const displayedPrice = page.locator('#detalheBody tr').filter({hasText:'Preço de venda'});
      for (const [hypotheticalPrice, renderedPrice] of [['100', /100,00/], ['90', /90,00/]]) {
        await itemPrice.fill(hypotheticalPrice);
        await run.press('Enter');
        assert.match(await displayedPrice.innerText(), renderedPrice);
      }
      assert.equal(await page.getByLabel('Custo do produto (R$)', {exact:true}).inputValue(), '40');
      await page.goBack();
      await page.waitForURL(sellerGuide);
      await couponExercise.waitFor({state:'visible'});
      console.log(`${width}px: guia de vendedores → preço fictício no TikTok Shop → voltar`);
      assert.deepEqual(errors, []);
      await context.close();
    }
    // Compare the current candidate with the PR base. Baseline removes the pageshow listener and anchor-margin fix only;
    // all other production code matches base a8ef91f7.
    const layoutResults = {};
    for (const variant of ['base-a8ef91f7', 'candidate']) {
      const context = await browser.newContext({viewport:{width:320,height:900}});
      await context.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.hostname !== 'praia.digital' || route.request().method() !== 'GET') return route.abort();
        let file = path.resolve(root, '.' + url.pathname);
        if (!file.startsWith(root + path.sep)) return route.abort();
        if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
        if (!fs.existsSync(file)) return route.abort();
        let body = fs.readFileSync(file);
        if (variant === 'base-a8ef91f7' && url.pathname === '/js/app-guide.js') {
          body = Buffer.from(body.toString().replace("  // Back/forward navigation can restore checkbox state without firing change.\n  window.addEventListener('pageshow', update);\n", ''));
        }
        if (variant === 'base-a8ef91f7' && url.pathname === '/css/app-guide.css') {
          body = Buffer.from(body.toString().replace('\n/* Keep skip-link and route targets below the shared fixed header. */\n#conteudo.guide-width,.guide-route{scroll-margin-top:6rem}\n', ''));
        }
        return route.fulfill({body,contentType:{'.css':'text/css','.js':'application/javascript','.png':'image/png','.jpg':'image/jpeg'}[path.extname(file)]||'text/html'});
      });
      const page = await context.newPage();
      await page.goto('https://praia.digital/apps/guia-de-uso.html');
      await page.evaluate(() => document.fonts.ready);
      const metrics = () => page.evaluate(() => ({
        scrollY, viewport:innerWidth, width:document.documentElement.scrollWidth,
        headerBottom:document.querySelector('.pd-site-header').getBoundingClientRect().bottom,
        elements:[...document.querySelectorAll('.pd-network-nav, .guide-hero, #conteudo')].map(el => {
          const r=el.getBoundingClientRect(); return {class:el.className,top:r.top,bottom:r.bottom,left:r.left,right:r.right};
        })
      }));
      layoutResults[variant] = {initial:await metrics()};
      await screenshot(page,{path:path.join(output, `compare-${variant}-320-initial.png`)});
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => document.activeElement.matches('a.pd-skip[href="#conteudo"]')),true);
      await page.keyboard.press('Enter');
      assert.equal(new URL(page.url()).hash,'#conteudo');
      // Let native smooth scrolling finish before observing fixed/sticky layout.
      await page.waitForFunction(() => window.scrollY > 0);
      await page.evaluate(() => new Promise(resolve => {
        let previous=scrollY, stable=0;
        const check=()=>{stable=Math.abs(scrollY-previous)<0.1?stable+1:0;previous=scrollY;
          if(stable>=30)resolve();else requestAnimationFrame(check);};requestAnimationFrame(check);
      }));
      layoutResults[variant].anchor=await metrics();
      await screenshot(page,{path:path.join(output, `compare-${variant}-320-anchor.png`)});
      await screenshot(page,{path:path.join(output, `compare-${variant}-320-stable-full.png`),fullPage:true});
      await context.close();
    }
    assert.deepEqual(layoutResults.candidate.initial,layoutResults['base-a8ef91f7'].initial);
    assert.ok(layoutResults['base-a8ef91f7'].anchor.elements[2].top < layoutResults['base-a8ef91f7'].anchor.headerBottom, 'Baseline reproduces hidden anchor target');
    assert.ok(layoutResults.candidate.anchor.elements[2].top >= layoutResults.candidate.anchor.headerBottom, 'Candidate target clears the fixed header');
    fs.writeFileSync(path.join(output,'compare-320-metrics.json'),JSON.stringify(layoutResults,null,2));
    console.log('320px initial layout unchanged; baseline anchor hidden and candidate anchor clear after scrolling settles.');
    const nojs = await browser.newContext({javaScriptEnabled:false});
    const page = await nojs.newPage();
    const templatePath = '/downloads/ficha-acomodacao.txt';
    const guidePath = '/apps/guia-de-uso.html';
    const server = require('node:http').createServer((request, response) => {
      const file = request.url;
      if (file !== templatePath && file !== guidePath) {
        response.writeHead(404).end();
        return;
      }
      response.setHeader('Content-Type', file === templatePath ? 'text/plain;charset=utf-8' : 'text/html;charset=utf-8');
      response.end(fs.readFileSync(path.join(root, file)));
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
      await page.goto(`http://127.0.0.1:${server.address().port}${guidePath}#qual-arquivo-guardar`);
      const files = page.locator('#qual-arquivo-guardar');
      const downloadReady = page.waitForEvent('download');
      await files.getByRole('link',{name:'baixe a ficha em branco em TXT'}).press('Enter');
      const template = await downloadReady;
      assert.equal(template.suggestedFilename(),'ficha-acomodacao.txt');
      assert.deepEqual(fs.readFileSync(await template.path()),fs.readFileSync(path.join(root,'downloads/ficha-acomodacao.txt')));
      await files.getByRole('link',{name:'opções de impressão e download'}).press('Enter');
      assert.equal(new URL(page.url()).hash,'#salvar-conferencias');
      assert.equal(await page.locator('#salvar-conferencias').isVisible(),true);
      assert.equal(await page.locator('.guide-route').count(),4);
      assert.equal(await page.locator('#guide-actions').isVisible(),false);
      await page.locator('input[type=checkbox]').first().check();
      assert.equal(await page.locator('input:checked').count(),1);
    } finally {
      server.close();
    }
    await nojs.close();
    console.log('Guide passed at 320,390,1280px: links to 16 apps, anchors, checklist/reset, keyboard, print, no-JS.');
  } finally { await browser.close(); }
})().catch(error => {console.error(error); process.exitCode = 1;});
