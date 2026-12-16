const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const catalogue = fs.readFileSync(path.join(__dirname, '../education/ebooks/index.html'), 'utf8');
const academy = fs.readFileSync(path.join(__dirname, '../education/index.html'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, '../education/assets/academy.css'), 'utf8');
const paper = 'https://ebooks.pd.test';
const ids = ['primeiro-anuncio-airbnb', 'gestao-profissional-locacao', 'crm-para-corretores'];

test('catalogue remains a public sample, not a purchase or download flow', () => {
  assert.doesNotMatch(catalogue, /stripe|hotmart|checkout|drive\.google|R\$|\.pdf\b|\.zip\b|\.docx\b|\bdownload\b|<(?:form|input|textarea|script|iframe)\b/i);
  const links = [...catalogue.matchAll(/\b(?:href|src)="([^"]+)"/g)].map(match => match[1]);
  const allowed = new Set(['/', '#main', '#catalogo', '/education/index.html', '/education/ebooks/', '/education/assets/academy.css', 'https://praia.digital/education/ebooks/']);
  const email = links.filter(x => x.startsWith('mailto:'));
  assert.equal(email.length, 1);
  assert.match(email[0], /^mailto:comercial@praia\.digital\?subject=[^&]+$/);
  assert.ok(links.every(link => allowed.has(link) || link === email[0]));
});

if (process.env.ACADEMY_EBOOKS_BROWSER === '1') {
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
              const response = { '/education/ebooks/': ['text/html', catalogue], '/education/index.html': ['text/html', academy], '/education/assets/academy.css': ['text/css', css] }[url.pathname];
              return response ? route.fulfill({ status: 200, contentType: response[0] + '; charset=utf-8', body: response[1] }) : route.fulfill({ status: 404, body: '' });
            });
            await page.goto(paper + '/education/ebooks/');
            assert.equal(await page.getByRole('heading', { level: 1, name: 'E-books da Praia Digital' }).count(), 1);
            assert.equal(await page.getByText('Em preparação', { exact: true }).count(), 3);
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
              await summary.press('Enter');
              assert.equal(await details.evaluate(el => el.open), true);
              assert.match(await details.locator('p').innerText(), /^Exemplo fictício\./);
              assert.equal(await overflow(), false, `open sample overflow for ${id} at ${width}px`);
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
