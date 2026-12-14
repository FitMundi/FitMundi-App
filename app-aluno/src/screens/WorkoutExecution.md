# Execução do treino — regra atual da tela

- Sem seletor Individual/Personal/Academia e sem “Olá, nome”: a
  modalidade vem da conta/acesso.
- Área de exercícios em tela praticamente cheia.
- Barra de tempo/exercício atual **compacta, fixa embaixo, logo acima das
  abas inferiores**, sempre visível ao rolar e sem cobrir séries nem
  botões. Mostra exercício atual (X de N), séries concluídas, tempo do
  treino, descanso e pausar. Ao concluir todas as séries, o próximo
  exercício abre sozinho; botão para finalizar/pular continua disponível.
- Embaixo de cada exercício prescrito, apenas opções guiadas do **mesmo
  movimento** em outro equipamento (ex.: supino reto na barra → fazer com
  halteres, fazer na polia, fazer na máquina), mantendo séries,
  repetições e descanso. Nada de trocar para qualquer exercício.
- Observação por exercício. Finalizar o treino exige intensidade (Muito
  leve, Leve, Moderada, Forte, Muito forte, Máxima) e aceita comentário
  opcional. Iniciar + finalizar marca presença automática do dia.
- Card curto explica por que o treino tem aquela quantidade de
  exercícios (objetivo, nível, dias/semana e duração da sessão).
- Regra testável: `workoutExecutionBar` em `backend/src/domain/rules.js`
  (`position: "bottom_above_tabs"`, `compact: true`,
  `scrollsWithPage: false`).
