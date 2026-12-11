import test from 'node:test';
import assert from 'node:assert/strict';

import { parsePubMedTagged } from '../src/parser.mjs';
import { triageFiles, isValidPmidFormat, classifyRecord } from '../src/triage.mjs';
import { buildDispatchPack, TASK_PRESETS, P13_QC_TEMPLATE } from '../src/dispatch.mjs';
import { fetchPubMedRecent } from '../src/pubmed_client.mjs';
import { parseBookmarkHash, buildBookmarkHash, checkQueryPrivacy } from '../src/topics.mjs';
import { DEMO_FILENAME, DEMO_CAPTURE_DATE, DEMO_NBIB_TEXT } from '../src/samples.mjs';

test('isValidPmidFormat validates positive integer strings only', () => {
  assert.equal(isValidPmidFormat('33567185'), true);
  assert.equal(isValidPmidFormat('0'), false);
  assert.equal(isValidPmidFormat('-12'), false);
  assert.equal(isValidPmidFormat('0123'), false);
  assert.equal(isValidPmidFormat('ABC'), false);
});

test('parsePubMedTagged fails closed on empty, PDF, HTML, XML error, and unstructured text', () => {
  for (const bad of ['', '  \n ', '%PDF-1.7\n1 0 obj', '<!doctype html><html></html>', '<?xml version="1.0"?><eFetchResult><ERROR>bad</ERROR></eFetchResult>', 'random text without tags']) {
    const res = parsePubMedTagged(bad, 'bad.txt');
    assert.ok(res.error);
    assert.equal(res.records.length, 0);
  }
});

test('parsePubMedTagged preserves multi-value PT array, STAT, CRDT, and retraction links', () => {
  const raw = '\uFEFFPMID- 12345678\r\nSTAT- In-Process\r\nCRDT- 2026/12/10 08:00\r\nDP  - 2026 Dec\r\nTI  - Multi-line\r\n      title.\r\nPT  - Journal Article\r\nPT  - Randomized Controlled Trial\r\nEIN - Lancet. 2026;1:2\r\nTA  - Lancet\r\n';
  const res = parsePubMedTagged(raw, 'crlf.nbib');
  assert.equal(res.error, null);
  assert.equal(res.records.length, 1);
  assert.deepEqual(res.records[0].pubTypes, ['Journal Article', 'Randomized Controlled Trial']);
  assert.equal(res.records[0].stat, 'In-Process');
  assert.equal(res.records[0].crdt, '2026/12/10 08:00');
  assert.equal(res.records[0].retractionLinks.length, 1);
  assert.equal(res.records[0].retractionLinks[0].tag, 'EIN');
});

test('classifyRecord prioritizes Retraction/Erratum over RCT, separates Zone A vs Zone B strictly by exact PT', () => {
  const rctAndRetracted = classifyRecord({ pubTypes: ['Journal Article', 'Randomized Controlled Trial', 'Retracted Publication'], retractionLinks: [] });
  assert.equal(rctAndRetracted.bucket, 'alert');

  const rctOnly = classifyRecord({ pubTypes: ['Journal Article', 'Randomized Controlled Trial'], retractionLinks: [] });
  assert.equal(rctOnly.bucket, 'zoneA');

  const journalOnly = classifyRecord({ pubTypes: ['Journal Article'], retractionLinks: [] });
  assert.equal(journalOnly.bucket, 'zoneB');

  const veterinaryRct = classifyRecord({ pubTypes: ['Randomized Controlled Trial, Veterinary'], retractionLinks: [] });
  assert.equal(veterinaryRct.bucket, 'zoneB');

  const einLinked = classifyRecord({ pubTypes: ['Journal Article'], retractionLinks: [{ tag: 'EIN', value: 'Erratum in ...' }] });
  assert.equal(einLinked.bucket, 'alert');
});

test('triageFiles verifies teaching demo exact accounting: 10 = 1 dup + 4 ZoneA + 2 ZoneB + 3 held', () => {
  const res = triageFiles([{ name: DEMO_FILENAME, text: DEMO_NBIB_TEXT }], { kind: 'demo', captureDate: DEMO_CAPTURE_DATE });
  assert.equal(res.parseErrors.length, 0);
  assert.equal(res.totalInput, 10);
  assert.equal(res.duplicates.length, 1);
  assert.equal(res.zoneA.length, 4);
  assert.equal(res.zoneB.length, 2);
  assert.equal(res.actionable.length, 6);
  assert.equal(res.bibOnlyCount, 2);
  assert.equal(res.alerts.length, 2);
  assert.equal(res.pending.length, 1);
  assert.equal(res.conflicts.length, 0);
  assert.equal(res.heldCount, 3);
  assert.equal(res.accountingBalanced, true);
  assert.equal(res.isFullyComplete, false);
});

test('triageFiles includes pubTypes in conflict detection (order-independent per Sol S16)', () => {
  const recA = 'PMID- 77777777\nDP  - 2026\nTI  - Same Trial.\nAB  - Same abstract.\nTA  - JAMA\nPT  - Journal Article\n';
  const recB = 'PMID- 77777777\nDP  - 2026\nTI  - Same Trial.\nAB  - Same abstract.\nTA  - JAMA\nPT  - Randomized Controlled Trial\n';
  const r1 = triageFiles([{ name: 'a.nbib', text: recA }, { name: 'b.nbib', text: recB }]);
  const r2 = triageFiles([{ name: 'b.nbib', text: recB }, { name: 'a.nbib', text: recA }]);
  assert.equal(r1.conflicts.length, 2);
  assert.equal(r2.conflicts.length, 2);
  assert.equal(r1.actionable.length, 0);
  assert.equal(r2.actionable.length, 0);
  assert.ok(r1.conflictGroups[0].diffFields.includes('文獻類型'));
});

test('parseBookmarkHash only accepts preset topic slugs and 14/30 windows (ignores free-text injection)', () => {
  assert.deepEqual(parseBookmarkHash('#topic=anticoag&d=30'), { topicId: 'anticoag', days: 30, simulate: null, hasExplicitTopic: true });
  assert.deepEqual(parseBookmarkHash('#topic=patient_name_secret&d=999'), { topicId: 'glp1', days: 14, simulate: null, hasExplicitTopic: false });
  assert.equal(parseBookmarkHash('#simulate=timeout').simulate, 'timeout');
  assert.equal(buildBookmarkHash('renal', 30), '#topic=renal&d=30');
});

test('checkQueryPrivacy blocks Taiwan ID format and warns on CJK text', () => {
  const blocked = checkQueryPrivacy('A123456789 semaglutide');
  assert.equal(blocked.blocked, true);
  const cjk = checkQueryPrivacy('血糖藥');
  assert.equal(cjk.blocked, false);
  assert.ok(cjk.warning);
  const ok = checkQueryPrivacy('semaglutide');
  assert.equal(ok.blocked, false);
  assert.equal(ok.warning, null);
});

test('fetchPubMedRecent handles true_zero without calling efetch', async () => {
  let calls = 0;
  const mockFetch = async () => {
    calls += 1;
    return {
      ok: true,
      status: 200,
      json: async () => ({ esearchresult: { count: '0', idlist: [], querytranslation: '"xyz"[tiab]', errorlist: { phrasesnotfound: [] } } }),
    };
  };
  const out = await fetchPubMedRecent({ query: '"xyz"[tiab]', days: 14, fetchImpl: mockFetch, betweenDelayMs: 0 });
  assert.equal(out.state, 'true_zero');
  assert.equal(calls, 1);
});

test('fetchPubMedRecent fails closed on 429, typo phrasesnotfound, bad JSON, and ID-set mismatch', async () => {
  const out429 = await fetchPubMedRecent({
    query: 'semaglutide',
    fetchImpl: async () => ({ ok: false, status: 429 }),
    betweenDelayMs: 0,
  });
  assert.equal(out429.state, 'live_fail');
  assert.equal(out429.code, 'RATE_LIMIT_429');

  const outTypo = await fetchPubMedRecent({
    query: 'semaglutideezzz',
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({ esearchresult: { count: '0', idlist: [], errorlist: { phrasesnotfound: ['semaglutideezzz'] } } }),
    }),
    betweenDelayMs: 0,
  });
  assert.equal(outTypo.state, 'live_fail');
  assert.equal(outTypo.code, 'QUERY_TERM_NOT_FOUND');

  // ID-set mismatch: esearch returned 2 IDs, efetch returned only 1 record
  let step = 0;
  const outMismatch = await fetchPubMedRecent({
    query: 'semaglutide',
    fetchImpl: async () => {
      step += 1;
      if (step === 1) {
        return { ok: true, status: 200, json: async () => ({ esearchresult: { count: '2', idlist: ['111', '222'], querytranslation: 'semaglutide' } }) };
      }
      return { ok: true, status: 200, text: async () => 'PMID- 111\nDP  - 2026\nTI  - Only one.\nPT  - Journal Article\n' };
    },
    betweenDelayMs: 0,
  });
  assert.equal(outMismatch.state, 'live_fail');
  assert.equal(outMismatch.code, 'ID_SET_MISMATCH');

  // Simulation hooks never hit network
  const simOut = await fetchPubMedRecent({ query: 'semaglutide', simulate: 'timeout', fetchImpl: () => { throw new Error('must not call fetch'); } });
  assert.equal(simOut.state, 'live_fail');
  assert.equal(simOut.code, 'TIMEOUT');
});

test('fetchPubMedRecent succeeds with live_truncated when pubmedCount > retmax', async () => {
  let step = 0;
  const mockFetch = async () => {
    step += 1;
    if (step === 1) {
      return { ok: true, status: 200, json: async () => ({ esearchresult: { count: '85', idlist: ['101', '102'], querytranslation: 'glp1' } }) };
    }
    return {
      ok: true,
      status: 200,
      text: async () =>
        'PMID- 101\nDP  - 2026\nTI  - Trial One.\nAB  - Results positive.\nPT  - Randomized Controlled Trial\nTA  - NEJM\n\n' +
        'PMID- 102\nDP  - 2026\nTI  - Fresh Note.\nPT  - Journal Article\nSTAT- In-Process\nTA  - JAMA\n',
    };
  };
  const out = await fetchPubMedRecent({ query: 'glp1', days: 14, retmax: 2, fetchImpl: mockFetch, betweenDelayMs: 0 });
  assert.equal(out.state, 'live_truncated');
  assert.equal(out.triage.pubmedCount, 85);
  assert.equal(out.triage.truncatedCount, 83);
  assert.equal(out.triage.zoneA.length, 1);
  assert.equal(out.triage.zoneB.length, 1);
  assert.equal(out.triage.bibOnlyCount, 1);

  const pack = buildDispatchPack(out.triage, 'morning');
  assert.ok(pack.text.includes('命中 85 篇，本次取回前 2 篇'));
  assert.ok(pack.text.includes('Randomized Controlled Trial'));
  assert.ok(pack.text.includes('[無摘要・禁止推論結果]'));
});

test('buildDispatchPack carries demo warning, PT labels, bibOnly locks, and held section', () => {
  const res = triageFiles([{ name: DEMO_FILENAME, text: DEMO_NBIB_TEXT }], { kind: 'demo', captureDate: DEMO_CAPTURE_DATE });
  for (const key of Object.keys(TASK_PRESETS)) {
    const pack = buildDispatchPack(res, key);
    assert.ok(pack.text.includes('示範資料（教學驗證範例'));
    assert.ok(pack.text.includes('## 一、重點摘要區'));
    assert.ok(pack.text.includes('## 三、獨立核對區'));
    assert.ok(pack.text.includes('禁止推論研究結果或臨床建議'));
  }
  assert.ok(P13_QC_TEMPLATE.includes('OCLA') && P13_QC_TEMPLATE.includes('COGENT'));
});
