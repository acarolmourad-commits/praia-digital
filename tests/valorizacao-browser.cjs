const {checkAppLinkTargets} = require('./check-app-link-targets.cjs');
const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.join(__dirname,'..');
(async()=>{
const browser=await chromium.launch({headless:true});
for(const width of [320,390,1280]){
const page=await browser.newPage({viewport:{width,height:900}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
await page.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='local.test')return route.abort();let p=path.join(root,u.pathname);if(u.pathname.endsWith('/'))p=path.join(p,'index.html');if(!fs.existsSync(p)||!fs.statSync(p).isFile())return route.abort();if(p.endsWith('shared.js')||p.endsWith('related-ads.js'))return route.fulfill({body:''});await route.fulfill({path:p});});
await page.goto('http://local.test/apps/calculadora-valorizacao/');
const click=()=>page.locator('#calcular').click();
const result=page.getByRole('region',{name:'Resultado da projeção',exact:true});
const resultTitle=page.getByRole('heading',{level:2,name:'Resultado da projeção',exact:true});
const active=el=>el.evaluate(node=>node===document.activeElement);
const navigations=[], submissions=[];
page.on('framenavigated',f=>{if(f===page.mainFrame())navigations.push(f.url());});
page.on('request',r=>{if(['document','xhr','fetch'].includes(r.resourceType()))submissions.push(r.url());});
const years=page.locator('#anos');
await years.focus();
await years.press('End');await years.press('Backspace');await years.pressSequentially('2'); // Real edit 10 → 12, deferred change on blur.
assert.equal(await years.inputValue(),'12');
const unchanged=await years.evaluate(el=>[ {isComposing:true},{keyCode:229},{repeat:true},{altKey:true},{ctrlKey:true},{metaKey:true},{shiftKey:true} ].map(flags=>{
 const event=new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true,...flags});
 if(flags.keyCode)Object.defineProperty(event,'keyCode',{value:flags.keyCode});
 return el.dispatchEvent(event);
}));
assert.deepEqual(unchanged,[true,true,true,true,true,true,true]);
await page.locator('#cenario').evaluate(el=>el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true})));
assert(await page.locator('#res').isHidden());
await years.press('Enter');
assert(await result.isVisible());assert(await active(resultTitle));
assert.equal(await page.locator('#prazo').textContent(),'12');
assert(await resultTitle.evaluate(el=>{const r=el.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight;}));
for(const id of ['valor','taxa','anos','cdi']){
 const field=page.locator('#'+id);
 const defaultValue=await field.evaluate(el=>el.defaultValue);
 await field.fill('');await field.press('Enter');
 assert(await page.locator('#erro').isVisible());assert(await page.locator('#res').isHidden());
 assert.equal(await field.getAttribute('aria-invalid'),'true');assert(await active(field));
 await field.fill(defaultValue);await field.press('Enter');
 assert(await result.isVisible());assert(await active(resultTitle));
}
await years.fill('11');assert(await page.locator('#res').isHidden());
await click();assert(await result.isVisible());assert(await active(resultTitle));
await years.fill('10');assert(await page.locator('#res').isHidden());
assert.deepEqual(navigations,[]);assert.deepEqual(submissions,[]);
console.log('Projection Enter / click, deferred edit, native invalid focus, modifiers/IME and no navigation/fetch at '+width+'px');
assert(await page.locator('#res').isHidden());await click();assert((await page.locator('#dica').textContent()).includes('mesmo valor'));
for(const id of ['valor','taxa','anos','cdi']){const old=await page.locator('#'+id).inputValue();await page.locator('#'+id).fill('');assert(await page.locator('#res').isHidden());await click();assert(await page.locator('#erro').isVisible());assert.equal(await page.locator('#'+id).getAttribute('aria-invalid'),'true');await page.locator('#'+id).fill(old);await click();}
await page.locator('#cenario').selectOption('5');assert(await page.locator('#res').isHidden());assert.equal(await page.locator('#taxa').inputValue(),'5');await click();
await page.locator('#taxa').fill('-100');assert.equal(await page.locator('#cenario').inputValue(),'custom');await click();assert((await page.locator('#vfImo').textContent()).includes('0,00'));
for(const [id,value] of [['taxa','-200'],['cdi','-200'],['anos','1.5'],['valor','0'],['anos','51']]){const old=await page.locator('#'+id).inputValue();await page.locator('#'+id).fill(value);await click();assert(await page.locator('#res').isHidden());assert(await page.locator('#erro').isVisible());await page.locator('#'+id).fill(old);await click();}
await page.locator('#cdi').fill('-100');await click();assert((await page.locator('#dica').textContent()).includes('mesmo valor'));
await page.locator('#cenario').selectOption('0');await page.locator('#cdi').fill('0');await click();await click();assert((await page.locator('#dica').textContent()).includes('mesmo valor'));assert(!/NaN|Infinity/.test(await page.locator('#res').innerText()));
const annualized=page.getByRole('heading',{level:3,name:'Quanto um imóvel valoriza por ano?'});
assert.equal(await annualized.count(),1);
assert(await annualized.isVisible());
assert.equal(await annualized.getAttribute('id'),'quanto-um-imovel-valoriza-por-ano');
const formulaCard=annualized.locator('..');
assert.match(await formulaCard.innerText(),/hipótese escolhida por você, não uma previsão\./);
const openingExample=page.locator('#tool-main .card').first().locator('p').filter({hasText:'Exemplo hipotético:'});
assert.equal(await openingExample.count(),1);
assert(await openingExample.isVisible());
assert.match(await openingExample.innerText(),/R\$ 300\.000 a 10% ao ano por dois anos passam a R\$ 363\.000/);
assert.match(await openingExample.innerText(),/R\$ 63\.000 de aumento, ou 21% acumulados/);
assert(await openingExample.evaluate(el => Boolean(el.compareDocumentPosition(document.getElementById('valor')) & Node.DOCUMENT_POSITION_FOLLOWING)));
await page.locator('#valor').fill('300000');
await page.locator('#taxa').fill('10');
await page.locator('#anos').fill('2');
await click();
assert.match(await page.locator('#vfImo').innerText(),/363\.000,00/);
assert.match(await page.locator('#gImo').innerText(),/63\.000,00/);
assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.deepEqual(errors,[]);
const body=await page.locator('body').innerText();for(const text of ['15,2%','Médio litoral','13,5%','Faixa típica','Regra prática:','maior valorização 12m'])assert(!body.includes(text));
await checkAppLinkTargets(page, root);
await page.close();
}
const noJs=await browser.newPage({javaScriptEnabled:false,viewport:{width:320,height:750}});
await noJs.route('**/*',route=>new URL(route.request().url()).pathname==='/apps/calculadora-valorizacao/'?route.fulfill({path:path.join(root,'apps/calculadora-valorizacao/index.html')}):route.abort());
await noJs.goto('http://local.test/apps/calculadora-valorizacao/');
await noJs.locator('#anos').press('Enter');await noJs.locator('#calcular').click();
const noJsNotice=noJs.locator('main noscript p');
assert.equal(await noJsNotice.count(),1);assert(await noJsNotice.isVisible());
assert.equal(await noJsNotice.innerText(),'Ative JavaScript para calcular. Nenhum resultado é produzido sem ele.');
assert(await noJs.locator('#res').isHidden());
assert.equal(noJs.url(),'http://local.test/apps/calculadora-valorizacao/');await noJs.close();
await browser.close();console.log('PASS valorizacao desktop/mobile, negative/zero rates, tie, presets, invalid/stale results and links');
})().catch(e=>{console.error(e);process.exit(1)});
