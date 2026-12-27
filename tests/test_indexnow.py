import contextlib
import io
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
import indexnow

class IndexNowTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root=Path(self.tmp.name)
        self.sitemap=self.root/"approved.xml"
        self.reviewed=self.root/"reviewed.json"
        self.sitemap.write_text('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://praia.digital/a</loc><lastmod>2026-12-26</lastmod></url>\n<url>\n<loc>https://praia.digital/b&amp;c</loc>\n</url><url><loc>https://other.example/private</loc></url></urlset>')
    def args(self, reviewed, submit=False):
        self.reviewed.write_text(json.dumps(reviewed))
        return ["--approved-sitemap",str(self.sitemap),"--changed-urls",str(self.reviewed)]+(["--submit"] if submit else [])
    def test_compact_multiline_entities_duplicates(self):
        self.assertEqual(indexnow.select([self.sitemap],["https://praia.digital/a","https://praia.digital/b&c","https://praia.digital/a"]),["https://praia.digital/a","https://praia.digital/b&c"])
    def test_invalid_urls(self):
        for bad in ["http://praia.digital/a","https://other.example/private","https://praia.digital.evil/a","https://praia.digital/a#frag","https://praia.digital/a?x=y","https://praia.digital/a/../b","https://praia.digital/a%ZZ","https://praia.digital/a<loc>","https://praia.digital/missing"]:
            with self.subTest(bad=bad), self.assertRaises(ValueError): indexnow.select([self.sitemap],[bad])
    def test_empty_review(self):
        self.assertEqual(indexnow.main(self.args([])),1)
    @patch("indexnow.urllib.request.urlopen")
    def test_default_dry_run(self, request):
        self.assertEqual(indexnow.main(self.args(["https://praia.digital/a"])),0)
        request.assert_not_called()
    @patch.dict(os.environ,{"INDEXNOW_API_KEY":"test-key-123"})
    @patch("indexnow.urllib.request.urlopen")
    def test_rejection_is_failure(self, request):
        request.side_effect=HTTPError(indexnow.ENDPOINT,400,"bad",None,None)
        self.assertEqual(indexnow.main(self.args(["https://praia.digital/a"],True)),1)
    @patch.dict(os.environ,{"INDEXNOW_API_KEY":"test-key-123"})
    @patch("indexnow.urllib.request.urlopen")
    def test_success_payload(self, request):
        request.return_value.__enter__.return_value.status=200
        self.assertEqual(indexnow.main(self.args(["https://praia.digital/a"],True)),0)
        self.assertEqual(json.loads(request.call_args.args[0].data)["urlList"],["https://praia.digital/a"])
    @patch.dict(os.environ,{"INDEXNOW_API_KEY":""})
    @patch("indexnow.urllib.request.urlopen")
    def test_missing_key_fails_before_request(self, request):
        self.assertEqual(indexnow.main(self.args(["https://praia.digital/a"],True)),1)
        request.assert_not_called()
    @patch.dict(os.environ,{"INDEXNOW_API_KEY":"test-key-123"})
    @patch("indexnow.urllib.request.urlopen")
    def test_pending_validation_is_not_indexing(self, request):
        request.return_value.__enter__.return_value.status=202
        output=io.StringIO()
        with contextlib.redirect_stdout(output):
            self.assertEqual(indexnow.main(self.args(["https://praia.digital/a"],True)),0)
        self.assertIn("key validation pending",output.getvalue())
        self.assertNotIn("test-key-123",output.getvalue())
        request.assert_called_once()

    @patch("indexnow.urllib.request.urlopen")
    def test_bad_xml_and_encoded_control(self, request):
        self.assertRaises(ValueError,indexnow.canonical,"https://praia.digital/a%0D")
        args=self.args(["https://praia.digital/a"],True)
        self.sitemap.write_text("<urlset>")
        errors=io.StringIO()
        with contextlib.redirect_stderr(errors):
            self.assertEqual(indexnow.main(args),1)
        self.assertNotIn("HTTP",errors.getvalue())
        request.assert_not_called()

if __name__=="__main__":
    unittest.main()

