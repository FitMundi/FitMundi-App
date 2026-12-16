# FitMundi — pacote de código atualizado (2026-12-15)

Código do **FitMundi** (sem hífen) no estado atual do MVP, com o backend
pronto para vincular ao **banco de dados Supabase** do proprietário:
cadastro/login com **aprovação do desenvolvedor** (conta nova nasce
pendente e só usa após aprovação), **tudo ligado ao banco**: montagem/
atribuição de treino do painel, semana do aplicativo vinda do banco,
foto do cartão no Storage, histórico detalhado, preferência de
equipamento, renovação de sessão e **treino em andamento salvo** (não
se perde ao bloquear/recarregar). CPF único protegido, modalidades
Individual/Personal/Academia, Personal por CPF com CREF em verificação,
objetivos e foco do
corpo, biblioteca com opções guiadas, calendário, relatórios, presença
automática, compartilhamento e área do desenvolvedor.

> **Sem segredos reais neste pacote.** Chaves ficam só no `.env` local do
> proprietário. Nunca envie senha, chave ou o `.env` em chat, e nunca
> commite o `.env` no GitHub (o `.gitignore` já bloqueia).

## O que tem dentro

```text
fitmundi/
├── README.md                    ← este arquivo (passo a passo)
├── .env.example                 variáveis SEM valores reais
├── backend/                     API Node pura (sem dependências)
│   └── src/
│       ├── server.js            rotas HTTP (docs/api.md)
│       ├── lib/                 .env, cliente Supabase REST, CPF/CNPJ
│       ├── config/              planos/preços, objetivos, catálogo atual
│       │                        (157 exercícios, 150 frases, filtros)
│       ├── domain/              regras, treino guiado/semana, relatórios
│       └── services/            cadastro/login, painel, desenvolvedor
├── supabase/
│   ├── migrations/              schema + Auth/RLS/Storage + estado atual
│   ├── permissoes-service-role.sql  corrige 403 permission denied
│   ├── desenvolvedor-proprietario.sql  marca SEU login como desenvolvedor
│   └── seed.sql                 planos/objetivos atuais
├── banco-de-dados/              espelho legível do schema/seed
├── painel-web/                  casca visual de referência do painel
├── app-aluno/                   especificação atual das telas do aluno
├── docs/                        API, regras, Supabase, publicação, testes
├── scripts/
│   ├── testar-supabase.js       testa a ligação sem mostrar chaves
│   ├── gerar-chaves-vapid.js    chaves da notificação no celular (local)
│   └── vincular-desenvolvedor-cpf.js  desenvolvedor pelo seu CPF (local)
├── site-exemplo/                botão + service worker das notificações
└── testes/                      testes automatizados (node --test)
```

O MVP aprovado continua sendo a referência visual e de fluxo das telas.
Este pacote entrega o backend + banco + regras no estado atual; ligar as
telas de produção (app nas lojas/painel publicado) usa as rotas de
`docs/api.md`. Pagamento real, lojas, hospedagem e e-mail dependem das
contas do proprietário (`docs/pendencias-proprietario.md`).

## Passo a passo para atualizar a pasta que você já tem

Você já tem a pasta `fitmundi` no computador, com o `.env` preenchido.
**Não apague o `.env`.** Faça assim, um passo de cada vez:

### 1. Guarde o seu `.env`
Na pasta atual `fitmundi`, copie o arquivo `.env` para a Área de Trabalho
(ou renomeie para `.env.bak` fora da pasta). Ele tem as suas chaves do
Supabase e **não** vem neste pacote.

### 2. Substitua o código
Extraia o zip novo. Copie **todo o conteúdo** da pasta `fitmundi` nova
para dentro da sua pasta `fitmundi` atual, substituindo os arquivos.
Se aparecer um arquivo solto de teste antigo (ex.: `testar-supabase.js`
na raiz), pode apagar: o novo fica em `scripts/testar-supabase.js`.

### 3. Devolva o seu `.env`
Cole o `.env` guardado de volta na raiz da pasta `fitmundi`.
Confira no `.env` (sem mostrar para ninguém):
- `SUPABASE_URL` termina em **`.supabase.co`** (não `.com`);
- `SUPABASE_PUBLISHABLE_KEY` e `SUPABASE_SECRET_KEY` preenchidas;
- `CPF_ENCRYPTION_KEY` e `CPF_HASH_PEPPER` preenchidas com segredos fortes
  (obrigatórias para cadastro; gere uma vez e guarde cópia no seu cofre —
  se trocar depois, CPFs já cadastrados não serão encontrados).

### 4. Rode os testes
No VS Code, terminal dentro da pasta `fitmundi`:

```powershell
cd backend
npm test
```

Tem que aparecer tudo verde (`pass 57`, `fail 0`).

### 5. Aplique as migrações novas no Supabase (na ordem, uma de cada vez)
No navegador: Supabase → seu projeto → **SQL Editor** → **New query**.
Para cada arquivo abaixo: abra, copie tudo, cole, clique em **Run** e
espere o sucesso antes do próximo (se já rodou algum, pode rodar de novo
sem problema):

1. `supabase/migrations/20261214000100_estado_atual_e_permissoes.sql` —
   colunas novas (CREF, foco do corpo, perfil total do aluno, presença
   automática, compartilhamento), planos/objetivos e permissões.
2. `supabase/migrations/20261214000200_aprovacao_cadastro.sql` —
   **aprovação de cadastro**: conta nova de qualquer modalidade nasce
   pendente e só utiliza o aplicativo depois que você aprovar. Contas
   que já existiam ficam aprovadas (ninguém é trancado).
3. `supabase/migrations/20261214000300_ligacao_completa_banco.sql` —
   **ligação completa**: treino montado/atribuído do painel, semana do
   aplicativo vinda do banco, foto do cartão no Storage privado,
   histórico detalhado, preferência de equipamento, refresh do aluno e
   **treino em andamento salvo** (exercício atual, séries/cargas/reps,
   observações, início, pausas, descanso e status). Nada é apagado:
   treino substituído é arquivado e atribuição antiga desativada.
4. `supabase/migrations/20261214000400_trials_created_at.sql` —
   **correção do erro `column trials.created_at does not exist`** ao
   criar conta: adiciona `created_at`/`updated_at` à tabela `trials`
   (que nasceu sem essas colunas). Pode rodar de novo sem problema.
5. `supabase/migrations/20261215000100_notificacoes_desenvolvedor.sql` —
   **aviso de cadastro novo**: tabela das inscrições de notificação
   (Web Push) dos aparelhos do desenvolvedor. Só o backend acessa.
6. `supabase/migrations/20261215000200_finalizacao_idempotente.sql` —
   **finalizar treino sem duplicar**: a sessão finalizada guarda o
   treino em andamento de origem e a chave da finalização, com índices
   únicos. Se a sessão expirar ao finalizar, o site renova pelo refresh
   e repete sem duplicar histórico/presença. Rode **antes** do
   `git push` (passo 8).

### 5b. Vincule o desenvolvedor ao seu CPF (no seu computador)
O desenvolvedor tem login e senha próprios, como um cadastro normal, e
o vínculo é pelo **seu CPF** — sem você precisar mandar o CPF para
ninguém. Primeiro **cadastre-se no aplicativo** com o seu CPF, seu
e-mail e uma senha criada por você (a senha nunca vai no código nem em
chat); seu cadastro nasce pendente, igual ao de todo mundo. Depois, no
terminal do VS Code, na raiz da pasta `fitmundi` (onde fica o `.env`):

```powershell
node scripts/vincular-desenvolvedor-cpf.js
```

1. O script pede o seu CPF **sem mostrar os números na tela**. Digite só
   os números e aperte Enter. O CPF não é salvo, não vai para log nem
   para o histórico do terminal — **nunca** passe o CPF depois do
   comando (ex.: nada de `node scripts/... 123...`).
2. Ele usa o `CPF_HASH_PEPPER` e a chave secreta do seu `.env` local
   para localizar a conta desse CPF no Supabase e mostra só o seu nome,
   o CPF mascarado (`***.***.***-00`) e o status. Confira se é você.
3. Digite `SIM` e aperte Enter. Pronto: sua conta vira desenvolvedor
   (`is_platform_owner = true`) e aprovada
   (`registration_status = aprovado`). Pode rodar de novo sem problema.
4. Entre no aplicativo com o seu e-mail e a sua senha: a área do
   desenvolvedor (aprovar/negar cadastros, usuários, liberar dias, fila
   de CREF) é sua, sem nunca ficar pendente.

Se aparecer “nenhuma conta encontrada para esse CPF”: ou você ainda não
se cadastrou no aplicativo com esse CPF (cadastre-se primeiro e rode de
novo), ou o `CPF_HASH_PEPPER` do `.env` local está diferente do que está
no backend (Render) — tem que ser o mesmo valor nos dois lugares.
Alternativa sem script: `supabase/desenvolvedor-proprietario.sql` no SQL
Editor marca a conta pelo e-mail do cadastro (confira o e-mail antes).

> Se um dia o teste responder `403 permission denied for table plans`,
> rode só o arquivo `supabase/permissoes-service-role.sql` no SQL Editor.

### 6. Teste a ligação com o banco
Volte ao terminal, na raiz da pasta `fitmundi`:

```powershell
cd ..
node scripts/testar-supabase.js
```

O certo é aparecer: **“Banco vinculado: leitura da tabela plans OK”**.

### 7. Suba o backend local
```powershell
cd backend
npm start
```
Abra no navegador: `http://localhost:3000/health/database`
Tem que responder `"ok": true` e `"database": "connected"`.
Para parar: `Ctrl+C`.

### 8. Suba o código novo no GitHub
Na raiz da pasta `fitmundi`:

```powershell
git status
git add .
git commit -m "Ligacao completa com o banco: treinos, foto, historico, refresh e treino em andamento"
git push
```

Antes do `git add .`, confira no `git status` que o `.env` **não**
aparece na lista. Se aparecer, pare e não suba: o `.gitignore` deste
pacote bloqueia `.env` e `.env.*`, então ele não deve aparecer.
O Render está ligado ao GitHub (Auto-Deploy On Commit): depois do
`git push`, o backend novo sobe sozinho em fitmundi-app.onrender.com.
Confira em Render → Deploys até aparecer **Live**; depois abra
`https://fitmundi-app.onrender.com/health/database` e veja `"ok": true`.
Ordem segura: primeiro as migrações no Supabase e o vínculo do
desenvolvedor pelo CPF (passo 5b),
depois o `git push` (o backend novo espera as colunas novas no banco).

## Aviso de cadastro novo no seu celular + e-mail (passo a passo)

Quando alguém se cadastrar, você recebe **notificação no celular** e
**e-mail de reserva** com nome e modalidade, para aprovar na hora.
Configure uma vez, nesta ordem (detalhes em `docs/notificacoes.md`):

1. **Migração:** rode a `20261215000100_notificacoes_desenvolvedor.sql`
   no SQL Editor do Supabase (passo 5 acima).
2. **Chaves da notificação:** no terminal, na raiz da pasta `fitmundi`:
   `node scripts/gerar-chaves-vapid.js --write --subject mailto:seu-email`
   (troque pelo seu e-mail). Grava no seu `.env` local sem mostrar os
   valores. Depois copie os **mesmos** `VAPID_PUBLIC_KEY`,
   `VAPID_PRIVATE_KEY` e `VAPID_SUBJECT` do `.env` para o Render
   (Environment Variables) — a chave privada é segredo, nunca em chat
   nem no GitHub.
3. **E-mail de reserva (SMTP):** pegue host/porta/usuário/senha no seu
   provedor de e-mail e preencha `SMTP_HOST`, `SMTP_PORT` (465 ou 587),
   `SMTP_SECURE` (`true` p/ 465, `false` p/ 587), `SMTP_USER`,
   `SMTP_PASS`, `SMTP_FROM` e `NOTIFY_EMAIL_TO` (e-mail que recebe o
   aviso) no `.env` local **e** no Render. Sem isso, só o e-mail é
   pulado (fica registrado em log) — o cadastro nunca quebra.
4. **Suba o código** (`git push`, passo 8) e confira o Render Live.
5. **Ative no iPhone:** adicione o FitMundi à tela de início, abra
   pelo ícone, entre como desenvolvedor e toque em "Receber avisos de
   cadastro", aceitando a permissão. Depois toque em "Testar aviso".
   (O botão/service worker do site ficam em `site-exemplo/`.)

## Regras atuais resumidas

- **Modalidades:** Individual (CPF) vê só preços Individual; Personal só
  Personal; Academia só Academia; aluno cadastrado por Personal/Academia
  não vê preço nenhum, não edita o treino e entra com CPF + código.
  Cadastro CNPJ pergunta Personal ou Academia. Aluno de academia/personal
  não paga plano individual: a assinatura da organização cobre.
- **Personal por CPF:** informa CREF + estado, entra em verificação e só
  libera alunos/planos depois que o proprietário confere nome, número e
  situação ativa na consulta oficial CONFEF/CREF e aprova na área do
  desenvolvedor. Recusado continua usuário comum, sem apagar dados.
- **Objetivos:** 1 principal (define o método) + 1 secundário opcional +
  1 ênfase de fortalecimento opcional **dentro** do treino (ombro, joelho,
  costas, quadril, tornozelo, core/lombar, punho/cotovelo), com explicação
  ao selecionar. Incompatíveis mostram “não podem ser juntos, tem que ser
  um de cada vez”.
- **Foco do corpo:** mesmas opções para masculino e feminino (pernas,
  glúteos, peito, costas, ombros, braços, core, panturrilha ou corpo
  inteiro equilibrado; até 2 regiões). O sexo só sugere o foco inicial
  editável. Volume extra identificado na região escolhida.
- **Treino pronto:** Individual/aluno não troca para qualquer exercício.
  Embaixo de cada exercício só aparecem opções do **mesmo movimento** em
  outro equipamento (supino reto na barra → fazer com halteres, na polia,
  na máquina), mantendo séries/repetições/descanso. Personal/Academia têm
  biblioteca completa (157 exercícios) e troca livre no montador.
  Quantidade de exercícios muda por objetivo, nível, dias/semana (2x–6x) e
  duração (1h, 1h30, 2h), com explicação na tela do treino.
- **Tela do treino:** sem seletor Individual/Personal/Academia, sem
  “Olá, nome”, exercícios em tela praticamente cheia e barra de tempo/
  exercício atual compacta e fixa embaixo, acima das abas, sempre visível
  ao rolar sem cobrir séries nem botões.
- **Perfil:** só **altura e peso** (opcionais). Medidas antigas ficam
  preservadas no histórico, sem exibição/edição no perfil. Dicas “Seu
  norte FitMundi” usam altura/peso/IMC, objetivo e evolução.
- **Home/relatórios:** calendário (verde claro feito, vermelho claro
  previsto e não feito), 150 frases motivacionais alternando, aba
  Relatórios separada e aba “Assinatura”.
- **Painel:** “Gerar relatórios” com filtro todos os alunos ou um aluno
  pelo nome, período, dias frequentou/não foi, evolução e CSV; presença
  automática ao iniciar e finalizar o treino no app; Alunos → Ver perfil
  com informações totais (WhatsApp, primeira vez ou já treinava, há quanto
  tempo, plano mensal/trimestral/anual, frequência 2x/3x/5x/5x+sábado/
  5x+sábado+domingo, outra atividade, problema em parte do corpo com
  “se tem conte pra nós onde é”, objetivo nas palavras do aluno).
- **Compartilhamento:** 9 filtros (incl. “Escrever na imagem” com texto
  livre), 6 fontes, 6 posições das informações e 5 layouts por filtro;
  cartão mostra só treino, duração, peso total quando há cargas, data e
  marca — sem exercícios, intensidade, objetivo ou método.
- **Aprovação de cadastro:** toda conta nova (Individual, Personal ou
  Academia) nasce **pendente**: o login reconhece a pessoa e mostra que
  está em análise, mas não libera uso nem começa o teste. O
  desenvolvedor aprova ou nega na fila (`GET /api/v1/developer/registrations`,
  `POST /api/v1/developer/registrations/review`). Aprovado usa
  normalmente e o teste grátis da modalidade começa na aprovação
  (Personal por CPF ainda precisa do CREF aprovado p/ o painel).
  Negado fica sem uso, dados preservados, e pode ser reaprovado depois.
- **Desenvolvedor:** proprietário vê usuários cadastrados (modalidade,
  status do cadastro, CREF, teste/assinatura), aprova/nega cadastros,
  adiciona 15/30/60 dias de teste sem cobrança, revoga e confere a fila
  de CREF. **Dados nunca são apagados** por cadastro negado, falta de
  renovação ou fim de teste/liberação: acesso suspende e volta intacto.
- **Tudo no banco:** painel monta/edita/arquiva e atribui treino
  (montado, padrão pré-montado ou gerado pelo perfil), salvo em
  `workouts`/`workout_exercises`/`workout_assignments` com isolamento
  por organização; `GET /api/v1/me/week` é a fonte completa do treino
  exibido; foto do cartão sobe p/ o Storage privado `user-photos` e o
  cartão guarda caminho + dados, com URL assinada de 1h; histórico
  detalhado em `GET /api/v1/me/history` (e do aluno no painel);
  `equipmentPreference` salva e devolvida no login/refresh/`/me`;
  sessão renova por `POST /api/v1/auth/refresh` (aluno com rotação).
- **Treino em andamento não se perde:** o aplicativo salva o andamento
  no banco (`POST /api/v1/workouts/progress`) a cada série/pausa/
  descanso; bloquear o celular, recarregar ou trocar de aparelho
  restaura de onde parou (`GET` na mesma rota). Finalizar vira
  histórico + presença automática sem duplicar.
- **Aviso de cadastro novo:** ao registrar, o backend avisa o
  desenvolvedor por Web Push (VAPID; inscrição só da conta
  desenvolvedor, aparelhos em `developer_push_subscriptions`) e por
  e-mail SMTP de reserva, com nome/modalidade/empresa/e-mail da
  pessoa — sem CPF/senha. Sem VAPID/SMTP no `.env`/Render, o canal é
  pulado e registrado em log; falha do aviso nunca quebra o cadastro.
  Configuração passo a passo em `docs/notificacoes.md`.
- **Senha:** esqueci minha senha por e-mail com link seguro do Supabase Auth (`POST /api/v1/auth/forgot-password`, resposta sempre igual sem revelar se o e-mail existe), conclusão pelo link (`POST /api/v1/auth/reset-password`) e Perfil > Trocar senha logado exigindo a senha atual (`POST /api/v1/me/change-password`). Configuração única no painel do Supabase (redirect URL + template): `docs/supabase.md`.
- **Pagamento/Lowify:** fora por dependerem da sua conta/link. O
  webhook está preparado (`/api/v1/webhooks/pagamento|venda|lowify`):
  sem segredo no `.env` responde 501; com segredo, valida assinatura,
  não duplica evento e ativa/renova/suspende. Nenhuma credencial
  inventada e nunca guardar cartão/CVV.
- **Preços:** de/por no padrão 9,99 em `backend/src/config/plans.js`
  (Individual, Personal 10/15/20, Academia 50–1.500 com blocos de 500 e
  10% off, anuais 12x). Teste grátis de 7 dias sem cobrança automática;
  painel limitado a 10 alunos no teste. Suporte WhatsApp (17) 99600-1750,
  fila de espera, mensagens ilimitadas.

Detalhes: `docs/api.md`, `docs/regras-negocio.md`,
`docs/regras-treino-compartilhamento.md`, `docs/supabase.md`,
`docs/testes-e-aceite.md`.
