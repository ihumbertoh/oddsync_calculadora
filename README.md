# OddSync

Calculadora de surebets e painel pessoal para monitoramento de lucro diário, construído em **React + TypeScript + Tailwind CSS**.

## Funcionalidades

- **Calculadora de Surebet**
  - Modos **Arbitragem** e **Proteção de Duplo**.
  - Entradas dinâmicas com casa/mercado, valor (stake), odd, tipo (`Back`/`Lay`), comissão, cashback e aumento.
  - Cálculo em tempo real de stake total, ROI (%) e lucro líquido por cenário.
  - Botão **Planilhar** para salvar a operação direto no calendário.
- **Calendário de Resultados e Dashboard**
  - Visão mensal (Dom a Sáb) com coluna de total semanal (`Sem.`).
  - Destaque visual para dias positivos (verde), negativos (vermelho) e apostas em aberto (amarelo pontilhado).
  - Edição, conclusão e exclusão de lançamentos clicando no dia.
  - Barra de progresso da **Meta Mensal** editável (%, restante e média diária necessária).
  - Cards de resumo: lucro do mês, dias no verde, média por dia e melhor dia.
- **Dados Locais**
  - Persistência automática via `localStorage`.
  - Exportação e importação de backup em JSON.

## Como rodar localmente

```bash
git clone [https://github.com/ihumbertoh/oddsync_calculadora.git](https://github.com/ihumbertoh/oddsync_calculadora.git)
cd oddsync_calculadora
npm install
npm run dev
