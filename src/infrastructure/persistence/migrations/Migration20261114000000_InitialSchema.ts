import { Migration } from '@mikro-orm/migrations';

export class Migration20261114000000_InitialSchema extends Migration {
  async up(): Promise<void> {
    // 1. Wallets table
    this.addSql(`
      CREATE TABLE IF NOT EXISTS "wallets" (
        "id" UUID NOT NULL PRIMARY KEY,
        "player_id" VARCHAR(64) NOT NULL,
        "currency" VARCHAR(3) NOT NULL,
        "balance_amount" NUMERIC(18, 2) NOT NULL,
        "version" INTEGER NOT NULL DEFAULT 1,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "chk_wallet_balance_non_negative" CHECK ("balance_amount" >= 0),
        CONSTRAINT "uq_wallet_player_currency" UNIQUE ("player_id", "currency")
      );
    `);

    // 2. Wallet Ledger Entries table
    this.addSql(`
      CREATE TABLE IF NOT EXISTS "wallet_ledger_entries" (
        "id" UUID NOT NULL PRIMARY KEY,
        "wallet_id" UUID NOT NULL REFERENCES "wallets" ("id") ON DELETE RESTRICT,
        "transaction_id" UUID NOT NULL,
        "direction" VARCHAR(10) NOT NULL CHECK ("direction" IN ('DEBIT', 'CREDIT')),
        "amount" NUMERIC(18, 2) NOT NULL CHECK ("amount" > 0),
        "currency" VARCHAR(3) NOT NULL,
        "balance_before_amount" NUMERIC(18, 2) NOT NULL CHECK ("balance_before_amount" >= 0),
        "balance_after_amount" NUMERIC(18, 2) NOT NULL CHECK ("balance_after_amount" >= 0),
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `);

    this.addSql(`
      CREATE INDEX IF NOT EXISTS "idx_ledger_wallet_created" 
      ON "wallet_ledger_entries" ("wallet_id", "created_at" DESC, "id" DESC);
    `);

    // 3. Wager Transactions table
    this.addSql(`
      CREATE TABLE IF NOT EXISTS "wager_transactions" (
        "id" UUID NOT NULL PRIMARY KEY,
        "provider_id" VARCHAR(64) NOT NULL,
        "external_transaction_id" VARCHAR(128) NOT NULL,
        "idempotency_key" VARCHAR(255) NOT NULL,
        "payload_hash" VARCHAR(64) NOT NULL,
        "wallet_id" UUID NOT NULL REFERENCES "wallets" ("id") ON DELETE RESTRICT,
        "player_id" VARCHAR(64) NOT NULL,
        "round_id" VARCHAR(128) NOT NULL,
        "game_id" VARCHAR(128) NOT NULL,
        "kind" VARCHAR(20) NOT NULL,
        "amount" NUMERIC(18, 2) NOT NULL,
        "currency" VARCHAR(3) NOT NULL,
        "reference_external_transaction_id" VARCHAR(128) NULL,
        "reference_transaction_id" UUID NULL,
        "status" VARCHAR(20) NOT NULL,
        "failure_code" VARCHAR(64) NULL,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "processed_at" TIMESTAMPTZ NULL,
        CONSTRAINT "uq_wager_tx_provider_external" UNIQUE ("provider_id", "external_transaction_id"),
        CONSTRAINT "uq_wager_tx_idempotency_key" UNIQUE ("idempotency_key")
      );
    `);

    this.addSql(`
      CREATE INDEX IF NOT EXISTS "idx_wager_tx_wallet_round" 
      ON "wager_transactions" ("wallet_id", "round_id");
    `);

    this.addSql(`
      CREATE INDEX IF NOT EXISTS "idx_wager_tx_status_kind" 
      ON "wager_transactions" ("status", "kind");
    `);

    // 4. Inbox Messages table
    this.addSql(`
      CREATE TABLE IF NOT EXISTS "inbox_messages" (
        "message_id" VARCHAR(128) NOT NULL,
        "consumer_name" VARCHAR(64) NOT NULL,
        "payload_hash" VARCHAR(64) NOT NULL,
        "received_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "processed_at" TIMESTAMPTZ NULL,
        PRIMARY KEY ("consumer_name", "message_id")
      );
    `);

    // 5. Outbox Messages table
    this.addSql(`
      CREATE TABLE IF NOT EXISTS "outbox_messages" (
        "id" UUID NOT NULL PRIMARY KEY,
        "aggregate_id" VARCHAR(64) NOT NULL,
        "event_type" VARCHAR(64) NOT NULL,
        "payload" JSONB NOT NULL,
        "occurred_at" TIMESTAMPTZ NOT NULL,
        "attempts" INTEGER NOT NULL DEFAULT 0,
        "next_attempt_at" TIMESTAMPTZ NULL,
        "published_at" TIMESTAMPTZ NULL
      );
    `);

    this.addSql(`
      CREATE INDEX IF NOT EXISTS "idx_outbox_pending" 
      ON "outbox_messages" ("published_at", "next_attempt_at");
    `);
  }

  async down(): Promise<void> {
    this.addSql('DROP TABLE IF EXISTS "outbox_messages" CASCADE;');
    this.addSql('DROP TABLE IF EXISTS "inbox_messages" CASCADE;');
    this.addSql('DROP TABLE IF EXISTS "wager_transactions" CASCADE;');
    this.addSql('DROP TABLE IF EXISTS "wallet_ledger_entries" CASCADE;');
    this.addSql('DROP TABLE IF EXISTS "wallets" CASCADE;');
  }
}

