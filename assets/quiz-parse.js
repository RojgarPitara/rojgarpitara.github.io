/* Question paper / mock test .md ke sawaal padhne wala code.
   Yahi ek file build.js (site banana) aur admin page (upload se pehle jaanch) dono use karte hain. */
(function (root) {
  'use strict';
  var Q = /^(?:Q|प्रश्न|प्र)\s*\.?\s*[0-9०-९]*\s*[.):\-]\s*(.*)$/i;
  var OPT = /^\(?([A-Ea-e])[).]\s*(.+)$/;
  var ANS = /^(?:answer|ans|सही उत्तर|उत्तर)\s*[:\-]\s*\(?([A-Ea-e])(?![A-Za-z])/i;
  var EXP = /^(?:explanation|exp|व्याख्या)\s*[:\-]\s*(.*)$/i;

  // "Exam: CG Vyapam (SAAF) 2021" = ye sawaal kis pariksha me puchha gaya (jis sawaal me likho, sirf usi me badge)
  var TAG = /^(?:exam|पूछा गया)\s*[:\-]\s*(.*)$/i;

  function parse(body) {
    var lines = String(body || '').replace(/\r\n/g, '\n').split('\n');
    var intro = [], list = [], errors = [], cur = null, mode = '';
    lines.forEach(function (raw) {
      var t = raw.trim().replace(/\*\*/g, '').replace(/^#{1,6}\s+/, '').replace(/^[-*]\s+(?=\(?[A-Ea-e][).])/, '').trim();
      var m;
      if ((m = t.match(Q))) { cur = { q: m[1], o: [], a: -1, e: '', x: '' }; list.push(cur); mode = 'q'; return; }
      if (!cur) { intro.push(raw); return; }
      if (!t || /^(-{3,}|\*{3,}|_{3,})$/.test(t)) return;
      if ((m = t.match(TAG))) { cur.x = m[1].replace(/^\[(.*)\]$/, '$1').trim(); return; }
      if ((m = t.match(ANS))) { cur.a = m[1].toUpperCase().charCodeAt(0) - 65; mode = 'a'; return; }
      if ((m = t.match(EXP))) { cur.e = m[1]; mode = 'e'; return; }
      // "सुमेलित कीजिए" me a) b) c) d) wali list ke baad asli A) B) aate hain: pehli list sawaal ka hissa hai
      if (mode === 'o' && cur.o.length > 1 && (m = t.match(OPT)) && m[1] === 'A') {
        cur.q += '\n' + cur.o.map(function (o, i) { return 'abcde'[i] + ') ' + o; }).join('\n');
        cur.o = [];
      }
      if (mode !== 'e' && (m = t.match(OPT)) && m[1].toUpperCase().charCodeAt(0) - 65 === cur.o.length) { cur.o.push(m[2]); mode = 'o'; return; }
      if (mode === 'q') cur.q += (cur.q ? '\n' : '') + t;
      else if (mode === 'o') cur.o[cur.o.length - 1] += ' ' + t;
      else if (mode === 'e') cur.e += (cur.e ? ' ' : '') + t;
      else errors.push('सवाल ' + list.length + ': यह लाइन समझ नहीं आई: "' + t.slice(0, 40) + '"');
    });
    list.forEach(function (x, i) {
      var n = 'सवाल ' + (i + 1) + ': ';
      if (!x.q.trim()) errors.push(n + 'सवाल खाली है।');
      if (x.o.length < 2) errors.push(n + 'कम से कम 2 विकल्प (A, B) क्रम से लिखो।');
      if (x.a < 0) errors.push(n + '"Answer: B" जैसी लाइन नहीं मिली।');
      else if (x.a >= x.o.length) errors.push(n + 'Answer में ऐसा विकल्प है जो लिखा ही नहीं।');
    });
    return { intro: intro.join('\n').trim(), questions: list, errors: errors };
  }

  var api = { parse: parse };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RPQuiz = api;
})(this);
