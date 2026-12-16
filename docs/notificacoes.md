# Aviso ao desenvolvedor — cadastro novo pendente

Quando uma pessoa se cadastra (Individual, Personal ou Academia), a
conta nasce **pendente** e o backend avisa o desenvolvedor na hora,
por dois canais independentes:

1. **Notificação no celular (Web Push/VAPID)** — chega na tela do
   aparelho onde o desenvolvedor ativou os avisos, mesmo com o
   FitMundi fechado. Tocar na notificação abre o FitMundi.
2. **E-mail de reserva (SMTP)** — mesmo aviso por e-mail, com nome,
   modalidade, empresa (se houver) e e-mail da pessoa. **Sem CPF e
   sem senha.**

Se um canal não estiver configurado, ele é **pulado e registrado em
log** (`[FitMundi aviso] ... não enviado: ...`). Falha de aviso
**nunca quebra o cadastro** da pessoa.

## O que precisa ser configurado (uma vez, pelo proprietário)

### 1. Migração no Supabase
SQL Editor → cole e rode
`supabase/migrations/20261215000100_notificacoes_desenvolvedor.sql`
(tabela `developer_push_subscriptions`, só o backend acessa).

### 2. Chaves VAPID (notificação no celular)
No computador, na raiz da pasta `fitmundi`:

```powershell
node scripts/gerar-chaves-vapid.js --write --subject mailto:seu-email@exemplo.com
```

Isso grava `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` e `VAPID_SUBJECT`
no seu `.env` local. Depois copie **os mesmos três valores** para o
Render (seu serviço → Environment → Add Environment Variable) e
aguarde o deploy. A chave **privada é segredo**: nunca envie em chat,
nunca commite no GitHub. Se um dia trocar as chaves, cada aparelho
precisa ativar as notificações de novo.

### 3. SMTP (e-mail de reserva)
Pegue os dados no seu provedor de e-mail (conta sua; nenhum valor é
inventado aqui) e preencha no `.env` local **e** no Render:

```text
SMTP_HOST=            (ex.: o host que o provedor informar)
SMTP_PORT=465         (465 = TLS direto; 587 = STARTTLS)
SMTP_SECURE=true      (true p/ 465; false p/ 587)
SMTP_USER=            (geralmente o e-mail que envia)
SMTP_PASS=            (senha ou "senha de app" do provedor)
SMTP_FROM=            (e-mail remetente; vazio = usa o SMTP_USER)
NOTIFY_EMAIL_TO=      (e-mail que RECEBE o aviso de cadastro novo)
```

### 4. Ativar no celular (iPhone)
1. Abra `usefitmundi.com.br` no Safari e **adicione à tela de início**
   (Compartilhar → Adicionar à Tela de Início). No iPhone, notificação
   web só funciona com o app instalado assim.
2. Abra pelo ícone, entre com seu **login de desenvolvedor**.
3. Na área do desenvolvedor, toque em **Receber avisos de cadastro**
   e aceite a permissão de notificação.
4. Toque em **Testar aviso** para confirmar que chega.

O botão usa `site-exemplo/ativar-notificacoes.js` e o service worker
`site-exemplo/service-worker-notificacoes.js` (publicado como `/sw.js`
na raiz do site). Só a conta desenvolvedor consegue inscrever
aparelho — o backend recusa qualquer outra conta.

## Rotas (só desenvolvedor)

| Rota | O que faz |
|---|---|
| `GET /api/v1/developer/push/public-key` | Chave pública VAPID p/ o navegador inscrever o aparelho (ou avisa que falta configurar) |
| `POST /api/v1/developer/push/subscriptions` | Inscreve/atualiza o aparelho (`subscription` do PushManager + `userAgent`) |
| `DELETE /api/v1/developer/push/subscriptions` | Desativa o aparelho (`endpoint`); marca revogado, não apaga |
| `GET /api/v1/developer/notifications/status` | Push/e-mail configurados? Quantos aparelhos ativos? (sem mostrar segredo) |
| `POST /api/v1/developer/notifications/test` | Dispara push + e-mail de teste p/ o próprio dono |

Aparelho que expira (resposta 404/410 do serviço de push) é marcado
como revogado automaticamente. Cada aviso fica registrado em
`audit_logs` (`developer_notified_new_registration`) com o resultado
de cada canal, sem dados sensíveis.
