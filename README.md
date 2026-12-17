# Nexo Financeiro

Aplicação de finanças pessoais em React, TypeScript e Vite. Os dados ficam localmente no navegador, em IndexedDB com Dexie.

## Arquitetura

- src/app/: composição do aplicativo (shell), navegação, relógio e estado global.
- src/components/ui/: kit visual compartilhado (botões, painéis, modais, campos).
- src/components/forms/: formulários compartilhados entre funcionalidades.
- src/components/charts/: paletas e elementos visuais de gráficos.
- src/features/: páginas e fluxos por domínio; features/extras/ contém recorrências, calendário, comparativo e modelos.
- src/lib/: persistência, cálculos, formatação, histórico (desfazer/refazer e auditoria), seções privadas, utilitários e operações. lib/operations/ é dividido por domínio e seu index.ts mantém compatibilidade com imports legados.
- src/styles/: tokens, estilos legados em camada isolada e tema atual.

## Regras de dependência

1. app/ compõe features/, components/ e lib/; páginas e componentes não importam o shell da aplicação.
2. components/ui/, components/forms/ e components/charts/ não dependem de páginas ou regras específicas de uma feature.
3. features/* consome componentes compartilhados e serviços de lib/. Evite dependências entre features; extraia código compartilhado para components/ ou lib/.
4. Módulos de lib/operations/ importam dependências de forma direta e não importam pelo próprio index.ts. Exclusões com vínculos mútuos ficam em linkedDeletes.ts.
5. lib/calculations.ts, db.ts, finance.ts, format.ts e types.ts são módulos centrais. Regras financeiras permanecem fora dos componentes visuais.
6. As camadas CSS seguem a ordem tokens, legacy, theme. Novos estilos devem preferir tokens e a camada theme.

## Dados e regras financeiras

A persistência e os cálculos financeiros são centralizados em src/lib/. Componentes não devem duplicar regras de movimentações, contas, cartões, dívidas, caixinhas ou backups. Devedores e Lista de desejos são ativados localmente pelo código XOTA; esse código controla a interface, não é um mecanismo de segurança.

## Desenvolvimento e validação

npm install
npm run dev
npm run typecheck
npm test
npm run build

O deploy fica em .github/workflows/deploy.yml e executa testes, compilação e publicação no GitHub Pages.
