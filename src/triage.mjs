// Deterministic PMID triage, exact deduplication, Publication Type partition,
// retraction/erratum isolation, conflict detection & strict accounting gate.
// Mutually exclusive invariant:
//   totalInput === duplicates.length + actionable.length + heldCount
//   where heldCount === alerts.length + pending.length + conflicts.length

import { parsePubMedTagged } from './parser.mjs';

const POSITIVE_INT_PMID_RE = /^[1-9]\d*$/;

// Priority 1: Retraction / Erratum / Expression of Concern (exact PubMed PT match)
const ALERT_PT_LABELS = new Map([
  ['Retracted Publication', '已撤稿'],
  ['Retraction of Publication', '撤稿通知'],
  ['Expression of Concern', '疑慮聲明'],
  ['Published Erratum', '更正通知'],
]);

const RETRACTION_LINK_LABELS = {
  RIN: '已被撤稿（RIN）',
  ROF: '撤稿對象（ROF）',
  EIN: '已有更正（EIN）',
  EFR: '更正對象（EFR）',
  CRI: '疑慮聲明（CRI）',
  CRF: '疑慮對象（CRF）',
};

// Priority 2: Zone A — Study design / guideline tag match (exact PubMed PT match)
const ZONE_A_PT_LABELS = new Map([
  ['Practice Guideline', '臨床指引'],
  ['Guideline', '臨床指引'],
  ['Consensus Development Conference', '專家共識'],
  ['Consensus Development Conference, NIH', '專家共識'],
  ['Randomized Controlled Trial', '隨機試驗'],
  ['Systematic Review', '系統性回顧'],
  ['Meta-Analysis', '統合分析'],
]);

export function isValidPmidFormat(pmid) {
  return typeof pmid === 'string' && POSITIVE_INT_PMID_RE.test(pmid.trim());
}

function normCompare(str) {
  return String(str || '').normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
}

function normArray(arr) {
  return [...new Set((arr || []).map((v) => normCompare(v)).filter(Boolean))].sort();
}

function normLinks(links) {
  return [...new Set((links || []).map((l) => `${l.tag}:${normCompare(l.value)}`))].sort();
}

// Includes pubTypes & retractionLinks so same-PMID records differing in triage-affecting metadata
// NEVER silently depend on input order (Sol S16 fix).
function recordSignature(rec) {
  return [
    normCompare(rec.title),
    normCompare(rec.abstract),
    normCompare(rec.journal),
    normCompare(rec.year),
    normArray(rec.pubTypes).join(','),
    normLinks(rec.retractionLinks).join(','),
  ].join('\u001f');
}

function detectDiffFields(group) {
  const scalarFields = [
    ['title', '標題'],
    ['abstract', '摘要'],
    ['journal', '期刊'],
    ['year', '年份'],
  ];
  const diffs = [];
  for (const [key, label] of scalarFields) {
    const vals = new Set(group.map((r) => normCompare(r[key])));
    if (vals.size > 1) diffs.push(label);
  }
  const ptSet = new Set(group.map((r) => normArray(r.pubTypes).join(',')));
  if (ptSet.size > 1) diffs.push('文獻類型');
  const linkSet = new Set(group.map((r) => normLinks(r.retractionLinks).join(',')));
  if (linkSet.size > 1) diffs.push('撤稿／更正關聯');
  return diffs;
}

/**
 * Classifies a valid unique record strictly by exact PubMed Publication Type strings & NLM link tags.
 * Never uses substring or title-keyword guessing.
 */
export function classifyRecord(rec) {
  const cleanPts = (rec.pubTypes || []).map((pt) => String(pt).normalize('NFC').trim());

  // 1. Check retraction / erratum / concern FIRST (overrides RCT/Guideline)
  const alertMatchedPts = [];
  const alertLabels = [];
  for (const pt of cleanPts) {
    if (ALERT_PT_LABELS.has(pt)) {
      alertMatchedPts.push(pt);
      alertLabels.push(ALERT_PT_LABELS.get(pt));
    }
  }
  for (const link of rec.retractionLinks || []) {
    alertLabels.push(RETRACTION_LINK_LABELS[link.tag] || `${link.tag} 關聯`);
  }
  if (alertLabels.length > 0) {
    const uniqueLabels = [...new Set(alertLabels)];
    return {
      bucket: 'alert',
      alertLabels: uniqueLabels,
      matchedPts: alertMatchedPts,
      reason: uniqueLabels.join('、'),
    };
  }

  // 2. Check Zone A (RCT / Guideline / Systematic Review / Meta-Analysis)
  const zoneAMatchedPts = [];
  const zoneALabels = [];
  for (const pt of cleanPts) {
    if (ZONE_A_PT_LABELS.has(pt)) {
      zoneAMatchedPts.push(pt);
      zoneALabels.push(ZONE_A_PT_LABELS.get(pt));
    }
  }
  if (zoneAMatchedPts.length > 0) {
    return {
      bucket: 'zoneA',
      zoneLabels: [...new Set(zoneALabels)],
      matchedPts: zoneAMatchedPts,
    };
  }

  // 3. Otherwise Zone B (other / still being indexed)
  return {
    bucket: 'zoneB',
    zoneLabels: ['一般／待標註'],
    matchedPts: [],
  };
}

/**
 * Processes one or more { name, text } PubMed files deterministically.
 * Optional `sourceMeta` carries network-end accounting ({ kind, query, queryTranslation, dateWindowDays, fetchedAt, pubmedCount, requestedIds, retmax }).
 */
export function triageFiles(files, sourceMeta = null) {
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
        reason: `單筆紀錄含多組 PMID（${rec.allPmids.join('、')}）`,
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
        reason: `PMID 格式不符（${rec.pmid}）`,
      });
      continue;
    }
    if (!rec.title) {
      pending.push({
        ...rec,
        holdType: 'pending',
        code: 'MISSING_TITLE',
        reason: '缺文獻標題',
      });
      continue;
    }
    validCandidates.push({ ...rec, pmidFormatStatus: '格式符合' });
  }

  // Group valid candidates by exact PMID string
  const byPmid = new Map();
  for (const rec of validCandidates) {
    if (!byPmid.has(rec.pmid)) byPmid.set(rec.pmid, []);
    byPmid.get(rec.pmid).push(rec);
  }

  const actionable = [];
  const zoneA = [];
  const zoneB = [];
  const alerts = [];
  const duplicates = [];
  const conflicts = [];
  const conflictGroups = [];

  for (const [pmid, group] of byPmid.entries()) {
    let kept = null;
    let rest = [];

    if (group.length === 1) {
      kept = group[0];
    } else {
      const sigs = new Set(group.map(recordSignature));
      if (sigs.size === 1) {
        [kept, ...rest] = group;
        for (const dup of rest) {
          duplicates.push({
            ...dup,
            keptGlobalIndex: kept.globalIndex,
            keptSourceFile: kept.sourceFile,
          });
        }
      } else {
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
            reason: `同 PMID ${pmid}（${diffLabel}）`,
            peerIndices: groupIndices.filter((i) => i !== rec.globalIndex),
          });
        }
        continue;
      }
    }

    const foldedCopyIndices = rest.map((r) => r.globalIndex);
    const foldedCopies = rest.map((r) => ({
      globalIndex: r.globalIndex,
      sourceFile: r.sourceFile,
      fileRecordIndex: r.fileRecordIndex,
    }));
    const bibOnly = !kept.abstract || kept.abstract.trim().length === 0;
    const cls = classifyRecord(kept);

    if (cls.bucket === 'alert') {
      alerts.push({
        ...kept,
        holdType: 'alert',
        code: 'PUBLICATION_ALERT',
        bibOnly,
        alertLabels: cls.alertLabels,
        matchedPts: cls.matchedPts,
        reason: cls.reason,
        foldedCopyIndices,
        foldedCopies,
      });
    } else {
      const enriched = {
        ...kept,
        zone: cls.bucket, // 'zoneA' | 'zoneB'
        zoneLabels: cls.zoneLabels,
        matchedPts: cls.matchedPts,
        bibOnly,
        foldedCopyIndices,
        foldedCopies,
      };
      actionable.push(enriched);
      if (cls.bucket === 'zoneA') zoneA.push(enriched);
      else zoneB.push(enriched);
    }
  }

  const totalInput = allParsed.length;
  const heldCount = alerts.length + pending.length + conflicts.length;
  const bibOnlyRecords = actionable.filter((r) => r.bibOnly);
  const bibOnlyCount = bibOnlyRecords.length;

  // Hard accounting assertion: mutually exclusive partition, zero dropped records
  const accountingBalanced = totalInput === duplicates.length + actionable.length + heldCount;
  if (!accountingBalanced) {
    throw new Error(
      `Accounting invariant violated: totalInput=${totalInput}, duplicates=${duplicates.length}, actionable=${actionable.length}, held=${heldCount}`
    );
  }

  // Network-end reconciliation if requestedIds provided
  const missingFetchedIds = [];
  const unexpectedFetchedIds = [];
  let pubmedCount = null;
  let truncatedCount = 0;

  if (sourceMeta && Array.isArray(sourceMeta.requestedIds)) {
    const returnedSet = new Set(allParsed.map((r) => r.pmid).filter(Boolean));
    const requestedSet = new Set(sourceMeta.requestedIds.map(String));
    for (const id of requestedSet) {
      if (!returnedSet.has(id)) missingFetchedIds.push(id);
    }
    for (const id of returnedSet) {
      if (!requestedSet.has(id)) unexpectedFetchedIds.push(id);
    }
    if (typeof sourceMeta.pubmedCount === 'number') {
      pubmedCount = sourceMeta.pubmedCount;
      truncatedCount = Math.max(0, pubmedCount - sourceMeta.requestedIds.length);
    }
  }

  const isFullyComplete =
    totalInput > 0 &&
    heldCount === 0 &&
    parseErrors.length === 0 &&
    missingFetchedIds.length === 0 &&
    truncatedCount === 0;

  return {
    sourceMeta: sourceMeta || { kind: 'file' },
    fileNames: inputFiles.map((f) => f?.name || 'unnamed.nbib'),
    parseErrors,
    totalInput,
    totalRawChars,
    totalStrippedTags,
    actionable,
    zoneA,
    zoneB,
    bibOnlyRecords,
    bibOnlyCount,
    duplicates,
    alerts,
    pending,
    conflicts,
    conflictGroups,
    heldCount,
    pubmedCount,
    truncatedCount,
    missingFetchedIds,
    unexpectedFetchedIds,
    accountingBalanced,
    isFullyComplete,
  };
}
