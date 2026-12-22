/**
 * Lint leggero senza dipendenze (P2-02): regole poche ma vere.
 * - sintassi di tutti i .mjs (server, web/src, tests, scripts)
 * - niente console.* fuori da server/observability.mjs (log strutturati)
 * - niente debugger, niente spazi a fine riga, newline finale
 * TypeScript/React restano coperti da tsc nella build web.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const errors = [];

function walk(dir, exts) {
  const out = [];
  if (!fs.existsSync(dir)) return out; // stage Docker verify: solo parte dei file
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full, exts));
    else if (exts.some((ext) => entry.name.endsWith(ext))) out.push(full);
  }
  return out;
}

const mjsFiles = [
  path.join(root, 'server.mjs'),
  ...walk(path.join(root, 'server'), ['.mjs']),
  ...walk(path.join(root, 'web/src'), ['.mjs']),
  ...walk(path.join(root, 'tests'), ['.mjs']),
  ...walk(path.join(root, 'scripts'), ['.mjs'])
].sort();

for (const file of mjsFiles) {
  try { execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' }); }
  catch (err) { errors.push(`${path.relative(root, file)}: sintassi non valida\n${err.stderr}`); }
}

const textFiles = [
  ...mjsFiles,
  ...walk(path.join(root, 'web/src'), ['.ts', '.tsx', '.css']),
  path.join(root, 'web/index.html')
].filter((file) => fs.existsSync(file));

for (const file of textFiles) {
  const rel = path.relative(root, file);
  const text = fs.readFileSync(file, 'utf8');
  const lines = text.split('\n');
  lines.forEach((line, index) => {
    if (/[ \t]+$/.test(line)) errors.push(`${rel}:${index + 1}: spazi a fine riga`);
    if (/\bdebugger\s*;/.test(line)) errors.push(`${rel}:${index + 1}: debugger dimenticato`);
    if (rel.startsWith('server/') && rel !== 'server/observability.mjs' && /\bconsole\.(log|warn|error|info|debug)\s*\(/.test(line)) {
      errors.push(`${rel}:${index + 1}: usa logEvent di observability.mjs, non console.*`);
    }
  });
  if (text && !text.endsWith('\n')) errors.push(`${rel}: manca newline finale`);
}

if (errors.length) {
  console.error(`lint: ${errors.length} problemi`);
  for (const error of errors.slice(0, 50)) console.error(`- ${error}`);
  process.exit(1);
}
console.log(`lint ok: ${textFiles.length} file, ${mjsFiles.length} moduli .mjs`);
