// 菜價記錄：GAS 收件程式（綁在「菜價記錄」試算表上）
// 手機網頁（GitHub Pages）把紀錄送來這裡，檢查通行碼後寫進「紀錄」分頁。
// 規則：只能新增，不能刪改舊資料；同一個編號送兩次只會記一筆。

const API_VERSION = 2; // 2：加店家
const SHEET_RECORDS = '紀錄';
const SHEET_MENU = '菜單設定';
const SHEET_STORES = '店家設定';
// 店家放最後一欄（J），舊資料的欄位位置不變
const RECORD_HEADERS = ['編號', '日期', '菜名', '價格', '單位', '有買', '備註', '記錄時間', '上傳時間', '店家'];
const MENU_HEADERS = ['菜名', '單位', '排序', '啟用'];
const STORE_HEADERS = ['店家', '排序', '啟用'];
const DEFAULT_MENU = [
  ['高麗菜', '斤'], ['青江菜', '把'], ['小白菜', '把'], ['地瓜葉', '把'],
  ['空心菜', '把'], ['番茄', '斤'], ['洋蔥', '斤'], ['紅蘿蔔', '斤'],
  ['馬鈴薯', '斤'], ['青椒', '斤'], ['小黃瓜', '斤'], ['香蕉', '斤']
];
const DEFAULT_STORES = ['蔬果行'];
const PASSCODE_PROP = 'VEG_PASSCODE';
const SCHEMA_PROP = 'VEG_SCHEMA'; // 試算表結構升級到第幾版（自動升級用，不用手動改）
const MAX_BATCH = 50;
const MAX_RECORDS_RETURNED = 3000;
const TIME_ZONE = 'Asia/Taipei';

// ---------- 網頁入口 ----------

function doGet(e) {
  const p = (e && e.parameter) || {};
  try {
    if (p.action === 'auth') return json_(Object.assign({ ok: true, version: API_VERSION }, authStatus_(p.h)));
    if (p.action === 'data') {
      const auth = authStatus_(p.h);
      if (!auth.valid) return json_({ ok: false, error: auth.configured ? 'auth' : 'not_configured' });
      ensureSchema_();
      return json_({ ok: true, version: API_VERSION, menu: readMenu_(), stores: readStores_(), records: readRecords_() });
    }
    return json_({ ok: false, error: 'bad_request' });
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: 'server' });
  }
}

function doPost(e) {
  let body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (_) {
    return json_({ ok: false, error: 'bad_request' });
  }
  const auth = authStatus_(body && body.h);
  if (!auth.valid) return json_({ ok: false, error: auth.configured ? 'auth' : 'not_configured' });

  const entries = Array.isArray(body.entries) ? body.entries : null;
  if (!entries || entries.length === 0 || entries.length > MAX_BATCH) {
    return json_({ ok: false, error: 'bad_request' });
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return json_({ ok: false, error: 'busy' });
  try {
    ensureSchema_();
    return json_(Object.assign({ ok: true, version: API_VERSION }, saveEntries_(entries)));
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: 'server' });
  } finally {
    lock.releaseLock();
  }
}

// ---------- 建表／升級（重跑安全，不會蓋掉已有資料） ----------

// 第一次建表時在編輯器手動執行；之後改版不用再跑，網頁第一次連進來會自動升級
function setupSheets() {
  migrateSheets_();
  PropertiesService.getScriptProperties().setProperty(SCHEMA_PROP, String(API_VERSION));
  const configured = authStatus_('').configured;
  console.log('建表完成（版本 ' + API_VERSION + '）。通行碼' +
    (configured ? '已設定' : '還沒設定（到專案設定 → 指令碼屬性新增 ' + PASSCODE_PROP + '，至少 8 個字）'));
}

// 結構還沒升級到這一版才跑；升級過就只多讀一次指令碼屬性
function ensureSchema_() {
  const props = PropertiesService.getScriptProperties();
  if (Number(props.getProperty(SCHEMA_PROP)) >= API_VERSION) return;
  migrateSheets_();
  props.setProperty(SCHEMA_PROP, String(API_VERSION));
}

function migrateSheets_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let records = ss.getSheetByName(SHEET_RECORDS);
  if (!records) records = ss.insertSheet(SHEET_RECORDS);
  if (records.getLastRow() === 0) {
    records.getRange(1, 1, 1, RECORD_HEADERS.length).setValues([RECORD_HEADERS]);
    records.setFrozenRows(1);
  } else {
    // 舊表升級：只補上還沒有的欄位標題（例如第 10 欄「店家」）
    const head = records.getRange(1, 1, 1, RECORD_HEADERS.length).getValues()[0];
    RECORD_HEADERS.forEach(function (h, i) {
      if (head[i] === '' || head[i] === null) records.getRange(1, i + 1, 1, 1).setValues([[h]]);
    });
  }
  // 日期、記錄時間存成純文字，避免試算表自動轉成日期後時區跑掉
  records.getRange('B:B').setNumberFormat('@');
  records.getRange('H:H').setNumberFormat('@');

  let menu = ss.getSheetByName(SHEET_MENU);
  if (!menu) menu = ss.insertSheet(SHEET_MENU);
  if (menu.getLastRow() === 0) {
    const rows = DEFAULT_MENU.map(function (m, i) { return [m[0], m[1], i + 1, '是']; });
    menu.getRange(1, 1, 1, MENU_HEADERS.length).setValues([MENU_HEADERS]);
    menu.getRange(2, 1, rows.length, MENU_HEADERS.length).setValues(rows);
    menu.setFrozenRows(1);
  }

  let stores = ss.getSheetByName(SHEET_STORES);
  if (!stores) stores = ss.insertSheet(SHEET_STORES);
  if (stores.getLastRow() === 0) {
    const rows = DEFAULT_STORES.map(function (s, i) { return [s, i + 1, '是']; });
    stores.getRange(1, 1, 1, STORE_HEADERS.length).setValues([STORE_HEADERS]);
    stores.getRange(2, 1, rows.length, STORE_HEADERS.length).setValues(rows);
    stores.setFrozenRows(1);
  }
}

// ---------- 寫入 ----------

function saveEntries_(entries) {
  const sheet = requireSheet_(SHEET_RECORDS);
  const existing = new Set(readIds_(sheet));
  const now = new Date();
  const rows = [];
  const saved = [];
  const duplicate = [];
  const rejected = [];

  entries.forEach(function (raw) {
    const check = validateEntry_(raw);
    if (!check.ok) {
      rejected.push({ id: safeId_(raw), reason: check.reason });
      return;
    }
    const en = check.entry;
    if (existing.has(en.id)) {
      duplicate.push(en.id);
      return;
    }
    existing.add(en.id);
    rows.push([en.id, en.date, en.item, en.price, en.unit, en.bought ? '是' : '否', en.note, en.createdAt, now, en.store]);
    saved.push(en.id);
  });

  if (rows.length) {
    sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, RECORD_HEADERS.length).setValues(rows);
  }
  return { saved: saved, duplicate: duplicate, rejected: rejected };
}

function validateEntry_(raw) {
  if (!raw || typeof raw !== 'object') return { ok: false, reason: '格式不對' };
  const id = String(raw.id || '');
  if (!/^[A-Za-z0-9-]{8,64}$/.test(id)) return { ok: false, reason: '編號不對' };
  const date = String(raw.date || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, reason: '日期不對' };
  const item = String(raw.item || '').trim();
  if (item.length < 1 || item.length > 20) return { ok: false, reason: '菜名要 1～20 個字' };
  const price = Number(raw.price);
  if (typeof raw.price !== 'number' || !isFinite(price) || price < 0 || price > 100000) {
    return { ok: false, reason: '價格不對' };
  }
  const unit = String(raw.unit || '').trim();
  if (unit.length > 10) return { ok: false, reason: '單位太長' };
  const note = String(raw.note || '').trim();
  if (note.length > 100) return { ok: false, reason: '備註太長' };
  const store = String(raw.store || '').trim();
  if (store.length > 20) return { ok: false, reason: '店家名稱太長' };
  const createdAt = String(raw.createdAt || '').slice(0, 40);
  return {
    ok: true,
    entry: {
      id: id,
      date: date,
      item: safeText_(item),
      price: Math.round(price * 100) / 100,
      unit: safeText_(unit),
      bought: raw.bought !== false,
      note: safeText_(note),
      store: safeText_(store),
      createdAt: createdAt
    }
  };
}

// 文字開頭是 = + - @ 時，試算表會當成公式；前面加 ' 讓它保持純文字
function safeText_(s) {
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function safeId_(raw) {
  const id = raw && typeof raw === 'object' ? String(raw.id || '') : '';
  return id.slice(0, 64);
}

// ---------- 讀取 ----------

function readRecords_() {
  const sheet = requireSheet_(SHEET_RECORDS);
  const last = sheet.getLastRow();
  if (last < 2) return [];
  const start = Math.max(2, last - MAX_RECORDS_RETURNED + 1);
  const values = sheet.getRange(start, 1, last - start + 1, RECORD_HEADERS.length).getValues();
  return values
    .filter(function (r) { return r[0]; })
    .map(function (r) {
      return {
        id: String(r[0]),
        date: toDateText_(r[1]),
        item: plainText_(r[2]),
        price: Number(r[3]),
        unit: plainText_(r[4]),
        bought: r[5] !== '否',
        note: plainText_(r[6]),
        createdAt: String(r[7] || ''),
        store: plainText_(r[9]).trim()
      };
    });
}

function readMenu_() {
  return readSettingRows_(SHEET_MENU, MENU_HEADERS.length, 2, 3).map(function (r) {
    return { name: String(r[0]).trim(), unit: String(r[1] || '').trim() };
  });
}

function readStores_() {
  return readSettingRows_(SHEET_STORES, STORE_HEADERS.length, 1, 2).map(function (r) {
    return { name: String(r[0]).trim() };
  });
}

// 讀設定分頁：第 1 欄是名稱；orderCol／enabledCol 是「排序」「啟用」在第幾欄（從 0 算）
function readSettingRows_(name, width, orderCol, enabledCol) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sheet || sheet.getLastRow() < 2) return [];
  const values = sheet.getRange(2, 1, sheet.getLastRow() - 1, width).getValues();
  return values
    .map(function (r, i) {
      const order = Number(r[orderCol]);
      return {
        row: r,
        order: r[orderCol] !== '' && isFinite(order) ? order : 1000 + i,
        enabled: String(r[enabledCol] || '是').trim() !== '否'
      };
    })
    .filter(function (x) { return String(x.row[0] || '').trim() && x.enabled; })
    .sort(function (a, b) { return a.order - b.order; })
    .map(function (x) { return x.row; });
}

function readIds_(sheet) {
  const last = sheet.getLastRow();
  if (last < 2) return [];
  return sheet.getRange(2, 1, last - 1, 1).getValues().map(function (r) { return String(r[0]); });
}

function toDateText_(v) {
  if (Object.prototype.toString.call(v) === '[object Date]') {
    return Utilities.formatDate(v, TIME_ZONE, 'yyyy-MM-dd');
  }
  return String(v || '');
}

function plainText_(v) {
  const s = String(v === null || v === undefined ? '' : v);
  return s.charAt(0) === "'" ? s.slice(1) : s;
}

// ---------- 通行碼 ----------

// 手機送來的是通行碼的 SHA-256 雜湊，不是通行碼本身
function authStatus_(h) {
  const pass = String(PropertiesService.getScriptProperties().getProperty(PASSCODE_PROP) || '').trim();
  const configured = pass.length >= 8;
  const valid = configured && typeof h === 'string' && h.toLowerCase() === sha256Hex_(pass);
  return { configured: configured, valid: valid };
}

function sha256Hex_(text) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8);
  return bytes.map(function (b) {
    const v = (b + 256) % 256;
    return (v < 16 ? '0' : '') + v.toString(16);
  }).join('');
}

// ---------- 共用 ----------

function requireSheet_(name) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sheet) throw new Error('找不到「' + name + '」分頁，請先執行 setupSheets');
  return sheet;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
