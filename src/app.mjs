// Browser UI controller for med-info-triage-kit (100% offline, zero network calls)

import { triageFiles } from './triage.mjs';
import { TASK_PRESETS, buildDispatchPack, P13_QC_TEMPLATE } from './dispatch.mjs';
import { DEMO_FILENAME, DEMO_NBIB_TEXT } from './samples.mjs';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function truncate(str, maxLen = 110) {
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
      // Fall through to legacy execCommand for restricted offline file:// contexts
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
  const state = {
    isDemo: true,
    files: [{ name: DEMO_FILENAME, text: DEMO_NBIB_TEXT }],
    activeTab: 'actionable',
    taskKey: 'morning',
    result: null,
    pack: null,
  };

  const els = {
    importBar: document.getElementById('import-bar'),
    fileInput: document.getElementById('file-input'),
    btnChooseFile: document.getElementById('btn-choose-file'),
    btnDemo: document.getElementById('btn-demo'),
    btnPasteOpen: document.getElementById('btn-paste-open'),
    errorBanner: document.getElementById('error-banner'),
    metricsBar: document.getElementById('metrics-bar'),
    tabsWrap: document.getElementById('tabs-wrap'),
    listBody: document.getElementById('list-body'),
    holdSummary: document.getElementById('hold-summary'),
    segWrap: document.getElementById('seg-wrap'),
    docPreview: document.getElementById('doc-preview'),
    btnCopy: document.getElementById('btn-copy'),
    btnDownload: document.getElementById('btn-download'),
    stripStat: document.getElementById('strip-stat'),
    modalBackdrop: document.getElementById('modal-backdrop'),
    modalTitle: document.getElementById('modal-title'),
    modalBody: document.getElementById('modal-body'),
    modalClose: document.getElementById('modal-close'),
    btnHelp: document.getElementById('btn-help'),
    btnQc: document.getElementById('btn-qc'),
  };

  function recompute() {
    state.result = triageFiles(state.files);
    state.pack = buildDispatchPack(state.result, state.taskKey);
    render();
  }

  function renderErrors(res) {
    if (res.parseErrors.length === 0) {
      els.errorBanner.hidden = true;
      els.errorBanner.innerHTML = '';
      return;
    }
    const items = res.parseErrors
      .map((e) => `<li><strong>${escapeHtml(e.sourceFile)}</strong>：${escapeHtml(e.reason)}</li>`)
      .join('');
    els.errorBanner.hidden = false;
    els.errorBanner.innerHTML = `<strong>無法解析部分檔案（已拒絕計入成功）</strong><ul>${items}</ul>`;
  }

  function renderMetrics(res) {
    const statusHtml = res.isFullyComplete
      ? `<div class="batch-status complete"><span class="dot ok"></span>本批無待補或衝突紀錄</div>`
      : res.totalInput === 0 && res.parseErrors.length > 0
      ? `<div class="batch-status incomplete"><span class="dot danger"></span>匯入檔案解析失敗，請確認格式</div>`
      : `<div class="batch-status incomplete"><span class="dot danger"></span>尚有 ${res.heldCount} 筆待補／衝突${res.parseErrors.length > 0 ? `與 ${res.parseErrors.length} 份解析失敗檔` : ''}，未達全部完成</div>`;

    const bibSub = res.bibOnlyCount > 0 ? `<span class="sub">（含僅書目 ${res.bibOnlyCount}）</span>` : '';

    els.metricsBar.innerHTML = `
      <div class="metric-group">
        <div class="metric"><span class="k">輸入總數</span><span class="v">${res.totalInput}</span></div>
        <span class="metric-sep">＝</span>
        <div class="metric"><span class="k">折疊副本</span><span class="v">${res.duplicates.length}</span></div>
        <span class="metric-sep">＋</span>
        <div class="metric"><span class="k">可交辦</span><span class="v">${res.actionable.length}</span>${bibSub}</div>
        <span class="metric-sep">＋</span>
        <div class="metric ${res.heldCount > 0 ? 'is-danger' : ''}"><span class="k">待補／衝突</span><span class="v">${res.heldCount}</span></div>
      </div>
      ${statusHtml}
    `;
  }

  function renderTabs(res) {
    const tabs = [
      { key: 'actionable', label: `可交辦 ${res.actionable.length}`, alert: false },
      { key: 'duplicates', label: `重複 ${res.duplicates.length}`, alert: false },
      { key: 'held', label: `待補／衝突 ${res.heldCount}`, alert: res.heldCount > 0 },
    ];
    els.tabsWrap.innerHTML = tabs
      .map(
        (t) =>
          `<button type="button" class="tab ${state.activeTab === t.key ? 'active' : ''} ${t.alert ? 'has-alert' : ''}" data-tab="${t.key}">${escapeHtml(t.label)}</button>`
      )
      .join('');
  }

  function renderLeftList(res) {
    if (state.activeTab === 'actionable') {
      if (res.actionable.length === 0) {
        els.listBody.innerHTML = `<div class="empty-state">目前沒有可交辦文獻。請檢查待補／衝突或匯入有效的 PubMed 檔。</div>`;
      } else {
        els.listBody.innerHTML = res.actionable
          .map((rec) => {
            const dupText =
              rec.foldedCopyIndices.length > 0
                ? ` · 折疊副本 ${rec.foldedCopyIndices.map((n) => `#${n}`).join('、')}`
                : '';
            const absTag = rec.bibOnly
              ? `<span class="flag-bib">僅書目（無摘要・禁止推論結果）</span>`
              : `<span>含摘要${escapeHtml(dupText)}</span>`;
            return `
              <div class="row">
                <div class="row-title">${escapeHtml(rec.title)}</div>
                <div class="row-meta">
                  <span class="mono">PMID ${escapeHtml(rec.pmid)}</span>
                  ${rec.journal ? `<span>${escapeHtml(rec.journal)}${rec.year ? ` ${escapeHtml(rec.year)}` : ''}</span>` : ''}
                  ${absTag}
                </div>
              </div>
            `;
          })
          .join('');
      }
    } else if (state.activeTab === 'duplicates') {
      if (res.duplicates.length === 0) {
        els.listBody.innerHTML = `<div class="empty-state">本批沒有重複的完全相同副本。</div>`;
      } else {
        els.listBody.innerHTML = res.duplicates
          .map(
            (dup) => `
              <div class="row">
                <div class="row-title">${escapeHtml(dup.title)}</div>
                <div class="row-meta">
                  <span class="mono">PMID ${escapeHtml(dup.pmid)}</span>
                  <span>原始列 #${dup.globalIndex}（${escapeHtml(dup.sourceFile)}）→ 已折疊至 #${dup.keptGlobalIndex}</span>
                </div>
              </div>
            `
          )
          .join('');
      }
    } else {
      if (res.heldCount === 0) {
        els.listBody.innerHTML = `<div class="empty-state">本批沒有缺件或衝突紀錄。</div>`;
      } else {
        const parts = [];
        for (const item of res.pending) {
          parts.push(`
            <div class="row">
              <div class="row-title">#${item.globalIndex} ${escapeHtml(item.title || '（無標題）')}</div>
              <div class="row-meta">
                <span>${escapeHtml(item.sourceFile)}</span>
                <span class="flag-danger">${escapeHtml(item.reason)}</span>
              </div>
            </div>
          `);
        }
        for (const grp of res.conflictGroups) {
          const idxStr = grp.recordIndices.map((n) => `#${n}`).join('、');
          const subLines = grp.records
            .map((r) => `<div>#${r.globalIndex}（${escapeHtml(r.sourceFile)}）：${escapeHtml(r.title || '（無標題）')}</div>`)
            .join('');
          parts.push(`
            <div class="row">
              <div class="row-title">紀錄 ${idxStr} 同 PMID ${escapeHtml(grp.pmid)} 衝突</div>
              <div class="row-meta"><span class="flag-danger">${escapeHtml(grp.diffLabel)} · 待人工確認，不自動覆蓋</span></div>
              <div style="margin-top:5px;font-size:12px;color:#5a261d">${subLines}</div>
            </div>
          `);
        }
        els.listBody.innerHTML = parts.join('');
      }
    }

    if (res.heldCount > 0 && state.activeTab !== 'held') {
      const rows = [];
      for (const item of res.pending) {
        rows.push(
          `<div class="hold-row"><span>#${item.globalIndex} ${escapeHtml(truncate(item.title || '（無標題）', 22))}</span><span class="reason">${escapeHtml(item.reason)}</span></div>`
        );
      }
      for (const grp of res.conflictGroups) {
        const idxStr = grp.recordIndices.map((n) => `#${n}`).join('、');
        rows.push(
          `<div class="hold-row"><span>${idxStr} 同 PMID ${escapeHtml(grp.pmid)}（${escapeHtml(grp.diffLabel)}）</span><span class="reason">欄位衝突 · 人工確認</span></div>`
        );
      }
      els.holdSummary.hidden = false;
      els.holdSummary.innerHTML = `
        <div class="hold-head">已隔離・不進入交辦主清單（${res.heldCount} 筆紀錄）</div>
        ${rows.join('')}
      `;
    } else {
      els.holdSummary.hidden = true;
      els.holdSummary.innerHTML = '';
    }
  }

  function renderRightPreview(res, pack) {
    const preset = TASK_PRESETS[state.taskKey] || TASK_PRESETS.morning;

    els.segWrap.innerHTML = Object.values(TASK_PRESETS)
      .map(
        (p) =>
          `<button type="button" class="seg-btn ${state.taskKey === p.key ? 'active' : ''}" data-task="${p.key}">${escapeHtml(p.label)}</button>`
      )
      .join('');

    const actionableLis =
      res.actionable.length === 0
        ? `<li>（尚無可交辦文獻）</li>`
        : res.actionable
            .map((rec) => {
              const meta = [rec.journal, rec.year].filter(Boolean).join(' ');
              if (rec.bibOnly) {
                return `<li class="warn-line">[PMID ${escapeHtml(rec.pmid)}] ${escapeHtml(rec.title)}${meta ? `（${escapeHtml(meta)}）` : ''}：僅書目（無摘要，補回前不推論結果）</li>`;
              }
              return `<li>[PMID ${escapeHtml(rec.pmid)}] ${escapeHtml(rec.title)}${meta ? `（${escapeHtml(meta)}）` : ''}<span class="abs-snippet">附原始摘要正文（${rec.abstract.length} 字元）：${escapeHtml(truncate(rec.abstract, 58))}</span></li>`;
            })
            .join('');

    let heldHtml = '';
    if (res.heldCount > 0) {
      const heldLis = [];
      for (const item of res.pending) {
        heldLis.push(`<li>紀錄 #${item.globalIndex}：${escapeHtml(item.reason)}（未納入上方主清單）</li>`);
      }
      for (const grp of res.conflictGroups) {
        const idxStr = grp.recordIndices.map((n) => `#${n}`).join('、');
        heldLis.push(
          `<li>紀錄 ${idxStr}：PMID ${escapeHtml(grp.pmid)} ${escapeHtml(grp.diffLabel)}（待人工確認，不自動覆蓋）</li>`
        );
      }
      heldHtml = `
        <div class="danger-sec">二、獨立待補／衝突清單（${res.heldCount} 筆紀錄，請另行核對）</div>
        <ul class="danger-list">${heldLis.join('')}</ul>
      `;
    }

    els.docPreview.innerHTML = `
      <h3>${escapeHtml(preset.docTitle)}</h3>
      <p><strong>任務：</strong>${escapeHtml(preset.objective)}<br>
      <strong>規則：</strong>缺值留白不補零；「僅書目」不得推論結論；待補項不計入已完成。</p>
      <div class="sec">一、可交辦文獻（${res.actionable.length} 筆${res.duplicates.length > 0 ? `，已去重 ${res.duplicates.length} 筆` : ''}${res.totalStrippedTags > 0 ? `，已濾除 ${res.totalStrippedTags} 個冗餘機讀欄位` : ''}）</div>
      <ul>${actionableLis}</ul>
      ${heldHtml}
    `;

    const hasContent = res.totalInput > 0;
    els.btnCopy.disabled = !hasContent;
    els.btnDownload.disabled = !hasContent;
    els.stripStat.textContent =
      res.totalInput > 0
        ? `原始輸入 ${res.totalRawChars.toLocaleString()} 字元 → 交辦包 ${pack.packChars.toLocaleString()} 字元（濾除 ${res.totalStrippedTags} 個機讀標籤）`
        : '請匯入 PubMed .nbib 或 .txt 檔案';
  }

  function render() {
    els.btnDemo.textContent = state.isDemo ? '已載入公開範例（8 筆）' : '重載公開範例';
    renderErrors(state.result);
    renderMetrics(state.result);
    renderTabs(state.result);
    renderLeftList(state.result);
    renderRightPreview(state.result, state.pack);
  }

  async function handleFiles(fileList) {
    const arr = Array.from(fileList || []);
    if (arr.length === 0) return;
    const loaded = [];
    for (const file of arr) {
      const text = await file.text();
      loaded.push({ name: file.name, text });
    }
    state.files = loaded;
    state.isDemo = false;
    state.activeTab = 'actionable';
    recompute();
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

  els.btnChooseFile.addEventListener('click', () => els.fileInput.click());
  els.fileInput.addEventListener('change', (e) => {
    handleFiles(e.target.files);
    e.target.value = '';
  });

  els.btnDemo.addEventListener('click', () => {
    state.files = [{ name: DEMO_FILENAME, text: DEMO_NBIB_TEXT }];
    state.isDemo = true;
    state.activeTab = 'actionable';
    recompute();
  });

  for (const evName of ['dragenter', 'dragover']) {
    els.importBar.addEventListener(evName, (e) => {
      e.preventDefault();
      els.importBar.classList.add('drag-over');
    });
  }
  for (const evName of ['dragleave', 'drop']) {
    els.importBar.addEventListener(evName, (e) => {
      e.preventDefault();
      els.importBar.classList.remove('drag-over');
    });
  }
  els.importBar.addEventListener('drop', (e) => {
    if (e.dataTransfer && e.dataTransfer.files) {
      handleFiles(e.dataTransfer.files);
    }
  });

  els.tabsWrap.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-tab]');
    if (!btn) return;
    state.activeTab = btn.dataset.tab;
    render();
  });

  els.segWrap.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-task]');
    if (!btn) return;
    state.taskKey = btn.dataset.task;
    state.pack = buildDispatchPack(state.result, state.taskKey);
    renderRightPreview(state.result, state.pack);
  });

  els.btnCopy.addEventListener('click', async () => {
    if (!state.pack) return;
    const ok = await copyTextWithFallback(state.pack.text);
    const orig = '複製交辦包（可直接貼入 ChatGPT / Claude / Gemini）';
    els.btnCopy.textContent = ok ? '已複製完整交辦包 ✓（可直接貼進聊天 AI）' : '複製失敗，請改按右側下載 .md';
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

  els.btnPasteOpen.addEventListener('click', () => {
    openModal(
      '直接貼上 PubMed 標籤文字（.nbib / PubMed .txt）',
      `
        <p style="margin-top:0">若暫時不方便存檔，可直接把從 PubMed 匯出的標籤文字（以 <code>PMID-</code>、<code>TI  -</code> 等開頭）貼在下方解析。</p>
        <textarea id="paste-textarea" class="paste-area" placeholder="PMID- 33567185&#10;DP  - 2021 Mar 18&#10;TI  - ..."></textarea>
        <div class="modal-actions">
          <button type="button" class="btn-outline" id="paste-cancel">取消</button>
          <button type="button" class="btn-primary" style="flex:0 0 auto;padding:8px 18px" id="paste-submit">解析並分流</button>
        </div>
      `,
      () => {
        document.getElementById('paste-cancel').addEventListener('click', closeModal);
        document.getElementById('paste-submit').addEventListener('click', () => {
          const val = document.getElementById('paste-textarea').value;
          state.files = [{ name: 'pasted_pubmed.txt', text: val }];
          state.isDemo = false;
          state.activeTab = 'actionable';
          closeModal();
          recompute();
        });
      }
    );
  });

  els.btnHelp.addEventListener('click', () => {
    openModal(
      '怎麼從 PubMed 匯出檔案＆本工具邊界說明',
      `
        <p style="margin-top:0"><strong>3 步從 PubMed 匯出：</strong></p>
        <ol style="padding-left:20px;line-height:1.75">
          <li>在 PubMed 查完文獻後，點選結果列上方的 <strong>Save</strong>。</li>
          <li><strong>Selection</strong> 選你要的筆數（例如 All results on this page），<strong>Format</strong> 選 <strong>PubMed</strong>（存成 <code>.txt</code>）或按 <strong>Send to → Citation manager</strong>（存成 <code>.nbib</code>）。</li>
          <li>把一份或多份 <code>.nbib</code>／<code>.txt</code> 直接拖進本頁「步驟 1」即可完成去重、隔離缺件並組出交辦包。</li>
        </ol>
        <p><strong>為什麼不直接把檔案丟進聊天 AI？</strong><br>
        去重、總筆數守恆、抓缺 PMID 與偵測同 PMID 欄位衝突屬於確定性規則，交給本機程式硬算可避免漏數或覆蓋；濾除冗餘機讀標籤後再交給 AI 讀懂臨床意義，更省額度也更穩。</p>
        <p><strong>工具能力邊界（離線誠實聲明）：</strong></p>
        <ul style="padding-left:20px;line-height:1.7">
          <li>本頁僅驗證 PMID 為正整數格式（標註「格式符合」），離線狀態無法連線 NCBI 核對該 PMID 是否真實存在或驗證 AI 後續回覆的臨床主張。</li>
          <li>本頁全程於你的瀏覽器本機運算、無任何後端或網路請求；按下「複製交辦包」後，若自行貼入外部聊天 AI，該步驟屬你的外部送出，請依院內規範僅處理公開文獻。</li>
        </ul>
      `
    );
  });

  els.btnQc.addEventListener('click', () => {
    openModal(
      '演講延伸範本：P13 配對對照 QC 考題',
      `
        <p style="margin-top:0">交辦整批新文獻前，可先用兩篇你已知結論差異的公開摘要測試聊天 AI 是否會混淆檢驗指標與臨床結局、或看標題腦補。</p>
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

  recompute();
}
