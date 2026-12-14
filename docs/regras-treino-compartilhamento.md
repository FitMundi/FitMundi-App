# Treino, objetivos, foco e compartilhamento — estado atual

## Objetivos (mesmas opções p/ masculino e feminino)
1 principal (define o método) + 1 secundário opcional (ajusta o mesmo
treino) + 1 ênfase de fortalecimento opcional **dentro** de cada treino
(ombro, joelho, costas, quadril, tornozelo, core/lombar, punho/cotovelo;
carga leve e controlada, sem tirar os outros grupos e sem virar treino
isolado). Cada objetivo mostra explicação ao selecionar (o que
proporciona, para quem, como entra no treino — textos em
`backend/src/config/catalog-data.js`).
Incompatíveis: emagrecimento × ganho de massa, definição × ganho de
massa, emagrecimento × hipertrofia → “não podem ser juntos, tem que ser
um de cada vez”.
Métodos: Full Body, Full Body + Cardio, ABC, ABCD, ABCDE, Upper/Lower,
Push/Pull/Legs, Frequência 2 + Ênfase. Adapta a dias/semana (2x–6x),
nível por tempo de treino e duração (1h/1h30/2h — mais tempo, mais
exercícios). Trocar o objetivo remonta o treino.

## Foco do corpo
Equilibrado ou até 2 regiões: pernas, glúteos, peito, costas, ombros,
braços, core/abdômen, panturrilha. Mesmas opções para os dois sexos; o
sexo só sugere o início editável (feminino pernas+glúteos; masculino
peito+braços). Volume extra identificado na região, nos dias em que ela
já entra no método; semana curta para a divisão prioriza os dias do foco.

## Opções guiadas (treino pronto de verdade)
Biblioteca de 157 exercícios por grupo, equipamento (barra, halter,
polia/cabo, máquina, peso corporal, elástico, kettlebell) e variação,
com 47 movimentos. Individual e aluno cadastrado **não** trocam para
qualquer exercício: embaixo do exercício prescrito só aparecem opções do
mesmo movimento em outro equipamento — ex.: “Supino reto com barra”
(como montado · barra) → “Fazer com halteres”, “Fazer na polia”, “Fazer
na máquina” — mantendo séries, repetições e descanso. Personal/Academia
prescrevem com biblioteca completa e troca livre no montador, incluindo
treinos padrão pré-montados atribuíveis ao aluno.
Cada exercício tem campo de observação; finalizar exige intensidade
(Muito leve, Leve, Moderada, Forte, Muito forte, Máxima — só ela é
obrigatória) e comentário opcional visível ao profissional.
Quantidade de exercícios é explicada na tela (“Por que este treino tem X
exercícios?”): volume depende de objetivo/nível/dias/tempo, não de lotar
um dia com 4–5 de um grupo + 3–4 de outro.

## Tela do treino
Sem seletor Individual/Personal/Academia e sem “Olá, nome” (modalidade
vem da conta). Exercícios em tela praticamente cheia. Barra compacta e
fixa embaixo, acima das abas, sempre visível ao rolar sem cobrir séries
nem botões: exercício atual (X de N), séries, tempo do treino, descanso
e pausar. Ao concluir as séries, o próximo exercício abre sozinho.

## Home, perfil e relatórios
Calendário do mês (verde claro feito, vermelho claro previsto e não
feito), 150 frases motivacionais alternando a cada entrada, aba
Relatórios separada, aba “Assinatura”. Perfil em seções clicáveis; seção
“Altura e peso” só com altura (cm) e peso (kg) opcionais — medidas
antigas preservadas no histórico, sem exibição/edição. “Seu norte
FitMundi” usa altura/peso/IMC, objetivo e evolução.

## Compartilhamento
Abre ao finalizar e no histórico de evolução, com prévia ao vivo,
compartilhar/baixar e foto da galeria arrastável/com zoom (100–300%,
botão centralizar). 9 filtros: Clássico escuro, Claro minimalista, Foto
em destaque, Esportivo, Story vertical, Foto inteira · vidro branco,
“De hoje tá pago”, “1% melhor que ontem” e “Escrever na imagem” (texto
livre). Cada filtro: 5 layouts, 6 posições das informações e, no texto
livre, 6 fontes (incl. padrão FitMundi). Cartão mostra só treino feito,
duração, peso total levantado quando há cargas, data e marca — sem
exercícios, intensidade, objetivo ou método.
