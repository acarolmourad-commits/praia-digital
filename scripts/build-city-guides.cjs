// Static city guides: edit data/city-guides.json, then run this file.
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const data = JSON.parse(fs.readFileSync(path.join(root, 'data/city-guides.json'), 'utf8'));
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const link = (url, text, cls='') => `<a${cls ? ` class="${cls}"` : ''} href="${esc(url)}">${esc(text)}</a>`;
const section = (id, title, body, alt=false) => `<section id="${id}"${alt?' class="alt"':''}><div class="wrap"><h2>${esc(title)}</h2>${body}</div></section>`;
const p = text => `<p class="lead">${esc(text)}</p>`;
function shell(title, description, url, body, schema) {
  return `<!DOCTYPE html>
<html lang="pt-BR"><head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} | Praia Digital</title>
<meta name="description" content="${esc(description)}">
<meta name="robots" content="index, follow"><link rel="canonical" href="https://praia.digital${url}">
<meta property="og:type" content="website"><meta property="og:title" content="${esc(title)} | Praia Digital">
<meta property="og:description" content="${esc(description)}"><meta property="og:url" content="https://praia.digital${url}">
<link rel="stylesheet" href="/assets/css/pd-design-system.css"><link rel="stylesheet" href="/assets/css/city-guides.css">
<script type="application/ld+json">${JSON.stringify(schema).replace(/</g,'\\u003c')}</script>
</head><body>
<a class="skip-link" href="#conteudo">Ir para o conteúdo</a>
<meta name="pd-shared-nav">
<header class="pd"><div class="wrap city-fallback"><a class="logo" href="/">Praia<span>Digital</span></a><nav aria-label="Navegação principal">${link('/cidades/','Cidades')} ${link('/bairros/index.html','Bairros')} ${link('/imoveis.html','Imóveis')}</nav></div></header>
<main id="conteudo">${body}</main>
<footer class="pd"><div class="wrap">${link('/cidades/','Todas as cidades')} · ${link('/politica-editorial.html','Política editorial')} · ${link('/contato.html','Contato')}<p>Praia Digital — guias para pesquisar imóveis no litoral paulista.</p></div></footer>
</body></html>
`;
}
function neighborhoods(c) {
  const hub = `/bairros/${c.slug}/index.html`;
  if (!fs.existsSync(path.join(root, hub))) return p(`Ainda não há guia dedicado de bairros de ${c.name} nesta seção. Use as referências locais e confira o endereço do imóvel nos canais municipais.`);
  // The PR88 curated index is primary; preserve the older municipal hub as a secondary route.
  const map = c.neighborhoodMap;
  const guide = map ? `<p>${esc(map.summary)} ${link(...map.article)}.</p>` : '';
  return guide + p(`Explore os guias já publicados para ${c.name}. Nomes de praias, regiões e bairros podem aparecer juntos; confirme o endereço exato ao comparar imóveis.`)
    + `<div class="actions">${link('/bairros/index.html#'+c.slug,`Explorar bairros de ${c.name}`,'btn')} ${link(hub,`Bairros de ${c.name} em detalhe`,'text-link')}</div>`;
}
function trafficNotice(n) {
  if (!n) return '';
  return `<aside class="card" id="${esc(n.id)}" aria-labelledby="${esc(n.id)}-titulo" style="margin-top:1rem;scroll-margin-top:6rem"><h3 id="${esc(n.id)}-titulo">${esc(n.title)}</h3><p>A programação divulgada para <time datetime="${esc(n.date)}">${esc(n.dateLabel)}</time>, por causa da prova de ciclismo, é a seguinte (horário de Brasília):</p><ul>${n.entries.map(([lead,text])=>`<li><strong>${esc(lead)}</strong>${esc(text)}</li>`).join('')}</ul><p class="src">Aviso válido apenas para ${esc(n.dateLimit)}. Não informa as condições atuais da rodovia. Consulte a ${link(...n.sources[0])} e a ${link(...n.sources[1])} e siga a sinalização no dia.</p></aside>`;
}
function iperoigTrafficNotice(n) {
  if (!n) return '';
  return `<article class="card" id="aviso-iperoig-dezembro-2026" aria-labelledby="aviso-iperoig-titulo"><h3 id="aviso-iperoig-titulo">${esc(n.title)}</h3><p>A Prefeitura informa que a pista no sentido Perequê-Açu fecha em <time datetime="${esc(n.start)}">${esc(n.startLabel)}</time>, com reabertura prevista para <time datetime="${esc(n.end)}">${esc(n.endLabel)}</time> (horário de Brasília). A pista no sentido contrário permanece aberta.</p><p>${esc(n.detour)} ${link(...n.source)}.</p></article>`;
}
function santosOrlaTraffic(n) {
  if (!n) return '';
  return `<article class="card" id="faixa-reversivel-orla" aria-labelledby="faixa-reversivel-orla-titulo"><h3 id="faixa-reversivel-orla-titulo">${esc(n.title)}</h3><p>${esc(n.operation)}</p><p>${esc(n.works)}</p><p>${esc(n.planning)}</p><p class="src">${n.sources.map(source=>link(...source)).join(' · ')}</p></article>`;
}
function accessibleBeachService(service) {
  if (!service) return '';
  return `<article class="card" id="praia-acessivel" aria-labelledby="praia-acessivel-titulo"><h3 id="praia-acessivel-titulo">${esc(service.title)}</h3><p>${esc(service.summary)}</p><p>${esc(service.access)}</p><p>${esc(service.planning)} ${link(...service.source)}.</p></article>`;
}
function historicCenterTour(tour) {
  if (!tour) return '';
  return `<article class="card" id="visitas-centro-historico" aria-labelledby="visitas-centro-historico-titulo"><h3 id="visitas-centro-historico-titulo">${esc(tour.title)}</h3><p>${esc(tour.summary)}</p><p>${esc(tour.help)} ${link(...tour.phone)}. ${esc(tour.planning)} ${link(...tour.source)}.</p></article>`;
}
function ilhaDianaVisit(visit) {
  if (!visit) return '';
  return `<article class="card" id="ilha-diana" aria-labelledby="ilha-diana-titulo"><h3 id="ilha-diana-titulo">${esc(visit.title)}</h3><p>${esc(visit.summary)}</p><p>${esc(visit.access)}</p><p>${link(...visit.source)} · ${link(...visit.pier)}</p></article>`;
}
function localEntrepreneursCatalog(catalog) {
  if (!catalog) return '';
  return `<article class="card" id="o-negocio-delas" aria-labelledby="o-negocio-delas-titulo"><h3 id="o-negocio-delas-titulo">${esc(catalog.title)}</h3><p>${esc(catalog.summary)}</p><p>${link(...catalog.source)}</p></article>`;
}
function itaguareTrail(trail) {
  if (!trail) return '';
  const guidance = trail.groupGuidance;
  const groupAdvice = guidance ? ` ${esc(guidance.before)} ${link(...guidance.park)} ${esc(guidance.after)}` : '';
  const accessAdvice = trail.visitNote ? ` ${esc(trail.visitNote)}` : '';
  return `<article class="card" id="trilha-itaguare" aria-labelledby="trilha-itaguare-titulo"><h3 id="trilha-itaguare-titulo">${esc(trail.title)}</h3><p>${esc(trail.summary)}${groupAdvice}${accessAdvice}</p><p>${link(...trail.source)}</p></article>`;
}
function islandVisitorAccess(visit) {
  if (!visit) return '';
  return `<article class="card" id="ilha-do-cardoso" aria-labelledby="ilha-do-cardoso-titulo"><h3 id="ilha-do-cardoso-titulo">${esc(visit.title)}</h3><p>${esc(visit.access)}</p><p>${esc(visit.planning)}</p><p>${link(...visit.source)}</p></article>`;
}
function highwayAccessNotice(notice, slug) {
  if (!notice?.citySlugs.includes(slug)) return '';
  return `<div id="pedagio-anchieta-imigrantes"><p class="src"><strong>Acesso rodoviário:</strong> ${esc(notice.start)} ${link(...notice.paymentSource)}.</p><p class="src"><strong>Regra de transição:</strong> ${esc(notice.transition)} ${link(...notice.transitionSource)}.</p></div>`;
}
function worksReference(reference, slug) {
  if (!reference?.citySlugs.includes(slug)) return '';
  return `<p class="src">${esc(reference.context)} ${link(...reference.source)}.</p>`;
}
function seasonalEvent(event) {
  if (!event) return '';
  return `<article class="card" id="ilha-verao-2027" aria-labelledby="ilha-verao-2027-titulo"><h3 id="ilha-verao-2027-titulo">${esc(event.title)}</h3><p>${esc(event.summary)}</p><p>${esc(event.show)}</p><p>${esc(event.planning)}</p><p>Fontes: ${link(...event.municipality)} · ${link(...event.artist)}.</p></article>`;
}

function wasteCollectionNotice(notice) {
  if (!notice) return '';
  const date = ([iso, label]) => `<time datetime="${esc(iso)}">${esc(label)}</time>`;
  return `<article class="card" id="coleta-verao-ubatuba" aria-labelledby="coleta-verao-ubatuba-titulo"><h3 id="coleta-verao-ubatuba-titulo">${esc(notice.title)}</h3><p>De ${date(notice.start)} a ${date(notice.end)}, Ubatuba terá operação especial de coleta de lixo comum. Os dias e turnos variam por bairro e rota. Toninhas aparece em mais de uma rota no ${link(...notice.source)}, que não informa a hora de passagem em cada endereço.</p><p>${esc(notice.guidance)}</p></article>`;
}
function propertyTaxNotice(notice) {
  if (!notice) return '';
  return `<article class="card" id="iptu-digital-2027" aria-labelledby="iptu-digital-2027-titulo"><h3 id="iptu-digital-2027-titulo">${esc(notice.title)}</h3><p>${esc(notice.summary)}</p><p>${esc(notice.inPerson)}</p><p>${esc(notice.deadline)}</p><p>Fontes: ${link(...notice.notice)} · ${link(...notice.decree)}.</p></article>`;
}
function visitCheck(c) {
  if (!c.visitChecks?.length) return `<p>${esc(c.check)}</p>`;
  const baseCheck = c.visitChecksAfterCheck ? `<p>${esc(c.check)}</p>` : '';
  return baseCheck + c.visitChecks.map(({label, before, source, after}) =>
    `<p><strong>${esc(label)}:</strong> ${before ? esc(before) + ' ' : ''}${link(...source)}${esc(after)}</p>`
  ).join('');
}
function city(c) {
  const reviewed = c.reviewed || data.reviewed;
  const url = `/cidades/${c.slug}.html`, search = '/imoveis.html?cidade='+encodeURIComponent(c.name);
  const cta = link(search, `Ver imóveis em ${c.name}`, 'btn');
  const faq = [
    [`Em qual região fica ${c.name}?`, `${c.name} integra ${c.region} no recorte regional deste guia. A classificação segue os setores litorâneos apresentados pela Semil.`],
    [`Como consultar imóveis em ${c.name}?`, `Use a busca com o filtro de ${c.name}. Se não houver correspondências no catálogo, a busca informa que nenhum imóvel foi encontrado; isso não significa ausência de imóveis na cidade.`],
    [`Há dados de preço e rentabilidade para ${c.name}?`, 'Este guia não publica uma média verificada de preço, ocupação ou rentabilidade. Compare anúncios semelhantes e despesas do imóvel; simulações dependem dos valores informados e não garantem resultados.']
  ];
  const schema = {'@context':'https://schema.org','@graph':[
    {'@type':'WebPage','@id':'https://praia.digital'+url, url:'https://praia.digital'+url, name:`Guia de ${c.name}`,dateModified:reviewed,about:{'@type':'City',name:c.name,address:{'@type':'PostalAddress',addressLocality:c.name,addressRegion:'SP',addressCountry:'BR'}}},
    {'@type':'BreadcrumbList',itemListElement:[{'@type':'ListItem',position:1,name:'Início',item:'https://praia.digital/'},{'@type':'ListItem',position:2,name:'Cidades',item:'https://praia.digital/cidades/index.html'},{'@type':'ListItem',position:3,name:c.name,item:'https://praia.digital'+url}]},
    {'@type':'FAQPage',mainEntity:faq.map(([q,a])=>({'@type':'Question',name:q,acceptedAnswer:{'@type':'Answer',text:a}}))}
  ]};
  let body = `<div class="pd-hero"><div class="wrap"><nav class="crumb" aria-label="Você está aqui">${link('/','Início')} › ${link('/cidades/','Cidades')} › ${esc(c.name)}</nav><p class="kicker">${esc(c.region)}</p><h1>Imóveis em ${esc(c.name)}</h1><p class="sub">${esc(c.intro)}</p><div class="actions">${cta} ${link('#bairros','Conhecer bairros','btn btn-ghost')}</div></div></div>
<nav class="wrap city-sections" aria-label="Nesta página">${link('#visao-geral','Visão geral')} ${link('#bairros','Bairros')} ${link('#visita','Referências locais')} ${link('#analise','Antes de decidir')} ${link('#fontes','Fontes')}</nav>`;
  body += section('visao-geral',`Como é ${c.name}`,p(c.local)+`<p class="src">Referência territorial: ${link(c.source,c.sourceLabel)}. Consulta em <time datetime="${data.reviewed}">02/11/2026</time>.</p>`);
  body += section('bairros',`Bairros e regiões de ${c.name}`,neighborhoods(c),true);
  const related={bertioga:['/blog/riviera-sao-lourenco-seguranca-infraestrutura-valorizacao-2026.html','Riviera de São Lourenço: infraestrutura e critérios de análise'],'praia-grande':['/blog/estudo-rental-yield-apartamentos-1-2-dormitorios-praia-grande-2026.html','Praia Grande: cenários de locação para apartamentos de 1 e 2 dormitórios']}[c.slug];
  if(related) body += section('leitura','Aprofunde a pesquisa',`<article class="card"><h3>${link(...related)}</h3><p>Conteúdo já publicado e revisado na Praia Digital. Consulte suas fontes e limitações antes de aplicar qualquer cenário ao seu imóvel.</p></article>`);
  body += section('visita',c.slug==='cubatao'?'Paisagem e patrimônio de Cubatão':`Praias e referências locais de ${c.name}`,p(c.visit)+worksReference(data.sp055WorksReference,c.slug)+iperoigTrafficNotice(c.iperoigTrafficNotice)+santosOrlaTraffic(c.santosOrlaTraffic)+(c.visitAgenda?`<p class="src">Para conhecer a programação local, consulte a ${link(...c.visitAgenda)} e confira os comunicados oficiais.</p>`:'')+accessibleBeachService(c.accessibleBeachService)+historicCenterTour(c.historicCenterTour)+ilhaDianaVisit(c.ilhaDianaVisit)+localEntrepreneursCatalog(c.localEntrepreneursCatalog)+itaguareTrail(c.itaguareTrail)+islandVisitorAccess(c.islandVisitorAccess)+highwayAccessNotice(data.accessNotice,c.slug)+seasonalEvent(c.seasonalEvent));
  body += section('analise','Acesso, rotina e pontos de atenção',`<div class="proscons"><div class="pc pos"><h3>Na visita</h3>${visitCheck(c)}</div><div class="pc att"><h3>Na comparação</h3><p>Peça documentos, despesas e informações de conservação do imóvel. Confirme serviços e deslocamentos no endereço, em vez de presumir condições iguais em toda a cidade.</p></div></div>${wasteCollectionNotice(c.wasteCollectionNotice)}${propertyTaxNotice(c.propertyTaxNotice)}${trafficNotice(c.trafficNotice)}`,true);
  body += section('ferramentas',`Ferramentas para pesquisar em ${c.name}`,`<div class="grid g3">${[
    ['/apps/custo-de-compra/','Custos da compra','Organize despesas e confira as alíquotas aplicáveis ao seu caso.'],
    ['/apps/calculadora-financiamento/','Financiamento','Simule parcelas com seus dados e compare propostas.'],
    ['/apps/simulador-roi-temporada/','Temporada','Teste cenários de receita e despesa, sem garantia de retorno.']
  ].map(([u,t,d])=>`<article class="card"><h3>${link(u,t)}</h3><p>${esc(d)}</p></article>`).join('')}</div><p class="src">Não há média verificada de preço/m², valorização ou ocupação publicada neste guia. ${link('/metodologia.html','Consulte a metodologia')}.</p>`);
  let listings = p(`A busca mantém ${c.name} selecionada e mostra somente as correspondências do catálogo. Confira os detalhes e a disponibilidade diretamente com o responsável pelo anúncio.`)+cta;
  if(c.slug==='bertioga') listings += `<div class="card city-listings"><h3>Imóveis cadastrados em Bertioga</h3><p>Ofertas publicadas na Praia Digital. Consulte as fichas para os dados de cada imóvel; imagens identificadas como renders e cenários financeiros continuam ilustrativos.</p><ul><li>${link('/casa-condominio-fechado-bertioga.html','Casa em condomínio fechado')}</li><li>${link('/imoveis/casas-lancamento-sao-lourenco.html','Lançamento de casas em São Lourenço')}</li></ul></div>`;
  body += section('imoveis',`Consultar imóveis em ${c.name}`,listings,true);
  body += section('perguntas',`Perguntas frequentes sobre ${c.name}`,faq.map(([q,a])=>`<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join(''));
  body += section('fontes','Fontes e atualização',`<p>Revisão editorial: <time datetime="${reviewed}">${reviewed.split('-').reverse().join('/')}</time>. Fontes para localização, paisagem e referências de visita:</p><ul><li>${link(data.regionalSource,'Semil — setores do gerenciamento costeiro paulista')}</li><li>${link(c.source,c.sourceLabel)}</li>${c.neighborhoodMap ? `<li>${link(...c.neighborhoodMap.source)}</li>` : ''}</ul><p class="src">As orientações de comparação são editoriais. Fontes turísticas não comprovam preços, segurança, disponibilidade ou rendimento de imóveis. Operação de atrativos e condições de acesso devem ser consultadas antes da visita.</p>`,true);
  fs.writeFileSync(path.join(root,url),shell(`Imóveis em ${c.name}: bairros e guia local`,c.intro,url,body,schema));
}
function index() {
  const description='Conheça 16 municípios do Litoral Norte, Baixada Santista e Litoral Sul (Lagamar): guias locais, bairros e busca de imóveis por cidade.';
  let body=`<div class="pd-hero"><div class="wrap"><p class="kicker">Explore por região</p><h1>Cidades do litoral paulista</h1><p class="sub">${description}</p></div></div>`;
  const groups=['Litoral Norte','Baixada Santista','Litoral Sul (Lagamar)'];
  const shortcuts = `<ul aria-label="Escolha uma região">${groups.map((region,i)=>`<li>${link('#regiao-'+i,region+': '+data.cities.filter(c=>c.region===region).length+' guias')}</li>`).join('')}</ul><p>Quer localizar praias, áreas naturais e pontos culturais para uma visita? ${link('/mapa-inteligente.html','Explore a seleção no Mapa Inteligente do Litoral Paulista')}.</p>`;
  body+=section('cobertura','Escolha onde pesquisar',p('O recorte reúne quatro municípios do Litoral Norte, nove da Baixada Santista e três do Litoral Sul (Lagamar). Cubatão integra a cobertura regional, embora não tenha praia oceânica. O setor interior do Vale do Ribeira, também abrangido pelo Gerco, não faz parte desta seleção.')+shortcuts+`<p>${link(data.regionalSource,'Veja a classificação regional da Semil')} · Revisão em <time datetime="${data.reviewed}">02/11/2026</time>.</p>`);
  groups.forEach((region,i)=>body+=section('regiao-'+i,region,`<div class="grid g3">${data.cities.filter(c=>c.region===region).map(c=>`<article class="card city-card"><h3>${link('/cidades/'+c.slug+'.html',c.name)}</h3><p>${esc(c.intro)}</p><p class="city-card-link">${link('/cidades/'+c.slug+'.html','Conhecer '+c.name)}</p></article>`).join('')}</div>`,i%2===0));
  body += '<section aria-labelledby="conteudos-relacionados" style="max-width:1120px;margin:1.5rem auto;padding:1.25rem;border:1px solid #ccd8da;border-radius:12px;background:#fff;color:#123047"><h2 id="conteudos-relacionados">Da cidade ao endereço</h2><p><a href="/guias/ficha-comparacao-bairros-litoral.html" style="display:inline-block;padding:10px 0;text-decoration:underline">Preparar a visita ao bairro</a> · <a href="/bairros/index.html" style="display:inline-block;padding:10px 0;text-decoration:underline">Explorar os guias de bairros</a></p></section>\n';
  const schema={'@context':'https://schema.org','@type':'CollectionPage',name:'Cidades do litoral paulista',url:'https://praia.digital/cidades/index.html',mainEntity:{'@type':'ItemList',numberOfItems:16,itemListElement:data.cities.map((c,i)=>({'@type':'ListItem',position:i+1,name:c.name,url:'https://praia.digital/cidades/'+c.slug+'.html'}))}};
  fs.writeFileSync(path.join(root,'cidades/index.html'),shell('Cidades do litoral paulista: 16 guias locais',description,'/cidades/index.html',body,schema));
}
data.cities.forEach(city);index();console.log('Generated 16 city guides and regional index.');
