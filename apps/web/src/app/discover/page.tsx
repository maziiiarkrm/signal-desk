import { ResearchWorkspace } from '@/components/research-workspace';
export default async function DiscoverPage({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string }>;
}) {
  const query = await searchParams;
  const initialLookupMode = query.mode === 'trader' ? 'trader' : 'wallet';
  return <ResearchWorkspace section="discover" initialLookupMode={initialLookupMode} />;
}
