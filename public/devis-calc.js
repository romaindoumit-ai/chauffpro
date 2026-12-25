// Calculs d'un devis, partagés par le serveur (require) et le navigateur (window.DevisCalc) :
// le total affiché pendant la saisie est toujours celui que verra le client.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DevisCalc = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  /** Arrondi au centime, le même pour les montants positifs et négatifs. */
  function round2(n) { return Math.sign(n) * Math.round(Math.abs(n) * 100 + 1e-7) / 100 || 0; }

  /** Nombre saisi à la main (même règle que parseNumber, src/util.js) : « 1.250,50 », « 1 250,50 », « 1.250 ». NaN si illisible. */
  function parse(v) {
    var t = String(v == null ? '' : v).replace(/[\s\u00a0\u202f'€]/g, '');
    var sign = t.charAt(0) === '-' ? -1 : 1;
    t = t.replace(/^[-+]/, '');
    if (!/^[\d.,]*\d[\d.,]*$/.test(t)) return NaN;
    var comma = t.lastIndexOf(','), dot = t.lastIndexOf('.');
    if (comma >= 0 && dot >= 0) t = comma > dot ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
    else if (/^[1-9]\d{0,2}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
    else t = t.replace(',', '.');
    return sign * Number(t);
  }

  /**
   * Totaux d'un devis.
   * lines  : [{ kind: 'titre' | 'option' | undefined, qty, price, vat }]
   * o.regime   : 'normal' (TVA par ligne), 'autoliq' ou 'franchise' (aucune TVA ajoutée)
   * o.discount : { type: 'pct' | 'eur', value } ; o.deposit : idem, calculé sur le total à payer
   * o.chosen   : numéros (index) des options retenues par le client
   */
  function compute(lines, o) {
    o = o || {};
    var chosen = (o.chosen || []).map(Number), noVat = o.regime === 'autoliq' || o.regime === 'franchise';
    var bases = {}, sum = 0;
    var lineTotals = lines.map(function (l, i) {
      if (l.kind === 'titre') return null;
      var t = round2((Number(l.qty) || 0) * (Number(l.price) || 0));
      if (l.kind === 'option' && chosen.indexOf(i) < 0) return t;
      var rate = noVat ? 0 : Number(l.vat) || 0;
      bases[rate] = round2((bases[rate] || 0) + t);
      sum = round2(sum + t);
      return t;
    });
    var d = o.discount || {}, dv = Number(d.value) || 0, discount = 0;
    if (dv > 0 && sum > 0) discount = Math.min(sum, d.type === 'pct' ? round2(sum * Math.min(100, dv) / 100) : round2(dv));
    // La remise est répartie entre les taux de TVA, au prorata ; le dernier taux reçoit l'arrondi.
    var rates = Object.keys(bases).map(Number).sort(function (a, b) { return a - b; }), left = discount;
    var vats = rates.map(function (r, i) {
      var part = !discount ? 0 : i === rates.length - 1 ? left : round2(discount * bases[r] / sum);
      left = round2(left - part);
      var base = round2(bases[r] - part);
      return { rate: r, base: base, tva: round2(base * r / 100) };
    });
    var ht = round2(sum - discount);
    var tva = noVat ? 0 : round2(vats.reduce(function (s, v) { return s + v.tva; }, 0));
    var ttc = round2(ht + tva);
    var p = o.deposit || {}, pv = Number(p.value) || 0;
    var deposit = pv > 0 && ttc > 0 ? Math.min(ttc, p.type === 'eur' ? round2(pv) : round2(ttc * Math.min(100, pv) / 100)) : 0;
    return { lineTotals: lineTotals, sum: sum, discount: discount, ht: ht, vats: noVat ? [] : vats, tva: tva, ttc: ttc, deposit: deposit, balance: round2(ttc - deposit) };
  }

  function eur(n) { return Number(n || 0).toLocaleString('fr-BE', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function pct(r) { return String(r).replace('.', ',') + ' %'; }
  /** Lignes de totaux à afficher : [libellé, montant, important]. t = libellés dans la langue du client. */
  function sumRows(core, tot, t) {
    var vat = core.regime === 'normal', out = [];
    if (tot.discount) out.push([vat ? t.sum : t.plainTotal, tot.sum], [t.disc + (core.discount.type === 'pct' ? ' ' + pct(core.discount.value) : ''), -tot.discount]);
    if (vat) {
      out.push([t.ht, tot.ht]);
      tot.vats.forEach(function (v) { out.push([t.vat + ' ' + pct(v.rate) + (tot.vats.length > 1 ? ' ' + t.on + ' ' + eur(v.base) : ''), v.tva]); });
    }
    out.push([vat ? t.ttc : t.toPay, tot.ttc, true]);
    if (tot.deposit) out.push([t.deposit + (core.deposit.type === 'eur' ? '' : ' (' + pct(core.deposit.value).replace(' ', '\u00a0') + ')'), tot.deposit], [t.balance, tot.balance]);
    return out;
  }

  /**
   * Chaudière à combustible fossile : fourniture et pose à 21 % depuis le 29/07/2025, même dans un logement de plus de 10 ans.
   * Renvoie les numéros des lignes à 6 % qui semblent concernées. Simple alerte : l'artisan décide.
   */
  function fossilLines(lines) {
    var txt = function (l) { return String(l.desc || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); };
    var other = /entretien|reparation|reparer|depannage|controle|attestation|ramonage|onderhoud|herstel|pellet|\bbois\b|biomasse|\bhout|electrique|elektrische/;
    var boiler = function (t) { return /chaudiere|bruleur|\bketel|cv-ketel|\bbrander/.test(t) && !other.test(t); };
    var part = /circulateur|circulatiepomp|regulation|regeling|evacuation des (fumees|gaz)|conduit de (fumee|cheminee)|tubage|rookgas|(citerne|cuve|reservoir).*(mazout|gaz|propane)|(mazout|gas|propaan)tank|stookolietank/;
    var has = lines.some(function (l) { return l.kind !== 'titre' && boiler(txt(l)); });
    var out = [];
    lines.forEach(function (l, i) {
      if (l.kind === 'titre' || Number(l.vat) !== 6) return;
      var t = txt(l);
      if (boiler(t) || (has && part.test(t) && !other.test(t))) out.push(i);
    });
    return out;
  }

  return { round2: round2, parse: parse, compute: compute, eur: eur, pct: pct, sumRows: sumRows, fossilLines: fossilLines };
});
