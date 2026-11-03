import type { Metadata } from 'next';
import './globals.css';
import AppSidebar from '../components/app-sidebar';
import { DashboardAuthGate } from '../components/dashboard-auth-gate';

export const metadata: Metadata = {
  title: 'SignalDesk — On-chain Signal Workspace',
  description:
    'Build a private on-chain research workspace for Solana and Robinhood Chain wallets, coins, Pump.fun profiles, and FOMO trader context. Create freshness-aware alerts around what you choose to watch.',
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <DashboardAuthGate>
          <div className="app-shell">
            <AppSidebar />
            {children}
          </div>
        </DashboardAuthGate>
      </body>
    </html>
  );
}
