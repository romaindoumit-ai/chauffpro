// Protections communes : en-têtes HTTP de sécurité, limitation des tentatives, empreinte des jetons de session.
const crypto = require('node:crypto');
const net = require('node:net');

const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

/**
 * Compteur de tentatives par clé (adresse IP, e-mail…) sur une fenêtre glissante.
 * Les vieilles entrées sont nettoyées régulièrement : la mémoire ne grossit pas indéfiniment.
 */
function limiter({ windowMs, max }) {
  const hits = new Map();
  const fresh = (key, t = Date.now()) => (hits.get(key) || []).filter((x) => t - x < windowMs);
  const sweep = setInterval(() => {
    const t = Date.now();
    for (const key of hits.keys()) { const arr = fresh(key, t); if (arr.length) hits.set(key, arr); else hits.delete(key); }
  }, Math.min(windowMs, 10 * 60000));
  sweep.unref();
  return {
    /** Nombre de tentatives récentes. */
    count: (key) => fresh(key).length,
    /** Vrai si la limite est déjà atteinte (sans compter une tentative de plus). */
    blocked: (key) => fresh(key).length >= max,
    /** Compte une tentative. */
    add: (key) => { const arr = fresh(key); arr.push(Date.now()); hits.set(key, arr); },
    /** Compte une tentative et dit si elle dépasse la limite. */
    hit(key) { this.add(key); return fresh(key).length > max; },
    reset: (key) => hits.delete(key),
  };
}

/**
 * Adresse du visiteur, pour les limites anti-abus. Selon le nombre de relais devant l'appli, celle qu'Express devine peut être
 * celle d'un relais, commune à tous les visiteurs. /admin/systeme montre ce que l'appli reçoit ; si c'est le cas, mettre dans
 * Render CLIENT_IP_HEADER=cf-connecting-ip (en-tête posé par le relais d'entrée, que le visiteur ne peut pas falsifier).
 */
function clientIp(req, res, next) {
  const name = String(process.env.CLIENT_IP_HEADER || '').trim().toLowerCase();
  const v = name && String(req.headers[name] || '').trim();
  if (v && net.isIP(v)) Object.defineProperty(req, 'ip', { value: v, configurable: true });
  next();
}

/** Clé des messages entrants (SMS, e-mails), comparée en temps constant. Sans clé réglée, tout est refusé en production. */
function inboundKeyOk(req) {
  const want = process.env.INBOUND_KEY || '';
  if (!want) return process.env.NODE_ENV !== 'production';
  return crypto.timingSafeEqual(Buffer.from(sha256(want)), Buffer.from(sha256(req.query.key || '')));
}

// Le formulaire de devis peut être intégré (iframe) sur le site de l'artisan : seules ces pages peuvent être encadrées.
const FRAMEABLE = /^\/f\/[^/]+(\/merci)?\/?$/;

// Politique de contenu : tout vient d'app.ouvrago.be, sauf le paiement Stripe (redirection après un formulaire).
// 'unsafe-inline' reste nécessaire pour les petits scripts et styles écrits dans les pages.
const csp = (frameable) => [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "manifest-src 'self'",
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self' https://checkout.stripe.com https://billing.stripe.com https://wa.me https://api.whatsapp.com", // WhatsApp : bouton « Envoyer par WhatsApp »
  `frame-ancestors ${frameable ? '*' : "'self'"}`,
].join('; ');

function headers(req, res, next) {
  const frameable = FRAMEABLE.test(req.path);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  // Micro : seulement sur l'éditeur de devis (dictée), et seulement si l'artisan l'autorise.
  const mic = /^\/app\/demandes\/\d+\/devis$/.test(req.path) ? '(self)' : '()';
  res.setHeader('Permissions-Policy', `camera=(), microphone=${mic}, geolocation=(), payment=(), usb=()`);
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy', csp(frameable));
  if (!frameable) res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  // HTTPS obligatoire pendant 1 an pour le navigateur (seulement quand on est déjà en HTTPS, pas en local).
  if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
}

module.exports = { sha256, limiter, clientIp, inboundKeyOk, headers, csp, FRAMEABLE };
