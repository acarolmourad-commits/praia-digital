"""Public staging tests; every fixture is fictional and generated in temp."""
import tempfile
import unittest
from pathlib import Path

from scripts.stage_pages_publication import public_reference_summary, stage_pages


class StagePagesPublication(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.workspace = Path(self.tmp.name)
        self.source = self.workspace / "checkout"
        self.stage = self.workspace / "artifact"
        self.source.mkdir()

    def write(self, path, payload):
        item = self.source / path
        item.parent.mkdir(parents=True, exist_ok=True)
        item.write_text(payload, encoding="utf-8")
        return item

    def test_staging_keeps_source_and_public_destinations(self):
        samples = [
            self.write("backups/fake-snapshot/docs/sales/nested/mock.csv", "kind\nfixture\n"),
            self.write("docs/sales/backups/archive/mock.csv", "kind\nfixture\n"),
            self.write("docs/sales/nested/mock.CSV", "kind\nfixture\n"),
        ]
        public = [
            self.write("index.html", '<a href="/guia.html#start">Public guide</a>'),
            self.write("guia.html", '<h1 id="start">Public guide</h1>'),
            self.write("apps/calculadora/index.html", "<h1>Public tool</h1>"),
            self.write("docs/sales/public.html", "<h1>Public guide</h1>"),
            self.write("downloads/example.csv", "kind\npublic-example\n"),
            self.write("backups/meta-descriptions/public-history.html", "<h1>Historical HTML</h1>"),
            self.write("sitemap.xml", "<urlset><url><loc>https://praia.digital/guia.html</loc></url></urlset>"),
        ]
        stage_pages(self.source, self.stage)
        for item in samples:
            self.assertTrue(item.is_file())
            self.assertFalse((self.stage / item.relative_to(self.source)).exists())
        for item in public:
            self.assertEqual((self.stage / item.relative_to(self.source)).read_text(), item.read_text())

    def test_only_restricted_anchor_is_replaced_and_source_is_unchanged(self):
        allowed = '<a id="kept" href="../guia.html#mapa" download>Public guide</a>'
        restricted = ('<a href="../docs/sales/nested/mock.csv" data-href="../docs/sales/nested/mock.csv"\n'
                      ' download target="_blank" onclick="bad()">Mock <strong>label.csv</strong></a>')
        original = f'<main id="rota">\n{allowed}\n{restricted}\n</main>\n'
        source = self.write("guide/index.html", original)
        legacy = self.write("legacy.html", '<a href="https://acarolmourad-commits.github.io/praia-digital/docs/sales/mock.csv">Mock label</a>')
        stage_pages(self.source, self.stage)
        expected = '<span lang="pt-BR">Arquivo indisponível para download.</span>'
        self.assertEqual((self.stage / "guide/index.html").read_text(), original.replace(restricted, expected))
        self.assertEqual((self.stage / "legacy.html").read_text(), expected)
        self.assertEqual(source.read_text(), original)
        self.assertIn("Mock label", legacy.read_text())

    def test_sitemap_non_anchor_and_runtime_references_remain_blocking(self):
        self.write("guide/index.html", '<img src="../docs/sales/mock.csv"><form action="/docs/sales/mock.csv"></form>')
        self.write("sitemap.xml", "<urlset><url><loc>https://praia.digital/backups/fake/docs/sales/mock.csv</loc></url></urlset>")
        self.write("app.js", "fetch('/docs/sales/mock.csv');")
        self.write("inline.html", "<script>fetch('/docs/sales/mock.csv');</script>")
        with self.assertRaisesRegex(ValueError, "^4 published source file"):
            stage_pages(self.source, self.stage)

    def test_transitive_module_and_json_refs_are_classified_as_runtime(self):
        self.write("index.html", '<script src="/app.js"></script>')
        self.write("app.js", "import './assets/module.js';")
        self.write("assets/module.js", "fetch('./static.json');")
        self.write("assets/static.json", '{"destination": "/docs/sales/mock.csv"}')
        with self.assertRaisesRegex(ValueError, "^1 published source file"):
            stage_pages(self.source, self.stage)
        total, groups = public_reference_summary(self.stage)
        self.assertEqual(total, 1)
        self.assertEqual(groups[("other-section", "json", "literal", "static-runtime-dependency", "json-markers-inconclusive")], 1)

    def test_html_data_text_comment_and_script_are_classified_without_excluding_any(self):
        self.write("index.html", (
            """<p data-reference="/docs/sales/mock1.csv">"/docs/sales/mock2.csv"</p>"""
            """<!-- "/docs/sales/mock3.csv" -->"""
            """<script>fetch("/docs/sales/mock4.csv")</script>"""
        ))
        with self.assertRaisesRegex(ValueError, "^1 published source file"):
            stage_pages(self.source, self.stage)
        _, groups = public_reference_summary(self.stage)
        for kind in ("html-data-attribute", "html-visible-literal", "html-comment-literal"):
            self.assertEqual(groups[("home", "html", kind, "sitemap-or-home", "none")], 1)
        self.assertEqual(groups[("home", "html", "html-runtime-literal", "sitemap-or-home", "direct-request+inline-code+request-api-markers")], 1)

    def test_synthetic_symlink_cannot_republish_backup(self):
        target = self.write("docs/sales/backups/archive/mock.csv", "kind\nfixture\n")
        (self.source / "alias.csv").symlink_to(target)
        with self.assertRaisesRegex(ValueError, "^A Pages symlink"):
            stage_pages(self.source, self.stage)

    def test_symlink_outside_staging_is_rejected(self):
        external = self.workspace / "outside.txt"
        external.write_text("fixture only", encoding="utf-8")
        (self.source / "alias.txt").symlink_to(external)
        with self.assertRaisesRegex(ValueError, "^A Pages symlink"):
            stage_pages(self.source, self.stage)

    def test_relative_symlink_to_public_file_is_preserved(self):
        self.write("docs/help.html", "<h1>Public help</h1>")
        (self.source / "help.html").symlink_to("docs/help.html")
        stage_pages(self.source, self.stage)
        self.assertEqual((self.stage / "help.html").read_text(), "<h1>Public help</h1>")

    def test_destination_inside_checkout_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "outside the checkout"):
            stage_pages(self.source, self.source / "stage")


if __name__ == "__main__":
    unittest.main()
