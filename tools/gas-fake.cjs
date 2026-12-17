// 假的 GAS 環境：在 Node 裡執行真正的 gas/Code.gs，用來測試，不碰真的試算表。
// 模擬重點：沒設純文字格式的欄位，寫入 'YYYY-MM-DD' 會被轉成日期（跟真的試算表一樣）。
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const nodeCrypto = require('crypto');

class FakeSheet {
  constructor(name) {
    this.name = name;
    this.data = [];
    this.textCols = new Set();
    this.frozen = 0;
  }
  getLastRow() {
    let n = this.data.length;
    while (n > 0 && this.data[n - 1].every((v) => v === '' || v === null || v === undefined)) n -= 1;
    return n;
  }
  setFrozenRows(n) { this.frozen = n; }
  getRange(a, b, c, d) {
    const sheet = this;
    if (typeof a === 'string') {
      const col = a.charCodeAt(0) - 64;
      return { setNumberFormat(fmt) { if (fmt === '@') sheet.textCols.add(col); return this; } };
    }
    const row = a; const col = b; const nr = c || 1; const nc = d || 1;
    return {
      getValues() {
        const out = [];
        for (let r = 0; r < nr; r += 1) {
          const src = sheet.data[row - 1 + r] || [];
          const line = [];
          for (let k = 0; k < nc; k += 1) {
            const v = src[col - 1 + k];
            line.push(v === undefined ? '' : v);
          }
          out.push(line);
        }
        return out;
      },
      setValues(values) {
        if (values.length !== nr || values.some((l) => l.length !== nc)) throw new Error('setValues 尺寸不符');
        values.forEach((line, r) => {
          const idx = row - 1 + r;
          while (sheet.data.length <= idx) sheet.data.push([]);
          line.forEach((v, k) => {
            const c2 = col + k;
            let val = v;
            if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !sheet.textCols.has(c2)) {
              val = new Date(v + 'T00:00:00+08:00');
            }
            sheet.data[idx][c2 - 1] = val;
          });
        });
        return this;
      }
    };
  }
}

function createGas(options) {
  const opts = options || {};
  const props = { VEG_PASSCODE: opts.passcode === undefined ? 'test-pass-1234' : opts.passcode };
  const sheets = new Map();
  const ss = {
    getSheetByName: (n) => sheets.get(n) || null,
    insertSheet: (n) => { const s = new FakeSheet(n); sheets.set(n, s); return s; }
  };
  const lockState = { free: opts.lockFree !== false };
  const sandbox = {
    console: opts.quiet ? { log() {}, error() {} } : console,
    SpreadsheetApp: { getActiveSpreadsheet: () => ss },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => (k in props ? props[k] : null),
        setProperty: (k, v) => { props[k] = String(v); }
      })
    },
    LockService: { getScriptLock: () => ({ tryLock: () => lockState.free, releaseLock() {} }) },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: (s) => ({ content: s, setMimeType() { return this; }, getContent() { return s; } })
    },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'sha256' },
      Charset: { UTF_8: 'utf8' },
      computeDigest: (alg, text) => Array.from(nodeCrypto.createHash('sha256').update(String(text), 'utf8').digest())
        .map((b) => (b > 127 ? b - 256 : b)),
      formatDate: (d, tz) => new Intl.DateTimeFormat('sv-SE', { timeZone: tz }).format(d)
    }
  };
  vm.createContext(sandbox);
  const code = fs.readFileSync(path.join(__dirname, '..', 'gas', 'Code.gs'), 'utf8');
  vm.runInContext(code, sandbox, { filename: 'Code.gs' });

  return {
    sandbox,
    sheets,
    props,
    lockState,
    get(params) { return JSON.parse(sandbox.doGet({ parameter: params || {} }).getContent()); },
    post(body) {
      const contents = typeof body === 'string' ? body : JSON.stringify(body);
      return JSON.parse(sandbox.doPost({ postData: { contents } }).getContent());
    },
    hashOf(text) { return nodeCrypto.createHash('sha256').update(text, 'utf8').digest('hex'); }
  };
}

module.exports = { createGas, FakeSheet };
