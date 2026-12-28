// 弹窗与阅读页共用的设置
const DEFAULTS = { paper: 'dowling', motif: 'plum', ink: 60, grain: 65, font: 'song', size: 20, lead: 1.8, spread: 'auto', indent: true, flip: true, zoom: 100, eye: false, warm: 40, rest: true };
const PAPERS = { dowling: ['#f6f1e6', 'dowling'], cotton: ['#faf6ed', 'cotton'], xuan: ['#f2eada', 'xuan'], wood: ['#e9dabd', 'wood'], white: ['#f8f8f6', 'dowling'], night: ['#24211c', 'dowling'] };
const Prefs = {
  load() {
    const p = { ...DEFAULTS };
    try { Object.assign(p, JSON.parse(localStorage.getItem('prefs') || '{}')); } catch {}
    // 旧版的牛皮纸、新闻纸已移除，换成最接近的纸
    p.paper = { kraft: 'wood', news: 'cotton' }[p.paper] || p.paper;
    if (!PAPERS[p.paper]) p.paper = DEFAULTS.paper;
    return p;
  },
  save(p) { localStorage.setItem('prefs', JSON.stringify(p)); },
  // 护眼层的颜色：减少蓝光，同时略微降低亮度
  eyeColor(warm) { const k = warm / 100; return `rgb(${Math.round(250 - 22 * k)},${Math.round(243 - 42 * k)},${Math.round(230 - 95 * k)})`; },
};
