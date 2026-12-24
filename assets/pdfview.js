// PDF ko page ke andar dikhata hai (phone par bhi). pdf.js sirf isi page par load hota hai.
const CDN = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.2.108/legacy/build/';
const box = document.getElementById('pdfview');
const fail = () => { box.innerHTML = '<p class="muted">PDF यहाँ नहीं खुल पाई। ऊपर के "Download" या "अलग से खोलें" बटन से देखें।</p>'; };
(async () => {
  try {
    const pdfjs = await import(CDN + 'pdf.min.mjs');
    // worker dusre domain se seedha nahi chalta, isliye blob ke zariye
    const code = await (await fetch(CDN + 'pdf.worker.min.mjs')).blob();
    pdfjs.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
    const doc = await pdfjs.getDocument({ url: box.dataset.pdf }).promise;
    box.innerHTML = '<p class="muted">कुल पेज: ' + doc.numPages + '</p>';
    const draw = async (holder, n) => {
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const scale = (holder.clientWidth / base.width) * Math.min(window.devicePixelRatio || 1, 2);
      const vp = page.getViewport({ scale });
      const cv = document.createElement('canvas');
      cv.width = vp.width; cv.height = vp.height;
      cv.setAttribute('role', 'img'); cv.setAttribute('aria-label', 'Page ' + n);
      holder.style.aspectRatio = base.width + ' / ' + base.height;
      await page.render({ canvas: cv, canvasContext: cv.getContext('2d'), viewport: vp }).promise;
      holder.textContent = ''; holder.appendChild(cv);
    };
    // jo page screen ke paas aaye wahi banta hai (bade PDF par phone na atke)
    const io = new IntersectionObserver((es) => es.forEach((e) => {
      if (!e.isIntersecting) return;
      io.unobserve(e.target);
      draw(e.target, Number(e.target.dataset.n)).catch(() => { e.target.textContent = 'यह पेज नहीं खुला।'; });
    }), { rootMargin: '600px' });
    for (let n = 1; n <= doc.numPages; n++) {
      const d = document.createElement('div');
      d.className = 'pdf-page'; d.dataset.n = n; d.textContent = 'पेज ' + n;
      box.appendChild(d); io.observe(d);
    }
  } catch (e) { fail(); }
})();
