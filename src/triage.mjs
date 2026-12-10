// Deterministic PMID triage, exact deduplication, conflict isolation & accounting gate
// Accounting invariant: totalInput === duplicates.length + actionable.length + heldCount
// where heldCount === pending.length + conflicts.length

import { parsePubMedTagged } from './parser.mjs';

const POSITIVE_INT_PMID_RE = /^[1-9]\d*$/;

export function isValidPmidFormat(pmid) {
  return typeof pmid === 'string' && POSITIVE_INT_PMID_RE.test(pmid.trim());
}

function normCompare(str) {
  return String(str || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function recordSignature(rec) {
  return [
    normCompare(rec.title),
    normCompare(rec.abstract),
    normCompare(rec.journal),
    normCompare(rec.year),
  ].join('\u001f');
}

function detectDiffFields(group) {
  const fields = [
    ['title', '標題'],
    ['abstract', '摘要'],
    ['journal', '期刊'],
    ['year', '年份'],
  ];
  const diffs = [];
  for (const [key, label] of fields) {
    const vals = new Set(group.map((r) => normCompare(r[key])));
    if (vals.size > 1) {
      diffs.push(label);
    }
  }
  return diffs;
}

/**
 * Processes one or more { name, text } PubMed files deterministically.
 * Implements partial blocking: valid unique records enter `actionable`,
 * while missing-field and conflicting-PMID records are isolated into `pending` / `conflicts`.
 */
export function triageFiles(files) {
  const inputFiles = Array.isArray(files) ? files : [];
  const parseErrors = [];
  const allParsed = [];
  let totalRawChars = 0;
  let totalStrippedTags = 0;

  for (const f of inputFiles) {
    const name = f?.name || 'unnamed.nbib';
    const res = parsePubMedTagged(f?.text ?? '', name);
    totalRawChars += res.rawChars || 0;
    if (res.error) {
      parseErrors.push({ sourceFile: name, reason: res.error });
      continue;
    }
    for (const rec of res.records) {
      const globalIndex = allParsed.length + 1;
      totalStrippedTags += rec.strippedTagsCount || 0;
      allParsed.push({ ...rec, globalIndex });
    }
  }

  const pending = [];
  const validCandidates = [];

  for (const rec of allParsed) {
    if (rec.duplicatePmidInRecord) {
      pending.push({
        ...rec,
        holdType: 'pending',
        code: 'MULTI_PMID_IN_RECORD',
        reason: `單筆紀錄含多組 PMID（${rec.allPmids.join('、')}），待人工確認`,
      });
      continue;
    }
    if (!rec.pmid) {
      pending.push({
        ...rec,
        holdType: 'pending',
        code: 'MISSING_PMID',
        reason: '缺 PMID 識別碼',
      });
      continue;
    }
    if (!isValidPmidFormat(rec.pmid)) {
      pending.push({
        ...rec,
        holdType: 'pending',
        code: 'INVALID_PMID',
        reason: `PMID 格式不符（${rec.pmid}，須為正整數）`,
      });
      continue;
    }
    if (!rec.title) {
      pending.push({
        ...rec,
        holdType: 'pending',
        code: 'MISSING_TITLE',
        reason: '缺文獻標題（TI）',
      });
      continue;
    }

    validCandidates.push({
      ...rec,
      pmidFormatStatus: '格式符合',
    });
  }

  // Group valid candidates by exact PMID string (preserving encounter order)
  const byPmid = new Map();
  for (const rec of validCandidates) {
    if (!byPmid.has(rec.pmid)) {
      byPmid.set(rec.pmid, []);
    }
    byPmid.get(rec.pmid).push(rec);
  }

  const actionable = [];
  const duplicates = [];
  const conflicts = [];
  const conflictGroups = [];

  for (const [pmid, group] of byPmid.entries()) {
    if (group.length === 1) {
      const only = group[0];
      const bibOnly = !only.abstract || only.abstract.trim().length === 0;
      actionable.push({
        ...only,
        bibOnly,
        foldedCopyIndices: [],
        foldedCopies: [],
      });
      continue;
    }

    const sigs = new Set(group.map(recordSignature));
    if (sigs.size === 1) {
      // Exact identical duplicates -> keep first, fold remaining with exact trace
      const [kept, ...rest] = group;
      const bibOnly = !kept.abstract || kept.abstract.trim().length === 0;
      const foldedCopyIndices = rest.map((r) => r.globalIndex);
      actionable.push({
        ...kept,
        bibOnly,
        foldedCopyIndices,
        foldedCopies: rest.map((r) => ({
          globalIndex: r.globalIndex,
          sourceFile: r.sourceFile,
          fileRecordIndex: r.fileRecordIndex,
        })),
      });
      for (const dup of rest) {
        duplicates.push({
          ...dup,
          keptGlobalIndex: kept.globalIndex,
          keptSourceFile: kept.sourceFile,
        });
      }
    } else {
      // Same PMID, conflicting content -> isolate ALL records in this group, NEVER auto-overwrite
      const diffFields = detectDiffFields(group);
      const diffLabel = diffFields.length > 0 ? `${diffFields.join('、')}欄位不一致` : '內容欄位不一致';
      const groupIndices = group.map((r) => r.globalIndex);
      conflictGroups.push({
        pmid,
        diffFields,
        diffLabel,
        recordIndices: groupIndices,
        records: group,
      });
      for (const rec of group) {
        conflicts.push({
          ...rec,
          holdType: 'conflict',
          code: 'PMID_CONTENT_CONFLICT',
          diffFields,
          reason: `同 PMID ${pmid}（${diffLabel}），待人工確認、不自動覆蓋`,
          peerIndices: groupIndices.filter((i) => i !== rec.globalIndex),
        });
      }
    }
  }

  const totalInput = allParsed.length;
  const heldCount = pending.length + conflicts.length;
  const bibOnlyCount = actionable.filter((r) => r.bibOnly).length;

  // Hard accounting assertion: mutually exclusive partition, zero records lost
  const accountingBalanced = totalInput === duplicates.length + actionable.length + heldCount;
  if (!accountingBalanced) {
    throw new Error(
      `Accounting invariant violated: totalInput=${totalInput}, duplicates=${duplicates.length}, actionable=${actionable.length}, held=${heldCount}`
    );
  }

  const isFullyComplete = totalInput > 0 && heldCount === 0 && parseErrors.length === 0;

  return {
    fileNames: inputFiles.map((f) => f?.name || 'unnamed.nbib'),
    parseErrors,
    totalInput,
    totalRawChars,
    totalStrippedTags,
    actionable,
    bibOnlyCount,
    duplicates,
    pending,
    conflicts,
    conflictGroups,
    heldCount,
    accountingBalanced,
    isFullyComplete,
  };
}
