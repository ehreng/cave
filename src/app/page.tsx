import { redirect } from 'next/navigation';
import House from './components/House';
import { getRegistrationMode, getSession } from '@/lib/auth';
import { getUserById } from '@/lib/store';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const session = await getSession();
  if (session && (await getUserById(session.userId))) {
    redirect('/dashboard');
  }
  return <House registrationMode={getRegistrationMode()} signedIn={false} />;
}
