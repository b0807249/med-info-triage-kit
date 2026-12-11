// Deterministic PubMed MEDLINE tagged format (.nbib / .txt / NCBI efetch rettype=medline) parser
// Pure offline browser & Node compatible; zero external dependencies.

const TAG_LINE_RE = /^([A-Z]{2,4})\s{0,2}-\s?(.*)$/;
const CONT_LINE_RE = /^\s{2,}(.+)$/;
const YEAR_RE = /\b((?:19|20)\d{2})\b/;

const KNOWN_PUBMED_TAGS = new Set([
  'PMID', 'OWN', 'STAT', 'DCOM', 'LR', 'IS', 'VI', 'IP', 'DP', 'TI', 'PG',
  'LID', 'AB', 'CI', 'FAU', 'AU', 'AD', 'LA', 'PT', 'DEP', 'PL', 'TA', 'JT',
  'JID', 'RN', 'SB', 'MH', 'PMC', 'OTO', 'OT', 'COIS', 'EDAT', 'MHDA', 'CRDT',
  'PHST', 'AID', 'PST', 'SO', 'GR', 'CN', 'FIR', 'IR', 'CIN', 'CON', 'EIN',
  'EFR', 'RIN', 'ROF', 'CRI', 'CRF', 'TT', 'BTI', 'PB', 'CTI', 'FED', 'ED',
  'SI', 'RF', 'GN', 'OAB', 'MID', 'AUID', 'UIN', 'UOF'
]);

const KEPT_CORE_TAGS = new Set([
  'PMID', 'TI', 'AB', 'TA', 'JT', 'DP', 'AU', 'LID', 'AID', 'PT', 'STAT',
  'CRDT', 'EDAT', 'RIN', 'ROF', 'EIN', 'EFR', 'CRI', 'CRF'
]);

function normalizeText(str) {
  return String(str || '').normalize('NFC').replace(/\s+/g, ' ').trim();
}

function finalizeRecord(rawFields, meta) {
  const pmids = (rawFields.PMID || []).map((v) => v.trim()).filter(Boolean);
  const pmid = pmids.length > 0 ? pmids[0] : '';
  const duplicatePmidInRecord = pmids.length > 1;

  const title = normalizeText((rawFields.TI || []).join(' '));
  const abstractBlocks = (rawFields.AB || []).map((b) => normalizeText(b)).filter(Boolean);
  const abstract = abstractBlocks.join('\n');

  const journalAbbr = normalizeText((rawFields.TA || [])[0] || '');
  const journalFull = normalizeText((rawFields.JT || [])[0] || '');
  const journal = journalAbbr || journalFull;

  const pubDate = normalizeText((rawFields.DP || [])[0] || '');
  const soLine = normalizeText((rawFields.SO || [])[0] || '');
  const yearMatch = pubDate.match(YEAR_RE) || soLine.match(YEAR_RE);
  const year = yearMatch ? yearMatch[1] : '';

  const authors = (rawFields.AU || []).map(normalizeText).filter(Boolean);
  const pubTypes = (rawFields.PT || []).map(normalizeText).filter(Boolean);
  const stat = normalizeText((rawFields.STAT || [])[0] || '');
  const crdt = normalizeText((rawFields.CRDT || [])[0] || (rawFields.EDAT || [])[0] || '');

  // Explicit NLM retraction / erratum / expression-of-concern linkage tags
  const retractionLinks = [];
  for (const tag of ['RIN', 'ROF', 'EIN', 'EFR', 'CRI', 'CRF']) {
    for (const val of rawFields[tag] || []) {
      const cleaned = normalizeText(val);
      if (cleaned) retractionLinks.push({ tag, value: cleaned });
    }
  }

  const idCandidates = [...(rawFields.LID || []), ...(rawFields.AID || [])];
  let doi = '';
  for (const cand of idCandidates) {
    const m = cand.match(/(\S+)\s*\[doi\]/i);
    if (m) {
      doi = m[1].trim();
      break;
    }
  }

  let strippedTagsCount = 0;
  for (const [tag, vals] of Object.entries(rawFields)) {
    if (!KEPT_CORE_TAGS.has(tag)) {
      strippedTagsCount += vals.length;
    }
  }

  return {
    sourceFile: meta.sourceFile,
    fileRecordIndex: meta.fileRecordIndex,
    pmid,
    allPmids: pmids,
    duplicatePmidInRecord,
    title,
    abstract,
    journal,
    journalFull,
    pubDate,
    year,
    stat,
    crdt,
    authors,
    doi,
    pubTypes,
    retractionLinks,
    rawChars: meta.rawChars,
    strippedTagsCount,
  };
}

/**
 * Parses PubMed Citation Manager (.nbib), PubMed tagged (.txt), or NCBI efetch MEDLINE text.
 * Fails closed on empty, binary/PDF, HTML, NCBI error payloads, or non-PubMed prose.
 */
export function parsePubMedTagged(text, sourceFile = 'input.nbib') {
  const raw = String(text ?? '').replace(/^\uFEFF/, '');
  const rawChars = raw.length;

  if (!raw.trim()) {
    return {
      sourceFile,
      records: [],
      rawChars,
      error: '內容為空，無法解析。',
    };
  }

  const head = raw.trimStart().slice(0, 260);
  if (head.startsWith('%PDF-') || /^<!doctype\s+html|^<html\b/i.test(head)) {
    return {
      sourceFile,
      records: [],
      rawChars,
      error: '偵測到非 PubMed 標籤格式（例如 PDF 或網頁檔），請從 PubMed 點 Save → Format 選 PubMed 或 Citation Manager (.nbib) 匯出。',
    };
  }
  if (/^<\?xml\b|<eFetchResult\b|<ERROR>/i.test(head)) {
    return {
      sourceFile,
      records: [],
      rawChars,
      error: '回傳內容為錯誤訊號或非 MEDLINE 標籤文字，已拒絕解析。',
    };
  }

  const lines = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');

  const records = [];
  let currentFields = null;
  let lastTag = null;
  let currentRawChars = 0;
  let recognizedTagLines = 0;
  let unrecognizedLines = 0;

  function flushCurrent() {
    if (!currentFields) return;
    if (Object.keys(currentFields).length > 0) {
      records.push(
        finalizeRecord(currentFields, {
          sourceFile,
          fileRecordIndex: records.length + 1,
          rawChars: currentRawChars,
        })
      );
    }
    currentFields = null;
    lastTag = null;
    currentRawChars = 0;
  }

  for (const line of lines) {
    if (!line.trim()) {
      flushCurrent();
      continue;
    }

    if (lastTag && currentFields && CONT_LINE_RE.test(line)) {
      const m = line.match(CONT_LINE_RE);
      const arr = currentFields[lastTag];
      arr[arr.length - 1] = `${arr[arr.length - 1]} ${m[1].trim()}`;
      currentRawChars += line.length + 1;
      continue;
    }

    const tagMatch = line.match(TAG_LINE_RE);
    if (tagMatch && KNOWN_PUBMED_TAGS.has(tagMatch[1])) {
      const tag = tagMatch[1];
      const value = tagMatch[2].trim();
      recognizedTagLines += 1;

      if (
        tag === 'PMID' &&
        currentFields &&
        ((currentFields.PMID && currentFields.PMID.length > 0) ||
          (currentFields.TI && currentFields.TI.length > 0))
      ) {
        flushCurrent();
      }

      if (!currentFields) {
        currentFields = Object.create(null);
      }
      if (!currentFields[tag]) {
        currentFields[tag] = [];
      }
      currentFields[tag].push(value);
      lastTag = tag;
      currentRawChars += line.length + 1;
      continue;
    }

    unrecognizedLines += 1;
  }

  flushCurrent();

  if (recognizedTagLines === 0 || records.length === 0) {
    return {
      sourceFile,
      records: [],
      rawChars,
      error: '無法解析為 PubMed .nbib 或 PubMed 標籤格式（.txt），未計入成功處理。',
    };
  }

  if (unrecognizedLines > 0 && recognizedTagLines < unrecognizedLines && records.length === 1 && !records[0].pmid && !records[0].title) {
    return {
      sourceFile,
      records: [],
      rawChars,
      error: '檔案大部分內容不符 PubMed 標籤格式，已拒絕解析（避免誤計為成功）。',
    };
  }

  return {
    sourceFile,
    records,
    rawChars,
    unrecognizedLines,
    error: null,
  };
}
