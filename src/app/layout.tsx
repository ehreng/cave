import type { Metadata, Viewport } from 'next';
import { cookies } from 'next/headers';
import './globals.css';
import { langDir, parseLang, parseScheme, parseSize, parseView } from './components/houseCopy';

export const metadata: Metadata = {
  title: 'Cave',
  description:
    'Nephelis Industries. The public page shows labeled situation feeds. A pin keeps what a feed said, what Cave computed, and what you wrote apart.',
  applicationName: 'Cave',
};

export const viewport: Viewport = {
  themeColor: '#f3f4f6',
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const jar = await cookies();
  const lang = parseLang(jar.get('cave_lang')?.value);
  const scheme = parseScheme(jar.get('cave_scheme')?.value);
  const size = parseSize(jar.get('cave_size')?.value);
  const view = parseView(jar.get('cave_view')?.value);
  return (
    <html lang={lang} dir={langDir(lang)} data-scheme={scheme} data-size={size} data-view={view}>
      <body>{children}</body>
    </html>
  );
}
