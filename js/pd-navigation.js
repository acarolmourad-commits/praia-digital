// Accessible homepage-style navigation. No listing or form side effects.
(function () {
  'use strict';
  function init(header) {
    if (header.dataset.pdNavReady) return;
    header.dataset.pdNavReady = 'true';
    var toggle = header.querySelector('.pd-site-toggle');
    var menu = header.querySelector('.pd-site-menu');
    var groups = header.querySelectorAll('.pd-site-group');
    if (!toggle || !menu) return;
    // Keep in sync with the mobile disclosure breakpoint in pd-navigation.css.
    var mobileMenu = window.matchMedia('(max-width: 1080px)');
    var lastFocus = document.activeElement;
    document.addEventListener('focusin', function (event) { lastFocus = event.target; });
    function setGroup(group, open) {
      group.classList.toggle('is-open', open);
      group.querySelector('button').setAttribute('aria-expanded', String(open));
    }
    function closeGroups() { groups.forEach(function (g) { setGroup(g, false); }); }
    function setMenu(open) {
      header.classList.toggle('is-menu-open', open);
      toggle.setAttribute('aria-expanded', String(open));
      toggle.setAttribute('aria-label', open ? 'Fechar menu de navegação' : 'Abrir menu de navegação');
      if (!open) closeGroups();
    }
    toggle.addEventListener('click', function () { setMenu(!header.classList.contains('is-menu-open')); });
    groups.forEach(function (group) {
      var button = group.querySelector('button');
      button.addEventListener('click', function () {
        var open = !group.classList.contains('is-open');
        closeGroups(); setGroup(group, open);
      });
      // One activation, one toggle: hover/focus must not open the group before
      // the same pointer or keyboard activation immediately closes it again.
      group.addEventListener('focusout', function (event) {
        if (!group.contains(event.relatedTarget)) setGroup(group, false);
      });
    });
    document.addEventListener('click', function (event) {
      if (!header.contains(event.target)) { setMenu(false); closeGroups(); }
      if (!header.contains(document.activeElement)) lastFocus = document.activeElement;
    });
    header.addEventListener('keydown', function (event) {
      if (event.key !== 'Escape') return;
      var group = event.target.closest('.pd-site-group');
      if (group && group.classList.contains('is-open')) {
        group.querySelector('button').focus(); setGroup(group, false);
      } else { setMenu(false); toggle.focus(); }
    });
    menu.addEventListener('click', function (event) { if (event.target.closest('a')) setMenu(false); });
    function onLayoutChange(event) {
      var focused = document.activeElement;
      // The CSS breakpoint can already have hidden the old control and blurred it.
      if ((focused === document.body || focused === document.documentElement) &&
          lastFocus && header.contains(lastFocus) && !lastFocus.getClientRects().length) {
        focused = lastFocus;
      }
      var group = focused && focused.closest('.pd-site-group');
      setMenu(false);
      // A control such as Search stays visible in both layouts; leave its focus alone.
      if (!focused || !header.contains(focused) || focused.getClientRects().length || !document.hasFocus()) return;
      var fallback = event.matches ? toggle : group ? group.querySelector('button') : menu.querySelector('.pd-site-label');
      if (fallback && fallback.getClientRects().length) fallback.focus({preventScroll:true});
    }
    if (mobileMenu.addEventListener) mobileMenu.addEventListener('change', onLayoutChange);
    else mobileMenu.addListener(onLayoutChange);
  }
  function boot() { document.querySelectorAll('.pd-site-header').forEach(init); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
