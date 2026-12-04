"""Trust regressions against current public contracts; calculators keep their dedicated suites."""
import json,re,unittest
from pathlib import Path
from html.parser import HTMLParser
ROOT=Path(__file__).resolve().parents[1]
def read(p):return (ROOT/p).read_text()
class Tags(HTMLParser):
 def __init__(self,s):super().__init__();self.tags=[];self.feed(s)
 def handle_starttag(self,t,a):self.tags.append((t,dict(a)))
class TrustStructure(unittest.TestCase):
 def test_current_topic_routes_and_search_are_preserved(self):
  text=read('index.html');tags=Tags(text).tags
  topics=[a['href'] for t,a in tags if t=='a' and 'topic-card' in a.get('class','').split()]
  self.assertEqual(len(topics),8);self.assertEqual(len(set(topics)),8)
  for route in topics:self.assertTrue((ROOT/route.lstrip('/')).is_file())
  form=next(a for t,a in tags if t=='form' and a.get('id')=='smartsearch')
  self.assertEqual(form['action'],'/imoveis.html');self.assertEqual(form['method'],'get')
 def test_institutional_metadata_and_unique_landmarks(self):
  for file in ['sobre.html','metodologia.html','politica-de-privacidade.html','solucoes/hermes-agents.html']:
   with self.subTest(file=file):
    tags=Tags(read(file)).tags;ids=[a['id'] for _,a in tags if 'id' in a]
    self.assertEqual(sum(t=='h1' for t,_ in tags),1);self.assertEqual(sum(t=='main' for t,_ in tags),1)
    self.assertEqual(len(ids),len(set(ids)))
    self.assertEqual([a['href'] for t,a in tags if t=='link' and a.get('rel')=='canonical'],['https://praia.digital/'+file])
 def test_ai_and_privacy_do_not_claim_certainty(self):
  self.assertNotIn('O agente não inventa informações.',read('solucoes/hermes-agents.html'))
  self.assertIn('pode produzir respostas incorretas',read('solucoes/hermes-agents.html'))
  self.assertNotIn('está em conformidade com a Lei Geral',read('politica-de-privacidade.html'))
  self.assertIn('não constitui certificação',read('politica-de-privacidade.html'))
  self.assertIn('Cloudflare',read('politica-de-privacidade.html'))
 def test_current_calculator_routes_and_structured_data(self):
  for slug in ['custo-de-compra','valor-imovel','calculadora-valorizacao','simulador-roi-temporada','comparador-cidades']:
   text=read('apps/'+slug+'/index.html');tags=Tags(text).tags
   with self.subTest(app=slug):
    self.assertEqual([a['href'] for t,a in tags if t=='link' and a.get('rel')=='canonical'],['https://praia.digital/apps/'+slug+'/'])
    for raw in re.findall(r'<script[^>]*type="application/ld\+json"[^>]*>(.*?)</script>',text,re.S):json.loads(raw)
 def test_private_account_identifiers_are_absent(self):
  for file in ['sobre.html','cases.html','metodologia.html','politica-de-privacidade.html']:
   for token in ['routing_number','monthly_estimated_revenue','external_accounts','acct_1','person_1','ba_1']:self.assertNotIn(token,read(file))
