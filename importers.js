const Importers = (() => {
  const parse = (s, type = 'text/html') => new DOMParser().parseFromString(s, type);
  const esc = s => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

  /* ---------- TXT ---------- */
  function decode(buf) {
    const b = new Uint8Array(buf);
    if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
    if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(b); }
    catch { return new TextDecoder('gb18030').decode(b); }
  }
  const HEAD = /^(第\s*[0-9０-９零〇一二两三四五六七八九十百千万]+\s*[章回节卷部篇集](?:$|[\s：:、.．].*|[^，。；,;]{0,30}$)|(?:序章|楔子|引子|前言|自序|后记|尾声|番外)(?:$|[\s：:].{0,30})|(?:chapter|part)\s+(?:\d+|[ivxlc]+)\b.{0,60})$/i;

  function txt(buf, name) {
    const lines = decode(buf).replace(/^\ufeff/, '').split(/\r\n?|\n/).map(l => l.replace(/^[\s\u3000]+|[\s\u3000]+$/g, ''));
    const chapters = [];
    let title = '', paras = [], size = 0;
    const push = () => {
      if (paras.length || title) chapters.push({
        title: title || '开篇', size: Math.max(size, 1),
        html: (title ? `<h2>${esc(title)}</h2>` : '') + paras.map(p => `<p>${esc(p)}</p>`).join(''),
      });
      title = ''; paras = []; size = 0;
    };
    for (const l of lines) {
      if (!l) continue;
      if (l.length < 60 && HEAD.test(l)) { push(); title = l; continue; }
      // 没有章节标记的长文按篇幅切分，保证翻页流畅
      if (size > 40000) { push(); title = ''; }
      paras.push(l); size += l.length;
    }
    push();
    if (!chapters.length) throw new Error('这个文件里没有文字。');
    let n = 0;
    chapters.forEach(c => { if (c.title === '开篇' && n++) c.title = `续 ${n}`; });
    return { title: name.replace(/\.[^.]+$/, ''), author: '', chapters };
  }

  /* ---------- EPUB：本质是 zip，直接用浏览器自带的解压能力 ---------- */
  function unzip(buf) {
    const v = new DataView(buf), u = new Uint8Array(buf), dec = new TextDecoder();
    let e = buf.byteLength - 22;
    const stop = Math.max(0, e - 65536);
    while (e >= stop && v.getUint32(e, true) !== 0x06054b50) e--;
    if (e < stop) throw new Error('文件不是有效的 EPUB，可能没有下载完整。');
    const files = new Map();
    let p = v.getUint32(e + 16, true);
    for (let i = v.getUint16(e + 10, true); i--;) {
      const nl = v.getUint16(p + 28, true);
      files.set(dec.decode(u.subarray(p + 46, p + 46 + nl)),
        { method: v.getUint16(p + 10, true), size: v.getUint32(p + 20, true), at: v.getUint32(p + 42, true) });
      p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    }
    const blob = async name => {
      const f = files.get(name);
      if (!f) return null;
      const s = f.at + 30 + v.getUint16(f.at + 26, true) + v.getUint16(f.at + 28, true);
      const raw = new Blob([u.subarray(s, s + f.size)]);
      if (f.method === 0) return raw;
      return new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
    };
    return { blob, text: async n => (await blob(n))?.text() };
  }
  const resolve = (base, href) => {
    const u = new URL(href, 'http://x/' + base.split('/').map(encodeURIComponent).join('/'));
    try { return decodeURIComponent(u.pathname.slice(1)); } catch { return u.pathname.slice(1); }
  };
  const dataURL = (blob, type) => new Promise((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(r.result); r.onerror = () => no(r.error);
    r.readAsDataURL(new Blob([blob], { type }));
  });
  const tags = (d, n) => [...d.getElementsByTagNameNS('*', n)];

  async function epub(buf, name) {
    const zip = unzip(buf);
    const box = await zip.text('META-INF/container.xml');
    const opfPath = box && tags(parse(box, 'application/xml'), 'rootfile')[0]?.getAttribute('full-path');
    if (!opfPath) throw new Error('文件不是有效的 EPUB。');
    const opf = parse(await zip.text(opfPath), 'application/xml');
    const items = new Map();
    for (const i of tags(opf, 'item')) items.set(i.getAttribute('id'), {
      path: resolve(opfPath, i.getAttribute('href')), type: i.getAttribute('media-type') || '', props: i.getAttribute('properties') || '',
    });
    const spine = tags(opf, 'itemref').map(r => items.get(r.getAttribute('idref'))).filter(Boolean);
    const enc = await zip.text('META-INF/encryption.xml');
    if (enc) {
      const locked = new Set(tags(parse(enc, 'application/xml'), 'CipherReference').map(c => resolve('', c.getAttribute('URI'))));
      if (spine.some(s => locked.has(s.path))) throw new Error('这本书有 DRM 加密，无法打开。请使用无加密的版本。');
    }
    const toc = new Map();
    const add = (path, t) => { t = t?.trim().replace(/\s+/g, ' '); if (t && !toc.has(path)) toc.set(path, t); };
    for (const it of items.values()) {
      if (it.props.split(/\s+/).includes('nav')) {
        const d = parse(await zip.text(it.path) || '');
        const nav = [...d.querySelectorAll('nav')].find(n => n.getAttribute('epub:type') === 'toc') || d;
        nav.querySelectorAll('a[href]').forEach(a => add(resolve(it.path, a.getAttribute('href')), a.textContent));
      } else if (it.type === 'application/x-dtbncx+xml') {
        const d = parse(await zip.text(it.path) || '', 'application/xml');
        tags(d, 'navPoint').forEach(n => add(resolve(it.path, tags(n, 'content')[0]?.getAttribute('src') || ''), tags(n, 'text')[0]?.textContent));
      }
    }
    const types = new Map([...items.values()].map(i => [i.path, i.type]));
    const chapters = [];
    for (const s of spine) {
      const src = await zip.text(s.path);
      if (!src) continue;
      let d = parse(src, 'application/xhtml+xml');
      if (d.getElementsByTagName('parsererror').length) d = parse(src);
      const body = d.querySelector('body');
      if (!body) continue;
      // 封面常用 <svg><image>，先换成普通图片
      for (const im of tags(body, 'image')) {
        const href = im.getAttribute('href') || im.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
        const svg = im.closest('svg');
        if (href && svg) { const x = d.createElementNS('http://www.w3.org/1999/xhtml', 'img'); x.setAttribute('src', href); svg.replaceWith(x); }
      }
      for (const im of body.querySelectorAll('img')) {
        const path = resolve(s.path, im.getAttribute('src') || '');
        const b = await zip.blob(path);
        if (b) im.setAttribute('src', await dataURL(b, types.get(path) || 'image/jpeg')); else im.remove();
      }
      const c = Clean(body);
      if (!c.html) continue;
      const h = c.root.querySelector('h1,h2,h3')?.textContent.trim();
      chapters.push({ title: toc.get(s.path) || h || (c.size ? `第 ${chapters.length + 1} 节` : '插图'), html: c.html, size: Math.max(c.size, 1) });
    }
    if (!chapters.length) throw new Error('没有从这本 EPUB 中读到内容。');
    return {
      title: tags(opf, 'title')[0]?.textContent.trim() || name.replace(/\.[^.]+$/, ''),
      author: tags(opf, 'creator').map(c => c.textContent.trim()).filter(Boolean).join('、'), chapters,
    };
  }

  async function file(f) {
    const buf = await f.arrayBuffer();
    if (/\.epub$/i.test(f.name)) return epub(buf, f.name);
    if (/\.(txt|md)$/i.test(f.name)) return txt(buf, f.name);
    if (/\.pdf$/i.test(f.name)) return PdfView.info(buf, f.name);
    throw new Error('目前支持 PDF、EPUB 和 TXT 文件。');
  }
  function web({ title, site, html }) {
    const c = Clean(parse(html).body);
    const h = c.root.querySelector('h1');
    return { title, author: site, chapters: [{ title, size: Math.max(c.size, 1), html: (h ? '' : `<h1>${esc(title)}</h1>`) + c.html }], size: c.size };
  }
  return { file, web };
})();
