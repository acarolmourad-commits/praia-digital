// Exercise the built directory and all cross-app menus without network side effects.
const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=process.env.HOMEPAGE_PREVIEW_ROOT||path.resolve(__dirname,'..');
const origin='https://praia.digital';
const problems=[];
const { verifyMascotJourneys }=require('./mascot-journeys.cjs');
(async()=>{const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined,args:['--no-sandbox']});
try{for(const width of [360,768,1280]){
  const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});
  const routeSite=async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin!==origin||req.method()!=='GET')return route.abort();
    let file=path.join(root,decodeURIComponent(url.pathname));
    if(fs.existsSync(file)&&fs.statSync(file).isDirectory())file=path.join(file,'index.html');
    if(!fs.existsSync(file))return route.fulfill({status:404,body:''});
    const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.webp':'image/webp'};
    return route.fulfill({body:fs.readFileSync(file),contentType:mime[path.extname(file)]||'application/octet-stream'});
  };
  await context.route('**/*',routeSite);
  const page=await context.newPage();
  await verifyMascotJourneys(page, origin, width);
  if(width===360){
    await page.setViewportSize({width:320,height:900});
    await verifyMascotJourneys(page, origin, 320);
    await page.setViewportSize({width,height:900});
  }
  async function evidenceJourneyFromHome(tab, activeJs) {
    const comparator = '/apps/comparador-cidades/#comparador';
    const reportPath = '/apps/relatorio-imovel/#evidencias-da-visita';
    await tab.goto(origin + '/');
    await tab.locator('#home-paths-marketplaces').press('Enter');
    const entry = tab.getByRole('link', { name: 'compare as cidades por perfil', exact: true });
    assert.equal(await tab.locator('a[href="' + comparator + '"]').count(), 1);
    assert.equal(await entry.getAttribute('target'), null);
    assert.match(await entry.locator('..').innerText(), /dados históricos.*A pontuação não avalia o imóvel.*Relatório do imóvel/s);
    await entry.press('Enter');
    await tab.waitForURL(origin + comparator);
    await tab.waitForFunction(() => document.activeElement?.id === 'comparador');
    const link = tab.getByRole('link', { name: /^Registre a fonte, a data/ });
    assert.equal(await link.getAttribute('rel'), 'noopener noreferrer');
    const [report] = await Promise.all([tab.waitForEvent('popup'), link.press('Enter')]);
    try {
      await report.waitForURL(origin + reportPath);
      await report.waitForFunction(() => document.activeElement?.id === 'evidencias-da-visita');
      assert.equal(await report.evaluate(() => document.referrer), '');
      assert.equal(await report.locator('#sources').inputValue(), '');
      assert.ok(await report.getByText('Evidências e encaminhamento', { exact: true }).isVisible());
      assert.equal(tab.url(), origin + comparator);
      console.log(`Home → Comparador → Relatório: ${width}px, JS ${activeJs ? 'ativado' : 'desativado'}`);
    } finally { await report.close(); }
  }
  await evidenceJourneyFromHome(page, true);
  const assertContributionExample = async (tab, activeJs) => {
    const path = '/apps/guia-de-uso.html#aporte-pontual-confirmado';
    const source = '/apps/#guia-premissas';
    await tab.goto(origin + source);
    const notes = tab.locator('section[aria-labelledby="guia-premissas"]');
    const link = notes.getByRole('link', {name:'Veja como separar aporte extra de custos de compra em um exercício fictício', exact:true});
    assert.equal(await tab.locator('a[href="' + path + '"]').count(), 1);
    assert.equal(await link.getAttribute('href'), path);
    assert.equal(await link.getAttribute('target'), null);
    assert.match(await link.locator('..').innerText(), /não transferem dados automaticamente.*com conferência manual/s);
    await notes.getByRole('link', {name:'Evidências e encaminhamento', exact:true}).focus();
    await tab.keyboard.press('Tab');
    assert(await link.evaluate(el => el === document.activeElement));
    await Promise.all([tab.waitForURL(origin + path, {waitUntil:'domcontentloaded'}), tab.keyboard.press('Enter')]);
    const exercise = tab.locator('aside#aporte-pontual-confirmado:target');
    const heading = exercise.getByRole('heading', {name:'Aporte extra entrou: qual saldo usar?', exact:true});
    await heading.waitFor({state:'visible'});
    const measure = () => heading.evaluate(el => {
      const box = el.getBoundingClientRect();
      return {top:box.top, bottom:box.bottom, height:innerHeight,
        header:document.querySelector('.pd-site-header')?.getBoundingClientRect().bottom ?? 0,
        focused:el.closest('aside') === document.activeElement};
    });
    const reached = box => box.focused && box.top >= box.header && box.bottom <= box.height;
    let box = await measure();
    for (let i=0; !reached(box) && i<30; i++) {
      await new Promise(resolve => setTimeout(resolve, 50));
      box = await measure();
    }
    assert(reached(box), 'visible and focused contribution example: ' + JSON.stringify(box));
    assert.match(await exercise.innerText(), /Exercício fictício.*Os apps não transferem dados/s);
    assert.deepEqual(await exercise.getByRole('link').evaluateAll(links => links.map(a => a.getAttribute('href'))), [
      '/apps/planejador-entrada/#pd-app-title', '/apps/custo-de-compra/#valor',
    ]);
    await tab.keyboard.press('Tab');
    assert(await exercise.getByRole('link', {name:'Planejador de Entrada',exact:true}).evaluate(el => el === document.activeElement));
    assert(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    console.log(`Catalog → fictitious contribution example, focus and first link passed at ${await tab.evaluate(() => innerWidth)}px (JS ${activeJs})`);
  };
  const assertHectareExercise=async (tab,activeJs)=>{
    const path='/apps/guia-de-uso.html#conferir-metragem';
    await tab.goto(origin+path);
    const guide=tab.locator('#conferir-metragem:target');
    const exercise=guide.locator('#exercicio-hectares-e-metros-quadrados');
    assert.equal(await exercise.count(),1);
    assert.equal(await exercise.getAttribute('open'),null);
    const summary=exercise.locator('summary');
    await summary.press('Enter');
    assert.equal(await exercise.getAttribute('open'),'');
    assert.match(await exercise.innerText(),/Exercício fictício.*3,4 ha de área total do terreno: 34.000 m².*“34.000 ha”.*145 m² de área construída/s);
    assert.deepEqual(await exercise.locator('a').evaluateAll(links=>links.map(a=>a.getAttribute('href'))),['https://www.gov.br/inmetro/pt-br/assuntos/metrologia-cientifica/recursos-para-a-comunidade/publicacoes/documentos-tecnicos-em-metrologia/si_versao_final.pdf#page=37','/apps/revisor-anuncios/#input-heading','/apps/relatorio-imovel/#pending']);
    const official=exercise.getByRole('link',{name:'1 ha equivale a 10.000 m² (Inmetro)',exact:true});
    await official.focus();
    await tab.keyboard.press('Tab');
    const review=exercise.getByRole('link',{name:'Revisor de anúncios',exact:true});
    assert(await review.evaluate(el=>el===document.activeElement));
    await tab.keyboard.press('Enter');
    await tab.waitForURL(origin+'/apps/revisor-anuncios/#input-heading');
    await tab.locator('#input-heading:target').waitFor({state:'visible'});
    if(activeJs){
      await tab.locator('#ref-area').fill('34.000');
      await tab.locator('#v1-area').fill('34.000');
      await tab.locator('#v2-area').fill('34.000 ha');
      await tab.locator('#confirmed').check();
      const compare=tab.getByRole('button',{name:'Comparar as versões',exact:true});
      await compare.press('Enter');
      assert.equal(await tab.locator('#v2-area').getAttribute('aria-invalid'),'true');
      assert.equal(await tab.locator('#report').isHidden(),true);
      await tab.locator('#v2-area').fill('');
      await compare.press('Enter');
      const table=tab.locator('#report-tables .table-section');
      assert.match(await table.nth(0).getByRole('row',{name:/Área informada/}).innerText(),/34.000 m².*34.000 m².*Coincide/s);
      assert.match(await table.nth(1).getByRole('row',{name:/Área informada/}).innerText(),/34.000 m².*Não informado na versão/s);
    } else {
      assert.equal(await tab.locator('#review-controls').getAttribute('disabled'),'');
      assert.equal(await tab.getByRole('button',{name:'Comparar as versões',exact:true}).isDisabled(),true);
      assert.equal(await tab.locator('#report').isHidden(),true);
    }
    await tab.goto(origin+path);
    await exercise.locator('summary').press('Enter');
    await exercise.getByRole('link',{name:'Pontos a confirmar do Relatório do imóvel',exact:true}).press('Enter');
    await tab.waitForURL(origin+'/apps/relatorio-imovel/#pending');
    const pending=tab.locator('#pending:target');
    await pending.waitFor({state:'visible'});
    assert.equal(await pending.inputValue(),'');
    if(activeJs){
      const note='34.000 ha — conferir unidade na fonte';
      await pending.fill(note);
      assert.equal(await pending.inputValue(),note);
    }
    console.log(`Fictitious hectares units: Guide → Revisor → manual pending at ${width}px (JS ${activeJs})`);
  };
  await assertHectareExercise(page,true);
  const assertSplitGroupCase=async tab=>{
    const route='/cases/rede-aplicativos-praia-digital.html#grupo-em-duas-categorias';
    await tab.goto(origin+route);
    const title=tab.locator('h3#grupo-em-duas-categorias:target');
    await title.waitFor({state:'visible'});
    assert.equal(await title.innerText(),'Um grupo dividido entre apartamentos e chalés');
    assert.equal(await title.getAttribute('tabindex'),'-1');
    assert.match(await title.locator('xpath=following-sibling::p[1]').innerText(),/Exercício fictício.*mesma chegada e saída.*confirmou os apartamentos; os chalés ainda estão pendentes/s);
    const steps=title.locator('xpath=following-sibling::ol[1]');
    for(const [target, selector] of [
      ['/apps/revisor-anuncios/#conferencia-hospedagem','#conferencia-hospedagem:target'],
      ['/apps/relatorio-imovel/#pending','#pending:target']
    ]){
      const link=steps.locator('a[href="'+target+'"]');
      await link.focus();
      assert(await link.evaluate(el=>el===document.activeElement));
      await tab.keyboard.press('Enter');
      await tab.waitForURL(origin+target);
      await tab.locator(selector).waitFor({state:'visible'});
      await tab.goto(origin+route);
    }
    assert(await tab.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  };
  if(width===360) await page.setViewportSize({width:320,height:900});
  await assertSplitGroupCase(page);
  if(width===360) await page.setViewportSize({width,height:900});
  const checklistResumePath='/apps/checklist-vistoria/#retomar-vistoria';
  const preparationPath='/apps/?objetivo=preparar#grupo-preparar';
  const assertChecklistResume=async tab=>{
    const group=tab.getByRole('region',{name:'Preparar e revisar anúncios',exact:true});
    const guide=group.getByRole('link',{name:'Roteiro para preparar e revisar um anúncio',exact:true});
    const link=group.getByRole('link',{name:'abra o progresso para retomar a vistoria',exact:true});
    assert.equal(await guide.getAttribute('href'),'/apps/guia-de-uso.html#anunciar');
    assert.equal(await group.locator('a.card[href="/apps/checklist-vistoria/"]').count(),1);
    assert.equal(await tab.locator('a[href="'+checklistResumePath+'"]').count(),1);
    assert.match(await link.locator('..').innerText(),/Se este navegador guardou suas marcações/);
    await guide.focus();
    await tab.keyboard.press('Tab');
    assert.ok(await link.evaluate(a=>a===document.activeElement));
    await tab.keyboard.press('Enter');
    await tab.waitForURL(origin+checklistResumePath);
    const heading=tab.locator('#retomar-vistoria:target:focus');
    await heading.waitFor({state:'visible'});
    assert.equal(await heading.innerText(),'Progresso do registro');
    const measure=()=>heading.evaluate(el=>{
      const r=el.getBoundingClientRect(),h=document.querySelector('.pd-site-header');
      return {top:r.top,bottom:r.bottom,header:h&&['fixed','sticky'].includes(getComputedStyle(h).position)?h.getBoundingClientRect().bottom:0,viewport:innerHeight};
    });
    const visible=v=>v.top>=Math.max(0,v.header)-2&&v.bottom<=v.viewport;
    let bounds=await measure();
    for(let i=0;i<20&&!visible(bounds);i++){
      await new Promise(resolve=>setTimeout(resolve,50)); bounds=await measure();
    }
    assert.ok(visible(bounds),'A âncora de progresso deve ficar legível: '+JSON.stringify(bounds));
  };
  if(width===360) await page.setViewportSize({width:320,height:900});
  await page.goto(origin+'/apps/checklist-vistoria/');
  await page.locator('#vistoria-0_0-ok').press('Enter');
  assert.equal(await page.locator('#vistoria-0_0-ok').getAttribute('aria-pressed'),'true');
  await page.goto(origin+preparationPath);
  assert.equal(await page.locator('#app-goal').inputValue(),'grupo-preparar');
  await assertChecklistResume(page);
  assert.equal(await page.locator('#vistoria-0_0-ok').getAttribute('aria-pressed'),'true');
  await page.keyboard.press('Tab');
  assert.equal(await page.locator('#visit-next:focus').getAttribute('href'),'#vistoria-0_1-ok');
  await page.keyboard.press('Enter');
  await page.waitForURL(origin+'/apps/checklist-vistoria/#vistoria-0_1-ok');
  assert.equal(await page.locator('#vistoria-0_1-ok:target:focus').count(),1);
  await page.evaluate(()=>localStorage.removeItem('pd-vistoria-v1')); // Only the synthetic test scenario.
  if(width===360) await page.setViewportSize({width,height:900});
  const confirmSeasonPath='/apps/guia-de-uso.html#temporada-a-confirmar';
  const assertSeasonRoute=async (page, activeJs)=>{
    const group=page.getByRole('region',{name:'Comparar cenários',exact:true});
    const fullGuide=group.getByRole('link',{name:'Roteiro para comparar temporada e aluguel anual',exact:true});
    assert.equal(await fullGuide.getAttribute('href'),'/apps/guia-de-uso.html#locar');
    const example=group.getByRole('link',{name:'veja como registrar a temporada a confirmar',exact:true});
    assert.equal(await example.getAttribute('href'),confirmSeasonPath);
    assert.equal(await page.locator('a[href="'+confirmSeasonPath+'"]').count(),1);
    await fullGuide.focus();
    await page.keyboard.press('Tab');
    assert.equal(await example.evaluate(a=>a===document.activeElement),true);
    await page.keyboard.press('Enter');
    await page.waitForURL(origin+confirmSeasonPath);
    const exampleCard=page.locator('aside[aria-labelledby="temporada-a-confirmar"]');
    const heading=exampleCard.locator('h3#temporada-a-confirmar:target:focus');
    await heading.waitFor({state:'visible'});
    assert.equal(await heading.locator('#temporada-a-confirmar-titulo').count(),1,'the former heading hash resolves at the title');
    assert.match(await exampleCard.innerText(),/Exemplo fictício:.*locação por temporada a confirmar/s);
    assert.deepEqual(await exampleCard.locator('a').evaluateAll(links=>links.map(a=>a.getAttribute('href'))),[
      '/apps/temporada-ou-anual/#pd-app-title','/apps/simulador-roi-temporada/#roi-form-title','/apps/relatorio-imovel/#evidencias-da-visita'
    ]);
    // Read geometry through Playwright; page-side rAF polling can stall with scripting off.
    const measure=()=>heading.evaluate(title=>{
      const r=title.getBoundingClientRect();
      const header=document.querySelector('.pd-site-header');
      const headerBottom=header&&['fixed','sticky'].includes(getComputedStyle(header).position)?header.getBoundingClientRect().bottom:0;
      return {top:r.top,bottom:r.bottom,header:Math.max(0,headerBottom),viewport:innerHeight,
        scrollY:window.scrollY, scrollBehavior:getComputedStyle(document.documentElement).scrollBehavior};
    });
    const inView=m=>m.top>=m.header-2 && m.bottom<=m.viewport;
    let bounds=await measure();
    for(let i=0;i<20&&!inView(bounds);i++){
      await new Promise(resolve=>setTimeout(resolve,50));
      bounds=await measure();
    }
    assert.ok(inView(bounds),'Example heading must stay visible below the header: '+JSON.stringify(bounds));
    assert.equal(bounds.scrollBehavior,page.viewportSize().width<=390?'auto':'smooth','only the narrow seasonal fragment lands without animation');
    await page.keyboard.press('Tab');
    assert.equal(await page.locator(':focus').getAttribute('href'),'/apps/temporada-ou-anual/#pd-app-title');
    console.log(`Catálogo → temporada a confirmar: ${page.viewportSize().width}px, JS ${activeJs}, título visível, primeiro Tab no Comparador: ${JSON.stringify(bounds)}`);
  };
  if(width===360) await page.setViewportSize({width:320,height:900});
  await page.goto(origin+'/apps/?objetivo=comparar#grupo-comparar');
  assert.equal(await page.locator('#app-goal').inputValue(),'grupo-comparar');
  await assertSeasonRoute(page, true);
  if(width===360) {
    await page.goBack();
    await page.waitForURL(origin+'/apps/?objetivo=comparar#grupo-comparar');
    await assertSeasonRoute(page, true);
    await page.setViewportSize({width,height:900});
  }
  await page.goto(origin+'/apps/');
  assert.equal(await page.locator('.pd-site-header').count(),1);
  assert.equal(await page.locator('.pd-catalog-group .card').count(),16);
  // The compact home only lists topics. Go straight to the published task combinations.
  const routesPath = '/temas/aplicativos.html#jornadas-apps';
  const catalogFooter = page.locator('.pd-network').getByRole('link', {name:'Roteiros por tarefa', exact:true});
  assert.equal(await catalogFooter.getAttribute('href'), routesPath);
  const routesShortcut = page.getByRole('link', {name:'Roteiros de análise', exact:true});
  assert.equal(await routesShortcut.getAttribute('href'), routesPath);
  await routesShortcut.press('Enter');
  await page.waitForURL(origin + routesPath);
  const generalRoutes = page.locator('#jornadas-apps:target');
  await generalRoutes.getByRole('heading', {name:'Combine os apps e avance na sua decisão', exact:true}).waitFor({state:'visible'});
  assert.equal(await generalRoutes.locator('.app-steps').count(),4);
  assert.equal(await page.getByRole('link', {name:'Escolher outro assunto', exact:true}).getAttribute('href'),'/#temas');
  await page.getByRole('link', {name:'Abrir catálogo de aplicativos', exact:true}).press('Enter');
  await page.waitForURL(origin + '/apps/');

  const filteredCatalog = '/apps/?objetivo=planejar&busca=entrada#buscar-apps';
  await page.goto(origin + filteredCatalog);
  const routePicker = page.getByRole('link', {name:'Explore os roteiros de análise por tarefa', exact:true});
  const pickerPath = '/temas/aplicativos.html#atalhos-roteiros';
  assert.equal(await routePicker.getAttribute('href'), pickerPath);
  await routePicker.press('Enter');
  await page.waitForURL(origin + pickerPath);
  const pickerNav = page.locator('#atalhos-roteiros:target');
  await pickerNav.getByRole('link',{name:'Custos e vistoria',exact:true}).waitFor({state:'visible'});
  assert.equal(await pickerNav.getByRole('link').count(),4);
  await page.goBack();
  await page.waitForURL(origin + filteredCatalog);
  await page.getByRole('searchbox',{name:'O que você quer fazer?'}).waitFor({state:'visible'});
  await page.waitForFunction(()=>document.querySelector('#app-query').value==='entrada' && document.querySelector('#app-goal').value==='grupo-planejar');
  assert.equal(await page.locator('.pd-catalog-group .card:visible').count(),1);
  // The next journey starts from the unfiltered catalog.
  await page.goto(origin + '/apps/');
  const hostHubPath = '/temas/airbnb-e-temporada.html#central-airbnb-booking';
  const hostHubLink = page.getByRole('link', {name:'Central Airbnb + Booking', exact:true});
  assert.equal(await hostHubLink.count(),1);
  assert.equal(await page.locator('a[href="' + hostHubPath + '"]').count(),1);
  assert.equal(await hostHubLink.getAttribute('href'),hostHubPath);
  await hostHubLink.press('Enter');
  await page.waitForURL(origin + hostHubPath);
  const hostHub = page.locator('section#central-airbnb-booking:target');
  await hostHub.getByRole('heading', {name:'Anuncie seu imóvel ou organize a temporada', exact:true}).waitFor({state:'visible'});
  assert.equal(await hostHub.getByRole('link', {name:'Guias do anfitrião', exact:true}).getAttribute('href'),'/anfitrioes/index.html');
  await page.goBack();
  await page.waitForURL(origin + '/apps/');
  assert.equal(await page.locator('#guia-premissas').count(),1);
  const notes=page.locator('section[aria-labelledby="guia-premissas"]');
  const evidenceLink=notes.getByRole('link',{name:'Evidências e encaminhamento',exact:true});
  assert.equal(await evidenceLink.getAttribute('href'),'/apps/relatorio-imovel/#evidencias-da-visita');
  assert.equal(await page.locator('a[href="/apps/relatorio-imovel/#evidencias-da-visita"]').count(),1);
  const reportCard=page.locator('.pd-catalog-group .card[href="/apps/relatorio-imovel/"]');
  assert.equal(await reportCard.count(),1,'Keep the catalog’s main report card');
  await evidenceLink.press('Enter');
  await page.waitForURL(origin+'/apps/relatorio-imovel/#evidencias-da-visita');
  const capture=page.locator('#evidencias-da-visita');
  assert.equal(await capture.locator('legend').innerText(),'Evidências e encaminhamento');
  for (const field of ['Fontes e datas de confirmação','Pontos a confirmar','Próximos passos']) {
    assert.equal(await capture.getByLabel(field,{exact:true}).count(),1,field);
  }
  await page.goto(origin+'/apps/');
  const visibleCards = page.locator('.pd-catalog-group .card:visible');
  assert.equal(await visibleCards.count(),16);
  const goal = page.locator('#app-goal');
  const inspectionPath = '/apps/checklist-vistoria/';
  for (const term of ['entrega das chaves', 'vistoria de saída']) {
    await page.goto(origin + '/apps/?busca=' + encodeURIComponent(term) + '#buscar-apps');
    assert.deepEqual(await visibleCards.evaluateAll(cards => cards.map(card => card.pathname)), [inspectionPath], term);
    await page.locator('#app-only-result').press('Enter');
    assert.equal(new URL(page.url()).pathname, inspectionPath);
  }
  await page.goto(origin + '/');
  await page.locator('.topic-card[href="/temas/aplicativos.html"]').press('Enter');
  await page.waitForURL(origin + '/temas/aplicativos.html');
  const routeNav=page.getByRole('navigation',{name:'Atalhos dos roteiros de aplicativos',exact:true});
  const routeIds=['roteiro-destino','roteiro-orcamento','roteiro-uso','roteiro-fechamento'];
  assert.deepEqual(await routeNav.getByRole('link').evaluateAll(links=>links.map(link=>link.getAttribute('href'))),routeIds.map(id=>'#'+id));
  // Cover the smallest phone without rerunning unrelated journeys at this extra width.
  for (const routeWidth of width===360?[320,360]:[width]) {
    await page.setViewportSize({width:routeWidth,height:900});
    assert.ok(await page.evaluate(()=>Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)<=innerWidth+1), 'routes must fit at '+routeWidth);
    for (const id of routeIds) {
      await routeNav.locator('a[href="#'+id+'"]').press('Enter');
      await page.waitForURL(origin+'/temas/aplicativos.html#'+id);
      await page.waitForFunction(id=>{
        const title=document.getElementById(id);
        const header=document.querySelector('.pd-site-header');
        const headerBottom=header&&['fixed','sticky'].includes(getComputedStyle(header).position)?header.getBoundingClientRect().bottom:0;
        return document.activeElement===title && title.getBoundingClientRect().top>=Math.max(0,headerBottom)-2 && title.getBoundingClientRect().bottom<=innerHeight;
      },id);
    }
    await page.getByRole('link',{name:'Voltar aos atalhos dos roteiros',exact:true}).press('Enter');
    await page.waitForURL(origin+'/temas/aplicativos.html#atalhos-roteiros');
    await page.waitForFunction(()=>document.activeElement?.id==='atalhos-roteiros');
    await page.keyboard.press('Tab');
    assert.equal(await page.locator(':focus').getAttribute('href'),'#roteiro-destino');
    assert.ok(await page.locator(':focus-visible').evaluate(link=>getComputedStyle(link).outlineStyle==='solid'));
  }
  const budget=page.getByRole('article',{name:'2. Planejar o orçamento da compra',exact:true});
  const exercise=budget.getByRole('link',{name:'Pratique com um exercício fictício',exact:true});
  const exercisePath='/blog/simulado-tti-questoes-gabarito-comentado.html#praticar-sac-price';
  assert.equal(await exercise.getAttribute('href'),exercisePath);
  assert.match(await budget.innerText(),/mesmo valor financiado, prazo, juros e encargos informados.*primeira parcela e o total das parcelas sem entrada/);
  assert.equal(await budget.getByRole('link',{name:'Comparar financiamento SAC e Price',exact:true}).getAttribute('href'),'/apps/calculadora-financiamento/');
  await exercise.press('Enter');
  await page.waitForURL(origin + exercisePath);
  const practice=page.locator('#praticar-sac-price:target');
  await practice.getByRole('heading',{name:'Confira as questões 7 e 8 no simulador',exact:true}).waitFor({state:'visible'});
  assert.match(await practice.innerText(),/cenário fictício.*não oferta de crédito/s);
  await practice.getByRole('link',{name:'Simulador de financiamento: SAC × Price',exact:true}).press('Enter');
  await page.waitForURL(origin + '/apps/calculadora-financiamento/');
  await page.getByRole('heading',{name:'Simulador de financiamento: SAC × Price',exact:true}).waitFor({state:'visible'});
  await page.goBack();
  await page.waitForURL(origin + exercisePath);
  await page.goBack();
  await exercise.waitFor({state:'visible'});
  await page.locator('a[href="/apps/checklist-vistoria/#entrega-das-chaves"]').press('Enter');
  await page.waitForURL(origin + inspectionPath + '#entrega-das-chaves');
  const handover = page.getByRole('region', {name: 'Como comparar a vistoria de entrada com a de saída'});
  await handover.waitFor({state: 'visible'});
  const handoverReport = handover.getByRole('link', {name:'Relatório do imóvel (abre em nova aba)', exact:true});
  const handoverReportPath = '/apps/relatorio-imovel/#evidencias-da-visita';
  assert.equal(await handoverReport.getAttribute('href'), handoverReportPath);
  assert.equal(await handoverReport.getAttribute('target'), '_blank');
  assert.match(await handoverReport.getAttribute('rel'), /\bnoopener\b/);
  const [reportTab] = await Promise.all([page.waitForEvent('popup'), handoverReport.press('Enter')]);
  try {
    await reportTab.waitForURL(origin + handoverReportPath, {waitUntil:'domcontentloaded'});
    await reportTab.locator('#evidencias-da-visita:target').waitFor({state:'visible'});
    assert(await reportTab.evaluate(() => window.opener === null));
    assert.equal(page.url(), origin + inspectionPath + '#entrega-das-chaves');
  } finally { await reportTab.close(); }
  const rentalInventory = '/blog/modelo-contrato-aluguel-temporada-litoral.html';
  const inventoryAnchor = '#exemplo-inventario-mobiliado';
  await page.goto(origin + rentalInventory);
  const indexInventory = page.getByRole('navigation', {name:'Neste artigo', exact:true}).getByRole('link', {name:'Exemplo fictício de inventário mobiliado', exact:true});
  await indexInventory.press('Enter');
  await page.waitForURL(origin + rentalInventory + inventoryAnchor);
  const inventoryHeading = page.getByRole('heading', {name:'Exemplo fictício de inventário de imóvel mobiliado', exact:true});
  await inventoryHeading.waitFor({state:'visible'});
  await page.waitForFunction(() => {
    const heading = document.querySelector('#exemplo-inventario-mobiliado');
    const rect = heading.getBoundingClientRect();
    const header = document.querySelector('.pd-site-header');
    const top = header && ['fixed','sticky'].includes(getComputedStyle(header).position) ? header.getBoundingClientRect().bottom : 0;
    return rect.top >= Math.max(0,top) - 2 && rect.bottom <= innerHeight;
  });
  assert.ok(await inventoryHeading.evaluate(el => document.activeElement === el), 'summary link must focus its heading');
  const inventoryRows = page.locator('#exemplo-inventario-mobiliado + p + ul > li');
  assert.equal(await inventoryRows.count(),3);
  for (let i=0;i<3;i++){
    const row = await inventoryRows.nth(i).innerText();
    assert.match(row,/unidade(?:s)?\./i);
    assert.ok(row.includes('ENT-0'+(i+1)) && row.includes('SAI-0'+(i+1)));
  }
  assert.match(await inventoryRows.nth(1).innerText(),/Contagem a confirmar\./);
  assert.match(await inventoryRows.nth(2).innerText(),/Funcionamento não verificado\./);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1), 'inventory must fit the viewport');
  const comparison = page.getByRole('link',{name:'Checklist de Vistoria para comparar entrada e saída', exact:true});
  assert.equal(await comparison.getAttribute('href'),inspectionPath + '#entrega-das-chaves');
  assert.equal(await page.locator('article a[href^="/apps/checklist-vistoria/"]').count(),1,'keep a single Checklist link');
  await comparison.press('Enter');
  await page.waitForURL(origin + inspectionPath + '#entrega-das-chaves');
  await handover.waitFor({state:'visible'});
  await page.goBack();
  await page.waitForURL(origin + rentalInventory + inventoryAnchor);
  const inventoryReport = page.getByRole('link',{name:'Relatório do Imóvel para organizar evidências e pendências',exact:true});
  assert.equal(await inventoryReport.getAttribute('href'),'/apps/relatorio-imovel/#evidencias-da-visita');
  await inventoryReport.press('Enter');
  await page.waitForURL(origin + '/apps/relatorio-imovel/#evidencias-da-visita');
  await page.locator('#evidencias-da-visita').waitFor({state:'visible'});
  const roiPath = '/apps/simulador-roi-temporada/';
  const marketPath = '/apps/calculadora-precificacao-shopee/';
  const dailyResource = '/ferramentas/calculadora-diaria-ideal-airbnb-2026.html#form-calculo';
  const bookingResource = '/blog/novidades-airbnb-booking.html';
  const noScriptCase = origin + '/cases.html#caso-catalogo-sem-javascript';
  const headingAnchor = origin + '/apps/#buscar-apps-titulo';
  const meetingPrintName = 'Escolher e imprimir os aplicativos para a reunião';
  const openMeetingPrint = async (tab, enabled) => {
    await tab.goto(origin + '/');
    const apps = tab.locator('a#apps');
    assert.match(await apps.innerText(), /Aplicativos gratuitos/);
    await apps.press('Enter');
    await tab.waitForURL(origin + '/temas/aplicativos.html');
    const link = tab.getByRole('link',{name:meetingPrintName,exact:true});
    assert.equal(await link.getAttribute('href'),'/apps/#buscar-apps-titulo');
    assert.match(await link.locator('xpath=..').innerText(), /Com JavaScript, filtre a lista e escolha “Imprimir seleção ou salvar em PDF”\. O PDF lista os aplicativos encontrados e seus endereços, não os valores das simulações/);
    await link.press('Enter');
    await tab.waitForURL(headingAnchor);
    const heading = tab.locator('h2#buscar-apps-titulo:target:focus');
    await heading.waitFor({state:'visible'});
    const measure = () => heading.evaluate(h => {
      const r=h.getBoundingClientRect();
      return {top:r.top,bottom:r.bottom,nav:document.querySelector('.pd-site-header').getBoundingClientRect().bottom,height:innerHeight};
    });
    const visible = b => b.top >= b.nav && b.bottom <= b.height;
    let b = await measure();
    for (let i=0; i<20 && !visible(b); i++) {
      await new Promise(resolve => setTimeout(resolve,50));
      b = await measure();
    }
    assert(visible(b), `imprimir aplicativos ${width}px (JS ${enabled}): ${JSON.stringify(b)}`);
    const first = enabled ? tab.locator('#app-query') : tab.locator('#buscar-apps noscript a[href="#catalogo-apps"]');
    await tab.keyboard.press('Tab');
    assert(await first.evaluate(el=>el===document.activeElement), 'primeiro Tab: '+(enabled?'filtro por nome':'catálogo sem JavaScript'));
    console.log(`${width}px: Home → tema → busca do catálogo para imprimir, foco visível e primeiro Tab (JS ${enabled})`);
  };
  await openMeetingPrint(page,true);
  const caseSearchLink = {name:'painel “Encontre a ferramenta para sua próxima etapa”', exact:true};
  await page.goto(noScriptCase);
  await page.locator('#caso-catalogo-sem-javascript:target').getByRole('link',caseSearchLink).press('Enter');
  await page.waitForURL(headingAnchor);
  assert.ok(await page.getByRole('searchbox',{name:'O que você quer fazer?',exact:true}).isVisible());
  assert.ok(await page.getByLabel('Objetivo',{exact:true}).isVisible());
  assert.equal(await page.locator('#buscar-apps noscript a').count(),0);
  await page.goto(origin+'/apps/#buscar-apps');
  assert.ok(await page.locator('#catalog-search-form .catalog-filter-intro').isVisible());
  assert.equal(await page.locator('#buscar-apps noscript a').count(),0);
  const finder = page.getByRole('searchbox', {name:'O que você quer fazer?'});
  const related = page.locator('#app-resource-results');
  const relatedLinks = related.getByRole('link');
  const appPaths = () => visibleCards.evaluateAll(cards => cards.map(card => card.getAttribute('href')));
  const resourcePaths = () => relatedLinks.evaluateAll(links => links.map(link => link.getAttribute('href')));
  for (const word of ['rentabilidade','  RENTABILIDÁDE  ','taxa da plataforma']) {
    await finder.fill(word);
    assert.deepEqual(await appPaths(),[roiPath],word);
    assert.match(await page.locator('#app-results').innerText(),/^1 de 16/);
    assert.ok(await related.isHidden());
  }
  await finder.fill('taxa');
  assert.deepEqual(await appPaths(),[roiPath, marketPath]);
  await finder.fill('temporada');
  assert.deepEqual(await appPaths(),[roiPath, '/apps/temporada-ou-anual/']);
  assert.deepEqual(await resourcePaths(),[dailyResource]);
  await finder.fill('Airbnb');
  assert.deepEqual(await appPaths(),[]);
  assert.deepEqual(await resourcePaths(),[dailyResource,bookingResource]);
  assert.match(await page.locator('#app-results').innerText(),/0 de 16.*2 recursos complementares/);
  assert.ok(await page.locator('#app-empty').isHidden());
  assert.ok(await page.locator('#app-only-result').isHidden());
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await related.getByRole('link',{name:/Calculadora de diária/}).press('Enter');
  await page.waitForURL(origin+dailyResource);
  assert.ok(await page.locator('#form-calculo').isVisible());
  await page.goto(origin+'/apps/?objetivo=planejar&busca=Booking#buscar-apps');
  assert.ok(await related.isHidden());
  assert.match(await page.locator('#app-results').innerText(),/recurso complementar em outro objetivo/);
  await page.getByRole('button',{name:'Buscar em todos os objetivos'}).press('Enter');
  assert.equal(await finder.inputValue(),'Booking');
  assert.ok(await finder.evaluate(el=>el===document.activeElement));
  assert.deepEqual(await resourcePaths(),[bookingResource]);
  await finder.press('Escape');
  assert.ok(await related.isHidden());
  assert.equal(await visibleCards.count(),16);
  await finder.fill('Booking');
  await related.getByRole('link',{name:'Novidades de Airbnb, Booking.com, Stays e Hostaway'}).press('Enter');
  await page.waitForURL(origin+bookingResource);
  assert.ok(await page.getByRole('heading',{name:'Novidades de Airbnb, Booking.com, Stays e Hostaway',exact:true}).isVisible());
  const lodgingGuide = '/blog/uma-ficha-tres-anuncios-imobiliarios.html#ficha-por-acomodacao';
  const preparingSearch = '/apps/?objetivo=preparar#buscar-apps';
  const discoverabilityCase = '/cases/rede-aplicativos-praia-digital.html#buscar-noites';
  const preset = '/apps/?objetivo=preparar&busca=pousada#buscar-apps';
  await page.goto(origin + discoverabilityCase);
  const internalExample = page.locator('section[aria-labelledby="buscar-noites"] p').filter({hasText:'Melhoria interna da Praia Digital.'});
  const publishedSearch = internalExample.getByRole('link',{name:'busca por “pousada” no catálogo',exact:true});
  assert.equal(await publishedSearch.getAttribute('href'), preset);
  assert.equal(await internalExample.getByRole('link',{name:'guia de ficha por acomodação',exact:true}).getAttribute('href'), lodgingGuide);
  assert.match(await internalExample.innerText(), /não retornava nenhum resultado.*Recursos complementares.*16 aplicativos.*não resultados de clientes/s);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await Promise.all([page.waitForURL(origin + preset), publishedSearch.press('Enter')]);
  assert.deepEqual(await appPaths(), []);
  assert.deepEqual(await resourcePaths(), [lodgingGuide], 'the official example opens the live-equivalent seeded result');
  await page.goto(origin + preparingSearch);
  for (const term of ['pousada', 'ficha por acomodação']) {
    await finder.fill(term);
    assert.equal(page.url(), origin + preparingSearch, 'the term remains local');
    assert.deepEqual(await appPaths(), [], 'the guide is not one of the 16 apps');
    assert.deepEqual(await resourcePaths(), [lodgingGuide], term);
    assert.match(await page.locator('#app-results').innerText(), /^0 de 16 aplicativos encontrados\. 1 recurso complementar encontrado\.$/);
    assert.ok(await page.locator('#app-empty').isHidden());
  }
  const lodgingResult = related.getByRole('link',{name:'Guia para pousadas e anfitriões',exact:true});
  await finder.focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  assert.equal(await lodgingResult.evaluate(link=>link===document.activeElement),true,'the guide is reachable from the search by keyboard');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.keyboard.press('Enter');
  await page.waitForURL(origin + lodgingGuide);
  await page.getByRole('heading',{name:'Pousadas: uma ficha por categoria de acomodação',exact:true}).and(page.locator('#ficha-por-acomodacao:target')).waitFor({state:'visible'});
  const allGoalsGuide = '/apps/guia-de-uso.html';
  for (const selected of ['', 'planejar', 'comparar', 'preparar', 'marketplaces']) {
    const directory = '/apps/' + (selected ? '?objetivo=' + selected : '') + '#buscar-apps';
    await page.goto(origin + directory);
    await finder.fill(selected === 'marketplaces' ? 'guia de uso' : 'guia prático');
    assert.equal(page.url(), origin + directory, 'the guide search remains local');
    assert.deepEqual(await appPaths(), [], 'the general guide does not change the 16-app catalog');
    assert.deepEqual(await resourcePaths(), [allGoalsGuide], 'general guide under ' + (selected || 'all goals'));
    assert.match(await page.locator('#app-results').innerText(), /^0 de 16 aplicativos encontrados\. 1 recurso complementar encontrado\.$/);
    assert.ok(await page.locator('#app-empty').isHidden());
  }
  await related.getByRole('link',{name:'Guia prático e checklists',exact:true}).press('Enter');
  await page.waitForURL(origin + allGoalsGuide);
  assert.ok(await page.locator('#comprar-titulo').isVisible());
  const inventoryLab = '/ia/marketplaces/piloto/';
  const marketplaceSearch = '/apps/?objetivo=marketplaces#buscar-apps';
  await page.goto(origin + marketplaceSearch);
  assert.deepEqual(await appPaths(), [marketPath], 'initial marketplace app is still listed');
  await finder.fill('estoque');
  assert.equal(page.url(), origin + marketplaceSearch, 'typing does not add the search term to the address');
  assert.deepEqual(await appPaths(), [], 'the lab is not one of the 16 apps');
  assert.deepEqual(await resourcePaths(), [inventoryLab]);
  assert.ok(await related.getByRole('link', {name:'Experimentar o Laboratório Estoque Vivo',exact:true}).isVisible());
  assert.match(await page.locator('#app-results').innerText(), /^0 de 16 aplicativos encontrados\. 1 recurso complementar encontrado\.$/);
  assert.ok(await page.locator('#app-empty').isHidden());
  assert.ok(await page.locator('#app-only-result').isHidden());
  await page.goto(origin + '/apps/?objetivo=marketplaces&busca=estoque#buscar-apps');
  assert.deepEqual(await appPaths(), []);
  assert.deepEqual(await resourcePaths(), [inventoryLab], 'a link that explicitly includes the term shows the same resource');
  await page.goto(origin+'/apps/#buscar-apps');
  const costPath = '/apps/custo-de-compra/';
  for (const term of ['ITBI', 'escritura', 'registro']) {
    await page.goto(origin + '/apps/?busca=' + term + '#buscar-apps');
    assert.deepEqual(await visibleCards.evaluateAll(cards => cards.map(card => card.pathname)), [costPath], term);
    const result = page.locator('#app-only-result');
    assert.ok(await result.isVisible(), term);
    await result.click();
    assert.equal(page.url(), new URL(costPath, origin).href, term);
  }
  await page.goto(origin + '/apps/#buscar-apps');
  const jump = page.getByRole('button', {name: 'Ir ao primeiro resultado'});
  assert.ok(await jump.isHidden());
  for (const term of ['SAC', 'Price']) {
    await page.locator('#app-query').fill(term);
    assert.deepEqual(await visibleCards.evaluateAll(cards => cards.map(card => card.pathname)), [
      '/apps/alugar-ou-comprar/', '/apps/calculadora-financiamento/'
    ], term);
    assert.ok(await page.locator('#app-only-result').isHidden());
    await jump.press('Enter');
    assert.equal(await page.locator(':focus').getAttribute('href'), '/apps/alugar-ou-comprar/');
    await page.keyboard.press('Tab');
    assert.equal(await page.locator(':focus').getAttribute('href'), '/apps/calculadora-financiamento/');
  }
  await page.locator('#app-clear').click();
  assert.equal(await visibleCards.count(), 16);
  await goal.selectOption('grupo-comparar');
  await page.locator('#app-query').fill('noites');
  await jump.click();
  assert.equal(await page.locator(':focus').getAttribute('href'), '/apps/simulador-roi-temporada/');
  assert.deepEqual(await visibleCards.evaluateAll(cards => cards.map(card => card.getAttribute('href'))), [
    '/apps/simulador-roi-temporada/', '/apps/temporada-ou-anual/'
  ]);
  await page.goto(origin + '/apps/?origem=reuniao&objetivo=planejar#buscar-apps');
  assert.equal(await goal.inputValue(), 'grupo-planejar');
  assert.equal(await visibleCards.count(), 6);
  await page.locator('#app-query').fill('entrada');
  const shared = new URL(page.url());
  assert.equal(shared.searchParams.get('objetivo'), 'planejar');
  assert.equal(shared.search.includes('entrada'), false);
  const recipient = await context.newPage();
  await recipient.goto(shared.href);
  assert.equal(await recipient.locator('.pd-catalog-group .card:visible').count(), 6);
  assert.equal(await recipient.locator('#app-query').inputValue(), '');
  await recipient.close();
  await goal.selectOption('grupo-marketplaces');
  assert.equal(new URL(page.url()).searchParams.get('objetivo'), 'marketplaces');
  await page.locator('#app-clear').click();
  assert.equal(new URL(page.url()).search, '?origem=reuniao');
  assert.equal(new URL(page.url()).hash, '#buscar-apps');
  await page.goto(origin + '/apps/?objetivo=desconhecido#buscar-apps');
  assert.equal(await visibleCards.count(), 16);
  // Recover from an empty search without losing the selected objective.
  await page.goto(origin + '/apps/?origem=guia&objetivo=planejar&busca=vistoria#buscar-apps');
  const keepGoal = page.getByRole('button', {name: 'Ver todos deste objetivo'});
  assert.equal(await visibleCards.count(), 0);
  await page.locator('#app-share-query').check();
  await keepGoal.press('Enter');
  assert.equal(await goal.inputValue(), 'grupo-planejar');
  assert.equal(await visibleCards.count(), 6);
  assert.equal(await page.locator('#app-query').inputValue(), '');
  assert.ok(await page.locator('#app-query').evaluate(el => el === document.activeElement));
  assert.equal(await page.locator('#app-share-query').isChecked(), false);
  assert.equal(new URL(page.url()).search, '?origem=guia&objetivo=planejar');
  assert.equal(new URL(page.url()).hash, '#buscar-apps');
  assert.ok(await keepGoal.isHidden());
  // Escape clears an incoming search and its sharing consent, preserving the goal.
  await page.goto(origin + '/apps/?origem=guia&objetivo=planejar&busca=entrada#buscar-apps');
  const search = page.locator('#app-query');
  assert.equal(await visibleCards.count(), 1);
  await page.locator('#app-share-query').check();
  await search.press('Escape');
  assert.equal(await search.inputValue(), '');
  assert.equal(await goal.inputValue(), 'grupo-planejar');
  assert.equal(await visibleCards.count(), 6);
  assert.equal(new URL(page.url()).search, '?origem=guia&objetivo=planejar');
  assert.equal(await page.locator('#app-share-query').isChecked(), false);
  assert.equal(await page.locator('#app-share-link').inputValue(), origin + '/apps/?objetivo=planejar#buscar-apps');
  assert.ok(await search.evaluate(el => el === document.activeElement));
  await search.press('Escape');
  assert.equal(await goal.inputValue(), 'grupo-planejar');
  await search.fill('ITBI');
  await search.dispatchEvent('keydown', {key: 'Escape', isComposing: true});
  assert.equal(await search.inputValue(), 'ITBI');
  assert.equal(await visibleCards.count(), 1);
  assert.equal(await page.locator('#app-only-result').getAttribute('href'), origin + costPath);
  // Copying the objective excludes search words and unrelated URL parameters.
  await page.goto(origin+'/apps/?objetivo=preparar&origem=reuniao#buscar-apps');
  await page.locator('#app-query').fill('vistoria');
  assert.equal(await visibleCards.count(),1);
  const sharedUrl=await page.locator('#app-share-link').inputValue();
  assert.equal(sharedUrl,origin+'/apps/?objetivo=preparar#buscar-apps');
  await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{document.body.dataset.copiedLink=text;}}}));
  await page.getByRole('button',{name:'Copiar link do objetivo'}).press('Enter');
  await page.locator('#app-copy-status').getByText(/Link copiado/).waitFor();
  assert.equal(await page.locator('body').getAttribute('data-copied-link'),sharedUrl);
  await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw new Error('Clipboard denied');}}}));
  await page.getByRole('button',{name:'Copiar link do objetivo'}).click();
  await page.locator('#app-copy-status').getByText(/Selecione e copie/).waitFor();
  assert.equal(await page.locator('#app-share-link').evaluate(el=>el===document.activeElement),true,'Manual copy remains available');
  // Stub deferred writes so late failure and concurrent copies use the real keyboard path.
  await page.evaluate(() => {
    const attempts = [];
    window.catalogClipboardAttempts = attempts;
    Object.defineProperty(navigator, 'clipboard', {configurable:true, value:{
      writeText: text => new Promise((resolve, reject) => attempts.push({text, resolve, reject})),
    }});
  });
  const copyLink = page.getByRole('button',{name:'Copiar link do objetivo',exact:true});
  const copyNotice = page.locator('#app-copy-status');
  await copyLink.press('Enter');
  await page.keyboard.press('Tab');
  const nextCard = visibleCards.first();
  assert(await nextCard.evaluate(el => el === document.activeElement), 'Tab advances normally while copying');
  await page.evaluate(() => window.catalogClipboardAttempts[0].reject(new Error('delayed denial')));
  await copyNotice.getByText(/Selecione e copie/).waitFor();
  assert(await nextCard.evaluate(el => el === document.activeElement), 'late denial does not pull focus back');
  await copyLink.press('Enter');
  await copyLink.press('Enter');
  assert.deepEqual(await page.evaluate(() => window.catalogClipboardAttempts.map(a => a.text)), [sharedUrl, sharedUrl, sharedUrl]);
  await page.evaluate(() => window.catalogClipboardAttempts[2].resolve());
  await copyNotice.getByText(/Link copiado/).waitFor();
  await page.evaluate(() => window.catalogClipboardAttempts[1].reject(new Error('stale denial for the same link')));
  assert.match(await copyNotice.innerText(), /^Link copiado/);
  assert(await copyLink.evaluate(el => el === document.activeElement));
  // A new local query can leave the same objective-only URL. Its old copy is still stale.
  await copyLink.press('Enter');
  await page.locator('#app-query').fill('vistoria nova');
  assert.equal(await page.locator('#app-share-link').inputValue(), sharedUrl);
  await page.evaluate(() => window.catalogClipboardAttempts[3].resolve());
  assert.equal(await copyNotice.innerText(), '');
  await page.locator('#app-query').fill('vistoria');
  const includeTerm = page.getByRole('checkbox',{name:'Incluir o termo da busca no link'});
  assert.equal(await includeTerm.isChecked(), false);
  await includeTerm.check();
  const filteredUrl = new URL(await page.locator('#app-share-link').inputValue());
  assert.equal(filteredUrl.searchParams.get('objetivo'), 'preparar');
  assert.equal(filteredUrl.searchParams.get('busca'), 'vistoria');
  assert.equal(filteredUrl.searchParams.has('origem'), false);
  await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async value=>{document.body.dataset.copiedLink=value;}}}));
  await page.getByRole('button',{name:'Copiar link da busca'}).press('Enter');
  await page.locator('#app-copy-status').getByText(/Link copiado/).waitFor();
  assert.equal(await page.locator('body').getAttribute('data-copied-link'),filteredUrl.href);
  await page.goto(filteredUrl.href);
  assert.equal(await page.locator('#app-query').inputValue(),'vistoria');
  assert.equal(await visibleCards.count(),1);
  assert.equal(await includeTerm.isChecked(),false);
  await page.locator('#app-query').fill('anúncio');
  await page.waitForURL(url => !url.searchParams.has('busca'));
  assert.equal(await includeTerm.isChecked(),false);
  await page.goto(filteredUrl.href);
  await page.locator('#app-clear').click();
  assert.equal(new URL(page.url()).search,'');
  assert.equal(await includeTerm.isDisabled(),true);
  await page.goto(sharedUrl);
  assert.equal(await visibleCards.count(),4,'The recipient sees all tools in the objective');
  assert.equal(await page.locator('#app-query').inputValue(),'','Search words are not transferred');
  await page.locator('#app-clear').click();
  assert.equal(await page.locator('#app-share-link').inputValue(),origin+'/apps/#buscar-apps');
  assert.equal(await page.locator('#app-copy-status').innerText(),'');
  await page.locator('#app-query').fill('ANÚNCIO');
  assert.equal(await visibleCards.count(),4,'Search matches the accented objective');
  await page.locator('#app-query').fill('shópee');
  assert.equal(await visibleCards.count(),1,'Search ignores case and accents');
  assert.match(await page.locator('#app-results').innerText(),/^1 de 16/);
  const onlyResult = page.locator('#app-only-result');
  assert.equal(await onlyResult.innerText(), 'Abrir Precificação Shopee e TikTok Shop');
  await onlyResult.focus();
  await Promise.all([
    page.waitForURL(origin + '/apps/calculadora-precificacao-shopee/'),
    onlyResult.press('Enter'),
  ]);
  await page.goto(origin + '/apps/?busca=sh%C3%B3pee#buscar-apps');
  assert.ok(await onlyResult.isVisible());
  const printButton = page.getByRole('button',{name:'Imprimir seleção ou salvar em PDF'});
  await page.evaluate(() => { window.print = () => { document.body.dataset.printRequested = 'yes'; }; });
  await printButton.press('Enter');
  assert.equal(await page.locator('body').getAttribute('data-print-requested'),'yes');
  await page.emulateMedia({media:'print'});
  assert.equal(await visibleCards.count(),1,'Only the filtered app is printed');
  assert.equal(await printButton.isVisible(),false);
  assert.equal(await page.locator('#app-results').isVisible(),true);
  assert.match(await visibleCards.first().evaluate(el=>getComputedStyle(el,'::after').content),/praia\.digital/);
  await page.emulateMedia({media:'screen'});
  await page.locator('#app-goal').selectOption('grupo-planejar');
  assert.equal(await printButton.isDisabled(),true);
  assert.equal(await visibleCards.count(),0,'Search and objective combine');
  assert.ok(await onlyResult.isHidden());
  assert.equal(await onlyResult.getAttribute('href'), null);
  assert.ok(await page.locator('#app-empty').isVisible());
  const broaden = page.getByRole('button',{name:'Buscar em todos os objetivos'});
  assert.ok(await broaden.isVisible());
  await broaden.press('Enter');
  assert.equal(await goal.inputValue(),'');
  assert.equal(await page.locator('#app-query').inputValue(),'shópee');
  assert.ok(await page.locator('#app-query').evaluate(el => el === document.activeElement));
  assert.equal(await visibleCards.count(),1);
  assert.equal(new URL(page.url()).searchParams.has('objetivo'),false);
  assert.equal(await printButton.isEnabled(),true);
  await page.locator('#app-query').fill('zzzinexistente');
  assert.ok(await page.locator('#app-empty').isVisible());
  assert.equal(await broaden.isVisible(),false);
  await page.locator('#app-query').press('Enter');
  assert.equal(new URL(page.url()).pathname,'/apps/','Enter does not submit or navigate');
  await page.locator('#app-clear').click();
  assert.equal(await visibleCards.count(),16);
  assert.equal(await page.locator('#app-query').evaluate(el=>el===document.activeElement),true);
  await page.emulateMedia({media:'print'});
  assert.equal(await visibleCards.count(),16,'Clearing the filters prints the full directory');
  assert.ok(await onlyResult.isHidden());
  await page.emulateMedia({media:'screen'});
  await page.locator('#app-goal').selectOption('grupo-planejar');
  assert.equal(await visibleCards.count(),6);
  const marketplaceNav = page.locator('#objetivos-apps a[href="#grupo-marketplaces"]');
  await page.locator('#app-query').fill('entrada');
  const originalUrl = page.url();
  for (const modifier of ['ctrlKey','metaKey','shiftKey','altKey']) {
    await marketplaceNav.evaluate((link,key)=>{
      document.addEventListener('click',event=>event.preventDefault(),{once:true});
      link.dispatchEvent(new MouseEvent('click',{[key]:true,bubbles:true,cancelable:true}));
    }, modifier);
    assert.equal(page.url(), originalUrl, modifier);
    assert.equal(await goal.inputValue(), 'grupo-planejar', modifier);
    assert.equal(await page.locator('#app-query').inputValue(), 'entrada', modifier);
  }
  await marketplaceNav.click();
  assert.equal(await visibleCards.count(),16,'Objective links restore hidden targets');
  const catalogUrl = origin + '/apps/';
  // A clean starting page is distinct from the local search entered after the native heading link.
  await page.goto(catalogUrl);
  const readStorage = (tab) => tab.evaluate(() => ({
    persistent: Object.entries(localStorage).sort(),
    session: Object.entries(sessionStorage).sort(),
  }));
  const beforeSearchStorage = await readStorage(page);
  const startingCatalogState = await page.evaluate(() => history.state);
  assert.equal(await finder.inputValue(), '');
  assert.equal(await visibleCards.count(), 16);
  const searchHeading = page.getByRole('link',{name:'Buscar ferramenta',exact:true});
  await searchHeading.press('Enter');
  const localSearchUrl = catalogUrl + '#buscar-apps-titulo';
  await page.waitForURL(localSearchUrl);
  const privateInitialTerm = 'SHÓPEE';
  const privateApp = '/apps/calculadora-precificacao-shopee/';
  await finder.fill(privateInitialTerm);
  assert.deepEqual(await appPaths(), [privateApp]);
  const editedCatalogState = await page.evaluate(() => history.state);
  await page.goBack();
  await page.waitForURL(catalogUrl);
  assert.equal(await finder.inputValue(), '', 'Back to the clean catalog must not keep the later private search');
  assert.equal(await goal.inputValue(), '');
  assert.equal(await visibleCards.count(), 16);
  await page.goForward();
  await page.waitForURL(localSearchUrl);
  assert.equal(await finder.inputValue(), privateInitialTerm);
  assert.deepEqual(await appPaths(), [privateApp]);
  assert.equal(new URL(page.url()).search, '');
  assert.equal(new URL(await page.locator('#app-share-link').inputValue()).searchParams.has('busca'), false);
  for (const state of [startingCatalogState, editedCatalogState]) {
    assert.deepEqual(Object.keys(state), ['pdAppCatalogEntry'], 'only an opaque key may be serialized');
    assert.equal(typeof state.pdAppCatalogEntry, 'string');
    assert(!state.pdAppCatalogEntry.includes(privateInitialTerm));
  }
  assert.notEqual(startingCatalogState.pdAppCatalogEntry, editedCatalogState.pdAppCatalogEntry);
  assert.deepEqual(await readStorage(page), beforeSearchStorage, 'private search does not write either browser storage');
  const expectedToolUrl = origin + privateApp;
  const urlState = raw => {
    if (raw === expectedToolUrl) return 'expected';
    if (!raw || raw === 'about:blank') return 'blank';
    try {
      const parsed = new URL(raw);
      if (parsed.origin !== origin) return 'other-origin';
      return parsed.pathname === privateApp ? 'unexpected-url-suffix' : 'other-path';
    } catch { return 'invalid-url'; }
  };
  const navigation = [];
  const record = (request, status) => {
    if (!request.isNavigationRequest() || navigation.length >= 8) return;
    // Navigation requests may precede creation of their Frame object.
    try { if (request.frame().parentFrame()) return; } catch {}
    navigation.push([urlState(request.url()), status]);
  };
  const onResponse = response => record(response.request(), response.status());
  const onRequestFailed = request => record(request, 'request-failed');
  context.on('response', onResponse);
  context.on('requestfailed', onRequestFailed);
  let toolTab;
  try {
    [toolTab] = await Promise.all([
      context.waitForEvent('page'),
      onlyResult.click({modifiers:['Control']}),
    ]);
    // Assert the actual document, not the window load event for unrelated assets.
    await toolTab.waitForURL(expectedToolUrl, {waitUntil:'commit'});
    await toolTab.getByRole('heading', {
      name:'Calculadora de Precificação — Shopee & TikTok Shop', exact:true, level:1,
    }).waitFor({state:'visible'});
  } catch {
    throw new Error(`${width}px: Ctrl+click did not reach the Shopee calculator; popup=${toolTab ? urlState(toolTab.url()) : 'not-observed'}; source=${page.url() === localSearchUrl ? 'unchanged' : 'changed'}; document requests=${JSON.stringify(navigation)}`);
  } finally {
    context.off('response', onResponse);
    context.off('requestfailed', onRequestFailed);
  }
  try {
    assert.notEqual(toolTab, page);
    assert.equal(page.url(), localSearchUrl, 'native Ctrl+click preserves the original catalog tab');
    assert.equal(toolTab.url(), expectedToolUrl, 'opened calculator keeps its exact URL');
    assert.equal(new URL(toolTab.url()).search, '');
    const recipientState = await toolTab.evaluate(() => JSON.stringify(history.state));
    assert(!recipientState?.includes(privateInitialTerm));
    assert(!JSON.stringify(await readStorage(toolTab)).includes(privateInitialTerm));
  } finally { await toolTab.close(); }
  await page.bringToFront();
  assert.equal(page.url(), localSearchUrl);
  assert.equal(await finder.inputValue(), privateInitialTerm);
  assert.deepEqual(await appPaths(), [privateApp]);
  console.log(`${width}px: Back/Forward separa o catálogo inicial da busca local, sem termo transferido à nova aba`);
  // A regular search-heading anchor keeps the explicit URL intact, including an incoming search.
  // Back must still use the explicit URL, and Forward
  // must restore the subsequent private edit without putting it in the address.
  const sharedHeadingSearch = catalogUrl + '?objetivo=planejar&busca=entrada#buscar-apps';
  const editedHeadingSearch = catalogUrl + '?objetivo=planejar#buscar-apps-titulo';
  await page.goto(sharedHeadingSearch);
  assert.equal(await finder.inputValue(), 'entrada');
  await page.getByRole('link',{name:'Buscar ferramenta',exact:true}).press('Enter');
  await page.waitForURL(catalogUrl + '?objetivo=planejar&busca=entrada#buscar-apps-titulo');
  const headingPrivateTerm = 'financiamento';
  await finder.fill(headingPrivateTerm);
  await page.waitForURL(editedHeadingSearch);
  assert.deepEqual(await appPaths(), ['/apps/calculadora-financiamento/']);
  await page.goBack();
  await page.waitForURL(sharedHeadingSearch);
  assert.equal(await finder.inputValue(), 'entrada');
  assert.equal(await visibleCards.count(), 1);
  await page.goForward();
  await page.waitForURL(editedHeadingSearch);
  assert.equal(await finder.inputValue(), headingPrivateTerm);
  assert.deepEqual(await appPaths(), ['/apps/calculadora-financiamento/']);
  assert.equal(new URL(await page.locator('#app-share-link').inputValue()).searchParams.has('busca'), false);
  assert.equal(await page.evaluate(term => JSON.stringify(history.state).includes(term), headingPrivateTerm), false);
  await finder.press('Escape');
  assert.equal(await finder.inputValue(), '');
  await page.goBack();
  assert.equal(await finder.inputValue(), 'entrada');
  await page.goForward();
  await page.waitForURL(editedHeadingSearch);
  assert.equal(await finder.inputValue(), '');

  const marketAnchor = catalogUrl + '#grupo-marketplaces';
  const privateTerm = 'ENTRÁDA';
  for (const shared of [false, true]) {
    const prior = catalogUrl + '?objetivo=planejar' + (shared ? '&busca=entrada' : '') + '#buscar-apps';
    await page.goto(prior);
    if (!shared) await finder.fill(privateTerm);
    await page.waitForFunction(() => document.getElementById('app-goal').value === 'grupo-planejar');
    assert.equal(await visibleCards.count(), 1);
    await marketplaceNav.press('Enter');
    await page.waitForURL(marketAnchor);
    assert.equal(await visibleCards.count(), 16);
    assert.equal(await page.locator(':focus').getAttribute('id'), 'grupo-marketplaces');
    await page.goBack();
    await page.waitForURL(prior);
    assert.equal(await goal.inputValue(), 'grupo-planejar');
    assert.equal(await finder.inputValue(), shared ? 'entrada' : privateTerm);
    assert.equal(await visibleCards.count(), 1);
    assert.equal(new URL(await page.locator('#app-share-link').inputValue()).searchParams.has('busca'), false);
    assert.equal(await page.evaluate(term => JSON.stringify(history.state).includes(term), privateTerm), false);
    assert.equal(new URL(page.url()).searchParams.has('busca'), shared);
    await page.goForward();
    await page.waitForURL(marketAnchor);
    assert.equal(await goal.inputValue(), '');
    assert.equal(await finder.inputValue(), '');
    assert.equal(await visibleCards.count(), 16);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  }
  // Changing the selector from a different group must produce a reloadable URL
  // without transferring focus away from the current control.
  await page.goto(marketAnchor);
  await goal.focus();
  await goal.selectOption('grupo-planejar');
  const changedObjective = catalogUrl + '?objetivo=planejar#buscar-apps';
  await page.waitForURL(changedObjective);
  assert.equal(await page.locator(':focus').getAttribute('id'), 'app-goal');
  assert.equal(await visibleCards.count(), 6);
  await page.reload();
  await page.waitForURL(changedObjective);
  await page.locator('#catalog-search-form').waitFor({state:'visible'});
  assert.equal(await goal.inputValue(), 'grupo-planejar');
  assert.equal(await visibleCards.count(), 6);

  // Re-opening the already selected fragment is a new unfiltered view only
  // if the user had applied compatible filters; Back restores the local view.
  await page.goto(marketAnchor);
  await goal.selectOption('grupo-marketplaces');
  const privateMarketplaceTerm = 'SHÓPEE';
  await finder.fill(privateMarketplaceTerm);
  const sameFragmentFiltered = catalogUrl + '?objetivo=marketplaces#grupo-marketplaces';
  assert.equal(page.url(), sameFragmentFiltered);
  assert.equal(await visibleCards.count(), 1);
  await marketplaceNav.press('Enter');
  await page.waitForURL(marketAnchor);
  assert.equal(await goal.inputValue(), '');
  assert.equal(await finder.inputValue(), '');
  assert.equal(await visibleCards.count(), 16);
  assert.equal(await page.locator(':focus').getAttribute('id'), 'grupo-marketplaces');
  const groupHistoryLength = await page.evaluate(() => history.length);
  await marketplaceNav.press('Enter');
  assert.equal(await page.evaluate(() => history.length), groupHistoryLength, 'reopening an unfiltered group does not add a duplicate history entry');
  await page.goBack();
  await page.waitForURL(sameFragmentFiltered);
  assert.equal(await goal.inputValue(), 'grupo-marketplaces');
  assert.equal(await finder.inputValue(), privateMarketplaceTerm);
  assert.equal(await visibleCards.count(), 1);
  assert.equal(await page.evaluate(term => JSON.stringify(history.state).includes(term), privateMarketplaceTerm), false);
  assert.equal(new URL(await page.locator('#app-share-link').inputValue()).searchParams.has('busca'), false);
  await page.goForward();
  await page.waitForURL(marketAnchor);
  assert.equal(await goal.inputValue(), '');
  assert.equal(await finder.inputValue(), '');
  assert.equal(await visibleCards.count(), 16);
  await page.goto(origin + '/apps/?origem=guia&objetivo=planejar&busca=entrada#grupo-marketplaces');
  await page.locator('#grupo-marketplaces').waitFor({state:'visible'});
  assert.equal(await visibleCards.count(),16,'Direct conflicting group fragments still reveal the heading');
  assert.equal(new URL(page.url()).search,'?origem=guia');
  assert.equal(new URL(page.url()).hash,'#grupo-marketplaces');
  await page.goto(origin + '/apps/?origem=guia&objetivo=planejar&busca=entrada#grupo-planejar');
  assert.equal(await visibleCards.count(),1,'Matching direct group fragments keep the intentional filter');
  assert.equal(await goal.inputValue(),'grupo-planejar');
  assert.equal(await page.locator('#app-query').inputValue(),'entrada');
  await page.locator('#app-query').fill('<img src=x onerror=alert(1)>');
  assert.equal(await visibleCards.count(),0);
  assert.equal(await page.locator('#app-results img').count(),0,'Search stays text only');
  await page.locator('#app-clear').click();
  const links = await page.locator('.pd-catalog-group .card').evaluateAll(nodes => nodes.map(card => ({
    link: card.getAttribute('href'),
    group: card.closest('.pd-catalog-group').getAttribute('aria-labelledby'),
  })));
  const overflow=async()=>{
    const spill=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,elements:[...document.querySelectorAll('body *')].filter(el=>{const b=el.getBoundingClientRect();return b.width>0&&(b.left< -1||b.right>innerWidth+1)&&getComputedStyle(el).position!=='absolute';}).slice(0,8).map(el=>({tag:el.tagName,id:el.id,cls:el.className,width:el.getBoundingClientRect().width}))}));
    if(spill.scroll>width+1){problems.push({url:page.url(),...spill});console.log(JSON.stringify(problems.at(-1)));}
  };
  await overflow();
  await page.screenshot({path:`/tmp/praia-catalog-${width}.png`,fullPage:true});
  for (const {link, group} of links) {
    await page.goto(origin+link);
    if (link === '/apps/planejador-entrada/') {
      const breadcrumb = page.getByRole('navigation', {name:'Navegação dos aplicativos', exact:true});
      const taskRoutes = breadcrumb.getByRole('link', {name:'Roteiros de análise', exact:true});
      assert.equal(await taskRoutes.getAttribute('href'), routesPath);
      await taskRoutes.press('Enter');
      await page.waitForURL(origin + routesPath);
      const routes = page.locator('#jornadas-apps:target');
      await routes.getByRole('heading', {name:'Combine os apps e avance na sua decisão', exact:true}).waitFor({state:'visible'});
      assert.equal(await routes.locator('.app-steps').count(),4);
      await page.goBack();
      await page.waitForURL(origin + link);
    }
    const shortcut = page.getByRole('link', {name: 'Ver aplicativos relacionados', exact: true});
    assert.ok(await shortcut.isVisible(), link);
    assert.ok((await shortcut.boundingBox()).height >= 44, link);
    await shortcut.press('Enter');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'pd-network-title', link);
    assert.equal(await page.locator('.pd-workflow h3').count(),1,link);
    assert.equal(await page.locator('.pd-workflow dd').count(),2,link);
    assert.ok(await page.locator('.pd-workflow').isVisible(),link);
    if(link==='/apps/revisor-anuncios/' && process.env.HOMEPAGE_QA_OUTPUT){
      fs.mkdirSync(process.env.HOMEPAGE_QA_OUTPUT,{recursive:true});
      await page.locator('.pd-workflow').screenshot({path:path.join(process.env.HOMEPAGE_QA_OUTPUT,`app-guidance-${width}.png`)});
    }
    const menu=page.locator('.pd-network details');
    await menu.locator('summary').click();
    assert.equal(await menu.locator('li').count(),15,link);
    await overflow();
    assert.ok(await page.locator('.pd-network a[href="/apps/"]').isVisible(), link);
    const footerRoutes = page.locator('.pd-network').getByRole('link', {name:'Roteiros por tarefa', exact:true});
    assert.equal(await footerRoutes.getAttribute('href'), routesPath, link);
    if (link === '/apps/oficina-ia-imobiliaria/') {
      await footerRoutes.press('Enter');
      await page.waitForURL(origin + routesPath);
      await page.locator('#jornadas-apps:target .app-steps').first().waitFor({state:'visible'});
      await page.goBack({waitUntil:'domcontentloaded'});
      assert.equal(new URL(page.url()).pathname, link);
    }
    const objective = group.slice('grupo-'.length);
    await page.locator(`.pd-network a[href="/apps/?objetivo=${objective}#${group}"]`).press('Enter');
    await page.waitForURL(origin + '/apps/?objetivo=' + objective + '#' + group);
    await page.waitForFunction(expected => document.getElementById('app-goal')?.value === expected, group);
    assert.equal(new URL(page.url()).hash, '#' + group);
    assert.equal(await goal.inputValue(), group);
    assert.equal(await page.locator('.pd-catalog-group:visible').count(), 1);
    assert.ok(await page.locator('#' + group).isVisible());
  }
  // The checklist works by keyboard and label, with a single live canonical.
  const checklistPath = '/assets/ferramentas/checklist-automatizacao-corretores-litoral-2026.html';
  await page.getByRole('link', {name: 'checklist de automação para corretores'}).click();
  assert.equal(new URL(page.url()).pathname, checklistPath);
  assert.deepEqual(await page.locator('link[rel="canonical"]').evaluateAll(nodes => nodes.map(n => n.href)), [origin + checklistPath]);
  const firstTask = page.getByRole('checkbox', {name: /Conferi os dados do imóvel/});
  assert.equal(await page.getByRole('checkbox').count(), 16);
  await firstTask.focus();
  await firstTask.press('Space');
  assert.equal(await page.locator('#progress').textContent(), '1 de 16 pontos conferidos');
  await page.getByText(/Conferi os dados do imóvel com a fonte/, {exact: false}).click();
  assert.equal(await page.locator('#progress').textContent(), '0 de 16 pontos conferidos');
  await overflow();
  await page.getByRole('link', {name: 'Revisor de anúncios', exact: true}).click();
  assert.equal(new URL(page.url()).pathname, '/apps/revisor-anuncios/');
  const accommodationPath = '/apps/revisor-anuncios/#conferencia-hospedagem';
  await page.goto(origin + '/apps/?objetivo=preparar#grupo-preparar');
  await page.waitForFunction(() => document.getElementById('app-goal')?.value === 'grupo-preparar');
  const preparation = page.locator('.pd-catalog-group[aria-labelledby="grupo-preparar"]');
  const accommodation = preparation.getByRole('link', { name: 'abra a conferência por acomodação no Revisor', exact: true });
  assert.equal(await page.locator('a[href="' + accommodationPath + '"]').count(), 1);
  assert.equal(await accommodation.getAttribute('href'), accommodationPath);
  await accommodation.press('Enter');
  await page.waitForURL(origin + accommodationPath);
  const accommodationSection = page.locator('#conferencia-hospedagem:target');
  await accommodationSection.getByRole('heading', { name: 'Conferência por acomodação', exact: true }).waitFor({ state: 'visible' });
  assert.ok(await accommodationSection.getByLabel('Primeiro canal e fonte consultada', { exact: true }).isVisible());
  await page.goto(origin + '/apps/');
  const dailyPath='/ferramentas/calculadora-diaria-ideal-airbnb-2026.html';
  const dailyCard=page.getByRole('navigation',{name:'Outros recursos'}).getByRole('link',{name:/Calculadora de diária de temporada/});
  await dailyCard.press('Enter');
  assert.equal(new URL(page.url()).pathname,dailyPath);
  assert.equal(new URL(page.url()).hash,'#form-calculo');
  assert.ok(await page.locator('#form-calculo').isVisible());
  await overflow();
  const nextSteps=page.getByRole('navigation',{name:'Compare o próximo cenário da temporada'});
  assert.match(await nextSteps.innerText(), /Exercício fictício:.*12 noites reservadas.*quatro estadias de três noites.*seis estadias de duas/s);
  assert.match(await nextSteps.innerText(), /Custos operacionais anuais.*sem contá-las de novo.*Diária média — ADR.*não some a taxa de limpeza.*manualmente.*não como receita recebida/s);
  assert.ok(await page.getByLabel('Custo de limpeza por reserva (R$)',{exact:true}).isVisible());
  for(const [ordinal,[name,target]] of [
    [/Projetar receita/, '/apps/simulador-roi-temporada/'],
    [/Comparar temporada/, '/apps/temporada-ou-anual/'],
    [/Voltar ao catálogo/, '/apps/'],
  ].entries()){
    if(ordinal>0){
      const response=await page.goto(origin+dailyPath+'#form-calculo');
      assert.equal(response?.status(),200,dailyPath);
    }
    await nextSteps.getByRole('link',{name}).press('Enter');
    assert.equal(new URL(page.url()).pathname,target);
    assert.ok(await page.locator('h1').isVisible(), target);
    if(ordinal===0){
      assert.ok(await page.getByLabel('Custos operacionais anuais (R$)',{exact:true}).isVisible());
      assert.ok(await page.getByLabel('Diária média — ADR (R$)',{exact:true}).isVisible());
      assert.match(await page.locator('#adr-help').innerText(), /sem somar uma taxa de limpeza cobrada à parte/);
      await page.locator('#roi-form button[type="submit"]:enabled').waitFor();
      // A real numeric edit is committed on blur when Enter moves focus.
      const adr=page.locator('#adr'), principal=page.locator('#valor'), r=page.locator('#result');
      await adr.evaluate(el=>{
        el.dataset.commits='0';
        el.addEventListener('change',()=>{el.dataset.commits=String(Number(el.dataset.commits)+1);});
      });
      const editAdr=async(number,expected)=>{
        await adr.focus();
        await adr.press('End');await adr.press('Backspace');await adr.pressSequentially(number);
        assert.equal(await adr.inputValue(),expected);
      };
      await editAdr('5','755');
      const countBefore=await adr.getAttribute('data-commits');
      await adr.press('Enter');
      assert.equal(Number(await adr.getAttribute('data-commits')),Number(countBefore)+1);
      assert.ok(await r.isVisible());
      assert.equal(await page.locator('#roi-result-title:focus').count(),1);
      assert.match(await page.locator('#rLiq').innerText(),/19\.190,66/);
      assert.match(await page.locator('#roi-status').innerText(),/Cálculo concluído/);
      await principal.fill('');
      await editAdr('6','756');
      const countBeforeError=await adr.getAttribute('data-commits');
      await adr.press('Enter');
      assert.equal(Number(await adr.getAttribute('data-commits')),Number(countBeforeError)+1);
      assert.ok(await r.isHidden());
      assert.equal(await page.locator('#valor:focus[aria-invalid="true"]').count(),1);
      assert.notEqual(await page.locator('#valor-error').textContent(),'');
      assert.match(await page.locator('#roi-status').innerText(),/Revise os campos/);
      await principal.fill('595000');
      await page.getByRole('button',{name:'Calcular rentabilidade',exact:true}).click();
      assert.match(await page.locator('#rLiq').innerText(),/19\.269,67/);
      await page.locator('#cidade').selectOption('Bertioga');
      assert.ok(await r.isHidden());
      assert.match(await page.locator('#roi-status').innerText(),/Premissas alteradas/);
      assert.equal(await adr.inputValue(),'756');
      console.log(`ROI Enter preserves rendered result and first invalid message across blur at ${width}px`);
    }
  }
  await context.close();
  const noJs=await browser.newContext({javaScriptEnabled:false,viewport:{width,height:900}});
  await noJs.route('**/*',routeSite);
  const plain=await noJs.newPage();
  await evidenceJourneyFromHome(plain, false);
  await assertHectareExercise(plain,false);
  await assertSplitGroupCase(plain);
  await plain.goto(origin + '/temas/aplicativos.html');
  await plain.getByRole('link',{name:'Abrir catálogo de aplicativos',exact:true}).press('Enter');
  await plain.waitForURL(origin + '/apps/');
  await plain.getByRole('link',{name:'Buscar ferramenta',exact:true}).press('Enter');
  await plain.waitForURL(origin + '/apps/#buscar-apps-titulo');
  const fallback = plain.locator('#buscar-apps noscript a[href="#catalogo-apps"]');
  assert.ok(await fallback.isVisible());
  assert.match(await fallback.innerText(), /ver os 16 aplicativos por objetivo/);
  assert.ok(await plain.locator('#catalog-search-form .catalog-filter-intro').isHidden());
  await plain.keyboard.press('Tab');
  assert.equal(await fallback.evaluate(a=>document.activeElement===a),true,'Fallback follows the search heading by keyboard');
  await plain.keyboard.press('Enter');
  await plain.waitForURL(origin + '/apps/#catalogo-apps');
  assert.equal(await plain.locator('main#catalogo-apps:target:focus').count(),1);
  assert.equal(await plain.locator('.pd-catalog-group .card:visible').count(),16);
  assert.ok(await plain.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await openMeetingPrint(plain,false);
  await plain.goto(noScriptCase);
  await plain.locator('#caso-catalogo-sem-javascript:target').getByRole('link',caseSearchLink).press('Enter');
  await plain.waitForURL(headingAnchor);
  assert.ok(await plain.locator('#catalog-search-form').isHidden());
  const viaCaseFallback = plain.locator('#buscar-apps noscript a[href="#catalogo-apps"]');
  assert.ok(await viaCaseFallback.isVisible());
  await viaCaseFallback.press('Enter');
  await plain.waitForURL(origin + '/apps/#catalogo-apps');
  assert.equal(await plain.locator('.pd-catalog-group .card:visible').count(),16);
  assert.ok(await plain.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await plain.goto(origin+'/apps/?busca=Airbnb#buscar-apps');
  assert.equal(await plain.locator('.pd-catalog-group .card:visible').count(),16);
  assert.ok(await plain.locator('#catalog-search-form').isHidden());
  const plainPrior = plain.url();
  const plainMarket = plain.locator('#objetivos-apps a[href="#grupo-marketplaces"]');
  await Promise.all([plain.waitForURL(origin+'/apps/?busca=Airbnb#grupo-marketplaces'), plainMarket.press('Enter')]);
  assert.equal(await plain.locator('#grupo-marketplaces:target').count(), 1);
  assert.equal(await plain.locator('.pd-catalog-group .card:visible').count(), 16);
  await plain.goBack();
  await plain.waitForURL(plainPrior);
  assert.ok(await plain.getByRole('navigation',{name:'Outros recursos'}).getByRole('link',{name:/Calculadora de diária de temporada para Airbnb/}).isVisible());
  assert.ok(await plain.getByRole('link',{name:'Novidades de Airbnb, Booking.com, Stays e Hostaway',exact:true}).isVisible());
  const plainLodgingGuide = plain.getByRole('navigation',{name:'Outros recursos'}).getByRole('link',{name:/Guia para pousadas e anfitriões/});
  assert.equal(await plainLodgingGuide.getAttribute('href'), lodgingGuide);
  await plainLodgingGuide.press('Enter');
  await plain.waitForURL(origin + lodgingGuide);
  await plain.getByRole('heading',{name:'Pousadas: uma ficha por categoria de acomodação',exact:true}).and(plain.locator('#ficha-por-acomodacao:target')).waitFor({state:'visible'});
  if(width===360) await plain.setViewportSize({width:320,height:900});
  await plain.goto(origin + discoverabilityCase);
  const publishedGuide = plain.locator('section[aria-labelledby="buscar-noites"] p').filter({hasText:'Melhoria interna da Praia Digital.'}).getByRole('link',{name:'guia de ficha por acomodação',exact:true});
  assert.ok(await plain.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await Promise.all([plain.waitForURL(origin + lodgingGuide), publishedGuide.press('Enter')]);
  await plain.locator('#ficha-por-acomodacao:target').waitFor({state:'visible'});
  await plain.goto(origin+'/apps/');
  await plain.locator('#objetivos-apps a[href="#grupo-comparar"]').press('Enter');
  await plain.waitForURL(origin+'/apps/#grupo-comparar');
  assert.equal(await plain.locator('.pd-catalog-group .card:visible').count(),16);
  await assertSeasonRoute(plain, false);
  if (plain.viewportSize().width===320) {
    await plain.goBack();
    await plain.waitForURL(origin+'/apps/#grupo-comparar');
    await assertSeasonRoute(plain, false);
  }
  await plain.goto(origin+'/apps/');
  await plain.locator('#objetivos-apps a[href="#grupo-preparar"]').press('Enter');
  await plain.waitForURL(origin+'/apps/#grupo-preparar');
  await assertChecklistResume(plain);
  assert.ok(await plain.locator('#visit-startup').isVisible());
  assert.ok(await plain.locator('#visit-next').isHidden());
  await plain.goto(origin+roiPath);
  assert.ok(await plain.getByRole('button',{name:'Calcular rentabilidade',exact:true}).isDisabled());
  const roiNoScript=plain.locator('main noscript p');
  assert.ok(await roiNoScript.isVisible());
  assert.match(await roiNoScript.innerText(),/Ative o JavaScript para calcular/);
  assert.ok(await plain.locator('#result').isHidden());
  await noJs.close();
  console.log(`Catalog, 16 return journeys and seasonal paths passed at ${width}px`);

  for (const activeJs of [true, false]) {
    const exerciseContext = await browser.newContext({
      javaScriptEnabled:activeJs,
      viewport:{width:!activeJs && width===360 ? 320 : width,height:900},
      serviceWorkers:'block',
    });
    try {
      await exerciseContext.route('**/*',routeSite);
      await assertContributionExample(await exerciseContext.newPage(), activeJs);
    } finally {
      await exerciseContext.close();
    }
  }
}assert.deepEqual(problems,[],'All app pages must fit the viewport');}
finally{await browser.close();}})().catch(error=>{console.error(error);process.exit(1);});

