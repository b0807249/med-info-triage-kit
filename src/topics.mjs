// Curated pharmacist PubMed preset topics (MeSH OR free-text so fresh entries without MeSH are not missed)
// Plus URL hash bookmark helpers (strictly preset slug + 14/30 days ONLY; free-text queries NEVER enter hash).

export const PRESET_TOPICS = [
  {
    id: 'glp1',
    label: 'GLP-1',
    fullName: 'GLP-1 代謝與心血管',
    query: '("semaglutide"[tiab] OR "tirzepatide"[tiab] OR "liraglutide"[tiab] OR "dulaglutide"[tiab] OR "GLP-1"[tiab] OR "Glucagon-Like Peptide-1 Receptor Agonists"[mh])',
  },
  {
    id: 'anticoag',
    label: '抗凝血',
    fullName: '抗凝血與抗血小板',
    query: '("apixaban"[tiab] OR "rivaroxaban"[tiab] OR "edoxaban"[tiab] OR "dabigatran"[tiab] OR "warfarin"[tiab] OR "clopidogrel"[tiab] OR "ticagrelor"[tiab] OR "Anticoagulants"[mh] OR "Platelet Aggregation Inhibitors"[mh])',
  },
  {
    id: 'renal',
    label: '腎臟／SGLT2i',
    fullName: '腎臟保護與 SGLT2i',
    query: '("empagliflozin"[tiab] OR "dapagliflozin"[tiab] OR "canagliflozin"[tiab] OR "finerenone"[tiab] OR "SGLT2"[tiab] OR "Sodium-Glucose Transporter 2 Inhibitors"[mh])',
  },
  {
    id: 'abx',
    label: '抗生素',
    fullName: '抗生素與抗藥性管理',
    query: '("vancomycin"[tiab] OR "meropenem"[tiab] OR "piperacillin"[tiab] OR "cefepime"[tiab] OR "linezolid"[tiab] OR "antimicrobial stewardship"[tiab] OR "Anti-Bacterial Agents"[mh])',
  },
];

export const VALID_WINDOWS = [14, 30];
export const DEFAULT_TOPIC_ID = 'glp1';
export const DEFAULT_WINDOW_DAYS = 14;

export function getPresetTopic(id) {
  return PRESET_TOPICS.find((t) => t.id === id) || PRESET_TOPICS[0];
}

/**
 * Parses URL hash parameters safely:
 * - topic: must match a preset topic ID (free-text NEVER accepted via hash)
 * - d: must be 14 or 30
 * - simulate: optional stage/test hook ('timeout' | '429' | 'bad-json' | 'id-mismatch')
 */
export function parseBookmarkHash(hashStr) {
  const clean = String(hashStr || '').replace(/^#/, '');
  const params = new URLSearchParams(clean);

  const rawTopic = params.get('topic') || '';
  const matchedTopic = PRESET_TOPICS.find((t) => t.id === rawTopic);
  const topicId = matchedTopic ? matchedTopic.id : DEFAULT_TOPIC_ID;

  const rawDays = Number(params.get('d'));
  const days = VALID_WINDOWS.includes(rawDays) ? rawDays : DEFAULT_WINDOW_DAYS;

  const rawSim = (params.get('simulate') || '').trim().toLowerCase();
  const allowedSims = new Set(['timeout', '429', 'bad-json', 'id-mismatch']);
  const simulate = allowedSims.has(rawSim) ? rawSim : null;

  return {
    topicId,
    days,
    simulate,
    hasExplicitTopic: Boolean(matchedTopic),
  };
}

export function buildBookmarkHash(topicId, days) {
  const safeTopic = getPresetTopic(topicId).id;
  const safeDays = VALID_WINDOWS.includes(Number(days)) ? Number(days) : DEFAULT_WINDOW_DAYS;
  return `#topic=${safeTopic}&d=${safeDays}`;
}

const TW_ID_RE = /\b[A-Z][12]\d{8}\b/i;
const CJK_RE = /[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/;

/**
 * Lightweight client-side input guard before sending a public query to NCBI PubMed.
 */
export function checkQueryPrivacy(term) {
  const q = String(term || '').trim();
  if (!q) {
    return { blocked: true, warning: null, error: '檢索詞不可為空，請選擇上方主題或輸入英文藥名。' };
  }
  if (TW_ID_RE.test(q)) {
    return {
      blocked: true,
      warning: null,
      error: '偵測到疑似身分證字號格式，已阻止送出。公開 PubMed 查詢僅限藥名或臨床主題，請勿輸入任何病人資訊。',
    };
  }
  if (CJK_RE.test(q)) {
    return {
      blocked: false,
      warning: 'PubMed 以英文藥名檢索較準確，也請確認未輸入病人姓名或個人資訊。',
      error: null,
    };
  }
  return { blocked: false, warning: null, error: null };
}
