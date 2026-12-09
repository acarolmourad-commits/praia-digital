// Offline QA: every request is intercepted. Forms, payments and WhatsApp are never submitted.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const root = path.resolve(process.env.SERVICES_PREVIEW_ROOT || path.join(__dirname, '..'));
const output = path.join(process.env.RUNNER_TEMP || '/tmp', 'service-promotion-qa');
const management = '/servicos/gestao-imoveis.html';
const pages = ['/servicos.html', '/servicos/propaganda-imobiliaria.html', '/servico-fotografia-edicao.html', management];
const payment = 'https://buy.stripe.com/bJe28sd4c0XdfxZ19e4ZR1Y';
function luminance(rgb) {
  const c = rgb.map(v => {v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;});
  return c[0]*0.2126 + c[1]*0.7152 + c[2]*0.0722;
}
function contrast(a,b) {const x=luminance(a),y=luminance(b);return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05);}
(async () => {
  fs.mkdirSync(output,{recursive:true});
  const browser = await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH ? {executablePath:process.env.CHROMIUM_PATH} : {})});
  try {
    for (const width of [320,390,768,1280]) {
      const context = await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});
      const sideEffects=[];
      await context.route('**/*', async route => {
        const request=route.request(), url=new URL(request.url());
        if (!['GET','HEAD'].includes(request.method())) {sideEffects.push(request.method()+' '+url.pathname);return route.abort();}
        if(url.origin !== 'https://praia.digital') return route.abort();
        let file=path.resolve(root,'.'+decodeURIComponent(url.pathname));
        if(!file.startsWith(root+path.sep))return route.abort();
        if(fs.existsSync(file)&&fs.statSync(file).isDirectory())file=path.join(file,'index.html');
        if(!fs.existsSync(file))return route.fulfill({status:404,body:'Not found'});
        return route.fulfill({body:fs.readFileSync(file),contentType:file.endsWith('.js')?'application/javascript':file.endsWith('.css')?'text/css':'text/html'});
      });
      for(const url of pages) {
        const page=await context.newPage();
        if(url==='/servico-fotografia-edicao.html') {
          await page.goto('https://praia.digital/servicos.html',{waitUntil:'load'});
          const photography = page.locator('a.card[href="https://praia.digital/servico-fotografia-edicao.html"]');
          assert.match(await photography.innerText(), /Mídia profissional[\s\S]*Fotografia e edição/);
          await photography.focus();
          await Promise.all([page.waitForURL('https://praia.digital'+url,{waitUntil:'load'}), page.keyboard.press('Enter')]);
        } else if (url===management) {
          await page.goto('https://praia.digital/servicos.html',{waitUntil:'load'});
          const card = page.locator('a.card[href="https://praia.digital'+management+'"]');
          assert.match(await card.innerText(), /Gestão de imóvel[\s\S]*Administração profissional/);
          await card.focus();
          await Promise.all([page.waitForURL('https://praia.digital'+management,{waitUntil:'load'}), page.keyboard.press('Enter')]);
        } else {
          await page.goto('https://praia.digital'+url,{waitUntil:'load'});
        }
        assert.equal(await page.locator('.pd-site-header').count(),1,'navigation build required');
        assert.equal(await page.locator('h1').count(),1);
        assert.equal(await page.locator('main').count(),1);
        const overflow=await page.evaluate(()=>({viewport:innerWidth,width:document.documentElement.scrollWidth,offenders:[...document.querySelectorAll('body *')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.right>innerWidth+1&&r.left>=0}).map(e=>({tag:e.tagName,cls:e.className,text:e.textContent.slice(0,60)})).slice(0,8)}));
        assert.ok(overflow.width<=width+1,url+' '+JSON.stringify(overflow));
        if(url==='/servicos.html') {
          const footerReading=page.locator('footer #pdFlBoletim');
          const bulletinLink=footerReading.getByRole('link',{name:'Ver o boletim e como acompanhar por RSS',exact:true});
          await bulletinLink.waitFor();
          assert.equal(await bulletinLink.getAttribute('href'),'/docs/inteligencia/boletim-diario.html#acompanhar');
          assert.equal(await footerReading.locator('input,form,button').count(),0);
          const hero=await page.locator('.hero .lead').evaluate(e=>({color:getComputedStyle(e).color,opacity:getComputedStyle(e).opacity}));
          assert.equal(hero.color,'rgb(255, 255, 255)');assert.equal(hero.opacity,'1');
          assert.ok(contrast([255,255,255],[7,89,133])>=4.5);
          assert.ok(contrast([255,255,255],[10,61,46])>=4.5);
          assert.ok(contrast([3,105,161],[255,255,255])>=4.5);
          const faq=page.locator('.faq details').nth(3), summary=faq.locator('summary');
          await summary.focus();await page.keyboard.press('Enter');assert.equal(await faq.evaluate(e=>e.open),true);
          await page.keyboard.press('Enter');assert.equal(await faq.evaluate(e=>e.open),false);
          assert.equal(await page.locator('.affiliate-block').evaluate(e=>e.open),false);
          assert.equal(await page.locator('a[href="'+payment+'"]').count(),1);
          await bulletinLink.scrollIntoViewIfNeeded();
          await page.screenshot({path:path.join(output,`hub-newsletter-${width}.png`)});
          await page.evaluate(()=>scrollTo(0,0));
          if(width<=1080){const toggle=page.locator('.pd-site-toggle');await toggle.click();assert.equal(await toggle.getAttribute('aria-expanded'),'true');await page.keyboard.press('Escape');assert.equal(await toggle.getAttribute('aria-expanded'),'false');await toggle.click();await toggle.click();assert.equal(await toggle.getAttribute('aria-expanded'),'false');}
        }
        if(url===management) {
          assert.match(await page.locator('main .lead').innerText(), /Praia Digital é um portal imobiliário.*escopo e a disponibilidade na proposta/);
          const choice = page.getByRole('region',{name:'Gestão do imóvel ou só revisão do anúncio?',exact:true});
          const ad = choice.getByRole('link',{name:'veja o serviço de anúncios para Airbnb e Booking',exact:true});
          const draft = choice.getByRole('link',{name:'Pedir proposta de gestão por e-mail',exact:true});
          assert.match(await choice.innerText(), /quais etapas a equipe assume.*não inclui gestão de hóspedes nem acompanhamento contínuo/s);
          assert.equal(await ad.getAttribute('href'),'/servicos/anuncios-airbnb-booking.html#entregaveis');
          await ad.focus();
          await page.keyboard.press('Tab');
          assert(await draft.evaluate(el=>el===document.activeElement && el.matches(':focus-visible')));
          assert((await draft.boundingBox()).height>=44);
          const to = new URL(await draft.getAttribute('href'));
          assert.equal(to.protocol,'mailto:');
          assert.equal(to.pathname,'comercial@praia.digital');
          assert.equal(to.searchParams.get('subject'),'Proposta de gestão de imóvel — Praia Digital');
          assert.match(to.searchParams.get('body'), /Cidade do imóvel:[\s\S]*Modalidade[\s\S]*Etapa que quero delegar/);
          assert.match(await choice.locator('#management-email-help').innerText(), /revisar e enviar.*Não envie senhas/);
          assert.equal(await page.locator('#leadForm').count(),1);
          // Inspect the native link only; do not open email, submit the legacy form, or interact with payment.
          console.log(`${width}px: Serviços → Gestão por teclado e opções distintas; rascunho verificado sem envio`);
        }
        if(url.includes('propaganda')) {
          assert.equal(await page.locator('a[href="'+payment+'"]').count(),1);
          await page.getByLabel('Seu nome (obrigatório)',{exact:true}).waitFor();
          assert.ok((await page.locator('body').innerText()).includes('Ziontechgroup'));
        }
        if(url.includes('fotografia')) {
          assert.equal(await page.locator('nav.navbar').count(),0);
          const quote = page.locator('a[href="#contato"]');
          await quote.focus();
          await Promise.all([page.waitForURL('https://praia.digital'+url+'#contato'), page.keyboard.press('Enter')]);
          const contact = page.locator('#contato:target');
          await contact.waitFor();
          const draft = contact.getByRole('link',{name:'Abrir rascunho de e-mail',exact:true});
          await page.keyboard.press('Tab');
          assert(await draft.evaluate(el=>el===document.activeElement && el.matches(':focus-visible')));
          const email = new URL(await draft.getAttribute('href'));
          assert.equal(email.protocol,'mailto:');
          assert.equal(email.pathname,'comercial@praia.digital');
          assert.match(email.searchParams.get('body'), /Cidade do imóvel:[\s\S]*Quantidade de imóveis:[\s\S]*Serviço \(fotografia, edição ou ambos\):/);
          assert.match(await contact.locator('#photo-draft-help').innerText(), /nada é enviado automaticamente/);
          assert.equal(await contact.getByRole('link',{name:'comercial@praia.digital',exact:true}).getAttribute('href'),'mailto:comercial@praia.digital');
          assert.equal(await contact.locator('form,input,select,textarea').count(),0);
          // Inspect the mailto link only: never start an external mail interaction.
          console.log(`${width}px: fotografia → orçamento → rascunho revisável por teclado, sem coleta ou envio`);
          await page.evaluate(()=>scrollTo(0,0));
        }
        await page.screenshot({path:path.join(output,`${path.basename(url,'.html')}-${width}.png`),fullPage:true});
        if(url==='/servico-fotografia-edicao.html') {
          const evidenceLink = page.getByRole('link',{name:'Relatório do imóvel gratuito',exact:true});
          assert.equal(await evidenceLink.getAttribute('href'),'/apps/relatorio-imovel/#evidencias-da-visita');
          assert.match(await evidenceLink.locator('..').innerText(), /origem e a data[\s\S]*autorização[\s\S]*Pontos a confirmar[\s\S]*sem anexar fotos/);
          await page.locator('main .hero a.btn-secondary[href^="mailto:"]').focus();
          await page.keyboard.press('Tab');
          assert.ok(await evidenceLink.evaluate(el=>el===document.activeElement && el.matches(':focus-visible')));
          const reportUrl = 'https://praia.digital/apps/relatorio-imovel/#evidencias-da-visita';
          await Promise.all([page.waitForURL(reportUrl,{waitUntil:'load'}), page.keyboard.press('Enter')]);
          const report = page.locator('#evidencias-da-visita:target');
          const sources = report.getByLabel('Fontes e datas de confirmação',{exact:true});
          const pending = report.getByLabel('Pontos a confirmar',{exact:true});
          await sources.waitFor();
          assert.ok(await sources.isEnabled());
          assert.equal(await sources.inputValue(),'');
          assert.equal(await pending.inputValue(),'');
          assert.equal(await report.locator('input[type="file"]').count(),0);
          await page.waitForFunction(() => {
            const legend = document.querySelector('#evidencias-da-visita:target legend')?.getBoundingClientRect();
            const header = document.querySelector('.pd-site-header')?.getBoundingClientRect();
            return legend && header && legend.top >= header.bottom && legend.bottom <= innerHeight;
          });
          assert.ok(await report.evaluate(el=>el===document.activeElement));
          await page.keyboard.press('Tab');
          assert.ok(await sources.evaluate(el=>el===document.activeElement && el.matches(':focus-visible')));
          console.log(`${width}px: Serviços → Fotografia → evidências visíveis do Relatório, foco em Fontes e formulário vazio`);
        }
        await page.close();
      }
      assert.deepEqual(sideEffects,[]);
      await context.close();
    }
    console.log('Services hub: 4 pages at 320/390/768/1280; no overflow; labels, FAQ keyboard, mobile menu, contrast, payment URLs and zero submissions passed.');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
