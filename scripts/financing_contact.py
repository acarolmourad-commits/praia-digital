"""Add an email inquiry to public Portuguese housing-finance pages at build time."""
import html
import re
from pathlib import PurePosixPath
from urllib.parse import quote

TITLE = re.compile(r'<title\b[^>]*>(.*?)</title\s*>', re.I | re.S)
TOPIC = re.compile(r'financiamento|financiar|minha\s+casa|\bmcmv\b|cr[eé]dito\s+(?:imobili[aá]ri[oa]|habitacional)|\bfgts\b', re.I)
ROOTS = {'blog', 'guias', 'apps', 'assets', 'ferramentas', 'ferramentas-gratuitas',
         'financiamento-imobiliario-litoral-sp-2026', 'primeiro-imovel-litoral-sp-2026', 'landings'}
TOOLS = {'apps/alugar-ou-comprar/index.html', 'apps/planejador-entrada/index.html',
         'ferramentas/pre-qualificacao-credito-2026.html'}
SCRIPT = '<script defer src="/js/contact-email-form.js"></script>'


def add_financing_contact(source, path):
    path = PurePosixPath(path)
    if len(path.parts) > 1 and path.parts[0] not in ROOTS:
        return source
    title = TITLE.search(source)
    if not title or 'id="duvidas-financiamento"' in source:
        return source
    title = html.unescape(re.sub(r'<[^>]+>', '', title[1])).strip()
    if not TOPIC.search(title) and path.as_posix() not in TOOLS:
        return source
    # Redirects and held/non-indexable material must not acquire a service form.
    metas = re.findall(r'<meta\b[^>]*>', source, re.I)
    if any(re.search(r'\b(?:refresh|noindex)\b', m, re.I) for m in metas):
        return source
    if not re.search(r'<body\b', source, re.I):
        return source
    uri = path.as_posix()
    if uri.endswith('/index.html'):
        uri = uri[:-10]
    origin = html.escape('https://praia.digital/' + quote(uri, safe='/'), quote=True)
    action = html.escape('mailto:comercial@praia.digital?subject=' + quote('Dúvida ou consulta de crédito — ' + title[:100], safe=''), quote=True)
    section = f'''
<section id="duvidas-financiamento" class="pd-finance-contact" aria-labelledby="duvidas-financiamento-titulo">
  <h2 id="duvidas-financiamento-titulo">Dúvidas sobre financiamento? Solicite uma consulta</h2>
  <p>Fale com a Praia Digital sobre o Minha Casa, Minha Vida e outras opções de financiamento imobiliário. Escolha o assunto e conte como podemos ajudar.</p>
  <p id="financiamento-envio">O formulário abre uma mensagem no seu aplicativo de e-mail para <strong>comercial@praia.digital</strong>. Você revisa e confirma o envio no aplicativo; preencher aqui não envia a solicitação automaticamente.</p>
  <form action="{action}" method="post" enctype="text/plain" data-pd-email-form aria-describedby="financiamento-envio financiamento-cuidados">
    <div class="pd-finance-contact-grid">
      <div><label for="financiamento-assunto">Como podemos ajudar?</label>
        <select id="financiamento-assunto" name="assunto" required>
          <option value="Esclarecer uma dúvida">Esclarecer uma dúvida</option>
          <option value="Solicitar consulta de crédito imobiliário">Solicitar consulta de crédito imobiliário</option>
        </select>
      </div>
      <div><label for="financiamento-cidade">Cidade do imóvel (opcional)</label><input id="financiamento-cidade" name="city" type="text" maxlength="80" autocomplete="off" placeholder="Ex.: Bertioga"></div>
      <div><label for="financiamento-nome">Seu nome (opcional)</label><input id="financiamento-nome" name="name" type="text" maxlength="80" autocomplete="given-name"></div>
    </div>
    <label for="financiamento-mensagem">Sua dúvida ou solicitação</label>
    <textarea id="financiamento-mensagem" name="mensagem" rows="4" maxlength="600" required aria-describedby="financiamento-cuidados" placeholder="Ex.: Quero entender as etapas para consultar crédito para minha moradia."></textarea>
    <input type="hidden" name="source" value="{origin}">
    <p id="financiamento-cuidados">Não inclua CPF, senhas, dados bancários ou comprovantes nesta mensagem. O pedido inicia um contato: não realiza consulta automática a cadastros nem representa análise ou aprovação de crédito. A aprovação e as condições dependem da instituição financeira.</p>
    <button type="submit">Abrir e-mail para revisar</button>
    <p role="status" aria-live="polite"></p>
  </form>
  <p>Se o aplicativo não abrir, copie sua mensagem e escreva para <a href="{action}">comercial@praia.digital</a>. Consulte a <a href="/politica-de-privacidade.html#contato-financiamento">Política de Privacidade</a>.</p>
</section>
'''
    end = list(re.finditer(r'</main\s*>', source, re.I)) or list(re.finditer(r'</body\s*>', source, re.I))
    pos = end[-1].start() if end else len(source)
    result = source[:pos] + section + source[pos:]
    css = '<link rel="stylesheet" href="/css/financing-contact.css">\n'
    if re.search(r'</head\s*>', result, re.I):
        result = re.sub(r'</head\s*>', lambda m: css + m[0], result, count=1, flags=re.I)
    else:
        result = result.replace(section, css + section, 1)
    if not re.search(r'<script\b[^>]*src=[\"\']/js/contact-email-form\.js(?:\?[^\"\']*)?[\"\']', result, re.I):
        result = re.sub(r'</body\s*>', lambda m: SCRIPT + '\n' + m[0], result, count=1, flags=re.I) if re.search(r'</body\s*>', result, re.I) else result + SCRIPT
    return result
