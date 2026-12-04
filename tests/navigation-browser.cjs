// Run with Playwright installed in NODE_PATH; no network or deployment required.
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    for (const file of ['index.html', 'cidades/bertioga.html', 'apps/index.html']) {
      for (const width of file === 'apps/index.html' ? [320] : [320, 375, 768, 1080, 1280]) {
        const page = await browser.newPage({ viewport: { width, height: 900 } });
        await page.route('**/*', route => route.abort());
        await page.setContent(fs.readFileSync(path.join(process.env.NAV_PREVIEW_ROOT || root, file), 'utf8'));
        await page.addStyleTag({ content: fs.readFileSync(path.join(root, 'assets/css/pd-navigation.css'), 'utf8') });
        await page.addScriptTag({ content: fs.readFileSync(path.join(root, 'js/pd-navigation.js'), 'utf8') });
        const header = page.locator('.pd-site-header');
        assert.equal(await header.count(), 1);
        assert.equal(await header.locator('.pd-site-group').count(), 5);
        assert.equal(await header.getByRole('link', {name:'Serviços de IA para empresas', includeHidden:true}).getAttribute('href'), '/servicos-ia.html');
        assert.equal(await header.locator('a').count(), 29);
        const toggle = header.locator('.pd-site-toggle');
        const menu = header.locator('.pd-site-menu');
        if (width <= 1080) {
          assert.equal(await menu.isVisible(), false);
          await toggle.click();
          assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
          assert.equal(await menu.isVisible(), true);
          const label = header.locator('.pd-site-label').first();
          await label.click();
          assert.equal(await label.getAttribute('aria-expanded'), 'true');
          assert.equal(await header.locator('.pd-site-submenu').first().isVisible(), true);
          await page.keyboard.press('Escape');
          assert.equal(await label.getAttribute('aria-expanded'), 'false');
          await page.keyboard.press('Escape');
          assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
          await toggle.click();
          await toggle.click();
          assert.equal(await menu.isVisible(), false);
        } else {
          assert.equal(await toggle.isVisible(), false);
          assert.equal(await menu.isVisible(), true);
          const label = header.locator('.pd-site-label').last();
          await label.hover();
          assert.equal(await label.getAttribute('aria-expanded'), 'false');
          await label.click();
          assert.equal(await label.getAttribute('aria-expanded'), 'true');
          assert.equal(await header.locator('.pd-site-submenu').last().isVisible(), true);
          await label.click();
          assert.equal(await label.getAttribute('aria-expanded'), 'false');
          await label.focus();
          assert.equal(await label.getAttribute('aria-expanded'), 'false');
          await page.keyboard.press('Enter');
          assert.equal(await label.getAttribute('aria-expanded'), 'true');
          await page.keyboard.press('Escape');
          assert.equal(await label.getAttribute('aria-expanded'), 'false');
          assert.equal(await header.locator('.pd-site-submenu').last().isVisible(), false);
          await page.keyboard.press('Space');
          assert.equal(await label.getAttribute('aria-expanded'), 'true');
          await page.keyboard.press('Tab');
          assert.equal(await header.locator('.pd-site-submenu').last().locator('a').first().evaluate(el => el === document.activeElement), true);
          await page.keyboard.press('Escape');
          assert.equal(await label.getAttribute('aria-expanded'), 'false');
          await label.click();
          await header.locator('.pd-site-label').first().click();
          assert.equal(await label.getAttribute('aria-expanded'), 'false');
          assert.equal(await header.locator('.pd-site-label').first().getAttribute('aria-expanded'), 'true');
          await page.locator('main').click({ position: { x: 5, y: 100 } });
          assert.equal(await header.locator('.pd-site-label').first().getAttribute('aria-expanded'), 'false');
        }
        if (width === 320) {
          const label = menu.locator('.pd-site-label').first();
          const link = menu.locator('.pd-site-submenu').first().locator('a').first();
          const search = header.locator('.pd-site-search');
          await toggle.focus();
          await page.keyboard.press('Enter');
          await page.keyboard.press('Tab');
          assert(await label.evaluate(el => el === document.activeElement));
          await page.keyboard.press('Enter');
          await page.keyboard.press('Tab');
          assert(await link.evaluate(el => el === document.activeElement));
          await page.setViewportSize({width:320,height:700});
          await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
          assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
          assert.equal(await label.getAttribute('aria-expanded'), 'true');
          assert(await link.isVisible());
          assert(await link.evaluate(el => el === document.activeElement));
          await page.setViewportSize({width:1280,height:700});
          await page.waitForFunction(() => document.activeElement === document.querySelector('.pd-site-label') &&
            document.querySelector('.pd-site-label').getAttribute('aria-expanded') === 'false');
          assert(await label.isVisible());
          await page.setViewportSize({width:320,height:700});
          await page.waitForFunction(() => document.activeElement === document.querySelector('.pd-site-toggle'));
          assert(await toggle.isVisible());
          assert.equal(await menu.isVisible(), false);
          await search.focus();
          await page.setViewportSize({width:1280,height:700});
          await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
          assert(await search.evaluate(el => el === document.activeElement), 'visible Search keeps focus');
          await page.setViewportSize({width:320,height:900});
          await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
          assert(await search.evaluate(el => el === document.activeElement), 'visible Search keeps focus returning to mobile');
        }
        const bounds = await header.boundingBox();
        assert(bounds.width <= width, 'header overflows viewport');
        console.log(`${file}: ${width}px passed`);
        await page.close();
      }
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
