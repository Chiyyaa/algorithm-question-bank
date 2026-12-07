import { createExplanationController } from './explanations.js?v=20261207';
import { mergeQuestionVersions } from './question-versions.js?v=20261030-replace1';
import { createQuestionLinkController } from './question-links.js?v=20261118-os78';
import { initPractice } from './practice.js?v=20261125-os-practice';
import { practiceUnits } from './practice-core.js?v=20261125-os-practice';
import { curatePublishedQuestions } from './question-curation.js?v=20261031-bank1';
import { escapeHtml, normalize, highlight, searchableText, getTypeLabel, splitChoiceUnit, questionDisplayType } from "./utils.js?v=20261017-formats1";
import { mistakenAnswer } from "./custom-questions.js?v=20261029-no-private";
import { initNavigation } from "./navigation.js";
import { SUBJECTS, getUnit, mergeCollaborationUnits } from "./units.js?v=20261118-os78";

import { loadPublishedQuestions, collaborationEnabled, publishedCounts } from "./collaboration-api.js?v=20261030-replace1";
import { initAppearance, initHomeMotion } from './appearance.js?v=20261029-muji2';
import { initBatch } from './batch.js?v=20261118-os78';

// Resolve resources before history changes the visible directory.
const siteBase = new URL('../', import.meta.url);
let documentBase = document.querySelector('base');
if (!documentBase) { documentBase = document.createElement('base'); document.head.prepend(documentBase); }
documentBase.href = siteBase.href;
const routeNames = {home:'BeMYaeweareaespa', algorithm:'algorithm-Karina', os:'os-Ningning'};
function routeHref(subject = 'home', unit, question) {
    const url = new URL(routeNames[subject] + '/', siteBase);
    if (unit) url.searchParams.set('unit', unit);
    if (question != null) url.searchParams.set('question', question);
    return url.pathname + url.search;
}
const initialParams = new URLSearchParams(location.search);
const initialSubject = Object.keys(routeNames).find(key => key !== 'home' && location.pathname === new URL(routeNames[key]+'/',siteBase).pathname) || initialParams.get('subject');
initAppearance();

const clearHomeMotion = initHomeMotion();

const QUESTIONS = [];
const sharedCounts = new Map();
let currentSubject = null;
let currentUnit = null;
let requestVersion = 0;
let loading = false;
let ready = false;
let pendingQuestionTarget = null;
const { updateBackToTop, setSidebarOpen } = initNavigation({
    onSelectUnit: selectUnit,
    onSwitchSubject() {
        enterSubject(currentSubject?.id === 'algorithm' ? 'os' : 'algorithm');
        if (matchMedia('(max-width:850px)').matches) setSidebarOpen(false);
    }
});
const practice = initPractice({
    getContext: () => ({subjectId: currentSubject?.id, unitId: currentUnit?.id}),
    onVerificationFailed() {
        history.replaceState({ ...history.state, questionBank: { view: 'home' } }, '', routeHref());
        leaveSubject(true);
    },
    async loadQuestions(subjectId, unitId) {
        if (!practiceUnits(subjectId).includes(unitId)) throw new Error('目前開放演算法 U7、U8、作業系統 U6～U10。');
        // U5 uses the published shared bank and has no built-in JSON file.
        const unit = getUnit(subjectId, unitId) || (unitId === 'u5' ? {dataUrl:null,sharedOnly:true} : null);
        if (!unit) throw new Error('此單元尚無可用題庫，請稍後重試。');
        let builtIn = [];
        if (unit.dataUrl) {
            const response = await fetch(new URL(unit.dataUrl, import.meta.url), {cache:'no-cache',signal:AbortSignal.timeout(15000)});
            if (!response.ok) throw new Error('題庫無法載入，請稍後重試。');
            builtIn = await response.json();
            if (!Array.isArray(builtIn) || !builtIn.length) throw new Error('題庫格式不正確。');
        }
        const shared = await curatePublishedQuestions(await loadPublishedQuestions(subjectId, unitId), subjectId, unitId);
        return mergeQuestionVersions(builtIn,shared);
    }
});
// Do not restore or connect to rooms while classic duels are under maintenance.
try { sessionStorage.removeItem('question_bank_duel_v1'); } catch {}
if (history.state?.duelResume) history.replaceState({...history.state,duelResume:false},'');
const PAGE_SIZE = 25;
const batch = initBatch({
    enrichRows: (rows,entries) => questionLinks.enrichBatch(rows,entries),
    getUnits: subject => SUBJECTS.find(s => s.id === subject)?.units.filter(u => u.dataUrl || u.sharedOnly) || [],
    async loadUnit(subjectId, unitId) {
        const unit = getUnit(subjectId, unitId);
        if (!unit) throw new Error('單元不存在。');
        let builtIn = [];
        if (unit.dataUrl) {
            const response = await fetch(new URL(unit.dataUrl, import.meta.url), {cache:'no-cache',signal:AbortSignal.timeout(15000)});
            if (!response.ok) throw new Error('題庫無法載入。');
            builtIn = await response.json();
            if (!Array.isArray(builtIn) || builtIn.some(q => !q || !Number.isSafeInteger(q.id) || typeof q.question !== 'string' || typeof q.correct_answer !== 'string')) throw new Error('題庫格式不正確。');
        }
        try {
            const shared = await curatePublishedQuestions(await loadPublishedQuestions(subjectId, unitId), subjectId, unitId);
            return {questions:mergeQuestionVersions(builtIn,shared),warning:''};
        } catch { return {questions:builtIn,warning:'共用題庫暫時無法載入，目前僅比對內建題目。'}; }
    }
});
let currentPage = 1;
let currentFilter = "all";
const answersVisible = new Set();
const answersHidden = new Set();
const ANSWER_DISPLAY_KEY = "question_bank_answers_shown_v1";
let answersShown = false;
try { answersShown = localStorage.getItem(ANSWER_DISPLAY_KEY) === "true"; } catch { /* Session-only fallback. */ }

function setAnswersShown(shown) {
    answersShown = shown;
    answersVisible.clear();
    answersHidden.clear();
    try { localStorage.setItem(ANSWER_DISPLAY_KEY, String(shown)); } catch { /* Keep controls usable without storage. */ }
    render();
}

const searchInput = document.getElementById("searchInput");
const list = document.getElementById("questionList");
const summary = document.getElementById("summary");
const explanations = createExplanationController(list);
const questionLinks=createQuestionLinkController({onReady:refreshQuestionLinkView});
list.addEventListener('click',event=>{if(event.target.closest('[data-retry-question-links]'))questionLinks.retry();});
function refreshQuestionLinkView(){
 if(!ready||currentSubject?.id!=='os'||!['u3','u4','u2-u6'].includes(currentUnit?.id))return;
 const focused=document.activeElement,focusId=focused?.id,answerId=focused?.getAttribute('data-toggle-answer'),relationId=focused?.getAttribute('data-target-id');
 const selection=focused===searchInput?[searchInput.selectionStart,searchInput.selectionEnd]:null,scroll=scrollY;
 const anchor=focused?.closest?.('.question-card')||list.querySelector('.batch-target')||Array.from(list.querySelectorAll('.question-card')).find(card=>card.getBoundingClientRect().bottom>100),anchorId=anchor?.getAttribute('data-id'),anchorTop=anchor?.getBoundingClientRect().top;
 const target=list.querySelector('.batch-target'),targetId=target?.getAttribute('data-id'),margin=target?.style.scrollMarginTop;
 render();
 if(targetId){const card=list.querySelector('[data-id="'+targetId+'"]');if(card){card.classList.add('batch-target');card.tabIndex=-1;card.style.scrollMarginTop=margin;}}
 const restore=focusId?document.getElementById(focusId):answerId?list.querySelector('[data-toggle-answer="'+answerId+'"]'):relationId?list.querySelector('[data-target-id="'+relationId+'"]'):targetId?list.querySelector('[data-id="'+targetId+'"]'):null;
 restore?.focus({preventScroll:true});if(selection)searchInput.setSelectionRange(...selection);
 const nextAnchor=anchorId?list.querySelector('[data-id="'+anchorId+'"]'):null;
 if(focused!==searchInput&&nextAnchor&&Number.isFinite(anchorTop))scrollBy(0,nextAnchor.getBoundingClientRect().top-anchorTop);else scrollTo(0,scroll);
}


function getFilteredQuestions() {
    const term = normalize(searchInput.value);
    return QUESTIONS.filter(q => {
        const typeMatch = currentFilter === "all" || (currentFilter === 'shared' && q.shared_question) || questionDisplayType(q, currentSubject?.id, q.bankUnit || currentUnit?.id) === currentFilter ||
            (currentFilter === "choice" && q.type === "choice_options_missing");
        const textMatch = !term || searchableText(q).includes(term) || questionLinks.searchMatches(q,term);
        return typeMatch && textMatch;
    });
}

const combinedBankUnit = { id: "u2-u6", name: "U2 ~ U6" };
const earlierUnitIds = ["u2", "u3", "u4", "u5", "u6"];
const questionKey = q => q.bankUnit ? q.bankUnit + ":" + q.id : String(q.id);

function getBankUnit(subjectId, unitId) {
    return ["algorithm", "os"].includes(subjectId) && unitId === combinedBankUnit.id
        ? combinedBankUnit
        : getUnit(subjectId, unitId);
}

function render() {
    questionLinks.prepare({subject:currentSubject?.id,unit:currentUnit?.id,questions:QUESTIONS});
    const term = normalize(searchInput.value);
    const genericChoice = document.querySelector('[data-filter="choice"]');
    genericChoice.hidden = splitChoiceUnit(currentSubject?.id, currentUnit?.id) && !QUESTIONS.some(q => ['choice','choice_options_missing'].includes(questionDisplayType(q, currentSubject?.id, q.bankUnit || currentUnit?.id)));
    const filtered = getFilteredQuestions();

    const pageCount = Math.ceil(filtered.length / PAGE_SIZE);
    currentPage = Math.max(1, Math.min(currentPage, pageCount || 1));
    const pageItems = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
    document.getElementById("pageInfo").textContent =
        `第 ${pageCount ? currentPage : 0} / ${pageCount} 頁`;
    document.getElementById("prevPageBtn").disabled = currentPage <= 1;
    document.getElementById("nextPageBtn").disabled = currentPage >= pageCount;
    summary.textContent =
        `目前顯示 ${pageItems.length} / ${filtered.length} 題`;

    if (!filtered.length) {
        list.innerHTML = `<div class="empty">找不到符合條件的題目，試試其他關鍵字。</div>`;
        updateBackToTop();
        return;
    }

    list.innerHTML = pageItems.map(q => {
        const key = questionKey(q);
        const alwaysShowAnswer = q.type === "choice_options_missing";
        const answerShown = alwaysShowAnswer || answersVisible.has(key) || (answersShown && !answersHidden.has(key));
        const options = q.options || [];

        const partialOptionsNote = q.options_status === "known_options_only"
            ? '<div class="help-text">僅列來源已提供的選項；編號依本頁順序編排，不代表原試卷順序。</div>'
            : "";
        const optionsHtml = options.length
            ? `<div class="options">${options.map(o =>
                `<div class="option">${highlight(o, term)}</div>`
              ).join("")}</div>`
            : (q.type === "choice_options_missing"
                ? `<div class="missing">這題的原始訓練紀錄沒有保存完整選項，因此未自行補寫。</div>`
                : "");


        return `
        <article class="question-card" data-id="${key}">
            <div class="card-top">
                <div class="number">${q.bankUnit ? q.bankUnit.toUpperCase() + " · " : ""}#${q.id}</div>
                <div class="badges">
                    <span class="badge">${escapeHtml(getTypeLabel(questionDisplayType(q, currentSubject?.id, q.bankUnit || currentUnit?.id)))}</span>
                    ${q.shared_question ? '<span class="badge user-badge">友列協助題</span>' : ''}
                </div>
            </div>

            <div class="title">${highlight(q.title || "", term)}</div>
            <div class="question">${highlight(q.question || "", term)}</div>

            ${q.type === "disputed" ? '<div class="missing">本題原標準答案含爭議項，請留意答案下方提醒。</div>' : ""}
            ${q.image && q.image.startsWith("../images/") ? `<img class="question-image" src="${escapeHtml(new URL(q.image, import.meta.url).href)}" alt="${escapeHtml(q.image_alt || "題目附圖")}" loading="lazy" style="display:block;max-width:100%;height:auto;margin:1rem 0">` : ""}
            ${optionsHtml}
            ${partialOptionsNote}

            ${alwaysShowAnswer ? "" : `<button class="answer-btn" type="button"
                    aria-expanded="${answerShown}" data-toggle-answer="${key}">
                ${answerShown ? "隱藏答案" : (q.type === "disputed" ? "顯示原標準答案與提醒" : "顯示正確答案")}
            </button>`}

            <div class="answer ${answerShown ? "show" : ""} ${alwaysShowAnswer ? "always-visible" : ""}">
                <div class="answer-label">${q.type === "disputed" ? "題庫原標準答案（含爭議項）：" : "正確答案："}</div>
                <div class="answer-content">${highlight(q.correct_answer || "未記錄", term)}</div>
                ${q.answer_note ? `<div class="answer-note">${escapeHtml(q.answer_note)}</div>` : ""}
                ${mistakenAnswer(q) ? `<div class="answer-note">曾有作答錯誤：${escapeHtml(mistakenAnswer(q))}</div>` : ''}
            </div>

            ${questionLinks.htmlFor(q)}
            <div class="meta">
                題型：${escapeHtml(getTypeLabel(questionDisplayType(q, currentSubject?.id, q.bankUnit || currentUnit?.id)))}
            </div>
        </article>`;
    }).join("");
    explanations.mount({subject:currentSubject?.id,unit:currentUnit?.id,rows:pageItems});
    updateBackToTop();
}

function toggleAnswer(id) {
    const question = QUESTIONS.find(q => questionKey(q) === id);
    if (!question || question.type === "choice_options_missing") return;
    const shown = answersVisible.has(id) || (answersShown && !answersHidden.has(id));
    if (shown) {
        answersVisible.delete(id);
        answersHidden.add(id);
    } else {
        answersVisible.add(id);
        answersHidden.delete(id);
    }
    render();
}

function resetPagination() {
    pendingQuestionTarget = null;
    currentPage = 1;
    render();
}
searchInput.addEventListener("input", resetPagination);

function changePage(offset) {
    pendingQuestionTarget = null;
    currentPage += offset;
    render();
    document.querySelector(".toolbar").scrollIntoView({ block: "start" });
}
document.getElementById("prevPageBtn").addEventListener("click", () => changePage(-1));
document.getElementById("nextPageBtn").addEventListener("click", () => changePage(1));

document.getElementById("clearBtn").addEventListener("click", () => {
    searchInput.value = "";
    searchInput.focus();
    resetPagination();
});

document.querySelectorAll(".filter-btn").forEach(btn => {
    btn.addEventListener("click", () => {
        pendingQuestionTarget = null;
        document.querySelectorAll(".filter-btn").forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        currentFilter = btn.dataset.filter;
        resetPagination();
    });
});

document.getElementById("showAllBtn").addEventListener("click", () => {
    setAnswersShown(true);
});

document.getElementById("hideAllBtn").addEventListener("click", () => {
    setAnswersShown(false);
});



list.addEventListener("click", event => {
    const button = event.target.closest("[data-toggle-answer]");
    if (button) toggleAnswer(button.dataset.toggleAnswer);
});

function renderUnitChoices() {
    if (!currentSubject) return;
    const grid = document.getElementById("unitGrid");
    const renderCard = unit => {
        const active = unit.id === currentUnit?.id;
        const available = unit === combinedBankUnit || !!unit.dataUrl || !!unit.sharedOnly;
        const counts = unit === combinedBankUnit
            ? currentSubject.units.filter(item => earlierUnitIds.includes(item.id))
            : [unit];
        const count = counts.reduce((total, item) => total + item.questionCount +
            (sharedCounts.get(currentSubject.id + ':' + item.id) || 0), 0);
        return `<button class="unit-card ${active ? "active" : ""}" data-unit="${escapeHtml(unit.id)}"
            type="button" ${available ? "" : "disabled"} ${active ? 'aria-current="true"' : ""}>
            <span class="unit-card-header"><span class="unit-card-top"><span class="unit-card-name">${escapeHtml(unit.name)}</span>
            <span class="unit-card-status">${active ? "目前單元" : available ? "可練習" : "尚未開放"}</span></span>
            ${unit.topic ? `<span class="unit-card-topic">${escapeHtml(unit.topic)}</span>` : ""}</span>
            <span class="unit-card-count">${available ? `<strong>${count}</strong> 題` : "準備中"}</span>
            <span class="unit-card-action">${active ? "繼續練習" : available ? "進入題庫" : "敬請期待"}<span aria-hidden="true">${available ? "↗" : "—"}</span></span>
        </button>`;
    };
    const units = currentSubject.units;
    grid.innerHTML = [combinedBankUnit, ...units.filter(unit => !earlierUnitIds.includes(unit.id))]
        .map(renderCard).join("");
}
const publishedUnitsReady = collaborationEnabled() ? publishedCounts().then(rows => {
    mergeCollaborationUnits(rows.filter(row => Number(row.question_count)>0));
    const curated = row => (['os','algorithm'].includes(row.subject_id) && row.unit_id === 'u6') ||
        (row.subject_id === 'algorithm' && row.unit_id === 'u7');
    rows.forEach(row => sharedCounts.set(row.subject_id + ':' + row.unit_id, curated(row) ? 0 : Number(row.question_count)));
    renderUnitChoices();
    for (const row of rows.filter(curated)) {
        const subject=row.subject_id, unit=row.unit_id;
        loadPublishedQuestions(subject, unit)
            .then(questions => curatePublishedQuestions(questions, subject, unit))
            .then(questions => { sharedCounts.set(subject+':'+unit, new Set(questions.filter(q=>q.shared_question).map(q=>q.id)).size); renderUnitChoices(); })
            .catch(() => { /* Keep the classified count unavailable until a successful retry. */ });
    }
}).catch(() => { /* Built-in counts remain available if the shared service is offline. */ }) : Promise.resolve();

function selectUnit(unitId) {
    const unit = getBankUnit(currentSubject?.id, unitId);
    if (!unit) return;
    if (unit === currentUnit && ready) return;
    if (pendingQuestionTarget && (pendingQuestionTarget.subject !== currentSubject.id || pendingQuestionTarget.unit !== unit.id)) pendingQuestionTarget = null;
    currentUnit = unit;
    ready = false;
    loading = false;
    requestVersion++;
    QUESTIONS.length = 0;
    explanations.reset();
    answersVisible.clear();
    answersHidden.clear();
    searchInput.value = "";
    currentFilter = "all";
    currentPage = 1;
    document.querySelectorAll(".filter-btn").forEach(button =>
        button.classList.toggle("active", button.dataset.filter === "all"));
    const split = splitChoiceUnit(currentSubject.id, unit.id);
    document.querySelectorAll('[data-filter="single_choice"], [data-filter="multiple_choice"]').forEach(button => { button.hidden = !split; });
    const genericChoice = document.querySelector('[data-filter="choice"]');
    genericChoice.textContent = split ? '選擇題（未分類）' : '選擇題';
    const label = currentSubject.name + "｜" + unit.name;
    document.getElementById("currentUnitLabel").innerHTML = escapeHtml(label) + (unit.topic ? `<span class="unit-context-topic"> · ${escapeHtml(unit.topic)}</span>` : "");
    document.getElementById("bankFooter").textContent = "";
    document.title = label + " 題庫";
    renderUnitChoices();
    if (history.state?.questionBank?.view === "bank") {
        history.replaceState({ ...history.state, questionBank: { view: "bank", subjectId: currentSubject.id, unitId: unit.id, ...(pendingQuestionTarget ? {questionId:pendingQuestionTarget.id} : {}) } }, "", routeHref(currentSubject.id, unit.id, pendingQuestionTarget?.id));
    }
    loadQuestionBank();
}

function leaveSubject(fromHistory = false) {
    if (!fromHistory && history.state?.questionBank?.view === "bank") { history.back(); return; }
    setSidebarOpen(false);
    requestVersion++;
    loading = false;
    ready = false;
    currentSubject = null;
    currentUnit = null;
    pendingQuestionTarget = null;
    practice.setSubject(null);
    batch.setSubject(null);
    QUESTIONS.length = 0;
    explanations.reset();
    answersVisible.clear();
    answersHidden.clear();
    document.getElementById("studyShell").hidden = true;
    document.getElementById("sidebar").hidden = true;
    document.getElementById("mobileMenuBtn").hidden = true;
    document.getElementById("subjectHome").hidden = false;
    document.body.classList.add("home-mode");
    delete document.body.dataset.subject;
    document.title = "學習題庫";
    window.scrollTo({ top: 0, behavior: "instant" });
    updateBackToTop();
    document.getElementById("subjectHeading").focus({ preventScroll: true });
}

history.replaceState({ ...history.state, questionBank: { view: "home" } }, "");
window.addEventListener("popstate", event => {
    if (event.state?.questionBank?.view === "bank") enterSubject(event.state.questionBank.subjectId || "algorithm", event.state.questionBank.unitId, false, event.state.questionBank.questionId);
    else leaveSubject(true);
});

function enterSubject(subjectId, unitId, pushHistory = true, questionId = null) {
    if (questionId != null && (!Number.isSafeInteger(questionId) || questionId < 1 || !getUnit(subjectId, unitId))) return;
    currentSubject = SUBJECTS.find(subject => subject.id === subjectId && subject.available);
    if (!currentSubject) return;
    pendingQuestionTarget = questionId != null ? {subject:subjectId,unit:unitId,id:questionId} : null;
    practice.setSubject(currentSubject.id);
    batch.setSubject(currentSubject.id);
    const selected = getBankUnit(currentSubject.id, unitId) || getBankUnit(currentSubject.id, currentSubject.defaultUnit);
    const bankState = {view:'bank',subjectId:currentSubject.id,unitId:selected.id,...(pendingQuestionTarget ? {questionId} : {})};
    if (pushHistory) history.pushState({ ...history.state, questionBank: bankState }, "", routeHref(currentSubject.id, selected.id, questionId));
    else history.replaceState({ ...history.state, questionBank: bankState }, "", routeHref(currentSubject.id, selected.id, questionId));
    document.getElementById('switchSubjectBtn').innerHTML = '<span>切換科目<span class="switch-destination">' + (currentSubject.id === 'algorithm' ? '（作業系統）' : '（演算法）') + '</span></span>';
    const schedule = currentSubject.id === 'algorithm'
        ? [['星期五','12:00–17:00'],['星期五','18:00–23:00'],['星期六','13:00–18:00']]
        : [['星期一','18:00–23:00'],['星期二','18:00–23:00'],['星期六','18:00–23:00']];
    document.getElementById('sidebarSchedule').innerHTML = '<h2 id="sidebarScheduleHeading">' + currentSubject.name + '時間表</h2><table><tbody>' + schedule.map(([day,time]) => '<tr><th scope="row">' + day + '</th><td>' + time + '</td></tr>').join('') + '</tbody></table>';
    document.body.dataset.subject = currentSubject.id;
    document.getElementById("bankHeading").textContent = "題庫搜尋";
    document.getElementById("unitSubjectDescription").textContent = currentSubject.name + " · 選擇今天的練習單元";
    const brand = document.querySelector(".sidebar-brand");
    brand.textContent = currentSubject.name + "題庫";
    if (currentSubject.id === "algorithm") brand.setAttribute("href", "https://youtube.com/shorts/g9DQTK_NJ9E?si=O-OTmahQ3fBQxwSi");
    else brand.removeAttribute("href");

    clearHomeMotion();
    document.body.classList.remove("home-mode");
    document.getElementById("subjectHome").hidden = true;
    document.getElementById("studyShell").hidden = false;
    document.getElementById("sidebar").hidden = false;
    document.getElementById("mobileMenuBtn").hidden = false;
    document.querySelector('.nav-btn[data-panel="bank"]').click();
    selectUnit(selected.id);
    setSidebarOpen(questionId != null ? matchMedia('(min-width: 851px)').matches : true);
    document.getElementById("bankHeading").focus({ preventScroll: true });
    if (ready) revealQuestionTarget();
}
document.getElementById("algorithmSubjectBtn").addEventListener("click", () => enterSubject("algorithm"));
 document.getElementById("osSubjectBtn").addEventListener("click", () => enterSubject("os"));

async function loadQuestionBank() {
    if (loading || ready || !currentUnit) return;
    const version = requestVersion;
    const unit = currentUnit;
    const subject = currentSubject;
    const active = () => version === requestVersion;
    const sharedEnabled = collaborationEnabled();
    const combined = unit === combinedBankUnit;
    const sourceUnits = combined
        ? earlierUnitIds.map(id => getUnit(subject.id, id) || {id})
        : [unit];
    const requestShared = () => Promise.all(sourceUnits.map(source => (sharedEnabled
        ? Promise.resolve().then(() => loadPublishedQuestions(subject.id, source.id))
            .then(rows => rows.length ? curatePublishedQuestions(rows, subject.id, source.id) : rows)
        : Promise.resolve([])).then(questions => ({questions, failed:false}), () => ({questions:[], failed:true}))));
    const displayRows = (rows, source) => combined ? rows.map(q => ({...q, bankUnit:source.id})) : rows;
    // Start independent requests together; shared-service latency must not block built-in questions.
    const sharedRequest = requestShared();
    loading = true;
    const controls = document.querySelectorAll(
        ".toolbar button, #searchInput, #prevPageBtn, #nextPageBtn"
    );
    controls.forEach(control => { control.disabled = true; });
    summary.textContent = "題庫載入中……";
    list.innerHTML = '<div class="empty" role="status">題庫載入中……</div>';
    try {
        const builtInByUnit = await Promise.all(sourceUnits.map(async source => {
            if (!source.dataUrl) return [];
            const response = await fetch(new URL(source.dataUrl, import.meta.url), { cache: "no-cache" });
            if (!response.ok) throw new Error("HTTP " + response.status);
            const rows = await response.json();
            if (!Array.isArray(rows) || !rows.length || rows.some(q => !q || !Number.isFinite(q.id) ||
                typeof q.question !== "string" || typeof q.correct_answer !== "string") ||
                new Set(rows.map(q => q.id)).size !== rows.length) {
                throw new Error("Invalid question data");
            }
            return rows;
        }));
        const builtInQuestions = builtInByUnit.flatMap((rows, i) => displayRows(rows, sourceUnits[i]));
        if (version !== requestVersion) return;
        function footer(sharedCount, pending=false, failed=false) {
            const target = document.getElementById('bankFooter');
            target.textContent = subject.name+'｜'+unit.name+'｜內建 '+builtInQuestions.length+' 題'+
                (sharedEnabled ? pending ? '｜共用題目載入中……' : '｜共用 '+sharedCount+' 題' : '');
            if (failed) {
                const warning=document.createElement('p');warning.className='missing';warning.setAttribute('role','status');
                warning.append('共用題庫暫時無法載入，部分共用題目可能尚未顯示。 ');
                const retry=document.createElement('button');retry.type='button';retry.textContent='重試共用題庫';
                retry.addEventListener('click',async()=>{
                    if(loading||!active())return;
                    loading=true;footer(0,true);
                    try{const result=await requestShared();if(active())applyShared(result);}
                    finally{if(active())loading=false;}
                });
                warning.append(retry);target.append(warning);
            }
        }
        function applyShared(results) {
            const scroll=window.scrollY;
            const focused=document.activeElement;
            const answerFocus=list.contains(focused)?focused.getAttribute('data-toggle-answer'):null;
            const explanationFocus=explanations.captureFocus();
            const targetCard=list.querySelector('.batch-target');
            const targetId=targetCard?.dataset.id, targetFocused=focused===targetCard;
            const targetMargin=targetCard?.style.scrollMarginTop;
            let sharedCount = 0;
            let failed = false;
            const merged = results.flatMap(({questions, failed:sourceFailed}, i) => {
                const source = sourceUnits[i];
                const builtIn = builtInByUnit[i];
                failed ||= sourceFailed;
                try {
                    const rows = mergeQuestionVersions(builtIn, questions);
                    if (!sourceFailed && sharedEnabled) {
                        const count = new Set(questions.filter(q => q.shared_question).map(q => q.id)).size;
                        sharedCounts.set(subject.id + ':' + source.id, count);
                        sharedCount += count;
                    }
                    return displayRows(rows, source);
                } catch {
                    failed = true;
                    return displayRows(builtIn, source);
                }
            });
            QUESTIONS.length = 0;
            QUESTIONS.push(...merged);
            if (sharedEnabled) renderUnitChoices();
            footer(sharedCount, false, failed);
            ready=true;controls.forEach(control=>{control.disabled=false;});render();
            const restored=targetId?list.querySelector('[data-id="'+targetId+'"]'):null;
            if(restored){restored.classList.add('batch-target');restored.tabIndex=-1;restored.style.scrollMarginTop=targetMargin;if(targetFocused)restored.focus({preventScroll:true});}
            if(answerFocus)list.querySelector('[data-toggle-answer="'+answerFocus+'"]')?.focus({preventScroll:true});
            explanations.restoreFocus(explanationFocus);
            window.scrollTo({top:scroll,behavior:'instant'});
            revealQuestionTarget(true);
        }
        if (builtInQuestions.length) {
            QUESTIONS.push(...builtInQuestions);ready=true;
            controls.forEach(control=>{control.disabled=false;});footer(0,sharedEnabled);
            render();revealQuestionTarget(false);
        }
        const sharedResult=await sharedRequest;
        if(!active())return;
        applyShared(sharedResult);
    } catch (error) {
        if (version !== requestVersion) return;
        console.error("Question bank could not be loaded:", error);
        summary.textContent = "題庫尚未載入";
        list.innerHTML = '<div class="empty" role="alert">題庫載入失敗，請檢查網路後重試。<br><button id="retryLoadBtn" type="button">重新載入</button></div>';
        document.getElementById("retryLoadBtn").addEventListener("click", loadQuestionBank);
        updateBackToTop();
    } finally {
        if (version === requestVersion) loading = false;
    }
}

function revealQuestionTarget(sharedComplete = false) {
    const target = pendingQuestionTarget;
    if (!target || target.subject !== currentSubject?.id || target.unit !== currentUnit?.id || !ready) return;
    const index = QUESTIONS.findIndex(q => q.id === target.id || (Array.isArray(q.legacy_question_ids) && q.legacy_question_ids.includes(target.id)));
    if (index < 0 && !sharedComplete) return;
    pendingQuestionTarget = null;
    if (index < 0) {
        const notice = document.createElement('p');notice.className='missing';notice.setAttribute('role','status');
        notice.textContent='這個連結的題目目前沒有載入，可能已更新，或共用題庫暫時無法連線。';
        document.getElementById('bankFooter').append(notice);return;
    }
    searchInput.value='';currentFilter='all';currentPage=Math.floor(index/PAGE_SIZE)+1;
    document.querySelectorAll('.filter-btn').forEach(button=>button.classList.toggle('active',button.dataset.filter==='all'));
    const resolvedId=questionKey(QUESTIONS[index]);answersHidden.delete(resolvedId);answersVisible.add(resolvedId);render();
    const card=list.querySelector('[data-id="'+resolvedId+'"]');
    if(card){card.classList.add('batch-target');card.tabIndex=-1;card.style.scrollMarginTop='90px';card.focus({preventScroll:true});card.scrollIntoView({block:'start',behavior:'instant'});}
    if(matchMedia('(max-width: 850px)').matches)setSidebarOpen(false);
}

const linkParams = initialParams;
const initialQuestionLink = {subject:initialSubject,unit:linkParams.get('unit'),id:Number(linkParams.get('question'))};
if (['algorithm','os'].includes(initialQuestionLink.subject) && /^u(?:[2-9]|[1-9][0-9]{1,2})$/.test(initialQuestionLink.unit||'') && Number.isSafeInteger(initialQuestionLink.id) && initialQuestionLink.id > 0) {
    const openLinkedQuestion=()=>{if(getUnit(initialQuestionLink.subject,initialQuestionLink.unit))enterSubject(initialQuestionLink.subject,initialQuestionLink.unit,false,initialQuestionLink.id);};
    if(getUnit(initialQuestionLink.subject,initialQuestionLink.unit))openLinkedQuestion();
    else publishedUnitsReady.then(openLinkedQuestion);
}

else if (['algorithm','os'].includes(initialSubject)) {
    const unit = linkParams.get('unit');
    enterSubject(initialSubject, unit, false);
    if (unit && !getBankUnit(initialSubject, unit)) publishedUnitsReady.then(() => {
        if (currentSubject?.id === initialSubject && getBankUnit(initialSubject, unit)) enterSubject(initialSubject, unit, false);
    });
} else history.replaceState({...history.state, questionBank:{view:'home'}}, '', routeHref());
