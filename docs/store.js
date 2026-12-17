// 菜價記錄：手機端資料與同步
// 所有紀錄先存在手機（localStorage），再分批送到 GAS；送成功的標成「已同步」。
(function (global) {
  'use strict';

  const KEYS = {
    records: 'veg.records.v1',
    menu: 'veg.menu.v1',
    hash: 'veg.hash.v1',
    draft: 'veg.draft.v1',
    stores: 'veg.stores.v1',
    store: 'veg.store.v1'
  };
  const BATCH = 50;
  const DEFAULT_STORES = [{ name: '蔬果行' }];
  const DEFAULT_MENU = [
    { name: '高麗菜', unit: '斤' }, { name: '青江菜', unit: '把' }, { name: '小白菜', unit: '把' },
    { name: '地瓜葉', unit: '把' }, { name: '空心菜', unit: '把' }, { name: '番茄', unit: '斤' },
    { name: '洋蔥', unit: '斤' }, { name: '紅蘿蔔', unit: '斤' }, { name: '馬鈴薯', unit: '斤' },
    { name: '青椒', unit: '斤' }, { name: '小黃瓜', unit: '斤' }, { name: '香蕉', unit: '斤' }
  ];

  function load(key, fallback) {
    try {
      const raw = global.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function save(key, value) {
    global.localStorage.setItem(key, JSON.stringify(value));
  }

  function newId() {
    if (global.crypto && typeof global.crypto.randomUUID === 'function') return global.crypto.randomUUID();
    return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
  }

  function todayTaipei() {
    return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei' }).format(new Date());
  }

  async function sha256Hex(text) {
    const data = new TextEncoder().encode(text);
    const buf = await global.crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(buf)).map(function (b) { return b.toString(16).padStart(2, '0'); }).join('');
  }

  // ---------- 紀錄 ----------

  function records() { return load(KEYS.records, []); }

  function sortKey(r) { return r.date + '|' + (r.createdAt || ''); }

  function storeOf(r) { return r.store || ''; }

  // 某樣菜在某間店最近一筆紀錄；store 不給＝不分店
  function lastRecord(item, store) {
    let best = null;
    records().forEach(function (r) {
      if (r.item !== item) return;
      if (store !== undefined && storeOf(r) !== store) return;
      if (!best || sortKey(r) > sortKey(best)) best = r;
    });
    return best;
  }

  // 同一樣菜在「其他店」各自最近一筆，日期新的在前
  function otherStoresLatest(item, store) {
    const byStore = new Map();
    records().forEach(function (r) {
      if (r.item !== item || storeOf(r) === store) return;
      const cur = byStore.get(storeOf(r));
      if (!cur || sortKey(r) > sortKey(cur)) byStore.set(storeOf(r), r);
    });
    return Array.from(byStore.values()).sort(function (a, b) { return sortKey(b) < sortKey(a) ? -1 : 1; });
  }

  function historyOf(item) {
    return records()
      .filter(function (r) { return r.item === item; })
      .sort(function (a, b) { return sortKey(b) < sortKey(a) ? -1 : 1; });
  }

  // 把本次清單存成正式紀錄（先存手機，等同步）
  function commitDraft(entries) {
    const all = records();
    entries.forEach(function (e) {
      all.push({
        id: e.id, date: e.date, item: e.item, price: e.price, unit: e.unit,
        bought: e.bought, note: e.note || '', store: e.store || '', createdAt: e.createdAt, synced: false
      });
    });
    save(KEYS.records, all);
  }

  function pending() {
    return records().filter(function (r) { return !r.synced && !r.rejected; });
  }

  function rejectedRecords() {
    return records().filter(function (r) { return r.rejected; });
  }

  function markResult(result) {
    const done = new Set([].concat(result.saved || [], result.duplicate || []));
    const bad = {};
    (result.rejected || []).forEach(function (x) { bad[x.id] = x.reason || '被退回'; });
    const all = records().map(function (r) {
      if (done.has(r.id)) return Object.assign({}, r, { synced: true });
      if (bad[r.id]) return Object.assign({}, r, { rejected: bad[r.id] });
      return r;
    });
    save(KEYS.records, all);
  }

  // 從雲端下載的紀錄併進手機（換手機或清過資料時用）
  // 雲端已有的紀錄以雲端為準（例如在試算表補了店家），手機這筆整筆換成雲端版本
  function mergeRemote(remote) {
    const all = records();
    const byId = new Map(all.map(function (r, i) { return [r.id, i]; }));
    let added = 0;
    (remote || []).forEach(function (r) {
      if (byId.has(r.id)) {
        all[byId.get(r.id)] = Object.assign({}, r, { synced: true });
      } else {
        all.push(Object.assign({}, r, { synced: true }));
        added += 1;
      }
    });
    save(KEYS.records, all);
    return added;
  }

  // ---------- 本次清單（還沒按儲存的） ----------

  function draft() { return load(KEYS.draft, []); }
  function saveDraft(list) { save(KEYS.draft, list); }

  // ---------- 菜單與通行碼 ----------

  function menu() {
    const m = load(KEYS.menu, null);
    return Array.isArray(m) && m.length ? m : DEFAULT_MENU.slice();
  }

  function saveMenu(list) {
    if (Array.isArray(list) && list.length) save(KEYS.menu, list);
  }

  function stores() {
    const s = load(KEYS.stores, null);
    return Array.isArray(s) && s.length ? s : DEFAULT_STORES.slice();
  }

  // 只有後端真的回傳店家清單時才更新（舊版後端沒有這個欄位）
  function saveStores(list) {
    if (Array.isArray(list) && list.length) save(KEYS.stores, list);
  }

  // 目前選的店；沒選過就用清單第一間
  function currentStore() {
    const s = load(KEYS.store, null);
    return typeof s === 'string' ? s : stores()[0].name;
  }

  function setCurrentStore(name) { save(KEYS.store, name); }

  // 臨時新增的店（還沒寫進試算表「店家設定」）先加在手機的清單
  function addLocalStore(name) {
    const list = stores();
    if (!list.some(function (s) { return s.name === name; })) {
      list.push({ name: name });
      save(KEYS.stores, list);
    }
  }

  function hash() { return load(KEYS.hash, ''); }
  function saveHash(h) { save(KEYS.hash, h); }

  // ---------- 與 GAS 溝通 ----------

  function endpoint() {
    return (global.VEG_CONFIG && global.VEG_CONFIG.endpoint) || '';
  }

  function getUrl(action, h) {
    const base = endpoint();
    const sep = base.indexOf('?') >= 0 ? '&' : '?';
    return base + sep + 'action=' + action + '&h=' + encodeURIComponent(h);
  }

  async function checkPasscode(passcode) {
    const h = await sha256Hex(String(passcode).trim());
    const res = await fetch(getUrl('auth', h));
    const data = await res.json();
    return { valid: !!data.valid, configured: !!data.configured, hash: h };
  }

  async function download() {
    const h = hash();
    const res = await fetch(getUrl('data', h));
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'server');
    saveMenu(data.menu);
    saveStores(data.stores);
    return mergeRemote(data.records);
  }

  let syncing = null;

  // 回傳狀態：done / nothing / offline / need-setup / auth / error
  function sync() {
    if (syncing) return syncing;
    syncing = doSync().finally(function () { syncing = null; });
    return syncing;
  }

  async function doSync() {
    const list = pending();
    if (!list.length) return { status: 'nothing' };
    if (!endpoint() || !hash()) return { status: 'need-setup' };
    if (global.navigator && global.navigator.onLine === false) return { status: 'offline' };
    let sent = 0;
    for (let i = 0; i < list.length; i += BATCH) {
      const entries = list.slice(i, i + BATCH).map(function (r) {
        return {
          id: r.id, date: r.date, item: r.item, price: r.price, unit: r.unit,
          bought: r.bought, note: r.note, store: r.store || '', createdAt: r.createdAt
        };
      });
      let data;
      try {
        const res = await fetch(endpoint(), {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ h: hash(), entries: entries })
        });
        data = await res.json();
      } catch (_) {
        return { status: sent ? 'error' : 'offline', sent: sent };
      }
      if (!data.ok) {
        return { status: data.error === 'auth' || data.error === 'not_configured' ? 'auth' : 'error', sent: sent };
      }
      markResult(data);
      sent += (data.saved || []).length + (data.duplicate || []).length;
    }
    return { status: 'done', sent: sent };
  }

  global.VegStore = {
    newId: newId,
    todayTaipei: todayTaipei,
    sha256Hex: sha256Hex,
    records: records,
    lastRecord: lastRecord,
    otherStoresLatest: otherStoresLatest,
    historyOf: historyOf,
    stores: stores,
    saveStores: saveStores,
    currentStore: currentStore,
    setCurrentStore: setCurrentStore,
    addLocalStore: addLocalStore,
    commitDraft: commitDraft,
    pending: pending,
    rejectedRecords: rejectedRecords,
    markResult: markResult,
    mergeRemote: mergeRemote,
    draft: draft,
    saveDraft: saveDraft,
    menu: menu,
    saveMenu: saveMenu,
    hash: hash,
    saveHash: saveHash,
    endpoint: endpoint,
    checkPasscode: checkPasscode,
    download: download,
    sync: sync
  };
})(typeof window !== 'undefined' ? window : globalThis);
