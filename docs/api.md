# API — especificação (FitMundi)

Base: `https://api.usefitmundi.com.br/api/v1` · JSON · HTTPS obrigatório.
Autenticação: **Supabase Auth** (PostgreSQL no Supabase, plano Pro como
referência de produção — `docs/supabase.md`). O cliente envia o token do
Auth; o backend valida a assinatura e busca modalidade/`organization_id`
**no banco** (`accounts.auth_user_id`), nunca do corpo da requisição nem de
claim editável pelo cliente. Acesso direto à Data API do Supabase também é
limitado por RLS, mas CPF/teste/preços/assinatura/liberação do
desenvolvedor só passam por esta API (chave secreta só no servidor).
Erros: `{ "error": "mensagem" }` com 400/401/403/404/409/422.

## Permissões por modalidade

| Recurso | Individual | Personal | Academia/profissional | Aluno cadastrado |
|---|---|---|---|---|
| Ver preços | só Individual | só Personal | só Academia | **nenhum** |
| Editar treino | próprio | dos seus alunos | dos alunos da org. | **não (leitura)** |
| Gerir alunos/presença | — | seus alunos | alunos da org. | — |
| Assinatura | própria | da organização | da organização | — |
| Termos no perfil | sim | sim | sim | sim |

## Rotas

```text
# Login/senha/refresh/recuperação: Supabase Auth (cliente). O cadastro do
# produto passa pelo backend p/ validar CPF/CNPJ e criar conta/organização:
POST   /auth/register            cadastro (CPF único; CNPJ pergunta Personal|Academia)
GET    /me                       perfil (CPF mascarado) + modalidade + acesso
PUT    /me/body                  peso/altura/medidas OPCIONAIS (norte automático)
GET    /me/north                 dicas/norte a partir de dados+objetivo+evolução
GET    /plans                    preços SÓ da modalidade do token ([] p/ aluno)
POST   /trials/start             teste 7 dias (1/CPF individual; painel máx. 10 alunos)
GET    /goals                    objetivos por sexo + fortalecimentos
PUT    /me/goals                 até 3, valida incompatibilidades, reconstrói semana
GET    /me/workout-week          semana gerada (método pelo objetivo principal)
POST   /workout-sessions         iniciar treino
POST   /workout-sessions/:id/sets      registrar série (carga, reps, observação)
POST   /workout-sessions/:id/finish    intensidade obrigatória, comentário opcional
GET    /me/evolution?days=30     evolução só de registros reais
POST   /share-cards              gerar cartão (8 modelos, sem exercícios)
GET    /exercises?search=        biblioteca de exercícios/métodos
# Painel (Personal/Academia, sempre isolado por organização)
GET/POST /panel/students         listar/criar (respeita limite do plano/teste)
PUT      /panel/students/:id     editar perfil conjugado do aluno
POST     /panel/attendance       presença do dia + treino feito
GET/POST /panel/workouts         montar treino / atribuir padrão do sistema
GET/POST /panel/professionals    equipe (papel, especialidade, CREF, permissões)
GET/POST /panel/assessments      avaliações
GET      /panel/reports          relatórios
GET      /subscription           uso x limite, histórico de cobrança
POST     /subscription/upgrade   diferença proporcional (anual)
POST     /subscription/downgrade só na renovação
POST     /webhooks/gateway       webhook do gateway (assinatura + idempotência)
POST     /webhooks/sales-platform compra e-book/bumps → teste 7 dias do CPF
GET      /terms                  termos vigentes p/ aba Perfil
POST     /terms/accept           aceite versionado
# Modo desenvolvedor (só proprietário, is_platform_owner; sem cobrança)
GET      /developer/accounts?search=  buscar pessoa já cadastrada
POST     /developer/grants       liberar acesso por 15, 30 ou 60 dias
POST     /developer/grants/:id/revoke  revogar (dados nunca são apagados)
GET      /developer/grants       histórico de liberações
```

Acesso ativo = assinatura vigente, teste de 7 dias ou liberação do
desenvolvedor válida. Expirado: acesso suspenso/limitado, dados preservados
e restaurados ao renovar. Vídeos/fotos: a API devolve URL assinada curta do
Storage privado (`exercise-videos`, `exercise-posters`, `user-photos`).

## Exemplos

Cadastro com CPF já usado → `409 { "error": "Este CPF já possui uma conta." }`

```http
PUT /api/v1/me/goals
{ "goals": ["emagrecimento", "ganho_de_massa"] }
→ 422 { "error": "Esses objetivos não podem ser juntos, tem que ser um de cada vez" }
```

```http
POST /api/v1/workout-sessions/123/finish
{ "intensity": "forte", "comment": "Treino rendeu bem" }
→ 200 { "durationSeconds": 3720, "totalWeightKg": 8450 }
(sem intensity → 422; comment é opcional)
```

```http
GET /api/v1/plans        (token de aluno cadastrado)
→ 200 { "plans": [] }
```
