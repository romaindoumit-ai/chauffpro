// Articles de la rubrique « Conseils » du site vitrine (ouvrago.be/conseils.html).
// Pour ajouter un article : copier un bloc, changer slug / titre / date / texte, puis « npm run site ».
// Le texte est du HTML simple : <p>, <h2>, <ul>, <blockquote>. Pas de chiffre inventé, pas de faux témoignage.

module.exports = [
  {
    slug: 'appel-manque-artisan',
    title: 'Appel manqué sur chantier : comment ne plus perdre le client',
    short: 'Appel manqué sur chantier : ne plus perdre le client',
    description: "Vous êtes sur un toit ou sous un évier quand un client appelle. Voici comment éviter qu'il appelle l'artisan suivant : messagerie, SMS de rappel, créneaux de rappel et formulaire.",
    date: '2026-12-02',
    minutes: 5,
    body: `
<p>Un client cherche un plombier, un électricien ou un chauffagiste. Il tape « plombier Ixelles » dans Google, ouvre deux ou trois fiches et appelle le premier numéro. Vous êtes sous un évier, les mains mouillées. Le téléphone sonne dans la camionnette. Le client tombe sur la messagerie, ne laisse pas de message, et appelle le numéro suivant.</p>
<p>Ce scénario, tous les artisans le connaissent. Le client n'est pas de mauvaise volonté : il a une fuite, une chaudière en panne ou un projet qui lui tient à cœur, et il veut une réponse. Celui qui répond le premier a souvent le chantier.</p>

<h2>Pourquoi le client ne rappelle pas</h2>
<p>Quand un particulier appelle un artisan qu'il ne connaît pas, il n'a pas encore de lien avec lui. Il ne sait pas si vous allez rappeler, ni quand. Laisser un message sur un répondeur, pour beaucoup de gens, c'est déjà un effort. Et pendant ce temps, Google lui propose dix autres numéros.</p>
<p>Le problème n'est donc pas l'appel manqué en lui-même. C'est le silence qui suit. Si le client sait tout de suite que sa demande est prise en compte, il attend. S'il n'entend rien, il continue à chercher.</p>

<h2>1. Une messagerie qui dit quelque chose d'utile</h2>
<p>La plupart des messageries d'artisans disent « Vous êtes bien chez X, laissez un message ». C'est mieux que rien, mais on peut faire beaucoup mieux en trente secondes d'enregistrement :</p>
<ul>
<li>dire que vous êtes sur un chantier et que vous rappelez le jour même (ou le soir, ou le lendemain matin : promettez ce que vous pouvez tenir) ;</li>
<li>demander de laisser le nom, la commune et le type de travaux ;</li>
<li>pour une urgence, dire ce que le client peut faire en attendant (couper l'eau au compteur, par exemple).</li>
</ul>
<blockquote>« Bonjour, vous êtes chez Martin Plomberie. Je suis sur un chantier et je vous rappelle aujourd'hui avant 18 h. Laissez votre nom, votre commune et ce dont vous avez besoin. En cas de fuite, coupez l'eau au compteur en attendant. Merci ! »</blockquote>

<h2>2. Un SMS envoyé juste après l'appel</h2>
<p>Un SMS arrive même quand le client ne veut pas parler à un répondeur. Il le lit dans la minute. Un message court suffit :</p>
<blockquote>« Bonjour, ici Martin Plomberie. Désolé, j'étais sur un chantier. Je vous rappelle dès que possible. Pour gagner du temps, vous pouvez décrire votre demande ici : [lien] »</blockquote>
<p>Le lien mène à un petit formulaire : type de travaux, adresse, photos, moment préféré pour être rappelé. Quand vous rappelez, vous savez déjà de quoi il s'agit. Vous pouvez même dire tout de suite si c'est dans vos cordes.</p>
<p>Le faire à la main, c'est possible, mais c'est justement quand vous êtes occupé que vous ratez les appels. C'est le genre de tâche qu'il vaut mieux automatiser.</p>

<h2>3. Des créneaux de rappel fixes</h2>
<p>Rappeler « dès que possible » finit souvent par « ce soir, si j'y pense ». Bloquez plutôt deux moments par jour pour rappeler : à la pause de midi et en fin de journée, par exemple. Le client sait à quoi s'attendre, et vous ne passez pas la journée à décrocher entre deux tuyaux.</p>
<p>Si vous travaillez à deux, décidez qui rappelle. Rien n'agace plus un client que d'être rappelé deux fois, ou pas du tout parce que chacun pensait que l'autre l'avait fait.</p>

<h2>4. Un formulaire de demande de devis bien visible</h2>
<p>Beaucoup de clients préfèrent écrire plutôt qu'appeler, surtout le soir. Si votre site ou votre fiche Google n'a qu'un numéro de téléphone, ces clients-là passent leur chemin. Un bouton « Demander un devis » sur votre site et sur votre fiche Google leur permet de vous contacter à 22 h, sans vous déranger. Vous les rappelez le lendemain, avec les photos déjà sous les yeux.</p>
<p>Gardez le formulaire court : nom, téléphone, commune, type de travaux, photos. Chaque question en plus, c'est des clients en moins qui vont jusqu'au bout.</p>

<h2>5. Noter chaque demande au même endroit</h2>
<p>Entre les appels, les SMS, les e-mails, WhatsApp et les papiers dans la camionnette, il est facile d'oublier quelqu'un. Une seule liste, même un simple carnet, où chaque demande est notée avec la date et ce qui a été fait, évite de perdre des clients par simple oubli.</p>

<h2>En résumé</h2>
<ul>
<li>Le client qui tombe sur votre messagerie a besoin d'un signe rapide qu'il sera rappelé.</li>
<li>Un SMS automatique avec un lien vers un formulaire garde le contact pendant que vous travaillez.</li>
<li>Des créneaux de rappel fixes et une seule liste de demandes évitent les oublis.</li>
</ul>
`,
  },
  {
    slug: 'relancer-un-devis',
    title: 'Relancer un devis sans réponse : quand le faire et quoi écrire',
    short: 'Relancer un devis sans réponse',
    description: "Un devis sans réponse n'est pas un refus. Quand relancer (J+2, J+7, J+14), par quel canal, et trois modèles de messages simples à copier pour les artisans.",
    date: '2026-12-02',
    minutes: 6,
    body: `
<p>Vous avez fait la visite, pris les mesures, passé une soirée sur le devis. Vous l'envoyez. Et puis plus rien. Pas de oui, pas de non. Au bout de trois semaines, vous vous dites que c'est perdu.</p>
<p>Souvent, ce n'est pas le cas. Un client qui ne répond pas n'a pas forcément dit non. Il a peut-être reçu votre devis un soir où il était fatigué, il attend l'avis de son conjoint, il compare avec un autre devis, ou il a tout simplement oublié. Une relance bien faite, au bon moment, suffit souvent à relancer la discussion.</p>

<h2>Pourquoi les artisans ne relancent pas</h2>
<p>Les raisons reviennent toujours : pas le temps, peur de paraître insistant, ou l'impression que si le client voulait, il aurait répondu. Pourtant, pour le client, une relance polie est plutôt un bon signe. Elle montre que vous êtes organisé et que son chantier vous intéresse. C'est exactement ce qu'il attend d'un artisan à qui il va ouvrir sa maison.</p>

<h2>Quand relancer : un rythme simple</h2>
<p>Pas besoin d'un système compliqué. Un rythme en trois temps fonctionne bien pour la plupart des travaux chez les particuliers :</p>
<ul>
<li><strong>J+2</strong> : vérifier que le devis est bien arrivé et proposer de répondre aux questions. C'est le moment où le client le lit vraiment.</li>
<li><strong>J+7</strong> : relancer gentiment, en rappelant un point concret (délai, disponibilité, élément du devis).</li>
<li><strong>J+14</strong> : dernière relance, qui laisse la porte ouverte sans insister.</li>
</ul>
<p>Après ça, on arrête. Et surtout, on arrête dès que le client répond, même pour dire non. Rien n'est plus agaçant que de recevoir une relance automatique après avoir déjà répondu.</p>
<p>Pour un gros chantier (rénovation complète, toiture), vous pouvez espacer un peu plus. Pour un dépannage, au contraire, la relance à J+2 est souvent la seule utile.</p>

<h2>Par quel canal</h2>
<p>Utilisez le canal par lequel le client vous a contacté. S'il vous a appelé, un SMS est plus naturel qu'un long e-mail. S'il a écrit par e-mail, répondez dans le même fil, pour qu'il retrouve le devis d'un clic. Dans tous les cas, mettez le lien vers le devis ou le PDF à portée de main : le client ne doit pas avoir à le chercher.</p>

<h2>Trois modèles à copier</h2>
<p>Adaptez-les à votre façon de parler. L'important est de rester court et de donner une raison simple de répondre.</p>
<p><strong>J+2, le devis est-il bien arrivé ?</strong></p>
<blockquote>« Bonjour Madame Dubois, je voulais vérifier que vous avez bien reçu le devis pour la salle de bain. Si quelque chose n'est pas clair, je peux vous l'expliquer en deux minutes au téléphone. Bonne journée, Karim. »</blockquote>
<p><strong>J+7, un détail concret</strong></p>
<blockquote>« Bonjour Madame Dubois, je reviens vers vous pour le devis de la salle de bain. J'organise mon planning de janvier : si vous souhaitez que les travaux se fassent avant février, je peux vous réserver une semaine. Dites-moi si vous avez des questions. Karim. »</blockquote>
<p><strong>J+14, la porte ouverte</strong></p>
<blockquote>« Bonjour Madame Dubois, je ne veux pas vous déranger plus longtemps. Si le projet est reporté ou si vous avez choisi une autre solution, pas de souci, un petit mot me suffit. Et si vous voulez en reparler plus tard, je reste disponible. Karim. »</blockquote>
<p>Le dernier message est souvent celui qui obtient le plus de réponses : il permet au client de dire non sans gêne, ou de se rendre compte qu'il avait oublié.</p>

<h2>Ce qu'il vaut mieux éviter</h2>
<ul>
<li><strong>La fausse urgence</strong> (« offre valable jusqu'à vendredi » quand ce n'est pas vrai). Le client le sent, et ça abîme la confiance.</li>
<li><strong>Baisser le prix tout de suite.</strong> Demandez plutôt ce qui bloque. C'est parfois le délai, parfois un poste du devis mal compris, rarement le total.</li>
<li><strong>Relancer pendant des mois.</strong> Trois relances suffisent. Au-delà, notez le devis comme perdu et passez à autre chose.</li>
</ul>

<h2>Savoir quand le client a ouvert le devis</h2>
<p>Si vous envoyez vos devis par un lien plutôt qu'en pièce jointe, certains outils vous disent quand le client l'a ouvert. C'est très utile : un client qui ouvre le devis trois fois en deux jours y réfléchit sérieusement. C'est le bon moment pour un coup de fil.</p>

<h2>En résumé</h2>
<ul>
<li>Un devis sans réponse n'est pas un refus.</li>
<li>Relancez à J+2, J+7 et J+14, par le canal du client, puis arrêtez.</li>
<li>Des messages courts, polis, avec une raison concrète de répondre.</li>
<li>Arrêtez dès que le client répond, même pour dire non.</li>
</ul>
`,
  },
  {
    slug: 'avis-google-artisan',
    title: 'Avis Google : comment un artisan peut en obtenir plus, sans gêner ses clients',
    short: 'Avis Google pour artisans',
    description: "Les avis Google comptent pour être trouvé et choisi. Quand demander un avis, comment le faire simplement, comment répondre aux avis, et ce que Google interdit.",
    date: '2026-12-02',
    minutes: 6,
    body: `
<p>Quand quelqu'un cherche « électricien Schaerbeek » ou « chauffagiste Namur », Google affiche une carte avec trois artisans, leurs étoiles et leur nombre d'avis. Ces avis jouent un rôle dans l'ordre d'affichage, et surtout dans le choix du client : entre un artisan avec quatre avis et un autre avec quarante, beaucoup de gens appellent le second.</p>
<p>Pourtant, la plupart des clients satisfaits ne laissent jamais d'avis. Pas parce qu'ils ne veulent pas, mais parce que personne ne le leur demande, ou pas au bon moment.</p>

<h2>Avant tout : une fiche Google Business à jour</h2>
<p>Les avis s'affichent sur votre fiche Google Business (l'ancien « Google My Business »). Si vous n'en avez pas, c'est la première chose à faire : elle est gratuite. Vérifiez qu'elle contient :</p>
<ul>
<li>le bon nom, le bon numéro de téléphone et votre zone d'intervention ;</li>
<li>les bonnes catégories (« Plombier », « Électricien »…) ;</li>
<li>vos horaires, quelques photos de chantiers et un lien vers votre site ou votre formulaire de devis.</li>
</ul>
<p>Dans la fiche, Google vous donne un lien court à partager pour recevoir des avis (bouton « Demander des avis »). Gardez-le sous la main : c'est ce lien que vous enverrez à vos clients.</p>

<h2>Le bon moment pour demander</h2>
<p>Le meilleur moment, c'est juste après la fin du chantier, quand le client est content et que le résultat est sous ses yeux : la chaudière chauffe, la salle de bain est finie, la fuite est réparée. Une semaine plus tard, l'enthousiasme est retombé et il est passé à autre chose.</p>
<p>Concrètement : vous pouvez demander de vive voix en partant, puis envoyer le lien par SMS ou par e-mail le jour même. La demande orale crée l'engagement, le lien rend la chose facile.</p>

<h2>Quoi écrire</h2>
<p>Court, personnel, avec le lien direct. Par exemple :</p>
<blockquote>« Bonjour Monsieur Janssens, merci encore pour votre confiance pour le remplacement de la chaudière. Votre avis sur Google m'aiderait beaucoup, qu'il soit court ou détaillé : [lien]. Ça prend une minute. Bonne soirée, Thomas. »</blockquote>
<p>Si le client n'a pas réagi après quelques jours, un seul rappel suffit. Au-delà, ça devient insistant.</p>

<h2>Ce que Google interdit</h2>
<p>Les règles de Google sur les avis sont strictes, et une fiche peut être sanctionnée si on ne les respecte pas. Les principales :</p>
<ul>
<li><strong>Pas de contrepartie</strong> : pas de remise, de cadeau ou de concours en échange d'un avis.</li>
<li><strong>Pas de tri des clients</strong> : on ne demande pas un avis seulement à ceux dont on sait qu'ils sont contents. La demande doit être la même pour tous.</li>
<li><strong>Pas de faux avis</strong> : ni écrits par vous, vos proches ou vos employés, ni achetés.</li>
</ul>
<p>La meilleure stratégie reste la plus simple : demander à chaque client, systématiquement, après chaque chantier.</p>

<h2>Répondre aux avis, y compris aux mauvais</h2>
<p>Répondre aux avis montre aux futurs clients que vous êtes sérieux et présent. Pour un avis positif, un merci personnalisé suffit (« Merci Madame Peeters, ravi que la nouvelle salle de bain vous plaise ! »).</p>
<p>Pour un avis négatif, ne répondez pas à chaud. Le lendemain, répondez calmement, sans vous justifier longuement : reconnaissez le problème s'il y en a un, expliquez ce que vous avez fait ou proposez d'en parler au téléphone. Les futurs clients lisent surtout votre réponse : elle compte souvent plus que l'avis lui-même.</p>

<h2>Le faire sans y penser</h2>
<p>Le vrai problème, c'est d'y penser à chaque fois, en fin de journée, quand on est fatigué. Quelques solutions simples :</p>
<ul>
<li>un rappel dans votre téléphone à chaque fin de chantier ;</li>
<li>un modèle de SMS enregistré, à copier-coller ;</li>
<li>ou un outil qui envoie la demande tout seul quand vous marquez le chantier comme terminé.</li>
</ul>

<h2>En résumé</h2>
<ul>
<li>Une fiche Google Business complète, avec votre lien d'avis.</li>
<li>Une demande à chaque client, juste après le chantier, avec un lien direct.</li>
<li>Un seul rappel, jamais de contrepartie, jamais de tri.</li>
<li>Une réponse à chaque avis, surtout aux mauvais.</li>
</ul>
`,
  },
];
