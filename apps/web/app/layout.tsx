import type { ReactNode } from 'react';
import { ENGINE_VERSION } from '@fpa/engine';
import { AppShell } from '../components/AppShell';
import { SessionProvider } from '../components/SessionProvider';
import './globals.css';

export const metadata = {
  title: 'Finance AI Studio',
  description: 'AI-powered FP&A proof of concept (synthetic data)',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <SessionProvider>
          <AppShell engineVersion={ENGINE_VERSION}>{children}</AppShell>
        </SessionProvider>
      </body>
    </html>
  );
}
