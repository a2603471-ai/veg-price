// 菜價記錄：歷史頁
// 每樣菜一張卡片；每筆標店家，漲跌只跟「同一間店」的上一筆比。
(function (global) {
  'use strict';
  const S = global.VegStore;
  const U = global.VegUI;
  const $ = function (id) { return global.document.getElementById(id); };

  // hist 是新到舊；找 i 之後同一間店的上一筆
  function prevSameStore(hist, i) {
    const store = hist[i].store || '';
    for (let k = i + 1; k < hist.length; k += 1) {
      if ((hist[k].store || '') === store) return hist[k];
    }
    return null;
  }

  function sortedItems() {
    const order = S.menu().map(function (m) { return m.name; });
    const items = Array.from(new Set(S.records().map(function (r) { return r.item; })));
    return items.sort(function (a, b) {
      const ia = order.indexOf(a); const ib = order.indexOf(b);
      return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib) || a.localeCompare(b, 'zh-Hant');
    });
  }

  function card(item) {
    const hist = S.historyOf(item);
    const box = U.el('details', 'card hist');
    const sum = U.el('summary');
    const latest = hist[0];
    const prev = prevSameStore(hist, 0);
    const c = U.compare(latest.price, latest.unit, prev);
    sum.appendChild(U.el('span', 'hist-name', item));
    sum.appendChild(U.el('span', 'hist-latest', U.money(latest.price) + '／' + (latest.unit || '') + '　' + U.shortDate(latest.date)));
    sum.appendChild(U.el('span', 'hist-diff ' + c.cls, U.storeLabel(latest.store) + (prev ? '・' + c.text : '')));
    box.appendChild(sum);

    const ul = U.el('ul', 'hist-rows');
    hist.slice(0, 30).forEach(function (r, i) {
      const p = prevSameStore(hist, i);
      const cc = U.compare(r.price, r.unit, p);
      const li = U.el('li');
      li.appendChild(U.el('span', '', U.shortDate(r.date)));
      li.appendChild(U.el('span', 'hist-store', U.storeLabel(r.store)));
      li.appendChild(U.el('span', '', U.money(r.price) + '／' + (r.unit || '')));
      li.appendChild(U.el('span', 'small ' + cc.cls, p ? cc.text.replace('比上次', '') : ''));
      const tags = (r.bought ? '' : '沒買 ') + (r.rejected ? '被退回' : (r.synced ? '' : '未上傳'));
      li.appendChild(U.el('span', 'tag', tags.trim()));
      ul.appendChild(li);
    });
    box.appendChild(ul);
    return box;
  }

  function render() {
    const list = $('historyList');
    list.textContent = '';
    const items = sortedItems();
    items.forEach(function (item) { list.appendChild(card(item)); });
    $('historyEmpty').hidden = items.length > 0;

    const rej = S.rejectedRecords();
    const rb = $('rejectedBox');
    rb.hidden = rej.length === 0;
    rb.textContent = rej.length
      ? '有 ' + rej.length + ' 筆被雲端退回（' + rej.map(function (r) { return r.item + '：' + r.rejected; }).join('、') + '）'
      : '';
  }

  global.VegHistory = { render: render, prevSameStore: prevSameStore };
})(window);
