// 备份：一个文件装下所有书、进度、书签和笔记。格式：标记 + 目录长度 + 目录(JSON) + 各书内容
const Backup = (() => {
  const MAGIC = 'PAPERBK1';
  async function make() {
    const parts = [], books = [];
    for (const meta of await DB.list()) {
      const b = await DB.body(meta.id); if (!b) continue;
      const blob = new Blob([b.pdf || JSON.stringify(b.chapters)]);
      books.push({ meta, pdf: !!b.pdf, size: blob.size }); parts.push(blob);
    }
    const head = new TextEncoder().encode(JSON.stringify({ books })), len = new Uint8Array(4);
    new DataView(len.buffer).setUint32(0, head.length);
    return { blob: new Blob([MAGIC, len, head, ...parts], { type: 'application/octet-stream' }), count: books.length };
  }
  const union = (a = [], b = []) => {
    const m = new Map(a.map(x => [x.id, x]));
    // 两边都改过同一条笔记时，保留写了内容的、较长的那条
    for (const x of b) { const o = m.get(x.id); if (!o || (x.note || '').length > (o.note || '').length) m.set(x.id, x); }
    return [...m.values()];
  };
  async function restore(file, step = () => {}) {
    const bad = new Error('这不是完整的类纸阅读备份文件。');
    const lead = await file.slice(0, 12).arrayBuffer();
    if (lead.byteLength < 12 || new TextDecoder().decode(lead.slice(0, 8)) !== MAGIC) throw bad;
    const n = new DataView(lead).getUint32(8); let at = 12 + n, books;
    try { books = JSON.parse(await file.slice(12, at).text()).books; } catch { throw bad; }
    if (at + books.reduce((s, b) => s + b.size, 0) !== file.size) throw bad;
    let i = 0;
    for (const { meta, pdf, size } of books) {
      step(++i, books.length);
      const part = file.slice(at, at + size); at += size;
      const old = await DB.meta(meta.id);
      if (old) {
        const newer = (meta.opened || 0) > (old.opened || 0) ? meta : old;
        const m = { ...newer, marks: union(old.marks, meta.marks) };
        const tabs = union(old.tabs, meta.tabs), seen = new Set();
        // PDF 每页只留一枚书签
        m.tabs = pdf ? tabs.filter(t => !seen.has(t.ch) && seen.add(t.ch)) : tabs;
        await DB.saveMeta(m); continue;
      }
      let body;
      if (pdf) body = { pdf: await part.arrayBuffer() };
      else {
        // 备份文件可能来自别处，正文重新过一遍白名单
        const chapters = JSON.parse(await part.text());
        body = { chapters: chapters.map(c => ({ title: String(c.title), size: +c.size || 1, html: Clean(new DOMParser().parseFromString(c.html, 'text/html').body).html })) };
      }
      await DB.save(meta, body);
    }
    return books.length;
  }
  return { make, restore };
})();
