const tg = window.Telegram?.WebApp;
if (tg) {
  tg.ready();
  tg.expand();
  document.documentElement.style.setProperty('--bg', tg.themeParams.bg_color || '#0f1115');
  document.documentElement.style.setProperty('--card', tg.themeParams.secondary_bg_color || '#1a1d24');
  document.documentElement.style.setProperty('--text', tg.themeParams.text_color || '#e6e9ef');
  document.documentElement.style.setProperty('--accent', tg.themeParams.button_color || '#6c8cff');
}

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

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
const filters = $('#filters');
const filterQlt = $('#filterQlt');
const filterPtn = $('#filterPtn');
const filterUpg = $('#filterUpg');
const filterHint = $('#filterHint');
const currentItemEl = $('#currentItem');

let currentItem = null;
let rawLots = [];
let rawHistory = [];

fetch('/api/status')
  .then(r => r.json())
  .then(d => {
    modeBadge.textContent = (d.mode || 'demo').toUpperCase();
    if (d.mode === 'production') modeBadge.style.background = '#3dd68c';
  })
  .catch(() => {});

$$('.tab').forEach(tab => {
  tab.addEventListener('click', () => {
    $$('.tab').forEach(t => t.classList.remove('active'));
    tab.classList.add('active');
    const name = tab.dataset.tab;
    $('#lotsPanel').classList.toggle('hidden', name !== 'lots');
    $('#historyPanel').classList.toggle('hidden', name !== 'history');
  });
});

function showLoading(show) {
  loading.classList.toggle('hidden', !show);
  errorEl.classList.add('hidden');
}

function showError(msg) {
  errorEl.textContent = msg;
  errorEl.classList.remove('hidden');
  results.classList.add('hidden');
}

function formatPrice(n) {
  if (n == null || n === 0) return '—';
  return Number(n).toLocaleString('ru-RU') + ' ₽';
}

function formatDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleString('ru-RU', {
    day: '2-digit', month: '2-digit',
    hour: '2-digit', minute: '2-digit'
  });
}

function getAdditional(row) {
  return (row && typeof row.additional === 'object' && row.additional) ? row.additional : {};
}

function lotPrice(lot) {
  // выкуп, иначе текущая/стартовая ставка
  if (lot.buyoutPrice) return lot.buyoutPrice;
  if (lot.currentPrice) return lot.currentPrice;
  return lot.startPrice ?? null;
}

function variantLabel(row) {
  const a = getAdditional(row);
  const parts = [];
  if (a.qlt != null && a.qlt !== '') parts.push('q' + a.qlt);
  if (a.ptn != null && a.ptn !== '') parts.push('p' + a.ptn);
  const upg = a.upgrade ?? a.enhancement ?? a.level ?? a.upg;
  if (upg != null && upg !== '') parts.push('+' + upg);
  return parts.length ? parts.join(' ') : '—';
}

function uniqueValues(rows, keyFn) {
  const set = new Set();
  rows.forEach(r => {
    const v = keyFn(r);
    if (v != null && v !== '') set.add(String(v));
  });
  return [...set].sort((a, b) => {
    const na = Number(a), nb = Number(b);
    if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
    return a.localeCompare(b, 'ru');
  });
}

function fillSelect(sel, values, labelAll) {
  const cur = sel.value;
  sel.innerHTML = `<option value="">${labelAll}</option>`;
  values.forEach(v => {
    const o = document.createElement('option');
    o.value = v;
    o.textContent = v;
    sel.appendChild(o);
  });
  if ([...sel.options].some(o => o.value === cur)) sel.value = cur;
}

function rebuildFilters() {
  const all = [...rawLots, ...rawHistory];
  const qlts = uniqueValues(all, r => getAdditional(r).qlt);
  const ptns = uniqueValues(all, r => getAdditional(r).ptn);
  const upgs = uniqueValues(all, r => {
    const a = getAdditional(r);
    return a.upgrade ?? a.enhancement ?? a.level ?? a.upg;
  });
  fillSelect(filterQlt, qlts, 'Все');
  fillSelect(filterPtn, ptns, 'Все');
  fillSelect(filterUpg, upgs, 'Все');

  const hasAny = qlts.length || ptns.length || upgs.length;
  filters.classList.toggle('hidden', false);
  filterHint.textContent = hasAny
    ? 'Фильтры по полям лота (qlt / ptn / заточка). Если у предмета в API пустой additional — варианты будут только «Все».'
    : 'У этих лотов API не прислал qlt/ptn/заточку (additional пустой). Фильтры появятся, когда данные будут.';
}

function matchFilters(row) {
  const a = getAdditional(row);
  if (filterQlt.value && String(a.qlt) !== filterQlt.value) return false;
  if (filterPtn.value && String(a.ptn) !== filterPtn.value) return false;
  if (filterUpg.value) {
    const upg = a.upgrade ?? a.enhancement ?? a.level ?? a.upg;
    if (String(upg) !== filterUpg.value) return false;
  }
  return true;
}

function renderLots() {
  const lots = rawLots.filter(matchFilters);
  lotsBody.innerHTML = '';
  if (!lots.length) {
    lotsStats.textContent = 'Активных лотов нет (или отфильтрованы)';
    return;
  }
  lotsStats.textContent = `Лотов: ${lots.length}` + (rawLots.length !== lots.length ? ` из ${rawLots.length}` : '');
  lots.forEach(lot => {
    const amount = lot.amount || 1;
    const price = lotPrice(lot);
    const perUnit = price != null ? Math.round(price / amount) : null;
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${amount}</td>
      <td class="price">${formatPrice(price)}</td>
      <td>${formatPrice(perUnit)}</td>
      <td class="muted">${variantLabel(lot)}</td>
      <td>${formatDate(lot.endTime)}</td>
    `;
    lotsBody.appendChild(tr);
  });
}

function renderHistory() {
  const prices = rawHistory.filter(matchFilters);
  historyBody.innerHTML = '';
  if (!prices.length) {
    historyStats.textContent = 'История пуста (или отфильтрована)';
    return;
  }
  let totalPerUnit = 0, count = 0;
  prices.forEach(p => {
    const amount = p.amount || 1;
    if (p.price != null) {
      totalPerUnit += p.price / amount;
      count++;
    }
  });
  const avg = count ? Math.round(totalPerUnit / count) : null;
  historyStats.textContent =
    `Продажи: ${prices.length}` +
    (rawHistory.length !== prices.length ? ` из ${rawHistory.length}` : '') +
    (avg ? ` • Средняя ≈ ${formatPrice(avg)}` : '');

  prices.forEach(p => {
    const amount = p.amount || 1;
    const perUnit = p.price != null ? Math.round(p.price / amount) : null;
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${amount}</td>
      <td class="price">${formatPrice(p.price)}</td>
      <td>${formatPrice(perUnit)}</td>
      <td class="muted">${variantLabel(p)}</td>
      <td>${formatDate(p.time)}</td>
    `;
    historyBody.appendChild(tr);
  });
}

function applyFilters() {
  renderLots();
  renderHistory();
}

[filterQlt, filterPtn, filterUpg].forEach(el => {
  el.addEventListener('change', applyFilters);
});

async function loadLots(itemId, region) {
  const r = await fetch(`/api/auction/${region}/${encodeURIComponent(itemId)}/lots?limit=100&sort=buyout_price&order=asc`);
  if (!r.ok) throw new Error('Не удалось загрузить лоты');
  return r.json();
}

async function loadHistory(itemId, region) {
  const r = await fetch(`/api/auction/${region}/${encodeURIComponent(itemId)}/history?limit=100`);
  if (!r.ok) throw new Error('Не удалось загрузить историю');
  return r.json();
}

function showSuggest(items) {
  suggest.innerHTML = '';
  if (!items.length) {
    suggest.classList.add('hidden');
    return;
  }
  items.forEach(it => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'suggest-item';
    btn.innerHTML = `<strong>${escapeHtml(it.name)}</strong><span>${escapeHtml(it.id)}${it.category ? ' · ' + escapeHtml(it.category) : ''}</span>`;
    btn.addEventListener('click', () => selectItem(it));
    suggest.appendChild(btn);
  });
  suggest.classList.remove('hidden');
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function selectItem(item) {
  currentItem = item;
  suggest.classList.add('hidden');
  currentItemEl.textContent = `${item.name} (${item.id})`;
  currentItemEl.classList.remove('hidden');
  searchInput.value = item.name;

  const region = regionSelect.value;
  showLoading(true);
  results.classList.add('hidden');

  try {
    const [lotsData, historyData] = await Promise.all([
      loadLots(item.id, region),
      loadHistory(item.id, region),
    ]);
    rawLots = lotsData.lots || [];
    rawHistory = historyData.prices || [];
    rebuildFilters();
    applyFilters();
    results.classList.remove('hidden');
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
  suggest.classList.add('hidden');

  try {
    const searchRes = await fetch(`/api/search?q=${encodeURIComponent(q)}`);
    const searchData = await searchRes.json();
    const items = searchData.results || [];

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
