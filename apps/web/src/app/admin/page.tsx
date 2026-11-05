import type { Metadata } from 'next';
import AdminDashboard from '../../components/admin-dashboard';

export const metadata: Metadata = {
  title: 'Admin operations — SignalDesk',
  robots: { index: false, follow: false, nocache: true },
};

export default function AdminPage() {
  return <AdminDashboard />;
}
