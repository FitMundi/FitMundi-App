// Gera as chaves VAPID da notificação no celular (Web Push), LOCALMENTE.
// Uso (na raiz do pacote):  node scripts/gerar-chaves-vapid.js
//   --write            grava as chaves no .env local (se ainda não houver)
//   --subject mailto:seu-email@exemplo.com   contato exigido pelo push
// A chave PRIVADA é segredo: fica só no seu .env e nas variáveis do
// Render. Nunca envie em chat, nunca commite no GitHub. Se trocar as
// chaves depois, os aparelhos inscritos precisam ativar de novo.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { generateVapidKeys } = require(path.join(
  __dirname, "..", "backend", "src", "lib", "notifications"));

const args = process.argv.slice(2);
const write = args.includes("--write");
const subjectIdx = args.indexOf("--subject");
const subject = subjectIdx >= 0 ? String(args[subjectIdx + 1] || "") : "";
if (subject && !/^(mailto:[^@\s]+@[^@\s]+|https:\/\/\S+)$/.test(subject)) {
  console.error("Assunto inválido. Use: --subject mailto:seu-email@exemplo.com");
  process.exit(1);
}

const keys = generateVapidKeys();
const lines = [
  `VAPID_PUBLIC_KEY=${keys.publicKey}`,
  `VAPID_PRIVATE_KEY=${keys.privateKey}`,
  `VAPID_SUBJECT=${subject || "mailto:TROQUE-PELO-SEU-EMAIL"}`,
];

if (write) {
  const envPath = path.join(__dirname, "..", ".env");
  if (!fs.existsSync(envPath)) {
    console.error("Não achei o .env na raiz do pacote. Crie o .env primeiro " +
      "(copie do .env.example) ou rode sem --write e cole as linhas abaixo.");
    process.exit(1);
  }
  let text = fs.readFileSync(envPath, "utf8");
  if (/^VAPID_PRIVATE_KEY=\S+/m.test(text)) {
    console.error("Já existem chaves VAPID no .env — não vou trocar, para " +
      "não invalidar os aparelhos inscritos. Se precisar trocar mesmo, " +
      "apague as linhas VAPID_* do .env e rode de novo.");
    process.exit(1);
  }
  for (const line of lines) {
    const name = line.split("=")[0];
    const re = new RegExp(`^${name}=.*$`, "m");
    text = re.test(text) ? text.replace(re, line)
      : `${text.replace(/\n?$/, "\n")}${line}\n`;
  }
  fs.writeFileSync(envPath, text);
  console.log("Chaves VAPID gravadas no .env local (sem mostrar os valores).");
  if (!subject)
    console.log("Falta trocar VAPID_SUBJECT no .env pelo seu e-mail " +
      "(formato mailto:seu-email@exemplo.com).");
  console.log("Agora copie os MESMOS três valores do .env para o Render " +
    "(Environment Variables) e faça o deploy. Não envie os valores em chat.");
} else {
  console.log("Cole estas 3 linhas no seu .env local E nas variáveis do Render");
  console.log("(os mesmos valores nos dois lugares; a privada é segredo):\n");
  console.log(lines.join("\n"));
  if (!subject)
    console.log("\nTroque TROQUE-PELO-SEU-EMAIL pelo seu e-mail de contato.");
  console.log("\nDica: node scripts/gerar-chaves-vapid.js --write " +
    "--subject mailto:seu-email@exemplo.com  grava direto no .env local.");
}
