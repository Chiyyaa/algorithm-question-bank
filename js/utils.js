export function escapeHtml(value) {
    return String(value ?? "")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#039;");
}

export function normalize(value) {
    return String(value ?? "").toLowerCase().replace(/\s+/g, " ").trim();
}

export function highlight(value, term) {
    const safe = escapeHtml(value);
    if (!term) return safe;

    const escapedTerm = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    try {
        return safe.replace(new RegExp(escapedTerm, "gi"), match => `<mark>${match}</mark>`);
    } catch {
        return safe;
    }
}

export function searchableText(q) {
    return normalize([
        q.id,
        q.title,
        q.type,
        q.question,
        ...(q.options || []),
        q.correct_answer,
        q.user_answer,
        ...(q.answer_variants || []),
        ...(q.keywords || []),
        ...(q.sources || [])
    ].join(" "));
}

export function getTypeLabel(type) {
    if (type === "short_answer") return "問答題／無選項";
    if (type === "disputed") return "爭議題型";
    if (type === "fill_blank") return "填空題";
    if (type === "single_choice") return "單選題";
    if (type === "multiple_choice") return "複選題";
    if (type === "choice") return "選擇題";
    if (type === "choice_options_missing") return "選擇題／選項未記錄";
    return type || "未分類";
}




// Classification is presentation-only; never rewrite stored answers or older units.
export function splitChoiceUnit(subject, unit) {
    const match = /^u([1-9][0-9]*)$/.exec(unit || '');
    return !!match && ((subject === 'os' && Number(match[1]) >= 7) || (subject === 'algorithm' && Number(match[1]) >= 8));
}
export function questionDisplayType(q, subject, unit) {
    if (q.type !== 'choice' || !splitChoiceUnit(subject, unit)) return q.type;
    const source = [q.source_type, q.source_response_type].filter(Boolean).join(' ');
    const single = /單選|single/i.test(source), multiple = /多選|複選|multiple/i.test(source);
    if (single !== multiple) return single ? 'single_choice' : 'multiple_choice';
    if (source) return 'choice';
    // Only infer when every complete answer maps uniquely to a complete option.
    if (q.options_status !== 'complete' || !q.options?.length) return 'choice';
    const clean = value => String(value).replace(/^[A-Z][.．、)]\s*/, '').replace(/\s+/g, ' ').trim();
    const options = q.options.map(clean), answer = clean(q.correct_answer || '');
    if (options.filter(option => option === answer).length === 1) return 'single_choice';
    const answers = String(q.correct_answer || '').split(/\r?\n/).map(clean).filter(Boolean);
    if (answers.length > 1 && new Set(answers).size === answers.length && answers.every(a => options.filter(o => o === a).length === 1)) return 'multiple_choice';
    return 'choice';
}
