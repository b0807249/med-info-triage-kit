// Zero-dependency builder for med-info-triage-kit:
// 1. index.html (GitHub Pages online version; CSP locked strictly to connect-src https://eutils.ncbi.nlm.nih.gov)
// 2. med-info-triage-offline.html (100% offline single-file version; pubmed_client.mjs omitted + CSP connect-src 'none')
// 3. samples/demo_pubmed_teaching.nbib (standalone teaching sample file)

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEMO_NBIB_TEXT, DEMO_FILENAME } from '../src/samples.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function stripModuleSyntax(code) {
  return code
    .replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '')
    .replace(/^\s*export\s+(?=(?:async\s+)?function\b|const\b|let\b|var\b|class\b)/gm, '');
}

const css = await fs.readFile(path.join(ROOT, 'src/styles.css'), 'utf8');

async function buildBundle({ offlineBuild }) {
  const mods = offlineBuild
    ? ['src/topics.mjs', 'src/parser.mjs', 'src/triage.mjs', 'src/dispatch.mjs', 'src/samples.mjs', 'src/app.mjs']
    : ['src/topics.mjs', 'src/parser.mjs', 'src/triage.mjs', 'src/pubmed_client.mjs', 'src/dispatch.mjs', 'src/samples.mjs', 'src/app.mjs'];

  const parts = [];
  for (const rel of mods) {
    const raw = await fs.readFile(path.join(ROOT, rel), 'utf8');
    parts.push(`// --- ${rel} ---\n${stripModuleSyntax(raw).trim()}`);
  }

  const hookLine = offlineBuild
    ? `window.__OFFLINE_BUILD__ = true;`
    : `window.__OFFLINE_BUILD__ = false;\nwindow.__fetchPubMedRecent = fetchPubMedRecent;`;

  return `(function(){\n'use strict';\n${parts.join('\n\n')}\n${hookLine}\ndocument.addEventListener('DOMContentLoaded', mountApp);\n})();`.replace(
    /<\/script/gi,
    '<\\/script'
  );
}

async function buildHtml({ offlineBuild }) {
  const csp = offlineBuild
    ? "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data:; connect-src 'none';"
    : "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data:; connect-src https://eutils.ncbi.nlm.nih.gov;";

  const footerLeft = offlineBuild
    ? `<span>單檔離線版（不連網） · MIT 開源</span>`
    : `<span>僅查公開文獻 · <a href="./med-info-triage-offline.html" download="med-info-triage-offline.html">下載離線單檔（.html）</a> · MIT 開源</span>`;

  const scriptBody = await buildBundle({ offlineBuild });

  return `<!doctype html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<title>藥師新知分流工具｜PubMed 公開新文分區、撤稿隔離與繁中交辦包</title>
<meta name="description" content="抓新文、攔撤稿與缺摘要交給程式；讀懂臨床意義才交給 AI。點選藥師主題查近 14 或 30 天公開 PubMed 文獻，或本機離線匯入 .nbib / .txt。">
<style>
${css}
</style>
</head>
<body>
<div class="page">
  <header class="header">
    <div class="h-left">
      <h1>藥師新知分流工具</h1>
      <span class="tagline">抓新文、攔撤稿與缺摘要交給程式；讀懂臨床意義才交給 AI。</span>
    </div>
    <nav class="nav" aria-label="說明與原始碼">
      <button type="button" class="nav-btn" id="btn-boundary">運作與邊界</button>
      <button type="button" class="nav-btn" id="btn-qc">演講範本</button>
      <a class="nav-gh" href="https://github.com/b0807249/med-info-triage-kit" target="_blank" rel="noopener noreferrer">GitHub</a>
    </nav>
  </header>

  <section class="zone1" id="zone1" aria-label="選主題與查詢文獻">
    <div class="z1-row">
      <div class="z1-left">
        <span class="badge-num" aria-hidden="true">1</span>
        <div class="chips" id="chips-wrap" role="radiogroup" aria-label="藥師預設主題"></div>
        <select class="window-select" id="window-select" aria-label="PubMed 入庫時間窗">
          <option value="14">近 14 天</option>
          <option value="30">近 30 天</option>
        </select>
      </div>
      <div class="z1-right">
        <button type="button" class="btn-fetch" id="btn-fetch">查最新文獻</button>
      </div>
    </div>

    <div class="query-drawer" id="query-drawer" hidden>
      <label for="query-input">PubMed 檢索式（可直接微調英文藥名後按「查最新文獻」）：</label>
      <input type="text" class="query-input" id="query-input" spellcheck="false" autocomplete="off">
      <div class="query-hint" id="query-hint">可直接使用預設藥師主題，或微調英文檢索式後再查。</div>
    </div>

    <div class="z1-sub">
      <span id="source-line"></span>
      <div class="z1-tools">
        <input type="file" id="file-input" accept=".nbib,.txt,text/plain" multiple hidden>
        <button type="button" class="tool-link" id="btn-toggle-query">檢視檢索式 ▾</button>
        <button type="button" class="tool-link" id="btn-bookmark">複製追蹤連結</button>
        <button type="button" class="tool-link" id="btn-import-file">匯入 .nbib / .txt</button>
      </div>
    </div>
  </section>

  <section class="state-panel" id="state-panel" role="alert" hidden></section>

  <main class="grid" id="main-grid">
    <section class="card" aria-label="程式把關摘要">
      <div class="card-head">
        <div class="card-title"><span class="badge-num" aria-hidden="true">2</span>程式先幫你把關</div>
        <span class="head-meta" id="gate-meta"></span>
      </div>
      <div class="gate-stack" id="gate-stack"></div>
    </section>

    <section class="card" aria-label="帶走繁中交辦包">
      <div class="card-head">
        <div class="card-title"><span class="badge-num" aria-hidden="true">3</span>一鍵帶走丟給 AI</div>
        <div class="seg" id="seg-wrap" role="group" aria-label="選擇交辦任務"></div>
      </div>
      <div class="z3-body">
        <div class="brief-box">
          <div class="brief-head">
            <h3 id="brief-title"></h3>
            <div>
              <span class="brief-size" id="brief-size"></span>
              <button type="button" class="tool-link" style="margin-left:8px;color:var(--primary)" id="btn-toggle-raw">展開全文 ▸</button>
            </div>
          </div>
          <div class="brief-rows" id="brief-rows"></div>
          <pre class="raw-preview" id="raw-preview" hidden></pre>
        </div>

        <div class="cta-row">
          <button type="button" class="btn-primary" id="btn-copy">複製交辦包（貼入 ChatGPT / Claude / Gemini）</button>
          <button type="button" class="btn-outline" id="btn-download">下載 .md（桌面 AI 資料夾）</button>
        </div>
        <div class="trunc-note" id="trunc-note" hidden></div>
      </div>
    </section>
  </main>

  <footer class="footer">
    ${footerLeft}
    <span><a href="https://jackyhuangmd.com/" target="_blank" rel="noopener noreferrer">Jacky Huang（jackyhuangmd.com）</a> · <a href="https://lab.jackyhuangmd.com/" target="_blank" rel="noopener noreferrer">AI 腸識</a></span>
  </footer>
</div>

<div class="modal-backdrop" id="modal-backdrop" hidden>
  <div class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
    <div class="modal-head">
      <h2 id="modal-title"></h2>
      <button type="button" class="modal-close" id="modal-close" aria-label="關閉">×</button>
    </div>
    <div class="modal-body" id="modal-body"></div>
  </div>
</div>

<script>
${scriptBody}
</script>
</body>
</html>
`;
}

await fs.mkdir(path.join(ROOT, 'samples'), { recursive: true });
await fs.writeFile(path.join(ROOT, 'samples', DEMO_FILENAME), DEMO_NBIB_TEXT, 'utf8');
await fs.writeFile(path.join(ROOT, 'index.html'), await buildHtml({ offlineBuild: false }), 'utf8');
await fs.writeFile(path.join(ROOT, 'med-info-triage-offline.html'), await buildHtml({ offlineBuild: true }), 'utf8');

console.log('Built index.html (online CSP), med-info-triage-offline.html (zero-network CSP), and samples/' + DEMO_FILENAME);
