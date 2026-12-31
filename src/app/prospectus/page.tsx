import House from '@/app/components/House';
import { getRegistrationMode, getSession } from '@/lib/auth';
import { getUserById } from '@/lib/store';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Cave',
  description:
    'A private intelligence terminal. One frame, labeled feeds, a tape, wallet prints without a score, and case notes that stay on the server.',
};

export default async function ProspectusPage() {
  const session = await getSession();
  const signedIn = Boolean(session && (await getUserById(session.userId)));
  return <House registrationMode={getRegistrationMode()} signedIn={signedIn} />;
}
