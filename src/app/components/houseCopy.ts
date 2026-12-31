export type Lang = 'en' | 'fr';
export type Scheme = 'corporate' | 'field' | 'night';

export function parseLang(value: string | undefined): Lang {
  return value === 'fr' ? 'fr' : 'en';
}

export function parseScheme(value: string | undefined): Scheme {
  if (value === 'field' || value === 'night') return value;
  return 'corporate';
}

export function gateLine(mode: 'open' | 'invite' | 'closed', lang: Lang): string {
  if (lang === 'fr') {
    if (mode === 'closed') return 'Les inscriptions sont fermées. Un passe-clé existant ouvre encore la porte.';
    if (mode === 'invite') return 'Un nouveau siège demande un code. La connexion n’en demande pas.';
    return 'Les inscriptions sont ouvertes sur cette instance.';
  }
  if (mode === 'closed') return 'Registration is closed. An existing passkey still opens the door.';
  if (mode === 'invite') return 'A new seat needs an invite code. Signing in does not.';
  return 'Registration is open on this instance.';
}

const en = {
  menu: 'Menu',
  settings: 'Settings',
  scheme: 'Color',
  language: 'Language',
  corporate: 'Corporate',
  field: 'Field',
  night: 'Night',
  english: 'English',
  french: 'Français',
  situation: 'Situation',
  picture: 'Picture',
  record: 'Record',
  seat: 'Seat',
  enter: 'Enter',
  terminal: 'Terminal',
  archive: 'Archive',
  entries: 'Entries',
  file: 'File',
  book: 'Book',
  sanctuary: 'Sanctuary',
  limits: 'Limits',
  hands: 'Three hands',
  handsLead: 'A copy of this page can be written in a weekend. The record keeps the three hands apart.',
  handSourceLabel: 'Source',
  handCaveLabel: 'Cave',
  handYouLabel: 'You',
  handSource: 'What a feed said. A pin freezes the status, the source, and the time. A later fetch does not rewrite it.',
  handCave: 'What this house computed. Nothing on this page is a model reading. A model reading is labeled MODEL and is never filed as a source.',
  handYou: 'The line you type on a pin. The file and the book can change. That line cannot.',
  pinKey: 'PIN · freeze the board. Words after PIN stay on the pin as your line.',
  mast: 'Nephelis Industries',
  mastLine: 'Public instrument. The situation is on this page. The book, the record, and the file open with the seat.',
  ground: 'Ground',
  sky: 'Sky',
  space: 'Space',
  wires: 'Wires',
  comms: 'Communications',
  commsBody: [
    'This house is not a radio, a messenger, or a phone.',
    'HF radio, GPS, and power-grid disturbance are the NOAA scales on the space row. Satellite pictures are not loaded.',
    'The wires are publisher text. No image is fetched.',
    'The file you can carry is the export behind the seat. Notes stay on this server.',
  ],
  pictureTitle: 'Sky News, English, all day.',
  pictureBody: 'The frame loads when you open Picture and drops when you close it. If Sky is dark, the player says so.',
  situationLegend: 'Ground is USGS. Sky is NWS for Utah and US severe alerts. Space is NOAA SWPC. Prices stay behind the seat.',
  archiveBody: 'The archive is the pin. It freezes the odds, the headlines, the spot quotes, and the situation on this page, each with the status it carried. No model reading is attached. You may add one line, and that line is not edited. Four hundred pins, then it is full and you export it.',
  entriesBody: 'An entry is a row you type: label, market, side, the number, the unit, and when you saw it. Five hundred rows. There is no score column.',
  fileBody: 'The file is a title and a body on this server, tied to your passkey. Two hundred notes. It is in your export. It is not sent out to be summarized.',
  bookBody: 'The book is the thesis, the watchlist, and the cost you entered. It is not a fund and not a grade. A live mark on that book is unavailable.',
  sanctuaryBody: 'The sanctuary is a closed room behind the seat. It has no browser, no radio, and no messenger. A cut is proposed there from a sealed list that shipped with this build. Accepting a cut opens the next feature in that room. Holding leaves it closed. The save stays on this server. It is not a public patch, and the room does not deploy code.',
  limitsBody: [
    'No ad script on the page. Picture is the one outside frame, and it stays shut until you open it.',
    'No publisher images.',
    'No inferred layout.',
    'No wallet score.',
    'No options flow, gamma, dark pools, or congressional blotters.',
    'No customer API. Personal use.',
    'No chatbot on the glass.',
    'No sample prices.',
    'No row that mixes a feed, a model, and your line.',
    'No browser, radio, or messenger in the sanctuary.',
  ],
  seatBody: 'One passkey. User verification stays required. There is no password and no account recovery. After you are in, add a second passkey from another device if you want a way back.',
  keysTitle: 'Keys',
  wiresNote: 'Headlines stay in the publisher’s language. Five are shown.',
  spaceNote: 'NOAA words stay in English. R is radio blackout, S is solar radiation, G is geomagnetic. Kp is the planetary K index.',
  emptyGround: 'No Utah alert, no US severe alert, and no significant or M4.5+ quake in the current feeds.',
  offline: 'The fetch failed. This row is not a live picture.',
  forecast: 'Forecast',
  latest: 'Latest message',
  rights: '© 2027 Nephelis Industries',
  imprint: 'caveterminal.com · Public instrument · Not an offer · Personal use',
  skip: 'Skip to the seat',
};

const fr: typeof en = {
  menu: 'Menu',
  settings: 'Réglages',
  scheme: 'Couleur',
  language: 'Langue',
  corporate: 'Société',
  field: 'Champ',
  night: 'Nuit',
  english: 'English',
  french: 'Français',
  situation: 'Situation',
  picture: 'Image',
  record: 'Dossier',
  seat: 'Siège',
  enter: 'Entrer',
  terminal: 'Terminal',
  archive: 'Archive',
  entries: 'Écritures',
  file: 'Notes',
  book: 'Livre',
  sanctuary: 'Sanctuaire',
  limits: 'Limites',
  hands: 'Trois mains',
  handsLead: 'Une copie de cette page peut s’écrire en un week-end. Le dossier tient les trois mains séparées.',
  handSourceLabel: 'Source',
  handCaveLabel: 'Cave',
  handYouLabel: 'Vous',
  handSource: 'Ce qu’un flux a dit. Une épingle fige le statut, la source et l’heure. Une lecture plus tard ne la réécrit pas.',
  handCave: 'Ce que cette maison a calculé. Rien sur cette page n’est une lecture de modèle. Une lecture de modèle porte l’étiquette MODEL et n’est jamais classée comme une source.',
  handYou: 'La ligne que vous tapez sur une épingle. Les notes et le livre peuvent changer. Cette ligne ne le peut pas.',
  pinKey: 'PIN · fige le tableau. Les mots après PIN restent sur l’épingle comme votre ligne.',
  mast: 'Nephelis Industries',
  mastLine: 'Instrument public. La situation est sur cette page. Le livre, le dossier et les notes s’ouvrent avec le siège.',
  ground: 'Sol',
  sky: 'Ciel',
  space: 'Espace',
  wires: 'Dépêches',
  comms: 'Communications',
  commsBody: [
    'Cette maison n’est pas une radio, ni une messagerie, ni un téléphone.',
    'La perturbation HF, GPS et du réseau électrique est sur la ligne Espace. Aucune image satellite n’est chargée.',
    'Les dépêches sont le texte des éditeurs. Aucune image n’est chargée.',
    'Le fichier que vous pouvez emporter est l’export, derrière le siège. Les notes restent sur ce serveur.',
  ],
  pictureTitle: 'Sky News, en anglais, en continu.',
  pictureBody: 'Le cadre se charge quand vous ouvrez Image, et il disparaît quand vous le fermez. Si Sky est sombre, le lecteur le dit.',
  situationLegend: 'Le sol est l’USGS. Le ciel est le NWS pour l’Utah et les alertes sévères aux États-Unis. L’espace est le NOAA SWPC. Les prix restent derrière le siège.',
  archiveBody: 'L’archive est l’épingle. Elle fige les cotes, les titres, les cours et la situation de cette page, chacun avec le statut qu’il portait. Aucune lecture de modèle n’y est jointe. Vous pouvez ajouter une ligne, et cette ligne n’est pas modifiée. Quatre cents épingles, puis l’archive est pleine et vous l’exportez.',
  entriesBody: 'Une écriture est une ligne que vous tapez : libellé, marché, sens, le nombre, l’unité, et le moment où vous l’avez vu. Cinq cents lignes. Il n’y a pas de colonne de score.',
  fileBody: 'Les notes sont un titre et un texte sur ce serveur, liés à votre passe-clé. Deux cents notes. Elles sont dans votre export. Elles ne sont pas envoyées pour être résumées.',
  bookBody: 'Le livre est la thèse, la liste de suivi, et le coût que vous avez saisi. Ce n’est pas un fonds et ce n’est pas une note. Une cote en direct sur ce livre est indisponible.',
  sanctuaryBody: 'Le sanctuaire est une salle fermée derrière le siège. Il n’a pas de navigateur, ni de radio, ni de messagerie. Une coupe y est proposée depuis une liste scellée livrée avec cette version. Accepter une coupe ouvre la fonction suivante dans cette salle. La retenir la laisse fermée. La sauvegarde reste sur ce serveur. Ce n’est pas un correctif public, et la salle ne déploie pas de code.',
  limitsBody: [
    'Pas de script publicitaire. Image est le seul cadre extérieur, et il reste fermé tant que vous ne l’ouvrez pas.',
    'Pas d’images d’éditeur.',
    'Pas de mise en page déduite.',
    'Pas de score de portefeuille.',
    'Pas de flux d’options, de gamma, de dark pools, ni de registres du Congrès.',
    'Pas d’API client. Usage personnel.',
    'Pas de robot de conversation sur la vitre.',
    'Pas de prix d’exemple.',
    'Aucune ligne qui mélange un flux, un modèle et votre texte.',
    'Pas de navigateur, de radio, ni de messagerie dans le sanctuaire.',
  ],
  seatBody: 'Un passe-clé. La vérification de l’utilisateur reste exigée. Il n’y a pas de mot de passe et pas de récupération de compte. Une fois entré, ajoutez un second passe-clé depuis un autre appareil si vous voulez un chemin de retour.',
  keysTitle: 'Touches',
  wiresNote: 'Les titres restent dans la langue de l’éditeur. Cinq sont affichés.',
  spaceNote: 'Les mots NOAA restent en anglais. R est le blackout radio, S le rayonnement solaire, G le géomagnétisme. Kp est l’indice K planétaire.',
  emptyGround: 'Pas d’alerte Utah, pas d’alerte sévère aux États-Unis, et pas de séisme significatif ou de magnitude 4,5 et plus dans les flux actuels.',
  offline: 'La lecture a échoué. Cette ligne n’est pas une image en direct.',
  forecast: 'Prévision',
  latest: 'Dernier message',
  rights: '© 2027 Nephelis Industries',
  imprint: 'caveterminal.com · Instrument public · Ceci n’est pas une offre · Usage personnel',
  skip: 'Aller au siège',
};

export const COPY = { en, fr };
export type HouseCopy = typeof en;
