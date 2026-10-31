import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import {
  evaluateCombo,
  type ComboEvaluationHolder,
  type ComboEvaluationCoin,
  type ComboNetwork,
} from './evaluation.js';
import { enqueueEnabledChannels } from '../delivery/outbox.js';

type Transaction = Prisma.TransactionClient;

export interface ObservedComboTrade {
  network: ComboNetwork;
  tokenAddress: string;
  externalId: string;
  side: 'buy' | 'sell';
  tradedAt: Date;
}

export interface ComboObservationInput {
  network: ComboNetwork;
  normalizedWalletAddress: string;
  observedAt: Date;
  trades: ObservedComboTrade[];
}

function providerFor(network: ComboNetwork) {
  return network === 'solana' ? 'helius' : 'bitquery';
}

function stableKey(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

function toJson(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

export async function evaluateCombosForObservation(
  transaction: Transaction,
  input: ComboObservationInput,
) {
  const watchedWallets = await transaction.watchlistWallet.findMany({
    where: {
      network: input.network,
      normalizedAddress: input.normalizedWalletAddress,
    },
    select: { id: true, userId: true, personId: true },
  });
  let evaluated = 0;

  for (const watchedWallet of watchedWallets) {
    const ownerFilters = [
      { wallets: { some: { walletId: watchedWallet.id } } },
      ...(watchedWallet.personId
        ? [{ people: { some: { personId: watchedWallet.personId } } }]
        : []),
    ];
    const combosToLock = await transaction.comboWatchlist.findMany({
      where: { userId: watchedWallet.userId, OR: ownerFilters },
      select: { id: true },
    });
    for (const combo of combosToLock.sort((left, right) =>
      left.id.localeCompare(right.id),
    ))
      await transaction.$queryRaw`
        SELECT "id" FROM "ComboWatchlist"
        WHERE "id" = ${combo.id}::uuid
        FOR UPDATE
      `;
    const combos = combosToLock.length
      ? await transaction.comboWatchlist.findMany({
          where: {
            userId: watchedWallet.userId,
            id: { in: combosToLock.map((combo) => combo.id) },
          },
          include: {
            people: {
              include: {
                person: {
                  include: {
                    wallets: {
                      select: {
                        id: true,
                        network: true,
                        normalizedAddress: true,
                      },
                    },
                  },
                },
              },
            },
            wallets: {
              include: {
                wallet: {
                  select: { id: true, network: true, normalizedAddress: true },
                },
              },
            },
            coins: {
              include: {
                coin: {
                  select: { id: true, network: true, normalizedAddress: true },
                },
              },
            },
          },
        })
      : [];

    for (const combo of combos) {
      const holders: ComboEvaluationHolder[] = [
        ...combo.people.map(({ person }) => ({
          id: person.id,
          kind: 'person' as const,
          wallets: person.wallets.map((wallet) => ({
            id: wallet.id,
            network: wallet.network,
          })),
        })),
        ...combo.wallets.map(({ wallet }) => ({
          id: wallet.id,
          kind: 'wallet' as const,
          wallets: [{ id: wallet.id, network: wallet.network }],
        })),
      ];
      const coins: ComboEvaluationCoin[] = combo.coins.map(({ coin }) => ({
        id: coin.id,
        network: coin.network,
      }));
      const holderByWallet = new Map<string, { id: string; kind: string }>();
      for (const holder of combo.people)
        for (const wallet of holder.person.wallets)
          holderByWallet.set(wallet.id, {
            id: holder.person.id,
            kind: 'person',
          });
      for (const holder of combo.wallets)
        holderByWallet.set(holder.wallet.id, {
          id: holder.wallet.id,
          kind: 'wallet',
        });
      const comboCoinByAddress = new Map(
        combo.coins.map(({ coin }) => [
          `${coin.network}:${coin.normalizedAddress}`,
          coin.id,
        ]),
      );
      const currentHolder = holderByWallet.get(watchedWallet.id);
      const sourceTrades = currentHolder
        ? input.trades.flatMap((trade) => {
            const coinId = comboCoinByAddress.get(
              `${trade.network}:${trade.tokenAddress}`,
            );
            if (!coinId) return [];
            return [
              {
                ...trade,
                coinId,
                holderId: currentHolder.id,
                holderKind: currentHolder.kind,
                sourceKey: `trade:${stableKey(`${trade.network}:${trade.externalId}`)}`,
              },
            ];
          })
        : [];
      const existingReceipts = sourceTrades.length
        ? await transaction.comboSourceReceipt.findMany({
            where: {
              comboId: combo.id,
              sourceKey: { in: sourceTrades.map((trade) => trade.sourceKey) },
            },
            select: { sourceKey: true },
          })
        : [];
      const seenSources = new Set(
        existingReceipts.map((receipt) => receipt.sourceKey),
      );
      const newSourceTrades = sourceTrades.filter(
        (trade) => !seenSources.has(trade.sourceKey),
      );
      if (newSourceTrades.length)
        await transaction.comboSourceReceipt.createMany({
          data: newSourceTrades.map((trade) => ({
            comboId: combo.id,
            userId: combo.userId,
            sourceKey: trade.sourceKey,
          })),
          skipDuplicates: true,
        });
      const allWallets = new Map<
        string,
        { id: string; network: ComboNetwork; normalizedAddress: string }
      >();
      for (const holder of combo.people)
        for (const wallet of holder.person.wallets)
          allWallets.set(wallet.id, {
            id: wallet.id,
            network: wallet.network,
            normalizedAddress: wallet.normalizedAddress,
          });
      for (const holder of combo.wallets)
        allWallets.set(holder.wallet.id, {
          id: holder.wallet.id,
          network: holder.wallet.network,
          normalizedAddress: holder.wallet.normalizedAddress,
        });

      const syncStates = allWallets.size
        ? await transaction.providerSyncState.findMany({
            where: {
              OR: [...allWallets.values()].map((wallet) => ({
                provider: providerFor(wallet.network),
                resourceKey: `${wallet.network}:${wallet.normalizedAddress}`,
              })),
            },
            select: {
              provider: true,
              resourceKey: true,
              lastSuccessfulSyncAt: true,
              holdingsStatus: true,
            },
          })
        : [];
      const syncByWallet = new Map(
        syncStates.map((state) => {
          return [`${state.provider}:${state.resourceKey}`, state];
        }),
      );
      const networkNames = [
        ...new Set([...allWallets.values()].map((wallet) => wallet.network)),
      ];
      const tokenAddresses = combo.coins.map(
        ({ coin }) => coin.normalizedAddress,
      );
      const snapshots =
        allWallets.size && tokenAddresses.length
          ? await transaction.chainHoldingSnapshot.findMany({
              where: {
                network: { in: networkNames },
                normalizedWalletAddress: {
                  in: [
                    ...new Set(
                      [...allWallets.values()].map(
                        (wallet) => wallet.normalizedAddress,
                      ),
                    ),
                  ],
                },
                normalizedTokenAddress: { in: tokenAddresses },
                observedAt: { lte: input.observedAt },
              },
              orderBy: { observedAt: 'desc' },
              select: {
                network: true,
                normalizedWalletAddress: true,
                normalizedTokenAddress: true,
                quantity: true,
                observedAt: true,
              },
            })
          : [];
      const walletIdByNetworkAddress = new Map(
        [...allWallets.values()].map((wallet) => [
          `${wallet.network}:${wallet.normalizedAddress}`,
          wallet.id,
        ]),
      );
      const latestSnapshot = new Map<string, (typeof snapshots)[number]>();
      for (const snapshot of snapshots) {
        const walletId = walletIdByNetworkAddress.get(
          `${snapshot.network}:${snapshot.normalizedWalletAddress}`,
        );
        if (!walletId) continue;
        const key = `${walletId}:${snapshot.normalizedTokenAddress}`;
        const state = syncByWallet.get(
          `${providerFor(snapshot.network)}:${snapshot.network}:${snapshot.normalizedWalletAddress}`,
        );
        if (
          !state?.lastSuccessfulSyncAt ||
          snapshot.observedAt > state.lastSuccessfulSyncAt ||
          latestSnapshot.has(key)
        )
          continue;
        latestSnapshot.set(key, snapshot);
      }
      const observations = [...allWallets.values()].map((wallet) => {
        const state = syncByWallet.get(
          `${providerFor(wallet.network)}:${wallet.network}:${wallet.normalizedAddress}`,
        );
        const heldCoinIds: string[] = [];
        for (const coin of combo.coins) {
          if (coin.coin.network !== wallet.network) continue;
          const snapshot = latestSnapshot.get(
            `${wallet.id}:${coin.coin.normalizedAddress}`,
          );
          if (snapshot?.quantity.greaterThan(0)) heldCoinIds.push(coin.coin.id);
        }
        return {
          walletId: wallet.id,
          observedAt: state?.lastSuccessfulSyncAt ?? null,
          holdingsStatus: state?.holdingsStatus ?? null,
          heldCoinIds,
        };
      });
      const result = evaluateCombo({
        holders,
        coins,
        holderThreshold: {
          mode: combo.holderThresholdMode,
          k: combo.holderThresholdK,
        },
        coinThreshold: {
          mode: combo.coinThresholdMode,
          k: combo.coinThresholdK,
        },
        observations,
        now: input.observedAt,
      });
      evaluated += 1;

      if (result.status === 'indeterminate') {
        await transaction.comboWatchlist.update({
          where: { id: combo.id },
          data: {
            evaluationStatus: 'indeterminate',
            evaluationError: result.reason,
            lastEvaluatedAt: input.observedAt,
          },
        });
        continue;
      }
      const qualifies = result.qualifies === true;

      const transitionType =
        !combo.isActive && qualifies
          ? combo.everActivated
            ? 'reactivated'
            : 'qualified'
          : combo.isActive && !qualifies
            ? 'deactivated'
            : null;
      const observationKey = `observation:${stableKey(
        `${input.network}:${input.normalizedWalletAddress}:${input.observedAt.toISOString()}`,
      )}`;
      const events: Prisma.ComboEventCreateManyInput[] = [];
      if (transitionType) {
        events.push({
          comboId: combo.id,
          userId: combo.userId,
          type: transitionType,
          sourceKey: `${observationKey}:${transitionType}`,
          occurredAt: input.observedAt,
          payload: toJson({
            matchedCoinCount: result.matchedCoinCount,
            coinThreshold: combo.coinThresholdMode,
            coinThresholdK: combo.coinThresholdK,
            matchCounts: result.matchCounts,
            walletAddress: input.normalizedWalletAddress,
            trades: sourceTrades.map((trade) => ({
              holderId: trade.holderId,
              holderKind: trade.holderKind,
              coinId: trade.coinId,
              network: trade.network,
              side: trade.side,
              tradedAt: trade.tradedAt,
            })),
          }),
        });
      }

      if (qualifies && !transitionType) {
        for (const trade of newSourceTrades) {
          events.push({
            comboId: combo.id,
            userId: combo.userId,
            type: 'activity',
            sourceKey: trade.sourceKey,
            occurredAt: trade.tradedAt,
            payload: toJson({
              holderId: trade.holderId,
              holderKind: trade.holderKind,
              coinId: trade.coinId,
              network: trade.network,
              side: trade.side,
            }),
          });
        }
      }
      if (events.length)
        await transaction.comboEvent.createMany({
          data: events,
          skipDuplicates: true,
        });
      for (const event of events)
        await enqueueEnabledChannels(transaction, {
          userId: combo.userId,
          sourceType: 'combo_event',
          sourceId: combo.id,
          eventKey: `combo:${combo.id}:${event.sourceKey}`,
          emailEnabled: combo.emailEnabled,
          telegramEnabled: combo.telegramEnabled,
          payload: {
            template: 'combo_event',
            comboId: combo.id,
            comboName: combo.name,
            eventType: event.type,
            occurredAt: event.occurredAt
              ? new Date(event.occurredAt).toISOString()
              : null,
            details: event.payload,
          },
        });
      await transaction.comboWatchlist.update({
        where: { id: combo.id },
        data: {
          isActive: qualifies,
          everActivated: combo.everActivated || qualifies,
          evaluationStatus: 'determinate',
          evaluationError: null,
          matchedCoinCount: result.matchedCoinCount,
          matchCounts: toJson(result.matchCounts),
          lastEvaluatedAt: input.observedAt,
          lastFreshObservationAt: result.lastFreshObservationAt,
        },
      });
    }
  }

  return evaluated;
}
