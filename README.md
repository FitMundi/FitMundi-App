# FitMundi — pacote de código atualizado (2026-12-14)

Código do **FitMundi** (sem hífen) no estado atual do MVP, com o backend
pronto para vincular ao **banco de dados Supabase** do proprietário:
cadastro/login, CPF único protegido, modalidades Individual/Personal/
Academia, Personal por CPF com CREF em verificação, objetivos e foco do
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
│   └── seed.sql                 planos/objetivos atuais
├── banco-de-dados/              espelho legível do schema/seed
├── painel-web/                  casca visual de referência do painel
├── app-aluno/                   especificação atual das telas do aluno
├── docs/                        API, regras, Supabase, publicação, testes
├── scripts/testar-supabase.js   testa a ligação sem mostrar chaves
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

Tem que aparecer tudo verde (`pass 19`, `fail 0`).

### 5. Aplique a migração nova no Supabase
No navegador: Supabase → seu projeto → **SQL Editor** → **New query**.
Abra o arquivo `supabase/migrations/20261214000100_estado_atual_e_permissoes.sql`,
copie tudo, cole e clique em **Run**.
Essa migração cria as colunas novas (CREF, foco do corpo, perfil total do
aluno, presença automática, compartilhamento), atualiza planos/objetivos
e já concede as permissões da chave secreta.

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
git commit -m "Atualiza FitMundi: backend Supabase, CREF, treino guiado, relatorios e desenvolvedor"
git push
```

Antes do `git add .`, confira no `git status` que o `.env` **não**
aparece na lista. Se aparecer, pare e não suba: o `.gitignore` deste
pacote bloqueia `.env` e `.env.*`, então ele não deve aparecer.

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
- **Desenvolvedor:** proprietário vê usuários cadastrados (modalidade,
  CREF, teste/assinatura), adiciona 15/30/60 dias de teste sem cobrança,
  revoga e confere a fila de CREF. **Dados nunca são apagados** por falta
  de renovação ou fim de teste/liberação: acesso suspende e volta intacto.
- **Preços:** de/por no padrão 9,99 em `backend/src/config/plans.js`
  (Individual, Personal 10/15/20, Academia 50–1.500 com blocos de 500 e
  10% off, anuais 12x). Teste grátis de 7 dias sem cobrança automática;
  painel limitado a 10 alunos no teste. Suporte WhatsApp (17) 99600-1750,
  fila de espera, mensagens ilimitadas.

Detalhes: `docs/api.md`, `docs/regras-negocio.md`,
`docs/regras-treino-compartilhamento.md`, `docs/supabase.md`,
`docs/testes-e-aceite.md`.
