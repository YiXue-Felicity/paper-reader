// 把任意 HTML 重建成只含白名单标签的干净段落，脚本、样式、事件属性一律不保留
const Clean = (() => {
  const DROP = new Set('SCRIPT STYLE NOSCRIPT TEMPLATE IFRAME OBJECT EMBED SVG CANVAS VIDEO AUDIO FORM BUTTON INPUT SELECT TEXTAREA NAV ASIDE FOOTER HEAD LINK META DIALOG'.split(' '));
  const INLINE = new Set('B STRONG I EM U S SUB SUP CODE SMALL MARK A RUBY RT RP Q CITE'.split(' '));
  const KEEP = new Set('H1 H2 H3 H4 H5 H6 BLOCKQUOTE UL OL LI TABLE THEAD TBODY TFOOT TR TD TH CAPTION FIGCAPTION DL DT DD'.split(' '));
  const WRAP = new Set(['BLOCKQUOTE']);
  const NOTEXT = new Set('UL OL TABLE THEAD TBODY TFOOT TR DL'.split(' '));
  const HAS_BLOCK = 'p,div,br,img,h1,h2,h3,h4,h5,h6,ul,ol,table,blockquote,pre,section';
  const MATH = 'http://www.w3.org/1998/Math/MathML';

  function math(n) {
    const el = document.createElementNS(MATH, n.localName);
    for (const c of n.childNodes) {
      if (c.nodeType === 3) el.append(c.data);
      else if (c.namespaceURI === MATH && !/^(annotation|annotation-xml|maction)$/.test(c.localName)) el.append(math(c));
    }
    return el;
  }

  function fill(src, dst, wrap, noText) {
    let cur = null;
    const line = () => {
      if (!wrap) return dst;
      if (!cur) dst.append(cur = document.createElement('p'));
      return cur;
    };
    const visit = n => {
      if (n.nodeType === 3) {
        if (noText || (!n.data.trim() && wrap && !cur)) return;
        // 去掉原文自带的段首全角空格，缩进交给排版
        const t = wrap && !cur ? n.data.replace(/^[\s\u3000\u00a0]+/, '') : n.data;
        if (t) line().append(t);
        return;
      }
      if (n.nodeType !== 1) return;
      const tag = n.nodeName.toUpperCase();
      if (tag === 'MATH') { line().append(math(n)); return; }
      if (DROP.has(tag) || n.getAttribute('aria-hidden') === 'true' || n.hasAttribute('hidden')) return;
      if (tag === 'BR') { if (wrap) cur = null; else dst.append(document.createElement('br')); return; }
      if (tag === 'HR') { cur = null; dst.append(document.createElement('hr')); return; }
      if (tag === 'IMG') {
        const s = n.getAttribute('src') || '';
        if (!/^(https?:|data:image\/)/i.test(s)) return;
        const im = document.createElement('img');
        im.src = s; im.alt = n.getAttribute('alt') || '';
        line().append(im);
        return;
      }
      if (tag === 'PRE') {
        cur = null;
        const p = document.createElement('pre'); p.textContent = n.textContent; dst.append(p); return;
      }
      if (INLINE.has(tag) && !n.querySelector(HAS_BLOCK)) {
        const el = document.createElement(tag);
        const href = tag === 'A' && n.getAttribute('href');
        if (href && /^https?:/i.test(href)) { el.href = href; el.target = '_blank'; el.rel = 'noopener noreferrer'; }
        fill(n, el, false);
        if (el.childNodes.length) line().append(el);
        return;
      }
      if (KEEP.has(tag)) {
        cur = null;
        const el = document.createElement(tag);
        for (const a of ['colspan', 'rowspan']) if (/^\d{1,2}$/.test(n.getAttribute(a) || '')) el.setAttribute(a, n.getAttribute(a));
        fill(n, el, WRAP.has(tag), NOTEXT.has(tag));
        if (el.childNodes.length) dst.append(el);
        return;
      }
      if (tag === 'SPAN' || tag === 'FONT' || INLINE.has(tag)) { n.childNodes.forEach(visit); return; }
      cur = null; n.childNodes.forEach(visit); cur = null;
    };
    src.childNodes.forEach(visit);
  }

  return function clean(root) {
    const out = document.implementation.createHTMLDocument('').createElement('div');
    fill(root, out, true);
    out.querySelectorAll('p').forEach(p => {
      if (p.textContent.trim()) return;
      if (p.querySelector('img,math')) p.className = 'fig'; else p.remove();
    });
    return { html: out.innerHTML, size: out.textContent.length, root: out };
  };
})();
