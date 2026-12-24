(function () {
  'use strict';

  var API = window.PARADOX_API;
  var P = new URLSearchParams(location.search);
  var app = document.getElementById('app');
  var navEl = document.getElementById('nav');
  var statusEl = document.getElementById('status');
  var toastEl = document.getElementById('toast');
  var pollTimer = null;
  var SESSION = null; // {display_name, ingame_name, staff_role, email}

  // ---------------------------------------------------------------- credential

  var LS = 'pdx_key';
  function lsGet() { try { return localStorage.getItem(LS) || ''; } catch (e) { return ''; } }
  function lsSet(v) { try { localStorage.setItem(LS, v); } catch (e) {} }
  function lsClear() { try { localStorage.removeItem(LS); } catch (e) {} }

  // A key arriving in the URL (magic link / invite) is stored, then scrubbed from the bar.
  var urlKey = P.get('k') || P.get('key') || P.get('t') || P.get('s') || '';
  if (urlKey) {
    lsSet(urlKey);
    ['k', 'key', 't', 's'].forEach(function (p) { P.delete(p); });
    var clean = location.pathname + (P.toString() ? '?' + P.toString() : '');
    try { history.replaceState({}, '', clean); } catch (e) {}
  }
  function KEY() { return lsGet(); }

  // ---------------------------------------------------------------- net

  function get(params) {
    if (KEY() && !params.key) params.key = KEY();
    var qs = Object.keys(params).map(function (k) {
      return encodeURIComponent(k) + '=' + encodeURIComponent(params[k]);
    }).join('&');
    return fetch(API + '?' + qs, { method: 'GET' }).then(readJson).catch(netErr);
  }
  function post(body) {
    if (KEY() && !body.key) body.key = KEY();
    return fetch(API, { method: 'POST', body: JSON.stringify(body) }).then(readJson).catch(netErr);
  }
  function readJson(r) {
    return r.text().then(function (t) {
      try { return JSON.parse(t); } catch (e) { return { ok: false, error: 'Bad response: ' + t.slice(0, 160) }; }
    });
  }
  function netErr() { return { ok: false, error: 'Network error — check your connection.', net: true }; }
  // Only a real "your key is not valid" answer should sign the user out.
  function authFailed(r) {
    return !r.net && !r.ok && /sign in|signed in|not an organizer|session expired|not valid/i.test(r.error || '');
  }

  // ---------------------------------------------------------------- helpers

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function ago(v) {
    if (!v) return '';
    var t = typeof v === 'number' ? v : Date.parse(v);
    if (!t) return '';
    var s = Math.max(0, Math.floor((Date.now() - t) / 1000));
    if (s < 60) return s + 's ago';
    if (s < 3600) return Math.floor(s / 60) + 'm ago';
    if (s < 86400) return Math.floor(s / 3600) + 'h ago';
    return Math.floor(s / 86400) + 'd ago';
  }
  function until(v) {
    if (!v) return '';
    var d = Math.round((Date.parse(v) - Date.now()) / 3.6e6);
    if (isNaN(d)) return '';
    return d <= 0 ? 'now' : (d < 48 ? d + 'h' : Math.round(d / 24) + 'd');
  }
  function toast(msg, kind) {
    toastEl.textContent = msg;
    toastEl.className = kind || '';
    toastEl.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { toastEl.hidden = true; }, 3500);
  }
  function msgBox(t, k) { return '<div class="msg ' + (k || 'info') + '">' + esc(t) + '</div>'; }
  function setStatus(s) { statusEl.textContent = s; }
  function stopPoll() { if (pollTimer) { clearInterval(pollTimer); pollTimer = null; } }
  function startPoll(fn, ms) { stopPoll(); pollTimer = setInterval(fn, ms || 45000); }
  function nav(items) {
    items = items.concat([
      KEY() ? { label: 'Schedule', href: '?view=schedule', on: /[?&]view=schedule/.test(location.search) } : null,
      { label: 'Servers', href: '?view=servers', on: /[?&]view=servers/.test(location.search) },
      { label: 'Chat', href: '?view=chat', on: /[?&]view=chat/.test(location.search) },
      { label: 'Past events', href: '?view=past', on: /[?&]view=past/.test(location.search) },
      { label: 'Rules', href: 'rules.html' },
    ]).filter(Boolean);   // after concat: signed-out visitors have a null Schedule entry
    var whoEl = document.getElementById('who');
    if (window.PXTheme) {
      PXTheme.mount(navEl, whoEl, items, '?', SESSION && (SESSION.ingame_name || SESSION.display_name));
      return;
    }
    navEl.innerHTML = items.map(function (i) {
      return '<a class="pill' + (i.on ? ' on' : '') + '" href="' + esc(i.href) + '">' + esc(i.label) + '</a>';
    }).join('');
  }
  function streakCell(n) {
    n = Number(n) || 0;
    if (n > 0) return '<span class="streak-up">W' + n + '</span>';
    if (n < 0) return '<span class="streak-dn">L' + (-n) + '</span>';
    return '<span class="hint">–</span>';
  }
  function stateTag(s) {
    var m = { pending: '', ready: 'amber', reported: 'blue', disputed: 'red', confirmed: 'good', complete: 'good' };
    return '<span class="tag ' + (m[s] || '') + '">' + esc(s) + '</span>';
  }

  app.addEventListener('click', function (e) {
    var b = e.target.closest('[data-act]');
    if (!b) return;
    var act = b.getAttribute('data-act');
    if (ACTIONS[act]) { e.preventDefault(); ACTIONS[act](b); }
  });
  app.addEventListener('submit', function (e) { e.preventDefault(); });
  // Picking a saved team fills the form in; it can still be edited before registering.
  app.addEventListener('change', function (e) {
    if (!e.target.matches('[data-teamsel]')) return;
    var form = e.target.closest('[data-teamform]'), o = e.target.selectedOptions[0];
    var mates = JSON.parse(o.getAttribute('data-mates') || '[]');
    form.querySelector('[data-teamname]').value = o.getAttribute('data-name') || '';
    [].forEach.call(form.querySelectorAll('[data-mate]'), function (el, i) { el.value = mates[i] || ''; });
  });

  // ---------------------------------------------------------------- router

  function route() {
    stopPoll();
    var comp = P.get('comp'), view = P.get('view');

    if (view === 'admin') {
      if (!KEY()) return renderHome('Sign in to reach the organizer console.');
      return get({ fn: 'whoami' }).then(function (r) {
        if (!r.ok) { if (authFailed(r)) lsClear(); return renderHome(r.error); }
        SESSION = r.account;
        return SESSION.staff_role ? renderAdmin() : renderDashboard();
      });
    }
    if (view === 'servers') return renderServers();     // public, no sign-in needed
    if (view === 'past') return renderPast();           // public, no sign-in needed
    if (view === 'chat') { if (!KEY()) return renderHome('Sign in to use chat.'); return renderChat(); }
    if (view === 'schedule') { if (!KEY()) return renderHome('Sign in to set your schedule.'); return renderSchedule(); }
    if (comp && view === 'join') return renderJoin(comp);
    if (comp && view === 'team') return renderTeam(comp, P.get('p'));
    if (comp) return renderCompetition(comp);          // public, no sign-in needed
    if (view === 'register') return renderRegister();
    if (!KEY()) return renderHome();

    get({ fn: 'whoami' }).then(function (r) {
      if (!r.ok) { if (authFailed(r)) lsClear(); return renderHome(r.error); }
      SESSION = r.account;
      renderDashboard();
    });
  }

  // ---------------------------------------------------------------- past events

  function pastRows(past) {
    return '<div class="panel"><table><tbody>' + past.map(function (p) {
      var isSeason = p.kind === 'season';
      return '<tr><td><a href="?comp=' + esc(p.slug) + '">' + esc(isSeason ? p.name + ' — ' + p.season : p.name) + '</a> ' +
        '<span class="hint">' + esc(isSeason ? 'ladder season' : p.kind === 'ladder' ? 'ladder' : String(p.type).replace('_', ' ')) + '</span></td>' +
        '<td>🏆 ' + esc(isSeason ? p.champion : (p.winner || '—')) + '</td>' +
        '<td class="hint num">' + esc(String(p.date || '').slice(0, 10)) + '</td></tr>';
    }).join('') + '</tbody></table></div>';
  }
  function renderPast() {
    nav([KEY() ? { label: 'Dashboard', href: '?' } : { label: 'Competitions', href: '?' }]);
    setStatus('');
    get({ fn: 'list' }).then(function (r) {
      var past = (r && r.past) || [];
      app.innerHTML = '<h1>Past events</h1><p class="sub">Finished tournaments, ended ladders and closed ladder seasons, newest first. Each keeps its final standings.</p>' +
        (past.length ? pastRows(past) : '<div class="panel hint">Nothing has finished yet.</div>');
    });
  }

  // ---------------------------------------------------------------- home / auth

  function renderHome(note) {
    nav([{ label: 'Competitions', href: '?', on: true }]);
    setStatus('');
    get({ fn: 'list' }).then(function (r) {
      var hasPast = !!(r && r.past);
      // finished tournaments move down to "Past events" (when the server sends them)
      var cards = (r.ok ? r.competitions : []).filter(function (c) {
        return !(hasPast && c.status === 'complete');
      }).map(function (c) {
        return '<a class="card" href="?comp=' + esc(c.slug) + '"><div class="t">' + esc(c.name) +
          '</div><div class="m">' + esc(c.type.replace('_', ' ')) + ' · ' + esc(c.status) + '</div></a>';
      }).join('');
      var pastHtml = (r.past || []).length
        ? '<p class="hint" style="margin-top:10px"><a href="?view=past">Past events and champions →</a></p>' : '';
      if (!cards) cards = '<div class="panel hint">Nothing is running right now — check back soon.</div>';
      app.innerHTML =
        (note ? msgBox(note, 'info') : '') +
        '<h1>Paradox competitions</h1><p class="sub">Sign in to join events and report matches.</p>' +
        '<div class="cards">' + cards + '</div>' + pastHtml +
        '<h2>Sign in</h2><div class="panel form-narrow">' +
        '<form id="loginF"><label>With your email</label>' +
        '<input name="email" type="email" placeholder="you@example.com" required>' +
        '<button type="submit">Email me a sign-in link</button>' +
        '<div id="loginMsg"></div></form>' +
        '<hr style="border:none;border-top:1px solid var(--border);margin:16px 0">' +
        '<form id="keyF"><label>…or paste your key</label>' +
        '<input name="key" placeholder="the key you saved at signup" autocomplete="off">' +
        '<button class="small ghost" type="submit">Sign in with key</button></form>' +
        '<p class="hint" style="margin-top:14px">New here? <a href="?view=register">Create an account</a>.<br>' +
        'Lost your key and no email on your account? Ask an organizer in Discord to reset it.</p>' +
        '</div>';
      document.getElementById('loginF').addEventListener('submit', function (e) {
        e.preventDefault();
        var em = e.target.email.value.trim();
        document.getElementById('loginMsg').innerHTML = '<p class="hint">Sending…</p>';
        post({ fn: 'login', email: em }).then(function (res) {
          document.getElementById('loginMsg').innerHTML = msgBox(res.message || res.error, res.ok ? 'ok' : 'err');
        });
      });
      document.getElementById('keyF').addEventListener('submit', function (e) {
        e.preventDefault();
        var k = e.target.key.value.trim();
        if (k) { lsSet(k); location.search = ''; }
      });
    });
  }

  // ---------------------------------------------------------------- servers (public)

  function renderServers() {
    nav([{ label: 'Competitions', href: '?' }]);
    setStatus('');
    load();
    startPoll(load, 30000);
    function load() {
      get({ fn: 'servers' }).then(function (r) {
        var servers = (r && r.servers) || [];
        var cacheStale = !!(r && r.stale && r.source === 'jkhub-cache');
        var meta = cacheStale
          ? ' <span class="hint">· backup list, updated ' + ago(r.updated * 1000) + '</span>'
          : ' <span class="hint">· live · <a href="#" data-act="serversRefresh">refresh</a></span>';
        var head = '<h1>Paradox servers' + meta + '</h1>' +
          '<p class="sub">Status from the JKHub master server list. Open servers need no account and no Discord. 🔒 means the server needs a password right now.</p>' +
          '<div class="msg info" style="display:flex;flex-wrap:wrap;gap:10px;align-items:center">Want a private server, one-click launch or match history? ' +
          '<a class="btn" style="margin:0" href="https://prdx.academy/" target="_blank" rel="noopener">Open prdx::academy ↗</a> ' +
          '<span class="hint">(Discord sign-in for private servers)</span></div>';
        if (r && r.error) { app.innerHTML = head + msgBox(r.error, 'err'); return; }
        var warn = cacheStale
          ? msgBox('The live JKHub list is unreachable, so this is the backup feed from ' +
              ago(r.updated * 1000).replace(' ago', '') + ' ago — player counts may be out of date. The join links still work.', 'err')
          : '';
        if (!servers.length) {
          app.innerHTML = head + warn + '<div class="panel hint">No Paradox servers are responding right now. They may be restarting — check back in a minute.</div>';
          return;
        }
        app.innerHTML = head + warn + '<div class="cards">' + servers.map(function (s) { return serverCard(s, cacheStale, r.updated); }).join('') + '</div>';
      });
    }
    ACTIONS.serversRefresh = function () { load(); };
  }
  function serverCard(s, stale, updatedSec) {
    var addr = s.ip + ':' + s.port;
    var full = s.max ? Math.round((s.players / s.max) * 100) : 0;
    var botNote = s.bots ? ' <span class="hint">(+' + s.bots + ' bot' + (s.bots === 1 ? '' : 's') + ')</span>' : '';
    var names = (!stale && (s.names || []).length) ? '<div class="hint" style="margin-top:4px">' + s.names.map(esc).join(', ') + '</div>' : '';
    var cachedNote = (!stale && s.cached) ? ' <span class="hint" title="JKHub had no fresh reply from this server — last known count">· cached</span>' : '';
    var playerLine = stale
      ? '<div style="margin:8px 0 4px" class="hint">Players: last known ' + s.players + ' / ' + s.max +
          (updatedSec ? ' (' + ago(updatedSec * 1000) + ')' : '') + '</div>'
      : '<div style="margin:8px 0 4px">Players: ' + s.players + ' / ' + s.max + botNote + cachedNote + '</div>' +
          '<div style="height:5px;background:var(--border);border-radius:3px;overflow:hidden"><div style="height:100%;width:' + full + '%;background:var(--accent)"></div></div>';
    var pw = s.locked && s.password ? s.password : '';
    var lockLine = !s.locked ? '' : '<div class="hint" style="margin-top:10px">' +
      (pw ? 'Password: <b>' + esc(pw) + '</b> (already in the buttons below)'
        : s.password_known ? '<a href="?">Sign in</a> to get the password.'
        : 'Ask an organizer for the password.') + '</div>';
    return '<div class="card" style="cursor:default">' +
      '<div class="t">' + esc(s.name) + (s.locked ? ' <span class="tag amber" title="This server needs a password to join">🔒 Password</span>' : '') + '</div>' +
      '<div class="m">' + esc(s.gametype) + ' · ' + esc(s.map) + (s.location ? ' · ' + esc(s.location) : '') + '</div>' +
      (s.mod ? '<div class="m hint">' + esc(s.mod) + '</div>' : '') +
      playerLine +
      names + lockLine +
      '<div class="inline-actions" style="margin-top:12px">' +
      '<button class="btn" data-act="copyConnect" data-copy="/' + (pw ? 'password ' + esc(pw) + ';' : '') + 'connect ' + esc(addr) + '">Copy /connect</button>' +
      '<a class="btn ghost" href="steam://run/6020//' + (pw ? '+set password ' + esc(pw) + ' ' : '') + '+connect ' + esc(addr) + '" title="Opens Steam and joins this server">Steam ↗</a>' +
      // an EternalJK link can't carry a password, so on a locked server it would only get turned away
      (s.locked ? '' : '<a class="btn ghost" href="eternaljk://' + esc(addr) + '" title="Opens EternalJK and joins this server">EternalJK ↗</a>') +
      '</div><div class="hint" style="margin-top:6px">' + esc(addr) + ' · ↗ opens your game launcher</div></div>';
  }

  function renderChat() {
    nav([{ label: 'Competitions', href: '?' }]);
    setStatus('');
    var room = 'general';
    var seen = {};
    var built = false;   // once the page shell exists, polling only ever touches #chatList —
                          // never the input, or anyone mid-message loses what they typed.

    function renderMsgs(msgs) {
      msgs.forEach(function (m) { seen[m.id] = true; });
      return msgs.map(function (m) {
        var src = m.source === 'discord' ? ' <span class="hint" title="Posted in Discord">· via Discord</span>' : '';
        return '<div class="match-card" style="padding:8px 12px">' +
          '<div class="vs" style="font-size:14px"><b>' + esc(m.author_name) + '</b>' + src +
          ' <span class="hint" style="float:right">' + esc(ago(m.created_at)) + '</span></div>' +
          '<div style="margin-top:2px;white-space:pre-wrap;word-break:break-word">' + esc(m.body) + '</div></div>';
      }).join('');
    }
    function buildShell(r) {
      app.innerHTML =
        '<h1>Chat</h1><p class="sub">Shared with everyone signed in.' + ((r.linked || []).length ? ' Messages also go to ' + esc(r.linked.join(' and ')) + '.' : '') + '</p>' +
        '<div class="panel"><div id="chatList" style="max-height:60vh;overflow-y:auto;display:flex;flex-direction:column;gap:6px"></div></div>' +
        '<form id="chatF" style="margin-top:10px" class="inline-actions">' +
        '<input name="body" placeholder="Message the ladder…" maxlength="500" style="flex:1" autocomplete="off">' +
        '<button class="small" data-act="chatSend">Send</button></form><div id="chatMsg"></div>' +
        (r.can_clear ? '<p style="margin-top:14px"><button class="small ghost" data-act="chatClear">Clear chat for everyone</button></p>' : '');
      document.getElementById('chatF').addEventListener('submit', function () { ACTIONS.chatSend(); });
      document.querySelector('#chatF [name=body]').focus();
      built = true;
    }
    function load(first) {
      get({ fn: 'chat_list', room: room }).then(function (r) {
        if (!r.ok) { app.innerHTML = '<h1>Chat</h1>' + msgBox(r.error, 'err'); built = false; return; }
        if (!built) buildShell(r);
        var listEl = document.getElementById('chatList');
        var wasAtEnd = listEl.scrollTop + listEl.clientHeight >= listEl.scrollHeight - 40;
        var isNew = !first && r.messages.some(function (m) { return !seen[m.id]; });
        listEl.innerHTML = r.messages.length ? renderMsgs(r.messages) : '<p class="hint">No messages yet — say hi.</p>';
        if (first || wasAtEnd || isNew) listEl.scrollTop = listEl.scrollHeight;
      });
    }
    load(true);
    startPoll(function () { load(false); }, 6000);
  }

  function renderRegister() {
    nav([{ label: 'Competitions', href: '?' }, { label: 'Create account', href: '?view=register', on: true }]);
    setStatus('');
    app.innerHTML =
      '<h1>Create your Paradox account</h1>' +
      '<p class="sub">One account for the ladder and every tournament. No password.</p>' +
      '<div class="panel form-narrow"><form id="regF">' +
      '<label>In-game name <span class="hint">— the ONLY thing shown publicly, on the ladder and brackets. Use your JKA name so people can find you.</span></label>' +
      '<input name="ingame_name" maxlength="40" required>' +
      '<label>Private handle <span class="hint">— optional, never shown publicly; organizers use it to find your account. Leave blank to reuse your in-game name.</span></label>' +
      '<input name="display_name" maxlength="40" placeholder="optional">' +
      '<label>Email <span class="hint">— optional. With one you can get your sign-in link re-sent; without one, a lost key means asking an organizer.</span></label>' +
      '<input name="email" type="email" placeholder="optional">' +
      '<button type="submit">Create account</button><div id="regMsg"></div></form></div>';
    var f = document.getElementById('regF');
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      document.getElementById('regMsg').innerHTML = '<p class="hint">Creating…</p>';
      post({
        fn: 'register', email: f.email.value.trim(),
        display_name: f.display_name.value.trim(), ingame_name: f.ingame_name.value.trim()
      }).then(function (r) {
        if (!r.ok) { document.getElementById('regMsg').innerHTML = msgBox(r.error, 'err'); return; }
        if (!r.key) { document.getElementById('regMsg').innerHTML = msgBox(r.message || 'Check your email.', 'ok'); return; }
        lsSet(r.key);   // signed in now — but make them save the key before moving on
        app.innerHTML =
          '<h1>You’re in, ' + esc(r.account.ingame_name) + '</h1>' +
          msgBox('This is your key. Copy it somewhere safe. It’s the only way back into your account' +
            (r.emailed ? ' — we also emailed you a sign-in link.' : '. There is no email on file, so if you lose it an organizer has to reset you.'), r.emailed ? 'ok' : 'info') +
          '<div class="panel form-narrow"><div class="linkbox mono" id="keyBox">' + esc(r.key) + '</div>' +
          '<div class="inline-actions"><button class="small" data-act="copyKey">Copy key</button>' +
          '<button class="small ghost" data-act="goDash">I’ve saved it — continue</button></div></div>';
      });
    });
  }

  // ---------------------------------------------------------------- public competition view

  function renderCompetition(slug) {
    load();
    startPoll(load, 45000);
    function load() {
      get({ fn: 'state', comp: slug }).then(function (r) {
        if (!r.ok) { app.innerHTML = msgBox(r.error, 'err'); return; }
        var c = r.competition;
        var ended = c.type === 'ladder' && c.status === 'complete';
        nav([
          { label: c.name, href: '?comp=' + slug, on: true },
          KEY() ? { label: 'My dashboard', href: '?' } : { label: ended ? 'Sign in' : 'Sign in to join', href: '?' }
        ].concat(ended ? [] : [{ label: 'Join', href: '?comp=' + slug + '&view=join' }]));
        setStatus('updated ' + ago(Date.now()) + ' · auto-refresh 45s' + (c.season ? ' · season ' + c.season : ''));
        var head = '<h1>' + esc(c.name) + '</h1><p class="sub">' + esc(c.type.replace('_', ' ')) + ' · ' + esc(ended ? 'ended' : c.status) +
          ' · best of ' + esc(c.best_of) + ' to ' + esc(c.target_score) + '</p>';
        if (ended) {
          var champ = nameById(r, c.winner_id);
          head += '<div class="msg info">' + ('🏁 This ladder ended' + (c.completed_at ? ' on ' + esc(String(c.completed_at).slice(0, 10)) : '') +
            (champ ? ' — 🏆 <b>' + esc(champ) + '</b> finished #1' : '') + '. These are its final standings.') + '</div>';
        }
        var noMatches = !(r.matches || []).length;
        var pre = (c.type !== 'ladder' && noMatches) ? entrantsPanel(r) : '';
        var rules = (c.type === 'ladder')
          ? '<p class="hint" style="margin:-8px 0 20px"><a href="rules.html?comp=' + esc(slug) + '">Full ladder rules →</a></p>'
          : rulesPanel(c, r.config || {}, slug);
        if (c.type === 'ladder') app.innerHTML = head + rules + ladderView(r);
        else if (c.type === 'round_robin') app.innerHTML = head + rules + pre + (noMatches ? '' : roundRobinView(r));
        else app.innerHTML = head + rules + pre + (noMatches ? '' : bracketView(r));
        // an announcement's "Read the rules" link lands on #rules; scroll there once (the page re-draws every 45 s)
        if (location.hash === '#rules' && !window.__pxRulesShown) {
          var rl = document.getElementById('rules');
          if (rl) { rl.scrollIntoView(); window.__pxRulesShown = true; }
        }
      });
    }
  }

  function nameById(r, id) {
    var p = (r.participants || []).filter(function (x) { return x.id === id; })[0];
    return p ? p.ingame_name : '';
  }
  function rulesPanel(c, cfg, slug) {
    var secs = PXRules.competition(c, cfg);
    var joinUrl = location.origin + location.pathname + '?comp=' + slug + '&view=join';
    var md = PXRules.toMarkdown(c.name, joinUrl, secs);
    return '<h2 id="rules">Format &amp; rules</h2><div class="panel">' + PXRules.toHtml(secs) +
      '<div class="inline-actions" style="margin-top:14px"><button class="small ghost" data-act="copyRules">Copy for Discord</button></div>' +
      '<textarea id="rulesMd" hidden readonly rows="14" style="margin-top:10px">' + esc(md) + '</textarea></div>';
  }
  // What an event shows before anyone is in it.
  function nobodyYet(c) {
    var team = c.team_size > 0;
    if (c.status === 'draft') return '<div class="panel hint">Signups haven’t opened yet.</div>';
    var open = c.type === 'ladder' ? c.status !== 'complete' : c.status === 'signups';
    return '<div class="panel hint">' + (team ? 'No teams signed up yet.' : 'No players signed up yet.') +
      (open ? ' <a href="?comp=' + esc(c.slug) + '&view=join">' + (team ? 'Register the first team' : 'Be the first to join') + ' →</a>' : '') + '</div>';
  }
  function entrantsPanel(r) {
    var e = (r.participants || []).filter(function (p) { return p.status === 'active'; });
    if (!e.length) return nobodyYet(r.competition);
    return '<h2>' + (r.competition.team_size > 0 ? 'Teams' : 'Entrants') + ' (' + e.length + ')</h2><div class="panel"><table><tbody>' +
      e.sort(function (a, b) { return String(a.ingame_name).localeCompare(String(b.ingame_name)); })
        .map(function (p) {
          return '<tr><td>' + esc(p.ingame_name) + ((p.roster || []).length ? ' <span class="hint">(' + p.roster.map(esc).join(', ') + ')</span>' : '') + '</td></tr>';
        }).join('') +
      '</tbody></table><p class="hint">The bracket is drawn when an organizer starts the tournament.</p></div>';
  }
  function ladderView(r) {
    var s = r.standings || [];
    if (!s.length) return nobodyYet(r.competition);
    var pts = r.competition.ladder_mode === 'points';
    var note = pts
      ? '<p class="hint">Points ladder — challenge anyone, any rank. Beating a higher-ranked player pays big; beating a lower-ranked one pays little. ' +
        'Max ' + r.config.pts_pairLimit + ' matches between the same two players per ' + r.config.pts_pairWindowHours + 'h.</p>'
      : '<p class="hint">Challenge up to ' + r.config.challenge_range + ' positions above you · drop after ' + r.config.inactivity_days + ' days idle.</p>';
    var rows = s.map(function (p) {
      var flags = (p.flags || '').split(/\s+/).filter(Boolean).map(function (f) {
        return '<span class="tag ' + (f === 'inactive' ? '' : 'amber') + '">' + esc(f) + '</span>';
      }).join(' ');
      var roster = (p.roster || []).length ? ' <span class="hint">(' + p.roster.map(esc).join(', ') + ')</span>' : '';
      var away = (p.away_until && Date.parse(p.away_until) > Date.now())
        ? ' <span class="tag">away · back ' + esc(String(p.away_until).slice(0, 10)) + '</span>' : '';
      return '<tr><td class="rank">' + p.position + '</td><td>' + esc(p.ingame_name) + roster + away + ' ' + flags + '</td>' +
        (pts ? '<td class="num"><b>' + p.points + '</b></td>' : '') +
        '<td class="num">' + p.wins + '–' + p.losses + '</td><td class="num">' + streakCell(p.streak) + '</td>' +
        '<td class="hint">' + (p.last_match_at ? ago(p.last_match_at) : 'never') + '</td></tr>';
    }).join('');
    var chal = (r.challenges || []).filter(function (x) { return x.state === 'pending'; });
    var chalHtml = chal.length ? '<h2>Open challenges</h2><div class="panel"><table><tbody>' + chal.map(function (x) {
      return '<tr><td>' + esc(nameById(r, x.challenger_id)) + ' → ' + esc(nameById(r, x.defender_id)) +
        '</td><td class="hint num">accept within ' + until(x.accept_by) + '</td></tr>';
    }).join('') + '</tbody></table></div>' : '';
    var seasons = r.seasons || [];
    var hist = seasons.length ? '<h2>Past seasons</h2>' + seasons.map(function (s) {
      var sp = s.standings.length && s.standings[0].points !== undefined;
      return '<details class="panel"><summary><b>' + esc(s.name) + '</b> · 🏆 ' + esc(s.champion) +
        ' <span class="hint">· closed ' + esc(String(s.closed_at).slice(0, 10)) + '</span></summary>' +
        '<table style="margin-top:10px"><thead><tr><th>#</th><th>Player</th>' + (sp ? '<th class="num">Points</th>' : '') + '<th class="num">W–L</th></tr></thead><tbody>' +
        s.standings.map(function (p) {
          return '<tr><td class="rank">' + p.position + '</td><td>' + esc(p.name) + '</td>' + (sp ? '<td class="num">' + p.points + '</td>' : '') +
            '<td class="num">' + p.wins + '–' + p.losses + '</td></tr>';
        }).join('') + '</tbody></table></details>';
    }).join('') : '';
    return note + '<div class="panel"><table><thead><tr><th>#</th><th>' + (r.competition.team_size > 0 ? 'Team' : 'Player') + '</th>' + (pts ? '<th class="num">Points</th>' : '') + '<th class="num">W–L</th>' +
      '<th class="num">Streak</th><th>Last played</th></tr></thead><tbody>' + rows + '</tbody></table></div>' + chalHtml + hist;
  }
  function roundRobinView(r) {
    var s = r.standings || [];
    var stand = s.length ? '<div class="panel"><table><thead><tr><th>#</th><th>' + (r.competition.team_size > 0 ? 'Team' : 'Player') + '</th><th class="num">W–L</th><th class="num">Diff</th></tr></thead><tbody>' +
      s.map(function (p) {
        var roster = (p.roster || []).length ? ' <span class="hint">(' + p.roster.map(esc).join(', ') + ')</span>' : '';
        return '<tr><td class="rank">' + p.rank + '</td><td>' + esc(p.ingame_name) + roster + '</td>' +
          '<td class="num">' + p.w + '–' + p.l + '</td><td class="num">' + (p.rf - p.ra >= 0 ? '+' : '') + (p.rf - p.ra) + '</td></tr>';
      }).join('') + '</tbody></table></div>' : '<div class="panel hint">Standings appear once matches are played.</div>';
    return '<h2>Standings</h2>' + stand + '<h2>Fixtures</h2>' + fixtureList(r);
  }
  function fixtureList(r) {
    var byRound = {};
    (r.matches || []).forEach(function (m) { (byRound[m.round] = byRound[m.round] || []).push(m); });
    var rounds = Object.keys(byRound).sort(function (a, b) { return a - b; });
    if (!rounds.length) return '<div class="panel hint">No fixtures yet.</div>';
    return rounds.map(function (rd) {
      return '<div class="panel"><h3 style="margin:0 0 8px;color:var(--muted)">Round ' + esc(rd) + '</h3><table><tbody>' +
        byRound[rd].map(function (m) {
          var done = m.state === 'confirmed' || m.state === 'complete';
          return '<tr><td>' + esc(m.slot_a || 'TBD') + ' <span class="hint">vs</span> ' + esc(m.slot_b || 'TBD') + '</td>' +
            '<td class="num">' + (done ? (m.score_a + '–' + m.score_b) : stateTag(m.state)) + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }).join('');
  }
  function bracketView(r) {
    var ms = r.matches || [];
    if (!ms.length) return '<div class="panel hint">Bracket not generated yet.</div>';
    var champ = r.competition.winner_id ? msgBox('🏆 Champion: ' + nameById(r, r.competition.winner_id), 'ok') : '';
    function section(title, list) {
      if (!list.length) return '';
      var byRound = {};
      list.forEach(function (m) { (byRound[m.round] = byRound[m.round] || []).push(m); });
      var cols = Object.keys(byRound).sort(function (a, b) { return a - b; }).map(function (rd) {
        return '<div class="round"><h3>' + esc(byRound[rd][0].label || ('Round ' + rd)) + '</h3>' +
          byRound[rd].map(matchMini).join('') + '</div>';
      }).join('');
      return '<h2>' + title + '</h2><div class="rounds">' + cols + '</div>';
    }
    function matchMini(m) {
      var done = m.state === 'confirmed' || m.state === 'complete';
      function side(nm, sc, id) {
        var cls = done ? (m.winner_id === id && id ? 'win' : 'lose') : '';
        return '<div class="side ' + cls + '"><span>' + esc(nm || 'TBD') + '</span><span class="s">' + (done ? esc(sc) : '') + '</span></div>';
      }
      return '<div class="match">' + side(m.slot_a, m.score_a, m.pa_id) + side(m.slot_b, m.score_b, m.pb_id) +
        (done ? '' : '<div class="foot">' + esc(m.state) + '</div>') + '</div>';
    }
    var hasB = ms.some(function (m) { return m.bracket; });
    if (!hasB) return champ + section('Bracket', ms);
    return champ + section('Winners bracket', ms.filter(function (m) { return m.bracket === 'W'; })) +
      section('Losers bracket', ms.filter(function (m) { return m.bracket === 'L'; })) +
      section('Grand final', ms.filter(function (m) { return m.bracket === 'GF'; }));
  }

  // ---------------------------------------------------------------- join

  function renderJoin(slug) {
    if (!KEY()) {
      nav([{ label: 'Competitions', href: '?' }]);
      app.innerHTML = msgBox('Sign in first, then you can join with one click.', 'info') +
        '<p><a class="btn" href="?">Sign in</a> &nbsp; <a class="btn ghost" href="?view=register">Create account</a></p>' +
        '<p class="hint"><a href="?comp=' + esc(slug) + '">← back to ' + esc(slug) + '</a></p>';
      return;
    }
    Promise.all([get({ fn: 'state', comp: slug }), get({ fn: 'me' })]).then(function (got) {
      var r = got[0], me = got[1];
      if (!r.ok) { app.innerHTML = msgBox(r.error, 'err'); return; }
      if (authFailed(me)) { lsClear(); return renderHome('Please sign in again.'); }
      if (!me.ok) { app.innerHTML = msgBox(me.error, 'err'); return; }
      var c = r.competition;
      nav([{ label: c.name, href: '?comp=' + slug }, { label: 'Join', href: '?comp=' + slug + '&view=join', on: true }]);
      if (c.type === 'ladder' && c.status === 'complete') {
        app.innerHTML = '<h1>' + esc(c.name) + '</h1><div class="msg info">This ladder has ended, so it can’t be joined any more. <a href="?">See what’s on now →</a></div>';
        return;
      }
      var back = '<p><a class="btn" href="?">My dashboard</a> &nbsp; <a class="btn ghost" href="?comp=' + esc(slug) + '">View ' + esc(c.name) + '</a></p>';
      var mine = (me.enrollments || []).filter(function (e) { return e.comp_slug === c.slug; })[0];
      if (mine) {
        app.innerHTML = '<h1>' + esc(c.name) + '</h1>' + msgBox(
          mine.status === 'pending' ? 'You’re signed up. An organizer still has to approve you.'
            : mine.status === 'active' ? 'You’re already in.'
            : 'You already have an entry here (' + mine.status + '). Ask an organizer if you want back in.', 'info') +
          (mine.team_size && !mine.roster_lock ? '<p><a href="?comp=' + esc(slug) + '&view=team">Manage your team →</a></p>' : '') + back;
        return;
      }
      if (c.type !== 'ladder' && c.status !== 'signups') {
        app.innerHTML = '<h1>' + esc(c.name) + '</h1>' + msgBox(c.status === 'draft' ? 'Signups haven’t opened yet.' : 'Signups are closed for this event.', 'info') + back;
        return;
      }
      var team = c.team_size > 0;
      var gate = !c.auto_approve ? 'An organizer approves each ' + (team ? 'team' : 'player') + ' before ' + (team ? 'it’s' : 'they’re') + ' in.'
        : team ? 'Your team is in as soon as you register.' : 'One click and you’re in.';
      var head = '<h1>Join ' + esc(c.name) + '</h1><p class="sub">' + esc(c.type.replace('_', ' ')) + ' · ' + esc(c.status) +
        (team ? ' · teams of ' + c.team_size : '') + '</p>';
      if (!team) {
        app.innerHTML = head + '<div class="panel"><p>' + gate + '</p>' +
          '<button data-act="joinNow" data-c="' + esc(slug) + '">Join ' + esc(c.name) + '</button>' +
          '<div id="joinMsg"></div></div>';
        return;
      }
      post({ fn: 'team_list' }).then(function (tr) {
        app.innerHTML = head + teamForm(c, me.account, (tr && tr.ok && tr.teams) || [], gate);
      });
    });
  }

  // One form for every team event, ladder or tournament: a box per teammate, filled in
  // from a saved team when there is one.
  function mateBoxes(count, names) {
    var boxes = '';
    for (var i = 1; i <= count; i++) {
      boxes += '<label for="tm' + i + '">' + (count === 1 ? 'Teammate' : 'Teammate ' + i) + '</label>' +
        '<input id="tm' + i + '" data-mate maxlength="60" autocomplete="off" placeholder="Their in-game name" value="' + esc(names[i - 1] || '') + '">';
    }
    return boxes;
  }
  function teamForm(c, account, saved, gate) {
    var boxes = mateBoxes(c.team_size - 1, []);
    return '<form class="panel form-narrow" data-teamform>' +
      '<p>' + gate + ' One player registers for the whole team. Teammates don’t need an account.</p>' +
      (saved.length ? '<label for="tmSaved">Use a saved team</label><select id="tmSaved" data-teamsel><option value="">New team</option>' +
        saved.map(function (t) {
          var mates = (t.members || []).filter(function (m) { return m.account_id !== account.id; }).map(function (m) { return m.name; });
          return '<option value="' + esc(t.id) + '" data-name="' + esc(t.name) + '" data-mates="' + esc(JSON.stringify(mates)) + '">' + esc(t.name) + '</option>';
        }).join('') + '</select>' : '') +
      '<label for="tmName">Team name</label><input id="tmName" data-teamname maxlength="60" autocomplete="off" placeholder="e.g. Red Sabers">' +
      '<label for="tmCap">Captain (you)</label><input id="tmCap" value="' + esc(account.ingame_name) + '" disabled>' +
      boxes +
      '<label><input type="checkbox" data-savechk checked style="width:auto"> Remember this team for next time</label>' +
      '<button type="submit" data-act="joinTeam" data-c="' + esc(c.slug) + '">Register team</button>' +
      '<div class="joinMsg" role="status"></div></form>';
  }

  // Changing who's on a team that's already registered. The captain opens it for their own
  // team; an organizer opens it from the console with the entry's id.
  function renderTeam(slug, partId) {
    if (!KEY()) return renderHome('Sign in to change your team.');
    (partId ? get({ fn: 'admin', comp: slug }) : get({ fn: 'me' })).then(function (r) {
      if (!r.ok) { if (authFailed(r) && !partId) { lsClear(); return renderHome('Please sign in again.'); } app.innerHTML = msgBox(r.error, 'err'); return; }
      var t;
      if (partId) {
        var p = (r.participants || []).filter(function (x) { return x.id === partId; })[0], c = r.competition;
        if (p && c && Number(c.team_size) > 0) {
          var ros = []; try { ros = JSON.parse(p.roster_json || '[]'); } catch (e) {}
          var cap = p.account_id ? ros.filter(function (m) { return m.account_id === p.account_id; })[0] : null;
          t = { id: p.id, comp: c.name, name: p.ingame_name || p.display_name, slots: Number(c.team_size) - (p.account_id ? 1 : 0),
            captain: p.account_id ? (cap ? cap.name : 'the player who registered') : '',
            mates: ros.filter(function (m) { return m !== cap; }).map(function (m) { return m.name; }),
            lock: c.status === 'complete' ? 'this event is finished' : '', handoff: c.status !== 'complete', back: '?view=admin&comp=' + encodeURIComponent(slug) };
        }
      } else {
        var e = (r.enrollments || []).filter(function (x) { return x.comp_slug === slug && x.team_size; })[0];
        if (e) t = { id: e.participant_id, comp: e.comp_name, name: e.team_name, slots: e.team_size - 1, captain: r.account.ingame_name,
          mates: e.teammates || [], lock: e.roster_lock,
          handoff: e.comp_status !== 'complete' && ['active', 'pending'].indexOf(e.status) >= 0, back: '?' };
      }
      nav([{ label: partId ? 'Organizer' : 'Dashboard', href: t ? t.back : '?' }]);
      if (!t) { app.innerHTML = msgBox('No team of yours is entered in this event.', 'info') + '<p><a class="btn" href="?">My dashboard</a></p>'; return; }
      var head = '<h1>' + esc(t.name) + '</h1><p class="sub">Team in ' + esc(t.comp) + '</p>';
      var back = '<a class="btn ghost" href="' + esc(t.back) + '">Back</a>';
      // Handing over stays open while players are locked: a captain can go missing mid-match.
      var handoff = !(t.handoff && t.mates.length) ? '' : '<h2>Captain</h2><form class="panel form-narrow" data-capform>' +
        '<p>' + (partId ? 'The captain reports matches and answers challenges for the team.' : 'Hand the team to a teammate. They’ll report matches and answer challenges instead of you.') +
        ' They need a Paradox account with the same in-game name.</p>' +
        '<label for="tmNew">New captain</label><select id="tmNew">' + t.mates.map(function (n) { return '<option>' + esc(n) + '</option>'; }).join('') + '</select>' +
        '<button type="submit" class="ghost" data-act="captainSave" data-p="' + esc(t.id) + '" data-back="' + esc(t.back) + '"' + (partId ? ' data-staff="1"' : '') + '>Make captain</button>' +
        '<div class="joinMsg" role="status"></div></form>';
      if (t.lock) {
        app.innerHTML = head + msgBox('You can’t change players: ' + t.lock + '.', 'info') +
          '<div class="panel form-narrow"><p>' + esc([t.captain].concat(t.mates).filter(Boolean).join(', ')) + '</p></div>' + handoff + '<p>' + back + '</p>';
        return;
      }
      app.innerHTML = head + '<form class="panel form-narrow" data-rosterform>' +
        '<p>The team keeps its name, place and record.</p>' +
        (t.captain ? '<label for="tmCap">Captain' + (partId ? '' : ' (you)') + '</label><input id="tmCap" value="' + esc(t.captain) + '" disabled>' : '') +
        mateBoxes(t.slots, t.mates) +
        '<div class="inline-actions"><button type="submit" data-act="rosterSave" data-p="' + esc(t.id) + '" data-back="' + esc(t.back) + '">Save players</button>' + back + '</div>' +
        '<div class="joinMsg" role="status"></div></form>' + handoff;
    });
  }

  // ---------------------------------------------------------------- dashboard

  function renderDashboard() {
    load();
    startPoll(load, 45000);
    function load() {
      get({ fn: 'me' }).then(function (r) {
        if (!r.ok) {
          if (authFailed(r)) { lsClear(); return renderHome('Please sign in again.'); }
          setStatus(r.error + ' — retrying…');
          return;
        }
        renderDash(r);
      });
    }
    function renderDash(r) {
        var a = r.account;
        nav([
          { label: 'Dashboard', href: '?', on: true },
          a.staff_role ? { label: 'Organizer', href: '?view=admin' } : null
        ]);
        setStatus('signed in as ' + a.display_name + ' · updated ' + ago(Date.now()) + ' · auto-refresh 45s');

        var handleBit = (a.display_name && a.display_name !== a.ingame_name) ? ' <span class="hint">handle: ' + esc(a.display_name) + '</span>' : '';
        var html = '<h1>' + esc(a.ingame_name) + handleBit + '</h1>' +
          '<p class="sub">' + (a.email ? esc(a.email) : 'no email') + (a.staff_role ? ' · ' + esc(a.staff_role) : '') +
          ' &nbsp; <a href="#" data-act="logout">log out</a> · <a href="#" data-act="editProfile">account</a></p>' +
          '<div id="profileBox"></div>';
        if (window.PXSched) html += PXSched.banner(r);

        // join
        if ((r.joinable || []).length) {
          html += '<h2>Join an event</h2><div class="panel"><table><tbody>' + r.joinable.map(function (c) {
            // Teams register on the join page: this page redraws itself, which would wipe a half-filled form.
            return '<tr><td>' + esc(c.name) + ' <span class="tag">' + esc(c.type.replace('_', ' ')) + '</span>' +
              (c.team_size > 0 ? ' <span class="tag">teams of ' + c.team_size + '</span>' : '') + '</td>' +
              '<td class="num">' + (c.team_size > 0
                ? '<a class="btn small" href="?comp=' + esc(c.slug) + '&view=join">Register team</a></td></tr>'
                : '<button class="small" data-act="joinNow" data-c="' + esc(c.slug) + '">Join</button></td></tr>');
          }).join('') + '</tbody></table></div>';
        }

        // enrollments
        var allEn = r.enrollments || [];
        var pastEn = allEn.filter(function (e) { return e.comp_status === 'complete'; });
        var curEn = allEn.filter(function (e) { return e.comp_status !== 'complete'; });
        html += '<h2>Your competitions</h2>';
        html += curEn.length ? '<div class="panel"><table><tbody>' + curEn.map(function (e) {
          var extra = e.comp_type === 'ladder' && e.status === 'active' ? '#' + e.position + (e.points ? ' · ' + e.points + ' pts' : '')
            : e.status === 'active' ? e.wins + '–' + e.losses : e.status;
          return '<tr><td><a href="?comp=' + esc(e.comp_slug) + '">' + esc(e.comp_name) + '</a> ' +
            '<span class="tag">' + esc(e.comp_type.replace('_', ' ')) + '</span>' +
            (e.team_size ? '<div class="hint">' + esc(e.team_name) + ': ' + esc([a.ingame_name].concat(e.teammates || []).join(', ')) +
              (['active', 'pending'].indexOf(e.status) >= 0 ? ' · <a href="?comp=' + esc(e.comp_slug) + '&view=team">manage team</a>' : '') + '</div>' : '') + '</td>' +
            '<td class="num hint">' + esc(extra) + '</td></tr>';
        }).join('') + '</tbody></table></div>' : '<div class="panel hint">Not in anything right now' + ((r.joinable || []).length ? ' — join an event above.' : '.') + '</div>';
        if (pastEn.length) {
          // newest first; the final result is what's worth remembering
          pastEn.sort(function (x, y) { return String(y.completed_at || '').localeCompare(String(x.completed_at || '')); });
          html += '<details class="panel"><summary><b>Your past competitions</b> <span class="hint">(' + pastEn.length + ')</span></summary>' +
            '<table style="margin-top:10px"><tbody>' + pastEn.map(function (e) {
              var res = e.won ? '🏆 champion'
                : e.comp_type === 'ladder' ? (e.status === 'active' ? 'finished #' + e.position : e.status)
                : e.wins + '–' + e.losses;
              if (e.comp_type === 'ladder' && e.status === 'active' && e.points) res += ' · ' + e.points + ' pts';
              return '<tr><td><a href="?comp=' + esc(e.comp_slug) + '">' + esc(e.comp_name) + '</a> ' +
                '<span class="tag">' + esc(e.comp_type.replace('_', ' ')) + '</span></td>' +
                '<td class="num hint">' + esc(res) + '</td>' +
                '<td class="num hint">' + esc(String(e.completed_at || '').slice(0, 10)) + '</td></tr>';
            }).join('') + '</tbody></table></details>';
        }

        // matches
        html += '<h2>Your matches</h2>';
        var mine = r.matches || [];
        if (!mine.length) html += '<div class="panel hint">Nothing to play right now.</div>';
        else mine.forEach(function (m) { html += playerMatchCard(m, r.my_participant_ids || []); });

        // ladders (one per ladder this account is active on)
        (r.ladders || []).forEach(function (L) { html += ladderChallengeUI(L); });

        app.innerHTML = html;
        if (window.PXSched) PXSched.afterRender();
    }
  }

  function renderSchedule() {
    return get({ fn: 'whoami' }).then(function (r) {
      if (!r.ok) { if (authFailed(r)) lsClear(); return renderHome(r.error); }
      SESSION = r.account;
      nav([{ label: 'Dashboard', href: '?' }, SESSION.staff_role ? { label: 'Organizer', href: '?view=admin' } : null]);
      setStatus('signed in as ' + SESSION.display_name);
      PXSched.page(app);
    });
  }

  function playerMatchCard(m, myIds) {
    var iAmA = myIds.indexOf(m.pa_id) >= 0;
    var myName = iAmA ? m.slot_a : m.slot_b, oppName = iAmA ? m.slot_b : m.slot_a;
    var cName = m.comp ? m.comp.name : '';
    var head = '<div class="vs"><b>' + esc(myName) + '</b> vs <b>' + esc(oppName) + '</b> ' + stateTag(m.state) +
      (cName ? ' <span class="hint">' + esc(cName) + '</span>' : '') + '</div>';
    var clock = '';
    if (m.state === 'ready' && m.play_by) {
      var over = Date.parse(m.play_by) < Date.now();
      clock = over
        ? '<p class="msg err" style="margin:4px 0"><i class="ico-warn"></i>Overdue — play and report ASAP. Past the deadline it’s ' + esc(m.play_by_penalty || 'an organizer stepping in') + '.</p>'
        : '<p class="hint" style="margin:4px 0"><i class="ico-info"></i>Play &amp; report within ' + until(m.play_by) + ' — otherwise ' + esc(m.play_by_penalty || 'an organizer steps in') + '.</p>';
    } else if (m.state === 'reported' && m.confirm_by && myIds.indexOf(m.reported_by) < 0) {
      clock = '<p class="hint" style="margin:4px 0">Auto-confirms in ' + until(m.confirm_by) + ' if you don’t respond.</p>';
    }
    var body = clock;
    if (m.state === 'ready') {
      if (window.PXSched) body += PXSched.card(m);
      body += reportForm(m);
    } else if (m.state === 'reported') {
      if (myIds.indexOf(m.reported_by) >= 0) {
        body += '<p class="hint">You reported ' + esc(m.slot_a + ' ' + m.score_a + ' – ' + m.score_b + ' ' + m.slot_b) +
          '. Waiting for ' + esc(oppName) + ' to confirm.</p>' +
          '<details><summary class="hint">Reported it wrong?</summary><div style="margin-top:8px">' + reportForm(m) + '</div></details>';
      } else {
        body += '<p>Opponent reported <b>' + esc(m.slot_a + ' ' + m.score_a + ' – ' + m.score_b + ' ' + m.slot_b) + '</b>.</p>' +
          '<div class="inline-actions"><button class="small" data-act="confirm" data-m="' + m.id + '">Confirm</button>' +
          '<button class="small ghost" data-act="disputeOpen" data-m="' + m.id + '">Dispute</button></div><div id="disp_' + m.id + '"></div>';
      }
    } else if (m.state === 'disputed') {
      body += msgBox('Under review by an organizer. Add your screenshot / demo link:', 'info') + evidenceForm(m);
    }
    return '<div class="match-card">' + head + (m.server ? '<p class="hint">Server: ' + esc(m.server) + '</p>' : '') + body + '</div>';
  }
  function reportForm(m) {
    return '<form data-reportform="' + m.id + '">' +
      '<label>Who won?</label><select name="winner">' +
      '<option value="">— pick the winner —</option>' +
      '<option value="a">' + esc(m.slot_a) + '</option>' +
      '<option value="b">' + esc(m.slot_b) + '</option></select>' +
      '<div class="row2">' +
      '<div><label>Winner’s rounds</label><input name="ws" type="number" min="1" required></div>' +
      '<div><label>Loser’s rounds</label><input name="ls" type="number" min="0" required></div></div>' +
      '<label>Screenshot / demo link (optional unless disputed)</label><input name="ev" type="url" placeholder="https://...">' +
      '<button class="small" data-act="report" data-m="' + m.id + '">Report result</button></form>';
  }
  function evidenceForm(m) {
    return '<form data-evform="' + m.id + '"><label>Evidence link</label><input name="ev" type="url" placeholder="https://..." required>' +
      '<button class="small" data-act="evidence" data-m="' + m.id + '">Submit evidence</button></form>';
  }
  function ladderChallengeUI(L) {
    var pts = L.mode === 'points';
    var html = '<h2>' + esc(L.comp_name || 'Ladder') + ' — you are #' + L.position + (pts ? ' · ' + L.points + ' pts' : '') + '</h2>';
    html += awayControl(L);
    // Only PENDING challenges belong here. Once accepted, it's a match to play —
    // it shows under "Your matches" with a report form, so we don't repeat it (and
    // the accept-by countdown is meaningless after acceptance).
    var pendingCh = (L.my_challenges || []).filter(function (x) { return x.state === 'pending'; });
    if (pendingCh.length) {
      html += '<div class="panel">' + pendingCh.map(function (x) {
        if (x.incoming) {
          return '<div class="match-card"><div class="vs"><b>' + esc(x.challenger) + '</b> challenged you</div>' +
            '<p class="hint">Respond within ' + until(x.accept_by) + ' or auto-forfeit.</p>' +
            '<div class="inline-actions"><button class="small" data-act="accept" data-c="' + x.id + '">Accept</button>' +
            '<button class="small ghost" data-act="decline" data-c="' + x.id + '">' + (pts ? 'Decline (forfeit)' : 'Decline (cede position)') + '</button></div></div>';
        }
        var downForfeit = pts
          ? 'If they don’t accept in ' + until(x.accept_by) + ', you’re awarded the win and the points.'
          : L.position === 1
          ? 'If they don’t accept in ' + until(x.accept_by) + ', you win by forfeit — no position change, you’re already #1.'
          : 'If they don’t accept in ' + until(x.accept_by) + ', you win by forfeit and take their spot.';
        return '<div class="match-card"><div class="vs">You challenged <b>' + esc(x.defender) + '</b> — waiting for a response</div>' +
          '<p class="hint">' + downForfeit + '</p>' +
          '<div class="inline-actions"><button class="small ghost" data-act="withdraw" data-c="' + x.id + '">Withdraw</button></div></div>';
      }).join('') + '</div>';
    }
    html += '<h3 style="color:var(--muted)">Who you can challenge</h3>';
    if (L.position === 1 && L.top_challenge_range) {
      html += '<p class="hint">As #1 you can also challenge down, to the ' + L.top_challenge_range +
        ' nearest players below you — win and nothing changes, lose and they take #1.</p>';
    }
    if (L.away_until && Date.parse(L.away_until) > Date.now()) html += '<div class="panel hint">You’re marked away — clear it above to challenge.</div>';
    else if (!L.can_challenge) html += '<div class="panel hint">You have an active challenge right now.</div>';
    else if (!(L.challengeable || []).length) html += '<div class="panel hint">Nobody in range right now.</div>';
    else html += '<div class="panel"><table><tbody>' + L.challengeable.map(function (p) {
      var locked = pts ? (p.pair_until && Date.parse(p.pair_until) > Date.now()) : (p.rematch_until && Date.parse(p.rematch_until) > Date.now());
      var cell = locked
        ? (pts
          ? '<span class="hint" title="You two have already played each other the maximum number of times recently.">pair cooldown · ' + until(p.pair_until) + '</span>'
          : '<span class="hint" title="You challenged them last time — you can rematch once this clears.">rematch locked · ' + until(p.rematch_until) + '</span>')
        : '<button class="small" data-act="challenge" data-p="' + p.id + '">Challenge</button>';
      var stakesCell = pts && p.stakes
        ? '<td class="num" title="Estimate: if you win / if you lose. The final numbers use both players’ points when the match is confirmed."><span class="tag good">+' + p.stakes.win + '</span> <span class="tag red">−' + p.stakes.lose + '</span></td>' : '';
      var downTag = p.challenge_down ? ' <span class="hint" title="Challenging down — you gain nothing by winning, but they take #1 if they win.">↓</span>' : '';
      return '<tr' + (locked ? ' style="opacity:.55"' : '') + '><td class="rank">' + p.position + '</td><td>' + esc(p.ingame_name) + downTag + '</td>' +
        (pts ? '<td class="num">' + p.points + '</td>' : '') +
        '<td class="num">' + p.wins + '–' + p.losses + '</td>' + stakesCell +
        '<td class="num">' + cell + '</td></tr>';
    }).join('') + '</tbody></table></div>' + (pts ? '<p class="hint">Green = points you gain if you win, red = points you lose if you lose.</p>' : '');
    return html;
  }

  function awayControl(L) {
    var awayNow = L.away_until && Date.parse(L.away_until) > Date.now();
    if (awayNow) {
      return '<div class="panel"><b>You’re away until ' + esc(String(L.away_until).slice(0, 10)) + '.</b> ' +
        'You can’t be challenged or challenge anyone, and you won’t drop for inactivity. ' +
        '<button class="small ghost" data-act="awayClear" data-c="' + esc(L.comp_slug) + '">I’m back</button></div>';
    }
    return '<details class="panel"><summary>Going away?</summary>' +
      '<p class="hint">Mark yourself away with a return date. You keep your position and won’t drop for inactivity, ' +
      'but people climbing the ladder can still pass you.</p>' +
      '<div class="inline-actions"><input type="date" data-awaydate>' +
      '<button class="small" data-act="awaySet" data-c="' + esc(L.comp_slug) + '">Set away</button></div>' +
      '<div class="awayMsg"></div></details>';
  }

  // ---------------------------------------------------------------- admin

  function renderAdmin() {
    var comp = P.get('comp') || '';
    load();
    function load() {
      var q = { fn: 'admin' };
      if (comp) q.comp = comp;
      get(q).then(function (r) {
        if (!r.ok) { app.innerHTML = msgBox(r.error, 'err'); nav([{ label: 'Dashboard', href: '?' }]); return; }
        nav([{ label: 'Dashboard', href: '?' }, { label: 'Organizer', href: '?view=admin', on: !comp }].concat(
          r.competitions.filter(function (c) { return c.status !== 'complete' || comp === c.slug; }).map(function (c) {
            return { label: c.name, href: '?view=admin&comp=' + c.slug, on: comp === c.slug };
          })
        ));
        var finished = r.competitions.filter(function (c) { return c.status === 'complete'; });
        setStatus('organizer · ' + r.role + ' · updated ' + ago(Date.now()));
        var html = '<h1>Organizer console</h1>';
        if (!comp) html += '<p class="sub">Pick a competition above, or create one.</p>' +
          needsAttention(r) + createForm(r.role) +
          (finished.length ? '<h2>Finished</h2><details class="panel"><summary>Ended ladders and finished tournaments <span class="hint">(' + finished.length + ')</span></summary>' +
            '<p class="hint">Open one to see its final standings, or to reopen an ended ladder.</p><table><tbody>' + finished.map(function (c) {
              return '<tr><td><a href="?view=admin&comp=' + esc(c.slug) + '">' + esc(c.name) + '</a> <span class="hint">' + esc(c.type.replace('_', ' ')) + '</span></td></tr>';
            }).join('') + '</tbody></table></details>' : '') +
          (r.role === 'admin' ? staffSection() + hooksSection(r.hooks || []) + systemSettings(r.settings || []) : '');
        else if (r.competition) html += adminCompView(r);
        app.innerHTML = html;
        wireCreate();
        if (!comp && r.role === 'admin') { loadStaff(); wireSettings(); wireHooks(); }
        if (comp && r.competition) wireCompEdit(r.competition);
      });
    }
  }

  function needsAttention(r) {
    var pend = r.pending_all || [], disp = r.disputes_count || 0;
    if (!pend.length && !disp) return '';
    var h = '<h2>Needs attention</h2><div class="panel">';
    if (disp) h += '<p>' + disp + ' disputed match' + (disp === 1 ? '' : 'es') + ' — open the competition to rule.</p>';
    if (pend.length) {
      h += '<table><tbody>' + pend.map(function (p) {
        return '<tr><td>' + esc(p.ingame_name) + ' <span class="hint">wants into ' + esc(p.comp_name) + '</span></td>' +
          '<td class="num"><div class="inline-actions">' +
          '<button class="small" data-act="approve" data-p="' + p.participant_id + '" data-c="' + esc(p.comp_slug) + '">Approve</button>' +
          '<button class="small ghost" data-act="reject" data-p="' + p.participant_id + '" data-c="' + esc(p.comp_slug) + '">Reject</button></div></td></tr>';
      }).join('') + '</tbody></table>';
    }
    return h + '</div>';
  }

  function createForm(role) {
    if (role !== 'admin') return '<div class="panel hint">Only admins can create competitions.</div>';
    return '<h2>New competition</h2><div class="panel form-narrow"><form id="crF">' +
      '<label>Name</label><input name="name" required>' +
      '<div class="row2"><div><label>Format</label><select name="type">' +
      '<option value="single_elim">Single elimination</option><option value="double_elim">Double elimination</option>' +
      '<option value="round_robin">Round robin</option><option value="ladder">Ladder (ongoing, no bracket)</option></select></div>' +
      '<div><label>Ladder mode <span class="hint">(ladders only)</span></label><select name="ladder_mode">' +
      '<option value="classic">Classic — position ladder</option><option value="points">Points — Elo-style, challenge anyone</option></select></div>' +
      '<div><label>Confirm mode</label><select name="confirm_mode">' +
      '<option value="opponent">Opponent confirms</option><option value="mutual">Both report</option><option value="trust">Trust (instant)</option></select></div></div>' +
      '<div class="row3"><div><label>Best of</label><input name="best_of" type="number" value="3" min="1"></div>' +
      '<div><label>Target</label><input name="target_score" type="number" value="10" min="1"></div>' +
      '<div><label>Evidence</label><select name="evidence_policy">' +
      '<option value="dispute_only">On dispute only</option><option value="none">None</option>' +
      '<option value="screenshot">Screenshot</option><option value="demo">Demo</option></select></div></div>' +
      '<label>Team size <span class="hint">(blank = solo/individual; 2+ = teams, one captain registers for everyone)</span></label>' +
      '<input name="team_size" type="number" min="2" placeholder="e.g. 2 for 2v2">' +
      '<div class="row3"><div><label>Start date <span class="hint">(optional)</span></label><input name="start_date" type="date"></div>' +
      '<div><label>Signup deadline <span class="hint">(optional)</span></label><input name="signup_deadline" type="date"></div>' +
      '<div><label>Report deadline <span class="hint">(days, optional)</span></label><input name="report_deadline_days" type="number" min="1"></div></div>' +
      '<div class="row2"><div><label><input type="checkbox" name="start_tentative" style="width:auto"> Start date is tentative</label></div>' +
      '<div><label>Visibility</label><select name="visibility"><option value="open">Open (@everyone)</option><option value="internal">Internal (@members)</option></select></div></div>' +
      '<button type="submit">Create</button><div id="crMsg"></div></form></div>';
  }
  function wireCreate() {
    var f = document.getElementById('crF');
    if (!f) return;
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      document.getElementById('crMsg').innerHTML = '<p class="hint">Creating…</p>';
      post({
        fn: 'create', name: f.name.value.trim(), type: f.type.value, ladder_mode: f.ladder_mode.value, confirm_mode: f.confirm_mode.value,
        evidence_policy: f.evidence_policy.value, best_of: f.best_of.value, target_score: f.target_score.value,
        start_date: f.start_date.value, start_tentative: f.start_tentative.checked,
        signup_deadline: f.signup_deadline.value, report_deadline_days: f.report_deadline_days.value,
        visibility: f.visibility.value, team_size: f.team_size.value
      }).then(function (r) {
        if (!r.ok) { document.getElementById('crMsg').innerHTML = msgBox(r.error, 'err'); return; }
        location.search = '?view=admin&comp=' + r.slug;
      });
    });
  }

  function systemSettings(list) {
    if (!list.length) return '';
    return '<h2>Ladder &amp; system settings</h2><div class="panel"><form id="setF"><table><tbody>' +
      list.map(function (s) {
        return '<tr><td class="hint">' + esc(s.key) + (s.key === 'server_passwords' ? '<div>port=password, separated by commas. Shown to signed-in players while that server is locked.</div>'
          : s.key === 'chat_keep_days' ? '<div>Older chat messages are deleted once a day. 0 keeps everything.</div>' : '') + '</td><td><input name="' + esc(s.key) + '" value="' + esc(s.value) + '"></td></tr>';
      }).join('') + '</tbody></table><button class="small" type="submit">Save settings</button><div id="setMsg"></div></form></div>';
  }
  // Webhook links: paste one to connect a Grotto or Discord channel. They're secrets, so the page only ever
  // shows whether one is set (and its last 4 characters), never the link itself.
  function hookState(h) {
    if (!h.set) return 'not connected';
    return 'connected (link ends …' + h.ends + (h.from === 'cloudflare' ? ', set in Cloudflare' : '') + ')';
  }
  function hooksSection(list) {
    if (!list.length) return '';
    return '<h2>Where posts go</h2><div class="panel"><p class="hint">Paste a channel&rsquo;s webhook link to send match posts or site chat there. ' +
      'In Grotto: Grotto settings → Webhooks → Create. In Discord: channel settings → Integrations → Webhooks. ' +
      'Links are kept secret: this page never shows them again.</p><form id="hookF"><table><tbody>' +
      list.map(function (h) {
        return '<tr><td>' + esc(h.label) + '<div class="hint" data-hook-state="' + esc(h.key) + '">' + esc(hookState(h)) + '</div></td>' +
          '<td><input name="' + esc(h.key) + '" type="url" autocomplete="off" spellcheck="false" placeholder="' + (h.set ? 'paste a new link to replace it' : 'https://…') + '">' +
          (h.from === 'settings' ? '<label class="hint"><input type="checkbox" data-clear="' + esc(h.key) + '"> disconnect</label>' : '') + '</td></tr>';
      }).join('') + '</tbody></table><button class="small" type="submit">Save links</button><div id="hookMsg"></div></form></div>';
  }
  function wireHooks() {
    var f = document.getElementById('hookF');
    if (!f || f._wired) return;
    f._wired = true;
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      var jobs = [];
      Array.prototype.slice.call(f.querySelectorAll('input[name]')).forEach(function (i) {
        var clear = f.querySelector('[data-clear="' + i.name + '"]');
        if (i.value.trim()) jobs.push({ key: i.name, value: i.value.trim() });
        else if (clear && clear.checked) jobs.push({ key: i.name, value: '' });
      });
      if (!jobs.length) { document.getElementById('hookMsg').innerHTML = msgBox('Paste a link first.', 'info'); return; }
      var chain = Promise.resolve(), err = '', last = null;
      jobs.forEach(function (j) {
        chain = chain.then(function () { return post({ fn: 'config_set', ckey: j.key, value: j.value }); })
          .then(function (r) { if (!r.ok) err = r.error; else last = r.hooks; });
      });
      chain.then(function () {
        if (last) last.forEach(function (h) { var el = f.querySelector('[data-hook-state="' + h.key + '"]'); if (el) el.textContent = hookState(h); });
        Array.prototype.slice.call(f.querySelectorAll('input[name]')).forEach(function (i) { i.value = ''; });
        document.getElementById('hookMsg').innerHTML = err ? msgBox(err, 'err') : msgBox('Saved. The next post goes to the new link.', 'ok');
      });
    });
  }
  function wireSettings() {
    var f = document.getElementById('setF');
    if (!f || f._wired) return;
    f._wired = true;
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      var inputs = Array.prototype.slice.call(f.querySelectorAll('input'));
      document.getElementById('setMsg').innerHTML = '<p class="hint">Saving ' + inputs.length + '…</p>';
      var chain = Promise.resolve();
      var bad = [];
      inputs.forEach(function (i) {
        chain = chain.then(function () { return post({ fn: 'config_set', ckey: i.name, value: i.value }); })
          .then(function (r) { if (!r.ok) bad.push(r.error); });
      });
      chain.then(function () {
        document.getElementById('setMsg').innerHTML = bad.length ? msgBox('Not everything saved. ' + bad.join(' '), 'err') : msgBox('Saved.', 'ok');
      });
    });
  }

  function staffSection() {
    return '<h2>Staff</h2><div class="panel"><div id="staffList" class="hint">Loading…</div>' +
      '<form id="staffF" style="margin-top:12px"><div class="row2">' +
      '<div><label>Email</label><input name="email" type="email" required></div>' +
      '<div><label>Role</label><select name="role"><option value="mod">mod</option><option value="admin">admin</option><option value="none">none (remove)</option></select></div>' +
      '</div><button class="small" type="submit">Set role</button><div id="staffMsg"></div></form></div>' +
      '<h2>Recover a member</h2><div class="panel">' +
      '<p class="hint">Someone lost their key. Look them up, then reset it and send them the new link.</p>' +
      '<form id="recF"><div class="row2">' +
      '<div><label>Display name or email</label><input name="who" required></div>' +
      '<div style="align-self:end"><button class="small ghost" data-act="acctFind">Look up</button> ' +
      '<button class="small" data-act="acctReset">Reset key</button></div></div>' +
      '<div id="recMsg"></div></form></div>';
  }
  function loadStaff() {
    post({ fn: 'staff_list' }).then(function (r) {
      var el = document.getElementById('staffList');
      if (!el) return;
      if (!r.ok) { el.innerHTML = msgBox(r.error, 'err'); return; }
      el.innerHTML = '<table><thead><tr><th>Email</th><th>Name</th><th>Role</th><th>Last seen</th></tr></thead><tbody>' +
        r.staff.map(function (s) {
          return '<tr><td>' + esc(s.email) + '</td><td>' + esc(s.display_name) + '</td><td>' + esc(s.role) +
            '</td><td class="hint">' + (s.last_seen ? ago(s.last_seen) : '—') + '</td></tr>';
        }).join('') + '</tbody></table>';
    });
    var f = document.getElementById('staffF');
    if (f && !f._wired) {
      f._wired = true;
      f.addEventListener('submit', function (e) {
        e.preventDefault();
        document.getElementById('staffMsg').innerHTML = '<p class="hint">Saving…</p>';
        post({ fn: 'staff_set', email: f.email.value.trim(), role: f.role.value }).then(function (r) {
          document.getElementById('staffMsg').innerHTML = msgBox(r.ok ? 'Done.' + (r.invite_link ? ' Invite: ' + r.invite_link : '') : r.error, r.ok ? 'ok' : 'err');
          if (r.ok) loadStaff();
        });
      });
    }
  }

  function adminCompView(r) {
    var c = r.competition;
    var parts = r.participants || [], pend = r.pending || [], disp = r.disputes || [], matches = r.matches || [];
    var active = parts.filter(function (p) { return p.status === 'active'; });
    var seeded = c.seeded === 'TRUE' || c.seeded === true;

    var html = '<h1>' + esc(c.name) + '</h1><p class="sub">' + esc(c.type) + ' · ' + esc(c.status) + ' · ' + active.length + ' active</p>';

    var ended = c.type === 'ladder' && c.status === 'complete';
    if (r.announcement) {
      html += '<h2>Announcement</h2><div class="panel"><p class="hint" style="margin-top:0">Written from this event’s settings — the same post that goes out automatically. ' +
        'Copy it to post yourself, or send it to Discord and Grotto again (a reminder, or after you change a setting).</p>' +
        '<textarea id="annText" readonly rows="8" style="width:100%;font-family:inherit">' + esc(r.announcement) + '</textarea>' +
        '<div class="inline-actions" style="margin-top:8px"><button class="small" data-act="annCopy">Copy</button>' +
        '<button class="small ghost" data-act="annPost" data-c="' + esc(c.slug) + '">Post again to Discord &amp; Grotto</button></div></div>';
    }
    html += '<div class="panel"><label>Status</label>' + (c.type === 'ladder'
      ? '<p class="hint" style="margin:4px 0 0">' + (ended ? 'Ended' + (c.completed_at ? ' on ' + esc(String(c.completed_at).slice(0, 10)) : '') + '. Final standings are kept and shown under Past events.' : 'Live — ladders run until you end them (see below).') + '</p>'
      : '<div class="inline-actions">' +
      ['signups', 'locked', 'live', 'complete'].map(function (st) {
        return '<button class="small ' + (c.status === st ? '' : 'ghost') + '" data-act="setstatus" data-v="' + st + '" data-c="' + esc(c.slug) + '">' + st + '</button>';
      }).join('') + '</div>');
    if (c.type !== 'ladder' && c.status !== 'live') {
      html += '<div class="inline-actions" style="margin-top:12px">' +
        '<button class="small" data-act="seedRandom" data-c="' + esc(c.slug) + '">Seed randomly</button>' +
        '<button class="small" data-act="start" data-c="' + esc(c.slug) + '"' + (seeded ? '' : ' disabled') + '>Start</button>' +
        '<span class="hint">' + (seeded ? 'seeded ✓' : 'seed before starting') + '</span></div>';
    }
    html += '</div>';

    // edit settings
    html += '<details class="panel"><summary>Edit settings</summary><form id="ceF" style="margin-top:12px">' +
      '<label>Name</label><input name="name" value="' + esc(c.name) + '">' +
      '<div class="row2"><div><label>Confirm mode</label><select name="confirm_mode">' +
      ['opponent', 'mutual', 'trust'].map(function (v) { return '<option' + (c.confirm_mode === v ? ' selected' : '') + '>' + v + '</option>'; }).join('') +
      '</select></div><div><label>Evidence policy</label><select name="evidence_policy">' +
      ['dispute_only', 'none', 'screenshot', 'demo'].map(function (v) { return '<option' + (c.evidence_policy === v ? ' selected' : '') + '>' + v + '</option>'; }).join('') +
      '</select></div></div>' +
      '<div class="row2"><div><label>Best of</label><input name="best_of" type="number" min="1" value="' + esc(c.best_of) + '"></div>' +
      '<div><label>Target score</label><input name="target_score" type="number" min="1" value="' + esc(c.target_score) + '"></div></div>' +
      '<div class="row3"><div><label>Start date</label><input name="start_date" type="date" value="' + esc(c.start_date || '') + '"></div>' +
      '<div><label>Signup deadline</label><input name="signup_deadline" type="date" value="' + esc(c.signup_deadline || '') + '"></div>' +
      '<div><label>Report deadline (days)</label><input name="report_deadline_days" type="number" min="1" value="' + esc(c.report_deadline_days || '') + '"></div></div>' +
      '<div class="row2"><div><label><input type="checkbox" name="start_tentative" style="width:auto"' + (c.start_tentative === 'TRUE' ? ' checked' : '') + '> Start date is tentative</label></div>' +
      '<div><label>Visibility</label><select name="visibility">' +
      '<option value="open"' + (c.visibility !== 'internal' ? ' selected' : '') + '>Open (@everyone)</option>' +
      '<option value="internal"' + (c.visibility === 'internal' ? ' selected' : '') + '>Internal (@members)</option></select></div></div>' +
      '<label><input type="checkbox" name="auto_approve" style="width:auto"' + (c.auto_approve === 'TRUE' ? ' checked' : '') + '> Auto-approve joins</label>' +
      '<label>Team size <span class="hint">(blank = solo; changing this after teams have joined only affects new joins)</span></label>' +
      '<input name="team_size" type="number" min="2" value="' + esc(c.team_size || '') + '">' +
      '<button class="small" data-act="compEdit" data-c="' + esc(c.slug) + '">Save settings</button></form></details>';

    html += '<h2>Pending signups (' + pend.length + ')</h2>';
    html += pend.length ? '<div class="panel"><table><tbody>' + pend.map(function (p) {
      return '<tr><td>' + esc(p.display_name) + ' <span class="hint">' + esc(p.ingame_name) + (p.email ? ' · ' + esc(p.email) : '') + '</span></td>' +
        '<td class="num"><div class="inline-actions"><button class="small" data-act="approve" data-p="' + p.id + '" data-c="' + esc(c.slug) + '">Approve</button>' +
        '<button class="small ghost" data-act="reject" data-p="' + p.id + '" data-c="' + esc(c.slug) + '">Reject</button></div></td></tr>';
    }).join('') + '</tbody></table></div>' : '<div class="panel hint">None waiting.</div>';

    html += '<h2>Disputes (' + disp.length + ')</h2>';
    html += disp.length ? disp.map(function (m) {
      return '<div class="match-card"><div class="vs"><b>' + esc(m.slot_a) + '</b> vs <b>' + esc(m.slot_b) + '</b> ' + stateTag('disputed') + '</div>' +
        (m.dispute_note ? '<p class="hint">Note: ' + esc(m.dispute_note) + '</p>' : '') +
        (m.evidence_a ? '<p class="hint">A: <a href="' + esc(m.evidence_a) + '" target="_blank" rel="noopener">evidence</a></p>' : '') +
        (m.evidence_b ? '<p class="hint">B: <a href="' + esc(m.evidence_b) + '" target="_blank" rel="noopener">evidence</a></p>' : '') +
        '<form data-ruleform="' + m.id + '"><div class="row3">' +
        '<div><label>Winner</label><select name="w"><option value="' + m.pa_id + '">' + esc(m.slot_a) + '</option><option value="' + m.pb_id + '">' + esc(m.slot_b) + '</option></select></div>' +
        '<div><label>' + esc(m.slot_a) + '</label><input name="sa" type="number" min="0" value="' + esc(m.score_a || 0) + '"></div>' +
        '<div><label>' + esc(m.slot_b) + '</label><input name="sb" type="number" min="0" value="' + esc(m.score_b || 0) + '"></div></div>' +
        '<label>Ruling note</label><input name="note"><button class="small" data-act="rule" data-m="' + m.id + '">Apply ruling</button></form></div>';
    }).join('') : '<div class="panel hint">No disputes.</div>';

    var STAT = ['active', 'pending', 'inactive', 'withdrawn', 'banned', 'rejected'];
    var isLadderComp = c.type === 'ladder';
    var teamCell = function (p) {
      if (!(Number(c.team_size) > 0)) return '';
      var ros = []; try { ros = JSON.parse(p.roster_json || '[]'); } catch (e) {}
      return '<div class="hint">' + (esc(ros.map(function (m) { return m.name; }).join(', ')) || 'no players listed') +
        (c.status === 'complete' ? '' : ' · <a href="?comp=' + esc(c.slug) + '&view=team&p=' + esc(p.id) + '">manage team</a>') + '</div>';
    };
    html += '<h2>Participants (' + parts.length + ')</h2><div class="panel"><table><thead><tr>' +
      '<th>#</th><th>Player</th>' + (c.ladder_mode === 'points' ? '<th class="num">Points</th>' : '') + '<th>Status</th><th></th>' + (isLadderComp ? '<th>Away</th>' : '') + '</tr></thead><tbody>' +
      parts.sort(function (a, b) { return (Number(a.position) || 99) - (Number(b.position) || 99); }).map(function (p) {
        var awayNow = p.away_until && Date.parse(p.away_until) > Date.now();
        var awayCell = !isLadderComp ? '' : '<td class="num"><form id="af_' + p.id + '">' +
          (awayNow
            ? '<span class="hint">→ ' + esc(String(p.away_until).slice(0, 10)) + '</span> <button class="small ghost" data-act="modAwayClear" data-p="' + p.id + '">Clear</button>'
            : '<input type="date" name="d" style="width:130px"> <button class="small" data-act="modAwaySet" data-p="' + p.id + '">Set</button>') +
          '</form></td>';
        return '<tr><td class="rank">' +
          (c.type === 'ladder'
            ? (c.ladder_mode === 'points'
              ? esc(p.position || '–')
              : '<input style="width:52px" name="pos" form="pf_' + p.id + '" value="' + esc(p.position || '') + '">')
            : (p.seed || '–')) + '</td>' +
          '<td>' + esc(p.display_name) + ' <span class="hint">' + esc(p.ingame_name) + (p.email ? ' · ' + esc(p.email) : '') + '</span>' + teamCell(p) + '</td>' +
          (c.ladder_mode === 'points' ? '<td class="num"><input style="width:70px" name="pts" form="pf_' + p.id + '" value="' + esc(p.points || '') + '"></td>' : '') +
          '<td><select name="status" form="pf_' + p.id + '">' +
          STAT.map(function (v) { return '<option' + (p.status === v ? ' selected' : '') + '>' + v + '</option>'; }).join('') + '</select></td>' +
          '<td class="num"><form id="pf_' + p.id + '"><button class="small" data-act="partSet" data-p="' + p.id + '" data-c="' + esc(c.slug) + '">Save</button></form></td>' +
          awayCell + '</tr>';
      }).join('') + '</tbody></table>' +
      '<form id="paF" style="margin-top:14px"><div class="row3">' +
      '<div><label>Add by account email</label><input name="email" type="email" placeholder="optional"></div>' +
      '<div><label>or Display name</label><input name="display_name"></div>' +
      '<div><label>In-game name</label><input name="ingame_name"></div></div>' +
      '<button class="small" data-act="partAdd" data-c="' + esc(c.slug) + '">Add participant</button><div id="paMsg"></div></form></div>';

    var MST = ['pending', 'ready', 'reported', 'disputed'];
    html += '<h2>Matches (' + matches.length + ')</h2><div class="panel"><table><thead><tr>' +
      '<th>Round</th><th>Match</th><th>State</th><th class="num">Score</th><th></th></tr></thead><tbody>' +
      matches.map(function (m) {
        var done = m.state === 'confirmed' || m.state === 'complete';
        return '<tr><td class="hint">' + esc((m.bracket ? m.bracket + ' ' : '') + (m.label || m.round)) + '</td>' +
          '<td>' + esc(m.slot_a || 'TBD') + ' vs ' + esc(m.slot_b || 'TBD') + '</td>' +
          '<td>' + stateTag(m.state) + '</td>' +
          '<td class="num">' + (m.score_a !== '' ? m.score_a + '–' + m.score_b : '') + '</td>' +
          '<td class="num">' + (done
            ? '<button class="small ghost" data-act="reverseOpen" data-m="' + m.id + '">reverse</button>'
            : '<button class="small ghost" data-act="matchEdit" data-m="' + m.id + '">edit</button>') + '</td></tr>' +
          '<tr id="me_' + m.id + '" hidden><td colspan="5"><form data-matchform="' + m.id + '"><div class="row3">' +
          '<div><label>' + esc(m.slot_a || 'A') + '</label><input name="sa" type="number" min="0" value="' + esc(m.score_a || '') + '"></div>' +
          '<div><label>' + esc(m.slot_b || 'B') + '</label><input name="sb" type="number" min="0" value="' + esc(m.score_b || '') + '"></div>' +
          '<div><label>State</label><select name="state">' + MST.map(function (v) { return '<option' + (m.state === v ? ' selected' : '') + '>' + v + '</option>'; }).join('') + '<option value="cancel">— cancel, no result —</option></select></div>' +
          '</div><label>Server</label><input name="server" value="' + esc(m.server || '') + '">' +
          '<div class="inline-actions"><button class="small" data-act="matchSave" data-m="' + m.id + '">Save</button>' +
          '<button class="small ghost" data-act="matchSave" data-m="' + m.id + '" data-settle="1">Save &amp; settle</button></div></form></td></tr>' +
          (done ? '<tr id="rv_' + m.id + '" hidden><td colspan="5"><form data-revform="' + m.id + '">' +
            '<p class="hint">Undoes this result — reverses the record and (if nothing moved since) the ladder positions.</p>' +
            '<label>Corrected winner <span class="hint">(leave blank to just void it)</span></label>' +
            '<select name="w"><option value="">— void, no re-rule —</option>' +
            '<option value="a">' + esc(m.slot_a || 'A') + '</option><option value="b">' + esc(m.slot_b || 'B') + '</option></select>' +
            '<div class="row2"><div><label>Winner’s rounds</label><input name="ws" type="number" min="0"></div>' +
            '<div><label>Loser’s rounds</label><input name="ls" type="number" min="0"></div></div>' +
            '<button class="small" data-act="reverseMatch" data-m="' + m.id + '" data-a="' + esc(m.pa_id) + '" data-b="' + esc(m.pb_id) + '">Reverse result</button>' +
            '</form></td></tr>' : '');
      }).join('') + '</tbody></table></div>';

    var evs = r.events || [];
    html += '<h2>Recent activity</h2>';
    html += evs.length ? '<details class="panel"><summary>' + evs.length + ' recent events (challenges, results, position changes, decay)</summary>' +
      '<table style="margin-top:10px"><tbody>' + evs.map(function (e) {
        return '<tr><td class="hint" style="white-space:nowrap">' + esc(String(e.ts).slice(0, 16).replace('T', ' ')) + '</td>' +
          '<td class="hint">' + esc(e.action) + '</td><td>' + esc(e.detail) + '</td></tr>';
      }).join('') + '</tbody></table></details>' : '<div class="panel hint">No activity logged yet.</div>';

    if (ended && r.role === 'admin') {
      html += '<h2>This ladder has ended</h2><div class="panel"><p class="hint">No new players, challenges or inactivity penalties. ' +
        'Ended by mistake? Reopening puts it back exactly as it was, restarts everyone’s inactivity clock and posts that it’s open again.</p>' +
        '<button class="small ghost" data-act="ladderReopen" data-c="' + esc(c.slug) + '">Reopen this ladder</button></div>';
    }
    if (c.type === 'ladder' && !ended && r.role === 'admin') {
      html += '<h2>End this ladder</h2><div class="panel"><details><summary style="color:var(--accent)">End this ladder for good…</summary>' +
        '<p class="hint">For when a new ladder is taking over. Unlike ending a season, nothing is reset: the standings stay as its final result, ' +
        'the #1 is its champion, and it moves to Past events. Open challenges are cancelled, and it takes no new players or challenges. ' +
        'A post goes to Discord and Grotto. You can reopen it later if you need to.</p>' +
        '<form id="endF"><label>Type <code>' + esc(c.slug) + '</code> to confirm</label><input name="confirm" autocomplete="off">' +
        '<button class="small" data-act="ladderEnd" data-c="' + esc(c.slug) + '">End this ladder</button></form></details></div>';
    }
    if (c.type === 'ladder' && !ended && r.role === 'admin') {
      var sList = (r.seasons || []).map(function (s) { return esc(s.name) + ' (🏆 ' + esc(s.champion) + ')'; }).join(' · ');
      html += '<h2>Seasons</h2><div class="panel"><p class="hint">This is season ' + ((r.seasons || []).length + 1) + '.' + (sList ? ' Past: ' + sList : ' No seasons have been closed yet.') + '</p>' +
        '<details><summary style="color:var(--accent)">End this season…</summary>' +
        '<p class="hint">Saves the final standings to the season history, cancels any open challenges, and resets the ladder: records are cleared and ' +
        (c.ladder_mode === 'points' ? 'everyone returns to the starting points.' : 'the current order carries over.') + ' Match history is kept. This cannot be undone.</p>' +
        '<form id="seasonF"><label>Season name <span class="hint">(optional, e.g. “Autumn 2026”)</span></label><input name="sname" maxlength="60">' +
        '<label>Type <code>' + esc(c.slug) + '</code> to confirm</label><input name="confirm" autocomplete="off">' +
        '<button class="small" data-act="seasonClose" data-c="' + esc(c.slug) + '">End season</button></form></details></div>';
    }
    html += '<details class="panel"><summary style="color:var(--accent)">Danger zone</summary>' +
      '<p class="hint">Deleting removes the competition and all its participants, matches and challenges. The ladder cannot be deleted.</p>' +
      '<form id="delF"><label>Type <code>' + esc(c.slug) + '</code> to confirm</label><input name="confirm">' +
      '<button class="small" data-act="compDelete" data-c="' + esc(c.slug) + '">Delete competition</button></form></details>';

    return html;
  }
  function wireCompEdit() { /* forms submit via delegated data-act buttons */ }

  // ---------------------------------------------------------------- actions

  function reload() { route(); }
  window.PXApp = { post: post, get: get, esc: esc, toast: toast, reload: reload };

  function copyText(t, btn) {
    var done = function () { if (btn) { var o = btn.textContent; btn.textContent = 'Copied ✓'; setTimeout(function () { btn.textContent = o; }, 1500); } };
    try {
      if (navigator.clipboard) { navigator.clipboard.writeText(t).then(done, function () { fallback(); }); }
      else fallback();
    } catch (e) { fallback(); }
    function fallback() {
      var ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta);
      ta.select(); try { document.execCommand('copy'); } catch (e2) {} document.body.removeChild(ta); done();
    }
  }

  var ACTIONS = {
    pasteKey: function () {
      var k = prompt('Paste your key:');
      if (k && k.trim()) { lsSet(k.trim()); location.search = ''; }
    },
    copyRules: function (b) {
      var ta = document.getElementById('rulesMd');
      if (!ta) return;
      ta.hidden = false; ta.focus(); ta.select();
      copyText(ta.value, b);
    },
    copyKey: function (b) { copyText(document.getElementById('keyBox').textContent, b); },
    goDash: function () { location.search = ''; },
    showKey: function (b) {
      var box = document.getElementById('myKeyBox');
      box.textContent = KEY(); box.hidden = false; b.remove();
    },
    copyMyKey: function (b) { copyText(KEY(), b); },
    copyConnect: function (b) { copyText(b.getAttribute('data-copy'), b); },
    logout: function () {
      if (!confirm('Log out on this device? Make sure your key is saved — you’ll need it to get back in.')) return;
      lsClear(); location.search = '';
    },
    editProfile: function () {
      document.getElementById('profileBox').innerHTML =
        '<div class="panel form-narrow"><form id="pfF">' +
        '<label>In-game name <span class="hint">(shown publicly)</span></label><input name="ingame_name" value="' + esc(SESSION.ingame_name) + '">' +
        '<label>Private handle <span class="hint">(organizers only)</span></label><input name="display_name" value="' + esc(SESSION.display_name) + '">' +
        '<button class="small" data-act="saveProfile">Save</button></form>' +
        '<hr style="border:none;border-top:1px solid var(--border);margin:14px 0">' +
        '<label>Your key <span class="hint">— the only way back into your account. Keep a copy.</span></label>' +
        '<div class="linkbox mono" id="myKeyBox" hidden></div>' +
        '<div class="inline-actions">' +
        '<button class="small ghost" data-act="showKey">Show my key</button>' +
        '<button class="small ghost" data-act="copyMyKey">Copy my key</button></div></div>';
    },
    saveProfile: function () {
      var f = document.getElementById('pfF');
      post({ fn: 'profile', display_name: f.display_name.value.trim(), ingame_name: f.ingame_name.value.trim() })
        .then(function (r) { toast(r.ok ? 'Saved.' : r.error, r.ok ? 'ok' : 'err'); if (r.ok) reload(); });
    },
    chatClear: function (b) {
      if (!confirm('Delete every chat message for everyone? This can’t be undone.')) return;
      b.disabled = true;
      post({ fn: 'chat_clear', room: 'general' }).then(function (r) {
        b.disabled = false;
        toast(r.ok ? 'Chat cleared.' : r.error, r.ok ? 'ok' : 'err');
        if (r.ok) reload();
      });
    },
    chatSend: function () {
      var input = document.querySelector('#chatF [name=body]');
      if (!input) return;
      var body = input.value.trim();
      if (!body) return;
      input.disabled = true;
      post({ fn: 'chat_send', room: 'general', body: body }).then(function (r) {
        input.disabled = false;
        var box = document.getElementById('chatMsg');
        if (!r.ok) { if (box) box.innerHTML = msgBox(r.error, 'err'); input.focus(); return; }
        if (box) box.innerHTML = '';
        reload();
      });
    },
    joinNow: function (b) {
      var slug = b.getAttribute('data-c');
      b.disabled = true;
      post({ fn: 'join', comp: slug }).then(function (r) {
        var box = document.getElementById('joinMsg');
        if (box) box.innerHTML = msgBox(r.ok ? (r.message || 'Joined.') : r.error, r.ok ? 'ok' : 'err');
        else toast(r.ok ? (r.message || 'Joined.') : r.error, r.ok ? 'ok' : 'err');
        if (r.ok) setTimeout(function () { location.search = ''; }, 900);
        else b.disabled = false;
      });
    },
    joinTeam: function (b) {
      var slug = b.getAttribute('data-c');
      var wrap = b.closest('[data-teamform]');
      var box = wrap.querySelector('.joinMsg');
      var sel = wrap.querySelector('[data-teamsel]');
      var nameEl = wrap.querySelector('[data-teamname]');
      var teamId = sel ? sel.value : '';
      var teamName = nameEl.value.trim();
      var mates = [].slice.call(wrap.querySelectorAll('[data-mate]'));
      var roster = mates.map(function (el) { return el.value.trim(); }).filter(Boolean);
      var save = wrap.querySelector('[data-savechk]').checked;
      if (!teamName) { box.innerHTML = msgBox('Give your team a name.', 'err'); nameEl.focus(); return; }
      // A short team is allowed, but only on purpose.
      var blank = mates.length - roster.length;
      if (blank && b.getAttribute('data-short') !== String(blank)) {
        b.setAttribute('data-short', String(blank));
        b.textContent = 'Register anyway';
        box.innerHTML = msgBox((blank === 1 ? 'One teammate is' : blank + ' teammates are') + ' still blank. Fill them in now, or press Register anyway and add them later from your dashboard.', 'info');
        mates.filter(function (el) { return !el.value.trim(); })[0].focus();
        return;
      }
      b.disabled = true;
      post({ fn: 'join', comp: slug, team_id: teamId || undefined, team_name: teamName, roster_names: roster, save_team: save }).then(function (r) {
        box.innerHTML = msgBox(r.ok ? (r.message || 'Joined.') : r.error, r.ok ? 'ok' : 'err');
        if (r.ok) setTimeout(function () { location.search = ''; }, 900);
        else b.disabled = false;
      });
    },
    captainSave: function (b) {
      var wrap = b.closest('[data-capform]'), box = wrap.querySelector('.joinMsg'), name = wrap.querySelector('select').value;
      if (!confirm(b.getAttribute('data-staff') ? 'Make ' + name + ' the captain of this team?'
        : 'Hand your team to ' + name + '? You stay on it as a player, but only ' + name + ' or an organizer can undo this.')) return;
      b.disabled = true;
      post({ fn: 'captain_set', participant_id: b.getAttribute('data-p'), name: name }).then(function (r) {
        box.innerHTML = msgBox(r.ok ? r.captain + ' is now captain.' : r.error, r.ok ? 'ok' : 'err');
        if (r.ok) setTimeout(function () { location.search = b.getAttribute('data-back'); }, 1200);
        else b.disabled = false;
      });
    },
    rosterSave: function (b) {
      var wrap = b.closest('[data-rosterform]'), box = wrap.querySelector('.joinMsg');
      var names = [].slice.call(wrap.querySelectorAll('[data-mate]')).map(function (el) { return el.value.trim(); }).filter(Boolean);
      b.disabled = true;
      post({ fn: 'roster_set', participant_id: b.getAttribute('data-p'), roster_names: names }).then(function (r) {
        box.innerHTML = msgBox(r.ok ? 'Players saved.' : r.error, r.ok ? 'ok' : 'err');
        if (r.ok) setTimeout(function () { location.search = b.getAttribute('data-back'); }, 900);
        else b.disabled = false;
      });
    },
    awaySet: function (b) {
      var slug = b.getAttribute('data-c');
      var wrap = b.closest('details');
      var d = wrap.querySelector('[data-awaydate]').value;
      if (!d) { toast('Pick a return date', 'err'); return; }
      b.disabled = true;
      post({ fn: 'away_set', comp: slug, until: d }).then(function (r) {
        var box = wrap.querySelector('.awayMsg');
        if (box) box.innerHTML = msgBox(r.ok ? 'Away set — see you on your return date.' : r.error, r.ok ? 'ok' : 'err');
        if (r.ok) setTimeout(function () { location.search = ''; }, 900);
        else b.disabled = false;
      });
    },
    awayClear: function (b) {
      var slug = b.getAttribute('data-c');
      b.disabled = true;
      post({ fn: 'away_set', comp: slug, until: '' }).then(function (r) {
        toast(r.ok ? 'Welcome back — you’re active again.' : r.error, r.ok ? 'ok' : 'err');
        if (r.ok) setTimeout(function () { location.search = ''; }, 700);
        else b.disabled = false;
      });
    },
    report: function (b) {
      var id = b.getAttribute('data-m');
      var f = document.querySelector('[data-reportform="' + id + '"]');
      var who = f.winner.value, ws = parseInt(f.ws.value, 10), ls = parseInt(f.ls.value, 10);
      if (!who) { toast('Pick who won', 'err'); return; }
      if (isNaN(ws) || isNaN(ls) || ws <= ls) { toast('Winner’s rounds must be higher than the loser’s', 'err'); return; }
      var wName = who === 'a' ? f.winner.options[1].text : f.winner.options[2].text;
      var lName = who === 'a' ? f.winner.options[2].text : f.winner.options[1].text;
      if (!confirm('Report: ' + wName + ' beat ' + lName + ' ' + ws + '–' + ls + '?\n\nThis stands once your opponent confirms.')) return;
      // translate "winner + rounds" back into slot_a / slot_b scores for the API
      var sa = who === 'a' ? ws : ls, sb = who === 'a' ? ls : ws;
      post({ fn: 'report', match_id: id, score_a: sa, score_b: sb, evidence_url: f.ev.value.trim() })
        .then(function (r) { toast(r.ok ? (r.message || 'Reported.') : r.error, r.ok ? 'ok' : 'err'); if (r.ok) reload(); });
    },
    confirm: function (b) {
      post({ fn: 'confirm', match_id: b.getAttribute('data-m') }).then(function (r) {
        toast(r.ok ? 'Confirmed.' : r.error, r.ok ? 'ok' : 'err'); if (r.ok) reload();
      });
    },
    disputeOpen: function (b) {
      var id = b.getAttribute('data-m');
      document.getElementById('disp_' + id).innerHTML =
        '<form data-dispform="' + id + '"><label>What happened? (optional)</label><input name="note">' +
        '<label>Screenshot / demo link</label><input name="ev" type="url" placeholder="https://...">' +
        '<button class="small" data-act="dispute" data-m="' + id + '">Submit dispute</button></form>';
    },
    dispute: function (b) {
      var id = b.getAttribute('data-m');
      var f = document.querySelector('[data-dispform="' + id + '"]');
      post({ fn: 'dispute', match_id: id, note: f.note.value.trim(), evidence_url: f.ev.value.trim() })
        .then(function (r) { toast(r.ok ? 'Flagged.' : r.error, r.ok ? 'ok' : 'err'); if (r.ok) reload(); });
    },
    evidence: function (b) {
      var id = b.getAttribute('data-m');
      var f = document.querySelector('[data-evform="' + id + '"]');
      post({ fn: 'dispute', match_id: id, evidence_url: f.ev.value.trim() })
        .then(function (r) { toast(r.ok ? 'Submitted.' : r.error, r.ok ? 'ok' : 'err'); if (r.ok) reload(); });
    },
    challenge: function (b) {
      post({ fn: 'challenge', defender_id: b.getAttribute('data-p') }).then(function (r) {
        toast(r.ok ? 'Challenge sent.' : r.error, r.ok ? 'ok' : 'err'); if (r.ok) reload();
      });
    },
    accept: function (b) {
      post({ fn: 'accept', challenge_id: b.getAttribute('data-c') }).then(function (r) {
        toast(r.ok ? 'Accepted — go play it.' : r.error, r.ok ? 'ok' : 'err'); if (r.ok) reload();
      });
    },
    decline: function (b) {
      if (!confirm('Decline and cede your ladder position?')) return;
      post({ fn: 'decline', challenge_id: b.getAttribute('data-c') }).then(function (r) {
        toast(r.ok ? 'Declined.' : r.error, r.ok ? 'ok' : 'err'); if (r.ok) reload();
      });
    },
    withdraw: function (b) {
      post({ fn: 'withdraw', challenge_id: b.getAttribute('data-c') }).then(function (r) {
        toast(r.ok ? (r.message || 'Withdrawn.') : r.error, r.ok ? 'ok' : 'err'); if (r.ok) reload();
      });
    },
    approve: function (b) { staffAct({ fn: 'approve', comp: b.getAttribute('data-c'), participant_id: b.getAttribute('data-p') }); },
    reject: function (b) { staffAct({ fn: 'reject', comp: b.getAttribute('data-c'), participant_id: b.getAttribute('data-p') }); },
    setstatus: function (b) { staffAct({ fn: 'setstatus', comp: b.getAttribute('data-c'), status: b.getAttribute('data-v') }); },
    seedRandom: function (b) { staffAct({ fn: 'seed', comp: b.getAttribute('data-c'), method: 'random' }); },
    start: function (b) { staffAct({ fn: 'start', comp: b.getAttribute('data-c') }); },
    rule: function (b) {
      var id = b.getAttribute('data-m');
      var f = document.querySelector('[data-ruleform="' + id + '"]');
      staffAct({ fn: 'rule', match_id: id, winner_id: f.w.value, score_a: f.sa.value, score_b: f.sb.value, note: f.note.value.trim() });
    },
    compEdit: function (b) {
      var f = document.getElementById('ceF');
      staffAct({
        fn: 'comp_edit', comp: b.getAttribute('data-c'),
        name: f.name.value.trim(), confirm_mode: f.confirm_mode.value, evidence_policy: f.evidence_policy.value,
        best_of: f.best_of.value, target_score: f.target_score.value, auto_approve: f.auto_approve.checked,
        start_date: f.start_date.value, start_tentative: f.start_tentative.checked,
        signup_deadline: f.signup_deadline.value, report_deadline_days: f.report_deadline_days.value,
        visibility: f.visibility.value, team_size: f.team_size.value
      });
    },
    compDelete: function (b) {
      var f = document.getElementById('delF');
      if (!confirm('Permanently delete this competition and all its data?')) return;
      post({ fn: 'comp_delete', comp: b.getAttribute('data-c'), confirm: f.confirm.value.trim() }).then(function (r) {
        if (!r.ok) { toast(r.error, 'err'); return; }
        toast('Deleted.', 'ok'); location.search = '?view=admin';
      });
    },
    partSet: function (b) {
      var id = b.getAttribute('data-p');
      var f = document.getElementById('pf_' + id);
      var body = { fn: 'participant_set', participant_id: id, status: f.status.value };
      if (f.pos) body.position = f.pos.value;
      if (f.pts) body.points = f.pts.value;
      staffAct(body);
    },
    modAwaySet: function (b) {
      var id = b.getAttribute('data-p');
      var f = document.getElementById('af_' + id);
      if (!f.d.value) { toast('Pick a return date', 'err'); return; }
      staffAct({ fn: 'away_set', participant_id: id, until: f.d.value });
    },
    modAwayClear: function (b) {
      staffAct({ fn: 'away_set', participant_id: b.getAttribute('data-p'), until: '' });
    },
    partAdd: function (b) {
      var f = document.getElementById('paF');
      document.getElementById('paMsg').innerHTML = '<p class="hint">Adding…</p>';
      post({
        fn: 'participant_add', comp: b.getAttribute('data-c'),
        email: f.email.value.trim(), display_name: f.display_name.value.trim(), ingame_name: f.ingame_name.value.trim()
      }).then(function (r) {
        document.getElementById('paMsg').innerHTML = msgBox(r.ok ? 'Added.' : r.error, r.ok ? 'ok' : 'err');
        if (r.ok) reload();
      });
    },
    matchEdit: function (b) {
      var row = document.getElementById('me_' + b.getAttribute('data-m'));
      if (row) row.hidden = !row.hidden;
    },
    reverseOpen: function (b) {
      var row = document.getElementById('rv_' + b.getAttribute('data-m'));
      if (row) row.hidden = !row.hidden;
    },
    reverseMatch: function (b) {
      var id = b.getAttribute('data-m');
      var f = document.querySelector('[data-revform="' + id + '"]');
      var who = f.w.value;
      var body = { fn: 'reverse_match', match_id: id };
      if (who) {
        var ws = parseInt(f.ws.value, 10), ls = parseInt(f.ls.value, 10);
        if (isNaN(ws) || isNaN(ls) || ws <= ls) { toast('Winner’s rounds must be higher than the loser’s', 'err'); return; }
        body.winner_id = who === 'a' ? b.getAttribute('data-a') : b.getAttribute('data-b');
        body.score_a = who === 'a' ? ws : ls;
        body.score_b = who === 'a' ? ls : ws;
      }
      if (!confirm(who ? 'Reverse this result and re-rule it?' : 'Reverse and void this result?')) return;
      post(body).then(function (r) {
        toast(r.ok ? (r.message || 'Reversed.') : r.error, r.ok ? 'ok' : 'err');
        if (r.ok) reload();
      });
    },
    annCopy: function (b) {
      var t = document.getElementById('annText');
      var done = function () { b.textContent = 'Copied ✓'; setTimeout(function () { b.textContent = 'Copy'; }, 1500); };
      t.focus(); t.select();
      try {
        if (navigator.clipboard) navigator.clipboard.writeText(t.value).then(done, function () { document.execCommand('copy'); done(); });
        else { document.execCommand('copy'); done(); }
      } catch (e) { done(); }
    },
    annPost: function (b) {
      if (!confirm('Post this announcement to Discord and Grotto now?')) return;
      b.disabled = true;
      post({ fn: 'announce', comp: b.getAttribute('data-c') }).then(function (r) {
        b.disabled = false;
        toast(r.ok ? (r.message || 'Posted.') : r.error, r.ok ? 'ok' : 'err');
      });
    },
    ladderEnd: function (b) {
      var f = document.getElementById('endF');
      if (!confirm('End this ladder for good? Its standings become its final result and it stops taking challenges.')) return;
      post({ fn: 'ladder_end', comp: b.getAttribute('data-c'), confirm: f.confirm.value.trim() }).then(function (r) {
        toast(r.ok ? (r.message || 'Ladder ended.') : r.error, r.ok ? 'ok' : 'err');
        if (r.ok) reload();
      });
    },
    ladderReopen: function (b) {
      if (!confirm('Reopen this ladder? Challenges start again and a post says it’s open.')) return;
      staffAct({ fn: 'setstatus', comp: b.getAttribute('data-c'), status: 'live' });
    },
    seasonClose: function (b) {
      var f = document.getElementById('seasonF');
      if (!confirm('End this season now? The final standings are saved and the ladder resets. This cannot be undone.')) return;
      post({ fn: 'season_close', comp: b.getAttribute('data-c'), name: f.sname.value.trim(), confirm: f.confirm.value.trim() }).then(function (r) {
        toast(r.ok ? (r.message || 'Season closed.') : r.error, r.ok ? 'ok' : 'err');
        if (r.ok) reload();
      });
    },
    matchSave: function (b) {
      var id = b.getAttribute('data-m');
      var f = document.querySelector('[data-matchform="' + id + '"]');
      if (f.state.value === 'cancel') {
        var reason = prompt('Cancel this challenge? No result is recorded and nobody changes position.\n\nOptional reason (shown in the log and Discord):', '');
        if (reason === null) return;
        staffAct({ fn: 'match_set', match_id: id, state: 'cancel', reason: reason.trim() });
        return;
      }
      staffAct({
        fn: 'match_set', match_id: id, score_a: f.sa.value, score_b: f.sb.value,
        state: f.state.value, server: f.server.value.trim(), settle: b.getAttribute('data-settle') ? 1 : ''
      });
    },
    acctFind: function () {
      var f = document.getElementById('recF');
      document.getElementById('recMsg').innerHTML = '<p class="hint">Looking…</p>';
      post({ fn: 'account_find', who: f.who.value.trim() }).then(function (r) {
        if (!r.ok) { document.getElementById('recMsg').innerHTML = msgBox(r.error, 'err'); return; }
        var a = r.account;
        document.getElementById('recMsg').innerHTML = msgBox(
          a.display_name + ' · ' + (a.ingame_name || 'no ign') + ' · ' + (a.email || 'no email') +
          ' · ' + (a.staff_role || 'player') + ' · ' + a.status +
          (a.last_seen ? ' · last seen ' + ago(a.last_seen) : '') +
          ' · in ' + (a.enrollments.length) + ' competition(s)', 'info');
      });
    },
    acctReset: function () {
      var f = document.getElementById('recF');
      if (!f.who.value.trim()) { toast('Enter who to reset.', 'err'); return; }
      if (!confirm('Reset this member’s key? Their old key stops working immediately.')) return;
      post({ fn: 'account_reset', who: f.who.value.trim() }).then(function (r) {
        if (!r.ok) { document.getElementById('recMsg').innerHTML = msgBox(r.error, 'err'); return; }
        document.getElementById('recMsg').innerHTML =
          msgBox('Reset ' + r.display_name + '.' + (r.email ? ' Emailed them the new link.' : ' No email on file — send them this:'), 'ok') +
          '<div class="linkbox mono">' + esc(r.link) + '</div>';
      });
    }
  };

  function staffAct(body) {
    post(body).then(function (r) { toast(r.ok ? 'Done.' : r.error, r.ok ? 'ok' : 'err'); if (r.ok) reload(); });
  }

  // A page that breaks while drawing says so, rather than sitting on "Loading…" forever.
  function stuck() {
    if (app.querySelector('.loading')) app.innerHTML = msgBox('Something went wrong showing this page. Reload to try again, and tell an organizer if it keeps happening.', 'err');
  }
  window.addEventListener('error', stuck);
  window.addEventListener('unhandledrejection', stuck);

  // ---------------------------------------------------------------- go

  if (!API || !/^https:\/\//i.test(API)) {
    app.innerHTML = msgBox('Set window.PARADOX_API in config.js to the backend URL.', 'err');
  } else {
    route();
  }
})();
