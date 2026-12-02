# Sécurité d'Ouvrago

Audit du 2 décembre 2026. Ce qui est protégé dans le logiciel, et ce que Romain doit faire lui-même dans ses comptes.

## Ce que le logiciel fait déjà

| Sujet | Protection |
|---|---|
| Mots de passe | Chiffrés (scrypt, sel unique). Jamais stockés en clair. 10 caractères minimum à l'inscription et au changement. |
| Connexion | 10 essais ratés par connexion internet et 8 par compte, puis 15 minutes de blocage. Même temps de réponse que le compte existe ou non. |
| Sessions | Cookie `HttpOnly`, `Secure`, `SameSite=Lax`. En base, seule l'empreinte du jeton est gardée (une copie de la base ne permet pas de se connecter). Artisans : 1 an glissant. Administrateur : 30 jours glissants. Sessions expirées effacées chaque heure. |
| Changement de mot de passe | Ancien mot de passe exigé ; les autres appareils sont déconnectés. |
| Isolation entre artisans | Chaque page et chaque action de l'espace artisan vérifie que la fiche appartient au compte connecté. Testé : un artisan ne peut ni voir, ni modifier, ni supprimer un client d'un autre. |
| Administration | Réservée au compte administrateur. Mot de passe provisoire d'un artisan affiché une seule fois, jamais dans l'adresse de la page. Ouverture d'un compte artisan notée dans les journaux Render. |
| Formulaires piégés (CSRF) | Les actions de l'espace connecté refusent les requêtes venant d'un autre site. |
| Injection de code (XSS) | Tout texte saisi est échappé à l'affichage (testé sur toutes les pages avec du code piégé dans chaque champ). Politique de contenu (CSP) en plus. |
| Injection SQL | Toutes les requêtes sont paramétrées. |
| Clickjacking | L'appli ne peut pas être affichée dans un cadre d'un autre site, sauf le formulaire de devis (fait pour être intégré). |
| En-têtes HTTP | CSP, HSTS (HTTPS forcé 1 an), X-Frame-Options, nosniff, Referrer-Policy, Permissions-Policy, COOP, sur l'appli et sur ouvrago.be. |
| Formulaires publics | 8 envois par heure et par connexion ; champ piège anti-robots ; démo : 10 par heure ; inscription : 6 par heure. |
| Import de contacts | 15 Mo maximum, 5 000 lignes, décompression limitée (un faux .xlsx ne peut pas saturer le serveur), aucun message envoyé. |
| Liens externes | Lien d'avis Google et agenda en ligne : `https://` obligatoire (pas de lien piégé). Notifications : seulement vers Google, Apple, Mozilla, Microsoft. |
| Paiements | Messages Stripe vérifiés par signature. Aucune donnée de carte ne passe par Ouvrago. |
| Secrets | Clés (Brevo, Stripe, Anthropic, mot de passe admin) uniquement dans Render › Environment, jamais dans le code. Historique Git vérifié : aucune clé. |
| Dépendances | 4 seulement (express, stripe, web-push, SDK Anthropic). `npm audit` : 0 vulnérabilité. |
| Sauvegardes | Disque Render : copie automatique chaque jour (gardée 7 jours). En plus : bouton « Télécharger une sauvegarde » sur /admin. |

## À faire par Romain (dans cet ordre)

1. **Régénérer la clé Brevo** (elle a été collée en clair dans une conversation le 2/12) : Brevo › SMTP et API › Clés API › créer une nouvelle clé, la coller dans Render › ouvrago-app › Environment › `BREVO_API_KEY`, enregistrer, puis **supprimer l'ancienne clé** dans Brevo. Faire ensuite un envoi de test.
2. **Double authentification (2FA)** partout, avec une appli (Google Authenticator, Microsoft Authenticator ou le trousseau de l'iPhone), et garder les codes de secours dans un endroit sûr :
   - GitHub (Settings › Password and authentication) : le code du logiciel.
   - Render (Account Settings › Two-factor) : le serveur et les clés.
   - Brevo (Mon profil › Sécurité) : les e-mails envoyés au nom d'Ouvrago.
   - Google / Gmail (myaccount.google.com › Sécurité › Validation en deux étapes) : la boîte qui reçoit tout.
   - OVH (Mon compte › Sécurité) : le domaine. Quelqu'un qui le contrôle peut détourner ouvrago.be et les e-mails.
   - Stripe, le jour où le compte est créé.
3. **Mot de passe admin d'Ouvrago** : s'il est court ou déjà utilisé ailleurs, le changer (Réglages › Mot de passe, 10 caractères minimum, idéalement un gestionnaire de mots de passe). Ensuite, la variable `ADMIN_PASSWORD` dans Render ne sert plus à rien (elle ne sert qu'à créer le compte la toute première fois) : la supprimer.
4. **Sauvegarde hors de Render** une fois par mois : /admin › « Télécharger une sauvegarde », ranger le fichier dans un dossier chiffré (pas en pièce jointe d'un e-mail). Il contient les données de tous les clients.
5. **Après la fusion de la PR** : Render › Blueprint « ouvrago » › Manual sync si les en-têtes de ouvrago.be ne sont pas appliqués automatiquement.
6. **Verrouillage OVH du domaine** (« Protection contre le transfert » activée) et renouvellement automatique de ouvrago.be.

## Bonnes habitudes

- Ne jamais coller une clé API, un mot de passe ou un code dans une conversation, un e-mail ou un document partagé.
- Un e-mail qui demande de « vérifier votre compte Render / Brevo / Stripe » : ne pas cliquer, aller sur le site directement.
- Si un ordinateur ou un téléphone est perdu : changer le mot de passe Ouvrago (déconnecte les autres appareils) et ceux de Google et GitHub.
