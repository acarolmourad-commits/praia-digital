from html import unescape
import json
import re
from html.parser import HTMLParser
from pathlib import Path
import sys
import unittest
from urllib.parse import parse_qs, urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from build_contact_email import transform


class Links(HTMLParser):
    def __init__(self, source):
        super().__init__()
        self.hrefs = []
        self.feed(source)

    def handle_starttag(self, tag, attrs):
        if tag == 'a':
            self.hrefs.append(dict(attrs).get('href'))


class ServiceLeadForm(HTMLParser):
    """Read the form as delivered without executing any browser or network action."""

    def __init__(self, source):
        super().__init__()
        self.forms = []
        self.inputs = []
        self.buttons = []
        self.statuses = []
        self.helpers = []
        self.in_form = False
        self.feed(source)

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == 'form' and attrs.get('id') == 'leadForm':
            self.forms.append(attrs)
            self.in_form = True
        if self.in_form and tag == 'input':
            self.inputs.append(attrs)
        if self.in_form and tag == 'button':
            self.buttons.append(attrs)
        if tag == 'p' and attrs.get('id') == 'formStatus':
            self.statuses.append(attrs)
        if tag == 'script' and attrs.get('src') == '/js/contact-email-form.js':
            self.helpers.append(attrs)

    def handle_endtag(self, tag):
        if tag == 'form':
            self.in_form = False


class EmailContactTest(unittest.TestCase):
    def check_output(self, source):
        page = Path('imoveis/exemplo.html')
        out = transform(source, page)
        self.assertEqual(transform(out, page), out)
        return out

    def test_recipient_body_and_accessible_name(self):
        src = '<title>Casa &amp; praia</title><a aria-label="WhatsApp" href="https://wa.me/11954346288?text=Visita%20A%26B%20%231" target="_blank">Pedir pelo WhatsApp</a>'
        out = self.check_output(src)
        dest = urlsplit(Links(out).hrefs[0])
        self.assertEqual((dest.scheme, dest.path), ('mailto', 'comercial@praia.digital'))
        self.assertEqual(parse_qs(dest.query), {'subject':['Contato — Casa & praia'], 'body':['Visita A&B #1']})
        self.assertIn('Pedir por e-mail', out)
        self.assertNotIn('target="_blank"', out)

    def test_legacy_utm_quote(self):
        src = '<a href="https://wa.me/5511954346288?utm_source=site"text=Quero%20uma%20visita" rel="noopener">Contato</a>'
        href = Links(self.check_output(src)).hrefs[0]
        self.assertEqual(parse_qs(urlsplit(href).query)['body'], ['Quero uma visita'])

    def test_share_and_other_recipients(self):
        src = '<a href="https://wa.me/?text=link">Compartilhar</a><a href="https://wa.me/5513999999999">Parceiro</a>'
        self.assertEqual(self.check_output(src), src)

    def test_form_and_composed_javascript(self):
        src = '<form action="https://wa.me/5511954346288" method="get"></form><script>location.href="https://wa.me/5511954346288?text="+encodeURIComponent(text)</script>'
        out = self.check_output(src)
        self.assertIn('data-pd-email-form',out)
        self.assertIn('/js/contact-email-form.js',out)
        self.assertIn('&body="+encodeURIComponent(text)',unescape(out))

    def test_json_ld_keeps_other_identities(self):
        src = '<script type="application/ld+json">{"sameAs":["https://wa.me/5511954346288","https://example.org/id"]}</script>'
        self.assertIn('"sameAs": ["https://example.org/id"]', self.check_output(src))

    def test_public_service_forms_keep_explicit_email_and_no_legacy_post(self):
        root = Path(__file__).resolve().parents[1]
        for page in ('gestao-imoveis', 'propaganda-imobiliaria'):
            with self.subTest(page=page):
                relative = Path('servicos') / (page + '.html')
                source = (root / relative).read_text(encoding='utf-8')
                public = transform(source, relative)
                compiled = ServiceLeadForm(public)
                self.assertEqual(len(compiled.forms), 1)
                form = compiled.forms[0]
                dest = urlsplit(form['action'])
                self.assertEqual((dest.scheme, dest.path), ('mailto', 'comercial@praia.digital'))
                self.assertEqual(set(parse_qs(dest.query)), {'subject'}, 'No payload in the static action')
                self.assertIn('data-pd-email-form', form)
                self.assertEqual((form.get('method'), form.get('enctype')), ('post', 'text/plain'))
                self.assertNotIn('target', form)
                self.assertEqual(compiled.inputs, ServiceLeadForm(source).inputs)
                self.assertEqual([tag.get('id') for tag in compiled.inputs],
                                 ['name', 'email', 'phone', 'city', 'source', 'magnet'])
                self.assertEqual(len(compiled.buttons), 1)
                self.assertEqual(compiled.buttons[0].get('type'), 'submit')
                self.assertNotIn('formaction', compiled.buttons[0])
                self.assertEqual(len(compiled.helpers), 1)
                self.assertIn('defer', compiled.helpers[0])
                self.assertEqual(compiled.statuses, [
                    {'id': 'formStatus', 'role': 'status', 'aria-live': 'polite'},
                ])
                for legacy in ('academy.praia.digital/leads', 'lead_pre_qualificado',
                               'pd_leads', 'window.open(', 'Abrindo seu WhatsApp'):
                    self.assertNotIn(legacy, public)
                self.assertFalse(any(href and 'wa.me/' in href for href in Links(public).hrefs))

    def test_riviera_uses_native_email_for_both_contact_purposes(self):
        relative = Path('bairros/bertioga/riviera.html')
        source = (Path(__file__).resolve().parents[1] / relative).read_text(encoding='utf-8')
        self.assertEqual(transform(source, relative), source, 'No deploy-time rewrite is needed')
        hrefs = Links(source).hrefs
        email_links = [urlsplit(href) for href in hrefs if href and href.startswith('mailto:')]
        self.assertEqual(len(email_links), 2)
        for dest, subject in zip(email_links, [
            'Consulta sobre imóveis na Riviera de São Lourenço',
            'Solicitação do guia da Riviera de São Lourenço',
        ]):
            self.assertEqual(dest.path, 'comercial@praia.digital')
            self.assertEqual(parse_qs(dest.query), {'subject': [subject]})
        self.assertEqual(source.count('id="lm-form"'), 1)
        self.assertIn('Solicitar o guia por e-mail', source)
        self.assertIn('revise e envie por lá', source)
        for legacy in ('id="leadForm"', 'academy.praia.digital/leads', 'localStorage', 'wa.me/5511954346288'):
            self.assertNotIn(legacy, source)

    def test_riviera_route_contact_is_native_and_separate_from_ads(self):
        relative = Path('blog/como-chegar-na-riviera-de-sao-lourenco-rotas-dicas-2026.html')
        source = (Path(__file__).resolve().parents[1] / relative).read_text(encoding='utf-8')
        def contact_block(text):
            return text.split('id="contato-sobre-o-guia"', 1)[1].split('<h2>Recomendações para a viagem</h2>', 1)[0]
        self.assertEqual(source.count('id="contato-sobre-o-guia"'), 1)
        block = contact_block(source)
        self.assertEqual(contact_block(transform(source, relative)), block)
        links = Links(block).hrefs
        self.assertEqual(len(links), 1)
        dest = urlsplit(links[0])
        self.assertEqual((dest.scheme, dest.path), ('mailto', 'comercial@praia.digital'))
        self.assertEqual(parse_qs(dest.query), {'subject': ['Dúvida sobre o guia de acesso à Riviera de São Lourenço']})
        self.assertNotIn('Amazon', block)
        self.assertNotIn('WhatsApp', block)
        self.assertIn('revise e envie por lá', block)
        affiliate = source.split('<h2>Recomendações para a viagem</h2>', 1)[1].split('<p class="muted">', 1)[0]
        amazon = [href for href in Links(affiliate).hrefs if href and 'amazon.com.br' in href]
        self.assertEqual(len(amazon), 3)
        self.assertEqual(len(set(amazon)), 3)
        self.assertTrue(all(parse_qs(urlsplit(href).query).get('tag') == ['praiadigital-20'] for href in amazon))

    def test_property_catalogue_faq_matches_rendered_general_contact(self):
        relative = Path('imoveis.html')
        source = (Path(__file__).resolve().parents[1] / relative).read_text(encoding='utf-8')
        rendered = transform(source, relative)
        contact = re.search(r'<a\b[^>]*>Falar por e-mail agora</a>', rendered)
        self.assertIsNotNone(contact)
        dest = urlsplit(Links(contact.group()).hrefs[0])
        self.assertEqual((dest.scheme, dest.path), ('mailto', 'comercial@praia.digital'))
        for page in [source, rendered]:
            faq = page.split('<section id="faq"', 1)[1].split('</section>', 1)[0]
            visible = re.search(r'Como solicitar mais informações\?</summary>\s*<p[^>]*>([^<]+)</p>', faq).group(1)
            schemas = [json.loads(body) for body in re.findall(
                r'<script type="application/ld\+json">([\s\S]*?)</script>', page)]
            structured = next(card for schema in schemas if schema.get('@type') == 'FAQPage'
                              for card in schema['mainEntity'] if card['name'] == 'Como solicitar mais informações?')
            answer = structured['acceptedAnswer']['text']
            self.assertEqual(visible, answer)
            self.assertIn('“Consultar por e-mail”, o link abre um rascunho. Revise e envie', answer)
            self.assertIn('Para um contato geral, use o botão no fim da página.', answer)
            self.assertNotIn('WhatsApp', answer)

    def test_central_stays_service_copy_matches_email_destination(self):
        relative = Path('anfitrioes/central-stays.html')
        source = (Path(__file__).resolve().parents[1] / relative).read_text(encoding='utf-8')
        page = transform(source, relative)
        self.assertNotIn('Converse pelo WhatsApp', page)
        heading = '<h3>Dúvidas sobre serviços</h3>'
        self.assertEqual(page.count(heading), 1)
        card = page.split(heading, 1)[1].split('</article>', 1)[0]
        self.assertIn('Pergunte por e-mail sobre escopo, disponibilidade e condições.', card)
        self.assertIn('Abrir rascunho de e-mail', card)
        links = Links(card).hrefs
        self.assertEqual(len(links), 1)
        dest = urlsplit(links[0])
        self.assertEqual((dest.scheme, dest.path), ('mailto', 'comercial@praia.digital'))
        qs = parse_qs(dest.query)
        self.assertEqual(qs['subject'], ['Contato — Central Stays: ferramentas para anfitriões | Praia Digital'])
        self.assertEqual(qs['body'], ['Olá, acessei a Central Stays da Praia Digital e quero informações sobre os serviços.'])


    def test_b2b_practical_assessment_uses_manual_email_on_static_site(self):
        relative = Path('lp/avaliacao-pratica.html')
        source = (Path(__file__).resolve().parents[1] / relative).read_text(encoding='utf-8')
        rendered = transform(source, relative)
        self.assertEqual(rendered, source, 'The static contact works without deployment rewriting')
        self.assertIn('href="https://praia.digital/lp/avaliacao-pratica.html"', rendered)
        body = rendered.split('<body>', 1)[1]
        self.assertNotRegex(body, r'<(?:form|input|textarea|select|script)\b')
        self.assertNotIn('/leads/avaliacao-pratica', rendered)
        self.assertNotIn('Solicitação recebida', body)
        self.assertNotIn('24 horas úteis', body)
        self.assertIn('Nada é enviado automaticamente.', body)
        self.assertIn('<strong>comercial@praia.digital</strong>', body)
        self.assertIn('Não é necessário informar telefone nem enviar documentos.', body)
        self.assertIn('Não inclua senhas ou dados de clientes.', body)
        self.assertIn('aria-describedby="lp-email-help"', body)
        self.assertIn('id="lp-email-help"', body)
        links = Links(body).hrefs
        self.assertIn('/politica-de-privacidade.html', links)
        self.assertIn('/', links)
        mailto, = [urlsplit(href) for href in links if href and href.startswith('mailto:')]
        self.assertEqual(mailto.path, 'comercial@praia.digital')
        self.assertEqual(parse_qs(mailto.query), {
            'subject': ['Avaliação prática da operação | Praia Digital'],
            'body': ['\r\n'.join([
                'Olá, equipe da Praia Digital!', '',
                'Gostaria de conversar sobre uma avaliação prática da nossa operação.', '',
                'Nome profissional:', 'Empresa:', 'Em uma frase, o que precisamos resolver:',
                '', 'Obrigado(a).',
            ])],
        })
