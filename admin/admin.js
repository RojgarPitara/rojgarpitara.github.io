(function () {
  'use strict';
  var C = window.RP_CONFIG || {};
  var $ = function (id) { return document.getElementById(id); };
  var msgBox = $('msg');

  function say(text, kind) {
    msgBox.innerHTML = text ? '<div class="msg ' + (kind || 'info') + '">' + esc(text) + '</div>' : '';
  }
  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
  }

  var DEMO = !!C.demo;
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var demoSent = { 'demo-already-sent': 'sent' };
  var demoPosts = [
    { slug: 'demo-new-job', key: 'demo-new-job', kind: 'job', title: 'डेमो पोस्ट: भर्ती (नकली)', sectionName: 'Recruitment', url: '../jobs/index.html', date: today(), updated: today() },
    { slug: 'demo-already-sent', key: 'demo-already-sent', kind: 'job', title: 'डेमो पोस्ट: पहले भेजी जा चुकी', sectionName: 'Recruitment', url: '../jobs/index.html', date: '2026-12-30', updated: '2026-12-31' }
  ];

  var demoStats = (function () {
    var days = [], base = [12, 18, 15, 30, 44, 38, 52, 61, 49, 70, 88, 76, 95, 120];
    for (var i = 13; i >= 0; i--) {
      var d = new Date(Date.now() - i * 86400000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
      var v = base[13 - i]; days.push({ d: d, views: Math.round(v * 1.8), visitors: v });
    }
    return { total_views: 3240, total_visitors: 1688, today_views: 216, today_visitors: 120, week_views: 1010, week_visitors: 531, month_views: 3100, month_visitors: 1600,
      days: days,
      top: [
        { path: '/', views: 1200, visitors: 900 },
        { path: '/jobs/sample-job/', views: 640, visitors: 410 },
        { path: '/mock-test/', views: 380, visitors: 260 },
        { path: '/tools/photo-resize/', views: 210, visitors: 150 }
      ] };
  })();

  var sb;
  if (DEMO) {
    var banner = document.createElement('div');
    banner.className = 'msg info';
    banner.textContent = 'डेमो मोड: यह सिर्फ़ देखने के लिए है। लॉगिन में कोई भी ईमेल/पासवर्ड चलेगा, और कुछ भी Telegram पर नहीं जाता।';
    msgBox.parentNode.insertBefore(banner, msgBox);
    sb = {
      auth: {
        getSession: function () { return Promise.resolve({ data: { session: null } }); },
        signInWithPassword: function () { return Promise.resolve({ data: { session: { access_token: 'demo' } }, error: null }); },
        signOut: function () { return Promise.resolve({}); }
      },
      rpc: function () { return Promise.resolve({ data: demoStats, error: null }); },
      from: function () {
        return { select: function () {
          return Promise.resolve({ data: Object.keys(demoSent).map(function (k) { return { slug: k, status: demoSent[k] }; }), error: null });
        } };
      }
    };
  } else {
    if (!C.supabaseUrl || !C.supabaseAnonKey) {
      say('Supabase की सेटिंग अभी भरी नहीं है। site.config.json में supabase.url और supabase.anonKey भरकर साइट दोबारा बनाओ।', 'err');
      return;
    }
    if (!window.supabase) { say('Supabase लाइब्रेरी लोड नहीं हुई। इंटरनेट जाँचकर पेज रीफ़्रेश करो।', 'err'); return; }
    sb = window.supabase.createClient(C.supabaseUrl, C.supabaseAnonKey);
  }
  var session = null;

  function show(loggedIn) {
    $('login').hidden = loggedIn;
    $('panel').hidden = !loggedIn;
    $('logout').hidden = !loggedIn;
  }

  var WA_KEY = 'rp_wa_opened';
  function waOpened() { try { return JSON.parse(localStorage.getItem(WA_KEY)) || {}; } catch (_) { return {}; } }
  function waLink(p) {
    var day = function (v) { return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v.split('-').reverse().join('-') : v; };
    var icon = { mock: '📝', paper: '🧠', admit: '🎫', old: '📚', update: '📰' }[p.kind] || '📢';
    var lines = [icon + ' *' + String(p.title).replace(/\*/g, '') + '*', ''];
    if (p.org) lines.push('🏢 विभाग: ' + p.org);
    if (p.exam) lines.push('🎯 परीक्षा: ' + p.exam);
    if (p.vacancies) lines.push('🔢 कुल पद: ' + p.vacancies);
    if (p.questions) lines.push('❓ सवाल: ' + p.questions);
    if (p.lastdate) lines.push('📅 अंतिम तिथि: ' + day(p.lastdate));
    if (p.examdate) lines.push('📅 परीक्षा तिथि: ' + day(p.examdate));
    if (lines[lines.length - 1]) lines.push('');
    lines.push('👉 पूरी जानकारी:', new URL(p.url, location.href).href);
    return 'https://wa.me/?text=' + encodeURIComponent(lines.join('\n'));
  }
  $('panel').addEventListener('click', function (e) {
    var a = e.target.closest('a[data-wa]');
    if (a) {
      var o = waOpened(); o[a.getAttribute('data-wa')] = 1;
      try { localStorage.setItem(WA_KEY, JSON.stringify(o)); } catch (_) {}
      a.textContent = '✓ WA';
      return;
    }
    var cp = e.target.closest('button[data-copy]');
    if (cp) {
      navigator.clipboard.writeText(cp.getAttribute('data-copy')).then(function () {
        cp.textContent = '✅ Copied';
        setTimeout(function () { cp.textContent = '🔗 Copy'; }, 1500);
      });
    }
  });

  var sentMap = {};
  async function loadSent() {
    var q = await sb.from('telegram_posts').select('slug,status');
    if (q.error) throw new Error('टेबल पढ़ने में दिक्कत: ' + q.error.message);
    sentMap = {};
    (q.data || []).forEach(function (x) { sentMap[x.slug] = x.status; });
  }
  function isSent(p) { return sentMap[p.key || p.slug] === 'sent' || (p.kind === 'paper' && sentMap['mock:' + p.slug] === 'sent'); }
  async function livePosts() { return DEMO ? demoPosts : await (await fetch('/posts.json?t=' + Date.now(), { cache: 'no-store' })).json(); }
  function shareBtns(p) {
    var key = p.key || p.slug;
    var fullUrl = new URL(p.url, location.href).href;
    return (isSent(p) ? '<span class="sent">✅ TG Sent</span>' : '<button class="btn btn-sm" data-send="' + esc(key) + '">✈️ Telegram</button>') +
      '<a class="btn btn-sm btn-wa" target="_blank" rel="noopener" data-wa="' + esc(key) + '" href="' + esc(waLink(p)) + '">' + (waOpened()[key] ? '✓ WA' : 'WhatsApp') + '</a>' +
      '<button type="button" class="btn btn-sm btn-copy" data-copy="' + esc(fullUrl) + '">🔗 Copy</button>';
  }
  function refreshViews() { if (!$('panel-mg').hidden) loadManage(); else loadHome(); }

  async function getToken() {
    var cur = await sb.auth.getSession();
    var token = cur.data.session && cur.data.session.access_token;
    if (!token) throw new Error('लॉगिन की अवधि खत्म हो गई, दोबारा लॉगिन करो।');
    return token;
  }
  async function callTelegram(key, customText) {
    var res = await fetch(C.supabaseUrl + '/functions/v1/telegram-post', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (await getToken()), apikey: C.supabaseAnonKey },
      body: JSON.stringify({ slug: key, customText: customText || '' })
    });
    var data = await res.json().catch(function () { return {}; });
    return { ok: res.ok && !!data.ok, status: res.status, message: data.message || ('गड़बड़ी (' + res.status + ')') };
  }
  var tgPending = null;
  function buildTgPreview(p) {
    var icon = { mock: '📝', paper: '🧠', admit: '🎫', old: '📚', update: '📰' }[p.kind] || '📢';
    var lines = [icon + ' <b>' + esc(p.title) + '</b>', ''];
    if (p.org) lines.push('🏢 विभाग: ' + esc(p.org));
    if (p.vacancies) lines.push('🔢 कुल पद: ' + esc(p.vacancies));
    if (p.lastdate) lines.push('📅 अंतिम तिथि: ' + esc(p.lastdate));
    if (p.examdate) lines.push('📅 परीक्षा तिथि: ' + esc(p.examdate));
    if (lines[lines.length - 1] !== '') lines.push('');
    lines.push('👉 <b>पूरी जानकारी देखें:</b>');
    lines.push(new URL(p.url, location.href).href);
    return lines.join('\n');
  }
  async function sendPost(key, btn) {
    var list = await livePosts().catch(function () { return []; });
    var p = list.find(function (x) { return (x.key || x.slug) === key; });
    tgPending = { key: key, btn: btn };
    $('tg-txt').value = p ? buildTgPreview(p) : key;
    $('tg-mod').hidden = false;
  }
  $('tg-cancel').addEventListener('click', function () { $('tg-mod').hidden = true; tgPending = null; });
  $('tg-go').addEventListener('click', async function () {
    if (!tgPending) return;
    var key = tgPending.key, btn = tgPending.btn, customText = $('tg-txt').value.trim();
    $('tg-mod').hidden = true;
    btn.disabled = true; btn.textContent = 'Sending…';
    say('वेबसाइट पर पोस्ट लाइव है या नहीं, जाँच रहा हूँ…', 'info');
    try {
      if (DEMO) { await sleep(500); demoSent[key] = 'sent'; say('Telegram पर भेज दिया ✅ (डेमो)', 'ok'); }
      else {
        var r = await callTelegram(key, customText);
        say(r.message, r.ok ? 'ok' : r.status === 409 ? 'info' : 'err');
      }
    } catch (e) {
      say(e.message || 'नेटवर्क की दिक्कत। दोबारा कोशिश करो।', 'err');
    }
    tgPending = null;
    refreshViews();
  });

  // ---------- आँकड़े ----------
  var statsCache = null;
  async function getStats() {
    var r = await sb.rpc('get_stats');
    if (r.error) throw new Error('आँकड़े नहीं मिले: ' + r.error.message + ' (schema.sql का visitor वाला हिस्सा Run किया है?)');
    statsCache = r.data;
    return r.data;
  }
  var fmt = function (n) { return Number(n || 0).toLocaleString('en-IN'); };
  async function loadStats() {
    var box = $('stats');
    box.innerHTML = '<p class="muted">लोड हो रहा है…</p>';
    try {
      var s = await getStats();
      var card = function (label, v, vv) { return '<div class="stat"><small>' + label + '</small><b>' + fmt(v) + '</b><span>' + fmt(vv) + ' व्यू</span></div>'; };
      var max = Math.max.apply(null, s.days.map(function (d) { return d.visitors; }).concat([1]));
      var bars = s.days.map(function (d) {
        var h = Math.max(3, Math.round(d.visitors / max * 100));
        return '<div class="bar" title="' + esc(d.d) + ': ' + d.visitors + ' विज़िटर"><i style="height:' + h + '%"></i><em>' + esc(d.d.slice(8)) + '</em></div>';
      }).join('');
      var rows = s.top.slice(0, 15).map(function (t) {
        return '<tr><td><a href="' + esc(DEMO ? '#' : t.path) + '"' + (DEMO ? '' : ' target="_blank" rel="noopener"') + '>' + esc(t.path) + '</a></td><td>' + fmt(t.visitors) + '</td><td>' + fmt(t.views) + '</td></tr>';
      }).join('');
      box.innerHTML =
        '<div class="stat-grid">' + card('आज', s.today_visitors, s.today_views) + card('पिछले 7 दिन', s.week_visitors, s.week_views) + card('पिछले 30 दिन', s.month_visitors, s.month_views) + card('कुल', s.total_visitors, s.total_views) + '</div>' +
        '<h2 style="font-size:19px;margin:22px 0 6px">पिछले 14 दिन (रोज़ के विज़िटर)</h2><div class="bars">' + bars + '</div>' +
        '<h2 style="font-size:19px;margin:22px 0 6px">सबसे ज़्यादा पढ़े गए पेज</h2>' +
        (rows ? '<div class="table-wrap"><table><thead><tr><th>पेज</th><th>विज़िटर</th><th>व्यू</th></tr></thead><tbody>' + rows + '</tbody></table></div>' : '<p class="muted">अभी कोई डेटा नहीं। साइट पर लोग आएँगे तो यहाँ दिखेगा।</p>');
    } catch (e) { box.innerHTML = ''; say(e.message, 'err'); }
  }

  // ---------- पोस्ट सँभालो (Today/Yesterday Grouping + Last Modified) ----------
  var demoHidden = ['demo-hidden-post'];
  async function callPublish(body) {
    var cur = await sb.auth.getSession();
    var token = cur.data.session && cur.data.session.access_token;
    if (!token) throw new Error('लॉगिन की अवधि खत्म हो गई, दोबारा लॉगिन करो।');
    var res = await fetch(C.supabaseUrl + '/functions/v1/publish-post', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token, apikey: C.supabaseAnonKey },
      body: JSON.stringify(body)
    });
    var data = await res.json().catch(function () { return {}; });
    if (!res.ok || !data.ok) throw new Error(data.message || ('गड़बड़ी (' + res.status + ')'));
    return data;
  }
  var GROUPS = [
    { type: 'post', kinds: ['job'], label: 'Recruitment' },
    { type: 'paper', kinds: ['paper', 'mock'], label: 'Quiz & GK' },
    { type: 'admit', kinds: ['admit'], label: 'Admit Card' },
    { type: 'oldpaper', kinds: ['old'], label: 'Old Papers (PDF)' },
    { type: 'update', kinds: ['update'], label: 'Updates' }
  ];
  var OLD_V = 'Supabase में publish-post function का नया code Deploy करो, तभी Edit, Admit Card और Old Papers चलेंगे।';
  var newFnOk = false, fnV = 0;
  var UPD_V = 'Updates section के लिए Supabase में publish-post और telegram-post का नया code Deploy करो।';
  async function hasNewFn() {
    if (DEMO || newFnOk) return true;
    try { fnV = (await callPublish({ action: 'ping' })).v; newFnOk = fnV >= 3; } catch (_) { newFnOk = false; }
    return newFnOk;
  }
  var mgFilter = 'all';

  function dateGroupLabel(iso) {
    if (!iso) return 'अन्य / ड्राफ़्ट / Scheduled';
    var td = today();
    var yd = new Date(Date.now() - 86400000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    if (iso === td) return 'Today';
    if (iso === yd) return 'Yesterday';
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    return m ? (+m[3]) + ' ' + MON[+m[2] - 1] + ' ' + m[1] : iso;
  }

  function mgRow(p, title, sub, slug, isHidden, type, modTxt) {
    var a = ' data-type="' + type + '" data-slug="' + esc(slug) + '"';
    var state = isHidden ? 'hidden' : isSent(p) ? 'done' : 'todo';
    return '<div class="admin-row mg-row" data-state="' + state + '" data-kind="' + type + '">' +
      '<div class="t"><strong>' + esc(title) + '</strong><small>' + esc(sub) + (p ? ' · <a href="' + esc(p.url) + '" target="_blank" rel="noopener">खोलें</a>' : '') + '</small>' +
      (modTxt ? '<span class="mg-meta">' + esc(modTxt) + '</span>' : '') + '</div>' +
      (p ? '<div class="share-btns">' + shareBtns(p) + '</div>' : '') +
      '<details class="more"><summary aria-label="और विकल्प">⋮</summary><div>' +
      '<button data-mg="edit"' + a + '>✏️ Edit</button><button data-mg="banner"' + a + '>🖼 Banner</button>' +
      '<button data-mg="' + (isHidden ? 'show' : 'hide') + '"' + a + '>' + (isHidden ? '👁 Show' : '🙈 Hide') + '</button>' +
      '<button class="del" data-mg="delete"' + a + '>🗑 Delete</button></div></details></div>';
  }

  async function loadManage() {
    var box = $('mglist');
    box.innerHTML = '<p class="muted">लोड हो रहा है…</p>';
    try {
      var live = (await livePosts()).filter(function (p) { return !DEMO || (demoRemoved.indexOf(p.slug) === -1 && demoHidden.indexOf(p.slug) === -1); });
      try { await loadSent(); } catch (e) { say(e.message, 'err'); }
      var views = {};
      try { (await getStats()).top.forEach(function (t) { views[t.path] = t.visitors; }); } catch (_) {}
      var fresh = await hasNewFn();
      var html = fresh ? '' : '<div class="msg err">' + esc(OLD_V) + '</div>';
      mgInfo = {};
      var rowsList = [];
      for (var i = 0; i < GROUPS.length; i++) {
        var g = GROUPS[i];
        if (!fresh && g.type !== 'post' && g.type !== 'paper') continue;
        if (!DEMO && g.type === 'update' && fnV < 4) { html += '<div class="msg err">' + esc(UPD_V) + '</div>'; continue; }
        var byslug = {};
        live.forEach(function (p) { if (g.kinds.indexOf(p.kind || 'job') !== -1 && !byslug[p.slug]) byslug[p.slug] = p; });
        var all = DEMO ? Object.keys(byslug) : (await callPublish({ action: 'list', type: g.type })).slugs;
        all.forEach(function (x) {
          var p = byslug[x];
          if (p) mgInfo[g.type + ':' + x] = p;
          var sub = g.label + (p ? (views[p.url] != null ? ' · 👁 ' + fmt(views[p.url]) : '') : ' · छुपी हुई / ड्राफ़्ट / Scheduled');
          var modTxt = p ? ('Created: ' + (p.date || '-') + (p.updated && p.updated !== p.date ? ' • Modified: ' + p.updated : '')) : '';
          rowsList.push({ p: p, title: p ? p.title : x, sub: sub, slug: x, isHidden: !p, type: g.type, date: p ? (p.date || '') : '', modTxt: modTxt });
        });
      }
      rowsList.sort(function (a, b) { return (b.date || '').localeCompare(a.date || ''); });
      var lastGrp = '';
      rowsList.forEach(function (it) {
        var grp = dateGroupLabel(it.date);
        if (grp !== lastGrp) {
          html += '<div class="mg-grp">' + esc(grp) + '</div>';
          lastGrp = grp;
        }
        html += mgRow(it.p, it.title, it.sub, it.slug, it.isHidden, it.type, it.modTxt);
      });
      box.innerHTML = html + '<p id="mg-empty" class="muted" hidden>कोई पोस्ट नहीं मिली।</p>';
      filterMg();
    } catch (e) { box.innerHTML = ''; say(e.message || 'सूची नहीं मिली।', 'err'); }
  }

  var demoRemoved = [], mgInfo = {};
  function filterMg() {
    var q = ($('mg-q').value || '').trim().toLowerCase(), type = $('mg-type').value, shown = 0;
    Array.prototype.forEach.call(document.querySelectorAll('#mglist .mg-row'), function (r) {
      var ok = (!q || r.querySelector('.t').textContent.toLowerCase().indexOf(q) !== -1) &&
        (!type || r.getAttribute('data-kind') === type) && (mgFilter === 'all' || (mgFilter === 'expired' ? r.getAttribute('data-exp') === '1' : r.getAttribute('data-state') === mgFilter));
      r.hidden = !ok; if (ok) shown++;
    });
    // Hide empty date group headers
    Array.prototype.forEach.call(document.querySelectorAll('#mglist .mg-grp'), function (g) {
      var next = g.nextElementSibling, hasVis = false;
      while (next && !next.classList.contains('mg-grp')) {
        if (next.classList.contains('mg-row') && !next.hidden) { hasVis = true; break; }
        next = next.nextElementSibling;
      }
      g.hidden = !hasVis;
    });
    Array.prototype.forEach.call(document.querySelectorAll('#mglist .mg-grp'), function (g) {
      var next = g.nextElementSibling, hasVis = false;
      while (next && !next.classList.contains('mg-grp')) { if (next.classList.contains('mg-row') && !next.hidden) { hasVis = true; break; } next = next.nextElementSibling; }
      g.hidden = !hasVis;
    });
    var empty = $('mg-empty'); if (empty) empty.hidden = !!shown;
    Array.prototype.forEach.call(document.querySelectorAll('#mg-filter .chip-b'), function (b) {
      b.classList.toggle('on', b.getAttribute('data-f') === mgFilter);
    });
  }
  $('mg-q').addEventListener('input', filterMg);
  $('mg-type').addEventListener('change', filterMg);
  $('mg-filter').addEventListener('click', function (e) {
    var b = e.target.closest('.chip-b'); if (!b) return;
    mgFilter = b.getAttribute('data-f'); filterMg();
  });
  $('mg-refresh').addEventListener('click', function () { say(''); loadManage(); });
  document.addEventListener('click', function (e) {
    Array.prototype.forEach.call(document.querySelectorAll('details.more[open]'), function (d) { if (!d.contains(e.target) || e.target.closest('button')) d.open = false; });
  });
  $('mglist').addEventListener('click', async function (e) {
    var b = e.target.closest('button[data-mg]');
    if (!b) return;
    var act = b.getAttribute('data-mg'), slug = b.getAttribute('data-slug');
    if (act === 'banner') {
      var ty = b.getAttribute('data-type') || 'post';
      return bnOpen(slug, ty, mgInfo[ty + ':' + slug] || { title: slug });
    }
    if (act === 'edit') return startEdit(slug, b.getAttribute('data-type')).catch(function (err) { say(err.message, 'err'); });
    if (act === 'delete' && !DEMO && !confirm('यह पोस्ट हमेशा के लिए हटानी है?\n\n' + slug)) return;
    b.disabled = true;
    try {
      if (DEMO) {
        await sleep(500);
        if (act === 'delete') demoRemoved.push(slug);
        else if (act === 'hide') demoHidden.push(slug);
        else demoHidden = demoHidden.filter(function (x) { return x !== slug; });
        say('हो गया ✅ (डेमो)', 'ok');
      } else {
        var type = b.getAttribute('data-type');
        var r = await callPublish(act === 'delete' ? { action: 'delete', slug: slug, type: type } : act === 'bump' ? { action: 'bump', slug: slug, type: type } : { action: 'hide', slug: slug, type: type, hide: act === 'hide' });
        say(r.message, 'ok');
      }
    } catch (err) { say(err.message, 'err'); }
    window.scrollTo(0, 0);
    loadManage();
  });

  // ---------- Edit ----------
  var editing = null;
  var KNOWN = ['title', 'section', 'date', 'updated', 'org', 'vacancies', 'benefit', 'lastdate', 'publish_at', 'source', 'summary', 'draft', 'important', 'category'];
  function demoMd(type) {
    return type === 'post' ? '---\ntitle: डेमो पोस्ट\nsection: jobs\ndate: 2026-12-01\nsource: https://example.com/a\nsummary: डेमो\n---\n\nडेमो टेक्स्ट' : SAMPLES[type === 'oldpaper' ? 'oldpaper' : type];
  }
  async function startEdit(slug, type) {
    if (!(await hasNewFn())) return say(OLD_V, 'err');
    if (!DEMO && type === 'update' && fnV < 4) return say(UPD_V, 'err');
    say('पोस्ट खोल रहा हूँ…', 'info');
    var md = DEMO ? demoMd(type) : (await callPublish({ action: 'get', slug: slug, type: type })).content;
    var r = parseMd(md);
    if (!r) return say('फ़ाइल पढ़ नहीं पाया।', 'err');
    say('');
    if (type === 'post') {
      var m = r.meta;
      editing = null; $('newpost').reset();
      $('f-title').value = m.title || ''; $('f-date').value = m.date || today(); $('f-lastdate').value = m.lastdate || ''; $('f-sched').value = m.publish_at || '';
      $('f-sched').value = m.publish_at || '';
      $('f-source').value = m.source || ''; $('f-summary').value = m.summary || ''; $('f-org').value = m.org || '';
      $('f-vac').value = m.vacancies || ''; $('f-ben').value = m.benefit || '';
      $('f-cat').value = themeKey(m.category, 'latest-job');
      $('f-draft').checked = /^(true|yes|1)$/i.test(m.draft || ''); $('f-imp').checked = /^(true|yes|1)$/i.test(m.important || '');
      $('f-body').value = r.body; $('f-slug').value = slug; $('f-slug').readOnly = true; $('f-over').checked = true;
      editing = { extra: Object.keys(m).filter(function (k) { return KNOWN.indexOf(k) === -1; }).map(function (k) { return k + ': ' + m[k]; }) };
      $('f-edit').textContent = '✏️ Edit हो रही है: ' + slug + ' — बदलकर Save दबाओ। (Clear दबाने से edit बंद होगा)';
      $('f-edit').hidden = false;
      keepBanner('f-bn', m);
      tab('new'); goStep(0); refresh();
    } else {
      qpReset();
      $('qp-type').value = type; qpType();
      $('qp-md').value = md.replace(/\r\n/g, '\n');
      $('qp-slug').value = slug; $('qp-slug').readOnly = true; $('qp-over').checked = true;
      $('qp-edit').textContent = '✏️ Edit हो रही है: ' + slug + ' — टेक्स्ट बदलकर Save दबाओ।' + (type === 'oldpaper' ? ' नई PDF तभी चुनो जब PDF बदलनी हो।' : '');
      $('qp-edit').hidden = false;
      keepBanner('qp-bn', (parseMd(md) || {}).meta || {});
      tab('qp'); qpShow();
    }
  }

  // ---------- Banner (1200x630) ----------
  var BW = 1200, BH = 630;
  function toJpeg(cv) {
    var q = 0.88, url = cv.toDataURL('image/jpeg', q);
    while (url.length > 600000 && q > 0.4) { q -= 0.1; url = cv.toDataURL('image/jpeg', q); }
    return url;
  }
  function markAuto(url) {
    var i = url.indexOf(',') + 1, bin = atob(url.slice(i));
    return url.slice(0, i) + btoa(bin.slice(0, 2) + '\xFF\xFE\x00\x09rp-auto' + bin.slice(2));
  }
  function newCanvas() { var cv = document.createElement('canvas'); cv.width = BW; cv.height = BH; return cv; }
  function bannerFromFile(file) {
    return new Promise(function (ok, no) {
      var u = URL.createObjectURL(file), im = new Image();
      im.onload = function () {
        var cv = newCanvas(), x = cv.getContext('2d'), k = Math.min(BW / im.width, BH / im.height);
        x.fillStyle = '#ffffff'; x.fillRect(0, 0, BW, BH);
        x.drawImage(im, (BW - im.width * k) / 2, (BH - im.height * k) / 2, im.width * k, im.height * k);
        URL.revokeObjectURL(u); ok(toJpeg(cv));
      };
      im.onerror = function () { URL.revokeObjectURL(u); no(new Error('यह फ़ोटो खुल नहीं पाई। JPG या PNG चुनो।')); };
      im.src = u;
    });
  }
  function wrap(x, text, width, max) {
    var words = String(text).split(/\s+/), lines = [], line = '';
    words.forEach(function (w) {
      var t = line ? line + ' ' + w : w;
      if (x.measureText(t).width > width && line) { lines.push(line); line = w; } else line = t;
    });
    if (line) lines.push(line);
    if (lines.length > max) { lines = lines.slice(0, max); lines[max - 1] += '…'; }
    return lines;
  }
  var THEMES = {
    'latest-job': ['Latest Job', '#1D4E9E', '#0B2A5B', '#60A5FA'],
    'admit-card': ['Admit Card', '#B84A0B', '#7C2D12', '#FDBA74'],
    result: ['Result', '#0F766E', '#134E4A', '#5EEAD4'],
    yojana: ['Yojana', '#256B35', '#14421F', '#A3D977'],
    'mock-test': ['Mock Test', '#5B3CC4', '#312E81', '#C4B5FD'],
    default: ['Old Paper', '#475A85', '#2E3B5C', '#AFC0E8'],
    update: ['Update', '#0E6A8A', '#123B63', '#F59E0B']
  };
  var ICONS = { 'latest-job': '💼', 'admit-card': '🎫', result: '🏆', yojana: '🌱', 'mock-test': '📝', default: '📚', update: '📰' };
  var STICKERS = { 'latest-job': '🔥 BIG VACANCY', 'admit-card': '⚡ OUT NOW', result: '🏆 RESULT OUT', yojana: '✅ 100% OFFICIAL', 'mock-test': '🎯 FREE TEST', default: '📚 PDF PAPER', update: '📌 NEW UPDATE' };
  function themeKey(category, fallback) {
    var k = String(category || '').trim().toLowerCase().replace(/\s+/g, '-');
    return THEMES[k] ? k : fallback;
  }
  function loadLogo() {
    return new Promise(function (ok) {
      var im = new Image();
      im.onload = function () { ok(im); };
      im.onerror = function () { ok(null); };
      im.src = '/assets/logo-light.png';
    });
  }
  async function autoBanner(d) {
    var F = '"Plus Jakarta Sans","Mukta",sans-serif';
    try { await Promise.all([document.fonts.load('700 60px "Plus Jakarta Sans"'), document.fonts.load('700 60px Mukta', 'भर्ती'), document.fonts.load('500 36px Mukta', 'भर्ती')]); } catch (_) {}
    var t = (THEMES[d.theme] || THEMES['latest-job']).slice();
    if (d.theme === 'update' && d.category) t[0] = d.category;
    var cv = newCanvas(), x = cv.getContext('2d');
    var g = x.createLinearGradient(0, 0, BW, BH); g.addColorStop(0, t[1]); g.addColorStop(1, t[2]);
    x.fillStyle = g; x.fillRect(0, 0, BW, BH);
    x.strokeStyle = 'rgba(255,255,255,.05)'; x.lineWidth = 4;
    for (var i = -BH; i < BW; i += 30) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + BH, BH); x.stroke(); }
    x.fillStyle = t[3]; x.fillRect(0, BH - 16, BW, 16);
    x.textBaseline = 'middle';
    var key = THEMES[d.theme] ? d.theme : 'latest-job';
    x.save(); x.globalAlpha = 0.22; x.translate(BW - 150, 400); x.rotate(-0.2); x.textAlign = 'center';
    x.font = '190px sans-serif'; x.fillStyle = '#ffffff'; x.fillText(ICONS[key], 0, 0); x.restore();
    x.font = '700 32px ' + F;
    x.strokeStyle = t[3]; x.lineWidth = 3; x.strokeRect(60, 48, x.measureText(t[0]).width + 44, 62);
    x.fillStyle = '#ffffff'; x.fillText(t[0], 82, 80);
    var stText = STICKERS[key] || STICKERS['latest-job'];
    x.save();
    x.font = '800 24px ' + F;
    var sw = x.measureText(stText).width + 38;
    var sx = 60 + x.measureText(t[0]).width + 72;
    x.fillStyle = '#FACC15';
    x.fillRect(sx, 56, sw, 46);
    x.strokeStyle = '#ffffff'; x.lineWidth = 3; x.strokeRect(sx, 56, sw, 46);
    x.fillStyle = '#111827'; x.fillText(stText, sx + 19, 80);
    x.restore();
    var logo = await loadLogo();
    if (logo) {
      var k = Math.min(300 / logo.width, 118 / logo.height), lw = logo.width * k, lhh = logo.height * k;
      x.drawImage(logo, BW - 40 - lw, 22, lw, lhh);
    } else {
      x.textAlign = 'right';
      x.fillText('RojgarPitara', BW - 60, 80);
      x.textAlign = 'left';
    }
    var size = 68, lines;
    do { x.font = '700 ' + size + 'px ' + F; lines = wrap(x, d.title, BW - 120, 9); size -= 4; } while (lines.length > 3 && size > 40);
    lines = wrap(x, d.title, BW - 120, 3);
    var lh = Math.round((size + 4) * 1.35), y = 185;
    x.fillStyle = '#ffffff';
    lines.forEach(function (l) { x.fillText(l, 60, y); y += lh; });
    var dept = d.org || d.exam;
    if (dept) { x.font = '500 36px ' + F; x.fillStyle = '#E5E7EB'; x.fillText(wrap(x, dept, BW - 120, 1)[0], 60, y); }
    var facts = [];
    var nice = function (v) { return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v.split('-').reverse().join('-') : v; };
    if (d.vacancies) facts.push(d.vacancies + ' पद');
    if (d.lastdate) facts.push('अंतिम तिथि: ' + nice(d.lastdate));
    if (d.examdate) facts.push('परीक्षा तिथि: ' + nice(d.examdate));
    if (d.questions) facts.push((d.questions.length || d.questions) + ' सवाल');
    if (facts.length) {
      x.fillStyle = 'rgba(0,0,0,.3)'; x.fillRect(60, 496, BW - 120, 76);
      x.fillStyle = t[3]; x.fillRect(60, 496, 10, 76);
      x.font = '700 36px ' + F; x.fillStyle = '#ffffff';
      x.fillText(wrap(x, facts.join('  •  '), BW - 180, 1)[0], 92, 536);
    }
    return markAuto(toJpeg(cv));
  }
  function keepBanner(id, meta) {
    var keep = $(id).querySelector('option[value="keep"]');
    keep.hidden = keep.disabled = !meta.banner;
    $(id).value = meta.banner ? 'keep' : meta.banner_mode === 'none' ? 'none' : 'auto';
    $(id + '-file').hidden = true;
  }
  async function pickBanner(id, data) {
    var mode = $(id).value, file = $(id + '-file').files[0];
    if (mode === 'none' || mode === 'keep') return '';
    if (mode === 'file') { if (!file) throw new Error('Banner के लिए फ़ोटो चुनो।'); return bannerFromFile(file); }
    return autoBanner(data);
  }
  ['f-bn', 'qp-bn'].forEach(function (id) {
    var sync = function () { $(id + '-file').hidden = $(id).value !== 'file'; };
    $(id).addEventListener('change', sync); sync();
    $(id).form.addEventListener('reset', function () {
      setTimeout(function () {
        var keep = $(id).querySelector('option[value="keep"]');
        if ($(id).value !== 'keep') keep.hidden = keep.disabled = true;
        sync();
      }, 0);
    });
  });

  var bnCur = null, bnData = '';
  function bnSet(url) { bnData = url; $('bn-img').hidden = !url; if (url) $('bn-img').src = url; }
  function bnOpen(slug, type, info) {
    bnCur = { slug: slug, type: type, info: info };
    bnSet(''); $('bn-file').value = ''; $('bn-msg').textContent = '';
    $('bn-title').textContent = info.title || slug;
    if (info.banner) { $('bn-img').src = info.banner; $('bn-img').hidden = false; }
    $('bn').hidden = false;
  }
  $('bn-close').addEventListener('click', function () { $('bn').hidden = true; });
  $('bn-file').addEventListener('change', async function () {
    if (!this.files[0]) return;
    try { bnSet(await bannerFromFile(this.files[0])); $('bn-msg').textContent = 'अब Save दबाओ।'; } catch (e) { $('bn-msg').textContent = e.message; }
  });
  $('bn-auto').addEventListener('click', async function () { bnSet(await autoBanner(bnCur.info)); $('bn-msg').textContent = 'पसंद आए तो Save दबाओ।'; });
  async function bnSend(image) {
    $('bn-save').disabled = $('bn-remove').disabled = true;
    $('bn-msg').textContent = 'Save हो रहा है…';
    try {
      var r = DEMO ? { message: 'हो गया ✅ (डेमो)' } : await callPublish({ action: 'banner', slug: bnCur.slug, type: bnCur.type, image: image });
      $('bn').hidden = true; say(r.message, 'ok'); window.scrollTo(0, 0);
    } catch (e) { $('bn-msg').textContent = e.message; }
    $('bn-save').disabled = $('bn-remove').disabled = false;
  }
  $('bn-save').addEventListener('click', function () { if (!bnData) { $('bn-msg').textContent = 'पहले फ़ोटो चुनो या अपने-आप बनाओ।'; return; } bnSend(bnData); });
  $('bn-remove').addEventListener('click', function () { if (confirm('इस पोस्ट का banner हटाना है?')) bnSend(''); });

  var BN_TYPE = { job: 'post', paper: 'paper', mock: 'paper', admit: 'admit', old: 'oldpaper', update: 'update' };
  async function isAutoImg(src) {
    var r = await fetch(src, { cache: 'no-store' });
    if (!r.ok) return false;
    var head = new Uint8Array(await r.arrayBuffer()).subarray(0, 40);
    return String.fromCharCode.apply(null, head).indexOf('rp-auto') !== -1;
  }
  $('bn-all').addEventListener('click', async function () {
    var btn = this;
    btn.disabled = true;
    try {
      var list = (await livePosts()).filter(function (p) { return p.banner; });
      if (!list.length) return say('किसी पोस्ट पर पुराना banner नहीं है।', 'info');
      var auto = [], photo = [];
      for (var i = 0; i < list.length; i++) (await isAutoImg(list[i].banner) ? auto : photo).push(list[i]);
      var todo = auto;
      if (photo.length && confirm(photo.length + ' banner अपनी फ़ोटो वाले (या बहुत पुराने) लगते हैं:\n\n' + photo.map(function (p) { return '• ' + p.title; }).join('\n') + '\n\nइन्हें भी नया बनाना है? (Cancel = इन्हें मत छेड़ो)')) todo = auto.concat(photo);
      if (!todo.length) return say('बदलने के लिए कोई banner नहीं।', 'info');
      if (!confirm(todo.length + ' banner नए बनेंगे और पुराने हट जाएँगे। शुरू करें?')) return;
      var failed = [];
      for (var k = 0; k < todo.length; k++) {
        var p = todo[k];
        say('Banner बन रहा है ' + (k + 1) + ' / ' + todo.length + ' … पेज बंद मत करना।', 'info');
        try { await callPublish({ action: 'banner', slug: p.slug, type: BN_TYPE[p.kind || 'job'], image: await autoBanner(p) }); }
        catch (e) { failed.push(p.title + ': ' + e.message); }
      }
      say(failed.length ? (todo.length - failed.length) + ' बने, ' + failed.length + ' नहीं बने। पहली दिक्कत: ' + failed[0] : todo.length + ' banner नए बन गए ✅ 2-3 मिनट में साइट पर दिखेंगे।', failed.length ? 'err' : 'ok');
    } catch (e) { say(e.message || 'Banner नहीं बन पाए।', 'err'); }
    finally { btn.disabled = false; window.scrollTo(0, 0); }
  });

  // ---------- Tabs ----------
  function tab(which) {
    var adding = which === 'new' || which === 'qp';
    $('pick').hidden = !adding;
    var kind = which === 'qp' ? $('qp-type').value : 'job';
    Array.prototype.forEach.call($('pick').querySelectorAll('button'), function (b) { b.className = b.getAttribute('data-k') === kind ? 'on' : ''; });
    ['home', 'new', 'qp', 'mg', 'ln'].forEach(function (k) {
      $('panel-' + k).hidden = k !== which;
      if (k !== 'qp') $('tab-' + k).className = 'atab' + (k === which || (k === 'new' && adding) ? ' on' : '');
    });
    window.scrollTo(0, 0);
    if (which === 'home') loadHome();
    if (which === 'mg') loadManage();
    if (which === 'ln') loadLinks();
  }
  ['home', 'new', 'mg'].forEach(function (k) { $('tab-' + k).addEventListener('click', function () { say(''); tab(k); }); });
  $('st-box').addEventListener('toggle', function () { if (this.open) loadStats(); });

  var stepNow = 0, stepEls = document.querySelectorAll('#newpost .fs');
  function goStep(n) {
    stepNow = Math.max(0, Math.min(stepEls.length - 1, n));
    Array.prototype.forEach.call(stepEls, function (s, i) { s.hidden = i !== stepNow; });
    Array.prototype.forEach.call($('steps').children, function (b, i) { b.classList.toggle('on', i === stepNow); });
    $('st-back').hidden = stepNow === 0;
    $('st-next').hidden = stepNow === stepEls.length - 1;
    $('save').hidden = stepNow !== stepEls.length - 1;
  }
  $('steps').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) goStep(+b.getAttribute('data-s')); });
  $('st-back').addEventListener('click', function () { goStep(stepNow - 1); window.scrollTo(0, 0); });
  $('st-next').addEventListener('click', function () { goStep(stepNow + 1); window.scrollTo(0, 0); });
  goStep(0);
  $('pick').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    var k = b.getAttribute('data-k');
    if (k === 'job') return tab('new');
    if (k !== $('qp-type').value) {
      if ($('qp-md').value.trim() && !confirm('लिखा हुआ .md टेक्स्ट हट जाएगा। आगे बढ़ें?')) return;
      qpReset(); $('qp-type').value = k; qpType();
    }
    tab('qp');
  });
  $('tab-ln').addEventListener('click', function () { tab('ln'); });

  // ---------- Site settings ----------
  var linksLoaded = false;
  var SET = { contactEmail: 'ln-email', telegramUrl: 'ln-tg', whatsappUrl: 'ln-wa', oneSignalAppId: 'ln-os', footerSite: 'ln-site', footerNote: 'ln-note', adClient: 'ln-ad', adTop: 'ln-ad-top', adMid: 'ln-ad-mid', adBottom: 'ln-ad-bot' };
  var OLD_FN = 'Supabase में publish-post function का नया code Deploy करो, तभी footer, ads और pages save होंगे।';
  function demoSettings() {
    var a = C.adsense || {}, sl = a.slots || {};
    return { contactEmail: C.contactEmail, telegramUrl: C.telegramUrl, whatsappUrl: C.whatsappUrl, floatingButtons: C.floatingButtons !== false, oneSignalAppId: C.oneSignalAppId || '', floatingButtons: C.floatingButtons !== false, footerSite: C.footerSite, footerNote: C.footerNote, adClient: a.client, adTop: sl.top, adMid: sl.mid, adBottom: sl.bottom };
  }
  async function loadLinks() {
    linksLoaded = false;
    $('ln-save').disabled = $('pg-save').disabled = true;
    try {
      var r = DEMO ? demoSettings() : await callPublish({ action: 'get-settings' });
      if (!DEMO && r.contactEmail === undefined) return say(OLD_FN, 'err');
      Object.keys(SET).forEach(function (k) { $(SET[k]).value = r[k] || ''; });
      $('ln-float').checked = r.floatingButtons !== false;
      $('ln-float').checked = r.floatingButtons !== false;
      linksLoaded = true; $('ln-save').disabled = false;
      await loadPage();
    } catch (e) { say('Settings लोड नहीं हुईं: ' + e.message + ' (publish-post function दोबारा Deploy किया?)', 'err'); }
  }
  $('lnform').addEventListener('submit', async function (e) {
    e.preventDefault();
    if (!linksLoaded) return;
    $('ln-save').disabled = true;
    try {
      var body = { action: 'save-settings', floatingButtons: $('ln-float').checked };
      Object.keys(SET).forEach(function (k) { body[k] = $(SET[k]).value.trim(); });
      var r = DEMO ? { message: 'Save हो गया ✅ (डेमो)' } : await callPublish(body);
      say(r.message, 'ok');
    } catch (err) { say(err.message, 'err'); }
    window.scrollTo(0, 0);
    $('ln-save').disabled = false;
  });

  var pgHead = null;
  async function loadPage() {
    var page = $('pg-name').value;
    pgHead = null; $('pg-save').disabled = true; $('pg-title').value = $('pg-body').value = '';
    var md = DEMO ? '---\ntitle: Demo page\nlang: en\n---\n\nDemo text.' : (await callPublish({ action: 'get-page', slug: page })).content;
    if (page !== $('pg-name').value) return;
    var m = String(md || '').replace(/\r\n/g, '\n').match(/^\uFEFF?---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
    if (!m) throw new Error('Page की फ़ाइल पढ़ नहीं पाया।');
    pgHead = m[1].split('\n');
    var t = pgHead.filter(function (l) { return /^title:/.test(l); })[0] || '';
    $('pg-title').value = t.slice(6).trim();
    $('pg-body').value = m[2].replace(/^\n+/, '');
    $('pg-save').disabled = false;
  }
  $('pg-name').addEventListener('change', function () { loadPage().catch(function (e) { say(e.message, 'err'); }); });
  $('pgform').addEventListener('submit', async function (e) {
    e.preventDefault();
    var title = oneLine($('pg-title').value);
    if (!pgHead || !title || !$('pg-body').value.trim()) return say('शीर्षक और टेक्स्ट दोनों चाहिए।', 'err');
    var head = pgHead.map(function (l) { return /^title:/.test(l) ? 'title: ' + title : l; });
    var md = '---\n' + head.join('\n') + '\n---\n\n' + $('pg-body').value.trim() + '\n';
    $('pg-save').disabled = true;
    try {
      var r = DEMO ? { message: 'Page save हो गया ✅ (डेमो)' } : await callPublish({ action: 'save-page', slug: $('pg-name').value, content: md });
      say(r.message, 'ok');
    } catch (err) { say(err.message, 'err'); }
    window.scrollTo(0, 0);
    $('pg-save').disabled = false;
  });

  // ---------- Upload: Quiz / Admit Card / Old Paper / Updates ----------
  var SAMPLES = {
    paper: '---\ntitle: GK Quiz - Set 1\ntype: paper\nexam: Vyapam\nyear: 2027\ndate: {D}\nsummary: GK के सवाल, उत्तर और व्याख्या के साथ।\nduration: 10\nnegative: 0\n---\n\nQ1. छत्तीसगढ़ राज्य कब बना?\nA) 1 नवंबर 2000\nB) 9 नवंबर 2000\nC) 15 नवंबर 2000\nD) 26 जनवरी 2001\nAnswer: A\nExplanation: 1 नवंबर 2000 को मध्य प्रदेश से अलग हुआ।\n',
    admit: '---\ntitle: [परीक्षा का नाम] Admit Card 2027\ndate: {D}\norg: [विभाग]\nexamdate: \nlink: \nsummary: [1-2 लाइन की जानकारी]\n---\n\n## Admit Card कैसे डाउनलोड करें\n\n1. ऊपर दिए बटन से आधिकारिक वेबसाइट खोलें।\n2. Registration number और जन्म तारीख भरें।\n3. डाउनलोड करके प्रिंट निकालें।\n',
    update: '---\ntitle: [शीर्षक]\ncategory: Notes\ndate: {D}\nsummary: [1-2 लाइन की जानकारी]\nlink: \n---\n\n## पूरी जानकारी\n\nयहाँ लिखो।\n',
    oldpaper: '---\ntitle: [परीक्षा का नाम] Question Paper 2025\nexam: [परीक्षा का नाम]\nyear: 2025\ndate: {D}\nsummary: [किस परीक्षा का असली प्रश्न पत्र है]\npdf: \n---\n'
  };
  var TPL = { paper: 'question-paper', admit: 'admit-card', oldpaper: 'old-paper', update: 'update' };
  function qpType() {
    var t = $('qp-type').value;
    $('qp-pdf-row').hidden = $('qp-first').hidden = t !== 'oldpaper' && t !== 'update';
    $('qp-dl').href = '/admin/' + TPL[t] + '-template.md';
    qpShow();
  }
  function qpCheck() {
    var raw = $('qp-md').value, kind = $('qp-type').value;
    if (!raw.trim()) return { errs: ['फ़ाइल चुनो, टेक्स्ट paste करो या "नमूना भरो" दबाओ।'] };
    var r = parseMd(raw);
    if (!r) return { errs: ['ऊपर --- वाला front matter नहीं मिला। नमूना देखो।'] };
    var m = r.meta, errs = [], q = { questions: [], errors: [] }, type = m.type || 'paper';
    if (!m.title) errs.push('title नहीं है।');
    if (/\[[^\]]*\]/.test(m.title || '')) errs.push('title में [ ] वाला नमूना टेक्स्ट बचा है।');
    if (!isoDate(m.date || '')) errs.push('date: YYYY-MM-DD लिखो।');
    if (!m.summary) errs.push('summary नहीं है।');
    ['link', 'source'].forEach(function (k) { if (m[k] && !/^https:\/\/\S+$/.test(m[k])) errs.push(k + ' का लिंक https:// से शुरू हो।'); });
    var file = $('qp-pdf').files[0];
    if (kind === 'paper') {
      q = window.RPQuiz.parse(r.body);
      if (type !== 'paper' && type !== 'mock') errs.push('type: paper या mock लिखो।');
      if (m.pdf && !/^https:\/\/\S+$/.test(m.pdf)) errs.push('pdf का लिंक https:// से शुरू हो।');
      if (type === 'mock' && !q.questions.length) errs.push('कोई सवाल नहीं मिला। हर सवाल "Q1." से शुरू करो।');
      if (type === 'paper' && !q.questions.length && !m.pdf) errs.push('कोई सवाल नहीं मिला। हर सवाल "Q1." से शुरू करो।');
    }
    if (kind === 'update') {
      if (file && file.size > 8 * 1024 * 1024) errs.push('PDF 8 MB से बड़ी है। Google Drive लिंक pdf: में लिखो।');
      if (m.pdf && !/^(\/pdfs\/[a-z0-9-]+\.pdf|https:\/\/\S+)$/.test(m.pdf)) errs.push('pdf का लिंक https:// से शुरू हो।');
    }
    if (kind === 'oldpaper') {
      if (file && file.size > 8 * 1024 * 1024) errs.push('PDF 8 MB से बड़ी है। Google Drive लिंक pdf: में लिखो।');
      if (!file && !/^(\/pdfs\/[a-z0-9-]+\.pdf|https:\/\/\S+)$/.test(m.pdf || '')) errs.push('PDF फ़ाइल चुनो (या pdf: में लिंक लिखो)।');
    }
    if (/template/i.test($('qp-slug').value)) errs.push('फ़ाइल का नाम बदलो: "template" वाली फ़ाइल साइट पर नहीं दिखती।');
    return { errs: errs.concat(q.errors.slice(0, 8)), kind: kind, type: type, n: q.questions.length, draft: /^(true|yes|1)$/i.test(m.draft || ''), meta: m, title: m.title };
  }
  function qpShow() {
    if (!$('qp-md').value.trim()) { $('qp-chk').innerHTML = ''; return; }
    var r = qpCheck();
    $('qp-chk').innerHTML = r.errs.length
      ? r.errs.map(function (x) { return '<span class="no">⚠️ ' + esc(x) + '</span>'; }).join('')
      : '<span class="ok">✅ ' + (r.kind === 'paper' ? 'Quiz · ' + r.n + ' सवाल' : r.kind === 'admit' ? 'Admit Card' : r.kind === 'update' ? 'Update' : 'पुराना प्रश्न पत्र') + ' · सब ठीक</span>';
  }
  function qpReset() {
    var t = $('qp-type').value;
    $('qpform').reset(); $('qp-type').value = t; $('qp-slug').readOnly = false;
    $('qp-edit').hidden = true; $('qp-chk').innerHTML = ''; qpType();
  }
  function readAsDataUrl(file) {
    return new Promise(function (ok, no) {
      var rd = new FileReader();
      rd.onload = function () { ok(String(rd.result).replace(/^data:[^;,]*;base64,/, 'data:application/pdf;base64,')); };
      rd.onerror = function () { no(new Error('PDF पढ़ नहीं पाया।')); };
      rd.readAsDataURL(file);
    });
  }
  $('qp-type').addEventListener('change', qpType);
  $('qp-md').addEventListener('input', qpShow);
  $('qp-slug').addEventListener('input', qpShow);
  $('qp-pdf').addEventListener('change', function () {
    var f = this.files[0];
    if (f && !$('qp-slug').value) $('qp-slug').value = f.name.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 70);
    qpShow();
  });
  $('qp-sample').addEventListener('click', function () {
    if ($('qp-md').value.trim() && !confirm('लिखा हुआ टेक्स्ट हटाकर नमूना भरें?')) return;
    $('qp-md').value = SAMPLES[$('qp-type').value].replace('{D}', today()); qpShow();
  });
  $('qp-clear').addEventListener('click', function () { qpReset(); say(''); });
  $('qp-file').addEventListener('change', function () {
    var f = this.files[0];
    if (!f) return;
    var rd = new FileReader();
    rd.onload = function () {
      $('qp-md').value = String(rd.result);
      if (!$('qp-slug').readOnly) $('qp-slug').value = f.name.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
      qpShow();
    };
    rd.readAsText(f, 'utf-8');
  });
  $('qpform').addEventListener('submit', async function (e) {
    e.preventDefault();
    var r = qpCheck();
    qpShow();
    if (r.errs.length) return say('पहले ये ठीक करो: ' + r.errs[0], 'err');
    var slug = $('qp-slug').value.trim().toLowerCase() || slugFrom(r.title);
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) return say('फ़ाइल का नाम अंग्रेज़ी छोटे अक्षर, अंक और - में लिखो।', 'err');
    var over = $('qp-over').checked;
    var btn = $('qp-save');
    btn.disabled = true; btn.textContent = 'Saving…';
    say('Save कर रहा हूँ…', 'info');
    try {
      if (DEMO) { await sleep(500); say('Save हो गई ✅ (डेमो)', 'ok'); }
      else {
        if (r.kind !== 'paper' && !(await hasNewFn())) throw new Error(OLD_V);
        if (r.kind === 'update' && fnV < 4) throw new Error(UPD_V);
        var content = $('qp-md').value;
        if (over && r.kind !== 'paper') content = content.replace(/\r\n/g, '\n').replace(/\nupdated:[^\n]*/, '').replace(/\n---/, '\nupdated: ' + today() + '\n---');
        var file = $('qp-pdf').files[0];
        var d = await callPublish({ action: 'save', type: r.kind, slug: slug, content: content, overwrite: over,
          bannerMode: $('qp-bn').value,
          pdf: (r.kind === 'oldpaper' || r.kind === 'update') && file ? await readAsDataUrl(file) : '',
          image: await pickBanner('qp-bn', { title: r.title, questions: r.n, org: r.meta.org, exam: r.meta.exam, examdate: r.meta.examdate, category: r.meta.category,
            theme: themeKey(r.meta.category, r.kind === 'admit' ? 'admit-card' : r.kind === 'oldpaper' ? 'default' : r.kind === 'update' ? 'update' : 'mock-test') }) });
        say(d.message, 'ok');
      }
      qpReset();
      window.scrollTo(0, 0);
    } catch (err) { say(err.message, 'err'); window.scrollTo(0, 0); }
    btn.disabled = false; btn.textContent = '💾 Save & Publish';
  });

  // ---------- नई पोस्ट form ----------
  function today() { return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }); }
  $('f-date').value = today();

  function words(t) { return (t.trim().match(/\S+/g) || []).length; }
  function updWc() {
    var n = words($('f-body').value);
    $('wc').textContent = n ? '— ' + n + ' शब्द' + (n < 450 ? ' (500-600 अच्छा रहता है)' : ' ✅') : '';
  }

  function slugFrom(t) {
    var r = String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean).slice(0, 8).join('-');
    return /[a-z]{3}/.test(r) ? r.slice(0, 70).replace(/-+$/, '') : '';
  }
  var FIELDS = ['f-title', 'f-date', 'f-lastdate', 'f-sched', 'f-source', 'f-summary', 'f-org', 'f-vac', 'f-ben', 'f-cat', 'f-body', 'f-slug'];
  var DKEY = 'rp_admin_draft';
  function saveDraft() {
    if (editing) return;
    try {
      var o = {}; FIELDS.forEach(function (k) { o[k] = $(k).value; });
      o['f-draft'] = $('f-draft').checked;
      if (!o['f-title'] && !o['f-body']) { localStorage.removeItem(DKEY); return; }
      localStorage.setItem(DKEY, JSON.stringify(o));
    } catch (_) {}
  }
  function clearDraft() { try { localStorage.removeItem(DKEY); } catch (_) {} $('draftnote').hidden = true; }
  function restoreDraft() {
    try {
      var o = JSON.parse(localStorage.getItem(DKEY) || 'null');
      if (!o || (!o['f-title'] && !o['f-body'])) return;
      FIELDS.forEach(function (k) { if (o[k]) $(k).value = o[k]; });
      $('f-draft').checked = !!o['f-draft'];
      var n = $('draftnote');
      n.textContent = '📝 पिछला अधूरा ड्राफ़्ट वापस आ गया (इसी फ़ोन में सेव था)। नया शुरू करना हो तो नीचे "🧹 Clear" दबाओ।';
      n.hidden = false;
    } catch (_) {}
  }
  var MON = ['जन', 'फ़र', 'मार्च', 'अप्र', 'मई', 'जून', 'जुला', 'अग', 'सित', 'अक्टू', 'नव', 'दिस'];
  function refresh() {
    updWc();
    $('row-ben').hidden = $('f-cat').value !== 'yojana' && !$('f-ben').value;
    var t = oneLine($('f-title').value), sm = oneLine($('f-summary').value);
    $('tc').textContent = t ? '— ' + t.length + ' अक्षर' + (t.length > 75 ? ' (थोड़ा छोटा रखो, 60-70 अच्छा)' : '') : '';
    $('sc').textContent = sm ? '— ' + sm.length + ' अक्षर' + (sm.length > 200 ? ' (थोड़ा छोटा रखो)' : '') : '';
    var auto = slugFrom(t), manual = $('f-slug').value.trim();
    $('slug-hint').textContent = manual ? '' : (auto ? 'खाली छोड़ने पर नाम बनेगा: ' + auto : 'शीर्षक में अंग्रेज़ी शब्द नहीं हैं, इसलिए नाम अपने-आप random बनेगा (ठीक है)।');
    var d = $('f-date').value, m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
    $('pv-d').textContent = m ? (+m[3]) + ' ' + MON[+m[2] - 1] : '—';
    $('pv-t').textContent = t || 'शीर्षक यहाँ दिखेगा';
    var n = words($('f-body').value);
    var items = [
      ['शीर्षक', !!t], ['तारीख', isoDate(d)], ['https लिंक', /^https:\/\/\S+$/.test($('f-source').value.trim())],
      ['सार', !!sm], ['पोस्ट का टेक्स्ट', n > 0], ['450+ शब्द (सुझाव)', n >= 450]
    ];
    $('chk').innerHTML = items.map(function (x) { return '<span class="' + (x[1] ? 'ok' : 'no') + '">' + (x[1] ? '✅ ' : '⬜ ') + x[0] + '</span>'; }).join('');
  }
  var _dt;
  function onEdit() { refresh(); clearTimeout(_dt); _dt = setTimeout(saveDraft, 600); }

  function parseMd(raw) {
    var m = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').match(/^\s*---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
    if (!m) return null;
    var meta = {};
    m[1].split('\n').forEach(function (line) {
      var i = line.indexOf(':');
      if (i < 1 || line.trim().charAt(0) === '#') return;
      var v = line.slice(i + 1).trim();
      if ((v.charAt(0) === '"' && v.slice(-1) === '"') || (v.charAt(0) === "'" && v.slice(-1) === "'")) v = v.slice(1, -1);
      meta[line.slice(0, i).trim()] = v;
    });
    return { meta: meta, body: m[2].replace(/^\n+/, '') };
  }

  $('parse').addEventListener('click', function () {
    var r = parseMd($('paste').value);
    if (!r) { say('--- वाला front matter नहीं मिला। पूरी फ़ाइल (ऊपर के --- समेत) paste करो।', 'err'); return; }
    var m = r.meta;
    $('f-title').value = m.title || '';
    if (m.date) $('f-date').value = m.date;
    $('f-lastdate').value = m.lastdate || ''; $('f-sched').value = m.publish_at || '';
    $('f-sched').value = m.publish_at || '';
    $('f-source').value = m.source || '';
    $('f-summary').value = m.summary || '';
    $('f-org').value = m.org || '';
    $('f-vac').value = m.vacancies || '';
    $('f-ben').value = m.benefit || '';
    $('f-cat').value = themeKey(m.category, 'latest-job');
    $('f-draft').checked = /^(true|yes|1)$/i.test(m.draft || '');
    $('f-body').value = r.body;
    onEdit();
    say('खाने भर गए ✅ नीचे जाँचकर Save करो।', 'ok');
  });

  var oneLine = function (s) { return String(s).replace(/\s+/g, ' ').trim(); };
  var isoDate = function (s) { return /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s)); };

  function buildMd() {
    var errs = [];
    var title = oneLine($('f-title').value), date = $('f-date').value, last = $('f-lastdate').value;
    var sched = $('f-sched').value;
    var src = $('f-source').value.trim(), sum = oneLine($('f-summary').value), draft = $('f-draft').checked;
    var body = $('f-body').value.replace(/\r\n/g, '\n').trim();
    if (!title) errs.push('शीर्षक खाली है।');
    if (!isoDate(date)) errs.push('तारीख गलत है।');
    if (last && !isoDate(last)) errs.push('आखिरी तारीख गलत है।');
    if (!/^https:\/\/\S+$/.test(src)) errs.push('आधिकारिक लिंक https:// से शुरू होना चाहिए।');
    if (/^https:\/\/(www\.)?rojgarpitara\./.test(src)) errs.push('आधिकारिक लिंक में अपनी साइट नहीं, विभाग की वेबसाइट / PDF का लिंक डालो।');
    if (!sum) errs.push('सार खाली है।');
    if (!body) errs.push('पोस्ट का टेक्स्ट खाली है।');
    if (!draft && /\[[^\]]*\]/.test(title)) errs.push('शीर्षक में [ ] वाला टेम्पलेट टेक्स्ट बचा है।');
    var slug = $('f-slug').value.trim().toLowerCase();
    if (!slug) slug = slugFrom(title) || ('bharti-' + date + '-' + Math.random().toString(36).slice(2, 6));
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) errs.push('फ़ाइल का नाम सिर्फ़ अंग्रेज़ी छोटे अक्षर, अंक और - में हो (जैसे cg-patwari-2026)।');
    if (errs.length) return { errs: errs };

    var fm = ['title: ' + title, 'section: jobs', 'date: ' + date, 'updated: ' + today()];
    var org = oneLine($('f-org').value);
    if (org) fm.push('org: ' + org);
    var cat = $('f-cat').value || 'latest-job';
    if (cat !== 'latest-job') fm.push('category: ' + THEMES[cat][0]);
    var v = oneLine($('f-vac').value); if (v) fm.push('vacancies: ' + v);
    { var b = oneLine($('f-ben').value); if (b) fm.push('benefit: ' + b); }
    if (last) fm.push('lastdate: ' + last);
    var sched = $('f-sched').value;
    if (sched) fm.push('publish_at: ' + sched);
    if (sched) fm.push('publish_at: ' + sched);
    fm.push('source: ' + src, 'summary: ' + sum);
    if (draft) fm.push('draft: true');
    if ($('f-imp').checked) fm.push('important: yes');
    if (editing) fm = fm.concat(editing.extra);
    return { slug: slug, content: '---\n' + fm.join('\n') + '\n---\n\n' + body + '\n' };
  }

  $('newpost').addEventListener('submit', async function (e) {
    e.preventDefault();
    var r = buildMd();
    if (r.errs) { say('ठीक करो:\n• ' + r.errs.join('\n• '), 'err'); msgBox.firstChild.style.whiteSpace = 'pre-line'; return; }
    var btn = $('save');
    btn.disabled = true; btn.textContent = 'Saving…';
    say('GitHub में save कर रहा हूँ…', 'info');
    try {
      if (DEMO) {
        await sleep(700);
        say('Save हो गई ✅ (डेमो)', 'ok');
      } else {
        var cur = await sb.auth.getSession();
        var token = cur.data.session && cur.data.session.access_token;
        if (!token) throw new Error('लॉगिन की अवधि खत्म हो गई, दोबारा लॉगिन करो।');
        var res = await fetch(C.supabaseUrl + '/functions/v1/publish-post', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token, apikey: C.supabaseAnonKey },
          body: JSON.stringify({
            slug: r.slug, content: r.content, overwrite: $('f-over').checked,
            bannerMode: $('f-bn').value,
            image: await pickBanner('f-bn', {
              title: oneLine($('f-title').value), org: oneLine($('f-org').value),
              vacancies: oneLine($('f-vac').value), lastdate: $('f-lastdate').value, theme: $('f-cat').value
            })
          })
        });
        var data = await res.json().catch(function () { return {}; });
        if (res.ok && data.ok) say((data.message || 'Save हो गई ✅') + ' पोस्ट लाइव होने के बाद "सभी पोस्ट" टैब से अलग से भेज सकते हो।', 'ok');
        else say(data.message || ('गड़बड़ी (' + res.status + ')'), res.status === 409 ? 'info' : 'err');
        if (res.ok && data.ok) {
          endEdit(); $('newpost').reset(); goStep(0); clearDraft(); $('f-date').value = today(); refresh();
          window.scrollTo(0, 0);
        }
      }
      if (msgBox.firstChild) msgBox.firstChild.style.whiteSpace = 'pre-line';
      if (DEMO) { endEdit(); $('newpost').reset(); clearDraft(); $('f-date').value = today(); refresh(); }
    } catch (err) {
      say(err.message || 'नेटवर्क की दिक्कत। दोबारा कोशिश करो।', 'err');
    }
    btn.disabled = false; btn.textContent = '💾 Save & Publish';
    window.scrollTo(0, 0);
  });

  $('newpost').addEventListener('input', onEdit);
  $('newpost').addEventListener('change', function () { onEdit(); });
  function endEdit() { editing = null; $('f-slug').readOnly = false; $('f-edit').hidden = true; }
  $('clearform').addEventListener('click', function () {
    if (!DEMO && ($('f-title').value || $('f-body').value) && !confirm('फ़ॉर्म का सब कुछ साफ़ कर दें?')) return;
    var was = !!editing; endEdit(); $('newpost').reset(); goStep(0); if (!was) clearDraft(); $('f-date').value = today(); refresh(); say('');
  });
  restoreDraft(); refresh(); qpType();

  // Home
  async function loadHome() {
    var ov = $('ov'), todoBox = $('h-todo'), soonBox = $('h-soon');
    todoBox.innerHTML = soonBox.innerHTML = '<p class="muted">लोड हो रहा है…</p>';
    var posts;
    try { posts = await livePosts(); } catch (_) { todoBox.innerHTML = soonBox.innerHTML = '<p class="muted">सूची लोड नहीं हुई।</p>'; return; }
    try {
      var s = await getStats();
      var c = function (l, v) { return '<div class="ov-c"><b>' + fmt(v) + '</b><small>' + l + '</small></div>'; };
      ov.innerHTML = c('आज के विज़िटर', s.today_visitors) + c('कुल विज़िटर', s.total_visitors) + c('लाइव पोस्ट', posts.length);
    } catch (_) { ov.innerHTML = ''; }
    try {
      await loadSent();
      var todo = posts.filter(function (p) { return !isSent(p); });
      $('h-todo-n').textContent = todo.length;
      todoBox.innerHTML = todo.slice(0, 5).map(function (p) {
        return '<div class="admin-row"><div class="t"><strong>' + esc(p.title) + '</strong><small>' + esc(p.sectionName) + '</small></div><div class="share-btns">' + shareBtns(p) + '</div></div>';
      }).join('') || '<p class="muted">सब पोस्ट भेजी जा चुकी हैं ✅</p>';
    } catch (e) { $('h-todo-n').textContent = ''; todoBox.innerHTML = '<p class="muted">' + esc(e.message) + '</p>'; }
    var now = Date.parse(today());
    var soon = posts.filter(function (p) { var d = (Date.parse(p.lastdate) - now) / 86400000; return d >= 0 && d <= 10; })
      .sort(function (a, b) { return a.lastdate < b.lastdate ? -1 : 1; });
    soonBox.innerHTML = soon.map(function (p) {
      var d = Math.round((Date.parse(p.lastdate) - now) / 86400000);
      return '<div class="admin-row"><div class="t"><strong>' + esc(p.title) + '</strong><small>' + (d ? d + ' दिन बाकी' : 'आज आखिरी दिन') + ' · <a href="' + esc(p.url) + '" target="_blank" rel="noopener">खोलें</a></small></div></div>';
    }).join('') || '<p class="muted">अगले 10 दिन में कोई आखिरी तारीख नहीं।</p>';
  }

  $('panel').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-send]');
    if (b) sendPost(b.getAttribute('data-send'), b);
  });

  $('login').addEventListener('submit', async function (e) {
    e.preventDefault();
    say('लॉगिन हो रहा है…', 'info');
    var r = await sb.auth.signInWithPassword({ email: $('email').value.trim(), password: $('pw').value });
    if (r.error) { say('लॉगिन नहीं हुआ: ' + r.error.message, 'err'); return; }
    say('');
    session = r.data.session;
    show(true);
    tab('home');
  });

  $('logout').addEventListener('click', async function () {
    await sb.auth.signOut();
    session = null;
    show(false);
    say('');
  });

  sb.auth.getSession().then(function (r) {
    session = r.data.session;
    show(!!session);
    if (session) tab('home');
  });
})();
