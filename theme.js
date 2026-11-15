/* Shared header for the Paradox pages: nav tabs with icons + the account chip.
   Used by app.js (the main app) and rules.html so both always look the same. */
(function () {
  'use strict';

  // Simple solid glyphs, drawn for this site (currentColor, 24x24).
  var ICONS = {
    home: '<path d="M12 3 2 12h3v8h5.5v-5.5h3V20H19v-8h3z"/>',
    trophy: '<path d="M7 3h10v2.2h3V8a4 4 0 0 1-3.6 4A5.2 5.2 0 0 1 13 14.9V17h3v3H8v-3h3v-2.1A5.2 5.2 0 0 1 7.6 12 4 4 0 0 1 4 8V5.2h3zM6 7.2V8a2 2 0 0 0 1 1.7V7.2zm12 0h-1v2.5A2 2 0 0 0 18 8z"/>',
    server: '<path d="M4 4h16a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zm0 7h16a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1zm0 7h16a1 1 0 0 1 1 1v1a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-1a1 1 0 0 1 1-1z"/><circle cx="6.5" cy="7" r="1" fill="#070c18"/><circle cx="6.5" cy="14" r="1" fill="#070c18"/>',
    chat: '<path d="M4 4h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-7l-5 4v-4H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/>',
    book: '<path d="M12 5.2C10 3.6 7 3 3 3v15c4 0 7 .6 9 2.1 2-1.5 5-2.1 9-2.1V3c-4 0-7 .6-9 2.2zM11 18.1c-1.5-.8-3.5-1.2-6-1.3V5.1c2.4.2 4.4.7 6 1.7zm8-1.3c-2.5.1-4.5.5-6 1.3V6.8c1.6-1 3.6-1.5 6-1.7z"/>',
    plus: '<path d="M11 4h2v7h7v2h-7v7h-2v-7H4v-2h7z"/>',
    calendar: '<path d="M7 2h2v2h6V2h2v2h3a1 1 0 0 1 1 1v15a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h3zM5 9v10h14V9zm2 2h3v3H7z"/>',
  };
  var ICON_FOR = {
    'dashboard': 'home', 'competitions': 'home', 'my dashboard': 'home',
    'organizer': 'trophy', 'servers': 'server', 'chat': 'chat', 'rules': 'book',
    'join': 'plus', 'schedule': 'calendar', 'create account': 'plus', 'sign in to join': 'plus',
  };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function svg(name) {
    return ICONS[name] ? '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">' + ICONS[name] + '</svg>' : '';
  }

  function navHtml(items) {
    return items.map(function (i) {
      return '<a class="pill' + (i.on ? ' on' : '') + '" href="' + esc(i.href) + '">' +
        svg(ICON_FOR[String(i.label).toLowerCase()]) + '<span>' + esc(i.label) + '</span></a>';
    }).join('');
  }

  function signedIn() {
    try { return !!localStorage.getItem('pdx_key'); } catch (e) { return false; }
  }
  // Account chip: a ring avatar with a green dot when signed in, otherwise a "Sign in" tab.
  function whoHtml(homeHref, name) {
    if (!signedIn()) return '<a class="pill signin" href="' + esc(homeHref) + '"><span>Sign in</span></a>';
    return '<a class="avatar" href="' + esc(homeHref) + '" title="' + esc(name ? name + ' — your dashboard' : 'Your dashboard') + '" aria-label="Your dashboard">' +
      '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="8.2" r="3.6"/><path d="M4.6 20.2c.4-4 3.4-6.2 7.4-6.2s7 2.2 7.4 6.2"/></svg>' +
      '<i class="dot" aria-hidden="true"></i></a>';
  }

  function mount(navEl, whoEl, items, homeHref, name) {
    if (navEl) navEl.innerHTML = navHtml(items);
    if (whoEl) whoEl.innerHTML = whoHtml(homeHref || '?', name);
  }

  // If a generated background (bg.webp) has been added next to the site, use it instead of the CSS fallback art.
  try {
    var probe = new Image();
    probe.onload = function () { document.documentElement.classList.add('has-bg'); };
    probe.src = 'bg.webp';
  } catch (e) {}

  window.PXTheme = { navHtml: navHtml, whoHtml: whoHtml, mount: mount, svg: svg };
})();
