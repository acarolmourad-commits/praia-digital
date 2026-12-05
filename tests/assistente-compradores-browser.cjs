'use strict';
const { chromium } = require('playwright');
const fs = require('node:fs'), path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
(async()=>{const browser=await chromium.launch({headless:true});try {
for(const width of [320,390,768,1280]){
const context=await browser.newContext({viewport:{width,height:900}});
let outbound=[];
await context.route('**/*',route=>{
const u=new URL(route.request().url());if(u.origin!=='https://praia.digital'){outbound.push(u.origin);return route.abort();}
const f=path.resolve(root,'.'+u.pathname+(u.pathname.endsWith('/')?'index.html':''));
if(!f.startsWith(root+path.sep)||!fs.existsSync(f))return route.fulfill({status:404,body:'Missing'});
return route.fulfill({body:fs.readFileSync(f),contentType:({'.html':'text/html','.js':'application/javascript','.css':'text/css'})[path.extname(f)]||'application/octet-stream'});
});
const page=await context.newPage(), errors=[];page.on('pageerror',e=>errors.push(e.message));
await page.goto('https://praia.digital/temas/aplicativos.html');
const visitLink=page.getByRole('link',{name:'Preparar uma pergunta para a visita',exact:true});
const visitPath='/ferramentas/assistente-virtual.html#buyer-visit';
assert.equal(await visitLink.getAttribute('href'),visitPath);
await visitLink.press('Enter');
await page.waitForURL('https://praia.digital'+visitPath);
const visitField=page.getByRole('textbox',{name:'Pergunta para a visita (opcional)',exact:true});
assert.equal(await visitField.getAttribute('id'),'buyer-visit');
const visitGeometry=()=>{
  const field=document.querySelector('#buyer-visit:target');
  const menu=document.querySelector('.pd-site-header');
  const label=field?.labels[0]?.getBoundingClientRect();
  const input=field?.getBoundingClientRect();
  const menuBottom=menu?.getBoundingClientRect().bottom;
  return {active:!!field && document.activeElement===field, enabled:field && !field.disabled,
    labelTop:label?.top, inputBottom:input?.bottom, menuBottom, height:innerHeight};
};
await page.waitForFunction(()=>{
  const field=document.querySelector('#buyer-visit:target');
  const menu=document.querySelector('.pd-site-header');
  if(!field || field.disabled || document.activeElement!==field || !menu || !field.labels[0])return false;
  return field.labels[0].getBoundingClientRect().top>=menu.getBoundingClientRect().bottom
    && field.getBoundingClientRect().bottom<=innerHeight;
}).catch(async(error)=>{
  throw new Error('Visit field remains obscured or unfocused at '+width+'px: '+JSON.stringify(await page.evaluate(visitGeometry)),{cause:error});
});
await page.locator('#buyer-city').fill('Bertioga, Indaiá');await page.locator('#buyer-budget').fill('2000000');await page.locator('#buyer-type').selectOption({label:'Casa'});
await page.getByRole('button',{name:'Preparar resumo',exact:true}).click();assert.match(await page.locator('#buyer-summary').inputValue(),/2\.000\.000/);
assert.ok(await page.locator('#buyer-preview').isVisible());
await page.locator('#msg').fill('Procuro casa em Bertioga para temporada');await page.locator('#buyer-ask').click();assert.equal(await page.locator('.msg.bot').count(),2);
await page.locator('#msg').fill('<img src=x onerror=alert(1)>');await page.locator('#buyer-ask').click();assert.equal(await page.locator('#chat img').count(),0);
assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'horizontal overflow '+width);
assert.deepEqual(errors,[]);assert.ok(!outbound.some(x=>/wa.me|formsubmit/.test(x)),'No contact or newsletter sent');
const dest=process.env.ASSISTENTE_QA_OUTPUT||'/tmp/assistente-qa';fs.mkdirSync(dest,{recursive:true});await page.evaluate(()=>window.scrollTo(0,0));assert.equal(await page.locator('#buyer-ask').evaluate(e=>getComputedStyle(e).color),'rgb(255, 255, 255)');await page.screenshot({path:path.join(dest,'assistente-'+width+'.png'),fullPage:true});
await page.locator('#buyer-clear').click();assert.equal(await page.locator('#chat').textContent(),'');assert.equal(await page.locator('#buyer-summary').inputValue(),'');
await context.close();}
for(const width of [360,1280]) for(const activeJs of [true,false]){
  const context=await browser.newContext({javaScriptEnabled:activeJs,viewport:{width,height:900}});
  try {
    const unintended=[];
    await context.route('**/*', route=>{
      const request=route.request(),u=new URL(request.url());
      if(!['GET','HEAD'].includes(request.method())||u.origin!=='https://praia.digital'){
        if(request.isNavigationRequest()||!['GET','HEAD'].includes(request.method())) unintended.push(request.method()+' '+u.origin);
        return route.abort();
      }
      const f=path.resolve(root,'.'+u.pathname+(u.pathname.endsWith('/')?'index.html':''));
      if(!f.startsWith(root+path.sep)||!fs.existsSync(f))return route.fulfill({status:404,body:'Missing'});
      return route.fulfill({body:fs.readFileSync(f),contentType:({'.html':'text/html','.js':'application/javascript','.css':'text/css'})[path.extname(f)]||'application/octet-stream'});
    });
    const page=await context.newPage();
    await page.goto('https://praia.digital/apps/comparador-cidades/',{waitUntil:'load'});
    const link=page.getByRole('link',{name:'Preparar a pergunta de visita sobre um anúncio',exact:true});
    const href='/ferramentas/assistente-virtual.html#buyer-visit';
    assert.equal(await link.getAttribute('href'),href);
    await Promise.all([page.waitForURL('https://praia.digital'+href,{waitUntil:'load'}),link.press('Enter')]);
    const field=page.locator('#buyer-visit:target');
    await field.waitFor({state:'visible'});
    const note=page.locator('#buyer-profile-fallback');
    const prepare=page.getByRole('button',{name:'Preparar resumo',exact:true});
    const clear=page.getByRole('button',{name:'Limpar tudo',exact:true});
    assert.equal(await prepare.isEnabled(),activeJs);
    assert.equal(await clear.isEnabled(),activeJs);
    if(activeJs){
      await note.waitFor({state:'hidden'});
      const storage=()=>page.evaluate(()=>[Object.entries(localStorage),Object.entries(sessionStorage)]);
      const before=await storage(),requests=[];
      page.on('request',request=>requests.push(request.method()));
      await field.fill('Pergunta fictícia: posso conferir a vaga na visita?');
      await prepare.press('Enter');
      const result=page.locator('#buyer-summary');
      await result.waitFor({state:'visible'});
      assert.match(await result.inputValue(),/Pergunta para a visita: Pergunta fictícia/);
      assert.match(await page.locator('#buyer-status').innerText(),/nada foi enviado/);
      assert.equal(await result.evaluate(el=>el===document.activeElement),true);
      assert.deepEqual(await storage(),before,'preparing the summary does not alter storage');
      assert.deepEqual(requests,[],'preparing the summary does not make a request');
      assert.equal(context.pages().length,1,'preparing the summary does not open a new page');
    }else{
      await note.waitFor({state:'visible'});
      assert.match(await note.innerText(),/anote manualmente.*referência pública.*fora do formulário/);
      const deadline=Date.now()+2500;
      let visible;
      do{
        visible=await note.evaluate(el=>{
          const r=el.getBoundingClientRect();
          const nav=document.querySelector('.pd-site-header').getBoundingClientRect();
          return r.top>=nav.bottom-1 && r.bottom<=innerHeight;
        });
        if(visible)break;
        await new Promise(resolve=>setTimeout(resolve,50));
      }while(Date.now()<deadline);
      assert(visible,'manual instruction is visible on the fragment destination, without scrolling');
      assert(await page.locator('#buyer-preview').isHidden());
    }
    assert.equal(page.url(),'https://praia.digital'+href);
    assert.deepEqual(unintended,[]);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    console.log(width+'px: Comparador → pergunta de visita; controles e aviso corretos (JS '+activeJs+')');
  } finally { await context.close(); }
}
console.log('Browser flows passed at 320, 360, 390, 768 and 1280px. No external submissions.');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exit(1)});
