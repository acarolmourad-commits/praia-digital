#!/usr/bin/env python3
"""Stage Pages without sales CSVs or sales backup trees; never read excluded files."""
from __future__ import annotations

import argparse
from collections import Counter
from html.parser import HTMLParser
from pathlib import Path, PurePosixPath
from posixpath import normpath
import re
import shutil
from urllib.parse import unquote, urljoin, urlsplit


PUBLIC_ORIGIN = "https://praia.digital/"
PUBLIC_HOSTS = {"praia.digital", "www.praia.digital"}
LEGACY_PAGES_HOST = "acarolmourad-commits.github.io"
LEGACY_PROJECT_PREFIX = "/praia-digital/"
CODE_SUFFIXES = {".html", ".htm", ".xml", ".css", ".js", ".mjs", ".json"}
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
        self.base: str | None = None

    def handle_starttag(self, tag, attrs) -> None:
        for key, value in attrs:
            if not value or key not in {"href", "src", "action", "poster", "data"}:
                continue
            if tag == "base" and key == "href":
                self.base = self.base or value
            else:
                self.hrefs.append(value)


def reference_excluded(source_path: str, target: str) -> bool:
    try:
        resolved = urlsplit(urljoin(source_path, target.strip()))
    except ValueError:
        return False
    if resolved.scheme not in {"http", "https"}:
        return False
    path = normpath(unquote(resolved.path))
    if resolved.hostname == LEGACY_PAGES_HOST and path.startswith(LEGACY_PROJECT_PREFIX):
        path = path[len(LEGACY_PROJECT_PREFIX):]
    elif resolved.hostname not in PUBLIC_HOSTS:
        return False
    return excluded_sales_path(PurePosixPath(path.lstrip("/")))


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


def public_reference_summary(stage: Path) -> tuple[int, Counter]:
    """Classify only fixed categories/counts, never log paths, targets or content."""
    total = 0
    counts = Counter()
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
        if suffix in {".html", ".htm"}:
            links = HTMLLinks()
            links.feed(code)
            groups["html-url-attribute"] = set(links.hrefs)
            if links.base:
                context = urljoin(context, links.base)
        elif suffix == ".xml":
            groups["xml-loc"] = set(LOC_RE.findall(code))
        for parsed_refs in groups.values():
            literals.difference_update(parsed_refs)
        groups["literal"] = literals
        hits = [kind for kind, refs in groups.items() if any(reference_excluded(context, ref) for ref in refs)]
        if hits:
            total += 1
        for kind in hits:
            counts[(reference_family(rel), suffix.lstrip("."), kind)] += 1
    return total, counts


def stage_pages(source: Path, destination: Path) -> None:
    source = source.resolve(strict=True)
    destination = destination.resolve()
    if destination.exists() or source.is_relative_to(destination) or destination.is_relative_to(source):
        raise ValueError("Pages staging must be a fresh directory outside the checkout.")
    def ignore(directory: str, names: list[str]) -> set[str]:
        here = Path(directory).relative_to(source)
        return {
            name for name in names
            if (not here.parts and name in {".git", ".github"})
            or excluded_sales_path(here / name)
        }

    shutil.copytree(source, destination, symlinks=True, ignore=ignore)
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
    count, groups = public_reference_summary(destination)
    if count:
        print("Restricted reference summary (family/type/category/count; groups may overlap):")
        for (family, suffix, kind), total in sorted(groups.items()):
            print(f"  {family}/{suffix}/{kind}: {total}")
        raise ValueError(f"{count} published source file(s) still link to an excluded sales path.")
    print("Pages staging verified: restricted sales paths are excluded; no public code references matched.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=Path("."))
    parser.add_argument("--destination", type=Path, required=True)
    args = parser.parse_args()
    try:
        stage_pages(args.source, args.destination)
    except ValueError as error:
        parser.exit(1, f"{error}\n")
