// Decluttered Route 1-slim UI controller (matches approved minimalist layout & fork principles).
// Zero network requests on page open or hash restore; NCBI fetch runs ONLY on explicit button click.

import {
  PRESET_TOPICS,
  getPresetTopic,
  parseBookmarkHash,
  buildBookmarkHash,
  checkQueryPrivacy,
} from './topics.mjs';
import { triageFiles } from './triage.mjs';
import { TASK_PRESETS, buildDispatchPack, P13_QC_TEMPLATE } from './dispatch.mjs';
import { DEMO_FILENAME, DEMO_CAPTURE_DATE, DEMO_NBIB_TEXT } from './samples.mjs';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function truncate(str, maxLen = 46) {
  const clean = String(str || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen)}…`;
}

async function copyTextWithFallback(text) {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback for offline file:// environments
    }
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.left = '-9999px';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  document.body.removeChild(ta);
  return ok;
}

function downloadTextFile(filename, content, mime = 'text/markdown;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function mountApp() {
  const isOfflineBuild = Boolean(window.__OFFLINE_BUILD__);
  const hashInit = parseBookmarkHash(window.location.hash);
  const initialTopic = getPresetTopic(hashInit.topicId);

  const state = {
    viewState: 'demo', // 'demo' | 'loading' | 'live_ok' | 'live_truncated' | 'true_zero' | 'live_fail' | 'file_ok'
    topicId: initialTopic.id,
    customQuery: initialTopic.query,
    isCustomEdited: false,
    days: hashInit.days,
    queryDrawerOpen: false,
    taskKey: 'morning',
    showFullPack: false,
    expanded: { zoneA: false, bibOnly: false, all: false },
    triage: null,
    pack: null,
    errorInfo: null,
    zeroMeta: null,
    cooldownLeft: 0,
    requestSeq: 0,
  };

  let cooldownTimer = null;

  const els = {
    zone1: document.getElementById('zone1'),
    chipsWrap: document.getElementById('chips-wrap'),
    windowSelect: document.getElementById('window-select'),
    btnFetch: document.getElementById('btn-fetch'),
    queryDrawer: document.getElementById('query-drawer'),
    queryInput: document.getElementById('query-input'),
    queryHint: document.getElementById('query-hint'),
    sourceLine: document.getElementById('source-line'),
    btnToggleQuery: document.getElementById('btn-toggle-query'),
    btnBookmark: document.getElementById('btn-bookmark'),
    btnImportFile: document.getElementById('btn-import-file'),
    fileInput: document.getElementById('file-input'),
    statePanel: document.getElementById('state-panel'),
    mainGrid: document.getElementById('main-grid'),
    gateMeta: document.getElementById('gate-meta'),
    gateStack: document.getElementById('gate-stack'),
    segWrap: document.getElementById('seg-wrap'),
    briefTitle: document.getElementById('brief-title'),
    briefSize: document.getElementById('brief-size'),
    btnToggleRaw: document.getElementById('btn-toggle-raw'),
    briefRows: document.getElementById('brief-rows'),
    rawPreview: document.getElementById('raw-preview'),
    btnCopy: document.getElementById('btn-copy'),
    btnDownload: document.getElementById('btn-download'),
    truncNote: document.getElementById('trunc-note'),
    modalBackdrop: document.getElementById('modal-backdrop'),
    modalTitle: document.getElementById('modal-title'),
    modalBody: document.getElementById('modal-body'),
    modalClose: document.getElementById('modal-close'),
    btnBoundary: document.getElementById('btn-boundary'),
    btnQc: document.getElementById('btn-qc'),
  };

  function loadDemoData() {
    state.viewState = 'demo';
    state.errorInfo = null;
    state.zeroMeta = null;
    state.expanded = { zoneA: false, bibOnly: false, all: false };
    state.triage = triageFiles(
      [{ name: DEMO_FILENAME, text: DEMO_NBIB_TEXT }],
      { kind: 'demo', captureDate: DEMO_CAPTURE_DATE }
    );
    state.pack = buildDispatchPack(state.triage, state.taskKey);
    render();
  }

  function startCooldown(seconds = 10) {
    if (cooldownTimer) clearInterval(cooldownTimer);
    state.cooldownLeft = seconds;
    updateFetchButton();
    cooldownTimer = setInterval(() => {
      state.cooldownLeft -= 1;
      if (state.cooldownLeft <= 0) {
        clearInterval(cooldownTimer);
        cooldownTimer = null;
        state.cooldownLeft = 0;
      }
      updateFetchButton();
    }, 1000);
  }

  function updateFetchButton() {
    if (isOfflineBuild || typeof window.__fetchPubMedRecent !== 'function') {
      els.btnFetch.textContent = '離線單檔版（改用下方匯入）';
      els.btnFetch.disabled = true;
      return;
    }
    if (state.viewState === 'loading') {
      els.btnFetch.textContent = '查詢 PubMed 中…';
      els.btnFetch.disabled = true;
      return;
    }
    if (state.cooldownLeft > 0) {
      els.btnFetch.textContent = `稍候 ${state.cooldownLeft} 秒`;
      els.btnFetch.disabled = true;
      return;
    }
    els.btnFetch.textContent = '查最新文獻';
    els.btnFetch.disabled = false;
  }

  async function runLiveFetch(simulateOverride = null) {
    if (isOfflineBuild || typeof window.__fetchPubMedRecent !== 'function') return;
    if (state.viewState === 'loading') return;

    const queryText = state.customQuery.trim();
    const guard = checkQueryPrivacy(queryText);
    if (guard.blocked) {
      state.queryDrawerOpen = true;
      els.queryHint.textContent = guard.error;
      els.queryHint.className = 'query-hint warn';
      render();
      return;
    }
    if (guard.warning) {
      els.queryHint.textContent = guard.warning;
      els.queryHint.className = 'query-hint warn';
    } else {
      els.queryHint.textContent = '可直接使用預設藥師主題，或微調英文檢索式後再查。';
      els.queryHint.className = 'query-hint';
    }

    const mySeq = ++state.requestSeq;
    state.viewState = 'loading';
    state.errorInfo = null;
    state.zeroMeta = null;
    render();

    const preset = getPresetTopic(state.topicId);
    const out = await window.__fetchPubMedRecent({
      query: queryText,
      days: state.days,
      topicId: state.isCustomEdited ? 'custom' : preset.id,
      topicLabel: state.isCustomEdited ? '自訂檢索' : preset.label,
      simulate: simulateOverride,
    });

    // Drop stale response if user triggered a newer request or switched back
    if (mySeq !== state.requestSeq) return;

    startCooldown(10);

    if (out.state === 'live_fail') {
      state.viewState = 'live_fail';
      state.triage = null;
      state.pack = null;
      state.errorInfo = out;
      render();
      return;
    }

    if (out.state === 'true_zero') {
      state.viewState = 'true_zero';
      state.triage = null;
      state.pack = null;
      state.zeroMeta = out.meta;
      render();
      return;
    }

    state.viewState = out.state; // 'live_ok' | 'live_truncated'
    state.triage = out.triage;
    state.pack = buildDispatchPack(state.triage, state.taskKey);
    state.expanded = { zoneA: false, bibOnly: false, all: false };
    render();
  }

  async function handleImportedFiles(fileList) {
    const arr = Array.from(fileList || []);
    if (arr.length === 0) return;
    const loaded = [];
    for (const file of arr) {
      const text = await file.text();
      loaded.push({ name: file.name, text });
    }
    processLocalFiles(loaded);
  }

  function processLocalFiles(loadedFiles) {
    state.requestSeq += 1; // Invalidate any in-flight live request
    const res = triageFiles(loadedFiles, { kind: 'file' });
    if (res.totalInput === 0 && res.parseErrors.length > 0) {
      state.viewState = 'live_fail';
      state.triage = null;
      state.pack = null;
      state.errorInfo = {
        code: 'LOCAL_PARSE_ERROR',
        headline: '本機檔案格式無法解析——未計入成功處理',
        detail: res.parseErrors.map((e) => `${e.sourceFile}：${e.reason}`).join('；'),
      };
      render();
      return;
    }
    state.viewState = 'file_ok';
    state.errorInfo = null;
    state.zeroMeta = null;
    state.triage = res;
    state.pack = buildDispatchPack(state.triage, state.taskKey);
    state.expanded = { zoneA: false, bibOnly: false, all: false };
    render();
  }

  function renderZone1() {
    els.chipsWrap.innerHTML = PRESET_TOPICS.map(
      (t) =>
        `<button type="button" class="chip ${state.topicId === t.id && !state.isCustomEdited ? 'active' : ''}" data-topic="${t.id}">${escapeHtml(t.label)}</button>`
    ).join('');

    els.windowSelect.value = String(state.days);
    els.queryDrawer.hidden = !state.queryDrawerOpen;
    if (document.activeElement !== els.queryInput) {
      els.queryInput.value = state.customQuery;
    }
    els.btnToggleQuery.textContent = state.queryDrawerOpen ? '收合檢索式 ▴' : '檢視檢索式 ▾';
    updateFetchButton();

    if (state.viewState === 'demo') {
      els.sourceLine.innerHTML = `<span class="status-dot demo"></span>目前顯示 ${DEMO_CAPTURE_DATE} 教學驗證示範，${isOfflineBuild ? '單檔離線版僅供本機匯入與試用' : '按下「查最新文獻」才連線 PubMed'}`;
    } else if (state.viewState === 'loading') {
      els.sourceLine.innerHTML = `<span class="status-dot live"></span>正在連線美國國家醫學圖書館（NCBI PubMed）抓取近 ${state.days} 天新入庫文獻…`;
    } else if (state.viewState === 'live_ok' || state.viewState === 'live_truncated') {
      const m = state.triage.sourceMeta;
      const tLabel = m.topicLabel || 'PubMed';
      const truncStr = state.triage.truncatedCount > 0 ? `（命中 ${state.triage.pubmedCount} 篇，取回最新 ${state.triage.totalInput} 篇）` : `（命中 ${state.triage.pubmedCount} 篇，全數取回）`;
      els.sourceLine.innerHTML = `<span class="status-dot live"></span>公開 PubMed 即時結果：${escapeHtml(tLabel)} · 近 ${m.dateWindowDays} 天入庫 ${truncStr}`;
    } else if (state.viewState === 'file_ok') {
      els.sourceLine.innerHTML = `<span class="status-dot live"></span>本機檔案已於瀏覽器解析：${escapeHtml(state.triage.fileNames.join('、'))}`;
    } else if (state.viewState === 'true_zero') {
      els.sourceLine.innerHTML = `<span class="status-dot live"></span>公開 PubMed 查詢完成：近 ${state.days} 天入庫 0 篇`;
    } else {
      els.sourceLine.innerHTML = `<span class="status-dot fail"></span>本次查詢或解析未完成（紅燈硬擋，下方交辦包已停用）`;
    }
  }

  function renderStatePanel() {
    if (state.viewState === 'live_fail' && state.errorInfo) {
      els.statePanel.hidden = false;
      els.statePanel.className = 'state-panel fail';
      els.mainGrid.hidden = true;
      els.statePanel.innerHTML = `
        <span class="state-pill fail">⛔ 查詢未完成・紅燈硬擋（已清空結果並停用複製）</span>
        <h2 class="state-title">${escapeHtml(state.errorInfo.headline)}</h2>
        <p class="state-desc">${escapeHtml(state.errorInfo.detail)}</p>
        <div class="state-facts">
          <div class="fact"><div class="k">攔截狀態</div><div class="v bad">${escapeHtml(state.errorInfo.code || 'FAILED')}</div></div>
          <div class="fact"><div class="k">交辦包狀態</div><div class="v bad">已停用複製／下載，避免誤發空包</div></div>
          <div class="fact"><div class="k">手動退路</div><div class="v">可切回教學示範或匯入本機檔案</div></div>
        </div>
        <div class="state-actions">
          ${isOfflineBuild ? '' : '<button type="button" class="btn-primary" style="flex:0 0 auto" id="err-retry">重新查詢 PubMed</button>'}
          <button type="button" class="btn-outline" id="err-demo">手動切回示範資料</button>
          <button type="button" class="btn-outline" id="err-import">改匯入本機 .nbib / .txt</button>
        </div>
      `;
      const retryBtn = document.getElementById('err-retry');
      if (retryBtn) retryBtn.addEventListener('click', () => runLiveFetch(null));
      document.getElementById('err-demo').addEventListener('click', () => {
        if (window.location.hash.includes('simulate=')) {
          history.replaceState(null, '', buildBookmarkHash(state.topicId, state.days));
        }
        loadDemoData();
      });
      document.getElementById('err-import').addEventListener('click', () => els.fileInput.click());
      return;
    }

    if (state.viewState === 'true_zero' && state.zeroMeta) {
      els.statePanel.hidden = false;
      els.statePanel.className = 'state-panel zero';
      els.mainGrid.hidden = true;
      els.statePanel.innerHTML = `
        <span class="state-pill zero">✓ 查詢成功・無新增紀錄</span>
        <h2 class="state-title">近 ${state.zeroMeta.dateWindowDays} 天 PubMed 入庫 0 篇</h2>
        <p class="state-desc">PubMed 實際解讀之檢索式：<code>${escapeHtml(state.zeroMeta.queryTranslation)}</code></p>
        <div class="state-actions">
          <button type="button" class="btn-primary" style="flex:0 0 auto" id="zero-30d">改查近 30 天</button>
          <button type="button" class="btn-outline" id="zero-demo">回到示範資料</button>
        </div>
      `;
      document.getElementById('zero-30d').addEventListener('click', () => {
        state.days = 30;
        runLiveFetch(null);
      });
      document.getElementById('zero-demo').addEventListener('click', loadDemoData);
      return;
    }

    els.statePanel.hidden = true;
    els.statePanel.innerHTML = '';
    els.mainGrid.hidden = false;
  }

  function renderMiniList(records) {
    if (!records || records.length === 0) {
      return '<div class="mini-rec">（無）</div>';
    }
    return records
      .map((r) => {
        const meta = [r.journal, r.year, r.stat].filter(Boolean).join(' · ');
        const ptStr = r.zoneLabels && r.zoneLabels.length > 0 ? ` [${r.zoneLabels.join('／')}]` : '';
        return `<div class="mini-rec"><span class="mono">PMID ${escapeHtml(r.pmid || '缺')}</span><strong>${escapeHtml(truncate(r.title || '（無標題）', 64))}</strong>${meta ? `（${escapeHtml(meta)}${escapeHtml(ptStr)}）` : ''}</div>`;
      })
      .join('');
  }

  function renderZone2(res) {
    if (res.sourceMeta && res.sourceMeta.kind === 'live' && res.pubmedCount !== null) {
      els.gateMeta.textContent = res.truncatedCount > 0
        ? `命中 ${res.pubmedCount} 篇（取回最新 ${res.totalInput} 篇）`
        : `命中 ${res.pubmedCount} 篇（全數取回）`;
    } else {
      els.gateMeta.textContent = `讀入 ${res.totalInput} 篇${res.duplicates.length > 0 ? `（折疊 ${res.duplicates.length} 副本）` : ''}`;
    }

    const heldPeeks = [];
    for (const a of res.alerts) {
      heldPeeks.push(`<div class="pk-row"><span>PMID ${escapeHtml(a.pmid)} · ${escapeHtml(truncate(a.title, 16))}</span><strong>${escapeHtml(a.reason)}</strong></div>`);
    }
    for (const p of res.pending) {
      heldPeeks.push(`<div class="pk-row"><span>#${p.globalIndex} ${escapeHtml(truncate(p.title || '（無標題）', 18))}</span><strong>${escapeHtml(p.reason)}</strong></div>`);
    }
    for (const g of res.conflictGroups) {
      heldPeeks.push(`<div class="pk-row"><span>#${g.recordIndices.join('、#')} 同 PMID ${escapeHtml(g.pmid)}</span><strong>${escapeHtml(g.diffLabel)}</strong></div>`);
    }

    const heldCardHtml = res.heldCount > 0
      ? `
        <div class="g-item danger">
          <div class="g-top"><span class="g-label">撤稿／更正／缺件警示（已隔離）</span><span class="g-count">${res.heldCount} 筆</span></div>
          <div class="g-desc">不混進正常清單，需人工核對才算全部完成</div>
          <div class="danger-peeks">${heldPeeks.join('')}</div>
        </div>
      `
      : `
        <div class="g-item ok-muted">
          <div class="g-top"><span class="g-label">撤稿／更正／缺件警示</span><span class="g-count" style="color:var(--primary)">0 筆</span></div>
          <div class="g-desc">本批未檢出標記撤稿、勘誤、缺 PMID 或欄位衝突</div>
        </div>
      `;

    const allActionable = [...res.zoneA, ...res.zoneB];
    els.gateStack.innerHTML = `
      <div class="g-item">
        <div class="g-top"><span class="g-label">隨機試驗／臨床指引</span><span class="g-count">${res.zoneA.length} 篇</span></div>
        <div class="g-desc">附完整摘要，優先放進右側交辦包</div>
        ${res.zoneA.length > 0 ? `<button type="button" class="g-toggle" data-exp="zoneA">${state.expanded.zoneA ? '收合標題 ▴' : `展開看 ${res.zoneA.length} 篇標題 ▸`}</button>` : ''}
        <div class="g-expand" ${state.expanded.zoneA ? '' : 'hidden'}>${renderMiniList(res.zoneA)}</div>
      </div>

      <div class="g-item warn">
        <div class="g-top"><span class="g-label">無摘要（已鎖成僅列書目）</span><span class="g-count">${res.bibOnlyCount} 篇</span></div>
        <div class="g-desc">交辦包明文要求 AI 不得只看標題推論結論</div>
        ${res.bibOnlyCount > 0 ? `<button type="button" class="g-toggle" data-exp="bibOnly">${state.expanded.bibOnly ? '收合標題 ▴' : `展開看 ${res.bibOnlyCount} 篇標題 ▸`}</button>` : ''}
        <div class="g-expand" ${state.expanded.bibOnly ? '' : 'hidden'}>${renderMiniList(res.bibOnlyRecords)}</div>
      </div>

      ${heldCardHtml}

      <div class="g-other">
        <span>另有 <strong>${res.zoneB.length} 篇</strong>一般研究與剛入庫新文${res.duplicates.length > 0 ? ` · 折疊 ${res.duplicates.length} 副本` : ''}</span>
        <button type="button" class="g-toggle" style="margin:0" data-exp="all">${state.expanded.all ? '收合清單 ▴' : `全部 ${allActionable.length} 篇 ▸`}</button>
      </div>
      <div class="g-expand" style="border-top:1px solid var(--border);margin-top:0" ${state.expanded.all ? '' : 'hidden'}>${renderMiniList(allActionable)}</div>
    `;
  }

  function renderZone3(res, pack) {
    els.segWrap.innerHTML = Object.values(TASK_PRESETS)
      .map(
        (p) =>
          `<button type="button" class="seg-btn ${state.taskKey === p.key ? 'active' : ''}" data-task="${p.key}">${escapeHtml(p.label)}</button>`
      )
      .join('');

    const preset = TASK_PRESETS[state.taskKey] || TASK_PRESETS.morning;
    const topicSuffix = res.sourceMeta.kind === 'live'
      ? `（${res.sourceMeta.topicLabel || 'PubMed'} · 近 ${res.sourceMeta.dateWindowDays} 天）`
      : res.sourceMeta.kind === 'demo'
      ? '（教學驗證範例）'
      : '（本機匯入檔）';

    els.briefTitle.textContent = `${preset.docTitle}${topicSuffix}`;
    els.briefSize.textContent = pack.isLong
      ? `約 ${pack.packChars.toLocaleString()} 字元（偏長，建議分批貼）`
      : `約 ${pack.packChars.toLocaleString()} 字元`;
    els.briefSize.className = pack.isLong ? 'brief-size long' : 'brief-size';
    els.btnToggleRaw.textContent = state.showFullPack ? '收合全文 ▴' : '展開全文 ▸';

    const includeZoneBAbstracts = res.zoneA.length === 0 && res.zoneB.length <= 10;

    els.briefRows.innerHTML = `
      <div class="b-row">
        <div class="b-row-t">重點摘要區（${res.zoneA.length} 篇隨機試驗／指引）</div>
        <div class="b-row-d">${res.zoneA.length > 0 ? '已附完整摘要正文與 PubMed 類型標籤，要求 AI 每篇限 3 行重點並附原文依據。' : '本批尚無標記為隨機試驗／指引之篇目（近期剛入庫新文常尚未標完類型）。'}</div>
      </div>
      <div class="b-row">
        <div class="b-row-t ${res.bibOnlyCount > 0 ? 'warn' : ''}">一般清單與無摘要鎖定（${res.zoneB.length} 篇一般新文 · 共 ${res.bibOnlyCount} 篇無摘要）</div>
        <div class="b-row-d">${includeZoneBAbstracts ? '已附摘要正文' : '僅列標題、年份與入庫狀態避免爆字數'}；無摘要條目明文鎖定不得推論結果。</div>
      </div>
      <div class="b-row">
        <div class="b-row-t ${res.heldCount > 0 ? 'danger' : ''}">獨立核對區（${res.heldCount} 筆撤稿／更正／缺件／衝突）</div>
        <div class="b-row-d">${res.heldCount > 0 ? '單獨附於文末提醒人工確認，不計入本次已完成篇數。' : '本批無撤稿、缺件或衝突紀錄。'}</div>
      </div>
    `;

    els.rawPreview.hidden = !state.showFullPack;
    if (state.showFullPack) {
      els.rawPreview.textContent = pack.text;
    }

    if (res.truncatedCount > 0) {
      els.truncNote.hidden = false;
      els.truncNote.textContent = `提醒：PubMed 共命中 ${res.pubmedCount} 篇，本次取回最新 ${res.totalInput} 篇，其餘 ${res.truncatedCount} 篇未納入分流（已寫進交辦包開頭）。`;
    } else {
      els.truncNote.hidden = true;
    }

    const canExport = res.totalInput > 0;
    els.btnCopy.disabled = !canExport;
    els.btnDownload.disabled = !canExport;
  }

  function render() {
    renderZone1();
    renderStatePanel();
    if (state.triage && state.pack) {
      renderZone2(state.triage);
      renderZone3(state.triage, state.pack);
    }
  }

  function openModal(title, bodyHtml, onReady) {
    els.modalTitle.textContent = title;
    els.modalBody.innerHTML = bodyHtml;
    els.modalBackdrop.hidden = false;
    if (typeof onReady === 'function') onReady();
  }

  function closeModal() {
    els.modalBackdrop.hidden = true;
    els.modalBody.innerHTML = '';
  }

  // Event bindings
  els.chipsWrap.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-topic]');
    if (!btn) return;
    const topic = getPresetTopic(btn.dataset.topic);
    state.topicId = topic.id;
    state.customQuery = topic.query;
    state.isCustomEdited = false;
    els.queryHint.textContent = '已切換預設藥師主題，按下「查最新文獻」才會連線 PubMed。';
    els.queryHint.className = 'query-hint';
    renderZone1();
  });

  els.windowSelect.addEventListener('change', (e) => {
    state.days = Number(e.target.value) === 30 ? 30 : 14;
    renderZone1();
  });

  els.btnFetch.addEventListener('click', () => runLiveFetch(null));

  els.btnToggleQuery.addEventListener('click', () => {
    state.queryDrawerOpen = !state.queryDrawerOpen;
    renderZone1();
  });

  els.queryInput.addEventListener('input', (e) => {
    state.customQuery = e.target.value;
    const preset = getPresetTopic(state.topicId);
    state.isCustomEdited = state.customQuery.trim() !== preset.query.trim();
    const g = checkQueryPrivacy(state.customQuery);
    if (g.blocked) {
      els.queryHint.textContent = g.error;
      els.queryHint.className = 'query-hint warn';
    } else if (g.warning) {
      els.queryHint.textContent = g.warning;
      els.queryHint.className = 'query-hint warn';
    } else {
      els.queryHint.textContent = '可自由調整英文檢索詞後按「查最新文獻」。';
      els.queryHint.className = 'query-hint';
    }
  });

  els.btnBookmark.addEventListener('click', async () => {
    const hash = buildBookmarkHash(state.topicId, state.days);
    const baseUrl = window.location.href.split('#')[0];
    const shareUrl = `${baseUrl}${hash}`;
    const ok = await copyTextWithFallback(shareUrl);
    const orig = '複製追蹤連結';
    els.btnBookmark.textContent = ok
      ? state.isCustomEdited
        ? '已複製預設主題連結（不含自訂字詞）✓'
        : '已複製追蹤連結 ✓'
      : '複製失敗';
    setTimeout(() => {
      els.btnBookmark.textContent = orig;
    }, 2400);
  });

  els.btnImportFile.addEventListener('click', () => els.fileInput.click());
  els.fileInput.addEventListener('change', (e) => {
    handleImportedFiles(e.target.files);
    e.target.value = '';
  });

  for (const evName of ['dragenter', 'dragover']) {
    els.zone1.addEventListener(evName, (e) => {
      e.preventDefault();
      els.zone1.classList.add('drag-over');
    });
  }
  for (const evName of ['dragleave', 'drop']) {
    els.zone1.addEventListener(evName, (e) => {
      e.preventDefault();
      els.zone1.classList.remove('drag-over');
    });
  }
  els.zone1.addEventListener('drop', (e) => {
    if (e.dataTransfer && e.dataTransfer.files) {
      handleImportedFiles(e.dataTransfer.files);
    }
  });

  els.gateStack.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-exp]');
    if (!btn) return;
    const key = btn.dataset.exp;
    state.expanded[key] = !state.expanded[key];
    renderZone2(state.triage);
  });

  els.segWrap.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-task]');
    if (!btn) return;
    state.taskKey = btn.dataset.task;
    if (state.triage) {
      state.pack = buildDispatchPack(state.triage, state.taskKey);
      renderZone3(state.triage, state.pack);
    }
  });

  els.btnToggleRaw.addEventListener('click', () => {
    state.showFullPack = !state.showFullPack;
    if (state.triage && state.pack) renderZone3(state.triage, state.pack);
  });

  els.btnCopy.addEventListener('click', async () => {
    if (!state.pack) return;
    const ok = await copyTextWithFallback(state.pack.text);
    const orig = '複製交辦包（貼入 ChatGPT / Claude / Gemini）';
    els.btnCopy.textContent = ok ? '已複製完整交辦包 ✓' : '複製失敗，請改按右側下載 .md';
    setTimeout(() => {
      els.btnCopy.textContent = orig;
    }, 2400);
  });

  els.btnDownload.addEventListener('click', () => {
    if (!state.pack) return;
    const d = new Date();
    const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
    downloadTextFile(`med-triage-pack-${state.taskKey}-${ymd}.md`, state.pack.text);
  });

  // Single honest boundary + export modal (keeps main UI clean & free of defensive clutter)
  els.btnBoundary.addEventListener('click', () => {
    openModal(
      '資料流向、分區依據與離線備援',
      `
        <p style="margin-top:0"><strong>資料怎麼流動（本工具沒有自己的後端伺服器）：</strong></p>
        <ol style="padding-left:20px">
          <li><strong>打開網頁</strong>：從 GitHub Pages 載入靜態頁面，預設顯示教學示範，開頁與讀追蹤連結均 0 次連線 PubMed。</li>
          <li><strong>按下「查最新文獻」</strong>：你的瀏覽器直接將檢索詞與時間窗送往美國國家醫學圖書館（NCBI PubMed 公開介面）；瀏覽器 CSP 限制不可連往其他外部網域。請僅輸入公開藥名或臨床主題。</li>
          <li><strong>分流與匯入</strong>：解析、去重、隔離撤稿與組裝交辦包全程於本機瀏覽器完成；若你匯入本機 <code>.nbib</code>／<code>.txt</code>，檔案不會離開你的電腦。</li>
          <li><strong>貼入聊天 AI</strong>：按下複製並貼入 ChatGPT／Claude／Gemini 時，該步驟由你自行送往該服務。</li>
        </ol>
        <p><strong>分區規則與誠實邊界：</strong></p>
        <ul style="padding-left:20px">
          <li>「隨機試驗／臨床指引」是依 PubMed <code>Publication Type</code> 精確字串比對（包含 Practice Guideline、Guideline、Randomized Controlled Trial、Systematic Review、Meta-Analysis），用來排閱讀順序，不代表研究品質或 GRADE 評分。</li>
          <li>近 14 天剛入庫 PubMed 的文獻常尚未標完 <code>Publication Type</code>（狀態為 In-Process 或 Publisher），會先列在一般清單，不代表它們不是隨機試驗。</li>
          <li>想從 PubMed 手動匯出檔案做本機合併：在 PubMed 結果頁點 <strong>Save → Format 選 PubMed（.txt）</strong> 或 <strong>Send to → Citation manager（.nbib）</strong>，再拖入本頁步驟 1 即可。</li>
        </ul>
        <div class="modal-actions">
          <button type="button" class="btn-outline" id="open-paste-from-help">直接貼上 PubMed 標籤文字</button>
          <button type="button" class="btn-primary" style="flex:0 0 auto;padding:8px 18px" id="help-close">知道了</button>
        </div>
      `,
      () => {
        document.getElementById('help-close').addEventListener('click', closeModal);
        document.getElementById('open-paste-from-help').addEventListener('click', openPasteModal);
      }
    );
  });

  function openPasteModal() {
    openModal(
      '直接貼上 PubMed 標籤文字（.nbib / PubMed .txt）',
      `
        <p style="margin-top:0">把 PubMed 匯出的標籤文字（以 <code>PMID-</code>、<code>TI  -</code> 等開頭）貼在下方，全程在本機解析。</p>
        <textarea id="paste-textarea" class="paste-area" placeholder="PMID- 33567185&#10;DP  - 2021 Mar 18&#10;TI  - ..."></textarea>
        <div class="modal-actions">
          <button type="button" class="btn-outline" id="paste-cancel">取消</button>
          <button type="button" class="btn-primary" style="flex:0 0 auto;padding:8px 18px" id="paste-submit">本機解析並分流</button>
        </div>
      `,
      () => {
        document.getElementById('paste-cancel').addEventListener('click', closeModal);
        document.getElementById('paste-submit').addEventListener('click', () => {
          const val = document.getElementById('paste-textarea').value;
          closeModal();
          processLocalFiles([{ name: 'pasted_pubmed.txt', text: val }]);
        });
      }
    );
  }

  els.btnQc.addEventListener('click', () => {
    openModal(
      '演講延伸範本：P13 配對對照 QC 考題',
      `
        <p style="margin-top:0">交辦整批新文獻前，先用兩篇你已知結論差異的公開摘要測試聊天 AI 是否會混淆終點或看標題腦補。</p>
        <pre>${escapeHtml(P13_QC_TEMPLATE)}</pre>
        <div class="modal-actions">
          <button type="button" class="btn-outline" id="qc-close">關閉</button>
          <button type="button" class="btn-primary" style="flex:0 0 auto;padding:8px 18px" id="qc-copy">複製 P13 QC 範本</button>
        </div>
      `,
      () => {
        document.getElementById('qc-close').addEventListener('click', closeModal);
        document.getElementById('qc-copy').addEventListener('click', async (e) => {
          const ok = await copyTextWithFallback(P13_QC_TEMPLATE);
          e.target.textContent = ok ? '已複製 ✓' : '複製失敗';
        });
      }
    );
  });

  els.modalClose.addEventListener('click', closeModal);
  els.modalBackdrop.addEventListener('click', (e) => {
    if (e.target === els.modalBackdrop) closeModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !els.modalBackdrop.hidden) closeModal();
  });

  // Initial state: 0 network calls on page load!
  // If stage hook #simulate=... is present in hash, show the deterministic red hard-gate immediately.
  if (hashInit.simulate && !isOfflineBuild && typeof window.__fetchPubMedRecent === 'function') {
    runLiveFetch(hashInit.simulate);
  } else {
    loadDemoData();
  }
}
