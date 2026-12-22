/* 구글 드라이브 연결 (서버 없이 브라우저에서 바로)
   - 작품 목록: 내 드라이브 '선명 꼴라쥬/collage.json' (정창실·모아모아·프롬프트 스튜디오와 같은 방식)
   - 원본 사진 · 결과물: 내 드라이브 '선명 꼴라쥬' 폴더 (앱이 만든 파일만 접근하는 drive.file 권한) */
'use strict';
const Drive = (() => {
  const SCOPES = 'https://www.googleapis.com/auth/drive.file';
  const API = 'https://www.googleapis.com/drive/v3', UP = 'https://www.googleapis.com/upload/drive/v3';
  let client = null, token = null, expiry = 0, pending = null;
  const folders = {};
  const S = { dataFileId: null, version: null };

  function loadGis() {
    if (window.google?.accounts?.oauth2) return Promise.resolve();
    return new Promise((res, rej) => {
      const sc = document.createElement('script'); sc.src = 'https://accounts.google.com/gsi/client'; sc.async = true;
      sc.onload = res; sc.onerror = () => rej(new Error('구글 로그인 스크립트를 불러오지 못했어요 (인터넷 연결 확인)')); document.head.appendChild(sc);
    });
  }
  async function init(clientId) {
    await loadGis();
    client = google.accounts.oauth2.initTokenClient({
      client_id: clientId, scope: SCOPES,
      callback: (r) => {
        const p = pending; pending = null;
        if (r.error) { p?.rej(new Error(r.error_description || r.error)); return; }
        if (!google.accounts.oauth2.hasGrantedAllScopes(r, ...SCOPES.split(' '))) { p?.rej(new Error('드라이브 권한을 모두 허용해 주세요')); return; }
        token = r.access_token; expiry = Date.now() + (r.expires_in - 60) * 1000;
        sessionStorage.setItem('collage-gtoken', JSON.stringify({ token, expiry }));
        p?.res(token);
      },
      error_callback: (e) => { const p = pending; pending = null; p?.rej(new Error(e?.message || '로그인 창이 닫혔어요')); },
    });
    const saved = JSON.parse(sessionStorage.getItem('collage-gtoken') || 'null');
    if (saved && saved.expiry > Date.now()) { token = saved.token; expiry = saved.expiry; }
  }
  // 사용자가 버튼을 눌렀을 때만 consent 창, 그 뒤로는 조용히 갱신
  function requestToken(prompt) {
    return new Promise((res, rej) => { pending = { res, rej }; client.requestAccessToken({ prompt }); });
  }
  async function ensureToken() {
    if (token && Date.now() < expiry) return token;
    if (!client) throw new Error('드라이브가 연결되지 않았어요');
    return requestToken('');
  }
  const connected = () => !!token && Date.now() < expiry;

  async function api(url, opts = {}, retry = true) {
    const t = await ensureToken();
    const r = await fetch(url, { ...opts, headers: { ...(opts.headers || {}), Authorization: 'Bearer ' + t } });
    if (r.status === 401 && retry) { token = null; return api(url, opts, false); }
    if (!r.ok) throw new Error(`드라이브 오류 ${r.status}: ${(await r.text()).slice(0, 200)}`);
    return r;
  }
  const q = (s) => encodeURIComponent(s);

  async function folder(name, parent) {
    const key = (parent || 'root') + '/' + name;
    if (folders[key]) return folders[key];
    const query = `name='${name.replace(/'/g, "\\'")}' and mimeType='application/vnd.google-apps.folder' and trashed=false and '${parent || 'root'}' in parents`;
    const r = await (await api(`${API}/files?q=${q(query)}&fields=files(id)`)).json();
    if (r.files.length) return (folders[key] = r.files[0].id);
    const c = await (await api(`${API}/files?fields=id`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder', parents: [parent || 'root'] }) })).json();
    return (folders[key] = c.id);
  }
  async function multipart(meta, blob, method = 'POST', id = '') {
    const fd = new FormData();
    fd.append('metadata', new Blob([JSON.stringify(meta)], { type: 'application/json' }));
    fd.append('file', blob);
    const url = `${UP}/files${id ? '/' + id : ''}?uploadType=multipart&fields=id,version,modifiedTime`;
    return (await api(url, { method, body: fd })).json();
  }

  /* 작품 목록 파일 */
  async function findData() {
    if (S.dataFileId) return S.dataFileId;
    const root = await folder('선명 꼴라쥬');
    const r = await (await api(`${API}/files?q=${q(`name='collage.json' and '${root}' in parents and trashed=false`)}&fields=files(id,version)`)).json();
    if (r.files.length) { S.dataFileId = r.files[0].id; }
    return S.dataFileId;
  }
  // 바뀌었으면 내용, 그대로면 null
  async function pull() {
    const id = await findData(); if (!id) return null;
    const m = await (await api(`${API}/files/${id}?fields=version`)).json();
    if (m.version === S.version) return null;
    const data = await (await api(`${API}/files/${id}?alt=media`)).json();
    S.version = m.version; return data;
  }
  async function push(data) {
    const id = await findData(), blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    const r = id ? await multipart({}, blob, 'PATCH', id) : await multipart({ name: 'collage.json', parents: [await folder('선명 꼴라쥬')] }, blob);
    S.dataFileId = r.id; S.version = r.version;
  }

  /* 사진 · 결과물 */
  async function uploadOriginal(blob, name) {
    const root = await folder('선명 꼴라쥬'), orig = await folder('원본', root);
    return (await multipart({ name, parents: [orig] }, blob)).id;
  }
  async function uploadResult(blob, name) {
    const root = await folder('선명 꼴라쥬');
    return (await multipart({ name, parents: [root] }, blob)).id;
  }
  async function download(id) { return (await api(`${API}/files/${id}?alt=media`)).blob(); }

  function disconnect() {
    // revoke는 하지 않음: 정창실·모아모아·프롬프트 스튜디오와 같은 클라이언트 ID라서 그 앱들 연결까지 끊길 수 있어요
    token = null; expiry = 0; sessionStorage.removeItem('collage-gtoken'); S.dataFileId = null; S.version = null;
  }
  return { init, connect: () => requestToken('consent'), reconnect: () => requestToken(''), ensureToken, connected, pull, push, uploadOriginal, uploadResult, download, disconnect, get ready() { return !!client; } };
})();
