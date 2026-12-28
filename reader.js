const $ = id => document.getElementById(id);
const prefs = Prefs.load();
let meta, chapters, count = 0, page = 0, pages = 1, step = 0, shown = -1;
const touch = matchMedia('(pointer:coarse)').matches;
const isPdf = () => meta?.kind === 'pdf';

/* ---------- 书架 ---------- */
async function showShelf() {
  meta = null; shown = -1; closeAll(); PdfView.close(); delete document.body.dataset.kind;
  $('book').hidden = true; $('shelf').hidden = false; document.title = '书架 · 类纸阅读';
  const list = (await DB.list()).sort((a, b) => b.opened - a.opened);
  $('empty').hidden = !!list.length; $('books').hidden = !list.length;
  $('books').replaceChildren(...list.map(m => {
    const li = document.createElement('li'), open = document.createElement('button'), del = document.createElement('button');
    const b = document.createElement('b'), s = document.createElement('small');
    b.textContent = m.title;
    const n = m.marks?.length, k = m.tabs?.length;
    s.textContent = [m.kind === 'pdf' && 'PDF', m.author, m.done ? `已读 ${Math.round(m.done * 100)}%` : '未读', k && `${k} 枚书签`, n && `${n} 条笔记`].filter(Boolean).join(' · ');
    open.className = 'open'; open.append(b, s); open.onclick = () => { location.hash = encodeURIComponent(m.id); };
    del.textContent = '移除'; del.setAttribute('aria-label', `移除《${m.title}》`);
    del.onclick = async () => {
      if (del.dataset.sure) { await DB.remove(m.id); showShelf(); return; }
      del.dataset.sure = 1; del.textContent = n || k ? '连同笔记书签移除' : '确认移除';
      setTimeout(() => { delete del.dataset.sure; del.textContent = '移除'; }, 3000);
    };
    li.append(open, del); return li;
  }));
}
async function importFiles(files) {
  const errors = []; let last, restored = 0;
  navigator.storage?.persist?.().catch(() => {});
  for (const f of files) {
    $('status').textContent = `正在导入 ${f.name}…`;
    try {
      if (/\.paperbooks$/i.test(f.name)) { restored += await Backup.restore(f, (i, n) => { $('status').textContent = `正在恢复 ${i} / ${n}…`; }); continue; }
      const b = await Importers.file(f);
      const id = `file:${f.name}:${f.size}`, old = await DB.meta(id);
      await DB.save({ pos: { ch: 0, r: 0 }, done: 0, marks: [], ...old, id, kind: b.pdf ? 'pdf' : 'file', title: b.title, author: b.author, opened: Date.now() },
        b.pdf ? { pdf: b.pdf } : { chapters: b.chapters });
      last = id;
    } catch (e) { console.error(e); errors.push(`${f.name}：${e.message}`); }
  }
  $('status').textContent = [restored && `已从备份合并 ${restored} 本书。`, ...errors].filter(Boolean).join('　');
  if (last && files.length === 1) location.hash = encodeURIComponent(last); else showShelf();
}

/* ---------- 外观 ---------- */
function applyPrefs() {
  const b = document.body;
  b.dataset.paper = prefs.paper; b.style.setProperty('--motif', `url(motif/${prefs.motif}.webp)`); b.style.setProperty('--inkiness', prefs.ink / 100);
  b.className = [prefs.font, prefs.indent && 'indent', prefs.eye && 'eye'].filter(Boolean).join(' ');
  b.style.setProperty('--grain', prefs.grain / 100); b.style.setProperty('--size', prefs.size + 'px'); b.style.setProperty('--lead', prefs.lead);
  $('eye').hidden = !prefs.eye; $('eye').style.background = Prefs.eyeColor(prefs.warm);
  $('eyeBtn').setAttribute('aria-pressed', String(prefs.eye));
}

/* ---------- 书页排版 ---------- */
function measure() {
  const f = $('flow'), leaf = $('leaf'), W = $('sheet').clientWidth - 60;
  const two = prefs.spread === '2' || (prefs.spread === 'auto' && W >= prefs.size * 50);
  const mx = Math.round(Math.min(two ? 60 : 72, W * .07)), room = W - mx * 2;
  const gap = two ? mx * 2 : 40, n = two ? 2 : 1;
  // 每行约 34 个汉字，太长会难以换行
  const w = Math.floor(Math.min(room, prefs.size * 34 * n + gap * (n - 1)));
  leaf.style.setProperty('--mx', mx + 'px'); leaf.classList.toggle('two', two);
  const line = prefs.size * prefs.lead, full = $('sheet').clientHeight - 26 - 96;
  const h = Math.max(line, Math.floor(full / line) * line);
  $('view').style.width = f.style.width = w + 'px'; f.style.height = h + 'px';
  f.style.setProperty('--h', h + 'px');
  f.style.columnGap = gap + 'px'; f.style.columnWidth = (w - gap * (n - 1)) / n + 'px'; f.style.columnCount = n;
  step = w + gap;
  pages = Math.max(1, Math.ceil((f.scrollWidth + gap) / step - .01));
}
function go(p, save = true) {
  page = Math.min(Math.max(p, 0), pages - 1);
  $('flow').style.transform = `translateX(${-page * step}px)`;
  const total = chapters.reduce((a, c) => a + c.size, 0);
  const before = chapters.slice(0, meta.pos.ch).reduce((a, c) => a + c.size, 0);
  const done = (before + chapters[meta.pos.ch].size * (page + 1) / pages) / total;
  $('folio').textContent = `本章 ${page + 1} / ${pages}`; $('pct').textContent = `全书 ${Math.round(done * 100)}%`;
  $('leaf').style.setProperty('--pl', 2 + done * 10 + 'px'); $('leaf').style.setProperty('--pr', 2 + (1 - done) * 10 + 'px');
  pressTab(leafTab, tabsHere().length > 0);
  if (save) { meta.pos.r = page / pages; meta.done = done; DB.saveMeta(meta); }
}
function layout() {
  if (!meta) return;
  if (isPdf()) PdfView.layout({ zoom: prefs.zoom, spread: prefs.spread }, { ...meta.pos });
  else { measure(); go(Math.floor(meta.pos.r * pages + 1e-6), false); }
}
function chapter(i, r = 0) {
  meta.pos = { ch: i, r };
  if (shown !== i) {
    $('flow').innerHTML = chapters[i].html; shown = i; // 内容已在导入时经白名单重建
    $('flow').querySelectorAll('img').forEach(im => { if (!im.complete) im.onload = im.onerror = layout; });
  }
  $('running').textContent = chapters.length > 1 ? `${meta.title} · ${chapters[i].title}` : meta.title;
  current(i); measure(); go(Math.floor(r * pages + 1e-6)); paint();
}
const current = i => $('toc').querySelectorAll('button').forEach(b => +b.dataset.at === i ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current'));

/* 翻页：旧页（向后翻时是新页）作为一张活动的纸，沿卷边掀开 */
let flipping = [];
function flip(d, change) {
  flipping.forEach(a => a.finish()); flipping = [];
  if (!prefs.flip || matchMedia('(prefers-reduced-motion:reduce)').matches) return change();
  const leaf = $('leaf'), snap = () => {
    const g = leaf.cloneNode(true); g.classList.add('ghost'); g.setAttribute('aria-hidden', 'true');
    [g, ...g.querySelectorAll('[id]')].forEach(e => e.removeAttribute('id')); return g;
  };
  let g, bare;
  if (d > 0) { g = snap(); bare = meta.pos.ch; change(); }
  else {
    const under = snap(); change(); g = snap(); bare = meta.pos.ch; under.style.zIndex = 5; leaf.append(under); g.under = under;
  }
  const curl = document.createElement('div'); curl.className = 'curl'; leaf.append(g, curl);
  paint([[g.querySelector('.flow'), bare]]);
  const o = { duration: 420, easing: 'cubic-bezier(.45,.05,.35,1)', direction: d > 0 ? 'normal' : 'reverse', fill: 'both' };
  const a = g.animate([{ clipPath: 'inset(0 0 0 0)' }, { clipPath: 'inset(0 100% 0 0)' }], o);
  const b = curl.animate([{ left: '100%', opacity: 0 }, { opacity: 1, offset: .12 }, { opacity: 1, offset: .85 }, { left: '0%', opacity: 0 }], o);
  a.onfinish = () => { g.under?.remove(); g.remove(); curl.remove(); };
  flipping = [a, b];
}
function turn(d) {
  if (!meta) return;
  closePops();
  if (isPdf()) return PdfView.go(PdfView.where().see + d * (prefs.spread === '2' ? 2 : 1));
  if (page + d >= 0 && page + d < pages) return flip(d, () => go(page + d));
  const c = meta.pos.ch + d;
  if (c >= 0 && c < chapters.length) flip(d, () => { chapter(c, 0); if (d < 0) go(pages - 1); });
}

/* ---------- 打开 ---------- */
async function openBook(id) {
  closeAll(); await PdfView.close();
  const [m, b] = await Promise.all([DB.meta(id), DB.body(id)]);
  if (!m || !b) { history.replaceState(null, '', location.pathname); $('status').textContent = '这本书已经不在书架上了。'; return showShelf(); }
  meta = m; meta.marks ??= []; meta.tabs ??= []; shown = -1; meta.opened = Date.now(); document.body.dataset.kind = m.kind;
  $('shelf').hidden = true; $('book').hidden = false; document.title = m.title; $('status').textContent = ''; $('running').textContent = m.title;
  $('sheet').hidden = isPdf(); $('pdf').hidden = !isPdf();
  if (isPdf()) return openPdf(b.pdf);
  chapters = b.chapters;
  toc(chapters.map((c, i) => ({ title: c.title, at: i, go: () => chapter(i) })));
  chapter(Math.min(m.pos.ch, chapters.length - 1), m.pos.r);
}
async function openPdf(buf) {
  let timer; const m = meta;
  try {
    count = await PdfView.open(buf, $('pdf'), {
      drawn: () => paint(),
      corner: i => { const b = cornerTab(() => toggleTab(i)); pressTab(b, m.tabs.some(t => t.ch === i)); return b; },
      moved: w => {
        if (meta !== m) return;
        m.pos = { ch: w.ch, r: w.r }; m.done = w.done;
        $('running').textContent = `${m.title} · ${w.see + 1} / ${count}`;
        clearTimeout(timer); timer = setTimeout(() => DB.saveMeta(m), 400);
      },
    });
  } catch (e) { if (meta !== m) return; history.replaceState(null, '', location.pathname); await showShelf(); $('status').textContent = e.message; return; }
  if (!count || meta !== m) return;
  layout(); $('pdf').focus({ preventScroll: true });
  $('running').textContent = `${m.title} · ${PdfView.where().see + 1} / ${count}`;
  const out = await PdfView.outline().catch(() => []);
  if (meta === m) toc(out.length ? out.map(o => ({ title: o.title, depth: o.depth, at: o.page, go: () => PdfView.go(o.page) }))
    : Array.from({ length: count }, (_, i) => ({ title: `第 ${i + 1} 页`, at: i, go: () => PdfView.go(i) })));
}
const toc = list => $('toc').firstElementChild.replaceChildren(...list.map(c => {
  const li = document.createElement('li'), a = document.createElement('button');
  a.textContent = c.title; a.dataset.at = c.at; a.style.paddingLeft = 10 + (c.depth || 0) * 16 + 'px';
  a.onclick = () => { closeAll(); c.go(); }; li.append(a); return li;
}));
const route = () => { const id = decodeURIComponent(location.hash.slice(1)); applyPrefs(); return id ? openBook(id) : showShelf(); };

/* ---------- 划线与笔记 ---------- */
const roots = () => !meta ? [] : isPdf() ? PdfView.visible().map(i => [PdfView.rootOf(i), i]) : [[$('flow'), meta.pos.ch]];
const paint = (extra = []) => meta && Marks.paint(meta.marks, [...roots(), ...extra]);
const place = m => isPdf() ? `第 ${m.ch + 1} 页` : chapters[m.ch]?.title || '';
let picked, editing;
function pop(el, r) {
  el.hidden = false;
  const w = el.offsetWidth, h = el.offsetHeight, above = touch ? -1 : r.top - h - 8; // 触屏上方留给系统菜单
  el.style.left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), innerWidth - w - 8) + 'px';
  el.style.top = Math.max(8, above > 48 ? above : Math.min(r.bottom + (touch ? 26 : 8), (touch && el.id === 'note' ? innerHeight * .4 : innerHeight - 8) - h)) + 'px'; // 笔记框避开屏幕键盘
}
function closePops() { $('sel').hidden = $('note').hidden = true; editing = null; }
const saveMarks = () => { DB.saveMeta(meta); paint(); };
function addMark() {
  const { rect, ...m } = picked;
  let old = meta.marks.find(x => x.ch === m.ch && x.s === m.s && x.e === m.e);
  if (!old) { old = { ...m, id: crypto.randomUUID(), note: '', at: Date.now() }; meta.marks.push(old); }
  getSelection().removeAllRanges(); closePops(); saveMarks(); return [old, rect];
}
function editNote(m, rect) {
  closePops(); editing = m; $('note').querySelector('textarea').value = m.note; pop($('note'), rect); $('note').querySelector('textarea').focus();
}
$('sel').onmousedown = e => e.preventDefault();
$('doMark').onclick = addMark;
$('doNote').onclick = () => editNote(...addMark());
$('doCopy').onclick = async () => { await navigator.clipboard.writeText(picked.text); getSelection().removeAllRanges(); closePops(); };
$('note').querySelector('textarea').oninput = e => { editing.note = e.target.value; saveMarks(); };
$('noteOk').onclick = closePops;
$('noteDel').onclick = () => { meta.marks = meta.marks.filter(m => m !== editing); closePops(); saveMarks(); };
function listNotes() {
  const ms = Marks.sorted(meta.marks);
  $('noNotes').hidden = !!ms.length; $('export').hidden = !ms.length && !meta.tabs.length;
  $('notes').querySelector('ol').replaceChildren(...ms.map(m => {
    const li = document.createElement('li'), b = document.createElement('button'), q = document.createElement('q'), s = document.createElement('small');
    q.textContent = m.text; s.textContent = place(m); b.append(q, s); b.onclick = () => { closeAll(); jump(m); }; li.append(b);
    if (m.note) { const p = document.createElement('p'); p.textContent = m.note; li.append(p); }
    return li;
  }));
}
function jump(m) {
  if (isPdf()) {
    PdfView.go(m.ch); const book = meta;
    const wait = (n = 0) => {
      if (meta !== book || n > 40) return;
      const root = PdfView.rootOf(m.ch); if (!root) return setTimeout(wait, 100, n + 1);
      const r = Marks.range(root, m.s, m.e)?.getBoundingClientRect(), b = $('pdf').getBoundingClientRect();
      if (r) $('pdf').scrollTop += r.top - b.top - b.height / 3;
    };
    return wait();
  }
  chapter(m.ch, 0);
  const r = Marks.range($('flow'), m.s, m.e)?.getClientRects()[0];
  if (r) go(Math.floor((r.left - $('flow').getBoundingClientRect().left + 1) / step));
}
$('export').onclick = () => {
  saveFile(new Blob([Marks.markdown(meta, place)], { type: 'text/plain' }), meta.title.replace(/[\\/:*?"<>|]/g, ' ').slice(0, 80).trim() + ' 笔记.md');
};
// 平板上走系统分享面板（可存到“文件”或隔空投送），电脑上直接下载
async function saveFile(blob, name) {
  const file = new File([blob], name, { type: blob.type });
  if (touch && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true; }
    catch (e) { if (e.name === 'AbortError') return true; if (e.name === 'NotAllowedError') return false; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000); return true;
}
$('backup').onclick = async () => {
  const s = $('status'), b = $('backup'); b.disabled = true; s.textContent = '正在打包…';
  try {
    const { blob, count } = await Backup.make();
    if (!count) { s.textContent = '书架还是空的，没有可备份的内容。'; return; }
    const d = new Date(), name = `类纸阅读备份 ${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.paperbooks`;
    const info = `已打包 ${count} 本书（${(blob.size / 1048576).toFixed(1)} MB）。`;
    s.textContent = info;
    if (!await saveFile(blob, name)) { // 打包太久，系统要求再点一次才能打开分享面板
      const go = document.createElement('button'); go.className = 'solid'; go.textContent = '保存备份文件';
      go.onclick = () => saveFile(blob, name); s.append(go);
    }
  } catch (e) { console.error(e); s.textContent = '备份失败，可能是空间不足。'; }
  finally { b.disabled = false; }
};

/* ---------- 书签 ---------- */
const sprig = () => '<i aria-hidden="true"></i>';
function cornerTab(onclick) {
  const b = document.createElement('button'); b.className = 'tab'; b.onclick = onclick;
  b.innerHTML = sprig(); return b;
}
function pressTab(b, on, live) {
  b.classList.toggle('live', !!live); b.setAttribute('aria-pressed', String(on));
  b.title = on ? '取下书签' : '在这一页夹书签'; b.setAttribute('aria-label', b.title);
}
const leafTab = cornerTab(() => toggleTab());
const rectPage = r => Math.floor((r.left - $('flow').getBoundingClientRect().left + 1) / step);
// 书签记的是文字位置，改字号、换版面后仍在原来那句话上
function tabPage(t) {
  const r = t.o != null && Marks.range($('flow'), t.o, t.o + 1)?.getClientRects();
  return r?.length ? rectPage(r[r.length - 1]) : Math.floor(t.r * pages + 1e-6);
}
const tabsHere = () => (meta.tabs || []).filter(t => t.ch === meta.pos.ch && tabPage(t) === page);
function firstOffset() {
  let n = 0; const r = document.createRange();
  const at = (t, i) => { r.setStart(t, i); r.setEnd(t, i + 1); const b = r.getClientRects(); return b.length ? rectPage(b[b.length - 1]) : -1; };
  for (const t of Marks.texts($('flow'))) {
    if (t.data.trim()) {
      r.selectNodeContents(t); const b = r.getClientRects();
      if (b.length && rectPage(b[b.length - 1]) >= page) {
        let lo = 0, hi = t.length - 1;
        while (lo < hi) { const m = (lo + hi) >> 1; if (at(t, m) >= page) hi = m; else lo = m + 1; }
        return at(t, lo) === page ? n + lo : null;
      }
    }
    n += t.length;
  }
  return null;
}
function toggleTab(i) {
  if (!meta) return;
  closePops();
  if (isPdf()) {
    i ??= PdfView.where().see;
    const on = !meta.tabs.some(t => t.ch === i);
    if (on) meta.tabs.push({ id: crypto.randomUUID(), ch: i, text: (PdfView.rootOf(i)?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40), at: Date.now() });
    else meta.tabs = meta.tabs.filter(t => t.ch !== i);
    pressTab($('pdf').children[i].querySelector('.tab'), on, true);
  } else {
    const here = tabsHere();
    if (here.length) meta.tabs = meta.tabs.filter(t => !here.includes(t));
    else {
      const o = firstOffset(), all = $('flow').textContent;
      meta.tabs.push({ id: crypto.randomUUID(), ch: meta.pos.ch, r: page / pages, o, text: o == null ? '' : all.slice(o, o + 40).trim(), at: Date.now() });
    }
    pressTab(leafTab, !here.length, true);
  }
  DB.saveMeta(meta);
  if (!$('tabs').hidden) listTabs();
}
function listTabs() {
  const ts = Marks.sortedTabs(meta.tabs), now = isPdf() ? PdfView.where().see : -1;
  $('noTabs').hidden = !!ts.length;
  $('tabHere').textContent = (isPdf() ? meta.tabs.some(t => t.ch === now) : tabsHere().length) ? '取下本页书签' : '在本页夹书签';
  $('tabs').querySelector('ol').replaceChildren(...ts.map(t => {
    const li = document.createElement('li'), to = document.createElement('button'), del = document.createElement('button');
    const s = document.createElement('span'), w = document.createElement('small');
    s.textContent = place(t); w.textContent = t.text; w.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
    to.className = 'to'; to.append(s, w);
    to.onclick = () => { closeAll(); if (isPdf()) PdfView.go(t.ch); else { chapter(t.ch, 0); go(tabPage(t)); } };
    del.textContent = '取下'; del.setAttribute('aria-label', `取下书签：${place(t)}`);
    del.onclick = () => {
      meta.tabs = meta.tabs.filter(x => x !== t); DB.saveMeta(meta);
      if (isPdf()) pressTab($('pdf').children[t.ch].querySelector('.tab'), false, true); else pressTab(leafTab, tabsHere().length > 0, true);
      listTabs();
    };
    li.innerHTML = sprig(); li.append(to, del); return li;
  }));
}
$('tabHere').onclick = () => toggleTab();

/* ---------- 操作 ---------- */
const PANELS = { toc: 'tocBtn', tabs: 'tabsBtn', notes: 'notesBtn', settings: 'setBtn' };
function closePanels(except) { for (const p in PANELS) if (p !== except) { if ($(p).contains(document.activeElement)) document.activeElement.blur(); $(p).hidden = true; $(PANELS[p]).setAttribute('aria-expanded', 'false'); } }
function closeAll() { closePanels(); closePops(); }
for (const p in PANELS) $(PANELS[p]).onclick = () => {
  closePops(); closePanels(p); $(p).hidden = !$(p).hidden; $(PANELS[p]).setAttribute('aria-expanded', String(!$(p).hidden));
  if ($(p).hidden) return;
  if (p === 'notes') listNotes();
  if (p === 'tabs') listTabs();
  if (p === 'toc') { if (isPdf()) current(PdfView.where().see); $('toc').querySelector('[aria-current]')?.scrollIntoView({ block: 'center' }); }
};
$('back').onclick = () => { location.hash = ''; };
$('prev').onclick = () => turn(-1); $('next').onclick = () => turn(1);
let busy = false; // 本次点击用于收起浮层或取消选择，不翻页
addEventListener('pointerdown', e => {
  if (e.target.closest('.panel,.pop')) return;
  busy = !$('sel').hidden || !$('note').hidden || Object.keys(PANELS).some(p => !$(p).hidden) || !getSelection().isCollapsed;
  closePops(); if (!e.target.closest('#bar')) closePanels();
});
/* 触控：左右滑动翻页；长按选字后，等选区稳定再弹出工具条 */
let from = null;
$('sheet').addEventListener('pointerdown', e => { from = e.isPrimary && e.pointerType !== 'mouse' ? { x: e.clientX, y: e.clientY, t: e.timeStamp } : null; });
$('sheet').addEventListener('pointercancel', () => { from = null; });
$('sheet').addEventListener('pointerup', e => {
  if (!from || !e.isPrimary) return;
  const dx = e.clientX - from.x, dy = e.clientY - from.y, quick = e.timeStamp - from.t < 700; from = null;
  if (Math.abs(dx) > 12) busy = true; // 滑动不再当作点击
  if (quick && Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.4 && getSelection().isCollapsed) turn(dx < 0 ? 1 : -1);
});
let settle;
if (touch) document.addEventListener('selectionchange', () => {
  clearTimeout(settle);
  settle = setTimeout(() => {
    if (!meta || !$('note').hidden) return;
    const p = Marks.fromSelection(roots()); if (p) { picked = p; pop($('sel'), p.rect); }
  }, 350);
});
/* PDF 双指缩放 */
let pinch = null;
const mid = t => ({ x: (t[0].clientX + t[1].clientX) / 2, y: (t[0].clientY + t[1].clientY) / 2, d: Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY) });
$('pdf').addEventListener('touchstart', e => {
  if (e.touches.length !== 2) return;
  const m = mid(e.touches); pinch = { ...m, k: 1, zoom: prefs.zoom, at: PdfView.spot(m.x, m.y) }; e.preventDefault();
}, { passive: false });
$('pdf').addEventListener('touchmove', e => {
  if (!pinch || e.touches.length !== 2) return;
  e.preventDefault();
  pinch.k = Math.min(300 / pinch.zoom, Math.max(60 / pinch.zoom, mid(e.touches).d / pinch.d));
  const el = $('pdf'), b = el.parentElement.getBoundingClientRect(), top = el.offsetTop;
  el.style.transformOrigin = `${pinch.x - b.left}px ${pinch.y - b.top - top}px`; el.style.transform = `scale(${pinch.k})`;
}, { passive: false });
for (const t of ['touchend', 'touchcancel']) $('pdf').addEventListener(t, () => {
  if (!pinch) return;
  const p = pinch; pinch = null; $('pdf').style.transform = ''; busy = true;
  if (Math.abs(p.k - 1) < .03) return;
  prefs.zoom = Math.round(p.zoom * p.k); Prefs.save(prefs); $('settings').querySelector('[name=zoom]').value = prefs.zoom;
  layout(); PdfView.hold(p.at, p.x, p.y);
});
addEventListener('gesturestart', e => e.preventDefault());

addEventListener('pointerup', e => {
  if (!meta || e.target.closest?.('.panel,.pop,#bar')) return;
  setTimeout(() => { const p = meta && Marks.fromSelection(roots()); if (p) { picked = p; pop($('sel'), p.rect); } });
});
$('book').addEventListener('click', e => {
  if (busy || !meta || e.target.closest('a,button,.panel,.pop') || !getSelection().isCollapsed) return;
  const m = Marks.at(meta.marks, roots(), e.clientX, e.clientY);
  if (m) return editNote(m, { left: e.clientX, top: e.clientY - 10, bottom: e.clientY + 14, width: 0 });
  if (isPdf() || !e.target.closest('#leaf')) return;
  const r = $('leaf').getBoundingClientRect();
  turn(e.clientX < r.left + r.width / 3 ? -1 : 1);
});
addEventListener('keydown', e => {
  if (!meta || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'Escape') return closeAll();
  if (e.target.closest('.panel,.pop')) return;
  if (e.target.closest('button') && e.key === ' ') return;
  if (e.key.toLowerCase() === 'b') return toggleTab();
  // PDF 中上下键、空格交给浏览器滚动，左右键换页
  const d = { ArrowRight: 1, ArrowLeft: -1, ...(isPdf() ? {} : { PageDown: 1, ArrowDown: 1, PageUp: -1, ArrowUp: -1, ' ': e.shiftKey ? -1 : 1 }) }[e.key];
  if (d) { e.preventDefault(); turn(d); }
});
$('pdf').addEventListener('scroll', closePops);
let wheelAt = 0;
$('sheet').addEventListener('wheel', e => {
  if (e.ctrlKey) return;
  e.preventDefault();
  const v = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
  // 触控板惯性会连续触发，间隔不足则视为同一次翻页
  const fresh = e.timeStamp - wheelAt > 180; if (Math.abs(v) >= 4) wheelAt = e.timeStamp;
  if (fresh && Math.abs(v) >= 4) turn(v > 0 ? 1 : -1);
}, { passive: false });
// 拖选文字时浏览器可能自行滚动容器，需复位
$('view').addEventListener('scroll', () => { $('view').scrollLeft = 0; $('view').scrollTop = 0; });

/* ---------- 设置 ---------- */
let relay;
const setPref = (k, v) => {
  prefs[k] = v; Prefs.save(prefs); applyPrefs();
  if (['font', 'size', 'lead', 'indent', 'spread', 'zoom'].includes(k)) { clearTimeout(relay); relay = setTimeout(layout, isPdf() ? 150 : 0); }
};
for (const el of $('settings').querySelectorAll('[name]')) {
  const k = el.name;
  if (el.type === 'radio') el.checked = prefs[k] === el.value;
  else if (el.type === 'checkbox') el.checked = prefs[k]; else el.value = prefs[k];
  el.addEventListener('input', () => setPref(k, el.type === 'checkbox' ? el.checked : el.type === 'range' ? +el.value : el.value));
}
$('eyeBtn').onclick = () => { setPref('eye', !prefs.eye); $('settings').querySelector('[name=eye]').checked = prefs.eye; };

/* 护眼提醒：只累计真正在看的时间，离开 2 分钟以上视为已经休息 */
const REST = 20 * 60; let read = 0, away = 0, left = 0, active = Date.now();
for (const t of ['pointermove', 'keydown', 'wheel', 'pointerdown']) addEventListener(t, () => { active = Date.now(); }, { passive: true });
function tick() {
  if (left) { if (--left) restText(); else $('rest').hidden = true; return; }
  if (!meta || document.hidden || Date.now() - active > 5 * 60e3) { if (++away > 120) read = 0; return; }
  away = 0;
  if (++read >= REST) { read = 0; if (prefs.eye && prefs.rest) { left = 20; restText(); $('rest').hidden = false; } }
}
const restText = () => { $('rest').firstElementChild.textContent = `已经连续看了 20 分钟，望向 6 米外休息一下（${left} 秒）`; };
setInterval(tick, 1000);
$('restOk').onclick = () => { left = 0; $('rest').hidden = true; };

$('import').onclick = () => $('file').click();
$('file').onchange = async () => { const f = [...$('file').files]; $('file').value = ''; if (f.length) await importFiles(f); };
addEventListener('dragover', e => { e.preventDefault(); if (e.dataTransfer.types.includes('Files')) document.body.classList.add('drop'); });
addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('drop'); });
addEventListener('drop', e => { e.preventDefault(); document.body.classList.remove('drop'); if (e.dataTransfer.files.length) importFiles([...e.dataTransfer.files]); });
let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(layout, 120); });
addEventListener('hashchange', route);
const shade = document.createElement('div'); shade.className = 'shade'; $('leaf').append(shade, leafTab);
route();

/* 网页版（iPad）：离线缓存与安装提示。扩展里不需要 */
if (location.protocol !== 'chrome-extension:') {
  navigator.serviceWorker?.register('sw.js').catch(console.error);
  if (navigator.standalone === false) {
    $('install').hidden = false;
    $('install').textContent = '请先点 Safari 的分享按钮，选“添加到主屏幕”，再从主屏幕打开使用。在这里导入的书不会带过去。';
  }
}
