import hashlib
import json
import unittest
from html.parser import HTMLParser
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT / 'tests/fixtures/app-interactions.json'
REGISTRY = json.loads((ROOT / 'data/app-network.json').read_text(encoding='utf-8'))
SLUGS = [app['slug'] for group in REGISTRY for app in group['apps']]
PAGES = ['index.html', 'apps/index.html', *(f'apps/{slug}/index.html' for slug in SLUGS)]


class Interactions(HTMLParser):
    """Keep ordered script tags, inline code digests and form controls visible in diffs."""

    def __init__(self, source):
        super().__init__()
        self.scripts = []
        self.controls = []
        self.inline = None
        self.heading_id = None
        self.feed(source)
        self.close()

    def handle_starttag(self, tag, attrs):
        if tag == 'h1':
            self.heading_id = dict(attrs).get('id')
        if tag in {'input', 'select', 'textarea', 'button'}:
            self.controls.append(self.get_starttag_text())
        if tag == 'script' and dict(attrs).get('type', '').lower() != 'application/ld+json':
            self.scripts.append(self.get_starttag_text())
            self.inline = []

    def handle_data(self, data):
        if self.inline is not None:
            self.inline.append(data)

    def handle_endtag(self, tag):
        if tag == 'script' and self.inline is not None:
            body = ''.join(self.inline)
            if body.strip():
                digest = hashlib.sha256(body.encode('utf-8')).hexdigest()
                self.scripts[-1] += ' sha256:' + digest
            self.inline = None


class Page(HTMLParser):
    def __init__(self,text):
        super().__init__();self.ids=[];self.links=[];self.labels=[];self.h1=0;self.feed(text)
    def handle_starttag(self,tag,attrs):
        a=dict(attrs)
        if 'id' in a:self.ids.append(a['id'])
        if tag=='a':self.links.append(a.get('href',''))
        if tag=='label' and 'for' in a:self.labels.append(a['for'])
        if tag=='h1':self.h1+=1
class NetworkTests(unittest.TestCase):
    def test_structure_and_targets(self):
        for path in PAGES:
            with self.subTest(path=path):
                text=(ROOT/path).read_text();page=Page(text)
                self.assertEqual(page.h1,1);self.assertEqual(len(page.ids),len(set(page.ids)))
                self.assertTrue(set(page.labels)<=set(page.ids));self.assertNotIn('//',page.links)
                self.assertIn('/css/home-topics.css' if path == 'index.html' else '/css/app-network.css',text)
                if path.startswith('apps/'):
                    self.assertIn('pd-network-title',page.ids)
                    for slug in SLUGS:
                        if path!='apps/'+slug+'/index.html':self.assertIn('/apps/'+slug+'/',page.links)
    def test_consolidated_navigation_keeps_the_search_route(self):
        preserved = {
            'calculadora-consorcio': 'comprar', 'custo-de-compra': 'comprar',
            'renda-para-financiar': 'comprar', 'comparador-cidades': 'comprar',
            'valor-imovel': 'comprar', 'calculadora-valorizacao': 'comprar',
            'temporada-ou-anual': 'locar', 'checklist-vistoria': 'anunciar',
        }
        search = '/encontrar-imovel.html'
        self.assertTrue((ROOT / search.lstrip('/')).is_file())
        for slug, route in preserved.items():
            with self.subTest(slug=slug):
                source = (ROOT / 'apps' / slug / 'index.html').read_text(encoding='utf-8')
                page = Page(source)
                self.assertNotIn('Explore todos os apps gratuitos da Praia Digital', source)
                self.assertEqual(page.ids.count('pd-network-title'), 1)
                self.assertEqual(page.links.count('#pd-network-title'), 1)
                self.assertIn('/apps/guia-de-uso.html#' + route, page.links)
                footer = source.split('<section class="pd-network"', 1)[1].split('</section>', 1)[0]
                self.assertEqual(Page(footer).links.count('/temas/aplicativos.html#jornadas-apps'), 1, slug)
                self.assertIn(search, page.links)

    def test_interactions_match_reviewed_pages(self):
        expected = json.loads(FIXTURE.read_text(encoding='utf-8'))
        self.assertEqual(set(expected), set(PAGES))
        for path in PAGES:
            page = Interactions((ROOT / path).read_text(encoding='utf-8'))
            with self.subTest(page=path, element='heading'):
                self.assertEqual(page.heading_id, expected[path]['heading_id'])
            with self.subTest(page=path, element='scripts'):
                self.assertEqual(page.scripts, expected[path]['scripts'])
            with self.subTest(page=path, element='controls'):
                self.assertEqual(page.controls, expected[path]['controls'])

    def test_same_day_turnover_links_to_report_handoff(self):
        guide = (ROOT / 'apps/guia-de-uso.html').read_text(encoding='utf-8')
        self.assertEqual(Page(guide).ids.count('troca-no-mesmo-dia'), 1)
        example = guide.split('id="troca-no-mesmo-dia"', 1)[1].split('</aside>', 1)[0]
        report_path = '/apps/relatorio-imovel/#evidencias-da-visita'
        self.assertEqual(Page(example).links.count(report_path), 1)
        self.assertIn('/anfitrioes/checklists-anfitrioes.html#intervalo-entre-reservas', Page(example).links)
        self.assertIn('/anfitrioes/central-stays.html#msg-checkin', Page(example).links)
        report = (ROOT / 'apps/relatorio-imovel/index.html').read_text(encoding='utf-8')
        for control in ('evidencias-da-visita', 'sources', 'pending', 'nextSteps', 'pauta-de-retorno', 'copy-agenda'):
            self.assertEqual(Page(report).ids.count(control), 1, control)
        self.assertIn('Copiar pauta completa', report)
        self.assertIn('Copiar pauta completa', example)

    def test_same_day_turnover_keeps_late_checkout_pending(self):
        cases = (ROOT / 'cases/rede-aplicativos-praia-digital.html').read_text(encoding='utf-8')
        slug = 'troca-e-mensagem-de-chegada'
        self.assertEqual(Page(cases).ids.count(slug), 1)
        example = cases.split(f'id="{slug}"', 1)[1].split('</section>', 1)[0]
        self.assertIn('Pedido de saída tardia no mesmo exemplo fictício', example)
        self.assertIn('às 13h em vez de 11h', example)
        self.assertIn('próxima chegada está combinada para as 15h', example)
        self.assertIn('faltam 60 minutos', example)
        self.assertEqual((15 - 13) * 60 - 3 * 60, -60)
        self.assertIn('Pedido de saída às 13h recebido; ainda não confirmado', example)
        self.assertIn('Mantenha os horários combinados enquanto a equipe verifica uma alternativa.', example)
        for href in ('/anfitrioes/checklists-anfitrioes.html#intervalo-entre-reservas',
                     '/anfitrioes/central-stays.html#msg-checkin',
                     '/apps/relatorio-imovel/#pending'):
            path, fragment = href.split('#')
            target = ROOT / path.lstrip('/')
            if path.endswith('/'):
                target /= 'index.html'
            self.assertEqual(Page(example).links.count(href), 1, href)
            self.assertEqual(Page(target.read_text(encoding='utf-8')).ids.count(fragment), 1, href)

    def test_home_has_single_journeys_section(self):
        text=(ROOT/'temas/aplicativos.html').read_text();page=Page(text)
        self.assertEqual(page.ids.count('jornadas-apps'),1)
        for slug in SLUGS:self.assertIn('/apps/'+slug+'/',page.links)
if __name__=='__main__':unittest.main()
