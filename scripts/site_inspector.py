#!/usr/bin/env python3
"""Inspect local references; optionally sample public external URLs once a week.

Findings are advisory, not a deployment gate. HTTP results never enter the
legacy internal-link/year issue consumed by Site Fixer. Importing is inert.
"""
import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
import datetime
import ipaddress
import json
import os
from pathlib import Path
import re
import socket
from urllib.error import HTTPError, URLError
from urllib.parse import quote, unquote, urljoin, urlsplit, urlunsplit
import urllib.request
import xml.etree.ElementTree as ET

try:
    from .link_inventory import HOSTS, Links as References
    from .external_link_plan import page_priority, plan_external
except ImportError:  # Direct execution: python scripts/site_inspector.py
    from link_inventory import HOSTS, Links as References
    from external_link_plan import page_priority, plan_external

ROOT = Path(__file__).resolve().parents[1]
ORIGIN = 'https://praia.digital/'
YEAR_RE = re.compile(r'\b(20(?:19|20|21|22|23|24|25))\b')
MAX_EXTERNAL, WORKERS, TIMEOUT = 80, 4, 12
DETAIL_LIMIT = 200


def reference(value, page, base=None):
    """Resolve URL syntax without network access; anchors alone are not checked."""
    value = value.strip()
    if not value or value.startswith('#'):
        return 'ignored', 'empty_or_anchor'
    if '${' in value or '{{' in value or '<%' in value:
        return 'ignored', 'template'
    try:
        origin = urljoin(ORIGIN, quote(page, safe='/'))
        url = urlsplit(urljoin(urljoin(origin, base or ''), value))
        if url.scheme not in ('http', 'https'):
            return 'ignored', 'non_http_scheme'
        if not url.hostname or url.username is not None or url.password is not None:
            return 'ignored', 'invalid_or_credential_url'
        if url.port not in (None, 80, 443):
            return 'ignored', 'nonstandard_port'
        if url.hostname in HOSTS:
            return 'internal', unquote(url.path)
        host = url.hostname.encode('idna').decode('ascii').lower()
        if ':' in host:
            host = '[' + host + ']'
        if url.port is not None and url.port != (443 if url.scheme == 'https' else 80):
            host += ':' + str(url.port)
        normalized = urlunsplit((url.scheme, host, url.path or '/', url.query, ''))
        return 'external', quote(normalized, safe=":/?[]@!$&'()*+,;=%")
    except ValueError:
        return 'ignored', 'invalid_url'


def local_exists(path, root):
    """Offline lookup, including the existing extensionless-page convention."""
    if '\x00' in path or '\\' in path:
        return False
    root = Path(root).resolve()
    target = (root / path.lstrip('/')).resolve()
    if not target.is_relative_to(root):
        return False
    candidates = [target / 'index.html'] if path.endswith('/') else [
        target, Path(str(target) + '.html'), target / 'index.html']
    return any(p.resolve().is_relative_to(root) and p.is_file() for p in candidates)


def sitemap_sources(root):
    """Use only the checkout's root sitemap; membership does not imply HTTP access."""
    try:
        path = (root / 'sitemap.xml').resolve()
        if not path.is_relative_to(root):
            return set(), 'unavailable'
        doc = ET.parse(path).getroot()
    except (OSError, RuntimeError, ET.ParseError):
        return set(), 'unavailable'
    if doc.tag.rsplit('}', 1)[-1] != 'urlset':
        return set(), 'unsupported_format'
    sources = set()
    for url in doc:
        if url.tag.rsplit('}', 1)[-1] != 'url':
            continue
        for loc in url:
            if loc.tag.rsplit('}', 1)[-1] != 'loc':
                continue
            value = (loc.text or '').strip()
            if not value.lower().startswith(('http://', 'https://')):
                continue
            kind, target = reference(value, 'index.html')
            if kind == 'internal':
                sources.add((target + 'index.html' if target.endswith('/') else target).lstrip('/'))
    return sources, 'read'


def scan(root=ROOT, *, telemetry=None):
    root = Path(root).resolve()
    broken, outdated, errors, external = [], [], [], {}
    counts, ignored = Counter(), Counter()
    if telemetry is not None:
        listed_sources, sitemap_status = sitemap_sources(root)
        buckets = {name: [] for name in ('listed_in_sitemap', 'backup_named', 'docs_named', 'other')}
    for page in sorted(root.rglob('*.html')):
        rel = page.relative_to(root).as_posix()
        if any(p.startswith('.') or p == 'node_modules' for p in page.relative_to(root).parts):
            continue
        if rel.startswith('social/'):
            continue
        if not page.resolve().is_relative_to(root):
            errors.append({'page': rel, 'error': 'outside_root'})
            continue
        try:
            text = page.read_text(encoding='utf-8', errors='replace')
        except OSError as exc:
            errors.append({'page': rel, 'error': type(exc).__name__})
            continue
        counts['pages_scanned'] += 1
        parser = References(text)
        page_broken = set()
        for value in parser.links:
            counts['references_extracted'] += 1
            kind, target = reference(value, rel, parser.base)
            if kind == 'ignored':
                ignored[target] += 1
            elif kind == 'external':
                counts['external_references'] += 1
                meta = external.setdefault(target, {'page': rel, 'priority_page': rel,
                                                    'priority': page_priority(rel), 'references': 0})
                meta['references'] += 1
                if page_priority(rel) > meta['priority']:
                    meta.update(priority=page_priority(rel), priority_page=rel)
            else:
                counts['internal_checked'] += 1
                if not local_exists(target, root):
                    if value not in page_broken:
                        broken.append({'page': rel, 'link': value})
                        page_broken.add(value)
                        if telemetry is not None:
                            prefix = rel.split('/', 1)[0]
                            role = ('listed_in_sitemap' if rel in listed_sources
                                    else 'backup_named' if prefix in {'backup', 'backups', 'archive', 'archives'}
                                    else 'docs_named' if prefix == 'docs'
                                    else 'other')
                            buckets[role].append((rel, target))
        # Preserve the legacy year findings, separate from HTTP findings.
        for segment in re.findall(r'>([^<>]+)<', text):
            for match in YEAR_RE.finditer(segment):
                context = segment[max(0, match.start()-40):match.end()+40].strip()
                outdated.append({'page': rel, 'year': match.group(1), 'context': context[:120]})
    if telemetry is not None:
        def totals(rows):
            return {
                'literal_rows': len(rows),
                'normalized_pairs': len(set(rows)),
                'unique_sources': len({source for source, _ in rows}),
                'unique_targets': len({target for _, target in rows}),
            }

        telemetry.update({
            'scope': 'checkout_static',
            'sitemap_status': sitemap_status,
            'deployed_artifact': 'not_compared',
            'internal_http': 'not_run',
            'counts': totals([row for rows in buckets.values() for row in rows]),
            'by_source_class': {role: totals(rows) for role, rows in buckets.items()},
        })
    return counts, ignored, broken, outdated, errors, external


def weekly_sample(urls, day, limit=MAX_EXTERNAL):
    """Rotate batches; full coverage needs ceil(N/limit) stable weeks."""
    urls = sorted(set(urls))
    if not urls:
        return []
    limit = min(MAX_EXTERNAL, max(1, limit))
    batches = (len(urls) + limit - 1) // limit
    week = (day - datetime.date(1970, 1, 5)).days // 7
    start = (week % batches) * limit
    return urls[start:start + limit]


def public_url(url):
    """Reject local/credential URLs, including redirect destinations."""
    parts = urlsplit(url)
    if parts.scheme not in ('http', 'https') or not parts.hostname:
        raise ValueError('unsupported_url')
    if parts.username is not None or parts.password is not None or parts.port not in (None, 80, 443):
        raise ValueError('unsupported_url')
    addresses = socket.getaddrinfo(parts.hostname, parts.port or (443 if parts.scheme == 'https' else 80),
                                   type=socket.SOCK_STREAM)
    if not addresses or any(not ipaddress.ip_address(entry[4][0]).is_global for entry in addresses):
        raise ValueError('non_public_destination')


class PublicRedirects(urllib.request.HTTPRedirectHandler):
    max_redirections = 3

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        public_url(newurl)
        redirected = super().redirect_request(req, fp, code, msg, headers, newurl)
        if redirected is not None and req.get_method() == 'HEAD':
            redirected.method = 'HEAD'
        return redirected


def classify_status(status, redirected=False):
    if status in (404, 410):
        return 'broken'
    if status in (401, 403):
        return 'access_blocked'
    if status == 429:
        return 'rate_limited'
    if status == 408 or status >= 500:
        return 'transient_http'
    if 200 <= status < 300:
        return 'redirect' if redirected else 'ok'
    if 300 <= status < 400:
        return 'redirect'
    return 'review'


def check_external(url):
    result = {'url': url}
    try:
        public_url(url)
        opener = urllib.request.build_opener(PublicRedirects())
        headers = {'User-Agent': 'PraiaDigitalLinkInspector/1.0 (+https://praia.digital/)'}
        for method in ('HEAD', 'GET'):
            try:
                req = urllib.request.Request(url, headers=headers, method=method)
                with opener.open(req, timeout=TIMEOUT) as response:
                    status, final = response.status, response.geturl()
                break  # Do not read the response body.
            except HTTPError as exc:
                status, final = exc.code, exc.geturl()
                if exc.headers and exc.headers.get('Retry-After'):
                    result['retry_after'] = exc.headers.get('Retry-After')[:200]
                exc.close()
                if method == 'HEAD' and status in (405, 501):
                    continue
                break
        result.update(status=status, final_url=final, redirected=final != url,
                      category=classify_status(status, final != url), method=method)
    except ValueError as exc:
        result.update(category='not_checked', reason=str(exc))
    except (URLError, OSError) as exc:
        cause = getattr(exc, 'reason', exc)
        result.update(category='network_error', reason=type(cause).__name__)
    return result


def external_report(urls, enabled, day):
    selected = weekly_sample(urls, day) if enabled else []
    results = []
    if selected:
        with ThreadPoolExecutor(max_workers=WORKERS) as pool:
            results = list(pool.map(check_external, selected))
        for result in results:
            result.update(urls[result['url']])
    checked = sum('status' in result for result in results)
    totals = dict(Counter(result['category'] for result in results))
    return {'enabled': enabled, 'unique_candidates': len(urls), 'selected': len(selected),
            'http_responses': checked, 'pending': len(urls) - len(selected),
            'selected_without_response': len(selected) - checked,
            'max_per_run': MAX_EXTERNAL, 'rotation_week': day.strftime('%G-W%V'),
            'status': 'not_run' if not enabled else ('no_candidates' if not urls else 'sampled'),
            'categories': totals, 'results': results,
            'coverage_note': 'Amostra rotativa; URLs pendentes e sem resposta nao foram validadas. '
                             'Nao verifica JavaScript, formularios, ancoras ou todo o site publicado.'}


def md_section(title, items, fmt):
    if not items:
        return f'### {title}\n\nNenhum problema encontrado. ✅\n'
    lines = [f'### {title} ({len(items)})\n'] + [fmt(it) for it in items[:50]]
    if len(items) > 50:
        lines.append(f'- ... e mais {len(items)-50} ocorrencias')
    return '\n'.join(lines) + '\n'


def issue_body(day, pages, broken, outdated):
    # No external result parameter: Site Fixer only sees legacy findings.
    return (f'## Relatorio de Inspecao — {day}\n\nPaginas inspecionadas: **{pages}**\n\n'
            + md_section('Links internos quebrados', broken,
                         lambda b: f"- `{b['page']}` → link `{b['link']}`")
            + '\n' + md_section('Mencoes a anos anteriores — revisar contexto, sem presumir erro', outdated,
                                lambda o: f"- `{o['page']}` menciona **{o['year']}**: \"...{o['context']}...\"")
            + '\n---\nGerado pelo **site-inspector**. Confirme cada destino e o contexto editorial '
              'antes de corrigir. O relatorio nao autoriza reescrever artigos nem trocar destinos '
              'por suposicao. Resultados HTTP externos ficam somente no artefato e no resumo do job.\n')


def publish_issue(day, pages, broken, outdated):
    token = os.environ.get('GITHUB_TOKEN', '')
    if not token or not (broken or outdated):
        return
    repo = os.environ.get('GITHUB_REPOSITORY', 'acarolmourad-commits/praia-digital')

    def gh(method, path, payload=None):
        req = urllib.request.Request(
            f'https://api.github.com/repos/{repo}{path}',
            data=json.dumps(payload).encode() if payload is not None else None,
            headers={'Authorization': f'Bearer {token}', 'Accept': 'application/vnd.github+json',
                     'Content-Type': 'application/json'}, method=method)
        with urllib.request.urlopen(req, timeout=TIMEOUT) as response:
            return json.loads(response.read() or b'{}')

    issues = gh('GET', '/issues?state=open&labels=site-inspection&per_page=5')
    existing = next((i for i in issues if i['title'].startswith('[Site Inspector]')), None)
    payload = {'title': f'[Site Inspector] Relatorio {day}',
               'body': issue_body(day, pages, broken, outdated)}
    if existing:
        gh('PATCH', f"/issues/{existing['number']}", payload)
        print('ISSUE ATUALIZADA:', existing['number'])
    else:
        payload['labels'] = ['site-inspection']
        created = gh('POST', '/issues', payload)
        print('ISSUE CRIADA:', created['number'])


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=ROOT)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--external', action='store_true', help='Opt-in bounded HTTP sample')
    mode.add_argument('--plan-external', action='store_true', help='Offline batch plan; no HTTP or issue writes')
    parser.add_argument('--external-history', type=Path, help='Explicit version-1 history for offline planning')
    parser.add_argument('--no-publish', action='store_true', help='Do not create/update issues')
    args = parser.parse_args(argv)
    day = datetime.datetime.now(datetime.timezone.utc).date()
    telemetry = {}
    counts, ignored, broken, outdated, errors, urls = scan(args.root, telemetry=telemetry)
    revision = os.environ.get('GITHUB_SHA', '')
    telemetry['checkout_revision'] = revision if re.fullmatch(r'[0-9a-f]{40}', revision) else None
    link_counts = telemetry['counts']
    if args.plan_external:
        history = (json.loads(args.external_history.read_text(encoding='utf-8'))
                   if args.external_history else {'version': 1, 'urls': {}, 'hosts': {}})
        plan = plan_external(urls, history, datetime.datetime.now(datetime.timezone.utc))
        plan['history_source'] = str(args.external_history) if args.external_history else 'explicit_bootstrap'
        plan['read_error_count'] = len(errors)
        plan['inventory_complete'] = not errors and bool(counts['pages_scanned'] and counts['references_extracted'])
        (args.root / 'external_inspection_plan.json').write_text(
            json.dumps(plan, ensure_ascii=False, indent=2), encoding='utf-8')
        print(f"OFFLINE PLAN: {plan['selected']} URLs; no HTTP or issue publication")
        return 0 if plan['inventory_complete'] else 1
    external = external_report(urls, args.external, day)
    coverage_ok = bool(counts['pages_scanned'] and counts['references_extracted']) and not errors
    report = {'date': day.isoformat(), **dict(counts), 'ignored': dict(ignored),
              'broken_links': broken, 'outdated_mentions': outdated[:DETAIL_LIMIT],
              'totals': {'broken': len(broken), 'outdated': len(outdated)},
              'read_errors': errors[:DETAIL_LIMIT], 'read_error_count': len(errors),
              'coverage_ok': coverage_ok, 'external': external,
              'internal_link_telemetry': telemetry,
              'external_links': sorted(urls),
              'coverage': {'internal': 'static href/src including same-host absolute URLs',
                           'external_http_checked': bool(urls) and external['http_responses'] == len(urls),
                           'external_http_mode': 'rotating_sample' if args.external else 'not_run',
                           'external_unique': len(urls), 'fragments_checked': False,
                           'rendered_javascript_checked': False},
              'status': 'needs_review' if broken or outdated else 'static_checks_passed',
              'advisory': True, 'detail_limit': DETAIL_LIMIT,
              'detail_limited_fields': ['outdated_mentions', 'read_errors']}
    (args.root / 'site_inspection_report.json').write_text(
        json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    summary = (f"RESUMO: {counts['pages_scanned']} paginas | {counts['references_extracted']} referencias | "
               f"{len(broken)} links locais para revisao | {len(outdated)} mencoes de anos\n"
               f"Checkout: {link_counts['normalized_pairs']} pares normalizados | "
               f"{link_counts['unique_sources']} origens | {link_counts['unique_targets']} destinos distintos. "
               f"Sitemap: {telemetry['sitemap_status']}; pacote nao comparado e HTTP interno nao executado.\n"
               f"HTTP: {external['status']} | {external['http_responses']} respostas | "
               f"{external['pending']} pendentes | {external['selected_without_response']} selecionadas sem resposta\n"
               f"Categorias HTTP: {json.dumps(external['categories'], ensure_ascii=False)}\n"
               f"Cobertura de leitura: {'completa' if coverage_ok else 'INCOMPLETA'}; "
               'conclusao do job nao significa ausencia de links quebrados.\n')
    print(summary)
    if os.environ.get('GITHUB_STEP_SUMMARY'):
        with open(os.environ['GITHUB_STEP_SUMMARY'], 'a', encoding='utf-8') as handle:
            handle.write('### Site Inspector\n\n' + summary.replace('\n', '\n\n'))
    if not args.no_publish and coverage_ok:
        publish_issue(day, counts['pages_scanned'], broken, outdated)
    return 0 if coverage_ok else 1


if __name__ == '__main__':
    raise SystemExit(main())
