# Tela `WorkoutExecution` — barra de tempo fixa no exercício atual

Regra do proprietário (2026-12-11): ao começar um treino, a aba de tempo
(tempo do treino e tempo de descanso) **não** pode ficar rolando para baixo
como se fosse uma segunda aba. Ela fica **travada/fixa no exercício em que
a pessoa está** — por exemplo, no Exercício 1 ela fica lá; finalizou ele,
ela vai para o Exercício 2, e assim por diante, até finalizar o treino.

## Como a tela deve se comportar

- A barra de tempo é um elemento **fixo (sticky) no topo da tela de
  execução, preso ao exercício atual**. Não é uma aba separada, não fica
  abaixo dos outros exercícios e **não rola para baixo** junto com a lista
  quando a pessoa rola a página.
- A barra mostra sempre, sem a pessoa precisar rolar para ver:
  - **“Exercício X de N”** (ex.: “Exercício 1 de 6”), com o exercício atual;
  - o **tempo total do treino** correndo;
  - o **tempo de descanso** restante, quando o descanso estiver ativo.
- Só o exercício atual está em execução. Ao tocar em **finalizar o
  exercício**, ele é marcado como concluído e a tela **avança
  automaticamente** para o próximo exercício, com a barra fixa já presa
  nele (“Exercício 2 de N”, depois 3, 4, …). O descanso do novo exercício
  começa conforme o prescrito para ele.
- Ao finalizar o **último** exercício, o treino é concluído e a tela segue
  para o fechamento (intensidade obrigatória e comentário opcional, ver
  `docs/regras-treino-compartilhamento.md`).
- Pausar/retomar o treino mantém a barra no mesmo exercício atual; nada
  muda de exercício sem a pessoa finalizar o atual.
- Exercícios já concluídos podem aparecer como concluídos/resumo, mas
  **nunca puxam a barra** para longe do exercício atual.

## Implementação

A lógica dessa regra já está no código e coberta por testes
(`testes/rules.test.js`):

- `startWorkoutExecution(exerciseIds)` — começa no Exercício 1.
- `completeCurrentExercise(state)` — finaliza o atual e avança sozinho
  para o próximo; no último, marca o treino como concluído.
- `workoutExecutionBar(state, timers)` — o que a barra mostra, incluindo
  `pinned: true`, `scrollsWithPage: false`, `anchor: "current_exercise"`
  e o rótulo “Exercício X de N”.

Na interface (web ou app), renderizar a barra fora da área que rola ou com
posicionamento fixo/sticky no topo do exercício atual — nunca como item da
lista de exercícios nem como segunda aba. Séries/cargas/repetições e o
campo de observação continuam no exercício atual, abaixo da barra fixa.
