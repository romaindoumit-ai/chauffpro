// Formulaires vus par les clients : photos réduites avant l'envoi, adresse demandée avec une visite, un seul envoi.
(function () {
  const MAX_SIDE = 1600;
  /** Photo réduite en JPEG (environ 300 Ko), ou le fichier d'origine si le navigateur ne sait pas la lire. */
  async function shrink(file, side, png) {
    if (!/^image\//.test(file.type) && !/\.(jpe?g|png|heic|heif|webp)$/i.test(file.name)) return file;
    const url = URL.createObjectURL(file);
    try {
      const img = new Image(); img.src = url; await img.decode();
      const k = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
      const g = c.getContext('2d');
      if (!png) { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); }
      g.drawImage(img, 0, 0, c.width, c.height);
      const type = png ? 'image/png' : 'image/jpeg';
      const blob = await new Promise(function (ok) { c.toBlob(ok, type, 0.8); });
      return blob ? new File([blob], png ? 'logo.png' : 'photo.jpg', { type: type }) : file;
    } catch (e) { return file; } finally { URL.revokeObjectURL(url); }
  }
  function say(input, text) { const el = document.getElementById(input.id + '-info'); if (el) el.textContent = text; }

  document.querySelectorAll('input[type=file][data-photos]').forEach(function (input) {
    const max = Number(input.dataset.photos), form = input.form, box = document.getElementById(input.id + '-list');
    let chosen = [], working = Promise.resolve(), busy = 0;
    const put = function () { const dt = new DataTransfer(); chosen.forEach(function (f) { dt.items.add(f); }); input.files = dt.files; };
    const draw = function () {
      if (!box) return;
      box.textContent = '';
      chosen.forEach(function (f, i) {
        const b = document.createElement('button'), im = document.createElement('img');
        b.type = 'button'; b.className = 'ph'; b.setAttribute('aria-label', input.dataset.remove + ' ' + (i + 1));
        im.alt = ''; im.src = URL.createObjectURL(f); im.onload = function () { URL.revokeObjectURL(im.src); };
        b.append(im, '×');
        b.onclick = function () { chosen.splice(i, 1); put(); draw(); say(input, ''); };
        box.append(b);
      });
    };
    input.addEventListener('change', function () {
      const added = Array.from(input.files);
      if (!added.length) { put(); return; }
      busy++; say(input, input.dataset.wait);
      working = working.then(async function () {
        let over = false;
        for (const f of added) {
          if (chosen.length >= max) { over = true; break; }
          chosen.push(await shrink(f, Number(input.dataset.side) || MAX_SIDE, input.dataset.png === '1'));
        }
        put(); draw(); busy--; say(input, over ? input.dataset.over : '');
        if (input.dataset.auto && !busy && chosen.length) form.requestSubmit ? form.requestSubmit() : form.submit();
      });
    });
    // Envoi demandé pendant la préparation des photos : on attend qu'elles soient prêtes.
    form.addEventListener('submit', function (e) {
      if (!busy) return;
      e.preventDefault(); e.stopImmediatePropagation();
      const go = form.querySelector('button:not([type=button])');
      working.then(function () { form.requestSubmit ? form.requestSubmit(go || undefined) : form.submit(); });
    });
  });

  // Adresse obligatoire dès qu'un créneau de visite est choisi.
  document.querySelectorAll('form').forEach(function (form) {
    const addr = form.querySelector('[data-visit-address]');
    if (addr) {
      const sync = function () {
        const v = form.querySelector('input[name=visit]:checked'), on = !!(v && v.value);
        addr.required = on;
        const s = document.getElementById(addr.id + '-star'); if (s) s.hidden = !on;
      };
      form.addEventListener('change', sync); sync();
    }
    // Un seul envoi, même en touchant deux fois.
    if (form.hasAttribute('data-once')) {
      form.addEventListener('submit', function (e) {
        if (form.dataset.sent) { e.preventDefault(); return; }
        form.dataset.sent = '1';
        const b = form.querySelector('button:not([type=button])'); if (b) b.setAttribute('aria-busy', 'true');
      });
      window.addEventListener('pageshow', function () { delete form.dataset.sent; const b = form.querySelector('[aria-busy]'); if (b) b.removeAttribute('aria-busy'); });
    }
  });
})();
