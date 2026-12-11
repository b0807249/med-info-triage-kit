// Strict 6-state NCBI PubMed E-utilities client (ONLY module permitted to call fetch).
// Allowed external host: https://eutils.ncbi.nlm.nih.gov/entrez/eutils/
// No API key, no personal email, no custom headers (plain GET -> zero CORS preflight).
// Uses efetch rettype=medline&retmode=text -> feeds directly into parser.mjs with zero XML parser.

import { triageFiles } from './triage.mjs';

export const NCBI_BASE = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils';
export const DEFAULT_RETMAX = 30;
export const FETCH_TIMEOUT_MS = 15000;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithTimeout(fetchImpl, url, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { method: 'GET', signal: controller.signal });
  } catch (err) {
    if (err && err.name === 'AbortError') {
      const timeoutErr = new Error(`請求逾時（超過 ${Math.round(timeoutMs / 1000)} 秒未回應）`);
      timeoutErr.code = 'TIMEOUT';
      throw timeoutErr;
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetches recent public PubMed entries and runs deterministic parsing + ID-set reconciliation.
 * Returns a strict state object:
 *   - { state: 'live_ok' | 'live_truncated', triage, meta }
 *   - { state: 'true_zero', meta }
 *   - { state: 'live_fail', code, headline, detail, meta }
 */
export async function fetchPubMedRecent({
  query,
  days = 14,
  retmax = DEFAULT_RETMAX,
  topicId = null,
  topicLabel = null,
  simulate = null,
  fetchImpl = globalThis.fetch,
  timeoutMs = FETCH_TIMEOUT_MS,
  betweenDelayMs = 450,
}) {
  const cleanQuery = String(query || '').trim();
  const fetchedAt = new Date().toISOString();
  const baseMeta = {
    kind: 'live',
    topicId,
    topicLabel,
    query: cleanQuery,
    dateWindowDays: Number(days) || 14,
    retmax,
    fetchedAt,
  };

  // Stage / QA simulation hooks (URL hash only, never a UI button)
  if (simulate === 'timeout') {
    return {
      state: 'live_fail',
      code: 'TIMEOUT',
      headline: 'PubMed 查詢失敗（連線逾時）——未取得資料，絕不計為沒有新文獻',
      detail: '模擬演練 #simulate=timeout：超過 15 秒未收到完整回應，已停用分流與複製，避免誤把斷線當成 0 篇。',
      meta: baseMeta,
    };
  }
  if (simulate === '429') {
    return {
      state: 'live_fail',
      code: 'RATE_LIMIT_429',
      headline: 'PubMed 暫時限流（HTTP 429）——未取得資料，絕不計為沒有新文獻',
      detail: '模擬演練 #simulate=429：多位同事在同一醫院對外 IP 同時查詢時會觸發 PubMed 限流；請稍候幾秒再重試，或先看示範資料。',
      meta: baseMeta,
    };
  }
  if (simulate === 'bad-json') {
    return {
      state: 'live_fail',
      code: 'BAD_PAYLOAD',
      headline: 'PubMed 回應格式異常——已拒絕解析，絕不計為 0 篇',
      detail: '模擬演練 #simulate=bad-json：回應無法解析為合法 JSON，硬擋攔截並停用交辦包。',
      meta: baseMeta,
    };
  }
  if (simulate === 'id-mismatch') {
    return {
      state: 'live_fail',
      code: 'ID_SET_MISMATCH',
      headline: '抓回筆數與搜尋清單不符——已攔截不完整批次',
      detail: '模擬演練 #simulate=id-mismatch：搜尋回傳的 PMID 清單與取回的摘要筆數對不起來，已停止組裝交辦包。',
      meta: baseMeta,
    };
  }

  if (typeof fetchImpl !== 'function') {
    return {
      state: 'live_fail',
      code: 'NO_FETCH',
      headline: '目前環境不支援線上查詢',
      detail: '請改用本機 .nbib / .txt 匯入或檢視凍結示範資料。',
      meta: baseMeta,
    };
  }

  // Step 1: ESearch (JSON, Create Date [crdt])
  const esearchParams = new URLSearchParams({
    db: 'pubmed',
    term: cleanQuery,
    datetype: 'crdt',
    reldate: String(baseMeta.dateWindowDays),
    retmax: String(retmax),
    retmode: 'json',
    sort: 'pub_date',
    tool: 'med-info-triage-kit',
  });
  const esearchUrl = `${NCBI_BASE}/esearch.fcgi?${esearchParams.toString()}`;

  let esearchRes;
  try {
    esearchRes = await fetchWithTimeout(fetchImpl, esearchUrl, timeoutMs);
  } catch (err) {
    const isTimeout = err && err.code === 'TIMEOUT';
    return {
      state: 'live_fail',
      code: isTimeout ? 'TIMEOUT' : 'NETWORK_ERROR',
      headline: isTimeout
        ? 'PubMed 查詢逾時——未取得資料，絕不計為沒有新文獻'
        : '無法連線至公開 PubMed——未取得資料，絕不計為沒有新文獻',
      detail: isTimeout
        ? err.message
        : '可能是網路中斷、醫院防火牆擋住外部連線，或瀏覽器跨網域受限（原因未確認）。可改用示範資料或匯入本機 .nbib / .txt。',
      meta: baseMeta,
    };
  }

  if (esearchRes.status === 429) {
    return {
      state: 'live_fail',
      code: 'RATE_LIMIT_429',
      headline: 'PubMed 暫時限流（HTTP 429）——未取得資料，絕不計為沒有新文獻',
      detail: '多位同事在同一醫院對外 IP 同時查詢時會觸發 NCBI 每秒 3 次上限。本工具不自動狂刷重試，請稍候 10 秒再按一次。',
      meta: baseMeta,
    };
  }
  if (!esearchRes.ok) {
    return {
      state: 'live_fail',
      code: `HTTP_${esearchRes.status}`,
      headline: `PubMed 搜尋回傳異常（HTTP ${esearchRes.status}）——未取得資料`,
      detail: '來源端暫時異常，已停止本次查詢並停用交辦包。',
      meta: baseMeta,
    };
  }

  let esearchJson;
  try {
    esearchJson = await esearchRes.json();
  } catch {
    return {
      state: 'live_fail',
      code: 'BAD_JSON',
      headline: 'PubMed 搜尋回應無法解析（非合法 JSON）——已拒絕處理',
      detail: '可能被中途網路閘道替換為登入頁或錯誤頁，未計入成功。',
      meta: baseMeta,
    };
  }

  const er = esearchJson && esearchJson.esearchresult;
  if (!er || er.ERROR || esearchJson.error) {
    const apiErr = (er && er.ERROR) || esearchJson.error || '回傳缺少 esearchresult';
    return {
      state: 'live_fail',
      code: 'NCBI_API_ERROR',
      headline: 'PubMed 回傳檢索錯誤——未取得資料',
      detail: `NCBI 回報：${String(apiErr)}`,
      meta: baseMeta,
    };
  }

  // Catch misspelled queries that NCBI turns into 0 hits with phrasesnotfound
  const notFound = (er.errorlist && Array.isArray(er.errorlist.phrasesnotfound))
    ? er.errorlist.phrasesnotfound.filter(Boolean)
    : [];
  const pubmedCount = Number(er.count);
  if (!Number.isInteger(pubmedCount) || pubmedCount < 0) {
    return {
      state: 'live_fail',
      code: 'INVALID_COUNT',
      headline: 'PubMed 回傳筆數格式異常——已拒絕處理',
      detail: '回應缺少合法的 count 欄位。',
      meta: baseMeta,
    };
  }

  const queryTranslation = String(er.querytranslation || cleanQuery);
  const metaWithSearch = {
    ...baseMeta,
    queryTranslation,
    pubmedCount,
  };

  if (pubmedCount === 0 && notFound.length > 0) {
    return {
      state: 'live_fail',
      code: 'QUERY_TERM_NOT_FOUND',
      headline: '檢索詞無法辨識——請檢查拼字（未視為正常 0 篇）',
      detail: `PubMed 找不到這些檢索詞：${notFound.join('、')}。請修改關鍵字或點回上方預設主題。`,
      meta: metaWithSearch,
    };
  }

  if (pubmedCount === 0) {
    return {
      state: 'true_zero',
      meta: metaWithSearch,
    };
  }

  const idList = Array.isArray(er.idlist) ? er.idlist.map(String).filter(Boolean) : [];
  if (idList.length === 0) {
    return {
      state: 'live_fail',
      code: 'EMPTY_IDLIST',
      headline: 'PubMed 回報有命中但未回傳任何 PMID——已攔截異常批次',
      detail: `PubMed 回報命中 ${pubmedCount} 篇，但 idlist 為空，已中止處理。`,
      meta: metaWithSearch,
    };
  }

  // Gentle pacing between ESearch and EFetch (helps avoid hitting 3 req/s burst)
  if (betweenDelayMs > 0) {
    await sleep(betweenDelayMs);
  }

  // Step 2: EFetch (MEDLINE plain text -> directly feeds parser.mjs!)
  const efetchParams = new URLSearchParams({
    db: 'pubmed',
    id: idList.join(','),
    rettype: 'medline',
    retmode: 'text',
    tool: 'med-info-triage-kit',
  });
  const efetchUrl = `${NCBI_BASE}/efetch.fcgi?${efetchParams.toString()}`;

  let efetchRes;
  try {
    efetchRes = await fetchWithTimeout(fetchImpl, efetchUrl, timeoutMs);
  } catch (err) {
    const isTimeout = err && err.code === 'TIMEOUT';
    return {
      state: 'live_fail',
      code: isTimeout ? 'EFETCH_TIMEOUT' : 'EFETCH_NETWORK_ERROR',
      headline: isTimeout
        ? 'PubMed 摘要下載逾時——已中止，未產生不完整交辦包'
        : 'PubMed 摘要下載中斷——未產生不完整交辦包',
      detail: isTimeout ? err.message : '第二段取回摘要時連線中斷，不會用半套資料充當完成。',
      meta: metaWithSearch,
    };
  }

  if (efetchRes.status === 429) {
    return {
      state: 'live_fail',
      code: 'RATE_LIMIT_429',
      headline: 'PubMed 下載摘要時觸發限流（HTTP 429）——請稍候再試',
      detail: '第二段抓取被 NCBI 限流；已中止本批以避免半套清單，請稍候 10 秒再試。',
      meta: metaWithSearch,
    };
  }
  if (!efetchRes.ok) {
    return {
      state: 'live_fail',
      code: `EFETCH_HTTP_${efetchRes.status}`,
      headline: `PubMed 摘要取回失敗（HTTP ${efetchRes.status}）`,
      detail: '來源端暫時異常，已停止組裝交辦包。',
      meta: metaWithSearch,
    };
  }

  const medlineText = await efetchRes.text();
  const fullMeta = {
    ...metaWithSearch,
    requestedIds: idList,
  };

  let triage;
  try {
    triage = triageFiles([{ name: `pubmed_live_${topicId || 'custom'}_${baseMeta.dateWindowDays}d.nbib`, text: medlineText }], fullMeta);
  } catch (err) {
    return {
      state: 'live_fail',
      code: 'ACCOUNTING_ERROR',
      headline: '本機帳目守恆核對失敗——已攔截異常批次',
      detail: err.message,
      meta: fullMeta,
    };
  }

  if (triage.parseErrors.length > 0) {
    return {
      state: 'live_fail',
      code: 'EFETCH_PARSE_ERROR',
      headline: 'PubMed 回傳摘要無法解析——已拒絕處理',
      detail: triage.parseErrors[0].reason,
      meta: fullMeta,
    };
  }

  // Strict ID-set reconciliation: every requested PMID must come back
  if (triage.missingFetchedIds.length > 0) {
    return {
      state: 'live_fail',
      code: 'ID_SET_MISMATCH',
      headline: `PubMed 應取回 ${idList.length} 篇但漏掉 ${triage.missingFetchedIds.length} 篇——已攔截不完整批次`,
      detail: `缺漏 PMID：${triage.missingFetchedIds.slice(0, 8).join('、')}。為避免漏篇，已中止產出交辦包，請稍後重試。`,
      meta: fullMeta,
    };
  }

  const state = pubmedCount > idList.length ? 'live_truncated' : 'live_ok';
  return {
    state,
    triage,
    meta: fullMeta,
  };
}
