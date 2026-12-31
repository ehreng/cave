import { cookies } from 'next/headers';
import { getRegistrationMode } from '@/lib/auth';
import { getNews, getResilience, getSpaceWeather } from '@/lib/feeds';
import { parseLang, parseScheme, parseSize, parseView } from './houseCopy';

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
    size: parseSize(jar.get('cave_size')?.value),
    view: parseView(jar.get('cave_view')?.value),
    ground,
    space,
    wires,
  };
}
