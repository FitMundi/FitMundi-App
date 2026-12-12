# Treino, execução e compartilhamento

## Execução do treino

- Em **todas** as modalidades, cada exercício tem **campo de observação**.
- Ao finalizar, **intensidade é obrigatória** (só ela): `Muito leve`, `Leve`, `Moderada`, `Forte`, `Muito forte`, `Máxima`.
- **Comentário do treino é opcional** e fica visível ao personal/profissional no painel, junto da intensidade.
- Registrar séries, cargas e repetições; cronômetros de treino e descanso; iniciar/pausar/retomar/finalizar.
- **Barra de tempo fixa no exercício atual**: a barra com o tempo do treino e o tempo de descanso fica **travada no exercício em execução** — não rola para baixo como uma segunda aba nem se desloca com a lista. Ela mostra **“Exercício X de N”** (ex.: Exercício 1 de 6) junto dos tempos; ao finalizar o exercício, avança automaticamente para o próximo (2, 3, …) já com a barra presa nele, até concluir o treino no último exercício e seguir para intensidade/comentário. Detalhe de tela em `app-aluno/src/screens/WorkoutExecution.md`; lógica em `startWorkoutExecution` / `completeCurrentExercise` / `workoutExecutionBar` (`backend/src/domain/rules.js`), coberta por testes.
- Evolução (7–90 dias) só com **registros reais** — nunca inventar dados de evolução.
- Biblioteca pesquisável de exercícios e dos 8 métodos; vídeos são área de demonstração no MVP (produção exige hospedagem/streaming próprios).

## Compartilhamento — 8 modelos

1. Clássico escuro · 2. Claro minimalista · 3. Foto em destaque · 4. Esportivo · 5. Story vertical · 6. Foto inteira · vidro branco · 7. “De hoje tá pago ✓” · 8. “1% melhor que ontem”.

Regras dos cartões:

- Mostrar **apenas**: treino feito, duração, **peso total levantado** (Σ carga × repetições das séries registradas; ocultar se não houver cargas), data e marca FitMundi.
- **Não mostrar**: exercícios, intensidade, objetivo nem método.
- Foto da galeria opcional, ajustável (arrastar e zoom 100–300%, botão de centralizar) em todos os modelos.
- Modelos 7 e 8: foto **inteira, de ponta a ponta, sem nada cobrindo**; texto pequeno/minimalista em bloco discreto no canto inferior, na fonte padrão dos outros modelos, escrita azulada com detalhe dourado.
- Abertura ao finalizar o treino e pelo histórico em Evolução; prévia ao vivo, compartilhar e baixar.

## Suporte e termos

- WhatsApp de suporte: **(17) 99600-1750**, mensagens ilimitadas, incluído (dúvidas, uso do sistema, falhas e dicas). **Sem dia/horário de atendimento**: texto oficial é que esse é o número de contato, a pessoa entra na **fila de espera** e será atendida assim que possível.
- E-mail de suporte: **ainda não criado** — proprietário adicionará depois; não inventar endereço.
- App: opção **Termos** na aba Perfil de todos os usuários (Privacidade LGPD, Termos de Uso, Cancelamento/Reembolso CDC — 7 dias de arrependimento). Cada e-book/bump leva os termos pertinentes ao material.
- Dentro dos termos vale a regra de preços por modalidade (aluno cadastrado não vê preços).

## Identidade visual

- Nome: **FitMundi** (F e M maiúsculos, sem hífen). Domínio escolhido: `usefitmundi.com.br` (a registrar pelo proprietário).
- Preto `#0A0A0B` (base) · azul meio escuro `#0B3B73` · azul meio claro `#2E7FC2` · amarelo dourado `#D9A441` **só em destaques/botões principais**. Contraste forte sempre. Não voltar ao laranja/branco.

- Barra de exerc�cio atual, tempo de treino, descanso e pausar fixa no topo da tela do treino assim que o treino inicia, acima do exerc�cio atual, sem ficar na frente do cart�o do exerc�cio; travada no exerc�cio em andamento e avan�ando ao finalizar cada exerc�cio.

- Barra de exerc�cio atual, tempo de treino, descanso e pausar fixa no topo da tela do treino assim que o treino inicia, acima do exerc�cio atual, sem ficar na frente do cart�o do exerc�cio; travada no exerc�cio em andamento e avan�ando ao finalizar cada exerc�cio.

- Barra de exerc�cio atual, tempo de treino, descanso e pausar fixa no topo da tela do treino assim que o treino inicia, acima do exerc�cio atual, sem ficar na frente do cart�o do exerc�cio; travada no exerc�cio em andamento e avan�ando ao finalizar cada exerc�cio.

- Barra de exerc�cio atual, tempo de treino, descanso e pausar fixa no topo da tela do treino assim que o treino inicia, acima do exerc�cio atual, sem ficar na frente do cart�o do exerc�cio; travada no exerc�cio em andamento e avan�ando ao finalizar cada exerc�cio.
