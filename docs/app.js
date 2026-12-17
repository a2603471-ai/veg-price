// 菜價記錄：畫面互動
(function () {
  'use strict';
  const S = window.VegStore;
  const $ = function (id) { return document.getElementById(id); };
  const OTHER = '__other__';

  let selected = null; // { item, unit, other }
  let lastStatus = null;

  // ---------- 小工具 ----------

  function money(n) {
    return '$' + (Math.round(n * 100) / 100).toString();
  }

  function shortDate(d) {
    const p = String(d).split('-');
    return p.length === 3 ? Number(p[1]) + '/' + Number(p[2]) : d;
  }

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(function () { t.hidden = true; }, 2200);
  }

  // 跟上次比：回傳 { text, cls }
  function compare(price, unit, last) {
    if (!last) return { text: '第一次記', cls: '' };
    if ((last.unit || '') !== (unit || '')) return { text: '上次單位是「' + last.unit + '」，不比較', cls: '' };
    const d = Math.round((price - last.price) * 100) / 100;
    if (d > 0) return { text: '比上次貴 ' + money(d) + ' ↑', cls: 'up' };
    if (d < 0) return { text: '比上次便宜 ' + money(-d) + ' ↓', cls: 'down' };
    return { text: '跟上次一樣', cls: '' };
  }

  // ---------- 記錄頁 ----------

  function renderChips() {
    const box = $('chips');
    box.textContent = '';
    const draftItems = new Set(S.draft().map(function (d) { return d.item; }));
    S.menu().forEach(function (m) {
      const b = el('button', 'chip');
      b.type = 'button';
      if (draftItems.has(m.name)) b.classList.add('done');
      if (selected && !selected.other && selected.item === m.name) b.classList.add('active');
      b.appendChild(el('span', 'chip-name', m.name));
      const last = S.lastRecord(m.name);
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
    $('editorTitle').textContent = selected.other ? '其他' : cur.item;
    $('unitLabel').textContent = cur.unit ? '／' + cur.unit : '';
    const last = cur.item ? S.lastRecord(cur.item) : null;
    $('lastInfo').textContent = last
      ? '上次 ' + shortDate(last.date) + '：' + money(last.price) + '／' + (last.unit || '')
      : (cur.item ? '還沒記過' : '');
    const v = $('priceInput').value;
    if (v === '' || !cur.item) {
      $('diffInfo').textContent = '';
      $('diffInfo').className = 'diff';
      return;
    }
    const c = compare(Number(v), cur.unit, last);
    $('diffInfo').textContent = c.text;
    $('diffInfo').className = 'diff ' + c.cls;
  }

  function addToDraft() {
    const cur = currentItem();
    if (!cur || !cur.item) { toast('請輸入菜名'); return; }
    const raw = $('priceInput').value;
    const price = Number(raw);
    if (raw === '' || !isFinite(price) || price < 0) { toast('請輸入價格'); return; }
    const list = S.draft().filter(function (d) { return d.item !== cur.item; });
    list.push({
      id: S.newId(),
      date: $('dateInput').value || S.todayTaipei(),
      item: cur.item,
      unit: cur.unit,
      price: Math.round(price * 100) / 100,
      bought: $('boughtInput').checked,
      note: $('noteInput').value.trim(),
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
      const c = compare(d.price, d.unit, S.lastRecord(d.item));
      const sub = el('div', 'draft-sub ' + c.cls, c.text + (d.bought ? '' : '・沒買'));
      li.appendChild(sub);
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

  let dateTouched = false; // 使用者自己改過日期就不自動換

  function refreshDateHint() {
    if (!dateTouched) $('dateInput').value = S.todayTaipei();
    $('dateHint').hidden = $('dateInput').value === S.todayTaipei();
  }

  // ---------- 歷史頁 ----------

  function renderHistory() {
    const box = $('historyList');
    box.textContent = '';
    const order = S.menu().map(function (m) { return m.name; });
    const items = Array.from(new Set(S.records().map(function (r) { return r.item; })));
    items.sort(function (a, b) {
      const ia = order.indexOf(a); const ib = order.indexOf(b);
      return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib) || a.localeCompare(b, 'zh-Hant');
    });
    items.forEach(function (item) {
      const hist = S.historyOf(item);
      const card = el('details', 'card hist');
      const sum = el('summary');
      sum.appendChild(el('span', 'hist-name', item));
      const latest = hist[0];
      const c = compare(latest.price, latest.unit, hist[1]);
      sum.appendChild(el('span', 'hist-latest', money(latest.price) + '／' + (latest.unit || '') + '　' + shortDate(latest.date)));
      sum.appendChild(el('span', 'hist-diff ' + c.cls, hist[1] ? c.text : ''));
      card.appendChild(sum);
      const ul = el('ul', 'hist-rows');
      hist.slice(0, 30).forEach(function (r, i) {
        const li = el('li');
        li.appendChild(el('span', '', shortDate(r.date)));
        li.appendChild(el('span', '', money(r.price) + '／' + (r.unit || '')));
        const cc = compare(r.price, r.unit, hist[i + 1]);
        li.appendChild(el('span', 'small ' + cc.cls, hist[i + 1] ? cc.text.replace('比上次', '') : ''));
        const tags = (r.bought ? '' : '沒買 ') + (r.rejected ? '被退回' : (r.synced ? '' : '未上傳'));
        li.appendChild(el('span', 'tag', tags.trim()));
        ul.appendChild(li);
      });
      card.appendChild(ul);
      box.appendChild(card);
    });
    $('historyEmpty').hidden = items.length > 0;

    const rej = S.rejectedRecords();
    const rb = $('rejectedBox');
    rb.hidden = rej.length === 0;
    rb.textContent = rej.length
      ? '有 ' + rej.length + ' 筆被雲端退回（' + rej.map(function (r) { return r.item + '：' + r.rejected; }).join('、') + '）'
      : '';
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
    renderHistory();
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
      renderChips();
      renderHistory();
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
    if (name === 'history') renderHistory();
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

    renderDraft();
    refreshDateHint();
    runSync();

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('sw.js').catch(function () { /* 不支援就算了，照樣能用 */ });
    }
  }

  init();
})();
