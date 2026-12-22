/* 선명 꼴라쥬 — 합성 엔진
   모든 크기 값은 캔버스 짧은 변(min(W,H)) 기준 비율이라 미리보기와 4K 저장 결과가 같은 모양이 됩니다. */
'use strict';
const Engine = (() => {

  /* ---------- 난수 · 노이즈 ---------- */
  function rng(seed) {
    let s = (seed >>> 0) || 1;
    return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  }
  function makeNoise(seed) {
    const r = rng(seed * 7919 + 13), p = [...Array(256).keys()];
    for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
    const perm = new Uint8Array(512); for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
    const vals = new Float32Array(256); for (let i = 0; i < 256; i++) vals[i] = r() * 2 - 1;
    const n2 = (x, y) => {
      const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
      const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), X = xi & 255, Y = yi & 255;
      const a = vals[perm[X + perm[Y]]], b = vals[perm[X + 1 + perm[Y]]];
      const c = vals[perm[X + perm[Y + 1]]], d = vals[perm[X + 1 + perm[Y + 1]]];
      return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
    };
    const fbm = (x, y, oct = 4) => {
      let s = 0, a = 0.5, f = 1, t = 0;
      for (let o = 0; o < oct; o++) { s += a * n2(x * f + o * 17.31, y * f + o * 9.17); t += a; a *= 0.5; f *= 2; }
      return s / t;
    };
    return { n2, fbm };
  }

  /* ---------- 캔버스 도우미 ---------- */
  function canvas(w, h) {
    const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
    return c;
  }
  const ctx2d = (c) => c.getContext('2d', { willReadFrequently: false });

  /* ---------- 이미지 분석: 평균색, 밝기, 주인공(얼굴·피부·디테일) 위치 ---------- */
  function analyze(img) {
    const S = 64, w = img.width >= img.height ? S : Math.round(S * img.width / img.height), h = img.width >= img.height ? Math.round(S * img.height / img.width) : S;
    const c = canvas(w, h), x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(img, 0, 0, w, h);
    const d = x.getImageData(0, 0, w, h).data;
    let R = 0, G = 0, B = 0, n = w * h, ew = 0, ex = 0, ey = 0;
    const lum = new Float32Array(n), skinPts = [];
    for (let i = 0; i < n; i++) { const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2]; R += r; G += g; B += b; lum[i] = 0.299 * r + 0.587 * g + 0.114 * b; }
    for (let yy = 1; yy < h - 1; yy++) for (let xx = 1; xx < w - 1; xx++) {
      const i = yy * w + xx, r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2];
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      const center = 1.2 - Math.abs(xx / w - 0.5);
      if (r > 95 && g > 40 && b > 20 && r > g && r > b && r - g > 15 && mx - mn > 15) skinPts.push([xx, yy, center]);
      const upper = 1.6 - yy / h;
      const e = Math.abs(lum[i + 1] - lum[i - 1]) + Math.abs(lum[i + w] - lum[i - w]);
      const we = e * upper * center; ew += we; ex += xx * we; ey += yy * we;
    }
    // 얼굴 찾기: 피부색 점 중 위쪽 30%만 써서 다리·팔보다 머리를 잡음
    let fx = 0.5, fy = 0.4, faceFound = false;
    if (skinPts.length > n * 0.01) {
      skinPts.sort((a, b) => a[1] - b[1]);
      const top = skinPts.slice(0, Math.max(8, Math.round(skinPts.length * 0.3)));
      let sw = 0, sx = 0, sy = 0; for (const [a, b, c] of top) { sw += c; sx += a * c; sy += b * c; }
      fx = sx / sw / w; fy = sy / sw / h + 0.04; faceFound = true;
    } else if (ew > 0) { fx = ex / ew / w; fy = ey / ew / h; }
    const sw = faceFound ? 1 : 0;
    R /= n; G /= n; B /= n;
    const mx = Math.max(R, G, B) / 255, mn = Math.min(R, G, B) / 255, l = (mx + mn) / 2;
    const sat = mx === mn ? 0 : (mx - mn) / (1 - Math.abs(2 * l - 1));
    let hue = 0;
    if (mx !== mn) {
      const r = R / 255, g = G / 255, b = B / 255, dd = mx - mn;
      hue = mx === r ? ((g - b) / dd) % 6 : mx === g ? (b - r) / dd + 2 : (r - g) / dd + 4; hue = (hue * 60 + 360) % 360;
    }
    return { avg: [R, G, B], light: l, sat, hue, focus: { x: clamp(fx, 0.15, 0.85), y: clamp(fy, 0.12, 0.8) }, faceFound };
  }
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  /* 색 흐름 순서: 시원한 색 → 따뜻한 색 → 무채색·어두운 사진은 뒤로 */
  function autoOrder(items) {
    const key = (a) => a.sat < 0.12 || a.light < 0.18 ? 1000 + (1 - a.light) * 100 : (a.hue + 150) % 360 + (1 - a.light) * 30;
    return items.map((it, i) => ({ i, k: key(it.info) })).sort((a, b) => a.k - b.k).map((o) => o.i);
  }

  /* 칸(사각형)에 이미지를 꽉 채워 그리기. 주인공 위치를 칸 가운데로. 반환: 배율 */
  function drawCover(x, img, rx, ry, rw, rh, focus, zoom = 1) {
    const s = Math.max(rw / img.width, rh / img.height) * zoom, dw = img.width * s, dh = img.height * s;
    let dx = rx + rw / 2 - focus.x * dw, dy = ry + rh / 2 - focus.y * dh;
    dx = clamp(dx, rx + rw - dw, rx); dy = clamp(dy, ry + rh - dh, ry);
    x.drawImage(img, dx, dy, dw, dh);
    return s;
  }

  /* ---------- 배치(레이아웃) ---------- */
  function bestCols(W, H, N, aspect) {
    let best = 1, bv = 1e9;
    for (let c = 1; c <= N; c++) {
      const rows = Math.ceil(N / c), v = Math.abs(Math.log((W / c) / (H / rows) / aspect));
      if (v < bv) { bv = v; best = c; }
    }
    return best;
  }
  function stagger(W, H, N, r, aspect) {
    const cols = bestCols(W, H, N, aspect), cells = [];
    const base = Math.floor(N / cols), extra = N % cols;
    let x0 = 0;
    for (let c = 0; c < cols; c++) {
      const cw = c === cols - 1 ? W - x0 : Math.round(W / cols);
      const n = base + (c < extra ? 1 : 0);
      const ws = Array.from({ length: n }, () => 0.75 + r() * 0.5); const tot = ws.reduce((a, b) => a + b, 0);
      let y0 = 0;
      for (let k = 0; k < n; k++) {
        const ch = k === n - 1 ? H - y0 : Math.round(H * ws[k] / tot);
        cells.push({ x: x0, y: y0, w: cw, h: ch }); y0 += ch;
      }
      x0 += cw;
    }
    return cells;
  }
  function strips(W, H, N, cut) {
    const cells = []; let x0 = 0;
    for (let k = 0; k < N; k++) { const w = k === N - 1 ? W - x0 : Math.round(W * (cut[k + 1] - cut[k])); cells.push({ x: x0, y: 0, w, h: H }); x0 += w; }
    return cells;
  }
  function bands(W, H, N, cut) {
    const cells = []; let y0 = 0;
    for (let k = 0; k < N; k++) { const h = k === N - 1 ? H - y0 : Math.round(H * (cut[k + 1] - cut[k])); cells.push({ x: 0, y: y0, w: W, h }); y0 += h; }
    return cells;
  }
  function grid(W, H, N, aspect) {
    const cols = bestCols(W, H, N, aspect), rows = Math.ceil(N / cols), cells = [];
    let k = 0;
    for (let rI = 0; rI < rows; rI++) {
      const inRow = rI === rows - 1 ? N - k : cols, y = Math.round(rI * H / rows), h = Math.round((rI + 1) * H / rows) - y;
      for (let c = 0; c < inRow; c++) { const x = Math.round(c * W / inRow), w = Math.round((c + 1) * W / inRow) - x; cells.push({ x, y, w, h }); k++; }
    }
    return cells;
  }

  /* 가로(16:9)·세로(9:16) 사진이 섞였을 때: 사진마다 자기 비율에 가까운 칸을 주는 배치.
     칸을 가로/세로로 나누는 방법을 여러 가지 만들어 보고, 덜 잘리고 크기가 고른 것을 고름. cells[k]는 k번째 사진의 칸 */
  const aspOf = (it) => it.img.width / it.img.height;
  const isMixed = (items) => { const a = items.map(aspOf); return Math.max(...a) / Math.min(...a) > 1.6; };
  function pack(asp, R, seed, wA = 0.45, wO = 0.08, wB = 0.5) {
    const N = asp.length, r = rng(seed * 31 + 7), idx = asp.map((_, i) => i);
    const build = (ids, side) => {
      if (ids.length === 1) return { k: ids[0], a: asp[ids[0]] };
      const parts = Math.min(ids.length, 2 + Math.floor(r() * r() * 3)), cuts = new Set();
      while (cuts.size < parts - 1) cuts.add(1 + Math.floor(r() * (ids.length - 1)));
      const c = [0, ...[...cuts].sort((a, b) => a - b), ids.length], kids = [];
      for (let i = 0; i < parts; i++) kids.push(build(ids.slice(c[i], c[i + 1]), !side));
      return { side, kids, a: side ? kids.reduce((s, n) => s + n.a, 0) : 1 / kids.reduce((s, n) => s + 1 / n.a, 0) };
    };
    const lay = (n, x, y, w, h, out) => {
      if (!n.kids) { out[n.k] = { x, y, w, h }; return out; }
      const f = n.kids.map((c) => (n.side ? c.a : 1 / c.a)), t = f.reduce((s, v) => s + v, 0);
      n.kids.forEach((c, i) => { const p = f[i] / t; if (n.side) { lay(c, x, y, w * p, h, out); x += w * p; } else { lay(c, x, y, w, h * p, out); y += h * p; } });
      return out;
    };
    let best = null, bv = 1e9;
    for (let t = 0; t < 2500; t++) {
      const ids = idx.slice(), mixUp = t % 2;                 // 절반은 색 흐름 순서 그대로, 절반은 자리를 섞어서 시도
      if (mixUp) for (let i = N - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
      const cells = lay(build(ids, r() < 0.5), 0, 0, R, 1, new Array(N));
      let sum = 0, mx = 0, ar = 0, lo = 1e9, hi = 0;
      cells.forEach((c, k) => { const e = Math.abs(Math.log(c.w / c.h / asp[k])); sum += e; mx = Math.max(mx, e); const s = c.w * c.h; ar += Math.log(s * N / R) ** 2; lo = Math.min(lo, s); hi = Math.max(hi, s); });
      const v = sum / N + mx * 0.5 + Math.sqrt(ar / N) * wA + mixUp * wO + Math.max(0, Math.log(hi / lo / 3)) * wB;  // 가장 큰 칸이 가장 작은 칸의 3배를 넘으면 벌점
      if (v < bv) { bv = v; best = cells; }
    }
    return best;
  }
  function packCells(W, H, items, seed, ratio) {
    return pack(items.map(aspOf), ratio, seed).map((c) => {
      const x = Math.round(c.x / ratio * W), y = Math.round(c.y * H);
      return { x, y, w: Math.round((c.x + c.w) / ratio * W) - x, h: Math.round((c.y + c.h) * H) - y };
    });
  }
  // 한 줄로 나눌 때 비율에 맞춘 경계(0~1). 섞이지 않았으면 똑같이 나눔
  function cutsBy(items, mixed, tall) {
    const f = items.map((it) => (mixed ? Math.pow(aspOf(it), tall ? -0.7 : 0.7) : 1)), t = f.reduce((a, b) => a + b, 0);
    let s = 0; return [0, ...f.map((v) => (s += v) / t)];
  }
  // 화면을 꽉 채우는 바탕 사진: 섞였으면 작품과 방향이 같은 첫 사진 (억지로 키우지 않도록)
  const baseIndex = (items, W, H) => (isMixed(items) ? Math.max(0, items.findIndex((it) => (aspOf(it) >= 1) === (W >= H))) : 0);

  /* ---------- 스타일 20가지 ---------- */
  // kind: 'region' = 경계 지도 방식(번짐·찢김·선 등), 그 밖은 직접 그리기
  const STYLES = [
    { id: 'mist', name: '수채 안개', desc: '경계가 구불구불 녹아들고, 물 머금은 종이처럼 은은한 안개로 번져요.', kind: 'region', layout: 'stagger', warp: .07, feather: .03, bleed: 1, mist: .45, rim: .12, grain: .05, vignette: .2, unify: .07 },
    { id: 'strip', name: '세로 띠 번짐', desc: '사진을 세로 띠로 나란히 놓고 물감 번짐으로 이어요.', kind: 'region', layout: 'strips', warp: .06, feather: .03, bleed: 1, mist: .15, rim: .1, grain: .05, vignette: .22, unify: .07 },
    { id: 'dream', name: '꿈결 페이드', desc: '아주 넓고 부드럽게 겹쳐져 꿈속 장면처럼 이어져요.', kind: 'region', layout: 'stagger', warp: .04, feather: .1, bleed: .3, mist: .2, glow: .25, glowColor: '#fff6ea', grain: .03, vignette: .28, unify: .1 },
    { id: 'torn', name: '찢은 종이', desc: '종이를 손으로 찢어 붙인 듯 흰 결과 그림자가 보여요.', kind: 'region', layout: 'stagger', warp: .025, jag: .006, feather: .0015, torn: 1, grain: .07, vignette: .15, unify: .05 },
    { id: 'ink', name: '먹선', desc: '붓으로 그은 먹선이 사진 사이를 흐르듯 갈라요.', kind: 'region', layout: 'stagger', warp: .06, jag: .002, feather: .0015, ink: .005, grain: .06, vignette: .18, unify: .06 },
    { id: 'magazine', name: '매거진 그리드', desc: '얇은 흰 여백으로 반듯하게 정리한 잡지 화보 느낌이에요.', kind: 'region', layout: 'grid', warp: 0, feather: 0, line: .007, lineColor: '#f6f1e7', grain: .02, unify: .05 },
    { id: 'diagonal', name: '대각선 컷', desc: '사진을 비스듬히 잘라 속도감 있게 이어요.', kind: 'region', layout: 'diag', warp: 0, feather: 0, line: .005, lineColor: '#ffffff', vignette: .15, unify: .05 },
    { id: 'glass', name: '유리 조각', desc: '깨진 유리 조각처럼 각진 면으로 나뉘고 빛이 반짝여요.', kind: 'region', layout: 'voronoi', warp: 0, feather: 0, line: .003, lineColor: '#ffffff', glow: .3, glowColor: '#dfefff', vignette: .2, unify: .05 },
    { id: 'wave', name: '파도 곡선', desc: '부드러운 물결 곡선으로 사진이 흘러가듯 바뀌어요.', kind: 'region', layout: 'wave', warp: 0, feather: .008, line: .003, lineColor: '#ffffff', glow: .12, glowColor: '#ffffff', vignette: .15, unify: .05 },
    { id: 'leak', name: '빛 번짐', desc: '필름에 빛이 샌 것처럼 이음새가 따뜻하게 빛나요.', kind: 'region', layout: 'stagger', warp: .05, feather: .04, bleed: .6, glow: .55, glowColor: '#ffb070', grain: .06, vignette: .25, unify: .08 },
    { id: 'tiles', name: '모자이크 타일', desc: '이음새 부분이 작은 타일 조각으로 부서지며 이어져요.', kind: 'region', layout: 'stagger', warp: .04, feather: .0, tiles: .045, tileSize: .014, vignette: .15, unify: .05 },
    { id: 'duotone', name: '듀오톤', desc: '두 가지 색으로 통일해 포스터처럼 하나의 작품이 돼요.', kind: 'region', layout: 'stagger', warp: .05, feather: .025, bleed: 1, duotone: ['#1d2a4a', '#ffd9b8'], grain: .05, vignette: .12 },
    { id: 'circles', name: '동그라미 창', desc: '흐린 배경 위에 둥근 창으로 사진을 들여다봐요.', kind: 'region', layout: 'circles', warp: 0, feather: 0, line: .006, lineColor: '#ffffff', shadow: .5, vignette: .2, unify: .05 },
    { id: 'double', name: '이중 노출', desc: '사진을 빛으로 겹쳐 한 장면 안에 여러 장면이 스며들어요.', kind: 'double', grain: .05, vignette: .3 },
    { id: 'polaroid', name: '폴라로이드', desc: '흰 테두리 사진을 기울여 흩뿌려 놓아요.', kind: 'polaroid', vignette: .25 },
    { id: 'scrap', name: '스크랩북', desc: '종이 위에 사진을 붙이고 마스킹 테이프로 고정했어요.', kind: 'scrap', grain: .08, vignette: .15 },
    { id: 'film', name: '필름 스트립', desc: '필름 롤의 칸처럼 검은 테두리와 구멍으로 이어요.', kind: 'film', grain: .06, vignette: .1 },
    { id: 'joiner', name: '조이너', desc: '사진을 작은 조각으로 나눠 살짝 기울여 겹쳐 붙여요. 호크니 방식.', kind: 'joiner', grain: .04, vignette: .12 },
    { id: 'arch', name: '아치 갤러리', desc: '미술관 벽에 아치형 액자를 나란히 건 것처럼 보여요.', kind: 'arch', grain: .05, vignette: .18 },
    { id: 'hero', name: '주인공 + 액자', desc: '한 장을 크게 깔고 나머지는 작은 액자로 띄워요.', kind: 'hero', grain: .03, vignette: .3 },
  ];

  /* ---------- 공통 마감 ---------- */
  let grainTile = null;
  function getGrain() {
    if (grainTile) return grainTile;
    const S = 256, c = canvas(S, S), x = c.getContext('2d'), d = x.createImageData(S, S), r = rng(99);
    for (let i = 0; i < S * S; i++) { const v = 128 + (r() - 0.5) * 120; d.data[i * 4] = d.data[i * 4 + 1] = d.data[i * 4 + 2] = v; d.data[i * 4 + 3] = 255; }
    x.putImageData(d, 0, 0); grainTile = c; return c;
  }
  function finish(x, W, H, st, P, avg) {
    const m = Math.min(W, H);
    if (st.unify && P.unify > 0) {
      x.save(); x.globalCompositeOperation = 'soft-light'; x.globalAlpha = Math.min(1, st.unify * P.unify * 3);
      x.fillStyle = `rgb(${avg[0] | 0},${avg[1] | 0},${avg[2] | 0})`; x.fillRect(0, 0, W, H); x.restore();
    }
    if (st.duotone) {
      const id = x.getImageData(0, 0, W, H), d = id.data, a = hex(st.duotone[0]), b = hex(st.duotone[1]);
      for (let i = 0; i < d.length; i += 4) {
        let t = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255; t = t * t * (3 - 2 * t);
        d[i] = a[0] + (b[0] - a[0]) * t; d[i + 1] = a[1] + (b[1] - a[1]) * t; d[i + 2] = a[2] + (b[2] - a[2]) * t;
      }
      x.putImageData(id, 0, 0);
    }
    const g = (st.grain || 0) * P.grain * 2;
    if (g > 0) {
      x.save(); x.globalCompositeOperation = 'overlay'; x.globalAlpha = Math.min(1, g);
      const tile = getGrain(), sc = Math.max(1, m / 1400);
      x.scale(sc, sc); x.fillStyle = x.createPattern(tile, 'repeat'); x.fillRect(0, 0, W / sc, H / sc); x.restore();
    }
    const v = (st.vignette || 0) * P.vignette * 2;
    if (v > 0) {
      x.save(); const rg = x.createRadialGradient(W / 2, H / 2, m * 0.35, W / 2, H / 2, Math.hypot(W, H) * 0.55);
      rg.addColorStop(0, 'rgba(0,0,0,0)'); rg.addColorStop(1, `rgba(0,0,0,${Math.min(0.9, v)})`);
      x.globalCompositeOperation = 'multiply'; x.fillStyle = rg; x.fillRect(0, 0, W, H); x.restore();
    }
  }

  /* ---------- 경계 지도 방식 ---------- */
  function regionCells(st, W, H, N, r, aspect, items, seed, ratio) {
    if (st.layout === 'strips') {
      if (isMixed(items) && H > W) return bands(W, H, N, cutsBy(items, true, true));   // 세로 작품 + 가로 사진: 좁은 세로 띠면 얼굴이 잘려서 가로 띠로
      return strips(W, H, N, cutsBy(items, isMixed(items), false));
    }
    if (isMixed(items)) return packCells(W, H, items, seed, ratio);
    return st.layout === 'grid' ? grid(W, H, N, aspect) : stagger(W, H, N, r, aspect);
  }
  function renderRegion(x, W, H, items, st, P, seed, out, ratio) {
    const mixed = isMixed(items);
    const N = items.length, m = Math.min(W, H), r = rng(seed), nz = makeNoise(seed);
    const aspect = items.reduce((a, it) => a + it.img.width / it.img.height, 0) / N;
    const ds = Math.max(1, Math.round(Math.max(W, H) / 1400)), lw = Math.ceil(W / ds), lh = Math.ceil(H / ds);
    const label = new Int16Array(lw * lh);
    let cells, labelAt;
    const warpA = (st.warp || 0) * P.warp * m * (mixed ? 0.5 : 1), jag = (st.jag || 0) * m, fq = 1 / (m * 0.35), jq = 1 / (m * 0.012);

    if (st.layout === 'diag') {
      const flat = mixed && H > W;                        // 세로 작품 + 가로 사진: 눕힌 대각선
      const ang = (r() < 0.5 ? -1 : 1) * (14 + r() * 10) * Math.PI / 180 + (flat ? Math.PI / 2 : 0), ca = Math.cos(ang), sa = Math.sin(ang);
      const proj = (px, py) => (px - W / 2) * ca + (py - H / 2) * sa;
      const ext = [proj(0, 0), proj(W, 0), proj(0, H), proj(W, H)], lo = Math.min(...ext), hi = Math.max(...ext);
      const cut = cutsBy(items, mixed, flat);
      labelAt = (px, py) => { const t = (proj(px, py) - lo) / (hi - lo); for (let k = 0; k < N - 1; k++) if (t < cut[k + 1]) return k; return N - 1; };
      cells = Array.from({ length: N }, (_, k) => {          // 띠의 가운데를 지나는 사각형(그림 배치용)
        const t = lo + (cut[k] + cut[k + 1]) / 2 * (hi - lo), cx = W / 2 + t * ca, cy = H / 2 + t * sa, bw = (hi - lo) * (cut[k + 1] - cut[k]) * 1.6;
        return { x: clamp(cx - bw, 0, W), y: 0, w: Math.min(W, bw * 2), h: H, cx, cy };
      });
    } else if (st.layout === 'voronoi') {
      cells = isMixed(items) ? packCells(W, H, items, seed, ratio) : stagger(W, H, N, r, aspect);
      const jt = mixed ? 0.16 : 0.4, seeds = cells.map((c) => [c.x + c.w * (0.5 + (r() - 0.5) * jt), c.y + c.h * (0.5 + (r() - 0.5) * jt)]);
      labelAt = (px, py) => { let b = 0, bd = 1e18; for (let k = 0; k < N; k++) { const dx = px - seeds[k][0], dy = py - seeds[k][1], d = dx * dx + dy * dy; if (d < bd) { bd = d; b = k; } } return b; };
    } else if (st.layout === 'wave') {
      const vertical = H >= W, cut = cutsBy(items, mixed, vertical); cells = vertical ? bands(W, H, N, cut) : strips(W, H, N, cut);
      const amp = m * 0.06 * P.warp, ph = Array.from({ length: N }, () => r() * 6.28);
      labelAt = (px, py) => {
        const along = vertical ? py : px, across = vertical ? px : py, L = vertical ? H : W, A = vertical ? W : H;
        for (let k = 0; k < N - 1; k++) { const b = cut[k + 1] * L + amp * Math.sin(across / A * 6.28 * 1.2 + ph[k]); if (along < b) return k; }
        return N - 1;
      };
    } else if (st.layout === 'circles') {
      const cols = bestCols(W, H, N, 1), rows = Math.ceil(N / cols), cw = W / cols, chh = H / rows;
      cells = []; const circ = [];
      for (let k = 0; k < N; k++) {
        const c = k % cols, rr = Math.floor(k / cols), inRow = rr === rows - 1 ? N - rr * cols : cols;
        const cwr = W / inRow, rad = Math.min(cwr, chh) * (0.36 + r() * 0.08);
        const cx = (c + 0.5) * cwr + (r() - 0.5) * cwr * 0.12, cy = (rr + 0.5) * chh + (r() - 0.5) * chh * 0.12;
        circ.push([cx, cy, rad]); cells.push({ x: cx - rad, y: cy - rad, w: rad * 2, h: rad * 2 });
      }
      labelAt = (px, py) => { for (let k = 0; k < N; k++) { const c = circ[k]; if ((px - c[0]) ** 2 + (py - c[1]) ** 2 < c[2] * c[2]) return k; } return -1; };
    } else {
      cells = regionCells(st, W, H, N, r, aspect, items, seed, ratio);
      labelAt = (px, py) => {
        for (let k = 0; k < N; k++) { const c = cells[k]; if (px >= c.x && px < c.x + c.w && py >= c.y && py < c.y + c.h) return k; }
        let b = 0, bd = 1e18;  // 캔버스 밖으로 흔들린 점은 가장 가까운 칸
        for (let k = 0; k < N; k++) { const c = cells[k], dx = Math.max(c.x - px, 0, px - c.x - c.w), dy = Math.max(c.y - py, 0, py - c.y - c.h), d = dx * dx + dy * dy; if (d < bd) { bd = d; b = k; } }
        return b;
      };
    }
    for (let j = 0; j < lh; j++) for (let i = 0; i < lw; i++) {
      let px = i * ds, py = j * ds;
      if (warpA > 0) { px += nz.fbm(px * fq, py * fq, 4) * warpA * 2; py += nz.fbm(px * fq + 50, py * fq + 50, 4) * warpA * 2; }
      if (jag > 0) { px += nz.fbm(px * jq + 9, py * jq, 3) * jag * 2; py += nz.fbm(px * jq, py * jq + 9, 3) * jag * 2; }
      label[j * lw + i] = labelAt(px, py);
    }
    out.cells = cells; out.label = label; out.lw = lw; out.lh = lh; out.ds = ds;

    // 배경: 동그라미 창은 흐린 첫 사진, 나머지는 평균색
    const avg = out.avg;
    if (st.layout === 'circles') {
      x.save(); x.filter = `blur(${m * 0.03}px) brightness(0.55) saturate(1.2)`; drawCover(x, items[0].img, -m * .05, -m * .05, W + m * .1, H + m * .1, items[0].focus); x.restore();
    } else { x.fillStyle = `rgb(${avg[0] | 0},${avg[1] | 0},${avg[2] | 0})`; x.fillRect(0, 0, W, H); }

    const feather = (st.feather || 0) * P.feather * m / ds, bleed = st.bleed || 0;
    const mc = canvas(lw, lh), mx = mc.getContext('2d', { willReadFrequently: true });
    const bc = canvas(lw, lh), bx = bc.getContext('2d', { willReadFrequently: true });
    const layer = canvas(W, H), lx = layer.getContext('2d');
    const bnoise = new Float32Array(lw * lh);
    if (bleed > 0) for (let j = 0; j < lh; j++) for (let i = 0; i < lw; i++) bnoise[j * lw + i] = nz.fbm(i * ds / (m * 0.03), j * ds / (m * 0.03), 3);
    out.scales = [];
    for (let k = 0; k < N; k++) {
      const md = mx.createImageData(lw, lh);
      for (let p = 0; p < lw * lh; p++) md.data[p * 4 + 3] = label[p] === k ? 255 : 0;
      mx.putImageData(md, 0, 0);
      let maskSrc = mc;
      if (feather > 0.3) {
        bx.clearRect(0, 0, lw, lh); bx.filter = `blur(${feather}px)`; bx.drawImage(mc, 0, 0); bx.filter = 'none';
        if (bleed > 0) {
          const bd = bx.getImageData(0, 0, lw, lh), a = bd.data, cst = 1 + bleed * 0.6;
          for (let p = 0; p < lw * lh; p++) {
            const v = a[p * 4 + 3] / 255; if (v <= 0 || v >= 1) continue;
            const nn = bnoise[p] * bleed;
            a[p * 4 + 3] = clamp(((v - 0.5) * (cst + nn * 1.5) + 0.5 + nn * 0.35) * 255, 0, 255);
          }
          bx.putImageData(bd, 0, 0);
        }
        maskSrc = bc;
      }
      const c = cells[k], it = items[k], pad = feather * ds * 2 + warpA * 2;
      lx.globalCompositeOperation = 'source-over'; lx.clearRect(0, 0, W, H);
      let rx = c.x - pad, ry = c.y - pad, rw = c.w + pad * 2, rh = c.h + pad * 2;
      if (st.layout === 'diag') { rx = c.x; ry = c.y; rw = c.w; rh = c.h; }
      if (mixed && st.layout !== 'circles') {               // 섞였을 때: 실제로 보이는 모양에 딱 맞춰 그려서 덜 확대·덜 잘림
        let x0 = lw, x1 = -1, y0 = lh, y1 = -1;
        for (let j = 0; j < lh; j++) for (let i = 0; i < lw; i++) if (label[j * lw + i] === k) { if (i < x0) x0 = i; if (i > x1) x1 = i; if (j < y0) y0 = j; if (j > y1) y1 = j; }
        const f = feather * ds * 2;
        if (x1 >= 0) { rx = Math.max(0, x0 * ds - f); ry = Math.max(0, y0 * ds - f); rw = Math.min(W, (x1 + 1) * ds + f) - rx; rh = Math.min(H, (y1 + 1) * ds + f) - ry; }
      } else if (st.layout === 'voronoi') { rx = c.x - c.w * 0.45; ry = c.y - c.h * 0.45; rw = c.w * 1.9; rh = c.h * 1.9; }
      out.scales[k] = drawCover(lx, it.img, rx, ry, rw, rh, it.focus, it.zoom || 1);
      lx.globalCompositeOperation = 'destination-in'; lx.imageSmoothingQuality = 'high'; lx.drawImage(maskSrc, 0, 0, W, H);
      x.drawImage(layer, 0, 0);
    }

    // 이음새 지도
    const seam = new Uint8ClampedArray(lw * lh);
    for (let j = 0; j < lh; j++) for (let i = 0; i < lw; i++) {
      const p = j * lw + i, l = label[p];
      if ((i < lw - 1 && label[p + 1] !== l) || (j < lh - 1 && label[p + lw] !== l)) seam[p] = 255;
    }
    const seamCanvas = (blurPx, gain) => {
      const c = canvas(lw, lh), cx = c.getContext('2d', { willReadFrequently: true }), d = cx.createImageData(lw, lh);
      for (let p = 0; p < lw * lh; p++) { d.data[p * 4] = d.data[p * 4 + 1] = d.data[p * 4 + 2] = 255; d.data[p * 4 + 3] = seam[p]; }
      cx.putImageData(d, 0, 0);
      if (blurPx <= 0) return c;
      const c2 = canvas(lw, lh), c2x = c2.getContext('2d', { willReadFrequently: true }); c2x.filter = `blur(${blurPx}px)`; c2x.drawImage(c, 0, 0); c2x.filter = 'none';
      if (gain && gain !== 1) { const dd = c2x.getImageData(0, 0, lw, lh); for (let p = 0; p < lw * lh; p++) dd.data[p * 4 + 3] = Math.min(255, dd.data[p * 4 + 3] * gain); c2x.putImageData(dd, 0, 0); }
      return c2;
    };
    const paint = (maskC, color, alpha, op = 'source-over', blurFull = 0, offset = [0, 0]) => {
      if (alpha <= 0) return;
      lx.globalCompositeOperation = 'source-over'; lx.clearRect(0, 0, W, H);
      lx.filter = blurFull > 0 ? `blur(${blurFull}px)` : 'none'; lx.drawImage(maskC, offset[0], offset[1], W, H); lx.filter = 'none';
      lx.globalCompositeOperation = 'source-in'; lx.fillStyle = color; lx.fillRect(0, 0, W, H);
      x.save(); x.globalCompositeOperation = op; x.globalAlpha = Math.min(1, alpha); x.drawImage(layer, 0, 0); x.restore();
    };
    const E = P.effect;
    if (st.mist) paint(seamCanvas(Math.max(1, (st.feather || .02) * P.feather * m / ds * 1.6), 3), '#f6f0e4', st.mist * E);
    if (st.rim) paint(seamCanvas(Math.max(0.6, m * 0.004 / ds), 2.5), '#3a2a1e', st.rim * E, 'multiply');
    if (st.glow) paint(seamCanvas(Math.max(1, m * 0.025 / ds), 3), st.glowColor || '#fff', st.glow * E, 'screen');
    if (st.ink) {
      const w = st.ink * m / ds;
      paint(seamCanvas(Math.max(0.8, w * 0.7), 9), '#120d0a', Math.min(1, 0.95 * E));
      paint(seamCanvas(Math.max(1, w * 2.5), 2), '#2a1d14', 0.35 * E, 'multiply');
    }
    if (st.line) paint(seamCanvas(Math.max(0.5, st.line * m / ds * 0.5), 6 * Math.max(0.3, E)), st.lineColor || '#fff', 1);
    if (st.torn) {
      paint(seamCanvas(Math.max(1, m * 0.012 / ds), 2), '#000', 0.45 * E, 'multiply', 0, [m * 0.004, m * 0.006]);
      paint(seamCanvas(Math.max(0.6, m * 0.003 / ds), 5), '#fbf8f2', 1);
    }
    if (st.shadow) paint(seamCanvas(Math.max(1, m * 0.02 / ds), 1.5), '#000', st.shadow * E, 'multiply', 0, [0, m * 0.006]);
    if (st.tiles) {
      const zone = seamCanvas(Math.max(1, st.tiles * P.feather * m / ds), 3), ts = Math.max(3, Math.round(st.tileSize * m));
      const small = canvas(Math.ceil(W / ts), Math.ceil(H / ts)), sx = small.getContext('2d'); sx.drawImage(x.canvas, 0, 0, small.width, small.height);
      lx.globalCompositeOperation = 'source-over'; lx.clearRect(0, 0, W, H); lx.imageSmoothingEnabled = false; lx.drawImage(small, 0, 0, W, H); lx.imageSmoothingEnabled = true;
      // 타일 줄눈
      lx.strokeStyle = 'rgba(20,16,12,0.35)'; lx.lineWidth = Math.max(1, ts * 0.12); lx.beginPath();
      for (let gx = 0; gx <= W; gx += ts) { lx.moveTo(gx, 0); lx.lineTo(gx, H); }
      for (let gy = 0; gy <= H; gy += ts) { lx.moveTo(0, gy); lx.lineTo(W, gy); } lx.stroke();
      lx.globalCompositeOperation = 'destination-in'; lx.drawImage(zone, 0, 0, W, H);
      x.drawImage(layer, 0, 0);
    }
  }

  /* ---------- 직접 그리기 스타일 ---------- */
  function shadowed(x, m, fn, s = 0.02, a = 0.45) {
    x.save(); x.shadowColor = `rgba(0,0,0,${a})`; x.shadowBlur = m * s; x.shadowOffsetY = m * s * 0.4; fn(); x.restore();
  }
  function bgBlur(x, W, H, it, m, filter) {
    x.save(); x.filter = filter; drawCover(x, it.img, -m * .06, -m * .06, W + m * .12, H + m * .12, it.focus); x.restore();
  }
  function paperBg(x, W, H, color) { x.fillStyle = color; x.fillRect(0, 0, W, H); }

  function scatterSlots(cells, r, scaleUp) {
    return cells.map((c) => {
      const w = c.w * scaleUp, h = c.h * scaleUp;
      return { cx: c.x + c.w / 2 + (r() - 0.5) * c.w * 0.18, cy: c.y + c.h / 2 + (r() - 0.5) * c.h * 0.18, w, h, rot: (r() - 0.5) * 0.28 };
    });
  }
  // 카드 모양을 사진 비율에 맞춰 칸 안에 넣기 (세로 사진은 세로 카드, 가로 사진은 가로 카드)
  function fitCard(s, it, border, bottomExtra) {
    const a = it.img.width / it.img.height, boxW = s.w, boxH = s.h;
    let w = boxW, h = w * ((1 - 2 * border) / a + 2 * border) / (1 - bottomExtra);
    if (h > boxH) { const k = boxH / h; w *= k; h = boxH; }
    s.w = w; s.h = h;
  }
  function drawCard(x, it, s, border, bottomExtra, m, out, k) {
    x.save(); x.translate(s.cx, s.cy); x.rotate(s.rot);
    const bw = s.w * border, iw = s.w - bw * 2, ih = s.h - bw * 2 - s.h * bottomExtra;
    shadowed(x, m, () => { x.fillStyle = '#fbfaf6'; x.fillRect(-s.w / 2, -s.h / 2, s.w, s.h); }, 0.02, 0.5);
    x.beginPath(); x.rect(-s.w / 2 + bw, -s.h / 2 + bw, iw, ih); x.clip();
    out.scales[k] = drawCover(x, it.img, -s.w / 2 + bw, -s.h / 2 + bw, iw, ih, it.focus, it.zoom || 1);
    x.restore();
    out.cells[k] = { x: s.cx - s.w / 2, y: s.cy - s.h / 2, w: s.w, h: s.h };
  }

  function renderDirect(x, W, H, items, st, P, seed, out, ratio) {
    const mixed = isMixed(items);
    const N = items.length, m = Math.min(W, H), r = rng(seed);
    const aspect = items.reduce((a, it) => a + it.img.width / it.img.height, 0) / N;
    const gridCells = () => (mixed ? packCells(W, H, items, seed, ratio) : grid(W, H, N, aspect));
    out.cells = []; out.scales = [];
    switch (st.kind) {
      case 'double': {
        const b0 = baseIndex(items, W, H), it0 = items[b0];
        out.scales[b0] = drawCover(x, it0.img, 0, 0, W, H, it0.focus, it0.zoom || 1); out.cells[b0] = { x: 0, y: 0, w: W, h: H };
        const lay = canvas(W, H), lx = lay.getContext('2d');
        for (let k = 0; k < N; k++) {
          if (k === b0) continue;
          lx.globalCompositeOperation = 'source-over'; lx.clearRect(0, 0, W, H);
          let cw = W * (0.55 + r() * 0.3), ch = H * (0.55 + r() * 0.3);
          if (mixed) { const a = aspOf(items[k]); if (cw / ch > a) cw = Math.max(cw * 0.5, ch * a); else ch = Math.max(ch * 0.5, cw / a); }
          const cx = r() * (W - cw), cy = r() * (H - ch);
          out.scales[k] = drawCover(lx, items[k].img, cx, cy, cw, ch, items[k].focus, items[k].zoom || 1);
          out.cells[k] = { x: cx, y: cy, w: cw, h: ch };
          const g = lx.createRadialGradient(cx + cw / 2, cy + ch / 2, Math.min(cw, ch) * 0.15, cx + cw / 2, cy + ch / 2, Math.max(cw, ch) * 0.62);
          g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
          lx.globalCompositeOperation = 'destination-in'; lx.fillStyle = g; lx.fillRect(0, 0, W, H);
          x.save(); x.globalCompositeOperation = 'screen'; x.globalAlpha = Math.min(0.85, 0.5 * P.effect); x.drawImage(lay, 0, 0); x.restore();
        }
        { const t = canvas(W, H), tx = t.getContext('2d'); tx.filter = 'contrast(1.25) saturate(1.1)'; tx.drawImage(x.canvas, 0, 0); x.clearRect(0, 0, W, H); x.drawImage(t, 0, 0); }
        break;
      }
      case 'polaroid': {
        bgBlur(x, W, H, items[0], m, `blur(${m * 0.035}px) brightness(0.5) saturate(1.1)`);
        const slots = scatterSlots(gridCells(), r, mixed ? 1.06 : 1.15);
        slots.forEach((s, k) => fitCard(s, items[k], 0.05, 0.12));
        slots.forEach((s, k) => drawCard(x, items[k], s, 0.05, 0.12, m, out, k));
        break;
      }
      case 'scrap': {
        paperBg(x, W, H, '#efe6d6');
        x.save(); x.globalAlpha = 0.25; x.strokeStyle = '#b9a98f'; x.lineWidth = Math.max(1, m * 0.0012);
        for (let gy = m * 0.04; gy < H; gy += m * 0.04) { x.beginPath(); x.moveTo(0, gy); x.lineTo(W, gy); x.stroke(); } x.restore();
        const slots = scatterSlots(gridCells(), r, mixed ? 0.97 : 1.0);
        slots.forEach((s, k) => fitCard(s, items[k], 0.025, 0));
        slots.forEach((s, k) => {
          s.rot *= 0.7; drawCard(x, items[k], s, 0.025, 0, m, out, k);
          x.save(); x.translate(s.cx, s.cy - s.h / 2); x.rotate(s.rot + (r() - 0.5) * 0.4);
          x.fillStyle = ['rgba(240,200,160,0.75)', 'rgba(190,220,210,0.75)', 'rgba(230,190,210,0.75)'][k % 3];
          x.fillRect(-s.w * 0.18, -m * 0.018, s.w * 0.36, m * 0.036); x.restore();
        });
        break;
      }
      case 'film': {
        paperBg(x, W, H, '#0d0d0f');
        const cells = gridCells(), gap = m * 0.03, hole = m * 0.012;
        cells.forEach((c, k) => {
          const ix = c.x + gap, iy = c.y + gap * 1.4, iw = c.w - gap * 2, ih = c.h - gap * 2.8;
          x.save(); x.beginPath(); x.roundRect ? x.roundRect(ix, iy, iw, ih, m * 0.006) : x.rect(ix, iy, iw, ih); x.clip();
          out.scales[k] = drawCover(x, items[k].img, ix, iy, iw, ih, items[k].focus, items[k].zoom || 1); x.restore();
          out.cells[k] = { x: ix, y: iy, w: iw, h: ih };
          x.fillStyle = '#e9e4d8';
          for (let hx = c.x + hole; hx < c.x + c.w - hole; hx += hole * 2.4) {
            x.fillRect(hx, c.y + gap * 0.35, hole * 1.2, hole * 0.9); x.fillRect(hx, c.y + c.h - gap * 0.35 - hole * 0.9, hole * 1.2, hole * 0.9);
          }
          x.fillStyle = '#d98a2b'; x.font = `${Math.round(m * 0.014)}px monospace`; x.fillText(`${k + 1}A`, c.x + gap, c.y + c.h - gap * 0.55);
        });
        break;
      }
      case 'joiner': {
        paperBg(x, W, H, '#f4f1ea');
        const cells = isMixed(items) ? packCells(W, H, items, seed, ratio) : stagger(W, H, N, r, aspect), base = canvas(W, H), bx = base.getContext('2d');
        cells.forEach((c, k) => { out.scales[k] = drawCover(bx, items[k].img, c.x, c.y, c.w, c.h, items[k].focus, items[k].zoom || 1); out.cells[k] = c; });
        const t = m / (3.6 + 1.4 * P.effect), tiles = [];
        for (let ty = -t * 0.3; ty < H; ty += t * 0.86) for (let tx = -t * 0.3; tx < W; tx += t * 0.86) tiles.push([tx, ty]);
        tiles.sort(() => r() - 0.5);
        for (const [tx, ty] of tiles) {
          const rot = (r() - 0.5) * 0.09, ox = (r() - 0.5) * t * 0.05, oy = (r() - 0.5) * t * 0.05, bd = t * 0.035;
          x.save(); x.translate(tx + t / 2, ty + t / 2); x.rotate(rot);
          shadowed(x, m, () => { x.fillStyle = '#fbfaf6'; x.fillRect(-t / 2 - bd, -t / 2 - bd, t + bd * 2, t + bd * 2); }, 0.008, 0.35);
          x.beginPath(); x.rect(-t / 2, -t / 2, t, t); x.clip();
          x.rotate(-rot); x.drawImage(base, -(tx + t / 2) + ox, -(ty + t / 2) + oy); x.restore();
        }
        break;
      }
      case 'arch': {
        paperBg(x, W, H, '#ece4d6');
        const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, 'rgba(255,255,255,0.25)'); g.addColorStop(1, 'rgba(0,0,0,0.12)'); x.fillStyle = g; x.fillRect(0, 0, W, H);
        const cells = gridCells();
        cells.forEach((c, k) => {
          const px = c.w * 0.12, py = c.h * 0.08, ax = c.x + px, ay = c.y + py, aw = c.w - px * 2, ah = c.h - py * 2, rad = aw / 2, ry = Math.min(rad, ah * 0.5);  // 가로로 긴 칸은 납작한 아치
          const path = () => { x.beginPath(); x.moveTo(ax, ay + ah); x.lineTo(ax, ay + ry); x.ellipse(ax + rad, ay + ry, rad, ry, 0, Math.PI, 0); x.lineTo(ax + aw, ay + ah); x.closePath(); };
          shadowed(x, m, () => { path(); x.fillStyle = '#c9b98f'; x.fill(); }, 0.025, 0.4);
          x.save(); path(); x.clip(); out.scales[k] = drawCover(x, items[k].img, ax, ay, aw, ah, items[k].focus, items[k].zoom || 1); x.restore();
          path(); x.lineWidth = m * 0.006; x.strokeStyle = '#b8a06a'; x.stroke();
          out.cells[k] = { x: ax, y: ay, w: aw, h: ah };
        });
        break;
      }
      case 'hero': {
        const b0 = baseIndex(items, W, H), it0 = items[b0];
        out.scales[b0] = drawCover(x, it0.img, 0, 0, W, H, it0.focus, it0.zoom || 1); out.cells[b0] = { x: 0, y: 0, w: W, h: H };
        const rest = items.map((it, k) => ({ it, k })).filter((o) => o.k !== b0), n = rest.length; if (!n) break;
        const vertical = H > W, pad = m * 0.03;
        const g = vertical ? x.createLinearGradient(0, H * 0.55, 0, H) : x.createLinearGradient(0, H * 0.5, 0, H);
        g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.55)'); x.fillStyle = g; x.fillRect(0, 0, W, H);
        const asps = rest.map((o) => (mixed ? aspOf(o.it) : aspect)), sumA = asps.reduce((a, b) => a + b, 0);  // 높이는 같게, 폭은 사진 비율대로
        const slotH = Math.min((W - pad * (n + 1)) / sumA, H * (vertical ? 0.2 : 0.32)), total = slotH * sumA + pad * (n - 1), y0 = H - pad * 1.4 - slotH;
        let sx = (W - total) / 2;
        rest.forEach((o, i) => { const sw = slotH * asps[i]; drawCard(x, o.it, { cx: sx + sw / 2, cy: y0 + slotH / 2, w: sw, h: slotH, rot: (r() - 0.5) * 0.06 }, 0.04, 0, m, out, o.k); sx += sw + pad; });
        break;
      }
    }
  }

  /* ---------- 공개 함수 ---------- */
  // items: [{img, focus, zoom, info}], P: 사용자 조절값(1 = 기본)
  // ratio: 작품의 정확한 가로/세로 비율. 미리보기와 저장본의 배치가 똑같도록 항상 같은 값을 넘김
  function render(target, W, H, items, styleId, P, seed, ratio = W / H) {
    const st = STYLES.find((s) => s.id === styleId) || STYLES[0];
    const x = target.getContext('2d');
    x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.globalCompositeOperation = 'source-over'; x.globalAlpha = 1; x.filter = 'none'; x.clearRect(0, 0, W, H); x.restore();
    const avg = [0, 1, 2].map((c) => items.reduce((a, it) => a + it.info.avg[c], 0) / items.length);
    const out = { avg };
    if (st.kind === 'region') renderRegion(x, W, H, items, st, P, seed, out, ratio); else renderDirect(x, W, H, items, st, P, seed, out, ratio);
    finish(x, W, H, st, P, avg);
    return out;  // cells(칸 위치), scales(사진별 배율) — 화면에서 칸 선택·확대 경고에 사용
  }

  return { STYLES, analyze, autoOrder, render, rng, pack };
})();
if (typeof module !== 'undefined') module.exports = Engine;
