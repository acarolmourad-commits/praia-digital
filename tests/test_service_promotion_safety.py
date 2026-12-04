import json
import re
import runpy
import unittest
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit, unquote
ROOT=Path(__file__).resolve().parents[1]
PAGES=['servicos/anuncios-airbnb-booking.html','servicos/edicao-anuncios-airbnb-booking.html','anfitrioes/central-priceplabs.html']
class Parser(HTMLParser):
    def __init__(self):super().__init__();self.links=[];self.ids=set()
    def handle_starttag(self,tag,attrs):
        a=dict(attrs)
        if 'id' in a:self.ids.add(a['id'])
        if tag=='a' and 'href' in a:self.links.append(a['href'])
class ServicePromotionSafety(unittest.TestCase):
    def test_customer_service_skip_link_targets_main_after_shared_navigation(self):
        source = (ROOT / 'ia/ia-atendimento.html').read_text(encoding='utf-8')
        transform = runpy.run_path(str(ROOT / 'scripts/build-navigation.py'))['transform']
        page, included = transform(source, (ROOT / 'partials/header.html').read_text(encoding='utf-8'))
        self.assertTrue(included)
        self.assertEqual(page.count('id="main"'), 1)
        self.assertRegex(page, r'<body>\s*<a class="skip-link(?: pd-skip-link)?" href="#main">Pular para o conteúdo</a>\s*<header')
        self.assertIn('<main id="main" tabindex="-1">', page)
        self.assertLess(page.index('<header'), page.index('<main id="main"'))
        self.assertLess(page.index('<main id="main"'), re.search(r'<h1\b', page).start())
        self.assertLess(page.index('id="triagem-grupo-evento"'), page.index('</main>'))

    def test_customer_service_uses_verified_email_and_keeps_all_public_examples(self):
        source = (ROOT / 'ia/ia-atendimento.html').read_text(encoding='utf-8')
        parser = Parser()
        parser.feed(source)
        email = [urlsplit(url) for url in parser.links if url.startswith('mailto:')]
        self.assertEqual([link.path for link in email], ['comercial@praia.digital'] * 2)
        self.assertTrue(all('Diagnóstico de atendimento com IA' in unquote(link.query) for link in email))
        cases = ('triagem-orcamentos', 'triagem-pre-reserva', 'triagem-traslado', 'triagem-grupo-evento',
                 'triagem-contestacao-vistoria', 'triagem-manutencao-locacao', 'disponibilidade-do-kit')
        for anchor in cases:
            self.assertEqual(source.count(f'id="{anchor}"'), 1)
            self.assertEqual(parser.links.count('#' + anchor), 1)
        self.assertEqual(parser.links.count('#chatbot'), 1)
        self.assertIn('role="log"', source)
        self.assertIn('<label for="chatInput"', source)
        self.assertNotRegex(source, r'<form\b|wa\.me/|href="tel:|buy\.stripe\.com')
        data = json.loads(re.search(r'<script type="application/ld\+json">(.*?)</script>', source, re.S)[1])
        self.assertEqual(data['contactPoint']['email'], 'comercial@praia.digital')
        self.assertNotIn('telephone', data['contactPoint'])
        self.assertNotIn('openingHoursSpecification', data)
        self.assertIn('rel="canonical" href="https://praia.digital/ia/ia-atendimento.html"', source)
        self.assertTrue((ROOT / 'assets/social/servicos-ia-v1.png').is_file())

    def test_no_unverified_payment_or_performance_claims(self):
        forbidden=['+64%','zero horas','Sem overbooking','lota sua agenda','máquina de reservas','aparece mais alto','cartão, Pix ou boleto','até 5 dias úteis','SEU_AFFILIATE','YOUR_AFFILIATE','O pagamento é processado pela Stripe','procedimentos informados no checkout']
        for path in PAGES:
            source=(ROOT/path).read_text()
            for text in forbidden:self.assertNotIn(text,source,path)
    def test_automation_contact_and_editorial_claims(self):
        source=(ROOT/'automacao-imobiliarias.html').read_text()
        parser=Parser()
        parser.feed(source)
        for claim in ['+35%', '-28%', '+19%', '60 dias', '7 dias', '24h', '24 horas', '7 cidades',
                      'Mais leads qualificados', 'Interesse registrado', 'automacaoLeadForm']:
            self.assertNotIn(claim,source)
        self.assertNotRegex(source,r'<form\b|<input\b')
        self.assertFalse(any(link.startswith(('tel:','https://wa.me/')) for link in parser.links))
        email=[urlsplit(link) for link in parser.links if link.startswith('mailto:')]
        self.assertEqual([(url.path,unquote(url.query)) for url in email],
                         [('comercial@praia.digital','subject=Automação para imobiliárias - Praia Digital')])
        self.assertIn('Revise o rascunho e envie você mesmo.',source)
        self.assertIn('copie o endereço: <strong>comercial@praia.digital</strong>',source)
        self.assertIn('#contato-comercial',parser.links)
        self.assertIn('contato-comercial',parser.ids)
        self.assertIn('href="https://praia.digital/automacao-imobiliarias.html"',source)

        exercise='/servicos/ia-para-imobiliarias.html#teste-um-anuncio'
        self.assertEqual(parser.links.count(exercise),1)
        dest=Parser()
        dest.feed((ROOT/urlsplit(exercise).path.lstrip('/')).read_text())
        self.assertIn(urlsplit(exercise).fragment,dest.ids)
        self.assertIn('ficha fictícia',source)
        self.assertIn('revisão humana',source)
        self.assertIn('não usa dados de clientes nem mede resultados comerciais',source)

        blocks=[json.loads(raw) for raw in re.findall(r'<script type="application/ld\+json">(.+?)</script>',source,re.S)]
        faq=next(item for item in blocks if item['@type']=='FAQPage')
        visible=re.findall(r'<details>\s*<summary>([^<]+)</summary>\s*<p>([^<]+)</p>\s*</details>',source)
        self.assertGreaterEqual(len(visible),6)
        self.assertEqual(visible,[(q['name'],q['acceptedAnswer']['text']) for q in faq['mainEntity']])
        org=next(item for item in blocks if item['@type']=='Organization')
        self.assertEqual(org['contactPoint']['email'],'comercial@praia.digital')
        self.assertNotIn('telephone',org['contactPoint'])

    def test_only_verified_service_payment_links(self):
        data=json.loads((ROOT/'assets/data/service-payment-links.json').read_text())
        self.assertFalse(data['academy_included'])
        self.assertEqual({k:v['unit_amount'] for k,v in data['services'].items()}, {'listing_single_platform':49900,'listing_two_platforms':99800,'pricing_diagnostic':49900})
        permitted={v['url'] for v in data['services'].values()}
        for path in PAGES:
            p=Parser();p.feed((ROOT/path).read_text())
            for href in p.links:
                if 'buy.stripe.com' in href:self.assertIn(href,permitted)
        listing=(ROOT/PAGES[0]).read_text()
        for key in ['listing_single_platform','listing_two_platforms']:self.assertIn(data['services'][key]['url'],listing)
        self.assertIn(data['services']['pricing_diagnostic']['url'],(ROOT/PAGES[2]).read_text())
        self.assertIn('não representa entrega imediata',listing)
        self.assertIn('ziontechgr (Ziontechgroup)',listing)
    def test_blocked_service_checkout_routes_to_consultation(self):
        services=(ROOT/'servicos.html').read_text()
        diagnostics=(ROOT/'anfitrioes/diagnosticos-anfitrioes.html').read_text()
        self.assertNotIn('7sY9AU3tC21h4Tl5pu4ZR1X',services)
        self.assertNotIn('bJeeVeaW4fS7gC3bNS4ZR24',diagnostics)
        self.assertIn('R$ 499 por plataforma',services)
        self.assertIn('consulta_diagnostico_precificacao',diagnostics)
        self.assertIn('Pagamento a confirmar com a equipe',diagnostics)
        self.assertNotIn('Você será direcionado ao checkout externo',diagnostics)
        self.assertIn('Confirme como pagar',diagnostics)
        # Unrelated services are not silently reassigned to these products.
        self.assertIn('bJe28sd4c0XdfxZ19e4ZR1Y',services)
        self.assertIn('14A7sMc08bBR99BaJO4ZR25',diagnostics)
        self.assertIn('00w8wQ7JS35l99B19e4ZR23',diagnostics)
    def test_listing_prices_and_exclusions_remain(self):
        for path in PAGES[:2]:
            source=(ROOT/path).read_text()
            for text in ['499','998','por plataforma','Não incluído','PriceLabs','sob consulta','senhas','antes','pagamento']:
                self.assertIn(text,source,path)
        source=(ROOT/PAGES[2]).read_text()
        self.assertIn('Gestão de preços com PriceLabs',source)
        self.assertIn('R$ 499,00',source)
        self.assertIn('Não. A ferramenta',source)
    def test_schema_is_valid_and_truthful(self):
        for path in PAGES:
            source=(ROOT/path).read_text()
            for script in re.findall(r'<script[^>]+type="application/ld\+json"[^>]*>(.*?)</script>',source,re.S):
                json.loads(script)
        source=(ROOT/PAGES[0]).read_text()
        self.assertNotIn('schema.org/InStock',source)
        self.assertIn('"price":"499.00"',source)
    def test_academy_link_preview_only(self):
        source=(ROOT/PAGES[1]).read_text()
        self.assertIn('/education/cursos/airbnb-do-zero/amostra.html',source)
        self.assertIn('não inclui compra, acesso integral ou acompanhamento humano',source)
        self.assertNotIn('/academy/cursos/',source)
        self.assertNotIn('precificação dinâmica',source)
    def test_contrast_overrides_survive_shared_styles(self):
        self.assertIn('section.cta{background:linear-gradient', (ROOT/PAGES[0]).read_text())
        self.assertIn('.hero .btn-secondary{background:#15385b', (ROOT/PAGES[2]).read_text())
    def test_listing_roi_points_to_annual_seasonal_simulator(self):
        source=(ROOT/PAGES[0]).read_text()
        self.assertIn('href="/apps/simulador-roi-temporada/"', source)
        self.assertIn('Abrir o simulador de ROI de temporada', source)
        self.assertIn('retorno anual do aluguel por temporada', source)
        self.assertNotIn('/assets/simulador-roi-proprietario.html', source)
        self.assertNotIn('30 segundos', source)

    def test_local_links_resolve(self):
        for page in PAGES:
            p=Parser();p.feed((ROOT/page).read_text())
            for href in p.links:
                u=urlsplit(href)
                if u.scheme or u.netloc:continue
                if u.path:
                    target=ROOT/u.path.lstrip('/') if u.path.startswith('/') else (ROOT/page).parent/u.path
                    if target.is_dir():target=target/'index.html'
                    self.assertTrue(target.is_file(),f'{page}: {href}')
                else:target=ROOT/page
                if u.fragment:
                    other=Parser();other.feed(target.read_text())
                    self.assertIn(unquote(u.fragment),other.ids,f'{page}: {href}')
