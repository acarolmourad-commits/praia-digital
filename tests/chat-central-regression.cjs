'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const file = 'ia/chat-central.html';
const html = fs.readFileSync(path.join(root, file), 'utf8');
const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
  .filter(([, attrs]) => !/\bsrc\s*=|ld\+json/i.test(attrs)).map(([, , code]) => code);
let checks = 0;
async function test(name, fn) { await fn(); checks++; }
function setup({hostname = 'praia.digital', backend = false, response, rejected = false} = {}) {
  const nodes = new Map();
  function node() { return {value: '', innerHTML: '', children: [], scrollHeight: 50,
    appendChild(child) { this.children.push(child); }}; }
  for (const [, id] of html.matchAll(/\bid="([^"]+)"/g)) nodes.set(id, node());
  const requests = [], opened = [];
  const context = vm.createContext({
    document: { getElementById(id) { return nodes.get(id); }, createElement: node },
    location: {hostname}, setTimeout(fn) { fn(); },
    open(...args) { opened.push(args); },
    // This stub is the only network capability in the VM; no real request is made.
    async fetch(url, options) {
      requests.push({url, options});
      if (!options) return {ok: backend};
      if (rejected) throw new Error('Synthetic network failure');
      return response || {ok: true, async json() { return {output: 'Synthetic reply'}; }};
    }
  });
  context.window = context;
  for (const script of scripts) new vm.Script(script, {filename: file}).runInContext(context);
  return {context, nodes, requests, opened,
    async ready() { await new Promise(resolve => setImmediate(resolve)); },
    async send(text) { nodes.get('chatInput').value = text; await context.sendChat(); },
    lastMessage() { return nodes.get('chatWindow').children.at(-1)?.innerHTML || ''; }};
}
(async()=>{
 const app=setup();await app.ready();assert.equal(app.requests.length,0);
 await app.send('   ');assert.equal(app.nodes.get('chatWindow').children.length,0);
 await app.send('<script>synthetic</script>');
 const rows=app.nodes.get('chatWindow').children;
 assert.equal(rows[0].textContent,'Você: <script>synthetic</script>');assert.equal(rows[0].innerHTML,'');
 assert.match(rows[1].textContent,/orientador local, não um chat com IA conectado/);
 assert.equal(rows[1].children[0].href,'/servicos-ia.html#contato');assert.equal(app.nodes.get('chatInput').value,'');
 assert.equal(app.requests.length,0);assert.equal(app.opened.length,0);
 console.log('Local orientation: blank input, literal text, honest scope, local destination and zero external requests passed.');
})().catch(e=>{console.error(e);process.exitCode=1});
