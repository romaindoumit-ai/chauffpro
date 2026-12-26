// Courbe du revenu mensuel (accueil fondateur) : période au choix, et valeur du jour sous le doigt ou la souris.
(function () {
  const box = document.querySelector('.fd-chart'); if (!box) return;
  const plot = box.querySelector('.fd-plot'), now = box.querySelector('.now'), chg = box.querySelector('.chg');
  const data = JSON.parse(plot.dataset.serie), start = new Date(plot.dataset.debut + 'T12:00:00Z');
  const buttons = [...box.querySelectorAll('.fd-rng button')];
  const eur = (n) => n.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
  const day = (i, o) => new Date(+start + i * 86400000).toLocaleDateString('fr-BE', { timeZone: 'UTC', ...o });
  const LABEL = { 30: 'sur 1 mois', 90: 'sur 3 mois', 365: 'sur 1 an', 0: 'depuis le début' };
  let range = 90, geo = null;

  const empty = data.every((v) => !v); // aucun client pour l'instant : la phrase d'accueil reste affichée
  function head(i) {
    if (empty) return;
    const first = data[geo.from], v = data[i], d = v - first;
    now.textContent = eur(v);
    chg.className = 'chg' + (d > 0 ? ' up' : d < 0 ? ' down' : '');
    chg.textContent = (d ? (d > 0 ? '+' : '−') + eur(Math.abs(d)) + (first ? ` (${d > 0 ? '+' : '−'}${Math.round(Math.abs(d) / first * 100)} %)` : '') : 'Stable')
      + (i === data.length - 1 ? ' ' + LABEL[range] : ' au ' + day(i, { day: 'numeric', month: 'long', year: 'numeric' }));
  }
  function draw() {
    const W = plot.clientWidth, H = plot.clientHeight, R = 54, T = 10, B = 24;
    const from = range ? Math.max(0, data.length - 1 - range) : 0, pts = data.slice(from), n = pts.length - 1 || 1;
    // Graduations rondes : 4 au plus.
    const top = Math.max(...pts, 60), raw = top / 3, p = Math.pow(10, Math.floor(Math.log10(raw))), step = [1, 2, 5, 10].map((k) => k * p).find((s) => s >= raw), max = Math.ceil(top * 1.05 / step) * step;
    const x = (k) => (k / n) * (W - R), y = (v) => T + (1 - v / max) * (H - T - B);
    const col = pts[n] > pts[0] ? 'var(--up)' : pts[n] < pts[0] ? 'var(--down)' : 'var(--mut)';
    let d = `M0 ${y(pts[0])}`; for (let k = 1; k <= n; k++) if (pts[k] !== pts[k - 1]) d += `H${x(k).toFixed(1)}V${y(pts[k]).toFixed(1)}`; d += `H${x(n)}`;
    let grid = ''; for (let v = 0; v <= max + 1e-9; v += step) grid += `<path d="M0 ${y(v)}H${W - R}" stroke="var(--line-2)"/><text x="${W - R + 8}" y="${y(v) + 4}">${eur(v)}</text>`;
    const marks = [0, .5, 1].map((f) => `<text x="${f ? f === 1 ? W - R : (W - R) / 2 : 16}" y="${H - 5}" text-anchor="${f ? f === 1 ? 'end' : 'middle' : 'start'}">${day(from + Math.round(f * n), n > 200 ? { month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short' })}</text>`).join('');
    plot.innerHTML = `<svg aria-hidden="true"><defs><linearGradient id="fd-g" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${col}" stop-opacity=".22"/><stop offset="1" stop-color="${col}" stop-opacity="0"/></linearGradient></defs>${grid}<path d="${d}V${y(0)}H0Z" fill="url(#fd-g)"/><path d="${d}" fill="none" stroke="${col}" stroke-width="2" stroke-linejoin="round"/><circle cx="${x(n)}" cy="${y(pts[n])}" r="3.5" fill="${col}"/>${marks}<g class="cur" visibility="hidden"><path d="M0 ${T}V${H - B}" stroke="var(--mut)" stroke-dasharray="3 3"/><circle r="4.5" fill="var(--bg)" stroke="${col}" stroke-width="2"/></g></svg>`;
    geo = { from, n, x, y, w: W - R };
    buttons.forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.j === range)));
    head(data.length - 1);
  }
  function move(e) {
    const k = Math.max(0, Math.min(geo.n, Math.round((e.clientX - plot.getBoundingClientRect().left) / geo.w * geo.n))), g = plot.querySelector('.cur');
    g.setAttribute('visibility', 'visible'); g.setAttribute('transform', `translate(${geo.x(k)} 0)`);
    g.querySelector('circle').setAttribute('cy', geo.y(data[geo.from + k])); head(geo.from + k);
  }
  const end = () => { plot.querySelector('.cur').setAttribute('visibility', 'hidden'); head(data.length - 1); };
  plot.addEventListener('pointerdown', move); plot.addEventListener('pointermove', move);
  ['pointerleave', 'pointerup', 'pointercancel'].forEach((t) => plot.addEventListener(t, end));
  buttons.forEach((b) => b.addEventListener('click', () => { range = +b.dataset.j; draw(); }));
  draw(); let size = '';
  new ResizeObserver(() => { const s = `${plot.clientWidth}x${plot.clientHeight}`; if (s !== size) { size = s; draw(); } }).observe(plot);
})();
// Visites du site : le chiffre de la barre sous le doigt ou la souris s'affiche au-dessus.
document.querySelectorAll('.fd-vis').forEach((box) => {
  const read = box.querySelector('.read'), plot = box.querySelector('.plot'), bars = [...plot.children];
  const show = (k) => { bars.forEach((b, i) => b.classList.toggle('on', i === k)); read.textContent = k < 0 ? read.dataset.defaut : bars[k].dataset.t; };
  const move = (e) => { const r = plot.getBoundingClientRect(); show(Math.max(0, Math.min(bars.length - 1, Math.floor((e.clientX - r.left) / r.width * bars.length)))); };
  plot.addEventListener('pointerdown', move); plot.addEventListener('pointermove', move);
  ['pointerleave', 'pointercancel'].forEach((t) => plot.addEventListener(t, () => show(-1)));
});
