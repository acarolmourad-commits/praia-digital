/* Litoral Prime Imóveis — dataset inicial + busca + contato por e-mail */
(function () {

  function contactEmailLink(message) {
    return `mailto:comercial@praia.digital?subject=Consulta%20sobre%20im%C3%B3vel&body=${encodeURIComponent(message || '')}`;
  }

  const detailUrl = (p) => p.slug.startsWith('../')
    ? `${p.slug.slice(3)}.html`
    : `imoveis/${p.slug}.html`;

  const propertyCardTemplate = (p) => `
    <article class="property-card" itemscope itemtype="https://schema.org/Product">
      <meta itemprop="name" content="${escapeHtml(p.title)}">
      ${p.image ? `<div class="property-media"><img src="${p.image}" alt="${escapeHtml(p.title)}" loading="lazy" itemprop="image"></div>` : ''}
      <div class="property-info">
        <h3 class="property-title" itemprop="name">${escapeHtml(p.title)}</h3>
        <p class="property-meta">${escapeHtml(p.locationLabel || p.city)} · ${escapeHtml(p.type)}</p>
        <p class="property-price" itemprop="offers" itemscope itemtype="https://schema.org/Offer">
          <meta itemprop="priceCurrency" content="BRL">
          <meta itemprop="price" content="${priceNumber(p.price)}">
          ${p.availabilityUnconfirmed ? '' : '<link itemprop="availability" href="https://schema.org/InStock">'}
          <span>${escapeHtml(p.price)}</span>
        </p>
        <p class="property-meta">${p.bedrooms != null && p.bedrooms !== '' ? `${escapeHtml(p.bedrooms)} quartos · ` : ''}${escapeHtml(p.area)}</p>
        <p class="property-meta">${escapeHtml((p.tags||[]).join(', '))}</p>
        ${p.detailsOnly ? '' : (p.contactEmail ? `<a class="btn-secondary" href="mailto:${escapeHtml(p.contactEmail)}?subject=${encodeURIComponent('Interesse: ' + p.title)}">Consultar por e-mail</a>` : `<a class="btn-whatsapp" href="${contactEmailLink(`Olá! Tenho interesse no imóvel: ${p.title} — ${p.price} — ${p.locationLabel || p.city}. ${new URL(detailUrl(p), 'https://praia.digital/').href} Pode me enviar mais detalhes?`)}" target="_blank" rel="noopener">Consultar por e-mail</a>`)}
        <a class="btn-secondary" href="${detailUrl(p)}">Ver detalhes</a>
      </div>
    </article>
  `;
  
  const properties = [
{
  "id": 24,
  "title": "Apartamento mobiliado de 65 m² na Chácara Vista Linda, Bertioga",
  "slug": "apartamento-chacara-vista-linda-65m2",
  "city": "Bertioga",
  "locationLabel": "Bertioga · Chácara Vista Linda",
  "type": "Venda",
  "price": "R$ 298.000",
  "bedrooms": "2",
  "area": "65 m² de área útil",
  "image": "https://praia.digital/assets/apartamento-chacara-vista-linda-65m2/01.webp",
  "tags": [
    "Mobiliado",
    "Sacada",
    "1 vaga"
  ],
  "description": "Apartamento mobiliado à venda por R$ 298.000 na Chácara Vista Linda, em Bertioga. São 65 m² de área útil, dois quartos, um banheiro, uma vaga e sacada.",
  "contactEmail": "comercial@praia.digital",
  "availabilityUnconfirmed": true
},
{
  "id": 23,
  "title": "Apartamento de 77 m² na Vista Linda com sacada e vista para o mar",
  "slug": "apartamento-vista-linda-77m2",
  "city": "Bertioga",
  "locationLabel": "Bertioga · Vista Linda",
  "type": "Venda",
  "price": "R$ 425.000",
  "bedrooms": "2",
  "area": "77 m²",
  "image": "https://praia.digital/assets/apartamento-vista-linda-77m2/01-vista-mar.webp",
  "tags": [
    "Porteira fechada",
    "Condomínio frente mar",
    "Sacada com vista para o mar",
    "1 vaga fixa",
    "Aceita financiamento bancário"
  ],
  "description": "Apartamento de 77 m² à venda por R$ 425.000 na Vista Linda, em Bertioga. Dois quartos, sacada com vista para o mar e uma vaga fixa. Venda com os móveis incluídos. Aceita financiamento bancário.",
  "contactEmail": "comercial@praia.digital"
},
{
  "id": 22,
  "title": "Apartamento de 2 dormitórios no Vicente de Carvalho II (SAOC)",
  "slug": "apartamento-vicente-carvalho-ii-saoc-45m2",
  "city": "Bertioga",
  "locationLabel": "Bertioga · Vicente de Carvalho II (SAOC)",
  "type": "Venda",
  "price": "R$ 235.000",
  "bedrooms": "2",
  "area": "45 m² de área útil",
  "image": "https://praia.digital/assets/apartamento-vicente-carvalho-ii-saoc-45m2/01-ambiente-duas-janelas.webp",
  "tags": [
    "2 dormitórios",
    "1 banheiro",
    "Sala integrada à cozinha",
    "Sem financiamento bancário"
  ],
  "description": "Apartamento à venda por R$ 235.000 no Vicente de Carvalho II (SAOC), em Bertioga. 45 m² de área útil, 2 dormitórios, 1 banheiro e sala integrada à cozinha. Não aceita financiamento bancário.",
  "availabilityUnconfirmed": true,
  "detailsOnly": true
},
{
  "id": 21,
  "title": "Casa tipo sobrado com 2 dormitórios no Indaiá",
  "slug": "sobrado-indaia-94m2",
  "city": "Bertioga",
  "locationLabel": "Bertioga · Indaiá",
  "type": "Venda",
  "price": "R$ 1.500.000",
  "bedrooms": "2",
  "area": "94,36 m² construídos",
  "image": "https://praia.digital/assets/sobrado-indaia-94m2/01-varanda-terrea-jardim.webp",
  "tags": [
    "Sobrado",
    "1 banheiro e 1 lavabo",
    "Varanda com churrasqueira",
    "Quintal"
  ],
  "description": "Sobrado à venda em Indaiá, Bertioga, por R$ 1.500.000. São 2 dormitórios, 94,36 m² construídos, 92,96 m² de terreno e varanda com churrasqueira.",
  "availabilityUnconfirmed": true
},
{
  "id": 20,
  "title": "Casa com edícula no Indaiá: 7 quartos e 5 suítes",
  "slug": "duas-casas-indaia-432m2",
  "city": "Bertioga",
  "locationLabel": "Bertioga · Jardim Indaiá",
  "type": "Venda",
  "price": "R$ 1.250.000",
  "bedrooms": "7",
  "area": "432 m² de terreno · 307,91 m² cadastrados de construção",
  "image": "https://praia.digital/assets/duas-casas-indaia-432m2/01.webp",
  "tags": [
    "Uma única residência",
    "5 suítes",
    "Terreno 12 × 36 m",
    "Cerca de 450 m da praia",
    "Aceita financiamento"
  ],
  "description": "Uma única residência, com casa térrea na frente e edícula ao fundo, sem entradas independentes nem separação de água e energia. 7 quartos e 5 suítes no total. Jardim Indaiá, lado praia da Av. Anchieta. R$ 1.250.000.",
  "contactEmail": "comercial@praia.digital"
},
{
  "id": 19,
  "title": "Residencial com 4 kitnets e edícula a 50 m da praia",
  "slug": "residencial-4-kitnets-864m2",
  "city": "Bertioga",
  "locationLabel": "Bertioga · Indaiá",
  "type": "Venda",
  "price": "R$ 2.000.000",
  "bedrooms": "",
  "area": "864 m² de terreno",
  "image": "https://praia.digital/assets/residencial-4-kitnets-864m2/01.webp",
  "tags": [
    "4 kitnets",
    "4 vagas cobertas",
    "Edícula com varanda",
    "50 m da praia"
  ],
  "description": "Residencial com 4 kitnets com banheiros independentes, 4 vagas cobertas e edícula ao fundo com varanda coberta. Dois terrenos somando 864 m², a cerca de 50 m da praia. R$ 2.000.000."
},
{
  "id": 18,
  "title": "Casa térrea com 3 dormitórios no Rio da Praia",
  "slug": "casa-rio-da-praia-100m2",
  "city": "Bertioga",
  "locationLabel": "Bertioga · Jardim Rio da Praia",
  "type": "Venda",
  "price": "R$ 690.000",
  "bedrooms": "3",
  "area": "100 m² construídos",
  "image": "https://praia.digital/assets/casa-rio-da-praia-100m2/01.webp",
  "tags": [
    "Casa térrea",
    "1 suíte",
    "2 vagas",
    "Terreno 196 m²",
    "Aceita financiamento"
  ],
  "description": "Casa térrea no Jardim Rio da Praia, Bertioga: 100 m² construídos, terreno de 196 m², 3 dormitórios, sendo 1 suíte, e 2 vagas. R$ 690.000. Aceita financiamento."
},
{
  "id": 17,
  "title": "Casa sobrado no Maitinga com piscina e edícula",
  "slug": "sobrado-maitinga-217m2",
  "city": "Bertioga",
  "locationLabel": "Bertioga · Maitinga",
  "type": "Venda",
  "price": "R$ 900.000",
  "bedrooms": "5",
  "area": "217 m² construídos",
  "image": "https://praia.digital/assets/sobrado-maitinga-217m2/IMG_0360.webp",
  "tags": [
    "Maitinga",
    "3 suítes",
    "3 vagas",
    "Piscina",
    "Terreno 240 m²",
    "Aceita financiamento"
  ],
  "description": "Sobrado no Maitinga, Bertioga, a aproximadamente 200 m da praia: 217 m² construídos, terreno de 240 m², 5 quartos, 3 suítes e 3 vagas. R$ 900.000. Aceita financiamento."
},
{
        "id": 16,
        "title": "Apartamento mobiliado na Vista Linda com sacada e vista para o mar",
        "slug": "apartamento-vista-linda-65m2",
        "city": "Bertioga",
        "type": "Venda",
        "price": "R$ 425.000",
        "bedrooms": "2",
        "area": "65 m² úteis",
        "image": "https://praia.digital/assets/apartamento-vista-linda-65m2/IMG_0336.jpeg",
        "tags": [
                "Vista Linda",
                "1 banheiro",
                "1 vaga fixa",
                "Mobiliado",
                "Sacada com vista para o mar",
                "Saída privativa à orla"
        ],
        "description": "Apartamento na Vista Linda, Bertioga: 65 m² úteis, 2 quartos, 1 banheiro, 1 vaga fixa e sacada com vista para o mar. Totalmente mobiliado. R$ 425.000."
},
{
        "id": 15,
        "title": "Casa térrea no Jardim Indaiá com quintal e churrasqueira",
        "slug": "casa-jardim-indaia-180m2",
        "city": "Bertioga",
        "locationLabel": "Jardim Indaiá",
        "type": "Venda",
        "price": "R$ 400.000",
        "bedrooms": null,
        "area": "109,91 m² construídos",
        "image": "https://praia.digital/assets/casa-jardim-indaia-180m2/01-vista-da-casa.jpeg",
        "tags": [
                "Jardim Indaiá",
                "Terreno 180 m²",
                "Casa térrea",
                "Quintal",
                "Churrasqueira"
        ],
        "description": "Casa à venda no Jardim Indaiá por R$ 400.000. Terreno de 180 m², área construída de 109,91 m², pátio, corredor lateral e área coberta com churrasqueira."
},
{
        "id": 14,
        "title": "Apartamento mobiliado no Indaiá, com varanda e vista parcial para o mar",
        "slug": "apartamento-indaia-bertioga-84m2",
        "city": "Bertioga",
        "type": "Venda",
        "price": "R$ 960.000",
        "bedrooms": "2",
        "area": "84 m² úteis",
        "image": "https://praia.digital/assets/apartamento-indaia-bertioga-84m2/01-varanda-vista-parcial-mar.jpeg",
        "tags": [
                "Indaiá",
                "1 suíte",
                "2 vagas",
                "Mobiliado",
                "Quadra do mar",
                "Vista parcial para o mar"
        ],
        "description": "Apartamento mobiliado na quadra do mar no Indaiá: 84 m², 2 quartos, 1 suíte, 2 vagas e varanda com vista parcial para o mar."
},
{
        "id": 13,
        "title": "Apartamento mobiliado no Indaiá com vista para o mar",
        "slug": "apartamento-indaia-88m2",
        "city": "Bertioga",
        "type": "Venda",
        "price": "R$ 850.000",
        "bedrooms": "2",
        "area": "88 m² úteis",
        "image": "https://praia.digital/assets/apartamento-indaia-88m2/IMG_0142.jpeg",
        "tags": [
                "Indaiá",
                "1 suíte",
                "2 vagas",
                "100% mobiliado",
                "Vista para o mar",
                "Lazer no condomínio",
                "Preço à vista"
        ],
        "description": "Apartamento no Indaiá, Bertioga: 88 m² úteis, 2 dormitórios, 1 suíte, 2 vagas e vista para o mar no 5º andar. 100% mobiliado. R$ 850.000,00 à vista. Fotos reais e cenários ilustrativos."
},
      {
        "id": 12,
        "title": "Casa térrea a aproximadamente 350 m da Praia da Enseada em Bertioga",
        "slug": "casa-terrea-bertioga-675m2",
        "city": "Bertioga",
        "type": "Venda",
        "price": "R$ 1.800.000",
        "bedrooms": "3",
        "area": "234 m² construídos",
        "image": "https://praia.digital/assets/casa-terrea-bertioga-675m2/01_IMG_0098.jpeg",
        "tags": [
                "Terreno 675 m²",
                "2 suítes",
                "10 vagas",
                "Quintal",
                "Aproximadamente 350 m da Praia da Enseada"
        ],
        "description": "Casa térrea em Bertioga a aproximadamente 350 m da Praia da Enseada: terreno de 675 m², 234 m² construídos, 3 dormitórios, 2 suítes e 10 vagas. Venda por R$ 1.800.000. Fotos reais e cenários ilustrativos."
},
      {
        "id": 11,
        "title": "Apartamento reformado a uma quadra da praia em Bertioga",
        "slug": "apartamento-bertioga-70m2",
        "city": "Bertioga",
        "type": "Venda",
        "price": "R$ 600.000",
        "bedrooms": "2",
        "area": "70,53 m²",
        "image": "https://praia.digital/assets/apartamento-bertioga-70m2/03_IMG_0047_ajustada.jpg",
        "tags": [
                "1 suíte",
                "Elevador",
                "Piscina",
                "1 vaga",
                "Aceita financiamento",
                "Uma quadra da praia",
                "Armários fixos e ar-condicionado"
        ],
        "description": "Apartamento reformado a uma quadra da praia em Bertioga por R$ 600 mil: 70,53 m², 2 quartos sendo 1 suíte, elevador, piscina e 1 vaga. Aceita financiamento. Fotos reais e simuladores ilustrativos."
},
      {
        "id": 10,
        "title": "Lançamento: casas de alto padrão em São Lourenço",
        "slug": "casas-lancamento-sao-lourenco",
        "city": "Bertioga",
        "type": "Lançamento",
        "price": "R$ 2.500.000",
        "bedrooms": "4",
        "area": "aprox. 200m²",
        "score": 100,
        "image": "https://praia.digital/assets/casas-sao-lourenco/fachada.jpg",
        "tags": ["São Lourenço", "Terreno 180m²", "Piscina", "Sauna", "Espaço gourmet integrado", "Vista para Itaguaré"],
        "description": "Lançamento de casas em São Lourenço, Bertioga. Terreno de 180m² (6 x 30m), aproximadamente 200m² construídos, 4 suítes, piscina, sauna, espaço gourmet integrado e suíte master com vista para a praia de Itaguaré. Parcelamento direto em até 18 meses ou financiamento direto em até 100 meses, sujeito a condições."
      },

      {
        "id": 9,
        "title": "Casa com 2 quartos em condomínio fechado em Bertioga",
        "slug": "../casa-condominio-fechado-bertioga",
        "city": "Bertioga",
        "type": "Venda",
        "price": "R$ 595.000",
        "bedrooms": "2",
        "area": "105m²",
        "score": 95,
        "image": "https://praia.digital/img/bertioga-casa-fachada-externa.webp",
        "tags": ["Cerca de 100 m da praia", "Piscina compartilhada", "Sauna", "Academia", "Sala de jogos", "2 banheiros", "1 vaga"],
        "description": "Casa em condomínio fechado em Bertioga: área informada de 105 m², 2 quartos, 2 banheiros e 1 vaga. Piscina, sauna, academia e sala de jogos para uso compartilhado. Condomínio informado: R$ 710/mês, com água e internet inclusas. IPTU informado: R$ 105/mês. Consulte disponibilidade, medidas, valores e condições."
      }
    ];

  function priceNumber(text) {
    // Extrai valor numérico puro ("R$ 1.250.000" -> 1250000, "R$ 4.500/mês" -> 4500)
    if (text === null || text === undefined) return '';
    const value = window.PDPropertySearch.money(String(text).replace(/\/(?:mes|mês|dia).*$/i, ''));
    return value === null ? '' : value;
  }

  function escapeHtml(text) {
    if (text === null || text === undefined) return '';
    return String(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function render(list) {
    const grid = document.getElementById('lista-imoveis');
    if (!grid) return;
    if (!list.length) {
      grid.innerHTML = '<p class="imoveis-empty">Nenhum imóvel encontrado com esses filtros. Tente outra cidade ou característica.</p>';
      return;
    }
    grid.innerHTML = list.map((item) => propertyCardTemplate(item)).join('');
  }

  const search = window.PDPropertySearch;
  let state;
  const fields = {cidade:'cidade-filtro', finalidade:'tipo-filtro', tipo:'categoria-filtro', quartos:'quartos-filtro', quartos_max:'quartos-max-filtro', preco_max:'preco-filtro'};
  const {budgetUnit,withoutBudget}=search || {};
  function initFilters() {
    const citySelect=document.getElementById('cidade-filtro');
    if(citySelect) citySelect.innerHTML='<option value="">Todas as cidades</option>'+search.cities.map(c=>`<option value="${c}">${c}</option>`).join('');
    const purpose=document.getElementById('tipo-filtro');
    if(purpose) purpose.innerHTML='<option value="">Escolha: comprar ou alugar</option><option value="Venda">Comprar (inclui lançamentos)</option><option value="Aluguel">Alugar por mês</option><option value="Lançamento">Somente lançamentos</option>';
  }
  function updateControls() {
    document.getElementById('busca').value=state.q;
    for(const [key,id] of Object.entries(fields)) {
      const el=document.getElementById(id);
      if(el.tagName==='SELECT' && state[key] && !Array.from(el.options).some(o=>search.normalize(o.value)===search.normalize(state[key]))) el.add(new Option(state[key],state[key]));
      const option=el.tagName==='SELECT' && Array.from(el.options).find(o=>search.normalize(o.value)===search.normalize(state[key]));
      el.value=option?option.value:state[key];
    }
    document.getElementById('preco-label').textContent=state.finalidade==='Aluguel' ? 'Aluguel máximo (R$/mês)' : state.finalidade ? 'Preço de compra máximo (R$)' : 'Orçamento máximo (escolha a finalidade)';
  }
  function showResults() {
    if(state.unsupportedSuites) {
      document.getElementById('lista-imoveis').innerHTML='<p class="imoveis-empty">A busca por suítes ainda não está disponível. Retire esse requisito da busca para consultar os anúncios por quartos e confirme as suítes com a equipe.</p>';
      document.getElementById('search-status').textContent='Quantidade de suítes não verificada. Nenhum anúncio foi selecionado como correspondente a esse requisito.';
      return;
    }
    if(state.quartos && state.quartos_max !== '' && Number(state.quartos) > Number(state.quartos_max)) {
      document.getElementById('lista-imoveis').innerHTML='<p class="imoveis-empty">O mínimo de quartos não pode ser maior que o máximo. Ajuste um dos filtros.</p>';
      document.getElementById('search-status').textContent='Intervalo de quartos inválido.';
      return;
    }
    if(state.preco_max && !state.finalidade) {
      document.getElementById('lista-imoveis').innerHTML='<p class="imoveis-empty">Escolha comprar ou alugar para aplicar o orçamento informado.</p>';
      document.getElementById('search-status').textContent='Finalidade pendente: preço de compra e aluguel mensal não são comparáveis.';
      return;
    }
    const filtered=properties.filter(p=>search.matches(p,state)).sort((a,b)=>Number(b.score||0)-Number(a.score||0));
    render(filtered);
    document.getElementById('search-status').textContent=filtered.length+' imóvel(is) encontrado(s).'+(state.perfil==='investimento'?' Investimento é seu objetivo; rentabilidade não é garantida.':'')+(state.perfil==='temporada'?' Temporada: somente anúncios que mencionam esse perfil.':'');
    if(state.budgetCleared) document.getElementById('search-status').textContent+=' Orçamento limpo: o texto e a finalidade do link eram diferentes. Informe o valor para a finalidade escolhida.';
  }
  function saveSearch(push) {
    const url=new URL(location.href);
    for(const key of ['q',...Object.keys(fields),'perfil']) url.searchParams.set(key,state[key] || '');
    history[push?'pushState':'replaceState'](null,'',url);
    showResults();
  }
  function restoreSearch() {
    state=search.fromParams(new URLSearchParams(location.search));
    updateControls(); showResults();
  }
  function onFormSubmit(e) {
    e.preventDefault();
    const nome = (document.getElementById('nome')?.value || '').trim();
    const email = (document.getElementById('email')?.value || '').trim();
    const telefone = (document.getElementById('telefone')?.value || '').trim();
    const interesse = (document.getElementById('interesse')?.value || '').trim();
    const mensagem = (document.getElementById('mensagem')?.value || '').trim();

    if (!nome || !email || !interesse) {
      alert('Preencha os campos obrigatórios: nome, e-mail e interesse.');
      return;
    }

    const body = encodeURIComponent(`Nome: ${nome}\nE-mail: ${email}\nTelefone: ${telefone}\nInteresse: ${interesse}\nMensagem: ${mensagem}`);
    const url = `mailto:comercial@praia.digital?subject=Contato%20Litoral%20Prime%20Imóveis&body=${body}`;

    const img = new Image();
    img.src = `/scripts/captura_lead.py?nome=${encodeURIComponent(nome)}&email=${encodeURIComponent(email)}&telefone=${encodeURIComponent(telefone)}&interesse=${encodeURIComponent(interesse)}&mensagem=${encodeURIComponent(mensagem)}`;
    window.location.href = url;
  }

  document.addEventListener('DOMContentLoaded', () => {
    if(document.getElementById('lista-imoveis') && search) {
      initFilters(); restoreSearch();
      const input=document.getElementById('busca');
      function queryChanged() {
        const parsed=search.parse(input.value);
        const explicit=/\b(comprar|compra|venda|alugar|aluguel|locacao)\b/.test(search.normalize(input.value));
        // Explicit text edits win over the current selector; otherwise keep its choice.
        const purpose=explicit?parsed.finalidade:state.finalidade;
        const unitChanged=state.finalidade && budgetUnit(purpose)!==budgetUnit(state.finalidade);
        state={q:input.value,...parsed,finalidade:purpose};
        if(unitChanged) { state.preco_max=''; state.q=withoutBudget(state.q); }
        updateControls(); saveSearch(false);
        if(unitChanged) document.getElementById('search-status').textContent+=' Orçamento limpo: informe o valor para a nova finalidade.';
      }
      input.addEventListener('input',queryChanged);
      input.addEventListener('search',queryChanged);
      for(const [key,id] of Object.entries(fields)) document.getElementById(id).addEventListener('change',function(){
        if(!this.checkValidity()) { this.reportValidity(); return; }
        state.budgetCleared=false;
        // Preserve a pending budget on first selection; clear it when switching units.
        const unitChanged=key==='finalidade' && state.finalidade && budgetUnit(this.value)!==budgetUnit(state.finalidade);
        if(unitChanged) {
          state.preco_max='';
          state.q=withoutBudget(state.q);
        }
        // A manual selector choice supersedes purpose words in the old query.
        if(key==='finalidade') state.q=state.q.replace(/\b(?:comprar|compra|venda|alugar|aluguel|loca[cç][aã]o)\b/gi,' ').replace(/\s+/g,' ').trim();
        let value=this.value;
        if(key==='quartos_max' && value!=='') {
          const numeric=Number(value);
          if(!Number.isInteger(numeric) || numeric<0 || numeric>99) return;
          value=String(numeric); // Normalize valid number-input forms (e.g. 1e1).
        }
        if(key==='quartos_max') state.q=search.updateMaximumBedroomsQuery(state.q,value);
        state[key]=value; updateControls(); saveSearch(true);
        if(unitChanged) document.getElementById('search-status').textContent+=' Orçamento limpo: informe o valor para a nova finalidade.';
      });
      document.getElementById('limpar-busca').addEventListener('click',function(){ state={q:'',...search.parse('')}; updateControls(); saveSearch(true); input.focus(); });
      window.addEventListener('popstate',restoreSearch);
    }

    const contatoForm = document.getElementById('contato-form');
    if (contatoForm) contatoForm.addEventListener('submit', onFormSubmit);
  });
})();
