// Éditeur de devis (espace artisan) : totaux en direct, lignes à ajouter, déplacer ou supprimer, liste de prix, copie, dictée.
(function () {
  const form = document.querySelector('form[data-devis]'), C = window.DevisCalc;
  if (!form || !C) return;
  const $ = (id) => document.getElementById(id);
  const cfg = JSON.parse($('devis-data').textContent), body = form.querySelector('tbody'), tpl = $('ql-tpl');
  const rows = () => Array.from(body.querySelectorAll('tr.ql'));
  const get = (tr, n) => tr.querySelector(`[name=${n}]`);
  const num = (v) => { const n = C.parse(v); return isFinite(n) ? n : 0; };
  let dirty = false;

  /** Ligne lue comme le fera le serveur : vide = ignorée, quantité vide = 1. */
  const read = (tr) => {
    const kind = get(tr, 'kind').value, desc = get(tr, 'desc').value.trim(), q = get(tr, 'qty').value.trim();
    return { kind: kind === 'ligne' ? undefined : kind, desc, qty: q === '' ? 1 : num(q), price: num(get(tr, 'price').value), vat: Number(get(tr, 'vat_line').value) };
  };
  const money = (n) => { const value = num(form.elements[n].value); return value > 0 ? { type: form.elements[`${n}_type`].value, value } : null; };

  function update() {
    const trs = rows(), regime = form.elements.regime.value, vat = regime === 'normal';
    const used = trs.filter((tr) => read(tr).desc), lines = used.map(read);
    const core = { regime, discount: money('discount'), deposit: money('deposit') }, tot = C.compute(lines, core);
    trs.forEach((tr) => {
      const i = used.indexOf(tr), t = i < 0 ? null : tot.lineTotals[i], p = get(tr, 'price').value.trim();
      tr.querySelector('.lt').textContent = t == null || !p ? '' : C.eur(t);
      get(tr, 'price').classList.toggle('bad', !!p && !isFinite(C.parse(p)));
      const q = get(tr, 'qty').value.trim(); get(tr, 'qty').classList.toggle('bad', !!q && !isFinite(C.parse(q)));
    });
    form.classList.toggle('no-vat', !vat);
    form.querySelectorAll('[data-pricelabel]').forEach((e) => { e.textContent = vat ? 'Prix HTVA (€)' : 'Prix (€)'; });
    form.querySelector('[data-client-vat]').hidden = regime === 'franchise';
    const box = form.querySelector('[data-totals]');
    box.textContent = '';
    C.sumRows(core, tot, cfg.labels).forEach(([l, v, big]) => {
      const d = document.createElement('div'), s = document.createElement('span'), b = document.createElement('b');
      if (big) d.className = 'big';
      s.textContent = l; b.textContent = C.eur(v); d.append(s, b); box.append(d);
    });
    const risky = cfg.be && vat ? C.fossilLines(lines).map((i) => used[i]) : [];
    trs.forEach((tr) => tr.classList.toggle('warn', risky.includes(tr)));
    $('fossil').hidden = !risky.length;
    return risky;
  }

  function dress(tr) {
    const k = get(tr, 'kind').value;
    tr.classList.toggle('is-title', k === 'titre'); tr.classList.toggle('is-option', k === 'option');
    get(tr, 'desc').placeholder = k === 'titre' ? 'Ex. Salle de bain' : get(tr, 'desc').placeholder;
  }
  function add(l = {}, focus = true) {
    const tr = tpl.content.firstElementChild.cloneNode(true);
    get(tr, 'kind').value = l.kind || 'ligne';
    get(tr, 'desc').value = l.desc || ''; get(tr, 'unit').value = l.unit || '';
    get(tr, 'qty').value = l.qty == null ? '' : String(l.qty).replace('.', ',');
    get(tr, 'price').value = l.price == null ? '' : String(l.price).replace('.', ',');
    const v = get(tr, 'vat_line'); if (l.vat != null && Array.from(v.options).some((o) => Number(o.value) === Number(l.vat))) v.value = String(l.vat);
    dress(tr); body.append(tr); dirty = true;
    if (focus) get(tr, 'desc').focus();
    return tr;
  }
  /** Lignes venues d'une liste ou de la dictée : les lignes vides du départ sont retirées d'abord. */
  function insert(list) {
    rows().forEach((tr) => { if (!get(tr, 'desc').value.trim() && !get(tr, 'price').value.trim()) tr.remove(); });
    list.forEach((l) => add(l, false)); update();
  }

  form.addEventListener('input', () => { dirty = true; update(); });
  form.addEventListener('change', update);
  form.addEventListener('submit', () => { dirty = false; });
  window.addEventListener('beforeunload', (e) => { if (dirty) e.preventDefault(); });
  // Entrée dans une ligne : passer à la suivante, jamais envoyer le devis par accident.
  form.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.target.tagName !== 'INPUT') return;
    e.preventDefault();
    const tr = e.target.closest('tr.ql'); if (!tr) return;
    const next = tr.nextElementSibling; if (next) get(next, 'desc').focus(); else { add(); update(); }
  });
  form.addEventListener('click', async (e) => {
    const plus = e.target.closest('[data-add]');
    if (plus) { add({ kind: plus.dataset.add }); return update(); }
    const b = e.target.closest('[data-act]'); if (!b) return;
    const tr = b.closest('tr'), act = b.dataset.act;
    if (act === 'up' && tr.previousElementSibling) { tr.previousElementSibling.before(tr); b.focus(); }
    if (act === 'down' && tr.nextElementSibling) { tr.nextElementSibling.after(tr); b.focus(); }
    if (act === 'del') { tr.remove(); if (!rows().length) add({}, false); }
    if (act === 'fav') {
      const label = get(tr, 'desc').value.trim(), price = get(tr, 'price').value.trim();
      const flash = (t) => { b.textContent = t; setTimeout(() => { b.textContent = '★'; }, 1500); };
      if (!label || !isFinite(C.parse(price))) return flash('?');
      const item = { label, unit: get(tr, 'unit').value.trim(), price, vat: get(tr, 'vat_line').value };
      try {
        const j = await (await fetch('/app/prix', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(item) })).json();
        if (j.ok) { cfg.prices = cfg.prices.filter((p) => p.label !== label).concat({ ...item, price: C.parse(price) }); prices(); }
        flash(j.ok ? '✓' : '!');
      } catch (err) { flash('!'); }
      return;
    }
    dirty = true; update();
  });
  $('fossil-fix').addEventListener('click', () => { update().forEach((tr) => { get(tr, 'vat_line').value = '21'; }); dirty = true; update(); });

  // Un seul panneau ouvert à la fois.
  const panels = Array.from(form.querySelectorAll('.qhelp details'));
  panels.forEach((d) => d.addEventListener('toggle', () => { if (d.open) panels.forEach((o) => { if (o !== d) o.open = false; }); }));

  // ---------- liste de prix ----------
  const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  function prices() {
    const q = plain($('px-q').value), box = $('px-list');
    box.textContent = '';
    const found = cfg.prices.filter((p) => plain(p.label).includes(q)).slice(0, 30);
    if (!found.length) { box.textContent = cfg.prices.length ? 'Rien trouvé.' : 'Votre liste est vide.'; return; }
    found.forEach((p) => {
      const b = document.createElement('button'); b.type = 'button';
      const s = document.createElement('span'), m = document.createElement('b');
      s.textContent = p.label; m.textContent = C.eur(p.price) + (p.unit ? ` / ${p.unit}` : ''); b.append(s, m);
      b.addEventListener('click', () => insert([{ desc: p.label, unit: p.unit, price: p.price, vat: p.vat === '' ? null : p.vat }]));
      box.append(b);
    });
  }
  $('px-q').addEventListener('input', (e) => { e.stopPropagation(); prices(); }); prices();

  // ---------- copier un ancien devis ----------
  const go = $('copy-go');
  if (go) go.addEventListener('click', () => { dirty = false; location.href = go.dataset.url + $('copy-sel').value; });

  // ---------- dictée ----------
  const dict = $('dict'), msg = $('dict-msg'), mic = $('dict-mic'), send = $('dict-go');
  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
  dict.addEventListener('input', (e) => e.stopPropagation());
  if (Rec) {
    mic.hidden = false;
    let rec = null;
    mic.addEventListener('click', () => {
      if (rec) return rec.stop();
      const before = dict.value ? `${dict.value.trim()}, ` : '';
      rec = new Rec(); rec.lang = 'fr-BE'; rec.continuous = true; rec.interimResults = true;
      rec.onresult = (e) => { dict.value = before + Array.from(e.results).map((r) => r[0].transcript).join(' '); };
      rec.onerror = (e) => { msg.textContent = e.error === 'not-allowed' ? 'Autorisez le micro dans votre navigateur, ou utilisez celui du clavier.' : 'Le micro ne répond pas : utilisez celui du clavier, ou tapez le texte.'; };
      rec.onend = () => { rec = null; mic.textContent = 'Parler'; };
      rec.start(); mic.textContent = 'Arrêter'; msg.textContent = 'Je vous écoute…';
    });
  }
  send.addEventListener('click', async () => {
    if (!dict.value.trim()) { msg.textContent = 'Dictez ou tapez d\'abord vos lignes.'; return; }
    send.disabled = true; msg.textContent = 'Lecture…';
    try {
      const r = await fetch(`${location.pathname}/dictee`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: dict.value }) });
      const { lines } = await r.json();
      if (lines.length) {
        insert(lines); dict.value = '';
        const miss = lines.filter((l) => l.price == null).length;
        msg.textContent = `${lines.length} ligne${lines.length > 1 ? 's' : ''} ajoutée${lines.length > 1 ? 's' : ''}${miss ? `, dont ${miss} sans prix` : ''}. Vérifiez-les.`;
      } else msg.textContent = 'Je n\'ai pas trouvé de ligne : dites par exemple « déplacement 35 euros ».';
    } catch (e) { msg.textContent = 'Pas de réponse : réessayez dans un instant.'; }
    send.disabled = false;
  });

  update();
})();
