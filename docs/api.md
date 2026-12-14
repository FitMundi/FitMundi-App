# API FitMundi — rotas atuais

Base local: `http://localhost:3000`. JSON em tudo. Autenticação:
`Authorization: Bearer <token>` (token do Supabase Auth para contas;
token `fm_...` para aluno cadastrado com CPF + código de acesso).
A modalidade e a organização são derivadas **do token/banco**, nunca do
cliente. Erros: `{ "error": "...", "code": "...", "hint": "..." }`.

## Saúde e catálogo (sem login)
| Rota | O que faz |
|---|---|
| `GET /health` | API de pé + se o banco está configurado |
| `GET /health/database` | Health check real do Supabase (lê `plans` com a chave secreta); 403 traz a orientação do GRANT |
| `GET /api/v1/catalog` | Objetivos (com explicações), foco do corpo, métodos, equipamentos, filtros/fontes/posições/layouts de compartilhamento, planos do aluno, intensidades |
| `GET /api/v1/exercises?muscle=&equipment=&search=` | Biblioteca de 157 exercícios por grupo/equipamento/variação |
| `GET /api/v1/exercises/guided-options?name=Supino reto com barra` | Opções guiadas do mesmo movimento (halteres/polia/máquina) |
| `GET /api/v1/phrase?entry=12` | Frase motivacional da entrada (150 alternando) |
| `POST /api/v1/goals/validate` | Valida principal/secundário/ênfase + foco e devolve o método |
| `POST /api/v1/workouts/week` | Gera a semana pelo perfil (objetivo, foco, dias, nível, duração) |
| `GET /api/v1/plans?modality=individual\|personal\|academia` | Preços da página de vendas; **logado vê só a própria modalidade e aluno cadastrado não vê nenhum** |

## Cadastro e login
| Rota | Corpo / regra |
|---|---|
| `POST /api/v1/auth/register` | `modality`, `name`, `email`, `password` (8+), `cpf`, `sex`, `goals`, `bodyFocus`, `daysPerWeek`, `experience`, `durationMin`, `heightCm`, `weightKg`; Academia/Personal CNPJ: `cnpj` + `businessName`; Personal sem CNPJ: `cref` + `crefState` (entra em verificação); Individual com e-book: `ebookPurchased: true` libera teste de 7 dias (um por CPF) |
| `POST /api/v1/auth/login` | `email` + `password` → tokens do Supabase + conta/acesso |
| `POST /api/v1/auth/student-login` | Aluno cadastrado: `cpf` + `accessCode` → token `fm_...` |

CPF único protegido: hash HMAC p/ unicidade, AES-256-GCM p/ recuperação,
só máscara na exibição. Senha fica no Supabase Auth, nunca na tabela.

## Conta e treino (logado)
| Rota | O que faz |
|---|---|
| `GET /api/v1/me` | Conta, modalidade, CREF, objetivos, foco, acesso (teste/assinatura/liberação) |
| `PATCH /api/v1/me/profile` | Dados, objetivos, foco e **só altura/peso**; devolve dicas do norte. Aluno cadastrado não edita (profissional define) |
| `POST /api/v1/me/cref` | Personal por CPF corrige/reenvia CREF para verificação |
| `GET /api/v1/me/week` | Semana pronta + modo de troca (`guided_same_movement` ou `free`) + explicação da quantidade de exercícios |
| `GET /api/v1/me/calendar?year=&month=` | Calendário verde claro/vermelho claro |
| `POST /api/v1/workouts/finish` | `workoutName`, `intensity` obrigatória (6 tipos), `comment` opcional, `setLogs` (carga×reps = peso total); grava sessão e **presença automática** do dia |
| `POST /api/v1/share-cards` | `model`, `layout` 1–5, `position`, `font`, `customText`, `sessionId` opcional |

## Painel Personal/Academia (logado, CREF aprovado se Personal CPF)
| Rota | O que faz |
|---|---|
| `GET /api/v1/panel/students?search=` | Alunos da organização (isolados) |
| `POST /api/v1/panel/students` | Cadastra aluno com perfil total; devolve código de acesso uma vez; respeita limite do plano/teste (10) |
| `GET /api/v1/panel/students/:id` | Ver perfil: informações totais do aluno |
| `PATCH /api/v1/panel/students/:id` | Edita perfil total/objetivos/foco |
| `POST /api/v1/panel/attendance` | Presença manual do profissional (qual treino foi feito) |
| `GET\|POST /api/v1/panel/reports` | Filtros: todos ou `studentId`/`studentName`, `from`/`to` ou `days`, `includeEvolution`; devolve previstos/frequentou/não foi, automática/manual, evolução e CSV |

Perfil total do aluno: nome, sexo, e-mail, telefone/WhatsApp, CPF
mascarado, objetivos/foco, dias/nível/duração, altura/peso, primeira vez
ou já treinava, há quanto tempo, plano mensal/trimestral/anual,
frequência 2x/3x/5x/5x+sábado/5x+sábado+domingo, outra atividade física,
problema em parte do corpo (“se tem conte pra nós onde é”) e objetivo nas
palavras do aluno.

## Área do desenvolvedor (só proprietário)
| Rota | O que faz |
|---|---|
| `GET /api/v1/developer/users?search=&modality=&crefStatus=` | Usuários cadastrados, modalidade, CREF, teste/assinatura/liberação + fila de CREF |
| `POST /api/v1/developer/grants` | `accountId`, `days` 15/30/60, `reason` opcional; estende do fim vigente, sem cobrança |
| `POST /api/v1/developer/grants/:id/revoke` | Revoga liberação (dados preservados) |
| `POST /api/v1/developer/cref/review` | `accountId`, `decision` aprovado/recusado, `checks {nome, numero, situacaoAtiva}`, `note`; aprovado libera painel + teste de 7 dias |

## Webhooks (ligar com gateway/plataforma)
`POST /api/v1/webhooks/*` responde 501 até ligar o provedor escolhido:
validar assinatura, idempotência por event id e só então
ativar/renovar/suspender. Nunca armazenar cartão/CVV.
