// Strict allowlist hygiene, privacy, and CSP verification scanner.
// Online index.html: ONLY https://eutils.ncbi.nlm.nih.gov allowed via fetch + CSP.
// Offline med-info-triage-offline.html: STRICTLY ZERO fetch() + CSP connect-src 'none'.

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const IGNORE_DIRS = new Set(['.git', 'node_modules', 'docs']);
const TEXT_EXTS = new Set(['.html', '.js', '.mjs', '.css', '.md', '.nbib', '.txt', '.json']);

// Always banned in every runtime JS/HTML file
const ALWAYS_BANNED_NET = [
  { name: 'XMLHttpRequest', re: /\bXMLHttpRequest\b/ },
  { name: 'sendBeacon', re: /\bsendBeacon\b/ },
  { name: 'WebSocket', re: /\bnew\s+WebSocket\b/ },
  { name: 'external <script src>', re: /<script[^>]+src\s*=\s*['"]https?:/i },
  { name: 'external <link href>', re: /<link[^>]+href\s*=\s*['"]https?:/i },
  { name: 'CSS @import http', re: /@import\s+url\(['"]?https?:/i },
];

// External hosts allowed ONLY as explicit anchor links (never runtime fetch/assets)
const ALLOWED_HTML_LINKS = new Set([
  'github.com',
  'b0807249.github.io',
  'jackyhuangmd.com',
  'lab.jackyhuangmd.com',
  'eutils.ncbi.nlm.nih.gov',
  'pubmed.ncbi.nlm.nih.gov',
]);

const HYGIENE_PATTERNS = [
  { name: 'Private API key pattern', re: /\b(?:sk-[A-Za-z0-9]{16,}|AIza[0-9A-Za-z\-_]{20,}|ghp_[A-Za-z0-9]{20,}|xai-[A-Za-z0-9]{16,})\b/ },
  { name: 'Windows local path', re: /[A-Za-z]:\\Users\\|D:\\Obsidian\\|D:\\research\\|D:\\appdata\\/i },
  { name: 'Internal patent code EGD0724', re: /\bEGD0724\b/i },
  { name: 'Taiwan national ID literal', re: /\b[A-Z][12]\d{8}\b/ },
  { name: 'Hospital chart number label', re: /病歷號\s*[:：]?\s*\d{6,}/ },
];

async function walk(dir) {
  const out = [];
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const e of entries) {
    if (IGNORE_DIRS.has(e.name)) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(full)));
    else if (TEXT_EXTS.has(path.extname(e.name).toLowerCase())) out.push(full);
  }
  return out;
}

const files = await walk(ROOT);
const failures = [];

for (const file of files) {
  const rel = path.relative(ROOT, file).replace(/\\/g, '/');
  if (rel === 'scripts/verify_hygiene.mjs') continue;
  const content = await fs.readFile(file, 'utf8');

  // Skip regex test inputs inside tests/ for Taiwan ID test fixture
  if (!rel.startsWith('tests/')) {
    for (const rule of HYGIENE_PATTERNS) {
      if (rule.re.test(content)) {
        failures.push(`[HYGIENE] ${rel}: matched ${rule.name}`);
      }
    }
  }

  if (rel.endsWith('.html') || rel.startsWith('src/')) {
    for (const rule of ALWAYS_BANNED_NET) {
      if (rule.re.test(content)) {
        failures.push(`[NET] ${rel}: matched ${rule.name}`);
      }
    }

    // Check every https:// host appearing in src/ or built HTML is on the strict allowlist
    const hostMatches = content.matchAll(/https?:\/\/([A-Za-z0-9.-]+)/g);
    for (const m of hostMatches) {
      const host = m[1].toLowerCase();
      if (!ALLOWED_HTML_LINKS.has(host)) {
        failures.push(`[ALLOWLIST] ${rel}: disallowed host ${host}`);
      }
    }
  }

  // Only src/pubmed_client.mjs (and online index.html) may contain fetch / eutils calls
  if (rel.startsWith('src/') && rel !== 'src/pubmed_client.mjs') {
    if (/\bfetch\s*\(/.test(content) || /eutils\.ncbi\.nlm\.nih\.gov/.test(content)) {
      failures.push(`[ISOLATION] ${rel}: only src/pubmed_client.mjs may reference fetch or NCBI E-utilities`);
    }
  }

  if (rel === 'med-info-triage-offline.html') {
    if (/\bfetch\s*\(/.test(content) || /eutils\.ncbi\.nlm\.nih\.gov/.test(content)) {
      failures.push(`[OFFLINE] ${rel}: offline build must contain ZERO fetch() or NCBI endpoint references`);
    }
    if (!content.includes("connect-src 'none'")) {
      failures.push(`[CSP] ${rel}: missing connect-src 'none' CSP meta tag`);
    }
  }

  if (rel === 'index.html') {
    if (!content.includes('connect-src https://eutils.ncbi.nlm.nih.gov;')) {
      failures.push(`[CSP] ${rel}: missing strict connect-src https://eutils.ncbi.nlm.nih.gov CSP meta tag`);
    }
  }
}

console.log(`Scanned ${files.length} files.`);
if (failures.length > 0) {
  console.error('HYGIENE FAILURES:\n' + failures.join('\n'));
  process.exit(1);
}
console.log('ALLOWLIST HYGIENE & CSP CHECK PASSED (0 issues).');
