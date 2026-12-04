const {checkAppLinkTargets} = require('./check-app-link-targets.cjs');
const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.join(__dirname,'..');
function routeLocal(site) { return site.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='local.test')return route.abort();let p=path.join(root,u.pathname);if(u.pathname.endsWith('/'))p=path.join(p,'index.html');if(!fs.existsSync(p)||!fs.statSync(p).isFile())return route.abort();if(p.endsWith('shared.js')||p.endsWith('related-ads.js'))return route.fulfill({body:''});await route.fulfill({path:p});}); }
(async()=>{
const browser=await chromium.launch({headless:true});
for(const width of [320,390,1280]){
const page=await browser.newPage({viewport:{width,height:900}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
await routeLocal(page);
await page.goto('http://local.test/apps/temporada-ou-anual/');
const click=()=>page.locator('#calcular').click();
const result=page.getByRole('region',{name:'Resultado da comparação',exact:true});
const assertResultFocused=async()=>{
 await result.waitFor({state:'visible'});
 assert(await result.evaluate(node=>node===document.activeElement && getComputedStyle(node).outlineStyle==='solid'));
 await page.waitForFunction(()=>{
  const heading=document.getElementById('resultado-comparacao').getBoundingClientRect();
  const sticky=document.querySelector('.pd-site-header')?.getBoundingClientRect().bottom ?? 0;
  return heading.top>=Math.max(0,sticky-1) && heading.bottom<=innerHeight;
 });
};
assert(await page.locator('#res').isHidden());
assert.equal(await page.evaluate(()=>window.scrollY),0,'no scroll on load');
assert.equal(await page.evaluate(()=>document.activeElement.tagName),'BODY');
await click();
await assertResultFocused();
assert((await page.locator('#la').textContent()).includes('2.400,00'));
const localComparisonUrl=page.url(), nights=page.locator('#noites');
const navigation=[];
const logRequest=request=>{if(request.isNavigationRequest()||request.method()!=='GET'||['fetch','xhr'].includes(request.resourceType()))navigation.push(request.url());};
page.on('request',logRequest);
await nights.press('Control+a');
await page.keyboard.type('18');
await nights.press('Enter');
await assertResultFocused();
assert.equal(await nights.inputValue(),'18');
const peak=await page.locator('#lt').textContent(), annual=await page.locator('#la').textContent();
await nights.fill('6');
assert(await page.locator('#res').isHidden());
await nights.press('Enter');
await assertResultFocused();
assert.notEqual(await page.locator('#lt').textContent(),peak);
assert.equal(await page.locator('#la').textContent(),annual);
await nights.fill('32');
await nights.press('Enter');
assert(await page.locator('#res').isHidden());
assert(await page.locator('#erro').isVisible());
assert(await nights.evaluate(el=>el===document.activeElement));
await nights.fill('12');
await page.locator('#calcular').press('Enter');
await assertResultFocused();
assert.equal(page.url(),localComparisonUrl);
assert.deepEqual(navigation,[]);
page.off('request',logRequest);
console.log(`${width}px: Enter/click focus the named result, typing/recovery preserved; invalid input keeps field focus, no network`);
for(const id of ['valor','diaria','noites','taxa','custos','anual','custosAnual']){const old=await page.locator('#'+id).inputValue();await page.locator('#'+id).fill('');assert(await page.locator('#res').isHidden());await click();assert(await page.locator('#erro').isVisible());assert.equal(await page.locator('#'+id).getAttribute('aria-invalid'),'true');await page.locator('#'+id).fill(old);await click();}
for(const [id,value] of [['valor','0'],['noites','32'],['noites','1.5'],['taxa','101'],['custosAnual','-1']]){const old=await page.locator('#'+id).inputValue();await page.locator('#'+id).fill(value);await click();assert(await page.locator('#res').isHidden());assert(await page.locator('#erro').isVisible());await page.locator('#'+id).fill(old);await click();}
await page.locator('#noites').fill('0');await page.locator('#anual').fill('0');await click();assert((await page.locator('#lt').textContent()).includes('-'));assert((await page.locator('#la').textContent()).includes('-'));
await page.locator('#custos').fill('400');await click();assert((await page.locator('#dica').textContent()).includes('iguais'));
await page.locator('#custos').fill('0');await page.locator('#custosAnual').fill('0');await click();await click();assert((await page.locator('#dica').textContent()).includes('iguais'));assert(!/NaN|Infinity/.test(await page.locator('#res').innerText()));
for(const [expenses,rent,contractExpenses,seasonAmount,annualAmount,description] of [
  ['126.25','150','151.12','-R$ 1,13','-R$ 1,12','O contrato anual tem saldo maior'],
  ['126.25','150','151.13','-R$ 1,13','-R$ 1,13','Os saldos do mês são iguais'],
  ['124','151.12','150','R$ 1,13','R$ 1,12','A temporada tem saldo maior'],
  ['124','151.13','150','R$ 1,13','R$ 1,13','Os saldos do mês são iguais'],
]){
  for(const [id,value] of Object.entries({diaria:'250.25',noites:'1',taxa:'50',custos:expenses,anual:rent,custosAnual:contractExpenses}))await page.locator('#'+id).fill(value);
  await page.locator('#calcular').press('Enter');
  assert.equal(await page.locator('#lt').textContent(),seasonAmount);
  assert.equal(await page.locator('#la').textContent(),annualAmount);
  assert((await page.locator('#dica').textContent()).startsWith(description));
}
console.log(`${width}px: half-cent comparisons agree with balances displayed in the form`);
assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.deepEqual(errors,[]);
const body=await page.locator('body').innerText();for(const text of ['1,8–2,5','ocupação real de plataformas','40%+','Yield anual'])assert(!body.includes(text));
await checkAppLinkTargets(page, root);
await page.close();
}
const plain=await browser.newPage({javaScriptEnabled:false,viewport:{width:320,height:900}});
await routeLocal(plain);
await plain.goto('http://local.test/apps/temporada-ou-anual/');
const plainNavigations=[];
plain.on('request',request=>{if(request.isNavigationRequest())plainNavigations.push(request.url());});
assert.equal(await plain.locator('#calcular').isEnabled(),false);
assert(await plain.locator('noscript > p').isVisible());
assert.match(await plain.locator('noscript > p').innerText(),/Ative JavaScript para calcular/);
assert.equal(await plain.locator('#rental-comparison-form [name]').count(),0);
await plain.locator('#noites').fill('18');
await plain.locator('#noites').press('Enter');
assert(await plain.locator('#res').isHidden());
assert.equal(plain.url(),'http://local.test/apps/temporada-ou-anual/');
assert.deepEqual(plainNavigations,[]);
await plain.close();
await browser.close();console.log('PASS rental comparison desktop/mobile, expenses both sides, zero/negative/tie balances, invalid/stale results and links');
})().catch(e=>{console.error(e);process.exit(1)});
