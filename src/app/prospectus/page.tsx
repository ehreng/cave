import House from '@/app/components/House';
import { loadHouse } from '@/app/components/loadHouse';
import { getSession } from '@/lib/auth';
import { getUserById } from '@/lib/store';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Cave',
  description:
    'Nephelis Industries. The public instrument shows labeled situation feeds. The book, the record, and the file open with a passkey.',
};

export default async function ProspectusPage() {
  const session = await getSession();
  const signedIn = Boolean(session && (await getUserById(session.userId)));
  return <House {...(await loadHouse(signedIn))} />;
}
