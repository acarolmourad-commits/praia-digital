const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const catalogue = fs.readFileSync(path.join(__dirname, '../education/ebooks/index.html'), 'utf8');
const academy = fs.readFileSync(path.join(__dirname, '../education/index.html'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, '../education/assets/academy.css'), 'utf8');
const paper = 'https://ebooks.pd.test';
const report = fs.readFileSync(path.join(__dirname, '../apps/relatorio-imovel/index.html'), 'utf8');
const reportLink = '/apps/relatorio-imovel/#evidencias-da-visita';
const reportLabel = 'registre o acesso observado e o que falta confirmar no Relatório do imóvel (abre em nova aba)';
const ids = ['primeiro-anuncio-airbnb', 'gestao-profissional-locacao', 'crm-para-corretores'];
const newMail = {
  "booking-primeira-reserva": "mailto:comercial@praia.digital?subject=Aviso%20de%20disponibilidade%3A%20Booking.com%3A%20do%20cadastro%20%C3%A0%20primeira%20reserva",
  "rotina-da-estadia": "mailto:comercial@praia.digital?subject=Aviso%20de%20disponibilidade%3A%20Rotina%20da%20estadia",
  "fotografia-imoveis-temporada": "mailto:comercial@praia.digital?subject=Aviso%20de%20disponibilidade%3A%20Fotografia%20de%20im%C3%B3veis%20de%20temporada",
  "imoveis-para-temporada": "mailto:comercial@praia.digital?subject=Aviso%20de%20disponibilidade%3A%20Im%C3%B3veis%20para%20temporada%3A%20crit%C3%A9rios%20de%20adequa%C3%A7%C3%A3o",
  "pricelabs-na-pratica": "mailto:comercial@praia.digital?subject=Aviso%20de%20disponibilidade%3A%20PriceLabs%20na%20pr%C3%A1tica%3A%20da%20di%C3%A1ria%20calculada%20ao%20valor%20recebido",
  "rentabilidade-da-locacao": "mailto:comercial@praia.digital?subject=Aviso%20de%20disponibilidade%3A%20Rentabilidade%20da%20loca%C3%A7%C3%A3o%3A%20diagn%C3%B3stico%20e%20melhorias",
  "casa-ou-apartamento": "mailto:comercial@praia.digital?subject=Aviso%20de%20disponibilidade%3A%20Casa%20ou%20Apartamento%3A%20Crit%C3%A9rios%20de%20Escolha",
  "analise-de-mercado-imobiliario-litoral": "mailto:comercial@praia.digital?subject=Aviso%20de%20disponibilidade%3A%20Leitura%20do%20Mercado%20Imobili%C3%A1rio%20no%20Litoral",
  "comprar-imovel-praia-sem-golpes": "mailto:comercial@praia.digital?subject=Aviso%20de%20disponibilidade%3A%20Compra%20no%20Litoral%3A%20Sinais%20de%20Alerta%20e%20Verifica%C3%A7%C3%A3o"
};
const genericMail = 'mailto:comercial@praia.digital?subject=Aviso%20de%20disponibilidade%20dos%20e-books%20%E2%80%94%20Praia%20Digital';
ids.push(...Object.keys(newMail));

test('catalogue remains a public sample, not a purchase or download flow', () => {
  assert.doesNotMatch(catalogue, /stripe|hotmart|checkout|drive\.google|R\$|\.pdf\b|\.zip\b|\.docx\b|\bdownload\b|<(?:form|input|textarea|script|iframe)\b/i);
  const links = [...catalogue.matchAll(/\b(?:href|src)="([^"]+)"/g)].map(match => match[1]);
  const allowed = new Set(['/', '#main', '#catalogo', '/education/index.html', '/education/ebooks/', '/education/assets/academy.css', 'https://praia.digital/education/ebooks/', reportLink]);
  const email = links.filter(x => x.startsWith('mailto:'));
  assert.deepEqual(email, [...Object.values(newMail), genericMail]);
  const anchors = [...catalogue.matchAll(/<article class="card ebook" id="([^"]+)"/g)].map(match => match[1]);
  assert.deepEqual(anchors, ids);
  assert.equal(new Set(anchors).size, anchors.length);
  assert.ok(email.every(link => /^mailto:comercial@praia\.digital\?subject=[^&]+$/.test(link)));
  assert.ok(links.every(link => allowed.has(link) || email.includes(link)));
  assert.equal(links.filter(link => link === reportLink).length, 1);
  const choice = catalogue.split('id="casa-ou-apartamento"', 2)[1].split('</article>', 1)[0];
  const sample = choice.split('<details>', 2)[1].split('</details>', 1)[0];
  assert.ok(sample.includes('há degraus entre a rua e o elevador.'));
  assert.ok(sample.includes('<a href="' + reportLink + '" target="_blank" rel="noopener noreferrer">' + reportLabel + '</a>'));
  assert.ok(sample.includes('A amostra não transfere dados.'));
  assert.match(report, /<fieldset id="evidencias-da-visita" tabindex="-1">/);
});

const articlePath = '/blog/academy-e-books-amostras-gratuitas.html';
const article = fs.readFileSync(path.join(__dirname, '..' + articlePath), 'utf8');
const blog = fs.readFileSync(path.join(__dirname, '../blog/index.html'), 'utf8');
const home = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const homeSheets = Object.fromEntries(['/css/home-topics.css','/css/home-editorial.css','/assets/css/pd-navigation.css']
  .map(route => [route, fs.readFileSync(path.join(__dirname, '..' + route), 'utf8')]));
const blogCss = fs.readFileSync(path.join(__dirname, '../assets/css/oficina-ia.css'), 'utf8');
const articleRoutes = {
  '/anfitrioes/checklists-anfitrioes.html': ['listas-title', fs.readFileSync(path.join(__dirname, '../anfitrioes/checklists-anfitrioes.html'), 'utf8')],
  '/apps/comparador-cidades/': ['ranking-title', fs.readFileSync(path.join(__dirname, '../apps/comparador-cidades/index.html'), 'utf8')],
  '/apps/relatorio-imovel/': ['evidencias-da-visita', report],
};

test('article has one native listing, its own canonical and no transaction or data capture', () => {
  assert.equal(blog.split('href="' + articlePath + '"').length - 1, 1);
  const sitemap = fs.readFileSync(path.join(__dirname, '../sitemap.xml'), 'utf8');
  assert.equal(sitemap.split('<loc>https://praia.digital' + articlePath + '</loc>').length - 1, 1);
  assert.match(article, /<strong>12 amostras gratuitas<\/strong>/);
  assert.equal((catalogue.match(/class="card ebook"/g) || []).length, 12);
  assert.match(article, /Os PDFs completos e as vendas desta coleção ainda estão em preparação/);
  assert.match(article, /<meta name="referrer" content="no-referrer">/);
  assert.ok(article.includes('<link rel="canonical" href="https://praia.digital' + articlePath + '">'));
  assert.doesNotMatch(article, /<form\b|<script\b[^>]*src=|href="[^"]*(?:checkout|stripe|mailto:|\.pdf)|\sdownload(?:\s|[=>])/i);
  for (const [target, [id, html]] of Object.entries(articleRoutes)) {
    assert.ok(article.includes('href="' + target + '#' + id + '"'));
    assert.ok(html.includes('id="' + id + '"'));
  }
});

if (process.env.ACADEMY_EBOOKS_BROWSER === '1') {
  test('keyboard route Home and Blog → article → catalogue and related tools on mobile', async () => {
    const { chromium } = require('playwright');
    const browser = await chromium.launch();
    try {
      const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 860 }, locale: 'pt-BR' });
      const page = await context.newPage();
      await context.route('**/*', route => {
        const u = new URL(route.request().url());
        if (u.origin !== paper) return route.abort();
        const pages = {
          '/': home, '/blog/': blog, [articlePath]: article, '/education/ebooks/': catalogue,
          ...Object.fromEntries(Object.entries(articleRoutes).map(([route, [, body]]) => [route, body])),
        };
        const sheets = {'/assets/css/oficina-ia.css': blogCss, '/education/assets/academy.css': css, ...homeSheets};
        if (pages[u.pathname]) return route.fulfill({contentType: 'text/html; charset=utf-8', body: pages[u.pathname]});
        if (sheets[u.pathname]) return route.fulfill({contentType: 'text/css; charset=utf-8', body: sheets[u.pathname]});
        return route.abort();
      });
      const start = paper + '/#home-academy-amostras';
      await page.goto(start);
      const announcement = page.locator('#home-academy-amostras:target');
      assert.equal(await announcement.count(), 1);
      assert.equal(await announcement.getByRole('link').count(), 2);
      const primary = announcement.getByRole('link', {name:'Ler amostras grátis de e-books', exact:true});
      await primary.press('Enter');
      await page.waitForURL(paper + '/education/ebooks/#catalogo');
      assert.equal(await page.locator('#catalogo:target').count(),1);
      await page.goto(start);
      await primary.focus();
      await page.keyboard.press('Tab');
      const editorial = announcement.getByRole('link', {name:'Veja os temas da coleção',exact:true});
      assert.equal(await editorial.getAttribute('href'), articlePath);
      assert.ok(await editorial.evaluate(el => el === document.activeElement && el.matches(':focus-visible')));
      const box = await editorial.boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= 391, 'Home editorial link must fit the mobile viewport');
      await page.keyboard.press('Enter');
      await page.waitForURL(paper + articlePath);
      assert.equal(await page.getByRole('heading',{level:1,name:'Praia Digital Academy: 12 amostras gratuitas de e-books'}).count(),1);

      await page.goto(paper + '/blog/#academy-leituras');
      await page.getByRole('link',{name:'Conheça as 12 amostras gratuitas de e-books',exact:true}).press('Enter');
      await page.waitForURL(paper + articlePath);
      assert.equal(await page.getByRole('heading',{level:1,name:'Praia Digital Academy: 12 amostras gratuitas de e-books'}).count(),1);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),true);
      await page.getByRole('link',{name:'Ler as amostras gratuitas',exact:true}).press('Enter');
      await page.waitForURL(paper + '/education/ebooks/#catalogo');
      assert.equal(await page.locator('#catalogo:target').count(),1);
      const sample = page.locator('#primeiro-anuncio-airbnb details');
      await sample.locator('summary').press('Enter');
      assert.equal(await sample.getAttribute('open'),'');
      for (const [target,[id]] of Object.entries(articleRoutes)) {
        await page.goto(paper + articlePath);
        await page.locator('a[href="' + target + '#' + id + '"]').press('Enter');
        await page.waitForURL(paper + target + '#' + id);
        assert.equal(await page.locator('#' + id + ':target').count(),1);
      }
      await context.close();
    } finally {
      await browser.close();
    }
  });

  test('responsive catalogue, keyboard and native reading with and without JS', async () => {
    const { chromium } = require('playwright');
    const browser = await chromium.launch();
    try {
      for (const javaScriptEnabled of [true, false]) {
        for (const width of [320, 390, 1280]) {
          const context = await browser.newContext({ javaScriptEnabled, viewport: { width, height: 860 }, locale: 'pt-BR' });
          try {
            const page = await context.newPage();
            const uncaught = [];
            page.on('pageerror', error => uncaught.push(error.message));
            await context.route('**/*', route => {
              const url = new URL(route.request().url());
              if (url.origin !== paper) return route.abort();
              const response = { '/education/ebooks/': ['text/html', catalogue], '/education/index.html': ['text/html', academy], '/education/assets/academy.css': ['text/css', css], '/apps/relatorio-imovel/': ['text/html', report] }[url.pathname];
              return response ? route.fulfill({ status: 200, contentType: response[0] + '; charset=utf-8', body: response[1] }) : route.fulfill({ status: 404, body: '' });
            });
            await page.goto(paper + '/education/ebooks/');
            assert.equal(await page.getByRole('heading', { level: 1, name: 'E-books da Praia Digital' }).count(), 1);
            assert.equal(await page.getByText('Em preparação', { exact: true }).count(), ids.length);
            const overflow = () => page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
            assert.equal(await overflow(), false, `initial overflow at ${width}px, JS ${javaScriptEnabled}`);
            await page.keyboard.press('Tab');
            assert.equal(await page.locator('.skip').evaluate(el => el === document.activeElement), true);
            await page.keyboard.press('Enter');
            assert.equal(await page.evaluate(() => document.activeElement.id), 'main');
            await page.getByRole('link', { name: 'Explorar as amostras' }).press('Enter');
            assert.equal(new URL(page.url()).hash, '#catalogo');
            for (const id of ids) {
              const card = page.locator('#' + id);
              const details = card.locator('details');
              const summary = details.locator('summary');
              assert.equal(await details.evaluate(el => el.open), false);
              if (newMail[id]) {
                await summary.focus();
                await page.keyboard.press('Tab');
                const mail = card.getByRole('link');
                assert.equal(await mail.evaluate(el => el === document.activeElement), true);
                assert.equal(await mail.getAttribute('href'), newMail[id]);
                await page.keyboard.press('Shift+Tab');
                assert.equal(await summary.evaluate(el => el === document.activeElement), true);
              } else {
                assert.equal(await card.getByRole('link').count(), 0);
              }
              await summary.press('Enter');
              assert.equal(await details.evaluate(el => el.open), true);
              assert.match(await details.locator('p').innerText(), /^Exemplo fictício\./);
              assert.equal(await overflow(), false, `open sample overflow for ${id} at ${width}px`);
              if (id === 'casa-ou-apartamento') {
                const continuation = details.getByRole('link', { name: reportLabel, exact: true });
                await summary.focus();
                await page.keyboard.press('Tab');
                assert.equal(await continuation.evaluate(el => el === document.activeElement), true);
                const [blankReport] = await Promise.all([page.waitForEvent('popup'), page.keyboard.press('Enter')]);
                try {
                  await blankReport.waitForURL(paper + reportLink);
                  const evidence = blankReport.locator('fieldset#evidencias-da-visita:target:focus');
                  await evidence.waitFor({ state: 'visible' });
                  assert.equal(await evidence.getByRole('textbox', { name: 'Fontes e datas de confirmação', exact: true }).inputValue(), '');
                  assert.equal(await evidence.getByRole('textbox', { name: 'Pontos a confirmar', exact: true }).inputValue(), '');
                  assert.equal(await blankReport.evaluate(() => document.referrer), '');
                  assert.equal(await details.evaluate(el => el.open), true, 'reading sample remains open');
                  assert.equal(page.url(), paper + '/education/ebooks/#catalogo');
                  console.log(`Amostra Casa ou Apartamento → evidências vazias, ${width}px, JS ${javaScriptEnabled}`);
                } finally {
                  await blankReport.close();
                }
              }
              await summary.press('Space');
              assert.equal(await details.evaluate(el => el.open), false);
            }
            const mail = page.getByRole('link', { name: 'Pedir aviso por e-mail' });
            assert.match(await mail.getAttribute('href'), /^mailto:comercial@praia\.digital\?subject=/);
            assert.equal(await page.locator('form').count(), 0);
            await page.getByRole('link', { name: 'Academy', exact: true }).press('Enter');
            assert.equal(page.url(), paper + '/education/index.html');
            assert.equal(await page.getByRole('heading', { level: 1, name: 'Praia Digital Academy' }).count(), 1);
            assert.deepEqual(uncaught, []);
          } finally {
            await context.close();
          }
        }
      }
    } finally {
      await browser.close();
    }
  });
}
