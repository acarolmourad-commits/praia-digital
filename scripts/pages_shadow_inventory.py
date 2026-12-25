#!/usr/bin/env python3
"""Observe a pilot allowlist, not a deploy manifest.

Run from a local Git checkout: python3 scripts/pages_shadow_inventory.py HEAD
Only Git tree metadata and the five tracked sitemap blobs are read by default.
Use --editorial to also read the tracked, reviewed neighborhood-route manifest.
Existing
deployment, routing, asset dependencies, redirects and navigation are neither
exercised nor changed. "Retained" means the exact declared source is a regular
Git blob, not that the page is public or safe to publish. An undeclared source
needs review even if listed in XML. Results are counts, never source paths.
"""

import argparse
from collections import Counter
import json
import os
import re
import subprocess
import sys
from urllib.parse import unquote
import xml.etree.ElementTree as ET


VERSION = 4
EDITORIAL_MANIFEST = "scripts/pages_shadow_editorial_reviewed.json"
EDITORIAL_REVIEW = {
    "schema_version": 1,
    "release_id": "bairros-travessias-pr1286",
    "review_date_brt": "2026-12-18",
    "reviewed_commit": "d2d9a95f2b5799037567c62f0b15eea671ec90cc",
    "source_pr": 1286,
    "source_merge": "fd2408eddc6e04812d3de8c56cd0a7d124de9f44",
    "record_pr": 1299,
    "scope": "shadow_only",
}
SITE_PREFIX = "https://praia.digital"
MAPS = (
    "sitemap.xml", "sitemap-apps.xml", "sitemap-boletim.xml",
    "sitemap-marketplaces.xml", "sitemap-profissionais.xml",
)
NAMESPACE = "{http://www.sitemaps.org/schemas/sitemap/0.9}"
REGULAR = {"100644", "100755"}
OUTCOMES = ("retained", "missing", "held", "unclassified")

# Explicit financed-purchase family, reviewed at 20ec614. CNAME identifies the
# host; the public apps/index.html routes link to the six tools, each tool has a
# same-origin self-canonical, and sitemap-apps.xml corroborates the URLs.
# Source presence is asserted here, not the HTML or dependency graph.
FINANCE_APP_SOURCES = frozenset({
    "apps/index.html",
    "apps/alugar-ou-comprar/index.html",
    "apps/calculadora-consorcio/index.html",
    "apps/calculadora-financiamento/index.html",
    "apps/custo-de-compra/index.html",
    "apps/planejador-entrada/index.html",
    "apps/renda-para-financiar/index.html",
})

# Remaining first-party entries in apps/index.html, reviewed at f443772.
# Each has one same-origin self-canonical and no robots exclusion. These exact
# files are the scope, not the surrounding directory or cross-navigation links.
OTHER_CATALOG_APP_SOURCES = frozenset({
    "apps/calculadora-precificacao-shopee/index.html",
    "apps/calculadora-valorizacao/index.html",
    "apps/checklist-vistoria/index.html",
    "apps/comparador-cidades/index.html",
    "apps/oficina-ia-imobiliaria/index.html",
    "apps/revisor-anuncios/index.html",
    "apps/temporada-ou-anual/index.html",
})

# Namespace/family matches classify only; they never allow a source by type.
ALLOW_BY_TYPE = {
    "page": FINANCE_APP_SOURCES | OTHER_CATALOG_APP_SOURCES | frozenset({
        "index.html", "404.html", "cases.html",
        "apps/valor-imovel/index.html", "apps/relatorio-imovel/index.html",
        "apps/simulador-roi-temporada/index.html",
        "anfitrioes/index.html", "anfitrioes/checklists-anfitrioes.html",
        "anfitrioes/central-priceplabs.html",
        "ferramentas/avaliacao-preco.html",
        "assets/simulador-roi-proprietario.html",
        "servicos/gestao-imoveis.html", "servicos/propaganda-imobiliaria.html",
    }),
    "crawler": frozenset(("robots.txt", *MAPS)),
    "hosting": frozenset(("CNAME", "_redirects")),
}
ALLOW = frozenset().union(*ALLOW_BY_TYPE.values())
FAMILIES = (
    ("commercial_hold", ("docs/sales/", "outreach/", "csv-lotes-email/"), True),
    ("historical_hold", ("backup/",), True),
    ("apps", ("apps/", "ferramentas/", "ferramentas-gratuitas/"), False),
    ("hosts", ("anfitrioes/",), False),
    ("editorial", ("blog/", "guias/", "eventos-litoral-paulista-2026-2027/"), False),
    ("directory", ("cidades/", "bairros/", "imoveis/", "litoral-prime-imoveis/"), False),
    ("education", ("education/", "academy/"), False),
    ("services", ("servicos/",), False),
    ("assets", ("assets/", "img/", "uploads/"), False),
    ("docs", ("docs/",), False),
)
# These are source-presence checks only, not HTTP/HTML assertions.
EXPECT = {
    "home_and_index_alias_source": ("index.html",),
    "custom_404_source": ("404.html",),
    "redirect_config_source": ("_redirects",),
    "finance_app_catalog_and_entry_sources": FINANCE_APP_SOURCES,
    "other_reviewed_catalog_entry_sources": OTHER_CATALOG_APP_SOURCES,
    "reviewed_app_entry_sources": (
        "apps/valor-imovel/index.html", "apps/relatorio-imovel/index.html",
        "apps/simulador-roi-temporada/index.html",
    ),
}


class InventoryError(ValueError):
    """A safe, context-free input error."""


def family(path):
    if path.lower().endswith(".csv"):
        return "commercial_hold", True
    for name, prefixes, hold in FAMILIES:
        if path.startswith(prefixes):
            return name, hold
    return ("root" if "/" not in path else "other"), False


def normalize_location(value):
    """Return (route, reason); route holds the literal path and exact source."""
    if not value:
        return None, "missing_location"
    if not value.startswith(SITE_PREFIX + "/"):
        return None, "noncanonical_origin_or_url_form"
    raw = value[len(SITE_PREFIX):]
    if "?" in raw or "#" in raw:
        return None, "query_or_fragment"
    if re.search(r"\s", raw):
        return None, "literal_whitespace"
    if re.search(r"%((?![a-f0-9]{2})|2f|5c|25)", raw, flags=re.I):
        return None, "ambiguous_percent_encoding"
    try:
        decoded = unquote(raw, encoding="utf-8", errors="strict")
    except UnicodeError:
        return None, "invalid_utf8"
    if any(ord(char) <= 32 or 127 <= ord(char) <= 159 or char in "\\?#%"
           for char in decoded):
        return None, "unsafe_decoded_character"
    if "//" in decoded:
        return None, "empty_path_segment"
    if any(part in {".", ".."} for part in decoded.split("/")):
        return None, "dot_path_segment"
    source = decoded[1:] + ("index.html" if decoded.endswith("/") else "")
    return (raw, source), None


def path_from_location(value):
    """Compatibility helper for callers interested only in the valid route."""
    return normalize_location(value)[0]

def locations(data):
    if not data or len(data) > 52_428_800 or b"\0" in data or re.search(
        br"<!\s*(?:DOCTYPE|ENTITY)", data, re.I
    ):
        raise InventoryError("invalid sitemap XML")
    try:
        root = ET.fromstring(data)
    except ET.ParseError:
        raise InventoryError("invalid sitemap XML") from None
    if root.tag != NAMESPACE + "urlset":
        raise InventoryError("expected sitemap URL set")
    for url in root.findall(NAMESPACE + "url"):
        elements = url.findall(NAMESPACE + "loc")
        yield elements[0].text if len(elements) == 1 and not len(elements[0]) else None


def parse_tree(data, blob_ids=None):
    tree = {}
    for entry in data.split(b"\0"):
        if not entry:
            continue
        metadata, path = entry.split(b"\t", 1)
        mode, kind, oid = metadata.split()
        source = path.decode("utf-8", errors="surrogateescape")
        tree[source] = mode.decode("ascii")
        if blob_ids is not None and kind == b"blob":
            blob_ids[source] = oid.decode("ascii")
    return tree


def outcome(tree, path, reviewed_sources=frozenset()):
    name, hold = family(path)
    if hold:
        return name, "held"
    if tree.get(path) not in REGULAR:
        return name, "missing"
    return name, "retained" if path in ALLOW or path in reviewed_sources else "unclassified"


def reviewed_editorial_sources(data, tree, blob_ids):
    """Verify reviewed rows against the current tree without opening guide blobs."""
    manifest = json.loads(data)
    if not isinstance(manifest, dict) or set(manifest) != {*EDITORIAL_REVIEW, "entries"}:
        raise InventoryError("invalid editorial manifest")
    if any(manifest[key] != expected for key, expected in EDITORIAL_REVIEW.items()):
        raise InventoryError("invalid editorial provenance")
    entries = manifest["entries"]
    if not isinstance(entries, list) or not 1 <= len(entries) <= 25:
        raise InventoryError("invalid editorial batch size")
    checked = set()
    retained = set()
    counts = Counter(reviewed=len(entries), retained=0, missing=0, drifted=0)
    for row in entries:
        if not isinstance(row, dict) or set(row) != {"source", "route", "canonical", "blob"}:
            raise InventoryError("invalid editorial row")
        path, route, canonical, blob = (row[k] for k in ("source", "route", "canonical", "blob"))
        if not all(isinstance(v, str) for v in (path, route, canonical, blob)):
            raise InventoryError("invalid editorial row")
        if (
            not re.fullmatch(r"bairros/(?:[a-z0-9-]+/)*[a-z0-9-]+\.html", path)
            or path.endswith("/index.html")
            or path in ALLOW
            or path in checked
            or route != "/" + path
            or canonical != SITE_PREFIX + route
            or not re.fullmatch(r"[0-9a-f]{40}", blob)
        ):
            raise InventoryError("invalid or duplicate editorial route")
        checked.add(path)
        if tree.get(path) not in REGULAR:
            counts["missing"] += 1
        elif blob_ids.get(path) != blob:
            counts["drifted"] += 1
        else:
            counts["retained"] += 1
            retained.add(path)
    return frozenset(retained), dict(counts)


def report(tree, read_map, reviewed_sources=frozenset(), editorial_counts=None):
    per_family = {
        name: {scope: dict.fromkeys(OUTCOMES, 0) for scope in ("tracked", "sitemap")}
        for name in ("root", "other", "invalid", *(item[0] for item in FAMILIES))
    }
    for path in tree:
        name, status = outcome(tree, path, reviewed_sources)
        # A non-regular object cannot satisfy a declared source.
        if status == "missing" and path not in ALLOW:
            status = "unclassified"
        per_family[name]["tracked"][status] += 1
    for path in ALLOW - tree.keys():
        name, status = outcome(tree, path)
        per_family[name]["tracked"][status] += 1

    seen = {}
    literal_paths = set()
    invalid_reasons = Counter()
    map_counts = []
    for path in MAPS:
        if tree.get(path) not in REGULAR:
            raise InventoryError("tracked sitemap unavailable")
        counts = Counter(entries=0, invalid=0)
        for value in locations(read_map(path)):
            counts["entries"] += 1
            # Record literal same-origin path strings separately from eligibility.
            if value and value.startswith(SITE_PREFIX + "/"):
                literal_paths.add(re.split(r"[?#]", value[len(SITE_PREFIX):], 1)[0])
            pair, reason = normalize_location(value)
            if pair is None:
                counts["invalid"] += 1
                invalid_reasons[reason] += 1
                per_family["invalid"]["sitemap"]["unclassified"] += 1
            else:
                raw, source = pair
                seen[raw] = source
        map_counts.append(dict(counts))
    for source in seen.values():
        name, status = outcome(tree, source, reviewed_sources)
        per_family[name]["sitemap"][status] += 1

    return {
        "version": VERSION,
        **({"reviewed_editorial": editorial_counts} if editorial_counts is not None else {}),
        "sitemaps_in_contract_order": map_counts,
        "invalid_location_occurrences_by_reason": dict(invalid_reasons),
        "distinct_same_origin_literal_paths": len(literal_paths),
        "distinct_valid_literal_paths": len(seen),
        "distinct_mapped_sources": len(set(seen.values())),
        "by_family": per_family,
        "expectation_source_counts": {
            name: {
                "retained": sum(outcome(tree, p)[1] == "retained" for p in paths),
                "missing": sum(outcome(tree, p)[1] != "retained" for p in paths),
            }
            for name, paths in EXPECT.items()
        },
        "allowlist_by_type": {
            name: {status: sum(outcome(tree, p)[1] == status for p in paths)
                   for status in OUTCOMES}
            for name, paths in ALLOW_BY_TYPE.items()
        },
    }


def git(*args):
    return subprocess.run(
        ["git", *args], check=True, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
        env={**os.environ, "GIT_NO_LAZY_FETCH": "1", "GIT_NO_REPLACE_OBJECTS": "1"},
    ).stdout


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("revision", nargs="?", default="HEAD")
    parser.add_argument("--editorial", action="store_true",
                        help="include only blob-matched rows from the reviewed editorial batch")
    args = parser.parse_args(argv)
    try:
        sha = git("rev-parse", "--verify", "--end-of-options", args.revision + "^{commit}").strip()
        if not re.fullmatch(rb"[0-9a-f]{40}|[0-9a-f]{64}", sha):
            raise InventoryError("invalid commit")
        revision = sha.decode("ascii")
        blob_ids = {} if args.editorial else None
        tree = parse_tree(git("ls-tree", "--full-tree", "-rz", revision), blob_ids)

        def read_blob(path):
            return git("cat-file", "blob", revision + ":" + path)

        reviewed_sources, counts = frozenset(), None
        if args.editorial:
            if tree.get(EDITORIAL_MANIFEST) not in REGULAR:
                raise InventoryError("reviewed editorial manifest unavailable")
            reviewed_sources, counts = reviewed_editorial_sources(
                read_blob(EDITORIAL_MANIFEST), tree, blob_ids,
            )
        result = report(tree, read_blob, reviewed_sources, counts)
    except (OSError, subprocess.CalledProcessError, ValueError):
        print("Inventory unavailable: invalid Git tree, sitemap input or reviewed editorial manifest.",
              file=sys.stderr)
        return 1
    print(json.dumps(result, indent=2, sort_keys=True))
    return 0


if __name__ == "__main__":
    sys.exit(main())
