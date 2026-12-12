# Regras de negócio — FitMundi

Fonte única de preços/objetivos em código: `backend/src/config/`. Valores em **centavos** no código. Não alterar sem decisão do proprietário. Banco/Auth/Storage: **PostgreSQL no Supabase** (plano Pro como referência de produção) — `docs/supabase.md`.

## CPF, contas e teste grátis

- **CPF único por conta**: um CPF não pode criar outra conta, mesmo com outro e-mail. Guardar hash (unicidade/busca) + valor criptografado; exibir sempre mascarado.
- **Teste Individual**: 7 dias, **um por CPF**, vinculado à compra do e-book. Sem cobrança automática ao fim do teste.
- **Teste Personal/Academia**: 7 dias de todas as funções do painel, **limitado a 10 alunos**. Cadastro acima de 10 é bloqueado com aviso para assinar. Sem cobrança automática.
- Aluno cadastrado sob CNPJ do Personal/Academia **não paga** plano individual.
- **Isolamento**: dados de uma organização nunca aparecem para outra (filtrar por `organization_id`, RLS no Supabase + testes de acesso cruzado).
- **Retenção total**: nenhum dado de aluno, academia, personal ou individual é apagado por falta de renovação ou fim de teste/liberação. Acesso pode suspender; tudo fica salvo e volta intacto ao renovar ou receber nova liberação.
- **Modo desenvolvedor**: só o proprietário libera acesso sem cobrança por **15, 30 ou 60 dias** p/ pessoa já cadastrada, com motivo opcional, revogação e histórico (`developer_access_grants`).
- **Medidas opcionais**: perfil individual pode informar peso, altura e medidas — nunca obrigatório. Sempre que informar, o sistema dá as melhores dicas p/ o físico atual e um norte automático do que seguir, atualizando com objetivo e evolução.

## Preços promocionais (de/por)

### Individual
| Plano | De | Por |
|---|---|---|
| Mensal | R$ 69,99 | **R$ 39,99/mês** |
| Anual | 12x R$ 39,99 | **12x R$ 29,99** |

### Personal (CNPJ)
| Alunos | Mensal de → por | Anual 12x |
|---|---|---|
| até 10 | R$ 129,99 → **R$ 99,99** | **R$ 79,99** |
| até 15 | R$ 169,99 → **R$ 129,99** | **R$ 109,99** |
| até 20 | R$ 199,99 → **R$ 149,99** | **R$ 129,99** |

> Acima de 20 alunos no Personal: **regra pendente de decisão do proprietário** (hipótese registrada: migrar p/ tabela Academia — não implementar como definitiva sem confirmação).

### Academia (CNPJ)
| Alunos | Mensal de → por | Anual 12x |
|---|---|---|
| até 50 | R$ 299,99 → **R$ 229,99** | **R$ 189,99** |
| até 100 | R$ 379,99 → **R$ 289,99** | **R$ 239,99** |
| até 200 | R$ 459,99 → **R$ 349,99** | **R$ 289,99** |
| até 300 | R$ 579,99 → **R$ 439,99** | **R$ 369,99** |
| até 500 | R$ 719,99 → **R$ 549,99** | **R$ 459,99** |

- Só a faixa de 500 multiplica em **blocos de 500 com 10% off no total**: 1.000 alunos = 2 × R$ 549,99 − 10% = **R$ 989,98/mês** (anual 12x R$ 819,99); 1.500 = 3 × R$ 549,99 − 10% = **R$ 1.484,97/mês** (anual 12x R$ 1.229,99).
- Acima disso ou plano ilimitado: contatar suporte via WhatsApp.
- Guia de Alimentação e Suplementação (order bump): de R$ 19,99 por **R$ 11,99**, pagamento único/vitalício. E-book e bumps separados são vendidos sem preço impresso no PDF.

## Upgrade / downgrade (anual)

- **Upgrade a qualquer momento**, pagando só a **diferença proporcional** do período restante, sem duplicar parcelas já contratadas.
- **Downgrade só na renovação anual**, sem reembolso da diferença no meio do período.

## Objetivos e método

- Até **3 objetivos**; o 1º define o método, os demais adaptam (dia de ênfase extra, finalizador de cardio, séries de força ou série extra). Salvar novos objetivos reconstrói a semana.
- Objetivos: emagrecimento, definição, hipertrofia, ganho de massa, recomposição, força, resistência, condicionamento. Fortalecimentos (ambos os sexos): ombro, joelho, costas, quadril, tornozelo, core/lombar, punho/cotovelo. Opções de objetivo/tipo são específicas por sexo.
- **Incompatíveis** (bloquear com a mensagem “Esses objetivos não podem ser juntos, tem que ser um de cada vez”): emagrecimento × ganho de massa; definição × ganho de massa; emagrecimento × hipertrofia.
- Método pelo objetivo principal: emagrecimento → Full Body com cardio; definição → ABCD; recomposição → Upper/Lower; hipertrofia → ABCDE; ganho de massa → ABC; força → Push/Pull/Legs; ênfases → Frequência 2 com dia de ênfase. Combinar com dias/semana (2x–6x), nível (iniciante/intermediário/avançado pelo tempo de treino) e duração (1h/1h30/2h — mais tempo, mais exercícios).
