import { ResearchWorkspace } from '@/components/research-workspace';
export default async function TraderPage({
  params,
}: {
  params: Promise<{ handle: string }>;
}) {
  const { handle } = await params;
  return <ResearchWorkspace section="trader" identifier={handle} />;
}
