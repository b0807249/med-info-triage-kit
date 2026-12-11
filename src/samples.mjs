// Honest, explicitly labeled teaching & verification demo dataset (authentic PubMed MEDLINE format).
// Zero PHI, zero unpublished research, zero hospital internals.
// Exercises EVERY safety gate in one batch:
//   10 input records = 1 exact duplicate + 4 Zone A (incl. 1 bib-only) + 2 Zone B (incl. 1 bib-only)
//                    + 3 held (1 Retracted Publication + 1 Published Erratum + 1 Missing PMID)
//   Verify: 10 = 1 + (4 + 2) + 3 -> 10 = 1 + 6 + 3 (balanced, bibOnlyCount = 2).

export const DEMO_FILENAME = 'demo_pubmed_teaching.nbib';
export const DEMO_CAPTURE_DATE = '2026-12-11';

export const DEMO_NBIB_TEXT = `PMID- 33567185
OWN - NLM
STAT- MEDLINE
DP  - 2021 Mar 18
TI  - Once-Weekly Semaglutide in Adults with Overweight or Obesity (STEP 1).
LID - 10.1056/NEJMoa2032183 [doi]
AB  - BACKGROUND: Obesity is a global health challenge with few pharmacologic options.
      METHODS: Double-blind trial enrolling 1961 adults with BMI >=30 (or >=27 with >=1
      weight-related condition) without diabetes, randomized 2:1 to once-weekly
      semaglutide 2.4 mg or placebo plus lifestyle intervention for 68 weeks.
      RESULTS: Mean body-weight change was -14.9% with semaglutide vs -2.4% with placebo
      (difference -12.4 percentage points; 95% CI, -13.4 to -11.5; P<0.001). Nausea and
      diarrhea were the most common adverse events.
FAU - Wilding, John P H
AU  - Wilding JPH
AD  - University of Liverpool, Liverpool, United Kingdom.
PT  - Clinical Trial, Phase III
PT  - Journal Article
PT  - Randomized Controlled Trial
TA  - N Engl J Med
JT  - The New England journal of medicine
MH  - Adult
MH  - Obesity/drug therapy
CRDT- 2021/02/10 17:12

PMID- 37952131
OWN - NLM
STAT- MEDLINE
DP  - 2023 Dec 14
TI  - Semaglutide and Cardiovascular Outcomes in Obesity without Diabetes (SELECT).
LID - 10.1056/NEJMoa2307563 [doi]
AB  - METHODS: Multicenter double-blind trial in 17,604 adults aged >=45 years with
      preexisting cardiovascular disease and BMI >=27 without diabetes, randomized to
      once-weekly semaglutide 2.4 mg or placebo.
      RESULTS: Primary composite cardiovascular endpoint occurred in 569/8803 (6.5%)
      with semaglutide vs 701/8801 (8.0%) with placebo (HR 0.80; 95% CI, 0.72 to 0.90;
      P<0.001). Permanent discontinuation for adverse events: 16.6% vs 8.2%.
FAU - Lincoff, A Michael
AU  - Lincoff AM
AD  - Cleveland Clinic, Cleveland, OH, USA.
PT  - Journal Article
PT  - Randomized Controlled Trial
TA  - N Engl J Med
JT  - The New England journal of medicine
MH  - Cardiovascular Diseases/prevention & control
CRDT- 2023/11/11 16:00

PMID- 18230738
OWN - NLM
STAT- MEDLINE
DP  - 2008 Jan 22
TI  - Influence of omeprazole on the antiplatelet action of clopidogrel associated with aspirin (OCLA).
LID - 10.1016/j.jacc.2007.06.064 [doi]
AB  - METHODS: Double-blind placebo-controlled trial in 124 patients undergoing coronary
      stent implantation receiving aspirin and clopidogrel, randomized to omeprazole
      20 mg/day or placebo for 7 days.
      RESULTS: On day 7, mean VASP platelet reactivity index (PRI) was 39.8% with placebo
      vs 51.4% with omeprazole (P<0.0001).
FAU - Gilard, Martine
AU  - Gilard M
PT  - Journal Article
PT  - Randomized Controlled Trial
TA  - J Am Coll Cardiol
CRDT- 2008/01/23 09:00

PMID- 20925534
OWN - NLM
STAT- MEDLINE
DP  - 2010 Nov 11
TI  - Clopidogrel with or without Omeprazole in Coronary Artery Disease (COGENT — 範例刻意省略摘要以驗證僅書目鎖).
LID - 10.1056/NEJMoa1007964 [doi]
FAU - Bhatt, Deepak L
AU  - Bhatt DL
PT  - Journal Article
PT  - Randomized Controlled Trial
TA  - N Engl J Med
CRDT- 2010/10/07 06:00

PMID- 33567185
OWN - NLM
STAT- MEDLINE
DP  - 2021 Mar 18
TI  - Once-Weekly Semaglutide in Adults with Overweight or Obesity (STEP 1).
LID - 10.1056/NEJMoa2032183 [doi]
AB  - BACKGROUND: Obesity is a global health challenge with few pharmacologic options.
      METHODS: Double-blind trial enrolling 1961 adults with BMI >=30 (or >=27 with >=1
      weight-related condition) without diabetes, randomized 2:1 to once-weekly
      semaglutide 2.4 mg or placebo plus lifestyle intervention for 68 weeks.
      RESULTS: Mean body-weight change was -14.9% with semaglutide vs -2.4% with placebo
      (difference -12.4 percentage points; 95% CI, -13.4 to -11.5; P<0.001). Nausea and
      diarrhea were the most common adverse events.
FAU - Wilding, John P H
AU  - Wilding JPH
PT  - Clinical Trial, Phase III
PT  - Journal Article
PT  - Randomized Controlled Trial
TA  - N Engl J Med
JT  - The New England journal of medicine
CRDT- 2021/02/10 17:12

PMID- 90000001
OWN - NLM
STAT- In-Process
DP  - 2026 Dec
TI  - [教學範例] 剛入庫尚待標註類型之 GLP-1 真實世界停藥率觀察研究（示範 In-Process 新文歸入一般清單）.
AB  - 本筆為教學測試用公開結構範例，示範近 14 天剛進入 PubMed 且 STAT 為 In-Process、尚未完成 Publication Type 標註的新文，會先歸入一般清單而非遺漏。
PT  - Journal Article
TA  - Demo Clin Pharm
CRDT- 2026/12/10 08:00

PMID- 90000002
OWN - NLM
STAT- Publisher
DP  - 2026 Dec
TI  - [教學範例] 僅含標題之藥局衛教短評（無摘要・示範僅書目鎖定）.
PT  - Letter
TA  - Demo Clin Pharm
CRDT- 2026/12/09 08:00

PMID- 90000003
OWN - NLM
STAT- MEDLINE
DP  - 2026 Nov
TI  - [教學範例] 示範撤稿標記（Retracted Publication）會被優先隔離，不混入正常清單.
AB  - 本筆為教學測試紀錄，示範當 PubMed 標記 Retracted Publication 時，本機規則會將其優先拉進紅色核對區。
PT  - Journal Article
PT  - Randomized Controlled Trial
PT  - Retracted Publication
TA  - Demo Clin Pharm
CRDT- 2026/12/08 08:00

PMID- 90000004
OWN - NLM
STAT- MEDLINE
DP  - 2026 Dec
TI  - [教學範例] 示範勘誤更正通知（Published Erratum：劑量表更正）獨立提醒.
AB  - 本筆為教學測試紀錄，示範 Published Erratum 會被獨立拉出提醒藥師人工確認。
PT  - Published Erratum
TA  - Demo Clin Pharm
CRDT- 2026/12/07 08:00

OWN - NLM
DP  - 2026 Dec
TI  - [教學範例] 刻意移除 PMID 的測試紀錄（示範缺來源識別碼隔離）.
AB  - 本筆為教學測試紀錄，刻意移除 PMID 欄位以驗證缺件隔離與帳目守恆。
TA  - Demo Clin Pharm
`;
