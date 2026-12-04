// Offline browser QA against navigation-prepared HTML; no external network/submissions.
const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),built=process.env.CITY_PREVIEW_ROOT;
const data=require('../data/city-guides.json'),output=path.join(root,'.audit/city-guides/browser');
const origin='https://praia.digital',mime={'.html':'text/html; charset=utf-8','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp'};
async function worksLinkByKeyboard(page, slug, javaScriptEnabled) {
 const clause=page.getByRole('navigation',{name:'Nesta página',exact:true}).getByRole('link',{name:'Referências locais',exact:true});
 const works=page.locator('#visita').getByRole('link',{name:'Obras e desvios na SP-055 (Concessionária Novo Litoral)',exact:true});
 const official='https://novolitoral.com.br/obras/';
 assert.equal(await works.getAttribute('href'),official);
 await clause.focus();
 await Promise.all([page.waitForURL(url=>url.hash==='#visita'),page.keyboard.press('Enter')]);
 await page.keyboard.press('Tab');
 assert(await works.evaluate(el=>el===document.activeElement && el.matches(':focus-visible')),slug+': next Tab reaches the CNL link');
 assert(await works.evaluate(el=>[...el.getClientRects()].every(rect=>{
  const point=document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2);
  return rect.width>0 && rect.height>0 && !!point && el.contains(point);
 })),slug+': focused external link is not obscured');
 // Intercept the target: validate navigation without sending a request outside the test.
 await page.route(official,route=>route.fulfill({status:204}),{times:1});
 const [response]=await Promise.all([
  page.waitForResponse(res=>res.url()===official && res.request().isNavigationRequest()),
  page.keyboard.press('Enter')
 ]);
 assert.equal(response.request().method(),'GET');
 assert.equal(response.request().frame(),page.mainFrame());
 console.log(`${page.viewportSize().width}px: ${slug} → referência oficial de obras da SP-055 por teclado (JS ${javaScriptEnabled})`);
}
(async()=>{
 fs.mkdirSync(output,{recursive:true});
 console.log('Launching offline city guide browser checks');
 const browser=await chromium.launch({headless:true,...(process.env.CITY_BROWSER_CHANNEL?{channel:process.env.CITY_BROWSER_CHANNEL}:{})});const results=[];
 try{
 for(const width of [375,1280]){
  const ctx=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});
  const failed=[];
  await ctx.route('**/*',async route=>{
   const req=route.request(),u=new URL(req.url());assert.equal(req.method(),'GET');
   if(u.origin!==origin)return route.abort();
   let rel=decodeURIComponent(u.pathname);if(rel.endsWith('/'))rel+='index.html';
   let f=path.join(root,rel);if(built&&fs.existsSync(path.join(built,rel)))f=path.join(built,rel);
   if(!fs.existsSync(f)){failed.push(rel);return route.fulfill({status:404,body:'Not found'});}
   return route.fulfill({status:200,contentType:mime[path.extname(f)]||'application/octet-stream',body:fs.readFileSync(f)});
  });
  const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(15000);page.setDefaultNavigationTimeout(30000);
  for(const c of data.cities){
   console.log(`Checking ${c.slug} at ${width}px`);
   await page.goto(origin+`/cidades/${c.slug}.html`);await page.locator('h1').waitFor();
   assert.equal(await page.locator('h1').count(),1);
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),c.slug+' overflow');
   await page.keyboard.press('Tab');assert.equal(await page.evaluate(()=>document.activeElement.textContent.trim()),'Ir para o conteúdo');
   await Promise.all([
    page.waitForURL(url=>url.hash==='#conteudo'),
    page.keyboard.press('Enter')
   ]);
   assert.equal(new URL(page.url()).hash,'#conteudo');
   if(data.sp055WorksReference.citySlugs.includes(c.slug)) await worksLinkByKeyboard(page,c.slug,true);
   await page.locator('summary').first().click();assert(await page.locator('details').first().getAttribute('open')!==null);
   if(['bertioga','cubatao','iguape','ilha-comprida'].includes(c.slug)){
    await page.evaluate(()=>scrollTo(0,0));
    await page.screenshot({path:path.join(output,`${c.slug}-${width}.png`),fullPage:true});
   }
   await page.getByRole('link',{name:`Ver imóveis em ${c.name}`,exact:true}).first().click();
   await page.locator('#search-status').waitFor();
   assert.equal(await page.locator('#cidade-filtro').inputValue(),c.name);
   const meta=await page.locator('.property-card .property-meta').allTextContents();
   const cards=await page.locator('.property-card').count();
   for(let i=0;i<cards;i++) {
    const card=page.locator('.property-card').nth(i);
    const neighborhoodOnly=await card.locator('a[href="imoveis/casa-jardim-indaia-180m2.html"]').count();
    const expected=neighborhoodOnly && c.slug==='bertioga'?'Jardim Indaiá':c.name;
    assert((await card.locator('.property-meta').first().textContent()).startsWith(expected));
   }
   if(['cananeia','cubatao','iguape','ilha-comprida'].includes(c.slug)){assert.equal(cards,0);assert((await page.locator('.imoveis-empty').textContent()).includes('Nenhum imóvel'));}
   if(c.slug==='bertioga'){
    assert.equal(cards,16);
    assert.equal(await page.locator('a[href*="apartamento-alto-padrao-bertioga"]').count(),0);
    await page.locator('#tipo-filtro').selectOption('Aluguel');
    assert.equal(await page.locator('.property-card').count(),0);
    assert(await page.locator('.imoveis-empty').isVisible());
    await page.locator('#tipo-filtro').selectOption('Venda');
    assert.equal(await page.locator('.property-card').count(),16);
    assert.equal(await page.locator('.property-card a[href*="apartamento-vista-linda-77m2"]').count(),1);
   }
   results.push({city:c.name,width,cards,passed:true});
   console.log(`Passed ${c.slug} at ${width}px: ${cards} cards`);
  }
  await page.goto(origin+'/imoveis/casa-rio-da-praia-100m2.html');
  assert.equal(await page.locator('.gallery figure').count(),14);
  await page.locator('img').evaluateAll(images=>images.forEach(img=>img.loading='eager'));
  await page.waitForFunction(()=>[...document.images].every(img=>img.complete&&img.naturalWidth>0));
  assert.equal(await page.locator('img').count(),15);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Rio da Praia overflow');
  assert((await page.locator('h1').textContent()).includes('Rio da Praia'));
  assert((await page.locator('.price').textContent()).includes('690.000'));
  await page.screenshot({path:path.join(output,`rio-praia-${width}.png`),fullPage:true});
  results.push({listing:'casa-rio-da-praia-100m2',width,photos:14,passed:true});
  await page.goto(origin+'/imoveis.html?cidade=Bertioga&finalidade=Venda&tipo=casa');
  const listingCard=page.locator('.property-card').filter({has:page.locator('a[href="imoveis/sobrado-indaia-94m2.html"]')});
  assert.equal(await listingCard.count(),1);
  assert.equal(await listingCard.locator('[itemprop="availability"]').count(),0);
  await listingCard.getByRole('link',{name:'Ver detalhes',exact:true}).click();
  assert.equal(new URL(page.url()).pathname,'/imoveis/sobrado-indaia-94m2.html');
  assert.match(await page.locator('h1').textContent(),/2 dormitórios.*Indaiá/);
  assert.match(await page.locator('.price').textContent(),/1\.500\.000/);
  assert.equal(await page.locator('.gallery:not([aria-labelledby="mapas-galeria"]) figure').count(),9);
  assert.equal(await page.locator('.gallery[aria-labelledby="mapas-galeria"] figure').count(),2);
  assert.match(await page.locator('.cover img').getAttribute('src'),/01-varanda-terrea-jardim\.webp$/);
  await page.locator('img').evaluateAll(images=>images.forEach(img=>img.loading='eager'));
  await page.waitForFunction(()=>[...document.images].every(img=>img.complete&&img.naturalWidth>0));
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Sobrado Indaiá overflow');
  results.push({listing:'sobrado-indaia-94m2',width,photos:9,passed:true});
  await page.goto(origin+'/imoveis.html?cidade=Bertioga&finalidade=Venda&tipo=apartamento');
  const saocSlug='apartamento-vicente-carvalho-ii-saoc-45m2';
  const saocCard=page.locator('.property-card').filter({has:page.locator('a[href="imoveis/'+saocSlug+'.html"]')});
  assert.equal(await saocCard.count(),1);
  assert.equal(await saocCard.getByRole('link').count(),1);
  await saocCard.getByRole('link',{name:'Ver detalhes',exact:true}).click();
  assert.equal(new URL(page.url()).pathname,'/imoveis/'+saocSlug+'.html');
  assert.match(await page.locator('h1').textContent(),/Apartamento de 2 dormitórios.*Vicente de Carvalho II/);
  assert.match(await page.locator('.price').textContent(),/235\.000/);
  assert.match(await page.locator('.hero').textContent(),/Corretora de imóveis · CRECI-SP 303939-F/);
  assert.equal(await page.locator('a[href*="wa.me"],a[href*="whatsapp"]').count(),0);
  const mailto=await page.getByRole('link',{name:'Consultar por e-mail'}).getAttribute('href');
  assert.equal(new URL(mailto).pathname,'comercial@praia.digital');
  assert.equal(new URL(mailto).searchParams.has('body'),false);
  assert.equal(await page.locator('.gallery figure').count(),6);
  assert.equal(await page.locator('.gallery figure').nth(2).locator('img').getAttribute('alt'),'Dormitório com janela');
  await page.locator('img').evaluateAll(images=>images.forEach(img=>img.loading='eager'));
  await page.waitForFunction(()=>[...document.images].every(img=>img.complete&&img.naturalWidth>0));
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Apartamento SAOC overflow');
  results.push({listing:saocSlug,width,photos:6,passed:true});
  await page.goto(origin+'/imoveis.html?cidade=Bertioga&finalidade=Venda&tipo=apartamento');
  const chacaraSlug='apartamento-chacara-vista-linda-65m2';
  const chacaraCard=page.locator('.property-card').filter({has:page.locator('a[href="imoveis/'+chacaraSlug+'.html"]')});
  assert.equal(await chacaraCard.count(),1);
  assert.equal(await chacaraCard.locator('[itemprop="availability"]').count(),0);
  assert.equal(await page.locator('a[href="imoveis/apartamento-vista-linda-65m2.html"]').count(),1);
  assert.equal(await page.locator('a[href="imoveis/apartamento-vista-linda-77m2.html"]').count(),1);
  await chacaraCard.getByRole('link',{name:'Ver detalhes',exact:true}).click();
  assert.equal(new URL(page.url()).pathname,'/imoveis/'+chacaraSlug+'.html');
  assert.match(await page.locator('h1').textContent(),/Chácara Vista Linda/);
  assert.match(await page.locator('.price').textContent(),/298\.000/);
  assert.equal(await page.locator('.gallery figure').count(),10);
  assert.equal(await page.locator('a[href*="wa.me"],a[href*="whatsapp"]').count(),0);
  const chacaraMailto=await page.getByRole('link',{name:'Consultar por e-mail'}).getAttribute('href');
  assert.equal(new URL(chacaraMailto).pathname,'comercial@praia.digital');
  await page.locator('img').evaluateAll(images=>images.forEach(img=>img.loading='eager'));
  await page.waitForFunction(()=>[...document.images].every(img=>img.complete&&img.naturalWidth>0));
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Chácara Vista Linda overflow');
  results.push({listing:chacaraSlug,width,photos:10,passed:true});
  await page.goto(origin+'/cidades/');assert.equal(await page.locator('.city-card').count(),16);assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.screenshot({path:path.join(output,`index-${width}.png`),fullPage:true});
  assert.deepEqual(errors,[]);assert.deepEqual(failed,[]);await ctx.close();
 }
 const ctx=await browser.newContext({javaScriptEnabled:false,viewport:{width:375,height:900}});
 await ctx.route('**/*',route=>{
  const u=new URL(route.request().url());if(u.origin!==origin)return route.abort();let rel=u.pathname;if(rel.endsWith('/'))rel+='index.html';
  const f=built&&fs.existsSync(path.join(built,rel))?path.join(built,rel):path.join(root,rel);
  return route.fulfill({contentType:mime[path.extname(f)]||'text/plain',body:fs.readFileSync(f)});
 });
 console.log('Checking city guides without JavaScript');
 const page=await ctx.newPage();page.setDefaultTimeout(15000);page.setDefaultNavigationTimeout(30000);await page.goto(origin+'/cidades/');assert.equal(await page.locator('.city-card').count(),16);
 await page.goto(origin+'/cidades/bertioga.html');assert.equal(await page.locator('h1').count(),1);assert(await page.locator('#fontes').isVisible());
 for(const slug of data.sp055WorksReference.citySlugs){
  await page.goto(origin+`/cidades/${slug}.html`);
  await worksLinkByKeyboard(page,slug,false);
 }
 await ctx.close();
 fs.writeFileSync(path.join(output,'results.json'),JSON.stringify({results,noJavaScript:true},null,2));console.log(`${results.length} city/viewport flows and no-JavaScript guides passed.`);
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});


