const tg = window.Telegram?.WebApp;
if (tg) {
  tg.ready();
  tg.expand();
  document.documentElement.style.setProperty('--bg', tg.themeParams.bg_color || '#0f1115');
  document.documentElement.style.setProperty('--card', tg.themeParams.secondary_bg_color || '#1a1d24');
  document.documentElement.style.setProperty('--text', tg.themeParams.text_color || '#e6e9ef');
  document.documentElement.style.setProperty('--accent', tg.themeParams.button_color || '#6c8cff');
}

const $ = (s) => document.querySelector(s);
const $$ = (s) => document.querySelectorAll(s);

const ICON_BASE = 'https://raw.githubusercontent.com/EXBO-Studio/stalzone-database/main/ru';
const PAGE_SIZE = 100;

const RANK_CLASS = {
  DEFAULT: 'r-default',
  RANK_NEWBIE: 'r-newbie',
  RANK_STALKER: 'r-stalker',
  RANK_VETERAN: 'r-veteran',
  RANK_MASTER: 'r-master',
  RANK_LEGEND: 'r-legend',
  RANK_SEASON: 'r-season',
};

const searchInput = $('#searchInput');
const searchBtn = $('#searchBtn');
const regionSelect = $('#regionSelect');
const results = $('#results');
const loading = $('#loading');
const errorEl = $('#error');
const lotsBody = $('#lotsBody');
const historyBody = $('#historyBody');
const lotsStats = $('#lotsStats');
const historyStats = $('#historyStats');
const modeBadge = $('#modeBadge');
const suggest = $('#suggest');
const toolbar = $('#toolbar');
const sortSelect = $('#sortSelect');
const listTitle = $('#listTitle');
const sideMenu = $('#sideMenu');
const menuBtn = $('#menuBtn');
const activeCatLabel = $('#activeCatLabel');
const fQlt = $('#fQlt');
const fUpg = $('#fUpg');
const fPctFrom = $('#fPctFrom');
const fPctTo = $('#fPctTo');

let currentItem = null;
let rawLots = [];
let rawHistory = [];
let lotsTotal = 0;
let histTotal = 0;
let lotsPage = 0;
let histPage = 0;
let activeCategory = '';
let categories = [];
let catalogTotal = 0;
let catalogOffset = 0;

fetch('/api/status')
  .then((r) => r.json())
  .then((d) => {
    modeBadge.textContent = (d.mode || 'demo').toUpperCase();
    if (d.mode === 'production') modeBadge.style.background = '#3dd68c';
  })
  .catch(() => {});

function openMenu() {
  sideMenu.classList.remove('hidden');
  sideMenu.setAttribute('aria-hidden', 'false');
}
function closeMenu() {
  sideMenu.classList.add('hidden');
  sideMenu.setAttribute('aria-hidden', 'true');
}
menuBtn.addEventListener('click', openMenu);
$('#sideClose').addEventListener('click', closeMenu);
$('#sideBackdrop').addEventListener('click', closeMenu);

[fQlt, fUpg, fPctFrom, fPctTo].forEach((el) => {
  el.addEventListener('change', () => {
    renderLots();
    renderHistory();
  });
});

async function loadCategories() {
  try {
    const r = await fetch('/api/categories');
    const d = await r.json();
    categories = d.categories || [];
    const total = categories.reduce((s, c) => s + (c.count || 0), 0);
    const box = $('#catList');
    box.innerHTML = '';

    const allBtn = document.createElement('button');
    allBtn.type = 'button';
    allBtn.className = 'side-item' + (!activeCategory ? ' active' : '');
    allBtn.innerHTML = `<span class="side-ico">☰</span><span class="side-name">Все предметы</span><span class="side-count">${total}</span>`;
    allBtn.addEventListener('click', () => selectCategory('', 'Все предметы'));
    box.appendChild(allBtn);

    categories.forEach((c) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'side-item' + (activeCategory === c.id ? ' active' : '');
      btn.innerHTML = `
        <span class="side-ico">${escapeHtml(c.icon || '·')}</span>
        <span class="side-name">${escapeHtml(c.name)}</span>
        <span class="side-count">${c.count || ''}</span>`;
      btn.addEventListener('click', () => selectCategory(c.id, c.name));
      box.appendChild(btn);
    });
  } catch (e) {
    console.error(e);
  }
}

function selectCategory(id, name) {
  activeCategory = id || '';
  activeCatLabel.textContent = name || '';
  closeMenu();
  errorEl.classList.add('hidden');
  catalogOffset = 0;
  loadCategories(); // refresh active highlight
  browseCatalog();
}

async function browseCatalog() {
  showLoading(true);
  results.classList.add('hidden');
  toolbar.classList.add('hidden');
  suggest.classList.add('hidden');
  try {
    const params = new URLSearchParams();
    if (activeCategory) params.set('category', activeCategory);
    params.set('limit', '80');
    params.set('offset', String(catalogOffset));
    const res = await fetch('/api/search?' + params.toString());
    if (!res.ok) throw new Error('Не удалось загрузить каталог');
    const data = await res.json();
    const items = data.results || [];
    catalogTotal = data.total ?? items.length;
    showLoading(false);
    if (!items.length) {
      showError('В категории пусто');
      return;
    }
    showSuggest(items, true);
  } catch (e) {
    showError(e.message || 'Ошибка');
    showLoading(false);
  }
}

loadCategories();

$$('.tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    $$('.tab').forEach((t) => t.classList.remove('active'));
    tab.classList.add('active');
    const name = tab.dataset.tab;
    $('#lotsPanel').classList.toggle('hidden', name !== 'lots');
    $('#historyPanel').classList.toggle('hidden', name !== 'history');
  });
});

function showLoading(v) {
  loading.classList.toggle('hidden', !v);
  if (v) errorEl.classList.add('hidden');
}
function showError(msg) {
  errorEl.textContent = msg;
  errorEl.classList.remove('hidden');
  results.classList.add('hidden');
  toolbar.classList.add('hidden');
}
function formatPrice(n) {
  if (n == null || n === 0) return '—';
  return Number(n).toLocaleString('ru-RU') + ' ₽';
}
function formatEndCell(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  const time = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  const date = d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });
  return `<span class="end-time">${time}</span><span class="end-date">${date}</span>`;
}
function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function lotPrice(lot) {
  if (lot.buyoutPrice) return lot.buyoutPrice;
  if (lot.currentPrice) return lot.currentPrice;
  return lot.startPrice ?? null;
}
function lotUnit(lot) {
  const p = lotPrice(lot);
  const a = lot.amount || 1;
  return p != null ? p / a : null;
}
function histUnit(p) {
  const a = p.amount || 1;
  return p.price != null ? p.price / a : null;
}
function getAdd(row) {
  return row && typeof row.additional === 'object' && row.additional ? row.additional : {};
}
function getUpg(a) {
  return a.upgrade ?? a.enhancement ?? a.level ?? a.upg ?? a.qlvl ?? null;
}
function getPct(a) {
  // возможные поля процентов в additional
  const keys = ['pct', 'percent', 'quality_pct', 'stats_random', 'sr', 'roll'];
  for (const k of keys) {
    if (a[k] != null && a[k] !== '') return Number(a[k]);
  }
  return null;
}

function matchLotFilters(row) {
  const a = getAdd(row);
  if (fQlt.value !== '' && String(a.qlt) !== fQlt.value) return false;
  if (fUpg.value !== '') {
    const u = getUpg(a);
    if (String(u) !== fUpg.value) return false;
  }
  const pct = getPct(a);
  const from = fPctFrom.value !== '' ? Number(fPctFrom.value) : null;
  const to = fPctTo.value !== '' ? Number(fPctTo.value) : null;
  if (from != null && !Number.isNaN(from)) {
    if (pct == null || pct < from) return false;
  }
  if (to != null && !Number.isNaN(to)) {
    if (pct == null || pct > to) return false;
  }
  return true;
}

function iconCell(amount) {
  const a = amount || 1;
  const src = currentItem?.icon ? ICON_BASE + currentItem.icon : '';
  const letter = escapeHtml((currentItem?.name || currentItem?.id || '?').slice(0, 1).toUpperCase());
  const badge = a > 1 ? `<span class="qty-badge">${a}</span>` : '';
  if (src) {
    return `<div class="icon-cell">
      <img class="row-icon" src="${escapeHtml(src)}" alt="" onerror="this.style.display='none';this.nextElementSibling.classList.remove('hidden');" />
      <span class="row-icon-fb hidden">${letter}</span>${badge}</div>`;
  }
  return `<div class="icon-cell"><span class="row-icon-fb">${letter}</span>${badge}</div>`;
}

const QLT_SHORT = {
  0: 'обыч',
  1: 'необ',
  2: 'особ',
  3: 'редк',
  4: 'искл',
  5: 'лег',
  '0': 'обыч',
  '1': 'необ',
  '2': 'особ',
  '3': 'редк',
  '4': 'искл',
  '5': 'лег',
};
const RANK_SHORT = {
  DEFAULT: 'обыч',
  RANK_NEWBIE: 'нов',
  RANK_STALKER: 'стал',
  RANK_VETERAN: 'вет',
  RANK_MASTER: 'маст',
  RANK_LEGEND: 'лег',
  RANK_SEASON: 'сез',
};

function rarityShort(row) {
  const a = getAdd(row);
  if (a.qlt != null && a.qlt !== '' && QLT_SHORT[a.qlt] != null) {
    return QLT_SHORT[a.qlt];
  }
  // иногда quality строкой
  const q = String(a.quality || a.rarity || '').toLowerCase();
  if (q.includes('legend') || q.includes('лег')) return 'лег';
  if (q.includes('master') || q.includes('маст')) return 'маст';
  if (q.includes('veteran') || q.includes('вет')) return 'вет';
  if (q.includes('stalker') || q.includes('стал')) return 'стал';
  if (q.includes('newbie') || q.includes('нов')) return 'нов';
  const rank = currentItem?.color || '';
  if (RANK_SHORT[rank]) return RANK_SHORT[rank];
  return '';
}

function nameCell(row) {
  const a = getAdd(row);
  const name = currentItem?.name || currentItem?.id || '—';
  const rank = currentItem?.color || '';
  const rankCls = RANK_CLASS[rank] || 'r-default';
  const bits = [];
  const rar = rarityShort(row);
  if (rar) bits.push(rar);
  const upg = getUpg(a);
  if (upg != null && upg !== '') bits.push('+' + upg);
  const pct = getPct(a);
  if (pct != null && !Number.isNaN(pct)) bits.push(pct + '%');
  const sub = bits.length ? bits.join(' · ') : '';
  const rarCls = rar === 'лег' ? 'r-legend' : rar === 'маст' ? 'r-master' : rar === 'вет' ? 'r-veteran' : rar === 'стал' ? 'r-stalker' : rar === 'нов' ? 'r-newbie' : rankCls;
  return `<div class="name-cell">
    <span class="item-title ${rarCls}">${escapeHtml(name)}</span>
    ${sub ? `<span class="item-subline">${escapeHtml(sub)}</span>` : ''}
  </div>`;
}

function sortLots(list) {
  const mode = sortSelect.value;
  const arr = [...list];
  const cmpNum = (a, b) => (a == null) - (b == null) || a - b;
  arr.sort((a, b) => {
    switch (mode) {
      case 'price_desc': return cmpNum(lotPrice(b), lotPrice(a));
      case 'unit_asc': return cmpNum(lotUnit(a), lotUnit(b));
      case 'unit_desc': return cmpNum(lotUnit(b), lotUnit(a));
      case 'amount_asc': return cmpNum(a.amount || 1, b.amount || 1);
      case 'amount_desc': return cmpNum(b.amount || 1, a.amount || 1);
      case 'end_asc': return String(a.endTime || '').localeCompare(String(b.endTime || ''));
      case 'end_desc': return String(b.endTime || '').localeCompare(String(a.endTime || ''));
      default: return cmpNum(lotPrice(a), lotPrice(b));
    }
  });
  return arr;
}

function sortHistory(list) {
  const mode = sortSelect.value;
  const arr = [...list];
  const cmpNum = (a, b) => (a == null) - (b == null) || a - b;
  arr.sort((a, b) => {
    switch (mode) {
      case 'price_desc': return cmpNum(b.price, a.price);
      case 'unit_asc': return cmpNum(histUnit(a), histUnit(b));
      case 'unit_desc': return cmpNum(histUnit(b), histUnit(a));
      case 'amount_asc': return cmpNum(a.amount || 1, b.amount || 1);
      case 'amount_desc': return cmpNum(b.amount || 1, a.amount || 1);
      case 'end_asc': return String(a.time || '').localeCompare(String(b.time || ''));
      case 'end_desc': return String(b.time || '').localeCompare(String(a.time || ''));
      default: return cmpNum(a.price, b.price);
    }
  });
  return arr;
}

function anyStack(rows) {
  return rows.some((r) => (r.amount || 1) > 1);
}
function pageCount(total) {
  const t = Number(total) || 0;
  return Math.max(1, Math.ceil(t / PAGE_SIZE));
}

function updateLotsPager() {
  const pages = pageCount(lotsTotal);
  $('#lotsPageInfo').textContent = `${lotsPage + 1} / ${pages}`;
  $('#lotsPrev').disabled = lotsPage <= 0;
  $('#lotsNext').disabled = lotsPage >= pages - 1 || rawLots.length < PAGE_SIZE;
}
function updateHistPager() {
  const pages = pageCount(histTotal);
  $('#histPageInfo').textContent = `${histPage + 1} / ${pages}`;
  $('#histPrev').disabled = histPage <= 0;
  $('#histNext').disabled = histPage >= pages - 1 || rawHistory.length < PAGE_SIZE;
}

function renderLots() {
  const filtered = rawLots.filter(matchLotFilters);
  const lots = sortLots(filtered);
  const showUnit = anyStack(lots);
  $('#lotsUnitHead').classList.toggle('hidden', !showUnit);
  lotsBody.innerHTML = '';
  if (!lots.length) {
    lotsStats.textContent = rawLots.length
      ? `Нет лотов по фильтрам (из ${rawLots.length} на стр.)`
      : 'Активных лотов нет';
    updateLotsPager();
    return;
  }
  const units = lots.map(lotUnit).filter((x) => x != null);
  const minU = units.length ? Math.min(...units) : null;
  lotsStats.textContent =
    `Стр. ${lotsPage + 1}: ${lots.length} лот.` +
    (lotsTotal ? ` · всего в API: ${lotsTotal}` : '') +
    (minU != null ? ` · от ${formatPrice(Math.round(minU))}/шт` : '');

  lots.forEach((lot) => {
    const amount = lot.amount || 1;
    const price = lotPrice(lot);
    const unit = lotUnit(lot);
    const tr = document.createElement('tr');
    if (unit != null && minU != null && Math.round(unit) === Math.round(minU)) tr.classList.add('best');
    const unitTd = showUnit
      ? `<td class="col-unit">${amount > 1 ? formatPrice(unit != null ? Math.round(unit) : null) : ''}</td>`
      : '';
    tr.innerHTML = `
      <td class="col-icon">${iconCell(amount)}</td>
      <td class="col-name">${nameCell(lot)}</td>
      <td class="col-price price">${formatPrice(price)}</td>
      ${unitTd}
      <td class="col-end">${formatEndCell(lot.endTime)}</td>`;
    lotsBody.appendChild(tr);
  });
  updateLotsPager();
}

function renderHistory() {
  const filtered = rawHistory.filter(matchLotFilters);
  const prices = sortHistory(filtered);
  const showUnit = anyStack(prices);
  $('#histUnitHead').classList.toggle('hidden', !showUnit);
  historyBody.innerHTML = '';
  if (!prices.length) {
    historyStats.textContent = rawHistory.length
      ? `Нет продаж по фильтрам (из ${rawHistory.length} на стр.)`
      : 'История пуста';
    updateHistPager();
    return;
  }
  let sum = 0, n = 0;
  prices.forEach((p) => {
    const u = histUnit(p);
    if (u != null) { sum += u; n++; }
  });
  const avg = n ? Math.round(sum / n) : null;
  historyStats.textContent =
    `Стр. ${histPage + 1}: ${prices.length}` +
    (histTotal ? ` · всего: ${histTotal}` : '') +
    (avg != null ? ` · ср. ≈ ${formatPrice(avg)}` : '');

  prices.forEach((p) => {
    const amount = p.amount || 1;
    const unit = histUnit(p);
    const tr = document.createElement('tr');
    const unitTd = showUnit
      ? `<td class="col-unit">${amount > 1 ? formatPrice(unit != null ? Math.round(unit) : null) : ''}</td>`
      : '';
    tr.innerHTML = `
      <td class="col-icon">${iconCell(amount)}</td>
      <td class="col-name">${nameCell(p)}</td>
      <td class="col-price price">${formatPrice(p.price)}</td>
      ${unitTd}
      <td class="col-end">${formatEndCell(p.time)}</td>`;
    historyBody.appendChild(tr);
  });
  updateHistPager();
}

function applySort() {
  renderLots();
  renderHistory();
}
sortSelect.addEventListener('change', applySort);

function categoryLabel(cat) {
  if (!cat) return '';
  const map = {
    artefact: 'Артефакт', weapon: 'Оружие', armor: 'Броня', supply: 'Снаряжение',
    medicine: 'Медицина', bullet: 'Патроны', attachment: 'Обвес',
    containers: 'Контейнер', backpacks: 'Рюкзак', grenade: 'Граната',
    other: 'Прочее', misc: 'Разное', device: 'Устройство',
  };
  return cat.split('/').map((p) => map[p] || p.replace(/_/g, ' ')).join(' / ');
}

function showSuggest(items, isCatalog) {
  suggest.innerHTML = '';
  if (!items.length) {
    suggest.classList.add('hidden');
    return;
  }
  items.forEach((it) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'suggest-item';
    const iconHtml = it.icon
      ? `<img class="suggest-icon" src="${ICON_BASE}${escapeHtml(it.icon)}" alt="" onerror="this.style.display='none'" />`
      : `<span class="suggest-icon-fb">${escapeHtml((it.name || '?')[0])}</span>`;
    const rankCls = RANK_CLASS[it.color] || '';
    btn.innerHTML = `
      ${iconHtml}
      <span class="suggest-text">
        <strong class="${rankCls}">${escapeHtml(it.name)}</strong>
        <span>${escapeHtml(it.id)}${it.category ? ' · ' + escapeHtml(categoryLabel(it.category)) : ''}</span>
      </span>`;
    btn.addEventListener('click', () => selectItem(it));
    suggest.appendChild(btn);
  });

  if (isCatalog && catalogOffset + items.length < catalogTotal) {
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'suggest-more';
    more.textContent = `Ещё… (${catalogOffset + items.length} / ${catalogTotal})`;
    more.addEventListener('click', async () => {
      catalogOffset += items.length;
      showLoading(true);
      try {
        const params = new URLSearchParams();
        if (activeCategory) params.set('category', activeCategory);
        params.set('limit', '80');
        params.set('offset', String(catalogOffset));
        const res = await fetch('/api/search?' + params.toString());
        const data = await res.json();
        const next = data.results || [];
        showLoading(false);
        // append
        more.remove();
        const prev = [...suggest.querySelectorAll('.suggest-item')].length;
        next.forEach((it) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'suggest-item';
          const iconHtml = it.icon
            ? `<img class="suggest-icon" src="${ICON_BASE}${escapeHtml(it.icon)}" alt="" onerror="this.style.display='none'" />`
            : `<span class="suggest-icon-fb">${escapeHtml((it.name || '?')[0])}</span>`;
          const rankCls = RANK_CLASS[it.color] || '';
          btn.innerHTML = `
            ${iconHtml}
            <span class="suggest-text">
              <strong class="${rankCls}">${escapeHtml(it.name)}</strong>
              <span>${escapeHtml(it.id)}</span>
            </span>`;
          btn.addEventListener('click', () => selectItem(it));
          suggest.appendChild(btn);
        });
        if (catalogOffset + next.length < catalogTotal) {
          more.textContent = `Ещё… (${catalogOffset + next.length} / ${catalogTotal})`;
          suggest.appendChild(more);
        }
      } catch (e) {
        showLoading(false);
        showError(e.message);
      }
    });
    suggest.appendChild(more);
  }

  suggest.classList.remove('hidden');
}

async function loadLotsPage(itemId, region, page) {
  const offset = page * PAGE_SIZE;
  const r = await fetch(
    `/api/auction/${region}/${encodeURIComponent(itemId)}/lots?limit=${PAGE_SIZE}&offset=${offset}&sort=buyout_price&order=asc`
  );
  if (!r.ok) throw new Error('Не удалось загрузить лоты');
  return r.json();
}
async function loadHistoryPage(itemId, region, page) {
  const offset = page * PAGE_SIZE;
  const r = await fetch(
    `/api/auction/${region}/${encodeURIComponent(itemId)}/history?limit=${PAGE_SIZE}&offset=${offset}`
  );
  if (!r.ok) throw new Error('Не удалось загрузить историю');
  return r.json();
}

async function fetchLotsPage(page) {
  if (!currentItem) return;
  showLoading(true);
  try {
    const data = await loadLotsPage(currentItem.id, regionSelect.value, page);
    rawLots = data.lots || [];
    lotsTotal = Number(data.total) || rawLots.length;
    lotsPage = page;
    renderLots();
  } catch (e) {
    showError(e.message || 'Ошибка загрузки лотов');
  } finally {
    showLoading(false);
  }
}
async function fetchHistPage(page) {
  if (!currentItem) return;
  showLoading(true);
  try {
    const data = await loadHistoryPage(currentItem.id, regionSelect.value, page);
    rawHistory = data.prices || [];
    histTotal = Number(data.total) || rawHistory.length;
    histPage = page;
    renderHistory();
  } catch (e) {
    showError(e.message || 'Ошибка загрузки истории');
  } finally {
    showLoading(false);
  }
}

$('#lotsPrev').addEventListener('click', () => { if (lotsPage > 0) fetchLotsPage(lotsPage - 1); });
$('#lotsNext').addEventListener('click', () => { fetchLotsPage(lotsPage + 1); });
$('#histPrev').addEventListener('click', () => { if (histPage > 0) fetchHistPage(histPage - 1); });
$('#histNext').addEventListener('click', () => { fetchHistPage(histPage + 1); });

async function selectItem(item) {
  currentItem = item;
  suggest.classList.add('hidden');
  searchInput.value = item.name;
  listTitle.textContent = item.name;
  const region = regionSelect.value;
  showLoading(true);
  results.classList.add('hidden');
  toolbar.classList.add('hidden');
  lotsPage = 0;
  histPage = 0;
  try {
    const [lotsData, historyData] = await Promise.all([
      loadLotsPage(item.id, region, 0),
      loadHistoryPage(item.id, region, 0),
    ]);
    rawLots = lotsData.lots || [];
    rawHistory = historyData.prices || [];
    lotsTotal = Number(lotsData.total) || rawLots.length;
    histTotal = Number(historyData.total) || rawHistory.length;
    applySort();
    results.classList.remove('hidden');
    toolbar.classList.remove('hidden');
  } catch (e) {
    console.error(e);
    showError(e.message || 'Ошибка загрузки');
  } finally {
    showLoading(false);
  }
}

async function doSearch() {
  const q = searchInput.value.trim();
  if (!q) {
    catalogOffset = 0;
    await browseCatalog();
    return;
  }
  showLoading(true);
  results.classList.add('hidden');
  toolbar.classList.add('hidden');
  suggest.classList.add('hidden');
  try {
    const params = new URLSearchParams();
    params.set('q', q);
    if (activeCategory) params.set('category', activeCategory);
    params.set('limit', '80');
    const res = await fetch('/api/search?' + params.toString());
    if (!res.ok) throw new Error('Ошибка поиска');
    const data = await res.json();
    const items = data.results || [];
    if (!items.length) {
      showError('Предмет не найден');
      showLoading(false);
      return;
    }
    if (items.length === 1) {
      await selectItem(items[0]);
      return;
    }
    showLoading(false);
    showSuggest(items, false);
  } catch (e) {
    console.error(e);
    showError(e.message || 'Ошибка поиска');
    showLoading(false);
  }
}

searchBtn.addEventListener('click', doSearch);
searchInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') doSearch();
});
searchInput.focus();
