const fs=require('node:fs');const path=require('node:path');const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {screenshot}=require('./screenshot.cjs');
(async()=>{const browser=await chromium.launch({headless:true});const root=path.resolve(__dirname,'..');const output=path.join(process.env.RUNNER_TEMP||'/tmp','service-promotion-qa');fs.mkdirSync(output,{recursive:true});
try{for(const width of [390,1280]){const context=await browser.newContext({viewport:{width,height:900}});
await context.route('**/*',async route=>{const url=new URL(route.request().url());if(route.request().method()!=='GET')throw Error('Unexpected mutation');if(url.hostname!=='praia.digital')return route.abort();const file=path.resolve(root,'.'+url.pathname);if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return route.abort();return route.fulfill({body:fs.readFileSync(file),contentType:file.endsWith('.js')?'application/javascript':file.endsWith('.css')?'text/css':'text/html'});});
const journey=await context.newPage();
await journey.goto('https://praia.digital/index.html');
await journey.locator('.topic-card[href="/temas/airbnb-e-temporada.html"]').press('Enter');
await journey.waitForURL('**/temas/airbnb-e-temporada.html');
await journey.getByRole('link',{name:'Ver escopo e entregas',exact:true}).press('Enter');
await journey.waitForURL('**/servicos/anuncios-airbnb-booking.html');
assert.match(await journey.locator('#investimento').innerText(), /R\$ 499,00/);
assert.match(await journey.locator('#investimento').innerText(), /R\$ 998,00/);
const free=journey.getByRole('link',{name:'Simular a diária gratuitamente →',exact:true});
await free.press('Enter');
await journey.waitForURL('**/ferramentas/calculadora-diaria-ideal-airbnb-2026.html');
assert.match(await journey.locator('h1').innerText(),/Calculadora de Diária Ideal/);
await journey.goBack();
await journey.getByRole('link',{name:'Veja como funciona a cobrança da precificação contínua',exact:true}).press('Enter');
await journey.waitForURL('**/anfitrioes/central-priceplabs.html#cobranca-precificacao');
const charging=journey.locator('#cobranca-precificacao');
assert.match(await charging.innerText(), /5% somente sobre o valor das diárias efetivamente alugadas/);
assert.match(await charging.innerText(), /Taxa de limpeza e cobranças fixas ficam fora da base/);
assert.match(await charging.innerText(), /Esse mecanismo do Airbnb não se aplica ao Booking/);
assert.equal(await charging.getByRole('link',{name:'Veja as regras de cotas do Airbnb'}).getAttribute('href'),'https://www.airbnb.com.br/help/article/3389');
await charging.getByRole('link',{name:'serviço avulso de criação ou edição de anúncios'}).press('Enter');
await journey.waitForURL('**/servicos/anuncios-airbnb-booking.html#investimento');
await journey.close();
const turnover=await context.newPage();
await turnover.goto('https://praia.digital/anfitrioes/central-airbnb.html');
const tutorials = turnover.locator('#gratuitos article').filter({has:turnover.getByRole('heading',{name:'Tutoriais para anfitriões',exact:true})});
for (const [label,href] of [
 ['Como receber alertas da Defesa Civil pelo CEP do imóvel','/blog/alertas-defesa-civil-cep-imovel-temporada-litoral.html'],
 ['Como ler o boletim de balneabilidade da CETESB','/blog/balneabilidade-litoral-paulista-como-consultar-cetesb.html'],
]) {
 const link=tutorials.getByRole('link',{name:label,exact:true});
 assert.equal(await link.count(),1);
 assert.equal(await link.getAttribute('href'),href);
}
await turnover.getByRole('link',{name:'Planejar intervalo entre reservas →',exact:true}).press('Enter');
await turnover.waitForURL('**/anfitrioes/checklists-anfitrioes.html#intervalo-entre-reservas');
assert.match(await turnover.locator('#turnover-title').innerText(),/intervalo entre reservas/i);
assert.equal(await turnover.locator('.task-list input[type=checkbox]').count(),33);
const cleanup=turnover.getByRole('checkbox',{name:/Informar onde deixar os sacos/});
await turnover.evaluate(()=>localStorage.setItem('praiaDigitalChecklistAnfitriaoV2',JSON.stringify(Array.from({length:32},(_,index)=>index===0||index===31))));
await turnover.reload();
assert.equal(await turnover.locator('.task-list input[type=checkbox]').first().isChecked(),true);
assert.equal(await turnover.getByRole('checkbox',{name:/Atualizar o controle de operação/}).isChecked(),true);
assert.equal(await cleanup.isChecked(),false);
await cleanup.press('Space');
assert.equal(await cleanup.isChecked(),true);
assert.equal(await turnover.locator('#progress-text').textContent(),'3 de 33 tarefas');
assert.equal(await turnover.getByRole('link',{name:'cronograma de coleta da Prefeitura'}).getAttribute('href'),'https://www.ubatuba.sp.gov.br/noticias/coletalixotemporada27');
const calculator=turnover.getByRole('button',{name:'Calcular intervalo',exact:true});
const example=turnover.getByRole('button',{name:'Preencher exemplo',exact:true});
const answer=turnover.locator('#turnover-result');
const alert=turnover.locator('#turnover-error');
const arrival=turnover.getByLabel('Horário do próximo check-in');
const clean=turnover.getByLabel('Limpeza (min)',{exact:true});
await calculator.press('Enter');
assert.match(await alert.innerText(), /check-out/);
await example.press('Enter'); await calculator.press('Enter');
assert.match(await answer.innerText(), /Sobram 1 h/);
assert.match(await answer.innerText(), /12:00/);
assert.equal(await answer.evaluate(el=>el===document.activeElement),true);
await arrival.fill('14:00');
assert.equal(await answer.isVisible(),false);
await calculator.press('Enter');
assert.match(await answer.innerText(), /sem folga extra/);
assert.match(await answer.innerText(), /11:00/);
await arrival.fill('13:30'); await calculator.press('Enter');
assert.match(await answer.innerText(), /Faltam 30 min/);
assert.doesNotMatch(await answer.innerText(), /Último horário/);
for(const time of ['11:00','00:30']) {
 await arrival.fill(time); await calculator.press('Enter');
 assert.match(await alert.innerText(), /no mesmo dia/);
 assert.equal(await answer.isVisible(),false);
 assert.equal(await arrival.getAttribute('aria-invalid'),'true');
}
await example.press('Enter'); await clean.fill('1.5'); await calculator.press('Enter');
assert.match(await alert.innerText(), /número inteiro/);
assert.equal(await clean.getAttribute('aria-invalid'),'true');
await clean.fill('1441'); await calculator.press('Enter');
assert.match(await alert.innerText(), /1440 minutos/);
await turnover.getByLabel('Horário de check-out',{exact:true}).fill('23:58');
await arrival.fill('23:59');
await clean.fill('1');
await turnover.getByLabel('Vistoria e reposição (min)',{exact:true}).fill('0');
await turnover.getByLabel('Margem para imprevistos (min)',{exact:true}).fill('0');
await calculator.press('Enter');
assert.match(await answer.innerText(), /Janela: 1 min/);
assert.match(await answer.innerText(), /23:58/);
await example.press('Enter'); await calculator.press('Enter');
assert.match(await answer.innerText(), /Sobram 1 h/);
assert.equal(await alert.textContent(),'');
assert.ok(await turnover.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`Turnover overflow at ${width}px`);
await turnover.emulateMedia({media:'print'});
assert.equal(await answer.isVisible(),false);
assert.equal(await turnover.locator('.task-list input[type=checkbox]').count(),33);
console.log(`Intervalo entre reservas passed at ${width}px: discovery, validation, deficit, recovery, print`);
await turnover.emulateMedia({media:'screen'});
const safety = turnover.locator('section[aria-labelledby="safety-title"]');
const checks = turnover.locator('.task-list input[type=checkbox]');
const legacyTaskStates = await checks.evaluateAll(nodes=>nodes.map(node=>node.checked));
const savedChecklist = await turnover.evaluate(()=>localStorage.getItem('praiaDigitalChecklistAnfitriaoV2'));
const safetyGuides = [
 ['mensagem de check-in sobre os alertas da Defesa Civil','/blog/alertas-defesa-civil-cep-imovel-temporada-litoral.html#check-in',/Uma nota curta para o check-in/],
 ['exemplo de mensagem com o boletim da CETESB','/blog/balneabilidade-litoral-paulista-como-consultar-cetesb.html#hospedes',/O que colocar na mensagem ao hóspede/],
];
for(const [label,href,heading] of safetyGuides){
 const link=safety.getByRole('link',{name:label,exact:true});
 assert.equal(await link.count(),1);
 assert.equal(await link.getAttribute('href'),href);
 await link.press('Enter');
 await turnover.waitForURL('https://praia.digital'+href);
 assert.match(await turnover.locator('h2:target').innerText(),heading);
 await turnover.goBack();
 await turnover.waitForURL('**/anfitrioes/checklists-anfitrioes.html#intervalo-entre-reservas');
 assert.equal(await checks.count(),33);
 assert.deepEqual(await checks.evaluateAll(nodes=>nodes.map(node=>node.checked)),legacyTaskStates);
 assert.equal(await turnover.evaluate(()=>localStorage.getItem('praiaDigitalChecklistAnfitriaoV2')),savedChecklist);
}
assert(await turnover.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Host checklist horizontal overflow');
await turnover.close();
for(const [name,url] of [['listing','/servicos/anuncios-airbnb-booking.html'],['editing','/servicos/edicao-anuncios-airbnb-booking.html'],['pricelabs','/anfitrioes/central-priceplabs.html']]){const page=await context.newPage();await page.goto('https://praia.digital'+url);await page.waitForLoadState('domcontentloaded');if(name==='listing')assert.match(await page.locator('section.cta').evaluate(el=>getComputedStyle(el).backgroundImage),/linear-gradient/);if(name==='pricelabs')assert.equal(await page.locator('.hero .btn-secondary').first().evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(21, 56, 91)');const overflow=await page.evaluate(()=>[...document.querySelectorAll('body *')].filter(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right>innerWidth+1}).map(el=>({tag:el.tagName,cls:el.className,width:el.getBoundingClientRect().width,text:el.textContent.slice(0,80)})).slice(0,12));assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),name+' overflow '+JSON.stringify(overflow));{const map=JSON.parse(fs.readFileSync(path.join(root,'assets/data/service-payment-links.json'),'utf8'));const allowed=Object.values(map.services).map(v=>v.url);for(const href of await page.locator('a[href*="buy.stripe.com"]').evaluateAll(els=>els.map(e=>e.href)))assert.ok(allowed.includes(href));}assert.ok((await page.locator('body').innerText()).includes('499'));await screenshot(page,{path:path.join(output,`${name}-${width}.png`),fullPage:true});if(name==='editing'){await page.locator('a[href="/education/cursos/airbnb-do-zero/amostra.html"]').click();await page.waitForURL('**/amostra.html');assert.match(await page.locator('body').innerText(),/amostra/i);await page.goBack();assert.ok(page.url().endsWith(url));}await page.close();}
for(const [name,url] of [['legacy-academy','/academy/cursos/airbnb-do-zero/index.html?status=success'],['services-index','/servicos.html'],['pricing-diagnostics','/anfitrioes/diagnosticos-anfitrioes.html']]){
 const page=await context.newPage();await page.goto('https://praia.digital'+url);await page.waitForLoadState('domcontentloaded');
 assert.equal(await page.locator('a[href*="7sY9AU3tC21h4Tl5pu4ZR1X"],a[href*="bJeeVeaW4fS7gC3bNS4ZR24"]').count(),0);
 if(name==='legacy-academy'){assert.equal(await page.locator('a[href*="buy.stripe.com"]').count(),0);assert.match(await page.locator('body').innerText(),/pausad/i);assert.doesNotMatch(await page.locator('body').innerText(),/Pagamento confirmado/);assert.ok(await page.locator('a[href^="mailto:comercial@praia.digital"]').count()>0);}
 await screenshot(page,{path:path.join(output,`${name}-${width}.png`),fullPage:true});await page.close();
}
const cases=await context.newPage();
await cases.goto('https://praia.digital/cases.html');
const contact=cases.locator('section.servicos-section').filter({has:cases.getByRole('heading',{name:'Quer vender ou alugar seu imóvel no litoral?',exact:true})});
const email=contact.getByRole('link',{name:'Falar com a Praia Digital por e-mail',exact:true});
assert.equal(await email.getAttribute('href'),'mailto:comercial@praia.digital');
await email.focus();
assert.equal(await email.evaluate(el=>el===document.activeElement),true); // Do not open a real mail client.
assert.doesNotMatch(await contact.innerText(), /WhatsApp|\(\d{2}\)\s*\d/);
assert.equal(await contact.locator('a[href*="wa.me"]').count(),0);
const practice=cases.getByRole('link',{name:/Pratique com uma ficha fictícia/});
assert.ok(await practice.isVisible());
assert.ok(await cases.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Cases horizontal overflow');
await practice.press('Enter');
await cases.waitForURL('**/servicos/ia-para-imobiliarias.html#teste-um-anuncio');
assert.ok(await cases.getByRole('heading',{name:'Teste um anúncio antes de propor um piloto',exact:true}).isVisible());
await cases.close();
const intake=await context.newPage();
await intake.goto('https://praia.digital/servicos-ia.html');
const localServices=intake.locator('#segmentos article').filter({has:intake.getByRole('heading',{name:'Serviços e negócios locais',exact:true})});
const intakeLink=localServices.getByRole('link',{name:'Veja um exemplo de triagem de orçamento',exact:true});
assert.equal(await intakeLink.getAttribute('href'),'/ia/ia-atendimento.html#triagem-orcamentos');
await intakeLink.press('Enter');
await intake.waitForURL('https://praia.digital/ia/ia-atendimento.html#triagem-orcamentos');
const sample=intake.locator('#triagem-orcamentos:target');
await sample.getByRole('heading',{name:'Triagem de um pedido de orçamento',exact:true}).waitFor({state:'visible'});
const sampleText=await sample.innerText();
assert.match(sampleText,/Exemplo fictício.*40 cadernos personalizados/s);
assert.match(sampleText,/formato ou versão, material e data/);
assert.match(sampleText,/não consulta estoque, não confirma preço ou prazo e não envia mensagens/);
assert.equal(await sample.locator('form,input,button,textarea,select').count(),0);
assert.ok(await sample.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Intake example overflow');
const consult=intake.getByRole('button',{name:'Como falo com um consultor?',exact:true});
const intakeReply=intake.locator('#chatWindow .bot .bubble').filter({hasText:'Para falar com a equipe, escreva para comercial@praia.digital.'});
await consult.press('Enter');
await intakeReply.waitFor({state:'attached'});
await intake.locator('#chatInput').fill('Mensagem local fictícia para teste.');
await intake.locator('#chatInput').press('Enter');
await intake.waitForFunction(text=>[...document.querySelectorAll('#chatWindow .bot .bubble')].filter(el=>el.textContent.trim()===text).length===2,'Para falar com a equipe, escreva para comercial@praia.digital.');
assert.doesNotMatch(await intake.locator('#chatWindow').innerText(),/WhatsApp/i);
await intake.close();
await context.close();}
console.log('Service safety:3 pages at390/1280, no unverified mapped checkout links, legacy pause/success-query, preview/back, screenshots passed');}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
