import importlib.util
import json
import unittest
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('app_network', ROOT/'scripts/build_app_network.py')
builder = importlib.util.module_from_spec(spec)
spec.loader.exec_module(builder)

class Links(HTMLParser):
    def __init__(self, text):
        super().__init__(); self.links=[]; self.ids=[]; self.feed(text)
    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        if tag == 'a': self.links.append(values.get('href',''))
        if 'id' in values: self.ids.append(values['id'])

class CompleteAppNetworkTests(unittest.TestCase):
    def setUp(self):
        self.slugs = {p.parent.name for p in (ROOT/'apps').glob('*/index.html')}
    def test_listing_example_distinguishes_visitors_parking_from_property_space(self):
        guide = (ROOT / 'apps/guia-de-uso.html').read_text(encoding='utf-8')
        anchor = 'estacionamento-de-visitantes-na-revisao'
        self.assertEqual(Links(guide).ids.count(anchor), 1)
        section = guide.split(f'<aside class="guide-example" aria-labelledby="{anchor}">', 1)[1].split('</aside>', 1)[0]
        self.assertIn(f'<h3 id="{anchor}" tabindex="-1" style="scroll-margin-top:7rem">', section)
        self.assertEqual(Links(section).links, [
            '/apps/revisor-anuncios/#input-heading',
            '/apps/relatorio-imovel/#pending',
        ])
        self.assertIn('Exercício fictício', section)
        self.assertIn('Transcreva 1 na ficha, 2 na versão do portal e 1 na versão da equipe', section)
        self.assertIn('não lê a descrição nem confirma a disponibilidade', section)
        self.assertIn('Não conte o estacionamento de visitantes como segunda vaga do imóvel', section)
        self.assertIn('fonte, a data e a pergunta', section)
        self.assertIn('Nada é transferido automaticamente', section)

    def test_separate_reservations_cite_bertioga_vehicle_authorization(self):
        guide = (ROOT / 'apps/guia-de-uso.html').read_text(encoding='utf-8')
        self.assertEqual(Links(guide).ids.count('reservas-separadas'), 1)
        section = guide.split('id="reservas-separadas"', 1)[1].split('</aside>', 1)[0]
        self.assertEqual(Links(section).links, [
            '/downloads/ficha-acomodacao.txt',
            '/apps/revisor-anuncios/#conferencia-hospedagem',
            '/apps/relatorio-imovel/#pauta-de-retorno',
            '/cases/rede-aplicativos-praia-digital.html#hospedagem-e-traslado',
            '/ia/ia-atendimento.html#triagem-traslado',
            'https://cartadeservicos.bertioga.sp.gov.br/guiafacil/pesquisa-publica/servicos/220',
        ])
        note = section.split('<strong>Atenção em Bertioga:</strong>', 1)[1].split('</p>', 1)[0]
        self.assertIn('não substitui a autorização municipal de entrada, quando exigida', note)
        self.assertIn('responsável pelo destino do grupo, domiciliado em Bertioga e habilitado a solicitar', note)
        self.assertIn('procedimento e a antecedência', note)
        self.assertNotRegex(note, r'mailto:|R\$|\d+\s*(?:dias|passageiros|lugares)')

    def test_own_workshop_navigation_case_does_not_claim_draft_persistence(self):
        study_path = 'cases/rede-aplicativos-praia-digital.html'
        portfolio = (ROOT / 'cases.html').read_text(encoding='utf-8')
        study = (ROOT / study_path).read_text(encoding='utf-8')
        anchor = 'oficina-revisao-sem-fechar'
        self.assertEqual(Links(study).ids.count(anchor), 1)
        summary = portfolio.split('id="evolucao-aplicativos"', 1)[1].split('</section>', 1)[0]
        self.assertEqual(Links(summary).links.count('/' + study_path + '#' + anchor), 1)
        case = study.split(f'<section aria-labelledby="{anchor}">', 1)[1].split('</section>', 1)[0]
        destinations = [
            ('/apps/oficina-ia-imobiliaria/', 'result-handoff'),
            ('/apps/revisor-anuncios/', 'input-heading'),
            ('/apps/relatorio-imovel/', 'evidencias-da-visita'),
            ('/apps/oficina-ia-imobiliaria/', 'listing'),
        ]
        self.assertEqual(Links(case).links, [path + '#' + fragment for path, fragment in destinations])
        for path, fragment in destinations:
            target = (ROOT / path.lstrip('/') / 'index.html').read_text(encoding='utf-8')
            self.assertEqual(Links(target).ids.count(fragment), 1)
        for evidence in ('briefing fictício', '320 e 1.280 pixels', 'nova aba', 'campo do destino estava vazio',
                         'os dados não são transferidos', 'não é salvo ao fechar ou recarregar',
                         'não um resultado comercial de cliente'):
            self.assertIn(evidence, case.lower())

    def test_case_distinguishes_sharing_questions_from_full_context(self):
        study = (ROOT / 'cases/rede-aplicativos-praia-digital.html').read_text(encoding='utf-8')
        section = study.split('<section aria-labelledby="pauta-de-visita">', 1)[1].split('</section>', 1)[0]
        self.assertEqual(Links(section).links.count('/apps/relatorio-imovel/#perguntas-para-encaminhar'), 1)
        self.assertIn('Para encaminhar só a pergunta registrada em “Pontos a confirmar”, use “Mostrar apenas os pontos a confirmar”, revise o texto e escolha “Copiar pendências”.', section)
        self.assertIn('Se o destinatário também precisar de contexto, volte à pauta completa e selecione manualmente a pergunta e só os trechos necessários.', section)
        self.assertNotIn('Para encaminhar só a pergunta, selecione o trecho no campo de texto.', section)
        report = (ROOT / 'apps/relatorio-imovel/index.html').read_text(encoding='utf-8')
        self.assertEqual(Links(report).ids.count('perguntas-para-encaminhar'), 1)
        self.assertIn('Fontes e próximos passos não entram nesta cópia.', report)

    def test_area_confirmation_example_connects_portfolio_guide_and_published_tools(self):
        study_path = 'cases/rede-aplicativos-praia-digital.html'
        anchor = 'oficina-metragem-a-confirmar'
        example_url = f'/{study_path}#{anchor}'
        study = (ROOT / study_path).read_text(encoding='utf-8')
        self.assertEqual(Links(study).ids.count(anchor), 1)
        for source, source_anchor, closing in (
            ('cases.html', 'evolucao-aplicativos', '</section>'),
            ('apps/guia-de-uso.html', 'conferir-metragem', '</aside>'),
        ):
            html = (ROOT / source).read_text(encoding='utf-8')
            section = html.split(f'id="{source_anchor}"', 1)[1].split(closing, 1)[0]
            self.assertEqual(Links(section).links.count(example_url), 1)
        example = study.split(f'<section aria-labelledby="{anchor}">', 1)[1].split('</section>', 1)[0]
        destinations = [
            ('/apps/oficina-ia-imobiliaria/', 'listing'),
            ('/apps/relatorio-imovel/', 'pauta-de-retorno'),
            ('/apps/guia-de-uso.html', 'conferir-metragem'),
        ]
        self.assertEqual(Links(example).links, [f'{path}#{anchor}' for path, anchor in destinations])
        for path, dest_id in destinations:
            target = ROOT / path.lstrip('/')
            if target.is_dir():
                target /= 'index.html'
            self.assertEqual(Links(target.read_text(encoding='utf-8')).ids.count(dest_id), 1)
        for wording in ('exemplo fictício', '82 m², tipo não informado', 'não verifica documentos', 'manualmente'):
            self.assertIn(wording, example)
        for anchor in ('conferencia-do-catalogo', 'cidade-sem-pontuacao'):
            section = study.split(f'<section aria-labelledby="{anchor}">', 1)[1].split('</section>', 1)[0]
            self.assertTrue(Links(section).links)
            self.assertTrue(all(url.startswith('/') for url in Links(section).links))

    def test_calendar_discrepancy_case_connects_guide_to_manual_report(self):
        portfolio = (ROOT / 'cases.html').read_text(encoding='utf-8')
        case_id = 'caso-divergencia-ical'
        self.assertEqual(Links(portfolio).ids.count(case_id), 1)
        example = portfolio.split(f'id="{case_id}"', 1)[1].split('</section>', 1)[0]
        guide_path = '/blog/sincronizar-calendario-airbnb-booking-ical.html'
        report_path = '/apps/relatorio-imovel/#evidencias-da-visita'
        self.assertEqual(Links(example).links, [guide_path, report_path])
        guide = (ROOT / guide_path.lstrip('/')).read_text(encoding='utf-8')
        ficha_heading = 'Uma ficha simples para entregar à equipe</h2>'
        self.assertIn(ficha_heading, guide)
        ficha = guide.split(ficha_heading, 1)[1].split('<h2', 1)[0]
        self.assertIn(report_path, Links(ficha).links)
        report = (ROOT / 'apps/relatorio-imovel/index.html').read_text(encoding='utf-8')
        self.assertEqual(Links(report).ids.count('evidencias-da-visita'), 1)
        for phrase in ('Caso técnico da própria Praia Digital', 'A passagem é manual.',
                       'Não inclua links privados de calendário ou dados de hóspedes.',
                       'A ferramenta não consulta nem altera calendários.'):
            self.assertIn(phrase, example)
        self.assertNotRegex(example, r'R\$|[0-9]+%|github\.com')

    def test_catalog_history_case_uses_public_search_and_documents_limits(self):
        portfolio = (ROOT / 'cases.html').read_text(encoding='utf-8')
        case_id = 'caso-retomar-busca-catalogo'
        self.assertEqual(Links(portfolio).ids.count(case_id), 1)
        case = portfolio.split(f'id="{case_id}"', 1)[1].split('</section>', 1)[0]
        self.assertEqual(Links(case).ids.count(case_id + '-titulo'), 1)
        self.assertEqual(Links(case).links, [
            '/apps/?objetivo=planejar&busca=entrada#buscar-apps',
            '/apps/#buscar-apps',
        ])
        catalog = (ROOT / 'apps/index.html').read_text(encoding='utf-8')
        for anchor in ('buscar-apps', 'grupo-planejar', 'grupo-marketplaces', 'app-share-query'):
            self.assertEqual(Links(catalog).ids.count(anchor), 1)
        for phrase in ('Voltar no navegador', 'Organizar vendas em marketplaces', 'Tab', 'Enter',
                       'Use Avançar', 'sem filtros', 'recupera o termo na mesma aba', 'Incluir o termo da busca no link',
                       'Não mede resultados de clientes nem comprova ganhos financeiros.'):
            self.assertIn(phrase, case)

    def test_seasonal_portfolio_case_uses_preserved_public_routes_and_disclosure(self):
        portfolio = (ROOT / 'cases.html').read_text(encoding='utf-8')
        anchor = 'caso-vitrine-sazonal'
        self.assertEqual(Links(portfolio).ids.count(anchor), 1)
        case = portfolio.split(f'id="{anchor}"', 1)[1].split('</section>', 1)[0]
        destinations = [('/', 'especial-black-friday', 'index.html'),
                        ('/compras/verao.html', 'praia', 'compras/verao.html'),
                        ('/compras/black-friday.html', 'praia', 'compras/black-friday.html')]
        self.assertEqual(Links(case).links, [f'{path}#{part}' for path, part, _ in destinations])
        for _, part, file in destinations:
            target = (ROOT / file).read_text(encoding='utf-8')
            self.assertEqual(Links(target).ids.count(part), 1)
        home = (ROOT / 'index.html').read_text(encoding='utf-8')
        spotlight = home.split('id="especial-black-friday"', 1)[1].split('</section>', 1)[0]
        self.assertIn('href="/compras/verao.html" aria-describedby="aviso-afiliados-verao"', spotlight)
        self.assertIn('comissão por compras qualificadas', spotlight)
        guide = Links((ROOT / 'compras/verao.html').read_text(encoding='utf-8'))
        archive = Links((ROOT / 'compras/black-friday.html').read_text(encoding='utf-8'))
        self.assertIn('/compras/black-friday.html', guide.links)
        self.assertIn('/compras/verao.html', archive.links)
        self.assertIn('Caso técnico da própria Praia Digital', case)
        self.assertIn('não descontos, vendas ou resultados comerciais', case)
        self.assertNotRegex(case, r'R\$|[0-9]+%|github\.com')

    def test_legacy_automation_case_is_a_hypothetical_evaluation(self):
        path = 'cases/case-automacao-imobiliarias-litoral-sp-2026.html'
        doc = (ROOT/path).read_text(encoding='utf-8')
        public_url = 'https://praia.digital/' + path
        self.assertIn(f'<link rel="canonical" href="{public_url}">', doc)
        self.assertIn('<meta name="robots" content="index, follow">', doc)
        title = 'Exemplo ilustrativo: automação para imobiliárias | Praia Digital'
        self.assertIn(f'<title>{title}</title>', doc)
        self.assertIn(f'<meta property="og:title" content="{title}">', doc)
        self.assertIn(f'<meta name="twitter:title" content="{title}">', doc)
        blocks = doc.split('<script type="application/ld+json">')[1:]
        schemas = [json.loads(block.split('</script>', 1)[0]) for block in blocks]
        self.assertEqual([s['@type'] for s in schemas], ['Article', 'Organization'])
        article = schemas[0]
        self.assertEqual(article['headline'], title)
        self.assertEqual(article['url'], public_url)
        for tag in ('name="description"', 'property="og:description"', 'name="twitter:description"'):
            self.assertIn(f'<meta {tag} content="{article["description"]}">', doc)
        self.assertIn('Não apresenta resultados de clientes', article['description'])
        self.assertIn('Cenário hipotético.', doc)
        self.assertIn('O que medir no teste', doc)
        self.assertEqual(Links(doc).ids.count('main'), 1)
        self.assertIn('https://praia.digital/automacao-imobiliarias.html', Links(doc).links)
        for misleading in ('Resultados mensuráveis', '-38%', '+27%', '+42%', 'Depoimento simulado',
                           'Redução do tempo de resposta', 'WhatsApp', 'github.com', 'search.google.com'):
            self.assertNotIn(misleading, doc)

    def test_rental_route_explains_platform_fee_and_avoids_duplicate_costs(self):
        roi = (ROOT/'apps/simulador-roi-temporada/index.html').read_text(encoding='utf-8')
        guide = (ROOT/'apps/guia-de-uso.html').read_text(encoding='utf-8')
        fee_field = roi.split('<label for="plataforma">', 1)[1].split('</div>', 1)[0]
        self.assertIn('id="plataforma" value="15.5" min="0" max="100" step="any"', fee_field)
        self.assertIn('aria-describedby="plataforma-help plataforma-error"', fee_field)
        help_text = fee_field.split('id="plataforma-help">', 1)[1].split('</p>', 1)[0]
        self.assertEqual(Links(help_text).links, ['https://www.airbnb.com.br/help/article/1857'])
        self.assertIn('Ganhos → Programados ou Pagos', help_text)
        self.assertIn('selecione uma transação', help_text)
        self.assertIn('taxa de serviço descontada do anfitrião', help_text)
        self.assertIn('O valor inicial é só um exemplo', help_text)
        self.assertIn('receita bruta de diárias de todos os canais no mesmo período', help_text)
        self.assertIn('incluindo as reservas diretas', help_text)
        self.assertIn('Não repita a taxa nos custos operacionais', help_text)
        self.assertEqual(Links(roi).ids.count('taxa-reservas-mistas'), 1)
        mixed = roi.split('id="taxa-reservas-mistas"', 1)[1].split('<h3>Como a conta funciona</h3>', 1)[0]
        self.assertIn('Números fictícios, não tarifas dos canais', mixed)
        self.assertIn('9% no simulador (3/5 × 15%)', mixed)
        self.assertIn('deixe de fora também a parte da taxa sobre a limpeza', mixed)
        self.assertIn('Sem receita, não há taxa efetiva para calcular', mixed)

        rental = guide.split('id="locar"', 1)[1].split('</section>', 1)[0]
        compared = rental.split('<h3>Coloque as modalidades lado a lado</h3>', 1)[1].split('</li>', 1)[0]
        self.assertEqual(Links(compared).links, ['/apps/temporada-ou-anual/'])
        self.assertIn('a comissão do canal ou a gestão já incluída no percentual', compared)
        self.assertIn('apenas custos separados, como limpeza e manutenção', compared)

    def test_pilot_and_pricing_guide_have_contextual_round_trip(self):
        guide = (ROOT/'apps/guia-de-uso.html').read_text(encoding='utf-8')
        pilot = (ROOT/'ia/marketplaces/piloto/index.html').read_text(encoding='utf-8')
        route = guide.split('id="vender"', 1)[1].split('</section>', 1)[0]
        self.assertIn('/ia/marketplaces/piloto/', Links(route).links)
        self.assertIn('Simulação com produtos fictícios', route)
        self.assertIn('sem conexão com lojas ou estoque real', route)
        self.assertIn('/apps/guia-de-uso.html#vender', Links(pilot).links)
        self.assertIn('não são transferidos', pilot)
        self.assertEqual(guide.count('type="checkbox"'), 12)
        self.assertEqual(len(self.slugs), 16)

    def test_portfolio_case_keeps_lab_and_pricing_journey_discoverable(self):
        home = (ROOT/'temas/aplicativos.html').read_text(encoding='utf-8')
        portfolio = (ROOT/'cases.html').read_text(encoding='utf-8')
        guide = (ROOT/'apps/guia-de-uso.html').read_text(encoding='utf-8')
        pilot = (ROOT/'ia/marketplaces/piloto/index.html').read_text(encoding='utf-8')
        case_id = 'caso-estoque-vivo'
        self.assertEqual(Links(portfolio).ids.count(case_id), 1)
        self.assertLess(portfolio.index('id="evolucao-aplicativos"'), portfolio.index(f'id="{case_id}"'))
        self.assertLess(portfolio.index(f'id="{case_id}"'), portfolio.index('id="guia-checklist-acessivel"'))
        case = portfolio.split(f'id="{case_id}"', 1)[1].split('</section>', 1)[0]
        self.assertIn('aria-labelledby="caso-estoque-vivo-titulo"', case)
        for claim in ('dados fictícios em memória', 'não transferem dados', 'não comprova integração nem resultado comercial'):
            self.assertIn(claim, case)
        self.assertEqual(Links(case).links, [
            '/apps/guia-de-uso.html#vender', '/ia/marketplaces/piloto/#laboratorio',
        ])
        self.assertEqual(Links(guide).ids.count('vender'), 1)
        self.assertEqual(Links(pilot).ids.count('laboratorio'), 1)
        home_discovery = home.split('aria-labelledby="guia-apps-home"', 1)[1].split('</aside>', 1)[0]
        self.assertEqual(Links(home_discovery).links.count('/ia/marketplaces/piloto/'), 1)
        self.assertEqual(Links(home_discovery).links.count('/cases.html#' + case_id), 1)

    def test_public_portfolio_does_not_link_to_internal_controls(self):
        portfolio = (ROOT / 'cases.html').read_text(encoding='utf-8')
        for href in Links(portfolio).links:
            link = urlsplit(href)
            host = link.hostname or ''
            segments = link.path.lower().strip('/').split('/')
            with self.subTest(href=href):
                self.assertFalse(host == 'github.com' and len(segments) >= 3
                                 and segments[2] in {'pull', 'pulls', 'actions'})
                self.assertFalse((host == 'google.com' or host.endswith('.google.com'))
                                 and (host == 'searchconsole.google.com'
                                      or link.path.lower().startswith(('/search-console', '/webmasters/tools'))))

    def test_public_access_editorial_case_distinguishes_source_from_inspection(self):
        case_id = 'praia-acessivel-fonte-e-pendencias'
        case_path = 'cases/rede-aplicativos-praia-digital.html'
        study = (ROOT / case_path).read_text(encoding='utf-8')
        self.assertEqual(Links(study).ids.count(case_id), 1)
        self.assertEqual(Links(study).links.count('#' + case_id), 1)
        passage = study.split(f'<section aria-labelledby="{case_id}">', 1)[1].split('</section>', 1)[0]
        self.assertEqual(Links(passage).links, [
            'https://www.caraguatatuba.sp.gov.br/pmc/2025/06/praia-acessivel/',
            '/cidades/caraguatatuba.html#praia-acessivel',
            '/apps/relatorio-imovel/#evidencias-da-visita',
            '/apps/guia-de-uso.html#vistoria-para-relatorio',
        ])
        for mark in ('Trabalho editorial da Praia Digital', '2026-11-26',
                     'não confirma as condições do mar no dia', 'Não vistoriamos o local',
                     'Fontes e datas de confirmação', 'Pontos a confirmar'):
            self.assertIn(mark, passage)
        for route, anchor in (('cidades/caraguatatuba.html', 'praia-acessivel'),
                              ('apps/relatorio-imovel/index.html', 'evidencias-da-visita')):
            self.assertEqual(Links((ROOT / route).read_text(encoding='utf-8')).ids.count(anchor), 1)
        guide = (ROOT / 'apps/guia-de-uso.html').read_text(encoding='utf-8')
        instructions = guide.split('id="vistoria-para-relatorio"', 1)[1].split('</aside>', 1)[0]
        self.assertEqual(Links(instructions).links.count('/' + case_path + '#' + case_id), 1)

    def test_each_app_reaches_every_other_app_without_javascript(self):
        for slug in self.slugs:
            page = Links((ROOT/'apps'/slug/'index.html').read_text(encoding='utf-8'))
            for other in self.slugs - {slug}:
                self.assertIn('/apps/'+other+'/', page.links, slug+' -> '+other)
            self.assertIn('/apps/guia-de-uso.html', page.links)
            self.assertEqual(page.links.count('#pd-network-title'), 1, slug)
            self.assertEqual(page.ids.count('pd-network-title'),1,slug)
            self.assertEqual(len(page.ids),len(set(page.ids)),slug)


    def test_generated_footers_open_current_task_routes_directly(self):
        destination = '/temas/aplicativos.html#jornadas-apps'
        theme = Links((ROOT / 'temas/aplicativos.html').read_text(encoding='utf-8'))
        self.assertEqual(theme.ids.count('jornadas-apps'), 1)
        self.assertIn('/apps/', theme.links)
        self.assertIn('/#temas', theme.links)
        for slug in [None, *sorted(self.slugs)]:
            with self.subTest(app=slug):
                source = (ROOT / 'apps' / (slug or '') / 'index.html').read_text(encoding='utf-8')
                footer_block = source.split('<section class="pd-network"', 1)[1].split('</section>', 1)[0]
                footer = Links(footer_block)
                self.assertEqual(footer.links.count(destination), 1)
                self.assertNotIn('/#rede-apps', footer.links)
                self.assertIn('>Roteiros por tarefa</a>', footer_block)

    def test_existing_app_breadcrumbs_open_task_routes_directly(self):
        expected = {
            'calculadora-consorcio',
            'custo-de-compra',
            'planejador-entrada',
            'renda-para-financiar',
            'comparador-cidades',
            'valor-imovel',
            'calculadora-valorizacao',
            'temporada-ou-anual',
            'checklist-vistoria',
            'calculadora-precificacao-shopee',
        }
        destination = '/temas/aplicativos.html#jornadas-apps'
        found = set()
        for slug in sorted(self.slugs):
            with self.subTest(app=slug):
                source = (ROOT / 'apps' / slug / 'index.html').read_text(encoding='utf-8')
                self.assertNotIn('/#jornadas-apps', Links(source).links)
                if slug in expected:
                    nav = source.split('<nav class="pd-network-nav"', 1)[1].split('</nav>', 1)[0]
                    self.assertEqual(Links(nav).links, ['/', '/apps/', destination])
                    self.assertIn('>Roteiros de análise</a>', nav)
                    found.add(slug)
        self.assertEqual(found, expected)

    def test_apps_return_to_their_catalog_group(self):
        catalog = Links((ROOT / 'apps/index.html').read_text(encoding='utf-8'))
        groups = json.loads((ROOT / 'data/app-network.json').read_text(encoding='utf-8'))
        for group in groups:
            group_id = group['id']
            anchor = 'grupo-' + group_id
            self.assertEqual(catalog.ids.count(anchor), 1)
            for app in group['apps']:
                with self.subTest(app=app['slug']):
                    page = ROOT / 'apps' / app['slug'] / 'index.html'
                    source = page.read_text(encoding='utf-8')
                    href = f'/apps/?objetivo={group_id}#{anchor}'
                    links = Links(source).links
                    if app['slug'] == 'revisor-anuncios':
                        conference_markup = '<section id="conferencia-hospedagem"'
                        network_markup = '<section class="pd-network" aria-labelledby="pd-network-title">'
                        self.assertEqual(source.count(conference_markup), 1)
                        self.assertEqual(source.count(network_markup), 1)
                        conference = source.split(conference_markup, 1)[1].split('</section>', 1)[0]
                        network = source.split(network_markup, 1)[1].split('</section>', 1)[0]
                        self.assertEqual(Links(conference).links.count(href), 1)
                        self.assertEqual(Links(network).links.count(href), 1)
                        self.assertEqual(links.count(href), 2)
                    else:
                        self.assertEqual(links.count(href), 1)

    def test_each_app_opens_the_checklist_for_its_task(self):
        expected = {
            'comprar': {'alugar-ou-comprar', 'calculadora-financiamento', 'calculadora-consorcio',
                        'custo-de-compra', 'planejador-entrada', 'renda-para-financiar',
                        'comparador-cidades', 'valor-imovel', 'calculadora-valorizacao'},
            'locar': {'simulador-roi-temporada', 'temporada-ou-anual'},
            'anunciar': {'checklist-vistoria', 'oficina-ia-imobiliaria', 'revisor-anuncios', 'relatorio-imovel'},
            'vender': {'calculadora-precificacao-shopee'},
        }
        guide = Links((ROOT/'apps/guia-de-uso.html').read_text(encoding='utf-8'))
        self.assertEqual(set.union(*expected.values()), self.slugs)
        for anchor, slugs in expected.items():
            self.assertEqual(guide.ids.count(anchor), 1)
            for slug in slugs:
                text = (ROOT/'apps'/slug/'index.html').read_text(encoding='utf-8')
                workflow = text.split('class="pd-workflow"', 1)[1].split('</div><details>', 1)[0]
                self.assertEqual(Links(workflow).links.count('/apps/guia-de-uso.html#'+anchor), 1, slug)
                self.assertIn('Abrir roteiro:', workflow)

    def test_home_and_catalog_promote_every_app_and_shortcuts_resolve(self):
        for path in ['temas/aplicativos.html','apps/index.html']:
            page=Links((ROOT/path).read_text(encoding='utf-8'))
            for slug in self.slugs:self.assertIn('/apps/'+slug+'/',page.links,path)
            for href in page.links:
                if href.startswith('#'):self.assertIn(href[1:],page.ids,path+' '+href)
            self.assertEqual(len(page.ids),len(set(page.ids)),path)
    def test_guide_links_and_anchors_resolve(self):
        page = Links((ROOT/'apps/guia-de-uso.html').read_text(encoding='utf-8'))
        self.assertEqual(len(page.ids), len(set(page.ids)))
        for slug in self.slugs:
            self.assertIn('/apps/'+slug+'/', page.links)
        for href in page.links:
            if href.startswith('#'):
                self.assertIn(href[1:], page.ids)
            elif href.startswith('/'):
                target = urlsplit(href)
                dest = ROOT / target.path.lstrip('/')
                if dest.is_dir():
                    dest = dest / 'index.html'
                self.assertTrue(dest.is_file(), href)
                if target.fragment and dest.suffix == '.html':
                    self.assertIn(target.fragment, Links(dest.read_text(encoding='utf-8')).ids, href)
        for source in ['temas/aplicativos.html', 'apps/index.html']:
            self.assertIn('/apps/guia-de-uso.html', Links((ROOT/source).read_text(encoding='utf-8')).links)

    def test_legacy_explore_cards_link_to_contextual_praia_digital_resources(self):
        destinations = {
            'comparador-cidades': ('/guias/ficha-comparacao-bairros-litoral.html#ficha',),
            'valor-imovel': ('/apps/guia-de-uso.html#comprar',),
            'calculadora-consorcio': (
                '/apps/guia-de-uso.html#comprar',
                '/guias/usar-apps-com-evidencias.html#registro',
            ),
            'checklist-vistoria': ('/apps/guia-de-uso.html#revisao-anuncios',),
        }
        for slug, hrefs in destinations.items():
            with self.subTest(app=slug):
                html = (ROOT/'apps'/slug/'index.html').read_text(encoding='utf-8')
                heading = '🔗 Explore mais</h2>'
                self.assertEqual(html.count(heading), 1)
                card = html.split(heading, 1)[1].split('</div>', 1)[0]
                explore = Links(card)
                page = Links(html)
                self.assertFalse(any('github.io/asf-app' in href for href in page.links))
                for href in hrefs:
                    self.assertIn(href, explore.links)
                    self.assertEqual(explore.links.count(href), 1, href)
                    path, anchor = href.split('#')
                    target = Links((ROOT/path.lstrip('/')).read_text(encoding='utf-8'))
                    self.assertEqual(target.ids.count(anchor), 1, href)

    def test_daily_rate_resource_connects_catalog_and_seasonal_tools(self):
        resource = '/ferramentas/calculadora-diaria-ideal-airbnb-2026.html'
        catalog = (ROOT/'apps/index.html').read_text(encoding='utf-8')
        primary, extras = catalog.split('aria-label="Outros recursos"', 1)
        self.assertNotIn(resource + '#form-calculo', Links(primary).links)
        self.assertIn(resource + '#form-calculo', Links(extras.split('</nav>', 1)[0]).links)
        self.assertEqual(len(self.slugs), 16)
        daily = (ROOT/resource.lstrip('/')).read_text(encoding='utf-8')
        self.assertEqual(Links(daily).ids.count('form-calculo'), 1)
        next_steps = daily.split('aria-labelledby="proximos-passos-temporada"', 1)[1].split('</nav>', 1)[0]
        self.assertEqual(Links(next_steps).links, [
            '/apps/simulador-roi-temporada/', '/apps/temporada-ou-anual/', '/apps/',
        ])
        self.assertIn('Os dados não passam automaticamente', next_steps)
        self.assertIn('scroll-margin-top:100px', daily.split('#form-calculo,', 1)[1].split('}', 1)[0])

    def test_marketplace_calculator_promotes_pricing_guide_not_hosting_services(self):
        calculator = (ROOT/'apps/calculadora-precificacao-shopee/index.html').read_text(encoding='utf-8')
        page = Links(calculator)
        self.assertNotIn('/gestao-marketplaces.html', page.links)
        self.assertEqual(page.ids.count('roteiro-precificacao-titulo'), 1)
        cta = calculator.split('aria-labelledby="roteiro-precificacao-titulo"', 1)[1].split('</section>', 1)[0]
        self.assertEqual(Links(cta).links, ['/ia/marketplaces/piloto/#ultima-unidade', '/apps/guia-de-uso.html#vender'])
        self.assertIn('Abrir roteiro de precificação', cta)
        self.assertIn('conferir os custos e as regras da sua conta', cta)
        self.assertNotIn('Gestão completa', cta)
        guide = (ROOT/'apps/guia-de-uso.html').read_text(encoding='utf-8')
        self.assertEqual(Links(guide).ids.count('vender'), 1)
        route = guide.split('id="vender"', 1)[1].split('</section>', 1)[0]
        self.assertIn('/apps/calculadora-precificacao-shopee/', Links(route).links)

    def test_registry_and_generated_navigation_are_current(self):
        self.assertEqual(builder.build(check=True),[])

if __name__ == '__main__': unittest.main()
