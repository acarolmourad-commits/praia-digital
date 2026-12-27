#!/usr/bin/env python3
"""Notify IndexNow only for individually reviewed, published canonical URLs."""
import argparse
import json
import os
from pathlib import Path
import re
import sys
from urllib.error import HTTPError, URLError
from urllib.parse import unquote, urlsplit
import urllib.request
import xml.etree.ElementTree as ET

HOST = "praia.digital"
ENDPOINT = "https://api.indexnow.org/indexnow"
NS = "{http://www.sitemaps.org/schemas/sitemap/0.9}"

def canonical(url):
    if not isinstance(url, str) or not url.startswith("https://" + HOST + "/"):
        raise ValueError("Only HTTPS praia.digital URLs are permitted")
    if re.search(r"[\s<>\\\"'\x00-\x1f\x7f]", url) or re.search(r"%(?![0-9a-fA-F]{2})", url):
        raise ValueError("Malformed URL")
    parts = urlsplit(url)
    if parts.netloc != HOST or parts.query or parts.fragment or "?" in url or "#" in url:
        raise ValueError("Not a canonical public URL")
    decoded = unquote(parts.path, errors="strict")
    if any(p in (".", "..") for p in decoded.split("/")) or "//" in decoded or "\\" in decoded:
        raise ValueError("Ambiguous URL path")
    if any(ord(c) < 32 or ord(c) == 127 for c in decoded):
        raise ValueError("Invalid control character")
    if any(ord(c) > 127 for c in url):
        raise ValueError("URL must be encoded")
    return url

def approved_urls(paths):
    accepted = set()
    for path in paths:
        root = ET.parse(path).getroot()
        if root.tag not in (NS + "urlset", "urlset"):
            raise ValueError("Expected public urlset (not a sitemap index)")
        ns = NS if root.tag.startswith(NS) else ""
        for el in root.findall(ns + "url/" + ns + "loc"):
            try:
                accepted.add(canonical((el.text or "").strip()))
            except ValueError:
                continue
    return accepted

def select(paths, reviewed):
    allowed = approved_urls(paths)
    if not isinstance(reviewed, list) or not reviewed:
        raise ValueError("Provide a nonempty reviewed JSON array of changed URLs")
    if len(reviewed) > 10000:
        raise ValueError("Review limit is 10,000 explicit URLs")
    selected = []
    seen = set()
    for url in reviewed:
        url = canonical(url)
        if url not in allowed:
            raise ValueError("Reviewed URL absent from approved public sitemap")
        if url not in seen:
            seen.add(url)
            selected.append(url)
    return selected

def notify(urls, key):
    if not re.fullmatch(r"[A-Za-z0-9-]{8,128}", key or ""):
        raise ValueError("INDEXNOW_API_KEY missing or invalid")
    payload = {"host": HOST, "key": key, "keyLocation": f"https://{HOST}/{key}.txt", "urlList": urls}
    req = urllib.request.Request(ENDPOINT, data=json.dumps(payload).encode(),
        headers={"Content-Type":"application/json; charset=utf-8"}, method="POST")
    with urllib.request.urlopen(req, timeout=60) as response:
        if response.status not in (200, 202):
            raise ValueError(f"IndexNow rejected HTTP {response.status}")
        status = "received" if response.status == 200 else "accepted, key validation pending"
        print(f"IndexNow HTTP {response.status}: {len(urls)} URL(s) {status}")

def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--approved-sitemap", action="append", required=True, type=Path)
    parser.add_argument("--changed-urls", type=Path, required=True, help="Reviewed JSON array")
    parser.add_argument("--submit", action="store_true", help="Explicitly submit; default is validation only")
    args = parser.parse_args(argv)
    try:
        selected = select(args.approved_sitemap, json.loads(args.changed_urls.read_text(encoding="utf-8")))
        if args.submit:
            notify(selected, os.environ.get("INDEXNOW_API_KEY"))
        else:
            print(f"Dry run: {len(selected)} approved URLs; nothing sent")
        return 0
    except (ValueError, OSError, ET.ParseError, URLError) as exc:
        # Do not echo URLs, key, HTTP response body or other data into CI logs.
        print(f"IndexNow validation or request failed: {type(exc).__name__}" +
              (f" HTTP {exc.code}" if isinstance(exc, HTTPError) else ""), file=sys.stderr)
        return 1

if __name__ == "__main__":
    raise SystemExit(main())

