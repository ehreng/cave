import { cookies } from 'next/headers';
import { getRegistrationMode } from '@/lib/auth';
import { getNews, getResilience, getSpaceWeather } from '@/lib/feeds';
import { parseLang, parseScheme } from './houseCopy';

export async function loadHouse(signedIn: boolean) {
  const jar = await cookies();
  const [ground, space, wires] = await Promise.all([
    getResilience(),
    getSpaceWeather(),
    getNews(),
  ]);
  return {
    registrationMode: getRegistrationMode(),
    signedIn,
    scheme: parseScheme(jar.get('cave_scheme')?.value),
    lang: parseLang(jar.get('cave_lang')?.value),
    ground,
    space,
    wires,
  };
}
