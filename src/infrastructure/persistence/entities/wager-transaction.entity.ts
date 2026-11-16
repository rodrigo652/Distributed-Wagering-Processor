import { Entity, PrimaryKey, Property, Unique, Index } from '@mikro-orm/core';
import { WagerTransaction } from '../../../domain/wager-transaction/wager-transaction';
import { WagerTransactionKind } from '../../../domain/wager-transaction/wager-transaction-kind.enum';
import { WagerTransactionStatus } from '../../../domain/wager-transaction/wager-transaction-status.enum';
import { FailureCode } from '../../../domain/wager-transaction/failure-code.enum';
import { Money } from '../../../domain/money/money';

@Entity({ tableName: 'wager_transactions' })
@Unique({ properties: ['providerId', 'externalTransactionId'], name: 'uq_wager_tx_provider_external' })
@Unique({ properties: ['idempotencyKey'], name: 'uq_wager_tx_idempotency_key' })
@Index({ properties: ['walletId', 'roundId'], name: 'idx_wager_tx_wallet_round' })
@Index({ properties: ['status', 'kind'], name: 'idx_wager_tx_status_kind' })
export class WagerTransactionEntity {
  @PrimaryKey({ type: 'uuid' })
  id!: string;

  @Property({ type: 'string', length: 64 })
  providerId!: string;

  @Property({ type: 'string', length: 128 })
  externalTransactionId!: string;

  @Property({ type: 'string', length: 255 })
  idempotencyKey!: string;

  @Property({ type: 'string', length: 64 })
  payloadHash!: string;

  @Property({ type: 'uuid' })
  walletId!: string;

  @Property({ type: 'string', length: 64 })
  playerId!: string;

  @Property({ type: 'string', length: 128 })
  roundId!: string;

  @Property({ type: 'string', length: 128 })
  gameId!: string;

  @Property({ type: 'string', length: 20 })
  kind!: WagerTransactionKind;

  @Property({ type: 'decimal', precision: 18, scale: 2 })
  amount!: string;

  @Property({ type: 'string', length: 3 })
  currency!: string;

  @Property({ type: 'string', length: 128, nullable: true })
  referenceExternalTransactionId?: string;

  @Property({ type: 'uuid', nullable: true })
  referenceTransactionId?: string;

  @Property({ type: 'string', length: 20 })
  status!: WagerTransactionStatus;

  @Property({ type: 'string', length: 64, nullable: true })
  failureCode?: FailureCode;

  @Property({ type: 'timestamptz' })
  createdAt: Date = new Date();

  @Property({ type: 'timestamptz', nullable: true })
  processedAt?: Date;

  toDomain(): WagerTransaction {
    return WagerTransaction.rehydrate({
      id: this.id,
      providerId: this.providerId,
      externalTransactionId: this.externalTransactionId,
      idempotencyKey: this.idempotencyKey,
      payloadHash: this.payloadHash,
      walletId: this.walletId,
      playerId: this.playerId,
      roundId: this.roundId,
      gameId: this.gameId,
      kind: this.kind,
      money: Money.from({ amount: this.amount, currency: this.currency }),
      referenceExternalTransactionId: this.referenceExternalTransactionId,
      referenceTransactionId: this.referenceTransactionId,
      status: this.status,
      failureCode: this.failureCode,
      createdAt: this.createdAt,
      processedAt: this.processedAt,
    });
  }

  static fromDomain(tx: WagerTransaction): WagerTransactionEntity {
    const entity = new WagerTransactionEntity();
    entity.id = tx.id;
    entity.providerId = tx.providerId;
    entity.externalTransactionId = tx.externalTransactionId;
    entity.idempotencyKey = tx.idempotencyKey;
    entity.payloadHash = tx.payloadHash;
    entity.walletId = tx.walletId;
    entity.playerId = tx.playerId;
    entity.roundId = tx.roundId;
    entity.gameId = tx.gameId;
    entity.kind = tx.kind;
    entity.amount = tx.money.toString();
    entity.currency = tx.money.currency;
    entity.referenceExternalTransactionId = tx.referenceExternalTransactionId;
    entity.referenceTransactionId = tx.referenceTransactionId;
    entity.status = tx.status;
    entity.failureCode = tx.failureCode;
    entity.createdAt = tx.createdAt;
    entity.processedAt = tx.processedAt;
    return entity;
  }
}

