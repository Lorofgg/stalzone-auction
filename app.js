const tg = window.Telegram?.WebApp;
if (tg) {
  tg.ready();
  tg.expand();
  // Подстраиваем цвета под тему Telegram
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

let currentItemId = null;

// Проверяем режим
fetch('/api/status')
  .then(r => r.json())
  .then(d => {
    modeBadge.textContent = d.mode.toUpperCase();
    if (d.mode === 'production') {
      modeBadge.style.background = '#3dd68c';
    }
  })
  .catch(() => {});

// Табы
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
  if (n == null) return '—';
  return n.toLocaleString('ru-RU') + ' ₽';
}

function formatDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleString('ru-RU', {
    day: '2-digit', month: '2-digit',
    hour: '2-digit', minute: '2-digit'
  });
}

async function loadLots(itemId, region) {
  const r = await fetch(`/api/auction/${region}/${itemId}/lots?limit=30&sort=buyout_price&order=asc`);
  if (!r.ok) throw new Error('Не удалось загрузить лоты');
  return r.json();
}

async function loadHistory(itemId, region) {
  const r = await fetch(`/api/auction/${region}/${itemId}/history?limit=40`);
  if (!r.ok) throw new Error('Не удалось загрузить историю');
  return r.json();
}

function renderLots(data) {
  const lots = data.lots || data || [];
  lotsBody.innerHTML = '';

  if (!lots.length) {
    lotsStats.textContent = 'Активных лотов нет';
    return;
  }

  lotsStats.textContent = `Найдено лотов: ${lots.length}`;

  lots.forEach(lot => {
    const amount = lot.amount || 1;
    const buyout = lot.buyoutPrice ?? lot.currentPrice ?? lot.startPrice;
    const perUnit = buyout != null ? Math.round(buyout / amount) : null;

    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${amount}</td>
      <td class="price">${formatPrice(buyout)}</td>
      <td>${formatPrice(perUnit)}</td>
      <td>${formatDate(lot.endTime)}</td>
    `;
    lotsBody.appendChild(tr);
  });
}

function renderHistory(data) {
  const prices = data.prices || data || [];
  historyBody.innerHTML = '';

  if (!prices.length) {
    historyStats.textContent = 'История пуста';
    return;
  }

  // Считаем среднюю за шт.
  let totalPerUnit = 0;
  let count = 0;
  prices.forEach(p => {
    const amount = p.amount || 1;
    if (p.price) {
      totalPerUnit += p.price / amount;
      count++;
    }
  });
  const avg = count ? Math.round(totalPerUnit / count) : null;
  historyStats.textContent = `Последние продажи: ${prices.length}` + (avg ? ` • Средняя ≈ ${formatPrice(avg)}` : '');

  prices.forEach(p => {
    const amount = p.amount || 1;
    const perUnit = p.price != null ? Math.round(p.price / amount) : null;

    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${amount}</td>
      <td class="price">${formatPrice(p.price)}</td>
      <td>${formatPrice(perUnit)}</td>
      <td>${formatDate(p.time)}</td>
    `;
    historyBody.appendChild(tr);
  });
}

async function doSearch() {
  const q = searchInput.value.trim();
  if (!q) return;

  const region = regionSelect.value;
  showLoading(true);
  results.classList.add('hidden');

  try {
    // 1. Ищем item_id
    const searchRes = await fetch(`/api/search?q=${encodeURIComponent(q)}`);
    const searchData = await searchRes.json();
    const item = searchData.results?.[0];

    if (!item) {
      showError('Предмет не найден');
      return;
    }

    currentItemId = item.id;

    // 2. Грузим лоты и историю параллельно
    const [lotsData, historyData] = await Promise.all([
      loadLots(item.id, region),
      loadHistory(item.id, region)
    ]);

    renderLots(lotsData);
    renderHistory(historyData);

    results.classList.remove('hidden');
  } catch (e) {
    console.error(e);
    showError(e.message || 'Ошибка загрузки данных');
  } finally {
    showLoading(false);
  }
}

searchBtn.addEventListener('click', doSearch);
searchInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') doSearch();
});

// Автофокус
searchInput.focus();
