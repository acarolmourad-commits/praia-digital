(() => {
  'use strict';
  const boxes = [...document.querySelectorAll('.guide-route input[type="checkbox"]')];
  const progress = document.getElementById('guide-progress');
  const reset = document.getElementById('guide-reset');
  const routeChoice = document.getElementById('guide-export-route');
  const selectionStatus = document.getElementById('guide-selection-status');
  const downloadStatus = document.getElementById('guide-download-status');
  const undo = document.createElement('button');
  undo.type = 'button';
  undo.textContent = 'Desfazer limpeza';
  reset.after(undo);
  let cleared = [];
  let lastExport = null;
  const selectedScope = () => {
    const route = document.getElementById(routeChoice.value);
    const selectedBoxes = route ? boxes.filter(box => route.contains(box)) : boxes;
    return { route, selectedBoxes, key: routeChoice.value + ':' + selectedBoxes.map(box => Number(box.checked)).join('') };
  };

  const update = () => {
    const count = boxes.filter(box => box.checked).length;
    if (count) cleared = [];
    undo.hidden = cleared.length === 0;
    reset.disabled = count === 0;
    progress.textContent = `${count} de ${boxes.length} conferências marcadas`;
    const { route, selectedBoxes, key } = selectedScope();
    if (lastExport !== null && lastExport !== key) {
      lastExport = null;
      downloadStatus.textContent = 'A seleção mudou. Baixe uma nova cópia para registrar os roteiros e as marcações atuais.';
    }
    const selectedCount = selectedBoxes.filter(box => box.checked).length;
    selectionStatus.textContent = `${route ? route.querySelector('h2').textContent.trim() : 'Todos os quatro roteiros'}: ${selectedCount} de ${selectedBoxes.length} conferências marcadas para salvar. As demais marcações permanecem na página.`;
  };
  boxes.forEach(box => box.addEventListener('change', update));
  // Back/forward navigation can restore checkbox state without firing change.
  window.addEventListener('pageshow', update);
  reset.addEventListener('click', () => {
    cleared = boxes.filter(box => box.checked);
    cleared.forEach(box => { box.checked = false; });
    update();
    undo.focus();
  });
  undo.addEventListener('click', () => {
    cleared.forEach(box => { box.checked = true; });
    update();
    reset.focus();
  });
  routeChoice.addEventListener('change', update);
  const printScope = document.createElement('p');
  printScope.className = 'guide-print-scope';
  document.querySelector('.guide-hero .guide-width').appendChild(printScope);
  const preparePrint = () => {
    const selected = routeChoice.value;
    const routes = [...document.querySelectorAll('.guide-route')];
    const chosen = routes.find(route => route.id === selected);
    document.body.dataset.guidePrintScope = chosen ? 'single' : 'all';
    routes.forEach(route => route.toggleAttribute('data-guide-print-selected', route === chosen));
    const timestamp = new Intl.DateTimeFormat('pt-BR', {
      dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo'
    }).format(new Date());
    printScope.textContent = `${chosen ? `Roteiro: ${chosen.querySelector('h2').textContent.trim()}` : 'Todos os quatro roteiros'} — Preparado em ${timestamp} (America/Sao_Paulo).`;
  };
  const finishPrint = () => {
    delete document.body.dataset.guidePrintScope;
    document.querySelectorAll('[data-guide-print-selected]').forEach(route => route.removeAttribute('data-guide-print-selected'));
    printScope.textContent = '';
  };
  // Also honor the selection when printing from the browser menu or keyboard.
  window.addEventListener('beforeprint', preparePrint);
  window.addEventListener('afterprint', finishPrint);
  document.getElementById('guide-print').addEventListener('click', () => {
    preparePrint();
    window.print();
  });
  document.getElementById('guide-download').addEventListener('click', () => {
    const selected = routeChoice.value;
    const { key } = selectedScope();
    const routes = [...document.querySelectorAll('.guide-route')].filter(route => !selected || route.id === selected);
    const now = new Date();
    const timestamp = new Intl.DateTimeFormat('pt-BR', {
      dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo'
    }).format(now);
    const fileDate = new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit'
    }).format(now);
    const lines = [
      'Praia Digital — checklist dos aplicativos',
      `Exportado em ${timestamp} (America/Sao_Paulo).`,
      'https://praia.digital/apps/guia-de-uso.html',
      '',
      'As marcações registram esta consulta. Não comprovam aprovação, execução ou resultado.',
      'Um item não marcado pode não ter sido analisado. Confirme seu estado antes de encaminhar.',
      ''
    ];
    routes.forEach(route => {
      lines.push(route.querySelector('h2').textContent.trim());
      lines.push(`https://praia.digital/apps/guia-de-uso.html#${route.id}`);
      route.querySelectorAll('input[type="checkbox"]').forEach(box => {
        const text = box.closest('label').textContent.trim();
        lines.push(`${box.checked ? '[x] Marcado nesta consulta' : '[ ] A conferir (não marcado)'} — ${text}`);
      });
      lines.push('Fonte e data: não informado', 'Responsável: não identificado',
        'Próxima ação e prazo combinado: não informado', '');
    });
    lines.push('Revise o arquivo antes de compartilhar. Complete os campos somente com informações confirmadas.',
      'Os dados não são transferidos automaticamente entre os aplicativos.');
    let url;
    let anchor;
    try {
      url = URL.createObjectURL(new Blob(['\uFEFF' + lines.join('\n') + '\n'], {type: 'text/plain;charset=utf-8'}));
      anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `praia-digital-checklist${selected ? `-${selected}` : ''}-${fileDate}.txt`;
      document.body.appendChild(anchor);
      anchor.click();
      lastExport = key;
      downloadStatus.textContent = `${selected ? 'Arquivo do roteiro “' + routes[0].querySelector('h2').textContent.trim() + '” preparado.' : 'Arquivo dos quatro roteiros preparado.'} Confira os downloads do navegador antes de fechar esta página.`;
    } catch {
      lastExport = null;
      downloadStatus.textContent = 'Não foi possível preparar o arquivo. Use Imprimir ou salvar em PDF para guardar suas marcações.';
    } finally {
      anchor?.remove();
      if (url) setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  });
  document.getElementById('guide-actions').hidden = false;
  update();
})();
