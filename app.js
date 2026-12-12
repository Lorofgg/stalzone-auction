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

let currentItem = null;
let rawLots = [];
let rawHistory = [];

fetch('/api/status')
  .then((r) => r.json())
  .then((d) => {
    modeBadge.textContent = (d.mode || 'demo').toUpperCase();
    if (d.mode === 'production') modeBadge.style.background = '#3dd68c';
  })
  .catch(() => {});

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
  errorEl.classList.add('hidden');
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
function formatDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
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

function iconCell(amount) {
  const a = amount || 1;
  const src = currentItem?.icon ? ICON_BASE + currentItem.icon : '';
  const letter = escapeHtml((currentItem?.name || currentItem?.id || '?').slice(0, 1).toUpperCase());
  const badge = a > 1 ? `<span class="qty-badge">${a}</span>` : '';
  if (src) {
    return `<div class="icon-cell">
      <img class="row-icon" src="${escapeHtml(src)}" alt="" onerror="this.style.display='none';this.nextElementSibling.classList.remove('hidden');" />
      <span class="row-icon-fb hidden">${letter}</span>
      ${badge}
    </div>`;
  }
  return `<div class="icon-cell">
    <span class="row-icon-fb">${letter}</span>
    ${badge}
  </div>`;
}

function sortLots(list) {
  const mode = sortSelect.value;
  const arr = [...list];
  const cmpNum = (a, b) => (a == null) - (b == null) || a - b;
  arr.sort((a, b) => {
    switch (mode) {
      case 'price_desc':
        return cmpNum(lotPrice(b), lotPrice(a));
      case 'unit_asc':
        return cmpNum(lotUnit(a), lotUnit(b));
      case 'unit_desc':
        return cmpNum(lotUnit(b), lotUnit(a));
      case 'amount_asc':
        return cmpNum(a.amount || 1, b.amount || 1);
      case 'amount_desc':
        return cmpNum(b.amount || 1, a.amount || 1);
      case 'end_asc':
        return String(a.endTime || '').localeCompare(String(b.endTime || ''));
      case 'end_desc':
        return String(b.endTime || '').localeCompare(String(a.endTime || ''));
      case 'price_asc':
      default:
        return cmpNum(lotPrice(a), lotPrice(b));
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
      case 'price_desc':
        return cmpNum(b.price, a.price);
      case 'unit_asc':
        return cmpNum(histUnit(a), histUnit(b));
      case 'unit_desc':
        return cmpNum(histUnit(b), histUnit(a));
      case 'amount_asc':
        return cmpNum(a.amount || 1, b.amount || 1);
      case 'amount_desc':
        return cmpNum(b.amount || 1, a.amount || 1);
      case 'end_asc':
        return String(a.time || '').localeCompare(String(b.time || ''));
      case 'end_desc':
        return String(b.time || '').localeCompare(String(a.time || ''));
      case 'price_asc':
      default:
        return cmpNum(a.price, b.price);
    }
  });
  return arr;
}

function anyStack(rows, amountKey = true) {
  return rows.some((r) => (r.amount || 1) > 1);
}

function renderLots() {
  const lots = sortLots(rawLots);
  const showUnit = anyStack(lots);
  $('#lotsUnitHead').classList.toggle('hidden', !showUnit);
  lotsBody.innerHTML = '';

  if (!lots.length) {
    lotsStats.textContent = 'Активных лотов нет';
    return;
  }

  const units = lots.map(lotUnit).filter((x) => x != null);
  const minU = units.length ? Math.min(...units) : null;
  lotsStats.textContent =
    `Лотов: ${lots.length}` +
    (minU != null ? ` • от ${formatPrice(Math.round(minU))} за шт.` : '');

  lots.forEach((lot) => {
    const amount = lot.amount || 1;
    const price = lotPrice(lot);
    const unit = lotUnit(lot);
    const tr = document.createElement('tr');
    if (unit != null && minU != null && Math.round(unit) === Math.round(minU)) {
      tr.classList.add('best');
    }
    const unitTd = showUnit
      ? `<td class="col-unit">${amount > 1 ? formatPrice(unit != null ? Math.round(unit) : null) : ''}</td>`
      : '';
    tr.innerHTML = `
      <td class="col-icon">${iconCell(amount)}</td>
      <td class="col-price price">${formatPrice(price)}</td>
      ${unitTd}
      <td class="col-end">${formatDate(lot.endTime)}</td>
    `;
    lotsBody.appendChild(tr);
  });
}

function renderHistory() {
  const prices = sortHistory(rawHistory);
  const showUnit = anyStack(prices);
  $('#histUnitHead').classList.toggle('hidden', !showUnit);
  historyBody.innerHTML = '';

  if (!prices.length) {
    historyStats.textContent = 'История пуста';
    return;
  }

  let sum = 0,
    n = 0;
  prices.forEach((p) => {
    const u = histUnit(p);
    if (u != null) {
      sum += u;
      n++;
    }
  });
  const avg = n ? Math.round(sum / n) : null;
  historyStats.textContent =
    `Продажи: ${prices.length}` + (avg != null ? ` • средняя ≈ ${formatPrice(avg)}` : '');

  prices.forEach((p) => {
    const amount = p.amount || 1;
    const unit = histUnit(p);
    const tr = document.createElement('tr');
    const unitTd = showUnit
      ? `<td class="col-unit">${amount > 1 ? formatPrice(unit != null ? Math.round(unit) : null) : ''}</td>`
      : '';
    tr.innerHTML = `
      <td class="col-icon">${iconCell(amount)}</td>
      <td class="col-price price">${formatPrice(p.price)}</td>
      ${unitTd}
      <td class="col-end">${formatDate(p.time)}</td>
    `;
    historyBody.appendChild(tr);
  });
}

function applySort() {
  renderLots();
  renderHistory();
}
sortSelect.addEventListener('change', applySort);

function categoryLabel(cat) {
  if (!cat) return '';
  const map = {
    artefact: 'Артефакт',
    weapon: 'Оружие',
    armor: 'Броня',
    supply: 'Снаряжение',
    medicine: 'Медицина',
    food: 'Еда',
    ammo: 'Патроны',
    attachment: 'Обвес',
    container: 'Контейнер',
    other: 'Прочее',
  };
  return cat
    .split('/')
    .map((p) => map[p] || p.replace(/_/g, ' '))
    .join(' / ');
}

function showSuggest(items) {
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
    btn.innerHTML = `
      ${iconHtml}
      <span class="suggest-text">
        <strong>${escapeHtml(it.name)}</strong>
        <span>${escapeHtml(it.id)}${it.category ? ' · ' + escapeHtml(categoryLabel(it.category)) : ''}</span>
      </span>`;
    btn.addEventListener('click', () => selectItem(it));
    suggest.appendChild(btn);
  });
  suggest.classList.remove('hidden');
}

async function loadLots(itemId, region) {
  const r = await fetch(
    `/api/auction/${region}/${encodeURIComponent(itemId)}/lots?limit=100&sort=buyout_price&order=asc`
  );
  if (!r.ok) throw new Error('Не удалось загрузить лоты');
  return r.json();
}
async function loadHistory(itemId, region) {
  const r = await fetch(
    `/api/auction/${region}/${encodeURIComponent(itemId)}/history?limit=100`
  );
  if (!r.ok) throw new Error('Не удалось загрузить историю');
  return r.json();
}

async function selectItem(item) {
  currentItem = item;
  suggest.classList.add('hidden');
  searchInput.value = item.name;
  listTitle.textContent = item.name;

  const region = regionSelect.value;
  showLoading(true);
  results.classList.add('hidden');
  toolbar.classList.add('hidden');

  try {
    const [lotsData, historyData] = await Promise.all([
      loadLots(item.id, region),
      loadHistory(item.id, region),
    ]);
    rawLots = lotsData.lots || [];
    rawHistory = historyData.prices || [];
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
  if (!q) return;
  showLoading(true);
  results.classList.add('hidden');
  toolbar.classList.add('hidden');
  suggest.classList.add('hidden');

  try {
    const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`);
    const data = await res.json();
    const items = data.results || [];
    if (!items.length) {
      showError('Предмет не найден');
      return;
    }
    if (items.length === 1) {
      await selectItem(items[0]);
      return;
    }
    showLoading(false);
    showSuggest(items);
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
