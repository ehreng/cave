import type { Metadata, Viewport } from 'next';
import { cookies } from 'next/headers';
import './globals.css';
import './house-fonts.css';
import { parseLang } from './components/houseCopy';

export const metadata: Metadata = {
  title: 'Cave',
  description:
    'Nephelis Industries. A private terminal. The public page shows labeled situation feeds. The book, the record, and the file open with a passkey.',
  applicationName: 'Cave',
};

export const viewport: Viewport = {
  themeColor: '#f3f4f6',
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const jar = await cookies();
  const lang = parseLang(jar.get('cave_lang')?.value);
  return (
    <html lang={lang}>
      <body>{children}</body>
    </html>
  );
}
