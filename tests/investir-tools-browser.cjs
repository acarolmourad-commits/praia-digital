const { chromium } = require("playwright"),
  fs = require("fs"),
  path = require("path"),
  assert = require("node:assert/strict");
const root = path.resolve(__dirname, "..");
(async () => {
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.CHROMIUM_PATH
      ? { executablePath: process.env.CHROMIUM_PATH }
      : {}),
  });
  try {
    // With scripts unavailable, both a click and an implicit submit must stay local.
    const offline = await browser.newPage({ javaScriptEnabled: false });
    for (const file of ["apps/calculadora-financiamento/index.html", "ferramentas/pre-qualificacao-credito-2026.html"]) {
      const target = "https://pd.test/" + file;
      const navigation = [];
      await offline.route("**/*", async (route) => {
        if (route.request().isNavigationRequest()) navigation.push(route.request().url());
        if (route.request().url() !== target) return route.abort();
        return route.fulfill({contentType: "text/html; charset=utf-8", body: fs.readFileSync(path.join(root, file))});
      });
      await offline.goto(target);
      const form = offline.locator("form").first();
      assert.equal(await form.locator('button[type="submit"]').isDisabled(), true);
      const price = form.locator('input[type="number"]').first();
      await price.fill("480000");
      await price.press("Enter");
      assert.equal(offline.url(), target);
      assert.deepEqual(navigation, [target]);
      await offline.unroute("**/*");
    }
    await offline.close();
    for (const width of [320, 390, 768, 1280]) {
      const page = await browser.newPage({
        viewport: { width, height: 900 },
        locale: "pt-BR",
        reducedMotion: "reduce",
      });
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      let mode = "ok",
        requests = 0;
      await page.route("**/*", async (route) => {
        const u = new URL(route.request().url());
        if (u.hostname === "formsubmit.co") {
          requests++;
          if (mode === "network") return route.abort();
          if (mode === "slow") await new Promise((r) => setTimeout(r, 500));
          return route.fulfill({
            status: mode === "fail" ? 500 : 200,
            contentType: "application/json",
            body: JSON.stringify({ success: mode === "false" ? false : true }),
          });
        }
        if (u.hostname !== "pd.test") return route.abort();
        let f = path.join(root, decodeURIComponent(u.pathname));
        if (fs.existsSync(f) && fs.statSync(f).isDirectory())
          f = path.join(f, "index.html");
        if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: "" });
        return route.fulfill({
          status: 200,
          contentType:
            {
              ".html": "text/html",
              ".js": "text/javascript",
              ".css": "text/css",
            }[path.extname(f)] || "text/plain",
          body: fs.readFileSync(f),
        });
      });
      await page.goto("https://pd.test/ferramentas/pre-qualificacao-credito-2026.html");
      await page.locator("#preco").fill("480000");
      await page.locator("#entrada").fill("96000");
      await page.locator("#renda").fill("10000");
      await page.getByRole("button", {name: "Calcular orçamento"}).click();
      assert.match(await page.locator("#result").innerText(), /384\.000,00/);
      assert.match(await page.locator("#result").innerText(), /3\.000,00/);
      await page.locator("#tipo").selectOption("consorcio");
      assert.equal(await page.locator("#result").innerText(), "");
      await page.getByRole("button", {name: "Calcular orçamento"}).click();
      assert.match(await page.locator("#result").innerText(), /carta de crédito/);
      await page.locator("#entrada").fill("490000");
      await page.locator("#entrada").press("Enter");
      assert.equal(await page.locator("#entrada").evaluate((e) => e.validity.customError), true);
      await page.locator("#entrada").fill("96000");
      await page.locator("#entrada").press("Enter");
      assert.match(await page.locator("#result").innerText(), /384\.000,00/);
      await page.goto("https://pd.test/");
      await page.locator('.topic-card[href="/temas/aplicativos.html"]').press("Enter");
      await page.waitForURL("https://pd.test/temas/aplicativos.html");
      const exercise = page.getByRole("link", { name: "Compare o prazo com dois aportes mensais", exact: true });
      assert.equal(await exercise.getAttribute("href"), "/apps/planejador-entrada/#comparar-aportes");
      await exercise.press("Enter");
      await page.waitForURL("https://pd.test/apps/planejador-entrada/#comparar-aportes");
      await page.getByRole("heading", { name: "Compare dois aportes mensais", exact: true }).waitFor({ state: "visible" });
      await page.waitForFunction(() => {
        const title = document.querySelector("#comparar-aportes:target");
        const header = document.querySelector(".pd-site-header");
        if (!title || !header || title !== document.activeElement) return false;
        const bounds = title.getBoundingClientRect();
        return bounds.top >= header.getBoundingClientRect().bottom && bounds.bottom <= innerHeight;
      }).catch(async (error) => {
        const measured = await page.evaluate(() => {
          const title = document.querySelector("#comparar-aportes");
          const header = document.querySelector(".pd-site-header");
          const r = title?.getBoundingClientRect();
          return { width: innerWidth, height: innerHeight, activeId: document.activeElement?.id,
            activeTag: document.activeElement?.tagName, activeDoc: document.hasFocus(), hash: location.hash,
            tabindex: title?.getAttribute("tabindex"), top: r?.top, bottom: r?.bottom, scrollY,
            margin: title && getComputedStyle(title).scrollMarginTop,
            headerBottom: header?.getBoundingClientRect().bottom, headerPosition: header && getComputedStyle(header).position };
        });
        throw new Error("Exercise focus/geometry: " + JSON.stringify(measured), { cause: error });
      });

      if (width <= 1080) {
        const toggle = page.getByRole("button", { name: "Abrir menu de navegação", exact: true });
        assert.ok(await toggle.evaluate((button) => {
          const row = button.closest(".pd-site-wrap");
          const rowStyle = getComputedStyle(row);
          const available = row.clientWidth - parseFloat(rowStyle.paddingLeft) - parseFloat(rowStyle.paddingRight);
          const bounds = button.getBoundingClientRect();
          const rowBounds = row.getBoundingClientRect();
          return bounds.width < available && bounds.left >= rowBounds.left && bounds.right <= rowBounds.right
            && getComputedStyle(button).marginTop === "0px";
        }), "The down-payment calculator’s button styles must not stretch the shared menu toggle.");
      }

      await page.goto("https://pd.test/apps/calculadora-financiamento/");
      await page.getByRole("button", { name: "Comparar SAC e Price" }).click();
      assert.match(await page.locator("#rows").innerText(), /7\.195,56/);
      assert.equal(
        await page
          .locator("#result-title")
          .evaluate((e) => e === document.activeElement),
        true,
      );
      await page.locator("#entrada").fill("-1");
      assert.equal(await page.locator("#resultado").isVisible(), false);
      await page.getByRole("button", { name: "Comparar SAC e Price" }).click();
      assert.equal(
        await page.locator("#entrada").getAttribute("aria-invalid"),
        "true",
      );
      await page.locator("#entrada").fill("40000");
      await page.locator("#tipo").selectOption("effective");
      await page.getByRole("button", { name: "Comparar SAC e Price" }).click();
      assert.match(await page.locator("#rows").innerText(), /1\.614,00/);
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth + 1,
        ),
        false,
      );
      await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
      await page.screenshot({
        path: `/tmp/investir-fin-${width}.png`,
        fullPage: true,
      });
      await page.goto("https://pd.test/ferramentas/avaliacao-preco.html");
      await page
        .getByRole("button", { name: "Calcular cenário de preço" })
        .click();
      assert.match(await page.locator("#central").innerText(), /650\.850,00/);
      const download = page.waitForEvent("download");
      await page.locator("#download").click();
      assert.equal(
        (await download).suggestedFilename(),
        "cenario-preco-imovel.txt",
      );
      await page.locator("#cidade").selectOption("Bertioga");
      assert.equal(await page.locator("#referencia").inputValue(), "");
      await page
        .getByRole("button", { name: "Calcular cenário de preço" })
        .click();
      assert.equal(await page.locator("#resultado").isVisible(), false);
      await page.locator("#referencia").fill("10000");
      await page
        .getByRole("button", { name: "Calcular cenário de preço" })
        .click();
      assert.match(await page.locator("#basis").innerText(), /personalizada/);
      await page.locator("#lead-email").fill("teste@example.com");
      for (const m of ["fail", "false", "network"]) {
        mode = m;
        await page.locator("#enviar-simulacao").click();
        await page.waitForFunction(() =>
          document
            .getElementById("contact-status")
            .textContent.includes("Não foi possível"),
        );
        assert.doesNotMatch(
          await page.locator("#contact-status").innerText(),
          /confirmou/,
        );
      }
      mode = "slow";
      const before = requests;
      await page.locator("#enviar-simulacao").click();
      assert.equal(await page.locator("#enviar-simulacao").isDisabled(), true);
      await page.waitForFunction(() =>
        document
          .getElementById("contact-status")
          .textContent.includes("serviço confirmou"),
      );
      assert.equal(requests, before + 1);
      assert.equal(await page.locator("#enviar-simulacao").isDisabled(), true);
      await page.locator("#area").fill("80");
      assert.equal(await page.locator("#resultado").isVisible(), false);
      await page
        .getByRole("button", { name: "Calcular cenário de preço" })
        .click();
      assert.equal(await page.locator("#enviar-simulacao").isDisabled(), false);
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth + 1,
        ),
        false,
      );
      await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
      await page.screenshot({
        path: `/tmp/investir-avaliacao-${width}.png`,
        fullPage: true,
      });
      assert.deepEqual(errors, []);
      await page.close();
      console.log(
        `Browser ${width}px: calculations, validation, stale results, download, success/failure/duplicate contact passed (mocked, no external submissions).`,
      );
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
