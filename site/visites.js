// Compteur de visites d'ouvrago.be : sans cookie, et sans rien garder dans le navigateur.
// Il envoie seulement la page ouverte et le nom du site d'où l'on vient. La suite est dans src/visites.js.
(function () {
  function count() {
    var nav = performance.getEntriesByType('navigation')[0];
    if (nav && (nav.type === 'reload' || nav.type === 'back_forward')) return; // page rechargée, ou bouton « retour » : déjà comptée
    var from = '', q = new URLSearchParams(location.search);
    try { from = new URL(document.referrer).hostname; } catch (e) { /* venu directement */ }
    navigator.sendBeacon('https://app.ouvrago.be/visite', new URLSearchParams({ page: location.pathname, venu: from, de: q.get('de') || q.get('utm_source') || '' }));
  }
  if (document.prerendering) document.addEventListener('prerenderingchange', count, { once: true }); // page préparée d'avance, pas encore vue
  else count();
})();
