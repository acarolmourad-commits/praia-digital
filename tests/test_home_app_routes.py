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

    def test_secondary_links_remain_available_without_javascript(self):
        home = (ROOT / "index.html").read_text(encoding="utf-8")
        extra = home.split('<details class="home-app-more">', 1)[1].split("</details>", 1)[0]
        self.assertRegex(extra, r"<summary>[^<]+</summary>")
        self.assertIn('href="/apps/?objetivo=planejar#buscar-apps"', extra)
        self.assertIn('href="/apps/?objetivo=comparar#buscar-apps"', extra)
        self.assertIn('href="/blog/como-calcular-preco-shopee-2026-taxas-margem-calculadora.html"', extra)


if __name__ == "__main__":
    unittest.main()
