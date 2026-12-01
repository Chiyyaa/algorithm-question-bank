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

每次題庫 JSON 更新或友列題整合後，都重新執行 npm run build:contribution-catalog，在 SQL Editor 執行新 catalog.sql，再發布相同題庫版本。它只重建比對用資料，不刪正式題目。deployment.json 的 contributionCatalogRevision 與資料庫版本不一致時，RPC 拒絕新增，避免舊比對資料誤放行重複題。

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
