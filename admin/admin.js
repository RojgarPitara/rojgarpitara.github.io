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

  // Demo mode exists only in the preview build (build.js --preview). Nothing is sent anywhere.
  var DEMO = !!C.demo;
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var demoSent = { 'demo-already-sent': 'sent' };
  var demoPosts = [
    { slug: 'demo-new-job', title: 'डेमो पोस्ट: CG भर्ती 2026 (नकली, सिर्फ़ दिखाने के लिए)', sectionName: 'CG जॉब्स', url: '../cg-jobs/sample-cg-job/index.html' },
    { slug: 'demo-new-yojana', title: 'डेमो पोस्ट: CG योजना 2026 (नकली, सिर्फ़ दिखाने के लिए)', sectionName: 'CG योजना', url: '../cg-yojana/sample-cg-yojana/index.html' },
    { slug: 'demo-not-live', title: 'डेमो पोस्ट: अभी deploy हो रही पोस्ट (इसे दबाकर "लाइव नहीं" वाला संदेश देखो)', sectionName: 'Central जॉब्स', url: '../central-jobs/index.html' },
    { slug: 'demo-already-sent', title: 'डेमो पोस्ट: पहले भेजी जा चुकी पोस्ट', sectionName: 'Central योजना', url: '../central-yojana/index.html' }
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
        { path: '/cg-jobs/sample-cg-job/', views: 640, visitors: 410 },
        { path: '/cg-yojana/sample-cg-yojana/', views: 380, visitors: 260 },
        { path: '/tools/photo-resize/', views: 210, visitors: 150 }
      ] };
  })();

  var demoViews = { 'demo-new-job': 410, 'demo-new-yojana': 260 };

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

  async function loadList() {
    var list = $('list');
    list.innerHTML = '<p class="muted">लोड हो रहा है…</p>';
    try {
      var posts = DEMO ? demoPosts : await (await fetch('/posts.json?t=' + Date.now(), { cache: 'no-store' })).json();
      var q = await sb.from('telegram_posts').select('slug,status');
      if (q.error) throw new Error('टेबल पढ़ने में दिक्कत: ' + q.error.message);
      var views = {};
      try { (await getStats()).top.forEach(function (t) { views[t.path] = t.visitors; }); } catch (_) {}
      var sent = {};
      (q.data || []).forEach(function (x) { sent[x.slug] = x.status; });

      if (!posts.length) { list.innerHTML = '<p class="muted">अभी कोई पोस्ट प्रकाशित नहीं है।</p>'; return; }
      list.innerHTML = posts.slice(0, 60).map(function (p) {
        var done = sent[p.slug] === 'sent';
        return '<div class="admin-row" data-state="' + (done ? 'done' : 'todo') + '" data-slug="' + esc(p.slug) + '">' +
          '<div class="t"><strong>' + esc(p.title) + '</strong><small>' + esc(p.sectionName) + (views[p.url] != null ? ' · 👁 ' + fmt(views[p.url]) + ' लोग' : (DEMO && demoViews[p.slug] ? ' · 👁 ' + demoViews[p.slug] + ' लोग' : '')) + ' · <a href="' + esc(p.url) + '" target="_blank" rel="noopener">पोस्ट खोलें</a></small></div>' +
          (done ? '<span class="sent">✅ Sent</span>' : '<button class="btn" data-send="' + esc(p.slug) + '">Send to Telegram</button>') +
          '</div>';
      }).join('');
      applyTgFilter();
    } catch (e) {
      list.innerHTML = '';
      say(e.message || 'सूची लोड नहीं हुई।', 'err');
    }
  }

  var tgFilter = 'all';
  function applyTgFilter() {
    var rows = document.querySelectorAll('#list .admin-row'), shown = 0, todo = 0, done = 0;
    Array.prototype.forEach.call(rows, function (r) {
      var st = r.getAttribute('data-state');
      if (st === 'done') done++; else todo++;
      var on = tgFilter === 'all' || tgFilter === st;
      r.hidden = !on; if (on) shown++;
    });
    Array.prototype.forEach.call(document.querySelectorAll('#tg-filter .chip-b'), function (b) {
      var f = b.getAttribute('data-f');
      b.classList.toggle('on', f === tgFilter);
      b.textContent = f === 'all' ? 'All (' + rows.length + ')' : f === 'todo' ? 'Pending (' + todo + ')' : 'Sent (' + done + ')';
    });
    var old = document.getElementById('tg-empty'); if (old) old.remove();
    if (rows.length && !shown) {
      var d = document.createElement('p'); d.id = 'tg-empty'; d.className = 'muted'; d.textContent = 'इस फ़िल्टर में कोई पोस्ट नहीं।';
      $('list').appendChild(d);
    }
  }
  $('tg-filter').addEventListener('click', function (e) {
    var b = e.target.closest('.chip-b'); if (!b) return;
    tgFilter = b.getAttribute('data-f'); applyTgFilter();
  });
  $('tg-refresh').addEventListener('click', function () { say(''); loadList(); });

  async function sendPost(slug, btn) {
    if (!DEMO && !confirm('यह पोस्ट Telegram चैनल पर भेजें?\n\n' + slug)) return;
    btn.disabled = true;
    btn.textContent = 'Checking…';
    say('वेबसाइट पर पोस्ट लाइव है या नहीं, जाँच रहा हूँ…', 'info');
    try {
      if (DEMO) {
        await sleep(700);
        if (slug === 'demo-not-live') say('यह पोस्ट अभी वेबसाइट पर लाइव नहीं हुई। 1-2 मिनट रुककर दोबारा बटन दबाओ (GitHub को डिप्लॉय करने में समय लगता है)।', 'info');
        else { demoSent[slug] = 'sent'; say('Telegram पर भेज दिया ✅ (डेमो: असल में चैनल पर छोटा संदेश + पोस्ट का लिंक जाता)', 'ok'); }
        loadList();
        return;
      }
      var cur = await sb.auth.getSession();
      var token = cur.data.session && cur.data.session.access_token;
      if (!token) throw new Error('लॉगिन की अवधि खत्म हो गई, दोबारा लॉगिन करो।');
      var res = await fetch(C.supabaseUrl + '/functions/v1/telegram-post', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token, apikey: C.supabaseAnonKey },
        body: JSON.stringify({ slug: slug })
      });
      var data = await res.json().catch(function () { return {}; });
      if (res.ok && data.ok) say(data.message || 'Telegram पर भेज दिया।', 'ok');
      else say(data.message || ('गड़बड़ी (' + res.status + ')'), res.status === 409 ? 'info' : 'err');
    } catch (e) {
      say(e.message || 'नेटवर्क की दिक्कत। दोबारा कोशिश करो।', 'err');
    }
    loadList();
  }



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


  // ---------- पोस्ट सँभालो (छुपाओ / फिर दिखाओ / हटाओ) ----------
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
  async function loadManage() {
    var box = $('mglist');
    box.innerHTML = '<p class="muted">लोड हो रहा है…</p>';
    try {
      var live = DEMO ? demoPosts.filter(function (p) { return demoRemoved.indexOf(p.slug) === -1 && demoHidden.indexOf(p.slug) === -1; })
                      : await (await fetch('/posts.json?t=' + Date.now(), { cache: 'no-store' })).json();
      var all = DEMO ? demoPosts.map(function (p) { return p.slug; }).concat(['demo-hidden-post']).filter(function (x) { return demoRemoved.indexOf(x) === -1; })
                     : (await callPublish({ action: 'list' })).slugs;
      var liveSlugs = {}; live.forEach(function (p) { liveSlugs[p.slug] = 1; });
      var hidden = all.filter(function (x) { return !liveSlugs[x]; });
      var row = function (title, sub, slug, isHidden) {
        return '<div class="admin-row" data-slug="' + esc(slug) + '"><div class="t"><strong>' + esc(title) + '</strong><small>' + esc(sub) + '</small></div>' +
          '<div class="row-btns"><button class="btn btn-sm btn-ghost" data-mg="' + (isHidden ? 'show' : 'hide') + '" data-slug="' + esc(slug) + '">' + (isHidden ? '👁 Show' : '🙈 Hide') + '</button>' +
          '<button class="btn btn-sm btn-danger" data-mg="delete" data-slug="' + esc(slug) + '">🗑 Delete</button></div></div>';
      };
      var html = '<h2 style="font-size:19px;margin:10px 0 6px">साइट पर दिख रही (' + live.length + ')</h2>' +
        (live.length ? live.slice(0, 100).map(function (p) { return row(p.title, p.sectionName, p.slug, false); }).join('') : '<p class="muted">कोई नहीं।</p>') +
        '<h2 style="font-size:19px;margin:22px 0 6px">छुपी हुई / ड्राफ़्ट (' + hidden.length + ')</h2>' +
        (hidden.length ? hidden.map(function (x) { return row(x, 'फ़ाइल: ' + x + '.md (साइट पर नहीं दिखती)', x, true); }).join('') : '<p class="muted">कोई नहीं।</p>');
      box.innerHTML = html;
      filterMg();
    } catch (e) { box.innerHTML = ''; say(e.message || 'सूची नहीं मिली।', 'err'); }
  }
  var demoRemoved = [];
  function filterMg() {
    var q = ($('mg-q').value || '').trim().toLowerCase();
    Array.prototype.forEach.call(document.querySelectorAll('#mglist .admin-row'), function (r) {
      r.hidden = !!q && r.textContent.toLowerCase().indexOf(q) === -1;
    });
  }
  $('mg-q').addEventListener('input', filterMg);
  $('mg-refresh').addEventListener('click', function () { say(''); loadManage(); });
  $('mglist').addEventListener('click', async function (e) {
    var b = e.target.closest('button[data-mg]');
    if (!b) return;
    var act = b.getAttribute('data-mg'), slug = b.getAttribute('data-slug');
    if (act === 'delete' && !DEMO && !confirm('यह पोस्ट हमेशा के लिए हटानी है?\n\n' + slug)) return;
    b.disabled = true;
    try {
      if (DEMO) {
        await sleep(500);
        if (act === 'delete') demoRemoved.push(slug);
        else if (act === 'hide') demoHidden.push(slug);
        else demoHidden = demoHidden.filter(function (x) { return x !== slug; });
        say('हो गया ✅ (डेमो: असल में GitHub में बदलाव होता और 1-2 मिनट में साइट बदलती)', 'ok');
      } else {
        var r = await callPublish(act === 'delete' ? { action: 'delete', slug: slug } : { action: 'hide', slug: slug, hide: act === 'hide' });
        say(r.message, 'ok');
      }
    } catch (err) { say(err.message, 'err'); }
    loadManage();
  });

  // ---------- Tabs ----------
  function tab(which) {
    var ids = ['new', 'tg', 'mg', 'st'];
    ids.forEach(function (k) {
      $('panel-' + k).hidden = k !== which;
      $('tab-' + k).className = 'atab' + (k === which ? ' on' : '');
    });
    window.scrollTo(0, 0);
    if (which === 'tg') loadList();
    if (which === 'mg') loadManage();
    if (which === 'st') loadStats();
  }
  $('tab-new').addEventListener('click', function () { tab('new'); });
  $('tab-tg').addEventListener('click', function () { tab('tg'); });
  $('tab-st').addEventListener('click', function () { tab('st'); });
  $('tab-mg').addEventListener('click', function () { tab('mg'); });

  // ---------- नई पोस्ट form ----------
  var SECTIONS = C.sections && C.sections.length ? C.sections : [
    { id: 'cg-jobs', name: 'CG जॉब्स', kind: 'job' }, { id: 'central-jobs', name: 'Central जॉब्स', kind: 'job' },
    { id: 'cg-yojana', name: 'CG योजना', kind: 'yojana' }, { id: 'central-yojana', name: 'Central योजना', kind: 'yojana' }
  ];
  var secSel = $('f-section');
  secSel.innerHTML = SECTIONS.map(function (s) { return '<option value="' + esc(s.id) + '">' + esc(s.name) + '</option>'; }).join('');
  function today() { return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }); }
  $('f-date').value = today();

  function kindOf(id) { var s = SECTIONS.filter(function (x) { return x.id === id; })[0]; return s ? s.kind : 'job'; }
  function syncKind() {
    var job = kindOf(secSel.value) === 'job';
    $('row-vac').hidden = !job;
    $('row-ben').hidden = job;
  }
  secSel.addEventListener('change', syncKind);
  syncKind();

  function words(t) { return (t.trim().match(/\S+/g) || []).length; }
  function updWc() {
    var n = words($('f-body').value);
    $('wc').textContent = n ? '— ' + n + ' शब्द' + (n < 450 ? ' (500-600 अच्छा रहता है)' : ' ✅') : '';
  }

  // Title se English wale shabd lekar file ka naam banata hai (Hindi akshar chhod deta hai).
  function slugFrom(t) {
    var r = String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean).slice(0, 8).join('-');
    return /[a-z]{3}/.test(r) ? r.slice(0, 70).replace(/-+$/, '') : '';
  }
  var FIELDS = ['f-section', 'f-title', 'f-date', 'f-lastdate', 'f-source', 'f-summary', 'f-org', 'f-vac', 'f-ben', 'f-body', 'f-slug'];
  var DKEY = 'rp_admin_draft';
  function saveDraft() {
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
      FIELDS.forEach(function (k) { if (o[k] != null) $(k).value = o[k]; });
      $('f-draft').checked = !!o['f-draft'];
      var n = $('draftnote');
      n.textContent = '📝 पिछला अधूरा ड्राफ़्ट वापस आ गया (इसी फ़ोन में सेव था)। नया शुरू करना हो तो नीचे "🧹 Clear" दबाओ।';
      n.hidden = false;
    } catch (_) {}
  }
  var MON = ['जन', 'फ़र', 'मार्च', 'अप्र', 'मई', 'जून', 'जुला', 'अग', 'सित', 'अक्टू', 'नव', 'दिस'];
  function refresh() {
    updWc();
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
    var m = raw.replace(/^﻿/, '').replace(/\r\n/g, '\n').match(/^\s*---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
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
    if (m.section && SECTIONS.some(function (s) { return s.id === m.section; })) secSel.value = m.section;
    $('f-title').value = m.title || '';
    if (m.date) $('f-date').value = m.date;
    $('f-lastdate').value = m.lastdate || '';
    $('f-source').value = m.source || '';
    $('f-summary').value = m.summary || '';
    $('f-org').value = m.org || '';
    $('f-vac').value = m.vacancies || '';
    $('f-ben').value = m.benefit || '';
    $('f-draft').checked = /^(true|yes|1)$/i.test(m.draft || '');
    $('f-body').value = r.body;
    syncKind(); onEdit();
    say('खाने भर गए ✅ नीचे जाँचकर Save करो।', 'ok');
  });

  var oneLine = function (s) { return String(s).replace(/\s+/g, ' ').trim(); };
  var isoDate = function (s) { return /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s)); };

  function buildMd() {
    var errs = [];
    var kind = kindOf(secSel.value);
    var title = oneLine($('f-title').value), date = $('f-date').value, last = $('f-lastdate').value;
    var src = $('f-source').value.trim(), sum = oneLine($('f-summary').value), draft = $('f-draft').checked;
    var body = $('f-body').value.replace(/\r\n/g, '\n').trim();
    if (!title) errs.push('शीर्षक खाली है।');
    if (!isoDate(date)) errs.push('तारीख गलत है।');
    if (last && !isoDate(last)) errs.push('आखिरी तारीख गलत है।');
    if (!/^https:\/\/\S+$/.test(src)) errs.push('आधिकारिक लिंक https:// से शुरू होना चाहिए।');
    if (!sum) errs.push('सार खाली है।');
    if (!body) errs.push('पोस्ट का टेक्स्ट खाली है।');
    if (!draft && /\[[^\]]*\]/.test(title)) errs.push('शीर्षक में [ ] वाला टेम्पलेट टेक्स्ट बचा है।');
    var slug = $('f-slug').value.trim().toLowerCase();
    if (!slug) slug = slugFrom(title) || (secSel.value + '-' + date + '-' + Math.random().toString(36).slice(2, 6));
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) errs.push('फ़ाइल का नाम सिर्फ़ अंग्रेज़ी छोटे अक्षर, अंक और - में हो (जैसे cg-patwari-2026)।');
    if (errs.length) return { errs: errs };

    var fm = ['title: ' + title, 'section: ' + secSel.value, 'date: ' + date, 'updated: ' + today()];
    var org = oneLine($('f-org').value);
    if (org) fm.push('org: ' + org);
    if (kind === 'job') { var v = oneLine($('f-vac').value); if (v) fm.push('vacancies: ' + v); }
    else { var b = oneLine($('f-ben').value); if (b) fm.push('benefit: ' + b); }
    if (last) fm.push('lastdate: ' + last);
    fm.push('source: ' + src, 'summary: ' + sum);
    if (draft) fm.push('draft: true');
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
        say('Save हो गई ✅ (डेमो: असल में फ़ाइल "content/posts/' + r.slug + '.md" के नाम से GitHub में जाती, साइट अपने-आप बनती, और 1-2 मिनट में पोस्ट live होती। फिर "Telegram पर भेजें" टैब से भेजते।)', 'ok');
      } else {
        var cur = await sb.auth.getSession();
        var token = cur.data.session && cur.data.session.access_token;
        if (!token) throw new Error('लॉगिन की अवधि खत्म हो गई, दोबारा लॉगिन करो।');
        var res = await fetch(C.supabaseUrl + '/functions/v1/publish-post', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token, apikey: C.supabaseAnonKey },
          body: JSON.stringify({ slug: r.slug, content: r.content, overwrite: $('f-over').checked })
        });
        var data = await res.json().catch(function () { return {}; });
        if (res.ok && data.ok) say((data.message || 'Save हो गई ✅') + ' फिर "Telegram पर भेजें" टैब से भेजो।', 'ok');
        else say(data.message || ('गड़बड़ी (' + res.status + ')'), res.status === 409 ? 'info' : 'err');
        if (res.ok && data.ok) { $('newpost').reset(); clearDraft(); $('f-date').value = today(); syncKind(); refresh(); }
      }
      if (msgBox.firstChild) msgBox.firstChild.style.whiteSpace = 'pre-line';
      if (DEMO) { $('newpost').reset(); clearDraft(); $('f-date').value = today(); syncKind(); refresh(); }
    } catch (err) {
      say(err.message || 'नेटवर्क की दिक्कत। दोबारा कोशिश करो।', 'err');
    }
    btn.disabled = false; btn.textContent = '💾 Save & Publish';
    window.scrollTo(0, 0);
  });

  // form wiring
  $('newpost').addEventListener('input', onEdit);
  $('newpost').addEventListener('change', function () { syncKind(); onEdit(); });
  $('clearform').addEventListener('click', function () {
    if (!DEMO && ($('f-title').value || $('f-body').value) && !confirm('फ़ॉर्म का सब कुछ साफ़ कर दें?')) return;
    $('newpost').reset(); clearDraft(); $('f-date').value = today(); syncKind(); refresh(); say('');
  });
  restoreDraft(); syncKind(); refresh();

  // ऊपर की एक-नज़र पट्टी: आज के visitors, कुल visitors, live posts
  async function loadOverview() {
    var box = $('ov');
    try {
      var s = await getStats();
      var posts = DEMO ? demoPosts.length : (await (await fetch('/posts.json?t=' + Date.now(), { cache: 'no-store' })).json()).length;
      var c = function (l, v) { return '<div class="ov-c"><b>' + fmt(v) + '</b><small>' + l + '</small></div>'; };
      box.innerHTML = c('आज के विज़िटर', s.today_visitors) + c('कुल विज़िटर', s.total_visitors) + c('लाइव पोस्ट', posts);
    } catch (_) { box.innerHTML = ''; }
  }

  $('list').addEventListener('click', function (e) {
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
    tab('new');
    loadOverview();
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
    if (session) { tab('new'); loadOverview(); }
  });
})();
