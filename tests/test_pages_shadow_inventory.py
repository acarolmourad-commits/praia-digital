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
        self.assertEqual(result["invalid_location_occurrences_by_reason"], {"query_or_fragment": 1})

    def test_finance_family_only_adds_exact_entry_sources(self):
        paths = set(shadow.FINANCE_APP_SOURCES)
        self.assertEqual(len(paths), 7)
        self.assertIn("apps/index.html", paths)
        self.assertIn("apps/calculadora-financiamento/index.html", paths)
        self.tree.update(dict.fromkeys(paths, "100644"))
        self.tree["apps/calculadora-financiamento/fixtures.json"] = "100644"
        self.tree["apps/guia-de-uso.html"] = "100644"
        for path in paths:
            self.assertEqual(shadow.outcome(self.tree, path), ("apps", "retained"))
        for path in ("apps/calculadora-financiamento/fixtures.json", "apps/guia-de-uso.html"):
            self.assertEqual(shadow.outcome(self.tree, path), ("apps", "unclassified"))
        report = shadow.report(self.tree, lambda _: xml("https://praia.digital/apps/"))
        self.assertEqual(report["expectation_source_counts"]["finance_app_catalog_and_entry_sources"],
                         {"retained": 7, "missing": 0})

    def test_other_catalog_entries_are_exact_and_aliases_do_not_widen_scope(self):
        paths = shadow.OTHER_CATALOG_APP_SOURCES
        self.assertEqual(len(paths), 7)
        self.assertFalse(paths & shadow.FINANCE_APP_SOURCES)
        self.assertTrue(all(p.startswith("apps/") and p.endswith("/index.html") for p in paths))
        example = "apps/revisor-anuncios/"
        self.tree.update(dict.fromkeys(paths, "100644"))
        self.tree[example + "synthetic-data.json"] = "100644"
        body = xml("https://praia.digital/" + example,
                   "https://praia.digital/" + example + "index.html",
                   "https://praia.digital/" + example + "synthetic-data.json")
        result = shadow.report(self.tree, lambda path: body if path == shadow.MAPS[0] else xml())
        self.assertEqual(result["expectation_source_counts"]["other_reviewed_catalog_entry_sources"],
                         {"retained": 7, "missing": 0})
        self.assertEqual(result["by_family"]["apps"]["sitemap"],
                         {"retained": 2, "missing": 0, "held": 0, "unclassified": 1})
        self.assertEqual(result["distinct_mapped_sources"], 2)
        self.assertNotIn("synthetic-data", json.dumps(result))

    def test_rejection_reasons_are_fixed_even_for_sensitive_literals(self):
        base = "https://praia.digital"
        body = xml(*(base + path for path in (
            "/synthetic-hidden?a=1", "/synthetic-hidden/%2F", "/synthetic-hidden/%FF",
            "/synthetic-hidden/%00", "/synthetic-hidden//a", "/synthetic-hidden/..",
            "/synthetic-hidden file",
        )), "https://external.invalid/synthetic-hidden", "")
        result = shadow.report(self.tree, lambda path: body if path == shadow.MAPS[0] else xml())
        expected = ("query_or_fragment", "ambiguous_percent_encoding", "invalid_utf8",
                    "unsafe_decoded_character", "empty_path_segment", "dot_path_segment",
                    "literal_whitespace", "noncanonical_origin_or_url_form", "missing_location")
        self.assertEqual(result["invalid_location_occurrences_by_reason"], dict.fromkeys(expected, 1))
        self.assertNotIn("synthetic-hidden", json.dumps(result))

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

    def test_editorial_is_opt_in_and_blob_drift_is_not_retained(self):
        names = ["bairros/demo/guia-revisado.html", "bairros/demo/guia-alterado.html",
                 "bairros/demo/guia-ausente.html"]
        expected_blob = "a" * 40
        entries = [{"source": name, "route": "/" + name,
                    "canonical": "https://praia.digital/" + name, "blob": expected_blob}
                   for name in names]
        self.tree.update({names[0]: "100644", names[1]: "100644"})
        blobs = {names[0]: expected_blob, names[1]: "b" * 40}
        active, counts = shadow.reviewed_editorial_sources(
            json.dumps({**shadow.EDITORIAL_REVIEW, "entries": entries}), self.tree, blobs,
        )
        self.assertEqual(active, {names[0]})
        self.assertEqual(counts, {"reviewed": 3, "retained": 1, "missing": 1, "drifted": 1})
        body = xml(*(row["canonical"] for row in entries))
        args = (self.tree, lambda map_name: body if map_name == shadow.MAPS[0] else xml())
        without = shadow.report(*args)
        with_review = shadow.report(*args, active, counts)
        a = without["by_family"]["directory"]["sitemap"]
        b = with_review["by_family"]["directory"]["sitemap"]
        self.assertEqual(a, {"retained": 0, "missing": 1, "held": 0, "unclassified": 2})
        self.assertEqual(b, {"retained": 1, "missing": 1, "held": 0, "unclassified": 1})
        self.assertEqual(with_review["reviewed_editorial"], counts)
        self.assertNotIn("reviewed_editorial", without)
        self.assertNotIn("guia-revisado", json.dumps(with_review))

    def test_editorial_refuses_duplicates_unscoped_aliases_and_invalid_provenance(self):
        row = {"source": "bairros/demo/guia.html", "route": "/bairros/demo/guia.html",
               "canonical": "https://praia.digital/bairros/demo/guia.html", "blob": "c" * 40}
        bogus_source = "docs/sales/demo.html"
        alias = {**row, "route": "/bairros/demo/guia%2ehtml"}
        rejects = [
            {**shadow.EDITORIAL_REVIEW, "entries": [row, row]},
            {**shadow.EDITORIAL_REVIEW,
             "entries": [{**row, "source": bogus_source, "route": "/" + bogus_source,
                          "canonical": "https://praia.digital/" + bogus_source}]},
            {**shadow.EDITORIAL_REVIEW, "entries": [alias]},
            {**shadow.EDITORIAL_REVIEW,
             "entries": [{**row, "canonical": "https://public.invalid/bairros/demo/guia.html"}]},
            {**shadow.EDITORIAL_REVIEW, "scope": "publish", "entries": [row]},
            {**shadow.EDITORIAL_REVIEW, "entries": [row] * 26},
        ]
        for invalid in rejects:
            with self.assertRaises(shadow.InventoryError):
                shadow.reviewed_editorial_sources(json.dumps(invalid), {}, {})

    def test_editorial_cli_only_reads_reviewed_manifest_and_sitemaps(self):
        sha = "1" * 40
        blob = "a" * 40
        public_guide = "bairros/demo/guia.html"
        self.tree.update({shadow.EDITORIAL_MANIFEST: "100644", public_guide: "100644"})
        approved = {**shadow.EDITORIAL_REVIEW, "entries": [
            {"source": public_guide, "route": "/" + public_guide,
             "canonical": "https://praia.digital/" + public_guide, "blob": blob}
        ]}
        reads = []

        def git(*args):
            if args[0] == "rev-parse":
                return sha.encode()
            if args[0] == "ls-tree":
                return b"".join(b"100644 blob " + blob.encode() + b"\t" + path.encode() + b"\0"
                                for path in self.tree)
            path = args[2].split(":", 1)[1]
            reads.append(path)
            if path == shadow.EDITORIAL_MANIFEST:
                return json.dumps(approved).encode()
            if path in shadow.MAPS:
                return xml("https://praia.digital/" + public_guide)
            self.fail("unexpected blob read")

        with patch.object(shadow, "git", git), contextlib.redirect_stdout(io.StringIO()) as log:
            self.assertEqual(shadow.main(["--editorial", sha]), 0)
        self.assertEqual(reads, [shadow.EDITORIAL_MANIFEST, *shadow.MAPS])
        self.assertEqual(json.loads(log.getvalue())["reviewed_editorial"]["retained"], 1)

    def test_cli_git_error_suppresses_inputs(self):
        err = subprocess.CalledProcessError(1, ["git", "do-not-print-this"])
        with patch.object(shadow, "git", side_effect=err):
            with contextlib.redirect_stderr(io.StringIO()) as log:
                self.assertEqual(shadow.main(["do-not-print-this"]), 1)
        self.assertNotIn("do-not-print-this", log.getvalue())


if __name__ == "__main__":
    unittest.main()
