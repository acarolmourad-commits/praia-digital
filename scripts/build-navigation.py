#!/usr/bin/env python3
"""Apply the homepage header to public HTML in the Pages artifact, byte-preserving other content."""
import argparse
import json
import re
import xml.etree.ElementTree as ET
from html.parser import HTMLParser
from pathlib import Path

EXCLUDED = {'.git', '.github', '.audit', '.hermes-tmp-idempotency', 'backup', 'backups',
            'admin', 'api', 'backend', 'dashboard', 'dashboards', 'partials', 'templates',
            'tests', 'node_modules', 'uploads', 'csv-lotes-email'}
ASSETS = ('<link rel="stylesheet" href="/assets/css/pd-navigation.css?v=3">\n'
          '<script defer src="/js/pd-navigation.js?v=5"></script>\n')

IA_HEADINGS = {
    'ia/ia-mercado.html': 'IA para Análise de Mercado',
    'ia/ia-captacao.html': 'IA para Captação',
    'ia/ia-investidores.html': 'IA para Investidores',
    'ia/ia-marketing.html': 'IA para Marketing',
    'ia/ia-gestao.html': 'IA para Gestão',
}

def repair_heading(path, text):
    """Restore only known empty IA headings, using existing page titles."""
    title = IA_HEADINGS.get(path)
    if title is None:
        return text
    return re.sub(r'(<h1\b[^>]*>)\s*(?:&gt;|>)?\s*(</h1>)',
                  lambda m: m.group(1) + title + m.group(2),
                  text, count=1, flags=re.I)

def header_for_page(path, header):
    """Use the contact action configured for this page."""
    if path == 'en/tiktok-shop-brazil-implementation.html':
        header = header.replace('<header ', '<header lang="pt-BR" ', 1)
    targets = {
        'ia/marketplaces/tiktok-shop-brasil.html': ('#contato', 'Falar sobre TikTok Shop'),
        'en/tiktok-shop-brazil-implementation.html': ('#contato', 'Falar sobre TikTok Shop'),
        'servicos-ia.html': ('/solicitar-servico.html?servico=Projeto%20personalizado', 'Solicitar proposta'),
        'solicitar-servico.html': ('#brief-form', 'Preencher solicitação'),
        'imoveis/apartamento-vicente-carvalho-ii-saoc-45m2.html': (
            'mailto:comercial@praia.digital?subject=Interesse%3A%20Apartamento%20de%202%20'
            'dormit%C3%B3rios%20no%20Vicente%20de%20Carvalho%20II%20(SAOC)',
            'E-mail da corretora',
        ),
    }
    if path not in targets:
        return header
    href, label = targets[path]
    return header.replace('href="/interesse.html">Falar com especialista</a>',
                          f'href="{href}">{label}</a>')

class Layout(HTMLParser):
    def __init__(self, text):
        super().__init__(convert_charrefs=False)
        self.text = text
        self.lines = [0]
        for match in re.finditer('\n', text):
            self.lines.append(match.end())
        self.stack = []
        self.ranges = []
        self.candidate = None
        self.body_end = None
        self.head_close = None
        self.redirect = False

    def pos(self):
        row, col = self.getpos()
        return self.lines[row - 1] + col

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        start = self.pos()
        end = start + len(self.get_starttag_text())
        classes = set(attrs.get('class', '').split())
        if tag == 'body':
            self.body_end = end
        if tag == 'meta':
            if attrs.get('http-equiv', '').lower() == 'refresh':
                self.redirect = True
            if attrs.get('name') == 'pd-shared-nav':
                self.ranges.append((start, end))
        if tag == 'header' and self.candidate is None:
            top = bool(self.stack and self.stack[-1] == 'body')
            known = bool(classes & {'pd-header', 'pd-nav', 'pd-site-header'})
            if top or known:
                self.candidate = [start, 'header', known or 'pd' in classes]
        elif tag == 'nav' and self.candidate is None and self.stack and self.stack[-1] == 'body' and 'pd-nav' in classes:
            self.candidate = [start, 'nav', True]
        if self.candidate and (tag == 'nav' or classes & {'logo', 'pd-logo', 'pd-site-logo'}):
            self.candidate[2] = True
        if tag not in {'area','base','br','col','embed','hr','img','input','link','meta','param','source','track','wbr'}:
            self.stack.append(tag)

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if self.stack and self.stack[-1] == tag:
            self.stack.pop()

    def handle_endtag(self, tag):
        if tag == 'head':
            self.head_close = self.pos()
        if self.candidate and tag == self.candidate[1]:
            if self.candidate[2]:
                end = self.text.find('>', self.pos()) + 1
                self.ranges.append((self.candidate[0], end))
            self.candidate = None
        if tag in self.stack:
            self.stack = self.stack[:len(self.stack) - 1 - self.stack[::-1].index(tag)]

def preserve_header_intro(fragment):
    """Keep editorial headings, descriptions, forms and scripts from mixed legacy headers."""
    elements = [m.group(0) for m in re.finditer(
        r'<(?P<tag>h[1-6]|p|form|section|article|figure|picture|script|style)\b[^>]*>.*?</(?P=tag)\s*>',
        fragment, flags=re.I | re.S)]
    if not elements:
        return ''
    return ('<div class="pd-preserved-intro" style="max-width:1120px;margin:0 auto;padding:20px">'
            + ''.join(elements) + '</div>')

def transform(text, header):
    parsed = Layout(text)
    parsed.feed(text)
    if parsed.redirect or parsed.body_end is None or parsed.head_close is None:
        return text, False
    for start, end in sorted(parsed.ranges, reverse=True):
        fragment = text[start:end]
        intro = preserve_header_intro(fragment) if re.match(r'<header\b', fragment, re.I) else ''
        text = text[:start] + intro + text[end:]
    # Remove only assets owned by this builder; leave all application scripts/styles intact.
    text = re.sub(r'<link\b[^>]*href[^>]*?/assets/css/pd-navigation\.css[^>]*>\s*', '', text, flags=re.I)
    text = re.sub(r'<script\b[^>]*src[^>]*?/js/pd-navigation\.js[^>]*>\s*</script>\s*', '', text, flags=re.I)
    text = re.sub(r'</head\s*>', lambda m: ASSETS + m.group(), text, count=1, flags=re.I)
    # A leading skip link must remain before the navigation it lets keyboard users bypass.
    text = re.sub(
        r'(<body\b[^>]*>)\s*(?P<skip><a\b[^>]*class=["\'][^"\']*\bskip-link\b[^"\']*["\'][^>]*>.*?</a>\s*)?',
        lambda m: m.group(1) + '\n' + (m.group('skip').rstrip() + '\n' if m.group('skip') else '') + header.rstrip() + '\n',
        text, count=1, flags=re.I | re.S)
    return text, True

MEASUREMENT = '<script defer src="/js/pd-analytics.js?v=1" data-ga="G-5LTCBJJ6Z8"></script>'

def public_paths(root):
    paths = set()
    for name in ('sitemap.xml', 'sitemap-apps.xml'):
        if (root / name).is_file():
            for el in ET.parse(root / name).iterfind('./{*}url/{*}loc'):
                url = (el.text or '').strip()
                if url.startswith('https://praia.digital/'):
                    path = url[len('https://praia.digital/'):]
                    paths.add(path + 'index.html' if not path or path.endswith('/') else path)
    return paths

def add_measurement(text):
    # Only replace our own tag and the known, nonfunctional legacy snippet.
    text = text.replace(MEASUREMENT + '\n', '')
    text = re.sub(r'<script\s+async\s+src=["\x27]https://www\.googletagmanager\.com/gtag/js\?id=(?:GA4_MEASUREMENT_ID|G-X{8,})["\x27]>\s*</script>\s*'
                  r'<script>\s*window\.dataLayer\s*=\s*window\.dataLayer\s*\|\|\s*\[\];\s*'
                  r'function\s+gtag\(\)\s*\{\s*dataLayer\.push\(arguments\);?\s*\}\s*'
                  r'gtag\(\s*["\x27]js["\x27],\s*new Date\(\)\s*\);\s*'
                  r'gtag\(\s*["\x27]config["\x27],\s*["\x27](?:GA4_MEASUREMENT_ID|G-X{8,})["\x27][^;]*\);\s*</script>', '', text)
    if re.search(r'googletagmanager\.com/|google-analytics\.com/analytics\.js|<meta\b[^>]*\bnoindex\b', text, re.I):
        return text
    return re.sub(r'</head\s*>', lambda m: MEASUREMENT + '\n' + m.group(), text, count=1, flags=re.I)

def build(root):
    eligible = public_paths(root)
    header = (root / 'partials/header.html').read_text(encoding='utf-8')
    report = {'included': [], 'skipped': []}
    for path in sorted(root.rglob('*.html')):
        rel = path.relative_to(root)
        if any(part in EXCLUDED or part.startswith('.') for part in rel.parts[:-1]):
            report['skipped'].append(str(rel))
            continue
        text = path.read_text(encoding='utf-8', errors='surrogateescape')
        prepared = repair_heading(rel.as_posix(), text)
        updated, included = transform(prepared, header_for_page(rel.as_posix(), header))
        if included:
            if rel.as_posix() in eligible:
                updated = add_measurement(updated)
            from collections import Counter
            headings = lambda html: Counter(re.findall(r'<h1\b[^>]*>.*?</h1\s*>', html, re.I | re.S))
            if headings(prepared) != headings(updated):
                raise ValueError(f'Navigation build would alter content headings: {rel}')
        if included:
            path.write_text(updated, encoding='utf-8', errors='surrogateescape')
        report['included' if included else 'skipped'].append(str(rel))
    return report

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=Path('.'))
    parser.add_argument('--report', type=Path)
    args = parser.parse_args()
    report = build(args.root)
    if args.report:
        args.report.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    print(f"Navigation applied: {len(report['included'])}; skipped: {len(report['skipped'])}")
