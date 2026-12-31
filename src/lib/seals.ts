/**
 * Cut ids that earlier builds stored. The sanctuary no longer proposes them.
 * The count, the last-pin reading, and the line are always on.
 * A stored cut keeps the title and body it was written with.
 * This list is not a control on the page.
 */

export const SEALS = [
  {
    id: 'digest',
    title: 'Count the save',
    body: 'Open a count of the pins, notes, entries, and cuts already stored for this passkey. No feed is read. There is no score.',
  },
  {
    id: 'witness',
    title: 'Witness the last pin',
    body: 'Open a reading of the last pin that names the three hands and the status each source carried. It does not print a price.',
  },
  {
    id: 'line',
    title: 'Keep a sanctuary line',
    body: 'Open a line you type in this room. It is appended. It is not edited. It is not a feed.',
  },
  {
    id: 'close',
    title: 'Close this build',
    body: 'The cuts that shipped with this build are then open or held. This room does not write the next feature and it does not deploy.',
  },
] as const;

export type SealId = (typeof SEALS)[number]['id'];

export function sealById(id: string): (typeof SEALS)[number] | undefined {
  return SEALS.find((seal) => seal.id === id);
}
