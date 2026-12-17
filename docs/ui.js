// 菜價記錄：畫面共用小工具（記錄頁、歷史頁都會用）
(function (global) {
  'use strict';

  function money(n) {
    return '$' + (Math.round(n * 100) / 100).toString();
  }

  function shortDate(d) {
    const p = String(d).split('-');
    return p.length === 3 ? Number(p[1]) + '/' + Number(p[2]) : d;
  }

  function el(tag, cls, text) {
    const e = global.document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  function storeLabel(s) {
    return s || '未指定店家';
  }

  // 跟上一筆（同一間店）比：回傳 { text, cls }
  function compare(price, unit, last) {
    if (!last) return { text: '這間店第一次記', cls: '' };
    if ((last.unit || '') !== (unit || '')) return { text: '上次單位是「' + last.unit + '」，不比較', cls: '' };
    const d = Math.round((price - last.price) * 100) / 100;
    if (d > 0) return { text: '比上次貴 ' + money(d) + ' ↑', cls: 'up' };
    if (d < 0) return { text: '比上次便宜 ' + money(-d) + ' ↓', cls: 'down' };
    return { text: '跟上次一樣', cls: '' };
  }

  global.VegUI = { money: money, shortDate: shortDate, el: el, storeLabel: storeLabel, compare: compare };
})(window);
