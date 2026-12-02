/* Minimal i18n for the Secret Santa UI. No deps, CSP-safe (same-origin only).
 * Supported: en, fr, ga (Gaeilge). Stored choice in localStorage wins;
 * otherwise the browser/system language prevails (navigator.language).
 * Usage: SantaI18n.t("key", { name }), SantaI18n.lang, SantaI18n.setLang("fr").
 * Static HTML uses data-i18n="key" (+ data-i18n-ph="key" for placeholders,
 * data-i18n-aria="key" for aria-label, data-i18n-title="key" for title,
 * data-i18n-content="key" for meta content). Dynamic JS calls .t() directly. */
"use strict";

const SantaI18n = (() => {
  const SUPPORTED = ["en", "fr", "ga"];
  const STORE_KEY = "santa-lang";

  const STRINGS = {
    en: {
      "meta.title.index": "Secret Santa — My events",
      "meta.title.event": "Secret Santa — Event",
      brand: "Secret Santa",
      "header.checking": "Checking session…",
      "header.sessionFailed": "Session check failed ({error})",
      "header.login": "Login",
      "header.signedInAs": "Signed in as {who} ",
      "header.logout": "Logout",
      "header.displayName": "Display name: {who}",
      "header.devPrefix": " Dev login: ",
      "header.devUserPh": "username",
      "header.devLogin": "Dev login",
      "login.title": "Secret Santa",
      "login.tagline": "Please log in to see your events.",
      "login.sso": "Login with PotatoID",
      "santa.wiii": "Santa says wiiii — click for a spin",
      "music.playing": "Christmas music on — activate to mute",
      "music.muted": "Christmas music muted — activate to unmute",
      "music.metalOn": "Metal mode on — activate to return to normal",
      "music.status.metalOn": "Metal mode on",
      "music.status.metalOff": "Back to normal music",
      "music.status.failed": "Music unavailable — playback stopped",
      "events.heading": "My events",
      "events.empty": "No events yet — create one below.",
      "events.count.one": "{n} event",
      "events.count.other": "{n} events",
      "events.unnamed": "(unnamed)",
      "events.role.organiser": "organiser",
      "events.role.member": "member",
      "events.status.draft": "draft",
      "events.status.drawn": "drawn",
      "create.heading": "Create event",
      "create.name": "Name",
      "create.namePh": "e.g. Family Christmas 2026",
      "create.description": "Description",
      "create.descriptionPh": "Optional details",
      "create.budgetAmount": "Budget amount (in euro)",
      "create.submit": "Create event",
      "create.emailNote": "Every participant will receive an email when you publish the event.",
      "footer.baseline": "made with love by the Patates for the Patates",
      "footer.count.one": "Secret Santa — {n} event",
      "footer.count.other": "Secret Santa — {n} events",
      "footer.languageLabel": "Language:",
      "footer.github": "View the project on GitHub",
      "event.back": "← Back to events",
      "event.loginTitle": "Event",
      "event.loginText": "Please log in to see this event.",
      "event.missingId": "Missing event id. Go back to the events list.",
      "event.loading": "Loading…",
      "event.budget": "Budget",
      "event.description": "Description",
      "event.dash": "—",
      "event.badge.draft": "Draft",
      "event.badge.drawn": "Drawn",
      "event.badge.organiser": "Organiser",
      "event.badge.member": "Member",
      "nav.roster": "Roster",
      "nav.exclusions": "Exclusions",
      "nav.giftee": "Giftee",
      "nav.profile": "Profile",
      "nav.wishlist": "Wishlist",
      "nav.directory": "Directory",
      "edit.heading": "Edit event",
      "edit.name": "Name",
      "edit.description": "Description",
      "edit.budgetAmount": "Budget amount (in euro)",
      "edit.submit": "Save changes",
      "roster.heading": "Roster",
      "roster.organiserTag": "Organiser",
      "roster.remove": "Remove",
      "roster.already": " (already in roster)",
      "invite.heading": "Invite participant",
      "invite.searchLabel": "Search users",
      "invite.searchPh": "name",
      "invite.search": "Search",
      "invite.add": "Add",
      "invite.noUsers": "No users found.",
      "exclusions.heading": "Exclusions",
      "exclusions.hint":
        "Pairs that must not gift each other. Nobody can ever gift themselves, so there is no need to exclude someone with themselves.",
      "exclusions.giver": "Giver",
      "exclusions.recipient": "Recipient",
      "exclusions.mutual": "Mutual",
      "exclusions.mutualTag": " mutual",
      "exclusions.add": "Add exclusion",
      "exclusions.pickTwo": "Pick two participants for the exclusion.",
      "exclusions.self":
        "Someone cannot be excluded with themselves — nobody ever gifts themselves.",
      "draw.heading": "Publish & draw",
      "draw.hint":
        "Publishing generates the matches and reveals the event to participants. Roster and exclusions lock after publish. Every participant will receive an email with a link to reveal their giftee.",
      "draw.submit": "Publish & draw",
      "draw.needTwo":
        "Add at least 2 participants to publish — currently {n}. Publish is disabled until then.",
      "draw.ready": "Ready to publish with {n} participant{s}",
      "draw.readyExcl.one": " and {x} exclusion",
      "draw.readyExcl.other": " and {x} exclusions",
      "draw.readyTail": ". Publishing generates the matches and reveals the event to participants.",
      "draw.emailNote":
        "Every participant will receive an email with a link to reveal their giftee.",
      "draw.confirm": "Publish now? Each of the {n} participants will receive an email.",
      "draw.published":
        "Published! {sent} email(s) sent, {skipped} skipped (no address), {failed} failed.",
      "draw.impossibleShort": "No valid draw with {n} participants",
      "draw.impossibleShortNoN": "No valid draw",
      "draw.impossibleGiven": " given these exclusions: {list}",
      "draw.impossibleTail":
        ". Nobody can gift themselves, so tight exclusions in a small group can block every combination — remove or loosen a pair and try again.",
      "giftee.heading": "My giftee",
      "giftee.yours": "Your giftee: {name} 🎁",
      "giftee.waiting": "The draw has not happened yet — come back after the organiser draws. 🎄",
      "giftee.blind":
        "Even organisers cannot see other people’s assignments — only your own giftee is revealed to you.",
      "profile.heading": "My shipping profile",
      "profile.street": "Street",
      "profile.streetPh.FR": "12 rue de la Grande Rue",
      "profile.streetPh.IE": "10 Grafton Street",
      "profile.streetPh.OTHER": "Street and number",
      "profile.city": "City",
      "profile.cityPh.FR": "Hameau des Patates",
      "profile.cityPh.IE": "Dublin",
      "profile.cityPh.OTHER": "City",
      "profile.postal": "Postal code",
      "profile.postalPh.FR": "75001",
      "profile.postalPh.IE": "D02 X285",
      "profile.postalPh.OTHER": "Postal code",
      "profile.country": "Country",
      "profile.choose": "Choose…",
      "profile.notes": "Notes",
      "profile.save": "Save profile",
      "profile.edit": "Edit profile",
      "profile.cancel": "Cancel",
      "profile.saved": "Profile saved.",
      "profile.fixFields": "Please fix the highlighted address fields.",
      "profile.noInfo": "No shipping info yet.",
      "profile.shipping": "Shipping",
      "profile.addrHint": "Start typing your street and city — pick a suggestion for each.",
      "profile.addrHint.FR": "Suggestions by BAN (Base Adresse Nationale).",
      "profile.addrHint.IE": "Suggestions by Photon / OpenStreetMap; EircodesVerified by An Post.",
      "profile.addrHint.OTHER":
        "Start typing your street — pick a suggestion to autofill city and postal code.",
      "profile.fallback": "Suggestions unavailable — you can save a typed address.",
      "profile.pickStreet": "Pick a suggested street from the list.",
      "profile.pickCity": "Pick a suggested city from the list.",
      "profile.errStreetShort": "Enter a street with number and name (e.g., 10 Rue de la Paix).",
      "profile.errCity": "Enter a city.",
      "profile.errCountry": "Choose a country.",
      "profile.errPostalFR": "French postal codes are 5 digits (e.g., 75001).",
      "profile.errPostalIE":
        "Irish Eircodes look like D02 X285 (3 characters, space, 4 characters).",
      "profile.errPostalOther": "Enter a valid postal code (3–12 characters).",
      "profile.country.France": "France",
      "profile.country.Ireland": "Ireland",
      "profile.country.Belgium": "Belgium",
      "profile.country.Germany": "Germany",
      "profile.country.Spain": "Spain",
      "profile.country.Italy": "Italy",
      "profile.country.Netherlands": "Netherlands",
      "profile.country.United Kingdom": "United Kingdom",
      "profile.country.United States": "United States",
      "profile.country.Other": "Other",
      "wishlist.heading": "My wishlist",
      "wishlist.hint": "Your own gift ideas. Visible to all participants in the directory.",
      "wishlist.empty": "No wishes yet — add your first idea above.",
      "wishlist.newWish": "New wish",
      "wishlist.label": "Label",
      "wishlist.labelRequired": "Label*",
      "wishlist.url": "URL",
      "wishlist.urlOptional": "URL (optional)",
      "wishlist.labelPh": "A gift idea, max 300",
      "wishlist.urlPh": "https://…",
      "wishlist.save": "Save",
      "wishlist.cancel": "Cancel",
      "wishlist.edit": "Edit",
      "wishlist.delete": "Delete",
      "wishlist.add": "Add item",
      "wishlist.needLabel": "Please give your wish a label.",
      "wishlist.openLink": "Open link for {label}",
      "directory.heading": "Participants, wishlists & shipping",
      "directory.hint":
        "Only you see your giftee. This directory shows participant wishlists and shipping profiles without revealing assignments.",
      "directory.foot": "Profiles + wishlists only • No giver/giftee mapping",
      "directory.none": "No participants yet.",
      "directory.organiser": "organiser",
      "directory.pending": "Location pending",
      "directory.shipping": "Shipping profile",
      "directory.noShip": "No shipping info yet.",
      "directory.wishlist": "Wishlist",
      "directory.noWish": "No wishlist yet.",
      "directory.more": "+{n} more",
      "directory.less": "Show less",
      "delete.heading": "Delete event",
      "delete.hint": "Permanently deletes the event, roster, exclusions and assignments.",
      "delete.submit": "Delete event",
      "delete.confirm": "Delete this event and all its data? This cannot be undone.",
      "error.validation": "Invalid input — please check the highlighted fields.",
      "error.draw_impossible":
        "No valid draw with the current roster/exclusions. Adjust the roster or exclusions and try again.",
      "error.already_drawn": "This event was already drawn. Refreshing…",
      "error.event_locked": "This event is locked (already drawn). Refreshing…",
      "error.not_drawn": "The draw has not happened yet — come back after the organiser draws.",
      "error.not_found": "Not found. It may have been removed.",
      "error.forbidden": "You do not have access to this.",
      "error.unauthorized": "Your session expired. Please log in again.",
      "error.auth_not_configured": "Login is not configured on this server.",
      "error.fallback": "Something went wrong. Please try again.",
      "feedback.link": "Give feedback",
      "feedback.title": "Give feedback",
      "feedback.typeBug": "Bug",
      "feedback.typeIdea": "Idea",
      "feedback.fieldTitle": "Title",
      "feedback.fieldTitlePh": "Short summary, max 140",
      "feedback.observed": "Observed behavior",
      "feedback.expected": "Expected behavior",
      "feedback.repro": "Reproduction steps",
      "feedback.problem": "Describe idea",
      "feedback.done": "Done looks like",
      "feedback.cancel": "Cancel",
      "feedback.submit": "Send feedback",
      "feedback.sending": "Sending…",
      "feedback.success": "Thanks! Issue created:",
      "feedback.errorGeneric": "Could not send feedback. Please try again.",
      "feedback.errorValidation": "Please check the highlighted fields.",
      "feedback.errorNotConfigured": "Feedback is not configured on this server.",
      "feedback.errorRateLimited": "Too many reports — please wait a minute and try again.",
      "feedback.chars": "{n}/140",
      "feedback.charsBody": "{n}/1000",
      "addr.sourceBan": "BAN · France",
      "addr.sourcePhoton": "Photon · OpenStreetMap",
    },
    fr: {
      "meta.title.index": "Secret Santa — Mes événements",
      "meta.title.event": "Secret Santa — Événement",
      brand: "Secret Santa",
      "header.checking": "Vérification de la session…",
      "header.sessionFailed": "Échec de la vérification de session ({error})",
      "header.login": "Se connecter",
      "header.signedInAs": "Connecté·e en tant que {who} ",
      "header.logout": "Se déconnecter",
      "header.displayName": "Nom affiché : {who}",
      "header.devPrefix": " Connexion dev : ",
      "header.devUserPh": "nom d’utilisateur",
      "header.devLogin": "Connexion dev",
      "login.title": "Secret Santa",
      "login.tagline": "Veuillez vous connecter pour voir vos événements.",
      "login.sso": "Se connecter avec PotatoID",
      "santa.wiii": "Le Père Noël fait wiiii — cliquez pour une pirouette",
      "music.playing": "Musique de Noël activée — activer pour couper le son",
      "music.muted": "Musique de Noël coupée — activer pour réactiver le son",
      "music.metalOn": "Mode metal activé — activer pour revenir à la normale",
      "music.status.metalOn": "Mode metal activé",
      "music.status.metalOff": "Retour à la musique normale",
      "music.status.failed": "Musique indisponible — lecture arrêtée",
      "events.heading": "Mes événements",
      "events.empty": "Aucun événement pour l’instant — créez-en un ci-dessous.",
      "events.count.one": "{n} événement",
      "events.count.other": "{n} événements",
      "events.unnamed": "(sans nom)",
      "events.role.organiser": "organisateur",
      "events.role.member": "membre",
      "events.status.draft": "brouillon",
      "events.status.drawn": "tiré",
      "create.heading": "Créer un événement",
      "create.name": "Nom",
      "create.namePh": "ex. Noël en famille 2026",
      "create.description": "Description",
      "create.descriptionPh": "Détails facultatifs",
      "create.budgetAmount": "Montant du budget (en euros)",
      "create.submit": "Créer l’événement",
      "create.emailNote":
        "Chaque participant recevra un e-mail lorsque vous publierez l’événement.",
      "footer.baseline": "fait avec amour par les Patates pour les Patates",
      "footer.count.one": "Secret Santa — {n} événement",
      "footer.count.other": "Secret Santa — {n} événements",
      "footer.languageLabel": "Langue :",
      "footer.github": "Voir le projet sur GitHub",
      "event.back": "← Retour aux événements",
      "event.loginTitle": "Événement",
      "event.loginText": "Veuillez vous connecter pour voir cet événement.",
      "event.missingId": "Identifiant d’événement manquant. Revenez à la liste des événements.",
      "event.loading": "Chargement…",
      "event.budget": "Budget",
      "event.description": "Description",
      "event.dash": "—",
      "event.badge.draft": "Brouillon",
      "event.badge.drawn": "Tiré",
      "event.badge.organiser": "Organisateur",
      "event.badge.member": "Membre",
      "nav.roster": "Participants",
      "nav.exclusions": "Exclusions",
      "nav.giftee": "Destinataire",
      "nav.profile": "Profil",
      "nav.wishlist": "Liste de souhaits",
      "nav.directory": "Annuaire",
      "edit.heading": "Modifier l’événement",
      "edit.name": "Nom",
      "edit.description": "Description",
      "edit.budgetAmount": "Montant du budget (en euros)",
      "edit.submit": "Enregistrer",
      "roster.heading": "Participants",
      "roster.organiserTag": "Organisateur",
      "roster.remove": "Retirer",
      "roster.already": " (déjà dans la liste)",
      "invite.heading": "Inviter un participant",
      "invite.searchLabel": "Rechercher des utilisateurs",
      "invite.searchPh": "nom",
      "invite.search": "Rechercher",
      "invite.add": "Ajouter",
      "invite.noUsers": "Aucun utilisateur trouvé.",
      "exclusions.heading": "Exclusions",
      "exclusions.hint":
        "Paires qui ne doivent pas s’offrir de cadeau. Personne ne s’offre jamais à soi-même, inutile donc d’exclure quelqu’un avec soi-même.",
      "exclusions.giver": "Donneur",
      "exclusions.recipient": "Destinataire",
      "exclusions.mutual": "Mutuelle",
      "exclusions.mutualTag": " mutuelle",
      "exclusions.add": "Ajouter une exclusion",
      "exclusions.pickTwo": "Choisissez deux participants pour l’exclusion.",
      "exclusions.self":
        "On ne peut pas exclure quelqu’un avec soi-même — personne ne s’offre jamais à soi-même.",
      "draw.heading": "Publier et tirer",
      "draw.hint":
        "La publication génère les attributions et révèle l’événement aux participants. La liste et les exclusions sont verrouillées après publication. Chaque participant recevra un e-mail avec un lien pour révéler son destinataire.",
      "draw.submit": "Publier et tirer",
      "draw.needTwo":
        "Ajoutez au moins 2 participants pour publier — actuellement {n}. La publication est désactivée jusque-là.",
      "draw.ready": "Prêt à publier avec {n} participant{s}",
      "draw.readyExcl.one": " et {x} exclusion",
      "draw.readyExcl.other": " et {x} exclusions",
      "draw.readyTail":
        ". La publication génère les attributions et révèle l’événement aux participants.",
      "draw.emailNote":
        "Chaque participant recevra un e-mail avec un lien pour révéler son destinataire.",
      "draw.confirm": "Publier maintenant ? Un e-mail sera envoyé à chacun des {n} participants.",
      "draw.published":
        "Publié ! {sent} e-mail(s) envoyé(s), {skipped} ignoré(s) (adresse manquante), {failed} en échec.",
      "draw.impossibleShort": "Aucun tirage possible avec {n} participants",
      "draw.impossibleShortNoN": "Aucun tirage possible",
      "draw.impossibleGiven": " avec ces exclusions : {list}",
      "draw.impossibleTail":
        ". Personne ne peut s’offrir à soi-même, donc des exclusions strictes dans un petit groupe peuvent bloquer toute combinaison — retirez ou assouplissez une paire et réessayez.",
      "giftee.heading": "Mon destinataire",
      "giftee.yours": "Votre destinataire : {name} 🎁",
      "giftee.waiting":
        "Le tirage n’a pas encore eu lieu — revenez après le tirage de l’organisateur. 🎄",
      "giftee.blind":
        "Même les organisateurs ne voient pas les attributions des autres — seul votre destinataire vous est révélé.",
      "profile.heading": "Mon profil de livraison",
      "profile.street": "Rue",
      "profile.streetPh.FR": "12 rue de la Grande Rue",
      "profile.streetPh.IE": "10 Grafton Street",
      "profile.streetPh.OTHER": "Rue et numéro",
      "profile.city": "Ville",
      "profile.cityPh.FR": "Hameau des Patates",
      "profile.cityPh.IE": "Dublin",
      "profile.cityPh.OTHER": "Ville",
      "profile.postal": "Code postal",
      "profile.postalPh.FR": "75001",
      "profile.postalPh.IE": "D02 X285",
      "profile.postalPh.OTHER": "Code postal",
      "profile.country": "Pays",
      "profile.choose": "Choisir…",
      "profile.notes": "Notes",
      "profile.save": "Enregistrer le profil",
      "profile.edit": "Modifier le profil",
      "profile.cancel": "Annuler",
      "profile.saved": "Profil enregistré.",
      "profile.fixFields": "Veuillez corriger les champs d’adresse surlignés.",
      "profile.noInfo": "Pas encore d’infos de livraison.",
      "profile.shipping": "Livraison",
      "profile.addrHint":
        "Commencez à taper votre rue et votre ville — choisissez une suggestion pour chacune.",
      "profile.addrHint.FR": "Suggestions par la BAN (Base Adresse Nationale).",
      "profile.addrHint.IE":
        "Suggestions par Photon / OpenStreetMap ; Eircodes vérifiés par An Post.",
      "profile.addrHint.OTHER":
        "Commencez à taper votre rue — choisissez une suggestion pour remplir ville et code postal.",
      "profile.fallback": "Suggestions indisponibles — vous pouvez enregistrer une adresse saisie.",
      "profile.pickStreet": "Choisissez une rue suggérée dans la liste.",
      "profile.pickCity": "Choisissez une ville suggérée dans la liste.",
      "profile.errStreetShort": "Saisissez une rue avec numéro et nom (ex. 10 Rue de la Paix).",
      "profile.errCity": "Saisissez une ville.",
      "profile.errCountry": "Choisissez un pays.",
      "profile.errPostalFR": "Les codes postaux français font 5 chiffres (ex. 75001).",
      "profile.errPostalIE":
        "Les Eircodes irlandais ressemblent à D02 X285 (3 caractères, espace, 4 caractères).",
      "profile.errPostalOther": "Saisissez un code postal valide (3 à 12 caractères).",
      "profile.country.France": "France",
      "profile.country.Ireland": "Irlande",
      "profile.country.Belgium": "Belgique",
      "profile.country.Germany": "Allemagne",
      "profile.country.Spain": "Espagne",
      "profile.country.Italy": "Italie",
      "profile.country.Netherlands": "Pays-Bas",
      "profile.country.United Kingdom": "Royaume-Uni",
      "profile.country.United States": "États-Unis",
      "profile.country.Other": "Autre",
      "wishlist.heading": "Ma liste de souhaits",
      "wishlist.hint":
        "Vos propres idées de cadeaux. Visible par tous les participants dans l’annuaire.",
      "wishlist.empty": "Aucun souhait pour l’instant — ajoutez votre première idée ci-dessus.",
      "wishlist.newWish": "Nouveau souhait",
      "wishlist.label": "Libellé",
      "wishlist.labelRequired": "Libellé*",
      "wishlist.url": "URL",
      "wishlist.urlOptional": "URL (facultatif)",
      "wishlist.labelPh": "Une idée de cadeau, 300 max",
      "wishlist.urlPh": "https://…",
      "wishlist.save": "Enregistrer",
      "wishlist.cancel": "Annuler",
      "wishlist.edit": "Modifier",
      "wishlist.delete": "Supprimer",
      "wishlist.add": "Ajouter un élément",
      "wishlist.needLabel": "Veuillez donner un libellé à votre souhait.",
      "wishlist.openLink": "Ouvrir le lien pour {label}",
      "directory.heading": "Participants, listes & livraison",
      "directory.hint":
        "Vous seul voyez votre destinataire. Cet annuaire montre les listes de souhaits et les profils de livraison sans révéler les attributions.",
      "directory.foot": "Profils + listes uniquement • Aucune correspondance donneur/destinataire",
      "directory.none": "Aucun participant pour l’instant.",
      "directory.organiser": "organisateur",
      "directory.pending": "Lieu en attente",
      "directory.shipping": "Profil de livraison",
      "directory.noShip": "Pas encore d’infos de livraison.",
      "directory.wishlist": "Liste de souhaits",
      "directory.noWish": "Pas encore de liste de souhaits.",
      "directory.more": "+{n} de plus",
      "directory.less": "Voir moins",
      "delete.heading": "Supprimer l’événement",
      "delete.hint":
        "Supprime définitivement l’événement, la liste, les exclusions et les attributions.",
      "delete.submit": "Supprimer l’événement",
      "delete.confirm": "Supprimer cet événement et toutes ses données ? Irréversible.",
      "error.validation": "Saisie invalide — vérifiez les champs surlignés.",
      "error.draw_impossible":
        "Aucun tirage possible avec la liste/exclusions actuelles. Ajustez la liste ou les exclusions et réessayez.",
      "error.already_drawn": "Cet événement a déjà été tiré. Actualisation…",
      "error.event_locked": "Cet événement est verrouillé (déjà tiré). Actualisation…",
      "error.not_drawn":
        "Le tirage n’a pas encore eu lieu — revenez après le tirage de l’organisateur.",
      "error.not_found": "Introuvable. Il a peut-être été supprimé.",
      "error.forbidden": "Vous n’avez pas accès à ceci.",
      "error.unauthorized": "Votre session a expiré. Veuillez vous reconnecter.",
      "error.auth_not_configured": "La connexion n’est pas configurée sur ce serveur.",
      "error.fallback": "Un problème est survenu. Veuillez réessayer.",
      "feedback.link": "Donner un avis",
      "feedback.title": "Donner un avis",
      "feedback.typeBug": "Problème",
      "feedback.typeIdea": "Idée",
      "feedback.fieldTitle": "Titre",
      "feedback.fieldTitlePh": "Résumé court, 140 max",
      "feedback.observed": "Comportement observé",
      "feedback.expected": "Comportement attendu",
      "feedback.repro": "Étapes de reproduction",
      "feedback.problem": "Décrivez l'idée",
      "feedback.done": "Résultat attendu",
      "feedback.cancel": "Annuler",
      "feedback.submit": "Envoyer",
      "feedback.sending": "Envoi…",
      "feedback.success": "Merci ! Ticket créé :",
      "feedback.errorGeneric": "Envoi impossible. Veuillez réessayer.",
      "feedback.errorValidation": "Vérifiez les champs surlignés.",
      "feedback.errorNotConfigured": "Les avis ne sont pas configurés sur ce serveur.",
      "feedback.errorRateLimited": "Trop de signalements — attendez une minute.",
      "feedback.chars": "{n}/140",
      "feedback.charsBody": "{n}/1000",
      "addr.sourceBan": "BAN · France",
      "addr.sourcePhoton": "Photon · OpenStreetMap",
    },
    ga: {
      "meta.title.index": "Secret Santa — M’imeachtaí",
      "meta.title.event": "Secret Santa — Imeacht",
      brand: "Secret Santa",
      "header.checking": "Seisiún á sheiceáil…",
      "header.sessionFailed": "Theip ar sheiceáil an tseisiúin ({error})",
      "header.login": "Logáil isteach",
      "header.signedInAs": "Sínithe isteach mar {who} ",
      "header.logout": "Logáil amach",
      "header.displayName": "Ainm taispeána: {who}",
      "header.devPrefix": " Logáil isteach dev: ",
      "header.devUserPh": "ainm úsáideora",
      "header.devLogin": "Logáil dev",
      "login.title": "Secret Santa",
      "login.tagline": "Logáil isteach chun d’imeachtaí a fheiceáil.",
      "login.sso": "Logáil isteach le PotatoID",
      "santa.wiii": "Deir Daidí na Nollag wiiii — cliceáil le haghaidh casadh",
      "events.heading": "M’imeachtaí",
      "events.empty": "Níl aon imeacht fós — cruthaigh ceann thíos.",
      "events.count.one": "{n} imeacht",
      "events.count.other": "{n} imeacht",
      "events.unnamed": "(gan ainm)",
      "events.role.organiser": "eagraí",
      "events.role.member": "ball",
      "events.status.draft": "dréacht",
      "events.status.drawn": "tarraingthe",
      "create.heading": "Imeacht a chruthú",
      "create.name": "Ainm",
      "create.namePh": "m.sh. Nollaig an Teaghlaigh 2026",
      "create.description": "Cur síos",
      "create.descriptionPh": "Sonraí roghnacha",
      "create.budgetAmount": "Méid an bhuiséid (in euro)",
      "create.submit": "Cruthaigh imeacht",
      "create.emailNote":
        "Seolfar ríomhphost chuig gach rannpháirtí nuair a fhoilseoidh tú an t-imeacht.",
      "footer.baseline": "déanta le grá ag na Patates do na Patates",
      "footer.count.one": "Secret Santa — {n} imeacht",
      "footer.count.other": "Secret Santa — {n} imeacht",
      "footer.languageLabel": "Teanga:",
      "footer.github": "Féach ar an tionscnamh ar GitHub",
      "event.back": "← Ar ais go dtí na himeachtaí",
      "event.loginTitle": "Imeacht",
      "event.loginText": "Logáil isteach chun an t-imeacht seo a fheiceáil.",
      "event.missingId": "ID imeachta ar iarraidh. Fill ar liosta na n-imeachtaí.",
      "event.loading": "Á lódáil…",
      "event.budget": "Buiséad",
      "event.description": "Cur síos",
      "event.dash": "—",
      "event.badge.draft": "Dréacht",
      "event.badge.drawn": "Tarraingthe",
      "event.badge.organiser": "Eagraí",
      "event.badge.member": "Ball",
      "nav.roster": "Liosta",
      "nav.exclusions": "Eisiaimh",
      "nav.giftee": "Faighteoir",
      "nav.profile": "Próifíl",
      "nav.wishlist": "Liosta mianta",
      "nav.directory": "Eolaire",
      "edit.heading": "Imeacht a chur in eagar",
      "edit.name": "Ainm",
      "edit.description": "Cur síos",
      "edit.budgetAmount": "Méid an bhuiséid (in euro)",
      "edit.submit": "Sábháil athruithe",
      "roster.heading": "Liosta",
      "roster.organiserTag": "Eagraí",
      "roster.remove": "Bain",
      "roster.already": " (ar an liosta cheana)",
      "invite.heading": "Rannpháirtí a chur leis",
      "invite.searchLabel": "Cuardaigh úsáideoirí",
      "invite.searchPh": "ainm",
      "invite.search": "Cuardaigh",
      "invite.add": "Cuir leis",
      "invite.noUsers": "Níor aimsíodh aon úsáideoir.",
      "exclusions.heading": "Eisiaimh",
      "exclusions.hint":
        "Péirí nach ceart bronntanas a thabhairt dá chéile. Ní thugann éinne bronntanas dó/di féin riamh, mar sin ní gá éinne a eisiamh leis/léi féin.",
      "exclusions.giver": "Bronntóir",
      "exclusions.recipient": "Faighteoir",
      "exclusions.mutual": "Frithpháirteach",
      "exclusions.mutualTag": " frithpháirteach",
      "exclusions.add": "Cuir eisiamh leis",
      "exclusions.pickTwo": "Roghnaigh beirt rannpháirtí don eisiamh.",
      "exclusions.self":
        "Ní féidir éinne a eisiamh leis/léi féin — ní thugann éinne bronntanas dó/di féin riamh.",
      "draw.heading": "Foilsiú & tarraingt",
      "draw.hint":
        "Cruthaíonn foilsiú na meaitseanna agus nochtann sé an t-imeacht do rannpháirtithe. Glasáiltear an liosta agus na heisiaimh tar éis foilsithe. Seolfar ríomhphost chuig gach rannpháirtí le nasc chun a bhfaighteoir a nochtadh.",
      "draw.submit": "Foilsiú & tarraingt",
      "draw.needTwo":
        "Cuir 2 rannpháirtí ar a laghad leis le foilsiú — {n} faoi láthair. Tá foilsiú díchumasaithe go dtí sin.",
      "draw.ready": "Réidh le foilsiú le {n} rannpháirtí",
      "draw.readyExcl.one": " agus {x} eisiamh",
      "draw.readyExcl.other": " agus {x} eisiamh",
      "draw.readyTail":
        ". Cruthaíonn foilsiú na meaitseanna agus nochtann sé an t-imeacht do rannpháirtithe.",
      "draw.emailNote":
        "Seolfar ríomhphost chuig gach rannpháirtí le nasc chun a bhfaighteoir a nochtadh.",
      "draw.confirm":
        "An bhfoilseoidh tú anois? Seolfar ríomhphost chuig gach ceann de na {n} rannpháirtí.",
      "draw.published":
        "Foilsithe! Seoladh {sent} ríomhphost, {skipped} ar iarraidh (gan seoladh), theip ar {failed}.",
      "draw.impossibleShort": "Níl tarraingt bhailí ann le {n} rannpháirtí",
      "draw.impossibleShortNoN": "Níl tarraingt bhailí ann",
      "draw.impossibleGiven": " leis na heisiaimh seo: {list}",
      "draw.impossibleTail":
        ". Ní féidir le héinne bronntanas a thabhairt dó/di féin, mar sin is féidir le heisiaimh dhian i ngrúpa beag gach comhcheangal a bhac — bain péire nó maolaigh é agus bain triail eile as.",
      "giftee.heading": "M’fhaighteoir",
      "giftee.yours": "D’fhaighteoir: {name} 🎁",
      "giftee.waiting":
        "Níor tharla an tarraingt fós — fill ar ais tar éis don eagraí tarraingt. 🎄",
      "giftee.blind":
        "Ní féidir le heagraitheoirí féin tascanna daoine eile a fheiceáil — ní nochtar duit ach d’fhaighteoir féin.",
      "profile.heading": "Mo phróifíl seolta",
      "profile.street": "Sráid",
      "profile.streetPh.FR": "12 rue de la Grande Rue",
      "profile.streetPh.IE": "10 Sráid Grafton",
      "profile.streetPh.OTHER": "Sráid agus uimhir",
      "profile.city": "Cathair",
      "profile.cityPh.FR": "Hameau des Patates",
      "profile.cityPh.IE": "Baile Átha Cliath",
      "profile.cityPh.OTHER": "Cathair",
      "profile.postal": "Cód poist",
      "profile.postalPh.FR": "75001",
      "profile.postalPh.IE": "D02 X285",
      "profile.postalPh.OTHER": "Cód poist",
      "profile.country": "Tír",
      "profile.choose": "Roghnaigh…",
      "profile.notes": "Nótaí",
      "profile.save": "Sábháil próifíl",
      "profile.edit": "Cuir próifíl in eagar",
      "profile.cancel": "Cealaigh",
      "profile.saved": "Próifíl sábháilte.",
      "profile.fixFields": "Ceartaigh na réimsí seolta atá aibhsithe.",
      "profile.noInfo": "Níl aon eolas seolta fós.",
      "profile.shipping": "Seoladh",
      "profile.addrHint":
        "Tosaigh ag clóscríobh do shráide agus do chathrach — roghnaigh moladh do gach ceann.",
      "profile.addrHint.FR": "Moltaí ag BAN (Base Adresse Nationale).",
      "profile.addrHint.IE": "Moltaí ag Photon / OpenStreetMap; Eircodes fíoraithe ag An Post.",
      "profile.addrHint.OTHER":
        "Tosaigh ag clóscríobh do shráide — roghnaigh moladh chun cathair agus cód poist a líonadh.",
      "profile.fallback": "Níl moltaí ar fáil — is féidir leat seoladh clóscríofa a shábháil.",
      "profile.pickStreet": "Roghnaigh sráid mholta ón liosta.",
      "profile.pickCity": "Roghnaigh cathair mholta ón liosta.",
      "profile.errStreetShort": "Iontráil sráid le huimhir agus ainm (m.sh. 10 Rue de la Paix).",
      "profile.errCity": "Iontráil cathair.",
      "profile.errCountry": "Roghnaigh tír.",
      "profile.errPostalFR": "Is 5 dhigit cóid poist na Fraince (m.sh. 75001).",
      "profile.errPostalIE":
        "Bíonn Eircodes na hÉireann cosúil le D02 X285 (3 charachtar, spás, 4 charachtar).",
      "profile.errPostalOther": "Iontráil cód poist bailí (3–12 charachtar).",
      "profile.country.France": "An Fhrainc",
      "profile.country.Ireland": "Éire",
      "profile.country.Belgium": "An Bheilg",
      "profile.country.Germany": "An Ghearmáin",
      "profile.country.Spain": "An Spáinn",
      "profile.country.Italy": "An Iodáil",
      "profile.country.Netherlands": "An Ísiltír",
      "profile.country.United Kingdom": "An Ríocht Aontaithe",
      "profile.country.United States": "Na Stáit Aontaithe",
      "profile.country.Other": "Eile",
      "wishlist.heading": "Mo liosta mianta",
      "wishlist.hint": "Do smaointe bronntanais féin. Le feiceáil ag gach rannpháirtí san eolaire.",
      "wishlist.empty": "Níl aon mhian fós — cuir do chéad smaoineamh leis thuas.",
      "wishlist.newWish": "Mian nua",
      "wishlist.label": "Lipéad",
      "wishlist.labelRequired": "Lipéad*",
      "wishlist.url": "URL",
      "wishlist.urlOptional": "URL (roghnach)",
      "wishlist.labelPh": "Smaoineamh bronntanais, 300 ar max",
      "wishlist.urlPh": "https://…",
      "wishlist.save": "Sábháil",
      "wishlist.cancel": "Cealaigh",
      "wishlist.edit": "Cuir in eagar",
      "wishlist.delete": "Scrios",
      "wishlist.add": "Cuir mír leis",
      "wishlist.needLabel": "Tabhair lipéad do do mhian.",
      "wishlist.openLink": "Oscail an nasc do {label}",
      "directory.heading": "Rannpháirtithe, liostaí & seoladh",
      "directory.hint":
        "Ní fheiceann ach tusa d’fhaighteoir. Taispeánann an t-eolaire seo liostaí mianta agus próifílí seolta rannpháirtithe gan tascanna a nochtadh.",
      "directory.foot": "Próifílí + liostaí amháin • Gan mapáil bronntóra/faighteora",
      "directory.none": "Níl aon rannpháirtí fós.",
      "directory.organiser": "eagraí",
      "directory.pending": "Suíomh ar feitheamh",
      "directory.shipping": "Próifíl seolta",
      "directory.noShip": "Níl aon eolas seolta fós.",
      "directory.wishlist": "Liosta mianta",
      "directory.noWish": "Níl aon liosta mianta fós.",
      "directory.more": "+{n} eile",
      "directory.less": "Taispeáin níos lú",
      "delete.heading": "Scrios an t-imeacht",
      "delete.hint": "Scriosann sé an t-imeacht, an liosta, na heisiaimh agus na tascanna go buan.",
      "delete.submit": "Scrios an t-imeacht",
      "delete.confirm":
        "An scriosfar an t-imeacht seo agus a shonraí go léir? Ní féidir é a chealú.",
      "error.validation": "Ionchur neamhbhailí — seiceáil na réimsí aibhsithe.",
      "error.draw_impossible":
        "Níl aon tarraingt bhailí leis an liosta/eisiaimh reatha. Coigeartaigh an liosta nó na heisiaimh agus bain triail eile as.",
      "error.already_drawn": "Tarraingíodh an t-imeacht seo cheana. Á athnuachan…",
      "error.event_locked": "Tá an t-imeacht seo glasáilte (tarraingthe cheana). Á athnuachan…",
      "error.not_drawn": "Níor tharla an tarraingt fós — fill ar ais tar éis don eagraí tarraingt.",
      "error.not_found": "Níor aimsíodh é. B’fhéidir gur baineadh é.",
      "error.forbidden": "Níl rochtain agat air seo.",
      "error.unauthorized": "Chuaigh do sheisiún in éag. Logáil isteach arís.",
      "error.auth_not_configured": "Níl logáil isteach cumraithe ar an bhfreastalaí seo.",
      "error.fallback": "Chuaigh rud éigin mícheart. Bain triail eile as.",
      "feedback.link": "Tabhair aiseolas",
      "feedback.title": "Tabhair aiseolas",
      "feedback.typeBug": "Fabht",
      "feedback.typeIdea": "Smaoineamh",
      "feedback.fieldTitle": "Teideal",
      "feedback.fieldTitlePh": "Achoimre ghearr, 140 ar max",
      "feedback.observed": "Iompar feicthe",
      "feedback.expected": "Iompar inmhianaithe",
      "feedback.repro": "Céimeanna atáirgthe",
      "feedback.problem": "Déan cur síos ar an smaoineamh",
      "feedback.done": "Cuma na ratha",
      "feedback.cancel": "Cealaigh",
      "feedback.submit": "Seol aiseolas",
      "feedback.sending": "Á sheoladh…",
      "feedback.success": "Go raibh maith agat! Ticéad cruthaithe:",
      "feedback.errorGeneric": "Níorbh fhéidir é a sheoladh. Bain triail eile as.",
      "feedback.errorValidation": "Seiceáil na réimsí aibhsithe.",
      "feedback.errorNotConfigured": "Níl aiseolas cumraithe ar an bhfreastalaí seo.",
      "feedback.errorRateLimited": "An iomarca tuairiscí — fan nóiméad.",
      "feedback.chars": "{n}/140",
      "feedback.charsBody": "{n}/1000",
      "addr.sourceBan": "BAN · An Fhrainc",
      "addr.sourcePhoton": "Photon · OpenStreetMap",
    },
  };

  function normalizeTag(tag) {
    const v = String(tag || "")
      .toLowerCase()
      .replace("_", "-");
    if (v.startsWith("fr")) return "fr";
    if (v.startsWith("ga") || v.startsWith("gle") || v === "ga-ie" || v.startsWith("ga-"))
      return "ga";
    if (v.startsWith("en")) return "en";
    return "";
  }

  function detect() {
    try {
      const stored = window.localStorage.getItem(STORE_KEY);
      if (stored && SUPPORTED.includes(stored)) return stored;
    } catch {
      /* ignore */
    }
    const nav = window.navigator;
    const tags = [...(nav.languages || []), nav.language || ""];
    for (const tag of tags) {
      const n = normalizeTag(tag);
      if (n) return n;
    }
    return "en";
  }

  let lang = "en";
  try {
    lang = detect();
  } catch {
    lang = "en";
  }

  function t(key, vars) {
    vars = vars || {};
    const dict = STRINGS[lang] || {};
    const fallback = STRINGS.en || {};
    let s = dict[key] ?? fallback[key] ?? key;
    for (const [k, v] of Object.entries(vars)) {
      s = s.replaceAll(`{${k}}`, String(v));
    }
    return s;
  }

  function count(n) {
    return Number(n) === 1 ? "one" : "other";
  }

  function tc(base, n, vars = {}) {
    return t(`${base}.${count(n)}`, { n, ...vars });
  }

  function setLang(next) {
    if (!SUPPORTED.includes(next)) return;
    try {
      window.localStorage.setItem(STORE_KEY, next);
    } catch {
      /* ignore */
    }
    lang = next;
    try {
      document.documentElement.lang = next;
    } catch {
      /* ignore */
    }
  }

  function applyStatic() {
    try {
      document.documentElement.lang = lang;
    } catch {
      /* ignore */
    }
    document.querySelectorAll("[data-i18n]").forEach((node) => {
      const key = node.getAttribute("data-i18n");
      if (!key) return;
      node.textContent = t(key);
    });
    document.querySelectorAll("[data-i18n-ph]").forEach((node) => {
      node.setAttribute("placeholder", t(node.getAttribute("data-i18n-ph")));
    });
    document.querySelectorAll("[data-i18n-aria]").forEach((node) => {
      node.setAttribute("aria-label", t(node.getAttribute("data-i18n-aria")));
    });
    document.querySelectorAll("[data-i18n-title]").forEach((node) => {
      node.setAttribute("title", t(node.getAttribute("data-i18n-title")));
    });
    document.querySelectorAll("[data-i18n-content]").forEach((node) => {
      node.setAttribute("content", t(node.getAttribute("data-i18n-content")));
    });
    const titleKey = document.querySelector("title")?.getAttribute("data-i18n");
    if (titleKey) document.title = t(titleKey);
  }

  function current() {
    return lang;
  }

  return {
    SUPPORTED,
    STORE_KEY,
    t,
    tc,
    count,
    setLang,
    applyStatic,
    current,
    get lang() {
      return lang;
    },
  };
})();

if (typeof window !== "undefined") {
  window.SantaI18n = SantaI18n;
  document.addEventListener("DOMContentLoaded", () => {
    SantaI18n.applyStatic();
    const switcher = document.getElementById("lang-switcher");
    if (switcher) {
      switcher.querySelectorAll("[data-lang]").forEach((btn) => {
        const code = btn.getAttribute("data-lang");
        btn.setAttribute("aria-pressed", String(code === SantaI18n.current()));
        if (code === SantaI18n.current()) btn.classList.add("active");
        btn.addEventListener("click", () => {
          if (code === SantaI18n.current()) return;
          SantaI18n.setLang(code);
          window.location.reload();
        });
      });
    }
  });
}
