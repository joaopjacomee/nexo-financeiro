// Contagem agrupada por entregas visíveis, e não pela quantidade de commits.
// MAJOR: 4 grandes frentes — controle financeiro central; devedores e despesas compartilhadas;
// caixinhas e rendimentos; planejamento e análise financeira.
// MINOR: 2 melhorias desta atualização — edição da Lista de Desejos e agrupamento mensal da Teté.
// PATCH: 4 grupos de correções — datas/competência e duplicidade da Teté; validação da Lista de Desejos;
// compilação TypeScript; restauração da identidade visual.
// REMOVIDAS: 3 telas/recursos de navegação — aba de recorrentes, Agenda geral e modelos de movimentação.
export const APP_VERSION = "4.2.4";

export const RELEASE_COUNTS = {
  majorFeatures: 4,
  minorFeatures: 2,
  fixes: 4,
  removedFeatures: 3,
} as const;
