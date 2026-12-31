import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Cave',
  description:
    'A private intelligence terminal. One frame, labeled feeds, a tape, wallet prints without a score, and case notes that stay on the server.',
  applicationName: 'Cave',
};

export const viewport: Viewport = {
  themeColor: '#000000',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
