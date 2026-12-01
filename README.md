# Distributed Wagering Processor

Processador distribuído de transações de apostas construído com **DDD**, **Clean Architecture**, precisão decimal estrita e garantias de consistência sob alta concorrência e múltiplas instâncias.

## Visão Geral

O sistema processa operações financeiras enviadas por provedores de jogos via **HTTP REST** ou **AWS SQS (FIFO)**, mantendo consistência forte no PostgreSQL:

- **Operações suportadas:** `BET`, `WIN`, `LOSS`, `REFUND` e `ROLLBACK` (além de `OPENING` interno na criação de carteira).
- **Precisão monetária:** Value Object `Money` imutável baseado em `decimal.js` com escala fixa de 2 casas decimais (zero uso de `number`/`float`/`double`).
- **Concorrência por carteira:** Serialização no nível de linha via `LockMode.PESSIMISTIC_WRITE` (`SELECT ... FOR UPDATE`), permitindo paralelismo entre carteiras distintas e impedindo *race conditions* ou saldo negativo na mesma carteira.
- **Idempotência persistente:** Validação via `Idempotency-Key` + hash SHA-256 de JSON canônico no banco (`409 Conflict` em caso de payload divergente; replay seguro quando idêntico).
- **Ledger imutável e auditável:** Toda alteração de saldo gera um lançamento `DEBIT`/`CREDIT` na mesma transação SQL, com endpoint dedicado de reconciliação contábil.
- **Transactional Inbox & Outbox:** Deduplicação de mensagens SQS por `(consumerName, messageId)`, publicação pós-commit via `OutboxPublisherWorker` com `FOR UPDATE SKIP LOCKED` e reprocessamento de referências fora de ordem (`PENDING_REFERENCE`) via `PendingReferenceWorker`.

## Stack Tecnológica

| Componente | Tecnologia |
|---|---|
| Runtime / Test Runner | Bun 1.x |
| Linguagem | TypeScript (modo estrito) |
| Framework | NestJS |
| ORM | MikroORM (PostgreSQL driver + migrations) |
| Banco de Dados | PostgreSQL 16 |
| Mensageria | AWS SQS FIFO (LocalStack em dev) |
| Precisão Decimal | `decimal.js` |

## Arquitetura

O projeto é organizado em quatro camadas desacopladas (detalhes em [`ARCHITECTURE.md`](ARCHITECTURE.md)):

```
src/
├── domain/          # Agregados (Wallet, WagerTransaction), Value Object Money, Ledger, Eventos e Serviços de Domínio
├── application/     # Casos de uso (ProcessWager, OpenWallet, GetWallet, GetLedger, ReconcileWallet) e DTOs
├── infrastructure/  # MikroORM, Entities, Migrations, Workers (Outbox/PendingReference), Consumer SQS e Métricas
└── presentation/    # Controllers REST, Filters de exceção e Interceptor de logs estruturados
```

## Guia Rápido de Execução

### Pré-requisitos

- **Bun 1.x** (ou Node.js v20+)
- **Docker** e **Docker Compose**

### Passo a Passo

```bash
# 1. Instalar dependências
bun install

# 2. Configurar variáveis de ambiente
cp .env.example .env

# 3. Subir PostgreSQL 16 e LocalStack (SQS FIFO)
docker compose up -d

# 4. Executar a suíte de testes
bun test

# 5. Iniciar a aplicação (migrations executam automaticamente)
bun run start:dev
```

A API estará disponível em `http://localhost:3000`.

### Scripts Disponíveis

- `bun test` — Executa os testes unitários, de aplicação e de concorrência.
- `bun run test:cov` — Executa os testes com relatório de cobertura.
- `bun run test:load` — Executa benchmark com 100 requisições simultâneas e verificação de reconciliação.
- `bun run build` — Compila o projeto NestJS.

## Principais Endpoints

### Carteiras e Auditoria

- `POST /wallets` — Cria uma carteira única por `(playerId, currency)` com saldo inicial opcional (`OPENING`).
- `GET /wallets/:walletId` — Consulta dados e saldo atual da carteira.
- `GET /wallets/:walletId/ledger?cursor=...&limit=50` — Lista lançamentos imutáveis do ledger com paginação por cursor.
- `POST /wallets/:walletId/reconciliation` — Compara o saldo armazenado com a soma dos lançamentos do ledger sem corrigir divergências silenciosamente.

### Transações de Aposta

- `POST /wagering/transactions` — Submete uma operação (`BET`, `WIN`, `LOSS`, `REFUND`, `ROLLBACK`). Requer header `Idempotency-Key`.
- `GET /wagering/transactions/:transactionId` — Busca transação pelo ID interno.
- `GET /providers/:providerId/wagering/transactions/:externalTransactionId` — Busca transação pelo ID externo do provedor.

### Observabilidade

- `GET /health/live` — Liveness probe da aplicação.
- `GET /health/ready` — Readiness probe validando conectividade com PostgreSQL e SQS.
- `GET /metrics` — Métricas em memória de transações, replays, retries e latência.

## Mensageria (SQS FIFO)

- Fila principal: `wager-transactions.fifo`
- Dead Letter Queue: `wager-transactions-dlq.fifo`
- O consumidor reutiliza o mesmo `ProcessWagerUseCase` da API HTTP, registra deduplicação na tabela `inbox_messages` na mesma transação e executa `ack` apenas após o commit.
- Eventos de domínio (`WagerTransactionProcessed`, `WagerTransactionRejected`, `WalletBalanceChanged`, `WagerTransactionPendingReference`) são gravados na tabela `outbox_messages` dentro da transação e publicados de forma assíncrona.
