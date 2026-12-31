#!/usr/bin/env node
/*
 * RojgarPitara static site builder (SEO, Schema & UI Redesign v2).
 * Zero dependencies: only Node.js (v18+).
 *
 *   node build.js            -> builds to ./dist (drafts & scheduled skipped)
 *   node build.js --drafts   -> includes posts with "draft: true" (local preview only)
 *   node build.js --out=x    -> output folder
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const RPQuiz = require('./assets/quiz-parse.js');

const ROOT = __dirname;
const args = process.argv.slice(2);
const DRAFTS = args.includes('--drafts');
const PREVIEW = args.includes('--preview');
const outArg = args.find((a) => a.startsWith('--out='));
const OUT = path.resolve(ROOT, outArg ? outArg.slice(6) : 'dist');

const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'site.config.json'), 'utf8'));
const SITE = cfg.url.replace(/\/$/, '');
const BASE = (() => {
  if (PREVIEW) return '';
  try {
    return new URL(SITE).pathname.replace(/\/$/, '');
  } catch {
    return '';
  }
})();
const SECTIONS = [{ id: 'jobs', kind: 'job', name: 'Recruitment', short: 'भर्ती' }];
const OLD_SECTIONS = ['cg-jobs', 'central-jobs'];
const SEC = Object.fromEntries(SECTIONS.map((s) => [s.id, s]));
const PER_PAGE = 20;
const MIN_WORDS = 450;

const errors = [];
const warnings = [];

/* ---------- helpers ---------- */
const esc = (s) =>
  String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const MONTHS = ['जनवरी', 'फ़रवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर'];
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !isNaN(Date.parse(s));
const fmtDate = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
};
const TODAY = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const NOW_IST = new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Kolkata' }).replace(' ', 'T').slice(0, 16);
const isScheduled = (m) => !!(m.publish_at && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(m.publish_at) && m.publish_at.slice(0, 16) > NOW_IST);
const dayDiff = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

const writeOut = (rel, content) => {
  if (BASE && rel.endsWith('.html')) {
    content = content.replace(/\b(href|src|action)="\/(?!\/)/g, `$1="${BASE}/`);
  }
  const p = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
};
const copyDir = (src, dst) => {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dst, { recursive: true });
  for (const f of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, f.name);
    const d = path.join(dst, f.name);
    f.isDirectory() ? copyDir(s, d) : fs.copyFileSync(s, d);
  }
};

function parseFM(raw) {
  raw = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const m = raw.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) return { meta: {}, body: raw };
  const meta = {};
  for (const line of m[1].split('\n')) {
    if (line.trim().startsWith('#')) continue;
    const i = line.indexOf(':');
    if (i < 1) continue;
    const k = line.slice(0, i).trim();
    let v = line.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    meta[k] = v;
  }
  return { meta, body: m[2] };
}

/* ---------- SEO: internal link check & FAQ extractor ---------- */
const OWN_HOSTS = [cfg.domain, 'rojgarpitara.github.io', (() => { try { return new URL(SITE).hostname; } catch { return ''; } })()].filter(Boolean);
const isInternalUrl = (u) => {
  if (u.startsWith('/')) return true;
  try {
    const h = new URL(u).hostname.replace(/^www\./, '');
    return OWN_HOSTS.includes(h);
  } catch {
    return false;
  }
};

function extractFaqs(md) {
  const m = md.match(/^##+[^\n]*(?:अक्सर पूछे|FAQ|सामान्य प्रश्न)[\s\S]*$/im);
  if (!m) return [];
  const section = m[0];
  const faqs = [];
  const regex = /\*\*(?:(?:प्रश्न\s*)?\d+\s*[.:]\s*)?([^*\n]+\?)\*\*\s*\n+([^\n#*][^\n]*)/g;
  let match;
  while ((match = regex.exec(section)) !== null) {
    const q = match[1].trim();
    const a = match[2].replace(/^\**उत्तर\s*:\**\s*/, '').replace(/\*\*/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').trim();
    if (q && a) {
      faqs.push({
        '@type': 'Question',
        name: q,
        acceptedAnswer: { '@type': 'Answer', text: a },
      });
    }
  }
  return faqs;
}

/* ---------- tiny markdown renderer ---------- */
function inline(s) {
  s = esc(s);
  s = s.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^*\w])\*(?!\s)(.+?)(?<!\s)\*(?![*\w])/g, '$1<em>$2</em>');
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+|\/[^\s)]*)\)/g, (m, t, u) => {
    if (isInternalUrl(u)) return `<a href="${u}">${t}</a>`;
    return `<a href="${u}" target="_blank" rel="noopener nofollow">${t}</a>`;
  });
  return s;
}

function renderMarkdown(md) {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const parts = [];
  const toc = [];
  let i = 0;
  let para = [];
  const flushPara = () => {
    if (para.length) {
      parts.push({ type: 'p', html: `<p>${inline(para.join(' '))}</p>` });
      para = [];
    }
  };
  while (i < lines.length) {
    const line = lines[i];
    const t = line.trim();
    if (!t) { flushPara(); i++; continue; }

    let m;
    if ((m = t.match(/^(#{1,3})\s+(.+)$/))) {
      flushPara();
      const level = m[1].length;
      if (level <= 2) {
        const id = `s${toc.length + 1}`;
        toc.push({ id, text: m[2].replace(/\*\*/g, '') });
        parts.push({ type: 'h2', html: `<h2 id="${id}">${inline(m[2])}</h2>` });
      } else {
        parts.push({ type: 'h3', html: `<h3>${inline(m[2])}</h3>` });
      }
      i++; continue;
    }
    if (/^(-{3,}|\*{3,})$/.test(t)) { flushPara(); parts.push({ type: 'hr', html: '<hr>' }); i++; continue; }

    if (t.startsWith('|')) {
      flushPara();
      const rows = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) { rows.push(lines[i].trim()); i++; }
      const cells = (r) => r.replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
      const isSep = (r) => /^\|?[\s:|-]+\|?$/.test(r) && r.includes('-');
      let head = null;
      let bodyRows = rows;
      if (rows.length > 1 && isSep(rows[1])) { head = cells(rows[0]); bodyRows = rows.slice(2); }
      let h = '<div class="table-wrap"><table>';
      if (head) h += '<thead><tr>' + head.map((c) => `<th>${inline(c)}</th>`).join('') + '</tr></thead>';
      h += '<tbody>' + bodyRows.filter((r) => !isSep(r)).map((r) => '<tr>' + cells(r).map((c) => `<td>${inline(c)}</td>`).join('') + '</tr>').join('') + '</tbody></table></div>';
      parts.push({ type: 'table', html: h });
      continue;
    }

    if (/^[-*]\s+/.test(t)) {
      flushPara();
      const items = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) { items.push(lines[i].trim().replace(/^[-*]\s+/, '')); i++; }
      const real = items.filter((x) => x.trim());
      if (real.length) parts.push({ type: 'ul', html: '<ul>' + real.map((x) => `<li>${inline(x)}</li>`).join('') + '</ul>' });
      continue;
    }
    if (/^\d+[.)]\s+/.test(t)) {
      flushPara();
      const items = [];
      while (i < lines.length && /^\d+[.)]\s+/.test(lines[i].trim())) { items.push(lines[i].trim().replace(/^\d+[.)]\s+/, '')); i++; }
      const real = items.filter((x) => x.trim());
      if (real.length) parts.push({ type: 'ol', html: '<ol>' + real.map((x) => `<li>${inline(x)}</li>`).join('') + '</ol>' });
      continue;
    }
    if (t.startsWith('>')) {
      flushPara();
      const q = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) { q.push(lines[i].trim().replace(/^>\s?/, '')); i++; }
      parts.push({ type: 'note', html: `<div class="note">${inline(q.join(' '))}</div>` });
      continue;
    }
    para.push(t);
    i++;
  }
  flushPara();
  return { parts, toc };
}

const countWords = (md) =>
  md.replace(/[|#>*\-_`\[\]()]/g, ' ').split(/\s+/).filter((w) => w.length > 0).length;

/* ---------- assets (cache-busting hash) ---------- */
const hashFile = (p) => crypto.createHash('md5').update(fs.readFileSync(p)).digest('hex').slice(0, 8);
const CSS_V = hashFile(path.join(ROOT, 'assets', 'style.css'));
const SITE_CSS_V = hashFile(path.join(ROOT, 'assets', 'site.css'));
const JS_V = hashFile(path.join(ROOT, 'assets', 'app.js'));
const TOOLS_V = hashFile(path.join(ROOT, 'assets', 'tools.js'));
const QUIZ_V = hashFile(path.join(ROOT, 'assets', 'quiz.js'));

/* Question papers aur mock test */
const PSEC = {
  paper: { dir: 'question-papers', name: 'Quiz & GK', icon: '🧠', h1: 'Quiz & GK: Practice Set और Mock Test', intro: 'GK और परीक्षा के objective सवाल: उत्तर पढ़ो या टाइमर के साथ Test दो। कोई लॉगिन नहीं।' },
  mock: { dir: 'mock-test', name: 'Quiz & GK', icon: '🧠', h1: 'Quiz & GK', intro: 'टाइमर के साथ टेस्ट दो और तुरंत अपना स्कोर देखो।' },
};
const EXTRA = {
  admit: { dir: 'admit-card', content: 'admit', name: 'Admit Card', icon: '🎫', h1: 'Admit Card', intro: 'भर्ती और प्रवेश परीक्षाओं के Admit Card की जानकारी और आधिकारिक डाउनलोड लिंक।' },
  old: { dir: 'old-papers', content: 'oldpapers', name: 'Old Papers', icon: '📚', h1: 'Old Question Papers PDF', intro: 'पिछली परीक्षाओं के असली प्रश्न पत्र: साइट पर ही पढ़ो या PDF डाउनलोड करो।' },
  update: { dir: 'updates', content: 'updates', name: 'Updates', icon: '📰', h1: 'Updates: Result, Notes और जानकारी', intro: 'Result, Notes, योजना और दूसरी काम की जानकारी एक जगह।' },
};
const NAV_ALL = [['jobs', 'jobs', 'Recruitment'], ['updates', 'updates', 'Updates'], ['admit-card', 'admit-card', 'Admit Card'], ['question-papers', 'question-papers', 'Quiz & GK'], ['old-papers', 'old-papers', 'Old Papers'], ['tools', 'tools', 'Student Tools']];

let NAV = NAV_ALL;
let hasOld = false;

/* ---------- ads / analytics ---------- */
const ADS = cfg.adsense && cfg.adsense.client;
function adSlot(name) {
  if (!ADS) return '';
  const slot = cfg.adsense.slots && cfg.adsense.slots[name];
  if (!slot) return '';
  return `<div class="ad-slot" aria-label="Advertisement"><ins class="adsbygoogle" style="display:block" data-ad-client="${esc(cfg.adsense.client)}" data-ad-slot="${esc(slot)}" data-ad-format="auto" data-full-width-responsive="true"></ins><script>(adsbygoogle=window.adsbygoogle||[]).push({});</script></div>`;
}

/* ---------- Original Glow Floating Telegram & WhatsApp Icons ---------- */
function floatingIcons() {
  if (cfg.floatingButtons === false) return '';
  if (!cfg.telegramUrl && !cfg.whatsappUrl) return '';
  const tgSvg = '<svg viewBox="0 0 24 24" width="26" height="26" fill="#fff"><path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0zm5.894 8.221-1.97 9.28c-.145.658-.537.818-1.084.508l-3-2.21-1.446 1.394c-.14.18-.357.295-.6.295-.002 0-.003 0-.005 0l.213-3.054 5.56-5.022c.24-.213-.054-.334-.373-.121l-6.869 4.326-2.96-.924c-.64-.203-.658-.64.135-.954l11.566-4.458c.538-.196 1.006.128.832.941z"/></svg>';
  const waSvg = '<svg viewBox="0 0 24 24" width="26" height="26" fill="#fff"><path d="M12.031 0C5.385 0 0 5.385 0 12.031c0 2.126.556 4.199 1.613 6.028L.056 23.75l5.826-1.528a11.97 11.97 0 0 0 6.149 1.693h.005c6.645 0 12.031-5.386 12.031-12.031A11.96 11.96 0 0 0 20.54 3.52 11.96 11.96 0 0 0 12.031 0zm6.736 17.063c-.283.797-1.648 1.522-2.288 1.619-.583.088-1.341.125-2.164-.137-.501-.159-1.145-.372-1.973-.729-3.475-1.501-5.744-5.004-5.918-5.236-.173-.232-1.413-1.879-1.413-3.585 0-1.706.893-2.544 1.21-2.891.318-.347.694-.434.925-.434.231 0 .462.002.665.012.213.011.5-.081.782.598.289.694.983 2.4.983 2.574.087.173.145.376.029.607-.116.231-.173.376-.347.578-.173.202-.365.452-.521.607-.173.173-.354.361-.152.708.202.347.898 1.482 1.928 2.4 1.326 1.182 2.444 1.549 2.791 1.722.347.173.549.145.752-.087.202-.231.867-1.012 1.098-1.359.231-.347.462-.289.78-.173.318.116 2.023.954 2.37 1.127.347.173.578.26.665.405.087.145.087.839-.196 1.636z"/></svg>';
  return `<style>
.rp-float{position:fixed;right:16px;bottom:76px;z-index:999;display:flex;flex-direction:column;gap:12px}
.rp-fab{width:50px;height:50px;border-radius:50%;display:flex;align-items:center;justify-content:center;box-shadow:0 4px 14px rgba(0,0,0,.28);transition:transform .2s;position:relative}
.rp-fab:hover{transform:scale(1.08)}
.rp-fab.tg{background:#229ED9;animation:rp-glow-tg 2.2s infinite}
.rp-fab.wa{background:#25D366;animation:rp-glow-wa 2.2s infinite}
@keyframes rp-glow-tg{0%,100%{box-shadow:0 0 0 0 rgba(34,158,217,.65)}70%{box-shadow:0 0 0 13px rgba(34,158,217,0)}}
@keyframes rp-glow-wa{0%,100%{box-shadow:0 0 0 0 rgba(37,211,102,.65)}70%{box-shadow:0 0 0 13px rgba(37,211,102,0)}}
@media(min-width:768px){.rp-float{bottom:24px;right:24px}}
</style>
<div class="rp-float" aria-label="Join Channels">
  ${cfg.telegramUrl ? `<a class="rp-fab tg" href="${esc(cfg.telegramUrl)}" target="_blank" rel="noopener" aria-label="Join Telegram" title="Telegram Channel">${tgSvg}</a>` : ''}
  ${cfg.whatsappUrl ? `<a class="rp-fab wa" href="${esc(cfg.whatsappUrl)}" target="_blank" rel="noopener" aria-label="Join WhatsApp" title="${WA_NAME}">${waSvg}</a>` : ''}
</div>`;
}

const bmBtn = (url, title, cat) => `<button type="button" id="bm-btn" class="bm-btn" data-url="${esc(url)}" data-title="${esc(title)}" data-cat="${esc(cat)}">☆ Save Post</button>`;

/* ---------- layout ---------- */
function layout({ title, desc, p, body, type = 'website', ld = [], noindex = false, active = '', extraHead = '', extraJs = '', image = '', lang = 'hi' }) {
  const canon = SITE + p;
  const fullTitle = title === cfg.name ? title : `${title} | ${cfg.name}`;
  const ogImg = SITE + (image || '/assets/og.jpg');
  const on = (id) => (active === id || (id === 'question-papers' && active === 'mock-test') || (id === 'jobs' && !!SEC[active]) ? ' class="on" aria-current="page"' : '');
  const nav = NAV.map(([id, dir, name]) => `<a href="/${dir}/"${on(id)}>${ic(DIR_ICON[dir] || 'tools')}${esc(name)}</a>`).join('');
  const ldJson = ld.map((o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`).join('');
  const footSocial = (cfg.whatsappUrl || cfg.telegramUrl)
    ? `<div class="foot-social">${cfg.whatsappUrl ? `<a class="foot-pill wa" href="${esc(cfg.whatsappUrl)}" target="_blank" rel="noopener">${ic('chat')}<span>${WA_NAME}</span></a>` : ''}${cfg.telegramUrl ? `<a class="foot-pill tg" href="${esc(cfg.telegramUrl)}" target="_blank" rel="noopener">${ic('send')}<span>Telegram Channel</span></a>` : ''}</div>`
    : '';
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<script>document.documentElement.classList.add('js-nav');try{if(localStorage.getItem('rp_theme')==='dark')document.documentElement.classList.add('dark');}catch(e){}</script>
<link rel="manifest" href="/manifest.json">
<title>${esc(fullTitle)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(canon)}">
${noindex ? '<meta name="robots" content="noindex,follow">' : '<meta name="robots" content="index,follow,max-image-preview:large">'}
<meta name="theme-color" content="#101D35">
<meta property="og:type" content="${type}">
<meta property="og:site_name" content="${esc(cfg.name)}">
<meta property="og:title" content="${esc(fullTitle)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(canon)}">
<meta property="og:locale" content="hi_IN">
<meta property="og:image" content="${esc(ogImg)}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(fullTitle)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${esc(ogImg)}">
<link rel="icon" href="/assets/favicon.png" type="image/png">
<link rel="apple-touch-icon" href="/assets/apple-touch-icon.png">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Hind:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap">
<link rel="stylesheet" href="/assets/site.css?v=${SITE_CSS_V}">
${ldJson}
${ADS ? `<script>var c='';try{c=localStorage.getItem('rp_consent')}catch(e){}(window.adsbygoogle=window.adsbygoogle||[]).requestNonPersonalizedAds=c==='yes'?0:1;</script><script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${esc(cfg.adsense.client)}" crossorigin="anonymous"></script>` : ''}
${cfg.gaId ? `<script>window.RP_GA=${JSON.stringify(cfg.gaId)};</script>` : ''}
${cfg.oneSignalAppId ? `<script src="https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js" defer></script><script>window.OneSignalDeferred=window.OneSignalDeferred||[];OneSignalDeferred.push(async function(OneSignal){await OneSignal.init({appId:${JSON.stringify(cfg.oneSignalAppId)}});});</script>` : ''}
${extraHead}
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="site-head2">
  <div class="wrap topbar">
    <a class="brand" href="/" aria-label="${esc(cfg.name)} Home"><img class="brand-logo" src="/assets/logo-wide.png" alt="${esc(cfg.name)}" decoding="async"></a>
    <form class="head-search" action="/search/" method="get" role="search"><input type="search" name="q" placeholder="Search: भर्ती या पेपर" aria-label="Search"><button type="submit" aria-label="Search">${ic('search')}</button></form>
    <button id="theme-btn" class="theme-btn" type="button" aria-label="Dark Mode" title="Dark Mode">🌙</button><div class="bar-ic"><a class="ic-search" href="/search/" aria-label="Search">${ic('search')}</a><button id="menu-btn" type="button" aria-label="Menu" aria-expanded="false" aria-controls="mainnav">${ic('menu')}${ic('close')}</button></div>
  </div>
  <nav id="mainnav" class="navbar" aria-label="Main menu"><div class="wrap nav"><a href="/"${active === 'home' ? ' class="on" aria-current="page"' : ''}>${ic('home')}Home</a>${nav}</div></nav>
</header>
<main id="main" class="wrap${active === 'home' ? ' home' : ''}">
${body}
</main>
<footer class="site-foot">
  <div class="wrap">
    <div class="foot-top">
      <div class="foot-brand">
        <a class="foot-logo" href="/"><img src="/assets/logo-light.png" alt="${esc(cfg.name)}" loading="lazy" decoding="async"></a>
        <p class="foot-tag">${esc(cfg.tagline || 'नौकरी से परीक्षा तक, हर कदम पर RojgarPitara!')}</p>
      </div>
      ${footSocial}
    </div>
    <div class="foot-cols">
      <div><h3>Categories</h3><ul>${NAV.map(([, dir, name]) => `<li><a href="/${dir}/">${esc(name)}</a></li>`).join('')}</ul></div>
      <div><h3>Quick Links</h3><ul><li><a href="/saved/">⭐ Saved Posts</a></li><li><a href="/about/">About Us</a></li><li><a href="/contact/">Contact Us</a></li><li><a href="/privacy-policy/">Privacy Policy</a></li><li><a href="/disclaimer/">Disclaimer</a></li><li><a href="/terms/">Terms &amp; Conditions</a></li></ul></div>
      <div class="foot-contact"><h3>Contact</h3><ul>${cfg.contactEmail ? `<li><a class="foot-mail" href="mailto:${esc(cfg.contactEmail)}">${esc(cfg.contactEmail)}</a></li>` : ''}<li><span class="foot-dom">${esc(cfg.footerSite || cfg.domain)}</span></li><li><a href="/contact/">Send Feedback / Report Error →</a></li></ul></div>
    </div>
    <div class="foot-disc" lang="en">
      <strong>Disclaimer:</strong> ${esc(cfg.footerNote || `${cfg.name} is an independent information portal. We are not affiliated with any government department and never charge money in the name of jobs. Always verify details and apply only on the official website.`)}
    </div>
    <div class="foot-bar">
      <p class="foot-copy">© ${new Date().getFullYear()} ${esc(cfg.name)} · ${esc(cfg.domain)}</p>
      <button type="button" class="foot-cookie" id="ck-open" hidden>Cookie Settings</button>
    </div>
  </div>
</footer>
<nav class="bottom-nav" aria-label="Quick menu">${[['home', '', ic('home'), 'Home'], ['jobs', 'jobs/', ic('jobs'), 'Jobs'], ['updates', 'updates/', ic('updates'), 'Updates'], ['admit-card', 'admit-card/', ic('admit'), 'Admit'], ['question-papers', 'question-papers/', ic('quiz'), 'Quiz'], ...(hasOld ? [['old-papers', 'old-papers/', ic('papers'), 'Papers']] : []), ['tools', 'tools/', ic('tools'), 'Tools']].map(([id, u, i, n]) => `<a href="/${u}"${on(id)}><i>${i}</i>${n}</a>`).join('')}</nav>
${cfg.supabase && cfg.supabase.url && cfg.supabase.anonKey ? `<script>window.RP_PUB=${JSON.stringify({ u: cfg.supabase.url, k: cfg.supabase.anonKey })};</script>` : ''}
<script src="/assets/app.js?v=${JS_V}" defer onerror="document.documentElement.classList.remove('js-nav')"></script>
${extraJs}
${floatingIcons()}
</body>
</html>`;
}

/* ---------- line icons ---------- */
const PATHS = {
  home: 'M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10',
  jobs: 'M4 8h16v12H4zM9 8V5h6v3M4 13h16',
  admit: 'M3 7h18v4a2 2 0 000 4v3H3v-3a2 2 0 000-4zM14 7v11',
  updates: 'M5 4h14v16H5zM8 8h8M8 12h8M8 16h5',
  quiz: 'M9 9a3 3 0 115 2c-1 1-2 1.5-2 3M12 18h.01M12 2a10 10 0 100 20 10 10 0 000-20z',
  papers: 'M5 4h5a2 2 0 012 2v14a2 2 0 00-2-2H5zM19 4h-5a2 2 0 00-2 2v14a2 2 0 012-2h5z',
  tools: 'M14 7a4 4 0 005 5l-8 8a2.8 2.8 0 01-4-4zM14 7a4 4 0 015-4l-2 3 2 2 3-2a4 4 0 01-3 4',
  age: 'M4 6h16v15H4zM4 10h16M8 3v5M16 3v5',
  pdf: 'M6 3h8l5 5v13H6zM14 3v5h5M9 13h6M9 17h6',
  percent: 'M19 5L5 19M7 9a2 2 0 100-4 2 2 0 000 4zM17 19a2 2 0 100-4 2 2 0 000 4z',
  photo: 'M4 5h16v14H4zM8 11a1.5 1.5 0 100-3 1.5 1.5 0 000 3zM4 17l5-4 4 3 3-3 4 4',
  search: 'M11 4a7 7 0 100 14 7 7 0 000-14zM20 20l-4-4',
  send: 'M21 3L3 10.5l7 2.5 2.500 7zM10 13l11-10',
  chat: 'M4 20l1.500-4.500A8 8 0 1112 20a8 8 0 01-3.500-.8z',
  menu: 'M4 7h16M4 12h16M4 17h16',
  close: 'M6 6l12 12M18 6L6 18',
};
const ic = (n) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="${PATHS[n] || PATHS.tools}"/></svg>`;
const DIR_ICON = { 'updates': 'updates', 'jobs': 'jobs', 'admit-card': 'admit', 'question-papers': 'quiz', 'old-papers': 'papers', 'age-calculator': 'age', 'image-to-pdf': 'pdf', 'percentage-calculator': 'percent', 'photo-resize': 'photo' };
const iconFor = (url) => ic(DIR_ICON[url.split('/').filter(Boolean).pop()]);

/* ---------- banner ---------- */
const bannerOf = (v) => (/^\/banners\/[a-z0-9-]+\.(?:jpg|jpeg|webp|png)$/.test(v || '') && fs.existsSync(path.join(ROOT, 'static', v)) ? v : '');
const isAutoBanner = (src) => fs.readFileSync(path.join(ROOT, 'static', src)).subarray(0, 40).includes('rp-auto');
const bannerImg = (src, alt) => (src && !isAutoBanner(src) ? `<img class="post-banner" src="${src}" alt="${esc(alt)}" width="1200" height="630" fetchpriority="high" decoding="async">` : '');

/* ---------- category header ---------- */
const CATS = { 'latest-job': 'Latest Job', 'admit-card': 'Admit Card', result: 'Result', yojana: 'Yojana', 'mock-test': 'Mock Test' };
const CAT_ICONS = { 'latest-job': '💼', 'admit-card': '🎫', result: '🏆', yojana: '🌱', 'mock-test': '📝', default: '📚' };
const themeOf = (category, fallback) => {
  const key = String(category || '').trim().toLowerCase().replace(/\s+/g, '-');
  return Object.hasOwn(CATS, key) ? key : fallback;
};
function hero({ meta, theme, label, title, dept, dateLabel, date, status }) {
  const st = meta.status || status;
  const dp = meta.department || dept;
  const dt = meta.important_date || date;
  const dl = meta.date_label || dateLabel || 'महत्वपूर्ण तिथि';
  return `<div class="hero-card th-${theme}">
<div class="hero-top"><span class="hero-cat">${esc(label)}</span>${st ? `<span class="hero-status">${esc(st)}</span>` : ''}</div>
<h1>${esc(title)}</h1>
${dp ? `<p class="hero-dept">${esc(dp)}</p>` : ''}${dt ? `<p class="hero-date">📅 ${esc(dl)}: <strong>${esc(dt)}</strong></p>` : ''}
</div>`;
}

/* ---------- load posts ---------- */
const postsDir = path.join(ROOT, 'content', 'posts');
const posts = [];
const seenSlugs = new Set();
for (const file of fs.existsSync(postsDir) ? fs.readdirSync(postsDir).sort() : []) {
  if (!file.endsWith('.md') || file.startsWith('_')) continue;
  const slug = file.replace(/\.md$/, '');
  const { meta, body } = parseFM(fs.readFileSync(path.join(postsDir, file), 'utf8'));
  const isDraft = /^(true|yes|1)$/i.test(meta.draft || '');
  if ((isDraft || isScheduled(meta)) && !DRAFTS) continue;

  const bad = [];
  const err = (m) => bad.push(m);
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) err('फ़ाइल का नाम सिर्फ़ अंग्रेज़ी छोटे अक्षर, अंक और - में होना चाहिए (जैसे cg-vyapam-patwari-2026.md)');
  if (seenSlugs.has(slug)) err('इस नाम की फ़ाइल दो बार है');
  seenSlugs.add(slug);
  if (!meta.title) err('title नहीं है');

  if (!isDate(meta.date)) err('date गलत या खाली है (फ़ॉर्मेट: YYYY-MM-DD)');
  if (meta.updated && !isDate(meta.updated)) err('updated की तारीख गलत है (YYYY-MM-DD)');
  if (meta.lastdate && !isDate(meta.lastdate)) err('lastdate की तारीख गलत है (YYYY-MM-DD) या उसे खाली छोड़ दो');
  if (!/^https:\/\/\S+$/.test(meta.source || '')) err('source में आधिकारिक https लिंक होना ज़रूरी है');
  if (!meta.summary) err('summary नहीं है');
  if (!isDraft && /^https:\/\/(www\.)?rojgarpitara\./.test(meta.source || '')) warnings.push(`[${file}] source में अपनी ही साइट का लिंक है। आधिकारिक लिंक डालो (तब तक "Official" बटन छुपा रहेगा)।`);
  if (/\[[^\]]*\]/.test(meta.title || '') && !isDraft) err('title में अभी भी [ ] वाला टेम्पलेट टेक्स्ट बचा है');

  if (bad.length) { warnings.push(`[posts/${file}] साइट पर नहीं जोड़ा: ${bad.join('; ')}`); continue; }

  const words = countWords(body);
  if (!isDraft && words < MIN_WORDS) warnings.push(`[${file}] सिर्फ़ ${words} शब्द हैं। AdSense के लिए 500-600 शब्द रखो।`);
  if (!isDraft && /\[[^\]]{2,}\]/.test(body.replace(/\[[^\]]+\]\([^)]*\)/g, ''))) warnings.push(`[${file}] body में [ ] वाला टेम्पलेट टेक्स्ट बचा लगता है, जाँच लो।`);

  posts.push({
    slug,
    title: meta.title,
    section: 'jobs',
    date: meta.date,
    updated: meta.updated || meta.date,
    org: meta.org || '',
    vacancies: meta.vacancies || '',
    benefit: meta.benefit || '',
    lastdate: meta.lastdate || '',
    important: meta.important || '',
    source: meta.source,
    summary: meta.summary,
    meta,
    theme: themeOf(meta.category, 'latest-job'),
    draft: isDraft,
    words,
    body,
    url: `/jobs/${slug}/`,
    banner: bannerOf(meta.banner),
    oldFrom: [...new Set([meta.section, meta.moved_from])].filter((v) => OLD_SECTIONS.includes(v)),
  });
}
posts.sort((a, b) => (b.date + b.updated).localeCompare(a.date + a.updated));
const bySection = (id) => posts.filter((p) => p.section === id);

/* ---------- load question papers / mock tests ---------- */
const papers = [];
{
  const dir = path.join(ROOT, 'content', 'papers');
  for (const file of fs.existsSync(dir) ? fs.readdirSync(dir).sort() : []) {
    if (!file.endsWith('.md') || file.startsWith('_')) continue;
    if (/template/i.test(file)) { warnings.push(`[papers/${file}] ये नमूना (template) फ़ाइल है, साइट पर नहीं जोड़ी।`); continue; }
    const slug = file.replace(/\.md$/, '');
    const { meta, body } = parseFM(fs.readFileSync(path.join(dir, file), 'utf8'));
    const draft = /^(true|yes|1)$/i.test(meta.draft || '');
    if ((draft || isScheduled(meta)) && !DRAFTS) continue;
    const q = RPQuiz.parse(body);
    const type = meta.type || 'paper';
    const bad = [];
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) bad.push('फ़ाइल का नाम गलत है');
    if (!meta.title) bad.push('title नहीं है');
    if (!PSEC[type]) bad.push('type: paper या mock लिखो');
    if (!isDate(meta.date)) bad.push('date गलत है');
    if (!meta.summary) bad.push('summary नहीं है');
    if (meta.pdf && !/^https:\/\/\S+$/.test(meta.pdf)) bad.push('pdf का लिंक https:// से शुरू हो');
    if (meta.source && !/^https:\/\/\S+$/.test(meta.source)) bad.push('source का लिंक https:// से शुरू हो');
    if (type === 'mock' && !q.questions.length) bad.push('mock में कोई सवाल नहीं मिला');
    if (type === 'paper' && !q.questions.length && !meta.pdf) bad.push('सवाल या pdf लिंक, दोनों में से एक चाहिए');
    bad.push(...q.errors.slice(0, 5));
    if (bad.length) { warnings.push(`[papers/${file}] साइट पर नहीं जोड़ा: ${bad.join('; ')}`); continue; }
    papers.push({
      slug, type, draft, meta, title: meta.title, exam: meta.exam || '', year: meta.year || '',
      date: meta.date, summary: meta.summary, pdf: meta.pdf || '', source: meta.source || '',
      duration: Math.max(0, parseInt(meta.duration, 10) || 0), negative: Math.max(0, parseFloat(meta.negative) || 0),
      intro: q.intro, questions: q.questions, banner: bannerOf(meta.banner), url: `/${PSEC[type].dir}/${slug}/`,
    });
  }
  papers.sort((a, b) => b.date.localeCompare(a.date));
}
const mocks = papers.filter((p) => p.questions.length).map((p) => (p.type === 'mock' ? p : { ...p, url: `/mock-test/${p.slug}/`, fromPaper: true }));
const paperList = { paper: papers.filter((p) => p.type === 'paper'), mock: mocks };
const paperCard = (p, type) => `<a class="card" href="${p.url}">
<h3>${esc(p.title)}</h3>
<p class="card-sum">${esc(p.summary)}</p>
<div class="card-meta">${p.exam ? `<span>${esc(p.exam)}</span>` : ''}${p.year ? `<span>${esc(p.year)}</span>` : ''}${p.questions.length ? `<span>${p.questions.length} सवाल</span>` : ''}${type === 'mock' && p.duration ? `<span>${p.duration} मिनट</span>` : ''}${type === 'paper' && p.pdf ? '<span>PDF</span>' : ''}${type === 'paper' && p.questions.length ? '<span>Test भी दें</span>' : ''}</div>
</a>`;
const paperBlock = (type) => {
  const s = PSEC[type], l = papers.slice(0, 4);
  return `<section class="block"><div class="block-head"><h2>${s.name}</h2><a class="more" href="/${s.dir}/">View All →</a></div>${l.length ? `<div class="cards">${l.map((p) => paperCard(p, type)).join('')}</div>` : `<div class="empty">${s.name} जल्द आ रहे हैं।</div>`}</section>`;
};

/* ---------- admit card + purane paper (PDF) ---------- */
const extra = { admit: [], old: [], update: [] };
const pdfOf = (v) => (/^\/pdfs\/[a-z0-9-]+\.pdf$/.test(v || '') || /^https:\/\/[^\s"<>]+$/.test(v || '') ? v : '');
for (const [kind, x] of Object.entries(EXTRA)) {
  const dir = path.join(ROOT, 'content', x.content);
  for (const file of fs.existsSync(dir) ? fs.readdirSync(dir).sort() : []) {
    if (!file.endsWith('.md') || file.startsWith('_') || /template/i.test(file)) continue;
    const slug = file.replace(/\.md$/, '');
    const { meta, body } = parseFM(fs.readFileSync(path.join(dir, file), 'utf8'));
    const draft = /^(true|yes|1)$/i.test(meta.draft || '');
    if ((draft || isScheduled(meta)) && !DRAFTS) continue;
    for (const [alt, key] of [['apply_link', 'link'], ['official_website', 'source'], ['organization', 'org'], ['exam_date', 'examdate']]) if (!meta[key] && meta[alt]) meta[key] = meta[alt];
    const bad = [];
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) bad.push('फ़ाइल का नाम गलत है');
    if (!meta.title) bad.push('title नहीं है');
    if (!isDate(meta.date)) bad.push('date गलत है');
    if (!meta.summary) bad.push('summary नहीं है');
    for (const k of ['link', 'source']) if (meta[k] && !/^https:\/\/\S+$/.test(meta[k])) bad.push(`${k} का लिंक https:// से शुरू हो`);
    if (kind === 'old' && !pdfOf(meta.pdf)) bad.push('pdf नहीं है');
    if (kind === 'old' && /^\/pdfs\//.test(meta.pdf || '') && !fs.existsSync(path.join(ROOT, 'static', meta.pdf))) bad.push(`PDF फ़ाइल static${meta.pdf} नहीं मिली`);
    if (kind === 'update' && meta.pdf && !pdfOf(meta.pdf)) bad.push('pdf का लिंक गलत है');
    if (kind === 'update' && /^\/pdfs\//.test(meta.pdf || '') && !fs.existsSync(path.join(ROOT, 'static', meta.pdf))) bad.push(`PDF फ़ाइल static${meta.pdf} नहीं मिली`);
    if (bad.length) { warnings.push(`[${x.content}/${file}] साइट पर नहीं जोड़ा: ${bad.join('; ')}`); continue; }
    extra[kind].push({ slug, draft, meta, title: meta.title, org: meta.org || '', exam: meta.exam || '', year: meta.year || '', date: meta.date, updated: isDate(meta.updated) ? meta.updated : meta.date,
      category: String(meta.category || '').trim(), examdate: meta.examdate || '', link: meta.link || '', source: meta.source || '', summary: meta.summary, pdf: pdfOf(meta.pdf), body, banner: bannerOf(meta.banner), url: `/${x.dir}/${slug}/` });
  }
  extra[kind].sort((a, b) => (b.year + b.date).localeCompare(a.year + a.date));
  if (kind !== 'old') extra[kind].sort((a, b) => b.updated.localeCompare(a.updated));
}
const examDay = (v) => (isDate(v) ? fmtDate(v) : v);
const extraCard = (p, kind) => `<a class="card" data-cat="${esc(p.category)}" href="${p.url}">
<h3>${esc(p.title)}</h3>
<p class="card-sum">${esc(p.summary)}</p>
<div class="card-meta">${[kind === 'update' ? p.category : '', p.org, p.exam, p.year, kind === 'old' ? 'PDF' : p.examdate ? 'परीक्षा: ' + examDay(p.examdate) : ''].filter(Boolean).map((v) => `<span>${esc(v)}</span>`).join('')}<time datetime="${p.updated}">${esc(fmtDate(p.updated))}</time></div>
</a>`;
const extraBlock = (kind) => {
  const x = EXTRA[kind], l = extra[kind].slice(0, 4);
  if (kind === 'update' && !l.length) return '';
  return `<section class="block"><div class="block-head"><h2>${x.name}</h2><a class="more" href="/${x.dir}/">View All →</a></div>${l.length ? `<div class="cards">${l.map((p) => extraCard(p, kind)).join('')}</div>` : '<div class="empty">पुराने प्रश्न पत्र जल्द जोड़े जाएँगे। तब तक Quiz & GK से अभ्यास करें।</div>'}</section>`;
};

hasOld = extra.old.length > 0;
if (!hasOld) NAV = NAV_ALL.filter(([id]) => id !== 'old-papers');

/* ---------- load student tools ---------- */
const tools = [];
{
  const dir = path.join(ROOT, 'content', 'tools');
  for (const file of fs.existsSync(dir) ? fs.readdirSync(dir).sort() : []) {
    if (!file.endsWith('.html')) continue;
    const slug = file.replace(/\.html$/, '');
    const { meta, body } = parseFM(fs.readFileSync(path.join(dir, file), 'utf8'));
    ['title', 'h1', 'desc', 'blurb'].forEach((k) => { if (!meta[k]) errors.push(`[tools/${file}] ${k} नहीं है`); });
    tools.push({ slug, short: meta.short || meta.title, title: meta.title, h1: meta.h1, desc: meta.desc, blurb: meta.blurb, icon: meta.icon || '🛠️', body, url: `/tools/${slug}/` });
  }
}
const toolCard = (t) => `<a class="card" href="${t.url}">
<div class="card-top"><span class="chip chip-tool">${iconFor(t.url)} Tool</span></div>
<h3>${esc(t.title)}</h3>
<p class="card-sum">${esc(t.blurb)}</p>
</a>`;
const toolsBlock = () => (tools.length
  ? `<section class="block reveal tone-e"><div class="block-head"><h2>Student Tools (Free)</h2><a class="more" href="/tools/">View All →</a></div><div class="cards">${tools.map(toolCard).join('')}</div></section>`
  : '');

/* ---------- components ---------- */
const hasOfficial = (u) => { try { return !OWN_HOSTS.includes(new URL(u).hostname.replace(/^www\./, '')); } catch { return false; } };
function lastBadge(p) {
  const age = p.date ? dayDiff(p.date, TODAY) : 99;
  const tags = (p.lastdate && age >= 0 && age <= 7 && !isExpired(p) ? '<span class="badge b-new">New Vacancy</span>' : '') +
    (/^(true|yes|1)$/i.test(p.important || '') ? '<span class="badge b-imp">Important</span>' : '');
  const last = dateBadge(p);
  return tags || last ? `<span class="badges">${tags}${last}</span>` : '';
}
function dateBadge(p) {
  if (!p.lastdate) return '';
  const left = dayDiff(TODAY, p.lastdate);
  if (left < 0) return '<span class="badge b-red">Last Date निकल चुकी</span>';
  if (left === 0) return '<span class="badge b-orange">आज Last Date</span>';
  if (left <= 7) return `<span class="badge b-orange">${left} दिन बचे</span>`;
  return `<span class="badge b-green">Last Date: ${esc(fmtDate(p.lastdate))}</span>`;
}
const isExpired = (p) => p.lastdate && dayDiff(TODAY, p.lastdate) < 0;

function card(p) {
  const meta = [];
  if (p.org) meta.push(`<span>${esc(p.org)}</span>`);
  if (p.vacancies) meta.push(`<span>${esc(p.vacancies)} पद</span>`);
  if (p.benefit) meta.push(`<span>${esc(p.benefit)}</span>`);
  return `<a class="card${isExpired(p) ? ' is-expired' : ''}" href="${p.url}">
<div class="card-top">${lastBadge(p)}</div>
<h3>${esc(p.title)}</h3>
<p class="card-sum">${esc(p.summary)}</p>
<div class="card-meta">${meta.join('')}<time datetime="${p.updated}">Updated: ${esc(fmtDate(p.updated))}</time></div>
</a>`;
}
const WA_NAME = /chat\.whatsapp\.com/.test(cfg.whatsappUrl || '') ? 'WhatsApp Group' : 'WhatsApp Channel';
const joinRow = (cls) => {
  const wa = cfg.whatsappUrl ? `<a class="join-btn wa" href="${esc(cfg.whatsappUrl)}" target="_blank" rel="noopener">${ic('chat')}${WA_NAME} Join</a>` : '';
  const tg = cfg.telegramUrl ? `<a class="join-btn tg" href="${esc(cfg.telegramUrl)}" target="_blank" rel="noopener">${ic('send')}Telegram Channel Join</a>` : '';
  return wa || tg ? `<div class="join-row${cls ? ' ' + cls : ''}${wa && tg ? '' : ' one'}">${wa}${tg}</div>` : '';
};

function tickerHtml(active) {
  if (active !== 'home') return '';
  const items = posts.slice().sort((a, b) => (b.updated || b.date).localeCompare(a.updated || a.date)).slice(0, 8);
  if (!items.length) return '';
  const one = items.map((p) => `<a href="${p.url}">${esc(p.title)}</a>`).join('<i aria-hidden="true">◆</i>');
  return `<div class="ticker" role="region" aria-label="Flash News"><div class="wrap ticker-row"><b class="ticker-label">FLASH</b><div class="ticker-track"><div class="ticker-move">${one}<i aria-hidden="true">◆</i><span aria-hidden="true">${one.replace(/<a /g, '<a tabindex="-1" ')}</span></div></div></div></div>`;
}
const MON = ['जन', 'फ़र', 'मार्च', 'अप्र', 'मई', 'जून', 'जुला', 'अग', 'सित', 'अक्टू', 'नव', 'दिस'];
function row(p) {
  const s = SEC[p.section];
  const d = (p.updated || p.date).split('-');
  const meta = [p.org, p.vacancies ? p.vacancies + ' पद' : '', p.benefit].filter(Boolean).map(esc).join(' · ');
  return `<a class="nrow ${s.kind}${isExpired(p) ? ' is-expired' : ''}" href="${p.url}"><span class="ndate"><b>${parseInt(d[2], 10)}</b>${MON[parseInt(d[1], 10) - 1]}</span><span class="nmain"><strong>${esc(p.title)}</strong><small>${meta}</small></span><span class="nbadge">${lastBadge(p)}</span><span class="nview">View →</span></a>`;
}
function ptable(list, title, more) {
  if (!list.length) return '';
  return `<section class="block ptable"><div class="pt-head"><h2>${title}</h2>${more ? `<a href="${more}">View All →</a>` : ''}</div><div class="nlist">${list.map(row).join('')}</div></section>`;
}

function latestSide(exclude) {
  const l = posts.slice().sort((a, b) => (b.updated || b.date).localeCompare(a.updated || a.date)).filter((x) => x.slug !== exclude).slice(0, 8);
  return l.length ? `<section class="block"><div class="block-head"><h2>Latest Updates</h2></div><ul class="plain">${l.map((x) => `<li><a href="${x.url}">${esc(x.title)}</a></li>`).join('')}</ul></section>` : '';
}
function jobsBlock(limit) {
  const list = limit ? posts.slice(0, limit) : posts;
  if (!list.length) return '<div class="empty">पहली पोस्ट जल्द आ रही है।</div>';
  return ptable(list, 'Recruitment (भर्ती)', limit ? '/jobs/' : '');
}
function buildJobs() {
  writeOut('jobs/index.html', layout({
    title: 'Recruitment: सरकारी नौकरी भर्ती', desc: 'सभी ताज़ा सरकारी भर्ती एक जगह।', p: '/jobs/', active: 'jobs',
    body: `<nav class="crumbs" aria-label="breadcrumb"><a href="/">Home</a> › <span>Recruitment</span></nav>
<header class="page-head"><h1>Recruitment (भर्ती)</h1><p>सभी सरकारी भर्ती एक जगह।</p></header>
${adSlot('top')}${jobsBlock(0)}${adSlot('bottom')}`,
  }));
}

/* ---------- pages ---------- */
function buildHome() {
  const live = posts.filter((p) => !isExpired(p));
  const sorted = posts.slice().sort((a, b) => (b.updated || b.date).localeCompare(a.updated || a.date));
  const qs = [['/jobs/', '💼', 'Recruitment'], ['/updates/', '📰', 'Updates'], ['/admit-card/', '🎫', 'Admit Card'], ['/question-papers/', '🧠', 'Quiz & GK'], ...(hasOld ? [['/old-papers/', '📚', 'Old Papers']] : [])].concat(tools.map((t) => [`/tools/${t.slug}/`, t.icon || '🛠️', (t.title || t.h1).replace(/\s*\(.*?\)/g, '')]));
  const qHtml = `<nav class="qgrid${qs.length === 8 ? ' n8' : ''}" aria-label="Quick links">${qs.map(([u, i, n]) => `<a href="${u}"><span class="qi">${iconFor(u)}</span><span class="qn">${esc(n)}</span></a>`).join('')}</nav>`;
  const soon = live.filter((p) => p.lastdate && dayDiff(TODAY, p.lastdate) <= 10).sort((a, b) => dayDiff(TODAY, a.lastdate) - dayDiff(TODAY, b.lastdate)).slice(0, 8);
  const soonHtml = soon.length
    ? `<section class="block"><div class="block-head"><h2>Last Date पास है</h2></div><div class="hscroll">${soon.map((p) => {
        const left = dayDiff(TODAY, p.lastdate);
        return `<a class="urgent" href="${p.url}"><span class="urgent-days">${left === 0 ? 'आज' : left + ' दिन'}</span><strong>${esc(p.title)}</strong><small>${esc(p.org || '')}</small></a>`;
      }).join('')}</div></section>`
    : '';
  const tgBlock = (cfg.telegramUrl || cfg.whatsappUrl) ? `<section class="cta"><h2>हमारे Channel से जुड़ें</h2><p>हर नई भर्ती, प्रश्न पत्र और टेस्ट का छोटा अपडेट और लिंक सबसे पहले पाएँ।</p>${joinRow()}</section>` : '';
  const fresh = sorted.filter((p) => !isExpired(p)).slice(0, 3);
  const panel = fresh.length ? `<aside class="hero-panel" aria-label="ताज़ा भर्ती"><h2>ताज़ा भर्ती</h2>${fresh.map((p) => `<a href="${p.url}">${esc(p.title)}<small>${p.lastdate ? 'अंतिम तिथि: ' + esc(fmtDate(p.lastdate)) : esc(p.org || '')}</small></a>`).join('')}</aside>` : '';
  const body = `
<section class="banner">
  <div class="banner-in${panel ? '' : ' solo'}">
    <div>
      <span class="eyebrow">नौकरी से परीक्षा तक, हर कदम पर RojgarPitara!</span>
      <h1>सरकारी भर्ती और परीक्षा की तैयारी, <em>एक ही जगह</em></h1>
      <p>छत्तीसगढ़ और पूरे भारत की सरकारी भर्ती, Admit Card, Quiz & GK और पुराने प्रश्न पत्र, सरल हिंदी में।</p>
      <form class="hero-search" action="/search/" method="get" role="search"><input type="search" name="q" placeholder="पटवारी, रेलवे, व्यापम" aria-label="Search"><button type="submit">Search</button></form>
      <div class="hero-cta"><a href="/jobs/">ताज़ा भर्ती देखें</a><a href="/question-papers/">Mock Test दें</a></div>
    </div>
    ${panel}
  </div>
</section>
${tickerHtml('home')}
<div class="wrap-in">
${qHtml}
${adSlot('top')}
${soonHtml}
${jobsBlock(10)}
${extraBlock('admit')}
${extraBlock('update')}
${tgBlock}
${paperBlock('paper')}
${hasOld ? extraBlock('old') : ''}
${toolsBlock()}
${adSlot('bottom')}
</div>`;
  const sameAs = [cfg.telegramUrl, cfg.whatsappUrl].filter(Boolean);
  const ld = [
    {
      '@context': 'https://schema.org', '@type': 'WebSite', name: cfg.name, url: SITE + '/',
      potentialAction: { '@type': 'SearchAction', target: `${SITE}/search/?q={search_term_string}`, 'query-input': 'required name=search_term_string' },
    },
    {
      '@context': 'https://schema.org', '@type': 'Organization', name: cfg.name, url: SITE + '/',
      logo: SITE + '/assets/logo-icon.png',
      ...(sameAs.length ? { sameAs } : {}),
    },
  ];
  writeOut('index.html', layout({ title: cfg.name, desc: cfg.description, p: '/', body, ld, active: 'home' }).replace(`<title>${esc(cfg.name)}</title>`, `<title>${esc(cfg.name)} - ${esc(cfg.tagline)}</title>`));
}

// Post pages
const redirect = (to, label) => `<!doctype html><meta charset="utf-8"><link rel="canonical" href="${SITE}${to}"><meta http-equiv="refresh" content="0;url=${BASE}${to}"><a href="${BASE}${to}">${esc(label)}</a>`;
function buildPost(p) {
  const s = SEC[p.section];
  const { parts, toc } = renderMarkdown(p.body);
  let html = '';
  let h2Seen = 0;
  for (const part of parts) {
    if (part.type === 'h2') { h2Seen++; if (h2Seen === 3 && toc.length >= 4) html += adSlot('mid'); }
    html += part.html + '\n';
  }
  const tocHtml = toc.length >= 4
    ? `<nav class="toc" aria-label="In this post"><strong>इस पोस्ट में (Contents)</strong><ol>${toc.map((t) => `<li><a href="#${t.id}">${esc(t.text)}</a></li>`).join('')}</ol></nav>`
    : '';
  const quick = [];
  if (p.org) quick.push(['Department / संस्था', esc(p.org)]);
  if (p.vacancies) quick.push(['Total Posts / कुल पद', esc(p.vacancies)]);
  if (p.benefit) quick.push(['Benefit / लाभ', esc(p.benefit)]);
  if (p.lastdate) quick.push([s.kind === 'job' ? 'Last Date / अंतिम तिथि' : 'Last Date / समय सीमा', esc(fmtDate(p.lastdate))]);
  quick.push(['Last Updated', esc(fmtDate(p.updated))]);
  const quickHtml = `<dl class="quick">${quick.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`;

  const url = SITE + p.url;
  const shareText = encodeURIComponent(`${p.title} - ${url}`);
  const related = bySection(p.section).filter((x) => x.slug !== p.slug).slice(0, 4);
  const sourceHost = (() => { try { return new URL(p.source).hostname; } catch { return ''; } })();

  const official = hasOfficial(p.source);
  const body = `
<nav class="crumbs" aria-label="breadcrumb"><a href="/">Home</a> › <a href="/${s.id}/">${esc(s.name)}</a> › <span>${esc(p.title)}</span></nav>
<article class="post">
  <header>
    ${hero({
      meta: p.meta, theme: p.theme, label: CATS[p.theme], title: p.title, dept: p.org,
      dateLabel: 'अंतिम तिथि', date: p.lastdate ? fmtDate(p.lastdate) : '',
      status: isExpired(p) ? 'Closed' : dayDiff(p.date, TODAY) <= 7 ? 'New' : p.lastdate ? 'Active' : '',
    })}
    <div class="post-actions-bar"><p class="post-by" style="margin:0">📅 Published: ${esc(fmtDate(p.date))}${p.updated !== p.date ? ' · Updated: ' + esc(fmtDate(p.updated)) : ''} · ${esc(cfg.name)} Team</p>${bmBtn(p.url, p.title, CATS[p.theme] || s.name)}</div>
    <p class="post-sum">${esc(p.summary)}</p>
  </header>
  ${bannerImg(p.banner, p.title)}
  ${quickHtml}
  ${adSlot('top')}
  ${tocHtml}
  <div class="content">
${html}
  </div>
  <section class="implinks"><h2>Important Links (महत्वपूर्ण लिंक)</h2>
    ${official ? `<p class="apply-note">✅ पात्रता, तारीख और शुल्क पढ़ लिया? अब आधिकारिक वेबसाइट पर आवेदन करें।</p>
    <a class="btn btn-official btn-apply" href="${esc(p.source)}" target="_blank" rel="noopener nofollow">Apply / Official Notification ↗</a>` : ''}
    <ul>
    ${cfg.whatsappUrl ? `<li><strong>${WA_NAME}:</strong> <a href="${esc(cfg.whatsappUrl)}" target="_blank" rel="noopener">Join Now</a></li>` : ''}
    ${cfg.telegramUrl ? `<li><strong>Telegram Channel:</strong> <a href="${esc(cfg.telegramUrl)}" target="_blank" rel="noopener">Join Now</a></li>` : ''}
    <li><strong>${esc(s.name)}:</strong> <a href="/${s.id}/">View All Posts</a></li>
  </ul></section>
  <aside class="srcbox">
    <strong>स्रोत और सूचना</strong>
    <p>यह जानकारी ${official ? `आधिकारिक स्रोत (<a href="${esc(p.source)}" target="_blank" rel="noopener nofollow">${esc(sourceHost || 'आधिकारिक लिंक')}</a>)` : 'विभागीय विज्ञापन'} के आधार पर सरल भाषा में लिखी गई है। आवेदन से पहले पात्रता, तारीख और शुल्क आधिकारिक नोटिफिकेशन में दोबारा ज़रूर जाँच लें। ${esc(cfg.name)} कोई सरकारी वेबसाइट नहीं है और इसके नाम पर कोई शुल्क नहीं लिया जाता।</p>
    <p>कोई गलती दिखे तो <a href="/contact/">हमें बताएँ</a>।</p>
  </aside>
  <div class="share">
    <span>Share:</span>
    <a class="btn btn-sm btn-wa" href="https://wa.me/?text=${shareText}" target="_blank" rel="noopener">WhatsApp</a>
    <a class="btn btn-sm btn-tgs" href="https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(p.title)}" target="_blank" rel="noopener">Telegram</a>
  </div>
  ${(cfg.telegramUrl || cfg.whatsappUrl) ? `<div class="cta cta-sm"><p>नई भर्ती और टेस्ट की सूचना सबसे पहले पाएँ।</p>${joinRow()}</div>` : ''}
  ${adSlot('bottom')}
</article>
${related.length ? `${ptable(related, 'Related Posts: ' + esc(s.name))}` : ''}
${latestSide(p.slug)}`;

  const postImg = SITE + (p.banner || '/assets/og.jpg');
  const ld = [
    {
      '@context': 'https://schema.org', '@type': 'Article',
      headline: p.title.slice(0, 110), description: p.summary,
      image: [postImg],
      datePublished: p.date, dateModified: p.updated, inLanguage: 'hi-IN',
      mainEntityOfPage: url,
      author: { '@type': 'Organization', name: cfg.name, url: SITE },
      publisher: { '@type': 'Organization', name: cfg.name, url: SITE, logo: { '@type': 'ImageObject', url: SITE + '/assets/logo-icon.png' } },
    },
    {
      '@context': 'https://schema.org', '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: SITE + '/' },
        { '@type': 'ListItem', position: 2, name: s.name, item: SITE + `/${s.id}/` },
        { '@type': 'ListItem', position: 3, name: p.title, item: url },
      ],
    },
  ];

  const faqs = extractFaqs(p.body);
  if (faqs.length) {
    ld.push({
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: faqs,
    });
  }

  writeOut(`jobs/${p.slug}/index.html`, layout({ title: p.title, desc: p.summary, p: p.url, body, type: 'article', ld, active: s.id, noindex: p.draft, image: p.banner }));
  p.oldFrom.forEach((o) => writeOut(`${o}/${p.slug}/index.html`, redirect(p.url, p.title)));
}

// Student tools
function buildTools() {
  if (!tools.length) return;
  const crumbLd = (items) => ({
    '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: items.map((it, i) => ({ '@type': 'ListItem', position: i + 1, name: it[0], item: SITE + it[1] })),
  });
  const hubBody = `
<nav class="crumbs" aria-label="breadcrumb"><a href="/">Home</a> › <span>Student Tools</span></nav>
<header class="page-head"><h1>Student Tools: फ़ॉर्म भरने के फ़्री टूल</h1><p>फ़ोटो-सिग्नेचर का साइज़ बदलना, फ़ोटो से PDF बनाना, उम्र और प्रतिशत निकालना जैसे काम यहाँ मिनटों में होते हैं। सब कुछ आपके फ़ोन या कंप्यूटर के ब्राउज़र में चलता है, आपकी फ़ाइल कहीं अपलोड नहीं होती।</p></header>
${adSlot('top')}
<div class="tool-hub">${tools.map((t) => `<a href="${t.url}"><i>${iconFor(t.url)}</i><strong>${esc(t.short)}</strong><small>${esc(t.blurb)}</small><em>खोलें →</em></a>`).join('')}</div>
${adSlot('bottom')}`;
  writeOut('tools/index.html', layout({
    title: 'Student Tools', desc: 'फ़ोटो-सिग्नेचर रीसाइज़र, फ़ोटो से PDF, आयु कैलकुलेटर और प्रतिशत कैलकुलेटर: भर्ती फ़ॉर्म भरने के फ़्री टूल।',
    p: '/tools/', body: hubBody, active: 'tools', ld: [crumbLd([['Home', '/'], ['Student Tools', '/tools/']])],
  }));
  for (const t of tools) {
    const cut = t.body.indexOf('<h2>इस्तेमाल');
    const appPart = cut > 0 ? t.body.slice(0, cut) : t.body;
    const helpPart = cut > 0 ? t.body.slice(cut) : '';
    const boxAt = Math.max(0, appPart.indexOf('<div class="tool-box"'));
    const intro = appPart.slice(0, boxAt);
    const box = appPart.slice(boxAt);
    const folds = helpPart.split(/(?=<h2>)/).filter((x) => x.trim()).map((x) => x.replace(/^<h2>([\s\S]*?)<\/h2>([\s\S]*)$/, '<details class="fold"><summary>$1</summary><div>$2</div></details>')).join('');
    const switcher = `<nav class="tool-switch" aria-label="Student Tools">${tools.map((x) => `<a href="${x.url}"${x.slug === t.slug ? ' class="on" aria-current="page"' : ''}><i>${iconFor(x.url)}</i>${esc(x.short)}</a>`).join('')}</nav>`;
    const body = `
<nav class="crumbs" aria-label="breadcrumb"><a href="/">Home</a> › <a href="/tools/">Student Tools</a> › <span>${esc(t.title)}</span></nav>
${switcher}
<div class="tool-app">
  <header class="tool-hero"><span class="tool-ico">${iconFor(t.url)}</span><div><h1>${esc(t.title)}</h1><p>${esc(t.blurb)}</p></div></header>
  <p class="tool-safe">🔒 फ़्री • बिना लॉगिन • आपकी फ़ाइल कहीं अपलोड नहीं होती</p>
${box}
  ${adSlot('top')}
  <div class="tool-help">${intro}${folds}</div>
  ${adSlot('bottom')}
</div>`;
    const ld = [
      { '@context': 'https://schema.org', '@type': 'WebApplication', name: t.title, description: t.desc, url: SITE + t.url, inLanguage: 'hi-IN', applicationCategory: 'UtilitiesApplication', operatingSystem: 'Any', offers: { '@type': 'Offer', price: '0', priceCurrency: 'INR' } },
      crumbLd([['Home', '/'], ['Student Tools', '/tools/'], [t.title, t.url]]),
    ];
    writeOut(`tools/${t.slug}/index.html`, layout({
      title: t.title, desc: t.desc, p: t.url, body, ld, active: 'tools',
      extraJs: `<script src="/assets/tools.js?v=${TOOLS_V}" defer></script>`,
    }));
  }
}

// Question papers + mock tests
const multiline = (t) => t.split('\n').map(inline).join('<br>');
function buildPapers() {
  for (const [type, s] of Object.entries(PSEC)) {
    const list = paperList[type];
    if (type === 'mock') writeOut('mock-test/index.html', `<!doctype html><meta charset="utf-8"><link rel="canonical" href="${SITE}/question-papers/"><meta http-equiv="refresh" content="0;url=${BASE}/question-papers/"><a href="${BASE}/question-papers/">Quiz &amp; GK</a>`);
    const l = (type === 'paper' ? papers : list);
    const groups = `<section class="block">${l.length ? `<div class="cards">${l.map((p) => paperCard(p, p.type)).join('')}</div>` : '<div class="empty">जल्द आ रहे हैं।</div>'}</section>`;
    if (type === 'paper') writeOut(`${s.dir}/index.html`, layout({
      title: s.h1, desc: s.intro, p: `/${s.dir}/`, active: s.dir,
      body: `<nav class="crumbs" aria-label="breadcrumb"><a href="/">Home</a> › <span>${s.name}</span></nav>
<header class="page-head"><h1>${s.h1}</h1><p>${s.intro}</p></header>
${adSlot('top')}${groups}${adSlot('bottom')}`,
    }));
    for (const p of list) {
      const official = p.source && hasOfficial(p.source);
      const introHtml = p.intro ? `<div class="content">${renderMarkdown(p.intro).parts.map((x) => x.html).join('\n')}</div>` : '';
      let main;
      if (type === 'paper') {
        const qs = p.questions.map((q, i) => `<div class="qq"><p class="qt"><b>Q${i + 1}.</b> ${multiline(q.q)}${q.x ? ` <span class="exam-tag">${esc(q.x)}</span>` : ''}</p><ol class="qlist" type="A">${q.o.map((o) => `<li>${inline(o)}</li>`).join('')}</ol><details><summary>उत्तर देखें</summary><p><strong>सही उत्तर: ${'ABCDE'[q.a]}) ${inline(q.o[q.a])}</strong></p>${q.e ? `<p>${inline(q.e)}</p>` : ''}</details></div>`).join('');
        main = `${p.questions.length ? '<button id="show-all" class="btn btn-ghost" type="button" hidden>👁 सभी उत्तर दिखाओ</button>' : ''}
${introHtml}${qs}
${p.pdf || p.questions.length ? `<div class="pdf-btns">${p.pdf ? `<a class="btn btn-official" href="${esc(p.pdf)}" target="_blank" rel="noopener nofollow">📥 PDF Download / देखें</a>` : ''}${p.questions.length ? `<a class="btn btn-official" href="/mock-test/${p.slug}/">📝 अब इसी पेपर का Mock Test दो</a>` : ''}</div>` : ''}`;
      } else {
        const qs = p.questions.map((q, i) => `<fieldset class="qq" data-a="${q.a}"><p class="qt"><b>Q${i + 1}.</b> ${multiline(q.q)}${q.x ? ` <span class="exam-tag">${esc(q.x)}</span>` : ''}</p>${q.o.map((o, j) => `<label class="qo"><input type="radio" name="q${i}" value="${j}"> <span>${'ABCDE'[j]}) ${inline(o)}</span></label>`).join('')}${q.e ? `<p class="qexp" hidden>💡 ${inline(q.e)}</p>` : ''}</fieldset>`).join('');
        main = `${p.fromPaper ? `<p><a class="btn btn-ghost" href="/question-papers/${p.slug}/">📄 पेपर और उत्तर देखें</a></p>` : ''}${introHtml}
<dl class="quick"><div><dt>कुल सवाल</dt><dd>${p.questions.length}</dd></div><div><dt>समय</dt><dd>${p.duration ? p.duration + ' मिनट' : 'कोई सीमा नहीं'}</dd></div><div><dt>Negative Marking</dt><dd>${p.negative || 'नहीं'}</dd></div></dl>
<form id="quiz" data-min="${p.duration}" data-neg="${p.negative}">
<button id="q-start" class="btn btn-official" type="button" hidden>▶ Test शुरू करो</button>
<noscript><p>Mock Test के लिए JavaScript चालू करें।</p></noscript>
<div id="q-area" hidden><div id="q-timer" class="qtimer" hidden></div>${qs}
<div id="q-result" class="qresult" hidden></div>
<button id="q-submit" class="btn btn-official" type="submit">✅ Submit करो</button>
<button id="q-again" class="btn btn-official" type="button" hidden>🔁 दोबारा दो</button></div>
</form>`;
      }
      const url = SITE + p.url;
      const postImg = SITE + (p.banner || '/assets/og.jpg');
      const ld = [
        {
          '@context': 'https://schema.org', '@type': 'Article',
          headline: p.title.slice(0, 110), description: p.summary,
          image: [postImg], datePublished: p.date, dateModified: p.date, inLanguage: 'hi-IN',
          mainEntityOfPage: url,
          author: { '@type': 'Organization', name: cfg.name, url: SITE },
          publisher: { '@type': 'Organization', name: cfg.name, url: SITE, logo: { '@type': 'ImageObject', url: SITE + '/assets/logo-icon.png' } },
        },
        {
          '@context': 'https://schema.org', '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Home', item: SITE + '/' },
            { '@type': 'ListItem', position: 2, name: s.name, item: SITE + `/${s.dir}/` },
            { '@type': 'ListItem', position: 3, name: p.title, item: url },
          ],
        },
      ];
      const hasMath = /\$[^$]+\$/.test(JSON.stringify([p.intro, p.questions]));
      const katexHead = `<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css">`;
      const katexJs = `<script defer src="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.js"></script><script defer src="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/contrib/auto-render.min.js" onload="renderMathInElement(document.body,{delimiters:[{left:'$$',right:'$$',display:true},{left:'$',right:'$',display:false}],throwOnError:false});"></script>`;
      writeOut(`${s.dir}/${p.slug}/index.html`, layout({
        title: type === 'mock' && p.fromPaper ? `${p.title} - Test` : p.title,
        desc: p.summary, p: p.url, active: s.dir, type: 'article', ld, image: p.banner, noindex: p.draft || !!p.fromPaper,
        extraHead: hasMath ? katexHead : '',
        extraJs: (type === 'mock' ? `<script src="/assets/quiz.js?v=${QUIZ_V}" defer></script>` : '') + (hasMath ? katexJs : ''),
        body: `<nav class="crumbs" aria-label="breadcrumb"><a href="/">Home</a> › <a href="/${s.dir}/">${s.name}</a> › <span>${esc(p.title)}</span></nav>
<article class="post">
<header>${hero({ meta: p.meta, theme: themeOf(p.meta.category, 'mock-test'), label: CATS[themeOf(p.meta.category, 'mock-test')], title: p.title, dept: p.exam })}<div class="post-actions-bar"><p class="post-sum" style="margin:0">${esc(p.summary)}</p>${bmBtn(p.url, p.title, s.name)}</div></header>
${bannerImg(p.banner, p.title)}
${adSlot('top')}
${main}
${official ? `<p><a href="${esc(p.source)}" target="_blank" rel="noopener nofollow">आधिकारिक स्रोत ↗</a></p>` : ''}
<div class="share"><span>Share:</span><a class="btn btn-sm btn-wa" href="https://wa.me/?text=${encodeURIComponent(p.title + ' - ' + url)}" target="_blank" rel="noopener">WhatsApp</a><a class="btn btn-sm btn-tgs" href="https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(p.title)}" target="_blank" rel="noopener">Telegram</a></div>
${adSlot('bottom')}
</article>`,
      }));
    }
  }
}

// Admit card aur purane paper
const PDFV = hashFile(path.join(ROOT, 'assets', 'pdfview.js'));
function pdfBox(pdf) {
  const drive = pdf.match(/^https:\/\/drive\.google\.com\/file\/d\/([\w-]+)/);
  const local = pdf.startsWith('/pdfs/');
  const btns = `<div class="pdf-btns"><a class="btn" href="${esc(pdf)}"${local ? ' download' : ' target="_blank" rel="noopener nofollow"'}>📥 PDF Download</a><a class="btn btn-ghost" href="${esc(pdf)}" target="_blank" rel="noopener nofollow">↗ अलग से खोलें</a></div>`;
  if (drive) return `${btns}<iframe class="pdf-frame" src="https://drive.google.com/file/d/${drive[1]}/preview" title="PDF" loading="lazy"></iframe>`;
  return local ? `${btns}<div id="pdfview" data-pdf="${BASE}${pdf}" aria-label="PDF"><p class="muted">PDF खुल रही है…</p></div>` : btns;
}
function buildExtra() {
  for (const [kind, x] of Object.entries(EXTRA)) {
    const l = extra[kind];
    const groups = `<section class="block">${l.length ? `<div class="cards">${l.map((p) => extraCard(p, kind)).join('')}</div>` : '<div class="empty">जल्द आ रहे हैं।</div>'}</section>`;
    const cats = kind === 'update' ? [...new Set(l.map((p) => p.category).filter(Boolean))] : [];
    const chips = cats.length > 1 ? `<div class="cat-chips" id="cat-chips" hidden><button type="button" class="on" data-c="">सभी</button>${cats.map((c) => `<button type="button" data-c="${esc(c)}">${esc(c)}</button>`).join('')}</div>` : '';
    writeOut(`${x.dir}/index.html`, layout({
      noindex: kind === 'old' && !l.length,
      title: x.h1, desc: x.intro, p: `/${x.dir}/`, active: x.dir,
      body: `<nav class="crumbs" aria-label="breadcrumb"><a href="/">Home</a> › <span>${x.name}</span></nav>
<header class="page-head"><h1>${x.h1}</h1><p>${x.intro}</p></header>
${adSlot('top')}${chips}${groups}${adSlot('bottom')}`,
    }));
    for (const p of extra[kind]) {
      const url = SITE + p.url;
      const postImg = SITE + (p.banner || '/assets/og.jpg');
      const ld = [
        {
          '@context': 'https://schema.org', '@type': 'Article',
          headline: p.title.slice(0, 110), description: p.summary,
          image: [postImg], datePublished: p.date, dateModified: p.updated, inLanguage: 'hi-IN',
          mainEntityOfPage: url,
          author: { '@type': 'Organization', name: cfg.name, url: SITE },
          publisher: { '@type': 'Organization', name: cfg.name, url: SITE, logo: { '@type': 'ImageObject', url: SITE + '/assets/logo-icon.png' } },
        },
        {
          '@context': 'https://schema.org', '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Home', item: SITE + '/' },
            { '@type': 'ListItem', position: 2, name: x.name, item: SITE + `/${x.dir}/` },
            { '@type': 'ListItem', position: 3, name: p.title, item: url },
          ],
        },
      ];
      const faqs = extractFaqs(p.body);
      if (faqs.length) ld.push({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faqs });

      const content = p.body.trim() ? `<div class="content">${renderMarkdown(p.body).parts.map((v) => v.html).join('\n')}</div>` : '';
      const facts = [['विभाग', p.org], ['परीक्षा', p.exam], ['साल', p.year], ['परीक्षा तिथि', examDay(p.examdate)]].filter((f) => f[1]);
      const dl = facts.length ? `<dl class="quick">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>` : '';
      const theme = themeOf(p.meta.category, kind === 'admit' ? 'admit-card' : 'default');
      const upd = kind === 'update';
      const head = hero({
        meta: p.meta, theme, label: upd ? p.category || 'Update' : CATS[theme] || 'Old Paper', title: p.title, dept: p.org || p.exam,
        dateLabel: 'परीक्षा तिथि', date: kind === 'admit' ? examDay(p.examdate) : '', status: kind === 'admit' && p.link ? 'Out Now' : '',
      });
      const action = upd ? `${p.link ? `<p><a class="btn btn-official" href="${esc(p.link)}" target="_blank" rel="noopener nofollow">${theme === 'result' ? '🏆 Result देखें' : '🔗 लिंक खोलें'} ↗</a></p>` : ''}${p.pdf ? pdfBox(p.pdf) : ''}` : kind === 'old' ? pdfBox(p.pdf) : p.link ? `<p><a class="btn btn-official" href="${esc(p.link)}" target="_blank" rel="noopener nofollow">🎫 Admit Card Download करें ↗</a></p>` : '';
      writeOut(`${x.dir}/${p.slug}/index.html`, layout({
        title: p.title, desc: p.summary, p: p.url, active: x.dir, type: 'article', ld, image: p.banner, noindex: p.draft,
        extraJs: kind !== 'admit' && p.pdf.startsWith('/pdfs/') ? `<script src="/assets/pdfview.js?v=${PDFV}" type="module"></script>` : '',
        body: `<nav class="crumbs" aria-label="breadcrumb"><a href="/">Home</a> › <a href="/${x.dir}/">${x.name}</a> › <span>${esc(p.title)}</span></nav>
<article class="post">
<header>${head}<div class="post-actions-bar"><p class="post-sum" style="margin:0">${esc(p.summary)}</p>${bmBtn(p.url, p.title, x.name)}</div></header>
${bannerImg(p.banner, p.title)}
${adSlot('top')}
${dl}
${content}
${action}
${p.source && hasOfficial(p.source) ? `<p><a href="${esc(p.source)}" target="_blank" rel="noopener nofollow">आधिकारिक स्रोत ↗</a></p>` : ''}
<div class="share"><span>Share:</span><a class="btn btn-sm btn-wa" href="https://wa.me/?text=${encodeURIComponent(p.title + ' - ' + url)}" target="_blank" rel="noopener">WhatsApp</a><a class="btn btn-sm btn-tgs" href="https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(p.title)}" target="_blank" rel="noopener">Telegram</a></div>
${adSlot('bottom')}
</article>`,
      }));
    }
  }
}

// Static pages
const staticPages = [];
function buildStaticPages() {
  const dir = path.join(ROOT, 'content', 'pages');
  for (const file of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
    if (!file.endsWith('.md')) continue;
    const slug = file.replace(/\.md$/, '');
    let raw = fs.readFileSync(path.join(dir, file), 'utf8');
    raw = raw.replace(/\{\{SITE\}\}/g, cfg.name).replace(/\{\{DOMAIN\}\}/g, cfg.domain).replace(/\{\{EMAIL\}\}/g, cfg.contactEmail)
      .replace(/\{\{UPDATED\}\}/g, fmtDate(TODAY)).replace(/\{\{TELEGRAM\}\}/g, cfg.telegramUrl || '').replace(/\{\{UPDATED_EN\}\}/g, new Date(TODAY + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }));
    const { meta, body } = parseFM(raw);
    const { parts } = renderMarkdown(body);
    const p = `/${slug}/`;
    staticPages.push(p);
    const html = `<nav class="crumbs" aria-label="breadcrumb"><a href="/">Home</a> › <span>${esc(meta.title)}</span></nav>
<article class="post page"><h1>${esc(meta.title)}</h1><div class="content">${parts.map((x) => x.html).join('\n')}</div></article>`;
    writeOut(`${slug}/index.html`, layout({ title: meta.title, desc: meta.desc || meta.title, p, body: html, lang: meta.lang === 'en' ? 'en' : 'hi' }));
  }
}

function buildSaved() {
  const body = `
<nav class="crumbs" aria-label="breadcrumb"><a href="/">Home</a> › <span>Saved Posts</span></nav>
<header class="page-head"><h1>⭐ Saved Posts</h1><p>आपकी सेव की गई भर्तियाँ, एडमिट कार्ड और मॉक टेस्ट यहाँ दिखेंगे (इसी डिवाइस में सेव रहते हैं)।</p></header>
<div id="saved-list" class="cards"></div>`;
  writeOut('saved/index.html', layout({ title: 'Saved Posts', desc: 'आपकी सेव की गई पोस्ट', p: '/saved/', body, noindex: true }));
}

function buildSearch() {
  const body = `
<nav class="crumbs" aria-label="breadcrumb"><a href="/">Home</a> › <span>Search</span></nav>
<header class="page-head"><h1>Search</h1></header>
<form class="hero-search" action="/search/" method="get" role="search"><input id="q" type="search" name="q" placeholder="भर्ती, परीक्षा या पेपर का नाम लिखें" aria-label="Search" autofocus><button type="submit">Search</button></form>
<p id="search-status" class="muted"></p>
<div id="results" class="cards"></div>
<noscript><p>खोज के लिए JavaScript चालू करें, या ऊपर के मेन्यू से सेक्शन खोलें।</p></noscript>`;
  writeOut('search/index.html', layout({ title: 'Search', desc: `${cfg.name} पर भर्ती, प्रश्न पत्र और मॉक टेस्ट खोजें।`, p: '/search/', body, noindex: true }));
}

function build404() {
  const body = `<div class="page-head"><h1>Page Not Found (404)</h1><p>यह लिंक गलत है या पोस्ट हटा दी गई है। नीचे से सही सेक्शन खोलें।</p></div>
<div class="hero-links">${NAV.map(([, dir, name]) => `<a class="pill pill-job" href="/${dir}/">${esc(name)}</a>`).join(' ')}</div>`;
  writeOut('404.html', layout({ title: 'Page Not Found', desc: 'Page Not Found', p: '/404/', body, noindex: true }));
}

function buildFeeds() {
  const urls = [
    { loc: '/', lastmod: posts[0] ? posts[0].updated : TODAY },
    { loc: '/jobs/', lastmod: posts[0] ? posts[0].updated : TODAY },
    ...posts.filter((p) => !p.draft).map((p) => ({ loc: p.url, lastmod: p.updated })),
    { loc: '/question-papers/', lastmod: (papers[0] || {}).date || TODAY },
    ...papers.filter((p) => !p.draft).map((p) => ({ loc: p.url, lastmod: p.date })),
    ...Object.entries(EXTRA).filter(([k]) => k !== 'old' || hasOld).flatMap(([k, x]) => [{ loc: `/${x.dir}/`, lastmod: (extra[k][0] || {}).updated || TODAY }, ...extra[k].filter((p) => !p.draft).map((p) => ({ loc: p.url, lastmod: p.updated }))]),
    ...(tools.length ? [{ loc: '/tools/' }, ...tools.map((t) => ({ loc: t.url }))] : []),
    ...staticPages.map((u) => ({ loc: u })),
  ];
  writeOut('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `<url><loc>${SITE}${u.loc}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}</url>`).join('\n')}\n</urlset>\n`);
  writeOut('robots.txt', `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`);
  if (ADS) writeOut('ads.txt', `google.com, ${cfg.adsense.client.replace(/^ca-/, '')}, DIRECT, f08c47fec0942fa0\n`);

  const pub = posts.filter((p) => !p.draft);
  writeOut('search-index.json', JSON.stringify([
    ...pub.map((p) => ({ t: p.title, u: p.url, s: SEC[p.section].short, k: SEC[p.section].kind, d: p.updated, x: [p.org, p.summary, p.benefit].filter(Boolean).join(' ') })),
    ...papers.filter((p) => !p.draft).map((p) => ({ t: p.title, u: p.url, s: PSEC[p.type].name, k: 'job', d: p.date, x: [p.exam, p.year, p.summary].filter(Boolean).join(' ') })),
    ...Object.entries(EXTRA).flatMap(([k, x]) => extra[k].filter((p) => !p.draft).map((p) => ({ t: p.title, u: p.url, s: x.name, k: 'job', d: p.updated, x: [p.org, p.exam, p.year, p.summary].filter(Boolean).join(' ') }))),
    ...tools.map((t) => ({ t: t.title, u: t.url, s: 'Tool', k: 'tool', d: TODAY, x: t.blurb })),
  ]));
  const paperFeed = [...paperList.paper, ...paperList.mock].filter((p) => !p.draft && !p.fromPaper).map((p) => {
    const kind = p.url.startsWith('/mock-test/') ? 'mock' : 'paper';
    return { banner: p.banner, theme: themeOf(p.meta.category, 'mock-test'), key: `${kind}:${p.slug}`, slug: p.slug, kind, title: p.title, sectionName: PSEC[kind].name, url: p.url, date: p.date, updated: p.date, exam: p.exam, year: p.year, questions: p.questions.length, duration: p.duration, hasMock: kind === 'paper' && p.questions.length > 0 };
  });
  writeOut('posts.json', JSON.stringify(pub.map((p) => ({
    key: p.slug,
    kind: 'job',
    slug: p.slug,
    title: p.title,
    section: p.section,
    sectionName: SEC[p.section].name,
    url: p.url,
    date: p.date,
    updated: p.updated,
    lastdate: p.lastdate || null,
    org: p.org || '',
    vacancies: p.vacancies || '',
    benefit: p.benefit || '',
    summary: p.summary || '',
    theme: p.theme,
    banner: p.banner
  })).concat(paperFeed, Object.entries(EXTRA).flatMap(([kind, x]) => extra[kind].filter((p) => !p.draft).map((p) => ({ banner: p.banner, theme: themeOf(p.meta.category, kind === 'admit' ? 'admit-card' : kind === 'update' ? 'update' : 'default'), category: p.category, key: `${kind}:${p.slug}`, slug: p.slug, kind, title: p.title, sectionName: x.name, url: p.url, date: p.date, updated: p.updated, org: p.org, exam: p.exam, year: p.year, examdate: p.examdate, summary: p.summary }))))));
}

function buildAdmin() {
  copyDir(path.join(ROOT, 'admin'), path.join(OUT, 'admin'));
  for (const t of ['question-paper', 'admit-card', 'old-paper', 'update']) fs.copyFileSync(path.join(ROOT, 'content', '_templates', `${t}-template.md`), path.join(OUT, 'admin', `${t}-template.md`));
  const av = hashFile(path.join(ROOT, 'admin', 'admin.js'));
  const ah = path.join(OUT, 'admin', 'index.html');
  fs.writeFileSync(ah, fs.readFileSync(ah, 'utf8').replace('/admin/admin.js', `/admin/admin.js?v=${av}`).replace('/assets/style.css', `/assets/style.css?v=${CSS_V}`).replace('/assets/quiz-parse.js', `/assets/quiz-parse.js?v=${hashFile(path.join(ROOT, 'assets', 'quiz-parse.js'))}`));
  const conf = { supabaseUrl: cfg.supabase.url, supabaseAnonKey: cfg.supabase.anonKey, siteUrl: SITE };
  conf.telegramUrl = cfg.telegramUrl || '';
  conf.whatsappUrl = cfg.whatsappUrl || '';
  conf.floatingButtons = cfg.floatingButtons !== false;
  conf.oneSignalAppId = cfg.oneSignalAppId || '';
  conf.contactEmail = cfg.contactEmail || '';
  conf.footerSite = cfg.footerSite || '';
  conf.footerNote = cfg.footerNote || '';
  conf.adsense = cfg.adsense || {};
  conf.sections = SECTIONS.map((s) => ({ id: s.id, name: s.name, kind: s.kind }));
  if (PREVIEW) conf.demo = true;
  writeOut('admin/config.js', `window.RP_CONFIG=${JSON.stringify(conf)};\n`);
}

/* ---------- run ---------- */
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
copyDir(path.join(ROOT, 'assets'), path.join(OUT, 'assets'));
if (fs.existsSync(path.join(ROOT, 'static'))) copyDir(path.join(ROOT, 'static'), OUT);

if (!errors.length) {
  buildHome();
  OLD_SECTIONS.forEach((o) => writeOut(`${o}/index.html`, redirect('/jobs/', 'Recruitment')));
  buildJobs();
  posts.forEach(buildPost);
  buildPapers();
  buildExtra();
  buildTools();
  buildStaticPages();
  buildSearch();
  buildSaved();
  build404();
  buildFeeds();
  buildAdmin();
}

if (PREVIEW && !errors.length) {
  const walk = (dir, depth) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { walk(p, depth + 1); continue; }
      const prefix = depth ? '../'.repeat(depth) : './';
      if (e.name.endsWith('.html')) {
        const html = fs.readFileSync(p, 'utf8').replace(/\b(href|src|action)="\/(?!\/)([^"]*)"/g, (m, attr, rest) => {
          const mm = /^([^?#]*)(.*)$/.exec(rest);
          let pp = mm[1];
          if (pp === '' || pp.endsWith('/')) pp += 'index.html';
          return `${attr}="${prefix}${pp}${mm[2]}"`;
        });
        fs.writeFileSync(p, html);
      } else if (e.name === 'app.js') {
        fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace("fetch('/search-index.json')", "fetch(new URL('../search-index.json', location.href).href)"));
      }
    }
  };
  walk(OUT, 0);
}

if (/CHANGE_ME/.test(cfg.contactEmail)) warnings.push('site.config.json में contactEmail अभी CHANGE_ME है। असली ईमेल डालो (Contact और Privacy पेज में दिखेगा)।');
if (!cfg.whatsappUrl) warnings.push('site.config.json में whatsappUrl खाली है, इसलिए WhatsApp Channel बटन साइट पर नहीं दिखेंगे।');
if (!cfg.telegramUrl) warnings.push('site.config.json में telegramUrl खाली है, इसलिए Telegram बटन साइट पर नहीं दिखेंगे।');

if (warnings.length) { console.log('\n⚠️  चेतावनियाँ:'); warnings.forEach((w) => console.log('  - ' + w)); }
if (errors.length) {
  console.error('\n❌ गलतियाँ (इन्हें ठीक करो, तब साइट बनेगी):');
  errors.forEach((e) => console.error('  - ' + e));
  process.exit(1);
}
console.log(`\n✅ बन गया: ${posts.length} पोस्ट, ${SECTIONS.length} सेक्शन -> ${path.relative(process.cwd(), OUT) || '.'}${DRAFTS ? '  (drafts शामिल)' : ''}`);
