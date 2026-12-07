// Minimal text extractor for Chrome/Skia PDFs (Jotform prescreen). No outside code.
// pdfText(bytes: Uint8Array, inflate: async (Uint8Array) => Uint8Array) -> array of lines,
// each line = array of {x, s} chunks sorted left to right; caller joins.
async function pdfText(bytes, inflate) {
  const latin = new TextDecoder('latin1').decode(bytes);
  const objs = {};
  const re = /(\d+)\s+0\s+obj\b/g;
  let m;
  const starts = [];
  while ((m = re.exec(latin))) starts.push([+m[1], m.index + m[0].length]);
  for (let i = 0; i < starts.length; i++) {
    const [num, s] = starts[i];
    const e = latin.indexOf('endobj', s);
    const body = latin.slice(s, e);
    const o = { dict: body, stream: null };
    const si = body.indexOf('stream');
    if (si >= 0 && /\/Length/.test(body.slice(0, si))) {
      let ds = s + si + 6;
      if (latin[ds] === '\r') ds++;
      if (latin[ds] === '\n') ds++;
      const lenM = body.slice(0, si).match(/\/Length\s+(\d+)(\s+0\s+R)?/);
      let len;
      if (lenM && !lenM[2]) len = +lenM[1];
      else len = latin.indexOf('endstream', ds) - ds;
      o.dict = body.slice(0, si);
      o.raw = bytes.subarray(ds, ds + len);
    }
    objs[num] = o;
  }
  const getStream = async (n) => {
    const o = objs[n];
    if (!o || !o.raw) return '';
    if (o.text != null) return o.text;
    let b = o.raw;
    if (/\/FlateDecode/.test(o.dict)) b = await inflate(b);
    o.text = new TextDecoder('latin1').decode(b);
    return o.text;
  };
  const hex2 = (h) => { const a = []; for (let i = 0; i + 1 < h.length; i += 2) a.push(parseInt(h.substr(i, 2), 16)); return a; };
  const cmapCache = {};
  const cmap = async (n) => {
    if (cmapCache[n]) return cmapCache[n];
    const t = await getStream(n);
    const map = {}; let bytesPer = 2;
    const cs = t.match(/begincodespacerange\s*<([0-9a-fA-F]+)>/); if (cs) bytesPer = cs[1].length / 2;
    t.replace(/beginbfchar([\s\S]*?)endbfchar/g, (_, blk) => {
      blk.replace(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g, (__, a, b) => { map[parseInt(a, 16)] = uni(b); return ''; });
      return '';
    });
    t.replace(/beginbfrange([\s\S]*?)endbfrange/g, (_, blk) => {
      blk.replace(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(<([0-9a-fA-F]+)>|\[([^\]]*)\])/g, (__, a, b, c, d, arr) => {
        const lo = parseInt(a, 16), hi = parseInt(b, 16);
        if (d) { let base = parseInt(d, 16); for (let k = lo; k <= hi; k++) map[k] = String.fromCodePoint(base + k - lo); }
        else { const items = arr.match(/<([0-9a-fA-F]+)>/g) || []; items.forEach((it, j) => { map[lo + j] = uni(it.slice(1, -1)); }); }
        return '';
      });
      return '';
    });
    return (cmapCache[n] = { map, bytesPer });
  };
  function uni(h) { let s = ''; for (let i = 0; i + 3 < h.length + 1 && i < h.length; i += 4) s += String.fromCharCode(parseInt(h.substr(i, 4), 16)); return s; }
  const ref = (dict, key) => { const r = dict.match(new RegExp('/' + key + '\\s+(\\d+)\\s+0\\s+R')); return r ? +r[1] : null; };
  const dictOf = (txt, key) => { // inline dict after /Key << ... >>
    const i = txt.indexOf('/' + key); if (i < 0) return null;
    let j = txt.indexOf('<<', i); if (j < 0) return null;
    // if a ref comes first, follow it
    const between = txt.slice(i + key.length + 1, j);
    const r = between.match(/^\s*(\d+)\s+0\s+R/);
    if (r) return objs[+r[1]] ? objs[+r[1]].dict : null;
    let depth = 0, k = j;
    for (; k < txt.length; k++) { if (txt.startsWith('<<', k)) { depth++; k++; } else if (txt.startsWith('>>', k)) { depth--; k++; if (!depth) break; } }
    return txt.slice(j, k + 1);
  };
  // pages in order
  const pages = Object.keys(objs).map(Number).filter(n => /\/Type\s*\/Page\b(?!s)/.test(objs[n].dict)).sort((a, b) => a - b);
  // order by Kids if available
  const root = Object.values(objs).find(o => /\/Type\s*\/Pages\b/.test(o.dict) && !/\/Parent/.test(o.dict));
  let order = pages;
  if (root) {
    const flat = [];
    const walk = (d) => { const k = d.match(/\/Kids\s*\[([^\]]*)\]/); if (!k) return; (k[1].match(/(\d+)\s+0\s+R/g) || []).forEach(x => { const n = +x.split(/\s+/)[0]; const o = objs[n]; if (!o) return; if (/\/Type\s*\/Pages\b/.test(o.dict)) walk(o.dict); else flat.push(n); }); };
    walk(root.dict);
    if (flat.length) order = flat;
  }
  const lines = [];
  let pageOffset = 0;
  for (const pn of order) {
    const pd = objs[pn].dict;
    const res = dictOf(pd, 'Resources') || '';
    const fontDict = dictOf(res, 'Font') || '';
    const fonts = {};
    (fontDict.match(/\/([A-Za-z0-9_.+-]+)\s+(\d+)\s+0\s+R/g) || []).forEach(x => { const mm = x.match(/\/([A-Za-z0-9_.+-]+)\s+(\d+)/); const fo = objs[+mm[2]]; const tu = fo && ref(fo.dict, 'ToUnicode'); fonts[mm[1]] = tu; });
    const cRefs = [];
    const cm = pd.match(/\/Contents\s*(\[([^\]]*)\]|(\d+)\s+0\s+R)/);
    if (cm) { if (cm[3]) cRefs.push(+cm[3]); else (cm[2].match(/(\d+)\s+0\s+R/g) || []).forEach(x => cRefs.push(+x.split(/\s+/)[0])); }
    let content = '';
    for (const c of cRefs) content += (await getStream(c)) + '\n';
    // tokenize
    const toks = content.match(/<[0-9a-fA-F\s]*>|\((?:\\.|[^\\)])*\)|\[|\]|\/[^\s/\[\]()<>]+|-?\d*\.?\d+|[A-Za-z'"*]+/g) || [];
    let stack = [], arr = null, font = null, fsize = 10, ctm = [1, 0, 0, 1, 0, 0], tm = [1, 0, 0, 1, 0, 0], tlm = [1, 0, 0, 1, 0, 0];
    const gstack = [];
    const mul = (a, b) => [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3], a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]];
    const chunks = [];
    const emit = async (hexes) => {
      if (!font || !fonts[font]) return;
      const cmp = await cmap(fonts[font]);
      let s = '';
      for (const h of hexes) { const b = hex2(h.replace(/\s/g, '')); for (let i = 0; i + cmp.bytesPer <= b.length; i += cmp.bytesPer) { let code = 0; for (let k = 0; k < cmp.bytesPer; k++) code = code * 256 + b[i + k]; s += cmp.map[code] != null ? cmp.map[code] : ''; } }
      if (!s) return;
      const p = mul(tm, ctm);
      const sz = Math.abs(fsize * Math.hypot(p[0], p[1])) || 10;
      chunks.push({ x: p[4], y: pageOffset - p[5], s, sz });
    };
    for (const t of toks) {
      if (t === '[') { arr = []; continue; }
      if (t === ']') { stack.push(arr); arr = null; continue; }
      if (arr) { arr.push(t); continue; }
      if (/^[A-Za-z'"*]+$/.test(t)) {
        const op = t, a = stack; stack = [];
        if (op === 'q') gstack.push(ctm.slice());
        else if (op === 'Q') ctm = gstack.pop() || [1, 0, 0, 1, 0, 0];
        else if (op === 'cm') ctm = mul(a.slice(-6).map(Number), ctm);
        else if (op === 'BT') { tm = [1, 0, 0, 1, 0, 0]; tlm = tm.slice(); }
        else if (op === 'Tm') { tm = a.slice(-6).map(Number); tlm = tm.slice(); }
        else if (op === 'Td' || op === 'TD') { const [tx, ty] = a.slice(-2).map(Number); tlm = mul([1, 0, 0, 1, tx, ty], tlm); tm = tlm.slice(); }
        else if (op === 'Tf') { font = String(a[a.length - 2] || '').slice(1); fsize = +a[a.length - 1] || 10; }
        else if (op === 'Tj' || op === "'" || op === '"') { const h = a[a.length - 1]; if (h && h[0] === '<') await emit([h.slice(1, -1)]); }
        else if (op === 'TJ') { const ar = a[a.length - 1] || []; await emit(ar.filter(x => x[0] === '<').map(x => x.slice(1, -1))); }
        continue;
      }
      stack.push(t);
    }
    // group by y (Skia flips y: larger y = lower), page coordinates
    let maxY = -1e9;
    chunks.forEach(c => { if (c.y > maxY) maxY = c.y; });
    chunks.sort((a, b) => a.y - b.y || a.x - b.x);
    for (const c of chunks) {
      const L = lines.length && Math.abs(lines[lines.length - 1].y - c.y) < c.sz * 0.6 ? lines[lines.length - 1] : null;
      if (L) L.parts.push(c); else lines.push({ y: c.y, parts: [c] });
    }
    pageOffset = maxY + 2000;
  }
  const wid = (str) => { let w = 0; for (const ch of str) w += /[mwMW]/.test(ch) ? 0.86 : /[A-Z0-9]/.test(ch) ? 0.66 : /[iljI.,;:!|'ft]/.test(ch) ? 0.3 : ch === ' ' ? 0.26 : /[r]/.test(ch) ? 0.36 : 0.53; return w; };
  // merge glyphs into words and columns: returns array of lines, each an array of column strings
  return lines.map(l => {
    l.parts.sort((a, b) => a.x - b.x);
    const cols = []; let cur = '', end = -1e9;
    for (const c of l.parts) {
      const gap = c.x - end;
      if (cur && gap > c.sz * 2.2) { cols.push(cur); cur = ''; }
      else if (cur && gap > c.sz * 0.16) cur += ' ';
      cur += c.s;
      end = c.x + wid(c.s) * c.sz;
    }
    if (cur) cols.push(cur);
    return cols.map(x => x.replace(/\s+/g, ' ').trim());
  });
}

