/* Mock test: timer, score, negative marking. Sab kuch visitor ke browser me. */
(function () {
  var f = document.getElementById('quiz');
  if (!f) return;
  var start = document.getElementById('q-start'), area = document.getElementById('q-area'),
    timer = document.getElementById('q-timer'), result = document.getElementById('q-result'),
    submit = document.getElementById('q-submit'), again = document.getElementById('q-again');
  var mins = +f.getAttribute('data-min') || 0, neg = +f.getAttribute('data-neg') || 0;
  var iv = null, end = 0, done = false;

  function tick() {
    var left = Math.max(0, Math.round((end - Date.now()) / 1000));
    timer.textContent = '⏱ ' + Math.floor(left / 60) + ':' + ('0' + (left % 60)).slice(-2);
    if (!left) finish();
  }
  start.hidden = false;
  start.addEventListener('click', function () {
    start.hidden = true; area.hidden = false;
    if (mins) { end = Date.now() + mins * 60000; timer.hidden = false; tick(); iv = setInterval(tick, 1000); }
  });
  function finish() {
    if (done) return;
    done = true; clearInterval(iv);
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
    result.innerHTML = '<b>आपका स्कोर: ' + score + ' / ' + qs.length + '</b><span>✅ सही ' + right + ' · ❌ गलत ' + wrong + ' · ⬜ छोड़े ' + skip + '</span>';
    result.hidden = false; submit.hidden = true; again.hidden = false;
    result.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  f.addEventListener('submit', function (e) {
    e.preventDefault();
    var left = f.querySelectorAll('.qq').length - f.querySelectorAll('input:checked').length;
    if (left && !confirm(left + ' सवाल बाकी हैं। फिर भी Submit करें?')) return;
    finish();
  });
  again.addEventListener('click', function () { location.reload(); });
})();
