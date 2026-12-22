const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { runInNewContext } = require("node:vm");
const { references, referenceSource, valuation } = require("../js/investir-tools-core.js");
const read = path => readFileSync(join(__dirname, "..", path), "utf8");
const html = read("ferramentas/avaliacao-preco.html");
const guide = read("blog/indice-preco-m2-litoral-paulista-tabela-tendencias-2026.html");
assert.match(guide, /href="[^"]*ferramentas\/avaliacao-preco\.html"/);
assert.match(html, /href="\/blog\/indice-preco-m2-litoral-paulista-tabela-tendencias-2026\.html#tabela"/);
assert.match(html, new RegExp('id="referencia"[\\s\\S]*?value="' + references.Santos + '"'));
assert.ok(html.includes(referenceSource.url));
assert.equal(referenceSource.label, "FipeZAP, novembro/2026");
assert.doesNotMatch(html, /outubro\/2026|fipezap-202610/);
const nodes = new Map(), downloads = [];
function node(id) {
  if (!nodes.has(id))
    nodes.set(id, {
      get value() { return this._value || ""; },
      set value(value) { this._value = String(value); },
      textContent: "", events: {},
      addEventListener(type, fn) { this.events[type] = fn; },
      removeAttribute() {}, setAttribute() {}, focus() {},
    });
  return nodes.get(id);
}
Object.assign(node("cidade"), { value: "Santos" });
Object.assign(node("referencia"), { value: String(references.Santos) });
Object.assign(node("area"), { value: "75" });
Object.assign(node("ajuste"), { value: "0" });
Object.assign(node("variacao"), { value: "10" });
runInNewContext(read("js/avaliacao-preco-ui.js"), {
  window: { PDInvestir: { references, referenceSource, valuation } },
  document: { getElementById: node, createElement: () => ({ click() {} }) },
  URL: { createObjectURL: blob => { downloads.push(blob); return "blob:test"; } },
  Blob: class { constructor(parts) { this.text = parts.join(""); } },
  setTimeout() {},
  fetch() { throw new Error("contact must not be submitted"); },
});
const changeCity = name => {
  node("cidade").value = name;
  node("cidade").events.change();
  node("calculator").events.change();
};
const calculate = () => node("calculator").events.submit({ preventDefault() {} });
const download = () => {
  node("download").events.click();
  return downloads.at(-1)?.text;
};
for (const [city, result] of Object.entries({
  Santos: 655875, Guarujá: 516000, "Praia Grande": 509550, "São Vicente": 390075,
})) {
  changeCity(city);
  assert.equal(valuation({ area: 75, referencia: references[city], ajuste: 0, variacao: 10 }).central, result);
  assert.match(node("source-note").textContent, /novembro\/2026.*apartamentos prontos/);
  calculate();
  assert.match(node("basis").textContent, /novembro\/2026.*não é preço de venda concluída/);
  assert.ok(download().includes(referenceSource.url));
  assert.match(downloads.at(-1).text, new RegExp("central: " + result + "\\b"));
}
changeCity("Bertioga");
assert.equal(node("referencia").value, "");
calculate();
assert.equal(node("resultado").hidden, true);
const downloaded = downloads.length;
node("download").events.click();
assert.equal(downloads.length, downloaded);
node("referencia").value = "4100";
node("origem").value = "Comparáveis próprios";
node("referencia").events.input();
node("calculator").events.input();
calculate();
assert.match(node("basis").textContent, /informada pelo usuário: Comparáveis próprios/);
assert.match(download(), /central: 307500/);
assert.doesNotMatch(downloads.at(-1).text, /FipeZAP|fonte_url/);
console.log("PASS: reciprocal navigation, HTML fallback, four sourced cities, blank Bertioga, and manual input/export; no contact submitted.");
