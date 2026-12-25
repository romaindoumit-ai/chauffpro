// Page du devis vue par le client : total mis à jour selon les options cochées, signature au doigt.
(function () {
  const form = document.getElementById('accept'), C = window.DevisCalc;
  if (!form || !C) return;
  const { core, labels } = JSON.parse(document.getElementById('client-data').textContent);
  const opts = Array.from(document.querySelectorAll('[data-opt]'));
  function update() {
    const tot = C.compute(core.lines, { ...core, chosen: opts.filter((o) => o.checked).map((o) => Number(o.value)) });
    const box = document.querySelector('[data-qsum]'); box.textContent = '';
    C.sumRows(core, tot, labels).forEach(([l, v, big]) => {
      const d = document.createElement('div'), s = document.createElement('span'), b = document.createElement('b');
      if (big) d.className = 'big';
      s.textContent = l; b.textContent = C.eur(v); d.append(s, b); box.append(d);
    });
    document.querySelector('[data-total]').textContent = C.eur(tot.ttc);
  }
  opts.forEach((o) => o.addEventListener('change', update));
  if (opts.length) update();

  const cv = document.getElementById('sig'), out = form.elements.signature, ctx = cv.getContext('2d');
  let last = null, used = false;
  const at = (e) => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * cv.width / r.width, (e.clientY - r.top) * cv.height / r.height]; };
  ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#0f1115';
  cv.addEventListener('pointerdown', (e) => { e.preventDefault(); cv.setPointerCapture(e.pointerId); last = at(e); });
  cv.addEventListener('pointermove', (e) => {
    if (!last) return;
    const p = at(e); ctx.beginPath(); ctx.moveTo(last[0], last[1]); ctx.lineTo(p[0], p[1]); ctx.stroke(); last = p; used = true;
  });
  const end = () => { last = null; };
  cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
  document.getElementById('sig-clear').addEventListener('click', () => { ctx.clearRect(0, 0, cv.width, cv.height); used = false; });
  form.addEventListener('submit', () => { out.value = used ? cv.toDataURL('image/png') : ''; });
})();
