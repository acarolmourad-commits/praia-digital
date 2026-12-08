// Offline public Academy browsing; no external request, purchase, message or enrollment.
const {chromium}=require('playwright');
const fs=require('node:fs');const path=require('node:path');const assert=require('node:assert/strict');
const output=path.join(process.env.RUNNER_TEMP||'/tmp','academy-qa');fs.mkdirSync(output,{recursive:true});
const root=path.resolve(__dirname,'..');const catalog=require('../education/assets/catalog.json');
(async()=>{const browser=await chromium.launch({headless:true});try{
 for(const width of [390,1280]){
  const context=await browser.newContext({viewport:{width,height:900}});
  await context.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url());assert.equal(req.method(),'GET');
   if(url.origin!=='https://praia.digital')return route.abort();
   const file=path.resolve(root,'.'+decodeURIComponent(url.pathname));
   if(!file.startsWith(root+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:'Missing'});
   const types={'.html':'text/html','.css':'text/css','.js':'application/javascript','.json':'application/json'};
   return route.fulfill({body:fs.readFileSync(file),contentType:types[path.extname(file)]||'text/plain'});
  });
  const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const paths=['/education/index.html','/education/cursos/index.html','/education/formacoes/index.html',...catalog.map(x=>x.path)];
  for(const p of paths){await page.goto('https://praia.digital'+p);assert.equal(await page.locator('h1').count(),1,p);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${width}:${p}`);assert.ok((await page.title()).length<160);}
  for(const course of catalog.filter(c=>c.kind==='Curso curto digital')){
   const missing=await page.goto('https://praia.digital/docs/academy/delivery/'+course.slug+'.html');
   assert.equal(missing.status(),404,'Private workbooks must not be in the public checkout');
   const sample=await page.goto('https://praia.digital/education/cursos/'+course.slug+'/amostra.html');
   assert.equal(sample.status(),200,course.slug);
   assert.match(await page.locator('body').innerText(),/amostra gratuita/i,course.slug);
  }
  await page.goto('https://praia.digital/education/cursos/index.html');await page.screenshot({path:path.join(output,`catalog-${width}.png`),fullPage:false});await page.getByLabel('Buscar por assunto').fill('pricelabs');assert.ok(await page.locator('[data-course]:visible').count()>=1);await page.getByLabel('Buscar por assunto').fill('imoveis');assert.ok(await page.locator('[data-course]:visible').count()>1);await page.getByLabel('Buscar por assunto').fill('zzzz-no-such-course');assert.equal(await page.locator('[data-course]:visible').count(),0);await page.getByLabel('Buscar por assunto').fill('');assert.ok(await page.locator('[data-course]:visible').count()>50);
  await page.goto('https://praia.digital/education/cursos/airbnb-do-zero/index.html');await page.screenshot({path:path.join(output,`course-${width}.png`),fullPage:true});await page.getByRole('link',{name:'Ler amostra gratuita'}).click();assert.ok(page.url().endsWith('amostra.html'));await page.goBack();assert.ok(page.url().endsWith('index.html'));await page.getByRole('link',{name:'Solicitar matrícula',exact:true}).click();await page.locator('#selected-course').waitFor({state:'visible'});await page.screenshot({path:path.join(output,`checkout-${width}.png`),fullPage:true});assert.ok((await page.locator('#course-title').textContent()).includes('Airbnb'));await page.goBack();assert.ok(page.url().includes('airbnb-do-zero/index.html'));assert.deepEqual(errors,[]);await context.close();
 }

 // Two informational materials: follow the waitlist link without submitting data.
 const materialPaths = ['/produtos/checklist-premium/', '/produtos/planilha-avaliacao-imovel/'];
 const offlinePages = new Set(materialPaths.flatMap(p => [p + 'index.html', p + 'checkout.html']));
 for (const width of [320, 1280]) {
  const context = await browser.newContext({viewport:{width, height:900}, serviceWorkers:'block'});
  try {
   await context.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url());
    assert.equal(req.method(), 'GET', 'material test must never send form data');
    if (url.origin !== 'https://praia.digital' || !offlinePages.has(url.pathname)) return route.abort();
    return route.fulfill({body:fs.readFileSync(path.join(root, '.' + url.pathname)), contentType:'text/html'});
   });
   const page = await context.newPage();
   for (const materialPath of materialPaths) {
    const landing = 'https://praia.digital' + materialPath + 'index.html';
    const destination = 'https://praia.digital' + materialPath + 'checkout.html';
    assert.equal((await page.goto(landing)).status(), 200);
    const link = page.getByRole('link', {name:'Ver lista VIP', exact:true});
    const note = page.locator('#pagamento-inativo');
    assert.ok(await note.isVisible(), `missing visible availability note at ${width}px ${landing}`);
    assert.match(await note.innerText(), /O pagamento ainda não está ativo.*lista VIP.*não inicia uma compra/);
    assert.equal(await link.getAttribute('aria-describedby'), 'pagamento-inativo');
    assert.equal(await link.getAttribute('href'), destination);
    assert.equal(await page.getByRole('link', {name:'Comprar agora', exact:true}).count(), 0);
    assert.ok(await link.evaluate(el => {
     const message = document.getElementById(el.getAttribute('aria-describedby'));
     const inViewWidth = node => {
      const rect = node.getBoundingClientRect();
      return rect.left >= 0 && rect.right <= innerWidth && rect.height > 0;
     };
     return (message.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0 &&
      inViewWidth(el) && inViewWidth(message);
    }), `notice/link clipped or out of order at ${width}px ${landing}`);
    for (let i = 0; i < 30 && !await link.evaluate(el => el === document.activeElement); i++) {
     await page.keyboard.press('Tab');
    }
    assert.ok(await link.evaluate(el => el === document.activeElement), 'waitlist link must be keyboard reachable');
    await Promise.all([page.waitForURL(destination), page.keyboard.press('Enter')]);
    assert.match(await page.locator('#vip-overlay').textContent(), /Pagamento ainda não está ativo/);
    assert.equal(await page.locator('#vip-form').count(), 1);
    assert.ok(await page.locator('#vip-form input').evaluateAll(fields => fields.length > 0 && fields.every(el => el.value === '')));
   }
  } finally {
   await context.close();
  }
 }
 console.log('Academy desktop/mobile all catalog pages, search, sample and enrollment navigation passed');
 console.log('Inactive materials: both waitlist destinations reached by keyboard at 320px and 1280px');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exit(1)});
