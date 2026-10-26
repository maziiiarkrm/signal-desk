import type { Metadata } from 'next';
import './globals.css';
import AppSidebar from '../components/app-sidebar';

export const metadata: Metadata = {
  title: 'Crypto Trader Intelligence',
  description:
    'Research public trader identities, wallets, and on-chain activity.',
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <div className="app-shell">
          <AppSidebar />
          {children}
        </div>
      </body>
    </html>
  );
}
