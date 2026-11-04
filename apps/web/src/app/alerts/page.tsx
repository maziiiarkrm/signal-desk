import React from 'react';
import { ResearchWorkspace } from '@/components/research-workspace';

export default async function AlertsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const id = (value: string | string[] | undefined) => typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value) ? value : undefined;
  return <ResearchWorkspace section="alerts" initialAlertFilters={{ coinId: id(params.coinId), traderId: id(params.traderId) }} />;
}
