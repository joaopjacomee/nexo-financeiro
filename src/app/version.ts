// Auditoria do histórico desde o commit inicial (package.json 1.0.0).
// Os 261 commits foram agrupados por entregas funcionais; commits intermediários,
// refactors e correções repetidas não são contados como features independentes.
//
// 12 GRANDES: rendimento automático das Caixinhas; rendimento automático do MercadoPago;
// despesas compartilhadas/devedores; Lista de Desejos; desfazer/refazer global;
// histórico financeiro persistente; recorrências e modelos de movimentação;
// comparativo mensal; painel de alertas; inteligência financeira;
// áreas privadas protegidas por XOTA; agrupamento mensal dos gastos da Teté.
//
// 23 PEQUENAS: fórmulas no campo de valor; edição de movimentos; edição de compras e parcelas;
// múltiplos vínculos de devedores; etiquetas; busca avançada; filtros múltiplos;
// totais dos filtros; abas separadas de entradas/saídas; data original da compra no crédito;
// competência por mês da compra; vencimentos de cartões no calendário;
// classificação de despesas nos relatórios; importação JSON de compras no crédito;
// importação JSON para outros meios e vínculos; caixinha como forma de pagamento;
// conta de origem/destino em movimentações de reserva; edição de aportes/retiradas;
// filtro de parcelas próprias/devedores; ocultação de dívidas quitadas;
// tratamento específico de pagamentos da Família; início contábil em dezembro/2026;
// edição da Lista de Desejos.
//
// 18 GRUPOS DE CORREÇÕES: início/validação do período contábil; ciclo e primeira fatura;
// limites e visibilidade de parcelas; precisão/rendimento e dias úteis das Caixinhas;
// impacto das reservas nos saldos bancários; datas e fechamento das reservas;
// identificação/lançamento do rendimento do MercadoPago; formulários e opções de pagamento
// dos devedores; duplicidade e patrimônio de recebíveis; normalização dos pagamentos da Família;
// datas, meses, ordenação e visibilidade das movimentações; exclusão atômica de contas;
// restauração de backups e compatibilidade de dados; transações Dexie e compilação;
// cache/atualização do PWA; responsividade móvel; datas e duplicidade no grupo Teté;
// validação de data da Lista de Desejos.
//
// 3 REMOVIDAS da navegação: carteira/tela CDI antiga; tela de recorrentes;
// tela de modelos de movimentação. A contagem registra entregas históricas, mesmo quando
// uma interface foi posteriormente retirada; não conta commits de restauração visual como features.
export const APP_VERSION = "12.23.18";

export const RELEASE_COUNTS = {
  majorFeatures: 12,
  minorFeatures: 23,
  fixes: 18,
  removedFeatures: 3,
} as const;
