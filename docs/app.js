// 菜價記錄：記錄頁、設定頁、同步狀態與啟動
(function () {
  'use strict';
  const S = window.VegStore;
  const U = window.VegUI;
  const $ = function (id) { return document.getElementById(id); };
  const el = U.el;
  const money = U.money;

  let selected = null; // { item, unit, other }
  let lastStatus = null;
  let dateTouched = false; // 使用者自己改過日期就不自動換

  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(function () { t.hidden = true; }, 2200);
  }

  // ---------- 店家 ----------

  function renderStores() {
    const box = $('storeChips');
    box.textContent = '';
    const cur = S.currentStore();
    const list = S.stores().slice();
    if (!list.some(function (s) { return s.name === cur; })) list.push({ name: cur });
    list.forEach(function (s) {
      const b = el('button', 'store-chip' + (s.name === cur ? ' active' : ''), U.storeLabel(s.name));
      b.type = 'button';
      b.addEventListener('click', function () { pickStore(s.name); });
      box.appendChild(b);
    });
    const add = el('button', 'store-chip add', '＋ 店家');
    add.type = 'button';
    add.addEventListener('click', addStore);
    box.appendChild(add);
  }

  function pickStore(name) {
    S.setCurrentStore(name);
    renderStores();
    renderChips();
    if (selected) refreshEditor();
  }

  function addStore() {
    const name = (window.prompt('店家名稱（要長期使用請也加到試算表「店家設定」）') || '').trim();
    if (!name) return;
    if (name.length > 20) { toast('店家名稱最多 20 個字'); return; }
    S.addLocalStore(name);
    pickStore(name);
  }

  // ---------- 菜名按鈕與輸入 ----------

  function renderChips() {
    const box = $('chips');
    box.textContent = '';
    const store = S.currentStore();
    const draftItems = new Set(S.draft().filter(function (d) { return (d.store || '') === store; })
      .map(function (d) { return d.item; }));
    S.menu().forEach(function (m) {
      const b = el('button', 'chip');
      b.type = 'button';
      if (draftItems.has(m.name)) b.classList.add('done');
      if (selected && !selected.other && selected.item === m.name) b.classList.add('active');
      b.appendChild(el('span', 'chip-name', m.name));
      const last = S.lastRecord(m.name, store);
      b.appendChild(el('span', 'chip-sub', last ? money(last.price) + '/' + (last.unit || '') : m.unit));
      b.addEventListener('click', function () { openEditor({ item: m.name, unit: m.unit, other: false }); });
      box.appendChild(b);
    });
    const o = el('button', 'chip other');
    o.type = 'button';
    o.appendChild(el('span', 'chip-name', '＋ 其他'));
    o.addEventListener('click', function () { openEditor({ item: '', unit: '', other: true }); });
    box.appendChild(o);
  }

  function openEditor(sel) {
    selected = sel;
    $('editor').hidden = false;
    $('otherFields').hidden = !sel.other;
    $('otherName').value = '';
    $('otherUnit').value = '';
    $('priceInput').value = '';
    $('noteInput').value = '';
    $('boughtInput').checked = true;
    refreshEditor();
    renderChips();
    if (sel.other) $('otherName').focus(); else $('priceInput').focus();
    // 手機鍵盤跳出來會蓋住下半部，把輸入框捲到看得到的位置
    setTimeout(function () { $('editor').scrollIntoView({ block: 'center', behavior: 'smooth' }); }, 250);
  }

  function closeEditor() {
    selected = null;
    $('editor').hidden = true;
    renderChips();
  }

  function currentItem() {
    if (!selected) return null;
    if (!selected.other) return { item: selected.item, unit: selected.unit };
    return { item: $('otherName').value.trim(), unit: $('otherUnit').value.trim() };
  }

  function refreshEditor() {
    const cur = currentItem();
    if (!cur) return;
    const store = S.currentStore();
    $('editorTitle').textContent = (selected.other ? '其他' : cur.item) + '・' + U.storeLabel(store);
    $('unitLabel').textContent = cur.unit ? '／' + cur.unit : '';
    const last = cur.item ? S.lastRecord(cur.item, store) : null;
    $('lastInfo').textContent = last
      ? '這間上次 ' + U.shortDate(last.date) + '：' + money(last.price) + '／' + (last.unit || '')
      : (cur.item ? '這間店還沒記過' : '');
    const others = cur.item ? S.otherStoresLatest(cur.item, store).slice(0, 3) : [];
    $('otherInfo').textContent = others.length
      ? '其他店：' + others.map(function (r) {
        return U.storeLabel(r.store) + ' ' + U.shortDate(r.date) + ' ' + money(r.price) + '／' + (r.unit || '');
      }).join('、')
      : '';
    const v = $('priceInput').value;
    if (v === '' || !cur.item) {
      $('diffInfo').textContent = '';
      $('diffInfo').className = 'diff';
      return;
    }
    const c = U.compare(Number(v), cur.unit, last);
    $('diffInfo').textContent = c.text;
    $('diffInfo').className = 'diff ' + c.cls;
  }

  function addToDraft() {
    const cur = currentItem();
    if (!cur || !cur.item) { toast('請輸入菜名'); return; }
    const raw = $('priceInput').value;
    const price = Number(raw);
    if (raw === '' || !isFinite(price) || price < 0) { toast('請輸入價格'); return; }
    const store = S.currentStore();
    // 同一間店同一樣菜只留最後一次輸入
    const list = S.draft().filter(function (d) { return !(d.item === cur.item && (d.store || '') === store); });
    list.push({
      id: S.newId(),
      date: $('dateInput').value || S.todayTaipei(),
      item: cur.item,
      unit: cur.unit,
      price: Math.round(price * 100) / 100,
      bought: $('boughtInput').checked,
      note: $('noteInput').value.trim(),
      store: store,
      createdAt: new Date().toISOString()
    });
    S.saveDraft(list);
    closeEditor();
    renderDraft();
  }

  function renderDraft() {
    const list = S.draft();
    const ul = $('draftList');
    ul.textContent = '';
    list.forEach(function (d) {
      const li = el('li');
      const main = el('div', 'draft-main');
      main.appendChild(el('span', 'draft-name', d.item));
      main.appendChild(el('span', 'draft-price', money(d.price) + (d.unit ? '／' + d.unit : '')));
      li.appendChild(main);
      const c = U.compare(d.price, d.unit, S.lastRecord(d.item, d.store || ''));
      li.appendChild(el('div', 'draft-sub ' + c.cls, U.storeLabel(d.store) + '・' + c.text + (d.bought ? '' : '・沒買')));
      const x = el('button', 'remove', '×');
      x.type = 'button';
      x.setAttribute('aria-label', '移除' + d.item);
      x.addEventListener('click', function () {
        S.saveDraft(S.draft().filter(function (e) { return e.id !== d.id; }));
        renderDraft();
      });
      li.appendChild(x);
      ul.appendChild(li);
    });
    $('draftEmpty').hidden = list.length > 0;
    $('draftCount').textContent = list.length ? list.length + ' 樣' : '';
    $('saveBtn').disabled = list.length === 0;
    renderChips();
  }

  function saveAll() {
    const list = S.draft();
    if (!list.length) return;
    S.commitDraft(list);
    S.saveDraft([]);
    toast('已記錄 ' + list.length + ' 樣');
    renderDraft();
    runSync();
  }

  function refreshDateHint() {
    if (!dateTouched) $('dateInput').value = S.todayTaipei();
    $('dateHint').hidden = $('dateInput').value === S.todayTaipei();
  }

  // ---------- 同步狀態 ----------

  function renderBadge() {
    const n = S.pending().length;
    const b = $('syncBadge');
    b.className = 'badge';
    if (!S.endpoint()) { b.textContent = '未連雲端'; b.classList.add('warn'); }
    else if (!S.hash()) { b.textContent = '請設通行碼'; b.classList.add('warn'); }
    else if (n === 0) { b.textContent = '✓ 已同步'; b.classList.add('ok'); }
    else if (lastStatus === 'offline') { b.textContent = '離線・待上傳 ' + n; b.classList.add('wait'); }
    else if (lastStatus === 'auth') { b.textContent = '通行碼錯誤'; b.classList.add('warn'); }
    else { b.textContent = '待上傳 ' + n; b.classList.add('wait'); }
    $('syncInfo').textContent = n ? '手機裡還有 ' + n + ' 筆沒上傳，有網路時會自動上傳。' : '全部都上傳了。';
  }

  async function runSync() {
    renderBadge();
    const r = await S.sync();
    if (r.status !== 'nothing') lastStatus = r.status;
    if (r.status === 'done') lastStatus = null;
    renderBadge();
    window.VegHistory.render();
    return r;
  }

  // ---------- 設定頁 ----------

  async function onPasscode() {
    const v = $('passInput').value.trim();
    if (v.length < 8) { $('passStatus').textContent = '通行碼至少 8 個字'; return; }
    if (!S.endpoint()) { $('passStatus').textContent = '還沒設定雲端網址（config.js）'; return; }
    $('passStatus').textContent = '驗證中…';
    try {
      const r = await S.checkPasscode(v);
      if (!r.configured) { $('passStatus').textContent = '雲端還沒設定通行碼'; return; }
      if (!r.valid) { $('passStatus').textContent = '通行碼不對'; return; }
      S.saveHash(r.hash);
      $('passInput').value = '';
      $('passStatus').textContent = '已驗證 ✓';
      lastStatus = null;
      runSync();
    } catch (_) {
      $('passStatus').textContent = '連不上雲端，請確認有網路';
    }
  }

  async function onDownload() {
    if (!S.endpoint() || !S.hash()) { toast('請先設定通行碼'); return; }
    try {
      const added = await S.download();
      toast('下載完成，新增 ' + added + ' 筆');
      renderStores();
      renderChips();
      window.VegHistory.render();
      renderBadge();
    } catch (e) {
      toast(e && e.message === 'auth' ? '通行碼錯誤' : '下載失敗，請確認有網路');
    }
  }

  async function onSyncNow() {
    const r = await runSync();
    const msg = {
      done: '上傳完成', nothing: '沒有要上傳的', offline: '目前沒網路，稍後會自動上傳',
      'need-setup': '請先設定通行碼', auth: '通行碼錯誤，請重新設定', error: '上傳失敗，稍後再試'
    };
    toast(msg[r.status] || '上傳失敗');
  }

  // ---------- 分頁與啟動 ----------

  function showView(name) {
    document.querySelectorAll('.tab').forEach(function (t) { t.classList.toggle('active', t.dataset.view === name); });
    ['record', 'history', 'settings'].forEach(function (v) { $('view-' + v).hidden = v !== name; });
    if (name === 'history') window.VegHistory.render();
    if (name === 'settings') $('passStatus').textContent = S.hash() ? '已驗證 ✓（要換通行碼再輸入一次）' : '';
  }

  function init() {
    $('dateInput').value = S.todayTaipei();
    $('versionText').textContent = '版本 ' + ((window.VEG_CONFIG && window.VEG_CONFIG.version) || '');
    document.querySelectorAll('.tab').forEach(function (t) {
      t.addEventListener('click', function () { showView(t.dataset.view); });
    });
    $('editorClose').addEventListener('click', closeEditor);
    $('priceInput').addEventListener('input', refreshEditor);
    $('otherName').addEventListener('input', refreshEditor);
    $('otherUnit').addEventListener('input', refreshEditor);
    $('priceInput').addEventListener('keydown', function (e) { if (e.key === 'Enter') addToDraft(); });
    $('addBtn').addEventListener('click', addToDraft);
    $('saveBtn').addEventListener('click', saveAll);
    $('dateInput').addEventListener('change', function () {
      dateTouched = $('dateInput').value !== S.todayTaipei();
      refreshDateHint();
    });
    $('syncBadge').addEventListener('click', onSyncNow);
    $('syncBtn').addEventListener('click', onSyncNow);
    $('downloadBtn').addEventListener('click', onDownload);
    $('passBtn').addEventListener('click', onPasscode);

    window.addEventListener('online', runSync);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') { refreshDateHint(); runSync(); }
    });
    setInterval(function () { if (S.pending().length) runSync(); }, 60000);

    renderStores();
    renderDraft();
    refreshDateHint();
    runSync();

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('sw.js').catch(function () { /* 不支援就算了，照樣能用 */ });
    }
  }

  init();
})();
