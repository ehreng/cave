import { ar, bn, de, es, fr, hi, id, ja, mr, pt, ru, te, tr, ur, zh } from './copy/catalog';
import { en } from './copy/en';
import type { Lang } from './copy/types';

export type { HouseCopy, Lang, Scheme, Size, View } from './copy/types';
export { LANGS, langDir, parseLang, parseScheme, parseSize, parseView } from './copy/types';

export const COPY = {
  en,
  zh,
  hi,
  es,
  fr,
  ar,
  bn,
  pt,
  ru,
  ur,
  id,
  de,
  ja,
  mr,
  te,
  tr,
} as const;

export function gateLine(mode: 'open' | 'invite' | 'closed', lang: Lang): string {
  const row = COPY[lang];
  if (mode === 'closed') return row.gateClosed;
  if (mode === 'invite') return row.gateInvite;
  return row.gateOpen;
}
