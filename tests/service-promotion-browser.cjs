const fs=require('node:fs');const path=require('node:path');const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {screenshot}=require('./screenshot.cjs');
async function assertManualFirstContactCase(page, width) {
  const origin = 'https://praia.digital';
  const study = origin + '/cases/rede-aplicativos-praia-digital.html';
  const fragment = '#primeiro-contato-por-email';
  await page.goto(origin + '/index.html#home-primeiro-contato');
  const promotion = page.locator('#temas a#home-primeiro-contato:target');
  await promotion.and(page.locator(':focus')).waitFor({state:'visible'});
  assert.equal(await promotion.textContent(),'Veja o que informar no primeiro e-mail');
  assert.equal(await promotion.getAttribute('href'),'/cases/rede-aplicativos-praia-digital.html' + fragment);
  assert.equal(await page.locator('main a[href="/cases/rede-aplicativos-praia-digital.html' + fragment + '"]').count(),1);
  assert.match(await promotion.locator('xpath=..').innerText(),/anunciar por temporada, avaliar uma automação ou pedir uma consulta rápida/);
  await page.waitForFunction(()=>{
    const link=document.querySelector('#home-primeiro-contato')?.getBoundingClientRect();
    const menu=document.querySelector('.pd-site-header')?.getBoundingClientRect();
    return link && link.top >= (menu?.bottom ?? 0) && link.bottom <= innerHeight;
  });
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'home first contact promotion horizontal overflow');
  await page.locator('#home-vagas-visitantes a').focus();
  await page.keyboard.press('Tab');
  assert(await promotion.evaluate(e=>e===document.activeElement),'link follows the existing visitor parking shortcut');
  await Promise.all([page.waitForURL(study + fragment),page.keyboard.press('Enter')]);
  await page.locator('h2'+fragment+':target:focus').waitFor({state:'visible'});
  console.log(`Home → first contact case by keyboard at ${width}px`);
  await page.goto(study);
  const guide = page.getByRole('navigation',{name:'Exemplos por tarefa',exact:true});
  await guide.getByText('Encontrar um exemplo por tarefa',{exact:true}).press('Enter');
  const indexLink = guide.getByRole('link',{name:'Preparar o primeiro contato por e-mail',exact:true});
  assert.equal(await indexLink.getAttribute('href'),fragment);
  await Promise.all([page.waitForURL(study + fragment),indexLink.press('Enter')]);
  const title = page.locator('h2' + fragment + ':target:focus');
  const example = page.getByRole('region',{name:'Como simplificamos o primeiro contato por e-mail',exact:true});
  await title.waitFor({state:'visible'});
  await page.waitForFunction((id)=>{
    const box=document.getElementById(id)?.getBoundingClientRect();
    const menu=document.querySelector('.pd-site-header')?.getBoundingClientRect();
    return box && box.top >= (menu?.bottom ?? 0) && box.bottom <= innerHeight;
  },fragment.slice(1));
  assert.match(await example.innerText(),/projeto próprio.*telefone é opcional.*não enviou e-mails/s);
  assert.equal(await example.locator('form,input,button,textarea').count(),0);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'case page horizontal overflow');
  const paths = [
    ['Anuncie seu imóvel de temporada','/anunciar-temporada.html#pd-season-checklist','h2#pd-season-checklist','a.pd-season-draft',false],
    ['avaliação prática da operação','/lp/avaliacao-pratica.html#lp-heading','h1#lp-heading','a.lp-email',false],
    ['Avaliação de Imóveis','/servicos/avaliacao.html#consulta-rapida','form#consulta-rapida','a#consulta-email',true],
    ['Captação Digital','/servicos/captacao.html#consulta-rapida','form#consulta-rapida','a#consulta-email',true],
  ];
  for (const [i,[name,href,target,mail,hasPhone]] of paths.entries()){
    const link=example.getByRole('link',{ name,exact:true });
    assert.equal(await link.getAttribute('href'),href);
    await page.keyboard.press('Tab');
    if(i>0)for(let j=0;j<i;j++)await page.keyboard.press('Tab');
    assert(await link.evaluate(el=>el===document.activeElement),'target reachable in the case tab order');
    await Promise.all([page.waitForURL(origin+href),page.keyboard.press('Enter')]);
    await page.locator(target+':target').waitFor({state:'visible'});
    const destination=page.locator(target).locator('xpath=ancestor::section[1]');
    assert.match(await destination.innerText(),/revise.*envie.*webmail/is);
    assert.equal((await destination.locator(mail).getAttribute('href')).split('?')[0],'mailto:comercial@praia.digital');
    const phone=destination.locator('input[type=tel]');
    assert.equal(await phone.count(),hasPhone?1:0);
    if (hasPhone) assert.equal(await phone.getAttribute('required'),null);
    if(i<paths.length-1){
      await page.goto(study + fragment);
      await title.waitFor({state:'visible'});
    }
  }
  await page.close();
  console.log(`Own-site first contact case at ${width}px: keyboard links, four public targets, manual review, optional phone; no message sent`);
}
async function assertBertiogaBeforeVisit(page, width) {
  const origin = 'https://praia.digital';
  const source = origin + '/bairros/bertioga/index.html#da-escolha-do-bairro-a-visita';
  const neighborhood = '/guias/ficha-comparacao-bairros-litoral.html#ficha';
  const checklist = '/apps/checklist-vistoria/#tool-main';
  await page.goto(origin + '/index.html#home-bertioga-visita');
  const more = page.locator('details.home-app-more');
  if (!(await more.evaluate(el=>el.open))) await more.locator('summary').press('Enter');
  const promo = more.getByRole('link',{name:'Prepare o trajeto e a vistoria em Bertioga',exact:true});
  assert.equal(await promo.getAttribute('href'),new URL(source).pathname + new URL(source).hash);
  assert.equal(await page.locator('a[href="'+new URL(source).pathname + new URL(source).hash+'"]').count(),1);
  const copy = promo.locator('xpath=..');
  assert.match(await copy.innerText(), /Vai morar em Bertioga.*dados históricos, não atuais.*Vai visitar um imóvel/s);
  await copy.getByRole('link',{name:'abra o Mapa Inteligente',exact:true}).focus();
  await page.keyboard.press('Tab');
  const mapSources = copy.getByRole('link',{name:'consulte a lista de locais e fontes',exact:true});
  assert.equal(await mapSources.getAttribute('href'),'/mapa-inteligente.html#referencias-titulo');
  assert(await mapSources.evaluate(a=>a===document.activeElement),'The list shortcut follows the existing map link');
  await page.keyboard.press('Tab');
  assert(await promo.evaluate(a=>a===document.activeElement),'Bertioga visit follows the map list shortcut');
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'homepage horizontal overflow');
  await Promise.all([page.waitForURL(source),page.keyboard.press('Enter')]);
  const block = page.getByRole('region',{name:'Da escolha do bairro à visita em Bertioga',exact:true});
  const heading = block.locator('#da-escolha-do-bairro-a-visita:target');
  await heading.and(page.locator(':focus')).waitFor({state:'visible'});
  assert.match(await block.innerText(), /entrada real do imóvel.*data e horário.*mapa.*não verificado.*Exemplo fictício.*janela em aberto.*não transferem dados/s);
  const before = block.getByRole('link',{name:'Ficha de comparação por endereço',exact:true});
  const inside = block.getByRole('link',{name:'abra o Checklist de Vistoria',exact:true});
  assert.equal(await before.getAttribute('href'),neighborhood);
  assert.equal(await inside.getAttribute('href'),checklist);
  assert(await block.evaluate(e=>e.scrollWidth<=e.clientWidth+1),'Bertioga visit card horizontal overflow');
  await page.keyboard.press('Tab');
  assert(await before.evaluate(a=>a===document.activeElement),'First Tab leads to the address guide');
  await Promise.all([page.waitForURL(origin+neighborhood),page.keyboard.press('Enter')]);
  await page.locator('h2#ficha:target').waitFor({state:'visible'});
  assert.equal(await page.locator('#ficha').innerText(),'Uma ficha por endereço, com a mesma régua');
  await page.goto(source);
  await heading.and(page.locator(':focus')).waitFor({state:'visible'});
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  assert(await inside.evaluate(a=>a===document.activeElement),'Second Tab leads to the inspection tool');
  await Promise.all([page.waitForURL(origin+checklist),page.keyboard.press('Enter')]);
  const main = page.locator('#tool-main:target');
  await main.getByRole('heading',{name:'Progresso do registro',exact:true}).waitFor({state:'visible'});
  assert.equal(await page.evaluate(()=>location.search),'');
  const studyPath = '/cases/rede-aplicativos-praia-digital.html#trajeto-e-vistoria-bertioga';
  await page.goto(origin + '/index.html#home-bertioga-visita');
  if (!(await more.evaluate(el=>el.open))) await more.locator('summary').press('Enter');
  const example = copy.getByRole('link',{name:'Veja um exemplo fictício de trajeto e vistoria',exact:true});
  assert.equal(await example.getAttribute('href'),studyPath);
  assert.equal(await page.locator('a[href="'+studyPath+'"]').count(),1);
  await promo.focus();
  await page.keyboard.press('Tab');
  assert(await example.evaluate(a=>a===document.activeElement),'The fictitious example follows, not replaces, the primary Bertioga link');
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'homepage horizontal overflow after the example link');
  await Promise.all([page.waitForURL(origin+studyPath),page.keyboard.press('Enter')]);
  const caseTitle = page.locator('h3#trajeto-e-vistoria-bertioga:target:focus');
  await caseTitle.waitFor({state:'visible'});
  assert.equal(await caseTitle.innerText(),'Bertioga: onde registrar o trajeto e o que foi visto no imóvel');
  await page.waitForFunction(()=>{
    const r=document.querySelector('#trajeto-e-vistoria-bertioga')?.getBoundingClientRect();
    const top=document.querySelector('.pd-site-header')?.getBoundingClientRect().bottom ?? 0;
    return r && r.top>=top && r.bottom<=innerHeight;
  });
  await page.keyboard.press('Tab');
  assert.equal(await page.locator(':focus').getAttribute('href'),new URL(source).pathname+new URL(source).hash);
  console.log(`Home → fictitious Bertioga case → first Tab to the Bertioga guide at ${width}px`);
  await page.close();
  console.log(`Home → Bertioga → address sheet and checklist by keyboard at ${width}px`);
}
async function assertParkingGuidePromotion(page, width) {
  const origin = 'https://praia.digital';
  const path = '/apps/guia-de-uso.html#estacionamento-de-visitantes-na-revisao';
  await page.goto(origin + '/index.html#home-vagas-visitantes');
  const promo = page.locator('#temas #home-vagas-visitantes:target');
  await promo.and(page.locator(':focus')).waitFor({state:'visible'});
  assert.match(await promo.innerText(), /exercício fictício no Guia de Uso/);
  const prev = page.locator('#home-automacao-imobiliarias a');
  const next = promo.getByRole('link',{name:'Compare a vaga do imóvel e o estacionamento de visitantes',exact:true});
  assert.equal(await next.getAttribute('href'),path);
  assert.equal(await page.locator('a[href="' + path + '"]').count(),1);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'homepage horizontal overflow');
  await prev.focus();
  await page.keyboard.press('Tab');
  assert(await next.evaluate(a=>a===document.activeElement),'parking guide follows the existing service link');
  await Promise.all([page.waitForURL(origin+path),page.keyboard.press('Enter')]);
  const title = page.locator('h3#estacionamento-de-visitantes-na-revisao:target:focus');
  await title.waitFor({state:'visible'});
  assert.equal(await title.innerText(),'Estacionamento de visitantes conta como vaga do imóvel?');
  await page.waitForFunction(()=>{
    const t=document.querySelector('#estacionamento-de-visitantes-na-revisao')?.getBoundingClientRect();
    const menu=document.querySelector('.pd-site-header')?.getBoundingClientRect();
    return t && t.top >= (menu?.bottom ?? 0) && t.bottom <= innerHeight;
  });
  await page.keyboard.press('Tab');
  assert.equal(await page.locator(':focus').getAttribute('href'),'/apps/revisor-anuncios/#input-heading');
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'guide horizontal overflow');
  await page.close();
  console.log(`Home → guide of visitors parking → first Tab Revisor at ${width}px`);
}
async function assertOwnerListingReview(page, width) {
  const origin = 'https://praia.digital';
  const topic = origin + '/temas/anunciar-imovel.html';
  const reviewer = origin + '/apps/revisor-anuncios/#input-heading';
  await page.goto(origin + '/index.html#temas');
  const homeLink = page.locator('a#anunciar');
  assert.equal(await homeLink.getAttribute('href'), '/temas/anunciar-imovel.html');
  await Promise.all([page.waitForURL(topic), homeLink.press('Enter')]);
  const step = page.locator('#conferir-antes-de-publicar');
  await step.waitFor({state:'visible'});
  assert.match(await step.innerText(), /3\. Compare antes de publicar.*copie manualmente.*mesmo imóvel e a mesma modalidade.*uma vaga e o portal mostra duas.*não lê o texto nem publica/s);
  const prior = page.getByRole('link',{name:'confira como gerar de novo antes de copiar na Oficina',exact:true});
  const next = step.getByRole('link',{name:'Abra o Revisor de anúncios',exact:true});
  assert.equal(await next.getAttribute('href'), '/apps/revisor-anuncios/#input-heading');
  assert.equal(await page.locator('a[href="/apps/revisor-anuncios/#input-heading"]').count(), 1);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'owner topic horizontal overflow');
  await prior.focus();
  await page.keyboard.press('Tab');
  assert(await next.evaluate(el=>document.activeElement===el),'Revisor follows Oficina in tab order');
  await Promise.all([page.waitForURL(reviewer), page.keyboard.press('Enter')]);
  await page.locator('#input-heading:target').waitFor({state:'visible'});
  assert.equal(await page.locator('#property').inputValue(), '');
  assert.equal(await page.locator('#confirmed').isChecked(), false);
  assert.equal(await page.evaluate(()=>location.search), '');
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Revisor horizontal overflow');
  await page.close();
  console.log(`Home → owner topic → manual Revisor: keyboard, original sequence and no transfer at ${width}px`);
}
async function assertRevisorDemoCopy(page, width) {
  const origin='https://praia.digital';
  const guide=origin+'/servicos-ia.html';
  await page.goto(guide+'#demonstracoes');
  const card=page.locator('#demonstracoes article').filter({has:page.getByRole('heading',{name:'Revisor de anúncios',exact:true})});
  assert.match(await card.innerText(),/Preencha os campos no navegador para comparar até duas versões do anúncio com a ficha do imóvel: modalidade, área, quartos, vagas e preço/);
  assert.match(await card.innerText(),/não lê nem reescreve descrições, nem publica anúncios/);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'demo page has no horizontal overflow');
  const free=card.getByRole('link',{name:'Abrir revisor de anúncios →',exact:true});
  assert.equal(await card.getByRole('link').count(),1);
  assert.equal(await free.getAttribute('href'),'/apps/revisor-anuncios/');
  await Promise.all([page.waitForURL(origin+'/apps/revisor-anuncios/'),free.press('Enter')]);
  await page.getByRole('heading',{name:'Ficha e versões do anúncio',exact:true}).waitFor({state:'visible'});
  await page.goto(guide+'#segmentos');
  const example=page.getByRole('link',{name:'Veja como testar um anúncio antes de definir um piloto',exact:true});
  const practice='/servicos/ia-para-imobiliarias.html#teste-um-anuncio';
  assert.equal(await example.getAttribute('href'),practice);
  await Promise.all([page.waitForURL(origin+practice),example.press('Enter')]);
  assert.equal(await page.locator('#teste-um-anuncio:target').innerText(),'Como começamos');
  await page.getByRole('link',{name:'Revisor de anúncios, compare a ficha com duas versões',exact:true}).waitFor({state:'visible'});
  await page.close();
  console.log(`Free Revisor demo: manual fields and limits, free CTA and pilot route keyboard verified at ${width}px (no submission)`);
}
async function assertHomeRevisorOrAutomationCase(page, width) {
  const origin = 'https://praia.digital';
  const study = '/cases/rede-aplicativos-praia-digital.html';
  const fragment = '#revisor-ou-automacao';
  await page.goto(origin + '/index.html#home-automacao-imobiliarias');
  const primary = page.locator('#home-automacao-imobiliarias a');
  const example = page.getByRole('link', {
    name: 'compare o Revisor gratuito e a automação sob proposta em um exemplo fictício', exact: true,
  });
  assert.equal(await example.getAttribute('href'), study + fragment);
  assert.equal(await page.locator('#temas a[href="' + study + fragment + '"]').count(), 1);
  await primary.focus();
  for (const retainedHref of [
    '/apps/guia-de-uso.html#estacionamento-de-visitantes-na-revisao',
    study + '#primeiro-contato-por-email',
    study + '#retirada-de-anuncios',
  ]) {
    await page.keyboard.press('Tab');
    assert.equal(await page.locator(':focus').getAttribute('href'), retainedHref);
  }
  await page.keyboard.press('Tab');
  assert(await example.evaluate(link => link === document.activeElement));
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await Promise.all([page.waitForURL(origin + study + fragment), page.keyboard.press('Enter')]);
  await page.locator('h2' + fragment + ':target:focus').waitFor({state:'visible'});
  await page.waitForFunction(() => {
    const title = document.getElementById('revisor-ou-automacao').getBoundingClientRect();
    const menu = document.querySelector('.pd-site-header')?.getBoundingClientRect();
    return title.top >= (menu?.bottom ?? 0) && title.bottom <= innerHeight;
  });
  await page.keyboard.press('Tab');
  const revisor = '/apps/revisor-anuncios/#input-heading';
  assert.equal(await page.locator(':focus').getAttribute('href'), revisor);
  await Promise.all([page.waitForURL(origin + revisor), page.keyboard.press('Enter')]);
  await page.getByRole('heading', {name:'Ficha e versões do anúncio',exact:true}).waitFor({state:'visible'});
  await page.close();
}

async function assertServiceFirstRealEstate(page, width) {
  const origin = 'https://praia.digital';
  const landing = origin + '/servicos/ia-para-imobiliarias.html';
  const study = origin + '/cases/rede-aplicativos-praia-digital.html';
  await page.goto(study);
  const guide = page.getByRole('navigation',{name:'Exemplos por tarefa',exact:true});
  await guide.getByText('Encontrar um exemplo por tarefa',{exact:true}).press('Enter');
  const indexLink = guide.getByRole('link',{name:'Escolher entre revisão manual e automação',exact:true});
  await Promise.all([page.waitForURL(study + '#revisor-ou-automacao'), indexLink.press('Enter')]);
  const exampleCase = page.getByRole('region',{name:'Revisor gratuito ou automação sob proposta?',exact:true});
  const caseTitle = exampleCase.getByRole('heading',{name:'Revisor gratuito ou automação sob proposta?',exact:true});
  await caseTitle.waitFor({state:'visible'});
  assert.equal(await caseTitle.getAttribute('tabindex'), '-1');
  await page.waitForFunction(() => {
    const title = document.getElementById('revisor-ou-automacao');
    const box = title?.getBoundingClientRect();
    const menu = document.querySelector('.pd-site-header')?.getBoundingClientRect();
    return box && box.top >= (menu?.bottom ?? 0) && box.bottom <= innerHeight;
  });
  assert.match(await exampleCase.innerText(), /Exemplo fictício.*O exemplo não demonstra vendas, economia de tempo ou resultado de cliente/s);
  assert.equal(await exampleCase.getByRole('link',{name:'chamada de automações na página inicial',exact:true}).getAttribute('href'), '/#home-automacao-imobiliarias');
  const freeRevisor = exampleCase.getByRole('link',{name:'Revisor gratuito',exact:true});
  await Promise.all([page.waitForURL(origin + '/apps/revisor-anuncios/#input-heading'),freeRevisor.press('Enter')]);
  await page.getByRole('heading',{name:'Ficha e versões do anúncio',exact:true}).waitFor({state:'visible'});
  console.log(`Own project case: manual or quotation index, visible anchored heading and Revisor by keyboard at ${width}px`);
  await page.goto(origin + '/index.html#home-automacao-imobiliarias');
  const ctaRow = page.locator('#home-automacao-imobiliarias');
  const homeLink = ctaRow.getByRole('link', {name:'Conheça as automações para imobiliárias e corretores',exact:true});
  assert.equal(await homeLink.getAttribute('href'), '/servicos/ia-para-imobiliarias.html');
  assert.equal(await page.locator('main a[href="/servicos/ia-para-imobiliarias.html"]').count(), 1);
  assert.match(await ctaRow.innerText(), /serviço é sob proposta.*Revisor é manual e gratuito/s);
  assert.equal(await page.getByRole('link', {name:'Teste a revisão de um anúncio',exact:true}).getAttribute('href'), '/servicos/ia-para-imobiliarias.html#teste-um-anuncio');
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'homepage horizontal overflow');
  await Promise.all([page.waitForURL(landing), homeLink.press('Enter')]);
  const hero = page.locator('main > .hero');
  const actions = hero.locator('.actions a');
  assert.deepEqual(await actions.allTextContents(), [
    'Pedir proposta de automação', 'Solicitar análise inicial gratuita', 'Abrir oficina gratuita'
  ]);
  assert.match(await hero.innerText(), /portal imobiliário do litoral paulista que também desenvolve automações/);
  const proposal = hero.getByRole('link', {name:'Pedir proposta de automação',exact:true});
  assert.equal(await proposal.getAttribute('href'), '/planos.html#proposta');
  assert(!/secondary/.test(await proposal.getAttribute('class')));
  assert.match(await actions.nth(1).getAttribute('class'), /secondary/);
  assert.match(await actions.nth(1).getAttribute('href'), /^mailto:comercial@praia\.digital\?/);
  assert.equal(await actions.nth(2).getAttribute('href'), '/apps/oficina-ia-imobiliaria/');
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'IA landing horizontal overflow');
  await Promise.all([page.waitForURL(origin + '/planos.html#proposta'), proposal.press('Enter')]);
  const target = page.locator('#proposta:target');
  await target.getByRole('heading',{name:'Vamos montar sua proposta?',exact:true}).waitFor({state:'visible'});
  assert.match(await target.innerText(), /não envia a mensagem automaticamente, não gera cobrança e não confirma contratação/);
  const mail = target.getByRole('link',{name:'Preparar e-mail de cotação',exact:true});
  assert.equal(new URL(await mail.getAttribute('href')).pathname, 'comercial@praia.digital');
  assert.equal(await target.locator('form').count(), 0);

  await page.goto(landing);
  const example = page.getByRole('region', {name:'Uma entrega possível: conferência de anúncios de temporada'});
  assert.match(await example.innerText(), /Exemplo fictício.*seis hóspedes.*quatro lugares para dormir.*lista de divergências.*equipe revisar/s);
  assert.match(await example.innerText(), /não lê portais nem altera anúncios/);
  const manual = example.getByRole('link', {name:'Conferir capacidade manualmente no Revisor de anúncios',exact:true});
  const reviewer = origin + '/apps/revisor-anuncios/#conferencia-hospedagem';
  await Promise.all([page.waitForURL(reviewer), manual.press('Enter')]);
  await page.locator('#conferencia-hospedagem:target').getByRole('heading', {name:'Conferência por acomodação',exact:true}).waitFor({state:'visible'});
  await page.close();
  console.log(`Home → service-first real estate: primary quote and secondary analysis/reviewer, keyboard paths at ${width}px (no email or purchase)`);
}
async function assertRealEstatePartnership(page, width, activeJs) {
  const origin = 'https://praia.digital';
  const destination = '/servicos/ia-para-imobiliarias.html#parceria-corretores';
  await page.goto(origin + '/ia/ia-atendimento.html#casos-de-uso');
  const card = page.locator('.atd-card').filter({has:page.getByRole('heading', {name:'Imobiliárias e administradoras',exact:true})});
  const previous = card.getByRole('link', {name:'Área mínima com exceção',exact:true});
  const next = card.getByRole('link', {name:'Conheça a proposta de parceria',exact:true});
  assert.equal(await next.getAttribute('href'), destination);
  assert.equal(await page.locator('a[href="' + destination + '"]').count(), 1);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await previous.focus();
  await page.keyboard.press('Tab');
  assert(await next.evaluate(el => el === document.activeElement));
  await Promise.all([page.waitForURL(origin + destination), page.keyboard.press('Enter')]);
  const heading = page.locator('h2#parceria-corretores:target:focus');
  assert.equal(await heading.innerText(), 'Parceria com corretores e imobiliárias');
  const interest = heading.locator('..').getByRole('link', {name:'Manifestar interesse por e-mail',exact:true});
  assert.equal(new URL(await interest.getAttribute('href')).pathname, 'comercial@praia.digital');
  assert.match(await interest.locator('..').innerText(), /abre um rascunho/);
  console.log(`Real estate examples → partnership at ${width}px (JS ${activeJs}, no send)`);
}
async function assertListingEmailContact(page, width, activeJs) {
  const origin = 'https://praia.digital';
  await page.goto(origin + '/apps/planejador-entrada/');
  await page.getByRole('link', {name:'Apoio profissional',exact:true}).press('Enter');
  await page.waitForURL(origin + '/servicos.html');
  await page.getByRole('link', {name:/^Anúncios Airbnb e Booking/}).press('Enter');
  const service = origin + '/servicos/anuncios-airbnb-booking.html';
  await page.waitForURL(service);
  const offer = page.locator('#investimento');
  const link = offer.getByRole('link', {name:'Confirmar escopo por e-mail',exact:true});
  const previous = offer.getByRole('link', {name:'implantação com PriceLabs, mensagens e treinamento'});
  await previous.focus();
  await page.keyboard.press('Tab');
  assert(await link.evaluate(el => el === document.activeElement));
  const mail = new URL(await link.getAttribute('href'));
  assert.equal(mail.protocol, 'mailto:');
  assert.equal(mail.pathname, 'comercial@praia.digital');
  assert.equal(mail.searchParams.get('subject'), 'Escopo do serviço de anúncio Airbnb ou Booking');
  assert.match(mail.searchParams.get('body'), /Plataforma/);
  assert.equal(await link.getAttribute('aria-describedby'), 'listing-email-help');
  const fallback = offer.locator('#listing-email-help');
  assert.match(await fallback.innerText(), /sem enviar nem iniciar pagamento.+comercial@praia\.digital.+webmail/);
  assert(await link.evaluate(el => {
    const rect = el.getBoundingClientRect();
    return rect.left >= 0 && rect.right <= innerWidth + 1;
  }));
  const checkout = offer.locator('[data-service-payment]');
  assert.equal(await checkout.count(), 2);
  for (const item of await checkout.all()) {
    assert.equal(new URL(await item.getAttribute('href')).hostname, 'buy.stripe.com');
    assert.equal(await item.getAttribute('target'), '_blank');
    assert.equal(await item.getAttribute('rel'), 'noopener noreferrer');
  }
  assert.equal(page.url(), service);
  await page.close(); // Do not open a mail client or checkout.
  console.log(`Planner → services → manual Airbnb/Booking email, ${width}px (JS ${activeJs}, no send)`);
}
async function assertLateArrivalPair(page, width, activeJs) {
  const url = 'https://praia.digital/anfitrioes/central-stays.html#mensagens';
  await page.goto(url);
  const sample = page.locator('details#exemplo-chegada-fora-da-janela');
  assert.equal(await sample.count(), 1);
  const summary = sample.locator('summary');
  assert.equal(await summary.innerText(), 'Exemplo fictício em português e espanhol: chegada após o horário');
  assert.equal(await sample.getAttribute('open'), null);
  const previousLink = page.locator('#mensagens .template-list a').last();
  await previousLink.focus();
  await page.keyboard.press('Tab');
  assert(await summary.evaluate(el => el === document.activeElement));
  await page.keyboard.press('Enter');
  assert.equal(await sample.getAttribute('open'), '');
  const pt = sample.locator('p[lang="pt-BR"]');
  const es = sample.locator('p[lang="es"]');
  assert.match(await pt.innerText(), /23h\. A equipe ainda precisa verificar se poderá receber você nesse horário\. O horário de chegada e a reserva ainda não estão confirmados\./);
  assert.match(await es.innerText(), /23:00\. El equipo aún debe verificar si podrá recibirte a esa hora\. La hora de llegada y la reserva aún no están confirmadas\./);
  assert.match(await sample.innerText(), /não envia mensagens nem transmite dados/);
  assert.equal(await sample.locator('form,input,button,select,textarea,a').count(), 0);
  assert.equal(page.url(), url);
  assert(await page.evaluate(() => document.documentElement.scrollWidth<=innerWidth+1));
  await page.keyboard.press('Enter');
  assert.equal(await sample.getAttribute('open'), null);
  console.log(`Late arrival PT/ES pending, keyboard and read-only passed at ${width}px (JS ${activeJs})`);
}
async function assertHostArticlesIllustrativeCases(page, width, activeJs) {
  try {
    const origin = 'https://praia.digital';
    for (const [path, detail] of [
      ['/blog/gestao-temporada-checkin-checkout-sem-dor-2026.html','a limpeza terminou'],
      ['/blog/checklist-gestao-temporada-imoveis-litoral-paulista-2026.html','a vistoria terminou'],
    ]) {
      await page.goto(origin + path + '#caso-ilustrativo');
      const target = page.locator('h2#caso-ilustrativo:target');
      assert.equal(await target.innerText(),'Cases');
      assert.ok(await target.evaluate(el=>el===document.activeElement));
      const result = await target.evaluate(el=>{
        const ad = document.getElementById('pd-ads-inarticle');
        const block = ad.closest('.adsense-block');
        const metadata = [...document.querySelectorAll('meta[name="description"],meta[property="og:description"]')].map(m=>m.content);
        const structured = [...document.querySelectorAll('script[type="application/ld+json"]')].map(x=>JSON.parse(x.textContent)).filter(x=>typeof x.description==='string').map(x=>x.description);
        return {scenario:el.nextElementSibling.textContent, caveat:el.nextElementSibling.nextElementSibling.textContent,
          headlineCount:document.querySelectorAll('h1').length, adIds:[...document.querySelectorAll('div[id^="pd-ads-"]')].map(x=>x.id),
          adType:ad.getAttribute('data-ad-id'), previous:block.previousElementSibling.textContent,
          stray:block.nextSibling.nodeType===3 ? block.nextSibling.textContent.trim() : '',
          metadata, structured, canonical:document.querySelector('link[rel="canonical"]').href};
      });
      assert.equal(result.canonical,origin+path);
      assert.equal(result.headlineCount,1);
      assert.match(result.scenario,/^Exemplo fictício:/);
      assert.ok(result.scenario.includes(detail));
      assert.match(result.caveat,/não descreve um cliente nem um resultado comercial/);
      assert.doesNotMatch(result.scenario+result.caveat,/[%$]|Guarujá|Santos|Bertioga/);
      assert.deepEqual(result.adIds,['pd-ads-top','pd-ads-inarticle']);
      assert.equal(result.adType,'ads-inarticle');
      assert.match(result.previous,/um exemplo fictício/);
      assert.notEqual(result.stray,'>');
      assert.ok(result.metadata.filter(copy=>copy.includes('um exemplo fictício')).length>=2);
      assert.ok(result.structured.some(copy=>copy.includes('um exemplo fictício')));
      assert.ok([...result.metadata,...result.structured].every(copy=>!copy.includes('cases')));
    }
    console.log(`${width}px: exemplos fictícios nos dois artigos, anúncios e canonicals preservados (JS ${activeJs})`);
  } finally { await page.close(); }
}
async function assertCheckoutTechnicalCase(page, width, activeJs) {
  try {
    const origin='https://praia.digital';
    const casePath='/cases.html#caso-checkout-proxima-chegada';
    const guidePath='/blog/gestao-temporada-checkin-checkout-sem-dor-2026.html#check-out';
    const plannerPath='/anfitrioes/checklists-anfitrioes.html#intervalo-entre-reservas';
    await page.goto(origin+casePath);
    const title=page.locator('h2#caso-checkout-proxima-chegada:target');
    assert.equal(await title.innerText(),'Do check-out ao planejamento da próxima chegada');
    assert.ok(await title.evaluate(el=>el===document.activeElement));
    const card=page.getByRole('region',{name:'Do check-out ao planejamento da próxima chegada',exact:true});
    const copy=await card.innerText();
    assert.match(copy,/Caso técnico da própria Praia Digital.*exemplo fictício.*não confirma o horário de entrada/s);
    assert.match(copy,/não um resultado comercial ou de cliente/);
    assert.doesNotMatch(copy,/[\d%$]/);
    assert.deepEqual(await card.locator('a').evaluateAll(links=>links.map(a=>a.getAttribute('href'))),[
      guidePath,plannerPath,
    ]);
    const guide=card.getByRole('link',{name:'guia de check-out',exact:true});
    await page.keyboard.press('Tab');
    assert.ok(await guide.evaluate(el=>el===document.activeElement));
    await Promise.all([page.waitForURL(origin+guidePath),page.keyboard.press('Enter')]);
    const walk=page.getByRole('link',{name:'Calcule o intervalo entre as reservas',exact:true});
    assert.equal(await walk.getAttribute('href'),plannerPath);
    await walk.press('Enter');
    await page.waitForURL(origin+plannerPath);
    assert.equal(await page.locator('#intervalo-entre-reservas:target h2').innerText(),'Planeje o intervalo entre reservas');
    await page.goBack();
    assert.equal(page.url(),origin+guidePath);
    await page.goBack();
    assert.equal(page.url(),origin+casePath);
    assert.ok(await card.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    console.log(`${width}px: caso técnico → guia de check-out → planejador e retorno (JS ${activeJs})`);
  } finally { await page.close(); }
}
async function assertCheckoutArticlePlanner(page, width, activeJs) {
  try {
    const article = 'https://praia.digital/blog/gestao-temporada-checkin-checkout-sem-dor-2026.html#check-out';
    const route = '/anfitrioes/checklists-anfitrioes.html#intervalo-entre-reservas';
    const planner = 'https://praia.digital' + route;
    await page.goto(article);
    const title = page.locator('h2#check-out:target');
    assert.equal(await title.innerText(), 'Check-out');
    assert.ok(await title.evaluate(el=>el===document.activeElement));
    const shortcut = page.getByRole('link',{name:'Calcule o intervalo entre as reservas',exact:true});
    assert.equal(await shortcut.count(),1);
    assert.equal(await shortcut.getAttribute('href'),route);
    assert.equal(await shortcut.getAttribute('target'),null);
    assert.match(await shortcut.locator('..').innerText(), /margem para imprevistos.*não confirma o horário de entrada/);
    await page.keyboard.press('Tab');
    assert.ok(await shortcut.evaluate(el=>el===document.activeElement));
    await Promise.all([page.waitForURL(planner),page.keyboard.press('Enter')]);
    const section = page.locator('section#intervalo-entre-reservas:target');
    assert.equal(await section.getByRole('heading',{name:'Planeje o intervalo entre reservas',exact:true}).innerText(),'Planeje o intervalo entre reservas');
    const fields=await section.locator('form#turnover-form input').evaluateAll(inputs=>inputs.map(x=>x.value));
    assert.deepEqual(fields,['','','','','']);
    if(activeJs){
      assert.ok(await section.getByRole('button',{name:'Calcular intervalo',exact:true}).isEnabled());
    }else{
      assert.ok(await section.getByRole('button',{name:'Calcular intervalo',exact:true}).isDisabled());
      const manual = section.locator('noscript > p');
      assert.ok(await manual.isVisible());
      assert.match(await manual.innerText(), /Para calcular à mão.*minutos de limpeza, vistoria e margem/);
    }
    assert.ok(await section.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await page.goBack();
    assert.equal(page.url(),article);
    assert.ok(await shortcut.isVisible());
    console.log(`${width}px: artigo de check-out → planejador vazio e retorno por teclado (JS ${activeJs})`);
  } finally { await page.close(); }
}
async function assertHomeManagementMode(page, width, activeJs) {
  const origin = 'https://praia.digital';
  const home = origin + '/index.html#destaques-titulo';
  const monthly = '/assets/simulador-roi-proprietario.html#form-title';
  try {
    await page.goto(home);
    const disclosure = page.locator('details.home-app-more');
    const open = disclosure.locator('summary');
    assert.equal(await open.innerText(), 'Mais caminhos pelos aplicativos');
    if (await disclosure.getAttribute('open') === null) await open.press('Enter');
    const gestao = disclosure.getByRole('link',{name:'Compare autogestão e gestão completa no mesmo mês',exact:true});
    await gestao.waitFor({state:'visible'});
    assert.equal(await page.locator('main a[href="'+monthly+'"]').count(), 1);
    assert.equal(await gestao.getAttribute('href'), monthly);
    const paths = disclosure.getByRole('list',{name:'Temporada e aluguel anual',exact:true});
    assert.equal(await paths.getByRole('link',{name:'compare temporada e aluguel anual',exact:true}).getAttribute('href'),'/apps/temporada-ou-anual/#pd-app-title');
    assert.equal(await paths.getByRole('link',{name:'simule o retorno com suas próprias premissas',exact:true}).getAttribute('href'),'/apps/simulador-roi-temporada/#roi-form-title');
    assert.equal(await gestao.getAttribute('target'),null);
    assert.ok(await disclosure.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await Promise.all([page.waitForURL(origin+monthly),gestao.press('Enter')]);
    await page.locator('#form-title:target').waitFor({state:'visible'});
    assert.equal(await page.locator('#form-title').innerText(),'Dados para a estimativa');
    await page.goBack();
    await page.waitForURL(home);
    // A fresh history entry may restore a closed disclosure; reopen it by keyboard when needed.
    if (await disclosure.getAttribute('open') === null) await open.press('Enter');
    await gestao.waitFor({state:'visible'});
    console.log(`${width}px: página inicial → comparação de gestão no mês por teclado, sem confundir os outros simuladores (JS ${activeJs})`);
  } finally { await page.close(); }
}
async function assertManagementComparisonCase(page, width, activeJs) {
  const origin='https://praia.digital';
  const caseUrl=origin+'/cases.html#caso-comparacao-gestao-retorno-anual';
  try{
    await page.goto(caseUrl);
    const title=page.locator('#caso-comparacao-gestao-retorno-anual:target');
    await title.and(page.locator(':focus')).waitFor({state:'visible'});
    const card=page.getByRole('region',{name:'Da comparação de gestão ao retorno anual da temporada',exact:true});
    const links=card.getByRole('link');
    assert.deepEqual(await links.evaluateAll(items=>items.map(a=>a.getAttribute('href'))),[
      '/assets/simulador-roi-proprietario.html','/anfitrioes/index.html#simuladores-temporada',
    ]);
    const copy=await card.innerText();
    assert.match(copy,/autogestão e gestão completa no mesmo mês.*premissas anuais próprias/s);
    assert.match(copy,/sem receber os números fictícios.*não um resultado financeiro ou de cliente/s);
    assert.ok(await card.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await page.keyboard.press('Tab');
    assert.ok(await links.first().evaluate(el=>el===document.activeElement));
    await page.keyboard.press('Tab');
    assert.ok(await links.nth(1).evaluate(el=>el===document.activeElement));
    await Promise.all([page.waitForURL(origin+'/anfitrioes/index.html#simuladores-temporada'),page.keyboard.press('Enter')]);
    await page.getByRole('link',{name:'Comparar autogestão e gestão completa no mês',exact:true}).waitFor({state:'visible'});
    console.log(`${width}px: caso técnico da comparação de gestão → Área do Anfitrião por teclado (JS ${activeJs})`);
  }finally{await page.close();}
}
async function assertMonthlySimulatorAnnualLink(page, width, activeJs) {
  const origin='https://praia.digital';
  const monthlyUrl=origin+'/assets/simulador-roi-proprietario.html';
  const annualPath='/apps/simulador-roi-temporada/#roi-form-title';
  try {
    await page.goto(origin+'/anfitrioes/index.html#simuladores-temporada');
    const entry=page.getByRole('link',{name:'Comparar autogestão e gestão completa no mês',exact:true});
    await Promise.all([page.waitForURL(monthlyUrl),entry.press('Enter')]);
    const form=page.locator('#calc-form');
    const output=page.locator('#results');
    const inspectInputs=()=>form.locator('input').evaluateAll(inputs=>inputs.map(input=>input.value));
    if(activeJs){
      await form.locator('#diaria-a').fill('127');
      await form.locator('#noites-a').fill('8');
      await form.getByRole('button',{name:'Calcular e comparar',exact:true}).press('Enter');
      assert.ok(await output.isVisible());
    }
    const previousInputs=await inspectInputs();
    const previousResult=await output.textContent();
    const annual=page.getByRole('link',{name:'simule o retorno anual da temporada (abre em nova aba)',exact:true});
    assert.equal(await annual.getAttribute('href'),annualPath);
    assert.equal(await annual.getAttribute('target'),'_blank');
    assert.equal(await annual.getAttribute('rel'),'noopener noreferrer');
    assert.match(await annual.locator('xpath=..').innerText(),/O cenário mensal fica nesta aba e nenhum dado é transferido/);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    const [popup]=await Promise.all([page.waitForEvent('popup'),annual.press('Enter')]);
    try {
      await popup.waitForURL(origin+annualPath);
      const heading=popup.locator('#roi-form-title:target');
      await heading.waitFor({state:'visible'});
      assert.equal(await heading.innerText(),'Monte seu cenário');
      assert.equal(await popup.locator('#adr').inputValue(),'750');
      assert.deepEqual(await popup.evaluate(()=>({opener:window.opener,referrer:document.referrer,query:location.search})),{opener:null,referrer:'',query:''});
      assert.equal(page.url(),monthlyUrl);
      assert.deepEqual(await inspectInputs(),previousInputs);
      assert.equal(await output.textContent(),previousResult);
      if(activeJs)assert.ok(await output.isVisible());
    } finally { await popup.close(); }
    console.log(`${width}px: Área do Anfitrião → simulador mensal → retorno anual, hipóteses preservadas (JS ${activeJs})`);
  } finally { await page.close(); }
}
async function assertHostHubCommercialEmail(page, width, activeJs) {
  try {
    await page.goto('https://praia.digital/anfitrioes/index.html#cta-title');
    const section = page.getByRole('region',{name:'Quer entender qual caminho faz sentido para seu imóvel?',exact:true});
    const resources = section.getByRole('link',{name:'Explorar recursos gratuitos',exact:true});
    const mail = section.getByRole('link',{name:'comercial@praia.digital',exact:true});
    assert.equal(await section.getByRole('link').count(),2);
    assert.equal(await resources.getAttribute('href'),'central-airbnb.html');
    assert.equal(await mail.getAttribute('href'),'mailto:comercial@praia.digital?subject=Apoio%20para%20anfitri%C3%B5es');
    assert.match(await section.locator('p').innerText(),/rascunho para você revisar antes de enviar.*copie o endereço/);
    assert.equal(await section.locator('a[href*="wa.me"]').count(),0);
    assert.ok(await mail.evaluate(el=>el.getBoundingClientRect().height>=44));
    assert.ok(await section.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await resources.focus();
    await page.keyboard.press('Tab');
    assert.ok(await mail.evaluate(el=>el===document.activeElement&&el.matches(':focus-visible')));
    await page.keyboard.press('Shift+Tab');
    assert.ok(await resources.evaluate(el=>el===document.activeElement));
    await Promise.all([page.waitForURL('https://praia.digital/anfitrioes/central-airbnb.html'),page.keyboard.press('Enter')]);
    console.log(`${width}px: CTA comercial da Área do Anfitrião, foco e Central preservados (JS ${activeJs}; e-mail não aberto)`);
  } finally { await page.close(); }
}
async function assertHostArticleEmail(page, width, activeJs) {
  try {
    const url = 'https://praia.digital/blog/airbnb-boa-paginao-primeiro-mes-litoral-2026.html#apoio-ao-anfitriao';
    await page.goto(url);
    const title = page.locator('#apoio-ao-anfitriao:target');
    await title.waitFor({state:'visible'});
    assert.equal(await title.innerText(), 'Precisa de apoio com o anúncio?');
    assert.ok(await title.evaluate(el=>el===document.activeElement));
    const area = page.getByRole('region',{name:'Precisa de apoio com o anúncio?',exact:true});
    const mail = area.getByRole('link',{name:'Pedir apoio por e-mail',exact:true});
    const tools = area.getByRole('link',{name:'Central Airbnb — ferramentas e diagnósticos',exact:true});
    assert.equal(await page.locator('main a[href*="wa.me"]').count(),0);
    assert.equal(await mail.getAttribute('href'),'mailto:comercial@praia.digital?subject=Apoio%20com%20an%C3%BAncio%20de%20temporada');
    assert.equal(await mail.getAttribute('aria-describedby'),'apoio-email-ajuda');
    assert.match(await area.locator('#apoio-email-ajuda').innerText(), /rascunho.*revisar.*comercial@praia\.digital/);
    await page.keyboard.press('Tab');
    assert.ok(await mail.evaluate(el=>el===document.activeElement));
    const style=await mail.evaluate(el=>({background:getComputedStyle(el).backgroundColor,foreground:getComputedStyle(el).color,height:el.getBoundingClientRect().height}));
    assert.equal(style.background,'rgb(7, 95, 100)');
    assert.equal(style.foreground,'rgb(255, 255, 255)');
    assert.ok(style.height>=44);
    await page.keyboard.press('Tab');
    assert.ok(await tools.evaluate(el=>el===document.activeElement));
    assert.equal(await tools.getAttribute('href'),'https://praia.digital/anfitrioes/central-airbnb.html');
    assert.ok(await area.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    const related = page.locator('body > p').filter({hasText: /^Leia também:/});
    assert.equal(await related.count(), 1);
    assert.deepEqual(await related.getByRole('link').evaluateAll(links => links.map(a => [a.textContent, a.getAttribute('href')])), [
      ['Estratégia de preço dinâmico para temporada no litoral', 'estrategia-preco-dinamico-temporada-litoral-2026.html'],
      ['Gestão de temporada sem dor de cabeça', 'gestao-temporada-checkin-checkout-sem-dor-2026.html'],
      ['Documentação para aluguel de temporada no litoral', 'documentacao-aluguel-temporada-litoral-2026.html'],
    ]);
    const middleAd = page.locator('main .adsense-block').filter({has:page.locator('#pd-ads-inarticle')});
    assert.deepEqual(await page.locator('main [data-ad-id]').evaluateAll(ads => ads.map(ad => ad.id)), [
      'pd-ads-top', 'pd-ads-inarticle', 'pd-ads-footer',
    ]);
    assert.deepEqual(await middleAd.evaluate(ad => ({
      previous: ad.previousElementSibling?.tagName,
      next: ad.nextElementSibling?.textContent,
      intervening: ad.nextSibling?.textContent.trim(),
    })), {previous:'P', next:'Regras e experiência do hóspede', intervening:''});
    const firstRelated = related.getByRole('link').first();
    await firstRelated.focus();
    assert.ok(await firstRelated.evaluate(el=>el===document.activeElement));
    await page.keyboard.press('Tab');
    assert.ok(await related.getByRole('link').nth(1).evaluate(el=>el===document.activeElement));
    await page.keyboard.press('Tab');
    assert.ok(await related.getByRole('link').nth(2).evaluate(el=>el===document.activeElement));
    console.log(`${width}px: guia de anfitrião → e-mail acessível por teclado, sem abrir rascunho (JS ${activeJs})`);
  } finally { await page.close(); }
}
async function assertHomeBertiogaEditorialCase(page, width, activeJs) {
  try {
    const origin = 'https://praia.digital';
    const casePath = '/cases.html#caso-checklist-hospedagem-bertioga';
    await page.goto(origin + '/index.html#temas');
    const shortcuts = page.getByRole('list', { name: 'Atalhos por assunto', exact: true });
    const lodging = shortcuts.getByRole('listitem').filter({ hasText: /^Hospedagem:/ });
    const link = lodging.getByRole('link', { name: 'Checklist de hospedagem em Bertioga: colaboração com o Sobre Bertioga', exact: true });
    assert.deepEqual(await lodging.getByRole('link').evaluateAll(links => links.map(a => a.getAttribute('href'))), [
      '/ia/ia-atendimento.html#triagem-grupo-evento',
      '/apps/guia-de-uso.html#temporada-a-confirmar',
      casePath,
    ]);
    assert.equal(await page.locator('main a[href="' + casePath + '"]').count(), 1);
    assert.equal(await link.getAttribute('target'), null, 'uses the same tab as the existing shortcuts');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'home horizontal overflow');
    await lodging.getByRole('link', { name: 'Veja o que confirmar com o condomínio antes de anunciar', exact: true }).focus();
    await page.keyboard.press('Tab');
    assert.ok(await link.evaluate(a => a === document.activeElement), 'new case follows the original lodging shortcuts');
    await Promise.all([page.waitForURL(origin + casePath), page.keyboard.press('Enter')]);
    const title = page.locator('h3#caso-checklist-hospedagem-bertioga:target:focus');
    await title.waitFor({state:'visible'});
    assert.equal(await title.innerText(), 'Um checklist de hospedagem com o Sobre Bertioga');
    const card = page.getByRole('region', { name: 'Um checklist de hospedagem com o Sobre Bertioga', exact: true });
    assert.equal(await card.getByRole('link', { name: 'abra o artigo no Sobre Bertioga', exact: true }).getAttribute('href'),
      'https://sobrebertioga.com.br/hospedagem-em-bertioga/');
    console.log(`Home → colaboração editorial de hospedagem por teclado (${width}px, JS ${activeJs ? 'on' : 'off'})`);
  } finally { await page.close(); }
}
async function assertBalsaEditorialCase(page, width, activeJs) {
  try {
    const origin = 'https://praia.digital';
    const caseId = 'caso-travessias-santos-guaruja';
    const casePath = '/cases.html#' + caseId;
    const santo = '/bairros/santos/ponta-da-praia.html';
    const vicente = '/bairros/guaruja/vicente-de-carvalho.html';
    const balsa = 'https://acquavias.com.br/santos-guaruja/';
    const passageiros = 'https://acquavias.com.br/santos-vicente-de-carvalho/';
    const heading = page.locator('h2#' + caseId + ':target');
    const card = page.locator('section[aria-labelledby="' + caseId + '"]');
    async function checkTitlePlacement(entry) {
      await heading.waitFor({ state: 'visible' });
      const readPlacement = () => heading.evaluate(title => {
        const menu = document.querySelector('.pd-site-header');
        const { top, bottom } = title.getBoundingClientRect();
        const menuBottom = menu && ['fixed','sticky'].includes(getComputedStyle(menu).position)
          ? menu.getBoundingClientRect().bottom : 0;
        return { top, bottom, menuBottom, height: innerHeight, scrollY, margin: getComputedStyle(title).scrollMarginTop };
      });
      const inView = box => box.top >= Math.max(0, box.menuBottom) - 2 && box.bottom <= box.height;
      let placement = await readPlacement();
      // The native hash scroll can land on the next frame when webfonts or the sticky header settle.
      for (let attempt = 0; !inView(placement) && attempt < 20; attempt++) {
        await new Promise(resolve => setTimeout(resolve, 50));
        placement = await readPlacement();
      }
      assert.ok(inView(placement), entry + ': case heading must be visible below the navigation: ' + JSON.stringify(placement));
    }
    await page.goto(origin + casePath);
    await checkTitlePlacement('Direct case URL');
    await page.goto(origin + '/cases.html');
    const jump = page.getByRole('navigation', { name: 'Nesta página' }).getByRole('link', { name: 'Travessias nos guias', exact: true });
    assert.equal(await jump.getAttribute('href'), '#' + caseId);
    await jump.press('Enter');
    await page.waitForURL(origin + casePath);
    await checkTitlePlacement('Cases navigation by keyboard');
    assert.equal(await heading.innerText(), 'Como revisamos as travessias em 25 guias de bairro');
    const copy = await card.innerText();
    assert.match(copy, /14 guias de Santos e 11 do Guarujá/);
    assert.match(copy, /balsa Santos–Guarujá atende veículos, pedestres e ciclistas.*travessia Santos–Vicente de Carvalho é outro serviço.*com terminais e regras próprios/s);
    assert.doesNotMatch(copy, /R\$|tarifa|cobrança|preço|depoimento|cliente|%|DERSA/i);
    assert.deepEqual(await card.getByRole('link').evaluateAll(links => links.map(a => a.getAttribute('href'))),
      [santo, vicente, balsa, passageiros]);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'case layout overflow');
    const pontaLink = card.getByRole('link', { name: 'Ponta da Praia', exact: true });
    const vicenteLink = card.getByRole('link', { name: 'Vicente de Carvalho', exact: true });
    await pontaLink.focus();
    await page.keyboard.press('Tab');
    assert.equal(await page.locator(':focus').getAttribute('href'), vicente, 'both guides are successive keyboard stops');
    await page.keyboard.press('Shift+Tab');
    assert.equal(await page.locator(':focus').getAttribute('href'), santo);
    await Promise.all([page.waitForURL(origin + santo), page.keyboard.press('Enter')]);
    assert.ok(await page.getByRole('heading', { name: /Balsa Santos–Guarujá/ }).isVisible());
    assert.equal(await page.locator('a[href="' + balsa + '"]').count(), 1);
    await page.goBack();
    await page.waitForURL(origin + casePath);
    await vicenteLink.press('Enter');
    await page.waitForURL(origin + vicente);
    assert.ok(await page.getByRole('heading', { name: /Balsa Santos–Guarujá/ }).isVisible());
    assert.equal(await page.locator('a[href="' + balsa + '"]').count(), 1);
    assert.equal(await page.locator('a[href="' + passageiros + '"]').count(), 1);
    console.log(`Caso de revisão dos 25 guias: âncora, teclado e dois guias (${width}px, JS ${activeJs ? 'on' : 'off'})`);
  } finally { await page.close(); }
}
(async()=>{const browser=await chromium.launch({headless:true});const root=path.resolve(__dirname,'..');const output=path.join(process.env.RUNNER_TEMP||'/tmp','service-promotion-qa');fs.mkdirSync(output,{recursive:true});
try{for(const width of [390,1280]){const context=await browser.newContext({viewport:{width,height:900}});
const routeSite=async route=>{const url=new URL(route.request().url());if(route.request().method()!=='GET')throw Error('Unexpected mutation');if(url.hostname!=='praia.digital')return route.abort();const pathname=['/apps/checklist-vistoria/','/apps/planejador-entrada/','/apps/revisor-anuncios/','/apps/simulador-roi-temporada/'].includes(url.pathname)?url.pathname+'index.html':url.pathname;const file=path.resolve(root,'.'+pathname);if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return route.abort();return route.fulfill({body:fs.readFileSync(file),contentType:file.endsWith('.js')?'application/javascript':file.endsWith('.css')?'text/css':'text/html'});};
await context.route('**/*',routeSite);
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
await assertListingEmailContact(await context.newPage(),width,true);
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
assert.equal(await turnover.getByRole('link',{name:'cronograma de coleta comum da Prefeitura',exact:true}).getAttribute('href'),'https://www.ubatuba.sp.gov.br/noticias/coletalixotemporada27');
assert.equal(await turnover.getByRole('link',{name:'coleta seletiva tem um calendário separado',exact:true}).getAttribute('href'),'https://ubatuba.sp.gov.br/noticias/coletaseletivafimdeano26');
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
// Open the fictitious late check-out case without losing the entered timetable.
const lateCheckoutCase = '/cases/rede-aplicativos-praia-digital.html#troca-e-mensagem-de-chegada';
const lateCheckoutLink = turnover.locator('#intervalo-entre-reservas').getByRole('link',{name:'Veja um exercício fictício de saída tardia (abre em nova aba)',exact:true});
assert.equal(await turnover.locator('a[href="'+lateCheckoutCase+'"]').count(),1);
assert.equal(await lateCheckoutLink.getAttribute('href'),lateCheckoutCase);
assert.equal(await lateCheckoutLink.getAttribute('target'),'_blank');
assert.equal(await lateCheckoutLink.getAttribute('rel'),'noopener noreferrer');
await example.press('Enter');
const checkout = turnover.getByLabel('Horário de check-out',{exact:true});
await checkout.fill('13:00');
await calculator.press('Enter');
assert.match(await answer.innerText(), /Faltam 1 h/);
const entered = await turnover.locator('#turnover-form input').evaluateAll(inputs=>inputs.map(input=>input.value));
const [lateCasePopup] = await Promise.all([turnover.waitForEvent('popup'),lateCheckoutLink.press('Enter')]);
await lateCasePopup.waitForURL('https://praia.digital'+lateCheckoutCase);
const lateTitle = lateCasePopup.locator('#troca-e-mensagem-de-chegada:target');
await lateTitle.waitFor({state:'visible'});
assert.equal(await lateTitle.innerText(),'Da troca no mesmo dia à mensagem de chegada');
assert.equal(await lateTitle.getAttribute('tabindex'),'-1');
const lateVisible = async () => lateTitle.evaluate(title => {
  const rect = title.getBoundingClientRect();
  const header = document.querySelector('.pd-site-header');
  return header !== null && document.activeElement === title &&
     rect.top >= header.getBoundingClientRect().bottom - 1 &&
     rect.bottom <= innerHeight &&
     Number.parseFloat(getComputedStyle(title).scrollMarginTop) >= 7 * Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
});
const lateDeadline = Date.now() + 3000;
let positioned = await lateVisible();
while (!positioned && Date.now() < lateDeadline) {
  await new Promise(resolve=>setTimeout(resolve,50));
  positioned = await lateVisible();
}
assert.ok(positioned, 'Late checkout heading should receive focus and stay below the header at '+width+'px');
const lateDetail = lateTitle.locator('xpath=following-sibling::p[3]');
assert.match(await lateDetail.innerText(), /exemplo fictício.*às 13h.*combinada para as 15h.*faltam 60 minutos/s);
assert.deepEqual(await turnover.locator('#turnover-form input').evaluateAll(inputs=>inputs.map(input=>input.value)),entered);
assert.match(await answer.innerText(), /Faltam 1 h/);
assert.deepEqual(await checks.evaluateAll(nodes=>nodes.map(node=>node.checked)),legacyTaskStates);
assert.equal(await turnover.evaluate(()=>localStorage.getItem('praiaDigitalChecklistAnfitriaoV2')),savedChecklist);
console.log('Late checkout exercise passed at '+width+'px: keyboard, anchor, protected tab, preserved timetable and checklist');
await lateCasePopup.close();
assert(await turnover.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Host checklist horizontal overflow');
const restrictedChecklist = await context.newPage();
await restrictedChecklist.addInitScript(() => {
 const get = Storage.prototype.getItem;
 Storage.prototype.getItem = function (key) {
  if (key === 'praiaDigitalChecklistAnfitriaoV2') throw new DOMException('test: read unavailable', 'SecurityError');
  return get.call(this, key);
 };
});
await restrictedChecklist.goto('https://praia.digital/anfitrioes/checklists-anfitrioes.html#pre-arrival-title');
const blockedStatus = restrictedChecklist.locator('#checklist-storage[role="status"]');
assert.match(await blockedStatus.innerText(), /Não foi possível recuperar.*não serão salvas nesta aba.*Imprimir \/ salvar PDF/s);
const restrictedChecks = restrictedChecklist.locator('.task-list input[type=checkbox]');
assert.equal(await restrictedChecks.count(),33);
const firstLocal = restrictedChecks.first();
await firstLocal.press('Space');
assert.equal(await firstLocal.isChecked(),true);
assert.equal(await firstLocal.evaluate(el=>el===document.activeElement),true);
assert.equal(await restrictedChecklist.locator('#progress-text').innerText(),'1 de 33 tarefas');
assert.equal(await turnover.evaluate(()=>localStorage.getItem('praiaDigitalChecklistAnfitriaoV2')),savedChecklist);
restrictedChecklist.once('dialog', dialog=>dialog.accept());
await restrictedChecklist.getByRole('button',{name:'Desmarcar tudo',exact:true}).press('Enter');
assert.equal(await restrictedChecklist.locator('#progress-text').innerText(),'0 de 33 tarefas');
assert.match(await blockedStatus.innerText(), /não serão salvas nesta aba/);
assert.equal(await turnover.evaluate(()=>localStorage.getItem('praiaDigitalChecklistAnfitriaoV2')),savedChecklist);
assert.ok(await restrictedChecklist.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Checklist storage notice overflow');
await restrictedChecklist.close();

const writeBlockedChecklist = await context.newPage();
await writeBlockedChecklist.addInitScript(() => {
 window.checklistCanWrite = false;
 const set = Storage.prototype.setItem;
 Storage.prototype.setItem = function (key, value) {
  if (key === 'praiaDigitalChecklistAnfitriaoV2' && !window.checklistCanWrite) throw new DOMException('test: write unavailable', 'QuotaExceededError');
  return set.call(this, key, value);
 };
});
await writeBlockedChecklist.goto('https://praia.digital/anfitrioes/checklists-anfitrioes.html#pre-arrival-title');
const writeStatus = writeBlockedChecklist.locator('#checklist-storage[role="status"]');
const writeChecks = writeBlockedChecklist.locator('.task-list input[type=checkbox]');
assert.match(await writeStatus.innerText(), /Foram carregadas as marcações anteriores/);
assert.equal(await writeBlockedChecklist.locator('#progress-text').innerText(),'3 de 33 tarefas');
assert.equal(await writeChecks.nth(1).isChecked(),false);
await writeChecks.nth(1).press('Space');
assert.equal(await writeChecks.nth(1).isChecked(),true);
assert.match(await writeStatus.innerText(), /Não foi possível salvar.*Imprimir \/ salvar PDF/s);
assert.equal(await writeBlockedChecklist.locator('#progress-text').innerText(),'4 de 33 tarefas');
assert.equal(await turnover.evaluate(()=>localStorage.getItem('praiaDigitalChecklistAnfitriaoV2')),savedChecklist);
await writeBlockedChecklist.evaluate(() => {window.checklistCanWrite=true;});
await writeChecks.nth(2).press('Space');
assert.equal(await writeChecks.nth(1).isChecked(),true);
assert.equal(await writeStatus.innerText(),'Alterações salvas neste navegador.');
await turnover.reload();
assert.match(await turnover.locator('#checklist-storage').innerText(), /Foram carregadas as marcações anteriores/);
assert.equal(await checks.nth(0).isChecked(),true);
assert.equal(await checks.nth(1).isChecked(),true);
assert.equal(await checks.nth(2).isChecked(),true);
assert.equal(await turnover.locator('#progress-text').innerText(),'5 de 33 tarefas');
await writeBlockedChecklist.close();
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
await cases.goBack();
await cases.waitForURL('https://praia.digital/cases.html');
const editorial=cases.getByRole('region',{name:'Como retiramos recomendações duplicadas em três guias',exact:true});
assert.match(await editorial.innerText(),/Melhoria editorial da própria Praia Digital/);
assert.equal(await editorial.getByRole('link').count(),3);
for(const [label,href] of [["Guia de contrato de locação por temporada","/blog/contrato-locacao-temporada-litoral-paulista-2026.html"],["Guia de acompanhamento da locação por temporada","/blog/ocupacao-gestao-automatica-locacao-temporada-litoral-2026.html"],["Guia sobre quando procurar um advogado imobiliário","/blog/quando-procurar-advogado-imobiliario-litoral-2026.html"]]){
 const guide=editorial.getByRole('link',{name:label,exact:true});
 assert.equal(await guide.getAttribute('href'),href);
 await guide.press('Enter');
 await cases.waitForURL('https://praia.digital'+href);
 assert.equal(await cases.locator('.affiliate-block').count(),1);
 const recommended=await cases.locator('.affiliate-block .affiliate-cta').evaluateAll(elements=>elements.map(el=>el.getAttribute('href')));
 assert.equal(recommended.length,4);
 assert.equal(new Set(recommended).size,4);
 const disclosure=cases.locator('.affiliate-block .affiliate-disclosure');
 assert.equal(await disclosure.count(),1);
 assert.ok(await disclosure.isVisible());
 assert.match(await disclosure.innerText(),/compras qualificadas/);
 assert.equal(await cases.locator('.adsense-block').count(),2);
 assert.equal(await cases.locator('.adsense-block #pd-ads-top').count(),1);
 assert.equal(await cases.locator('.adsense-block #pd-ads-inarticle').count(),1);
 await cases.goBack();
 await cases.waitForURL('https://praia.digital/cases.html');
}
await cases.close();
const photoPractice=await context.newPage();
await photoPractice.goto('https://praia.digital/index.html');
await photoPractice.locator('.topic-card[href="/temas/profissionais-e-empresas.html"]').press('Enter');
await photoPractice.waitForURL('https://praia.digital/temas/profissionais-e-empresas.html');
const themeArea=photoPractice.locator('section#profissionais');
assert.equal(await themeArea.getByRole('link',{name:'monte o briefing na Oficina gratuita',exact:true}).getAttribute('href'),'/apps/oficina-ia-imobiliaria/#listing');
const photoLink=themeArea.getByRole('link',{name:'Veja como registrar a pendência antes de publicar',exact:true});
const photoPath='/blog/checklist-captacao-imoveis-temporada-litoral-2026.html#exemplo-captacao-foto';
assert.equal(await photoPractice.locator('a[href="'+photoPath+'"]').count(),1);
assert.equal(await photoLink.getAttribute('href'),photoPath);
await photoLink.press('Enter');
await photoPractice.waitForURL('https://praia.digital'+photoPath);
const photoSample=photoPractice.getByRole('region',{name:'Exemplo fictício: uma foto ainda sem autorização',exact:true});
await photoSample.waitFor({state:'visible'});
await photoPractice.waitForFunction(()=>{
 const target=document.querySelector('#exemplo-captacao-foto:target'), menu=document.querySelector('.pd-site-header');
 if(!target||!menu||target!==document.activeElement)return false;
 const position=target.querySelector('h2').getBoundingClientRect();
 return position.top>=menu.getBoundingClientRect().bottom&&position.bottom<=innerHeight;
});
assert.deepEqual(await photoSample.getByRole('link').evaluateAll(links=>links.map(link=>link.getAttribute('href'))),
 ['/apps/oficina-ia-imobiliaria/','/apps/revisor-anuncios/']);
await photoPractice.goBack();
await photoPractice.waitForURL('https://praia.digital/temas/profissionais-e-empresas.html');
await photoPractice.close();
const skipDemo = await context.newPage();
const demoUrl = 'https://praia.digital/ia/ia-atendimento.html';
await skipDemo.goto(demoUrl);
await skipDemo.keyboard.press('Tab');
const bypass = skipDemo.getByRole('link', { name: 'Pular para o conteúdo', exact: true });
assert.equal(await bypass.evaluate(link => {
 const box = link.getBoundingClientRect();
 return link === document.activeElement && box.left >= 0 && box.right <= innerWidth &&
   box.top >= 0 && box.bottom <= innerHeight && getComputedStyle(link).outlineStyle === 'solid';
}), true);
await skipDemo.keyboard.press('Enter');
await skipDemo.waitForURL(demoUrl + '#main');
const content = skipDemo.locator('main#main:target');
assert.equal(await content.evaluate(main => main === document.activeElement), true);
await skipDemo.waitForFunction(() => {
 const title = document.querySelector('main#main h1').getBoundingClientRect();
 const header = document.querySelector('header.pd-site-header').getBoundingClientRect();
 return title.top >= header.bottom && title.bottom <= innerHeight;
});
await skipDemo.keyboard.press('Tab');
const firstContact = content.getByRole('link', { name: 'Solicitar diagnóstico por e-mail', exact: true }).first();
assert.equal(await firstContact.evaluate(link => link === document.activeElement), true);
assert.equal(new URL(await firstContact.getAttribute('href')).pathname, 'comercial@praia.digital');
await skipDemo.keyboard.press('Tab');
const openDemo = content.getByRole('link', { name: 'Testar demonstração', exact: true });
assert.equal(await openDemo.evaluate(link => link === document.activeElement), true);
await skipDemo.keyboard.press('Enter');
await skipDemo.waitForURL(demoUrl + '#chatbot');
const demo = skipDemo.locator('#chatbot:target');
assert.ok(await demo.getByRole('heading', {name: 'Assistente de atendimento', exact: true}).isVisible());
assert.match(await demo.innerText(), /respostas pré-definidas.*não usa IA conectada.*não envia mensagens/s);
assert.ok(await demo.getByRole('log', {name: 'Conversa de demonstração'}).isVisible());
const message = demo.getByLabel('Sua mensagem de teste', {exact: true});
await message.fill('Como falo com um consultor?');
await message.press('Enter');
await demo.getByText('Para falar com a equipe, escreva para comercial@praia.digital.', {exact: true}).waitFor();
assert.equal(await message.inputValue(), '');
assert.ok(await skipDemo.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
await skipDemo.getByRole('link', {name:'Hospedagem para grupos', exact:true}).press('Enter');
await skipDemo.waitForURL(demoUrl + '#triagem-grupo-evento');
assert.ok(await skipDemo.locator('#triagem-grupo-evento:focus').getByRole('heading').isVisible());
const realEstate = skipDemo.locator('.atd-card').filter({has:skipDemo.getByRole('heading', {name:'Imobiliárias e administradoras', exact:true})});
const visitLink = realEstate.getByRole('link', {name:'Pedido de visita sem referência', exact:true});
assert.equal(await visitLink.getAttribute('href'), '#triagem-visita-sem-referencia');
await visitLink.press('Enter');
await skipDemo.waitForURL(demoUrl + '#triagem-visita-sem-referencia');
const visit = skipDemo.locator('#triagem-visita-sem-referencia:target');
await visit.getByRole('heading', {name:'Pedido de visita sem identificar o imóvel', exact:true}).waitFor({state:'visible'});
assert.ok(await visit.evaluate(el => el === document.activeElement));
const visitCopy = await visit.innerText();
assert.match(visitCopy, /Exemplo fictício.*Vi o anúncio e queria visitar no sábado\. Ainda está disponível\?/s);
assert.match(visitCopy, /Ficha para a equipe.*link ou código do anúncio e a data exata do sábado.*Rascunho de resposta.*qual é a data desse sábado/s);
assert.match(visitCopy, /não confirma disponibilidade, não agenda visitas nem envia mensagens/);
assert.equal(await visit.locator('form,input,button,textarea,select').count(), 0);
assert.ok(await visit.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
const checklistPath = '/apps/checklist-vistoria/#perguntas-da-visita';
const checklistLink = visit.getByRole('link', {name:'consulte o que observar no Checklist de Vistoria', exact:true});
assert.deepEqual(await visit.getByRole('link').evaluateAll(links => links.map(link => link.getAttribute('href'))), [checklistPath]);
assert.match(await checklistLink.locator('xpath=..').innerText(), /^Só depois que a equipe confirmar o imóvel e o horário da visita,/);
await skipDemo.keyboard.press('Tab');
assert.ok(await checklistLink.evaluate(link => link === document.activeElement));
await Promise.all([
 skipDemo.waitForURL('https://praia.digital' + checklistPath),
 skipDemo.keyboard.press('Enter'),
]);
const checklistQuestions = skipDemo.locator('#perguntas-da-visita:target');
await checklistQuestions.getByRole('heading', {name:'Perguntas frequentes', exact:true}).waitFor({state:'visible'});
await checklistQuestions.getByText('O que observar durante a visita a um imóvel na praia?', {exact:true}).waitFor({state:'visible'});
const conditionAnchor = '#triagem-area-excecao-elevador';
await skipDemo.goto(demoUrl);
const conditionLink = realEstate.getByRole('link', {name:'Área mínima com exceção', exact:true});
assert.equal(await conditionLink.getAttribute('href'), conditionAnchor);
await visitLink.focus();
await skipDemo.keyboard.press('Tab');
assert(await conditionLink.evaluate(el => el === document.activeElement));
await skipDemo.keyboard.press('Enter');
await skipDemo.waitForURL(demoUrl + conditionAnchor);
const areaCondition = skipDemo.locator(conditionAnchor + ':target');
await areaCondition.getByRole('heading', {name:'Área mínima com exceção a confirmar',exact:true}).waitFor({state:'visible'});
assert(await areaCondition.evaluate(el => el === document.activeElement));
const conditionText = await areaCondition.innerText();
assert.match(conditionText, /Exemplo fictício.*mínimo 60 m².*menor só se tiver elevador/s);
assert.match(conditionText, /Regra: mantenha o mínimo de 60 m².*A confirmar: um imóvel menor só pode ser considerado se a equipe verificar que tem elevador/s);
assert.match(conditionText, /não classifica imóveis, não muda filtros, não recomenda opções nem envia mensagens/);
assert.equal(await areaCondition.locator('form,input,button,textarea,select').count(),0);
assert(await areaCondition.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
const orientador = areaCondition.getByRole('link',{name:'Orientador para compradores',exact:true});
const orientadorPath = '/ferramentas/assistente-virtual.html#buyer-visit';
assert.equal(await orientador.getAttribute('href'),orientadorPath);
await skipDemo.keyboard.press('Tab');
assert(await orientador.evaluate(el => el === document.activeElement));
await skipDemo.keyboard.press('Enter');
await skipDemo.waitForURL('https://praia.digital'+orientadorPath);
const preferencia = skipDemo.locator('#buyer-notes');
const pergunta = skipDemo.locator('#buyer-visit:target');
assert.equal(await preferencia.inputValue(),'');
assert.equal(await pergunta.inputValue(),'');
await preferencia.fill('Regra: mínimo de 60 m².');
await pergunta.fill('Se tiver menos de 60 m², há elevador?');
await skipDemo.getByRole('button',{name:'Preparar resumo',exact:true}).press('Enter');
const localSummary = await skipDemo.locator('#buyer-summary').inputValue();
assert.match(localSummary,/^Preferências: Regra: mínimo de 60 m²\.$/m);
assert.match(localSummary,/^Pergunta para a visita: Se tiver menos de 60 m², há elevador\?$/m);
assert.equal(new URL(skipDemo.url()).search,'');
assert.equal(await skipDemo.getByRole('link',{name:'Consultar catálogo',exact:true}).getAttribute('href'),'/imoveis.html');
console.log(`Conditional area at ${width}px: criterion and pending question kept separate with no filters or send`);
await assertRealEstatePartnership(skipDemo, width, true);
await skipDemo.close();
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
const lodging=await context.newPage();
await lodging.goto('https://praia.digital/servicos-ia.html');
const tourism=lodging.locator('#segmentos article').filter({has:lodging.getByRole('heading',{name:'Hospedagem e turismo',exact:true})});
const lodgingLink=tourism.getByRole('link',{name:'Veja uma triagem fictícia antes da reserva',exact:true});
assert.equal(await lodgingLink.getAttribute('href'),'/ia/ia-atendimento.html#triagem-pre-reserva');
await lodgingLink.press('Enter');
await lodging.waitForURL('https://praia.digital/ia/ia-atendimento.html#triagem-pre-reserva');
const lodgingSample=lodging.locator('#triagem-pre-reserva:target');
await lodgingSample.getByRole('heading',{name:'Triagem de uma dúvida antes da reserva',exact:true}).waitFor({state:'visible'});
const lodgingText=await lodgingSample.innerText();
assert.match(lodgingText,/Exemplo fictício.*percurso sem degraus/s);
assert.match(lodgingText,/categoria da acomodação e o ponto de desembarque/);
assert.match(lodgingText,/não atesta acessibilidade, não consulta disponibilidade, não faz reservas e não envia mensagens/);
assert.equal(await lodgingSample.locator('form,input,button,textarea,select').count(),0);
assert.ok(await lodgingSample.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Pre-booking example overflow');
const pendingPath='/anfitrioes/central-stays.html#msg-pedido-recebido';
const pendingLink=lodgingSample.getByRole('link',{name:'modelo de resposta a um pedido de reserva ainda não confirmado',exact:true});
assert.equal(await pendingLink.count(),1);
assert.equal(await pendingLink.getAttribute('href'),pendingPath);
assert.match(lodgingText,/recebeu um pedido com datas, mas a reserva continua pendente/);
await pendingLink.press('Enter');
await lodging.waitForURL('https://praia.digital'+pendingPath);
const pending=lodging.locator('#msg-pedido-recebido:target');
await pending.waitFor({state:'visible'});
assert.equal(await pending.innerText(),'Pedido recebido (reserva ainda não confirmada)');
assert.match(await lodging.locator('#texto-pedido-recebido').innerText(),/A reserva ainda não está confirmada/);
await lodging.goBack();
await lodging.waitForURL('https://praia.digital/ia/ia-atendimento.html#triagem-pre-reserva');
await pendingLink.waitFor({state:'visible'});
await lodging.goBack();
const transferPath='/ia/ia-atendimento.html#triagem-traslado';
const transferLink=tourism.getByRole('link',{name:'Veja um exemplo de resposta sobre traslado em três idiomas',exact:true});
await transferLink.waitFor({state:'visible'});
assert.equal(await transferLink.getAttribute('href'),transferPath);
await transferLink.press('Enter');
await lodging.waitForURL('https://praia.digital'+transferPath);
const transfer=lodging.locator('#triagem-traslado:target');
await transfer.getByRole('heading',{name:'Como responder a uma pergunta sobre traslado',exact:true}).waitFor({state:'visible'});
assert.match(await transfer.innerText(),/Exemplo fictício.*revisão humana/s);
assert.deepEqual(await transfer.locator('li').evaluateAll(nodes=>nodes.map(n=>n.lang)),['pt-BR','en','es']);
for(const [lang,requirements] of [
  ['pt-BR',/chegada do voo.*quantas pessoas.*consultar o prestador.*não confirma preço, disponibilidade, horário nem local de embarque/],
  ['en',/expected arrival window.*how many guests.*check with the provider.*does not confirm a price, availability, pickup time or pickup location/],
  ['es',/llegada del vuelo.*cuántas personas.*consultará al proveedor.*no confirma precio, disponibilidad, hora ni lugar de recogida/],
]){
  assert.match(await transfer.locator('li[lang="'+lang+'"]').innerText(),requirements);
}
assert.equal(await transfer.locator('form,input,button,textarea,select').count(),0);
assert.ok(await transfer.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Transfer example overflow');
await lodging.goBack();
const groupPath='/ia/ia-atendimento.html#triagem-grupo-evento';
const groupLink=tourism.getByRole('link',{name:'Veja como triar um pedido de hospedagem para um grupo',exact:true});
await groupLink.waitFor({state:'visible'});
assert.equal(await groupLink.getAttribute('href'),groupPath);
await groupLink.press('Enter');
await lodging.waitForURL('https://praia.digital'+groupPath);
const group=lodging.locator('#triagem-grupo-evento:target');
await group.getByRole('heading',{name:'Pedido de hospedagem para um grupo de evento',exact:true}).waitFor({state:'visible'});
assert.match(await group.innerText(),/Exemplo fictício.*18 participantes.*8 quartos.*número de noites.*Revisão humana.*não confirma disponibilidade, orçamento ou reserva e não envia mensagens/s);
assert.equal(await group.locator('form,input,button,textarea,select').count(),0);
assert.ok(await group.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Group triage example overflow');
const groupPending=group.getByRole('link',{name:'abra o modelo de resposta a um pedido ainda não confirmado',exact:true});
assert.equal(await groupPending.getAttribute('href'),pendingPath);
await groupPending.press('Enter');
await lodging.waitForURL('https://praia.digital'+pendingPath);
await pending.waitFor({state:'visible'});
const groupBack=lodging.getByRole('link',{name:'Veja como organizar uma consulta fictícia de grupo',exact:true});
assert.equal(await groupBack.getAttribute('href'),groupPath);
await groupBack.press('Enter');
await lodging.waitForURL('https://praia.digital'+groupPath);
const bedsPath = '/ia/ia-atendimento.html#triagem-camas-e-berco';
const bedsLink = lodging.getByRole('link', {name:'Camas e berço para um grupo', exact:true});
assert.equal(await bedsLink.count(), 1);
assert.equal(await bedsLink.getAttribute('href'), '#triagem-camas-e-berco');
await bedsLink.press('Enter');
await lodging.waitForURL('https://praia.digital'+bedsPath);
await lodging.locator('#triagem-camas-e-berco:target:focus').waitFor({state:'visible'});
const beds = lodging.locator('#triagem-camas-e-berco:target');
await beds.getByRole('heading', {name:'Camas e berço para um grupo', exact:true}).waitFor({state:'visible'});
const bedsCopy = await beds.innerText();
assert.match(bedsCopy, /Exemplo fictício.*até seis hóspedes.*camas separadas e um berço/s);
assert.match(bedsCopy, /A equipe confere a configuração, a possibilidade de berço e se o bebê entra no limite anunciado/);
assert.match(bedsCopy, /O limite anunciado não informa o tipo nem a quantidade de camas.*não calcula lotação, não confirma disponibilidade, não faz reservas nem envia mensagens/s);
assert.equal(await beds.locator('form,input,button,textarea,select').count(),0);
assert.ok(await beds.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Beds example overflow');
const checkBeds = beds.getByRole('link', {name:'Use o roteiro de conferência do anúncio', exact:true});
assert.deepEqual(await beds.getByRole('link').evaluateAll(links=>links.map(link=>link.getAttribute('href'))), ['/apps/guia-de-uso.html#revisao-anuncios']);
await lodging.keyboard.press('Tab');
assert.ok(await checkBeds.evaluate(link=>link===document.activeElement));
await Promise.all([
 lodging.waitForURL('https://praia.digital/apps/guia-de-uso.html#revisao-anuncios'),
 lodging.keyboard.press('Enter'),
]);
const bedsGuide = lodging.locator('#revisao-anuncios:target');
await bedsGuide.getByRole('heading', {name:'Da ficha à conferência do anúncio publicado', exact:true}).waitFor({state:'visible'});
assert.match(await bedsGuide.innerText(), /capacidade de hóspedes e quantidade de camas/);
await lodging.close();
const occupancyCase = await context.newPage();
await occupancyCase.goto('https://praia.digital/cases/rede-aplicativos-praia-digital.html#ocupacao-e-cenario-mensal');
const exerciseTitle = occupancyCase.locator('#ocupacao-e-cenario-mensal:target');
await exerciseTitle.waitFor({state:'visible'});
assert.equal(await exerciseTitle.innerText(), 'Quais noites passam para o cenário mensal?');
const exerciseIntro = exerciseTitle.locator('xpath=following-sibling::p[1]');
assert.match(await exerciseIntro.innerText(), /Exercício fictício.*30 noites.*Seis foram bloqueadas.*24 disponíveis.*12 noites efetivamente ocupadas.*uma cancelada e uma sem comparecimento/s);
const exerciseSteps = exerciseTitle.locator('xpath=following-sibling::ol[1]');
assert.match(await exerciseSteps.innerText(), /12 de 24 noites disponíveis, ou 50%.*digite 12.*não 50%.*Nada é transferido/s);
const occupancyPath = '/anfitrioes/central-priceplabs.html#ocupacao-do-periodo';
const occupancyLink = exerciseSteps.getByRole('link',{name:'calculadora de ocupação do período',exact:true});
assert.equal(await occupancyLink.getAttribute('href'),occupancyPath);
await occupancyLink.press('Enter');
await occupancyCase.waitForURL('https://praia.digital'+occupancyPath);
const occupancy = occupancyCase.locator('#ocupacao-do-periodo:target');
await occupancy.getByRole('spinbutton',{name:'Noites do período',exact:true}).fill('30');
await occupancy.getByRole('spinbutton',{name:'Noites bloqueadas',exact:true}).fill('6');
const occupied = occupancy.getByRole('spinbutton',{name:'Noites reservadas',exact:true});
await occupied.fill('12');
await occupancy.getByRole('button',{name:'Calcular ocupação do período',exact:true}).press('Enter');
const occupancyOutput = occupancy.locator('#periodo-resultado');
assert.match(await occupancyOutput.innerText(), /Ocupação do período: 50\s*%/);
const occupancyMetricNote = occupancy.locator('#periodo-nota-metrica');
await occupancyMetricNote.getByText('Confira qual taxa está comparando.',{exact:true}).waitFor({state:'visible'});
assert.match(await occupancyMetricNote.innerText(), /mesmo imóvel e as mesmas datas.*No Dynamic Pricing, a ocupação total pode contar noites bloqueadas junto com as reservadas.*A ocupação ajustada exclui da base os bloqueios identificados.*nem toda integração distingue bloqueios de reservas/s);
const metricSource = occupancyMetricNote.getByRole('link',{name:'guia de métricas do PriceLabs (abre em nova aba)',exact:true});
assert.equal(await metricSource.getAttribute('href'),'https://help.pricelabs.co/portal/pt/kb/articles/guia-de-metricas-do-gerador-de-relatorios');
assert.equal(await metricSource.getAttribute('target'),'_blank');
assert.equal(await metricSource.getAttribute('rel'),'noopener noreferrer');
assert.equal(await occupancyMetricNote.locator('a').count(),1);
await metricSource.focus();
assert.equal(await metricSource.evaluate(el=>el===document.activeElement),true);
assert.match(await occupancyOutput.innerText(), /Ocupação do período: 50\s*%/);
assert.ok(await occupancyCase.evaluate(()=>document.documentElement.scrollWidth<=innerWidth), 'Ocupação reference note overflow at '+width+'px');
console.log('PriceLabs occupancy definitions passed at '+width+'px (source readable by keyboard, calculation unchanged)');
const lateArrival = await context.newPage();
await assertLateArrivalPair(lateArrival, width, true);
await lateArrival.close();
if (width === 390) {
  const withoutJs = await browser.newContext({ javaScriptEnabled:false,viewport:{width:320,height:900} });
  try {
    await withoutJs.route('**/*',routeSite);
    await assertLateArrivalPair(await withoutJs.newPage(),320,false);
    await assertRealEstatePartnership(await withoutJs.newPage(),320,false);
    await assertListingEmailContact(await withoutJs.newPage(),320,false);
    await assertBalsaEditorialCase(await withoutJs.newPage(),320,false);
    await assertHomeBertiogaEditorialCase(await withoutJs.newPage(),320,false);
    await assertHostArticleEmail(await withoutJs.newPage(),320,false);
    await assertHostHubCommercialEmail(await withoutJs.newPage(),320,false);
    await assertMonthlySimulatorAnnualLink(await withoutJs.newPage(),320,false);
    await assertManagementComparisonCase(await withoutJs.newPage(),320,false);
    await assertHomeManagementMode(await withoutJs.newPage(),320,false);
    await assertCheckoutArticlePlanner(await withoutJs.newPage(),320,false);
    await assertCheckoutTechnicalCase(await withoutJs.newPage(),320,false);
    await assertHostArticlesIllustrativeCases(await withoutJs.newPage(),320,false);
  } finally { await withoutJs.close(); }
}
const monthlyPath = '/anfitrioes/central-stays.html#calculadora';
const nextMonthly = occupancy.getByRole('link',{name:'abra a calculadora mensal da Central Stays (abre em nova aba)',exact:true});
assert.equal(await nextMonthly.getAttribute('href'),monthlyPath);
const [monthlyPopup] = await Promise.all([occupancyCase.waitForEvent('popup'),nextMonthly.press('Enter')]);
await monthlyPopup.waitForURL('https://praia.digital'+monthlyPath);
const staysNights = monthlyPopup.getByRole('spinbutton',{name:'Noites ocupadas no mês',exact:true});
assert.equal(await staysNights.inputValue(),await staysNights.getAttribute('value'),'No occupied nights transferred to the new tab');
await staysNights.fill('12');
assert.equal(await staysNights.inputValue(),'12');
assert.ok(await monthlyPopup.locator('#calc-result').isVisible());
assert.equal(await occupied.inputValue(),'12','The occupancy scenario is preserved in the original tab');
assert.match(await occupancyOutput.innerText(), /Ocupação do período: 50\s*%/);
await monthlyPopup.close();
await occupancyCase.close();
const stays=await context.newPage();
await stays.goto('https://praia.digital/anfitrioes/central-stays.html');
await stays.getByRole('link',{name:'Calcular cenário ↓',exact:true}).press('Enter');
await stays.waitForURL('**/anfitrioes/central-stays.html#calculadora');
const monthly=stays.getByRole('region',{name:'Calculadora de cenário mensal',exact:true});
const booked=monthly.getByRole('spinbutton',{name:'Noites ocupadas no mês',exact:true});
const calculateMonthly=monthly.getByRole('button',{name:'Calcular estimativa',exact:true});
const monthlyError=monthly.locator('#nights-error');
const monthlyResults=monthly.locator('#calc-result');
assert.equal(await monthlyError.getAttribute('role'),'status');
const describedBy='nights-help nights-error';
assert.equal(await booked.getAttribute('aria-describedby'),describedBy);
assert.ok(await monthly.locator('#nights-help').isVisible());
async function expectMonthly(gross,fees,net){
 assert.ok(await monthlyResults.isVisible());
 assert.equal(await monthlyError.textContent(),'');
 assert.equal(await booked.getAttribute('aria-invalid'),null);
 const values=await monthlyResults.locator('strong').allTextContents();
 assert.deepEqual(values.map(text=>text.replace(/\s+/g,'')),[gross,fees,net]);
}
await expectMonthly('R$5.250,00','R$787,50','R$3.262,50');
for (const [value, feedback] of [
 ['',/Se nenhuma, digite 0/], ['15.5',/número inteiro/], ['32',/de 0 a 31/], ['-1',/de 0 a 31/],
]) {
 await booked.fill(value);
 assert.equal(await booked.inputValue(),value);
 assert.equal(await monthlyResults.isVisible(),false);
 assert.ok(await monthlyError.isVisible());
 assert.equal(await booked.getAttribute('aria-invalid'),'true');
 assert.equal(await booked.getAttribute('aria-describedby'),describedBy);
 assert.match(await monthlyError.innerText(),feedback);
 await calculateMonthly.press('Enter');
 assert.equal(await monthlyResults.isVisible(),false);
 assert.ok(await booked.evaluate(input=>input===document.activeElement));
}
await booked.fill('0');
await expectMonthly('R$0,00','R$0,00','-R$1.200,00');
await booked.fill('31');
await expectMonthly('R$10.850,00','R$1.627,50','R$8.022,50');
await booked.fill('');
await monthly.getByRole('spinbutton',{name:'Diária média (R$)',exact:true}).fill('400');
assert.equal(await monthlyResults.isVisible(),false);
await booked.fill('1');
await expectMonthly('R$400,00','R$60,00','-R$860,00');
const nightly = monthly.getByRole('spinbutton',{name:'Diária média (R$)',exact:true});
const fees = monthly.getByRole('spinbutton',{name:'Comissões e taxas (%)',exact:true});
const expenses = monthly.getByRole('spinbutton',{name:'Outros custos mensais (R$)',exact:true});
for (const [field,id,valid,invalidValues] of [
 [nightly,'nightly','400',[['',/Use 0/],['-0.01',/maior que zero/],['1.001',/duas casas decimais/]]],
 [fees,'fees','15',[['',/Use 0/],['-0.1',/0 a 100/],['105',/0 a 100/],['15.15',/uma casa decimal/]]],
 [expenses,'expenses','1200',[['',/Use 0/],['-1',/maior que zero/],['1.001',/duas casas decimais/]]],
]) {
 const feedback = monthly.locator('#'+id+'-error');
 assert.equal(await field.getAttribute('aria-describedby'),id+'-error');
 assert.equal(await feedback.getAttribute('role'),'status');
 for (const [value,message] of invalidValues) {
  await field.fill(value);
  assert.equal(await field.inputValue(),value,'Do not replace or clamp the entered value');
  assert.equal(await field.getAttribute('aria-invalid'),'true');
  assert.match(await feedback.innerText(),message);
  assert.ok(await monthlyResults.isHidden(),'Hide the stale result for every invalid field');
  await calculateMonthly.press('Enter');
  assert.ok(await field.evaluate(input=>input===document.activeElement));
  assert.ok(await monthlyResults.isHidden());
 }
 await field.fill(valid);
 assert.equal(await feedback.textContent(),'');
 assert.equal(await field.getAttribute('aria-invalid'),null);
 await expectMonthly('R$400,00','R$60,00','-R$860,00');
}
await fees.fill('105');
await nightly.fill('');
await calculateMonthly.press('Enter');
assert.ok(await nightly.evaluate(input=>input===document.activeElement),'Focus the first invalid field in order');
await nightly.fill('350.25');
await calculateMonthly.press('Enter');
assert.ok(await fees.evaluate(input=>input===document.activeElement),'Focus the remaining invalid field after correction');
await fees.fill('100');
await expenses.fill('0');
await expectMonthly('R$350,25','R$350,25','R$0,00');
await fees.fill('0');
await expectMonthly('R$350,25','R$0,00','R$350,25');
await nightly.fill('0');
await expectMonthly('R$0,00','R$0,00','R$0,00');
assert.equal(await fees.getAttribute('aria-invalid'),null);
assert.equal(await nightly.getAttribute('aria-invalid'),null);
assert.equal(await expenses.getAttribute('aria-invalid'),null);
assert.ok(await stays.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Central Stays horizontal overflow');
console.log(`Central Stays monthly calculator passed at ${width}px: field errors, range/precision, empty, keyboard focus, stale results, valid zero and negative balance`);
await stays.close();
const kit=await context.newPage();
await kit.goto('https://praia.digital/servicos-ia.html');
const commerce=kit.locator('#segmentos article').filter({has:kit.getByRole('heading',{name:'Comércio e marketplaces',exact:true})});
const kitLink=commerce.getByRole('link',{name:'Veja um exemplo fictício de disponibilidade de kit',exact:true});
assert.equal(await kit.locator('a[href="/ia/ia-atendimento.html#disponibilidade-do-kit"]').count(),1);
assert.equal(await kitLink.getAttribute('href'),'/ia/ia-atendimento.html#disponibilidade-do-kit');
await kitLink.press('Enter');
await kit.waitForURL('https://praia.digital/ia/ia-atendimento.html#disponibilidade-do-kit');
const kitDemo=kit.locator('#disponibilidade-do-kit:target');
await kitDemo.getByRole('heading',{name:'Quantos kits poderiam ser montados?',exact:true}).waitFor({state:'visible'});
const kitText=await kitDemo.innerText();
assert.match(kitText,/Exemplo fictício.*7 panos fictícios.*4 escovas fictícias.*até 3 kits teóricos/s);
assert.match(kitText,/não significa que três kits estejam disponíveis para venda/);
assert.match(kitText,/reservas de componentes e kits.*sincronizados.*canal do pedido/s);
assert.match(kitText,/não acessa estoques, não atualiza anúncios e não envia mensagens/);
assert.equal(await kitDemo.locator('form,input,button,textarea,select').count(),0);
assert.ok(await kitDemo.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Kit example overflow');
await kit.close();
await assertRevisorDemoCopy(await context.newPage(),width);
await assertServiceFirstRealEstate(await context.newPage(),width);
await assertHomeRevisorOrAutomationCase(await context.newPage(),width);
await assertOwnerListingReview(await context.newPage(),width);
await assertParkingGuidePromotion(await context.newPage(),width);
await assertBertiogaBeforeVisit(await context.newPage(),width);
await assertManualFirstContactCase(await context.newPage(),width);
await assertBalsaEditorialCase(await context.newPage(),width,true);
await assertHomeBertiogaEditorialCase(await context.newPage(),width,true);
await assertHostArticleEmail(await context.newPage(),width,true);
await assertHostHubCommercialEmail(await context.newPage(),width,true);
await assertMonthlySimulatorAnnualLink(await context.newPage(),width,true);
await assertManagementComparisonCase(await context.newPage(),width,true);
await assertHomeManagementMode(await context.newPage(),width,true);
await assertCheckoutArticlePlanner(await context.newPage(),width,true);
await assertCheckoutTechnicalCase(await context.newPage(),width,true);
await assertHostArticlesIllustrativeCases(await context.newPage(),width,true);
await context.close();}
console.log('Service safety:3 pages at390/1280, no unverified mapped checkout links, legacy pause/success-query, preview/back, screenshots passed');}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
