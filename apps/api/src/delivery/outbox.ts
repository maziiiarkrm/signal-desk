import { Prisma } from '@prisma/client';

export type DeliveryDb = Prisma.TransactionClient;
export type DeliveryChannelValue = 'email' | 'telegram';
export type DeliverySourceValue =
  | 'trader_overlap_event'
  | 'holder_activity'
  | 'combo_event'
  | 'email_verification';

export interface EnqueueDeliveryInput {
  userId: string;
  workspaceId: string;
  channel: DeliveryChannelValue;
  sourceType: DeliverySourceValue;
  sourceId?: string | null;
  eventKey: string;
  payload: unknown;
}

function jsonValue(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

export async function enqueueDelivery(
  transaction: DeliveryDb,
  input: EnqueueDeliveryInput,
) {
  await enqueueDeliveries(transaction, [input]);
}

export async function enqueueDeliveries(
  transaction: DeliveryDb,
  inputs: EnqueueDeliveryInput[],
) {
  if (!inputs.length) return;
  await transaction.deliveryOutbox.createMany({
    data: inputs.map((input) => ({
      userId: input.userId,
      workspaceId: input.workspaceId,
      channel: input.channel,
      sourceType: input.sourceType,
      sourceId: input.sourceId ?? null,
      eventKey: input.eventKey,
      payload: jsonValue(input.payload),
    })),
    skipDuplicates: true,
  });
}

export async function enqueueEnabledChannels(
  transaction: DeliveryDb,
  input: Omit<EnqueueDeliveryInput, 'channel'> & {
    emailEnabled: boolean;
    telegramEnabled: boolean;
  },
) {
  const channels: DeliveryChannelValue[] = [];
  if (input.emailEnabled) channels.push('email');
  if (input.telegramEnabled) channels.push('telegram');
  if (!channels.length) return;

  await transaction.deliveryOutbox.createMany({
    data: channels.map((channel) => ({
      userId: input.userId,
      workspaceId: input.workspaceId,
      channel,
      sourceType: input.sourceType,
      sourceId: input.sourceId ?? null,
      eventKey: input.eventKey,
      payload: jsonValue(input.payload),
    })),
    skipDuplicates: true,
  });
}
