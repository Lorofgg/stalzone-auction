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
  DEFAULT: 'r-default', RANK_NEWBIE: 'r-newbie', RANK_STALKER: 'r-stalker',
  RANK_VETERAN: 'r-veteran', RANK_MASTER: 'r-master', RANK_LEGEND: 'r-legend', RANK_SEASON: 'r-season',
};
const QLT_NAME = {
  0: 'Обычный', 1: 'Необычный', 2: 'Особый', 3: 'Редкий', 4: 'Исключительный', 5: 'Легендарный',
  '0': 'Обычный', '1': 'Необычный', '2': 'Особый', '3': 'Редкий', '4': 'Исключительный', '5': 'Легендарный',
};
const RANK_NAME = {
  RANK_NEWBIE: 'Новичок', RANK_STALKER: 'Сталкер', RANK_VETERAN: 'Ветеран',
  RANK_MASTER: 'Мастер', RANK_LEGEND: 'Легенда', RANK_SEASON: 'Сезон',
};

let currentItem = null;
let rawLots = [], rawHistory = [];
let lotsTotal = 0, histTotal = 0;
let lotsPage = 0, histPage = 0;
let activeCategory = '';
let catalogOffset = 0, catalogTotal = 0;
let chartRange = 'week';

const searchInput = $('#searchInput');
const regionSelect = $('#regionSelect');
const fRarity = $('#fRarity');
const fUpg = $('#fUpg');
const fPctFrom = $('#fPctFrom');
const fPctTo = $('#fPctTo');

fetch('/api/status').then(r => r.json()).then(d => {
  $('#modeBadge').textContent = (d.mode || 'demo').toUpperCase();
  if (d.mode === 'production') $('#modeBadge').style.background = '#3dd68c';
}).catch(() => {});

/* ---- app tabs ---- */
$$('.app-tab').forEach(btn => {
  btn.addEventListener('click', () => {
    $$('.app-tab').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    const v = btn.dataset.view;
    $('#viewHome').classList.toggle('hidden', v !== 'home');
    $('#viewMarket').classList.toggle('hidden', v !== 'market');
    // меню категорий только на Рынке
    $('#menuBtn').classList.toggle('hidden', v === 'home');
    if (v === 'home') {
      closeMenu();
      loadDeals();
    }
  });
});
// старт на главной — меню скрыто
$('#menuBtn').classList.add('hidden');

/* ---- home deals ---- */
async function loadDeals() {
  const list = $('#dealsList');
  const load = $('#dealsLoading');
  const err = $('#dealsError');
  list.innerHTML = '';
  load.classList.remove('hidden');
  err.classList.add('hidden');
  try {
    const region = regionSelect?.value || 'RU';
    const r = await fetch(`/api/deals?region=${region}&limit=25`);
    if (!r.ok) throw new Error('Не удалось загрузить');
    const d = await r.json();
    load.classList.add('hidden');
    if (!(d.deals || []).length) {
      list.innerHTML = '<p class="home-hint">Сейчас явных скидок нет — зайди позже.</p>';
      return;
    }
    d.deals.forEach(deal => {
      const it = deal.item || {};
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'deal-card';
      const icon = it.icon
        ? `<img src="${ICON_BASE}${escapeHtml(it.icon)}" alt="" onerror="this.style.display='none'" />`
        : `<span class="deal-fb">${escapeHtml((it.name || '?')[0])}</span>`;
      const sold = deal.sold_day != null ? ` · ~${deal.sold_day}/день` : '';
      const profit = deal.profit != null ? ` · +${formatPrice(deal.profit)}` : '';
      card.innerHTML = `
        <div class="deal-icon">${icon}</div>
        <div class="deal-body">
          <div class="deal-name">${escapeHtml(it.name || '')}</div>
          <div class="deal-meta">лот ${formatPrice(deal.min_price)} · мед. ${formatPrice(deal.median)}${profit}${sold}</div>
        </div>
        <div class="deal-disc">+${deal.discount}%</div>`;
      card.addEventListener('click', () => {
        // переключить на рынок и открыть предмет
        $$('.app-tab').forEach(b => b.classList.toggle('active', b.dataset.view === 'market'));
        $('#viewHome').classList.add('hidden');
        $('#viewMarket').classList.remove('hidden');
        selectItem(it);
      });
      list.appendChild(card);
    });
  } catch (e) {
    load.classList.add('hidden');
    err.textContent = e.message || 'Ошибка';
    err.classList.remove('hidden');
  }
}
$('#refreshDeals')?.addEventListener('click', loadDeals);
loadDeals();

/* ---- menu / categories ---- */
function openMenu() { $('#sideMenu').classList.remove('hidden'); }
function closeMenu() { $('#sideMenu').classList.add('hidden'); }
$('#menuBtn').addEventListener('click', openMenu);
$('#sideClose').addEventListener('click', closeMenu);
$('#sideBackdrop').addEventListener('click', closeMenu);

async function loadCategories() {
  try {
    const r = await fetch('/api/categories');
    const d = await r.json();
    const cats = d.categories || [];
    const total = cats.reduce((s, c) => s + (c.count || 0), 0);
    const box = $('#catList');
    box.innerHTML = '';
    const all = document.createElement('button');
    all.type = 'button';
    all.className = 'side-item' + (!activeCategory ? ' active' : '');
    all.innerHTML = `<span class="side-ico">☰</span><span class="side-name">Все</span><span class="side-count">${total}</span>`;
    all.addEventListener('click', () => selectCategory('', 'Все'));
    box.appendChild(all);
    cats.forEach(c => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'side-item' + (activeCategory === c.id ? ' active' : '');
      btn.innerHTML = `<span class="side-ico">${escapeHtml(c.icon || '·')}</span><span class="side-name">${escapeHtml(c.name)}</span><span class="side-count">${c.count || ''}</span>`;
      btn.addEventListener('click', () => selectCategory(c.id, c.name));
      box.appendChild(btn);
    });
  } catch (e) { console.error(e); }
}

function selectCategory(id, name) {
  activeCategory = id || '';
  $('#activeCatLabel').textContent = name || '';
  closeMenu();
  catalogOffset = 0;
  loadCategories();
  browseCatalog();
  // switch to market
  $$('.app-tab').forEach(b => b.classList.toggle('active', b.dataset.view === 'market'));
  $('#viewHome').classList.add('hidden');
  $('#viewMarket').classList.remove('hidden');
}

async function browseCatalog() {
  showLoading(true);
  $('#results').classList.add('hidden');
  $('#toolbar').classList.add('hidden');
  $('#chartBox').classList.add('hidden');
  $('#suggest').classList.add('hidden');
  try {
    const params = new URLSearchParams();
    if (activeCategory) params.set('category', activeCategory);
    params.set('limit', '80');
    params.set('offset', String(catalogOffset));
    const res = await fetch('/api/search?' + params);
    if (!res.ok) throw new Error('Каталог недоступен');
    const data = await res.json();
    catalogTotal = data.total || 0;
    showLoading(false);
    if (!(data.results || []).length) {
      showError('В категории пусто');
      return;
    }
    showSuggest(data.results, true);
  } catch (e) {
    showLoading(false);
    showError(e.message);
  }
}
loadCategories();

/* ---- filters toggle ---- */
$('#filtersToggle').addEventListener('click', () => {
  const p = $('#filtersPanel');
  const open = p.classList.toggle('hidden');
  $('#filtersArrow').textContent = open ? '▼' : '▲';
});
$('#filtersReset').addEventListener('click', () => {
  fRarity.value = '';
  fUpg.value = '';
  fPctFrom.value = '';
  fPctTo.value = '';
  applySort();
});
[fRarity, fUpg, fPctFrom, fPctTo].forEach(el => el.addEventListener('change', applySort));

$$('.tab').forEach(tab => {
  tab.addEventListener('click', () => {
    $$('.tab').forEach(t => t.classList.remove('active'));
    tab.classList.add('active');
    $('#lotsPanel').classList.toggle('hidden', tab.dataset.tab !== 'lots');
    $('#historyPanel').classList.toggle('hidden', tab.dataset.tab !== 'history');
  });
});

function showLoading(v) {
  $('#loading').classList.toggle('hidden', !v);
  if (v) $('#error').classList.add('hidden');
}
function showError(msg) {
  $('#error').textContent = msg;
  $('#error').classList.remove('hidden');
  $('#results').classList.add('hidden');
  $('#toolbar').classList.add('hidden');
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
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
function lotPrice(lot) {
  if (lot.buyoutPrice) return lot.buyoutPrice;
  if (lot.currentPrice) return lot.currentPrice;
  return lot.startPrice ?? null;
}
function lotUnit(lot) {
  const p = lotPrice(lot), a = lot.amount || 1;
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
  // В API STALZONE заточка = additional.ptn (0..15)
  if (a.ptn != null && a.ptn !== '') return a.ptn;
  return a.upgrade ?? a.enhancement ?? a.level ?? a.upg ?? null;
}
function getPct(a) {
  for (const k of ['pct', 'percent', 'quality_pct', 'stats_random', 'sr', 'roll']) {
    if (a[k] != null && a[k] !== '') return Number(a[k]);
  }
  return null;
}

function rarityShort(row) {
  const a = getAdd(row);
  // только реальные данные лота (qlt), не DEFAULT из базы
  if (a.qlt != null && a.qlt !== '' && QLT_NAME[a.qlt] != null) {
    return { key: String(a.qlt), label: QLT_NAME[a.qlt] };
  }
  const q = String(a.quality || a.rarity || '').toLowerCase();
  if (q) {
    for (const [k, label] of Object.entries(QLT_NAME)) {
      if (q.includes(String(label).toLowerCase()) || q.includes(String(k))) {
        return { key: String(k), label };
      }
    }
  }
  // ранг предмета из базы — только если не DEFAULT
  const rank = currentItem?.color || '';
  if (rank && rank !== 'DEFAULT' && RANK_NAME[rank]) {
    return { key: rank, label: RANK_NAME[rank] };
  }
  return null;
}

/** Фильтр: «Любая» = все; конкретное значение = только лоты С этим полем */
function matchLotFilters(row) {
  const a = getAdd(row);
  if (fRarity.value) {
    const r = rarityShort(row);
    if (!r || r.key !== fRarity.value && r.label !== fRarity.value) return false;
  }
  if (fUpg.value !== '') {
    const u = getUpg(a);
    if (u == null || String(u) !== fUpg.value) return false;
  }
  const pct = getPct(a);
  if (fPctFrom.value !== '') {
    const from = Number(fPctFrom.value);
    if (!Number.isNaN(from) && (pct == null || pct < from)) return false;
  }
  if (fPctTo.value !== '') {
    const to = Number(fPctTo.value);
    if (!Number.isNaN(to) && (pct == null || pct > to)) return false;
  }
  return true;
}

function iconCell(amount) {
  const a = amount || 1;
  const src = currentItem?.icon ? ICON_BASE + currentItem.icon : '';
  const letter = escapeHtml((currentItem?.name || '?').slice(0, 1).toUpperCase());
  const badge = a > 1 ? `<span class="qty-badge">${a}</span>` : '';
  if (src) {
    return `<div class="icon-cell"><img class="row-icon" src="${escapeHtml(src)}" alt="" onerror="this.style.display='none';this.nextElementSibling.classList.remove('hidden');"/><span class="row-icon-fb hidden">${letter}</span>${badge}</div>`;
  }
  return `<div class="icon-cell"><span class="row-icon-fb">${letter}</span>${badge}</div>`;
}

function nameCell(row) {
  const a = getAdd(row);
  const name = currentItem?.name || '—';
  const rar = rarityShort(row);
  const rank = currentItem?.color || '';
  const rankCls = RANK_CLASS[rank] || 'r-default';
  const bits = [];
  if (rar) bits.push(rar.label);
  const upg = getUpg(a);
  if (upg != null && upg !== '') bits.push('+' + upg);
  const pct = getPct(a);
  if (pct != null && !Number.isNaN(pct)) bits.push(pct + '%');
  const sub = bits.length ? bits.join(' · ') : '';
  let rarCls = rankCls;
  if (rar) {
    const map = {
      '5': 'r-legend', '4': 'r-master', '3': 'r-veteran', '2': 'r-stalker', '1': 'r-newbie',
      RANK_LEGEND: 'r-legend', RANK_MASTER: 'r-master', RANK_VETERAN: 'r-veteran',
      RANK_STALKER: 'r-stalker', RANK_NEWBIE: 'r-newbie',
    };
    rarCls = map[rar.key] || rankCls;
  }
  return `<div class="name-cell"><span class="item-title ${rarCls}">${escapeHtml(name)}</span>${sub ? `<span class="item-subline">${escapeHtml(sub)}</span>` : ''}</div>`;
}

function sortLots(list) {
  const mode = $('#sortSelect').value;
  const arr = [...list];
  const cmp = (a, b) => (a == null) - (b == null) || a - b;
  arr.sort((a, b) => {
    switch (mode) {
      case 'price_desc': return cmp(lotPrice(b), lotPrice(a));
      case 'unit_asc': return cmp(lotUnit(a), lotUnit(b));
      case 'unit_desc': return cmp(lotUnit(b), lotUnit(a));
      case 'amount_desc': return cmp(b.amount || 1, a.amount || 1);
      case 'end_asc': return String(a.endTime || '').localeCompare(String(b.endTime || ''));
      case 'end_desc': return String(b.endTime || '').localeCompare(String(a.endTime || ''));
      default: return cmp(lotPrice(a), lotPrice(b));
    }
  });
  return arr;
}
function sortHistory(list) {
  const mode = $('#sortSelect').value;
  const arr = [...list];
  const cmp = (a, b) => (a == null) - (b == null) || a - b;
  arr.sort((a, b) => {
    switch (mode) {
      case 'price_desc': return cmp(b.price, a.price);
      case 'unit_asc': return cmp(histUnit(a), histUnit(b));
      case 'unit_desc': return cmp(histUnit(b), histUnit(a));
      case 'amount_desc': return cmp(b.amount || 1, a.amount || 1);
      case 'end_asc': return String(a.time || '').localeCompare(String(b.time || ''));
      case 'end_desc': return String(b.time || '').localeCompare(String(a.time || ''));
      default: return cmp(a.price, b.price);
    }
  });
  return arr;
}


function rebuildLotFilters() {
  const all = [...rawLots, ...rawHistory];
  const rarSet = new Map();
  const upgSet = new Set();
  let hasPct = false;
  all.forEach(row => {
    const r = rarityShort(row);
    if (r) rarSet.set(r.key, r.label);
    const u = getUpg(getAdd(row));
    if (u != null && u !== '') upgSet.add(String(u));
    if (getPct(getAdd(row)) != null) hasPct = true;
  });

  const curR = fRarity.value;
  fRarity.innerHTML = '<option value="">Любая</option>';
  [...rarSet.entries()].sort((a,b)=>String(a[0]).localeCompare(String(b[0]))).forEach(([k, label]) => {
    const o = document.createElement('option');
    o.value = k; o.textContent = label;
    fRarity.appendChild(o);
  });
  if ([...fRarity.options].some(o => o.value === curR)) fRarity.value = curR;

  const curU = fUpg.value;
  fUpg.innerHTML = '<option value="">Любая</option>';
  [...upgSet].sort((a,b)=>Number(a)-Number(b)).forEach(u => {
    const o = document.createElement('option');
    o.value = u; o.textContent = '+' + u;
    fUpg.appendChild(o);
  });
  if ([...fUpg.options].some(o => o.value === curU)) fUpg.value = curU;

  // спрятать блоки без данных
  fRarity.closest('.f-label').style.display = rarSet.size ? '' : 'none';
  fUpg.closest('.f-label').style.display = upgSet.size ? '' : 'none';
  const pctRow = fPctFrom.closest('.f-row');
  if (pctRow) pctRow.style.display = hasPct ? '' : 'none';
}

function renderLots() {
  rebuildLotFilters();
  const lots = sortLots(rawLots.filter(matchLotFilters));
  const showUnit = lots.some(l => (l.amount || 1) > 1);
  $('#lotsUnitHead').classList.toggle('hidden', !showUnit);
  $('#lotsBody').innerHTML = '';
  if (!lots.length) {
    $('#lotsStats').textContent = rawLots.length ? `Нет лотов по фильтрам (на стр. ${rawLots.length})` : 'Лотов нет';
    updateLotsPager();
    return;
  }
  const units = lots.map(lotUnit).filter(x => x != null);
  const minU = units.length ? Math.min(...units) : null;
  $('#lotsStats').textContent = `Стр. ${lotsPage + 1}: ${lots.length}` + (lotsTotal ? ` · API: ${lotsTotal}` : '') + (minU != null ? ` · от ${formatPrice(Math.round(minU))}/шт` : '');
  lots.forEach(lot => {
    const amount = lot.amount || 1;
    const unit = lotUnit(lot);
    const tr = document.createElement('tr');
    if (unit != null && minU != null && Math.round(unit) === Math.round(minU)) tr.classList.add('best');
    const unitTd = showUnit ? `<td class="col-unit">${amount > 1 ? formatPrice(unit != null ? Math.round(unit) : null) : ''}</td>` : '';
    tr.innerHTML = `<td class="col-icon">${iconCell(amount)}</td><td class="col-name">${nameCell(lot)}</td><td class="col-price price">${formatPrice(lotPrice(lot))}</td>${unitTd}<td class="col-end">${formatEndCell(lot.endTime)}</td>`;
    $('#lotsBody').appendChild(tr);
  });
  updateLotsPager();
}

function renderHistory() {
  const prices = sortHistory(rawHistory.filter(matchLotFilters));
  const showUnit = prices.some(p => (p.amount || 1) > 1);
  $('#histUnitHead').classList.toggle('hidden', !showUnit);
  $('#historyBody').innerHTML = '';
  if (!prices.length) {
    $('#historyStats').textContent = rawHistory.length ? 'Нет продаж по фильтрам' : 'История пуста';
    updateHistPager();
    return;
  }
  // без медианы — только счётчик
  $('#historyStats').textContent = `Стр. ${histPage + 1}: ${prices.length}` + (histTotal ? ` · всего: ${histTotal}` : '');
  prices.forEach(p => {
    const amount = p.amount || 1;
    const unit = histUnit(p);
    const tr = document.createElement('tr');
    const unitTd = showUnit ? `<td class="col-unit">${amount > 1 ? formatPrice(unit != null ? Math.round(unit) : null) : ''}</td>` : '';
    tr.innerHTML = `<td class="col-icon">${iconCell(amount)}</td><td class="col-name">${nameCell(p)}</td><td class="col-price price">${formatPrice(p.price)}</td>${unitTd}<td class="col-end">${formatEndCell(p.time)}</td>`;
    $('#historyBody').appendChild(tr);
  });
  updateHistPager();
}

function applySort() { renderLots(); renderHistory(); }
$('#sortSelect').addEventListener('change', applySort);

function updateLotsPager() {
  const pages = Math.max(1, Math.ceil((lotsTotal || rawLots.length) / PAGE_SIZE));
  $('#lotsPageInfo').textContent = `${lotsPage + 1} / ${pages}`;
  $('#lotsPrev').disabled = lotsPage <= 0;
  $('#lotsNext').disabled = rawLots.length < PAGE_SIZE && (lotsPage + 1) >= pages;
}
function updateHistPager() {
  const pages = Math.max(1, Math.ceil((histTotal || rawHistory.length) / PAGE_SIZE));
  $('#histPageInfo').textContent = `${histPage + 1} / ${pages}`;
  $('#histPrev').disabled = histPage <= 0;
  $('#histNext').disabled = rawHistory.length < PAGE_SIZE && (histPage + 1) >= pages;
}

async function loadLotsPage(itemId, region, page) {
  const offset = page * PAGE_SIZE;
  const r = await fetch(`/api/auction/${region}/${encodeURIComponent(itemId)}/lots?limit=${PAGE_SIZE}&offset=${offset}&sort=buyout_price&order=asc`);
  if (!r.ok) throw new Error('Лоты: ' + r.status);
  return r.json();
}
async function loadHistoryPage(itemId, region, page) {
  const offset = page * PAGE_SIZE;
  const r = await fetch(`/api/auction/${region}/${encodeURIComponent(itemId)}/history?limit=${PAGE_SIZE}&offset=${offset}`);
  if (!r.ok) throw new Error('История: ' + r.status);
  return r.json();
}

async function fetchLotsPage(page) {
  if (!currentItem) return;
  showLoading(true);
  try {
    const data = await loadLotsPage(currentItem.id, regionSelect.value, page);
    const lots = data.lots || [];
    // если offset не сработал (тот же набор) — стоп
    if (page > 0 && rawLots.length && lots.length && JSON.stringify(lots[0]) === JSON.stringify(rawLots[0])) {
      showLoading(false);
      return;
    }
    rawLots = lots;
    lotsTotal = Number(data.total) || lots.length;
    lotsPage = page;
    renderLots();
  } catch (e) { showError(e.message); }
  finally { showLoading(false); }
}
async function fetchHistPage(page) {
  if (!currentItem) return;
  showLoading(true);
  try {
    const data = await loadHistoryPage(currentItem.id, regionSelect.value, page);
    const prices = data.prices || [];
    if (page > 0 && rawHistory.length && prices.length && JSON.stringify(prices[0]) === JSON.stringify(rawHistory[0])) {
      showLoading(false);
      return;
    }
    rawHistory = prices;
    histTotal = Number(data.total) || prices.length;
    histPage = page;
    renderHistory();
  } catch (e) { showError(e.message); }
  finally { showLoading(false); }
}

$('#lotsPrev').addEventListener('click', () => { if (lotsPage > 0) fetchLotsPage(lotsPage - 1); });
$('#lotsNext').addEventListener('click', () => fetchLotsPage(lotsPage + 1));
$('#histPrev').addEventListener('click', () => { if (histPage > 0) fetchHistPage(histPage - 1); });
$('#histNext').addEventListener('click', () => fetchHistPage(histPage + 1));

/* ---- chart ---- */
$$('.range-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    $$('.range-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    chartRange = btn.dataset.range;
    if (currentItem) loadChart(currentItem.id);
  });
});

async function loadChart(itemId) {
  const box = $('#chartBox');
  const empty = $('#chartEmpty');
  const canvas = $('#priceChart');
  box.classList.remove('hidden');
  empty.classList.add('hidden');
  try {
    const r = await fetch(`/api/auction/${regionSelect.value}/${encodeURIComponent(itemId)}/chart?range=${chartRange}`);
    if (!r.ok) throw new Error('chart');
    const d = await r.json();
    const pts = d.points || [];
    if (pts.length < 2) {
      empty.textContent = chartRange === 'day' ? 'Мало продаж за день — открой Неделю' : 'Мало продаж за период';
      empty.classList.remove('hidden');
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }
    drawChart(canvas, pts);
  } catch (e) {
    empty.classList.remove('hidden');
  }
}

function drawChart(canvas, pts) {
  const ctx = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  const prices = pts.map(p => p.price);
  const min = Math.min(...prices), max = Math.max(...prices);
  const pad = 8;
  const span = max - min || 1;
  ctx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#6c8cff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  pts.forEach((p, i) => {
    const x = pad + (i / (pts.length - 1)) * (w - pad * 2);
    const y = h - pad - ((p.price - min) / span) * (h - pad * 2);
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  });
  ctx.stroke();
  // fill
  ctx.lineTo(w - pad, h - pad);
  ctx.lineTo(pad, h - pad);
  ctx.closePath();
  ctx.fillStyle = 'rgba(108,140,255,0.12)';
  ctx.fill();
}

function showSuggest(items, isCatalog) {
  const suggest = $('#suggest');
  suggest.innerHTML = '';
  items.forEach(it => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'suggest-item';
    const iconHtml = it.icon
      ? `<img class="suggest-icon" src="${ICON_BASE}${escapeHtml(it.icon)}" alt="" onerror="this.style.display='none'" />`
      : `<span class="suggest-icon-fb">${escapeHtml((it.name || '?')[0])}</span>`;
    const rankCls = RANK_CLASS[it.color] || '';
    btn.innerHTML = `${iconHtml}<span class="suggest-text"><strong class="${rankCls}">${escapeHtml(it.name)}</strong></span>`;
    btn.addEventListener('click', () => selectItem(it));
    suggest.appendChild(btn);
  });
  if (isCatalog && catalogOffset + items.length < catalogTotal) {
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'suggest-more';
    more.textContent = `Ещё (${Math.min(catalogOffset + items.length, catalogTotal)} / ${catalogTotal})`;
    more.addEventListener('click', async () => {
      catalogOffset += items.length;
      const params = new URLSearchParams();
      if (activeCategory) params.set('category', activeCategory);
      params.set('limit', '80');
      params.set('offset', String(catalogOffset));
      const res = await fetch('/api/search?' + params);
      const data = await res.json();
      more.remove();
      showSuggest([...(suggest.querySelectorAll('.suggest-item').length ? [] : []), ...(data.results || [])], true);
      // simpler: just re-call with append
    });
    // simpler more handler
    more.onclick = async () => {
      catalogOffset += 80;
      showLoading(true);
      try {
        const params = new URLSearchParams();
        if (activeCategory) params.set('category', activeCategory);
        params.set('limit', '80');
        params.set('offset', String(catalogOffset));
        const res = await fetch('/api/search?' + params);
        const data = await res.json();
        showLoading(false);
        const next = data.results || [];
        more.remove();
        next.forEach(it => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'suggest-item';
          const iconHtml = it.icon
            ? `<img class="suggest-icon" src="${ICON_BASE}${escapeHtml(it.icon)}" alt="" onerror="this.style.display='none'" />`
            : `<span class="suggest-icon-fb">${escapeHtml((it.name || '?')[0])}</span>`;
          btn.innerHTML = `${iconHtml}<span class="suggest-text"><strong>${escapeHtml(it.name)}</strong></span>`;
          btn.addEventListener('click', () => selectItem(it));
          suggest.appendChild(btn);
        });
        if (catalogOffset + next.length < catalogTotal) {
          more.textContent = `Ещё (${catalogOffset + next.length} / ${catalogTotal})`;
          suggest.appendChild(more);
        }
      } catch (e) { showLoading(false); }
    };
    suggest.appendChild(more);
  }
  suggest.classList.remove('hidden');
}

async function selectItem(item) {
  currentItem = item;
  $('#suggest').classList.add('hidden');
  searchInput.value = item.name;
  $('#listTitle').textContent = item.name;
  showLoading(true);
  $('#results').classList.add('hidden');
  $('#toolbar').classList.add('hidden');
  lotsPage = 0; histPage = 0;
  try {
    const [lotsData, historyData] = await Promise.all([
      loadLotsPage(item.id, regionSelect.value, 0),
      loadHistoryPage(item.id, regionSelect.value, 0),
    ]);
    rawLots = lotsData.lots || [];
    rawHistory = historyData.prices || [];
    lotsTotal = Number(lotsData.total) || rawLots.length;
    histTotal = Number(historyData.total) || rawHistory.length;
    applySort();
    $('#results').classList.remove('hidden');
    $('#toolbar').classList.remove('hidden');
    loadChart(item.id);
  } catch (e) { showError(e.message || 'Ошибка'); }
  finally { showLoading(false); }
}

async function doSearch() {
  const q = searchInput.value.trim();
  if (!q) { catalogOffset = 0; await browseCatalog(); return; }
  showLoading(true);
  $('#results').classList.add('hidden');
  $('#toolbar').classList.add('hidden');
  $('#chartBox').classList.add('hidden');
  $('#suggest').classList.add('hidden');
  try {
    const params = new URLSearchParams({ q, limit: '80' });
    if (activeCategory) params.set('category', activeCategory);
    const res = await fetch('/api/search?' + params);
    if (!res.ok) throw new Error('Ошибка поиска');
    const data = await res.json();
    const items = data.results || [];
    if (!items.length) { showError('Не найдено'); showLoading(false); return; }
    if (items.length === 1) { await selectItem(items[0]); return; }
    showLoading(false);
    showSuggest(items, false);
  } catch (e) { showError(e.message); showLoading(false); }
}

$('#searchBtn').addEventListener('click', doSearch);
searchInput.addEventListener('keydown', e => { if (e.key === 'Enter') doSearch(); });
