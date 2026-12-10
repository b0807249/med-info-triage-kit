// Automated hygiene, privacy, and zero-network verification scanner
// Runs over every source/output file in the repo before any public release.

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const IGNORE_DIRS = new Set(['.git', 'node_modules', 'docs']);
const TEXT_EXTS = new Set(['.html', '.js', '.mjs', '.css', '.md', '.nbib', '.txt', '.json']);

// External asset / network call checks for built HTML & JS
const RUNTIME_NETWORK_PATTERNS = [
  { name: 'fetch()', re: /\bfetch\s*\(/ },
  { name: 'XMLHttpRequest', re: /\bXMLHttpRequest\b/ },
  { name: 'sendBeacon', re: /\bsendBeacon\b/ },
  { name: 'WebSocket', re: /\bnew\s+WebSocket\b/ },
  { name: 'external <script src>', re: /<script[^>]+src\s*=\s*['"]https?:/i },
  { name: 'external <link href> stylesheet/font', re: /<link[^>]+href\s*=\s*['"]https?:/i },
  { name: 'CSS @import http', re: /@import\s+url\(['"]?https?:/i },
];

// Privacy / unpublished / hospital / credential hygiene blacklist
const HYGIENE_PATTERNS = [
  { name: 'Private API key pattern', re: /\b(?:sk-[A-Za-z0-9]{16,}|AIza[0-9A-Za-z\-_]{20,}|ghp_[A-Za-z0-9]{20,}|xai-[A-Za-z0-9]{16,})\b/ },
  { name: 'Windows local user path', re: /[A-Za-z]:\\Users\\|D:\\Obsidian\\|D:\\research\\|D:\\appdata\\/i },
  { name: 'Internal patent code EGD0724', re: /\bEGD0724\b/i },
  { name: 'Taiwan national ID pattern', re: /\b[A-Z][12]\d{8}\b/ },
  { name: 'Private hospital chart label', re: /病歷號\s*[:：]?\s*\d{6,}/ },
];

async function walk(dir) {
  const out = [];
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const e of entries) {
    if (IGNORE_DIRS.has(e.name)) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      out.push(...(await walk(full)));
    } else if (TEXT_EXTS.has(path.extname(e.name).toLowerCase())) {
      out.push(full);
    }
  }
  return out;
}

const files = await walk(ROOT);
const failures = [];

for (const file of files) {
  const rel = path.relative(ROOT, file).replace(/\\/g, '/');
  if (rel === 'scripts/verify_hygiene.mjs') continue;
  const content = await fs.readFile(file, 'utf8');

  for (const rule of HYGIENE_PATTERNS) {
    if (rule.re.test(content)) {
      failures.push(`[HYGIENE] ${rel}: matched ${rule.name}`);
    }
  }

  if (rel.endsWith('.html') || rel.startsWith('src/')) {
    for (const rule of RUNTIME_NETWORK_PATTERNS) {
      if (rule.re.test(content)) {
        failures.push(`[ZERO-NETWORK] ${rel}: matched ${rule.name}`);
      }
    }
  }
}

console.log(`Scanned ${files.length} files.`);
if (failures.length > 0) {
  console.error('HYGIENE FAILURES:\n' + failures.join('\n'));
  process.exit(1);
}
console.log('HYGIENE & ZERO-NETWORK CHECK PASSED (0 issues).');
