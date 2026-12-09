import json
import re
import unittest
from html import unescape
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
from scripts.build_contact_email import transform
ROOT = Path(__file__).resolve().parents[1]

class ServicesHubTests(unittest.TestCase):
    def test_faq_schema_matches_visible_content(self):
        source = (ROOT / 'servicos.html').read_text()
        faq = json.loads(re.search(r'<script type="application/ld\+json">(.*?)</script>', source, re.S)[1])
        visible = re.findall(r'<summary>([^<]+)</summary>\s*<p>(.*?)</p>', source, re.S)
        schema = [(x['name'], x['acceptedAnswer']['text']) for x in faq['mainEntity']]
        self.assertEqual(len(schema), 6)
        self.assertEqual(schema, [(unescape(q), unescape(a)) for q, a in visible])

    def test_canonical_services_prioritizes_reviewable_email_contact(self):
        source = (ROOT / 'servicos.html').read_text()
        self.assertIn('<link rel="canonical" href="https://praia.digital/servicos.html">', source)
        self.assertIn('<main id="main" tabindex="-1">', source)
        self.assertLess(source.index('<main id="main"'), source.index('<h1'))
        self.assertEqual(len(re.findall(r'href="mailto:comercial@praia\.digital\?subject=[^"]+"', source)), 2)
        first = source.split('<section class="hero"', 1)[1].split('</section>', 1)[0]
        self.assertIn('>Falar por e-mail</a>', first)
        self.assertIn('href="mailto:comercial@praia.digital?subject=', first)
        self.assertNotRegex(source, r'href="https://wa\.me/')
        self.assertIn('para você revisar e enviar', source)
        self.assertIn('Escreva para comercial@praia.digital e diga qual serviço você quer conhecer.', source)
        self.assertIn('portais, redes sociais e WhatsApp', source)
        legacy = (ROOT / 'servicos' / 'index.html').read_text()
        self.assertIn('<link rel="canonical" href="https://praia.digital/servicos.html">', legacy)

    def test_listing_scope_is_consistent(self):
        source = (ROOT / 'servicos.html').read_text()
        self.assertNotIn('precificação dinâmica para gerar reservas', source)
        self.assertNotIn('enchem sua agenda', source)
        self.assertNotIn('sem fidelidade', source)
        for value in ['fotos fornecidas', 'orientação inicial de tarifa', 'gestão contínua', 'R$ 499 por anúncio, por plataforma', 'R$ 998']:
            self.assertIn(value, source)
        self.assertIn('roteiro de distribuição', source)
        self.assertIn('Publicação e distribuição não estão incluídas automaticamente', source)

    def test_payment_link_and_amount_preserved(self):
        for page in ['servicos.html', 'servicos/propaganda-imobiliaria.html']:
            source = (ROOT / page).read_text()
            self.assertIn('https://buy.stripe.com/bJe28sd4c0XdfxZ19e4ZR1Y', source)
            self.assertIn('R$ 499', source)
            self.assertIn('Ziontechgroup', source)
            self.assertNotIn('R$ 500', source)
        self.assertNotIn('cartão, Pix ou boleto', (ROOT / 'servicos/propaganda-imobiliaria.html').read_text())

    def test_photography_has_no_unverified_statistics(self):
        source = (ROOT / 'servico-fotografia-edicao.html').read_text()
        for claim in ['3x', '2x', '40%', '95%', 'Resultados comprovados', 'Dados que comprovam']:
            self.assertNotIn(claim, source)
        self.assertEqual(source.count('<main id="main">'), 1)
        self.assertEqual(source.count('</main>'), 1)
        self.assertNotIn('<nav aria-label="Navegação principal" class="navbar">', source)
        self.assertNotRegex(source, r'(?i)\b(?:24|48)\s*h(?:oras?)?\b|\b30\s*%')
        for term in ['A partir de R$ 150/imóvel', 'Até 10 fotos editadas', '20 fotos editadas/mês',
                     'Até 5 imóveis/mês', 'Entrega prioritária', '10 fotos + vídeo/imóvel',
                     'Edição avançada', 'Consultoria de apresentação']:
            self.assertIn(term, source)
        self.assertEqual(source.count('Prazo de entrega confirmado no orçamento'), 2)
        self.assertIn('Condições do pacote confirmadas no orçamento', source)
        self.assertIn('Revise o material', source)
        self.assertIn('Receba o material editado no prazo combinado no orçamento e revise antes de aprovar.', source)
        self.assertIn('O prazo de entrega e as revisões são confirmados no orçamento.', source)

    def test_photography_quote_is_a_native_reviewable_email(self):
        relative = Path('servico-fotografia-edicao.html')
        source = (ROOT / relative).read_text(encoding='utf-8')
        self.assertEqual(transform(source, relative), source, 'Contact must not depend on a build rewrite')
        for anchor in ('contato', 'form', 'leadForm'):
            self.assertEqual(source.count(f'id="{anchor}"'), 1)
        self.assertNotRegex(source, r'<form\b|localStorage|lead_pre_qualificado|academy\.praia\.digital/leads|wa\.me')
        self.assertNotIn('contact-email-form.js', source)
        contact = source.split('id="contato"', 1)[1].split('</section>', 1)[0]
        link = re.search(r'id="photo-draft-link" href="([^"]+)" aria-describedby="photo-draft-help"', contact)
        self.assertIsNotNone(link)
        draft = urlsplit(unescape(link[1]))
        self.assertEqual((draft.scheme, draft.path), ('mailto', 'comercial@praia.digital'))
        values = parse_qs(draft.query, strict_parsing=True)
        self.assertEqual(set(values), {'subject', 'body'})
        self.assertEqual(values['subject'], ['Orçamento de fotografia e edição de imóveis'])
        self.assertEqual(values['body'][0].splitlines()[-3:], [
            'Cidade do imóvel:', 'Quantidade de imóveis:', 'Serviço (fotografia, edição ou ambos):',
        ])
        self.assertIn('nada é enviado automaticamente', contact)
        self.assertIn('Se o aplicativo não abrir, copie', contact)
        self.assertIn('href="mailto:comercial@praia.digital"', contact)
        self.assertIn('Não é preciso informar telefone', contact)
        faq, = (schema for schema in (json.loads(match) for match in
                re.findall(r'<script type="application/ld\+json">([\s\S]*?)</script>', source))
                if schema.get('@type') == 'FAQPage')
        self.assertEqual(faq['mainEntity'][0]['acceptedAnswer']['text'],
                         'Abra um rascunho de e-mail na página. Revise e envie pelo seu aplicativo de e-mail.')

    def test_footer_links_to_public_bulletin_without_collecting_data(self):
        source = (ROOT / 'partials/footer.html').read_text()
        block = re.search(r'<div id="pdFlBoletim"[^>]*>(.*?)</div>', source, re.S)
        self.assertIsNotNone(block)
        self.assertIn('sem cadastro', block[1])
        self.assertIn('A assinatura por e-mail ainda não está ativa.', block[1])
        self.assertEqual(re.findall(r'href="([^"]+)"', block[1]),
                         ['/docs/inteligencia/boletim-diario.html#acompanhar'])
        self.assertNotRegex(source, r'formsubmit[.]co|pdFl(Form|Email|Nome|Ok)')
        self.assertNotRegex(block[1], r'<(?:form|input|button)\b|\bonclick=')
        self.assertIn('<nav aria-label="Rodapé">', source)
        self.assertIn('/politica-de-privacidade.html', source)
        bulletin = (ROOT / 'docs/inteligencia/boletim-diario.html').read_text()
        self.assertIn('id="acompanhar"', bulletin)
        self.assertIn('/docs/inteligencia/feed.xml', bulletin)

if __name__ == '__main__':
    unittest.main()
