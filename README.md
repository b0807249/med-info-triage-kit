# 藥師新知分流工具（`med-info-triage-kit`）

> **抓新文、攔撤稿與缺摘要交給本機程式硬算；讀懂臨床意義才交給 AI。**

這是一個給臨床藥師與醫療人員使用的**純前端開源工具**：點一下藥師預設主題（`GLP-1`、`抗凝血`、`腎臟／SGLT2i`、`抗生素`）或自訂英文藥名，直接查公開 PubMed 近 14／30 天新入庫文獻；程式先挑出隨機試驗與臨床指引、鎖定無摘要條目防 AI 看標題腦補、把撤稿與勘誤獨立拉出警示，最後一鍵複製繁體中文交辦包貼進 ChatGPT／Claude／Gemini（或下載 `.md` 放進桌面版 AI 資料夾記憶區）。

- **線上直接試用（GitHub Pages）**：https://b0807249.github.io/med-info-triage-kit/
- **追蹤連結範例（打開自動選好主題與天數、不自動連線）**：
  - GLP-1 近 14 天：https://b0807249.github.io/med-info-triage-kit/#topic=glp1&d=14
  - 抗凝血近 30 天：https://b0807249.github.io/med-info-triage-kit/#topic=anticoag&d=30
- **完全不連網之單檔離線版**：下載 [`med-info-triage-offline.html`](./med-info-triage-offline.html)（含 CSP `connect-src 'none'`，院內無外網電腦雙擊即可解析本機 `.nbib`／`.txt`）。

![三區產品導覽圖：左邊程式先幫你把關，右邊一鍵帶走丟給 AI](./docs/product_guide.png)

---

## 為什麼不直接把 PubMed 結果丟進聊天 AI 處理？

| 比較項目 | 直接丟給聊天 AI 整理 | 先過本機程式，再貼交辦包給 AI |
|---|---|---|
| **斷線／限流處理** | 抓不到常回「本期無新文」或靠舊記憶硬答 | **紅燈硬擋**：逾時、HTTP 429 或筆數對不起來一律清空停用，絕不假報 0 篇 |
| **撤稿與勘誤警示** | 容易混在一般清單裡被忽略 | 優先抽離 `Retracted Publication`、`Published Erratum`、`Expression of Concern` 與 NLM 撤稿／更正關聯 |
| **無摘要條目** | AI 容易只看標題就推論臨床結論 | 自動鎖標「無摘要・僅列書目」，交辦包明令禁止推論結果 |
| **PubMed 機讀雜訊** | 原始 `.nbib` 含大量作者地址與 MeSH 標籤吃掉額度 | 濾除冗餘標籤，隨機試驗／指引附完整摘要、一般新文僅列標題控制總字數 |
| **重複與衝突核對** | 大批量易漏算，同 PMID 不同標題常被靜默覆蓋 | 強制守恆 `輸入 = 副本 + 隨機試驗／指引 + 一般新文 + 撤稿／待補／衝突`；欄位不同整組隔離不覆蓋 |

### 紅燈硬擋範例（連線逾時或醫院同 IP 撞 429 限流）

可在網址列加上 `#simulate=timeout`（或 `#simulate=429`）安全演練紅燈硬擋而不消耗網路請求：

![紅燈硬擋實機畫面](./docs/screenshot_error.png)

---

## 資料流向與誠實邊界

本專案**沒有自己的後端伺服器**，也不追蹤、不記錄任何使用者查詢：

1. **開頁零連線**：開啟 GitHub Pages 預設顯示帶日期的教學驗證示範（0 次 NCBI 請求）；開啟主題追蹤連結（`#topic=...&d=...`）也只還原選單、不自動發送查詢。
2. **按下「查最新文獻」才連線**：你的瀏覽器直接向美國國家醫學圖書館公開介面（`https://eutils.ncbi.nlm.nih.gov`）查詢近 14／30 天入庫（CRDT）公開文獻（單次上限 30 篇，超過明示截斷數）。線上版透過瀏覽器 CSP 限制只准連往此網域；**請僅輸入公開藥名或臨床主題，切勿輸入病人資料**。
3. **分流與檔案匯入全在本機**：解析、去重、撤稿隔離與組裝交辦包皆於你的瀏覽器內完成；手動匯入 `.nbib`／`.txt` 不會上傳。
4. **分區依據不是實證品質評分**：「隨機試驗／臨床指引」是依 PubMed `Publication Type` 精確字串比對（`Practice Guideline`、`Guideline`、`Consensus Development Conference`、`Randomized Controlled Trial`、`Systematic Review`、`Meta-Analysis`）排閱讀順序。近 14 天剛入庫的新文常尚未完成類型標註（`In-Process`／`Publisher`），會先留在一般清單。
5. **外部送出界線**：按下「複製交辦包」後自行貼入 ChatGPT／Claude／Gemini 屬你對該服務的送出，請僅使用公開文獻。若希望完全零對外連線，請下載單檔離線版 [`med-info-triage-offline.html`](./med-info-triage-offline.html)。

---

## 測試用公開範例檔

- [`samples/demo_pubmed_teaching.nbib`](./samples/demo_pubmed_teaching.nbib)：預設 10 筆教學驗證檔（含重複副本、隨機試驗、無摘要鎖定、撤稿、勘誤與缺 PMID）。
- [`samples/demo_pubmed_8records.nbib`](./samples/demo_pubmed_8records.nbib)：8 筆本機匯入測試檔（含同 PMID 欄位衝突隔離驗證）。

---

## 本機建置與自動驗證（Node.js 20+，零外部套件）

```bash
# 1. 重建線上版 index.html（NCBI 白名單 CSP）與離線單檔 med-info-triage-offline.html（零連網 CSP）
node scripts/build.mjs

# 2. 執行 12 項確定性解析、類型分區、撤稿優先、衝突順序獨立性與六態查詢單元測試
node --test tests/triage.test.mjs

# 3. 執行主機白名單、離線版零 fetch、CSP 與隱私關鍵字掃描
node scripts/verify_hygiene.mjs
```

---

## 作者與授權

- 作者：**Jacky Huang（Po-Yu Huang）**
- 個人入口：https://jackyhuangmd.com/
- 筆記站（AI 腸識）：https://lab.jackyhuangmd.com/
- 授權：[MIT License](./LICENSE)
