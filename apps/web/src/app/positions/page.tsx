import { ResearchWorkspace } from '@/components/research-workspace';
export default async function PositionsPage({
  searchParams,
}: {
  searchParams: Promise<{ trader?: string; wallet?: string }>;
}) {
  const query = await searchParams;
  const identifier = query.trader ?? query.wallet;
  return (
    <ResearchWorkspace
      section="positions"
      identifier={identifier}
      queryKind={query.trader ? 'trader' : query.wallet ? 'wallet' : undefined}
    />
  );
}
