# Supabase — banco de dados do FitMundi (decisão do proprietário)

**Decisão registrada em 2026-12-11:** o banco de dados do FitMundi é
**PostgreSQL hospedado no Supabase**, com o **plano Pro como referência de
produção**. Do Supabase serão usados: banco PostgreSQL, autenticação
(Auth), armazenamento de arquivos/fotos/vídeos (Storage), backups e
**regras de segurança por linha (RLS)** para isolamento entre organizações.
Preços, regras de negócio e identidade visual não mudam com esta decisão.

## Como tudo se vincula

```text
App do aluno ───────┐
Painel Personal/Acad.┤
Site usefitmundi ────┤   (chave publicável + login do usuário; RLS vale)
                     ▼
              Backend/API FitMundi ── chave secreta (só servidor) ──┐
                     ▲                                              ▼
Plataforma de venda ─┤ webhook assinado              Supabase (conta do dono)
  (e-book/bumps)     │                                 ├─ Auth (login/senha)
Gateway de pagamento ┘ webhook assinado                ├─ PostgreSQL + RLS
                                                       └─ Storage (buckets)
```

- **App, painel e site** usam a chave publicável (anon) e o login do
  Supabase Auth. Mesmo com essa chave exposta no cliente, o RLS só entrega
  as linhas do próprio usuário/organização.
- **Backend/API** é a autoridade das regras sensíveis (CPF único, teste de
  7 dias, preços por modalidade, assinatura, liberação do desenvolvedor):
  valida o token do Auth, confere modalidade/organização **no banco** e só
  então usa a chave secreta (service role), que ignora o RLS. Essa chave
  nunca vai para app, site, painel, logs ou repositório.
- **Plataforma de venda** (e-book/order bumps) avisa o backend por webhook
  assinado; o backend registra o evento (idempotência) e libera o teste de
  7 dias vinculado ao CPF comprador. A plataforma nunca acessa o banco.
- **Gateway de pagamento** idem: webhook assinado → backend ativa/renova/
  suspende a assinatura no PostgreSQL. Cartão/CVV nunca são armazenados.
- **Vídeos e fotos** ficam nos buckets privados do Storage; o backend gera
  URL assinada de curta duração depois de conferir acesso ativo.

## Criar o projeto (conta do proprietário)

1. O **proprietário** cria a conta/organização no Supabase em seu nome
   (não na conta do desenvolvedor), ativa **MFA** e guarda a senha e os
   códigos de recuperação em cofre próprio.
2. Assinar o **plano Pro** como referência de produção (confirmar preço e
   limites vigentes na contratação) e configurar alertas de uso/gastos.
3. Criar o projeto de produção (ex.: `fitmundi-prod`) na região mais perto
   dos usuários — para o Brasil, **São Paulo (`sa-east-1`)**, se disponível
   na conta. A região não muda depois sem migrar o projeto.
4. Gerar uma senha forte do banco e guardá-la no cofre do proprietário;
   ela entra só em `SUPABASE_DB_PASSWORD`/CI, nunca no código.
5. Convidar o desenvolvedor com o menor papel necessário; remover o acesso
   ao fim do contrato. O dono mantém o papel de proprietário da organização.
6. Ambientes separados: projeto de **homologação** (pode ser menor) e o de
   produção. Nunca testar migração direto em produção; desenvolvimento
   local usa a Supabase CLI (`supabase start`).

## Variáveis de ambiente (sem segredos reais neste pacote)

Modelo completo em `.env.example`; leitura/validação em
`backend/src/config/supabase.js`. Resumo:

| Variável | Onde fica | Para quê |
|---|---|---|
| `SUPABASE_URL` | cliente + backend | endereço do projeto |
| `SUPABASE_PUBLISHABLE_KEY` (anon) | cliente + backend | acesso com RLS |
| `SUPABASE_SECRET_KEY` (service role) | **só backend/CI** | ignora RLS |
| `SUPABASE_PROJECT_REF` | backend/CI | vincular a CLI ao projeto |
| `SUPABASE_DB_PASSWORD` | **só cofre/CI** | migrações |
| `DATABASE_URL` | **só backend** | pooler modo transação (runtime) |
| `DIRECT_URL` | **só CI/migração** | conexão direta ou pooler sessão |

Os nomes das chaves podem aparecer como publicável/secreta ou anon/service
role conforme a geração do projeto — conferir no painel e usar um padrão só.
Copiar as strings de conexão do botão **Connect** do painel; não montar URL
de banco na mão nem reutilizar a senha em outro serviço.

## Autenticação (Supabase Auth)

- Login por e-mail/senha com **confirmação de e-mail** ligada; recuperação
  de senha e troca de e-mail com confirmação. Em produção, ligar SMTP
  próprio (provedor de e-mail do proprietário, com SPF/DKIM/DMARC no
  domínio) — o envio embutido é limitado e não serve p/ lançamento.
- Cadastrar no painel as URLs reais: site/painel em `usefitmundi.com.br` e
  o deep link do aplicativo. Remover URLs de localhost em produção.
- Cada login do Auth (`auth.users.id`) vincula em `accounts.auth_user_id`.
  O cadastro público **nunca** define modalidade, organização nem
  `is_platform_owner`: quem cria essas linhas é o backend, validando CPF/
  CNPJ e a pergunta Personal × Academia.
- O modo desenvolvedor é só do proprietário: `is_platform_owner` é marcado
  manualmente pelo dono (painel/SQL) na própria conta; liberações de
  15/30/60 dias ficam em `developer_access_grants`, escritas só pelo backend.

### Esqueci minha senha / trocar senha (configuração no painel)

O backend já chama o Supabase Auth (`POST /auth/v1/recover`,
`PUT /auth/v1/user`); falta só esta configuração **uma vez** no projeto
do proprietário — sem ela o link do e-mail não volta para o site:

1. **Authentication → URL Configuration**
   - Site URL: `https://usefitmundi.com.br`
   - Redirect URLs (allowlist), adicionar exatamente:
     `https://usefitmundi.com.br/?auth=recovery`
     (e, se quiser, `https://usefitmundi.com.br/**`). Em homologação,
     adicionar também a URL de teste. Remover `localhost` em produção.
   - É para essa URL que o backend manda o link
     (`PASSWORD_RESET_REDIRECT_URL` no `.env` do backend/Render; padrão
     já é essa). O Supabase volta com
     `#access_token=...&type=recovery` no hash; a tela de redefinição lê
     o token e chama `POST /api/v1/auth/reset-password`.
2. **Authentication → Email Templates → Reset Password**
   - Assunto sugerido: `FitMundi — redefina sua senha`
   - Corpo sugerido (manter `{{ .ConfirmationURL }}`, é o link seguro):

     ```html
     <h2>Redefinir sua senha do FitMundi</h2>
     <p>Recebemos um pedido para trocar a senha da sua conta.</p>
     <p><a href="{{ .ConfirmationURL }}">Clique aqui para criar uma nova senha</a></p>
     <p>O link vale por tempo limitado e só pode ser usado uma vez.
     Se você não pediu, ignore este e-mail: sua senha continua a mesma.</p>
     ```

3. **Authentication → Providers → Email**: deixar **Secure password
   change** ligado (trocar senha logado exige senha atual ou código por
   e-mail) e confirmação de e-mail conforme o lançamento.
4. **SMTP próprio em produção** (Authentication → SMTP Settings):
   provedor do proprietário com SPF/DKIM/DMARC no domínio — o envio
   embutido do Supabase é limitado (poucos e-mails/hora) e o link pode
   cair em spam/atrasar. Testar com um e-mail real depois de configurar.

Comportamento: pedir recuperação responde sempre igual, exista ou não
a conta (não revela e-mail cadastrado); link expirado pede um novo;
trocar no perfil exige a senha atual e encerra as outras sessões.
Aluno cadastrado (CPF + código de acesso) não tem senha de e-mail:
o personal/academia gera um código novo para ele.

## Migrações do schema

Fonte de verdade: `supabase/migrations/` (espelho legível em
`banco-de-dados/schema.sql`). Nunca editar o banco de produção na mão nem
alterar migração já aplicada — mudança nova = migração nova.

```bash
supabase login
supabase link --project-ref <SUPABASE_PROJECT_REF>   # homologação primeiro
supabase db push --dry-run                           # revisar o que entra
supabase db push                                     # aplicar migrações
# Seed de planos/objetivos (idempotente), uma vez por ambiente:
psql "$DIRECT_URL" -f supabase/seed.sql
```

Local: `supabase start` e `supabase db reset` reaplicam migrações + seed do
zero. Ordem atual: `20261211000100_schema_inicial.sql` (tabelas/regras) e
`20261211000200_auth_rls_storage.sql` (FK p/ Auth, RLS e buckets). Conferir
a sintaxe/flags da CLI instalada antes de rodar contra produção.

## Segurança por linha (RLS) e isolamento

A migração 2 liga RLS em **todas** as tabelas públicas e revoga o acesso
anônimo. Regras principais:

- Usuário só lê/edita as próprias linhas; equipe (dono/profissional) só as
  da **sua** organização. Academia A nunca vê aluno, treino, presença ou
  avaliação da Academia B — nem chamando a Data API direto.
- Aluno cadastrado lê o próprio treino, mas **não edita** (escrita de
  treino é do individual dono ou da equipe) e **não lê preços**: a tabela
  `plans` não tem política p/ cliente; preço sai filtrado pela API conforme
  a modalidade.
- Sem política p/ cliente (só backend): `cpf_registry`, `payments`,
  `webhook_events`, `developer_access_grants`, `audit_logs`. CPF continua
  hash + criptografado e exibido só mascarado.
- Assinatura/teste: cliente só lê o próprio; escrita é do backend após
  webhook validado. Nenhuma tabela de dados do usuário tem `DELETE` p/
  cliente — não renovar suspende o acesso, **não apaga nada**.

Testar acesso cruzado entre duas organizações de homologação (leitura e
escrita, via API e via Data API com chave publicável) antes de lançar.

## Storage: buckets de fotos e vídeos

Buckets **privados** criados pela migração 2:

| Bucket | Conteúdo | Acesso |
|---|---|---|
| `exercise-videos` | vídeos dos exercícios | URL assinada via backend |
| `exercise-posters` | capas dos vídeos | URL assinada via backend |
| `user-photos` | fotos do usuário/compartilhamento | dono, pasta `auth.uid()` |

- `exercises.video_path`/`poster_path` guardam o caminho no bucket, não URL
  pública. Upload de vídeo é operação do proprietário/backend (chave
  secreta); o app só recebe URL assinada curta após conferir acesso ativo
  (assinatura, teste ou liberação do desenvolvedor).
- Foto do usuário vai p/ `user-photos/<auth_uid>/...`; as políticas do
  Storage só deixam o dono mexer na própria pasta. Profissional que precise
  ver foto de aluno recebe URL assinada gerada pelo backend, com registro
  em auditoria.
- Validar tipo/tamanho no upload (MIME já restringido nos buckets) e
  comprimir vídeo p/ celular antes de subir.

## Backups e restauração

- No plano Pro, o Supabase faz **backup diário do banco com retenção de 7
  dias** (confirmar condições vigentes). Avaliar o complemento de
  recuperação ponto-a-ponto (PITR) quando a base de assinantes justificar.
- Backup do banco **não inclui os arquivos do Storage**: manter cópia
  periódica dos buckets (principalmente `user-photos`) fora do Supabase.
- Antes de migração arriscada, exportar cópia lógica (CLI/`pg_dump` via
  `DIRECT_URL`) e guardar fora do projeto, com acesso restrito — contém
  dados pessoais (LGPD).
- **Testar a restauração** em homologação ao menos uma vez antes do
  lançamento e depois periodicamente: restaurar, subir a API apontando p/ o
  projeto restaurado e conferir login, treinos, assinatura e fotos.
- Restauração em produção é decisão do proprietário, com janela de
  indisponibilidade avisada; registrar o ocorrido em auditoria.

## Acesso, retenção e ordem de conferência

Acesso ativo = assinatura vigente **ou** teste de 7 dias **ou** liberação
do desenvolvedor (15/30/60 dias) ainda válida. Fora disso o acesso fica
suspenso/limitado (entrar p/ renovar e ver termos), mas **todos os dados de
todos os tipos — aluno, academia, personal e individual — permanecem
salvos** e voltam intactos ao renovar ou receber nova liberação.

## Checklist do desenvolvedor (Supabase)

- [ ] Projeto criado na conta do proprietário, MFA ligado, Pro ativo
- [ ] Região definida (São Paulo/`sa-east-1` se disponível) e homologação criada
- [ ] Variáveis configuradas por ambiente; chave secreta só no backend/CI
- [ ] Auth: confirmação de e-mail, SMTP próprio, URLs reais cadastradas
- [ ] Auth: redirect `https://usefitmundi.com.br/?auth=recovery` na allowlist + template Reset Password (seção acima) e teste real do link
- [ ] Migrações aplicadas em homologação, seed rodado, depois produção
- [ ] RLS testado: acesso cruzado entre organizações bloqueado
- [ ] Buckets privados conferidos; vídeo só por URL assinada
- [ ] Backup diário visível no painel; restauração testada em homologação
- [ ] Cópia externa dos buckets e exportação pré-migração combinadas
- [ ] Alertas de uso/gastos e revisão de acessos da equipe no painel

## Atualização 2026-12-14 — backend via REST e permissões

O backend deste pacote já fala com o Supabase via REST usando
`SUPABASE_URL` + `SUPABASE_SECRET_KEY` do `.env` (sem dependências):
cadastro/login pelo Auth, tabelas pelo PostgREST, health check em
`GET /health/database` e `node scripts/testar-supabase.js`.

Aprendizados da vinculação real (registrados para não repetir):
1. `SUPABASE_URL` termina em **`.supabase.co`** — com `.com` a ligação
   falha (`fetch failed`).
2. A tabela `plans` usa `code` como chave (não existe `plans.id`).
3. Com a exposição automática de tabelas desligada, a chave secreta
   recebe `403 permission denied for table plans` até rodar os GRANTs de
   `supabase/permissoes-service-role.sql` (a migração
   `20261214000100_estado_atual_e_permissoes.sql` já inclui esses GRANTs
   e as colunas do estado atual: CREF, foco do corpo, perfil total do
   aluno, presença automática, compartilhamento completo, sessões do
   aluno cadastrado e planos atuais).
4. `DATABASE_URL`/`DIRECT_URL` são só para migrações/CLI; o backend via
   REST não precisa delas. `CPF_ENCRYPTION_KEY` e `CPF_HASH_PEPPER` são
   obrigatórias para cadastro e devem ser geradas uma única vez.
