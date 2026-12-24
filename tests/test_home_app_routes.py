"""Regression: the homepage connects to the existing public guide and apps."""
from html.parser import HTMLParser
from pathlib import Path
import re
import unittest

ROOT = Path(__file__).resolve().parents[1]


class Tags(HTMLParser):
    def __init__(self, source):
        super().__init__()
        self.elements = []
        self.feed(source)

    def handle_starttag(self, tag, attrs):
        self.elements.append((tag, dict(attrs)))


class HomeAppRoutes(unittest.TestCase):
    def test_four_home_choices_land_in_guide_sections_with_working_app_links(self):
        home = (ROOT / "index.html").read_text(encoding="utf-8")
        self.assertEqual(home.count('id="roteiros-apps-home"'), 1)
        nav = home.split('id="roteiros-apps-home"', 1)[1].split("</nav>", 1)[0]
        self.assertIn('aria-label="Roteiros dos aplicativos por objetivo"', nav)
        choices = {
            "comprar": ["/apps/planejador-entrada/", "/apps/custo-de-compra/"],
            "locar": ["/apps/simulador-roi-temporada/", "/apps/temporada-ou-anual/"],
            "anunciar": ["/apps/oficina-ia-imobiliaria/", "/apps/revisor-anuncios/"],
            "vender": ["/apps/calculadora-precificacao-shopee/"],
        }
        self.assertEqual(re.findall(r'href="([^"]+)"', nav),
                         [f"/apps/guia-de-uso.html#{slug}" for slug in choices])
        guide = (ROOT / "apps/guia-de-uso.html").read_text(encoding="utf-8")
        for slug, apps in choices.items():
            self.assertEqual(guide.count(f'id="{slug}"'), 1, slug)
            section = guide.split(f'id="{slug}"', 1)[1].split("</section>", 1)[0]
            actual = {a.get("href") for tag, a in Tags(section).elements if tag == "a"}
            for app in apps:
                self.assertIn(app, actual)
                self.assertTrue((ROOT / app.lstrip("/") / "index.html").is_file())

    def test_home_groups_existing_app_examples_before_the_closed_detail(self):
        home = (ROOT / 'index.html').read_text(encoding='utf-8')
        highlight = home.split('<h3>Da simulação à próxima decisão</h3>', 1)[1].split('</article>', 1)[0]
        block = highlight.split('<ul class="home-app-examples" role="list" aria-label="Exemplos por assunto">', 1)
        self.assertEqual(len(block), 2)
        self.assertIn('>Abrir guia de uso dos apps</a>', block[0])
        examples, rest = block[1].split('</ul>', 1)
        headings = re.findall(r'<li><h4>([^<]+)</h4><p>', examples)
        self.assertEqual(headings, ["Visita e vistoria","Preparação do anúncio","Capacidade na hospedagem","Renda para financiar","Móveis nas fotos"])
        self.assertEqual([len(re.findall(r'href="([^"]+)"', item)) for item in examples.split('</li>')[:-1]], [9, 11, 4, 2, 3])
        self.assertNotIn('href="/cases.html#rede-asf-links"', home)
        lodging = examples.split('<h4>Capacidade na hospedagem</h4>', 1)[1].split('</li>', 1)[0]
        family_href = '/apps/guia-de-uso.html#capacidade-da-familia-a-confirmar'
        report_path = '/apps/relatorio-imovel/'
        agenda_anchor = 'pauta-de-retorno'
        agenda_href = f'{report_path}#{agenda_anchor}'
        self.assertEqual(re.findall(r'href="([^"]+)"', lodging),
                         ['/apps/revisor-anuncios/#conferencia-hospedagem', agenda_href,
                          '/ia/ia-atendimento.html#triagem-camas-e-berco', family_href])
        self.assertEqual(home.count(f'href="{family_href}"'), 1)
        self.assertEqual(home.count(f'href="{agenda_href}"'), 2)
        inspection = examples.split('<h4>Visita e vistoria</h4>', 1)[1].split('</li>', 1)[0]
        inspection_after = inspection.split('<p class="home-inspection-after">', 1)[1].split('</p>', 1)[0]
        inspection_after_links = re.findall(r'href="([^"]+)"', inspection_after)
        self.assertEqual(inspection.count(f'href="{agenda_href}"'), 1)
        self.assertEqual(inspection_after_links[-2:], ['/apps/guia-de-uso.html#retorno-parcial-da-vistoria', agenda_href])
        self.assertIn(f'<a href="{agenda_href}">abra a pauta de retorno no Relatório</a>', inspection_after)
        self.assertIn(f'leve manualmente só as perguntas pendentes à <a href="{agenda_href}">Pauta de retorno do Relatório</a>.', lodging)
        report = (ROOT / report_path.lstrip('/') / 'index.html').read_text(encoding='utf-8')
        self.assertEqual([tag for tag, attrs in Tags(report).elements if attrs.get('id') == agenda_anchor], ['details'])
        photos = examples.split('<h4>Móveis nas fotos</h4>', 1)[1].split('</li>', 1)[0]
        photo_href = '/servico-fotografia-edicao.html'
        self.assertEqual(re.findall(r'href="([^"]+)"', photos),
                         ['/apps/guia-de-uso.html#moveis-da-foto', photo_href, f'{report_path}#evidencias-da-visita'])
        self.assertEqual(home.count(f'href="{photo_href}"'), 1)
        self.assertNotRegex(examples, r'<small>|<details|\shidden\b')
        self.assertTrue(rest.lstrip().startswith('<details class="home-app-more">'))
        briefing_path = '/blog/briefing-imobiliario-para-ia.html'
        self.assertEqual(home.count(f'href="{briefing_path}"'), 1)
        preparation = examples.split('<h4>Preparação do anúncio</h4>', 1)[1].split('</li>', 1)[0]
        self.assertIn(f'Antes de publicar, <a href="{briefing_path}">consulte o checklist do Guia de briefing</a>', preparation)
        approval = '/apps/guia-de-uso.html#aprovar-por-canal'
        self.assertEqual(home.count(f'href="{approval}"'), 1)
        self.assertIn(f'Site liberado, canal de reservas pendente? <a href="{approval}">Veja como registrar a aprovação por canal</a>', preparation)
        income = examples.split('<h4>Renda para financiar</h4>', 1)[1].split('</li>', 1)[0]
        exercise_path = '/apps/planejador-entrada/'
        exercise_href = exercise_path + '#comparar-aportes'
        self.assertEqual(re.findall(r'href="([^"]+)"', income),
                         ['/apps/renda-para-financiar/#tool-main', exercise_href])
        self.assertEqual(home.count(f'href="{exercise_href}"'), 1)
        self.assertIn('em outra aba, sem transferir valores', income)
        planner = (ROOT / exercise_path.lstrip('/') / 'index.html').read_text(encoding='utf-8')
        self.assertIn('<h2 id="comparar-aportes" tabindex="-1">Compare dois aportes mensais</h2>', planner)


    def test_home_promotes_the_published_area_confirmation_example_once(self):
        case_path = '/cases/rede-aplicativos-praia-digital.html'
        dest = 'oficina-metragem-a-confirmar'
        home = (ROOT / 'index.html').read_text(encoding='utf-8')
        self.assertEqual(home.count(f'href="{case_path}#{dest}"'), 1)
        highlight = home.split('id="roteiros-apps-home"', 1)[1].split('</article>', 1)[0]
        self.assertIn('Metragem sem tipo informado?', highlight)
        self.assertIn(f'href="{case_path}#{dest}"', highlight.split('<details', 1)[0])
        self.assertIn(f'href="{case_path}#aplicacao"', highlight)
        case = (ROOT / case_path.lstrip('/')).read_text(encoding='utf-8')
        self.assertEqual(case.count(f'id="{dest}"'), 1)
        section = case.split(f'<section aria-labelledby="{dest}">', 1)[1].split('</section>', 1)[0]
        self.assertIn('href="/apps/oficina-ia-imobiliaria/#listing"', section)

    def test_home_links_once_from_listing_copy_to_published_fictitious_exercise(self):
        home = (ROOT / 'index.html').read_text(encoding='utf-8')
        article_path = '/blog/uma-ficha-tres-anuncios-imobiliarios.html'
        dest = 'exercicio-uma-base-ficticia-e-tres-condicoes-diferentes'
        href = f'{article_path}#{dest}'
        self.assertEqual(home.count(f'href="{href}"'), 1)
        listing_copy = home.split('>Prepare e revise um anúncio de imóvel</a>', 1)[1].split('</small>', 1)[0]
        self.assertIn(f'<a href="{href}">Veja um exemplo fictício com uma única ficha</a>', listing_copy)
        article = (ROOT / article_path.lstrip('/')).read_text(encoding='utf-8')
        self.assertEqual([tag for tag, attrs in Tags(article).elements if attrs.get('id') == dest], ['h2'])
        self.assertIn('criados exclusivamente para demonstrar o processo', article.split(f'id="{dest}"', 1)[1].split('</section>', 1)[0])
        district_id = 'bairro-divergente-locacao-anual'
        district_href = f'{article_path}#{district_id}'
        self.assertEqual(home.count(f'href="{district_href}"'), 1)
        self.assertIn(f'<a href="{district_href}">Confira o bairro antes de publicar</a> se título e ficha divergirem.', listing_copy)
        status_href = '/apps/guia-de-uso.html#venda-e-locacao-status-separados'
        self.assertEqual(home.count(f'href="{status_href}"'), 1)
        self.assertIn(f'Locação mensal pausada? <a href="{status_href}">Veja como registrar a venda separadamente</a>.', listing_copy)
        self.assertEqual([(tag, a.get('tabindex')) for tag, a in Tags(article).elements
                          if a.get('id') == district_id], [('h3', '-1')])
        district = article.split(f'id="{district_id}"', 1)[1].split('</section>', 1)[0]
        self.assertIn('href="/apps/relatorio-imovel/#evidencias-da-visita"', district)

    def test_host_highlight_links_once_to_fictitious_late_checkout_case(self):
        home = (ROOT / 'index.html').read_text(encoding='utf-8')
        article_path = '/cases/rede-aplicativos-praia-digital.html'
        target = 'troca-e-mensagem-de-chegada'
        href = f'{article_path}#{target}'
        self.assertEqual(home.count(f'href="{href}"'), 1)
        card = home.split('<h3>Prepare a chegada dos hóspedes</h3>', 1)[1].split('</article>', 1)[0]
        self.assertIn(f'Pediram para sair mais tarde? <a href="{href}">Veja como avaliar o pedido sem confirmar um novo horário</a>', card)
        self.assertIn('href="/anfitrioes/checklists-anfitrioes.html#intervalo-entre-reservas"', card)
        article = (ROOT / article_path.lstrip('/')).read_text(encoding='utf-8')
        self.assertEqual([tag for tag, attrs in Tags(article).elements if attrs.get('id') == target], ['h3'])
        example = article.split(f'id="{target}"', 1)[1].split('</section>', 1)[0]
        self.assertIn('Pedido de saída tardia no mesmo exemplo fictício', example)
        self.assertIn('Pedido de saída às 13h recebido; ainda não confirmado', example)

    def test_host_highlight_links_to_the_fictitious_housekeeping_case_once(self):
        home = (ROOT / 'index.html').read_text(encoding='utf-8')
        article_path = '/cases/rede-aplicativos-praia-digital.html'
        target = 'pedido-de-arrumacao-pendente'
        href = f'{article_path}#{target}'
        self.assertEqual(home.count(f'href="{href}"'), 1)
        card = home.split('<h3>Prepare a chegada dos hóspedes</h3>', 1)[1].split('</article>', 1)[0]
        self.assertIn(f'Já durante a estadia? <a href="{href}">Veja o que fica pendente no pedido de arrumação</a>', card)
        self.assertLess(card.index('#exercicio-troca-de-enxoval'), card.index(href))
        article = (ROOT / article_path.lstrip('/')).read_text(encoding='utf-8')
        self.assertEqual([(tag, attrs.get('tabindex')) for tag, attrs in Tags(article).elements
                          if attrs.get('id') == target], [('h2', '-1')])

    def test_host_highlight_links_to_calendar_discrepancy_case_once(self):
        case_path = '/cases.html'
        anchor = 'caso-divergencia-ical'
        home = (ROOT / 'index.html').read_text(encoding='utf-8')
        slug = f'{case_path}#{anchor}'
        self.assertEqual(home.count(f'href="{slug}"'), 1)
        card = home.split('<h3>Prepare a chegada dos hóspedes</h3>', 1)[1].split('</article>', 1)[0]
        self.assertIn('Calendários divergentes?', card)
        self.assertIn(f'href="{slug}"', card)
        self.assertIn('href="/apps/guia-de-uso.html#ficha-de-chegada"', card)
        portfolio = (ROOT / case_path.lstrip('/')).read_text(encoding='utf-8')
        self.assertEqual(portfolio.count(f'id="{anchor}"'), 1)
        self.assertIn('Da divergência do calendário à próxima conferência', portfolio)
        exercise = '/cases/rede-aplicativos-praia-digital.html#disponibilidade-em-dois-canais'
        self.assertEqual(home.count(f'href="{exercise}"'), 1)
        self.assertIn(f'<a href="{exercise}">Veja um exercício fictício de conferência da disponibilidade</a>', card)
        self.assertLess(card.index(slug), card.index(exercise))
        self.assertLess(card.index(exercise), card.index('/anfitrioes/central-stays.html#calculadora'))
        exercise_source = (ROOT / 'cases/rede-aplicativos-praia-digital.html').read_text(encoding='utf-8')
        self.assertEqual([tag for tag, attrs in Tags(exercise_source).elements
                          if attrs.get('id') == 'disponibilidade-em-dois-canais'], ['h2'])
        exercise_section = exercise_source.split('id="disponibilidade-em-dois-canais"', 1)[1].split('</section>', 1)[0]
        self.assertIn('Exercício fictício', exercise_section)
        self.assertIn('href="/apps/guia-de-uso.html#validade-disponibilidade"', exercise_section)

    def test_home_links_to_two_hypothetical_seasonal_months_once(self):
        home = (ROOT / 'index.html').read_text(encoding='utf-8')
        exercise = '/cases/rede-aplicativos-praia-digital.html#alta-e-baixa-temporada'
        self.assertEqual(home.count(f'href="{exercise}"'), 1)
        seasonal = home.split('aria-labelledby="home-paths-locacoes"', 1)[1].split('</ul>', 1)[0]
        self.assertIn(f'<a href="{exercise}">Experimente variar de 18 para 6 noites ocupadas</a>', seasonal)
        self.assertIn('São exemplos fictícios, não uma previsão.', seasonal)
        self.assertIn('href="/apps/temporada-ou-anual/#pd-app-title"', seasonal)
        case = (ROOT / 'cases/rede-aplicativos-praia-digital.html').read_text(encoding='utf-8')
        self.assertEqual(case.count('id="alta-e-baixa-temporada"'), 1)
        section = case.split('aria-labelledby="alta-e-baixa-temporada"', 1)[1].split('</section>', 1)[0]
        self.assertIn('18 noites ocupadas e depois com 6', section)
        self.assertIn('href="/apps/temporada-ou-anual/"', section)


    def test_home_offers_stays_diagnostic_without_repeating_retained_routes(self):
        home = (ROOT / 'index.html').read_text(encoding='utf-8')
        destination = '/anfitrioes/central-stays.html#diagnostico'
        self.assertEqual(home.count(f'href="{destination}"'), 1)
        card = home.split('<h3>Prepare a chegada dos hóspedes</h3>', 1)[1].split('</article>', 1)[0]
        self.assertIn(f'<a href="{destination}">faça o diagnóstico operacional da Central Stays</a> para definir o próximo passo.', card)
        self.assertIn('href="/anfitrioes/central-stays.html#calculadora"', card)
        exercise = '/cases/rede-aplicativos-praia-digital.html#ocupacao-e-cenario-mensal'
        self.assertEqual(home.count(f'href="{exercise}"'), 1)
        self.assertIn(f'<a href="{exercise}">Veja um exercício fictício para levar as noites ocupadas ao cenário mensal</a>', card)
        self.assertLess(card.index('#calculadora'), card.index(exercise))
        self.assertLess(card.index(exercise), card.index('#diagnostico'))
        case = (ROOT / 'cases/rede-aplicativos-praia-digital.html').read_text(encoding='utf-8')
        self.assertEqual([(tag, a.get('tabindex')) for tag, a in Tags(case).elements
                          if a.get('id') == 'ocupacao-e-cenario-mensal'], [('h3', '-1')])
        weekly = '/anfitrioes/central-priceplabs.html#checklist'
        self.assertEqual(home.count(f'href="{weekly}"'), 1)
        self.assertIn(f'<a href="{weekly}">Revise tarifas e calendário no checklist semanal</a>', card)
        self.assertLess(card.index(destination), card.index(weekly))
        central = (ROOT / 'anfitrioes/central-priceplabs.html').read_text(encoding='utf-8')
        self.assertEqual([(tag, a.get('tabindex')) for tag, a in Tags(central).elements
                          if a.get('id') == 'checklist'], [('section', '-1')])
        stays = (ROOT / 'anfitrioes/central-stays.html').read_text(encoding='utf-8')
        self.assertEqual([(tag, a.get('tabindex')) for tag, a in Tags(stays).elements
                          if a.get('id') == 'diagnostico'], [('section', '-1')])


    def test_home_links_to_checklist_problem_summary_once(self):
        home = (ROOT / 'index.html').read_text(encoding='utf-8')
        target = '/apps/checklist-vistoria/#pendencias-da-vistoria'
        matches = [(tag, attrs) for tag, attrs in Tags(home).elements if attrs.get('href') == target]
        self.assertEqual(matches, [('a', {'href': target})])
        self.assertIn(f'<a href="{target}">Revise os itens marcados como problema no Checklist</a>', home)
        self.assertIn('href="/apps/checklist-vistoria/#groups"', home)
        self.assertIn('href="/apps/relatorio-imovel/#evidencias-da-visita"', home)
        checklist = (ROOT / 'apps/checklist-vistoria/index.html').read_text(encoding='utf-8')
        self.assertEqual([(tag, attrs.get('aria-labelledby')) for tag, attrs in Tags(checklist).elements
                          if attrs.get('id') == 'pendencias-da-vistoria'], [('section', 'visit-problems-title')])


    def test_secondary_links_remain_available_without_javascript(self):
        home = (ROOT / "index.html").read_text(encoding="utf-8")
        extra = home.split('<details class="home-app-more">', 1)[1].split("</details>", 1)[0]
        self.assertIn('<summary id="home-paths-marketplaces">Mais caminhos pelos aplicativos</summary>', extra)
        cost_tool = '/apps/custo-de-compra/#valor'
        self.assertEqual(extra.count(f'href="{cost_tool}"'), 1)
        self.assertIn(f'<a href="{cost_tool}" aria-describedby="home-itbi-fontes">Some os custos de compra informados</a>', extra)
        purchase = extra.split('<ul class="home-app-paths" aria-labelledby="home-paths-compra">', 1)[1].split("</ul>", 1)[0]
        self.assertEqual(purchase.count("<li>"), 3)
        self.assertIn("Separe a entrada e os custos pontuais do que você vai pagar todo mês.", purchase)
        self.assertIn('<span id="home-itbi-fontes">(ITBI e cartório, por exemplo; veja no app o guia com fontes oficiais de Santos e Bertioga)</span>.', purchase)
        self.assertIn("use a proporção dos custos, sem incluir a entrada", purchase)
        self.assertIn("Para estimar a renda indicativa com a primeira parcela e o percentual escolhido,", purchase)
        self.assertIn('<a href="/apps/guia-de-uso.html#mesmo-cenario-financiamento">Compare os dois simuladores com as mesmas premissas em um exercício fictício</a>', purchase)
        self.assertEqual(home.count('href="/apps/guia-de-uso.html#mesmo-cenario-financiamento"'), 1)
        aporte_exercise = '/apps/guia-de-uso.html#aporte-pontual-confirmado'
        self.assertEqual(home.count(f'href="{aporte_exercise}"'), 1)
        self.assertIn(f'<a href="{aporte_exercise}">Veja quando atualizar o saldo da entrada</a> em um exercício fictício.', purchase)
        riviera_path = '/blog/riviera-sao-lourenco-seguranca-infraestrutura-valorizacao-2026.html'
        repair_id = 'conferir-reparo-predial'
        repair_href = f'{riviera_path}#{repair_id}'
        self.assertEqual(home.count(f'href="{repair_href}"'), 1)
        self.assertIn(f'<a href="{repair_href}">Confira se o reparo do condomínio foi executado</a>', purchase)
        estimate_href = '/apps/valor-imovel/'
        self.assertEqual(home.count(f'href="{estimate_href}"'), 1)
        self.assertIn('<small><a href="/apps/valor-imovel/">Abra o Estimador de Valor</a> e, no resultado, teste taxas futuras hipotéticas. Os valores não passam entre os apps; não é previsão.</small>', purchase)
        estimator = (ROOT / 'apps/valor-imovel/index.html').read_text(encoding='utf-8')
        self.assertIn('href="/apps/calculadora-valorizacao/#pd-app-title" target="_blank" rel="noopener noreferrer"', estimator)
        proposals_path = '/blog/financiamento-imobiliario-litoral-guia-2026.html'
        proposals_id = 'comparar-propostas-de-credito'
        proposals_href = f'{proposals_path}#{proposals_id}'
        self.assertEqual(home.count(f'href="{proposals_href}"'), 1)
        self.assertIn(f'<a href="{proposals_href}">Confira CET e indexador antes de escolher</a>', purchase)
        financing_guide = (ROOT / proposals_path.lstrip('/')).read_text(encoding='utf-8')
        self.assertEqual([(tag, attrs.get('id')) for tag, attrs in Tags(financing_guide).elements
                          if attrs.get('id') == proposals_id], [('h3', proposals_id)])
        self.assertEqual(re.findall(r'href="([^"]+)"', purchase), [
            aporte_exercise,
            '/apps/custo-de-compra/#valor',
            '/cases/rede-aplicativos-praia-digital.html#custos-renda-sem-perder-orcamento',
            '/apps/renda-para-financiar/#pd-app-title',
            '/apps/calculadora-financiamento/#calculator',
            '/apps/guia-de-uso.html#mesmo-cenario-financiamento',
            proposals_href,
            '/cases.html#caso-cidade-e-imovel-ficticio',
            '/cases.html#caso-estimador-vistoria',
            repair_href,
            estimate_href,
            '/ferramentas/avaliacao-preco.html#main',
        ])
        comparable_path = 'ferramentas/avaliacao-preco.html'
        comparable_href = f'/{comparable_path}#main'
        self.assertEqual(home.count(f'href="{comparable_href}"'), 1)
        self.assertIn(f'<a href="{comparable_href}">Simule o preço com sua referência por m²</a>', purchase)
        self.assertIn('Separe preços de anúncio de valores de venda documentados.', purchase)
        self.assertIn('Nenhuma simulação é laudo ou previsão.', purchase)
        comparable = (ROOT / comparable_path).read_text(encoding='utf-8')
        self.assertEqual([(tag, attrs.get('tabindex')) for tag, attrs in Tags(comparable).elements
                          if attrs.get('id') == 'main'], [('main', '-1')])
        riviera = (ROOT / riviera_path.lstrip('/')).read_text(encoding='utf-8')
        self.assertEqual([(tag, attrs.get('tabindex')) for tag, attrs in Tags(riviera).elements
                          if attrs.get('id') == repair_id], [('h3', '-1')])
        self.assertRegex(riviera, rf'#{repair_id}\s*\{{\s*scroll-margin-top\s*:\s*7rem\s*\}}')
        self.assertIn('href="/apps/checklist-vistoria/"', riviera.split(f'id="{repair_id}"', 1)[1])
        self.assertIn('href="/apps/guia-de-uso.html#comprar"', home)
        self.assertIn('href="/apps/#objetivos-apps"', home)
        cost_page = (ROOT / 'apps/custo-de-compra/index.html').read_text(encoding='utf-8')
        self.assertEqual([tag for tag, attrs in Tags(cost_page).elements if attrs.get('id') == 'valor'], ['input'])
        self.assertIn('href="/apps/?objetivo=comparar#grupo-comparar"', extra)
        catalog = (ROOT / 'apps/index.html').read_text(encoding='utf-8')
        self.assertEqual([tag for tag, attrs in Tags(catalog).elements if attrs.get('id') == 'grupo-comparar' and attrs.get('tabindex') == '-1'], ['h2'])
        self.assertIn('href="/blog/como-calcular-preco-shopee-2026-taxas-margem-calculadora.html"', extra)


    def test_fictitious_rental_eligibility_example_keeps_manual_confirmation_separate(self):
        guide = (ROOT / 'apps/guia-de-uso.html').read_text(encoding='utf-8')
        locar = guide.split('<section class="guide-route" id="locar"', 1)[1].split('</section>', 1)[0]
        anchor = 'temporada-a-confirmar'
        self.assertEqual(guide.count(f'id="{anchor}"'), 1)
        example = locar.split(f'id="{anchor}"', 1)[1].split('</aside>', 1)[0]
        self.assertIn('Exemplo fictício', example)
        self.assertIn('locação por temporada a confirmar', example)
        self.assertIn('As calculadoras não consultam a regra nem usam essa anotação.', example)
        for label in ['Fonte:', 'Data:', 'Pendência:']:
            self.assertIn(f'<strong>{label}</strong>', example)
        self.assertNotRegex(example, r'R\$|https?://')
        routes = {
            '/apps/temporada-ou-anual/': ('pd-app-title', 'h1'),
            '/apps/simulador-roi-temporada/': ('roi-form-title', 'h2'),
            '/apps/relatorio-imovel/': ('evidencias-da-visita', 'fieldset'),
        }
        actual = [attrs.get('href') for tag, attrs in Tags(example).elements if tag == 'a']
        self.assertEqual(actual, [f'{path}#{fragment}' for path, (fragment, _) in routes.items()])
        for path, (fragment, element) in routes.items():
            destination = (ROOT / path.lstrip('/') / 'index.html').read_text(encoding='utf-8')
            self.assertEqual([tag for tag, attrs in Tags(destination).elements if attrs.get('id') == fragment], [element])

    def test_home_links_to_attendance_demo_without_replacing_examples(self):
        home = (ROOT / 'index.html').read_text(encoding='utf-8')
        href = '/ia/ia-atendimento.html#chatbot'
        self.assertEqual(home.count(f'href="{href}"'), 1)
        named_list = '<ul class="hub-links" role="list" aria-label="Atalhos por assunto">'
        self.assertEqual(home.count(named_list), 1)
        block = home.split(named_list, 1)[1].split('</ul>', 1)[0]
        groups = block.split('</li>')[:-1]
        self.assertEqual(re.findall(r'<strong>([^<]+)</strong>', block),
                         ['Hospedagem:', 'Imobiliárias:', 'Atendimento:'])
        self.assertEqual([sum(tag == 'a' for tag, _ in Tags(group).elements) for group in groups],
                         [3, 4, 2])
        links = [a['href'] for tag, a in Tags(block).elements if tag == 'a']
        visit_id = 'triagem-visita-sem-referencia'
        visit_href = f'/ia/ia-atendimento.html#{visit_id}'
        area_id = 'triagem-area-excecao-elevador'
        area_href = f'/ia/ia-atendimento.html#{area_id}'
        rental_rule = '/apps/guia-de-uso.html#temporada-a-confirmar'
        editorial_case = '/cases.html#caso-checklist-hospedagem-bertioga'
        partnership = '/servicos/ia-para-imobiliarias.html#parceria-corretores'
        quote_path = '/blog/riviera-sao-lourenco-seguranca-infraestrutura-valorizacao-2026.html'
        quote_id = 'comparar-orcamentos-condominio'
        quote_href = f'{quote_path}#{quote_id}'
        self.assertEqual(home.count(f'href="{quote_href}"'), 1)
        self.assertIn(f'<a href="{quote_href}">compare o que dois orçamentos incluem</a> e anote a dúvida manualmente no Relatório do imóvel.', block)
        article = (ROOT / quote_path.lstrip('/')).read_text(encoding='utf-8')
        self.assertEqual([(tag, a.get('tabindex')) for tag, a in Tags(article).elements
                          if a.get('id') == quote_id], [('h3', '-1')])
        quote_example = article.split(f'id="{quote_id}"', 1)[1].split('</div>', 1)[0]
        self.assertIn('href="/apps/relatorio-imovel/#evidencias-da-visita"', quote_example)
        self.assertEqual(links, ['/ia/ia-atendimento.html#triagem-grupo-evento',
                                 rental_rule, editorial_case,
                                 '/servicos/ia-para-imobiliarias.html#teste-um-anuncio',
                                 visit_href, area_href, partnership, href, quote_href])
        self.assertEqual(home.count(f'href="{editorial_case}"'), 1)
        self.assertEqual(home.count(f'href="{rental_rule}"'), 1)
        self.assertIn(f'<a href="{rental_rule}">Veja o que confirmar com o condomínio antes de anunciar</a>', block)
        self.assertEqual(home.count(f'href="{visit_href}"'), 1)
        self.assertIn(f'<a href="{visit_href}">veja como identificar o imóvel antes de confirmar a visita</a>', block)
        self.assertEqual(home.count(f'href="{area_href}"'), 1)
        self.assertIn(f'<a href="{area_href}">Exercício fictício: metragem mínima, menor só com elevador</a>', block)
        self.assertEqual(home.count(f'href="{partnership}"'), 1)
        self.assertIn(f'<a href="{partnership}">Parceria com corretores e imobiliárias</a>', block)
        service = (ROOT / 'servicos/ia-para-imobiliarias.html').read_text(encoding='utf-8')
        self.assertEqual([(tag, a.get('tabindex')) for tag, a in Tags(service).elements
                          if a.get('id') == 'parceria-corretores'], [('h2', '-1')])
        self.assertIn('com respostas prontas, sem envio', block)
        target = (ROOT / 'ia/ia-atendimento.html').read_text(encoding='utf-8')
        self.assertEqual([tag for tag, a in Tags(target).elements if a.get('id') == 'chatbot'], ['section'])
        self.assertEqual([(tag, a.get('tabindex')) for tag, a in Tags(target).elements
                          if a.get('id') == visit_id], [('section', '-1')])
        self.assertEqual([(tag, a.get('tabindex')) for tag, a in Tags(target).elements
                          if a.get('id') == area_id], [('section', '-1')])

if __name__ == "__main__":
    unittest.main()
