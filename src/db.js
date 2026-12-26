// Base de données SQLite (fichier unique, aucune installation nécessaire).
const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const fs = require('node:fs');

function openDb(file) {
  const target = file || process.env.DATABASE_FILE || path.join(__dirname, '..', 'data', 'chauffapp.db');
  if (target !== ':memory:') fs.mkdirSync(path.dirname(target), { recursive: true });
  const db = new DatabaseSync(target);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  // fold('Éric Dupont') = 'eric dupont' : recherche sans accents ni majuscules.
  db.function('fold', { deterministic: true }, require('./clients').fold);
  migrate(db);
  return db;
}

function migrate(db) {
  db.exec(`
  CREATE TABLE IF NOT EXISTS accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT UNIQUE NOT NULL,
    company_name TEXT NOT NULL,
    owner_name TEXT,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    phone TEXT,
    sms_sender TEXT,
    city TEXT,
    zone TEXT,
    services TEXT,
    about TEXT,
    siret TEXT,
    address TEXT,
    google_review_url TEXT,
    booking_url TEXT,
    primary_color TEXT DEFAULT '#2b54d4',
    webhook_token TEXT UNIQUE NOT NULL,
    settings TEXT DEFAULT '{}',
    is_admin INTEGER DEFAULT 0,
    active INTEGER DEFAULT 1,
    plan TEXT DEFAULT 'complet',
    monthly_price INTEGER DEFAULT 99,
    last_report_month TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS leads (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    first_name TEXT, last_name TEXT, phone TEXT, email TEXT,
    address TEXT, postal_code TEXT, city TEXT,
    work_type TEXT, message TEXT, preferred_slot TEXT,
    source TEXT DEFAULT 'formulaire',
    status TEXT DEFAULT 'nouveau',
    quote_ref TEXT, quote_amount REAL,
    quote_sent_at TEXT, decided_at TEXT, completed_at TEXT,
    review_requested_at TEXT, review_clicked_at TEXT,
    client_response TEXT,
    consent INTEGER DEFAULT 0,
    opt_out_sms INTEGER DEFAULT 0, opt_out_email INTEGER DEFAULT 0,
    token TEXT UNIQUE NOT NULL,
    notes TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_leads_account ON leads(account_id, status);
  CREATE INDEX IF NOT EXISTS idx_leads_phone ON leads(account_id, phone);
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    lead_id INTEGER REFERENCES leads(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    channel TEXT NOT NULL,
    to_addr TEXT NOT NULL,
    subject TEXT, body TEXT NOT NULL, html TEXT,
    respect_window INTEGER DEFAULT 1,
    scheduled_at TEXT NOT NULL,
    status TEXT DEFAULT 'en_attente',
    sent_at TEXT, error TEXT, provider_id TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_messages_due ON messages(status, scheduled_at);
  CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    lead_id INTEGER REFERENCES leads(id) ON DELETE CASCADE,
    type TEXT NOT NULL, detail TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    admin_id INTEGER,
    expires_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS ai_usage (account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, task TEXT, created_at TEXT);
  CREATE TABLE IF NOT EXISTS app_config (key TEXT PRIMARY KEY, value TEXT);
  CREATE TABLE IF NOT EXISTS push_subs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    endpoint TEXT UNIQUE NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS opt_outs (
    phone TEXT, email TEXT, account_id INTEGER,
    created_at TEXT DEFAULT (datetime('now'))
  );
  `);
  // Colonnes ajoutées après la première version (les bases existantes sont mises à jour automatiquement).
  addColumns(db, 'accounts', { country: "TEXT DEFAULT 'BE'", is_demo: 'INTEGER DEFAULT 0', setup_fee: 'INTEGER DEFAULT 0', billing_status: "TEXT DEFAULT 'manuel'", stripe_customer_id: 'TEXT', stripe_subscription_id: 'TEXT', trade: "TEXT DEFAULT 'chauffagiste'" });
  addColumns(db, 'leads', { visit_at: 'TEXT', ai_summary: 'TEXT', ai_draft: 'TEXT', lang: "TEXT DEFAULT 'fr'" });
  // Devis fait dans l'appli (lignes en JSON, taux de TVA, suivi des ouvertures par le client)
  addColumns(db, 'leads', { job_at: 'TEXT', job_days: 'INTEGER DEFAULT 1' }); // date du chantier (agenda)
  addColumns(db, 'accounts', { agrement: 'TEXT' });
  addColumns(db, 'accounts', { trades_extra: 'TEXT' }); // autres métiers de l'artisan (clés séparées par des virgules) // n° d'agrément du technicien (chauffagiste)
  addColumns(db, 'accounts', { cgv_accepted: 'TEXT' }); // date et version des conditions générales acceptées à l'inscription
  // Pack chauffagiste : appareils des clients et entretiens réalisés (attestations)
  db.exec(`CREATE TABLE IF NOT EXISTS equipments (
    id INTEGER PRIMARY KEY AUTOINCREMENT, account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, lead_id INTEGER REFERENCES leads(id) ON DELETE CASCADE,
    kind TEXT, brand TEXT, model TEXT, fuel TEXT, power_kw REAL, serial TEXT, installed_year INTEGER, location TEXT, notes TEXT, created_at TEXT DEFAULT (datetime('now')));
  CREATE TABLE IF NOT EXISTS maintenances (
    id INTEGER PRIMARY KEY AUTOINCREMENT, account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, lead_id INTEGER REFERENCES leads(id) ON DELETE CASCADE,
    equipment_id INTEGER REFERENCES equipments(id) ON DELETE CASCADE, done_on TEXT NOT NULL, technician TEXT, works TEXT,
    co_ppm REAL, co2_pct REAL, o2_pct REAL, flue_temp REAL, efficiency REAL, draught_pa REAL, result TEXT, remarks TEXT, next_on TEXT, ref TEXT, token TEXT UNIQUE NOT NULL,
    created_at TEXT DEFAULT (datetime('now')));
  CREATE INDEX IF NOT EXISTS idx_maint_next ON maintenances(account_id, next_on);`);
  // Sessions longues (« Rester connecté ») prolongées à chaque utilisation ; suivi d'activité pour l'administration.
  addColumns(db, 'sessions', { days: 'INTEGER DEFAULT 30', persist: 'INTEGER DEFAULT 1' });
  addColumns(db, 'accounts', { last_seen_at: 'TEXT', activated_at: 'TEXT', admin_notes: 'TEXT' });
  // Paiements reçus par Ouvrago : ceux de Stripe (automatiques) et ceux encaissés à la main (virement, espèces).
  db.exec(`CREATE TABLE IF NOT EXISTS payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT, account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    paid_on TEXT NOT NULL, amount_cents INTEGER NOT NULL, kind TEXT DEFAULT 'abonnement', months INTEGER DEFAULT 1,
    method TEXT DEFAULT 'virement', note TEXT, stripe_invoice_id TEXT UNIQUE, created_at TEXT DEFAULT (datetime('now')));
  CREATE INDEX IF NOT EXISTS idx_payments_account ON payments(account_id, paid_on);`);
  // Suivi des envois : essais ratés, messages non reçus (handled_at : l'artisan s'en est occupé), nombre de SMS facturés.
  addColumns(db, 'messages', { attempts: 'INTEGER DEFAULT 0', handled_at: 'TEXT', sms_parts: 'INTEGER' });
  // email_bad : adresse refusée par la messagerie du client ; answered_at : « Il m'a répondu » ; call_alerted_at : alerte « à appeler » déjà envoyée.
  addColumns(db, 'leads', { email_bad: 'TEXT', answered_at: 'TEXT', call_alerted_at: 'TEXT' });
  addColumns(db, 'accounts', { last_call_recap: 'TEXT', sms_cap: 'INTEGER', sms_cap_alert: 'TEXT' });
  // Avant, se désinscrire chez un artisan bloquait les e-mails de tous les autres : on rend la main à ceux qui n'étaient pas concernés.
  db.exec(`UPDATE leads SET opt_out_email=0 WHERE opt_out_email=1 AND EXISTS (SELECT 1 FROM opt_outs o WHERE o.email=leads.email AND o.account_id<>leads.account_id)
    AND NOT EXISTS (SELECT 1 FROM opt_outs o WHERE o.email=leads.email AND (o.account_id=leads.account_id OR o.account_id IS NULL))`);
  // Devis fait dans un autre logiciel (Trust Up, Excel, papier…) : le PDF ou la photo joint, montré au client avec ses relances.
  db.exec(`CREATE TABLE IF NOT EXISTS quote_files (
    lead_id INTEGER PRIMARY KEY REFERENCES leads(id) ON DELETE CASCADE, account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    filename TEXT, mime TEXT NOT NULL, size INTEGER, data BLOB NOT NULL, created_at TEXT DEFAULT (datetime('now')))`);
  // Photos : jointes par le client à sa demande, logo et chantiers du mini-site. draft : photo reçue, formulaire à corriger.
  db.exec(`CREATE TABLE IF NOT EXISTS lead_photos (
    id INTEGER PRIMARY KEY AUTOINCREMENT, lead_id INTEGER REFERENCES leads(id) ON DELETE CASCADE, account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    draft TEXT, mime TEXT NOT NULL, size INTEGER, data BLOB NOT NULL, created_at TEXT DEFAULT (datetime('now')));
    CREATE INDEX IF NOT EXISTS idx_photos_lead ON lead_photos(lead_id);
    CREATE INDEX IF NOT EXISTS idx_photos_account ON lead_photos(account_id, size);
    CREATE TABLE IF NOT EXISTS account_images (
    id INTEGER PRIMARY KEY AUTOINCREMENT, account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    kind TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER, data BLOB NOT NULL, created_at TEXT DEFAULT (datetime('now')));
    CREATE INDEX IF NOT EXISTS idx_images_account ON account_images(account_id, kind)`);
  // Visite demandée par le client, en attente de l'accord de l'artisan ; clé du formulaire (un envoi en double ne crée pas deux fiches).
  addColumns(db, 'leads', { visit_pending: 'INTEGER DEFAULT 0', form_key: 'TEXT' });
  db.exec('CREATE INDEX IF NOT EXISTS idx_leads_form ON leads(account_id, form_key)');
  // Équipe : accès d'un ouvrier ou d'un associé, avec son propre mot de passe.
  db.exec(`CREATE TABLE IF NOT EXISTS members (
    id INTEGER PRIMARY KEY AUTOINCREMENT, account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
    role TEXT NOT NULL DEFAULT 'ouvrier', password_hash TEXT, invite_hash TEXT, invite_expires TEXT, last_seen_at TEXT, created_at TEXT)`);
  addColumns(db, 'sessions', { member_id: 'INTEGER' });
  // Agenda relié (adresse secrète), envoi des devis acceptés vers la facturation, notes de l'équipe.
  addColumns(db, 'accounts', { ical_token: 'TEXT', billing_email: 'TEXT' });
  addColumns(db, 'leads', { crew_notes: 'TEXT', billed_key: 'TEXT' });
  addColumns(db, 'accounts', { reviews_url: 'TEXT', about_nl: 'TEXT', services_nl: 'TEXT' });
  // Relance en deux temps (après la relance automatique, l'artisan appelle) et nouvelles tentatives d'envoi.
  addColumns(db, 'leads', { call_next_at: 'TEXT', call_done_at: 'TEXT', call_attempts: 'INTEGER DEFAULT 0' });
  addColumns(db, 'messages', { attempts: 'INTEGER DEFAULT 0' });
  addColumns(db, 'accounts', { last_call_digest: 'TEXT', inbound_token: 'TEXT' });
  // Devis reçus par e-mail (copie cachée ou transfert) : chaque e-mail n'est traité qu'une fois.
  db.exec(`CREATE TABLE IF NOT EXISTS inbound_emails (message_id TEXT PRIMARY KEY, account_id INTEGER, lead_id INTEGER, created_at TEXT DEFAULT (datetime('now')))`);
  // Visites d'ouvrago.be : des totaux seulement, rien sur les visiteurs (voir visites.js). source vide = venu d'une autre page du site.
  db.exec(`CREATE TABLE IF NOT EXISTS site_visits (day TEXT NOT NULL, page TEXT NOT NULL, source TEXT NOT NULL, visits INTEGER NOT NULL DEFAULT 0, views INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, page, source)) WITHOUT ROWID`);
  // Mot de passe oublié : on ne garde que l'empreinte du lien envoyé (valable 1 heure, une seule fois).
  db.exec(`CREATE TABLE IF NOT EXISTS password_resets (token_hash TEXT PRIMARY KEY, account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, expires_at TEXT NOT NULL)`);
  // Démarrage guidé masqué par l'artisan ; résiliation demandée depuis la page Abonnement (date de fin AAAA-MM-JJ).
  addColumns(db, 'accounts', { onboarding_hidden: 'INTEGER DEFAULT 0', cancel_requested_at: 'TEXT', cancel_on: 'TEXT' });
  // Un client, plusieurs projets : toutes les fiches d'un même client portent le même client_id (voir clients.js).
  addColumns(db, 'leads', { client_id: 'INTEGER', client_split: 'INTEGER DEFAULT 0' });
  db.exec('CREATE INDEX IF NOT EXISTS idx_leads_client ON leads(account_id, client_id)');
  require('./clients').backfill(db);
  // Double connexion de l'administrateur (code à 6 chiffres) : `mfa` = connexion ouverte avec ce code.
  addColumns(db, 'accounts', { totp_secret: 'TEXT', totp_enabled_at: 'TEXT', totp_last: 'INTEGER DEFAULT 0', totp_recovery: 'TEXT' });
  addColumns(db, 'sessions', { mfa: 'INTEGER DEFAULT 0' });
  // Mois offert (jours d'essai Stripe ; vide = réglage général) ; date de résiliation, notée quel que soit l'écran qui résilie.
  addColumns(db, 'accounts', { pioneer: 'INTEGER DEFAULT 0', trial_days: 'INTEGER', closed_at: 'TEXT', erased_at: 'TEXT' });
  db.exec(`CREATE TRIGGER IF NOT EXISTS compte_resilie AFTER UPDATE OF billing_status, active ON accounts
    WHEN NEW.billing_status='resilie' AND NEW.active=0 AND NEW.closed_at IS NULL
    BEGIN UPDATE accounts SET closed_at=strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id=NEW.id; END;
  CREATE TRIGGER IF NOT EXISTS compte_reactive AFTER UPDATE OF billing_status, active ON accounts
    WHEN NEW.active=1 AND NEW.closed_at IS NOT NULL
    BEGIN UPDATE accounts SET closed_at=NULL WHERE id=NEW.id; END;`);
  addColumns(db, 'leads', { quote_lines: 'TEXT', quote_vat: 'REAL', quote_notes: 'TEXT', quote_valid_days: 'INTEGER', quote_views: 'INTEGER DEFAULT 0', quote_viewed_at: 'TEXT' }); // début du créneau de visite choisi (UTC)
  // Devis solides : TVA par ligne, remise, acompte, et préférences de devis de l'artisan (franchise, IBAN, conditions…).
  addColumns(db, 'leads', { quote_regime: 'TEXT', quote_discount: 'TEXT', quote_deposit: 'TEXT', quote_vat_ok: 'INTEGER DEFAULT 0', quote_withdraw: 'TEXT', client_vat: 'TEXT',
    deposit_asked_at: 'TEXT', deposit_received_at: 'TEXT', deposit_received: 'REAL' });
  addColumns(db, 'accounts', { quote_prefs: 'TEXT' });
  // Mini-site sur le domaine de l'artisan : domaine branché, date de vérification, domaine demandé (voir domaine.js).
  addColumns(db, 'accounts', { domain: 'TEXT', domain_live_at: 'TEXT', domain_wish: 'TEXT' });
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_accounts_domain ON accounts(domain) WHERE domain IS NOT NULL");
  addColumns(db, 'messages', { attach: 'TEXT' }); // pièce jointe de l'e-mail : { "version": n° de quote_versions }
  // Chaque devis envoyé est copié tel quel : le client répond à cette copie, que personne ne peut plus modifier.
  db.exec(`CREATE TABLE IF NOT EXISTS quote_versions (
    id INTEGER PRIMARY KEY AUTOINCREMENT, account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, lead_id INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
    version INTEGER NOT NULL, ref TEXT, state TEXT NOT NULL DEFAULT 'envoye', content TEXT NOT NULL, hash TEXT NOT NULL, amount REAL,
    file BLOB, file_mime TEXT, file_name TEXT, sent_at TEXT NOT NULL, valid_until TEXT, late INTEGER DEFAULT 0, created_at TEXT NOT NULL,
    decided_at TEXT, decided_by TEXT, signer_name TEXT, signer_ip TEXT, signer_ua TEXT, chosen TEXT, start_early INTEGER DEFAULT 0, signature TEXT,
    withdrawn_at TEXT, withdrawn_name TEXT, pdf BLOB, UNIQUE(lead_id, version));
  CREATE TABLE IF NOT EXISTS price_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT, account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    label TEXT NOT NULL, unit TEXT, price REAL NOT NULL, vat REAL, uses INTEGER DEFAULT 0, created_at TEXT NOT NULL, UNIQUE(account_id, label));`);
}

function addColumns(db, table, cols) {
  const have = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name));
  for (const [name, def] of Object.entries(cols)) if (!have.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${def}`);
}

module.exports = { openDb };
