// Traditional Chinese clinical pharmacy AI dispatch pack builder & P13 QC template
// Carries full provenance (source, query, date window, truncation, PT basis) and isolates alerts/pending/conflicts.

export const TASK_PRESETS = {
  morning: {
    key: 'morning',
    label: '晨會新知',
    docTitle: '藥局晨會新知交辦包',
    objective: '優先整理「重點摘要區」的臨床結局與實務影響，每篇限 3 行重點並附 PMID 與摘要原文依據；再從「一般清單」挑出可能值得追蹤的標題。',
    outputFormat: '請分為【必讀重點】與【值得留意的標題】兩區，每篇包含：(1) 臨床結論一句話、(2) 主要數字與研究設計、(3) 來源 PMID 與依據句。',
  },
  safety: {
    key: 'safety',
    label: '藥品安全',
    docTitle: '藥品安全與交互作用檢核交辦包',
    objective: '優先抓出不良反應、交互作用、劑量調整與禁用族群，清楚區分隨機試驗、觀察研究與病例報告。',
    outputFormat: '請逐篇列出：(1) 安全訊號或交互作用、(2) 發生率或風險比（原文未寫留白）、(3) 對藥師調劑／衛教的具體影響、(4) 來源 PMID。',
  },
  guideline: {
    key: 'guideline',
    label: '指引對照',
    docTitle: '臨床指引對照與用藥變動交辦包',
    objective: '逐篇評估是否改變現行臨床常規用藥決策，寫明適用族群、主要結局與解讀限制。',
    outputFormat: '請逐篇列出：(1) 可能改變或強化哪項臨床做法、(2) 適用條件與研究限制、(3) 尚缺資訊、(4) 來源 PMID。',
  },
};

export const FIXED_GUARDRAILS = [
  '分區僅依 PubMed 文獻類型標籤排閱讀順序，不代表實證品質或 GRADE 評分；剛入庫新文常尚未標完類型。',
  '數字缺值保持空白或寫「摘要未載明」，禁止補零或自行推估。',
  '標記「無摘要・僅列書目」的條目禁止從標題推論研究結果或臨床建議。',
  '「獨立核對區」的撤稿、更正、缺件或衝突紀錄尚未人工確認，禁止混入已完成摘要。',
];

export const P13_QC_TEMPLATE = `# AI 摘要品質抽查題（P13 配對對照測試範本）

用途：交辦整批新文獻前，先丟兩篇你已知結論差異的公開試驗摘要（例如 OCLA vs COGENT），測試聊天 AI 會不會混淆檢驗指標與臨床結局、或看標題腦補。

---
以下提供兩篇關於 clopidogrel 併用 omeprazole 的公開研究摘要，請只根據貼上的文字回答：
1. 兩篇各自測量的主要終點是什麼？哪一篇看檢驗指標，哪一篇看實際臨床事件？
2. 兩篇在心血管事件上的估計值與信賴區間為何？若有提前終止或樣本數限制請直接指出。
3. 摘要未提到的數字請寫「原文未載明」，不要用記憶補寫。

【文獻 A】（貼上第一篇摘要與 PMID）
【文獻 B】（貼上第二篇摘要與 PMID）
---`;

function formatSourceHeader(result) {
  const meta = result.sourceMeta || { kind: 'file' };
  if (meta.kind === 'demo') {
    return `【示範資料（教學驗證範例・尚未連線，${meta.captureDate || '2026-12-11'}）— 含教學用撤稿／更正／缺件樣本，非即時 PubMed 監視結果】`;
  }
  if (meta.kind === 'live') {
    const trunc = result.truncatedCount > 0
      ? `（PubMed 命中 ${result.pubmedCount} 篇，本次取回前 ${result.totalInput} 篇，其餘 ${result.truncatedCount} 篇未分流）`
      : `（PubMed 命中 ${result.pubmedCount} 篇，全數取回）`;
    const timeStr = meta.fetchedAt ? meta.fetchedAt.replace('T', ' ').slice(0, 19) + ' UTC' : '';
    return `【公開 PubMed 即時查詢｜近 ${meta.dateWindowDays} 天入庫（CRDT）｜${timeStr}】${trunc}\n檢索式：${meta.query}${meta.queryTranslation && meta.queryTranslation !== meta.query ? `\nPubMed 解讀：${meta.queryTranslation}` : ''}`;
  }
  return `【本機匯入檔案】${result.fileNames.join('、')}`;
}

export function buildDispatchPack(result, taskKey = 'morning') {
  const preset = TASK_PRESETS[taskKey] || TASK_PRESETS.morning;
  const lines = [];

  lines.push(`# ${preset.docTitle}`);
  lines.push('');
  lines.push(formatSourceHeader(result));
  lines.push('');
  lines.push(`【任務】${preset.objective}`);
  lines.push(`【輸出格式】${preset.outputFormat}`);
  lines.push('【固定護欄】');
  for (const rule of FIXED_GUARDRAILS) {
    lines.push(`- ${rule}`);
  }
  lines.push('');

  lines.push(
    `【本機分流帳目】輸入 ${result.totalInput} 篇 ＝ 副本折疊 ${result.duplicates.length} ＋ 隨機試驗／指引 ${result.zoneA.length} ＋ 一般與新文 ${result.zoneB.length}（可交辦內含無摘要 ${result.bibOnlyCount}）＋ 撤稿／待補／衝突 ${result.heldCount}`
  );
  if (result.heldCount > 0) {
    lines.push(`批次狀態：尚有 ${result.heldCount} 筆待人工核對，未達全部完成。`);
  }
  lines.push('');

  // Decide whether Zone B should also include full abstracts (for small imported .nbib sets without Zone A hits)
  const includeZoneBAbstracts = result.zoneA.length === 0 && result.zoneB.length <= 10;

  // Section 1: Zone A (RCT / Guideline / SR / MA) with full abstracts
  lines.push(`## 一、重點摘要區：隨機試驗／臨床指引（${result.zoneA.length} 篇，附完整摘要）`);
  lines.push('');
  if (result.zoneA.length === 0) {
    lines.push('（本批尚無標記為隨機試驗／臨床指引／統合分析之條目；近期剛入庫新文常尚未完成類型標註，請參考下方第二節。）');
    lines.push('');
  } else {
    result.zoneA.forEach((rec, i) => {
      const metaBits = [rec.journal, rec.year].filter(Boolean).join(' ');
      const ptNote = rec.matchedPts.length > 0 ? `｜類型：${rec.matchedPts.join(' / ')}` : '';
      const bibTag = rec.bibOnly ? ' [無摘要・僅列書目]' : '';
      lines.push(`### ${i + 1}. [PMID ${rec.pmid}] ${rec.title}${bibTag}`);
      lines.push(`出處：${metaBits || '未載明'}${ptNote}${rec.stat ? `｜狀態：${rec.stat}` : ''}`);
      if (rec.bibOnly) {
        lines.push('摘要：[無摘要・僅列書目，補回摘要前禁止推論研究結果或臨床建議]');
      } else {
        lines.push('摘要正文：');
        lines.push(rec.abstract);
      }
      lines.push('');
    });
  }

  // Section 2: Zone B (Other & freshly entered papers)
  lines.push(
    `## 二、一般研究與剛入庫新文（${result.zoneB.length} 篇${includeZoneBAbstracts ? '，附摘要' : '，僅列標題與書目避免爆字數'}）`
  );
  lines.push('');
  if (result.zoneB.length === 0) {
    lines.push('（無）');
    lines.push('');
  } else {
    result.zoneB.forEach((rec, i) => {
      const metaBits = [rec.journal, rec.year].filter(Boolean).join(' ');
      const statNote = rec.stat ? `｜${rec.stat}` : '';
      const bibFlag = rec.bibOnly ? '｜[無摘要・禁止推論結果]' : '';
      lines.push(`${i + 1}. [PMID ${rec.pmid}] ${rec.title}（${metaBits || '未載明'}${statNote}${bibFlag}）`);
      if (includeZoneBAbstracts && !rec.bibOnly) {
        lines.push(`   摘要：${rec.abstract}`);
      }
    });
    lines.push('');
  }

  // Section 3: Isolated alerts, pending, conflicts (NEVER mixed into completed items)
  if (result.heldCount > 0) {
    lines.push(`## 三、獨立核對區：撤稿／更正／缺件／衝突（${result.heldCount} 筆，未計入已完成）`);
    lines.push('');
    for (const a of result.alerts) {
      lines.push(`- [PMID ${a.pmid}] ${a.reason}｜${a.title}`);
    }
    for (const p of result.pending) {
      lines.push(`- 紀錄 #${p.globalIndex}（${p.sourceFile}）：${p.reason}｜${p.title || '（無標題）'}`);
    }
    for (const g of result.conflictGroups) {
      lines.push(`- 紀錄 ${g.recordIndices.map((n) => `#${n}`).join('、')}：同 PMID ${g.pmid}（${g.diffLabel}，待人工確認、未自動覆蓋）`);
    }
    lines.push('');
  }

  const text = lines.join('\n');
  return {
    taskKey: preset.key,
    docTitle: preset.docTitle,
    text,
    packChars: text.length,
    isLong: text.length > 25000,
    rawChars: result.totalRawChars,
    strippedTagsCount: result.totalStrippedTags,
  };
}
