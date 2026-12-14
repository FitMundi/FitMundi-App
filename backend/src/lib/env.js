// FitMundi — leitura do .env local (sem dependências).
// O .env fica SÓ na máquina/servidor do proprietário: nunca commitar,
// nunca enviar em chat. Ver .env.example e README.md.
"use strict";
const fs = require("node:fs");
const path = require("node:path");

function parseEnvText(text) {
  const out = {};
  for (const raw of String(text || "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const m = line.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    let value = m[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    out[m[1]] = value;
  }
  return out;
}

// Procura .env na pasta atual, na raiz do pacote e em backend/.
// Variáveis já definidas no ambiente têm prioridade (CI/hospedagem).
function loadEnv({ cwd = process.cwd(), env = process.env } = {}) {
  const candidates = [
    path.join(cwd, ".env"),
    path.join(cwd, "..", ".env"),
    path.join(__dirname, "..", "..", "..", ".env"), // raiz do pacote
    path.join(__dirname, "..", "..", ".env"),       // backend/.env
  ];
  let loadedFrom = null;
  for (const file of candidates) {
    try {
      const parsed = parseEnvText(fs.readFileSync(file, "utf8"));
      for (const [k, v] of Object.entries(parsed))
        if (env[k] === undefined || env[k] === "") env[k] = v;
      loadedFrom = file;
      break;
    } catch { /* tenta o próximo */ }
  }
  return { loadedFrom };
}

module.exports = { parseEnvText, loadEnv };
