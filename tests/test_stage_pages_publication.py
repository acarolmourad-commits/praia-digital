"""Public staging tests; every fixture is fictional and generated in temp."""
import tempfile
import unittest
from pathlib import Path

from scripts.stage_pages_publication import (
    git_blob_fingerprint, mask_reviewed_markdown_bytes, prepare_stage, public_reference_summary,
    route_fingerprint, stage_pages, verify_stage,
)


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

    def test_two_reviewed_routes_keep_urls_without_embedded_material_or_download(self):
        assets = {
            "docs/sales/fiction-one.html": '<script>const seed="fixture-one"; a.download="mock.csv"</script>',
            "docs/sales/fiction-two.html": '<button onclick="download()">Fixture two</button><script>const data=["sample"]</script>',
        }
        inbound = self.write("index.html", '<a href="/docs/sales/fiction-one.html">Public navigation</a>')
        apps = self.write("apps/index.html", "<h1>Apps</h1>")
        neighboring = self.write("docs/sales/other.html", "<h1>Unrelated public guide</h1>")
        same_bytes_elsewhere = self.write("docs/public-copy.html", assets["docs/sales/fiction-two.html"])
        sitemap_source = "<urlset>" + "".join(
            f"<url><loc>https://praia.digital/{path}</loc></url>" for path in assets
        ) + "</urlset>"
        sitemap = self.write("sitemap.xml", sitemap_source)
        originals = {name: self.write(name, code) for name, code in assets.items()}
        holds = {route_fingerprint(name): git_blob_fingerprint(item.read_bytes()) for name, item in originals.items()}

        stage_pages(self.source, self.stage, reviewed_holds=holds)

        for name, item in originals.items():
            public = (self.stage / name).read_text(encoding="utf-8")
            self.assertIn(f'<link rel="canonical" href="https://praia.digital/{name}">', public)
            self.assertIn('<main id="conteudo" tabindex="-1">', public)
            self.assertIn('href="#conteudo"', public)
            self.assertIn('<h1>Conteúdo indisponível</h1>', public)
            self.assertIn('href="/"', public)
            self.assertIn('href="/apps/"', public)
            for forbidden in ("<script", "onclick", "download", "mock.csv", "fixture-one", "Fixture two"):
                self.assertNotIn(forbidden, public)
            self.assertEqual(item.read_text(encoding="utf-8"), assets[name])
        for untouched in (inbound, apps, neighboring, same_bytes_elsewhere, sitemap):
            self.assertEqual((self.stage / untouched.relative_to(self.source)).read_bytes(), untouched.read_bytes())

    def test_reviewed_route_source_drift_blocks_publication(self):
        route = "docs/sales/fixture.html"
        page = self.write(route, "<h1>Previously reviewed</h1>")
        holds = {route_fingerprint(route): git_blob_fingerprint(page.read_bytes())}
        page.write_text("<h1>New, unreviewed revision</h1>", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "changed since privacy review; publication blocked"):
            stage_pages(self.source, self.stage, reviewed_holds=holds)
        self.assertEqual(page.read_text(encoding="utf-8"), "<h1>New, unreviewed revision</h1>")

    def test_missing_reviewed_route_blocks_publication(self):
        holds = {route_fingerprint("docs/sales/missing.html"): git_blob_fingerprint(b"reviewed")}
        with self.assertRaisesRegex(ValueError, "route is missing; publication blocked"):
            stage_pages(self.source, self.stage, reviewed_holds=holds)

    def test_missing_reviewed_sitemap_membership_blocks_publication(self):
        route = "docs/sales/unlisted.html"
        page = self.write(route, "<h1>Reviewed but unlisted</h1>")
        holds = {route_fingerprint(route): git_blob_fingerprint(page.read_bytes())}
        with self.assertRaisesRegex(ValueError, "missing from the sitemap; publication blocked"):
            stage_pages(self.source, self.stage, reviewed_holds=holds)

    def test_public_generators_only_see_neutral_notice(self):
        route = "docs/sales/fixture.html"
        source_page = self.write(route, '<title>Mock seed</title><script>const seed=["fixture"]</script>')
        self.write("sitemap.xml", f"<urlset><url><loc>https://praia.digital/{route}</loc></url></urlset>")
        holds = {route_fingerprint(route): git_blob_fingerprint(source_page.read_bytes())}

        prepare_stage(self.source, self.stage, reviewed_holds=holds)
        staged_page = self.stage / route
        neutral = staged_page.read_text(encoding="utf-8")
        self.assertIn("<title>Conteúdo indisponível | Praia Digital</title>", neutral)
        self.assertIn("Mock seed", source_page.read_text(encoding="utf-8"))
        transformed = neutral.replace("</head>", '<script src="/shared.js"></script></head>')
        staged_page.write_text(transformed, encoding="utf-8")
        verify_stage(self.stage, reviewed_holds=holds)
        self.assertEqual(staged_page.read_text(encoding="utf-8"), neutral)
        self.assertFalse((self.stage / ".pd-pages-stage-v1").exists())

    def test_verify_rejects_checkout_as_destination(self):
        with self.assertRaisesRegex(ValueError, "requires a prepared stage, not the checkout"):
            verify_stage(self.source)

    def test_verify_blocks_if_a_generator_replaces_the_reviewed_notice(self):
        route = "docs/sales/fixture.html"
        source_page = self.write(route, "<title>Mock seed</title>")
        self.write("sitemap.xml", f"<urlset><url><loc>https://praia.digital/{route}</loc></url></urlset>")
        holds = {route_fingerprint(route): git_blob_fingerprint(source_page.read_bytes())}
        prepare_stage(self.source, self.stage, reviewed_holds=holds)
        (self.stage / route).write_text("<title>Unexpected output</title>", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "hold was lost during the build"):
            verify_stage(self.stage, reviewed_holds=holds)

    def reviewed_index(self, route="docs/fixture-operational.json"):
        file = self.write(route, '{"version":1,"fixture":[]}')
        basename = file.name
        return file, {route_fingerprint(route): (route_fingerprint(basename), git_blob_fingerprint(file.read_bytes()))}

    def test_reviewed_indexes_excluded_but_public_json_is_unchanged(self):
        one, hold_one = self.reviewed_index()
        two, hold_two = self.reviewed_index("docs/sales/second-operation.json")
        good = self.write("apps/public-example.json", '{"public":true}')
        stage_pages(self.source, self.stage, reviewed_indexes={**hold_one, **hold_two})
        for original in (one, two):
            self.assertTrue(original.is_file())
            self.assertFalse((self.stage / original.relative_to(self.source)).exists())
        self.assertEqual((self.stage / good.relative_to(self.source)).read_bytes(), good.read_bytes())

    def maintenance_batch_fixture(self):
        originals = [
            self.write(f"scripts/internal/fixture_internal_tool_{i}.py", f"NUMBER = {i}\n")
            for i in range(3)
        ] + [
            self.write(f"docs/fixture-internal-checklist-{i}.md", f"# Synthetic checklist {i}\n")
            for i in range(4)
        ]
        pins = {
            route_fingerprint(item.relative_to(self.source).as_posix()):
                (route_fingerprint(item.name), git_blob_fingerprint(item.read_bytes()))
            for item in originals
        }
        return originals, pins

    def test_mixed_maintenance_batch_excludes_exactly_seven_and_keeps_checkout(self):
        originals, reviewed = self.maintenance_batch_fixture()
        ordinary = [
            self.write("scripts/fixture_public_tool.py", "PUBLIC = True\n"),
            self.write("docs/fixture-public-instructions.md", "# Public synthetic instructions\n"),
        ]
        initial_bytes = {item: item.read_bytes() for item in originals + ordinary}

        stage_pages(self.source, self.stage, reviewed_indexes=reviewed)

        self.assertEqual(len(reviewed), 7)
        for original in originals:
            self.assertEqual(original.read_bytes(), initial_bytes[original])
            self.assertFalse((self.stage / original.relative_to(self.source)).exists())
        for public in ordinary:
            self.assertEqual((self.stage / public.relative_to(self.source)).read_bytes(),
                             initial_bytes[public])

    def test_exact_runbook_pin_preserves_original_and_neighboring_public_docs(self):
        runbook = self.write("docs/fixture-operation-runbook.md",
                             "# Internal procedure\n\n```sh\npython3 fixture_tool.py\n```\n")
        neighbors = [
            self.write("docs/fixture-operation-runbook-intro.md", "# Public synthetic landing"),
            self.write("docs/fixture-operation-runbooks.md", "# Public synthetic index"),
        ]
        route = runbook.relative_to(self.source).as_posix()
        original = runbook.read_bytes()
        reviewed = {
            route_fingerprint(route): (route_fingerprint(runbook.name), git_blob_fingerprint(original))
        }

        stage_pages(self.source, self.stage, reviewed_indexes=reviewed)

        self.assertEqual(runbook.read_bytes(), original)
        self.assertFalse((self.stage / route).exists())
        for public in neighbors:
            self.assertEqual((self.stage / public.relative_to(self.source)).read_bytes(),
                             public.read_bytes())

    def test_exact_runbook_guard_refuses_drift_or_generated_link(self):
        route = "docs/fixture-operations-runbook.md"
        runbook = self.write(route, "# Reviewed operational synthetic Markdown")
        original = runbook.read_bytes()
        reviewed = {
            route_fingerprint(route): (route_fingerprint(runbook.name), git_blob_fingerprint(original))
        }
        runbook.write_text("# Changed synthetic source", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "operational file changed since privacy review"):
            prepare_stage(self.source, self.stage, reviewed_indexes=reviewed)
        self.assertFalse(self.stage.exists())

        runbook.write_bytes(original)
        prepare_stage(self.source, self.stage, reviewed_indexes=reviewed)
        (self.stage / "index.html").write_text(f'<a href="/{route}">Synthetic link</a>', encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "reference a reviewed operational file"):
            verify_stage(self.stage, reviewed_indexes=reviewed)

    def test_mixed_maintenance_batch_fails_on_either_suffix_drift(self):
        originals, reviewed = self.maintenance_batch_fixture()
        for i, original in enumerate([originals[0], originals[-1]]):
            with self.subTest(suffix=original.suffix):
                previous = original.read_bytes()
                revised = b"synthetic unreviewed change\n"
                original.write_bytes(revised)
                destination = self.workspace / f"staged-drift-{i}"
                try:
                    with self.assertRaisesRegex(ValueError, "operational file changed since privacy review"):
                        prepare_stage(self.source, destination, reviewed_indexes=reviewed)
                    self.assertFalse(destination.exists())
                    self.assertEqual(original.read_bytes(), revised)
                finally:
                    original.write_bytes(previous)

    def test_mixed_maintenance_batch_blocks_post_build_reintroduction(self):
        originals, reviewed = self.maintenance_batch_fixture()
        for i, original in enumerate(originals):
            with self.subTest(suffix=original.suffix):
                destination = self.workspace / f"staged-duplicate-{i}"
                prepare_stage(self.source, destination, reviewed_indexes=reviewed)
                relocated = destination / "generated" / original.name
                relocated.parent.mkdir()
                relocated.write_bytes(original.read_bytes())
                with self.assertRaisesRegex(ValueError, "operational file was reintroduced"):
                    verify_stage(destination, reviewed_indexes=reviewed)

    def test_mixed_maintenance_batch_blocks_literal_links_and_module_imports(self):
        originals, reviewed = self.maintenance_batch_fixture()
        script, document = originals[0], originals[-1]
        cases = [
            ("index.html", f'<a href="/scripts/internal/{script.name}">Fixture</a>'),
            ("docs/fixture-ordinary.md", f"- See {document.name}\n"),
            ("module.py", f"import scripts.internal.{script.stem}\n"),
            ("relative.py", f"from . import {script.stem}\n"),
        ]
        for i, (path, body) in enumerate(cases):
            with self.subTest(case=i):
                destination = self.workspace / f"staged-mention-{i}"
                prepare_stage(self.source, destination, reviewed_indexes=reviewed)
                output = destination / path
                output.parent.mkdir(exist_ok=True)
                output.write_text(body, encoding="utf-8")
                with self.assertRaisesRegex(ValueError, "reference a reviewed operational file"):
                    verify_stage(destination, reviewed_indexes=reviewed)

    def reviewed_handler_copies_fixture(self):
        body = "module.exports = function fixtureHandler() { return 200; };\n"
        originals = [
            self.write("api/fixture_bundle_handler.js", body),
            self.write("alternate/functions/fixture_bundle_handler.js", body),
        ]
        pins = {
            route_fingerprint(f.relative_to(self.source).as_posix()):
                (route_fingerprint(f.name), git_blob_fingerprint(f.read_bytes()))
            for f in originals
        }
        return originals, pins

    def test_same_blob_handler_copies_are_excluded_by_distinct_paths_only(self):
        originals, pins = self.reviewed_handler_copies_fixture()
        neighbor = self.write("api/fixture_other_handler.js", "module.exports = () => 204;\n")
        public = self.write("index.html", '<a href="https://fixture.invalid/api/fixture_bundle_handler">Public link</a>')
        checkout_bytes = {file: file.read_bytes() for file in originals + [neighbor, public]}
        self.assertEqual(len(pins), 2)
        self.assertEqual(len(set(pins.values())), 1)

        stage_pages(self.source, self.stage, reviewed_indexes=pins)

        for item in originals:
            self.assertEqual(item.read_bytes(), checkout_bytes[item])
            self.assertFalse((self.stage / item.relative_to(self.source)).exists())
        self.assertEqual((self.stage / neighbor.relative_to(self.source)).read_bytes(),
                         checkout_bytes[neighbor])
        self.assertEqual((self.stage / public.relative_to(self.source)).read_bytes(),
                         checkout_bytes[public])

    def test_handler_path_cannot_be_substituted_by_copy_or_old_blob(self):
        originals, pins = self.reviewed_handler_copies_fixture()
        a, b = originals
        reviewed_body = b.read_bytes()
        b.unlink()
        alias = self.write("unexpected/location/fixture_bundle_handler.js",
                           reviewed_body.decode("utf-8"))
        with self.assertRaisesRegex(ValueError, "reviewed operational file is missing"):
            prepare_stage(self.source, self.stage, reviewed_indexes=pins)
        self.assertFalse(self.stage.exists())
        self.assertEqual(a.read_bytes(), alias.read_bytes())

        for i, item in enumerate(originals):
            b.write_bytes(reviewed_body)
            item.write_bytes(b"module.exports = function stale() { return 500; };\n")
            other = originals[1 - i]
            self.assertEqual(other.read_bytes(), reviewed_body)
            try:
                with self.subTest(copy=i), self.assertRaisesRegex(
                    ValueError, "operational file changed since privacy review"
                ):
                    prepare_stage(self.source, self.stage, reviewed_indexes=pins)
                self.assertFalse(self.stage.exists())
            finally:
                item.write_bytes(reviewed_body)

    def test_post_build_cannot_reintroduce_or_reference_a_handler_copy(self):
        originals, pins = self.reviewed_handler_copies_fixture()
        first = originals[0]
        rel = first.relative_to(self.source).as_posix()
        fixtures = [
            ("generated/" + first.name, first.read_text(encoding="utf-8"), "file was reintroduced"),
            ("index.html", f'<a href="/{rel}">Fixture</a>', "reference a reviewed"),
            ("asset.js", f'import handler from "./{rel}";', "reference a reviewed"),
            ("runtime.js", f'const handler = require("./api/{first.stem}");', "reference a reviewed"),
            ("docs/fixture.md", f"- Fixture path: {rel}", "reference a reviewed"),
        ]
        for i, (path, body, error) in enumerate(fixtures):
            with self.subTest(case=i):
                destination = self.workspace / f"staged-handler-{i}"
                prepare_stage(self.source, destination, reviewed_indexes=pins)
                output = destination / path
                output.parent.mkdir(parents=True, exist_ok=True)
                output.write_text(body, encoding="utf-8")
                with self.assertRaisesRegex(ValueError, error):
                    verify_stage(destination, reviewed_indexes=pins)

    def test_commonjs_reference_to_excluded_sales_csv_blocks_publication(self):
        self.write("docs/sales/fixture-only.csv", "name\nfictional\n")
        commonjs = self.write(
            "fixtures/download.cjs", 'module.exports = "/docs/sales/fixture-only.csv";\n',
        )
        with self.assertRaisesRegex(ValueError, "still link to an excluded sales path"):
            stage_pages(self.source, self.stage)
        self.assertTrue(commonjs.is_file())

    def test_commonjs_reference_to_reviewed_operational_json_blocks_publication(self):
        original, reviewed = self.reviewed_index()
        route = original.relative_to(self.source).as_posix()
        self.write("fixtures/data.cjs", f'module.exports = require("../{route}");\n')
        with self.assertRaisesRegex(ValueError, "reference a reviewed operational file"):
            stage_pages(self.source, self.stage, reviewed_indexes=reviewed)

    def test_commonjs_without_restricted_references_is_preserved(self):
        self.write("fixtures/public-example.json", '{"public": true}')
        commonjs = self.write(
            "fixtures/public-example.cjs", 'module.exports = require("./public-example.json");\n',
        )
        original = commonjs.read_bytes()
        stage_pages(self.source, self.stage)
        self.assertEqual(commonjs.read_bytes(), original)
        self.assertEqual(
            (self.stage / commonjs.relative_to(self.source)).read_bytes(), original,
        )

    def test_operational_index_drift_prevents_staging(self):
        original, reviewed = self.reviewed_index()
        original.write_text('{"version":2}', encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "operational file changed since privacy review"):
            prepare_stage(self.source, self.stage, reviewed_indexes=reviewed)
        self.assertFalse(self.stage.exists())

    def test_after_generators_block_public_links_imports_and_dynamic_literals(self):
        _, reviewed = self.reviewed_index()
        variants = [
            ("index.html", '<a href="/docs/fixture-operational.json">Example</a>'),
            ("sitemap.xml", '<loc>https://praia.digital/docs/fixture-operational.json</loc>'),
            ("bundle.js", "import config from '/docs/fixture-operational.json';"),
            ("runtime.js", "fetch('/docs/' + 'fixture-' + 'operational.json');"),
            ("attribute.html", '<button data-src="/docs/fixture%2Doperational.json">Load</button>'),
        ]
        for i, (name, payload) in enumerate(variants):
            with self.subTest(kind=name):
                temp = self.workspace / f"stage-index-{i}"
                prepare_stage(self.source, temp, reviewed_indexes=reviewed)
                (temp / name).write_text(payload, encoding="utf-8")
                with self.assertRaisesRegex(ValueError, "reference a reviewed operational file"):
                    verify_stage(temp, reviewed_indexes=reviewed)

    def test_post_generator_reintroduction_is_blocked_even_under_another_directory(self):
        _, reviewed = self.reviewed_index()
        prepare_stage(self.source, self.stage, reviewed_indexes=reviewed)
        (self.stage / "fixture-operational.json").write_text('{"fictional":true}', encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "operational file was reintroduced"):
            verify_stage(self.stage, reviewed_indexes=reviewed)

    def test_reviewed_markdown_is_excluded_without_removing_ordinary_docs(self):
        original = self.write("docs/policy/mock-checklist.md", "# Synthetic internal checklist")
        unrelated = self.write("docs/public-handbook.md", "# Synthetic visitor handbook")
        route = original.relative_to(self.source).as_posix()
        reviewed = {route_fingerprint(route): (route_fingerprint(original.name), git_blob_fingerprint(original.read_bytes()))}
        stage_pages(self.source, self.stage, reviewed_indexes=reviewed)
        self.assertTrue(original.exists())
        self.assertFalse((self.stage / route).exists())
        self.assertEqual((self.stage / unrelated.relative_to(self.source)).read_bytes(), unrelated.read_bytes())

    def test_reviewed_markdown_drift_blocks_initial_stage(self):
        original = self.write("docs/policy/mock-runbook.md", "# Fictional internal runbook")
        route = original.relative_to(self.source).as_posix()
        reviewed = {route_fingerprint(route): (route_fingerprint(original.name), git_blob_fingerprint(original.read_bytes()))}
        original.write_text("# Synthetic changed scope", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "operational file changed since privacy review"):
            prepare_stage(self.source, self.stage, reviewed_indexes=reviewed)
        self.assertFalse(self.stage.exists())

    def test_generator_link_to_reviewed_markdown_keeps_publication_blocked(self):
        original = self.write("docs/policy/mock-audit.md", "# Fictional internal audit")
        route = original.relative_to(self.source).as_posix()
        reviewed = {route_fingerprint(route): (route_fingerprint(original.name), git_blob_fingerprint(original.read_bytes()))}
        prepare_stage(self.source, self.stage, reviewed_indexes=reviewed)
        (self.stage / "index.html").write_text(f'<a href="/{route}">Synthetic audit</a>', encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "reference a reviewed operational file"):
            verify_stage(self.stage, reviewed_indexes=reviewed)

    def test_markdown_mask_preserves_every_unselected_byte(self):
        name = "mock-operations.json"
        token = "docs/policy/" + name
        original = (
            "# Informação pública\r\n".encode()
            + b"- Ficha: `" + token.encode() + b"` mantem seu contexto.\n"
            + b"- [ ] Registrar " + name.encode() + b"; passo inalterado.\r\n"
            + b"- Recurso: " + name.encode() + b"\n"
            + "Rodapé: ação pública intacta.\r\n".encode()
        )
        expected = original.replace(token.encode(), "índice interno não publicado".encode()).replace(
            name.encode(), "índice interno não publicado".encode()
        )
        spans = (
            (2, route_fingerprint(token), "list-inline"),
            (3, route_fingerprint(name), "checklist-text"),
            (4, route_fingerprint(name), "list-text"),
        )
        output = mask_reviewed_markdown_bytes(original, spans, frozenset({route_fingerprint(name)}))
        self.assertEqual(output, expected)

    def test_markdown_mask_rejects_links_code_actions_and_unapproved_spans(self):
        name = b"mock-operations.json"
        protected = frozenset({route_fingerprint(name.decode())})
        samples = [
            b"- [file](" + name + b")\n",
            b"[example]: " + name + b"\n",
            b"```text\n- " + name + b"\n```\n",
            b"- require `" + name + b"`\n",
            b"- safe " + name + b"\n- new " + name + b"\n",
            b"- name removed\n",
        ]
        for sample in samples:
            with self.subTest(sample=sample):
                with self.assertRaisesRegex(ValueError, "publication blocked"):
                    mask_reviewed_markdown_bytes(
                        sample, ((1, route_fingerprint(name.decode()), "list-text"),), protected
                    )

    def test_reviewed_markdown_mask_stage_retains_original_and_validates_new_bytes(self):
        source_index, indexes = self.reviewed_index("docs/placeholder-internal.json")
        doc_name = "docs/example-list.md"
        source = self.write(doc_name, "- Ficha: " + source_index.name + "\n")
        contents = source.read_bytes()
        spans = ((1, route_fingerprint(source_index.name), "list-text"),)
        masks = {route_fingerprint(doc_name): (git_blob_fingerprint(contents), spans)}
        prepare_stage(self.source, self.stage, reviewed_indexes=indexes, reviewed_masks=masks)
        self.assertEqual(source.read_bytes(), contents)
        self.assertEqual((self.stage / doc_name).read_bytes(), "- Ficha: índice interno não publicado\n".encode())
        verify_stage(self.stage, reviewed_indexes=indexes, reviewed_masks=masks)
        self.assertFalse((self.stage / ".pd-reviewed-markdown-masks-v1").exists())

    def test_markdown_mask_blocks_source_or_generator_drift_without_rewriting_original(self):
        source_index, indexes = self.reviewed_index("docs/placeholder-internal.json")
        doc_name = "docs/example-list.md"
        source = self.write(doc_name, "- Ficha: " + source_index.name + "\n")
        original = source.read_bytes()
        spans = ((1, route_fingerprint(source_index.name), "list-text"),)
        masks = {route_fingerprint(doc_name): (git_blob_fingerprint(original), spans)}
        source.write_bytes(original + b"unexpected")
        with self.assertRaisesRegex(ValueError, "Markdown source changed since review"):
            prepare_stage(self.source, self.stage, reviewed_indexes=indexes, reviewed_masks=masks)
        source.write_bytes(original)
        stage_two = self.workspace / "unmodified-source"
        prepare_stage(self.source, stage_two, reviewed_indexes=indexes, reviewed_masks=masks)
        masked_file = stage_two / doc_name
        masked_file.write_bytes(masked_file.read_bytes() + b"generator drift")
        with self.assertRaisesRegex(ValueError, "masked Markdown changed during the build"):
            verify_stage(stage_two, reviewed_indexes=indexes, reviewed_masks=masks)
        self.assertEqual(source.read_bytes(), original)

    def test_exact_administrative_json_in_scripts_is_excluded(self):
        source_index, reviewed = self.reviewed_index("scripts/ops/offline-report.json")
        public = self.write("scripts/ops/public-examples.json", '{"fictional":true}')
        stage_pages(self.source, self.stage, reviewed_indexes=reviewed)
        self.assertTrue(source_index.is_file())
        self.assertFalse((self.stage / source_index.relative_to(self.source)).exists())
        self.assertEqual((self.stage / public.relative_to(self.source)).read_bytes(), public.read_bytes())

    def test_reviewed_script_report_does_not_suppress_tool_dependency(self):
        source_index, reviewed = self.reviewed_index("scripts/ops/offline-report.json")
        tool = self.write("scripts/ops/audit.py", f'output = Path("{source_index.name}")\n')
        prepare_stage(self.source, self.stage, reviewed_indexes=reviewed)
        self.assertTrue((self.stage / tool.relative_to(self.source)).is_file())
        with self.assertRaisesRegex(ValueError, "reference a reviewed operational file"):
            verify_stage(self.stage, reviewed_indexes=reviewed)

    def test_destination_inside_checkout_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "outside the checkout"):
            stage_pages(self.source, self.source / "stage")


if __name__ == "__main__":
    unittest.main()
