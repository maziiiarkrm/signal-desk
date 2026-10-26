import { ResearchWorkspace } from '@/components/research-workspace';
export default async function WalletPage({
  params,
  searchParams,
}: {
  params: Promise<{ address: string }>;
  searchParams: Promise<{ chain?: string }>;
}) {
  const { address } = await params;
  const { chain } = await searchParams;
  const walletChain = chain === 'evm' ? 'evm' : chain === 'svm' ? 'svm' : undefined;
  return <ResearchWorkspace section="wallet" identifier={address} walletChain={walletChain} />;
}
