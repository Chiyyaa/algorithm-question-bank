// Server/build tooling only; never included in the public asset allowlist.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const hash = text => crypto.createHash('sha256').update(text).digest('hex');
async function readCatalog(root) {
  const source = fs.readFileSync(path.join(root, 'js/units.js'), 'utf8');
  const {SUBJECTS} = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
  const rows = [], files = new Set();
  for (const subject of SUBJECTS) for (const unit of subject.units.filter(u => u.dataUrl)) {
    const file = path.resolve(root, 'js', unit.dataUrl);
    if (!file.startsWith(root + path.sep)) throw Error('Invalid catalog path');
    files.add(path.relative(root, file).split(path.sep).join('/'));
    for (const q of JSON.parse(fs.readFileSync(file, 'utf8'))) {
      const variants = [q, ...(q.batch_variants || []).map(v => ({...q, ...v, question_aliases: []}))];
      for (let i = 0; i < variants.length; i++) {
        const v = variants[i];
        for (const question of [v.question, ...(v.question_aliases || [])]) rows.push({
          subject_id: subject.id, unit_id: unit.id, source_key: unit.id + ':' + q.id + ':' + i,
          content: {question, type: v.type, options: v.options || [], correct_answer: v.correct_answer}
        });
      }
    }
  }
  const revision = hash(JSON.stringify([...files].sort().map(file => [file,
    hash(JSON.stringify(JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'))))])));
  return {revision, rows};
}
function makeParts(rows, limit = 450000) {
  const parts = []; let group = [], bytes = 2;
  for (const row of rows) {
    const size = Buffer.byteLength(JSON.stringify(row));
    if (size + 2 > limit) throw Error('Catalog record exceeds upload limit');
    if (bytes + size + (group.length ? 1 : 0) > limit) { parts.push(JSON.stringify(group)); group = []; bytes = 2; }
    bytes += size + (group.length ? 1 : 0); group.push(row);
  }
  if (group.length) parts.push(JSON.stringify(group));
  return parts;
}
module.exports = {readCatalog, makeParts, hash};
