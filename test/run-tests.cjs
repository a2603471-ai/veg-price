// 自動測試：後端（gas/Code.gs）＋手機端資料與同步（docs/store.js）
// 用法：node test/run-tests.cjs
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { webcrypto } = require('crypto');
const { createGas } = require('../tools/gas-fake.cjs');

let passed = 0;
const failures = [];
async function test(name, fn) {
  try {
    await fn();
    passed += 1;
  } catch (e) {
    failures.push(name + '：' + e.message);
  }
}
function eq(actual, expected, msg) {
  const a = JSON.stringify(actual); const b = JSON.stringify(expected);
  if (a !== b) throw new Error((msg || '') + ' 預期 ' + b + '，實際 ' + a);
}
function ok(v, msg) { if (!v) throw new Error(msg || '應為真'); }

const PASS = 'test-pass-1234';
function entry(over) {
  return Object.assign({
    id: 'aaaaaaaa-0001', date: '2026-12-17', item: '高麗菜', price: 40, unit: '斤',
    bought: true, note: '', createdAt: '2026-12-17T02:00:00.000Z'
  }, over || {});
}
function ready() {
  const g = createGas({ quiet: true });
  g.sandbox.setupSheets();
  return g;
}

// 讓 store.js 在 Node 跑：假 localStorage、fetch 接到假 GAS
function loadStore(gas, opts) {
  const o = opts || {};
  const mem = new Map();
  const net = { down: false, calls: 0 };
  const win = {
    localStorage: {
      getItem: (k) => (mem.has(k) ? mem.get(k) : null),
      setItem: (k, v) => mem.set(k, String(v))
    },
    crypto: webcrypto,
    navigator: { onLine: true },
    VEG_CONFIG: { endpoint: o.endpoint === undefined ? 'https://fake/exec' : o.endpoint },
    fetch: async (url, init) => {
      net.calls += 1;
      if (net.down) throw new TypeError('Failed to fetch');
      const u = new URL(url);
      const data = init && init.method === 'POST' ? gas.post(init.body) : gas.get(Object.fromEntries(u.searchParams));
      return { json: async () => data };
    }
  };
  const ctx = { window: win, TextEncoder, Intl, URL, Promise, Map, Set, JSON, Math, Date, Array, Object, String, Number };
  ctx.fetch = win.fetch;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'docs', 'store.js'), 'utf8'), ctx);
  return { S: win.VegStore, win, net, mem };
}

(async function main() {
  // ---------- 後端 ----------
  await test('setupSheets 建出三個分頁＋預設菜單與店家，重跑不重複', () => {
    const g = ready();
    g.sandbox.setupSheets();
    eq(g.sheets.get('紀錄').data[0][0], '編號');
    eq(g.sheets.get('紀錄').data[0][9], '店家');
    eq(g.sheets.get('菜單設定').getLastRow(), 13, '菜單列數');
    eq(g.sheets.get('店家設定').getLastRow(), 2, '店家列數');
  });

  await test('舊表升級：只有 9 欄標題＋舊資料，重跑 setupSheets 補上「店家」、舊資料不動', () => {
    const g = createGas({ quiet: true });
    const old = g.sandbox.SpreadsheetApp.getActiveSpreadsheet().insertSheet('紀錄');
    const head = ['編號', '日期', '菜名', '價格', '單位', '有買', '備註', '記錄時間', '上傳時間'];
    old.getRange(1, 1, 1, 9).setValues([head]);
    old.textCols.add(2);
    old.getRange(2, 1, 1, 9).setValues([['aaaaaaaa-0001', '2026-12-17', '高麗菜', 35, '斤', '是', '', 'x', 'y']]);
    g.sandbox.setupSheets();
    eq(old.data[0][9], '店家');
    eq(old.data[1].slice(0, 9), ['aaaaaaaa-0001', '2026-12-17', '高麗菜', 35, '斤', '是', '', 'x', 'y']);
    const rec = g.get({ action: 'data', h: g.hashOf(PASS) }).records[0];
    eq([rec.item, rec.store], ['高麗菜', '']);
  });

  await test('自動升級：舊表不用跑 setupSheets，第一次上傳就補欄、建店家分頁，之後不再重跑', () => {
    const g = createGas({ quiet: true });
    const ss = g.sandbox.SpreadsheetApp.getActiveSpreadsheet();
    const old = ss.insertSheet('紀錄');
    old.getRange(1, 1, 1, 9).setValues([['編號', '日期', '菜名', '價格', '單位', '有買', '備註', '記錄時間', '上傳時間']]);
    old.textCols.add(2);
    old.getRange(2, 1, 1, 9).setValues([['aaaaaaaa-0009', '2026-12-17', '番茄', 60, '斤', '是', '', 'x', 'y']]);
    ss.insertSheet('菜單設定').getRange(1, 1, 2, 4).setValues([['菜名', '單位', '排序', '啟用'], ['番茄', '斤', 1, '是']]);
    const r = g.post({ h: g.hashOf(PASS), entries: [entry({ store: '全聯' })] });
    eq(r.saved, ['aaaaaaaa-0001']);
    eq(old.data[0][9], '店家');
    eq(old.data[1].slice(0, 4), ['aaaaaaaa-0009', '2026-12-17', '番茄', 60], '舊資料不動');
    eq(old.data[2][9], '全聯');
    eq(g.props.VEG_SCHEMA, '2');
    eq(g.sheets.get('菜單設定').getLastRow(), 2, '已有的菜單不覆蓋');
    g.sheets.delete('店家設定');
    g.post({ h: g.hashOf(PASS), entries: [entry({ id: 'aaaaaaaa-0002' })] });
    ok(!g.sheets.has('店家設定'), '升級過就不再重跑');
  });

  await test('自動升級：通行碼錯的請求不會動到試算表', () => {
    const g = createGas({ quiet: true });
    g.post({ h: g.hashOf('wrong-pass'), entries: [entry()] });
    g.get({ action: 'data', h: g.hashOf('wrong-pass') });
    eq(g.sheets.size, 0);
  });

  await test('寫入店家；店家太長退回；auth 帶版本 2', () => {
    const g = ready();
    const r = g.post({
      h: g.hashOf(PASS),
      entries: [entry({ store: '全聯' }), entry({ id: 'aaaaaaaa-0002', store: '一二三四五六七八九十一二三四五六七八九十一' })]
    });
    eq(r.saved, ['aaaaaaaa-0001']);
    eq(r.rejected.length, 1);
    eq(g.sheets.get('紀錄').data[1][9], '全聯');
    eq(g.get({ action: 'auth', h: 'x' }).version, 2);
    eq(g.get({ action: 'data', h: g.hashOf(PASS) }).records[0].store, '全聯');
  });

  await test('店家清單：停用的不回、依排序', () => {
    const g = ready();
    const s = g.sheets.get('店家設定');
    s.getRange(3, 1, 2, 3).setValues([['全聯', 0, '是'], ['關掉的店', 2, '否']]);
    eq(g.get({ action: 'data', h: g.hashOf(PASS) }).stores, [{ name: '全聯' }, { name: '蔬果行' }]);
  });

  await test('沒設通行碼：一律擋下', () => {
    const g = createGas({ passcode: '', quiet: true });
    g.sandbox.setupSheets();
    eq(g.post({ h: g.hashOf(''), entries: [entry()] }).error, 'not_configured');
    eq(g.get({ action: 'auth', h: 'x' }).configured, false);
  });

  await test('通行碼少於 8 字視為沒設定', () => {
    const g = createGas({ passcode: 'short', quiet: true });
    eq(g.get({ action: 'auth', h: g.hashOf('short') }).valid, false);
  });

  await test('通行碼錯誤：寫入與讀取都擋，沒有寫進試算表', () => {
    const g = ready();
    eq(g.post({ h: g.hashOf('wrong-pass'), entries: [entry()] }).error, 'auth');
    eq(g.get({ action: 'data', h: g.hashOf('wrong-pass') }).error, 'auth');
    eq(g.sheets.get('紀錄').getLastRow(), 1);
  });

  await test('通行碼正確：auth 回 valid（前後空白忽略）', () => {
    const g = createGas({ passcode: '  ' + PASS + '  ', quiet: true });
    eq(g.get({ action: 'auth', h: g.hashOf(PASS) }).valid, true);
  });

  await test('正常寫入一筆，欄位正確', () => {
    const g = ready();
    const r = g.post({ h: g.hashOf(PASS), entries: [entry()] });
    eq(r.saved, ['aaaaaaaa-0001']);
    const row = g.sheets.get('紀錄').data[1];
    eq(row.slice(0, 8), ['aaaaaaaa-0001', '2026-12-17', '高麗菜', 40, '斤', '是', '', '2026-12-17T02:00:00.000Z']);
    eq(Object.prototype.toString.call(row[8]), '[object Date]', '上傳時間是日期');
  });

  await test('同一編號送兩次只記一筆', () => {
    const g = ready();
    g.post({ h: g.hashOf(PASS), entries: [entry()] });
    const r = g.post({ h: g.hashOf(PASS), entries: [entry(), entry()] });
    eq(r.saved, []);
    eq(r.duplicate, ['aaaaaaaa-0001', 'aaaaaaaa-0001']);
    eq(g.sheets.get('紀錄').getLastRow(), 2);
  });

  await test('同一批裡重複的編號也只記一次', () => {
    const g = ready();
    const r = g.post({ h: g.hashOf(PASS), entries: [entry(), entry({ price: 50 })] });
    eq(r.saved.length, 1);
    eq(r.duplicate.length, 1);
  });

  await test('格式錯的被退回、好的照寫', () => {
    const g = ready();
    const r = g.post({
      h: g.hashOf(PASS),
      entries: [
        entry({ id: 'bad id!' }), entry({ id: 'aaaaaaaa-0002', price: '40' }), entry({ id: 'aaaaaaaa-0003', price: -1 }),
        entry({ id: 'aaaaaaaa-0004', date: '12/17' }), entry({ id: 'aaaaaaaa-0005', item: '' }),
        entry({ id: 'aaaaaaaa-0006', item: '一二三四五六七八九十一二三四五六七八九十一' }),
        entry({ id: 'aaaaaaaa-0007', price: 35.5 })
      ]
    });
    eq(r.saved, ['aaaaaaaa-0007']);
    eq(r.rejected.length, 6);
  });

  await test('一批超過 50 筆或空的整批不收', () => {
    const g = ready();
    const many = Array.from({ length: 51 }, (_, i) => entry({ id: 'bbbbbbbb-' + String(i).padStart(4, '0') }));
    eq(g.post({ h: g.hashOf(PASS), entries: many }).error, 'bad_request');
    eq(g.post({ h: g.hashOf(PASS), entries: [] }).error, 'bad_request');
    eq(g.post('不是 JSON').error, 'bad_request');
  });

  await test('公式開頭的文字會加單引號，讀回來時拿掉', () => {
    const g = ready();
    g.post({ h: g.hashOf(PASS), entries: [entry({ item: '=SUM(A1)', note: '+886' })] });
    eq(g.sheets.get('紀錄').data[1][2], "'=SUM(A1)");
    const rec = g.get({ action: 'data', h: g.hashOf(PASS) }).records[0];
    eq([rec.item, rec.note], ['=SUM(A1)', '+886']);
  });

  await test('鎖拿不到時回 busy，不寫入', () => {
    const g = ready();
    g.lockState.free = false;
    eq(g.post({ h: g.hashOf(PASS), entries: [entry()] }).error, 'busy');
    eq(g.sheets.get('紀錄').getLastRow(), 1);
  });

  await test('讀取：日期欄被改成日期格式也能讀回 YYYY-MM-DD', () => {
    const g = ready();
    g.sheets.get('紀錄').textCols.clear(); // 模擬有人把純文字格式改掉
    g.post({ h: g.hashOf(PASS), entries: [entry()] });
    ok(g.sheets.get('紀錄').data[1][1] instanceof Date, '被轉成日期');
    eq(g.get({ action: 'data', h: g.hashOf(PASS) }).records[0].date, '2026-12-17');
  });

  await test('菜單：停用的不回傳，依排序', () => {
    const g = ready();
    const m = g.sheets.get('菜單設定');
    m.getRange(2, 3, 1, 2).setValues([[99, '是']]); // 高麗菜排到最後
    m.getRange(3, 4, 1, 1).setValues([['否']]); // 青江菜停用
    const menu = g.get({ action: 'data', h: g.hashOf(PASS) }).menu;
    eq(menu.length, 11);
    eq(menu[menu.length - 1].name, '高麗菜');
    ok(!menu.some((x) => x.name === '青江菜'), '青江菜不該出現');
  });

  await test('未知的 action 回 bad_request', () => {
    eq(ready().get({ action: 'nope' }).error, 'bad_request');
  });

  // ---------- 手機端 ----------
  async function withHash(g, opts) {
    const st = loadStore(g, opts);
    st.S.saveHash(await st.S.sha256Hex(PASS));
    return st;
  }

  await test('手機雜湊跟後端算的一樣', async () => {
    const g = ready();
    const { S } = loadStore(g);
    eq(await S.sha256Hex(PASS), g.hashOf(PASS));
    const r = await S.checkPasscode('  ' + PASS + ' ');
    eq([r.valid, r.configured], [true, true]);
  });

  await test('儲存→上傳→標成已同步', async () => {
    const g = ready();
    const { S } = await withHash(g);
    S.commitDraft([entry(), entry({ id: 'aaaaaaaa-0002', item: '番茄', price: 60 })]);
    eq(S.pending().length, 2);
    const r = await S.sync();
    eq(r.status, 'done');
    eq(S.pending().length, 0);
    eq(g.sheets.get('紀錄').getLastRow(), 3);
  });

  await test('斷線：資料留在手機，恢復後補傳、不重複', async () => {
    const g = ready();
    const { S, net } = await withHash(g);
    S.commitDraft([entry()]);
    net.down = true;
    eq((await S.sync()).status, 'offline');
    eq(S.pending().length, 1);
    net.down = false;
    eq((await S.sync()).status, 'done');
    eq((await S.sync()).status, 'nothing');
    eq(g.sheets.get('紀錄').getLastRow(), 2);
  });

  await test('上傳成功但手機沒收到回應：重送時後端當重複、手機標已同步', async () => {
    const g = ready();
    const { S } = await withHash(g);
    S.commitDraft([entry()]);
    g.post({ h: g.hashOf(PASS), entries: [entry()] }); // 模擬上次其實送到了
    eq((await S.sync()).status, 'done');
    eq(S.pending().length, 0);
    eq(g.sheets.get('紀錄').getLastRow(), 2);
  });

  await test('通行碼錯誤：回 auth，資料留在手機', async () => {
    const g = ready();
    const { S } = loadStore(g);
    S.saveHash(g.hashOf('wrong-pass'));
    S.commitDraft([entry()]);
    eq((await S.sync()).status, 'auth');
    eq(S.pending().length, 1);
  });

  await test('沒設網址或通行碼：need-setup，不連網', async () => {
    const g = ready();
    const { S, net } = loadStore(g, { endpoint: '' });
    S.commitDraft([entry()]);
    eq((await S.sync()).status, 'need-setup');
    eq(net.calls, 0);
  });

  await test('被退回的不再重送，也不算待上傳', async () => {
    const g = ready();
    const { S } = await withHash(g);
    S.commitDraft([entry({ id: 'aaaaaaaa-0009', price: -5 })]);
    eq((await S.sync()).status, 'done');
    eq(S.pending().length, 0);
    eq(S.rejectedRecords().length, 1);
  });

  await test('超過 50 筆會分批上傳', async () => {
    const g = ready();
    const { S, net } = await withHash(g);
    S.commitDraft(Array.from({ length: 120 }, (_, i) => entry({ id: 'cccccccc-' + String(i).padStart(4, '0') })));
    eq((await S.sync()).sent, 120);
    eq(net.calls, 3);
    eq(g.sheets.get('紀錄').getLastRow(), 121);
  });

  await test('上次價格：取日期最新的一筆', async () => {
    const g = ready();
    const { S } = loadStore(g);
    S.commitDraft([
      entry({ id: 'dddddddd-0001', date: '2026-12-10', price: 35, createdAt: '2026-12-10T02:00:00.000Z' }),
      entry({ id: 'dddddddd-0002', date: '2026-12-03', price: 30 }),
      entry({ id: 'dddddddd-0003', date: '2026-12-10', price: 38, createdAt: '2026-12-10T05:00:00.000Z' })
    ]);
    eq(S.lastRecord('高麗菜').price, 38);
    eq(S.historyOf('高麗菜').map((r) => r.price), [38, 35, 30]);
    eq(S.lastRecord('番茄'), null);
  });

  await test('從雲端下載：補進手機沒有的、標已同步、更新菜單', async () => {
    const g = ready();
    g.post({ h: g.hashOf(PASS), entries: [entry(), entry({ id: 'aaaaaaaa-0002', item: '洋蔥', price: 30 })] });
    const { S } = await withHash(g);
    S.commitDraft([entry()]); // 手機已有其中一筆但沒標同步
    eq(await S.download(), 1);
    eq(S.records().length, 2);
    eq(S.pending().length, 0);
    eq(S.menu().length, 12);
  });

  await test('同時按兩次同步只跑一次', async () => {
    const g = ready();
    const { S, net } = await withHash(g);
    S.commitDraft([entry()]);
    await Promise.all([S.sync(), S.sync()]);
    eq(net.calls, 1);
  });

  await test('分店比較：上次價格只看同一間店，其他店各取最新', async () => {
    const g = ready();
    const { S } = loadStore(g);
    S.commitDraft([
      entry({ id: 'eeeeeeee-0001', date: '2026-12-10', price: 35, store: '蔬果行' }),
      entry({ id: 'eeeeeeee-0002', date: '2026-12-15', price: 42, store: '全聯' }),
      entry({ id: 'eeeeeeee-0003', date: '2026-12-12', price: 40, store: '全聯' }),
      entry({ id: 'eeeeeeee-0004', date: '2026-12-01', price: 30 })
    ]);
    eq(S.lastRecord('高麗菜', '蔬果行').price, 35);
    eq(S.lastRecord('高麗菜', '全聯').price, 42);
    eq(S.lastRecord('高麗菜', '').price, 30, '沒店家的舊資料自成一組');
    eq(S.lastRecord('高麗菜').price, 42, '不給店家＝不分店');
    eq(S.otherStoresLatest('高麗菜', '蔬果行').map((r) => r.store + r.price), ['全聯42', '30']);
  });

  await test('店家：預設蔬果行、記住選擇、手機臨時新增不重複', async () => {
    const g = ready();
    const { S } = loadStore(g);
    eq(S.currentStore(), '蔬果行');
    S.addLocalStore('市場');
    S.addLocalStore('市場');
    S.setCurrentStore('市場');
    eq(S.stores().map((s) => s.name), ['蔬果行', '市場']);
    eq(S.currentStore(), '市場');
  });

  await test('上傳帶店家；下載更新店家清單', async () => {
    const g = ready();
    g.sheets.get('店家設定').getRange(3, 1, 1, 3).setValues([['全聯', 2, '是']]);
    const { S } = await withHash(g);
    S.commitDraft([entry({ store: '全聯' })]);
    eq((await S.sync()).status, 'done');
    eq(g.sheets.get('紀錄').data[1][9], '全聯');
    await S.download();
    eq(S.stores().map((s) => s.name), ['蔬果行', '全聯']);
  });

  await test('在試算表補店家後，下載會更新手機上的舊紀錄', async () => {
    const g = ready();
    const { S } = await withHash(g);
    S.commitDraft([entry()]);
    await S.sync();
    eq(S.records()[0].store, '');
    g.sheets.get('紀錄').getRange(2, 10, 1, 1).setValues([['蔬果行']]);
    eq(await S.download(), 0);
    eq([S.records().length, S.records()[0].store, S.records()[0].synced], [1, '蔬果行', true]);
  });

  await test('舊版後端沒回店家清單時，不會清掉手機的店家', async () => {
    const g = ready();
    const { S } = loadStore(g);
    S.addLocalStore('市場');
    S.saveStores(undefined);
    S.saveStores([]);
    eq(S.stores().map((s) => s.name), ['蔬果行', '市場']);
  });

  console.log('通過 ' + passed + ' 項，失敗 ' + failures.length + ' 項');
  failures.forEach((f) => console.log('  ✗ ' + f));
  process.exit(failures.length ? 1 : 0);
})();
