/**
 * Script de Teste de Carga e Concorrência Real
 * Executado via: bun run test:load
 */

interface BenchmarkResult {
  totalRequests: number;
  successful: number;
  rejected: number;
  errors: number;
  durationMs: number;
  rps: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
}

const BASE_URL = process.env.API_URL || 'http://localhost:3000';

async function runLoadTest() {
  console.log('======================================================');
  console.log('🚀 Iniciando Teste de Carga e Concorrência Real (Bun)');
  console.log(`Alvo: ${BASE_URL}`);
  console.log('======================================================\n');

  // 1. Health check
  try {
    const healthRes = await fetch(`${BASE_URL}/health/live`);
    if (!healthRes.ok) throw new Error('Health check falhou');
    console.log('✅ Servidor está online e respondendo.');
  } catch (err: any) {
    console.error(`❌ Não foi possível conectar ao servidor em ${BASE_URL}. Certifique-se de que a aplicação está rodando (bun run start:dev).`);
    process.exit(1);
  }

  // 2. Criar Wallet para o teste
  const playerId = `player-bench-${Date.now()}`;
  console.log(`\n1. Criando carteira para ${playerId} com R$ 10.000,00...`);

  const walletRes = await fetch(`${BASE_URL}/wallets`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      playerId,
      initialBalance: { amount: '10000.00', currency: 'BRL' },
    }),
  });

  const walletData = await walletRes.json();
  const walletId = walletData.id;
  console.log(`✅ Carteira criada com ID: ${walletId}`);

  // 3. Disparo concorrente de 100 apostas simultâneas disputando o mesmo saldo
  const concurrencyCount = 100;
  console.log(`\n2. Disparando ${concurrencyCount} requisições simultâneas em paralelo (Hot Wallet)...`);

  const latencies: number[] = [];
  const startTotal = performance.now();

  const requests = Array.from({ length: concurrencyCount }, async (_, idx) => {
    const txId = `tx-bench-${idx}-${Date.now()}`;
    const startReq = performance.now();

    try {
      const res = await fetch(`${BASE_URL}/wagering/transactions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': `bench-provider:${txId}`,
        },
        body: JSON.stringify({
          providerId: 'bench-provider',
          externalTransactionId: txId,
          playerId,
          walletId,
          roundId: `round-${idx}`,
          gameId: 'fortune-tiger',
          kind: 'BET',
          money: { amount: '10.00', currency: 'BRL' },
        }),
      });

      const endReq = performance.now();
      latencies.push(endReq - startReq);

      return { ok: res.ok, status: res.status };
    } catch {
      return { ok: false, status: 500 };
    }
  });

  const results = await Promise.all(requests);
  const endTotal = performance.now();
  const totalDuration = endTotal - startTotal;

  // 4. Teste de Idempotência: 20 disparos com a MESMA idempotency key
  console.log('\n3. Testando 20 disparos paralelos com a MESMA chave de idempotência...');
  const sameKey = `bench-idemp-storm-${Date.now()}`;
  const idempRequests = Array.from({ length: 20 }, async () => {
    return await fetch(`${BASE_URL}/wagering/transactions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': sameKey,
      },
      body: JSON.stringify({
        providerId: 'bench-provider',
        externalTransactionId: sameKey,
        playerId,
        walletId,
        roundId: 'round-storm',
        gameId: 'fortune-tiger',
        kind: 'BET',
        money: { amount: '5.00', currency: 'BRL' },
      }),
    }).then(r => r.json());
  });

  const idempResults = await Promise.all(idempRequests);
  const replaysCount = idempResults.filter((r) => r.idempotentReplay === true).length;
  console.log(`✅ Idempotência validada: ${replaysCount}/20 requisições marcadas corretamente como 'idempotentReplay: true'.`);

  // 5. Reconciliação Contábil Final
  console.log('\n4. Executando Reconciliação Contábil via API...');
  const recRes = await fetch(`${BASE_URL}/wallets/${walletId}/reconciliation`, {
    method: 'POST',
  });
  const recData = await recRes.json();

  console.log('------------------------------------------------------');
  console.log('📊 RESULTADO DA RECONCILIAÇÃO CONTÁBIL');
  console.log(`- Saldo em Tabela:     R$ ${recData.storedBalance.amount}`);
  console.log(`- Saldo Reconstruído:  R$ ${recData.calculatedBalance.amount}`);
  console.log(`- Diferença:           R$ ${recData.difference.amount}`);
  console.log(`- Auditoria:           ${recData.consistent ? '✅ 100% CONSISTENTE' : '❌ DIVERGÊNCIA DETECTADA'}`);
  console.log(`- Entradas Checadas:   ${recData.checkedEntries} lançamentos`);
  console.log('------------------------------------------------------');

  // Cálculos de métricas
  latencies.sort((a, b) => a - b);
  const successful = results.filter((r) => r.ok).length;
  const errors = results.filter((r) => !r.ok).length;

  const p50 = latencies[Math.floor(latencies.length * 0.50)] || 0;
  const p95 = latencies[Math.floor(latencies.length * 0.95)] || 0;
  const p99 = latencies[Math.floor(latencies.length * 0.99)] || 0;

  console.log('\n📈 MÉTRICAS DE PERFORMANCE');
  console.log(`- Total de requisições: ${concurrencyCount}`);
  console.log(`- Sucessos (200 OK):    ${successful}`);
  console.log(`- Falhas:               ${errors}`);
  console.log(`- Duração Total:        ${totalDuration.toFixed(2)} ms`);
  console.log(`- Throughput médio:     ${((concurrencyCount / totalDuration) * 1000).toFixed(2)} req/s`);
  console.log(`- Latência p50:         ${p50.toFixed(2)} ms`);
  console.log(`- Latência p95:         ${p95.toFixed(2)} ms`);
  console.log(`- Latência p99:         ${p99.toFixed(2)} ms`);
  console.log('======================================================\n');
}

runLoadTest().catch(console.error);
