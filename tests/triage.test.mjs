import test from 'node:test';
import assert from 'node:assert/strict';

import { parsePubMedTagged } from '../src/parser.mjs';
import { triageFiles, isValidPmidFormat } from '../src/triage.mjs';
import { buildDispatchPack, TASK_PRESETS, P13_QC_TEMPLATE } from '../src/dispatch.mjs';
import { DEMO_FILENAME, DEMO_NBIB_TEXT } from '../src/samples.mjs';

test('isValidPmidFormat validates positive integer strings only', () => {
  assert.equal(isValidPmidFormat('33567185'), true);
  assert.equal(isValidPmidFormat('1'), true);
  assert.equal(isValidPmidFormat('0'), false);
  assert.equal(isValidPmidFormat('-123'), false);
  assert.equal(isValidPmidFormat('0123'), false);
  assert.equal(isValidPmidFormat('ABC123'), false);
  assert.equal(isValidPmidFormat('3356 7185'), false);
  assert.equal(isValidPmidFormat(''), false);
});

test('parsePubMedTagged fails closed on empty, PDF, HTML, and unstructured text', () => {
  for (const bad of ['', '   \n\t ', '%PDF-1.7\n1 0 obj', '<!doctype html><html><body>hi</body></html>', 'Just some random clinical notes without PubMed tags.']) {
    const res = parsePubMedTagged(bad, 'bad.txt');
    assert.ok(res.error, `Expected parse error for input: ${bad.slice(0, 20)}`);
    assert.equal(res.records.length, 0);
  }
});

test('parsePubMedTagged handles UTF-8 BOM, CRLF, and 6-space continuation lines', () => {
  const raw = '\uFEFFPMID- 12345678\r\nDP  - 2025 Feb 1\r\nTI  - Multi-line title\r\n      continued cleanly.\r\nAB  - Line one of abstract.\r\n      Line two of abstract.\r\nTA  - JAMA\r\n';
  const res = parsePubMedTagged(raw, 'crlf.nbib');
  assert.equal(res.error, null);
  assert.equal(res.records.length, 1);
  assert.equal(res.records[0].pmid, '12345678');
  assert.equal(res.records[0].title, 'Multi-line title continued cleanly.');
  assert.equal(res.records[0].abstract, 'Line one of abstract. Line two of abstract.');
  assert.equal(res.records[0].year, '2025');
});

test('triageFiles verifies exact demo dataset accounting: 8 = 2 + 3 + 3', () => {
  const res = triageFiles([{ name: DEMO_FILENAME, text: DEMO_NBIB_TEXT }]);
  assert.equal(res.parseErrors.length, 0);
  assert.equal(res.totalInput, 8);
  assert.equal(res.duplicates.length, 2);
  assert.equal(res.actionable.length, 3);
  assert.equal(res.bibOnlyCount, 1);
  assert.equal(res.pending.length, 1);
  assert.equal(res.conflicts.length, 2);
  assert.equal(res.conflictGroups.length, 1);
  assert.equal(res.heldCount, 3);
  assert.equal(res.accountingBalanced, true);
  assert.equal(res.isFullyComplete, false);
  assert.equal(res.totalInput, res.duplicates.length + res.actionable.length + res.heldCount);

  // Confirm COGENT (20925534) is flagged bibOnly
  const cogent = res.actionable.find((r) => r.pmid === '20925534');
  assert.ok(cogent);
  assert.equal(cogent.bibOnly, true);

  // Confirm OCLA (18230738) conflict is completely isolated out of actionable
  assert.equal(res.actionable.some((r) => r.pmid === '18230738'), false);
  assert.deepEqual(res.conflictGroups[0].diffFields, ['標題', '摘要']);
});

test('triageFiles merges multiple files, folds cross-file duplicates, and marks clean batch complete', () => {
  const fileA = `PMID- 11111111\nDP  - 2024 Jan\nTI  - Trial Alpha.\nAB  - Primary outcome reduced.\nTA  - Lancet\n`;
  const fileB = `PMID- 11111111\nDP  - 2024 Jan\nTI  - Trial Alpha.\nAB  - Primary outcome reduced.\nTA  - Lancet\n\nPMID- 22222222\nDP  - 2024 Feb\nTI  - Trial Beta.\nAB  - Secondary safety finding.\nTA  - BMJ\n`;
  const res = triageFiles([
    { name: 'query1.nbib', text: fileA },
    { name: 'query2.nbib', text: fileB },
  ]);
  assert.equal(res.totalInput, 3);
  assert.equal(res.duplicates.length, 1);
  assert.equal(res.actionable.length, 2);
  assert.equal(res.heldCount, 0);
  assert.equal(res.isFullyComplete, true);
  assert.equal(res.duplicates[0].sourceFile, 'query2.nbib');
  assert.equal(res.duplicates[0].keptSourceFile, 'query1.nbib');
});

test('triageFiles isolates invalid PMID format and missing title without crashing', () => {
  const raw = `PMID- ABC99\nTI  - Bad PMID record.\n\nPMID- 99999999\nDP  - 2024\nAB  - Abstract without title.\n`;
  const res = triageFiles([{ name: 'edge.txt', text: raw }]);
  assert.equal(res.totalInput, 2);
  assert.equal(res.actionable.length, 0);
  assert.equal(res.pending.length, 2);
  assert.equal(res.pending[0].code, 'INVALID_PMID');
  assert.equal(res.pending[1].code, 'MISSING_TITLE');
  assert.equal(res.accountingBalanced, true);
  assert.equal(res.isFullyComplete, false);
});

test('triageFiles mixes valid file and unparseable file safely (partial fail-closed)', () => {
  const good = `PMID- 55555555\nDP  - 2025\nTI  - Good record.\nAB  - Clean abstract.\nTA  - JAMA\n`;
  const res = triageFiles([
    { name: 'good.nbib', text: good },
    { name: 'corrupt.pdf', text: '%PDF-1.5 binary' },
  ]);
  assert.equal(res.parseErrors.length, 1);
  assert.equal(res.parseErrors[0].sourceFile, 'corrupt.pdf');
  assert.equal(res.actionable.length, 1);
  // Batch with any parse error must never claim isFullyComplete
  assert.equal(res.isFullyComplete, false);
});

test('buildDispatchPack generates clean Traditional Chinese brief across all task presets with bibOnly & held separation', () => {
  const res = triageFiles([{ name: DEMO_FILENAME, text: DEMO_NBIB_TEXT }]);
  for (const key of Object.keys(TASK_PRESETS)) {
    const pack = buildDispatchPack(res, key);
    assert.ok(pack.text.includes(TASK_PRESETS[key].docTitle));
    assert.ok(pack.text.includes('PMID 33567185'));
    assert.ok(pack.text.includes('[僅書目・無摘要，補回摘要前禁止推論研究結果或臨床建議]'));
    assert.ok(pack.text.includes('## 二、獨立待補／衝突清單'));
    assert.ok(pack.text.includes('未達全部完成'));
    assert.ok(pack.strippedTagsCount > 0);
  }
  assert.ok(P13_QC_TEMPLATE.includes('OCLA') && P13_QC_TEMPLATE.includes('COGENT'));
});
