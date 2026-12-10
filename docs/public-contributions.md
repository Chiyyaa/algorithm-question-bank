# 訪客題庫投稿：安裝與操作

## 功能與資料

首頁的「＋ 題庫投稿」使用獨立細框按鈕。訪客不必登入，先在裝置內讀取題目頁與答案頁，再核對預覽並同意公開；送出的是題目、選項、標準答案與科目／單元，不是原始 HTML、檔名、成績、瀏覽器指紋或檔案中的個人資訊。

只接受現有「獵妖與修練」題目與結果範本；不符合結構、超過每份 2 MB／100 題，或題目與標準答案無法逐題唯一配對時，顯示「格式不符」並停止。相同題幹但選項／答案不同的內容另列待核對，不會覆寫原題。來源中的「你的答案」不用來當作正確答案。

以題幹／選項及既有別名判斷科目與單元，證據足夠時預選，不猜檔名開頭的數字；證據不足時由投稿者選擇。與兩科內建題庫、已公開協作／訪客題、本批重複題核對。重複題只顯示數量，不顯示可投稿卡片。寫入前由資料庫再次去重；同批不同答案亦不會任意採用第一份。

新題存於既有 Supabase 的 public_contributed_questions。published_question_feed 合併原 published_questions 與訪客新題，原協作權限不變。使用原 published_questions 的序號產生不碰撞的題號；新題保留完整選項、單／複選類型，供題庫、批次查題、二次檢查及已開放測驗讀取。

友列協助題目前維持獨立來源。日後依使用者指示才整合進總題庫；屆時保留 source_request_id、原題號對應與內建 legacy_question_ids，並撤下已整合的共用重複內容。此版不自動整合。

## 必須完成的後台設定

前端可先部署並核對預覽；以下設定未完成時，SUBMISSION_ENABLED 維持 false，不能宣稱已可正式送出。

1. 在既有 Supabase 專案 kzgfbfarihvzuutnkpfu 的 SQL Editor，先確認 public.public_contributed_questions 尚不存在。若已存在，先核對版本，勿重跑初始化。
2. 本機執行 npm run build:contribution-catalog。安裝檔位於 work/public-contribution-setup/setup.sql，包含新增投稿資料表、唯讀合併來源、受限寫入程序及現有題庫對照資料；不清空既有題庫、會員、審核或投稿資料。
3. 在 SQL Editor 執行這份安裝檔。它包含兩個交易：新增功能結構，以及重建「比對用的 metadata」。後者只清理 public_contribution_catalog，不刪題庫。若第一個交易成功但對照資料交易失敗，只重跑 catalog.sql，不重跑初始化。
4. 在 Cloudflare Turnstile 建立 Free widget，使用 Managed 模式，允許 hostname：algorithm-question-bank.winter0101.workers.dev。Site key 是公開值，填入 wrangler.jsonc 的 TURNSTILE_SITE_KEY。
5. 在現有 algorithm-question-bank Worker 的 Settings → Variables and Secrets，新增兩個 **加密 Secret**：SUPABASE_SECRET_KEY、TURNSTILE_SECRET_KEY。前者使用既有 Supabase 專案的服務端 Secret key／service_role key；後者使用這個 Turnstile widget 的 Secret key。請在自己的介面貼上，不貼到聊天室、Git 或公開檔案，也不要改用明文環境變數。
6. 確認兩個後台設定成功，再將 wrangler.jsonc 的 SUBMISSION_ENABLED 改成 true，重新建置、檢查與部署。TURNSTILE_SITE_KEY／SUBMISSION_ENABLED 與公開 SUPABASE_URL 是版本控管的公開設定；服務端 Secret 只由 Cloudflare 保管。
7. Cloudflare Workers Builds 的 watch paths 須涵蓋 worker/**、js/**、css/**、data/**、scripts/**、*.html 與 wrangler.jsonc，讓後續 GitHub main 更新可發布。
8. 在正式站用測試檔先預覽；經使用者明確選擇並送出後核對公開題目、題號連結、友列標記、批次查題及 Cloudflare 記錄。離線合成測試不等同正式環境驗收，勿把測試假題發到正式題庫。

可在 SQL Editor 核對：

```sql
select revision from public.public_contribution_catalog_state;
select count(*) as comparison_records from public.public_contribution_catalog;
select count(*) as batches from public.public_contribution_batches;
select count(*) as visitor_questions from public.public_contributed_questions;
```

## Cloudflare 官方後台紀錄

開啟 Workers & Pages → algorithm-question-bank → Observability／Logs，篩選 event = question_contribution。採用 JSON 物件紀錄欄位，關閉整站 invocation logs；每次投稿完成會記錄 requestId、subject、unit、received、added、duplicates、review、questionIds、historyPruned，錯誤／限制則記錄結果碼。不記錄原始 HTML、作答檔內容、完整題文、Secret、驗證 token 或原始 IP。

2026-12-01 起官方 Observability Free 額度為每日 0.5 GB ingestion、保留七天，沒有額外 ingestion 可買；不升級 Paid、不開 Log Explorer／Logpush。平台日誌有保存期限，不等同永久資料表。官方來源：

- https://developers.cloudflare.com/observability/pricing/
- https://developers.cloudflare.com/workers/observability/logs/workers-logs/
- https://developers.cloudflare.com/turnstile/plans/

## 投稿紀錄 100／50 規則

一次成功處理的送出算一批；同 requestId 重試會回傳原收據，不增加一份紀錄。超過 100 份時，在同一交易中清除最舊歷史，只留最新 50 份。清除範圍只有 public_contribution_batches；已公開題目、答案與獨立的 source_request_id 不會被刪除。題目的 batch_id 外鍵設為 ON DELETE SET NULL，避免連帶刪題。

無效請求不寫入投稿歷史；處理失敗仍可在平台保存期限內查看錯誤事件。Cloudflare 平台日誌本身依官方保存期限輪替，不受資料表 100／50 規則控制。

## 資料版本、限額與費用

Worker 僅優先處理 /api/contributions/*，其他 HTML／CSS／JS／JSON／圖片仍由 Static Assets 直接服務。新增 ASSETS binding 只供投稿時讀取 deployment.json 的題庫版本；不建立 D1、R2、KV、Durable Objects 或新的 Supabase 專案。

Turnstile 會在伺服器驗證 hostname 與 action。RPC 只授權 service_role，匿名使用者沒有直接寫表權限。每個來源每小時最多 20 批、全站每日最多 1,000 題，單次請求上限約 600 KB／100 題；前端會請內容過大的批次拆分。用每日 HMAC 雜湊作限流鍵，不存原始 IP；限流資料 48 小時後清除。

舊流程在題庫更新後手動執行 catalog.sql；安裝下節的版本化自動同步後停止這項操作。發布命令先備妥 deployment.json 指定的完整比對版本，投稿 RPC 只接受已完成版本；同步失敗會停止發布。舊版本保留，讓舊站與回復版本仍可投稿。

原有 Workers／Supabase Free 用量仍有上限；不自動升級。免費額度用盡時可能無法投稿，靜態題庫維持可讀。

## 測試

```text
npm run test:contributions
npm run check:deploy
npm run test:site
npm run test:recheck
npm run test:batch
npm run deploy:check
```

測試使用隔離 PGlite 與本機瀏覽器，不連正式 Supabase。涵蓋 SQL/RLS、禁止匿名直接呼叫、同時寫入所需交易鎖、同批去重、答案差異、冪等重試、限額、101→50 且保留題目、範本辨識、自動分類、兩科／桌機／手機／根路徑／子路徑、公開後立即出現在題庫及批次查題、既有協作相容。使用者提供的 HTML 只在本機透過環境變數指定，不加入公開輸出。

## 暫停與回復

需要暫停新投稿時，先將 SUBMISSION_ENABLED 改成 false 並部署；已公開題目繼續讀取，資料與帳號保留。不要為了回復界面刪除投稿資料表。舊版前端不支援訪客題來源時，題目仍在資料庫，但介面可能不顯示；優先保留此版唯讀來源、只關閉寫入。

需要撤下特定訪客題時，管理員在 SQL Editor 使用明確題號更新 visible=false；不要批量刪題。歷史清理不會觸及此表。

```sql
-- 將 1234567890 換成已確認要撤下的單一題號。
update public.public_contributed_questions set visible=false where id=1234567890;
```


## 投稿比對自動同步（2026-12-06）

### 一次性安裝順序

1. 在既有 Supabase 專案執行 backend/migrations/20261206-versioned-contribution-catalog.sql 一次。先保留目前發布版本；不要重跑初始化。這份交易新增版本表、受限同步 RPC，將目前比對資料複製成可用版本，並讓既有投稿 RPC 依請求版本查表。不改題目、帳號、友列題或投稿歷史；整個交易失敗時不會留下半套結構。已安裝時不要重跑，以查詢驗證為準。
2. Cloudflare Workers & Pages → algorithm-question-bank → Settings → Build → Build variables and secrets：新增 CATALOG_SYNC_SECRET，類型選 Secret，填既有 Supabase 專案的服務端 Secret key（sb_secret_… 或舊 service_role JWT）。在自己的介面填入，不回傳數值；Worker runtime 現有 Secret 維持原設定。此金鑰有服務端權限，不是只限同步的低權限金鑰。它只供可信任建置；不對外部 PR、分支預覽或本機預覽提供。維持預覽建置關閉。
3. 原有 main 建置：Build command 維持 npm run build && npm run check:deploy；Deploy command 維持 npm run deploy:cloudflare；Root /。watch paths 至少包含 *.html、js/**、css/**、data/**、images/**、scripts/**、worker/**、backend/migrations/**、tests/**、static-assets.json、package*.json、wrangler.jsonc、.github/workflows/static-site.yml。後續結構遷移仍須人工審閱與安裝；自動同步不執行任意 SQL。
4. 完成前兩步才推送本次版本。用這次 main 自動建置驗證同步檢查成功，再核對正式 deployment.json 與下方查詢；首次比對版本已由遷移橋接，通常顯示 reused:true。以隔離資料庫測試分段新版本上傳，不發假題到正式站。

Cloudflare 建置與執行時密鑰分開：[官方設定文件](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/)。本機人工發布也要由使用者透過私密環境提供 CATALOG_SYNC_SECRET；腳本不讀取 Wrangler 私密設定、不輸出金鑰，也不自動將建置密鑰部署為 Worker binding。

### 發布與失敗處理

- npm run build 及 npm run check:deploy 仍為離線操作，不連正式資料庫。npm run sync:contribution-catalog 只同步，不發布；npm run deploy:cloudflare 先檢查實際輸出，再同步，成功才發布。
- 版本沿用公開題庫的內容雜湊，所有中文／英文別名與 batch_variants 共用同一份產生邏輯。更新比對演算法或格式時須另行規劃版本升級，不能假設相同資料雜湊代表不同演算法相容。
- 分段 payload 上限 450 KB；伺服器驗證每段 SHA-256、分段收據與原始筆數後才將版本標為 ready。網路／429／5xx 最多重試三次；已完成分段可安全重試。驗證完成前投稿不能使用該版本。ready 版本不可被同步程序覆寫。
- 已完成版本只做狀態查詢，不重傳；GitHub Actions 僅做離線測試，正式同步／發布仍由原有 Cloudflare 流程負責。勿在兩平台同時另建發布程序。
- 同步失敗：Cloudflare 建置失敗、舊站繼續使用自己的完整版本。同步完成但 Wrangler 發布失敗：新舊比對資料並存，舊站仍可投稿；修正後重跑建置會重用已完成版本。
- 回復：在 Cloudflare 回復先前已發布 Worker 版本，保留其 deployment.json 對應比對版本。回復程式碼後若重新發布，仍用受保護發布腳本；不要刪表或回復資料庫來配合介面回退。
- 版本比較中繼資料目前保留供回復，不自動刪除。每個題庫新版本會增加 Supabase 儲存用量；一般介面更新不增加版本。定期查看既有 Free 儲存／流量與 Cloudflare Builds 免費額度，接近上限時先停建置並評估清理，不自動升級、不承諾無限免費。清理須先確認沒有部署仍使用該版本。

### 驗證

```sql
select revision,ready,record_count,input_count,ready_at
from public.public_catalog_versions order by created_at desc;
```

將目前 deployment.json 的 contributionCatalogRevision 對應到 ready=true 的列。舊 public_contribution_catalog_state 保留作遷移前快照，不再代表最新版。禁止匿名／登入者直接讀版本表或呼叫同步 RPC；只有 service_role 可呼叫，寫表由受限 SECURITY DEFINER 程序執行。

```text
npm run build
npm run build:contribution-catalog
npm run test:catalog-sync
npm run check:deploy
npm run test:contributions
```

隔離 PGlite 測試涵蓋舊版橋接、匿名／登入拒絕、不可直接改版本、分段雜湊／筆數核對、缺段拒絕、回應遺失後重試、新舊版本並行、全部實際比對資料相同、金鑰不出現在錯誤／日誌、同步失敗不執行發布。這些測試不代表真實 Turnstile 或訪客投稿已在正式環境實測。


## 2026-12-09 登入投稿與存取管理（已啟用，取代上方免登入操作）

新版入口合併至 collaborate.html。管理員／協作者登入才能預覽及投稿；使用者身分保留供日後功能，不啟用對決。所有新題仍按同一格式配對、去重與公開規則處理，原始檔只留在本機；Turnstile、每來源20批／小時與全站1000新題／日維持。帳號申請、使用紀錄與封鎖的權限及安裝順序以README「2026-12-09 投稿入口、帳號與整站存取管理」為準。

先安裝新增的20261209-account-portal.sql，再發布新版Worker，最後由管理員確認查題正常後啟用「完成存取保護」。初次SQL不立即關閉舊公開入口，避免在新站部署前中斷現有查題。完成保護後公開讀取只能經 /api/public-bank/*；快取最多60秒，因此投稿後的跨節點顯示可能延遲。過往上文「免登入／立即公開」描述屬舊版行為，不能當作新版保證。

整站封鎖會讓靜態請求也經Worker並計入額度；清單快取30秒，並非跨節點即時封鎖。資料庫讀取失敗採503，不放行被封鎖請求。沒有替使用者升級方案，也沒有查得即時剩餘用量。新資料不自動刪除；群組／申請達容量時停止新增，須另外審閱處理，不自行批量清理。


2026-12-09 已完成本節一次性SQL、Cloudflare新版發布及舊直讀入口撤權，狀態schema=1、legacyReadsEnabled=false；不要重跑20261209或更早的初始化／遷移。正式部署來源aa2c4da、Cloudflare版本57e55347-8744-4cd5-8840-1b654690856c。一般後續更新仍沿用Git推送與既有自動同步，不需再貼SQL。


2026-12-10：僅訪客使用狀況改為保留最後連線在一小時內的群組，在新活動彙整或管理員更新後臺時清除逾時資料；套用20261210-visitor-retention.sql時清理既有逾時群組。無獨立排程，無人訪問時不會準時清除。帳號申請、題目、IP封鎖及操作紀錄不在此次自動清理範圍。詳見README「使用狀況保留一小時」。
