import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allocateInvoicePayment,
  calculateAvailableCardLimit,
  calculatePersonalCardCommitmentCents,
  calculatePersonalExpenseShareCents,
  calculatePersonalInstallmentSharesCents,
  getCreditInstallmentCategoryMonth,
  calculateUnpaidCardCommitmentCents,
  shouldHideDebtorPurchaseFromMovements,
  shouldHideDebtorInstallmentFromExpenses,
  mergeBackupRecords,
  calculateDailyCdiRate,
  calculateDailyReserveRate,
  isBrazilBankBusinessDay,
  calculateFreeCashCents,
  calculateReserveWithdrawalImpactCents,
  calculateReserveAccountImpactCents,
  calculateWishlistRemainingCents,
  calculateMonthlyFreeCents,
  calculateAccountBalanceTotalCents,
  calculateReserveRemaining,
  splitInstallmentCents,
  FINANCIAL_START_MONTH,
  isMonthInAccountingPeriod,
  isExpenseInAccountingPeriod,
  isTransactionVisibleByDate,
} from '../.tmp-tests/calculations.js';

test('divisão de compra em seis parcelas preserva o total', () => {
  const parts = splitInstallmentCents(120000, 6);
  assert.deepEqual(parts, [20000, 20000, 20000, 20000, 20000, 20000]);
  assert.equal(parts.reduce((a, b) => a + b, 0), 120000);
});

test('parcelas com centavos restantes não perdem nem criam dinheiro', () => {
  const parts = splitInstallmentCents(1000, 3);
  assert.deepEqual(parts, [334, 333, 333]);
  assert.equal(parts.reduce((a, b) => a + b, 0), 1000);
});

test('saldo mensal desconta a parcela de cada mês e reservas líquidas', () => {
  const result = calculateMonthlyFreeCents({
    incomeCents: 150000,
    cashExpensesCents: 0,
    installmentsCents: 20000,
    reserveDepositsCents: 0,
    reserveWithdrawalsCents: 0,
  });
  assert.equal(result, 130000);
});

test('saldo do mês soma os saldos atuais das contas, excluindo OUTROS', () => {
  const total = calculateAccountBalanceTotalCents([
    { account: { name: 'MercadoPago', institution: 'MercadoPago', type: 'payment' }, balanceCents: 125000 },
    { account: { name: 'Inter', institution: 'Inter', type: 'checking' }, balanceCents: 75000 },
    { account: { name: 'OUTROS', institution: 'OUTROS', type: 'other' }, balanceCents: 900000 },
    { account: { name: 'Carteira alternativa', institution: 'Dinheiro', type: 'other' }, balanceCents: 40000 },
    { account: { name: 'Conta corrente', institution: 'Outros', type: 'checking' }, balanceCents: 20000 },
  ]);
  assert.equal(total, 200000);
  assert.equal(calculateAccountBalanceTotalCents([]), 0);
});

test('aporte reduz saldo livre sem transformar a reserva em despesa definitiva', () => {
  const result = calculateMonthlyFreeCents({
    incomeCents: 100000,
    cashExpensesCents: 0,
    installmentsCents: 0,
    reserveDepositsCents: 30000,
    reserveWithdrawalsCents: 0,
  });
  assert.equal(result, 70000);
  assert.equal(calculateReserveRemaining(1000000, 250000), 750000);
});

test('pagamento libera limite somente pelo valor ainda comprometido', () => {
  assert.equal(calculateAvailableCardLimit(200000, 80000), 120000);
  assert.equal(calculateAvailableCardLimit(200000, 250000), 0);
});

test('patrimônio considera apenas a parte pessoal das compras no cartão', () => {
  const total = calculatePersonalCardCommitmentCents(
    [
      { purchaseId: 'minha-compra', dueMonth: '2026-12', amountCents: 50000, paidCents: 5000 },
      { purchaseId: 'compra-dividida', dueMonth: '2026-12', amountCents: 100000, paidCents: 0 },
      { purchaseId: 'familia', dueMonth: '2026-12', amountCents: 60000, paidCents: 0 },
      { purchaseId: 'historica', dueMonth: '2026-11', amountCents: 90000, paidCents: 0 },
    ],
    [
      { id: 'minha-compra', totalCents: 50000 },
      { id: 'compra-dividida', totalCents: 100000 },
      { id: 'familia', totalCents: 60000, isFamilyDebt: true },
      { id: 'historica', totalCents: 90000 },
    ],
    new Map([
      ['compra-dividida', 25000],
      ['familia', 60000],
    ]),
  );

  // R$ 450,00 da compra pessoal + R$ 750,00 da parte pessoal da compra dividida.
  assert.equal(total, 120000);
});

test('taxa diária é positiva e menor que a anual', () => {
  const daily = calculateDailyCdiRate(13, 140);
  assert.ok(daily > 0 && daily < 0.001);
  assert.equal(calculateDailyCdiRate(0, 140), 0);
});

test('pagamento parcial da fatura aloca valor às parcelas abertas mais antigas', () => {
  const result = allocateInvoicePayment([
    { id: 'parcela-1', amountCents: 20000, paidCents: 5000 },
    { id: 'parcela-2', amountCents: 20000, paidCents: 0 },
  ], 25000);
  assert.deepEqual(result.allocations, [
    { installmentId: 'parcela-1', amountCents: 15000 },
    { installmentId: 'parcela-2', amountCents: 10000 },
  ]);
  assert.equal(result.remainingCents, 0);
});

test('pagamento excedente é detectável sem criar saldo negativo', () => {
  const result = allocateInvoicePayment([{ id: 'parcela-1', amountCents: 20000, paidCents: 0 }], 25000);
  assert.equal(result.allocations[0].amountCents, 20000);
  assert.equal(result.remainingCents, 5000);
});


test('saldo livre ignora a reserva inicial e desconta somente novos aportes líquidos', () => {
  const free = calculateFreeCashCents(732795, [
    { reserveId: 'caixinha-1', impactCents: 0 }, // valor que já estava reservado antes do controle
    { reserveId: 'caixinha-1', impactCents: 10000 },
    { reserveId: 'caixinha-1', impactCents: -4000 },
    { reserveId: 'caixinha-2', impactCents: 5000 },
  ]);
  assert.equal(free, 721795);
});

test('retirada libera somente a parte formada por aportes novos', () => {
  assert.equal(calculateReserveWithdrawalImpactCents(7000, 3000), -3000);
  assert.equal(calculateReserveWithdrawalImpactCents(2000, 8000), -2000);
  assert.equal(calculateReserveWithdrawalImpactCents(2000, 0), 0);
});

test('saldo bancário desconta depósitos da origem e devolve retiradas à conta de destino', () => {
  const impact = calculateReserveAccountImpactCents([
    { type: 'deposit', amountCents: 10000, date: '2026-12-02', sourceAccountId: 'mercadopago' },
    { type: 'deposit', amountCents: 5000, date: '2026-11-30', sourceAccountId: 'mercadopago' },
    { type: 'withdrawal', amountCents: 3000, date: '2026-12-02', destinationAccountId: 'mercadopago' },
    { type: 'withdrawal', amountCents: 4000, date: '2026-12-02', destinationAccountId: 'mercadopago', linkedTransactionId: 'expense-1' },
    { type: 'deposit', amountCents: 7000, date: '2026-12-03', sourceAccountId: 'mercadopago' },
  ], 'mercadopago', '2026-12-02');
  assert.equal(impact, -7000);
});

test('lista de desejo desconta compras do valor inicial sem interferir no patrimônio', () => {
  assert.equal(calculateWishlistRemainingCents(50000, [12000, 8500]), 29500);
  assert.equal(calculateWishlistRemainingCents(10000, [12000]), -2000);
});


test('gasto por categoria considera somente a parte pessoal de compras divididas', () => {
  assert.equal(calculatePersonalExpenseShareCents(12000, [3000, 2000]), 7000);
  assert.equal(calculatePersonalExpenseShareCents(12000, []), 12000);
  assert.equal(calculatePersonalExpenseShareCents(12000, [7000, 8000]), 0);
  assert.equal(calculatePersonalExpenseShareCents(12000, [-500, 0, 2500]), 9500);
  assert.equal(calculatePersonalExpenseShareCents(0, [1000]), 0);
});

test('parcelas de crédito entram nas categorias por mês e descontam a parte dos devedores', () => {
  const personalShares = calculatePersonalInstallmentSharesCents(
    [4000, 3000, 3000],
    10000,
    [2500],
  );
  assert.deepEqual(personalShares, [3000, 2250, 2250]);
  assert.equal(personalShares.reduce((sum, amount) => sum + amount, 0), 7500);

  // A distribuição de centavos preserva exatamente a parte pessoal no parcelamento.
  const splitShares = calculatePersonalInstallmentSharesCents(
    [3334, 3333, 3333],
    10000,
    [3333],
  );
  assert.deepEqual(splitShares, [2223, 2222, 2222]);
  assert.equal(splitShares.reduce((sum, amount) => sum + amount, 0), 6667);

  assert.deepEqual(calculatePersonalInstallmentSharesCents([5000, 5000], 10000, []), [5000, 5000]);
  assert.deepEqual(calculatePersonalInstallmentSharesCents([5000, 5000], 10000, [10000]), [0, 0]);
});

test('parcelas de crédito seguem a competência do mês da compra, não o vencimento da fatura', () => {
  // Uma compra de novembro cuja primeira fatura vence em dezembro continua em novembro.
  assert.equal(getCreditInstallmentCategoryMonth('2026-11-15', 1), '2026-11');
  assert.equal(getCreditInstallmentCategoryMonth('2026-11-15', 2), '2026-12');
  assert.equal(getCreditInstallmentCategoryMonth('2026-11-15', 3), '2027-01');

  // A sequência avança corretamente ao atravessar o ano.
  assert.equal(getCreditInstallmentCategoryMonth('2026-12-20', 1), '2026-12');
  assert.equal(getCreditInstallmentCategoryMonth('2026-12-20', 2), '2027-01');
  assert.equal(getCreditInstallmentCategoryMonth('2026-12-20', 3), '2027-02');

  assert.equal(getCreditInstallmentCategoryMonth('2026-02-30', 1), undefined);
  assert.equal(getCreditInstallmentCategoryMonth('2026-11-15', 0), undefined);
  assert.equal(getCreditInstallmentCategoryMonth('2026-11-15', 1.5), undefined);
});

test('despesas de preparação anteriores a dezembro de 2026 não entram no período financeiro', () => {
  assert.equal(FINANCIAL_START_MONTH, '2026-12');
  assert.equal(isExpenseInAccountingPeriod('2026-11-01'), false);
  assert.equal(isExpenseInAccountingPeriod('2026-11-30'), false);
  assert.equal(isExpenseInAccountingPeriod('2026-12-01'), true);
  assert.equal(isMonthInAccountingPeriod('2026-11'), false);
  assert.equal(isMonthInAccountingPeriod('2026-12'), true);
  assert.equal(isMonthInAccountingPeriod('2027-01'), true);
});

test('taxa anual da caixinha é convertida para 252 dias úteis', () => {
  const daily = calculateDailyReserveRate(14);
  assert.ok(daily > 0 && daily < 0.001);
  assert.ok(Math.abs(Math.pow(1 + daily, 252) - 1.14) < 1e-10);
});

test('taxa padrão da caixinha rende 14,33% ao ano com capitalização em 252 dias úteis', () => {
  const daily = calculateDailyReserveRate(14.33);
  assert.ok(daily > 0 && daily < 0.001);
  assert.ok(Math.abs(Math.pow(1 + daily, 252) - 1.1433) < 1e-10);
});

test('calendário bancário brasileiro exclui fins de semana e feriados móveis e fixos', () => {
  assert.equal(isBrazilBankBusinessDay('2026-03-02'), true);
  assert.equal(isBrazilBankBusinessDay('2026-11-28'), false); // sábado
  assert.equal(isBrazilBankBusinessDay('2026-02-16'), false); // Carnaval
  assert.equal(isBrazilBankBusinessDay('2026-02-17'), false); // Carnaval
  assert.equal(isBrazilBankBusinessDay('2026-02-18'), true); // expediente parcial, é dia útil
  assert.equal(isBrazilBankBusinessDay('2026-04-03'), false); // Paixão de Cristo
  assert.equal(isBrazilBankBusinessDay('2026-06-04'), false); // Corpus Christi
  assert.equal(isBrazilBankBusinessDay('2026-11-20'), false); // Consciência Negra
  assert.equal(isBrazilBankBusinessDay('2026-12-31'), false); // sem expediente bancário ao público
  assert.equal(isBrazilBankBusinessDay('2026-02-30'), false); // data inválida
});


test('movimentações e receitas com data válida aparecem na data prevista', () => {
  assert.equal(isTransactionVisibleByDate('2026-11-27', '2026-11-27'), true);
  assert.equal(isTransactionVisibleByDate('2026-12-15', '2026-11-14'), false);
  assert.equal(isTransactionVisibleByDate('2026-12-15', '2026-11-15'), true);
  assert.equal(isTransactionVisibleByDate('2026-12-15', '2026-12-15'), true);
  assert.equal(isTransactionVisibleByDate('inválida', '2026-12-15'), false);
  assert.equal(isTransactionVisibleByDate('2026-12-15', 'inválida'), false);
});


test('limite disponível e validação de novas dívidas usam as mesmas parcelas do período financeiro', () => {
  const installments = [
    { dueMonth: '2026-11', amountCents: 90000, paidCents: 0 },
    { dueMonth: '2026-12', amountCents: 30000, paidCents: 5000 },
    { dueMonth: '2027-01', amountCents: 10000, paidCents: 0 },
  ];
  const used = calculateUnpaidCardCommitmentCents(installments);
  assert.equal(used, 35000);
  assert.equal(calculateAvailableCardLimit(298172, used), 263172);
  assert.equal(calculateAvailableCardLimit(298172, 0) - 280090, 18082);
  assert.equal(calculateUnpaidCardCommitmentCents([
    { dueMonth: '2026-11', amountCents: 100000, paidCents: 0 },
  ]), 0);
});


test('compras de devedores acima de R$ 1.000 não aparecem em Movimentações', () => {
  assert.equal(shouldHideDebtorPurchaseFromMovements(100000, true), false);
  assert.equal(shouldHideDebtorPurchaseFromMovements(100001, true), true);
  assert.equal(shouldHideDebtorPurchaseFromMovements(280090, true), true);
  assert.equal(shouldHideDebtorPurchaseFromMovements(280090, false), false);
});


test('parcelas com parte individual de devedor acima de R$ 100 não entram nas saídas nem no balanço de despesas', () => {
  assert.equal(shouldHideDebtorInstallmentFromExpenses(20000, 120000, [30000]), false);
  assert.equal(shouldHideDebtorInstallmentFromExpenses(20000, 120000, [60000]), false);
  assert.equal(shouldHideDebtorInstallmentFromExpenses(20000, 120000, [60001]), true);
  assert.equal(shouldHideDebtorInstallmentFromExpenses(30000, 120000, [30000, 40001]), true);
  assert.equal(shouldHideDebtorInstallmentFromExpenses(30000, 120000, []), false);
});


test('restauração de backup atualiza contas e cartões existentes e preserva registros locais extras', () => {
  const existingAccounts = [
    { id: 'default-account-inter', name: 'Inter antigo' },
    { id: 'account-only-phone', name: 'Conta só do celular' },
  ];
  const importedAccounts = [
    { id: 'default-account-inter', name: 'Inter personalizado' },
    { id: 'account-from-pc', name: 'Conta do PC' },
  ];
  assert.deepEqual(
    mergeBackupRecords(existingAccounts, importedAccounts, 'id'),
    [
      { id: 'default-account-inter', name: 'Inter personalizado' },
      { id: 'account-only-phone', name: 'Conta só do celular' },
      { id: 'account-from-pc', name: 'Conta do PC' },
    ],
  );

  const existingCards = [{ id: 'default-card-inter', name: 'Cartão antigo' }];
  const importedCards = [{ id: 'default-card-inter', name: 'Cartão personalizado' }];
  assert.deepEqual(
    mergeBackupRecords(existingCards, importedCards, 'id'),
    [{ id: 'default-card-inter', name: 'Cartão personalizado' }],
  );
});
