// PDF 保留原版式：每一页画在一张纸上，上面叠一层可选中的文字
const PdfView = (() => {
  let lib, doc, sizes = [], live = new Map(), io, box, hooks, opt = { zoom: 100, spread: 'auto' }, epoch = 0, quiet = 0;
  const base = new URL('.', document.currentScript.src).href;
  // 字体、字符表和解码器合在一个文件里，用到哪个取哪个
  let pack;
  class Pack {
    async fetch({ kind, filename }) {
      pack ??= fetch(base + 'vendor/data.bin').then(r => { if (!r.ok) throw new Error('data.bin'); return r.arrayBuffer(); }).catch(e => { pack = null; throw e; });
      const buf = await pack, n = new DataView(buf).getUint32(0), index = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n)));
      const at = index[`${kind}/${filename}`]; if (!at) throw new Error(filename);
      return new Uint8Array(buf.slice(4 + n + at[0], 4 + n + at[0] + at[1]));
    }
  }
  async function load(data) {
    if (!lib) {
      lib = await import('./vendor/pdf.min.mjs');
      lib.GlobalWorkerOptions.workerSrc = base + 'vendor/pdf.worker.min.mjs';
    }
    try {
      return await lib.getDocument({
        data: data.slice(0), cMapPacked: true, cMapUrl: 'pack/', standardFontDataUrl: 'pack/', wasmUrl: 'pack/',
        BinaryDataFactory: Pack, useWorkerFetch: false, isEvalSupported: false,
      }).promise;
    } catch (e) {
      if (e.name === 'PasswordException') throw new Error('这份 PDF 有密码保护，请先去除密码。');
      throw new Error('无法读取这份 PDF，文件可能已损坏。');
    }
  }
  async function info(buf, name) {
    const d = await load(buf), m = (await d.getMetadata().catch(() => null))?.info || {};
    await d.loadingTask.destroy();
    const t = (m.Title || '').trim();
    const junk = t.length < 6 || /^(untitled|microsoft word|powerpoint|arxiv:)|\.(docx?|dvi|tex|indd|pdf|qxd)$/i.test(t);
    return { pdf: buf, title: junk ? name.replace(/\.pdf$/i, '') : t, author: (m.Author || '').trim() };
  }
  async function close() {
    epoch++; io?.disconnect(); live.clear(); sizes = [];
    if (box) { box.onscroll = null; box.replaceChildren(); }
    const d = doc; doc = null; await d?.loadingTask.destroy();
  }
  async function open(data, el, h) {
    await close();
    const mine = epoch, d = await load(data);
    if (mine !== epoch) { d.loadingTask.destroy(); return null; }
    doc = d; box = el; hooks = h;
    const got = await Promise.all(Array.from({ length: doc.numPages }, (_, i) => doc.getPage(i + 1)));
    if (mine !== epoch) return null;
    sizes = got.map(p => { const v = p.getViewport({ scale: 1 }); return { w: v.width, h: v.height }; });
    box.replaceChildren(...sizes.map((_, i) => {
      const s = document.createElement('div'); s.className = 'pg tex'; s.dataset.i = i; s.setAttribute('aria-label', `第 ${i + 1} 页`); if (h.corner) s.append(h.corner(i)); return s;
    }));
    io = new IntersectionObserver(es => es.forEach(e => e.isIntersecting ? draw(+e.target.dataset.i) : drop(+e.target.dataset.i)), { root: box, rootMargin: matchMedia('(pointer:coarse)').matches ? '350px 0px' : '900px 0px' });
    box.onscroll = () => { if (doc && performance.now() > quiet) hooks.moved(where()); };
    return sizes.length;
  }
  function layout(o, pos) {
    if (!doc) return;
    Object.assign(opt, o);
    const room = box.clientWidth - 48, two = opt.spread === '2';
    // 自动：单页连续，宽度以便于阅读为准
    const each = Math.min(two ? room / 2 : room, two ? 900 : 940) * opt.zoom / 100;
    box.style.setProperty('--cols', two ? 2 : 1); box.classList.toggle('two', two);
    io.disconnect();
    [...live.keys()].forEach(drop);
    [...box.children].forEach((s, i) => { s.style.width = Math.floor(each) + 'px'; s.style.height = Math.floor(each * sizes[i].h / sizes[i].w) + 'px'; });
    go(pos.ch, pos.r);
    [...box.children].forEach(s => io.observe(s));
  }
  // 把页面的白底（扫描件则是泛黄或发灰的底）变成透明，只留下墨色，让真正的纸面透出来
  function lift(c, k) {
    const g = c.getContext('2d'), im = g.getImageData(0, 0, c.width, c.height), d = im.data;
    const hist = [0, 1, 2].map(() => new Uint32Array(256)); let n = 0, bright = 0;
    for (let i = 0; i < d.length; i += 4 * 37) {
      n++;
      if (Math.min(d[i], d[i + 1], d[i + 2]) < 190) continue;
      bright++; for (let k = 0; k < 3; k++) hist[k][d[i + k]]++;
    }
    // 只有浅色底占到页面三成以上才校正，封面和整页图片保持原色
    const map = hist.map(h => {
      let w = 255;
      if (bright > n * .3) { w = h.indexOf(Math.max(...h)); if (w < 253) w = Math.max(195, w - 5); }
      return Uint8Array.from({ length: 256 }, (_, v) => Math.min(255, Math.round(v * 255 / w)));
    });
    const [R, G, B] = map;
    for (let i = 0; i < d.length; i += 4) {
      const r = R[d[i]], q = G[d[i + 1]], b = B[d[i + 2]], m = r < q ? (r < b ? r : b) : (q < b ? q : b), a = 255 - m;
      if (a) { const f = 255 / a; d[i] = (r - m) * f; d[i + 1] = (q - m) * f; d[i + 2] = (b - m) * f; }
      d[i + 3] = a;
    }
    // 压印：墨迹下缘补一线极细的反光，直接画进画布，省去滤镜
    const w = c.width * 4, off = w * Math.max(1, Math.round(k * .7));
    for (let i = d.length - 4; i >= off; i -= 4) {
      const a = d[i + 3], up = d[i - off + 3]; if (a === 255 || up <= a) continue;
      const h = (up - a) * .69 * (255 - a) / 255, o = a + h;
      d[i] = (d[i] * a + 255 * h) / o; d[i + 1] = (d[i + 1] * a + 255 * h) / o; d[i + 2] = (d[i + 2] * a + 255 * h) / o; d[i + 3] = o;
    }
    g.putImageData(im, 0, 0);
  }
  // 平板内存有限：画布移除前先清零，让系统立即收回
  const wipe = el => el.querySelectorAll('canvas,.textLayer').forEach(x => { if (x.width) x.width = x.height = 0; x.remove(); });
  const touch = matchMedia('(pointer:coarse)').matches;
  function drop(i) {
    const l = live.get(i); if (!l) return;
    live.delete(i); l.task?.cancel(); l.text?.cancel(); if (box.children[i]) wipe(box.children[i]);
  }
  async function draw(i) {
    if (live.has(i) || !doc) return;
    const l = {}, el = box.children[i]; live.set(i, l);
    try {
      const page = await doc.getPage(i + 1);
      if (live.get(i) !== l) return;
      const scale = el.clientWidth / sizes[i].w, vp = page.getViewport({ scale });
      const dpr = Math.min(Math.max(devicePixelRatio || 1, 1.5), Math.sqrt((touch ? 7e6 : 16e6) / (vp.width * vp.height)));
      const c = document.createElement('canvas');
      c.width = Math.round(vp.width * dpr); c.height = Math.round(vp.height * dpr);
      const t = document.createElement('div'); t.className = 'textLayer'; t.lang = ''; // 清除中文语言标记，使选区宽度与 PDF.js 的测量一致
      t.style.setProperty('--total-scale-factor', scale); t.style.setProperty('--scale-factor', scale);
      wipe(el); el.prepend(c, t);
      c.getContext('2d', { willReadFrequently: true }); c.style.visibility = 'hidden';
      l.task = page.render({ canvas: c, viewport: vp, transform: [dpr, 0, 0, dpr, 0, 0] });
      l.text = new lib.TextLayer({ textContentSource: page.streamTextContent(), container: t, viewport: vp });
      await Promise.all([l.task.promise.then(() => { if (live.get(i) === l) { lift(c, dpr); c.style.visibility = ''; } }), l.text.render()]);
      if (live.get(i) === l) { l.ready = t; hooks.drawn(i); }
    } catch (e) { if (!/Cancel|Abort/.test(e.name)) console.error(e); }
  }
  function where() {
    const top = box.scrollTop + 1, mid = box.scrollTop + box.clientHeight / 2, kids = [...box.children];
    let ch = kids.findIndex(s => s.offsetTop + s.offsetHeight > top); if (ch < 0) ch = kids.length - 1;
    let see = kids.findIndex(s => s.offsetTop + s.offsetHeight > mid); if (see < 0) see = kids.length - 1;
    const s = kids[ch], end = box.scrollTop + box.clientHeight >= box.scrollHeight - 4;
    return { ch, r: Math.max(0, (top - s.offsetTop) / s.offsetHeight), see, done: end ? 1 : Math.min(1, box.scrollTop / box.scrollHeight) };
  }
  function go(i, r = 0) {
    const s = box.children[i]; if (!s) return;
    quiet = 0; box.scrollTop = s.offsetTop + (r ? r * s.offsetHeight : -16);
  }
  // 双指缩放时，让手指下的那一点留在原处
  function spot(x, y) {
    const kids = [...box.children]; let best = 0, gap = 1e9;
    kids.forEach((s, i) => { const b = s.getBoundingClientRect(), d = Math.max(b.top - y, y - b.bottom, 0) + Math.max(b.left - x, x - b.right, 0); if (d < gap) { gap = d; best = i; } });
    const b = kids[best].getBoundingClientRect(); return { i: best, fx: (x - b.left) / b.width, fy: (y - b.top) / b.height };
  }
  function hold(p, x, y) {
    const b = box.children[p.i].getBoundingClientRect();
    box.scrollLeft += b.left + p.fx * b.width - x; box.scrollTop += b.top + p.fy * b.height - y;
  }
  async function outline() {
    const out = [], walk = async (list, depth) => {
      for (const o of list || []) {
        try {
          const d = typeof o.dest === 'string' ? await doc.getDestination(o.dest) : o.dest;
          if (d) out.push({ title: o.title, depth, page: typeof d[0] === 'number' ? d[0] : await doc.getPageIndex(d[0]) });
        } catch {}
        if (depth < 2) await walk(o.items, depth + 1);
      }
    };
    await walk(await doc.getOutline(), 0); return out;
  }
  return { info, open, close, layout, go, where, spot, hold, outline, rootOf: i => live.get(i)?.ready, visible: () => [...live].filter(([, l]) => l.ready).map(([i]) => i) };
})();
