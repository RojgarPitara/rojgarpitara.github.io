/* Visitor counter: koi naam/IP nahi, sirf page ka path + browser ki random id. */
(function () {
  var c = window.RP_PUB;
  if (!c || !c.u || !c.k) return;
  if (navigator.webdriver) return;
  var path = location.pathname.replace(/index\.html$/, '');
  if (path.indexOf('/admin') === 0) return;
  var seen = '';
  try { seen = sessionStorage.getItem('rp_seen') || ''; } catch (e) {}
  if (seen.indexOf('|' + path + '|') !== -1) return; // ek session me ek page ek hi baar
  var vid = '';
  try {
    if (localStorage.getItem('rp_consent') === 'no') throw 0; // cookies mana: koi stored id nahi
    vid = localStorage.getItem('rp_vid') || '';
    if (!vid) { vid = (Math.random().toString(36).slice(2) + Date.now().toString(36) + '00000000').slice(0, 24); localStorage.setItem('rp_vid', vid); }
  } catch (e) {}
  if (!vid) vid = ('t' + Math.random().toString(36).slice(2) + '00000000').slice(0, 16);
  try { sessionStorage.setItem('rp_seen', seen + '|' + path + '|'); } catch (e) {}
  try {
    fetch(c.u + '/rest/v1/page_views', {
      method: 'POST', keepalive: true,
      headers: { apikey: c.k, Authorization: 'Bearer ' + c.k, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      body: JSON.stringify({ path: path.slice(0, 200) || '/', vid: vid })
    }).catch(function () {});
  } catch (e) {}
})();

/* Search page only. Everything else on the site works without JavaScript. */
(function () {
  var box = document.getElementById('results');
  if (!box) return;
  var input = document.getElementById('q');
  var status = document.getElementById('search-status');
  var data = null;

  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  function render(q) {
    q = (q || '').trim().toLowerCase();
    if (!q) { box.innerHTML = ''; status.textContent = 'ऊपर कुछ लिखकर खोजें।'; return; }
    var words = q.split(/\s+/);
    var hits = data.filter(function (p) {
      var hay = (p.t + ' ' + p.x + ' ' + p.s).toLowerCase();
      return words.every(function (w) { return hay.indexOf(w) !== -1; });
    });
    status.textContent = hits.length ? hits.length + ' नतीजे मिले' : 'कुछ नहीं मिला। दूसरा शब्द आज़माएँ।';
    box.innerHTML = hits.slice(0, 40).map(function (p) {
      return '<a class="card" href="' + esc(p.u) + '"><div class="card-top"><span class="chip chip-' + esc(p.k) + '">' + esc(p.s) + '</span></div><h3>' + esc(p.t) + '</h3><p class="card-sum">' + esc(p.x) + '</p></a>';
    }).join('');
  }
  var q0 = new URLSearchParams(location.search).get('q') || '';
  if (input) input.value = q0;
  fetch('/search-index.json').then(function (r) { return r.json(); }).then(function (d) {
    data = d;
    render(q0);
    if (input) input.addEventListener('input', function () { render(input.value); });
  }).catch(function () { status.textContent = 'खोज अभी चालू नहीं है।'; });
})();

/* Section reveal on scroll (bina JS ke bhi sab dikhta hai) */
(function () {
  var els = document.querySelectorAll('.reveal');
  if (!els.length || !('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  document.documentElement.classList.add('js-reveal');
  var io = new IntersectionObserver(function (es) {
    es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } });
  }, { rootMargin: '0px 0px -8% 0px' });
  els.forEach(function (el) { io.observe(el); });
})();

/* Mobile menu (☰). JS na chale to menu hamesha khula dikhta hai. */
(function () {
  var btn = document.getElementById('menu-btn'), nav = document.getElementById('mainnav');
  if (!btn || !nav) return;
  document.documentElement.classList.add('js-nav');
  btn.addEventListener('click', function () {
    var open = nav.classList.toggle('open');
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    btn.textContent = open ? '✕' : '☰';
  });
})();

/* Jobs filter (CG / Central) */
(function () {
  Array.prototype.forEach.call(document.querySelectorAll('.jobs-box'), function (box) {
    var bar = box.querySelector('.jfilter');
    if (!bar) return;
    bar.hidden = false;
    var none = document.createElement('p');
    none.className = 'empty'; none.hidden = true; none.textContent = 'इस सूची में अभी कोई पोस्ट नहीं।';
    box.appendChild(none);
    bar.addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      var sec = b.getAttribute('data-sec'), shown = 0;
      Array.prototype.forEach.call(bar.children, function (x) { x.classList.toggle('on', x === b); });
      Array.prototype.forEach.call(box.querySelectorAll('tbody tr'), function (r) {
        r.hidden = !!sec && r.getAttribute('data-sec') !== sec;
        if (!r.hidden) shown++;
      });
      none.hidden = shown > 0;
    });
  });
})();

/* Question paper: sabhi uttar ek saath */
(function () {
  var btn = document.getElementById('show-all');
  if (!btn) return;
  btn.hidden = false;
  var open = false;
  btn.addEventListener('click', function () {
    open = !open;
    Array.prototype.forEach.call(document.querySelectorAll('.qq details'), function (d) { d.open = open; });
    btn.textContent = open ? '🙈 सभी उत्तर छुपाओ' : '👁 सभी उत्तर दिखाओ';
  });
})();

/* Cookie consent: ads (personalised) aur analytics sirf "Accept" ke baad */
(function () {
  if (location.pathname.indexOf('/admin') === 0) return;
  var get = function () { try { return localStorage.getItem('rp_consent'); } catch (e) { return null; } };
  function loadGA() {
    if (!window.RP_GA || window.gtag) return;
    var s = document.createElement('script'); s.async = true;
    s.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(window.RP_GA);
    document.head.appendChild(s);
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    window.gtag('js', new Date()); window.gtag('config', window.RP_GA);
  }
  function show() {
    if (document.getElementById('ck')) return;
    var d = document.createElement('div');
    d.id = 'ck'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', 'Cookie consent'); d.lang = 'en';
    d.innerHTML = '<p>We use cookies for visitor statistics and ads. <a href="/privacy-policy/">Privacy Policy</a></p><div><button type="button" class="btn" data-c="yes">Accept</button><button type="button" class="btn btn-ghost" data-c="no">Reject</button></div>';
    var home = document.querySelector('.foot-cols a[href$="privacy-policy/"], .foot-cols a[href$="privacy-policy/index.html"]');
    if (home) d.querySelector('a').href = home.href;
    d.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      var yes = b.getAttribute('data-c') === 'yes';
      try {
        localStorage.setItem('rp_consent', yes ? 'yes' : 'no');
        if (!yes) localStorage.removeItem('rp_vid');
      } catch (err) {}
      if (window.adsbygoogle) window.adsbygoogle.requestNonPersonalizedAds = yes ? 0 : 1;
      if (yes) loadGA();
      d.remove();
    });
    document.body.appendChild(d);
  }
  var open = document.getElementById('ck-open');
  if (open) { open.hidden = false; open.addEventListener('click', show); }
  if (get() === 'yes') loadGA();
  else if (get() !== 'no') show();
})();
