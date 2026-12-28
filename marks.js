// 划线与笔记：以“单元（章或页）内的文字偏移”定位，不改动正文
const Marks = (() => {
  const texts = root => { const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), a = []; while (w.nextNode()) a.push(w.currentNode); return a; };
  const offset = (root, node, off) => { const r = document.createRange(); r.selectNodeContents(root); r.setEnd(node, off); return r.toString().length; };
  function range(root, s, e) {
    const r = document.createRange(); let n = 0, on = false;
    for (const t of texts(root)) {
      const end = n + t.length;
      if (!on && s < end) { r.setStart(t, s - n); on = true; }
      if (on && e <= end) { r.setEnd(t, e - n); return r; }
      n = end;
    }
    return null;
  }
  // pairs: [[root, unit]]
  function paint(marks, pairs) {
    if (typeof Highlight === 'undefined') return; // 旧版系统不支持时只是不显示底色
    const plain = new Highlight(), noted = new Highlight();
    for (const [root, u] of pairs) for (const m of marks) if (m.ch === u) { const r = range(root, m.s, m.e); if (r) (m.note ? noted : plain).add(r); }
    CSS.highlights.set('mark', plain); CSS.highlights.set('noted', noted);
  }
  function fromSelection(roots) {
    const sel = getSelection(); if (!sel.rangeCount || sel.isCollapsed) return null;
    const r = sel.getRangeAt(0).cloneRange();
    const hit = roots.find(([root]) => root.contains(r.startContainer)) || roots.find(([root]) => r.intersectsNode(root));
    if (!hit) return null;
    const [root, ch] = hit;
    if (!root.contains(r.startContainer)) r.setStart(root, 0);
    if (!root.contains(r.endContainer)) r.setEnd(root, root.childNodes.length); // 跨页选择只取起始页
    const s = offset(root, r.startContainer, r.startOffset), text = r.toString();
    if (!text.trim()) return null;
    return { ch, s, e: s + text.length, text: text.replace(/\s+/g, ' ').trim(), rect: r.getBoundingClientRect() };
  }
  function at(marks, roots, x, y) {
    const p = document.caretRangeFromPoint(x, y); if (!p) return null;
    const hit = roots.find(([root]) => root.contains(p.startContainer)); if (!hit) return null;
    const o = offset(hit[0], p.startContainer, p.startOffset);
    return marks.find(m => m.ch === hit[1] && o >= m.s && o <= m.e &&
      [...range(hit[0], m.s, m.e).getClientRects()].some(b => x >= b.left && x <= b.right && y >= b.top && y <= b.bottom)) || null;
  }
  const markdown = (meta, place) => [`# ${meta.title}`, [meta.author, meta.url].filter(Boolean).join(' · '), '',
    ...sorted(meta.marks).flatMap(m => [`> ${m.text}`, `> — ${place(m)}`, '', ...(m.note ? [m.note, ''] : [])]),
    ...(meta.tabs?.length ? ['## 书签', '', ...sortedTabs(meta.tabs).map(t => `- ${place(t)}${t.text ? '：' + t.text : ''}`), ''] : [])].join('\n');
  const sortedTabs = ts => [...ts].sort((a, b) => a.ch - b.ch || (a.o ?? 0) - (b.o ?? 0) || (a.r || 0) - (b.r || 0));
  const sorted = ms => [...ms].sort((a, b) => a.ch - b.ch || a.s - b.s);
  return { texts, sortedTabs, range, paint, fromSelection, at, markdown, sorted };
})();
