// Zero-dependency builder that bundles src/*.mjs + src/styles.css into:
// 1. index.html (GitHub Pages entry; also works via direct file:// double-click)
// 2. med-info-triage-offline.html (identical self-contained offline downloadable copy)
// 3. samples/demo_pubmed_8records.nbib (standalone public demo .nbib file)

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
const modOrder = ['src/parser.mjs', 'src/triage.mjs', 'src/dispatch.mjs', 'src/samples.mjs', 'src/app.mjs'];
const parts = [];
for (const rel of modOrder) {
  const raw = await fs.readFile(path.join(ROOT, rel), 'utf8');
  parts.push(`// --- ${rel} ---\n${stripModuleSyntax(raw).trim()}`);
}

const bundledJs = `(function(){\n'use strict';\n${parts.join('\n\n')}\ndocument.addEventListener('DOMContentLoaded', mountApp);\n})();`;
const safeScript = bundledJs.replace(/<\/script/gi, '<\\/script');

function buildHtml({ offlineBuild }) {
  const offlineLinkHtml = offlineBuild
    ? `<span>目前為單檔離線版 · MIT License 開源專案</span>`
    : `<span><a href="./med-info-triage-offline.html" download="med-info-triage-offline.html">下載單檔離線版（.html）</a> · <a href="./samples/${DEMO_FILENAME}" download="${DEMO_FILENAME}">下載範例 .nbib</a> · MIT License</span>`;

  return `<!doctype html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>藥師文獻分流交辦工具｜PubMed 本機去重、缺件隔離與繁中交辦包</title>
<meta name="description" content="去重、算筆數、抓缺件交給本機程式硬算；讀懂臨床意義才交給 AI。免安裝、零上傳、可離線處理 PubMed .nbib 與 .txt。">
<style>
${css}
</style>
</head>
<body>
<div class="page">
  <header class="header">
    <div class="title-group">
      <h1>藥師文獻分流交辦工具</h1>
      <p class="tagline"><strong>去重、算筆數、抓缺件交給本機程式硬算；讀懂臨床意義才交給 AI。</strong></p>
    </div>
    <nav class="nav-links" aria-label="工具說明與外部連結">
      <button type="button" class="nav-btn" id="btn-help">怎麼從 PubMed 匯出</button>
      <button type="button" class="nav-btn" id="btn-qc">演講範本（P13 QC）</button>
      <a class="nav-gh" href="https://github.com/b0807249/med-info-triage-kit" target="_blank" rel="noopener noreferrer" id="gh-repo-link">GitHub 原始碼</a>
    </nav>
  </header>

  <section class="import-bar" id="import-bar" aria-label="匯入 PubMed 文獻檔">
    <div class="import-left">
      <span class="step-num" aria-hidden="true">1</span>
      <div>
        <div class="import-title">匯入 PubMed 文獻檔（.nbib / .txt，可一次多檔合併）</div>
        <div class="import-sub">僅收公開文獻 · 全程於瀏覽器本機解析，零上傳、可離線執行</div>
      </div>
    </div>
    <div class="import-actions">
      <input type="file" id="file-input" accept=".nbib,.txt,text/plain" multiple hidden>
      <button type="button" class="btn-outline" id="btn-choose-file">選擇檔案</button>
      <button type="button" class="btn-ghost" id="btn-demo">已載入公開範例（8 筆）</button>
      <button type="button" class="btn-link-subtle" id="btn-paste-open">或直接貼上文字</button>
    </div>
  </section>

  <div class="error-banner" id="error-banner" role="alert" hidden></div>

  <section class="metrics" id="metrics-bar" aria-label="分流筆數守恆帳目"></section>

  <main class="grid">
    <section class="card" aria-label="核對分流明細">
      <div class="card-head">
        <div class="card-label"><span class="step-num" aria-hidden="true">2</span>核對分流明細</div>
        <div class="tabs" id="tabs-wrap" role="tablist"></div>
      </div>
      <div class="list" id="list-body"></div>
      <div class="hold-section" id="hold-summary" hidden></div>
    </section>

    <section class="card" aria-label="帶走繁中交辦包">
      <div class="card-head">
        <div class="card-label"><span class="step-num" aria-hidden="true">3</span>帶走繁中交辦包</div>
        <div class="seg" id="seg-wrap" role="group" aria-label="選擇臨床交辦任務"></div>
      </div>
      <div class="doc-wrap">
        <div class="doc" id="doc-preview"></div>
        <div class="cta-bar">
          <button type="button" class="btn-primary" id="btn-copy">複製交辦包（可直接貼入 ChatGPT / Claude / Gemini）</button>
          <button type="button" class="btn-dl" id="btn-download">下載 .md</button>
        </div>
        <div class="footnote">
          <span>複製後自行貼入聊天 AI 屬外部送出，請僅使用公開文獻。</span>
          <span id="strip-stat"></span>
        </div>
      </div>
    </section>
  </main>

  <footer class="footer">
    ${offlineLinkHtml}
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
${safeScript}
</script>
</body>
</html>
`;
}

await fs.mkdir(path.join(ROOT, 'samples'), { recursive: true });
await fs.writeFile(path.join(ROOT, 'samples', DEMO_FILENAME), DEMO_NBIB_TEXT, 'utf8');
await fs.writeFile(path.join(ROOT, 'index.html'), buildHtml({ offlineBuild: false }), 'utf8');
await fs.writeFile(path.join(ROOT, 'med-info-triage-offline.html'), buildHtml({ offlineBuild: true }), 'utf8');

console.log('Built index.html, med-info-triage-offline.html, and samples/' + DEMO_FILENAME);
