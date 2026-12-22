/* 선명 꼴라쥬 — 화면과 동작 */
'use strict';
(() => {
  const $ = (s) => document.querySelector(s);
  const SIZES = [
    ['h4k', '가로 4K', 3840, 2160], ['v4k', '세로 4K', 2160, 3840], ['h5k', '가로 5K', 5120, 2880], ['v5k', '세로 5K', 2880, 5120],
    ['fhd', '가로 FHD', 1920, 1080], ['vfhd', '세로 FHD', 1080, 1920], ['ebook', '이북 3:4', 2400, 3200], ['uw', '울트라와이드', 5120, 2160],
    ['custom', '직접 입력', 0, 0],
  ];
  const SLIDERS = [
    ['feather', '번짐 폭', 0, 3], ['warp', '경계 흔들림', 0, 3], ['effect', '효과 강도', 0, 2.5],
    ['grain', '종이 질감', 0, 3], ['vignette', '가장자리 어둡게', 0, 3], ['unify', '색감 맞추기', 0, 3],
  ];
  const DEF_P = { feather: 1, warp: 1, effect: 1, grain: 1, vignette: 1, unify: 1 };
  const MAX_UP = 1.5;  // 이 배율을 넘으면 경고

  const S = {
    photos: [],            // {id, name, w, h, bmp, url, info, focus, zoom, hash, driveId}
    styleId: 'mist', size: 'v4k', customW: 3000, customH: 2000, P: { ...DEF_P }, seed: 1234,
    fmt: 'jpg', quality: 92, toDrive: true, sel: -1, lastOut: null, previewScale: 1,
    works: [], workId: null,
    // 정창실·모아모아·프롬프트 스튜디오와 같은 클라이언트 ID (https://duulnet-dev.github.io 에서 동작)
    clientId: localStorage.getItem('collage-clientId') || (location.hostname === 'duulnet-dev.github.io' ? '479052168598-ma64d5d88lfq4rcjdci3j5pi0gajigp5.apps.googleusercontent.com' : ''),
  };

  /* ---------- 공통 ---------- */
  const toast = (msg, ms = 2600) => { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), ms); };
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const outSize = () => { const s = SIZES.find((z) => z[0] === S.size); return s[0] === 'custom' ? [S.customW, S.customH] : [s[2], s[3]]; };
  const outRatio = () => { const [w, h] = outSize(); return w / h; };
  const styleOf = (id) => Engine.STYLES.find((s) => s.id === id) || Engine.STYLES[0];
  async function sha(blob) {
    if (!crypto.subtle) return uid();
    const h = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
    return [...new Uint8Array(h)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  const items = () => S.photos.map((p) => ({ img: p.bmp, info: p.info, focus: p.focus, zoom: p.zoom }));

  /* ---------- 사진 추가 ---------- */
  async function addFiles(files) {
    const list = [...files].filter((f) => f.type.startsWith('image/'));
    if (!list.length) return;
    toast(`${list.length}장 불러오는 중…`);
    for (const f of list) {
      try {
        const hash = await sha(f);
        if (S.photos.some((p) => p.hash === hash)) continue;
        const rec = { id: hash, name: f.name, blob: f, hash, added: Date.now() };
        await Store.putImage(rec);
        await loadPhoto(rec);
      } catch (e) { console.error(e); toast(`${f.name}을(를) 열지 못했어요`); }
    }
    afterPhotosChanged(true);
  }
  async function loadPhoto(rec, extra = {}) {
    const bmp = await createImageBitmap(rec.blob);
    const info = Engine.analyze(bmp);
    const p = { id: rec.id, name: rec.name, w: bmp.width, h: bmp.height, bmp, url: URL.createObjectURL(rec.blob), info, focus: extra.focus || { ...info.focus }, zoom: extra.zoom || 1, hash: rec.hash, driveId: rec.driveId || null };
    S.photos.push(p); return p;
  }
  function afterPhotosChanged(autoOrderNew) {
    if (autoOrderNew && S.photos.length > 1 && localStorage.getItem('collage-autoOrder') !== '0') applyAutoOrder(false);
    renderPhotoList(); scheduleRender(); scheduleThumbs(); saveSession();
  }
  function applyAutoOrder(say = true) {
    const ord = Engine.autoOrder(items()); S.photos = ord.map((i) => S.photos[i]); S.sel = -1;
    if (say) { renderPhotoList(); scheduleRender(); scheduleThumbs(); saveSession(); toast('색 흐름에 맞춰 순서를 바꿨어요'); }
  }

  /* ---------- 사진 목록 ---------- */
  function renderPhotoList() {
    const ol = $('#photoList'); ol.innerHTML = '';
    $('#photoCount').textContent = `${S.photos.length}장`;
    const [W] = outSize(), k = S.lastOut ? W / S.previewW : 1;
    S.photos.forEach((p, i) => {
      const li = document.createElement('li'); li.draggable = true; li.dataset.i = i; if (i === S.sel) li.classList.add('sel');
      const sc = S.lastOut?.scales?.[i] ? S.lastOut.scales[i] * k : null;
      const up = sc && sc > 1.001;
      const subTxt = sc ? (up ? `${sc.toFixed(2)}배 확대${sc > MAX_UP ? ' · 흐릴 수 있음' : ''}` : `${sc.toFixed(2)}배로 줄여 씀`) : `${p.w}×${p.h}`;
      li.innerHTML = `<img alt=""><div class="meta"><div class="name"></div><div class="sub ${up ? 'warn' : ''}"></div><div class="sub">${p.w}×${p.h}${p.info.faceFound ? ' · 인물 인식' : ''}</div></div>
        <div class="btns"><button aria-label="위로">▲</button><button aria-label="아래로">▼</button><button aria-label="빼기">✕</button></div>`;
      li.querySelector('img').src = p.url; li.querySelector('.name').textContent = p.name; li.querySelector('.sub').textContent = subTxt;
      const [bu, bd, bx] = li.querySelectorAll('button');
      bu.onclick = (e) => { e.stopPropagation(); move(i, i - 1); };
      bd.onclick = (e) => { e.stopPropagation(); move(i, i + 1); };
      bx.onclick = (e) => { e.stopPropagation(); removePhoto(i); };
      li.onclick = () => select(i);
      li.ondragstart = (e) => { e.dataTransfer.setData('text/plain', i); li.classList.add('drag'); };
      li.ondragend = () => li.classList.remove('drag');
      li.ondragover = (e) => e.preventDefault();
      li.ondrop = (e) => { e.preventDefault(); e.stopPropagation(); const from = +e.dataTransfer.getData('text/plain'); if (!isNaN(from)) move(from, i); };
      ol.appendChild(li);
    });
    $('#empty').style.display = S.photos.length >= 2 ? 'none' : '';
    $('#preview').style.display = S.photos.length >= 2 ? 'block' : 'none';
  }
  function move(a, b) {
    if (b < 0 || b >= S.photos.length || a === b) return;
    const [p] = S.photos.splice(a, 1); S.photos.splice(b, 0, p); S.sel = b;
    renderPhotoList(); scheduleRender(); scheduleThumbs(); saveSession();
  }
  function removePhoto(i) {
    const [p] = S.photos.splice(i, 1); URL.revokeObjectURL(p.url); S.sel = -1;
    renderPhotoList(); scheduleRender(); scheduleThumbs(); saveSession(); updateSel();
  }

  /* ---------- 미리보기 그리기 ---------- */
  let renderT = 0, rendering = false, again = false;
  function scheduleRender(delay = 40) { clearTimeout(renderT); renderT = setTimeout(renderPreview, delay); }
  function renderPreview() {
    if (S.photos.length < 2) { renderPhotoList(); return; }
    if (rendering) { again = true; return; }
    rendering = true; $('#busy').hidden = false;
    requestAnimationFrame(() => setTimeout(() => {
      try {
        const [W, H] = outSize(), stage = $('#stage').getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
        const fit = Math.min((stage.width - 24) / W, (stage.height - 24) / H);
        const pw = Math.max(200, Math.min(1600, Math.round(W * fit * dpr))), ph = Math.round(pw * H / W);
        const c = $('#preview'); c.width = pw; c.height = ph;
        c.style.width = Math.round(W * fit) + 'px'; c.style.height = Math.round(H * fit) + 'px';
        S.previewW = pw;
        S.lastOut = Engine.render(c, pw, ph, items(), S.styleId, S.P, S.seed, outRatio());
        if (S.sel >= 0) drawSelection();
        updateSaveInfo(); renderPhotoList();
      } catch (e) { console.error(e); toast('그리기 중 문제가 생겼어요: ' + e.message, 5000); }
      rendering = false; $('#busy').hidden = true;
      if (again) { again = false; scheduleRender(0); }
    }, 0));
  }
  function drawSelection() {
    const c = $('#preview'), x = c.getContext('2d'), cell = S.lastOut?.cells?.[S.sel]; if (!cell) return;
    x.save(); x.strokeStyle = '#c4b5fd'; x.lineWidth = Math.max(2, c.width / 400); x.setLineDash([x.lineWidth * 4, x.lineWidth * 3]);
    x.strokeRect(cell.x + x.lineWidth, cell.y + x.lineWidth, cell.w - x.lineWidth * 2, cell.h - x.lineWidth * 2); x.restore();
  }
  function updateSaveInfo() {
    const [W, H] = outSize(), k = W / S.previewW, sc = (S.lastOut?.scales || []).map((s) => s * k).filter(Boolean);
    const maxUp = sc.length ? Math.max(...sc) : 0;
    const label = SIZES.find((z) => z[0] === S.size)[1];
    $('#saveBtn').textContent = `${S.size === 'custom' ? `${W}×${H}` : label}로 저장하기`;
    const est = S.fmt === 'png' ? W * H * 3 * 0.5 : W * H * (0.12 + (S.quality - 70) / 30 * 0.45);
    let t = `${W}×${H} · ${S.fmt.toUpperCase()} · 예상 약 ${(est / 1048576).toFixed(1)}MB`;
    t += maxUp <= 1.001 ? ' · 업스케일 없음 (원본을 줄여서만 사용)' : ` · 가장 많이 키운 사진 ${maxUp.toFixed(2)}배${maxUp > MAX_UP ? ' (흐릴 수 있어요. 사진을 더 넣거나 더 작은 크기를 골라 보세요)' : ''}`;
    $('#saveInfo').textContent = t;
  }

  /* ---------- 미리보기에서 사진 선택 · 위치 옮기기 · 확대 ---------- */
  const canvasPt = (e) => { const c = $('#preview'), r = c.getBoundingClientRect(); return [(e.clientX - r.left) * c.width / r.width, (e.clientY - r.top) * c.height / r.height]; };
  function hitCell(px, py) {
    const o = S.lastOut; if (!o) return -1;
    if (o.label) { const i = Math.min(o.lw - 1, Math.floor(px / o.ds)), j = Math.min(o.lh - 1, Math.floor(py / o.ds)); const l = o.label[j * o.lw + i]; if (l >= 0) return l; }
    for (let k = o.cells.length - 1; k >= 0; k--) { const c = o.cells[k]; if (c && px >= c.x && px <= c.x + c.w && py >= c.y && py <= c.y + c.h) return k; }
    return -1;
  }
  function select(i) { S.sel = i; updateSel(); renderPhotoList(); scheduleRender(0); }
  function updateSel() {
    const p = S.photos[S.sel]; $('#selBar').hidden = !p;
    if (p) { $('#selName').textContent = p.name; $('#selZoom').value = p.zoom; }
  }
  (() => {
    const c = $('#preview'); let drag = null;
    c.addEventListener('pointerdown', (e) => {
      const [px, py] = canvasPt(e), k = hitCell(px, py); if (k < 0) return;
      if (k !== S.sel) select(k);
      const p = S.photos[k], cell = S.lastOut.cells[k];
      drag = { k, x: e.clientX, y: e.clientY, f: { ...p.focus }, cell, s: S.lastOut.scales[k] };
      c.setPointerCapture(e.pointerId); c.classList.add('dragging');
    });
    c.addEventListener('pointermove', (e) => {
      if (!drag) return; const p = S.photos[drag.k], r = c.getBoundingClientRect(), k = c.width / r.width;
      const dw = p.w * drag.s, dh = p.h * drag.s;
      p.focus = { x: Math.min(1, Math.max(0, drag.f.x - (e.clientX - drag.x) * k / dw)), y: Math.min(1, Math.max(0, drag.f.y - (e.clientY - drag.y) * k / dh)) };
      scheduleRender(0);
    });
    const end = () => { if (drag) { drag = null; c.classList.remove('dragging'); saveSession(); scheduleThumbs(); } };
    c.addEventListener('pointerup', end); c.addEventListener('pointercancel', end);
    c.addEventListener('wheel', (e) => {
      const [px, py] = canvasPt(e), k = hitCell(px, py); if (k < 0) return; e.preventDefault();
      if (k !== S.sel) { S.sel = k; updateSel(); }
      const p = S.photos[k]; p.zoom = Math.min(2.5, Math.max(1, p.zoom * (e.deltaY < 0 ? 1.06 : 1 / 1.06)));
      $('#selZoom').value = p.zoom; scheduleRender(0); saveSessionSoon();
    }, { passive: false });
  })();
  $('#selZoom').oninput = (e) => { const p = S.photos[S.sel]; if (!p) return; p.zoom = +e.target.value; scheduleRender(0); saveSessionSoon(); };
  $('#selReset').onclick = () => { const p = S.photos[S.sel]; if (!p) return; p.focus = { ...p.info.focus }; p.zoom = 1; updateSel(); scheduleRender(0); saveSession(); };
  $('#selClose').onclick = () => { S.sel = -1; updateSel(); renderPhotoList(); scheduleRender(0); };

  /* ---------- 스타일 ---------- */
  function buildStyleGrid() {
    const g = $('#styleGrid'); g.innerHTML = '';
    Engine.STYLES.forEach((st) => {
      const b = document.createElement('button'); b.className = 'style-card' + (st.id === S.styleId ? ' on' : ''); b.dataset.id = st.id;
      b.innerHTML = '<canvas width="72" height="128"></canvas><span></span>'; b.querySelector('span').textContent = st.name; b.title = st.desc;
      b.onclick = () => setStyle(st.id); g.appendChild(b);
    });
    updateStyleUi();
  }
  function setStyle(id) { S.styleId = id; updateStyleUi(); scheduleRender(0); saveSession(); }
  function updateStyleUi() {
    const st = styleOf(S.styleId);
    document.querySelectorAll('.style-card').forEach((b) => b.classList.toggle('on', b.dataset.id === st.id));
    $('#styleName').textContent = st.name; $('#styleDesc').textContent = st.desc;
  }
  function stepStyle(d) { const i = Engine.STYLES.findIndex((s) => s.id === S.styleId), n = Engine.STYLES.length; setStyle(Engine.STYLES[(i + d + n) % n].id); }
  // 스타일 미리보기 썸네일: 지금 사진으로 실제 렌더 (작게, 하나씩 나눠서)
  let thumbT = 0, thumbJob = 0;
  function scheduleThumbs() { clearTimeout(thumbT); thumbT = setTimeout(renderThumbs, 400); }
  function renderThumbs() {
    const job = ++thumbJob, [W, H] = outSize(), tw = W >= H ? 128 : 72, th = Math.round(tw * H / W);
    document.querySelectorAll('.style-card canvas').forEach((c) => { c.style.setProperty('--ar', `${W}/${H}`); c.style.aspectRatio = `${W}/${H}`; });
    if (S.photos.length < 2) return;
    const cards = [...document.querySelectorAll('.style-card')];
    const its = items();
    const step = (i) => {
      if (job !== thumbJob || i >= cards.length) return;
      const c = cards[i].querySelector('canvas'); c.width = tw; c.height = th;
      try { Engine.render(c, tw, th, its, cards[i].dataset.id, S.P, S.seed, outRatio()); } catch (e) { console.warn(e); }
      setTimeout(() => step(i + 1), 0);
    };
    step(0);
  }

  /* ---------- 크기 · 조절 ---------- */
  function buildSizes() {
    const g = $('#sizeGrid'); g.innerHTML = '';
    SIZES.forEach(([k, label, w, h]) => {
      const b = document.createElement('button'); b.className = k === S.size ? 'on' : '';
      b.innerHTML = `${label}<small>${k === 'custom' ? '가로×세로' : `${w}×${h}`}</small>`;
      b.onclick = () => { S.size = k; buildSizes(); $('#customSize').hidden = k !== 'custom'; scheduleRender(0); scheduleThumbs(); saveSession(); };
      g.appendChild(b);
    });
    $('#customSize').hidden = S.size !== 'custom';
  }
  ['customW', 'customH'].forEach((id) => { $('#' + id).onchange = (e) => { S[id] = Math.max(200, Math.min(12000, +e.target.value || 1000)); e.target.value = S[id]; scheduleRender(0); scheduleThumbs(); saveSession(); }; });
  function buildSliders() {
    const box = $('#sliders'); box.innerHTML = '';
    SLIDERS.forEach(([k, label, mn, mx]) => {
      const l = document.createElement('label');
      l.innerHTML = `<span><b></b><em></em></span><input type="range" min="${mn}" max="${mx}" step="0.05">`;
      l.querySelector('b').textContent = label; const inp = l.querySelector('input'), em = l.querySelector('em');
      inp.value = S.P[k]; em.textContent = Math.round(S.P[k] * 100) + '%';
      inp.oninput = () => { S.P[k] = +inp.value; em.textContent = Math.round(S.P[k] * 100) + '%'; scheduleRender(60); saveSessionSoon(); };
      inp.onchange = () => scheduleThumbs();
      box.appendChild(l);
    });
  }
  $('#resetParams').onclick = () => { S.P = { ...DEF_P }; buildSliders(); scheduleRender(0); scheduleThumbs(); saveSession(); };
  document.querySelectorAll('input[name=fmt]').forEach((r) => r.onchange = () => { S.fmt = r.value; updateSaveInfo(); saveSession(); });
  $('#quality').oninput = (e) => { S.quality = +e.target.value; $('#qVal').textContent = S.quality; updateSaveInfo(); saveSessionSoon(); };
  $('#toDrive').onchange = (e) => { S.toDrive = e.target.checked; saveSession(); };

  /* ---------- 저장(내보내기) ---------- */
  $('#saveBtn').onclick = async () => {
    if (S.photos.length < 2) { toast('사진을 2장 이상 넣어 주세요'); return; }
    const [W, H] = outSize(), btn = $('#saveBtn'); btn.disabled = true; btn.textContent = '만드는 중… (몇 초 걸려요)';
    await new Promise((r) => setTimeout(r, 30));
    try {
      const c = document.createElement('canvas'); c.width = W; c.height = H;
      Engine.render(c, W, H, items(), S.styleId, S.P, S.seed, outRatio());
      const type = S.fmt === 'png' ? 'image/png' : 'image/jpeg';
      const blob = await new Promise((r) => c.toBlob(r, type, S.quality / 100));
      c.width = c.height = 1;
      const d = new Date(), stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}_${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
      const name = `꼴라쥬_${styleOf(S.styleId).name.replace(/\s+/g, '')}_${W}x${H}_${stamp}.${S.fmt}`;
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      toast(`저장했어요: ${name} (${(blob.size / 1048576).toFixed(1)}MB)`, 4000);
      await saveWork(true);
      if (S.toDrive && Drive.connected()) {
        setSync('busy', '드라이브에 올리는 중');
        Drive.uploadResult(blob, name).then(() => { setSync('ok', '드라이브에 저장됨'); toast('드라이브 "선명 꼴라쥬" 폴더에도 저장했어요'); }).catch((e) => { setSync('err', '드라이브 오류'); toast(e.message, 5000); });
      }
    } catch (e) { console.error(e); toast('저장하지 못했어요: ' + e.message, 6000); }
    btn.disabled = false; updateSaveInfo();
  };

  /* ---------- 현재 상태(세션) · 작품 ---------- */
  const snapshot = () => ({
    styleId: S.styleId, size: S.size, customW: S.customW, customH: S.customH, P: S.P, seed: S.seed, fmt: S.fmt, quality: S.quality, toDrive: S.toDrive,
    photos: S.photos.map((p) => ({ id: p.id, name: p.name, focus: p.focus, zoom: p.zoom, driveId: p.driveId })), workId: S.workId,
  });
  let sessT = 0;
  const saveSession = () => { clearTimeout(sessT); Store.set('session', snapshot()).catch(console.error); };
  const saveSessionSoon = () => { clearTimeout(sessT); sessT = setTimeout(saveSession, 500); };

  async function thumbDataUrl() {
    const [W, H] = outSize(), s = 240 / Math.max(W, H), c = document.createElement('canvas'); c.width = Math.round(W * s); c.height = Math.round(H * s);
    Engine.render(c, c.width, c.height, items(), S.styleId, S.P, S.seed, outRatio());
    return c.toDataURL('image/jpeg', 0.7);
  }
  async function saveWork(silent) {
    if (S.photos.length < 2) { if (!silent) toast('사진을 2장 이상 넣어 주세요'); return; }
    const now = Date.now(), snap = snapshot();
    let w = S.works.find((x) => x.id === S.workId && !x.deleted);
    if (!w) { w = { id: uid(), created: now }; S.works.unshift(w); S.workId = w.id; }
    Object.assign(w, snap, { id: w.id, updatedAt: now, name: `${styleOf(S.styleId).name} · ${S.photos.length}장`, thumb: await thumbDataUrl() });
    delete w.workId;
    await Store.set('works', S.works); saveSession(); renderWorks(); markDirty();
    if (!silent) toast('지금 상태를 작품으로 보관했어요');
  }
  function renderWorks() {
    const ul = $('#workList'); ul.innerHTML = '';
    const list = S.works.filter((w) => !w.deleted).sort((a, b) => b.updatedAt - a.updatedAt);
    if (!list.length) { ul.innerHTML = '<li class="empty-works">아직 보관한 작품이 없어요. 저장하면 여기 자동으로 쌓여요.</li>'; return; }
    list.forEach((w) => {
      const li = document.createElement('li');
      li.innerHTML = `<img alt=""><span></span><span class="muted"></span><div class="wb"><button>열기</button><button aria-label="삭제">삭제</button></div>`;
      li.querySelector('img').src = w.thumb || ''; li.querySelectorAll('span')[0].textContent = w.name;
      li.querySelectorAll('span')[1].textContent = new Date(w.updatedAt).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
      const [bo, bd] = li.querySelectorAll('button');
      bo.onclick = () => openWork(w); bd.onclick = async () => { w.deleted = true; w.updatedAt = Date.now(); w.thumb = ''; if (S.workId === w.id) S.workId = null; await Store.set('works', S.works); renderWorks(); markDirty(); };
      ul.appendChild(li);
    });
  }
  async function applySnapshot(snap) {
    Object.assign(S, { styleId: snap.styleId || 'mist', size: snap.size || 'v4k', customW: snap.customW || 3000, customH: snap.customH || 2000, P: { ...DEF_P, ...(snap.P || {}) }, seed: snap.seed || 1234, fmt: snap.fmt || 'jpg', quality: snap.quality || 92, toDrive: snap.toDrive !== false, workId: snap.workId || null });
    S.photos.forEach((p) => URL.revokeObjectURL(p.url)); S.photos = []; S.sel = -1;
    const missing = [];
    for (const ref of snap.photos || []) {
      let rec = await Store.getImage(ref.id);
      if (!rec && ref.driveId && Drive.connected()) {
        try { const blob = await Drive.download(ref.driveId); rec = { id: ref.id, name: ref.name, blob, hash: ref.id, driveId: ref.driveId, added: Date.now() }; await Store.putImage(rec); }
        catch (e) { console.warn(e); }
      }
      if (!rec) { missing.push(ref.name); continue; }
      await loadPhoto(rec, ref);
    }
    $('#customW').value = S.customW; $('#customH').value = S.customH; $('#quality').value = S.quality; $('#qVal').textContent = S.quality; $('#toDrive').checked = S.toDrive;
    document.querySelectorAll('input[name=fmt]').forEach((r) => { r.checked = r.value === S.fmt; });
    buildSizes(); buildSliders(); updateStyleUi(); updateSel(); renderPhotoList(); scheduleRender(0); scheduleThumbs();
    if (missing.length) toast(`사진 ${missing.length}장을 찾지 못했어요${Drive.connected() ? '' : ' (드라이브를 연결하면 받아올 수 있어요)'}`, 5000);
  }
  async function openWork(w) { await applySnapshot({ ...w, workId: w.id }); saveSession(); toast(`"${w.name}" 작품을 열었어요`); if (innerWidth <= 760) setTab('adjust'); }
  $('#saveWorkBtn').onclick = () => { S.workId = null; saveWork(false); };

  /* ---------- 드라이브 동기화: 기기 먼저 저장 → 바뀌면 바로 올림 → 화면 켜진 동안 20초마다 확인 ---------- */
  let dirty = false, pushT = 0, pollT = 0, syncing = false;
  function setSync(state, text) { const el = $('#syncStatus'); el.querySelector('i').className = 'dot ' + (state === 'ok' ? '' : state); el.querySelector('span').textContent = text; }
  function markDirty() { dirty = true; localStorage.setItem('collage-worksDirty', '1'); if (Drive.connected()) { clearTimeout(pushT); pushT = setTimeout(syncNow, 800); } }
  function merge(remote) {
    const map = new Map(S.works.map((w) => [w.id, w]));
    for (const r of remote.works || []) { const l = map.get(r.id); if (!l || (r.updatedAt || 0) > (l.updatedAt || 0)) map.set(r.id, r); }
    S.works = [...map.values()];
  }
  async function uploadMissingOriginals() {
    const ids = new Set(S.works.filter((w) => !w.deleted).flatMap((w) => (w.photos || []).filter((p) => !p.driveId).map((p) => p.id)));
    for (const id of ids) {
      const rec = await Store.getImage(id); if (!rec) continue;
      if (!rec.driveId) { rec.driveId = await Drive.uploadOriginal(rec.blob, rec.name); await Store.putImage(rec); }
      S.works.forEach((w) => (w.photos || []).forEach((p) => { if (p.id === id) p.driveId = rec.driveId; }));
      S.photos.forEach((p) => { if (p.id === id) p.driveId = rec.driveId; });
    }
  }
  async function syncNow() {
    if (!Drive.connected() || syncing) return;
    syncing = true; setSync('busy', '드라이브와 맞추는 중');
    try {
      const remote = await Drive.pull();
      if (remote) { merge(remote); await Store.set('works', S.works); renderWorks(); if (!dirty) { setSync('ok', '드라이브와 맞춤'); syncing = false; return; } }
      if (dirty || localStorage.getItem('collage-worksDirty') === '1') {
        await uploadMissingOriginals();
        await Drive.push({ app: 'sunmyeong-collage', v: 1, updatedAt: Date.now(), works: S.works });
        dirty = false; localStorage.removeItem('collage-worksDirty'); await Store.set('works', S.works); saveSession();
      }
      setSync('ok', '드라이브와 맞춤 · ' + new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }));
    } catch (e) { console.error(e); setSync('err', '드라이브 오류 (다시 시도)'); if (/401|로그인|연결/.test(e.message)) showDriveButtons(); }
    syncing = false;
  }
  function startPolling() {
    clearInterval(pollT);
    pollT = setInterval(() => { if (!Drive.connected()) { clearInterval(pollT); showDriveButtons(); return; } if (document.visibilityState === 'visible') syncNow(); }, 20000);
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && Drive.connected()) syncNow(); });
  function showDriveButtons() {
    const on = Drive.connected();
    $('#driveConnect').textContent = on ? '연결됨' : (localStorage.getItem('collage-driveWanted') ? '다시 연결' : '드라이브 연결');
    $('#driveConnect').disabled = on; $('#driveSyncNow').hidden = !on; $('#driveDisconnect').hidden = !on;
    if (!on) setSync('off', localStorage.getItem('collage-driveWanted') ? '드라이브 다시 연결 필요' : '기기에 저장');
  }
  /* 구글 로그인은 약 1시간 뒤 풀려요. 정창실처럼, 전에 연결한 기기면 화면을 누르거나 글자를 칠 때 조용히 다시 이어요 */
  let silentAt = 0;
  async function silentReconnect(e) {
    if (e.target?.closest?.('#driveBox, #syncStatus')) return;
    if (!localStorage.getItem('collage-driveWanted') || !Drive.ready || Drive.connected() || !navigator.onLine || Date.now() - silentAt < 60000) return;
    silentAt = Date.now();
    try { await Drive.reconnect(); showDriveButtons(); await syncNow(); startPolling(); } catch (err) { console.warn(err); showDriveButtons(); }
  }
  ['pointerdown', 'keydown'].forEach((ev) => document.addEventListener(ev, silentReconnect, { capture: true, passive: true }));
  $('#syncStatus').style.cursor = 'pointer'; $('#syncStatus').title = '눌러서 드라이브 연결 · 지금 맞추기';
  $('#syncStatus').onclick = () => { if (Drive.connected()) syncNow(); else $('#driveConnect').click(); };
  $('#clientId').value = S.clientId;
  $('#clientId').onchange = (e) => { S.clientId = e.target.value.trim(); localStorage.setItem('collage-clientId', S.clientId); };
  $('#driveConnect').onclick = async () => {
    const id = $('#clientId').value.trim();
    if (!id) { toast('먼저 OAuth 클라이언트 ID를 넣어 주세요 (README.md 참고)', 4000); $('#clientId').focus(); return; }
    S.clientId = id; localStorage.setItem('collage-clientId', id);
    try {
      if (!Drive.ready) await Drive.init(id);
      await Drive.connect(); localStorage.setItem('collage-driveWanted', '1');
      showDriveButtons(); toast('드라이브에 연결했어요'); dirty = true; await syncNow(); startPolling();
    } catch (e) { console.error(e); toast('연결하지 못했어요: ' + e.message, 6000); showDriveButtons(); }
  };
  $('#driveSyncNow').onclick = () => { dirty = true; syncNow(); };
  $('#driveDisconnect').onclick = () => { Drive.disconnect(); localStorage.removeItem('collage-driveWanted'); clearInterval(pollT); showDriveButtons(); toast('드라이브 연결을 끊었어요. 기기에는 그대로 남아 있어요'); };

  /* ---------- 탭(휴대폰·태블릿) ---------- */
  function setTab(t) {
    if (innerWidth > 760) { document.body.classList.toggle('show-photos', t === 'photos' && !document.body.classList.contains('show-photos')); return; }
    document.body.dataset.tab = t; document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === t));
  }
  document.querySelectorAll('#tabs button').forEach((b) => b.onclick = () => setTab(b.dataset.tab));
  document.body.dataset.tab = 'style';

  /* ---------- 파일 넣기 ---------- */
  $('#fileInput').onchange = (e) => { addFiles(e.target.files); e.target.value = ''; };
  $('#emptyAdd').onclick = () => $('#fileInput').click();
  const drop = $('#drop');
  ['dragenter', 'dragover'].forEach((ev) => document.addEventListener(ev, (e) => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); drop.classList.add('over'); } }));
  ['dragleave', 'drop'].forEach((ev) => document.addEventListener(ev, () => drop.classList.remove('over')));
  document.addEventListener('drop', (e) => { if (e.dataTransfer?.files?.length) { e.preventDefault(); addFiles(e.dataTransfer.files); } });
  document.addEventListener('paste', (e) => { const f = [...(e.clipboardData?.files || [])]; if (f.length) addFiles(f); });
  $('#autoOrderBtn').onclick = () => applyAutoOrder(true);
  $('#clearBtn').onclick = () => { if (!S.photos.length) return; S.photos.forEach((p) => URL.revokeObjectURL(p.url)); S.photos = []; S.sel = -1; S.workId = null; updateSel(); afterPhotosChanged(false); toast('사진을 모두 뺐어요 (보관한 작품은 그대로예요)'); };
  $('#shuffleBtn').onclick = () => { S.seed = Math.floor(Math.random() * 1e9); scheduleRender(0); scheduleThumbs(); saveSession(); };
  $('#prevStyle').onclick = () => stepStyle(-1);
  $('#nextStyle').onclick = () => stepStyle(1);
  addEventListener('resize', () => scheduleRender(120));

  /* ---------- PWA 설치 ---------- */
  let deferred = null;
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; $('#installBtn').hidden = false; });
  $('#installBtn').onclick = async () => { if (!deferred) return; deferred.prompt(); await deferred.userChoice; deferred = null; $('#installBtn').hidden = true; };
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(console.warn);

  /* ---------- 시작 ---------- */
  (async () => {
    buildStyleGrid(); buildSizes(); buildSliders();
    try {
      S.works = (await Store.get('works')) || [];
      renderWorks();
      const sess = await Store.get('session');
      if (sess) await applySnapshot(sess); else { renderPhotoList(); }
    } catch (e) { console.error(e); renderPhotoList(); }
    if (S.clientId && localStorage.getItem('collage-driveWanted')) {
      try { await Drive.init(S.clientId); if (Drive.connected()) { syncNow(); startPolling(); } } catch (e) { console.warn(e); }
    }
    showDriveButtons();
    window.__app = { S, addFiles, setStyle, outSize };  // 테스트용
  })();
})();
