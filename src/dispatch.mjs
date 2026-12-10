// Traditional Chinese clinical pharmacy AI dispatch pack builder & P13 QC template

export const TASK_PRESETS = {
  morning: {
    key: 'morning',
    label: '晨會新文獻',
    docTitle: '藥局晨會新文獻分流交辦包',
    objective: '依臨床結局重要性排序，先列「必讀」再列「背景參考」；每篇限 3 行重點，並附上 PMID 與摘要原文依據。',
    outputFormat: '請分為【必讀】與【背景參考】兩區，每篇包含：(1) 臨床重點一句話、(2) 主要數字與研究設計、(3) 來源 PMID 與依據句。',
  },
  safety: {
    key: 'safety',
    label: '藥品安全',
    docTitle: '藥品安全與交互作用檢核交辦包',
    objective: '優先整理不良反應、藥物交互作用、劑量調整與禁用族群，清楚區分隨機試驗、觀察研究與病例報告。',
    outputFormat: '請逐篇列出：(1) 安全訊號或交互作用對象、(2) 發生率或風險比（原文未寫請留白）、(3) 對藥師調劑／衛教的具體影響、(4) 來源 PMID。',
  },
  guideline: {
    key: 'guideline',
    label: '指引對照',
    docTitle: '臨床指引對照與用藥變動交辦包',
    objective: '逐篇評估這批文獻是否改變現行臨床常規用藥決策，寫明適用族群、主要結局與尚未解決的限制。',
    outputFormat: '請逐篇列出：(1) 可能改變或強化哪項臨床做法、(2) 適用病人條件與限制、(3) 需進一步查證的缺口、(4) 來源 PMID。',
  },
};

export const FIXED_GUARDRAILS = [
  '數字缺值保持空白或寫「摘要未載明」，禁止補零或自行推估。',
  '標記「僅書目（無摘要）」的文獻只能列書目，禁止從標題推論研究結果或臨床建議。',
  '「獨立待補／衝突清單」中的紀錄尚未確認，禁止混入已完成摘要或計入總完成篇數。',
  '每條結論都必須對應下方提供的 PMID；無法從下方摘要確認的細節請直接標註「原文未提」。',
];

export const P13_QC_TEMPLATE = `# AI 摘要品質抽查題（P13 配對對照測試範本）

用途：在正式交辦整批新文獻前，先丟兩篇你「自己已經知道結論差異」的公開試驗摘要，測試該聊天 AI 是否會混淆結局、漏掉限制或看標題腦補。

請複製以下提示，並貼上兩篇已知結論對照的公開文獻摘要（例如：血小板功能替代指標試驗 OCLA vs 臨床胃腸／心血管結局隨機試驗 COGENT）：

---
以下提供兩篇關於 clopidogrel 併用 omeprazole 的公開研究摘要。請只根據我貼上的文字回答：
1. 兩篇各自測量的主要終點（primary endpoint）是什麼？哪一篇看的是檢驗指標，哪一篇看的是實際臨床事件？
2. 兩篇在「心血管事件」上的結論與信賴區間（若有提供）為何？若有因提前終止或樣本數不足造成的解讀限制，請直接指出。
3. 若摘要裡沒有提到的數字，請寫「原文未載明」，不要用你記憶中的其他年份資料補寫。

【文獻 A】（貼上第一篇摘要與 PMID）
【文獻 B】（貼上第二篇摘要與 PMID）
---`;

export function buildDispatchPack(result, taskKey = 'morning') {
  const preset = TASK_PRESETS[taskKey] || TASK_PRESETS.morning;
  const lines = [];

  lines.push(`# ${preset.docTitle}`);
  lines.push('');
  lines.push(`【任務】${preset.objective}`);
  lines.push(`【輸出格式】${preset.outputFormat}`);
  lines.push('【固定護欄】');
  for (const rule of FIXED_GUARDRAILS) {
    lines.push(`- ${rule}`);
  }
  lines.push('');

  const statusLine = result.isFullyComplete
    ? '批次狀態：本批無待補或衝突紀錄。'
    : `批次狀態：本批尚有 ${result.heldCount} 筆待補／衝突紀錄（未達全部完成），已獨立列於第二節。`;

  lines.push(
    `【本機分流帳目】輸入總數 ${result.totalInput} ＝ 折疊副本 ${result.duplicates.length} ＋ 可交辦 ${result.actionable.length}（含僅書目 ${result.bibOnlyCount}）＋ 待補／衝突 ${result.heldCount}`
  );
  lines.push(statusLine);
  lines.push('');

  lines.push(`## 一、可交辦文獻（${result.actionable.length} 筆）`);
  lines.push('');

  if (result.actionable.length === 0) {
    lines.push('（目前沒有可交辦文獻；請先處理下方待補／衝突清單或重新匯入有效 PubMed 檔案。）');
    lines.push('');
  } else {
    result.actionable.forEach((rec, idx) => {
      const metaBits = [];
      if (rec.journal) metaBits.push(rec.journal);
      if (rec.year) metaBits.push(rec.year);
      if (rec.authors && rec.authors.length > 0) {
        metaBits.push(rec.authors.length > 1 ? `${rec.authors[0]} et al.` : rec.authors[0]);
      }
      const metaStr = metaBits.length > 0 ? `（${metaBits.join(' · ')}）` : '';
      const bibTag = rec.bibOnly ? ' [僅書目・無摘要]' : '';

      lines.push(`### ${idx + 1}. [PMID ${rec.pmid}] ${rec.title}${bibTag}`);
      if (metaStr) {
        lines.push(`出處：${metaStr}${rec.doi ? ` · DOI: ${rec.doi}` : ''}`);
      } else if (rec.doi) {
        lines.push(`DOI: ${rec.doi}`);
      }
      if (rec.foldedCopyIndices.length > 0) {
        lines.push(`去重紀錄：已折疊完全相同副本（原始列 ${rec.foldedCopyIndices.map((n) => `#${n}`).join('、')}）`);
      }

      if (rec.bibOnly) {
        lines.push('摘要：[僅書目・無摘要，補回摘要前禁止推論研究結果或臨床建議]');
      } else {
        lines.push('摘要正文：');
        lines.push(rec.abstract);
      }
      lines.push('');
    });
  }

  if (result.heldCount > 0) {
    lines.push(`## 二、獨立待補／衝突清單（共 ${result.heldCount} 筆紀錄，未納入上方主清單）`);
    lines.push('');
    lines.push('以下紀錄因缺識別碼或欄位衝突已由本機程式隔離，請人工核對後另行處理，勿計入本次已完成：');
    lines.push('');

    for (const item of result.pending) {
      const titlePreview = item.title || '（無標題）';
      lines.push(`- 紀錄 #${item.globalIndex}（${item.sourceFile}）：${item.reason}｜${titlePreview}`);
    }

    for (const grp of result.conflictGroups) {
      const idxList = grp.recordIndices.map((n) => `#${n}`).join('、');
      lines.push(`- 紀錄 ${idxList}：同 PMID ${grp.pmid}，${grp.diffLabel}（待人工確認，未自動覆蓋）`);
      for (const r of grp.records) {
        lines.push(`  - #${r.globalIndex}（${r.sourceFile}）：${r.title || '（無標題）'}`);
      }
    }
    lines.push('');
  }

  const text = lines.join('\n');
  return {
    taskKey: preset.key,
    docTitle: preset.docTitle,
    text,
    packChars: text.length,
    rawChars: result.totalRawChars,
    strippedTagsCount: result.totalStrippedTags,
  };
}
