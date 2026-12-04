"""Keep the published HTML safe before the local-only module initializes."""
from html.parser import HTMLParser
from pathlib import Path
import unittest
import hashlib
import runpy

ROOT = Path(__file__).resolve().parents[1]


class Markup(HTMLParser):
    def __init__(self, text):
        super().__init__()
        self.tags = []
        self.feed(text)

    def handle_starttag(self, tag, attrs):
        self.tags.append((tag, dict(attrs)))


class OficinaSafetyTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.html = (ROOT / 'apps/oficina-ia-imobiliaria/index.html').read_text()
        cls.tags = Markup(cls.html).tags

    def test_keyboard_bypass_precedes_the_generated_navigation(self):
        transform = runpy.run_path(str(ROOT / 'scripts/build-navigation.py'))['transform']
        header = (ROOT / 'partials/header.html').read_text(encoding='utf-8')
        rendered, included = transform(self.html, header)
        self.assertTrue(included)
        tags = Markup(rendered).tags
        start = next(i for i, (tag, _) in enumerate(tags) if tag == 'body')
        self.assertEqual(tags[start + 1][0], 'a')
        skip = tags[start + 1][1]
        self.assertEqual(skip.get('href'), '#conteudo')
        self.assertIn('pd-skip', skip.get('class', '').split())
        targets = [attrs for tag, attrs in tags
                   if tag == 'main' and attrs.get('id') == 'conteudo']
        self.assertEqual(len(targets), 1)
        self.assertEqual(targets[0].get('tabindex'), '-1')

    def test_forms_cannot_fall_back_to_get_or_post(self):
        forms = [attrs for tag, attrs in self.tags if tag == 'form']
        self.assertEqual({form['id'] for form in forms}, {'listing', 'followup'})
        for form in forms:
            self.assertEqual(form.get('method'), 'dialog')
        for _, attrs in self.tags:
            self.assertNotIn('formaction', attrs)
            self.assertNotIn('formmethod', attrs)

    def test_every_tool_control_starts_disabled(self):
        controls = [(tag, attrs) for tag, attrs in self.tags
                    if tag in ('input', 'textarea', 'select', 'button')]
        self.assertGreaterEqual(len(controls), 20)
        for tag, attrs in controls:
            with self.subTest(tag=tag, control=attrs.get('name', attrs.get('id'))):
                self.assertIn('disabled', attrs)
                self.assertIn('data-oficina-control', attrs)

    def test_failure_message_and_editorial_fallback_remain_available(self):
        notice = [attrs for _, attrs in self.tags if attrs.get('id') == 'startup-status']
        self.assertEqual(len(notice), 1)
        self.assertNotIn('hidden', notice[0])
        self.assertEqual(notice[0]['role'], 'status')
        self.assertIn('<noscript>', self.html)
        self.assertIn('href="/blog/briefing-imobiliario-para-ia.html"', self.html)

    def test_core_import_url_changes_with_its_content(self):
        app = ROOT / 'apps/oficina-ia-imobiliaria/app.mjs'
        core = app.with_name('core.mjs')
        version = hashlib.sha256(core.read_bytes()).hexdigest()[:12]
        self.assertIn(f"from './core.mjs?v={version}'", app.read_text())

    def test_module_url_changes_with_its_content(self):
        module = ROOT / 'apps/oficina-ia-imobiliaria/app.mjs'
        version = hashlib.sha256(module.read_bytes()).hexdigest()[:12]
        scripts = [attrs for tag, attrs in self.tags if tag == 'script' and attrs.get('type') == 'module']
        self.assertEqual([script.get('src') for script in scripts], [f'./app.mjs?v={version}'])


if __name__ == '__main__':
    unittest.main()
