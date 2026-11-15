/* Match scheduler UI: weekly availability editor, "find a time" on match cards, dashboard banner.
   Talks to the Worker through window.PXApp (set up by app.js). Times are stored in UTC and shown in
   the viewer's own timezone. Opponents only ever see overlapping times, never each other's calendars. */
(function () {
  'use strict';

  var DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var ORDER = [1, 2, 3, 4, 5, 6, 0];            // display Mon..Sun
  var openPanels = {};                          // match id -> panel is open (survives dashboard refreshes)

  function A() { return window.PXApp; }
  function esc(s) { return A().esc(s); }

  // ---------------------------------------------------------------- formatting (viewer's local zone)

  function fmt(iso) {
    return new Date(iso).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  }
  function dayLabel(iso) {
    return new Date(iso).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
  }
  function timeLabel(iso) {
    return new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  }
  function rel(iso) {
    var mins = Math.round((Date.parse(iso) - Date.now()) / 60000);
    if (mins <= 0) return 'now';
    if (mins < 60) return 'in ' + mins + 'm';
    if (mins < 48 * 60) return 'in ' + Math.round(mins / 60) + 'h';
    return 'in ' + Math.round(mins / 1440) + 'd';
  }
  function zoneName() {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { return ''; }
  }
  function hourLabel(h) { return h === 0 ? '12a' : h < 12 ? h + 'a' : h === 12 ? '12p' : (h - 12) + 'p'; }
  function icon(name) { return window.PXTheme ? PXTheme.svg(name) : ''; }

  // ---------------------------------------------------------------- click-to-pick day + time (no typing)

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function dayOptions(n) {
    var h = '', d = new Date();
    for (var i = 0; i < n; i++) {
      var x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + i);
      var lab = i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : x.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
      h += '<option value="' + x.getFullYear() + '-' + pad(x.getMonth() + 1) + '-' + pad(x.getDate()) + '">' + esc(lab) + '</option>';
    }
    return h;
  }
  function timeOptions(def) {
    var h = '';
    for (var m = 0; m < 1440; m += 30) {
      var hr = Math.floor(m / 60), mi = m % 60;
      var lab = (hr % 12 === 0 ? 12 : hr % 12) + ':' + pad(mi) + ' ' + (hr < 12 ? 'AM' : 'PM');
      h += '<option value="' + m + '"' + (m === def ? ' selected' : '') + '>' + lab + '</option>';
    }
    return h;
  }
  function picker(mid, days) {
    return '<div class="sched-pick" data-spick="' + esc(mid) + '">' +
      '<select data-spday aria-label="Day">' + dayOptions(days) + '</select>' +
      '<select data-sptime aria-label="Time">' + timeOptions(20 * 60) + '</select>' +
      '<button class="small" data-sact="proposeCustom" data-m="' + esc(mid) + '">Propose</button></div>' +
      '<p class="hint" style="margin:4px 0 0">Shown in your local time' + (zoneName() ? ' (' + esc(zoneName()) + ')' : '') + '.</p>';
  }

  // ---------------------------------------------------------------- match card section

  function inner(m) {
    var s = m.schedule || { accepted: null, proposals: [] };
    var h = '';
    if (s.accepted) {
      h += '<p class="sched-line ok">' + icon('calendar') + '<b>Scheduled</b> ' + esc(fmt(s.accepted.start)) +
        ' <span class="hint">(' + rel(s.accepted.start) + ')</span> ' +
        '<button class="small ghost" data-sact="cancel" data-m="' + esc(m.id) + '">Cancel time</button></p>';
      return h;
    }
    (s.proposals || []).forEach(function (p) {
      if (p.mine) {
        h += '<p class="sched-line">' + icon('calendar') + 'You proposed <b>' + esc(fmt(p.start)) + '</b> <span class="hint">— waiting for your opponent</span> ' +
          '<button class="small ghost" data-sact="cancel" data-m="' + esc(m.id) + '">Withdraw</button></p>';
      } else {
        h += '<p class="sched-line incoming">' + icon('calendar') + 'Your opponent proposed <b>' + esc(fmt(p.start)) + '</b> <span class="hint">(' + rel(p.start) + ')</span> ' +
          '<button class="small" data-sact="respond" data-s="' + esc(p.id) + '" data-a="1">Accept</button> ' +
          '<button class="small ghost" data-sact="respond" data-s="' + esc(p.id) + '" data-a="0">Decline</button></p>';
      }
    });
    h += '<p class="sched-line"><button class="small ghost" data-sact="find" data-m="' + esc(m.id) + '">' +
      (openPanels[m.id] ? 'Hide times' : 'Find a time') + '</button></p>' +
      '<div class="sched-panel" id="sp_' + esc(m.id) + '"></div>';
    return h;
  }

  /** HTML for a ready match's scheduling block (called from app.js's match card). */
  function card(m) {
    if (m.state !== 'ready') return '';
    return '<div class="sched" data-sched="' + esc(m.id) + '">' + inner(m) + '</div>';
  }

  /** After the dashboard re-renders: reopen any panel the player had open. */
  function afterRender() {
    Object.keys(openPanels).forEach(function (id) {
      if (document.getElementById('sp_' + id)) loadPanel(id); else delete openPanels[id];
    });
  }

  function loadPanel(mid) {
    var el = document.getElementById('sp_' + mid);
    if (!el) return;
    el.innerHTML = '<p class="hint">Finding times you both are free…</p>';
    A().post({ fn: 'sched_options', match_id: mid }).then(function (r) {
      el = document.getElementById('sp_' + mid);
      if (!el) return;
      if (!r.ok) { el.innerHTML = '<div class="msg err">' + esc(r.error) + '</div>'; return; }
      var h = '';
      if (!r.you_set) {
        h += '<div class="msg info">Set your weekly availability first, so we can find times you and your opponent are both free. ' +
          '<a href="?view=schedule">Set availability</a></div>';
      } else if (!r.opponent_set) {
        h += '<p class="hint">Your opponent hasn’t set their availability yet, so there’s no overlap to show. Pick a time below — they can accept it or counter.</p>';
      } else if (!r.starts.length) {
        h += '<p class="hint">No overlapping free time in the next ' + r.horizon_days + ' days. Try a custom time below.</p>';
      } else {
        var byDay = {}, order = [];
        r.starts.forEach(function (iso) {
          var k = dayLabel(iso);
          if (!byDay[k]) { byDay[k] = []; order.push(k); }
          byDay[k].push(iso);
        });
        h += '<p class="hint">Times you’re <b>both</b> free (' + esc(zoneName() || 'your local time') + ' · ~' + r.duration_min + ' min). Tap one to propose it.</p>';
        order.slice(0, 7).forEach(function (k) {
          h += '<div class="sched-day"><div class="sched-dayname">' + esc(k) + '</div><div class="sched-chips">' +
            byDay[k].map(function (iso) {
              return '<button class="small ghost slot" data-sact="propose" data-m="' + esc(mid) + '" data-t="' + esc(iso) + '">' + esc(timeLabel(iso)) + '</button>';
            }).join('') + '</div></div>';
        });
        if (order.length > 7) h += '<p class="hint">…and more days — propose a custom time to go further out.</p>';
      }
      var showPick = !r.you_set || !r.opponent_set || !r.starts.length;
      h += '<details class="sched-custom"' + (showPick ? ' open' : '') + '><summary class="hint">' + (showPick ? 'Pick a time' : 'Propose a different time') + '</summary>' +
        '<div style="margin-top:8px">' + picker(mid, r.horizon_days || 14) + '</div></details>';
      el.innerHTML = h;
    });
  }

  // ---------------------------------------------------------------- dashboard banner

  /** Strip at the top of the dashboard: waiting proposals, the next confirmed match, a nudge to set availability. */
  function banner(me) {
    var ready = (me.matches || []).filter(function (m) { return m.state === 'ready'; });
    if (!ready.length) return '';
    var rows = [];
    var iA = me.my_participant_ids || [];
    function who(m) { return iA.indexOf(m.pa_id) >= 0 ? m.slot_b : m.slot_a; }
    var upcoming = [];
    ready.forEach(function (m) {
      var s = m.schedule || {};
      (s.proposals || []).forEach(function (p) {
        if (!p.mine) rows.push('<div class="msg warn sched-banner">' + icon('calendar') + '<b>' + esc(who(m)) + '</b> proposed <b>' + esc(fmt(p.start)) + '</b> ' +
          '<button class="small" data-sact="respond" data-s="' + esc(p.id) + '" data-a="1">Accept</button> ' +
          '<button class="small ghost" data-sact="respond" data-s="' + esc(p.id) + '" data-a="0">Decline</button></div>');
      });
      if (s.accepted && Date.parse(s.accepted.start) > Date.now() - 3600000) upcoming.push({ m: m, t: s.accepted.start });
    });
    upcoming.sort(function (a, b) { return Date.parse(a.t) - Date.parse(b.t); });
    upcoming.slice(0, 3).forEach(function (u) {
      rows.push('<div class="msg info sched-banner">' + icon('calendar') + '<b>Next match:</b> vs ' + esc(who(u.m)) + ' — <b>' + esc(fmt(u.t)) + '</b> <span class="hint">(' + rel(u.t) + ')</span></div>');
    });
    if (!me.has_availability) {
      rows.push('<div class="msg info sched-banner">' + icon('calendar') + 'Tell us when you’re usually free and we’ll find times that work for you and your opponent. ' +
        '<a href="?view=schedule">Set availability</a></div>');
    }
    return rows.join('');
  }

  // ---------------------------------------------------------------- availability page

  function page(el) {
    el.innerHTML = '<h1>My schedule</h1><p class="sub">Mark the hours you’re usually free to play. When you have a match, we show you and your opponent only the times you <b>both</b> have open — nobody sees anyone’s full calendar.</p><div id="schedBody"><p class="hint">Loading…</p></div>';
    A().post({ fn: 'sched_get' }).then(function (r) {
      var body = document.getElementById('schedBody');
      if (!body) return;
      if (!r.ok) { body.innerHTML = '<div class="msg err">' + esc(r.error) + '</div>'; return; }
      editor(body, r);
    });
  }

  function zones() {
    var list = [];
    try { if (Intl.supportedValuesOf) list = Intl.supportedValuesOf('timeZone'); } catch (e) {}
    if (list.indexOf('UTC') < 0) list = ['UTC'].concat(list);
    return list;
  }

  function cellsFromWeekly(weekly) {
    var g = {};
    for (var d = 0; d < 7; d++) {
      g[d] = [];
      for (var h = 0; h < 24; h++) {
        var on = false;
        (weekly[d] || []).forEach(function (rg) {
          var ov = Math.min(rg[1], h * 60 + 60) - Math.max(rg[0], h * 60);
          if (ov >= 30) on = true;
        });
        g[d].push(on);
      }
    }
    return g;
  }
  function weeklyFromCells(g) {
    var out = {};
    for (var d = 0; d < 7; d++) {
      var rs = [], start = -1;
      for (var h = 0; h <= 24; h++) {
        var on = h < 24 && g[d][h];
        if (on && start < 0) start = h;
        if (!on && start >= 0) { rs.push([start * 60, h * 60]); start = -1; }
      }
      if (rs.length) out[d] = rs;
    }
    return out;
  }

  function editor(root, saved) {
    var tz = saved.tz || zoneName() || 'UTC';
    var cells = cellsFromWeekly(saved.weekly || {});
    var blocks = (saved.blocks || []).slice();
    var painting = null;

    var zoneOpts = zones();
    if (zoneOpts.indexOf(tz) < 0) zoneOpts.unshift(tz);

    function drawGrid() {
      var h = '<div class="sgrid" id="sgrid"><div class="sg-corner"></div>';
      ORDER.forEach(function (d) { h += '<button type="button" class="sg-day" data-sday="' + d + '">' + DAYS[d] + '</button>'; });
      for (var hr = 0; hr < 24; hr++) {
        h += '<div class="sg-hour">' + hourLabel(hr) + '</div>';
        ORDER.forEach(function (d) {
          h += '<button type="button" class="sg-cell' + (cells[d][hr] ? ' on' : '') + '" data-d="' + d + '" data-h="' + hr + '" aria-pressed="' + (cells[d][hr] ? 'true' : 'false') + '" aria-label="' + DAYS[d] + ' ' + hourLabel(hr) + '"></button>';
        });
      }
      return h + '</div>';
    }
    function drawBlocks() {
      if (!blocks.length) return '<p class="hint">None. Add a range for a trip, an exam week, anything — those hours are removed from your free time.</p>';
      return '<table><tbody>' + blocks.map(function (b, i) {
        var d1 = new Date(b.from), d2 = new Date(Date.parse(b.to) - 1), df = { weekday: 'short', month: 'short', day: 'numeric' };
        var lab = d1.toDateString() === d2.toDateString() ? d1.toLocaleDateString(undefined, df) : d1.toLocaleDateString(undefined, df) + ' → ' + d2.toLocaleDateString(undefined, df);
        return '<tr><td>' + esc(lab) + '</td><td class="num"><button class="small ghost" type="button" data-bdel="' + i + '">Remove</button></td></tr>';
      }).join('') + '</tbody></table>';
    }

    root.innerHTML =
      '<h2>Weekly availability</h2><div class="panel">' +
      '<label>Your timezone</label><select id="sTz">' + zoneOpts.map(function (z) { return '<option' + (z === tz ? ' selected' : '') + '>' + esc(z) + '</option>'; }).join('') + '</select>' +
      '<p class="hint" style="margin:8px 0 6px">Tap hours to mark them free (click-and-drag with a mouse). Tap a day name to flip the whole day.</p>' +
      '<div class="inline-actions"><button type="button" class="small ghost" data-preset="eve">Weeknights 7–11pm</button>' +
      '<button type="button" class="small ghost" data-preset="wkend">Weekends 12–11pm</button>' +
      '<button type="button" class="small ghost" data-preset="clear">Clear all</button></div>' +
      '<div id="sgridBox">' + drawGrid() + '</div></div>' +
      '<h2>Days off</h2><div class="panel"><div id="sBlocks">' + drawBlocks() + '</div>' +
      '<label>Unavailable from (whole days)</label><input type="date" id="sFrom"><label>through</label><input type="date" id="sTo">' +
      '<button type="button" class="small ghost" id="sAddBlock">Add</button>' +
      '<p class="hint" style="margin-top:8px">Whole days, on this device’s clock (' + esc(zoneName() || 'local') + '). Leave “through” blank for a single day.</p></div>' +
      '<p><button type="button" id="sSave">Save availability</button> <a href="?" class="hint">back to dashboard</a></p><div id="sMsg"></div>';

    function redrawGrid() { document.getElementById('sgridBox').innerHTML = drawGrid(); }
    function setCell(d, h, v) {
      cells[d][h] = v;
      var c = root.querySelector('.sg-cell[data-d="' + d + '"][data-h="' + h + '"]');
      if (c) { c.classList.toggle('on', v); c.setAttribute('aria-pressed', v ? 'true' : 'false'); }
    }

    root.addEventListener('pointerdown', function (e) {
      var c = e.target.closest('.sg-cell');
      if (!c || e.pointerType !== 'mouse') return;      // touch/keyboard toggle via click below, so scrolling still works
      e.preventDefault();
      var d = +c.getAttribute('data-d'), h = +c.getAttribute('data-h');
      painting = !cells[d][h];
      setCell(d, h, painting);
    });
    root.addEventListener('pointerover', function (e) {
      if (painting === null || e.pointerType !== 'mouse') return;
      var c = e.target.closest('.sg-cell');
      if (c) setCell(+c.getAttribute('data-d'), +c.getAttribute('data-h'), painting);
    });
    document.addEventListener('pointerup', function () { painting = null; });
    root.addEventListener('click', function (e) {
      var c = e.target.closest('.sg-cell');
      if (c) {
        if (e.pointerType === 'mouse') return;           // handled on pointerdown
        var d = +c.getAttribute('data-d'), h = +c.getAttribute('data-h');
        setCell(d, h, !cells[d][h]);
        return;
      }
      var dayBtn = e.target.closest('[data-sday]');
      if (dayBtn) {
        var dd = +dayBtn.getAttribute('data-sday'), anyOff = cells[dd].some(function (v) { return !v; });
        for (var h2 = 0; h2 < 24; h2++) cells[dd][h2] = anyOff;
        redrawGrid();
        return;
      }
      var pre = e.target.closest('[data-preset]');
      if (pre) {
        var k = pre.getAttribute('data-preset');
        if (k === 'clear') { for (var a = 0; a < 7; a++) for (var b = 0; b < 24; b++) cells[a][b] = false; }
        if (k === 'eve') [1, 2, 3, 4, 5].forEach(function (x) { for (var q = 19; q < 23; q++) cells[x][q] = true; });
        if (k === 'wkend') [6, 0].forEach(function (x) { for (var q = 12; q < 23; q++) cells[x][q] = true; });
        redrawGrid();
        return;
      }
      var del = e.target.closest('[data-bdel]');
      if (del) { blocks.splice(+del.getAttribute('data-bdel'), 1); document.getElementById('sBlocks').innerHTML = drawBlocks(); return; }
      if (e.target.id === 'sAddBlock') {
        var fv = document.getElementById('sFrom').value, tv = document.getElementById('sTo').value || fv;
        if (!fv) { A().toast('Pick the first day off.', 'err'); return; }
        var fp = fv.split('-'), tp = tv.split('-');
        var f = new Date(+fp[0], +fp[1] - 1, +fp[2]).getTime(), t = new Date(+tp[0], +tp[1] - 1, +tp[2] + 1).getTime();
        if (t <= f) { A().toast('“Through” can’t be before the first day.', 'err'); return; }
        blocks.push({ from: new Date(f).toISOString(), to: new Date(t).toISOString() });
        blocks.sort(function (x, y) { return x.from < y.from ? -1 : 1; });
        document.getElementById('sBlocks').innerHTML = drawBlocks();
        document.getElementById('sFrom').value = ''; document.getElementById('sTo').value = '';
        return;
      }
      if (e.target.id === 'sSave') {
        var btn = e.target; btn.disabled = true;
        A().post({ fn: 'sched_set', tz: document.getElementById('sTz').value, weekly: weeklyFromCells(cells), blocks: blocks }).then(function (r) {
          btn.disabled = false;
          if (!r.ok) { A().toast(r.error || 'Could not save', 'err'); return; }
          A().toast('Availability saved ✓');
          var any = Object.keys(r.weekly || {}).length;
          document.getElementById('sMsg').innerHTML = any ? '' : '<div class="msg info">Saved — but no hours are marked free yet, so opponents can’t find overlap with you.</div>';
        });
      }
    });
  }

  // ---------------------------------------------------------------- actions on match cards / banner

  function refresh() { A().reload(); }

  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-sact]');
    if (!b || !window.PXApp) return;
    e.preventDefault();
    var act = b.getAttribute('data-sact'), mid = b.getAttribute('data-m');
    if (act === 'find') {
      openPanels[mid] = !openPanels[mid];
      var sect = document.querySelector('[data-sched="' + mid + '"]');
      if (!openPanels[mid]) { delete openPanels[mid]; if (sect) { b.textContent = 'Find a time'; var p = document.getElementById('sp_' + mid); if (p) p.innerHTML = ''; } return; }
      b.textContent = 'Hide times';
      loadPanel(mid);
      return;
    }
    var body = null;
    if (act === 'propose') body = { fn: 'sched_propose', match_id: mid, start: b.getAttribute('data-t') };
    if (act === 'proposeCustom') {
      var pk = document.querySelector('[data-spick="' + mid + '"]');
      var dv = pk && pk.querySelector('[data-spday]').value.split('-'), mins = pk && +pk.querySelector('[data-sptime]').value;
      if (!dv) { A().toast('Pick a day and time first.', 'err'); return; }
      var when = new Date(+dv[0], +dv[1] - 1, +dv[2], Math.floor(mins / 60), mins % 60);
      if (when.getTime() < Date.now() + 20 * 60000) { A().toast('That time has already passed — pick a later one.', 'err'); return; }
      body = { fn: 'sched_propose', match_id: mid, start: when.toISOString() };
    }
    if (act === 'respond') body = { fn: 'sched_respond', slot_id: b.getAttribute('data-s'), accept: b.getAttribute('data-a') === '1' };
    if (act === 'cancel') body = { fn: 'sched_cancel', match_id: mid };
    if (!body) return;
    b.disabled = true;
    A().post(body).then(function (r) {
      b.disabled = false;
      if (!r.ok) { A().toast(r.error || 'That didn’t work', 'err'); return; }
      A().toast(act === 'respond' ? (r.declined ? 'Declined' : 'Time confirmed ✓') : act === 'cancel' ? 'Done' : 'Proposed — waiting for your opponent ✓');
      if (act === 'propose' || act === 'proposeCustom') delete openPanels[mid];
      refresh();
    });
  });

  window.PXSched = { card: card, banner: banner, page: page, afterRender: afterRender };
})();
