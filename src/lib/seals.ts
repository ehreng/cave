/**
 * Sealed cuts that ship with this build.
 *
 * NEXT proposes the next one that this passkey has not already been offered.
 * Accepting opens that feature in the sanctuary. Holding leaves it closed.
 * The room does not invent a cut, does not call a model, and does not deploy.
 * A later build may append to this list. It does not rewrite a cut already stored.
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
