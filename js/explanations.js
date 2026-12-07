import {escapeHtml as esc} from './utils.js?v=20261017-formats1';

const dataUrl = new URL('../data/algorithm-u10-explanations.json', import.meta.url);
export const explanationSignature = q => JSON.stringify([q.question, q.type, q.options || [], q.correct_answer]);
export async function explanationHash(q) {
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(explanationSignature(q)));
    return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
}
function validate(data) {
    if (data?.schema !== 1 || data.subject !== 'algorithm' || data.unit !== 'u10' || !Array.isArray(data.entries) || data.entries.length !== 60) throw Error('format');
    const seen = new Set();
    for (const e of data.entries) {
        if (!Number.isInteger(e.id) || e.id < 1 || e.id > 60 || seen.has(e.id) || !/^[a-f0-9]{64}$/.test(e.questionHash) || typeof e.sourceId !== 'string' || typeof e.title !== 'string' || typeof e.intro !== 'string' || typeof e.answerReference !== 'string' || !Array.isArray(e.steps) || e.steps.some(s => typeof s.title !== 'string' || typeof s.text !== 'string')) throw Error('format');
        seen.add(e.id);
        if ([e.notice, e.assumption].some(v => v != null && typeof v !== 'string') || e.steps.length > 200 || e.steps.some(s => s.row != null && !Number.isInteger(s.row) || s.focus != null && (!Array.isArray(s.focus) || s.focus.length !== 2 || s.focus.some(x => !Number.isInteger(x))) || s.cells != null && (!Array.isArray(s.cells) || s.cells.some(c => !Array.isArray(c) || c.length !== 2 || c.some(x => !Number.isInteger(x)))))) throw Error('format');
        if (e.table && (!['matrix', 'rows'].includes(e.table.kind) || !Array.isArray(e.table.columns) || !Array.isArray(e.table.rows) || e.table.rows.length > 100 || e.table.columns.length > 100 || e.table.rows.some(row => !Array.isArray(row.values) || row.values.length !== e.table.columns.length || row.values.some(v => v != null && !Number.isFinite(v))))) throw Error('format');
    }
    return new Map(data.entries.map(e => [e.id, e]));
}
function tableHtml(entry, index) {
    const table = entry.table;
    if (!table) return '';
    const visited = new Set(entry.steps.slice(0, index + 1).flatMap(s => s.cells || []).map(c => c.join(':')));
    const rowLimit = Math.max(-1, ...entry.steps.slice(0, index + 1).map(s => s.row ?? -1));
    const current = entry.steps[index];
    const rows = table.rows.map((row, i) => '<tr><th scope="row">' + esc(row.label) + '</th>' + row.values.map((value, j) => {
        const revealed = table.kind === 'matrix' ? i === j || visited.has(i + ':' + j) : i <= rowLimit;
        const active = table.kind === 'matrix' ? current.cells?.some(c => c[0] === i && c[1] === j) : current.row === i || current.focus?.[0] === i && current.focus?.[1] === j;
        return '<td' + (active ? ' class="is-current"' : '') + '>' + (value == null ? '·' : revealed ? esc(value) : '<span aria-label="尚未推導">—</span>') + '</td>';
    }).join('') + '</tr>').join('');
    return '<div class="explanation-table-wrap" role="region" aria-label="推導表格，可左右捲動" tabindex="0"><table class="explanation-table"><caption>' + esc(table.caption) + '</caption><thead><tr><th scope="col">' + esc(table.corner) + '</th>' + table.columns.map(c => '<th scope="col">' + esc(c) + '</th>').join('') + '</tr></thead><tbody>' + rows + '</tbody></table></div>';
}
const textHtml = text => '<p class="explanation-prose">' + esc(text) + '</p>';

export function createExplanationController(root, {fetcher = fetch} = {}) {
    let context = '', generation = 0, questions = new Map(), states = new Map(), cached, pending;
    const eligible = (q, subject, unit) => subject === 'algorithm' && unit === 'u10' && Number.isInteger(q.id) && q.id >= 1 && q.id <= 60 && !q.shared_question && !q.replacement_question;
    async function load() {
        if (cached) return cached;
        if (!pending) pending = (async () => {
            const response = await fetcher(dataUrl, {cache: 'no-cache', signal: AbortSignal.timeout(15000)});
            if (!response.ok) throw Error('load');
            cached = validate(await response.json());
            return cached;
        })().finally(() => { pending = null; });
        return pending;
    }
    const cardFor = id => Array.from(root.querySelectorAll('.question-card')).find(card => card.dataset.id === String(id));
    function paint(id) {
        const card = cardFor(id), state = states.get(id);
        if (!card || !state) return;
        const button = card.querySelector('[data-toggle-explanation]'), panel = card.querySelector('.question-explanation');
        if (!button || !panel) return;
        button.textContent = state.open ? '隱藏解析' : '顯示解析';
        button.setAttribute('aria-expanded', String(state.open));
        panel.hidden = !state.open;
        if (!state.open) return;
        if (state.error) {
            panel.innerHTML = '<p role="status">' + (state.error === 'changed' ? '這題內容已有變更，尚無相符的解析，請先核對題目版本。' : '解析暫時無法載入，題目與答案仍可正常使用。') + '</p>' + (state.error === 'changed' ? '' : '<button type="button" data-explanation-action="retry">重新載入解析</button>');
            return;
        }
        if (!state.entry) { panel.innerHTML = '<p role="status">解析載入中……</p>'; return; }
        const e = state.entry, index = Math.min(state.index, Math.max(0, e.steps.length - 1)), step = e.steps[index];
        const focused = document.activeElement, action = panel.contains(focused) ? focused.dataset.explanationAction : null;
        panel.innerHTML = '<h3>題目解析</h3>' + (e.notice ? '<div class="explanation-notice"><strong>答案需核對</strong>' + textHtml(e.notice) + '</div>' : '') +
            (e.assumption ? '<div class="explanation-assumption"><strong>格號對應假設</strong>' + textHtml(e.assumption) + '</div>' : '') +
            '<p class="explanation-reference"><strong>本份解析的判讀：</strong>' + esc(e.answerReference) + '</p>' + textHtml(e.intro) +
            (step ? '<div class="explanation-progress" role="status" aria-live="polite">第 ' + (index + 1) + ' / ' + e.steps.length + ' 步 · ' + esc(step.title) + '</div>' +
                tableHtml(e, index) + '<div class="explanation-step">' + textHtml(step.text) + '</div>' +
                '<div class="explanation-controls"><button type="button" data-explanation-action="previous"' + (index === 0 ? ' disabled' : '') + '>上一步</button><button type="button" data-explanation-action="next"' + (index === e.steps.length - 1 ? ' disabled' : '') + '>下一步</button><button type="button" data-explanation-action="restart"' + (index === 0 ? ' disabled' : '') + '>重新推導</button></div>' : '');
        if (action) {
            const nextFocus = panel.querySelector('[data-explanation-action="' + action + '"]');
            (nextFocus?.disabled ? panel.querySelector('[data-explanation-action="' + (action === 'next' ? 'previous' : 'next') + '"]') : nextFocus)?.focus({preventScroll: true});
        }
    }
    async function resolve(id) {
        const version = generation, q = questions.get(id), state = states.get(id);
        if (!q || !state || state.loading) return;
        state.loading = true; state.error = null;
        try {
            const [entries, hash] = await Promise.all([load(), explanationHash(q)]);
            if (version !== generation || states.get(id) !== state) return;
            const entry = entries.get(id);
            if (!entry || entry.sourceId !== q.source_id || entry.questionHash !== hash) state.error = 'changed';
            else state.entry = entry;
        } catch { if (version === generation && states.get(id) === state) state.error = 'load'; }
        finally { state.loading = false; if (version === generation && states.get(id) === state) paint(id); }
    }
    root.addEventListener('click', event => {
        const control = event.target.closest('[data-toggle-explanation], [data-explanation-action]');
        if (!control || !root.contains(control)) return;
        const id = Number(control.closest('.question-card')?.dataset.id), state = states.get(id);
        if (!state) return;
        if (control.hasAttribute('data-toggle-explanation')) {
            state.open = !state.open; paint(id);
            if (state.open && !state.entry) resolve(id);
        } else if (control.dataset.explanationAction === 'retry') { resolve(id); paint(id); }
        else if (state.entry) {
            state.index = control.dataset.explanationAction === 'restart' ? 0 : Math.max(0, Math.min(state.entry.steps.length - 1, state.index + (control.dataset.explanationAction === 'next' ? 1 : -1)));
            paint(id);
        }
    });
    return {
        mount({subject, unit, rows}) {
            const nextContext = subject + ':' + unit;
            if (context !== nextContext) { context = nextContext; generation++; states = new Map(); }
            for (const q of rows) if (!eligible(q, subject, q.bankUnit || unit)) states.delete(q.id);
            questions = new Map(rows.filter(q => eligible(q, subject, q.bankUnit || unit)).map(q => [q.id, q]));
            for (const [id, q] of questions) {
                const signature = JSON.stringify([q.source_id, explanationSignature(q)]);
                if (states.get(id)?.signature !== signature) states.set(id, {signature, open: false, index: 0});
                const card = cardFor(id);
                if (!card || card.querySelector('[data-toggle-explanation]')) continue;
                const answerButton = card.querySelector('[data-toggle-answer]');
                if (!answerButton) continue;
                const actions = document.createElement('div'); actions.className = 'question-actions';
                answerButton.before(actions); actions.append(answerButton);
                const button = document.createElement('button'); button.type = 'button'; button.className = 'answer-btn explanation-toggle';
                button.dataset.toggleExplanation = String(id); button.setAttribute('aria-controls', 'explanation-' + subject + '-' + unit + '-' + id);
                actions.append(button);
                const panel = document.createElement('section'); panel.className = 'question-explanation'; panel.id = button.getAttribute('aria-controls'); panel.setAttribute('aria-label', '第 ' + id + ' 題解析');
                card.querySelector('.answer').after(panel); paint(id);
            }
        },
        captureFocus() {
            const active = document.activeElement;
            if (!root.contains(active) || !active.matches('[data-toggle-explanation], [data-explanation-action]')) return null;
            return {id: Number(active.closest('.question-card').dataset.id), action: active.dataset.explanationAction || 'toggle'};
        },
        restoreFocus(token) {
            if (!token) return;
            cardFor(token.id)?.querySelector(token.action === 'toggle' ? '[data-toggle-explanation]' : '[data-explanation-action="' + token.action + '"]')?.focus({preventScroll: true});
        },
        reset() { context = ''; generation++; questions.clear(); states.clear(); }
    };
}
