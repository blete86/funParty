#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const PATTERNS = [
  ['Google AI Studio', /AIza[0-9A-Za-z_-]{35}/],
  ['Groq', /\bgsk_[A-Za-z0-9]{40,}/],
  ['NVIDIA NIM', /\bnvapi-[A-Za-z0-9_-]{32,}/],
  ['Anthropic', /sk-ant-[A-Za-z0-9_-]{20,}/],
  ['OpenAI', /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{32,}/],
];
const SKIP = new Set(['node_modules', '.git']);

function* files(p) {
  const st = fs.statSync(p);
  if (st.isFile()) return yield p;
  for (const e of fs.readdirSync(p)) if (!SKIP.has(e)) yield* files(path.join(p, e));
}

const targets = process.argv.slice(2);
if (!targets.length) {
  console.error('Indica al menos una carpeta o fichero');
  process.exit(2);
}
const hits = [];
for (const t of targets) {
  if (!fs.existsSync(t)) continue;
  for (const f of files(t)) {
    if (/\.(png|jpe?g|gif|webp|woff2?|ico)$/i.test(f)) continue;
    const text = fs.readFileSync(f, 'utf8');
    for (const [name, re] of PATTERNS) if (re.test(text)) hits.push(`${f}: posible clave de ${name}`);
  }
}
if (hits.length) {
  console.error(`✗ Se han encontrado posibles claves:\n${hits.join('\n')}`);
  process.exit(1);
}
console.log(`✓ Sin claves en ${targets.join(', ')}`);
