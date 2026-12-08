/* Progressive enhancement: the complete directory remains usable without JS. */
(function () {
  'use strict';
  const form = document.getElementById('catalog-search-form');
  const catalog = document.getElementById('catalogo-apps');
  if (!form || !catalog) return;
  const query = document.getElementById('app-query');
  const goal = document.getElementById('app-goal');
  const clear = document.getElementById('app-clear');
  const status = document.getElementById('app-results');
  const resourceResults = document.getElementById('app-resource-results');
  const resourceList = document.getElementById('app-resource-list');
  const onlyResult = document.getElementById('app-only-result');
  const jumpToResults = document.getElementById('app-jump-results');
  const empty = document.getElementById('app-empty');
  const broaden = document.getElementById('app-search-all');
  const keepGoal = document.getElementById('app-keep-goal');
  const printSelection = document.getElementById('app-print');
  const shareLink = document.getElementById('app-share-link');
  const includeQuery = document.getElementById('app-share-query');
  const copySelection = document.getElementById('app-copy');
  const copyStatus = document.getElementById('app-copy-status');
  let copyAttempt = 0;
  const normalize = value => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR').replace(/[^a-z0-9]+/g, ' ').trim();
  const groups = Array.from(catalog.querySelectorAll('.pd-catalog-group')).map(section => ({
    section,
    id: section.getAttribute('aria-labelledby'),
    cards: Array.from(section.querySelectorAll('a.card')).map(card => ({
      card,
      text: normalize(card.textContent + ' ' + card.getAttribute('href') + ' ' + section.querySelector('h2').textContent)
    }))
  }));
  const total = groups.reduce((sum, group) => sum + group.cards.length, 0);
  const resources = resourceResults && resourceList
    ? Array.from(document.querySelectorAll('a[data-catalog-resource]'), link => {
      const title = link.querySelector('.info b')?.textContent.trim() || link.textContent.trim();
      const description = link.querySelector('.info small')?.textContent || '';
      return {title, href: link.getAttribute('href'), group: link.dataset.catalogResource,
        text: normalize(title + ' ' + description)};
    })
    : [];
  function shareUrl() {
    const url = new URL('/apps/', window.location.origin);
    if (goal.value) url.searchParams.set('objetivo', goal.value.slice('grupo-'.length));
    if (includeQuery?.checked) url.searchParams.set('busca', query.value.trim());
    url.hash = 'buscar-apps';
    return url.href;
  }
  // Keep locally typed terms in this document only. The browser history gets
  // an opaque reference, never the term itself, even when it saves the tab.
  const historyKey = 'pdAppCatalogEntry';
  const historyFilters = new Map();
  const documentKey = Date.now() + '-' + Math.random();
  let historySequence = 0;
  let activeHistoryKey;
  function rememberFilters(create = false) {
    const current = window.history.state;
    const key = current?.[historyKey];
    const known = historyFilters.has(key);
    if (!create && !known) return;
    const saved = {query: query.value, includeQuery: Boolean(includeQuery?.checked)};
    if (known) {
      historyFilters.set(key, saved);
      activeHistoryKey = key;
      return;
    }
    const next = documentKey + '-' + ++historySequence;
    historyFilters.set(next, saved);
    window.history.replaceState({...current, [historyKey]: next}, '', window.location.href);
    activeHistoryKey = next;
  }
  function readSearchFromUrl() {
    return (new URLSearchParams(window.location.search).get('busca') || '').slice(0, query.maxLength);
  }
  function restoreFilters(saved) {
    query.value = saved.query;
    if (includeQuery) includeQuery.checked = saved.includeQuery;
  }
  function filter(remember = true) {
    const terms = normalize(query.value).split(' ').filter(Boolean);
    let count = 0;
    let otherMatches = 0;
    let matchedCard;
    for (const group of groups) {
      let visible = 0;
      for (const item of group.cards) {
        const matchesText = terms.every(term => item.text.includes(term));
        const match = matchesText && (!goal.value || group.id === goal.value);
        if (matchesText && !match) otherMatches++;
        item.card.hidden = !match;
        if (match) {
          visible++;
          matchedCard = item.card;
        }
      }
      group.section.hidden = visible === 0;
      count += visible;
    }
    const related = [];
    let otherResources = 0;
    for (const resource of resources) {
      if (!terms.length || !terms.every(term => resource.text.includes(term))) continue;
      if (!goal.value || resource.group === 'todos' || resource.group === goal.value) related.push(resource);
      else otherResources++;
    }
    if (resourceResults && resourceList) {
      resourceResults.hidden = related.length === 0;
      resourceList.replaceChildren(...related.map(resource => {
        const item = document.createElement('li');
        const link = document.createElement('a');
        link.href = resource.href;
        link.textContent = resource.title;
        item.append(link);
        return item;
      }));
    }
    status.textContent = count === 1 ? '1 de ' + total + ' aplicativos encontrado.' : count + ' de ' + total + ' aplicativos encontrados.';
    if (related.length) status.textContent += related.length === 1
      ? ' 1 recurso complementar encontrado.'
      : ' ' + related.length + ' recursos complementares encontrados.';
    if (jumpToResults) jumpToResults.hidden = count < 2 || (!goal.value && terms.length === 0);
    if (onlyResult) {
      onlyResult.hidden = count !== 1;
      if (count === 1) {
        onlyResult.href = matchedCard.href;
        const title = matchedCard.querySelector('.info b').cloneNode(true);
        title.querySelector('.badge')?.remove();
        onlyResult.textContent = 'Abrir ' + title.textContent.trim();
      } else {
        onlyResult.removeAttribute('href');
        onlyResult.textContent = '';
      }
    }
    const noMatches = count === 0 && related.length === 0;
    empty.hidden = !noMatches;
    if (keepGoal) keepGoal.hidden = !noMatches || !goal.value;
    if (broaden) {
      broaden.hidden = !noMatches || otherMatches + otherResources === 0;
      if (!broaden.hidden) {
        if (otherMatches) status.textContent += otherMatches === 1
          ? ' Há uma ferramenta correspondente em outro objetivo.'
          : ' Há ' + otherMatches + ' ferramentas correspondentes em outros objetivos.';
        if (otherResources) status.textContent += otherResources === 1
          ? ' Há um recurso complementar em outro objetivo.'
          : ' Há ' + otherResources + ' recursos complementares em outros objetivos.';
      }
    }
    if (printSelection) printSelection.disabled = count === 0;
    if (includeQuery) {
      includeQuery.disabled = terms.length === 0;
      if (includeQuery.disabled) includeQuery.checked = false;
    }
    if (shareLink) shareLink.value = shareUrl();
    if (copySelection) copySelection.textContent = includeQuery?.checked ? 'Copiar link da busca' : 'Copiar link do objetivo';
    copyAttempt++;
    if (copyStatus) copyStatus.textContent = '';
    if (remember) rememberFilters();
  }
  function readObjective() {
    const name = new URLSearchParams(window.location.search).get('objetivo');
    const id = 'grupo-' + name;
    goal.value = groups.some(group => group.id === id) ? id : '';
  }

  function removeIncomingQuery() {
    const url = new URL(window.location.href);
    if (!url.searchParams.has('busca')) return;
    url.searchParams.delete('busca');
    window.history.replaceState(window.history.state, '', url);
  }

  function saveObjective(normalizeFragment = false) {
    const url = new URL(window.location.href);
    if (normalizeFragment && goal.value && groups.some(group => '#' + group.id === url.hash) && url.hash !== '#' + goal.value) {
      // A different goal belongs to the search, not the previously visited group.
      url.hash = 'buscar-apps';
    }
    if (goal.value) url.searchParams.set('objetivo', goal.value.slice('grupo-'.length));
    else url.searchParams.delete('objetivo');
    if (url.href !== window.location.href) window.history.replaceState(window.history.state, '', url);
  }

  function resetValues() {
    query.value = '';
    if (includeQuery) includeQuery.checked = false;
    goal.value = '';
  }

  function reset() {
    resetValues();
    removeIncomingQuery();
    saveObjective();
    filter();
  }
  if (printSelection) printSelection.addEventListener('click', () => window.print());
  jumpToResults?.addEventListener('click', () => {
    catalog.querySelector('.pd-catalog-group:not([hidden]) a.card:not([hidden])')?.focus();
  });
  if (copySelection && shareLink && copyStatus) copySelection.addEventListener('click', async () => {
    const value = shareLink.value;
    const attempt = ++copyAttempt;
    const isCurrent = () => attempt === copyAttempt && shareLink.value === value;
    copyStatus.textContent = '';
    try {
      await navigator.clipboard.writeText(value);
      if (isCurrent()) copyStatus.textContent = 'Link copiado. Cole na conversa ou guarde para depois.';
    } catch (_) {
      if (!isCurrent()) return;
      if (document.activeElement === copySelection) {
        shareLink.focus();
        shareLink.select();
      }
      copyStatus.textContent = 'Selecione e copie o endereço no campo Link para compartilhar.';
    }
  });
  function filterAndRememberEdit() {
    filter(false);
    rememberFilters(true);
  }
  query.addEventListener('input', () => {
    removeIncomingQuery();
    if (includeQuery) includeQuery.checked = false;
    filterAndRememberEdit();
  });
  function clearSearch() {
    query.value = '';
    removeIncomingQuery();
    filterAndRememberEdit();
    query.focus();
  }
  query.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.isComposing || !query.value) return;
    event.preventDefault();
    clearSearch();
  });
  includeQuery?.addEventListener('change', filterAndRememberEdit);
  goal.addEventListener('change', () => {
    saveObjective(true);
    filter();
  });
  form.addEventListener('submit', event => event.preventDefault());
  clear.addEventListener('click', () => { reset(); rememberFilters(true); query.focus(); });
  if (keepGoal) keepGoal.addEventListener('click', clearSearch);
  if (broaden) broaden.addEventListener('click', () => {
    goal.value = '';
    saveObjective();
    filter();
    query.focus();
  });
  const objectives = document.getElementById('objetivos-apps');
  let handledHash = window.location.hash;
  let pendingGroup;
  // Record only the keyboard departure on each created destination entry. A
  // return focus never changes the browser's own history or scroll position.
  const groupReturnPoints = new Map();
  function rememberGroupReturn(from, link) {
    if (link) groupReturnPoints.set(activeHistoryKey, {from, link});
  }
  function finishGroupNavigation() {
    if (!pendingGroup || window.location.hash !== pendingGroup.hash) return false;
    const {hash, from, link} = pendingGroup;
    handledHash = hash;
    pendingGroup = undefined;
    // The anchor has created the new history entry. Clear only that URL, never
    // the filtered view the browser needs when the visitor goes Back.
    reset();
    rememberFilters(true);
    rememberGroupReturn(from, link);
    return true;
  }
  if (objectives) objectives.addEventListener('click', event => {
    // Preserve the current tab when opening a group in another tab/window.
    if (event.defaultPrevented || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const link = event.target.closest('a[href^="#grupo-"]');
    if (!link) return;
    const target = link.getAttribute('href');
    const keyboardLink = event.detail === 0 && document.activeElement === link ? link : null;
    if (target === window.location.hash) {
      if (!query.value && !goal.value && !new URLSearchParams(window.location.search).has('busca')) return;
      // A native click on the same fragment does not add a history entry.
      // Keep the filtered view Back can restore, without putting the term in the URL.
      event.preventDefault();
      rememberFilters(true);
      const from = activeHistoryKey;
      const url = new URL(window.location.href);
      url.searchParams.delete('objetivo');
      url.searchParams.delete('busca');
      window.history.pushState(null, '', url);
      reset();
      rememberFilters(true);
      rememberGroupReturn(from, keyboardLink);
      const heading = document.getElementById(target.slice(1));
      heading?.focus({preventScroll: true});
      heading?.scrollIntoView();
      return;
    }
    rememberFilters(true);
    pendingGroup = {hash: target, from: activeHistoryKey, link: keyboardLink};
    resetValues();
    filter(false); // Reveal and keep the native anchor's scroll and focus.
  });
  window.addEventListener('hashchange', () => {
    if (finishGroupNavigation() || window.location.hash === handledHash) return;
    handledHash = window.location.hash;
    if (groups.some(group => '#' + group.id === window.location.hash)) reset();
  });
  // Browsers may restore form values when returning from an app.
  window.addEventListener('pageshow', () => {
    readObjective();
    const saved = historyFilters.get(window.history.state?.[historyKey]);
    if (saved) restoreFilters(saved);
    filter();
  });
  let returnFocusRevision = 0;
  function restoreGroupFocus(returnPoint, key, revision) {
    const href = window.location.href;
    const cancelOnInput = () => { returnFocusRevision++; };
    document.addEventListener('keydown', cancelOnInput, true);
    document.addEventListener('pointerdown', cancelOnInput, true);
    // Chromium can focus the restored fragment after popstate. Wait for that
    // native step without overriding any subsequent user interaction or focus.
    requestAnimationFrame(() => {
      document.removeEventListener('keydown', cancelOnInput, true);
      document.removeEventListener('pointerdown', cancelOnInput, true);
      if (revision !== returnFocusRevision || window.history.state?.[historyKey] !== key || window.location.href !== href) return;
      const current = document.activeElement;
      const fragment = document.getElementById(window.location.hash.slice(1));
      if (current === document.body || current === document.documentElement || current === fragment) {
        returnPoint.link.focus({preventScroll: true});
      }
    });
  }
  window.addEventListener('popstate', event => {
    const revision = ++returnFocusRevision;
    if (finishGroupNavigation()) return;
    readObjective();
    const key = event.state?.[historyKey];
    const returnPoint = groupReturnPoints.get(activeHistoryKey);
    activeHistoryKey = key;
    // Ordinary anchors can leave an older, shared URL without a private state key.
    // Its explicit search must still replace the term from the entry being left.
    if (key || new URLSearchParams(window.location.search).has('busca')) {
      restoreFilters(historyFilters.get(key) || {query: readSearchFromUrl(), includeQuery: false});
    }
    if (key) handledHash = window.location.hash;
    filter();
    if (returnPoint && returnPoint.from === key) restoreGroupFocus(returnPoint, key, revision);
  });
  readObjective();
  const saved = historyFilters.get(window.history.state?.[historyKey]);
  if (saved) restoreFilters(saved);
  else query.value = readSearchFromUrl();
  form.hidden = false;
  filter();
  // A direct group fragment must still locate its heading after applying filters.
  const initialGroup = groups.find(group => '#' + group.id === window.location.hash);
  if (initialGroup?.section.hidden) {
    reset();
    initialGroup.section.querySelector('h2')?.scrollIntoView();
  }
  // Even the starting view needs a snapshot before a native anchor creates an
  // entry for a local edit. Only the opaque key is written to browser history.
  rememberFilters(true);
})();
