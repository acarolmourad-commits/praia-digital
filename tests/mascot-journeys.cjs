// Real, offline browser checks. All requests are intercepted by app-catalog-browser.cjs.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const base = '/assets/mascotes/';
const topics = [
  ['imoveis', 'encontrar-imovel', ['teca'], ['teca']],
  ['analise', 'comprar-e-investir', [], ['teca']],
  ['anunciar', 'anunciar-imovel', ['gabi'], ['gabi']],
  ['central-airbnb-booking', 'airbnb-e-temporada', ['dudo'], ['dudo']],
  ['apps', 'aplicativos', ['navi'], ['navi']],
  ['academy', 'academy', ['bia'], ['bia']],
  ['profissionais', 'profissionais-e-empresas', ['caju','otto'], ['caju','otto']],
  ['inteligencia', 'guias-e-mercado', [], []],
];
async function validateImages(locator,names,label) {
  assert.equal(await locator.count(),names.length,label+' image count');
  const images=await locator.evaluateAll(async images => Promise.all(images.map(async i=>{
    i.loading='eager';
    await i.decode();
    const r=i.getBoundingClientRect();
    return {src:i.getAttribute('src'),alt:i.getAttribute('alt'),
      natural:[i.naturalWidth,i.naturalHeight], displayed:r.width>0&&r.height>0,
      inBounds:r.left>=-1&&r.right<=innerWidth+1};
  })));
  assert.deepEqual(images.map(i=>i.src),names.map(n=>base+n+'.webp'),label+' source mapping');
  for(const i of images) {
    assert.equal(i.alt,'',label+' decorative alt');
    assert.deepEqual(i.natural,[384,384],label+' real WebP dimensions');
    assert(i.displayed&&i.inBounds,label+' displayed inside viewport');
  }
}
async function noOverflow(page,label) {
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1&&document.body.scrollWidth<=innerWidth+1),label+' horizontal overflow');
}
async function verifyMascotJourneys(page,origin,width) {
  const output=process.env.HOMEPAGE_QA_OUTPUT;
  if(output)fs.mkdirSync(output,{recursive:true});
  await page.goto(origin+'/',{waitUntil:'load'});
  const grid=page.locator('#temas .topic-grid');
  await grid.scrollIntoViewIfNeeded();
  assert.equal(await grid.locator('a.topic-card').count(),8,'all 8 existing cards');
  assert.match(await page.locator('.pd-mascot-note').innerText(),/personagens ilustrativos/);
  await validateImages(grid.locator('.pd-topic-mascot img'),topics.flatMap(t=>t[2]),'home '+width);
  await noOverflow(page,'home '+width);
  if(output) await grid.screenshot({path:path.join(output,'mascotes-home-'+width+'.png'),animations:'disabled'});
  for(const [id,slug,homeNames,heroNames] of topics){
    await page.goto(origin+'/',{waitUntil:'load'});
    const card=page.locator('a.topic-card#'+id);
    const dest='/temas/'+slug+'.html';
    assert.equal(await card.getAttribute('href'),dest);
    await validateImages(card.locator('.pd-topic-mascot img'),homeNames,id+' '+width);
    if(homeNames.length) assert.equal(await card.locator('.pd-topic-visual').getAttribute('aria-hidden'),'true');
    await card.focus();
    assert(await card.evaluate(el=>el===document.activeElement),id+' keyboard focus');
    assert(await card.evaluate(el=>getComputedStyle(el).outlineStyle!=='none'),id+' visible focus');
    await Promise.all([page.waitForURL(origin+dest,{waitUntil:'load'}),page.keyboard.press('Enter')]);
    assert.equal(await page.locator('h1').count(),1);
    await validateImages(page.locator('.pd-hero-mascot img'),heroNames,slug+' '+width);
    if(heroNames.length) {
      assert.match(await page.locator('.pd-hero-cast').innerText(),/Guia visual ilustrativo/);
      if(output) await page.locator('.topic-hero').screenshot({path:path.join(output,'mascotes-'+slug+'-'+width+'.png'),animations:'disabled'});
    }
    await noOverflow(page,slug+' '+width);
  }
  console.log('Mascotes: 7 WebP decoded; all 8 homepage cards keyboard-accessible, theme routes verified, no horizontal overflow at '+width+'px');
}
module.exports={verifyMascotJourneys};
