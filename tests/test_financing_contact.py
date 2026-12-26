from html.parser import HTMLParser
from pathlib import Path
import sys
import subprocess
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from financing_contact import add_financing_contact
from build_contact_email import build


def page(title='Minha Casa, Minha Vida', head='', content='Texto e calculadora originais'):
    return f'<!doctype html><html><head><title>{title}</title>{head}</head><body><main>{content}</main></body></html>'


class Tags(HTMLParser):
    def __init__(self, source):
        super().__init__()
        self.tags = []
        self.feed(source)

    def handle_starttag(self, tag, attrs):
        self.tags.append((tag, dict(attrs)))


class FinancingContactTest(unittest.TestCase):
    def test_public_financing_pages_and_existing_calculators(self):
        for title, path in [
            ('Minha Casa, Minha Vida', 'blog/mcmv.html'),
            ('Financiamento em Bertioga', 'financiamento-imobiliario-litoral-sp-2026/bertioga.html'),
            ('Carta de crédito imobiliária', 'blog/carta.html'),
            ('Credito Imobiliario', 'blog/credito.html'),
            ('Alugar ou Comprar', 'apps/alugar-ou-comprar/index.html'),
            ('Pré-qualificação de Crédito', 'ferramentas/pre-qualificacao-credito-2026.html'),
        ]:
            with self.subTest(path=path):
                original = page(title)
                out = add_financing_contact(original, Path(path))
                self.assertIn('id="duvidas-financiamento"', out)
                self.assertIn('Texto e calculadora originais', out)
                self.assertEqual(add_financing_contact(out, Path(path)), out)

    def test_no_form_on_redirect_hold_archive_or_unrelated_page(self):
        for path, source in [
            ('backup/financiamento.html', page()),
            ('education/financiamento.html', page()),
            ('blog/redirect.html', page(head='<meta http-equiv="refresh" content="0;url=/">')),
            ('blog/hold.html', page(head='<meta name="robots" content="noindex">')),
            ('blog/praia.html', page('Praias de Bertioga', content='Leia também sobre financiamento')),
            ('blog/credito-locatario.html', page('Risco de crédito do locatário')),
            ('blog/partial.html', '<title>Financiamento</title>'),
        ]:
            with self.subTest(path=path):
                self.assertEqual(add_financing_contact(source, Path(path)), source)

    def test_fields_recipient_accessible_labels_and_safe_origin(self):
        out = add_financing_contact(page('MCMV &amp; moradia'), Path('blog/mcmv.html'))
        tags = Tags(out).tags
        form = next(a for t, a in tags if t == 'form')
        self.assertTrue(form['action'].startswith('mailto:comercial@praia.digital?subject='))
        self.assertIn('data-pd-email-form', form)
        labels = {a['for'] for t, a in tags if t == 'label'}
        for tag, attrs in tags:
            if tag in ('input', 'select', 'textarea') and attrs.get('type') != 'hidden':
                self.assertIn(attrs['id'], labels)
        fields = {a['name']: a for t, a in tags if t in ('input', 'select', 'textarea')}
        self.assertEqual(set(fields), {'assunto', 'city', 'name', 'mensagem', 'source'})
        self.assertEqual(fields['source']['value'], 'https://praia.digital/blog/mcmv.html')
        self.assertIn('required', fields['mensagem'])
        self.assertNotIn('required', fields['name'])
        self.assertEqual(fields['mensagem']['maxlength'], '600')
        self.assertIn('role="status"', out)
        self.assertIn('não envia a solicitação automaticamente', out)
        self.assertIn('não realiza consulta automática', out)

    def test_only_one_handler_and_form_when_email_migration_already_ran(self):
        s = page(content='<script defer src="/js/contact-email-form.js"></script>')
        out = add_financing_contact(s, Path('blog/mcmv.html'))
        self.assertEqual(out.count('src="/js/contact-email-form.js"'), 1)
        self.assertEqual(out.count('data-pd-email-form'), 1)

    def test_legacy_page_with_optional_body_end_tag(self):
        source = page('Financiamento').replace('</main></body></html>', '</main>')
        out = add_financing_contact(source, Path('financiamento.html'))
        self.assertIn('id="duvidas-financiamento"', out)
        self.assertEqual(out.count('src="/js/contact-email-form.js"'), 1)

    def test_existing_package_import_remains_usable(self):
        result = subprocess.run(
            [sys.executable, '-c', 'from scripts.build_contact_email import build, transform'],
            cwd=Path(__file__).resolve().parents[1], capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_build_integration_preserves_unrelated_pages_and_is_repeatable(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / 'blog').mkdir()
            finance = root / 'blog/mcmv.html'
            other = root / 'blog/praia.html'
            finance.write_text(page())
            other.write_text(page('Praias'))
            self.assertEqual(build(root), ['blog/mcmv.html'])
            first = finance.read_bytes()
            self.assertEqual(build(root), [])
            self.assertEqual(finance.read_bytes(), first)
            self.assertEqual(other.read_text(), page('Praias'))


if __name__ == '__main__':
    unittest.main()
