"""Regression checks for Bertioga beach guide."""
import unittest
from pathlib import Path
from html.parser import HTMLParser
import json
import re

HTML = (Path(__file__).resolve().parents[1] / "blog/guia-completo-praias-de-bertioga-2026.html").read_text(encoding="utf-8")
EXPECTED = {"https://www.amazon.com.br/s?k=" + q + "&tag=praiadigital-20" for q in ("cooler+termico+praia", "cadeira+praia+dobravel", "protetor+solar+fps+50", "caixa+som+prova+dagua", "automatic+beach+tent", "swim+float+boa", "thermal+cooler+bag")}
class Parser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = []
        self.feed(HTML)
    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "a" and a.get("href", "").startswith("https://www.amazon.com.br/"):
            self.links.append(a)

class BertiogaGuide(unittest.TestCase):
    def test_affiliates(self):
        links = Parser().links
        self.assertEqual(len(links), 7)
        self.assertEqual({a["href"] for a in links}, EXPECTED)
        self.assertEqual(len({a["aria-label"] for a in links}), 7)
        for a in links:
            self.assertTrue({"noopener", "sponsored"} <= set(a["rel"].split()))
        self.assertEqual(HTML.count('class="affiliate-disclosure"'), 2)
        self.assertNotIn("Garantia e Entrega Rápida", HTML)
        self.assertNotIn("Compra Segura via Amazon", HTML)
    def test_local_information(self):
        self.assertIn("https://sistemasinter.cetesb.sp.gov.br/praias/qualipraias-web.html", HTML)
        self.assertIn("1º de dezembro de 2026 a 31 de março de 2027", HTML)
        self.assertIn("ponto de amostragem", HTML)
    def test_ads_and_metadata(self):
        for slot in ("top", "inarticle", "footer"):
            self.assertEqual(HTML.count('id="pd-ads-' + slot + '"'), 1)
        self.assertIn('rel="canonical" href="https://praia.digital/blog/guia-completo-praias-de-bertioga-2026.html"', HTML)
        data = json.loads(re.search(r'<script type="application/ld\+json">(.*?)</script>', HTML, re.S).group(1))
        self.assertGreaterEqual(data["dateModified"], data["datePublished"])
if __name__ == "__main__":
    unittest.main()
