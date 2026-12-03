import type { Metadata, Viewport } from 'next';
import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'SONAR — Laboratoire d’analyse musicale', template: '%s · SONAR' },
  description: 'SONAR déconstruit un morceau : production, composition, voix, paroles, structure, mixage. Version de démonstration.',
  applicationName: 'SONAR',
};

export const viewport: Viewport = { themeColor: '#090B10', colorScheme: 'dark' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr">
      <body>{children}</body>
    </html>
  );
}
