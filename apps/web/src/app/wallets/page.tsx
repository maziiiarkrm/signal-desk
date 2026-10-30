import { redirect } from 'next/navigation';

export default function WalletsPage() {
  redirect('/discover?mode=wallet');
}
