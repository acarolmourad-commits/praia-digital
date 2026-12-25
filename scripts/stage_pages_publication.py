#!/usr/bin/env python3
"""Stage Pages without sales CSVs or sales backup trees; never read excluded files."""
from __future__ import annotations

import argparse
import ast
import hashlib
import json
from collections import Counter
from html.parser import HTMLParser
from pathlib import Path, PurePosixPath
from posixpath import normpath
import re
import shutil
from urllib.parse import quote, unquote, urljoin, urlsplit


PUBLIC_ORIGIN = "https://praia.digital/"
PUBLIC_HOSTS = {"praia.digital", "www.praia.digital"}
LEGACY_PAGES_HOST = "acarolmourad-commits.github.io"
LEGACY_PROJECT_PREFIX = "/praia-digital/"
CODE_SUFFIXES = {".html", ".htm", ".xml", ".css", ".js", ".mjs", ".cjs", ".json"}
LOC_RE = re.compile(r"<loc(?:\s[^>]*)?>([^<]+)</loc>", re.I)
# Also catch explicit references in CSS, scripts and JSON without reading CSVs.
LITERAL_RE = re.compile(r"""["']([^"'\r\n]*(?:backups?|\.csv)[^"'\r\n]*)["']""", re.I)


def excluded_sales_path(relative: PurePosixPath) -> bool:
    parts = relative.parts
    return parts[:3] == ("docs", "sales", "backups") or (
        parts[:2] == ("docs", "sales") and relative.suffix.lower() == ".csv"
    ) or (
        len(parts) >= 4 and parts[0] == "backups" and parts[2:4] == ("docs", "sales")
    )


class HTMLLinks(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.hrefs: list[str] = []
        self.url_refs: list[tuple[str, str, str]] = []
        self.runtime_chunks: list[tuple[str, str]] = []
        self.data_values: list[str] = []
        self.visible_chunks: list[str] = []
        self.comments: list[str] = []
        self.runtime_tag: str | None = None
        self.runtime_kind: str | None = None
        self.base: str | None = None

    def handle_starttag(self, tag, attrs) -> None:
        if tag in {"script", "style"}:
            self.runtime_tag = tag
            media = (dict(attrs).get("type") or "").strip().lower()
            self.runtime_kind = (
                "style" if tag == "style" else
                "schema-json" if media == "application/ld+json" else
                "inline-json" if media in {"application/json", "text/json"} else
                "inline-code"
            )
        for key, value in attrs:
            if value and key.startswith("data-"):
                self.data_values.append(value)
            if value and (key.startswith("on") or key == "style"):
                self.runtime_chunks.append(("inline-event" if key.startswith("on") else "style-attribute", value))
            if not value or key not in {"href", "src", "action", "poster", "data"}:
                continue
            if tag == "base" and key == "href":
                self.base = self.base or value
            else:
                self.hrefs.append(value)
                self.url_refs.append((tag, key, value))

    def handle_endtag(self, tag: str) -> None:
        if tag == self.runtime_tag:
            self.runtime_tag = None
            self.runtime_kind = None

    def handle_data(self, data: str) -> None:
        if self.runtime_kind:
            self.runtime_chunks.append((self.runtime_kind, data))
        else:
            self.visible_chunks.append(data)

    def handle_comment(self, data: str) -> None:
        self.comments.append(data)


def same_origin_path(source_path: str, target: str) -> PurePosixPath | None:
    try:
        resolved = urlsplit(urljoin(source_path, target.strip()))
    except ValueError:
        return None
    if resolved.scheme not in {"http", "https"}:
        return None
    path = normpath(unquote(resolved.path))
    if resolved.hostname == LEGACY_PAGES_HOST and path.startswith(LEGACY_PROJECT_PREFIX):
        path = path[len(LEGACY_PROJECT_PREFIX):]
    elif resolved.hostname not in PUBLIC_HOSTS:
        return None
    return PurePosixPath(path.lstrip("/"))


def reference_excluded(source_path: str, target: str) -> bool:
    path = same_origin_path(source_path, target)
    return path is not None and excluded_sales_path(path)


class NeutralizeSalesAnchors(HTMLParser):
    """Replace only links to excluded files; retain surrounding HTML byte for byte."""
    NOTICE = '<span lang="pt-BR">Arquivo indisponível para download.</span>'

    def __init__(self, code: str, context: str) -> None:
        super().__init__()
        self.code = code
        self.context = context
        self.line_offsets = [0, *(m.end() for m in re.finditer("\\n", code))]
        self.begin: int | None = None
        self.edits: list[tuple[int, int]] = []

    def source_offset(self) -> int:
        row, col = self.getpos()
        return self.line_offsets[row - 1] + col

    def handle_starttag(self, tag, attrs) -> None:
        if tag != "a":
            return
        if self.begin is not None:
            raise ValueError("Nested anchors prevent safe public link neutralization.")
        targets = [value for key, value in attrs if key == "href" and value]
        if any(reference_excluded(self.context, target) for target in targets):
            self.begin = self.source_offset()

    def handle_startendtag(self, tag, attrs) -> None:
        # An invalid self-closing anchor with a restricted href is rejected by the guard.
        return

    def handle_endtag(self, tag: str) -> None:
        if tag != "a" or self.begin is None:
            return
        end = self.code.find(">", self.source_offset())
        if end < 0:
            raise ValueError("Missing closing anchor prevents safe public link neutralization.")
        self.edits.append((self.begin, end + 1))
        self.begin = None

    def result(self) -> str:
        self.feed(self.code)
        self.close()
        if self.begin is not None:
            raise ValueError("Unclosed anchor prevents safe public link neutralization.")
        code = self.code
        for start, end in reversed(self.edits):
            code = code[:start] + self.NOTICE + code[end:]
        return code


def neutralize_sales_anchors(stage: Path) -> int:
    total = 0
    for file in stage.rglob("*"):
        relative = file.relative_to(stage)
        if file.suffix.lower() not in {".html", ".htm"} or file.is_symlink() or not file.is_file():
            continue
        if any(part.startswith(".") for part in relative.parts):
            continue
        original = file.read_bytes()
        code = original.decode("utf-8", errors="surrogateescape")
        if "backup" not in code.lower() and ".csv" not in code.lower() and "%" not in code and "+" not in code:
            continue
        context = urljoin(PUBLIC_ORIGIN, relative.as_posix())
        links = HTMLLinks()
        links.feed(code)
        if links.base:
            context = urljoin(context, links.base)
        rewriter = NeutralizeSalesAnchors(code, context)
        updated = rewriter.result()
        if rewriter.edits:
            file.write_bytes(updated.encode("utf-8", errors="surrogateescape"))
            total += len(rewriter.edits)
    return total


def publication_entrypoints(stage: Path) -> tuple[set[PurePosixPath], set[PurePosixPath]]:
    """Confirm direct public navigation and asset references, not absence of all inbound links."""
    def as_file(path: PurePosixPath) -> PurePosixPath:
        return path / "index.html" if (stage / path).is_dir() else path

    known = {PurePosixPath("index.html")}
    for file in stage.glob("sitemap*.xml"):
        if file.is_symlink() or not file.is_file():
            continue
        for loc in LOC_RE.findall(file.read_text(encoding="utf-8", errors="replace")):
            candidate = same_origin_path(PUBLIC_ORIGIN, loc)
            if candidate is not None:
                path = as_file(candidate)
                if path.suffix.lower() in {".html", ".htm"}:
                    known.add(path)
    linked = set()
    for relative in known:
        local = stage / relative
        if local.is_symlink() or not local.is_file() or not local.resolve().is_relative_to(stage):
            continue
        parser = HTMLLinks()
        parser.feed(local.read_text(encoding="utf-8", errors="replace"))
        context = urljoin(PUBLIC_ORIGIN, relative.as_posix())
        if parser.base:
            context = urljoin(context, parser.base)
        for target in parser.hrefs:
            path = same_origin_path(context, target)
            if path is not None:
                linked.add(as_file(path))
    return known, linked


RUNTIME_SUFFIXES = {".css", ".js", ".mjs", ".json"}
RUNTIME_REF_RE = re.compile(r"""["']([./\w:/@-]+\.(?:css|m?js|json)(?:[?#][^"'\s]*)?)["']""", re.I)


def static_runtime_dependencies(stage: Path, direct: set[PurePosixPath]) -> set[PurePosixPath]:
    """Conservative positive evidence from static code, not proof of no runtime consumer."""
    pending = [path for path in direct if path.suffix.lower() in RUNTIME_SUFFIXES]
    found = set(pending)
    while pending:
        relative = pending.pop()
        code_file = stage / relative
        if code_file.is_symlink() or not code_file.is_file() or not code_file.resolve().is_relative_to(stage):
            continue
        context = urljoin(PUBLIC_ORIGIN, relative.as_posix())
        for ref in RUNTIME_REF_RE.findall(code_file.read_text(encoding="utf-8", errors="replace")):
            for base in (context, PUBLIC_ORIGIN):
                target = same_origin_path(base, ref)
                if target is not None and target.suffix.lower() in RUNTIME_SUFFIXES and target not in found:
                    found.add(target)
                    pending.append(target)
    return found - direct


def reference_family(path: PurePosixPath) -> str:
    parts = path.parts
    if parts == ("index.html",):
        return "home"
    if parts[:2] == ("docs", "sales"):
        return "docs-sales"
    first = parts[0]
    if first in {"apps", "blog", "servicos", "docs", "backups", "engine", "scripts", "tests"}:
        return first
    return "root-other" if len(parts) == 1 else "other-section"


NODE_FS = re.compile(r"""(?:from|require\s*\()\s*["'](?:node:)?(?:fs(?:/promises)?|child_process)["']""")
NODE_CLI = re.compile(r"\b(?:process\.argv|require\.main|node:process)\b")
ADMIN_INDEX_KEYS = {"internal", "private", "audit", "manifests", "batch", "batches", "generated_at", "run_id", "checklist", "pipeline"}


def source_marker(suffix: str, code: str) -> str:
    if suffix in {".js", ".mjs"} and NODE_FS.search(code) and NODE_CLI.search(code):
        return "node-cli-markers"
    if suffix == ".json":
        try:
            metadata = json.loads(code)
        except ValueError:
            return "json-format-unclassified"
        if isinstance(metadata, dict) and ADMIN_INDEX_KEYS.intersection(metadata):
            return "json-index-markers"
        return "json-markers-inconclusive"
    return "none"


INLINE_PATTERNS = (
    ("direct-window-open", r"\bwindow\.open\s*\(\s*$"),
    ("direct-request", r"\b(?:fetch|axios\.(?:get|post))\s*\(\s*$"),
    ("location-assignment", r"\b(?:window\.)?location(?:\.href)?\s*=\s*$"),
    ("href-assignment", r"\.href\s*=\s*$"),
    ("href-attribute", r"""\.setAttribute\s*\(\s*["']href["']\s*,\s*$"""),
    ("url-record", r"""\b(?:url|href|src|file|path|csv|download|csvUrl|downloadUrl)["']?\s*:\s*$"""),
    ("variable-assignment", r"\b(?:const|let|var)\s+[$\w]+\s*=\s*$"),
)


def inline_usage(context: str, chunk: str) -> set[str]:
    """Return fixed syntactic context labels; never return tokens or snippets."""
    labels = set()
    for literal in LITERAL_RE.finditer(chunk):
        if not reference_excluded(context, literal.group(1)):
            continue
        prefix = chunk[max(0, literal.start() - 100):literal.start()]
        category = next((label for label, pattern in INLINE_PATTERNS if re.search(pattern, prefix)), None)
        labels.add(category or "shape-uncertain")
    return labels


def public_reference_summary(stage: Path) -> tuple[int, Counter]:
    """Classify only fixed categories/counts, never log paths, targets or content."""
    total = 0
    counts = Counter()
    known, linked = publication_entrypoints(stage)
    transitive = static_runtime_dependencies(stage, linked)
    all_html_links = set()
    affected = []
    for file in stage.rglob("*"):
        rel = file.relative_to(stage)
        suffix = file.suffix.lower()
        if not file.is_file() or file.is_symlink() or suffix not in CODE_SUFFIXES:
            continue
        if any(part.startswith(".") for part in rel.parts):
            continue
        code = file.read_text(encoding="utf-8", errors="replace")
        text = code.lower()
        structured = suffix in {".html", ".htm", ".xml"}
        if not structured and "backup" not in text and ".csv" not in text:
            continue
        context = urljoin(PUBLIC_ORIGIN, rel.as_posix())
        literals = set(LITERAL_RE.findall(code))
        groups = {}
        embedded_kinds = {}
        if suffix in {".html", ".htm"}:
            links = HTMLLinks()
            links.feed(code)
            for tag, key, value in links.url_refs:
                bucket = "anchor" if tag == "a" and key == "href" else "form-endpoint" if key == "action" else "resource-or-metadata"
                groups.setdefault(bucket, set()).add(value)
            if links.base:
                context = urljoin(context, links.base)
            for _, _, value in links.url_refs:
                local = same_origin_path(context, value)
                if local is not None:
                    all_html_links.add(local / "index.html" if (stage / local).is_dir() else local)
            embedded_kinds = {
                "html-runtime-literal": {ref for _, chunk in links.runtime_chunks for ref in LITERAL_RE.findall(chunk)},
                "html-data-attribute": set(links.data_values) | {ref for chunk in links.data_values for ref in LITERAL_RE.findall(chunk)},
                "html-visible-literal": {ref for chunk in links.visible_chunks for ref in LITERAL_RE.findall(chunk)},
                "html-comment-literal": {ref for chunk in links.comments for ref in LITERAL_RE.findall(chunk)},
            }
        elif suffix == ".xml":
            groups["xml-loc"] = set(LOC_RE.findall(code))
        for parsed_refs in groups.values():
            literals.difference_update(parsed_refs)
        for name, literals_in_kind in embedded_kinds.items():
            groups[name] = literals.intersection(literals_in_kind)
        groups["literal"] = literals.difference(*(embedded_kinds.values()))
        hits = [kind for kind, refs in groups.items() if any(reference_excluded(context, ref) for ref in refs)]
        if hits:
            total += 1
            markers = {}
            if "html-runtime-literal" in hits:
                kinds = set()
                for kind, chunk in links.runtime_chunks:
                    if not any(reference_excluded(context, ref) for ref in LITERAL_RE.findall(chunk)):
                        continue
                    kinds.add(kind)
                    if kind in {"inline-code", "inline-event"}:
                        kinds.update(inline_usage(context, chunk))
                        if re.search(r"\b(?:fetch|axios\.(?:get|post)|XMLHttpRequest)\b", chunk):
                            kinds.add("request-api-markers")
                        if re.search(r"\b(?:download|createObjectURL|window\.open)\b", chunk):
                            kinds.add("download-ui-markers")
                markers["html-runtime-literal"] = "+".join(sorted(kinds))
            affected.append((rel, suffix, hits, source_marker(suffix, code), markers))
    broad_transitive = static_runtime_dependencies(stage, all_html_links)
    for rel, suffix, hits, marker, markers in affected:
        if rel in known:
            scope = "sitemap-or-home"
        elif rel in linked:
            scope = "linked-by-known-page"
        elif rel in transitive:
            scope = "static-runtime-dependency"
        elif rel in all_html_links:
            scope = "linked-by-unlisted-html"
        elif rel in broad_transitive:
            scope = "runtime-from-unlisted-html"
        else:
            scope = "not-in-public-static-graph"
        for kind in hits:
            counts[(reference_family(rel), suffix.lstrip("."), kind, scope, markers.get(kind, marker))] += 1
    return total, counts


# Only two reviewed source versions, identified by exact site-relative location
# and Git blob bytes. Avoid listing their original labels in diagnostics.
# A changed/moved/missing source must receive editorial and privacy review.
STAGE_SENTINEL = ".pd-pages-stage-v1"
REVIEWED_PUBLIC_HOLDS: dict[str, str] = {
    "0c7b7ff54a90cbf7": "ca46873f5a5c5fdcb2f0d7c4a63bc524953a34e4",
    "77702d86f5e56681": "7a22bdaa9ada68f65829106d72cce7d0a54beed7",
}



# Two confirmed operational indexes only: (location, basename, source blob).
# Neither a changed source nor a surviving direct dependency is releasable.
REVIEWED_OPERATIONAL_INDEXES: dict[str, tuple[str, str]] = {
    "3551bc9ce6c68df6": ("ade026ac2faff233", "c417078990fa0595c6cd30b63d8a1aaf72e809ba"),
    "25890ef1b1289082": ("a86aaa7f1f3d547e", "70ce5a421b8890f26ab15f884daaa881ea1fb452"),
}


# Individually reviewed technical audit/checklist documents, not a suffix-wide filter.
REVIEWED_INTERNAL_MARKDOWN: dict[str, tuple[str, str]] = {
    "5fdee410eea87fa0": ("89d1373bf875b1b4", "d4d0b4a87b7e703f517e2e5e28373c5dd8b6858f"),
    "6912e37619582090": ("df614a6e126d81fc", "cda2b40eee3f79bc4aa83098dc0a87f21d70c492"),
}
# One confirmed offline audit report located with its scripts. The producer
# and consumers remain in source; only separately reviewed files are staged out.
REVIEWED_ADMIN_REPORT = {"97afe4df42cf08cf": ("a92bd208ee35dfe1", "e081d47349e9f855ed93c17939b6db1037163a75")}
# Offline maintenance scripts, checklists, and the separately reviewed runbook.
# Keys identify exact source/basename pairs and immutable blobs.
# The working tree remains intact and no extension-wide exclusion is applied.
REVIEWED_INTERNAL_MAINTENANCE: dict[str, tuple[str, str]] = {
    "7a2c39b680d6db7f": ("c0fc5f052fe8e71d", "820799e11876bded605d7a79aec78170320f1d91"),
    "1a09163d6d06d52a": ("b2257b0167210634", "28f1d541afe756a63dc273029f029dd90a676be7"),
    "cd573986e608eaed": ("cfdb857fcf461daf", "a2e867e0ce2fbdd81c2e44a705746f1fb6d74a98"),
    "e3395850e7ab5e31": ("4f96f90f19882463", "f348aadd2b175b130edff7ae058036849305ed4f"),
    "1037e4b1d6144e19": ("56ff6804d5278487", "1e1cb03263a15117ad1cef77a6bc9cb5d6f877af"),
    "1eb3642d1ca9df18": ("df00ba936268df0e", "254164cb7131fe98c5ec282ab2f2660002972c5f"),
    "7a714c3d79610bfa": ("6369600113758150", "faf25b6aa865594ebaf2554b4bbf9065519b3dd0"),
    # Operational runbook; only the staged copy is excluded.
    "b3d455293fb5aa7c": ("a232750864723de2", "005b141c2d86be48513336972dd0f07f53b7da20"),
}
# External hosts still build from the repository. Exclude these two exact
# static copies only from Pages; a shared basename/blob never proves both paths.
REVIEWED_EXTERNAL_HANDLER_COPIES: dict[str, tuple[str, str]] = {
    "8916cb5e6684883f": ("12b6d592384c377a", "3791b242a34292cc4097367db37dc7d0d586daf9"),
    "af508d1f807799ee": ("12b6d592384c377a", "3791b242a34292cc4097367db37dc7d0d586daf9"),
}
# Two offline audits reference restricted exports. Pin both exact sources,
# retain public JSON, and reject drift or any remaining staged dependency.
REVIEWED_OFFLINE_AUDITS: dict[str, tuple[str, str]] = {
    "a12b0fe96bf4383f": ("023f057a6c6385a3", "3affa11f0b932e173323932398049786d455ea6d"),
    "4c70eaaa7d59440c": ("5f59c59df22a930b", "915434355461275a1951ba7f9df5d775b9a6f7c7"),
}
# Offline producer of one of the two audit snapshots. Preserve the checkout
# and check both imports and direct references in the generated Pages tree.
REVIEWED_OFFLINE_PRODUCER = {
    "c116bde1c14922f2": ("39902df0c17b0f47", "7dfd72a926ea30bcca47d32e293084333f553264"),
}
REVIEWED_OPERATIONAL_FILES = (
    REVIEWED_OFFLINE_PRODUCER | REVIEWED_OPERATIONAL_INDEXES | REVIEWED_INTERNAL_MARKDOWN | REVIEWED_ADMIN_REPORT
    | REVIEWED_INTERNAL_MAINTENANCE | REVIEWED_EXTERNAL_HANDLER_COPIES | REVIEWED_OFFLINE_AUDITS
)



# Exact Markdown revisions and reviewed list-token spans; no route or labels here.
# A tuple holds one-based line, complete token identity, and Markdown shape.
REVIEWED_MARKDOWN_MASKS: dict[str, tuple[str, tuple[tuple[int, str, str], ...]]] = {
    "876491d7cee29362": ("dd3dced8cc3d1c7d47590417897339da773aa4ef", ((18, "a86aaa7f1f3d547e", "list-text"),)),
    "922486ea2d15ac8e": ("ccad5524204502d41283c1209a398923c05e7988", ((64, "25890ef1b1289082", "list-inline"), (120, "25890ef1b1289082", "list-inline"),)),
    "609763f3f3e640de": ("089981947fe1946567e042ef68f645822925222a", ((10, "a86aaa7f1f3d547e", "list-text"),)),
    "fa4cd64502efd891": ("1144bc3f985e17c21b47e331db6ad2d264f457ef", ((31, "a86aaa7f1f3d547e", "checklist-text"),)),
}
MASK_SENTINEL = ".pd-reviewed-markdown-masks-v1"
MARKDOWN_MASK_NOTICE = "índice interno não publicado".encode("utf-8")
MARKDOWN_TECH_TOKEN_RE = re.compile(rb"[A-Za-z0-9_./%:-]+\.json\b", re.I)
MARKDOWN_DIRECTIVE_RE = re.compile(
    rb"\b(?:fetch|require|import|curl|wget|download|execute|rode|acesse|baixe|configure|instale|carregue)\b", re.I
)


def markdown_list_token_shape(line: bytes, start: int, end: int) -> str | None:
    """Return a conservative shape, never infer runtime or Markdown link safety."""
    if not re.match(rb"^[-*+]\s+\S", line):
        return None
    checkbox = re.match(rb"^[-*+]\s+\[[ xX]\]\s+", line)
    text_only = line[checkbox.end():] if checkbox else line
    if re.search(rb"[<>\[\]()]|://", text_only):
        return None
    before, after = line[:start], line[end:]
    if MARKDOWN_DIRECTIVE_RE.search(before + after):
        return None
    if (
        not checkbox and before.endswith(b"`") and after.startswith(b"`")
        and not before.endswith(b"``") and not after.startswith(b"``")
        and before.count(b"`") % 2 == 1
    ):
        return "list-inline"
    if b"`" in text_only:
        return None
    return "checklist-text" if checkbox else "list-text"


def mask_reviewed_markdown_bytes(
    original: bytes, spans: tuple[tuple[int, str, str], ...], protected_names: frozenset[str]
) -> bytes:
    actual = []
    offsets = []
    pos = 0
    fence = None
    for number, line in enumerate(original.splitlines(keepends=True), 1):
        marker = re.match(rb"^\s{0,3}(`{3,}|~{3,})", line)
        if marker:
            rule = marker[1]
            if fence is None:
                fence = rule
            elif rule[:1] == fence[:1] and len(rule) >= len(fence):
                fence = None
        for token in MARKDOWN_TECH_TOKEN_RE.finditer(line):
            raw = token[0]
            basename = raw.rsplit(b"/", 1)[-1].decode("ascii")
            if route_fingerprint(basename) not in protected_names:
                continue
            if fence is not None or b":" in raw or b"%" in raw:
                raise ValueError("A reviewed Markdown token has a new format; publication blocked.")
            shape = markdown_list_token_shape(line, token.start(), token.end())
            if shape is None:
                raise ValueError("A reviewed Markdown token is not standalone list text; publication blocked.")
            actual.append((number, route_fingerprint(raw.decode("ascii")), shape))
            offsets.append((pos + token.start(), pos + token.end()))
        pos += len(line)
    if tuple(actual) != spans or not offsets:
        raise ValueError("Reviewed Markdown token identity or count changed; publication blocked.")
    # Build the result from original byte slices. Line endings, Unicode,
    # checklist markers, backticks, and prose outside the spans stay untouched.
    result = []
    cursor = 0
    for start, end in offsets:
        result.extend((original[cursor:start], MARKDOWN_MASK_NOTICE))
        cursor = end
    result.append(original[cursor:])
    return b"".join(result)


def reviewed_markdown_targets(stage: Path, reviewed: dict) -> dict[str, Path]:
    matches: dict[str, Path] = {}
    if not reviewed:
        return matches
    for file in (stage / "docs").rglob("*.md"):
        field = route_fingerprint(file.relative_to(stage).as_posix())
        if field not in reviewed:
            continue
        if field in matches or file.is_symlink() or not file.is_file() or not file.resolve().is_relative_to(stage):
            raise ValueError("A reviewed Markdown path is not an ordinary staged file; publication blocked.")
        matches[field] = file
    if set(matches) != set(reviewed):
        raise ValueError("A reviewed Markdown path is missing; publication blocked.")
    return matches


def mask_reviewed_markdown(stage: Path, reviewed: dict, protected_names: frozenset[str]) -> None:
    if not reviewed:
        return
    targets = reviewed_markdown_targets(stage, reviewed)
    prepared = {}
    count = 0
    for field, file in targets.items():
        expected_blob, spans = reviewed[field]
        contents = file.read_bytes()
        if git_blob_fingerprint(contents) != expected_blob:
            raise ValueError("A reviewed Markdown source changed since review; publication blocked.")
        prepared[field] = mask_reviewed_markdown_bytes(contents, spans, protected_names)
        count += len(spans)
    for field, payload in prepared.items():
        targets[field].write_bytes(payload)
    stamp = stage / MASK_SENTINEL
    if stamp.exists() or stamp.is_symlink():
        raise ValueError("An unexpected Markdown staging marker is present; publication blocked.")
    stamp.write_text(json.dumps({k: git_blob_fingerprint(v) for k, v in prepared.items()}), encoding="ascii")
    print(f"Pages staging masked {count} reviewed token span(s) in {len(prepared)} Markdown source(s).")


def verify_markdown_masks(stage: Path, reviewed: dict) -> None:
    if not reviewed:
        return
    stamp = stage / MASK_SENTINEL
    if stamp.is_symlink() or not stamp.is_file():
        raise ValueError("The Markdown staging marker is missing; publication blocked.")
    expected = json.loads(stamp.read_text(encoding="ascii"))
    if not isinstance(expected, dict) or set(expected) != set(reviewed):
        raise ValueError("The Markdown staging marker is invalid; publication blocked.")
    for field, file in reviewed_markdown_targets(stage, reviewed).items():
        if git_blob_fingerprint(file.read_bytes()) != expected[field]:
            raise ValueError("A masked Markdown changed during the build; publication blocked.")
    stamp.unlink()
    print(f"Pages staging rechecked {len(expected)} masked Markdown source(s) byte for byte.")


def locate_reviewed_indexes(source: Path, reviewed: dict[str, tuple[str, str]]) -> set[PurePosixPath]:
    matched: dict[str, PurePosixPath] = {}
    if not reviewed:
        return set()
    files = (
        (file for file in (source / "docs").rglob("*") if file.suffix.lower() != ".js"),
        (source / "scripts").rglob("*.json"), (source / "scripts").rglob("*.py"),
        source.rglob("*.js"),
    )
    for file in (item for group in files for item in group):
        if file.suffix.lower() not in {".json", ".md", ".py", ".js"}:
            continue
        rel = file.relative_to(source)
        key = route_fingerprint(rel.as_posix())
        if key not in reviewed:
            continue
        basename, blob = reviewed[key]
        if key in matched or file.is_symlink() or not file.is_file() or not file.resolve().is_relative_to(source):
            raise ValueError("A reviewed operational file has an unexpected source.")
        if route_fingerprint(rel.name) != basename or git_blob_fingerprint(file.read_bytes()) != blob:
            raise ValueError("A reviewed operational file changed since privacy review; publication blocked.")
        matched[key] = rel
    if set(matched) != set(reviewed):
        raise ValueError("A reviewed operational file is missing; publication blocked.")
    return set(matched.values())


INDEX_TOKEN_RE = re.compile(r"[\w%.-]+\.(?:json|md|py|js)\b", re.I)
STATIC_JOIN_RE = re.compile(r"""(['"\x60])\s*\+\s*(['"\x60])""")
INDEX_REF_SUFFIXES = CODE_SUFFIXES | {".py", ".yml", ".yaml", ".toml", ".txt", ".webmanifest", ".md"}


def summarize_index_referrer(rel: PurePosixPath, code: str, protected: set[str]) -> set[str]:
    """Mechanical reference shapes only; no conclusion about reachability."""
    def token_matches(value: str) -> bool:
        return any(route_fingerprint(name) in protected for name in INDEX_TOKEN_RE.findall(value))

    labels = set()
    if rel.suffix.lower() in {".html", ".htm"}:
        parser = HTMLLinks()
        parser.feed(code)
        for tag, attr, value in parser.url_refs:
            if token_matches(value):
                labels.add("html-anchor" if tag == "a" and attr == "href" else "html-endpoint" if attr == "action" else "html-resource")
        if any(token_matches(chunk) for _, chunk in parser.runtime_chunks):
            labels.add("html-runtime-literal")
        if any(token_matches(chunk) for chunk in parser.comments + parser.visible_chunks):
            labels.add("html-comment-or-text")
    elif rel.suffix.lower() == ".xml" and any(token_matches(loc) for loc in LOC_RE.findall(code)):
        labels.add("xml-loc")

    for token in INDEX_TOKEN_RE.finditer(code):
        if route_fingerprint(token[0]) not in protected:
            continue
        before = code[max(0, token.start() - 180):token.start()]
        if re.search(r"""\b(?:require|import|fetch|open|load|readFile|readFileSync|url)\s*\(\s*['"][^'"\n]*$""", before):
            labels.add("explicit-call-literal")
        elif re.search(r"""\b(?:import|from)\s+['"][^'"\n]*$""", before):
            labels.add("import-literal")
    if token_matches(code):
        if not labels:
            labels.add("structured-literal" if rel.suffix.lower() in {".json", ".yaml", ".yml", ".toml"} else "text-or-code-literal")
    elif token_matches(STATIC_JOIN_RE.sub("", code)):
        labels.add("concatenated-literal")
    return labels or {"unclassified-literal"}


def references_reviewed_python_import(code: str, protected_basenames: set[str]) -> bool:
    """Recognize ordinary static Python imports without loading any module."""
    if not re.search(r"\b(?:from|import)\b", code):
        return False
    try:
        parsed = ast.parse(code)
    except (SyntaxError, ValueError):
        # Malformed or non-Python legacy source still gets its literal scan.
        return False
    for node in ast.walk(parsed):
        names = []
        if isinstance(node, (ast.Import, ast.ImportFrom)):
            names = [item.name for item in node.names if item.name != "*"]
        if isinstance(node, ast.ImportFrom) and node.module:
            names.append(node.module)
        if any(
            route_fingerprint(name.rsplit(".", 1)[-1] + ".py") in protected_basenames
            for name in names
        ):
            return True
    return False


# Node also resolves extensionless relative module specifiers. Do not treat
# extensionless external HTTP endpoint URLs as filenames.
JS_RELATIVE_IMPORT_RE = re.compile(
    r"""\b(?:require\s*\(\s*|import\s*(?:\(\s*)?|from\s+)"""
    r"""(["'])(\.\.?/[A-Za-z0-9_./-]+)\1"""
)


def references_reviewed_js_import(code: str, protected_basenames: set[str]) -> bool:
    for match in JS_RELATIVE_IMPORT_RE.finditer(code):
        basename = PurePosixPath(match[2]).name
        if basename and "." not in basename:
            if route_fingerprint(basename + ".js") in protected_basenames:
                return True
    return False


def verify_reviewed_indexes(stage: Path, reviewed: dict[str, tuple[str, str]]) -> None:
    if not reviewed:
        return
    protected_basename = {fields[0] for fields in reviewed.values()}
    total = 0
    referrers = []
    for file in stage.rglob("*"):
        rel = file.relative_to(stage)
        if route_fingerprint(rel.as_posix()) in reviewed or route_fingerprint(rel.name) in protected_basename:
            raise ValueError("A reviewed operational file was reintroduced in Pages staging.")
        if not file.is_file() or file.is_symlink() or file.suffix.lower() not in INDEX_REF_SUFFIXES:
            continue
        if any(part.startswith(".") for part in rel.parts):
            continue
        code = file.read_text(encoding="utf-8", errors="replace")
        lower = code.lower()
        python_import = rel.suffix.lower() == ".py" and references_reviewed_python_import(
            code, protected_basename,
        )
        js_import = rel.suffix.lower() in {".js", ".mjs"} and references_reviewed_js_import(
            code, protected_basename,
        )
        if not (python_import or js_import) and all(
            ext not in lower for ext in (".json", ".md", ".py", ".js")
        ) and "%" not in code and "+" not in code:
            continue
        # Check bare names as well as paths; concatenated string literals and
        # percent-encoded links are included without logging source or targets.
        decoded = unquote(code)
        literal = any(
            route_fingerprint(name) in protected_basename
            for variant in (decoded, STATIC_JOIN_RE.sub("", decoded))
            for name in INDEX_TOKEN_RE.findall(variant)
        )
        if literal or python_import or js_import:
            total += 1
            labels = summarize_index_referrer(rel, decoded, protected_basename) if literal else set()
            if python_import:
                labels.add("python-import")
            if js_import:
                labels.add("js-module-import")
            referrers.append((rel, labels))
    if total:
        known, linked = publication_entrypoints(stage)
        transitive = static_runtime_dependencies(stage, known | linked)
        counts = Counter()
        for rel, labels in referrers:
            scope = (
                "sitemap-or-home" if rel in known else
                "linked-by-known-entrypoint" if rel in linked else
                "static-asset-dependency" if rel in transitive else
                "no-static-link-from-known-entrypoints"
            )
            for label in labels:
                counts[(reference_family(rel), rel.suffix.lower().lstrip("."), label, scope)] += 1
        print("Reviewed operational file reference shapes (family/type/shape/static-scope/count; groups may overlap):")
        for (family, suffix, label, scope), count in sorted(counts.items()):
            print(f"  {family}/{suffix}/{label}/{scope}: {count}")
        raise ValueError(f"{total} staged source file(s) reference a reviewed operational file; publication blocked.")
    print("Pages staging verified no remaining direct code references to reviewed operational files.")


def route_fingerprint(route: str) -> str:
    """Stable location identifier; the separate blob identity enforces source drift."""
    value = 14695981039346656037
    for byte in route.encode("utf-8"):
        value = ((value ^ byte) * 1099511628211) & ((1 << 64) - 1)
    return f"{value:016x}"


def git_blob_fingerprint(data: bytes) -> str:
    # GitHub's current repository object IDs use the Git SHA-1 blob format.
    return hashlib.sha1(b"blob " + str(len(data)).encode("ascii") + b"\0" + data, usedforsecurity=False).hexdigest()


def temporary_public_page(relative: PurePosixPath) -> str:
    canonical = PUBLIC_ORIGIN + quote(relative.as_posix(), safe="/")
    return f"""<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Conteúdo indisponível | Praia Digital</title>
<meta name="pd-reviewed-public-hold" content="1">
<link rel="canonical" href="{canonical}">
<style>
body {{ margin: 0; color: #13283a; background: #f5f9fb; font: 1rem/1.6 system-ui, sans-serif; }}
header, main {{ max-width: 48rem; margin: auto; padding: 1rem 1.25rem; }}
nav {{ display:flex; flex-wrap:wrap; gap: .4rem 1.25rem; }}
a {{ color: #075a72; padding: .25rem 0; }}
a:focus-visible, main:focus-visible {{ outline: 2px solid #075a72; outline-offset: 3px; }}
.skip {{ position: absolute; top: 0; left: .5rem; transform: translateY(-150%); }}
.skip:focus {{ transform: none; background: #fff; }}
</style>
</head>
<body>
<a class="skip" href="#conteudo">Ir para o conteúdo</a>
<header><nav aria-label="Navegação institucional">
<a href="/">Praia Digital</a> <a href="/apps/">Aplicativos</a>
</nav></header>
<main id="conteudo" tabindex="-1">
<h1>Conteúdo indisponível</h1>
<p>Este conteúdo não está disponível no site. Você pode continuar navegando pela Praia Digital ou abrir o guia de aplicativos.</p>
</main>
</body>
</html>
"""


def apply_reviewed_public_holds(stage: Path, reviewed: dict[str, str], *, rebuild: bool = False) -> int:
    if not reviewed:
        return 0
    expected_routes = {}
    for page in (stage / "docs" / "sales").glob("*.html"):
        relative = page.relative_to(stage)
        identifier = route_fingerprint(relative.as_posix())
        if identifier not in reviewed:
            continue
        if identifier in expected_routes or page.is_symlink() or not page.is_file():
            raise ValueError("A reviewed Pages hold has an unexpected route.")
        if rebuild:
            if '<meta name="pd-reviewed-public-hold" content="1">' not in page.read_text(encoding="utf-8"):
                raise ValueError("The reviewed Pages hold was lost during the build; publication blocked.")
        elif git_blob_fingerprint(page.read_bytes()) != reviewed[identifier]:
            raise ValueError("A reviewed Pages hold changed since privacy review; publication blocked.")
        expected_routes[identifier] = (relative, page)
    if set(expected_routes) != set(reviewed):
        raise ValueError("A reviewed Pages hold route is missing; publication blocked.")

    # Preserve the published route and sitemap membership; never change the XML.
    sitemap_paths = {
        same_origin_path(PUBLIC_ORIGIN, loc)
        for sitemap in stage.glob("sitemap*.xml")
        if sitemap.is_file() and not sitemap.is_symlink()
        for loc in LOC_RE.findall(sitemap.read_text(encoding="utf-8", errors="replace"))
    }
    if any(relative not in sitemap_paths for relative, _ in expected_routes.values()):
        raise ValueError("A reviewed Pages hold is missing from the sitemap; publication blocked.")
    for relative, page in expected_routes.values():
        page.write_text(temporary_public_page(relative), encoding="utf-8")
    return len(expected_routes)


def prepare_stage(source: Path, destination: Path, *, reviewed_holds: dict[str, str] | None = None, reviewed_indexes: dict[str, tuple[str, str]] | None = None, reviewed_masks: dict | None = None) -> None:
    source = source.resolve(strict=True)
    destination = destination.resolve()
    if destination.exists() or source.is_relative_to(destination) or destination.is_relative_to(source):
        raise ValueError("Pages staging must be a fresh directory outside the checkout.")
    indexes = locate_reviewed_indexes(source, reviewed_indexes or {})
    def ignore(directory: str, names: list[str]) -> set[str]:
        here = Path(directory).relative_to(source)
        return {
            name for name in names
            if (not here.parts and name in {".git", ".github"})
            or excluded_sales_path(here / name) or (here / name) in indexes
        }

    shutil.copytree(source, destination, symlinks=True, ignore=ignore)
    validate_stage_paths(destination)
    held = apply_reviewed_public_holds(destination, reviewed_holds or {})
    protected_names = frozenset(v[0] for v in (reviewed_indexes or {}).values())
    mask_reviewed_markdown(destination, reviewed_masks or {}, protected_names)
    (destination / STAGE_SENTINEL).write_text("prepared\n", encoding="ascii")
    print(f"Pages staging substituted {held} reviewed route(s) with a neutral public page.")
    print(f"Pages staging excluded {sum(p.suffix.lower() == '.json' for p in indexes)} reviewed operational index(es).")
    print(f"Pages staging excluded {sum(p.suffix.lower() == '.md' for p in indexes)} reviewed internal Markdown source(s).")
    print(f"Pages staging excluded {sum(p.suffix.lower() == '.py' for p in indexes)} reviewed internal Python source(s).")
    print(f"Pages staging excluded {sum(p.suffix.lower() == '.js' for p in indexes)} reviewed static JavaScript copy/copies.")


def validate_stage_paths(destination: Path) -> None:
    if not destination.is_dir():
        raise ValueError("The prepared Pages stage is missing.")
    for path in destination.rglob("*"):
        relative = path.relative_to(destination)
        if excluded_sales_path(relative):
            raise ValueError("A restricted sales path remains in Pages staging.")
        if not path.is_symlink():
            continue
        # upload-pages-artifact dereferences symlinks. Fail if an alias would
        # expose an excluded directory or a checkout parent that contains it.
        resolved = path.resolve()
        if not resolved.is_relative_to(destination) or excluded_sales_path(resolved.relative_to(destination)):
            raise ValueError("A Pages symlink could bypass staging exclusions.")


def verify_stage(destination: Path, *, reviewed_holds: dict[str, str] | None = None, reviewed_indexes: dict[str, tuple[str, str]] | None = None, reviewed_masks: dict | None = None) -> None:
    destination = destination.resolve()
    marker = destination / STAGE_SENTINEL
    if (destination / ".git").exists() or marker.is_symlink() or not marker.is_file() or marker.read_text(encoding="ascii") != "prepared\n":
        raise ValueError("A verified Pages run requires a prepared stage, not the checkout.")
    validate_stage_paths(destination)
    # Generator output is never trusted for held routes. Check the known
    # neutral marker survived, then re-render the standalone public notice.
    held = apply_reviewed_public_holds(destination, reviewed_holds or {}, rebuild=True)
    print(f"Pages staging rechecked {held} reviewed route(s) after public generators.")
    neutralized = neutralize_sales_anchors(destination)
    print(f"Pages staging neutralized {neutralized} link(s) to restricted sales paths.")
    verify_markdown_masks(destination, reviewed_masks or {})
    verify_reviewed_indexes(destination, reviewed_indexes or {})
    count, groups = public_reference_summary(destination)
    if count:
        print("Restricted reference summary (family/type/category/scope/marker/count; groups may overlap):")
        for (family, suffix, kind, scope, marker), total in sorted(groups.items()):
            print(f"  {family}/{suffix}/{kind}/{scope}/{marker}: {total}")
        raise ValueError(f"{count} published source file(s) still link to an excluded sales path.")
    marker.unlink()
    print("Pages staging verified: restricted sales paths are excluded; no public code references matched.")


def stage_pages(source: Path, destination: Path, *, reviewed_holds: dict[str, str] | None = None, reviewed_indexes: dict[str, tuple[str, str]] | None = None, reviewed_masks: dict | None = None) -> None:
    prepare_stage(source, destination, reviewed_holds=reviewed_holds, reviewed_indexes=reviewed_indexes, reviewed_masks=reviewed_masks)
    verify_stage(destination, reviewed_holds=reviewed_holds, reviewed_indexes=reviewed_indexes, reviewed_masks=reviewed_masks)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=Path("."))
    parser.add_argument("--destination", type=Path, required=True)
    parser.add_argument("--phase", choices=("all", "prepare", "verify"), default="all")
    args = parser.parse_args()
    try:
        if args.phase == "prepare":
            prepare_stage(args.source, args.destination, reviewed_holds=REVIEWED_PUBLIC_HOLDS, reviewed_indexes=REVIEWED_OPERATIONAL_FILES, reviewed_masks=REVIEWED_MARKDOWN_MASKS)
        elif args.phase == "verify":
            verify_stage(args.destination, reviewed_holds=REVIEWED_PUBLIC_HOLDS, reviewed_indexes=REVIEWED_OPERATIONAL_FILES, reviewed_masks=REVIEWED_MARKDOWN_MASKS)
        else:
            stage_pages(args.source, args.destination, reviewed_holds=REVIEWED_PUBLIC_HOLDS, reviewed_indexes=REVIEWED_OPERATIONAL_FILES, reviewed_masks=REVIEWED_MARKDOWN_MASKS)
    except ValueError as error:
        parser.exit(1, f"{error}\n")
