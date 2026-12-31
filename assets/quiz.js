/* Mock test: timer, score, negative marking. Sab kuch visitor ke browser me. */
(function () {
  var f = document.getElementById('quiz');
  if (!f) return;
  var start = document.getElementById('q-start'), area = document.getElementById('q-area'),
    timer = document.getElementById('q-timer'), result = document.getElementById('q-result'),
    submit = document.getElementById('q-submit'), again = document.getElementById('q-again');
  var mins = +f.getAttribute('data-min') || 0, neg = +f.getAttribute('data-neg') || 0;
  var iv = null, end = 0, done = false, clock = '';
  var total = f.querySelectorAll('.qq').length, KEY = 'rp_quiz_' + location.pathname;
  function count() { return f.querySelectorAll('input:checked').length; }
  function show() { timer.textContent = '✍️ ' + count() + '/' + total + clock; }
  function save() {
    var a = {};
    Array.prototype.forEach.call(f.querySelectorAll('input:checked'), function (i) { a[i.name] = i.value; });
    try { localStorage.setItem(KEY, JSON.stringify({ end: end, a: a, n: total })); } catch (e) {}
  }

  function tick() {
    var left = Math.max(0, Math.round((end - Date.now()) / 1000));
    clock = ' · ⏱ ' + Math.floor(left / 60) + ':' + ('0' + (left % 60)).slice(-2);
    show();
    if (!left) finish();
  }
  function begin(at) {
    start.hidden = true; area.hidden = false; timer.hidden = false; show();
    if (mins) { end = at || Date.now() + mins * 60000; tick(); if (!done) iv = setInterval(tick, 1000); }
  }
  start.hidden = false;
  start.addEventListener('click', function () { begin(0); save(); });
  f.addEventListener('change', function () { show(); save(); });

  function downloadScorecard(score, totalQ, right, wrong, skip) {
    var cv = document.createElement('canvas');
    cv.width = 1080; cv.height = 600;
    var x = cv.getContext('2d');
    var g = x.createLinearGradient(0, 0, 1080, 600);
    g.addColorStop(0, '#101D35'); g.addColorStop(1, '#1E3A8A');
    x.fillStyle = g; x.fillRect(0, 0, 1080, 600);
    x.fillStyle = '#F59E0B'; x.fillRect(0, 584, 1080, 16);
    x.fillStyle = '#FCD077'; x.font = '700 28px sans-serif';
    x.fillText('ROJGARPITARA.IN  •  MOCK TEST SCORECARD', 60, 72);
    var title = (document.querySelector('h1') ? document.querySelector('h1').textContent : 'Mock Test').slice(0, 56);
    x.fillStyle = '#FFFFFF'; x.font = '700 38px sans-serif';
    x.fillText(title, 60, 138);
    x.fillStyle = 'rgba(255,255,255,0.1)';
    x.fillRect(60, 185, 960, 260);
    x.fillStyle = '#FACC15'; x.font = '800 92px sans-serif';
    x.fillText(score + ' / ' + totalQ, 100, 305);
    var acc = (right + wrong) ? Math.round((right / (right + wrong)) * 100) : 0;
    x.fillStyle = '#E2E8F0'; x.font = '600 30px sans-serif';
    x.fillText('Accuracy: ' + acc + '%', 100, 365);
    x.fillStyle = '#86EFAC'; x.fillText('✅ सही: ' + right, 560, 265);
    x.fillStyle = '#FCA5A5'; x.fillText('❌ गलत: ' + wrong, 560, 325);
    x.fillStyle = '#CBD5E1'; x.fillText('⬜ छोड़े: ' + skip, 560, 385);
    x.fillStyle = '#93C5FD'; x.font = '600 24px sans-serif';
    x.fillText('मुफ़्त मॉक टेस्ट और सरकारी नौकरी अपडेट: https://rojgarpitara.in', 60, 525);
    var a = document.createElement('a');
    a.download = 'rojgarpitara-scorecard.png';
    a.href = cv.toDataURL('image/png');
    a.click();
  }

  function finish() {
    if (done) return;
    done = true; clearInterval(iv);
    try { localStorage.removeItem(KEY); } catch (e) {}
    var right = 0, wrong = 0, skip = 0;
    var qs = f.querySelectorAll('.qq');
    Array.prototype.forEach.call(qs, function (q) {
      var a = +q.getAttribute('data-a'), picked = q.querySelector('input:checked');
      var labels = q.querySelectorAll('.qo');
      labels[a].classList.add('right');
      if (!picked) skip++;
      else if (+picked.value === a) right++;
      else { wrong++; labels[+picked.value].classList.add('wrong'); }
      Array.prototype.forEach.call(q.querySelectorAll('input'), function (i) { i.disabled = true; });
      var e = q.querySelector('.qexp'); if (e) e.hidden = false;
    });
    var score = Math.round((right - wrong * neg) * 100) / 100;
    var waMsg = encodeURIComponent('🏆 मैंने RojgarPitara पर Mock Test में ' + score + '/' + qs.length + ' स्कोर किया!\n✅ सही: ' + right + ' | ❌ गलत: ' + wrong + '\n\nआप भी फ्री टेस्ट दें: ' + location.href);
    result.innerHTML = '<b>आपका स्कोर: ' + score + ' / ' + qs.length + '</b><span>✅ सही ' + right + ' · ❌ गलत ' + wrong + ' · ⬜ छोड़े ' + skip + '</span>' +
      '<div class="sc-btns"><button type="button" class="btn btn-sm" id="q-dl-card">📥 Scorecard डाउनलोड करें</button>' +
      '<a class="btn btn-sm btn-wa" target="_blank" rel="noopener" href="https://wa.me/?text=' + waMsg + '">WhatsApp पर शेयर करें</a></div>';
    var dlBtn = document.getElementById('q-dl-card');
    if (dlBtn) dlBtn.addEventListener('click', function () { downloadScorecard(score, qs.length, right, wrong, skip); });
    result.hidden = false; submit.hidden = true; again.hidden = false;
    result.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  f.addEventListener('submit', function (e) {
    e.preventDefault();
    var left = f.querySelectorAll('.qq').length - f.querySelectorAll('input:checked').length;
    if (left && !confirm(left + ' सवाल बाकी हैं। फिर भी Submit करें?')) return;
    finish();
  });
  // page refresh ho jaye to test wahi se chalu
  try {
    var old = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (old && old.n === total) {
      Object.keys(old.a).forEach(function (n) {
        var i = f.querySelector('input[name="' + n + '"][value="' + old.a[n] + '"]');
        if (i) i.checked = true;
      });
      if (!mins || old.end > Date.now()) begin(old.end);
      else { // page band rehte samay khatam: saved jawab se result dikhao
        start.hidden = true; area.hidden = false; timer.hidden = false;
        clock = ' · ⏱ 0:00'; show(); finish();
      }
    }
  } catch (e) {}
  again.addEventListener('click', function () { location.reload(); });
})();
