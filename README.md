# 學習題庫

演算法、作業系統與英文共用同一套靜態原始碼。正式來源只有 [Chiyyaa/algorithm-question-bank](https://github.com/Chiyyaa/algorithm-question-bank)。

使用者已於 2026-11-30 確認停止 GitHub Pages 題庫，舊網址僅自動前往 [Threads](https://www.threads.com/@_.kai_0811/replies)。GitHub 保留唯一原始碼，帳號與協作資料仍使用原 Supabase。

## 功能現況

| 科目 | 測驗單元 | 測驗預選 |
| --- | --- | --- |
| 演算法 | U7、U8 | U8 |
| 作業系統 | U6、U7、U8、U9 | U8 |

OS U2～U5 保留題庫，僅退出測驗選單。挖寶單元已從網站入口、批次查題及公開 JSON／圖片下架；本次不更動或刪除資料庫資料。搜尋、篩選、答案顯隱、HTML 批次查題／匯入、隨機測驗、協作／審核、帳密登入、日夜模式與響應式功能沿用原站。經典對決已從網站側欄下架，後續另行規劃，未驗證跨站實戰。

依使用者指示，考前必會、背景音樂與首頁提醒從公開輸出移除。原始碼中待人工刪除的殘留檔案見 [手動刪檔清單](docs/manual-cleanup.txt)。不批量刪檔，不清空使用者瀏覽器儲存資料。

[英文題庫](https://algorithm-question-bank.winter0101.workers.dev/english-Giselle/) 與原有語音發音保留。[大禮包](https://github.com/Chiyyaa/algorithm-question-bank/releases/tag/v2026.11.24-coursereader) 仍使用 11/24 發行的 CourseReader_Windows.zip，不複製進 Cloudflare。

## 架構

- GitHub 管理唯一原始碼；Cloudflare 使用 static-assets.json 允許清單及 dist 建置結果。
- Cloudflare Workers Static Assets 直接服務靜態檔；只有 /api/contributions/* 投稿請求優先執行 Worker。投稿使用原 Supabase，不建立 D1、R2、KV 或 Durable Objects。
- GitHub Pages 僅提供轉址頁，不再發布題庫。Cloudflare 使用根網域；頁面、模組、題庫及圖片皆以相對路徑載入，保留原子路徑相容性測試。
- Cloudflare 沿用原 Supabase 專案、帳號、資料庫、RLS 與 RPC。部署不執行 SQL 結構遷移；一次安裝自動同步後，發布時只同步版本化的投稿比對資料，不重建帳號、不重跑 schema。
- 前端 collaboration-config.js 僅含可公開的 Supabase URL / publishable key；service_role、secret、環境檔、資料庫設定、測試截圖與原始測驗檔不得進入 dist。

## 建置與本地驗證

使用 Node.js 24（最低 22.13）。純靜態建置與檢查不需要安裝套件：

~~~sh
npm run build
npm run check:deploy
npm run preview
~~~

預覽會列出根路徑與 /algorithm-question-bank/ 兩個網址；預設停用正式 Supabase 連線。僅需人工核對正式後端時，使用 node scripts/preview.cjs --live-backend。

需要 Wrangler、瀏覽器或資料庫測試時才執行 npm ci。Wrangler 固定為 4.168.0。npm run deploy:check 只做封裝檢查；npm run test:site 檢查實際輸出頁面。瀏覽器套件若未安裝可執行 npx playwright install chromium；測試也支援 PLAYWRIGHT_CHANNEL=msedge。

每次建置先驗證輸入和已有輸出，逐檔更新允許清單中的內容，不刪目錄。若 dist 出現已不在清單內的舊檔，建置會停止，列出需要人工處理的路徑，避免舊資料跟著發布。新增公開資源必須明確加入 static-assets.json。

deployment.json 含來源 commit 與各公開檔案 SHA-256，供核對兩平台版本；本機未提交修改需搭配檔案雜湊核對，不能只看來源 commit。

## Cloudflare 免費正式部署

1. 使用者在自己的介面登入 Cloudflare，確認帳號維持 Workers Free；不接受任何付費升級。
2. 在本機執行 npx wrangler login，使用者自行完成瀏覽器授權。不要把權杖貼到聊天室或提交 Git。
3. 執行 npm run build、npm run check:deploy、npm run deploy:check。
4. 完成下方自動同步的一次性設定，再執行 npm run deploy:cloudflare。它先驗證輸出、同步並核對投稿比對版本，成功才呼叫 Wrangler；缺少加密建置密鑰或同步失敗會停止發布。部署名稱固定為 algorithm-question-bank。以命令實際回傳的 workers.dev 網址為準，不猜測帳號子網域。
5. 把確切正式來源加入下節的 Supabase CORS；保留 Pages 來源。
6. 核對部署網址的首頁、英文、協作、migration.html、deployment.json 和題庫資源。跨站帳號與協作需人工驗收；對決仍維護，標示未驗證。

### 後續由 GitHub 更新 Cloudflare

GitHub main 的網站變更由 Cloudflare Workers Builds 建置並發布。GitHub Actions 的 .github/workflows/static-site.yml 只執行建置與部署檔案檢查，沒有 Pages artifact、Pages 發布工作或 Pages 寫入權限；不會重新啟用舊站。

Cloudflare Workers & Pages → algorithm-question-bank → Settings → Build，維持連接 Chiyyaa/algorithm-question-bank 的 main；Build command 為 npm run build && npm run check:deploy，Deploy command 為 npm run deploy:cloudflare，Root directory 為 /。預覽建置關閉。若自動建置未完成，可在確認既有授權有效後使用相同原始碼人工部署；不要建立第二個自動部署流程。

## Supabase 控制台設定與驗收

1. 保留原專案 kzgfbfarihvzuutnkpfu，URL／publishable key 維持不變。
2. Edge Function manage-collaborators 的 Secret COLLAB_ALLOWED_ORIGINS 設為 https://chiyyaa.github.io,https://algorithm-question-bank.winter0101.workers.dev。Origin 只含協定與主機，不含路徑、不含結尾斜線、不使用萬用字元。保留既有其他必要來源；不要在聊天室列出其他伺服器密鑰。
3. 此修改是伺服器端設定，不需要改前端、RLS 或資料庫。以兩個來源各自 OPTIONS 預檢，確認回傳精確的 Access-Control-Allow-Origin 與 Vary: Origin。陌生來源仍應拒絕。不要藉測試建立或重設真實使用者密碼。
4. Auth → URL Configuration：核對 Site URL 與 Redirect URLs。既有 Site URL 為 http://localhost:3000，現有帳密 token API 不使用回呼，本次保留；未來啟用郵件或 OAuth 前須改成實際正式站並核對回呼。若控制台已使用郵件回呼／OAuth，加入實際使用的正式站回呼完整路徑，保留 Pages 路徑；目前前端使用帳密 token API，沒有新增 OAuth 流程。
5. 若原本有第三方 OAuth，供應商回呼仍指向同一 Supabase 的 /auth/v1/callback；網站 redirectTo 允許清單與供應商回呼不是同一項設定。未啟用的 OAuth 不為本次部署新增。
6. 兩站分別登入同一既有測試帳號，核對角色、公開題庫、本人草稿、審核頁。任何建立草稿、送審或核准等資料寫入，先由使用者指定測試帳號與測試資料。

## 瀏覽器資料遷移

不同來源的 localStorage、sessionStorage、IndexedDB 不共享，Supabase 共用帳號也不會讓瀏覽器登入狀態自動搬移。現版未使用 IndexedDB；測驗進度在記憶體中，換頁或重新整理會重設，需先完成本輪測驗。

Pages 停用前已使用舊站 migration.html 匯出本機資料。已有備份可在 Cloudflare 的 migration.html 選檔檢查，再按「匯入缺少的資料」；舊 Pages 網址停用後無法再透過舊頁面匯出。工具只允許既有偏好與歷史私人題目鍵，排除 session/token/房間憑證；不讀取 sessionStorage、不傳送伺服器、不覆寫同名資料、不刪舊站資料。舊版私人題目保留為歷史原始資料，不重新啟用私人題庫功能。備份可能含私人內容，勿提交 Git 或分享公開連結。

公開／已送審協作資料保留於原 Supabase；未儲存的表單內容不在備份內，需先處理完畢。日夜偏好仍依台北 06:00／18:00 到期切換，過期偏好不會強制延長。

## 免費限制與費用

2026-11-26 查核官方文件：Workers Free 每版本最多 20,000 個靜態資源、單檔 25 MiB。直接服務靜態資源的請求免費且不限量，靜態儲存無額外費用；投稿 API 使用 Worker 免費請求額度；run_worker_first 只指定 /api/contributions/*，靜態資源不強制進入 Worker 程式。

Workers Builds Free 目前為每月 3,000 分鐘、同時 1 個建置。此案無付費資源綁定。Supabase 仍使用既有免費專案，其資料庫、Auth、流量等用量另計；不能保證任意流量永遠無限制。未來若要付費或加入服務，須另行確認。

官方資料：[Static Assets 計費](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/)、[Workers 限制](https://developers.cloudflare.com/workers/platform/limits/)、[Builds 額度](https://developers.cloudflare.com/workers/ci-cd/builds/limits-and-pricing/)、[Supabase Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls)。

## 回復方案

- 正式站失敗時，回復 Cloudflare 的先前成功版本，無須變更資料庫或搬回資料；Pages 已停用，不再是可直接使用的備用入口。
- Cloudflare 控制台選擇先前成功版本 Rollback，或在原始碼建立 revert commit 再部署；避免改寫 Git 歷史或強推。
- 若未來要恢復 Pages，必須另行確認後重建只發布 dist 的流程並重新啟用 Pages；不要直接公開整個儲存庫。
- 暫停 Cloudflare 自動建置即可停止新版本推送，保留 GitHub 單一來源。此案不刪 Worker、不刪帳號、不刪資料庫。
- 換回舊站時，原站瀏覽器資料仍在；若在新站新增了本機資料，先匯出保留。兩邊均不自動清除。

## 驗證範圍

自動檢查涵蓋公開檔案允許清單、大小／數量、JSON、來源雜湊、根路徑／專案子路徑引用、備份憑證隔離／衝突／容量不足、圖片相容與維護標示。瀏覽器檢查涵蓋公開輸出頁面與資源。

真實 Cloudflare 部署、Supabase 控制台設定、兩站登入／角色／審核、跨站多人實戰與完整下載，均須記錄實測結果；未完成時明確列為未驗證。歷史 tests/run.cjs、essentials.cjs、notice.cjs 等保留供查考，不再作為目前功能規格。

## 正式網址更名紀錄

2026-11-26 經使用者確認，帳號子網域由 morris-yu0215 改為 winter0101，Worker 由 algorithm-question-bank-test 改為 algorithm-question-bank。舊 workers.dev 網址已停止服務，不假設有自動轉址；GitHub Pages 原網址不變。更名後須各站重新登入；舊站備份工具當時回報 0 項可匯出資料，其他裝置或瀏覽器的資料不在本次檢查範圍內。更名前已保留原資料庫，沒有資料庫遷移。

Cloudflare 更名必須同步本檔、wrangler.jsonc、Workers Builds 連線及 Supabase COLLAB_ALLOWED_ORIGINS，避免下一次發布使用舊名稱。若要回復正式站，使用 Cloudflare 先前成功版本；不要假設原帳號子網域永遠能重新取得。

## GitHub Pages 停用紀錄

2026-11-30 經使用者確認，停用 chiyyaa.github.io/algorithm-question-bank/，僅保留 Cloudflare 對外服務。停站前目前瀏覽器的備份工具回報已匯出 3 項資料，不含登入憑證；其他裝置與瀏覽器未檢查。GitHub 儲存庫、既有題庫、歷史版本與 Supabase 不刪除。Supabase 既有允許來源設定未在這次停站中更動；上文提到 Pages 的後端設定及更名紀錄屬歷史相容性資訊，不代表 Pages 仍提供網站。

## 舊 GitHub Pages 網址轉址

2026-11-30 經使用者另行確認，舊 Pages 網址重新發布為單純轉址頁，前往 https://www.threads.com/@_.kai_0811/replies。pages-redirect/index.html 使用瀏覽器跳轉及 meta refresh，並提供手動連結；404.html 為相同內容，讓舊題庫子路徑也能跳轉。這是靜態頁跳轉，不是伺服器 HTTP 301。

.github/workflows/pages-redirect.yml 只上傳 pages-redirect 中的兩個 HTML，不上傳 dist、題庫、程式或 Supabase 設定；只有轉址目錄或自身設定變更才觸發。原 static-site.yml 仍只執行檢查。Cloudflare 正式站及其原始碼、免費方案維持不變。前述 Pages 停用段落為處理歷程；目前 Pages 僅作 Threads 轉址，不是題庫備用站。

## 分科網址與分類

首頁為 `/BeMYaeweareaespa/`，演算法 `/algorithm-Karina/`，作業系統 `/os-Ningning/`，英文 `/english-Giselle/`。根網址開啟後由前端切換到首頁；舊 `?subject=os&unit=u9&question=1` 題目連結仍可使用。科目網址會保留單元參數，支援直接開啟、重新整理及瀏覽器上一頁。

建置從原有 index.html／english.html 產生四個目錄入口，沒有另建一份網站；後續新增的 Worker Script 僅處理投稿 API。GitHub Pages 的 Threads 轉址不變。同來源、不同路徑共用原有瀏覽器儲存與 Supabase 設定，無需搬移學習資料。

兩科側欄移除協作／審核入口（首頁入口保留），底部依使用者提供的時間表顯示各科時段，沿用無印配色、細線、留白與對齊數字。

作業系統預設開啟 U8。側欄展開時，☰ 旁顯示「返回首頁」，收合後隱藏；英文側欄亦同。分頁圖示使用使用者提供的照片。

作業系統 U7 起、演算法 U8 起，題庫篩選與卡片標記分為單選題／複選題；未來更高單元沿用。以來源題型為準；缺少來源標記時，只在完整答案可唯一對應完整選項時分類，其他保留「選擇題（未分類）」。爭議題維持原標記，不修改原始答案。較早單元沿用選擇題。

## 二次檢查

演算法／作業系統的批次查題頁可切換「批次查答案」與「二次檢查」。匯入作答後的題目頁 HTML，沿用原有題幹、選項及題庫版本核對規則，再比較已保存的單選、複選或填空內容。

只列出「作答錯誤」與「無法核對」兩區，沿用檔案原始題號；答對題不顯示，全部可核對且正確時下方保持空白。未勾選／未保存、部分填空缺漏、圖片、無法對應、爭議／衝突版本與題庫載入不完整均列為無法核對，不算答對。若整份 HTML 沒有可讀取的題目欄位，直接顯示匯入錯誤。

支援 HTML 內真正保存的 checked 勾選與 value 填空內容；不執行匯入檔案的程式、不讀取它的網站儲存資料、不上傳檔案、不回寫題庫。若來源下載功能沒有把作答寫入 HTML，本頁不能恢復遺失的內容。填空依題庫文字及可辨識的格式核對，保留大小寫與 O/o、Ω/ω 等差異，不推算代數等價式。輸入限制維持 2 MB／100 題。

執行 npm run build、npm run check:deploy、npm run test:recheck、npm run test:site。二次檢查測試以兩科實際題庫建立合成作答檔，在根路徑／子路徑與桌機／手機驗證對錯、未知、選項重排、衝突答案、載入失敗及切換取消；不連正式 Supabase，也不發布使用者原始 HTML。

## 單元主題標示

「選擇單元」卡片在 U7 起的編號下方固定第二行顯示小字主題，標題區保留相同高度，讓題數與按鈕對齊，搜尋頁上方同步顯示「科目｜單元 · 主題」。主題保存在 js/units.js 的 topic 欄位，單元識別碼、名稱與題庫內容沿用。

| 單元 | 作業系統 | 演算法 |
| --- | --- | --- |
| U7 | 程序同步 | 選擇問題與順序統計 |
| U8 | 死結 | 基本資料結構 |
| U9 | 主記憶體管理 | 雜湊表 |

較早單元及合併單元維持原標示；未設定主題的後續單元先顯示編號，待確認主題後再填入 topic。

## 訪客題庫投稿

首頁新增「＋ 題庫投稿」細框入口。免登入，題目／標準答案 HTML 符合範本後，先辨識科目／單元並去重，確認送出後即公開於友列協助題；批次查題共用相同來源。原始檔案不公開。投稿事件在 Cloudflare 官方後台 Logs 查看，Supabase 歷史超過 100 份即縮減為最新 50 份，已公開題目與來源編號保留。友列題日後依使用者指示才整合到總題庫。

完整的後台設定、範本、版本同步、免費額度、測試及暫停／回復方式見 [訪客投稿部署說明](docs/public-contributions.md)。初次部署必須先完成資料庫安裝、Turnstile 與加密 Secret，再啟用 SUBMISSION_ENABLED；未完成時只提供預覽，不宣稱正式送出已可用。


## 2026-12-02 題庫整合

作業系統 U10「虛擬記憶體」新增 150 題（單選、複選、填空各 50），開放搜尋、批次查題與測驗；作業系統預設仍為 U8。U9 提供檔案的題目已由原題庫及整合題涵蓋；3 題「網站未顯示答案」保留現有答案，不以參考答案覆寫。

目前兩科共 117 題友列題整合到總題庫：演算法 U5 60 題、作業系統 U2 23 題、U7 32 題、U9 2 題。題號、原題幹、選項、答案、中英文別名及來源保留，舊題目連結沿用；沒有刪除 Supabase 題目或投稿歷史。data/shared-bank-integration.json 只在內容仍與整合快照一致時排除友列顯示，新投稿與後續取代版本繼續顯示。3 題歷史選擇題仍缺完整選項，保留可查答案狀態，不虛構選項、不強行納入測驗。

這次更新當時採用手動 catalog.sql 同步；安裝下方 2026-12-06 自動同步後，後續更新不再手動執行它，也不重跑 setup.sql。驗證指令：node tests/bank-integration.cjs。


作業系統中英合併題的查題規則：中文題幹與英文題幹各自對應同一個總題庫題號，選擇題另保留各語言的完整選項及對應答案（batch_variants），共用程式碼選項沿用；填空題保留單語 question_aliases。匯入其中一種語言即可，不要求中英文同時出現。選項不符、填空格數不同及既有爭議題仍需人工核對。後續增加中英合併題時，應一併提供兩組單語對應資料；不可依語意翻譯猜答案。


若 Supabase SQL Editor 顯示 Query is too large，改用產生器輸出的 parts-manifest.json 所列分段 SQL，依序各自執行；不要把所有分段重新合併貼入。各段可重跑，最後一段會檢查前面各段的完成收據後才切換比對版本，先前的比對資料在完成前保留。僅清理比對中繼資料，不觸及題目及投稿歷史。驗證指令：npm run test:catalog-parts。


## 2026 聖誕限定首頁

僅科目首頁加入銀白聖誕、可關閉飄雪、卡片／底部積雪、滑鼠掃雪、互動鈴鐺。鈴聲固定啟用，不提供鈴聲開關；首次點擊或鍵盤操作後解鎖音訊。首頁加入原創合成音樂盒背景樂，預設開啟，可單獨關閉背景音樂而不影響鈴鐺；減少動態偏好預設關閉飄雪與裝飾動畫。進入題庫或背景分頁時暫停特效、鈴聲及背景音樂。

雪量依 Asia/Taipei 日期自動切換：2026/12/2–12/10 30%、12/11–12/20 60%、12/21–2027/1/2 90%。2027/1/3 00:00 起移除聖誕樣式，保留原首頁 DOM、日夜模式與所有入口；開著的頁面每 30 秒及回到前景時重新核對日期。沒有預覽日期或雪量手動調整控制。


## 2026-12-04 演算法 U9／U10 更新

依 Algorithms_U9-U10_Question_Bank.txt 新增題目：U9 原有 53 題依題幹、完整選項與正確答案比對為重複並略過，保留原題號與內容，補入 7 題後共 60 題；新增 U10「動態規劃」60 題。各單元皆單選、複選、填空各 20 題，開放題庫搜尋與批次查題。演算法測驗範圍仍為 U7／U8。答案保留使用者提供來源，未宣稱另行驗證其學理正確性。保留數學符號、程式碼、矩陣索引、文字表格與多空格答案順序。更新前需同步同版本投稿比對資料。驗證：node tests/algorithm-u9-u10.cjs。


## 2026-12-05 演算法 U11

新增 U11「貪婪演算法」60 題，依單選、複選、填空及相似主題排序，來源題型各 20 題。整理編號 41、53、54 保留原答案但列為爭議題，不自動套用查題答案；59 保留原站對「題幹3個、表格4個物品」的數量提醒。一般填空篩選顯示17題，爭議題篩選另顯示3題。保留來源ID、題幹、選項順序、表格、虛擬碼與大小寫；原站解析建議與原答案分開呈現。開放題庫搜尋及批次查題，演算法測驗仍維持 U7／U8。驗證：node tests/algorithm-u11.cjs。


## 2026-12-06 投稿比對自動同步

一次安裝完成後，更新 GitHub main 會由原有 Cloudflare Workers Builds 執行「建置 → 檔案檢查 → 同步比對版本 → 核對完成 → 發布」。首頁、科目網址、友列題及人工整合規則不變；不用每次貼 SQL。一般介面更新若題庫版本未變，只做一次狀態查詢，不重傳題庫。

首次需在既有 Supabase 執行 backend/migrations/20261206-versioned-contribution-catalog.sql 一次，然後在 Cloudflare Settings → Build → Build variables and secrets 設定加密 Secret CATALOG_SYNC_SECRET，使用既有專案的服務端 Secret key。它具有服務端權限，僅交由可信任的 main 建置使用，不是低權限公開金鑰。不要貼入聊天、Git 或公開前端；與 Worker runtime 的 SUPABASE_SECRET_KEY 分開設定。維持預覽建置關閉。

部署命令沿用 npm run deploy:cloudflare；不得改回直接 wrangler deploy 繞過同步檢查。初次安裝順序、watch paths、測試與回復方式見 [自動同步操作](docs/public-contributions.md#投稿比對自動同步2026-12-06)。不增加套件、付費服務或儲存產品；既有免費額度仍適用。


## 2026-12-06 電腦版首頁排列

951px 起，首頁改為上排演算法／作業系統、下排英文置中，三張卡片同寬；首頁文字約放大 15%，沿用日夜與既有節慶樣式。較窄螢幕沿用原排列與字級。首頁英文卡片顯示「暫未開放」並原生停用，保留英文資料、程式及原網址，未新增存取限制；這次只暫停首頁入口。後續恢復入口可回復原連結與文字。


## 演算法 U10 題目解析（2026-12-07）

答案按鈕旁新增「顯示解析」，目前僅演算法 U10 內建 60 題提供內容。解析獨立收合，預設關閉，不受顯示全部答案影響；切換單元或重新進入時恢復收合，不寫瀏覽器儲存。第一次點開才下載獨立解析 JSON，同頁後續題目重用，下載失敗可重試，不妨礙原答案功能。

32 題有「上一步／下一步／重新推導」，依檔案的計算階段逐步閱讀；矩陣鏈、LCS、背包的表格依目前步驟填入，未推導格子不先展示數值，不自動播放。文字與表格內容以文字安全呈現，無印配色隨日夜模式切換，寬表可在手機內部左右捲動。

解析與題號、來源 ID、題幹／題型／完整選項／答案的 SHA-256 綁定；共用題、取代版本及變更內容不套用舊解析。題目內容變更時須重新核對解析與綁定，不能只沿用題號。資料位於 data/algorithm-u10-explanations.json；原 data/algorithm-u10.json 未變，投稿比對版本亦維持不變，不需要資料庫遷移。

來源為使用者提供的 Algorithm_U10_60題逐題解析.txt；60 題文字保留，檔案雜湊與每題文字雜湊供核對。第23、33、35、40、45、55、60題在解析中標示答案需核對，第42、51、54題標示格號對應假設。原標準答案、查題與既有判分本次均不改動，解析中的不同判讀不是對原答案的同步修正。未擅自更正題幹的 LCS 術語，於解析說明子序列與子字串的差別。

驗證：npm run test:explanations、npm run check:deploy、node tests/algorithm-u9-u10.cjs。GitHub 執行 node tests/explanations.cjs --data-only，核對 60 題綁定、原始題庫不變、文字完整、疑義提醒，以及獨立重算的矩陣鏈／LCS／背包／裝配線；本機瀏覽器另測懶載入、預設收合、答案獨立、分步重設、表格、手機與根／子路徑、載入重試與題目變更保護。


2026-12-07：演算法題庫入口預設改為 U10；首頁、切換科目及未指定單元的演算法網址沿用同一設定。明確指定其他單元的連結仍開啟該單元；演算法測驗仍為 U7／U8，作業系統預設仍為 U8。


## 2026-12-09 指定文字檔答案採用

依使用者確認，以 algo7.txt、algo10.txt、algo11.txt 為本次指定判分依據。三份各 60 題均與既有題庫唯一對應，按完整選項文字及填空順序核對後，答案內容皆一致，沒有缺題。維持網站題號、題目順序、題幹、選項順序、答案與來源；本次不重新編排或匯入重複題。

演算法 U7 第 6、13、16、18、24、25、35、49、57、58、59 題及 U11 第 41、53、54 題恢復原來源的選擇／填空題型，共 14 題。這些題目重新參與一般題庫篩選、批次查題、二次檢查及原本已開放的測驗流程。保留 answer_note 的原始疑義說明；採用來源答案作為判分標準不代表已排除學理或題面問題。U11 一般填空篩選恢復 20 題，取代上方歷史紀錄中的 17 題與 3 題爭議狀態。

U10 的 60 題與解析不變，7 題解析警告仍保留。其他單元及科目的爭議標記不在本次範圍，演算法測驗單元仍維持 U7／U8。題型更新會產生新的投稿比對版本，透過既有受保護部署自動同步，不重跑資料庫遷移。驗證：node --experimental-vm-modules tests/algorithm-u7-bank.cjs、node tests/algorithm-u11.cjs、npm run test:catalog-sync、npm run check:deploy。


## 2026-12-09 投稿入口、帳號與整站存取管理（已啟用）

首頁只保留「題庫投稿」，使用 collaborate.html；contribute.html 僅導向同一入口。舊協作草稿、手動編輯、送審與題目審核介面撤下，歷史程式與資料不批量刪除。公開題庫的題號、排序、選項、答案、解析與既有友列資料不變。

身分分為 admin（管理員）、contributor（協作者）、user（使用者）。只有前兩者可投稿；使用者身分先保留，不啟用對決。後端驗證 Supabase Auth 真正身分、啟用狀態與封鎖狀態，不採信前端角色。既有帳號未被重建或改密碼，自訂 username 由管理員明確指定，過渡期可用原 Email 登入。新增帳號使用內部登入識別，不向公眾揭露既有 Email。

新增／重設／停用本人帳號先提出申請，由管理員核對聯絡方式及本人身分後核准或拒絕。申請不能要求管理員身分，停用必須登入且只限本人。申請與登入套用 Worker Rate Limiting API（每來源、每操作、每節點約10次／分鐘），申請另需 Turnstile。新增／重設密碼只在核准成功當次回傳管理員，不存進紀錄、不自動寄信；管理員私下交付。執行中結果不明會標 needs_check，避免自動重試重複變更密碼。

管理員可看近期頁面活動、來源 IP、概略瀏覽器／系統、路徑（不含查詢參數）、彙整請求數與峰值。近5分鐘有頁面活動僅表示「近期使用中」，不代表精確在線人數。沒有持續心跳或自動輪詢。請求約30秒節流彙整（120次批次另提早彙整）；程序回收、分鐘邊界、分散節點、瀏覽器標頭與共用IP會影響準確度。每個IP＋瀏覽器群組觀測分鐘值達120次顯示「⚠ 請求頻繁，請檢查」，不自動封鎖。訪客群組上限5000、帳號申請上限3000；達上限停止新增，不自動刪除舊紀錄。IP為安全查核資料，僅管理員可讀；不收集裝置指紋、精確位置、原始檔或密碼。

封鎖可依帳號或已觀測IP，期限1小時或永久，支援手動解封、原因與稽核紀錄；不能封鎖管理員帳號或目前管理員自己的IP。IP封鎖在 Worker 回傳頁面與資源前檢查，涵蓋整站。帳號封鎖針對經驗證的登入身分；清除登入狀態可能轉成匿名讀者，要擋整個來源需另用IP封鎖，共用IP可能影響同網路其他人。封鎖清單按節點快取約30秒，變動最多約30秒生效，已下載或瀏覽器快取的內容無法收回。

友列題、題數與取代版本改經 /api/public-bank/*，只允許固定科目／單元及500題分頁，按正規化路徑快取60秒，每IP每節點約100次／分鐘。新投稿公開可延遲最多約60秒，不能宣稱跨節點立即可見。最後透過管理員「完成存取保護」關閉舊Supabase公開直讀與計數RPC，包括原投稿表的欄位層級SELECT授權；不關閉整個Data API，不影響Auth或管理員資料。

整站封鎖需要 run_worker_first=["/*"]，因此頁面、圖片與靜態JSON的網路請求也會消耗Workers請求額度。全站檢查依賴Workers與Supabase；若額度用盡或檢查失敗，可能連靜態頁面也暫停（503或平台限制回應）。不自動升級，不新增D1／R2／KV／Durable Objects，沒有量測或承諾剩餘額度。

啟用順序：先審閱並在既有專案安裝 backend/migrations/20261209-account-portal.sql 一次（只增加新功能，保留舊公開讀取），確認 site_portal_status.schema=1 與原帳號身分；再推main，沿用Cloudflare受保護部署。管理員用原Email及原密碼登入新版，設定自訂帳號並確認投稿／查題正常後，按「完成存取保護」。不得重跑舊schema、投稿初始化或20261206遷移。正式環境尚未套用本次SQL、登入及封鎖時，不宣稱功能已上線。

回復：保留新表與帳號，先暫停新發布。如需回復先前依賴Supabase直讀的舊前端，須另外審閱恢復該舊版需要的SELECT／計數RPC授權；單純回復Worker並不會恢復已撤銷的資料庫權限。不得刪表或重跑初始化。一般解封使用新版後台；不能以刪紀錄解封。

本次驗證：npm run test:portal、npm run test:portal:ui、node tests/public-contributions-ui.cjs、node tests/public-contributions-worker.cjs、npm run test:site、npm run test:routes、npm run test:catalog-sync、npm run check:deploy、node tests/explanations.cjs --data-only。舊協作UI測試仍保留作歷史參考，不能當新版介面規格。


2026-12-09 正式啟用紀錄：20261209-account-portal.sql 已在既有 Supabase 成功安裝一次，禁止重跑。site_portal_status 回傳 schema=1、legacyReadsEnabled=false；原有1位管理員及4位協作者保留。正式程式來源 aa2c4dacaa6ef01901cdf83d36e2168cf9c92bd3，Cloudflare版本57e55347-8744-4cd5-8840-1b654690856c，GitHub檢查48337303117成功。已以原管理員登入狀態核對新投稿介面、管理後台、活動紀錄及保護完成提示；U7 60題、OS U9 147題正常讀取且題序維持。舊anon題庫讀取、欄位層級content讀取與計數RPC權限均為false，service_role讀取保留。沒有建立正式測試帳號、投稿假題或封鎖真實訪客；新增帳號／重設密碼／封鎖期限與解封的行為驗證為本機隔離測試，不冒稱已對正式使用者執行。自訂username尚由管理員自行指定，原Email／原密碼可作過渡登入。


## 2026-12-10 投稿與後臺分頁調整

collaborate.html 僅負責登入、申請與投稿；管理員可切換至 admin.html 後臺監控。後臺以帳號申請、帳號身分、使用狀況、IP封鎖、操作紀錄分頁，帳號名單選取後才顯示編輯內容。前端隱藏不代替後端授權，管理資料仍只限有效管理員讀取，手動更新不輪詢。

新註冊不收聯絡方式或申請身分；申請說明必填，提示「我是[學號]」。本人設定密碼並通過既有註冊驗證後，立即啟用為使用者，無須管理員審核；管理員可在帳號身分頁變更為協作者、停用／啟用及設定非管理員密碼。舊待審申請仍可由管理員處理。登入後本人可變更密碼。密碼為8～128字元的大小寫英文或數字，不要求混合種類，不存入操作紀錄或瀏覽器儲存。須同步 Supabase Auth 密碼最短長度為8、無種類混合要求。密碼操作遇不明結果不自動重試。

帳號不再提供封鎖功能，改由管理員停用／重新啟用；停用由後端拒絕登入及投稿，不封鎖匿名公開閱讀。IP仍可整站封鎖1小時或永久並手動解封。舊帳號封鎖紀錄保留但不再用於網站存取判定。請求頻繁提醒與既有容量限制保留。

新增遷移20261210-admin-console.sql僅鬆綁舊申請聯絡欄位與投稿作者非空限制，不改既有題目。不得重跑20261209或更早遷移。帳號清理由另外核對的明確清單執行，與一般發布分開，不包含在建置或自動部署程序內。


## 2026-12-10 使用狀況保留一小時

訪客群組以 last_seen（最後連線時間）判斷，只列出最近一小時仍有活動的紀錄。新增遷移20261210-visitor-retention.sql建立固定一小時的service_role限定清理RPC及時間索引，並在原site_record_visit彙整流程內先清除逾時群組；後臺更新先驗證管理員，再執行同一清理RPC，使用資料庫回傳的截止時間篩選紀錄。畫面也排除逾時資料。

套用遷移時一併清理既有逾時訪客紀錄，不改帳號、題目、IP封鎖或操作紀錄。繼續活動的同一群組沿用既有彙整計數，並非精確的每小時請求數；逾時刪除後重訪會重新建立及計數。沒有新增定時器、輪詢或排程服務：全站無訪問且後臺未更新時不會準時刪除，下一次記錄新活動或後臺更新才清除。既有5000群組上限及30秒彙整維持。

此政策取代上方歷史紀錄中的「訪客紀錄不自動刪除」，其他資料保留政策不變。遷移需在新版Worker發布前安裝；一般之後部署不重跑遷移。


## 2026-12-11 考科對戰

新增首頁英文左側的考科對戰入口、exam-battle.html，沿用現有登入帳號。題池僅演算法U11、作業系統U9；每場8題20分鐘，真人代碼房及不限次數的電腦排位／練習，無驗證題，自由切題，雙方完成才公開答案。排行榜兩科分開、前10名及自己名次，三位白銀電腦對手標示身分且可被玩家超越。個人資料可改顯示名稱及密碼。

段位門檻0／60／150／270／420；勝利45／35／25／20／20分、落敗0／0／0／-10／-15、和局20／10／10／10／10。每季首次升新段位贈Buff，勝利雙倍或落敗免扣，和局保留；另有2場勝負局降階保護。電腦程度機率依確認規則。所有評分與結算由後端驗證，原測驗練習單元及題庫內容順序不變。

完整規則、權限、故障作廢重算及啟用步驟見docs/exam-battle.md。新SQL為backend/migrations/20261211-exam-battle.sql，須審閱後在既有Supabase安裝，再透過原Git／Cloudflare自動部署；不可重跑舊duel或投稿初始化。本節記錄實作，不代表正式資料庫已安裝或上線，正式狀態另以交付完成紀錄核對。


考科對戰真人技能庫「🍋 檸檬水來襲」已於2026-12-11確認啟用；20261211-exam-skills.sql已在既有Supabase成功套用，禁止重跑。規則、初始／升階庫存、影片同步及免費服務請求影響見[考科對戰說明](docs/exam-battle.md)。既有帳號初始贈送完整、無舊段位倒補，兩表RLS開啟；匿名技能呼叫與直接寫入均拒絕。沿用Git main自動部署，未新增付費服務。


檸檬水狂歡節：每日電腦／真人排位答對至少5題可獲檸檬水，兩科合計每天最多3次；每日可領1張當日有效的懸賞令，排位開場前使用，隨機標記自己的題目，答對固定額外+50分。[完整規則與啟用說明](docs/lemon-festival.md)。管理員額外10次補發已於2026-12-11執行，不是一般部署步驟。
