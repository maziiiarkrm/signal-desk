import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FastifyBaseLogger } from 'fastify';
import { workerState } from '../state.js';
import {
  groupMonitoringResources,
  resolveChainMonitoringInterval,
  runChainMonitoringCycle,
  type ChainMonitoringDependencies,
} from './sync.js';

afterEach(() => {
  vi.unstubAllEnvs();
  workerState.stopped = false;
});

const resources = {
  wallets: [
    {
      workspaceId: '00000000-0000-4000-8000-000000000001',
      network: 'solana' as const,
      address: 'So11111111111111111111111111111111111111112',
      normalizedAddress: 'So11111111111111111111111111111111111111112',
    },
    {
      workspaceId: '00000000-0000-4000-8000-000000000002',
      network: 'solana' as const,
      address: 'So11111111111111111111111111111111111111112',
      normalizedAddress: 'So11111111111111111111111111111111111111112',
    },
    {
      workspaceId: '00000000-0000-4000-8000-000000000001',
      network: 'robinhood' as const,
      address: `0x${'ab'.repeat(20)}`,
      normalizedAddress: `0x${'ab'.repeat(20)}`,
    },
    {
      workspaceId: '00000000-0000-4000-8000-000000000002',
      network: 'robinhood' as const,
      address: `0x${'bc'.repeat(20)}`,
      normalizedAddress: `0x${'bc'.repeat(20)}`,
    },
  ],
  coins: [
    {
      workspaceId: '00000000-0000-4000-8000-000000000001',
      network: 'solana' as const,
      address: 'So11111111111111111111111111111111111111112',
      normalizedAddress: 'So11111111111111111111111111111111111111112',
      metadataSymbol: 'WSOL',
    },
    {
      workspaceId: '00000000-0000-4000-8000-000000000002',
      network: 'solana' as const,
      address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
      normalizedAddress: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
      metadataSymbol: 'USDC',
    },
    {
      workspaceId: '00000000-0000-4000-8000-000000000002',
      network: 'robinhood' as const,
      address: `0x${'ef'.repeat(20)}`,
      normalizedAddress: `0x${'ef'.repeat(20)}`,
      metadataSymbol: 'TOKEN',
    },
  ],
  syncStates: [
    {
      provider: 'helius',
      resourceKey: 'solana:So11111111111111111111111111111111111111112',
      cursor: 'last-solana-signature',
      lastSuccessfulSyncAt: '2026-10-30T11:55:00.000Z',
    },
  ],
};

describe('chain monitoring scheduler', () => {
  it('defaults to one minute and enforces a safe one-minute minimum', () => {
    expect(resolveChainMonitoringInterval(undefined)).toBe(60_000);
    expect(resolveChainMonitoringInterval('1000')).toBe(60_000);
    expect(resolveChainMonitoringInterval('not-a-number')).toBe(60_000);
  });

  it('only pairs a user’s wallets and coins on the same network, then deduplicates public wallet reads', () => {
    const pairs = groupMonitoringResources(resources);
    expect(pairs).toHaveLength(2);
    const solana = pairs.find((pair) => pair.network === 'solana');
    expect(solana?.coins.map((coin) => coin.address).sort()).toEqual([
      'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
      'So11111111111111111111111111111111111111112',
    ]);
    expect(solana?.cursor).toBe('last-solana-signature');
    const robinhood = pairs.find((pair) => pair.network === 'robinhood');
    expect(robinhood?.coins).toHaveLength(1);
    expect(robinhood?.coins[0]?.address).toBe(`0x${'ef'.repeat(20)}`);
  });

  it('persists observations, uses the stored cursor and marks partial provider coverage degraded', async () => {
    vi.stubEnv('HELIUS_API_KEY', 'helius-test-key');
    vi.stubEnv('BITQUERY_API_TOKEN', 'bitquery-test-key');
    vi.stubEnv('ROBINHOOD_RPC_URL', 'https://rpc.example.test');
    const observeSolana = vi.fn(
      async (_wallet: string, _coins: unknown, cursor: string | null) => ({
        provider: 'helius' as const,
        network: 'solana' as const,
        walletAddress: 'So11111111111111111111111111111111111111112',
        observedAt: '2026-10-30T12:00:00.000Z',
        cursor,
        capabilities: {
          holdings: 'supported' as const,
          trades: 'partial' as const,
        },
        errorCode: 'HELIUS_PAGE_BUDGET',
        holdings: [],
        trades: [],
      }),
    );
    const observeRobinhood = vi.fn(async () => ({
      provider: 'bitquery' as const,
      network: 'robinhood' as const,
      walletAddress: `0x${'ab'.repeat(20)}`,
      observedAt: '2026-10-30T12:00:00.000Z',
      cursor: null,
      capabilities: {
        holdings: 'supported' as const,
        trades: 'supported' as const,
      },
      errorCode: null,
      holdings: [],
      trades: [],
    }));
    const saveObservation = vi.fn(async () => ({
      data: { tradesWritten: 0, holdingsWritten: 0 },
    }));
    const finishRun = vi.fn(async () => {});
    const dependencies: ChainMonitoringDependencies = {
      getResources: async () => resources,
      saveObservation,
      startRun: async (provider) => `${provider}-run-id`,
      finishRun,
      observeSolana,
      observeRobinhood,
      wait: async () => {},
    };
    const log = { error: vi.fn() } as unknown as FastifyBaseLogger;

    const result = await runChainMonitoringCycle(log, dependencies);

    expect(result.pairs).toBe(2);
    expect(observeSolana).toHaveBeenCalledTimes(1);
    expect(observeSolana.mock.calls[0]?.[2]).toBe('last-solana-signature');
    expect(saveObservation).toHaveBeenCalledTimes(2);
    expect(finishRun).toHaveBeenCalledWith(
      'helius-run-id',
      'helius',
      'degraded',
      0,
      0,
      'PARTIAL_COVERAGE',
    );
    expect(workerState.solanaMonitoringStatus).toBe('degraded');
    expect(workerState.robinhoodMonitoringStatus).toBe('live');
    expect(workerState.chainMonitoringStatus).toBe('degraded');
  });

  it('polls balance observations through public RPC when provider API keys are absent', async () => {
    vi.stubEnv('HELIUS_API_KEY', '');
    vi.stubEnv('BITQUERY_API_TOKEN', '');
    vi.stubEnv('ROBINHOOD_RPC_URL', '');
    vi.stubEnv('SOLANA_RPC_URL', '');
    vi.stubEnv('NODE_ENV', 'development');
    const observeSolana = vi.fn(async () => ({
      provider: 'helius' as const,
      network: 'solana' as const,
      walletAddress: 'So11111111111111111111111111111111111111112',
      observedAt: '2026-10-30T12:00:00.000Z',
      cursor: null,
      capabilities: { holdings: 'supported' as const, trades: 'unconfigured' as const },
      errorCode: 'HELIUS_UNCONFIGURED',
      holdings: [],
      trades: [],
    }));
    const observeRobinhood = vi.fn(async () => ({
      provider: 'bitquery' as const,
      network: 'robinhood' as const,
      walletAddress: `0x${'ab'.repeat(20)}`,
      observedAt: '2026-10-30T12:00:00.000Z',
      cursor: null,
      capabilities: { holdings: 'supported' as const, trades: 'unconfigured' as const },
      errorCode: 'BITQUERY_UNCONFIGURED',
      holdings: [],
      trades: [],
    }));
    const saveObservation = vi.fn(async () => ({
      data: { tradesWritten: 0, holdingsWritten: 0 },
    }));
    const dependencies: ChainMonitoringDependencies = {
      getResources: async () => resources,
      saveObservation,
      startRun: vi.fn(async (provider) => `${provider}-run-id`),
      finishRun: vi.fn(async () => {}),
      observeSolana: observeSolana as unknown as ChainMonitoringDependencies['observeSolana'],
      observeRobinhood: observeRobinhood as unknown as ChainMonitoringDependencies['observeRobinhood'],
      wait: async () => {},
    };
    const log = { error: vi.fn() } as unknown as FastifyBaseLogger;

    const result = await runChainMonitoringCycle(log, dependencies);

    expect(result).toMatchObject({ pairs: 2, recordsRead: 0, recordsWritten: 0 });
    expect(observeSolana).toHaveBeenCalledTimes(1);
    expect(observeRobinhood).toHaveBeenCalledTimes(1);
    expect(saveObservation).toHaveBeenCalledTimes(2);
    expect(workerState.solanaMonitoringStatus).toBe('live');
    expect(workerState.robinhoodMonitoringStatus).toBe('live');
    expect(workerState.chainMonitoringStatus).toBe('idle');
  });
});
