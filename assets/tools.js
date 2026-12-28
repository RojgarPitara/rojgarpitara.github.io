/* Student tools. Everything runs inside the visitor's browser: no file is ever uploaded. */
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var fmtKB = function (b) { return b >= 1048576 ? (b / 1048576).toFixed(2) + ' MB' : (b / 1024).toFixed(1) + ' KB'; };

  function say(el, text, kind) {
    if (!el) return;
    el.innerHTML = '';
    if (!text) return;
    var d = document.createElement('div');
    d.className = 'msg ' + (kind || 'info');
    d.textContent = text;
    el.appendChild(d);
  }
  function loadImage(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error('"' + file.name + '" इमेज की तरह नहीं खुल पाई। JPG या PNG फ़ाइल चुनें (iPhone की HEIC फ़ोटो पहले JPG में बदलें)।'));
      };
      img.src = url;
    });
  }
  function toBlob(canvas, type, q) {
    return new Promise(function (resolve) { canvas.toBlob(resolve, type, q); });
  }
  function newCanvas(w, h) {
    var c = document.createElement('canvas');
    c.width = w; c.height = h;
    var ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    return { c: c, ctx: ctx };
  }
  function downloadLink(blob, name, label) {
    var a = document.createElement('a');
    a.className = 'btn';
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.textContent = label;
    return a;
  }

  /* ---------------- 1) Photo / signature resizer ---------------- */
  function initPhoto(root) {
    var file = $('[name=file]', root), w = $('[name=w]', root), h = $('[name=h]', root), kb = $('[name=kb]', root);
    var go = $('[data-go]', root), out = $('[data-out]', root), msg = $('[data-msg]', root);
    var lastUrl = null;

    $$('[data-preset]', root).forEach(function (b) {
      b.addEventListener('click', function () {
        var p = b.getAttribute('data-preset').split(',');
        w.value = p[0] || ''; h.value = p[1] || ''; kb.value = p[2] || '';
      });
    });

    function draw(img, tw, th, exact) {
      var o = newCanvas(tw, th);
      if (exact) {
        var scale = Math.max(tw / img.width, th / img.height);
        var sw = tw / scale, sh = th / scale;
        o.ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, 0, 0, tw, th);
      } else {
        o.ctx.drawImage(img, 0, 0, tw, th);
      }
      return o.c;
    }
    // highest JPEG quality that still fits under maxBytes
    async function fit(canvas, maxBytes) {
      var hiBlob = await toBlob(canvas, 'image/jpeg', 0.95);
      if (hiBlob.size <= maxBytes) return { blob: hiBlob, ok: true };
      var lo = 0.05, hi = 0.95;
      var best = await toBlob(canvas, 'image/jpeg', lo);
      if (best.size > maxBytes) return { blob: best, ok: false };
      for (var i = 0; i < 7; i++) {
        var mid = (lo + hi) / 2;
        var b = await toBlob(canvas, 'image/jpeg', mid);
        if (b.size <= maxBytes) { best = b; lo = mid; } else { hi = mid; }
      }
      return { blob: best, ok: true };
    }

    go.addEventListener('click', async function () {
      out.innerHTML = '';
      var f = file.files && file.files[0];
      if (!f) { say(msg, 'पहले ऊपर से फ़ोटो चुनें।', 'err'); return; }
      var W = parseInt(w.value, 10) || 0, H = parseInt(h.value, 10) || 0;
      var maxBytes = (parseFloat(kb.value) || 0) * 1024;
      if (W > 6000 || H > 6000) { say(msg, 'चौड़ाई/ऊँचाई 6000 px से ज़्यादा नहीं रखें।', 'err'); return; }
      go.disabled = true;
      say(msg, 'बना रहा हूँ…', 'info');
      try {
        var img = await loadImage(f);
        var exact = W > 0 && H > 0;
        var tw, th;
        if (exact) { tw = W; th = H; }
        else if (W) { tw = W; th = Math.max(1, Math.round(img.height * W / img.width)); }
        else if (H) { th = H; tw = Math.max(1, Math.round(img.width * H / img.height)); }
        else { tw = img.width; th = img.height; }

        var result;
        if (!maxBytes) {
          result = { blob: await toBlob(draw(img, tw, th, exact), 'image/jpeg', 0.92), ok: true };
        } else {
          var factor = 1, tries = 0;
          for (;;) {
            var cw = Math.max(1, Math.round(tw * factor)), ch = Math.max(1, Math.round(th * factor));
            result = await fit(draw(img, cw, ch, exact), maxBytes);
            if (result.ok || exact || tries >= 8) { tw = cw; th = ch; break; }
            factor *= 0.85; tries++;
          }
        }
        if (!result.ok) {
          say(msg, 'इतने छोटे साइज़ में इस नाप की फ़ोटो नहीं बन पा रही। KB की सीमा थोड़ी बढ़ाएँ या नाप (px) घटाएँ।', 'err');
        } else {
          if (lastUrl) URL.revokeObjectURL(lastUrl);
          var url = URL.createObjectURL(result.blob); lastUrl = url;
          say(msg, 'तैयार: ' + tw + ' × ' + th + ' px, साइज़ ' + fmtKB(result.blob.size) + (maxBytes ? ' (सीमा ' + fmtKB(maxBytes) + ')' : ''), 'ok');
          var pv = document.createElement('img');
          pv.src = url; pv.alt = 'तैयार फ़ोटो का प्रीव्यू'; pv.className = 'tool-preview';
          out.appendChild(pv);
          out.appendChild(downloadLink(result.blob, 'rojgarpitara-photo.jpg', '⬇ Download JPG'));
        }
      } catch (e) {
        say(msg, e.message || 'कुछ गड़बड़ हो गई। दोबारा कोशिश करें।', 'err');
      }
      go.disabled = false;
    });
  }

  /* ---------------- 2) Image -> PDF ---------------- */
  function pad10(n) { var s = String(n); while (s.length < 10) s = '0' + s; return s; }
  function buildPdf(pages) {
    var enc = new TextEncoder(), chunks = [], len = 0, offsets = [];
    function push(x) { if (typeof x === 'string') x = enc.encode(x); chunks.push(x); len += x.length; }
    function obj(id, fn) { offsets[id] = len; push(id + ' 0 obj\n'); fn(); push('endobj\n'); }
    var n = pages.length, total = 2 + 3 * n;
    push(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
    obj(1, function () { push('<< /Type /Catalog /Pages 2 0 R >>\n'); });
    var kids = [];
    for (var i = 0; i < n; i++) kids.push((3 + 3 * i) + ' 0 R');
    obj(2, function () { push('<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + n + ' >>\n'); });
    pages.forEach(function (p, i) {
      var pid = 3 + 3 * i, cid = 4 + 3 * i, iid = 5 + 3 * i;
      var land = p.w > p.h, PW = land ? 842 : 595, PH = land ? 595 : 842, m = 24;
      var s = Math.min((PW - 2 * m) / p.w, (PH - 2 * m) / p.h);
      var dw = p.w * s, dh = p.h * s, x = (PW - dw) / 2, y = (PH - dh) / 2;
      var content = 'q ' + dw.toFixed(2) + ' 0 0 ' + dh.toFixed(2) + ' ' + x.toFixed(2) + ' ' + y.toFixed(2) + ' cm /Im0 Do Q';
      obj(pid, function () {
        push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + PW + ' ' + PH + '] /Resources << /XObject << /Im0 ' + iid + ' 0 R >> >> /Contents ' + cid + ' 0 R >>\n');
      });
      obj(cid, function () { push('<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream\n'); });
      obj(iid, function () {
        push('<< /Type /XObject /Subtype /Image /Width ' + p.w + ' /Height ' + p.h + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + p.jpeg.length + ' >>\nstream\n');
        push(p.jpeg);
        push('\nendstream\n');
      });
    });
    var xref = len;
    push('xref\n0 ' + (total + 1) + '\n0000000000 65535 f \n');
    for (var k = 1; k <= total; k++) push(pad10(offsets[k]) + ' 00000 n \n');
    push('trailer\n<< /Size ' + (total + 1) + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
    return new Blob(chunks, { type: 'application/pdf' });
  }

  function initPdf(root) {
    var file = $('[name=file]', root), qSel = $('[name=q]', root);
    var list = $('[data-list]', root), go = $('[data-go]', root), out = $('[data-out]', root), msg = $('[data-msg]', root);
    var addBtn = $('[data-add]', root), cam = $('[data-cam]', root), count = $('[data-count]', root), clr = $('[data-clear]', root);
    var items = [], lastUrl = null;

    function freeAll() { items.forEach(function (it) { if (it.url) URL.revokeObjectURL(it.url); }); }
    function render() {
      list.innerHTML = '';
      if (count) count.textContent = items.length ? 'चुनी गई फ़ोटो: ' + items.length + ' (हर फ़ोटो = एक पेज)' : '';
      if (clr) clr.hidden = !items.length;
      if (addBtn) addBtn.hidden = !items.length;
      items.forEach(function (it, i) {
        var row = document.createElement('div');
        row.className = 'admin-row pdf-row';
        var th = document.createElement('img');
        th.className = 'pdf-thumb'; th.alt = ''; th.src = it.url;
        row.appendChild(th);
        var t = document.createElement('div');
        t.className = 't';
        t.innerHTML = '<strong></strong><small></small>';
        $('strong', t).textContent = (i + 1) + '. ' + it.name;
        $('small', t).textContent = fmtKB(it.size);
        row.appendChild(t);
        var box = document.createElement('div');
        box.className = 'row-btns';
        [['↑', -1], ['↓', 1], ['✕', 0]].forEach(function (a) {
          var b = document.createElement('button');
          b.type = 'button'; b.className = 'btn btn-sm btn-ghost';
          b.textContent = a[0];
          b.setAttribute('aria-label', a[1] < 0 ? 'ऊपर' : a[1] > 0 ? 'नीचे' : 'हटाएँ');
          b.addEventListener('click', function () {
            if (a[1] === 0) { URL.revokeObjectURL(items[i].url); items.splice(i, 1); }
            else { var j = i + a[1]; if (j < 0 || j >= items.length) return; var tmp = items[i]; items[i] = items[j]; items[j] = tmp; }
            render();
          });
          box.appendChild(b);
        });
        row.appendChild(box);
        list.appendChild(row);
      });
    }
    // Photo chunte hi uska poora data memory me le lete hain, taaki phone ka picker baad me file band kar de to bhi PDF bane.
    async function addFiles(fl) {
      var arr = Array.prototype.slice.call(fl || []);
      if (!arr.length) return;
      say(msg, 'फ़ोटो जोड़ रहा हूँ…', 'info');
      var bad = 0;
      for (var k = 0; k < arr.length; k++) {
        var f = arr[k];
        try {
          var buf = await f.arrayBuffer();
          var blob = new Blob([buf], { type: f.type || 'image/jpeg' });
          var name = f.name || ('photo-' + (items.length + 1) + '.jpg');
          blob.name = name;
          items.push({ file: blob, name: name, size: blob.size, url: URL.createObjectURL(blob) });
        } catch (e) { bad++; }
      }
      say(msg, bad ? bad + ' फ़ोटो नहीं खुल पाई। दोबारा चुनकर देखें।' : '', bad ? 'err' : 'info');
      render();
    }
    file.addEventListener('change', function () { var fl = Array.prototype.slice.call(file.files); file.value = ''; addFiles(fl); });
    if (cam) cam.addEventListener('change', function () { var fl = Array.prototype.slice.call(cam.files); cam.value = ''; addFiles(fl); });
    if (addBtn) addBtn.addEventListener('click', function () { file.click(); });
    if (clr) clr.addEventListener('click', function () { freeAll(); items = []; out.innerHTML = ''; say(msg, ''); render(); });
    go.addEventListener('click', async function () {
      out.innerHTML = '';
      if (!items.length) { say(msg, 'पहले एक या ज़्यादा फ़ोटो चुनें।', 'err'); return; }
      go.disabled = true;
      try {
        var q = parseFloat(qSel.value) || 0.8, pages = [];
        for (var i = 0; i < items.length; i++) {
          say(msg, 'PDF बना रहा हूँ… फ़ोटो ' + (i + 1) + ' / ' + items.length, 'info');
          var img = await loadImage(items[i].file);
          var maxSide = 2000, sc = Math.min(1, maxSide / Math.max(img.width, img.height));
          var w = Math.max(1, Math.round(img.width * sc)), h = Math.max(1, Math.round(img.height * sc));
          var o = newCanvas(w, h);
          o.ctx.drawImage(img, 0, 0, w, h);
          var blob = await toBlob(o.c, 'image/jpeg', q);
          pages.push({ jpeg: new Uint8Array(await blob.arrayBuffer()), w: w, h: h });
          o.c.width = o.c.height = 1; // memory free
        }
        var pdf = buildPdf(pages);
        if (lastUrl) URL.revokeObjectURL(lastUrl);
        say(msg, 'तैयार: ' + pages.length + ' पेज की एक PDF, साइज़ ' + fmtKB(pdf.size), 'ok');
        var a = downloadLink(pdf, 'rojgarpitara-documents.pdf', '⬇ Download PDF (' + pages.length + ' pages)');
        lastUrl = a.href;
        out.appendChild(a);
      } catch (e) {
        say(msg, e.message || 'कुछ गड़बड़ हो गई। दोबारा कोशिश करें।', 'err');
      }
      go.disabled = false;
    });
    render();
  }

  /* ---------------- 3) Age calculator ---------------- */
  function toDate(v) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || '');
    return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
  }
  function ymd(from, to) {
    // n mahine baad wali tareekh; us mahine me wo din na ho (31 ya 29 Feb) to agle mahine ki 1
    function after(n) {
      var x = new Date(from.getFullYear(), from.getMonth() + n, from.getDate());
      return x.getDate() === from.getDate() ? x : new Date(x.getFullYear(), x.getMonth(), 1);
    }
    var n = (to.getFullYear() - from.getFullYear()) * 12 + to.getMonth() - from.getMonth();
    if (after(n) > to) n--;
    return { y: Math.floor(n / 12), m: n % 12, d: Math.round((to - after(n)) / 86400000) };
  }
  function iso(d) {
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }
  function initAge(root) {
    var dob = $('[name=dob]', root), on = $('[name=on]', root), min = $('[name=min]', root), max = $('[name=max]', root), rel = $('[name=rel]', root);
    var out = $('[data-out]', root);
    on.value = iso(new Date());
    function calc() {
      var a = toDate(dob.value), b = toDate(on.value);
      if (!a || !b) { out.innerHTML = ''; return; }
      if (a > b) { say(out, 'जन्मतिथि, गणना की तारीख से बाद की नहीं हो सकती।', 'err'); return; }
      var r = ymd(a, b), days = Math.round((b - a) / 86400000);
      var html = '<div class="age-big">' + r.y + ' वर्ष ' + r.m + ' माह ' + r.d + ' दिन</div><p class="muted">कुल ' + days.toLocaleString('en-IN') + ' दिन</p>';
      var mn = parseFloat(min.value), mx = parseFloat(max.value), rl = parseFloat(rel.value) || 0;
      if (!isNaN(mn) || !isNaN(mx)) {
        var okMin = isNaN(mn) || r.y >= mn;
        var lim = isNaN(mx) ? Infinity : mx + rl;
        var okMax = r.y < lim || (r.y === lim && r.m === 0 && r.d === 0);
        var ok = okMin && okMax;
        var why = !okMin ? 'आयु न्यूनतम सीमा (' + mn + ' वर्ष) से कम है।' : !okMax ? 'आयु अधिकतम सीमा (' + lim + ' वर्ष' + (rl ? ', छूट मिलाकर' : '') + ') से ज़्यादा है।' : 'आयु सीमा के भीतर है।';
        html += '<div class="msg ' + (ok ? 'ok' : 'err') + '"><strong>' + (ok ? 'आयु के हिसाब से पात्र' : 'आयु के हिसाब से पात्र नहीं') + '</strong><br>' + why + '</div>';
      }
      out.innerHTML = html;
    }
    $$('input,select', root).forEach(function (el) { el.addEventListener('input', calc); el.addEventListener('change', calc); });
  }

  /* ---------------- 4) Percentage / CGPA ---------------- */
  function initPercent(root) {
    function num(n) { var v = parseFloat($('[name=' + n + ']', root).value); return isNaN(v) ? null : v; }
    function show(sel, html) { $(sel, root).innerHTML = html; }
    function pct(x) { return (Math.round(x * 100) / 100).toString(); }

    function a() {
      var o = num('obt'), t = num('tot');
      if (o == null || t == null) return show('[data-a]', '');
      if (t <= 0 || o < 0 || o > t) return show('[data-a]', '<div class="msg err">प्राप्तांक, कुल अंक से ज़्यादा या नकारात्मक नहीं हो सकते।</div>');
      show('[data-a]', '<div class="age-big">' + pct(o / t * 100) + '%</div>');
    }
    function b() {
      var c = num('cgpa'), m = num('mult');
      if (c == null || m == null) return show('[data-b]', '');
      if (c < 0 || m <= 0) return show('[data-b]', '<div class="msg err">CGPA और गुणक सही भरें।</div>');
      show('[data-b]', '<div class="age-big">' + pct(c * m) + '%</div>');
    }
    function c() {
      var raw = $('[name=marks]', root).value, mx = num('max');
      var vals = raw.split(/[\s,;]+/).filter(Boolean).map(Number);
      if (!vals.length || mx == null) return show('[data-c]', '');
      if (vals.some(isNaN) || mx <= 0 || vals.some(function (v) { return v < 0 || v > mx; })) return show('[data-c]', '<div class="msg err">अंक सिर्फ़ संख्या में लिखें, और हर विषय के अंक पूर्णांक से ज़्यादा न हों।</div>');
      var sum = vals.reduce(function (p, q) { return p + q; }, 0), tot = mx * vals.length;
      show('[data-c]', '<div class="age-big">' + pct(sum / tot * 100) + '%</div><p class="muted">' + vals.length + ' विषय · कुल ' + sum + ' / ' + tot + '</p>');
    }
    $$('input,textarea', root).forEach(function (el) { el.addEventListener('input', function () { a(); b(); c(); }); });
  }

  var inits = { photo: initPhoto, pdf: initPdf, age: initAge, percent: initPercent };
  $$('[data-tool]').forEach(function (root) {
    var f = inits[root.getAttribute('data-tool')];
    if (f) f(root);
  });
})();
