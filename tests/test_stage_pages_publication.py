"""Public staging tests; every fixture is fictional and generated in temp."""
import tempfile
import unittest
from pathlib import Path

from scripts.stage_pages_publication import stage_pages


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

    def test_refs_in_html_and_sitemap_fail_without_exposing_target_names(self):
        self.write("guide/index.html", '<a href="../docs/sales/nested/mock.csv">No</a>')
        self.write("sitemap.xml", "<urlset><url><loc>https://praia.digital/backups/fake/docs/sales/mock.csv</loc></url></urlset>")
        self.write("legacy.html", '<a href="https://acarolmourad-commits.github.io/praia-digital/docs/sales/mock.csv">No</a>')
        with self.assertRaisesRegex(ValueError, "^3 published source file"):
            stage_pages(self.source, self.stage)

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
