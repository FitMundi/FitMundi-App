# API FitMundi — rotas atuais

Base local: `http://localhost:3000`. JSON em tudo. Autenticação:
`Authorization: Bearer <token>` (token do Supabase Auth para contas;
token `fm_...` para aluno cadastrado com CPF + código de acesso).
A modalidade e a organização são derivadas **do token/banco**, nunca do
cliente. Erros: `{ "error": "...", "code": "...", "hint": "..." }`.

**Sessão expirada (contrato com o site):** access token vencido/revogado
em qualquer rota logada responde `401` com `code: "session_expired"` e
mensagem amigável — nunca o erro cru do Supabase ("invalid JWT: token is
expired"). Ao receber isso, o site chama `POST /api/v1/auth/refresh` **uma
vez** com o `refreshToken` guardado, guarda os tokens novos e repete a
**mesma** requisição uma vez (mesmo corpo). Se o refresh também responder
`session_expired`, volta p/ o login **sem apagar** treino em andamento nem
dados. Erro de rede/5xx **não** é `session_expired` (não desloga; tentar
depois). Login/código errados respondem `401 invalid_credentials` (não
renovar). Validades: conta = access do Supabase (`expiresIn`/`expiresAt`
na resposta, ~1h) com refresh que **rotaciona a cada uso**; aluno
cadastrado = access `fm_...` de 30 dias + refresh `fmr_...` de 90 dias,
também com rotação. O site deve fazer **um refresh por vez** (fila única)
e sempre guardar o `refreshToken` mais novo: reusar o antigo responde
`session_expired`.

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
| `POST /api/v1/auth/register` | `modality`, `name`, `email`, `password` (8+), `cpf`, `sex`, `goals`, `bodyFocus`, `daysPerWeek`, `experience`, `durationMin`, `heightCm`, `weightKg`; Academia/Personal CNPJ: `cnpj` + `businessName`; Personal sem CNPJ: `cref` + `crefState` (entra em verificação). **Toda modalidade nasce `registrationStatus: pendente`**: sem uso e sem teste até o desenvolvedor aprovar; na aprovação começa o teste da modalidade (Individual com e-book `ebookPurchased: true`: 7 dias, um por CPF; painel: 7 dias até 10 alunos) |
| `POST /api/v1/auth/login` | `email` + `password` → tokens do Supabase + conta/acesso + `registrationStatus`/`usable`/`message`; pendente ou negado entra só para ver o status — rotas de uso (semana, finalizar treino, calendário, compartilhamento, painel, preços) respondem `403 registration_pending`/`registration_denied` |
| `POST /api/v1/auth/student-login` | Aluno cadastrado: `cpf` + `accessCode` → token `fm_...` + `refreshToken` `fmr_...` |
| `POST /api/v1/auth/forgot-password` | **Esqueci minha senha**: `email` → Supabase Auth envia e-mail com link seguro de redefinição p/ `https://usefitmundi.com.br/?auth=recovery` (ou `PASSWORD_RESET_REDIRECT_URL`). Resposta **sempre igual** ("se este e-mail tiver conta…"), exista ou não a conta — não revela e-mail cadastrado. Alias: `/auth/password-reset/request` |
| `POST /api/v1/auth/reset-password` | Conclui pelo link: token de recovery que volta no hash do site (`#access_token=...&type=recovery`) no `Authorization: Bearer` ou `accessToken` + `newPassword` (8+) + `confirmPassword`. Link expirado/usado → `401 password_reset_link_invalid`. Alias: `/auth/password-reset/complete` |
| `POST /api/v1/auth/refresh` | `refreshToken` → novos tokens (`accessToken`, `refreshToken` novo, `expiresIn`, `expiresAt`; aluno também `refreshExpiresAt`) + conta/aluno (com `equipmentPreference`). Conta usa o refresh do Supabase Auth; aluno cadastrado usa o refresh próprio com **rotação condicional** (o antigo deixa de valer e não derruba o novo). Refresh vencido/revogado/já usado → `401 session_expired` |

Senha: fica só no Supabase Auth (hash), nunca na tabela nem em log. Recuperação/troca em `docs/supabase.md` (redirect URL + template).

CPF único protegido: hash HMAC p/ unicidade, AES-256-GCM p/ recuperação,
só máscara na exibição. Senha fica no Supabase Auth, nunca na tabela.

## Conta e treino (logado)
| Rota | O que faz |
|---|---|
| `GET /api/v1/me` | Conta, modalidade, CREF, objetivos, foco, acesso (teste/assinatura/liberação) |
| `PATCH /api/v1/me/profile` | Dados, objetivos, foco e **só altura/peso**; devolve dicas do norte. Aluno cadastrado não edita (profissional define) |
| `POST /api/v1/me/change-password` | **Perfil > Trocar senha** (logado): `currentPassword` (obrigatória, conferida) ou `nonce` do e-mail + `newPassword` (8+, diferente da atual) + `confirmPassword`. Encerra as outras sessões. Aluno cadastrado (CPF + código) não tem senha: pede código novo ao personal/academia |
| `POST /api/v1/me/password/reauthenticate` | Logado: envia código de confirmação (nonce) por e-mail p/ a troca de senha, quando o Supabase exigir reautenticação |
| `POST /api/v1/me/cref` | Personal por CPF corrige/reenvia CREF para verificação |
| `GET /api/v1/me/week` | **Fonte completa do treino exibido, vinda do banco** (`source: banco`, `persisted: true`, cada dia com `workoutId` e exercícios completos: séries/reps/descanso/observação/dica/opções guiadas). Aluno com treino do painel vê exatamente o montado/padrão salvo; Individual gera pelo perfil uma vez, salva e relê do banco (mudou o perfil, salva a nova e arquiva a antiga) + modo de troca + explicação da quantidade |
| `GET /api/v1/me/calendar?year=&month=` | Calendário verde claro/vermelho claro |
| `POST /api/v1/workouts/finish` | `workoutName`, `intensity` obrigatória (6 tipos), `comment` opcional, `setLogs` (carga×reps = peso total), `exercisesSnapshot`, `startedAt`; ou `progressId` p/ finalizar o treino em andamento salvo. Enviar também `idempotencyKey` (UUID gerado uma vez por finalização). Grava sessão no histórico e **presença automática** do dia. **Idempotente:** repetir a mesma finalização (mesmo `progressId`, mesma `idempotencyKey` ou mesmo `startedAt`+nome — ex.: após renovar a sessão) devolve a sessão já gravada com `alreadyFinished: true` e a presença existente, **sem duplicar** histórico, séries nem presença (índices únicos da migração `20261215000200`) |
| `POST\|PUT\|PATCH /api/v1/workouts/progress` | Salva o **treino em andamento no banco**: `workoutId`, exercício atual (índice/nome), `exercisesSnapshot`, `setLogs` (séries/cargas/reps), `observations`, `startedAt`, pausa (`status: pausado`, `pausedAt`, `accumulatedPauseSeconds`) e descanso (`restEndsAt`/`restSecondsRemaining`). Bloquear o celular ou recarregar não perde |
| `GET /api/v1/workouts/progress` | Restaura o treino em andamento da conta (ou `progress: null`) |
| `DELETE /api/v1/workouts/progress` | Descarta o andamento (preservado no banco, histórico intacto) |
| `POST /api/v1/workouts/progress/finish` | Finaliza a partir do andamento salvo (`progressId` + `intensity` + `idempotencyKey`): vira histórico + presença automática, sem duplicar ao repetir |
| `GET /api/v1/me/history?limit=&offset=&from=&to=` | Histórico detalhado individual: sessões com intensidade, comentário, duração, peso total, snapshot e séries |
| `GET /api/v1/me/history/:id` | Uma sessão detalhada (só a própria; isolamento por conta) |
| `POST /api/v1/share-cards/photo` | Foto do cartão p/ o **Storage privado** (`user-photos`): `dataUrl` ou `photoBase64` + `contentType` (JPG/PNG/WebP, máx. 8 MB), `sessionId` opcional → `photoPath` + URL assinada de 1h |
| `POST /api/v1/share-cards` | `model`, `layout` 1–5, `position`, `font`, `customText`, `sessionId`, `photoPath` (só da própria pasta), `photoTransform`; salva cartão + dados do treino e devolve URL assinada da foto |
| `GET /api/v1/share-cards?sessionId=` / `GET /api/v1/share-cards/:id` | Cartões salvos da conta, com URL assinada da foto |

## Painel Personal/Academia (logado, CREF aprovado se Personal CPF)
| Rota | O que faz |
|---|---|
| `GET /api/v1/panel/students?search=` | Alunos da organização (isolados) |
| `POST /api/v1/panel/students` | Cadastra aluno com perfil total; devolve código de acesso uma vez; respeita limite do plano/teste (10) |
| `GET /api/v1/panel/students/:id` | Ver perfil: informações totais do aluno |
| `PATCH /api/v1/panel/students/:id` | Edita perfil total/objetivos/foco |
| `POST /api/v1/panel/attendance` | Presença manual do profissional (qual treino foi feito) |
| `GET /api/v1/panel/templates` | 8 treinos padrão pré-montados com a semana de cada um |
| `GET\|POST /api/v1/panel/workouts` | Lista / **monta e salva** treino do painel (`label`, `focus`, `method`, `dayIndex`, `exercises[]` com observação; `studentId` já atribui). Troca livre na biblioteca completa |
| `GET\|PATCH\|DELETE /api/v1/panel/workouts/:id` | Ver / editar (exercícios inclusive) / **arquivar** (nunca apaga; atribuições desativadas) — só da própria organização |
| `POST /api/v1/panel/workouts/:id/assign` | Atribui a `studentId`/`studentIds` (substitui o mesmo dia, histórico preservado) |
| `GET /api/v1/panel/students/:id/workouts` | Treinos ativos atribuídos ao aluno |
| `POST /api/v1/panel/students/:id/apply-template` | Aplica padrão pré-montado (`templateKey`): salva a semana no banco e atribui |
| `POST /api/v1/panel/students/:id/generate-week` | Gera a semana pelo perfil do aluno (objetivos/foco/equipamento), salva e atribui |
| `GET /api/v1/panel/students/:id/history` | Histórico detalhado do aluno (sessões e séries) |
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
| `GET /api/v1/developer/registrations?status=pendente\|aprovado\|negado\|todos` | Fila de cadastros aguardando decisão (todas as modalidades), com nome, e-mail, modalidade, empresa e CPF mascarado |
| `POST /api/v1/developer/registrations/review` | `accountId`, `decision` aprovado/negado, `note` opcional. Aprovado usa normalmente e o teste da modalidade começa na aprovação; negado fica sem uso, dados preservados, pode reaprovado depois. O cadastro do proprietário não pode ser negado |
| `GET /api/v1/developer/users?search=&modality=&crefStatus=` | Usuários cadastrados, modalidade, status do cadastro, CREF, teste/assinatura/liberação + filas de cadastro e de CREF |
| `POST /api/v1/developer/grants` | `accountId`, `days` 15/30/60, `reason` opcional; estende do fim vigente, sem cobrança |
| `POST /api/v1/developer/grants/:id/revoke` | Revoga liberação (dados preservados) |
| `POST /api/v1/developer/cref/review` | `accountId`, `decision` aprovado/recusado, `checks {nome, numero, situacaoAtiva}`, `note`; aprovado libera painel + teste de 7 dias |
| `GET /api/v1/developer/push/public-key` | Chave pública VAPID p/ inscrever o aparelho do desenvolvedor (sem VAPID no servidor, responde `configured: false`) |
| `POST /api/v1/developer/push/subscriptions` | Inscreve/atualiza aparelho do desenvolvedor (`subscription` do PushManager); outra conta é recusada |
| `DELETE /api/v1/developer/push/subscriptions` | Desativa o aparelho (`endpoint`), marcando revogado sem apagar |
| `GET /api/v1/developer/notifications/status` | Push/e-mail configurados e aparelhos ativos (sem segredos) |
| `POST /api/v1/developer/notifications/test` | Push + e-mail de teste p/ o próprio dono |

**Aviso automático:** `POST /auth/register` dispara, ao criar a conta
pendente, Web Push p/ os aparelhos inscritos do desenvolvedor e
e-mail SMTP de reserva (`NOTIFY_EMAIL_TO`), com nome/modalidade —
sem CPF/senha. Sem `VAPID_*`/`SMTP_*` no `.env`/Render, o canal é
pulado e registrado em log; falha do aviso nunca quebra o cadastro.
Passo a passo em `docs/notificacoes.md`.

## Webhooks (preparado; pagamento/Lowify dependem do proprietário)
`POST /api/v1/webhooks/pagamento` e `POST /api/v1/webhooks/venda`
(ou `/lowify`): **sem segredo no `.env` respondem 501** — nenhuma
credencial inventada. Com `PAYMENT_GATEWAY_WEBHOOK_SECRET` /
`SALES_PLATFORM_WEBHOOK_SECRET` (ou `LOWIFY_WEBHOOK_SECRET`)
configurados pelo proprietário: valida assinatura HMAC-SHA256 do corpo
bruto (`x-signature`), registra em `webhook_events` com idempotência
por id do evento (reenvio não duplica), remove campos de cartão/CVV e
aplica o contrato genérico (assinatura ativada/renovada/cancelada,
compra do e-book ligada ao CPF). Ao fechar conta/link no provedor,
ajustar nomes de evento/campos em `handleWebhook`. Nunca armazenar
cartão/CVV.

Preferência de equipamento: `equipmentPreference` (Barra, Halter,
Polia/cabo, Máquina, Peso corporal, Elástico, Kettlebell) salva no
cadastro/perfil/painel, devolvida em login, refresh e `GET /me`, e usada
na montagem da semana.
