import { describe, expect, it } from 'bun:test';
import { InboxMessage } from '../../../../src/domain/messaging/inbox-message';
import { OutboxMessage } from '../../../../src/domain/messaging/outbox-message';
import { WalletBalanceChanged } from '../../../../src/domain/events/wallet-balance-changed.event';
import { Wallet } from '../../../../src/domain/wallet/wallet';
import { Money } from '../../../../src/domain/money/money';

describe('Messaging Domain - Inbox & Outbox', () => {
  it('should create and process InboxMessage', () => {
    const inbox = InboxMessage.receive({
      messageId: 'msg-1',
      consumerName: 'sqs-consumer',
      payloadHash: 'hash-1',
    });

    expect(inbox.isProcessed()).toBe(false);
    expect(inbox.processedAt).toBeUndefined();

    const now = new Date();
    inbox.markProcessed(now);

    expect(inbox.isProcessed()).toBe(true);
    expect(inbox.processedAt).toEqual(now);
  });

  it('should enqueue and handle retry/publication of OutboxMessage', () => {
    const { wallet, ledgerEntry } = Wallet.open({
      playerId: 'p-1',
      initialBalance: Money.from({ amount: '50.00', currency: 'BRL' }),
    });

    const event = WalletBalanceChanged.from(wallet, ledgerEntry!, { correlationId: 'c-1' });
    const outbox = OutboxMessage.enqueue(event);

    expect(outbox.isPending()).toBe(true);
    expect(outbox.isDue()).toBe(true);
    expect(outbox.attempts).toBe(0);

    const now = new Date('2026-01-01T10:00:00Z');
    outbox.scheduleRetry(now);

    expect(outbox.attempts).toBe(1);
    expect(outbox.nextAttemptAt).toEqual(new Date(now.getTime() + 2000)); // 2s backoff

    outbox.markPublished(new Date());
    expect(outbox.isPending()).toBe(false);
  });
});

