export const LANGS = [
  ['en', 'English'],
  ['zh', '中文'],
  ['hi', 'हिन्दी'],
  ['es', 'Español'],
  ['fr', 'Français'],
  ['ar', 'العربية'],
  ['bn', 'বাংলা'],
  ['pt', 'Português'],
  ['ru', 'Русский'],
  ['ur', 'اردو'],
  ['id', 'Indonesia'],
  ['de', 'Deutsch'],
  ['ja', '日本語'],
  ['mr', 'मराठी'],
  ['te', 'తెలుగు'],
  ['tr', 'Türkçe'],
] as const;

export type Lang = (typeof LANGS)[number][0];
export type Scheme = 'corporate' | 'field' | 'night' | 'light' | 'dark' | 'contrast';
export type Size = 'small' | 'regular' | 'large';
export type View = 'board' | 'list' | 'reading';

const LANG_IDS = new Set<string>(LANGS.map(([id]) => id));

export function parseLang(value: string | undefined): Lang {
  return value && LANG_IDS.has(value) ? (value as Lang) : 'en';
}

export function parseScheme(value: string | undefined): Scheme {
  if (
    value === 'field' ||
    value === 'night' ||
    value === 'light' ||
    value === 'dark' ||
    value === 'contrast'
  ) {
    return value;
  }
  return 'corporate';
}

export function parseSize(value: string | undefined): Size {
  if (value === 'small' || value === 'large') return value;
  return 'regular';
}

export function parseView(value: string | undefined): View {
  if (value === 'list' || value === 'reading') return value;
  return 'board';
}

export function langDir(lang: Lang): 'rtl' | 'ltr' {
  return lang === 'ar' || lang === 'ur' ? 'rtl' : 'ltr';
}

export type HouseCopy = {
  menu: string;
  settings: string;
  scheme: string;
  language: string;
  corporate: string;
  field: string;
  night: string;
  light: string;
  dark: string;
  contrast: string;
  size: string;
  sizeSmall: string;
  sizeRegular: string;
  sizeLarge: string;
  view: string;
  viewBoard: string;
  viewList: string;
  viewReading: string;
  situation: string;
  picture: string;
  record: string;
  seat: string;
  enter: string;
  terminal: string;
  archive: string;
  entries: string;
  file: string;
  book: string;
  sanctuary: string;
  limits: string;
  hands: string;
  handsLead: string;
  handSourceLabel: string;
  handCaveLabel: string;
  handYouLabel: string;
  handSource: string;
  handCave: string;
  handYou: string;
  pinKey: string;
  mast: string;
  mastLine: string;
  ground: string;
  sky: string;
  space: string;
  wires: string;
  comms: string;
  commsBody: string[];
  pictureTitle: string;
  pictureBody: string;
  situationLegend: string;
  archiveBody: string;
  entriesBody: string;
  fileBody: string;
  bookBody: string;
  sanctuaryBody: string;
  openRoom: string;
  openSeat: string;
  limitsBody: string[];
  seatBody: string;
  keysTitle: string;
  wiresNote: string;
  spaceNote: string;
  emptyGround: string;
  offline: string;
  forecast: string;
  latest: string;
  rights: string;
  imprint: string;
  skip: string;
  gateClosed: string;
  gateInvite: string;
  gateOpen: string;
  authPrivate: string;
  authTrackers: string;
  authTokens: string;
  authSigned: string;
  authPasskeyOne: string;
  authPasskeyMany: string;
};
