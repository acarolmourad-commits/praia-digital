"""Synthetic tests for the opt-in Pages inventory (no production content)."""

import contextlib
import io
import json
import pathlib
import subprocess
import sys
import unittest
from unittest.mock import patch
from xml.sax.saxutils import escape

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "scripts"))
import pages_shadow_inventory as shadow


def xml(*urls):
    return ('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
            + "".join("<url><loc>" + escape(url) + "</loc></url>" for url in urls)
            + "</urlset>").encode()


class PagesShadowInventoryTest(unittest.TestCase):
    def setUp(self):
        self.tree = {name: "100644" for name in shadow.MAPS}
        self.tree.update({
            "index.html": "100644", "404.html": "120000",
            "docs/sales/synthetic-secret.html": "100644",
            "apps/synthetic-undeclared/index.html": "100644",
            "docs/synthetic-confidential.CSV": "100644",
        })

    def test_route_mapping_without_guessing(self):
        for path, expected in (
            ("/", "index.html"), ("/index.html", "index.html"),
            ("/apps/demo/", "apps/demo/index.html"), ("/apps/demo", "apps/demo"),
            ("/ol%C3%A1.html", "olá.html"), ("/UPPER.html", "UPPER.html"),
        ):
            with self.subTest(path=path):
                self.assertEqual(shadow.path_from_location("https://praia.digital" + path),
                                 (path, expected))

    def test_refuses_ambiguous_and_non_site_locations(self):
        for url in (
            "https://www.praia.digital/", "http://praia.digital/", "//praia.digital/",
            "https://praia.digital:443/", "https://praia.digital@other.invalid/",
            "https://praia.digital//a", "https://praia.digital/a?b",
            "https://praia.digital/a#", "https://praia.digital/a/%2f",
            "https://praia.digital/a/%5C", "https://praia.digital/a/%25",
            "https://praia.digital/a/%2e%2e", "https://praia.digital/a/..",
            "https://praia.digital/a/%C3", "https://praia.digital/a/%00",
            "https://praia.digital/a/%", "https://praia.digital/\na",
        ):
            with self.subTest(url=url):
                self.assertIsNone(shadow.path_from_location(url))

    def test_aggregates_and_never_promotes_sitemap_entries(self):
        base = "https://praia.digital"
        body = xml(*(base + path for path in (
            "/", "/index.html", "/docs/sales/synthetic-secret.html",
            "/docs/sales/synthetic-missing.html", "/apps/synthetic-undeclared/",
            "/apps/valor-imovel/", "/404.html", "/docs/synthetic-confidential.CSV",
            "/a?invalid=1",
        )))
        result = shadow.report(self.tree, lambda path: body if path == shadow.MAPS[0]
                               else xml(base + "/"))
        self.assertEqual(result["distinct_valid_literal_paths"], 8)
        self.assertEqual(result["distinct_mapped_sources"], 7)
        families = result["by_family"]
        self.assertEqual(families["commercial_hold"]["sitemap"]["held"], 3)
        self.assertEqual(families["commercial_hold"]["tracked"]["held"], 2)
        self.assertEqual(families["apps"]["sitemap"],
                         {"retained": 0, "missing": 1, "held": 0, "unclassified": 1})
        self.assertEqual(families["root"]["sitemap"]["retained"], 2)
        self.assertEqual(families["root"]["sitemap"]["missing"], 1)
        self.assertEqual(families["invalid"]["sitemap"]["unclassified"], 1)
        self.assertEqual(result["expectation_source_counts"]["custom_404_source"],
                         {"retained": 0, "missing": 1})
        self.assertNotIn("synthetic", json.dumps(result))

    def test_parses_nul_delimited_tree_with_non_regular_entries(self):
        data = (b"100644 blob a\tindex.html\0" b"120000 blob b\t404.html\0"
                b"160000 commit c\tmodules/demo\0")
        tree = shadow.parse_tree(data)
        self.assertEqual(shadow.outcome(tree, "index.html"), ("root", "retained"))
        self.assertEqual(shadow.outcome(tree, "404.html"), ("root", "missing"))
        self.assertEqual(shadow.outcome(tree, "modules/demo"), ("other", "missing"))

    def test_blocks_sitemap_index_dtd_and_malformed_xml(self):
        for content in (b"<sitemapindex/>", b"<!DOCTYPE urlset><urlset/>", b"<",
                        b"", "<!DOCTYPE urlset><urlset/>".encode("utf-16"),
                        b"<urlset><url><loc>ignored</loc></url></urlset>"):
            with self.subTest(content=content):
                with self.assertRaises(shadow.InventoryError):
                    list(shadow.locations(content))

    def test_does_not_read_missing_or_nonregular_sitemap(self):
        for mode in (None, "120000"):
            self.tree.pop(shadow.MAPS[0], None)
            if mode:
                self.tree[shadow.MAPS[0]] = mode
            with self.subTest(mode=mode), self.assertRaises(shadow.InventoryError):
                shadow.report(self.tree, lambda _: self.fail("unexpected blob read"))

    def test_cli_consumes_only_tree_and_sitemap_blobs(self):
        sha = "1" * 40
        calls = []

        def git(*args):
            calls.append(args)
            if args[0] == "rev-parse":
                return sha.encode()
            if args[0] == "ls-tree":
                return b"".join(b"100644 blob 1\t" + p.encode() + b"\0" for p in self.tree)
            return xml("https://praia.digital/")

        with patch.object(shadow, "git", git), contextlib.redirect_stdout(io.StringIO()) as log:
            self.assertEqual(shadow.main([sha]), 0)
        self.assertEqual(json.loads(log.getvalue())["distinct_valid_literal_paths"], 1)
        self.assertEqual(calls[2:], [("cat-file", "blob", sha + ":" + path)
                                    for path in shadow.MAPS])

    def test_cli_git_error_suppresses_inputs(self):
        err = subprocess.CalledProcessError(1, ["git", "do-not-print-this"])
        with patch.object(shadow, "git", side_effect=err):
            with contextlib.redirect_stderr(io.StringIO()) as log:
                self.assertEqual(shadow.main(["do-not-print-this"]), 1)
        self.assertNotIn("do-not-print-this", log.getvalue())


if __name__ == "__main__":
    unittest.main()
