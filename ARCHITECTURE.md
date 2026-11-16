# Arquitetura — Distributed Wagering Processor

Este documento descreve as decisões de arquitetura, padrões adotados, estratégias de concorrência, consistência transacional e trade-offs do **Distributed Wagering Processor**, em conformidade com as diretrizes do desafio técnico da **Jungle Gaming**.

---

## 1. Visão Geral da Arquitetura

O sistema é construído segundo os princípios do **Domain-Driven Design (DDD)** e **Clean Architecture**, dividindo-se estritamente em quatro camadas desacopladas:

```
┌─────────────────────────────────────────────────────────────────┐
│                       Presentation Layer                        │
│   (HTTP Controllers, Guards, Interceptors, Exception Filters)   │
└───────────────────────────────┬─────────────────────────────────┘
                                │
┌───────────────────────────────▼─────────────────────────────────┐
│                       Application Layer                         │
│  (Use Cases: ProcessWager, OpenWallet, Reconcile, GetLedger)    │
└───────────────────────────────┬─────────────────────────────────┘
                                │
┌───────────────────────────────▼─────────────────────────────────┐
│                         Domain Layer                            │
│  (Aggregates: Wallet, WagerTransaction; VO: Money; Ledger; VO)  │
│         *Zero dependência de frameworks ou ORM*                 │
└───────────────────────────────▲─────────────────────────────────┘
                                │
┌───────────────────────────────┴─────────────────────────────────┐
│                      Infrastructure Layer                       │
│    (PostgreSQL via MikroORM, SQS LocalStack, Outbox Workers)    │
└─────────────────────────────────────────────────────────────────┘
```

---

## 2. Decisões Tecnológicas e Justificativas

### 2.1 Runtime & Framework: Bun 1.x + NestJS + TypeScript Estrito
- **Bun 1.x**: Utilizado como runtime e test runner pela execução nativa ultrarrápida (suíte completa de testes unitários e concorrentes executa em menos de 1 segundo).
- **TypeScript Estrito**: `strict: true`, `noImplicitAny: true` e checagem rígida de nulos para mitigar erros em tempo de compilação.
- **NestJS**: Fornece injeção de dependência e arquitetura modular robusta.

### 2.2 ORM: MikroORM (Preferencial) vs TypeORM / Prisma
- **Por que MikroORM?**
  - **Unit of Work & Identity Map:** O MikroORM rastreia entidades e garante que uma mesma entidade em memória não seja duplicada na mesma transação.
  - **LockMode Nativo:** Suporte de primeira classe para `LockMode.PESSIMISTIC_WRITE` (`SELECT ... FOR UPDATE`), fundamental para concorrência distribuída.
  - **Controle Transacional Explícito:** `EntityManager.transactional()` fornece fronteiras ACID transparentes e rollback automático em exceções.
  - O Prisma foi descartado conforme requisito eliminatório (seção 4 do desafio).

### 2.3 Precisão Monetária (`Money`)
- **Regra Inviolável 1:** É proibido o uso de `number`, `float` ou `double` para operações financeiras devido à imprecisão de ponto flutuante IEEE 754.
- **Implementação:** Value Object imutável encapsulando a biblioteca `decimal.js`.
  - Escala fixa e truncada em **2 casas decimais**.
  - Serialização como string decimal estrita (ex: `{"amount": "25.00", "currency": "BRL"}`).
  - Rejeição rigorosa de `NaN`, `Infinity`, notação científica e strings mal formatadas.
  - Proteção contra moedas incompatíveis (`CurrencyMismatchError`).

---

## 3. Modelo de Domínio e Invariantes

### 3.1 Agregado `Wallet`
- **Invariante:** Saldo nunca negativo.
- **Identidade Única:** No máximo uma carteira por `(playerId, currency)` (garantido no domínio e pela constraint única `uq_wallet_player_currency` no PostgreSQL).
- **Controle de Versão:** Atributo `version` incrementado **estritamente quando há movimentação financeira**.

### 3.2 Imutabilidade Estrutural do `WalletLedgerEntry`
- Toda mutação de saldo emite obrigatoriamente um lançamento no ledger correspondente na mesma transação SQL.
- A factory `create()` valida a equação contábil:
  $$\text{balanceBefore} \pm \text{money} = \text{balanceAfter}$$
- Se inconsistente, lança `UnbalancedLedgerEntryError`.
- Entradas no ledger são somente-leitura (sem setters e sem updates permitidos).

### 3.3 Agregado `WagerTransaction` & Máquina de Estados
As transações transitam pelos estados:
```
           ┌──────────┐
           │ PENDING  │
           └────┬─────┘
                │
   ┌────────────┼────────────────────────┐
   ▼            ▼                        ▼
┌──────────────┐ ┌───────────────────┐ ┌──────────┐
│  PROCESSED   │ │ PENDING_REFERENCE │ │ REJECTED │
│  (Terminal)  │ └─────────┬─────────┘ └──────────┘
└──────────────┘           │           (Terminal)
                           ▼
                     ┌───────────┐
                     │ PROCESSED │
                     │    ou     │
                     │ REJECTED  │
                     └───────────┘
```
- Estados terminais (`PROCESSED`, `REJECTED`, `FAILED`) são imutáveis e protegidos contra novas transições (`InvalidTransactionStateError`).
- Operações:
  - `BET`: Débito com verificação de saldo.
  - `WIN`: Crédito com emissão de ledger.
  - `LOSS`: Processamento de rodada sem efeito no saldo e sem ledger.
  - `REFUND`: Reversão exclusiva de `BET` no mesmo valor, garantindo que não ocorra dupla reversão (`ALREADY_REFUNDED`).
  - `ROLLBACK`: Inverte o sentido da referência (`BET`, `WIN`, `REFUND`). Se reverter um ganho causaria saldo negativo, a operação é rejeitada com código específico: `ROLLBACK_WOULD_CAUSE_NEGATIVE_BALANCE`.

---

## 4. Estratégia de Concorrência & Escala Multi-Instância

### 4.1 Unidade de Concorrência: `walletId`
Para permitir alta concorrência global sem risco de race conditions ou deadlocks entre carteiras distintas:
1. Carteiras distintas (`walletA` e `walletB`) processam em paralelo com throughput máximo.
2. Múltiplas requisições disputando a **mesma carteira** são serializadas no banco de dados via **Lock Pessimista de Escrita**:
   ```sql
   SELECT * FROM wallets WHERE id = :walletId FOR UPDATE;
   ```
3. **Por que Pessimistic Lock em vez de Optimistic Lock puro?**
   - No cenário de cassino/iGaming ("hot wallet" onde o jogador aposta e recebe ganhos em milissegundos), o Optimistic Lock com retry geraria alto descarte de transações (*retry storms*), desperdiçando CPU e latência de rede.
   - O `SELECT FOR UPDATE` no PostgreSQL enfileira transparentemente as transações simultâneas no nível de linha, garantindo que a segunda aposta leia o saldo real já comitado pela primeira.

### 4.2 Prova do Cenário Obrigatório (Seção 8 do Desafio)
- **Cenário:** Saldo inicial de R\$ 100,00. Duas apostas simultâneas de R\$ 80,00.
- **Comportamento garantido:**
  1. A transação A obtém o lock de linha na carteira.
  2. A transação A debita R\$ 80,00 (saldo vai para R\$ 20,00), grava o ledger e faz commit, liberando o lock.
  3. A transação B obtém o lock e lê o saldo atualizado (R\$ 20,00).
  4. R\$ 20,00 < R\$ 80,00 $\rightarrow$ Aposta B é **rejeitada** com `INSUFFICIENT_FUNDS`.
  5. Saldo final: exatamente R\$ 20,00 com exatamente 1 débito no ledger.

---

## 5. Idempotência Persistente de Duplo Estágio

A idempotência é garantida no nível de banco de dados (Restrição Inviolável 2: proibido cache em memória).

1. **Header Obrigatório:** `Idempotency-Key` (ex: `provider-a:round-100:bet-1`).
2. **Algoritmo de Hash Canônico (SHA-256):**
   - Para evitar inconsistências de formatação JSON (ordenação de chaves, espaçamento), os campos de negócio são serializados através de canonicalização recursiva ordenada lexicograficamente:
     ```ts
     CanonicalJsonHasher.canonicalize(businessPayload);
     ```
3. **Comportamento:**
   - **Replay Idêntico:** Mesma chave e mesmo `payloadHash` $\rightarrow$ Retorna o resultado original registrado com `"idempotentReplay": true`.
   - **Conflito de Payload:** Mesma chave com payload alterado $\rightarrow$ Lança `IdempotencyConflictException` (**HTTP 409 Conflict**).
   - **Constraint de Banco:** `CONSTRAINT uq_wager_tx_idempotency_key UNIQUE (idempotency_key)`.

---

## 6. Mensageria, Transactional Outbox & Inbox

### 6.1 Transactional Outbox Pattern
Para satisfazer a **Restrição Inviolável 4** ("Não publicar eventos antes do commit da transação financeira"):
1. Na mesma transação SQL que altera a carteira, grava a transação e o ledger, é inserido um registro na tabela `outbox_messages`.
2. O `OutboxPublisherWorker` roda em segundo plano e seleciona mensagens pendentes usando:
   ```sql
   SELECT * FROM outbox_messages 
   WHERE published_at IS NULL AND (next_attempt_at IS NULL OR next_attempt_at <= NOW()) 
   ORDER BY occurred_at ASC 
   LIMIT 20 
   FOR UPDATE SKIP LOCKED;
   ```
   *`SKIP LOCKED` permite que 3 ou mais instâncias concorrentes publiquem mensagens da outbox simultaneamente sem colisão nem bloqueio mútuo.*

### 6.2 Transactional Inbox & Consumo SQS FIFO
- O `SqsConsumerService` consome mensagens da fila FIFO `wager-transactions.fifo`.
- **Deduplicação de Mensagens:** Tabela `inbox_messages` chaveada por `(consumer_name, message_id)`.
- **Ack Pós-Commit:** O comando `DeleteMessageCommand` do SQS só é executado após a confirmação do commit no PostgreSQL.
- Se o processo morrer antes do ack, ao redeliver, a tabela de Inbox detecta a mensagem duplicada e evita re-execuções.

### 6.3 Tratamento de Referências Fora de Ordem (`PENDING_REFERENCE`)
- Se uma operação `REFUND` ou `ROLLBACK` chegar antes da transação original, ela é salva com status `PENDING_REFERENCE`.
- O worker `PendingReferenceWorker` varre periodicamente essas transações com TTL configurado de 5 minutos.
- Se a referência for encontrada, reprocessa atomicamente com lock na carteira.
- Se o TTL expirar sem a referência existir, marca `REJECTED` com `REFERENCE_NOT_FOUND` e publica o evento na outbox.

---

## 7. Reconciliação & Integridade

O endpoint `POST /wallets/:walletId/reconciliation` implementa a reconciliação auditável:
1. Lê o saldo materializado na tabela `wallets`.
2. Soma linearmente todos os lançamentos de `DEBIT` e `CREDIT` na tabela `wallet_ledger_entries`.
3. Compara os valores com precisão decimal.
4. **Regra:** Divergências jamais são ajustadas silenciosamente. São registradas em log de erro estruturado, computadas em métrica e reportadas no JSON de retorno com `consistent: false`.

---

## 8. Decisão de Autenticação (Conforme Seção 2)

Conforme destacado na seção 2 do desafio técnico:
> *"Autenticação não vale pontos na tabela de avaliação e não deve competir com correção financeira, concorrência e idempotência."*

- **Desenho Adotado:**
  - Foi preservado o ponto de extensão no pipeline do NestJS via arquitetura em camadas.
  - O sistema foi desenhado para acoplamento com IdP externo (**Keycloak** ou **Zitadel** via OpenID Connect / OAuth2 JWT Bearer Tokens).
  - Em ambiente de produção, um `JwtAuthGuard` validaria a assinatura das chaves públicas (JWKS) emitidas pelo Keycloak/Zitadel, mapeando a claim `azp` / `client_id` para o `providerId` corporativo.
  - Endpoints de `/health/live`, `/health/ready` e mensagens SQS continuam operando sem barreiras conforme solicitado.

---

## 9. Observabilidade & Métricas

- **Logs Estruturados:** Interceptor global (`StructuredLoggingInterceptor`) gera logs em formato JSON padronizado com `correlationId`, `providerId`, `walletId`, `transactionId` e tempo de resposta em milissegundos.
- **Sanitização:** Nenhuma informação sensível (dados de cartão, credenciais ou payload financeiro bruto) é impressa nos logs.
- **Health Checks:**
  - `GET /health/live`: Verifica saúde do processo em execução.
  - `GET /health/ready`: Valida conectividade real com PostgreSQL e AWS SQS.
- **Métricas:** Expostas via endpoint `GET /metrics` e contabilizadas em memória pelo `MetricsService`.

---

## 10. Como Executar

### Pré-requisitos
- **Bun 1.x**
- **Docker & Docker Compose**

### Subir Infraestrutura
```bash
docker-compose up -d
```

### Executar Testes
```bash
bun test
bun test --coverage
```

### Iniciar Aplicação
```bash
bun run start:dev
```

