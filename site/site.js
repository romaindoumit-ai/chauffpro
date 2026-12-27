// Petites aides du site vitrine. Sans JavaScript, tout le texte reste lisible : les volets sont ouverts et les images visibles.
(function () {
  // Fonctions de l'accueil : onglets sur grand écran, volets à ouvrir sur téléphone. Le texte est toujours dans la page.
  var box = document.querySelector('[data-onglets]');
  if (box) {
    var panels = [].slice.call(box.querySelectorAll('details')), wide = matchMedia('(min-width:861px)'), current = 0;
    var bar = document.createElement('div');
    bar.className = 'tabs'; bar.setAttribute('role', 'tablist'); bar.setAttribute('aria-label', box.dataset.onglets);
    var tabs = panels.map(function (p, i) {
      var b = document.createElement('button');
      b.type = 'button'; b.id = 'onglet-' + p.id; b.textContent = p.dataset.nom;
      b.setAttribute('role', 'tab'); b.setAttribute('aria-controls', p.id);
      b.addEventListener('click', function () { show(i); });
      b.addEventListener('keydown', function (e) {
        var n = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : -9;
        if (n === -9) return;
        e.preventDefault(); n = (n + panels.length) % panels.length; show(n); tabs[n].focus();
      });
      bar.appendChild(b); return b;
    });
    var show = function (n) {
      current = n;
      panels.forEach(function (p, i) { p.hidden = i !== n; p.open = true; tabs[i].setAttribute('aria-selected', i === n); tabs[i].tabIndex = i === n ? 0 : -1; });
    };
    var layout = function () {
      box.classList.toggle('en-onglets', wide.matches);
      panels.forEach(function (p) {
        if (wide.matches) { p.setAttribute('role', 'tabpanel'); p.setAttribute('aria-labelledby', 'onglet-' + p.id); } else { p.removeAttribute('role'); p.removeAttribute('aria-labelledby'); }
      });
      if (wide.matches) { box.insertBefore(bar, panels[0]); show(current); }
      else { if (bar.parentNode) bar.remove(); panels.forEach(function (p, i) { p.hidden = false; p.open = i === current; }); }
    };
    layout(); wide.addEventListener('change', layout);
    // Lien direct vers une fonction (ouvrago.be/#avis) : le bon onglet s'ouvre.
    var fromHash = function () { panels.forEach(function (p, i) { if ('#' + p.id === location.hash) { if (wide.matches) show(i); else p.open = true; box.scrollIntoView(); } }); };
    fromHash(); addEventListener('hashchange', fromHash);
  }

  // Captures : un clic les agrandit dans une fenêtre (Échap ou un clic pour fermer).
  if (!window.HTMLDialogElement) return;
  var dlg = document.createElement('dialog'), close = document.createElement('button'), big = document.createElement('img');
  dlg.className = 'zoom'; dlg.setAttribute('aria-label', 'Capture agrandie'); close.type = 'button'; close.textContent = 'Fermer';
  dlg.appendChild(close); dlg.appendChild(big); document.body.appendChild(dlg);
  dlg.addEventListener('click', function () { dlg.close(); });
  document.querySelectorAll('a[data-zoom]').forEach(function (a) {
    a.addEventListener('click', function (e) {
      if (e.ctrlKey || e.metaKey || e.shiftKey) return;
      var i = a.querySelector('img'); e.preventDefault();
      big.src = a.href; big.alt = i.alt; big.width = i.getAttribute('width'); big.height = i.getAttribute('height'); dlg.showModal();
    });
  });
})();
