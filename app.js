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

function switchView(v) {
  try {
    $$('.app-tab, .nav-item').forEach(b => {
      b.classList.toggle('active', b.dataset.view === v);
    });
    $('#viewHome')?.classList.toggle('hidden', v !== 'home');
    $('#viewMarket')?.classList.toggle('hidden', v !== 'market');
    $('#viewPortfolio')?.classList.toggle('hidden', v !== 'portfolio');
    $('#viewPlayer')?.classList.toggle('hidden', v !== 'player');
    $('#viewProfile')?.classList.toggle('hidden', v !== 'profile');
    // меню категорий только на Рынке
    $('#menuBtn')?.classList.toggle('hidden', v !== 'market');
    if (v === 'home') {
      try { closeMenu(); } catch {}
      loadHome();
      try { loadMovers(); } catch {}
    }
    if (v === 'profile') {
      try { refreshProfile(); } catch {}
    }
    if (v === 'portfolio') {
      try { renderPortfolio(); } catch (e) { console.error(e); }
    }
  } catch (e) { console.error('switchView', e); }
}

const ICON_BASE = 'https://raw.githubusercontent.com/EXBO-Studio/stalzone-database/main/ru';

/* ---- premium access ---- */
let isPremium = false;

function tgUid() {
  try {
    return window.Telegram?.WebApp?.initDataUnsafe?.user?.id || null;
  } catch { return null; }
}

async function checkAccess() {
  const uid = tgUid();
  const wall = $('#paywall');
  const prem = $('#homePremium');
  if (!uid) {
    isPremium = false;
    if (wall) wall.classList.remove('hidden');
    if (prem) prem.classList.add('is-locked');
    return false;
  }
  try {
    const r = await fetch('/api/access?user_id=' + uid);
    if (!r.ok) throw new Error('access ' + r.status);
    const d = await r.json();
    isPremium = !!d.premium;
    window.isAdmin = !!d.admin;
    if (wall) wall.classList.toggle('hidden', isPremium);
    if (prem) prem.classList.toggle('is-locked', !isPremium);
    const st = $('#paywallStatus');
    if (st) {
      if (d.admin) st.textContent = 'Админ — полный доступ';
      else if (d.until && d.until !== 'admin') st.textContent = 'Активно до ' + String(d.until).slice(0, 16).replace('T', ' ');
      else st.textContent = '';
    }
    const ap = $('#adminPanel');
    if (ap) ap.classList.toggle('hidden', !d.admin);
    return isPremium;
  } catch (e) {
    console.error(e);
    return false;
  }
}

$('#paywallRefresh')?.addEventListener('click', async () => {
  const ok = await checkAccess();
  if (ok) loadHome();
});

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

const searchInput = $('#search');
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
  btn.addEventListener('click', () => switchView(btn.dataset.view));
});
// старт на главной — меню скрыто
$('#menuBtn')?.classList.add('hidden');

/* ---- home deals + feed + alerts + favs ---- */
let _allDeals = [];
const FAV_KEY = 'sz_favs';

function getFavs() {
  try { return JSON.parse(localStorage.getItem(FAV_KEY) || '[]'); } catch { return []; }
}
function setFavs(arr) {
  localStorage.setItem(FAV_KEY, JSON.stringify(arr.slice(0, 30)));
}

function updateFavSearchBtn() {
  const btn = $('#favSearchBtn');
  if (!btn) return;
  const item = currentItem;
  if (!item || !item.id) {
    btn.classList.add('hidden');
    return;
  }
  btn.classList.remove('hidden');
  btn.textContent = isFav(item.id) ? '★' : '☆';
  btn.onclick = () => {
    toggleFav(item);
    btn.textContent = isFav(item.id) ? '★' : '☆';
  };
}

function isFav(id) { return getFavs().some(f => f.id === id); }
function toggleFav(item) {
  if (!item || !item.id) return;
  let favs = getFavs().filter(f => f.id !== item.id);
  if (!isFav(item.id)) favs.unshift({ id: item.id, name: item.name, icon: item.icon });
  setFavs(favs);
  renderFavs();
}

function openItemFromHome(item, preset) {
  if (!item) return;
  window._lotPreset = preset || null;
  $$('.app-tab, .nav-item').forEach(b => b.classList.toggle('active', b.dataset.view === 'market'));
  $('#viewHome')?.classList.add('hidden');
  $('#viewPortfolio')?.classList.add('hidden');
  $('#viewPlayer')?.classList.add('hidden');
  $('#viewProfile')?.classList.add('hidden');
  $('#viewMarket')?.classList.remove('hidden');
  $('#menuBtn')?.classList.remove('hidden');
  selectItem(item);
  updateFavSearchBtn();
}

function dealCard(deal) {
  const it = deal.item || {};
  const card = document.createElement('button');
  card.type = 'button';
  card.className = 'deal-card';
  const icon = it.icon
    ? `<img src="${ICON_BASE}${escapeHtml(it.icon)}" alt="" onerror="this.style.display='none'" />`
    : `<span class="deal-fb">${escapeHtml((it.name || '?')[0])}</span>`;
  const sold = deal.sold_day != null ? ` · ~${deal.sold_day}/день` : '';
  const profit = deal.profit != null ? ` · +${formatPrice(deal.profit)}` : '';
  const bits = [];
  if (deal.rarity) bits.push(deal.rarity);
  if (deal.upgrade != null && deal.upgrade !== '' && Number(deal.upgrade) >= 0) bits.push('+' + deal.upgrade);
  const rarLine = bits.length ? `<div class="deal-rar">${escapeHtml(bits.join(' · '))}</div>` : '';
  card.innerHTML = `
    <div class="deal-icon">${icon}</div>
    <div class="deal-body">
      <div class="deal-name">${escapeHtml(it.name || '')}</div>
      ${rarLine}
      <div class="deal-meta">лот ${formatPrice(deal.min_price)} · мед. ${formatPrice(deal.median)}${profit}${sold}</div>
    </div>
    <div class="deal-disc">+${deal.discount}%</div>`;
  card.addEventListener('click', () => openItemFromHome(it, { qlt: deal.qlt, ptn: deal.ptn ?? deal.upgrade }));
  return card;
}

function lotFeedCard(row, mode) {
  const it = row.item || {};
  const card = document.createElement('button');
  card.type = 'button';
  card.className = 'deal-card';
  const icon = it.icon
    ? `<img src="${ICON_BASE}${escapeHtml(it.icon)}" alt="" onerror="this.style.display='none'" />`
    : `<span class="deal-fb">${escapeHtml((it.name || '?')[0])}</span>`;
  let meta = formatPrice(row.price);
  if (row.amount > 1) meta += ` · ×${row.amount} · ${formatPrice(row.unit)}/шт`;
  else if (mode === 'stacks') meta += ` · ${formatPrice(row.unit)}/шт`;
  if (mode === 'ending' && row.endTime) {
    const d = new Date(row.endTime);
    meta += ' · до ' + d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  }
  if (mode === 'liquid') meta = `~${row.sold_day != null ? row.sold_day : '?'} прод./день`;
  card.innerHTML = `
    <div class="deal-icon">${icon}</div>
    <div class="deal-body">
      <div class="deal-name">${escapeHtml(it.name || '')}</div>
      <div class="deal-meta">${meta}</div>
    </div>`;
  card.addEventListener('click', () => openItemFromHome(it));
  return card;
}

function renderDealsFiltered() {
  const list = $('#dealsList');
  if (!list) return;
  list.classList.add('deals-h');
  list.innerHTML = '';
  const min = Number($('#dealMinPct')?.value || 3);
  const filtered = _allDeals.filter(d => (d.discount || 0) >= min);
  if (!filtered.length) {
    list.innerHTML = '<p class="home-hint">Нет лотов от ' + min + '% — подвинь ползунок.</p>';
    return;
  }
  filtered.forEach(d => list.appendChild(dealCard(d)));
}

async function loadDeals() {
  const list = $('#dealsList');
  const load = $('#dealsLoading');
  const err = $('#dealsError');
  if (!list) return;
  list.classList.add('deals-h');
  list.innerHTML = '';
  if (load) { load.classList.remove('hidden'); load.textContent = 'Считаем выгодные…'; }
  err?.classList.add('hidden');
  try {
    const region = regionSelect?.value || 'RU';
    const uid = tgUid(); const r = await fetch(`/api/deals?region=${region}&limit=15${uid ? '&user_id='+uid : ''}`);
    if (!r.ok) throw new Error('Не удалось загрузить');
    const d = await r.json();
    load?.classList.add('hidden');
    _allDeals = d.deals || [];
    renderDealsFiltered();
  } catch (e) {
    load?.classList.add('hidden');
    if (err) { err.textContent = e.message || String(e); err.classList.remove('hidden'); }
  }
}

async function loadFeed() {
  try {
    const region = regionSelect?.value || 'RU';
    const uid = tgUid(); const r = await fetch(`/api/feed?region=${region}${uid ? '&user_id='+uid : ''}`);
    if (!r.ok) return;
    const d = await r.json();
    const sum = $('#homeSummary');
    if (sum) sum.textContent = `Индекс: ${d.items_total || '—'} предметов · ${region}` + (d.cached ? ' · кэш' : '');
    const fill = (id, rows, mode) => {
      const el = $(id);
      if (!el) return;
      el.classList.add('deals-h');
      el.innerHTML = '';
      if (!(rows || []).length) {
        el.innerHTML = '<p class="home-hint">Пусто</p>';
        return;
      }
      rows.forEach(row => el.appendChild(lotFeedCard(row, mode)));
    };
    fill('#endingList', d.ending, 'ending');
    fill('#newestList', d.newest, 'newest');
    fill('#stacksList', d.stacks, 'stacks');
    fill('#liquidList', d.liquid, 'liquid');
  } catch (e) {
    console.error(e);
  }
}

function renderFavs() {
  const el = $('#favList');
  if (!el) return;
  el.classList.add('deals-h');
  el.innerHTML = '';
  const favs = getFavs();
  if (!favs.length) {
    el.innerHTML = '<p class="home-hint">Пока пусто</p>';
    return;
  }
  favs.forEach(it => {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'deal-card';
    const icon = it.icon
      ? `<img src="${ICON_BASE}${escapeHtml(it.icon)}" alt="" onerror="this.style.display='none'" />`
      : `<span class="deal-fb">★</span>`;
    card.innerHTML = `<div class="deal-icon">${icon}</div><div class="deal-body"><div class="deal-name">${escapeHtml(it.name || '')}</div><div class="deal-meta">избранное</div></div>`;
    card.addEventListener('click', () => openItemFromHome(it));
    el.appendChild(card);
  });
}

function tgUserId() {
  try {
    return window.Telegram?.WebApp?.initDataUnsafe?.user?.id || null;
  } catch { return null; }
}

async function syncAlerts() {
  const id = tgUserId();
  if (!id) return;
  const on = $('#alertToggle')?.checked ?? true;
  const min_pct = Number($('#alertMinPct')?.value || 10);
  try {
    await fetch('/api/alerts/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: id, on, min_pct }),
    });
  } catch (e) { console.error(e); }
}

async function loadHome() {
  const ok = await checkAccess();
  renderFavs();
  if (!ok) {
    showLockedPlaceholders();
    return;
  }
  loadFeed().then(() => { if (activeFeed !== 'deals') renderFeedList(); }).catch(console.error);
  loadDeals().then(() => { if (activeFeed === 'deals') renderFeedList(); }).catch(console.error);
  const id = tgUserId();
  if (id) {
    try {
      const r = await fetch('/api/alerts/status?chat_id=' + id);
      if (r.ok) {
        const s = await r.json();
        if ($('#alertToggle')) $('#alertToggle').checked = !!s.on;
        if ($('#alertMinPct') && s.min_pct) {
          $('#alertMinPct').value = s.min_pct;
          if ($('#alertMinVal')) $('#alertMinVal').textContent = s.min_pct + '%';
        }
      }
    } catch {}
  }
}

$('#refreshDeals')?.addEventListener('click', () => { loadDeals(); loadFeed(); });
$('#dealMinPct')?.addEventListener('input', () => {
  const v = $('#dealMinPct').value;
  if ($('#dealMinVal')) $('#dealMinVal').textContent = v + '%';
  renderDealsFiltered();
});
$('#alertMinPct')?.addEventListener('input', () => {
  if ($('#alertMinVal')) $('#alertMinVal').textContent = $('#alertMinPct').value + '%';
});
$('#alertToggle')?.addEventListener('change', syncAlerts);
$('#alertMinPct')?.addEventListener('change', syncAlerts);

function goMarketSearch(q) {
  switchView('market');
  if ($('#search')) {
    $('#search').value = q || '';
    doSearch();
  }
}
$('#homeSearchBtn')?.addEventListener('click', () => goMarketSearch($('#homeSearch')?.value || ''));
$('#homeSearch')?.addEventListener('keydown', e => {
  if (e.key === 'Enter') goMarketSearch($('#homeSearch').value);
});

loadHome();

/* ---- menu / categories ---- */
function openMenu() { $('#sideMenu')?.classList.remove('hidden'); }
function closeMenu() { $('#sideMenu')?.classList.add('hidden'); }
$('#menuBtn')?.addEventListener('click', openMenu);
$('#sideClose')?.addEventListener('click', closeMenu);
$('#sideBackdrop')?.addEventListener('click', closeMenu);

async function loadCategories() {
  try {
    const r = await fetch('/api/categories');
    const d = await r.json();
    const cats = d.categories || [];
    window._catCache = cats;
    const total = cats.reduce((s, c) => s + (c.count || 0), 0);
    const box = $('#catList');
    if (!box) return;
    box.innerHTML = '';
    const all = document.createElement('button');
    all.type = 'button';
    all.className = 'side-item' + (!activeCategory ? ' active' : '');
    all.innerHTML = `<span class="side-ico">☰</span><span class="side-name">Все предметы</span><span class="side-count">${total}</span>`;
    all.addEventListener('click', () => applyCategory('', 'Все предметы', '', true));
    box.appendChild(all);
    cats.forEach(c => {
      const wrap = document.createElement('div');
      wrap.className = 'side-cat-wrap' + (activeCategory === c.id ? ' open' : '');
      const hasSubs = (c.subs || []).length > 0;
      const row = document.createElement('div');
      row.className = 'side-item-row' + (activeCategory === c.id && !activeSub ? ' active' : '');

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'side-item side-item-main';
      btn.innerHTML = `<span class="side-ico">${escapeHtml(c.icon || '·')}</span><span class="side-name">${escapeHtml(c.name)}</span><span class="side-count">${c.count || ''}</span>`;
      // клик по названию = вся категория, закрыть меню
      btn.addEventListener('click', () => applyCategory(c.id, c.name, '', true));
      row.appendChild(btn);

      if (hasSubs) {
        const chev = document.createElement('button');
        chev.type = 'button';
        chev.className = 'side-chev-btn';
        chev.setAttribute('aria-label', 'Подкатегории');
        chev.textContent = wrap.classList.contains('open') ? '▾' : '›';
        chev.addEventListener('click', e => {
          e.stopPropagation();
          const open = !wrap.classList.contains('open');
          box.querySelectorAll('.side-cat-wrap.open').forEach(w => {
            if (w !== wrap) {
              w.classList.remove('open');
              const b = w.querySelector('.side-chev-btn');
              if (b) b.textContent = '›';
            }
          });
          wrap.classList.toggle('open', open);
          chev.textContent = open ? '▾' : '›';
        });
        row.appendChild(chev);
      }
      wrap.appendChild(row);

      if (hasSubs) {
        const subBox = document.createElement('div');
        subBox.className = 'side-subs';
        (c.subs || []).forEach(s => {
          const sb = document.createElement('button');
          sb.type = 'button';
          sb.className = 'side-sub' + (activeCategory === c.id && activeSub === s.id ? ' active' : '');
          sb.innerHTML = `<span>${escapeHtml(s.name)}</span><span class="side-count">${s.count || ''}</span>`;
          sb.addEventListener('click', e => {
            e.stopPropagation();
            applyCategory(c.id, c.name + ' / ' + s.name, s.id, true);
          });
          subBox.appendChild(sb);
        });
        wrap.appendChild(subBox);
      }
      box.appendChild(wrap);
    });
  } catch (e) { console.error(e); }
}

/** closeMenu=true только когда выбор окончательный */
function applyCategory(id, name, sub, closeMenuFlag) {
  activeCategory = id || '';
  activeSub = sub || '';
  const lab = $('#activeCatLabel');
  if (lab) lab.textContent = name || '';
  catalogOffset = 0;
  $$('.nav-item').forEach(b => b.classList.toggle('active', b.dataset.view === 'market'));
  $('#viewHome')?.classList.add('hidden');
  $('#viewMarket')?.classList.remove('hidden');
  browseCatalog();
  if (closeMenuFlag) {
    closeMenu();
    loadCategories(); // обновить active-подсветку
  } else {
    // обновить подсветку без пересборки всего (меню открыто)
    const box = $('#catList');
    if (box) {
      box.querySelectorAll('.side-item').forEach(el => el.classList.remove('active'));
      box.querySelectorAll('.side-sub').forEach(el => el.classList.remove('active'));
    }
  }
}

function selectCategory(id, name, sub) {
  applyCategory(id, name, sub, true);
}

async function browseCatalog() {
  showLoading(true);
  $('#results').classList.add('hidden');
  $('#toolbar').classList.add('hidden');
  $('#chartBox').classList.add('hidden');
  $('#suggest').classList.add('hidden');
  $('#greedyWrap')?.classList.add('hidden');
  try {
    const params = new URLSearchParams();
    if (activeCategory) params.set('category', activeCategory);
    if (activeSub) params.set('sub', activeSub);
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
$('#filtersToggle')?.addEventListener('click', () => {
  const p = $('#filtersPanel');
  const open = p.classList.toggle('hidden');
  $('#filtersArrow').textContent = open ? '▼' : '▲';
});
function updatePctLabel() {
  const a = Number(fPctFrom.value) || 85;
  const b = Number(fPctTo.value) || 175;
  const lo = Math.min(a, b), hi = Math.max(a, b);
  const el = document.getElementById('pctLabel');
  const fv = document.getElementById('pctFromVal');
  const tv = document.getElementById('pctToVal');
  if (el) el.textContent = (lo <= 85 && hi >= 175) ? 'любой' : (lo + '% – ' + hi + '%');
  if (fv) fv.textContent = lo + '%';
  if (tv) tv.textContent = hi + '%';
}

$('#filtersReset')?.addEventListener('click', () => {
  if (fRarity) fRarity.value = '';
  if (fUpg) fUpg.value = '';
  if (fPctFrom) fPctFrom.value = 85;
  if (fPctTo) fPctTo.value = 175;
  updatePctLabel();
  applySort();
});
[fRarity, fUpg].forEach(el => el?.addEventListener('change', () => {
  applySort();
  if (currentItem) loadChart(currentItem.id);
}));
[fPctFrom, fPctTo].forEach(el => {
  el?.addEventListener('input', () => {
    // не даём from > to визуально — меняем местами при фильтре
    updatePctLabel();
    applySort();
  });
});
updatePctLabel();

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
const fmt = (n) => formatPrice(n);
function fmtTime(t) {
  if (!t) return '—';
  const d = new Date(t);
  return d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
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
  // STALZONE: quality roll = additional.stats_random (1.0 = 100%, до ~1.75 = 175%)
  if (a.stats_random != null && a.stats_random !== '') {
    const n = Number(a.stats_random);
    if (!Number.isNaN(n)) {
      if (n > 0 && n <= 3) return Math.round(n * 1000) / 10; // 1.019 -> 101.9
      if (n > 3) return n; // уже в процентах
    }
  }
  for (const k of ['pct', 'percent', 'quality_pct', 'sr', 'roll']) {
    if (a[k] != null && a[k] !== '') {
      const n = Number(a[k]);
      if (!Number.isNaN(n)) {
        if (n > 0 && n <= 3) return Math.round(n * 1000) / 10;
        return n;
      }
    }
  }
  return null;
}

function rarityShort(row) {
  const a = getAdd(row);
  // только реальные данные лота (qlt), не DEFAULT из базы
  if (a.qlt != null && a.qlt !== '') {
    const k = String(a.qlt);
    const label = QLT_NAME[k] || QLT_NAME[a.qlt] || k;
    return { key: k, label };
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
  if (fRarity && fRarity.value !== '') {
    const want = String(fRarity.value);
    const q = a.qlt;
    let ok = false;
    if (q != null && q !== '') {
      ok = String(q) === want || Number(q) === Number(want);
    }
    if (!ok) {
      const r = rarityShort(row);
      if (r) ok = String(r.key) === want || String(r.label) === want;
    }
    if (!ok) return false;
  }
  // заточка только если фильтр реально выбран (не пустой)
  if (fUpg && fUpg.value !== '' && fUpg.value != null) {
    const u = getUpg(a);
    if (u == null || String(u) !== String(fUpg.value)) return false;
  }
  const pct = getPct(a);
  let from = Number(fPctFrom.value);
  let to = Number(fPctTo.value);
  if (Number.isNaN(from)) from = 85;
  if (Number.isNaN(to)) to = 175;
  const lo = Math.min(from, to);
  const hi = Math.max(from, to);
  // 85–175 = без фильтра
  if (!(lo <= 85 && hi >= 175)) {
    if (pct == null || Number.isNaN(pct)) return false;
    if (pct < lo || pct > hi) return false;
  }
  // жадные лоты: цена >> медианы истории
  if ($('#fGreedy')?.checked) {
    const med = getSessionMedian();
    const u = lotUnit(row) || (row.price && row.amount ? row.price/row.amount : row.price);
    if (med && u && u > med * 10) return false;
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
  const pct = getPct(a);
  const upg = getUpg(a);
  const bits = [];
  if (rar) {
    let s = rar.label;
    if (pct != null && !Number.isNaN(pct)) s += '/' + (Number(pct) % 1 ? Number(pct).toFixed(2) : String(pct)) + '%';
    bits.push(s);
  } else if (pct != null && !Number.isNaN(pct)) {
    bits.push(Number(pct).toFixed(2) + '%');
  }
  if (upg != null && upg !== '') bits.push('+' + upg);
  const sub = bits.length ? bits.join(' · ') : '';
  const qltCls = {
    '0': 'qlt-0', '1': 'qlt-1', '2': 'qlt-2', '3': 'qlt-3', '4': 'qlt-4', '5': 'qlt-5',
  };
  const rarCls = (rar && qltCls[String(rar.key)]) ? qltCls[String(rar.key)] : 'qlt-0';
  return `<div class="name-cell"><span class="item-title ${rarCls}">${escapeHtml(name)}</span>${sub ? `<span class="item-subline ${rarCls}">${escapeHtml(sub)}</span>` : ''}</div>`;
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
      case 'upg_desc': return cmp(Number(getUpg(getAdd(b))), Number(getUpg(getAdd(a))));
      case 'upg_asc': return cmp(Number(getUpg(getAdd(a))), Number(getUpg(getAdd(b))));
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
  let hasUpg = false;
  let hasPct = false;
  all.forEach(row => {
    const r = rarityShort(row);
    if (r) rarSet.set(r.key, r.label);
    const u = getUpg(getAdd(row));
    if (u != null && u !== '') hasUpg = true;
    if (getPct(getAdd(row)) != null) hasPct = true;
  });

  const curR = fRarity.value;
  fRarity.innerHTML = '<option value="">Любая</option>';
  [...rarSet.entries()].sort((a,b) => Number(a[0]) - Number(b[0]) || String(a[0]).localeCompare(String(b[0]))).forEach(([k, label]) => {
    const o = document.createElement('option');
    o.value = k; o.textContent = label;
    fRarity.appendChild(o);
  });
  if ([...fRarity.options].some(o => o.value === curR)) fRarity.value = curR;

  // Полный список заточек 0..15, не только то что на странице
  const curU = fUpg.value;
  fUpg.innerHTML = '<option value="">Любая</option>';
  for (let i = 0; i <= 15; i++) {
    const o = document.createElement('option');
    o.value = String(i);
    o.textContent = '+' + i;
    fUpg.appendChild(o);
  }
  if (curU !== '' && [...fUpg.options].some(o => o.value === curU)) fUpg.value = curU;

  fRarity.closest('.f-label').style.display = rarSet.size ? '' : 'none';
  fUpg.closest('.f-label').style.display = hasUpg ? '' : 'none';
  const pctBlock = document.getElementById('pctBlock');
  if (pctBlock) pctBlock.style.display = hasPct ? '' : 'none';
}

function renderLots() {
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
    const price = lotPrice(lot);
    const nameHtml = nameCell(lot);
    tr.innerHTML = `<td class="col-icon">${iconCell(amount)}</td><td class="col-name">${nameHtml}<button type="button" class="buy-lot-btn" data-buy="1">＋ Купил</button></td><td class="col-price price">${formatPrice(price)}</td>${unitTd}<td class="col-end">${formatEndCell(lot.endTime)}</td>`;
    const buyBtn = tr.querySelector('[data-buy]');
    if (buyBtn) {
      buyBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!currentItem) return;
        const unit = lotUnit(lot) || price;
        const cost = Math.round(unit) * amount;
        addToPortfolio({
          id: currentItem.id,
          name: currentItem.name,
          icon: currentItem.icon || '',
          buy: Math.round(unit),
          amount: amount,
        });
        setPfBalance(pfBalance() - cost);
        addDayPnL(-cost, 'buy');
        buyBtn.textContent = '✓ В портфеле';
        buyBtn.disabled = true;
      });
    }
    $('#lotsBody').appendChild(tr);
  });
  updateLotsPager();
  try { updatePriceRec(); } catch {}
}

function renderHistory() {
  // filters already built on item load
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
$('#sortSelect')?.addEventListener('change', applySort);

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

$('#lotsPrev')?.addEventListener('click', () => { if (lotsPage > 0) fetchLotsPage(lotsPage - 1); });
$('#lotsNext')?.addEventListener('click', () => fetchLotsPage(lotsPage + 1));
$('#histPrev')?.addEventListener('click', () => { if (histPage > 0) fetchHistPage(histPage - 1); });
$('#histNext')?.addEventListener('click', () => fetchHistPage(histPage + 1));

/* ---- chart ---- */
$$('.range-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    $$('.range-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    chartRange = btn.dataset.range;
    if (currentItem) loadChart(currentItem.id);
  });
});

let chartPoints = [];

async function loadChart(itemId) {
  const box = $('#chartBox');
  const empty = $('#chartEmpty');
  const canvas = $('#priceChart');
  const tip = $('#chartTip');
  if (!box || !canvas) return;
  box.classList.remove('hidden');
  empty.classList.add('hidden');
  if (tip) tip.classList.add('hidden');
  const days = chartRange === 'day' ? 1 : chartRange === 'month' ? 30 : 7;
  try {
    let all = Array.isArray(rawHistory) ? [...rawHistory] : [];
    for (let page = 0; page < 6 && all.length < 600; page++) {
      const r = await fetch(`/api/auction/${regionSelect.value}/${encodeURIComponent(itemId)}/history?limit=200&offset=${page * 200}`);
      if (!r.ok) break;
      const d = await r.json();
      const batch = d.prices || [];
      if (!batch.length) break;
      const seen = new Set(all.map(p => p.time + ':' + p.price + ':' + (p.amount || 1)));
      for (const p of batch) {
        const k = p.time + ':' + p.price + ':' + (p.amount || 1);
        if (!seen.has(k)) { all.push(p); seen.add(k); }
      }
      if (batch.length < 200) break;
    }
    const now = Date.now();
    const cutoff = now - days * 86400000;
    // фильтр редкости из панели, если выбран
    const rarFilter = fRarity?.value || '';
    let pts = [];
    for (const p of all) {
      if (p.price == null || p.price <= 0) continue;
      const t = new Date(p.time).getTime();
      if (!t || Number.isNaN(t) || t < cutoff || t > now + 60000) continue;
      const a = p.amount || 1;
      const unit = Math.round(p.price / a);
      if (unit < 1) continue;
      if (rarFilter) {
        const add = p.additional || {};
        const q = add.qlt != null ? String(add.qlt) : '';
        if (q !== String(rarFilter)) continue;
      }
      pts.push({ t: p.time, ts: t, price: unit });
    }
    pts.sort((a, b) => a.ts - b.ts);
    // убираем выбросы для оси (оставляем точки, но клипаем шкалу)
    if (pts.length >= 5) {
      const sorted = pts.map(p => p.price).sort((a, b) => a - b);
      const lo = sorted[Math.floor(sorted.length * 0.05)];
      const hi = sorted[Math.floor(sorted.length * 0.95)];
      // выкидываем совсем безумные (×8 от медианы)
      const med = sorted[Math.floor(sorted.length / 2)] || 1;
      pts = pts.filter(p => p.price <= med * 8 && p.price >= med / 8);
      if (pts.length < 2) {
        pts = [];
        for (const p of all) {
          if (p.price == null) continue;
          const t = new Date(p.time).getTime();
          if (!t || t < cutoff) continue;
          pts.push({ t: p.time, ts: t, price: Math.round(p.price / (p.amount || 1)) });
        }
        pts.sort((a, b) => a.ts - b.ts);
      }
      pts._yMin = lo;
      pts._yMax = hi;
    }
    chartPoints = pts;
    if (pts.length < 2) {
      empty.textContent = all.length ? ('Мало точек за ' + (days === 1 ? '24ч' : days + 'д')) : 'Нет продаж';
      empty.classList.remove('hidden');
      const ctx = canvas.getContext('2d');
      ctx.setTransform(1,0,0,1,0,0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }
    const scroll = $('#chartScroll');
    const box = $('#chartBox');
    const cssW = Math.max(
      (scroll && scroll.clientWidth) || (box && box.clientWidth) || 300,
      260
    );
    const cssH = 180;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.style.width = '100%';
    canvas.style.height = cssH + 'px';
    canvas.style.maxWidth = '100%';
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawChart(canvas, pts, -1, cssW, cssH);
    empty.classList.add('hidden');
  } catch (e) {
    console.error(e);
    empty.textContent = 'Ошибка графика';
    empty.classList.remove('hidden');
  }
}

function bindChartTouch() {
  const canvas = $('#priceChart');
  if (!canvas || canvas._chartBound) return;
  canvas._chartBound = true;
  const showAt = (clientX) => {
    if (!chartPoints.length) return;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const padL = 40, padR = 12;
    const plotW = rect.width - padL - padR;
    const t0 = chartPoints[0].ts;
    const t1 = chartPoints[chartPoints.length - 1].ts;
    const tSpan = Math.max(t1 - t0, 1);
    const ratio = Math.max(0, Math.min(1, (x - padL) / plotW));
    const target = t0 + ratio * tSpan;
    let idx = 0, best = Infinity;
    for (let i = 0; i < chartPoints.length; i++) {
      const d = Math.abs(chartPoints[i].ts - target);
      if (d < best) { best = d; idx = i; }
    }
    drawChart(canvas, chartPoints, idx, canvas.clientWidth, canvas.clientHeight);
    const p = chartPoints[idx];
    const tip = $('#chartTip');
    if (!tip) return;
    tip.classList.remove('hidden');
    $('#chartTipPrice').textContent = formatPrice(p.price);
    const d = new Date(p.t);
    const time = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    const date = d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });
    $('#chartTipTime').textContent = time + ' · ' + date;
  };
  canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); showAt(e.clientX); });
  canvas.addEventListener('pointermove', (e) => { if (e.buttons || e.pressure > 0) showAt(e.clientX); });
  canvas.addEventListener('pointerup', () => {
    if (chartPoints.length) drawChart(canvas, chartPoints, -1, canvas.clientWidth, canvas.clientHeight);
  });
}
bindChartTouch();


function fmtAxis(n) {
  n = Math.round(Number(n) || 0);
  if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(/\.0$/, '') + 'м';
  if (n >= 1e4) return Math.round(n / 1e3) + 'к';
  if (n >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'к';
  return String(n);
}

function drawChart(canvas, pts, activeIdx, cssW, cssH) {
  const ctx = canvas.getContext('2d');
  const w = cssW || canvas.clientWidth || 300;
  const h = cssH || canvas.clientHeight || 180;
  // clear in current transform space
  ctx.clearRect(0, 0, w + 2, h + 2);
  if (!pts || pts.length < 2) return;

  const prices = pts.map(p => p.price).filter(x => x > 0).sort((a, b) => a - b);
  let min = pts._yMin != null ? pts._yMin : prices[Math.floor(prices.length * 0.05)];
  let max = pts._yMax != null ? pts._yMax : prices[Math.floor(prices.length * 0.95)];
  if (min == null || max == null || max <= min) {
    min = prices[0]; max = prices[prices.length - 1];
  }
  // небольшой запас
  const padY = (max - min) * 0.08 || max * 0.05;
  min = Math.max(0, min - padY);
  max = max + padY;

  const t0 = pts[0].ts;
  const t1 = pts[pts.length - 1].ts;
  const tSpan = Math.max(t1 - t0, 1);

  const padL = 40, padR = 12, padT = 16, padB = 18;
  const span = max - min || 1;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const xOf = (p) => padL + ((p.ts - t0) / tSpan) * plotW;
  const yOf = (p) => {
    let y = padT + (1 - (p.price - min) / span) * plotH;
    return Math.max(padT, Math.min(h - padB, y));
  };

  // сетка
  ctx.strokeStyle = 'rgba(255,255,255,0.06)';
  ctx.lineWidth = 1;
  ctx.fillStyle = '#8b93a7';
  ctx.font = '10px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < 4; i++) {
    const y = padT + (i / 3) * plotH;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(w - padR, y);
    ctx.stroke();
    ctx.fillText(fmtAxis(max - (i / 3) * span), padL - 6, y);
  }

  const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#6c8cff';

  // линия только между близкими по времени точками (не тянуть через сутки пустоты огромным V)
  const maxGap = Math.max(tSpan * 0.15, 3 * 3600 * 1000);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  let drawing = false;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const x = xOf(p), y = yOf(p);
    if (i > 0 && (p.ts - pts[i - 1].ts) > maxGap) {
      drawing = false;
    }
    if (!drawing) {
      ctx.moveTo(x, y);
      drawing = true;
    } else {
      ctx.lineTo(x, y);
    }
  }
  ctx.stroke();

  // точки только при наведении (active), линия без огромных кругов
  if (activeIdx != null && activeIdx >= 0 && activeIdx < pts.length) {
    const p = pts[activeIdx];
    const x = xOf(p), y = yOf(p);
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(x, y, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }

  if (activeIdx != null && activeIdx >= 0 && activeIdx < pts.length) {
    const p = pts[activeIdx];
    const x = xOf(p), y = yOf(p);
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, padT);
    ctx.lineTo(x, h - padB);
    ctx.stroke();
  }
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
      if (typeof activeSub !== 'undefined' && activeSub) params.set('sub', activeSub);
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
      if (typeof activeSub !== 'undefined' && activeSub) params.set('sub', activeSub);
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
  // ★ избранное
  let favBtn = document.getElementById('favBtn');
  if (!favBtn) {
    favBtn = document.createElement('button');
    favBtn.type = 'button';
    favBtn.id = 'favBtn';
    favBtn.className = 'btn-ghost fav-btn';
    const host = document.querySelector('.item-head') || document.querySelector('#itemTitle')?.parentElement;
    if (host) host.appendChild(favBtn);
  }
  const syncStar = () => { favBtn.textContent = isFav(item.id) ? '★' : '☆'; };
  syncStar();
  favBtn.onclick = () => { toggleFav(item); syncStar(); };

  $('#suggest').classList.add('hidden');
  if (searchInput) searchInput.value = item.name;
  $('#listTitle').textContent = item.name;
  showLoading(true);
  $('#results').classList.add('hidden');
  $('#toolbar').classList.add('hidden');
  lotsPage = 0; histPage = 0;
  try {
    const [lotsData, historyData] = await Promise.all([
      loadLotsPage(item.id, regionSelect?.value || 'RU', 0),
      loadHistoryPage(item.id, regionSelect?.value || 'RU', 0),
    ]);
    rawLots = lotsData.lots || [];
    rawHistory = historyData.prices || [];
    window._medianCache = null;
    lotsTotal = Number(lotsData.total) || rawLots.length;
    histTotal = Number(historyData.total) || rawHistory.length;
    // сброс фильтров на каждый предмет, потом пресет с главной
    if (fRarity) fRarity.value = '';
    if (fUpg) fUpg.value = '';
    if (fPctFrom) fPctFrom.value = 85;
    if (fPctTo) fPctTo.value = 175;
    rebuildLotFilters();
    const preset = window._lotPreset;
    window._lotPreset = null;
    if (preset) {
      if (preset.qlt != null && fRarity && [...fRarity.options].some(o => o.value === String(preset.qlt))) {
        fRarity.value = String(preset.qlt);
      }
      if (preset.ptn != null && preset.ptn !== '' && fUpg && [...fUpg.options].some(o => o.value === String(preset.ptn))) {
        fUpg.value = String(preset.ptn);
      }
    }
    applySort();
    $('#results').classList.remove('hidden');
    $('#toolbar').classList.remove('hidden');
    updateArtifactGates(item);
    $('#greedyWrap')?.classList.remove('hidden');
    try { loadRarityTable(item.id); } catch (e) { console.error(e); }
    try {
      const lp = rawLots[0] ? (rawLots[0].buyoutPrice || rawLots[0].currentPrice || rawLots[0].startPrice) : null;
      if (lp && $('#calcBuy')) { $('#calcBuy').value = Math.round(lp); runCalc(); }
    } catch {}
  } catch (e) { showError(e.message || 'Ошибка'); }
  finally { showLoading(false); }
}

async function doSearch() {
  const q = (searchInput?.value || '').trim();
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

$('#searchBtn')?.addEventListener('click', doSearch);
searchInput?.addEventListener('keydown', e => { if (e.key === 'Enter') doSearch(); });


/* ---- profile + in-app Stars ---- */
async function buyPlan(plan) {
  const uid = tgUid();
  if (!uid) {
    alert('Открой приложение из Telegram-бота');
    return;
  }
  if (!window.Telegram?.WebApp?.openInvoice) {
    alert('Оплата только внутри Telegram');
    return;
  }
  try {
    const r = await fetch('/api/invoice', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: uid, plan }),
    });
    const d = await r.json();
    if (!r.ok || !d.link) throw new Error(d.detail || 'Не удалось создать счёт');
    window.Telegram.WebApp.openInvoice(d.link, async (status) => {
      if (status === 'paid') {
        // webhook выдаст подписку; чуть подождём и обновим
        setTimeout(async () => {
          await checkAccess();
          await refreshProfile();
          if (isPremium) loadHome();
        }, 800);
      } else if (status === 'failed') {
        alert('Оплата не прошла');
      }
    });
  } catch (e) {
    alert(e.message || String(e));
  }
}

async function refreshProfile() {
  const uid = tgUid();
  const user = window.Telegram?.WebApp?.initDataUnsafe?.user;
  if ($('#profileName')) {
    const name = user ? [user.first_name, user.last_name].filter(Boolean).join(' ') : 'Гость';
    $('#profileName').textContent = name;
    $('#profileId').textContent = uid ? 'ID ' + uid : 'Не в Telegram';
    const av = $('#profileAvatar');
    if (av) {
      const photo = user?.photo_url;
      if (photo) {
        av.innerHTML = '<img src="' + photo + '" alt="" />';
      } else {
        av.textContent = (name || '?')[0].toUpperCase();
      }
    }
  }
  const st = $('#profileStatus');
  if (!uid) {
    if (st) st.textContent = 'Открой из бота, чтобы купить подписку';
    return;
  }
  try {
    const r = await fetch('/api/access?user_id=' + uid);
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error((d && d.detail) || ('HTTP ' + r.status));
    isPremium = !!d.premium;
    window.isAdmin = !!d.admin;
    if (st) {
      st.classList.remove('ok', 'err');
      if (d.admin) {
        st.innerHTML = '👑 Админ — полный доступ';
        st.classList.add('ok');
        $('#adminPanel')?.classList.remove('hidden');
        if (typeof loadAdminList === 'function') loadAdminList();
      } else if (d.premium) {
        st.innerHTML = '✅ Подписка до <b>' + String(d.until || '').slice(0, 16).replace('T', ' ') + '</b>';
        st.classList.add('ok');
        $('#adminPanel')?.classList.add('hidden');
      } else {
        st.textContent = 'Подписки нет — Рынок бесплатный, Главная по подписке';
        $('#adminPanel')?.classList.add('hidden');
              }
    }
    const wall = $('#paywall');
    if (wall) wall.classList.toggle('hidden', isPremium);
    loadUserTools();
  } catch (e) {
    console.error('access', e);
    if (st) {
      st.classList.remove('ok');
      st.classList.add('err');
      st.textContent = 'Ошибка статуса: ' + (e.message || 'сеть');
    }
  }
}

document.querySelectorAll('.plan-btn, #paywallBuyWeek, #paywallBuyMonth').forEach(btn => {
  btn.addEventListener('click', () => buyPlan(btn.dataset.plan || 'week'));
});
$('#profileRefresh')?.addEventListener('click', refreshProfile);
$('#paywallToProfile')?.addEventListener('click', () => switchView('profile'));


/* bottom navigation */
/* switchView defined early */
$$('.nav-item').forEach(btn => {
  btn.addEventListener('click', () => switchView(btn.dataset.view));
});


/* ===== single home feed (sztracker / bazaar style) ===== */
let homeCache = { deals: [], ending: [], newest: [], stacks: [], liquid: [] };
let activeFeed = 'deals';

function feedIconHtml(item) {
  const icon = item?.icon || '';
  const name = item?.name || '?';
  if (icon) {
    const src = icon.startsWith('http') ? icon : (ICON_BASE + '/' + icon.replace(/^\/+/, ''));
    return `<img src="${src}" alt="" onerror="this.style.display='none'" />`;
  }
  return `<span class="deal-fb">${(name[0]||'?').toUpperCase()}</span>`;
}

function renderFeedList() {
  const list = $('#homeFeedList');
  const load = $('#dealsLoading');
  const err = $('#dealsError');
  if (!list) return;
  load?.classList.add('hidden');
  err?.classList.add('hidden');

  const minP = Number($('#minProfit')?.value || 8);
  if ($('#minProfitVal')) $('#minProfitVal').textContent = minP + '%';

  let rows = [];
  if (activeFeed === 'deals') {
    rows = (homeCache.deals || []).filter(d => (d.profit_pct || 0) >= minP);
  } else {
    rows = homeCache[activeFeed] || [];
  }

  if (!rows.length) {
    list.innerHTML = '<p class="home-hint">Пусто</p>';
    return;
  }

  list.innerHTML = rows.map(r => {
    const item = r.item || r;
    const name = item.name || '—';
    if (activeFeed === 'deals') {
      const pct = r.profit_pct || r.discount || 0;
      const bits = [];
      if (r.rarity) bits.push(r.rarity);
      if (r.upgrade != null && Number(r.upgrade) >= 0) bits.push('+' + r.upgrade);
      else if (r.ptn != null && Number(r.ptn) >= 0) bits.push('+' + r.ptn);
      const sub = bits.length ? bits.join(' · ') + ' · ' : '';
      return `<div class="feed-card" data-id="${item.id}" data-qlt="${r.qlt ?? ''}" data-ptn="${r.ptn ?? r.upgrade ?? ''}">
        <div class="fc-icon">${feedIconHtml(item)}</div>
        <div class="fc-body"><div class="fc-name">${name}</div>
          <div class="fc-meta">${sub}${formatPrice(r.price)} → ${formatPrice(r.median)}</div></div>
        <div class="fc-right"><div class="fc-price">${formatPrice(r.price)}</div>
          <div class="fc-badge">+${Number(pct).toFixed(0)}%</div></div></div>`;
    }
    if (activeFeed === 'ending') {
      return `<div class="feed-card" data-id="${item.id}">
        <div class="fc-icon">${feedIconHtml(item)}</div>
        <div class="fc-body"><div class="fc-name">${name}</div>
          <div class="fc-meta">до ${fmtTime(r.endTime)}</div></div>
        <div class="fc-right"><div class="fc-price">${formatPrice(r.price)}</div></div></div>`;
    }
    if (activeFeed === 'newest') {
      return `<div class="feed-card" data-id="${item.id}">
        <div class="fc-icon">${feedIconHtml(item)}</div>
        <div class="fc-body"><div class="fc-name">${name}</div>
          <div class="fc-meta">только что</div></div>
        <div class="fc-right"><div class="fc-price">${formatPrice(r.price)}</div></div></div>`;
    }
    if (activeFeed === 'stacks') {
      return `<div class="feed-card" data-id="${item.id}">
        <div class="fc-icon">${feedIconHtml(item)}</div>
        <div class="fc-body"><div class="fc-name">${name}</div>
          <div class="fc-meta">×${r.amount} · ${formatPrice(r.unit)}/шт</div></div>
        <div class="fc-right"><div class="fc-price">${formatPrice(r.price)}</div></div></div>`;
    }
    // liquid
    return `<div class="feed-card" data-id="${item.id}">
      <div class="fc-icon">${feedIconHtml(item)}</div>
      <div class="fc-body"><div class="fc-name">${name}</div>
        <div class="fc-meta">~${r.sold_day} прод./день</div></div>
      <div class="fc-right"><div class="fc-badge meh">ликвид</div></div></div>`;
  }).join('');

  list.querySelectorAll('.feed-card').forEach(card => {
    card.addEventListener('click', () => {
      const id = card.dataset.id;
      const pack = rows.find(x => (x.item?.id || x.id) === id);
      const item = pack?.item || pack;
      const preset = {};
      if (card.dataset.qlt !== '' && card.dataset.qlt != null) preset.qlt = Number(card.dataset.qlt);
      if (card.dataset.ptn !== '' && card.dataset.ptn != null) preset.ptn = Number(card.dataset.ptn);
      if (item) openItemFromHome(item, preset);
    });
  });
}

// override loadDeals / loadFeed to fill cache
async function loadDeals() {
  const load = $('#dealsLoading');
  if (load && activeFeed === 'deals') {
    load.classList.remove('hidden');
    load.textContent = 'Считаем выгоду…';
  }
  try {
    const region = $('#regionSelect')?.value || 'RU';
    const uid = tgUid();
    const r = await fetch(`/api/deals?region=${region}&limit=15${uid ? '&user_id='+uid : ''}`);
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.detail || ('HTTP ' + r.status));
    if (d.premium_required) {
      homeCache.deals = [];
      if (activeFeed === 'deals') {
        const err = $('#dealsError');
        if (err) { err.textContent = 'Нужна подписка'; err.classList.remove('hidden'); }
        const list = $('#homeFeedList');
        if (list) list.innerHTML = '<p class="home-hint">Подписка нужна для выгодных лотов</p>';
      }
      return;
    }
    homeCache.deals = (d.deals || []).map(x => ({
      ...x,
      profit_pct: x.profit_pct != null ? x.profit_pct : x.discount,
      price: x.price != null ? x.price : x.min_price,
    }));
    $('#dealsError')?.classList.add('hidden');
    if (activeFeed === 'deals') renderFeedList();
  } catch (e) {
    console.error(e);
    if (activeFeed === 'deals') {
      const err = $('#dealsError');
      if (err) { err.textContent = 'Ошибка: ' + (e.message || 'загрузка'); err.classList.remove('hidden'); }
    }
  } finally {
    if (activeFeed === 'deals') $('#dealsLoading')?.classList.add('hidden');
  }
}

async function loadFeed() {
  try {
    const region = $('#regionSelect')?.value || 'RU';
    const uid = tgUid();
    const r = await fetch(`/api/feed?region=${region}${uid ? '&user_id='+uid : ''}`);
    const d = await r.json();
    homeCache.ending = d.ending || [];
    homeCache.newest = d.newest || [];
    homeCache.stacks = d.stacks || [];
    homeCache.liquid = (d.liquid || []).map(x => ({ ...x, item: x.item, sold_day: x.sold_day }));
    if (activeFeed !== 'deals') renderFeedList();
  } catch (e) {
    console.error(e);
  }
}

$$('#feedTabs .feed-tab').forEach(btn => {
  btn.addEventListener('click', () => {
    $$('#feedTabs .feed-tab').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    activeFeed = btn.dataset.feed;
    $('#dealsControls')?.classList.toggle('hidden', activeFeed !== 'deals');
    renderFeedList();
    if (activeFeed === 'deals' && !homeCache.deals.length) loadDeals();
    if (activeFeed !== 'deals' && !(homeCache[activeFeed]||[]).length) loadFeed();
  });
});

$('#minProfit')?.addEventListener('input', () => {
  if ($('#minProfitVal')) $('#minProfitVal').textContent = $('#minProfit').value + '%';
  if (activeFeed === 'deals') renderFeedList();
});

/* nav-click-delegate */
document.addEventListener('click', (e) => {
  const nav = e.target.closest('.nav-item, .app-tab');
  if (nav && nav.dataset.view) {
    e.preventDefault();
    switchView(nav.dataset.view);
    return;
  }
  const ftab = e.target.closest('.feed-tab');
  if (ftab && ftab.dataset.feed) {
    $$('#feedTabs .feed-tab').forEach(b => b.classList.remove('active'));
    ftab.classList.add('active');
    activeFeed = ftab.dataset.feed;
    $('#dealsControls')?.classList.toggle('hidden', activeFeed !== 'deals');
    if (typeof renderFeedList === 'function') renderFeedList();
    if (activeFeed === 'deals' && !(homeCache.deals||[]).length) loadDeals();
    if (activeFeed !== 'deals' && !(homeCache[activeFeed]||[]).length) loadFeed();
    return;
  }
});

document.addEventListener('click', (e) => {
  const planBtn = e.target.closest('.plan-btn, #paywallBuyWeek, #paywallBuyMonth');
  if (planBtn && (planBtn.dataset.plan || planBtn.id.includes('paywallBuy'))) {
    const plan = planBtn.dataset.plan || (planBtn.id === 'paywallBuyMonth' ? 'month' : 'week');
    if (typeof buyPlan === 'function') buyPlan(plan);
  }
});


/* ===== tools: calc, watchlist, blacklist, journal, quiet ===== */
function runCalc() {
  const buy = Number($('#calcBuy')?.value || 0);
  const sell = Number($('#calcSell')?.value || 0);
  const el = $('#calcResult');
  if (!el) return;
  if (!buy || !sell) { el.textContent = '—'; return; }
  const net = sell * 0.95 - buy;
  const pct = (net / buy) * 100;
  el.style.color = net >= 0 ? '#6ddea0' : '#ff6b6b';
  el.textContent = (net >= 0 ? '+' : '') + Math.round(net).toLocaleString('ru-RU') + ' ₽ · ' + pct.toFixed(1) + '%';
}
$('#calcBuy')?.addEventListener('input', runCalc);
$('#calcSell')?.addEventListener('input', runCalc);

async function loadUserTools() {
  const uid = tgUid();
  if (!uid) return;
  try {
    const r = await fetch('/api/user/settings?user_id=' + uid);
    if (!r.ok) return;
    const d = await r.json();
    const q = d.quiet || {};
    if ($('#quietOn')) $('#quietOn').checked = !!q.on;
    if ($('#quietFrom')) $('#quietFrom').value = q.from ?? 23;
    if ($('#quietTo')) $('#quietTo').value = q.to ?? 8;
    const wl = $('#watchList');
    if (wl) {
      const items = d.watchlist || [];
      wl.innerHTML = items.length ? items.map(w =>
        `<div class="ml-row"><span>${w.name || w.id}</span>
         <button type="button" class="btn-ghost" data-rm-watch="${w.id}">✕</button></div>`
      ).join('') : 'Пока пусто';
      wl.querySelectorAll('[data-rm-watch]').forEach(b => b.addEventListener('click', async () => {
        await fetch('/api/user/watchlist', { method:'POST', headers:{'Content-Type':'application/json'},
          body: JSON.stringify({ user_id: uid, action:'remove', item_id: b.dataset.rmWatch })});
        loadUserTools();
      }));
    }
    const bl = $('#blackList');
    if (bl) {
      const items = d.blacklist || [];
      bl.innerHTML = items.length ? items.map(w =>
        `<div class="ml-row"><span>${w.name || w.id}</span>
         <button type="button" class="btn-ghost" data-rm-bl="${w.id}">✕</button></div>`
      ).join('') : 'Пока пусто';
      bl.querySelectorAll('[data-rm-bl]').forEach(b => b.addEventListener('click', async () => {
        await fetch('/api/user/blacklist', { method:'POST', headers:{'Content-Type':'application/json'},
          body: JSON.stringify({ user_id: uid, action:'remove', item_id: b.dataset.rmBl })});
        loadUserTools();
      }));
    }
    const jl = $('#journalList');
    if (jl) {
      const items = (d.journal || []).slice().reverse();
      jl.innerHTML = items.length ? items.map(e =>
        `<div class="ml-row"><span>${e.name}</span>
         <span style="color:${e.profit>=0?'#6ddea0':'#ff6b6b'}">${e.profit>=0?'+':''}${e.profit} (${e.pct}%)</span></div>`
      ).join('') : 'Пока пусто';
    }
  } catch (e) { console.error(e); }
}

$('#quietSave')?.addEventListener('click', async () => {
  const uid = tgUid();
  if (!uid) return alert('Только из Telegram');
  await fetch('/api/user/quiet', {
    method: 'POST', headers: {'Content-Type':'application/json'},
    body: JSON.stringify({
      user_id: uid,
      on: !!$('#quietOn')?.checked,
      from: Number($('#quietFrom')?.value || 23),
      to: Number($('#quietTo')?.value || 8),
    }),
  });
  alert('Сохранено');
});

$('#jAdd')?.addEventListener('click', async () => {
  const uid = tgUid();
  if (!uid) return alert('Только из Telegram');
  await fetch('/api/user/journal', {
    method: 'POST', headers: {'Content-Type':'application/json'},
    body: JSON.stringify({
      user_id: uid,
      name: $('#jName')?.value || '?',
      buy: Number($('#jBuy')?.value || 0),
      sell: Number($('#jSell')?.value || 0),
    }),
  });
  if ($('#jName')) $('#jName').value = '';
  if ($('#jBuy')) $('#jBuy').value = '';
  if ($('#jSell')) $('#jSell').value = '';
  loadUserTools();
});

// hook refreshProfile
const _rp = typeof refreshProfile === 'function' ? refreshProfile : null;
// already exists - append call via patch loadUserTools into refreshProfile success

async function loadRarityTable(itemId) {
  const box = $('#rarityTable');
  if (!box) return;
  box.classList.remove('hidden');
  box.innerHTML = '<div class="home-hint">Редкости…</div>';
  try {
    const region = regionSelect?.value || 'RU';
    const r = await fetch(`/api/item/stats?item_id=${encodeURIComponent(itemId)}&region=${region}`);
    const d = await r.json();
    const rows = d.by_rarity || [];
    if (!rows.length) { box.innerHTML = '<div class="home-hint">Мало продаж</div>'; return; }
    box.innerHTML = '<table><tr><th>Редкость</th><th>Медиана</th><th>Мин</th><th>Продаж</th></tr>' +
      rows.map(x => `<tr><td>${x.name}</td><td>${(x.median||0).toLocaleString('ru-RU')}</td><td>${(x.min||0).toLocaleString('ru-RU')}</td><td>${x.sales}</td></tr>`).join('') +
      '</table>';
    // auto-fill calc with overall median
    const m = rows.find(x => x.qlt === '_') || rows[0];
    if (m?.median && $('#calcSell')) $('#calcSell').value = m.median;
    runCalc();
  } catch {
    box.innerHTML = '<div class="home-hint">Нет данных</div>';
  }
}

$('#watchAddBtn')?.addEventListener('click', async () => {
  const uid = tgUid();
  if (!uid || !currentItem) return alert('Выбери предмет');
  await fetch('/api/user/watchlist', {
    method:'POST', headers:{'Content-Type':'application/json'},
    body: JSON.stringify({ user_id: uid, item: currentItem, min_pct: 10 }),
  });
  alert('В вотчлисте: ' + (currentItem.name || currentItem.id));
});
$('#blackAddBtn')?.addEventListener('click', async () => {
  const uid = tgUid();
  if (!uid || !currentItem) return alert('Выбери предмет');
  await fetch('/api/user/blacklist', {
    method:'POST', headers:{'Content-Type':'application/json'},
    body: JSON.stringify({ user_id: uid, item_id: currentItem.id, name: currentItem.name }),
  });
  alert('Скрыто из алертов: ' + currentItem.name);
});

$$('[data-preset]').forEach(btn => {
  btn.addEventListener('click', () => {
    const p = btn.dataset.preset;
    switchView('market');
    if (p === 'arts15') {
      if ($('#minProfit')) { $('#minProfit').value = 15; }
      if ($('#fRarity')) { /* keep */ }
      switchView('home');
      activeFeed = 'deals';
      $$('#feedTabs .feed-tab').forEach(b => b.classList.toggle('active', b.dataset.feed === 'deals'));
      if ($('#minProfit')) { $('#minProfit').value = 15; $('#minProfitVal').textContent = '15%'; }
      renderFeedList();
    } else if (p === 'stacks') {
      switchView('home');
      activeFeed = 'stacks';
      $$('#feedTabs .feed-tab').forEach(b => b.classList.toggle('active', b.dataset.feed === 'stacks'));
      renderFeedList();
    } else {
      if ($('#minProfit')) { $('#minProfit').value = 8; $('#minProfitVal').textContent = '8%'; }
    }
  });
});

/* data-watch-delegate */
document.addEventListener('click', async (e) => {
  const w = e.target.closest('#watchAddBtn');
  const b = e.target.closest('#blackAddBtn');
  if (!w && !b) return;
  const uid = tgUid();
  if (!uid) { alert('Открой из Telegram'); return; }
  if (!currentItem) { alert('Сначала выбери предмет поиском'); return; }
  try {
    if (w) {
      const r = await fetch('/api/user/watchlist', {
        method:'POST', headers:{'Content-Type':'application/json'},
        body: JSON.stringify({ user_id: uid, item: currentItem, min_pct: 10 }),
      });
      if (!r.ok) throw new Error('Сервер ' + r.status);
      alert('В вотчлисте: ' + (currentItem.name || currentItem.id));
      if (typeof loadUserTools === 'function') loadUserTools();
    }
    if (b) {
      const r = await fetch('/api/user/blacklist', {
        method:'POST', headers:{'Content-Type':'application/json'},
        body: JSON.stringify({ user_id: uid, item_id: currentItem.id, name: currentItem.name }),
      });
      if (!r.ok) throw new Error('Сервер ' + r.status);
      alert('В ЧС: ' + currentItem.name);
      if (typeof loadUserTools === 'function') loadUserTools();
    }
  } catch (err) {
    alert(err.message || String(err));
  }
});



/* ===== admin panel ===== */
async function loadAdminList() {
  const el = $('#adminList');
  if (!el) return;
  const uid = tgUid();
  if (!uid) {
    el.innerHTML = '<div class="al-row muted">Открой из Telegram</div>';
    return;
  }
  el.innerHTML = '<div class="al-row muted">Загрузка…</div>';
  try {
    const r = await fetch('/api/admin/list?admin_id=' + uid);
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      el.innerHTML = '<div class="al-row muted">Нет доступа (' + (d.detail || r.status) + ')</div>';
      return;
    }
    const parts = [];
    if (d.admins?.length) {
      parts.push('<div class="al-row"><b>Админы</b></div>');
      d.admins.forEach(x => parts.push('<div class="al-row"><code>' + x + '</code></div>'));
    } else {
      parts.push('<div class="al-row muted">Админов в списке нет</div>');
    }
    parts.push('<div class="al-row" style="margin-top:8px"><b>Подписки</b></div>');
    if (d.subs?.length) {
      d.subs.forEach(s => {
        const until = String(s.until || '').slice(0, 16).replace('T', ' ');
        parts.push('<div class="al-row">' + s.user_id + ' · ' + (s.plan || '') + ' · до ' + until + '</div>');
      });
    } else {
      parts.push('<div class="al-row muted">Активных подписок нет</div>');
    }
    el.innerHTML = parts.join('');
  } catch (e) {
    console.error(e);
    el.innerHTML = '<div class="al-row muted">Ошибка загрузки</div>';
  }
}

$('#adminListToggle')?.addEventListener('click', async () => {
  const el = $('#adminList');
  const btn = $('#adminListToggle');
  if (!el) return;
  const open = el.classList.contains('hidden');
  if (open) {
    el.classList.remove('hidden');
    if (btn) btn.textContent = '📋 Списки ▴';
    await loadAdminList();
  } else {
    el.classList.add('hidden');
    if (btn) btn.textContent = '📋 Списки ▾';
  }
});

async function adminAction(kind) {
  const uid = tgUid();
  const target = ($('#adminUserId')?.value || '').trim();
  if (!uid) return alert('Открой из Telegram');
  if (!target || !/^\d+$/.test(target)) return alert('Введи User ID цифрами');
  const body = { admin_id: uid, user_id: target };
  let url = '';
  if (kind === 'week') { url = '/api/admin/grant'; body.plan = 'week'; }
  else if (kind === 'month') { url = '/api/admin/grant'; body.plan = 'month'; }
  else if (kind === 'revoke') { url = '/api/admin/revoke'; }
  else if (kind === 'add') { url = '/api/admin/add'; }
  else return;
  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.detail || ('HTTP ' + r.status));
    alert(kind === 'revoke' ? 'Снято' : kind === 'add' ? 'Админ добавлен' : 'Подписка выдана');
    loadAdminList();
  } catch (e) {
    alert(e.message || String(e));
  }
}

$('#adminGrantWeek')?.addEventListener('click', () => adminAction('week'));
$('#adminGrantMonth')?.addEventListener('click', () => adminAction('month'));
$('#adminRevoke')?.addEventListener('click', () => adminAction('revoke'));
$('#adminAddAdmin')?.addEventListener('click', () => adminAction('add'));


/* ===== PORTFOLIO ===== */
const PF_KEY = 'sz_portfolio_v1';
function loadPortfolio() {
  try { return JSON.parse(localStorage.getItem(PF_KEY) || '[]'); } catch { return []; }
}
function savePortfolio(arr) {
  localStorage.setItem(PF_KEY, JSON.stringify(arr.slice(0, 80)));
}
function addToPortfolio(entry) {
  const arr = loadPortfolio();
  arr.unshift({
    id: entry.id,
    name: entry.name,
    icon: entry.icon || '',
    buy: Number(entry.buy) || 0,
    amount: Number(entry.amount) || 1,
    qlt: entry.qlt,
    ts: Date.now(),
  });
  savePortfolio(arr);
}

async function fetchItemMinMedian(itemId) {
  const region = regionSelect?.value || 'RU';
  try {
    const [lotsR, histR] = await Promise.all([
      fetch(`/api/auction/${region}/${encodeURIComponent(itemId)}/lots?limit=20&offset=0`),
      fetch(`/api/auction/${region}/${encodeURIComponent(itemId)}/history?limit=80&offset=0`),
    ]);
    const lotsD = await lotsR.json().catch(() => ({}));
    const histD = await histR.json().catch(() => ({}));
    const units = (lotsD.lots || []).map(l => {
      const a = l.amount || 1;
      for (const k of ['buyoutPrice','currentPrice','startPrice']) {
        if (l[k] > 0) return l[k] / a;
      }
      return null;
    }).filter(x => x != null && x > 0);
    const minLot = units.length ? Math.min(...units) : null;
    const h = (histD.prices || []).map(p => (p.price || 0) / (p.amount || 1)).filter(x => x > 0).sort((a,b)=>a-b);
    const med = h.length ? h[Math.floor(h.length/2)] : null;
    return { minLot, med };
  } catch {
    return { minLot: null, med: null };
  }
}

async function renderPortfolio() {
  const list = $('#pfList');
  if (!list) return;
  const arr = loadPortfolio();
  if (!arr.length) {
    list.innerHTML = '<p class="home-hint">Пока пусто. На рынке открой предмет и нажми «Купил» на лоте.</p>';
    ['pfInvested','pfCurrent','pfProfit','pfRoi'].forEach(id => { const el = $('#'+id); if (el) el.textContent = '—'; });
    return;
  }
  list.innerHTML = '<p class="home-hint">Считаем актуальные цены…</p>';
  let invested = 0, current = 0;
  const rows = [];
  for (const p of arr) {
    invested += p.buy * (p.amount || 1);
    const { minLot, med } = await fetchItemMinMedian(p.id);
    // оценка «сейчас» = мин лот * 0.95 (если продать) или медиана*0.95
    const mark = minLot || med || p.buy;
    const net = mark * 0.95 * (p.amount || 1);
    current += net;
    const cost = p.buy * (p.amount || 1);
    const profit = net - cost;
    const roi = cost ? (profit / cost) * 100 : 0;
    rows.push({ p, mark, net, profit, roi, minLot, med });
  }
  const profitAll = current - invested;
  const roiAll = invested ? (profitAll / invested) * 100 : 0;
  const set = (id, val, cls) => {
    const el = $('#'+id);
    if (!el) return;
    el.textContent = val;
    el.classList.remove('up','down');
    if (cls) el.classList.add(cls);
  };
  set('pfInvested', formatPrice(Math.round(invested)));
  set('pfCurrent', formatPrice(Math.round(current)));
  set('pfProfit', (profitAll>=0?'+':'') + formatPrice(Math.round(profitAll)), profitAll>=0?'up':'down');
  set('pfRoi', (roiAll>=0?'+':'') + roiAll.toFixed(1) + '%', roiAll>=0?'up':'down');
  const balEl = $('#pfBalance');
  if (balEl) balEl.textContent = formatPrice(pfBalance());
  try { refreshDayPnlUI(); } catch {}

  list.innerHTML = rows.map(({ p, mark, profit, roi }, idx) => {
    const icon = p.icon
      ? `<img src="${ICON_BASE}${p.icon}" alt="" onerror="this.style.display='none'" />`
      : `<div class="pf-fb">${(p.name||'?')[0]}</div>`;
    return `<div class="pf-card" data-idx="${idx}">
      ${icon}
      <div>
        <div class="pf-name">${escapeHtml(p.name)}</div>
        <div class="pf-meta">Купил: ${formatPrice(p.buy)}${p.amount>1?' ×'+p.amount:''}<br>Сейчас ~ ${formatPrice(Math.round(mark))}</div>
      </div>
      <div class="pf-right">
        <div class="pf-now">${profit>=0?'+':''}${formatPrice(Math.round(profit))}</div>
        <div class="pf-roi ${roi>=0?'up':'down'}">${roi>=0?'+':''}${roi.toFixed(1)}%</div>
      </div>
      <div class="pf-actions">
        <button type="button" class="btn-ghost" data-pf-open="${escapeHtml(p.id)}">Открыть</button>
        <button type="button" class="btn-ghost" data-pf-sold="${idx}">Продал</button>
        <button type="button" class="btn-ghost" data-pf-del="${idx}">Удалить</button>
      </div>
    </div>`;
  }).join('');

  list.querySelectorAll('[data-pf-del]').forEach(btn => {
    btn.addEventListener('click', () => {
      const i = Number(btn.dataset.pfDel);
      const arr = loadPortfolio();
      arr.splice(i, 1);
      savePortfolio(arr);
      renderPortfolio();
    });
  });
  list.querySelectorAll('[data-pf-sold]').forEach(btn => {
    btn.addEventListener('click', () => {
      const i = Number(btn.dataset.pfSold);
      const arr = loadPortfolio();
      const item = arr[i];
      if (!item) return;
      const cost = item.buy * (item.amount || 1);
      const sell = prompt('Сколько получил за всё (число, как на руки):', String(Math.round(cost * 1.05)));
      if (sell == null || sell === '') return;
      const received = Number(sell);
      if (!received || received < 0 || Number.isNaN(received)) return alert('Некорректная сумма');
      const profit = received - cost;
      arr.splice(i, 1);
      savePortfolio(arr);
      setPfBalance(pfBalance() + received);
      addDayPnL(profit, 'sell');
      alert('Закрыто. Профит: ' + formatPrice(Math.round(profit)));
      renderPortfolio();
    });
  });
  list.querySelectorAll('[data-pf-open]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.pfOpen;
      const arr = loadPortfolio();
      const item = arr.find(x => x.id === id);
      if (item) {
        switchView('market');
        selectItem({ id: item.id, name: item.name, icon: item.icon, category: '', color: '' });
      }
    });
  });
}
$('#pfRefresh')?.addEventListener('click', () => renderPortfolio());

function updatePriceRec() {
  const box = $('#priceRec');
  if (!box || !rawLots.length) {
    box?.classList.add('hidden');
    return;
  }
  const units = rawLots.map(lotUnit).filter(x => x != null && x > 0);
  if (!units.length) { box.classList.add('hidden'); return; }
  const minLot = Math.min(...units);
  const h = (rawHistory || []).map(p => (p.price||0)/(p.amount||1)).filter(x => x>0).sort((a,b)=>a-b);
  const med = h.length ? h[Math.floor(h.length/2)] : null;
  // recommend: 1% under min lot, but not below med*0.7 if med exists
  let suggest = Math.floor(minLot * 0.99);
  if (med && suggest > med * 1.15) suggest = Math.floor(med * 0.98);
  $('#prMin').textContent = formatPrice(Math.round(minLot));
  $('#prSuggest').textContent = formatPrice(suggest);
  $('#prMed').textContent = med ? formatPrice(Math.round(med)) : '—';
  const net = suggest * 0.95;
  $('#prHint').textContent = `Выстави ~${formatPrice(suggest)} · покупатель видит конкуренцию · тебе после 5% ≈ ${formatPrice(Math.round(net))}`;
  box.classList.remove('hidden');
}

// greedy filter state
window._medianCache = null;
function getSessionMedian() {
  if (window._medianCache != null) return window._medianCache;
  const h = (rawHistory || []).map(p => (p.price||0)/(p.amount||1)).filter(x => x>0).sort((a,b)=>a-b);
  window._medianCache = h.length ? h[Math.floor(h.length/2)] : null;
  return window._medianCache;
}

$('#fGreedy')?.addEventListener('change', () => applySort());

window.fmt = (n) => formatPrice(n);
if (typeof fmtTime !== 'function') { function fmtTime(t){ if(!t) return '—'; const d=new Date(t); return d.toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'}); } }


/* portfolio balance + manual */
function pfBalance() {
  try { return Number(localStorage.getItem('sz_pf_balance') || 0) || 0; } catch { return 0; }
}
function setPfBalance(n) {
  localStorage.setItem('sz_pf_balance', String(Math.max(0, Math.round(Number(n)||0))));
}
$('#pfBalSave')?.addEventListener('click', () => {
  const v = $('#pfBalInput')?.value;
  setPfBalance(v);
  const el = $('#pfBalance');
  if (el) el.textContent = formatPrice(pfBalance());
});
$('#pfManualAdd')?.addEventListener('click', () => {
  const name = ($('#pfManName')?.value || '').trim();
  const buy = Number($('#pfManBuy')?.value);
  const amount = Number($('#pfManAmt')?.value) || 1;
  if (!name || !buy || buy <= 0) return alert('Имя и цена покупки');
  // try resolve id by search
  (async () => {
    let id = name, icon = '';
    try {
      const r = await fetch('/api/search?q=' + encodeURIComponent(name) + '&limit=5');
      const d = await r.json();
      const hit = (d.items || d.results || []).find(x => (x.name||'').toLowerCase() === name.toLowerCase())
        || (d.items || d.results || [])[0];
      if (hit) { id = hit.id; icon = hit.icon || ''; }
    } catch {}
    addToPortfolio({ id, name: name, icon, buy, amount });
    setPfBalance(pfBalance() - buy * amount);
    addDayPnL(-buy * amount, 'buy');
    $('#pfManName').value = '';
    $('#pfManBuy').value = '';
    renderPortfolio();
  })();
});


/* ===== WAVE 2: movers + watchlist target ===== */
async function loadMovers() {
  const list = $('#moversList');
  if (!list) return;
  list.innerHTML = '<p class="home-hint">Считаем…</p>';
  try {
    const region = regionSelect?.value || 'RU';
    const r = await fetch('/api/movers?region=' + region + '&limit=8');
    const d = await r.json().catch(() => ({}));
    const rows = d.movers || [];
    if (!rows.length) {
      list.innerHTML = '<p class="home-hint">Пока нет данных по движению</p>';
      return;
    }
    list.innerHTML = rows.map(m => {
      const ch = m.change_pct || 0;
      const cls = ch >= 0 ? 'up' : 'down';
      const sign = ch >= 0 ? '+' : '';
      const letter = escapeHtml((m.item?.name || '?')[0] || '?');
      const icon = m.item?.icon
        ? `<img src="${ICON_BASE}${m.item.icon}" alt="" onerror="this.style.display='none';this.parentNode.innerHTML='<span class=pf-fb>${letter}</span>';"/>`
        : `<span class="pf-fb">${letter}</span>`;
      return `<button type="button" class="mover-row" data-id="${m.item?.id||''}">
        <div class="mover-ico">${icon}</div>
        <div class="mover-body"><div class="mover-name">${escapeHtml(m.item?.name||'')}</div>
          <div class="mover-meta">${formatPrice(m.price_now)} · было ${formatPrice(m.price_was)}</div></div>
        <div class="mover-chg ${cls}">${sign}${ch.toFixed(1)}%</div>
      </button>`;
    }).join('');
    list.querySelectorAll('.mover-row').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.id;
        const row = rows.find(x => x.item?.id === id);
        if (row?.item) openItemFromHome(row.item);
      });
    });
  } catch (e) {
    list.innerHTML = '<p class="home-hint">Не удалось загрузить</p>';
  }
}
$('#moversRefresh')?.addEventListener('click', loadMovers);

// hook home load
const _loadHomeOld = typeof loadHome === 'function' ? loadHome : null;


/* ===== PLAYER TAB: profile + trust ===== */
let currentPlayerNick = '';

function plNotesKey(nick) { return 'sz_pl_note_' + nick.toLowerCase(); }

async function searchPlayer() {
  const nick = ($('#plNick')?.value || '').trim();
  if (!nick) return;
  currentPlayerNick = nick;
  const box = $('#plResult');
  const form = $('#plReportForm');
  form?.classList.add('hidden');
  box?.classList.remove('hidden');
  $('#plName').textContent = nick;
  $('#plMeta').textContent = 'Загрузка…';
  $('#plTrust').textContent = '…';
  $('#plStats').innerHTML = '';
  $('#plReportsList').innerHTML = '<p class="home-hint">…</p>';
  $('#plAvatar').textContent = (nick[0] || '?').toUpperCase();
  const region = regionSelect?.value || 'RU';

  // parallel: profile + trust
  let profile = null;
  try {
    const r = await fetch('/api/player/' + encodeURIComponent(region) + '/' + encodeURIComponent(nick));
    profile = await r.json();
  } catch (e) {
    profile = { ok: false, error: String(e) };
  }
  let trust = { score: 50, reports: [], likes: 0, reports_count: 0 };
  try {
    const r2 = await fetch('/api/trust/' + encodeURIComponent(nick));
    trust = await r2.json();
  } catch {}

  if (profile && profile.ok === false && profile.status === 404) {
    $('#plMeta').textContent = 'Профиль в API не найден — траст всё равно доступен';
  } else if (profile && profile.error && !profile.username && !profile.name) {
    $('#plMeta').textContent = 'Профиль недоступен (API) · траст локальный';
  } else {
    const name = profile.username || profile.name || nick;
    $('#plName').textContent = name;
    currentPlayerNick = name;
    const parts = [];
    if (profile.alliance) parts.push(profile.alliance);
    if (profile.status) parts.push(profile.status);
    if (profile.clan?.info?.name || profile.clan?.name) parts.push('клан: ' + (profile.clan?.info?.name || profile.clan?.name));
    if (profile.lastLogin) {
      try {
        parts.push('логин: ' + new Date(profile.lastLogin).toLocaleDateString('ru-RU'));
      } catch {}
    }
    $('#plMeta').textContent = parts.join(' · ') || 'Публичный профиль';
  }

  const score = typeof trust.score === 'number' ? trust.score : 50;
  const el = $('#plTrust');
  el.textContent = String(Math.round(score));
  el.classList.remove('good', 'mid', 'bad');
  el.classList.add(score >= 70 ? 'good' : score >= 40 ? 'mid' : 'bad');

  $('#plStats').innerHTML = `
    <div class="pl-stat">👍 Надёжный<b>${trust.likes || 0}</b></div>
    <div class="pl-stat">⚠ Жалоб<b>${trust.reports_count || (trust.reports || []).length}</b></div>
    <div class="pl-stat">Регион<b>${region}</b></div>
    <div class="pl-stat">Статус траста<b>${score >= 70 ? 'Ок' : score >= 40 ? 'Осторожно' : 'Риск'}</b></div>
  `;

  const note = localStorage.getItem(plNotesKey(currentPlayerNick)) || '';
  if ($('#plNote')) $('#plNote').value = note;

  const reps = trust.reports || [];
  const list = $('#plReportsList');
  if (!reps.length) {
    list.innerHTML = '<p class="home-hint">Жалоб пока нет</p>';
  } else {
    const reasonLabel = {
      scam: 'Обман', ghost: 'Пропал', toxic: 'Токсик', scam_deal: 'Развод', other: 'Другое', trust: 'Надёжный'
    };
    list.innerHTML = reps.slice(0, 30).map(r => {
      const tag = r.type === 'like' ? 'trust' : (r.reason || 'other');
      const label = r.type === 'like' ? 'Надёжный' : (reasonLabel[r.reason] || r.reason || 'Жалоба');
      const text = escapeHtml(r.text || '');
      const when = r.ts ? new Date(r.ts).toLocaleString('ru-RU') : '';
      return `<div class="pl-rep"><span class="tag ${tag}">${label}</span><div>${text || '—'}</div><div class="when">${when}</div></div>`;
    }).join('');
  }
}

$('#plSearchBtn')?.addEventListener('click', searchPlayer);
$('#plNick')?.addEventListener('keydown', e => { if (e.key === 'Enter') searchPlayer(); });

$('#plNoteSave')?.addEventListener('click', () => {
  if (!currentPlayerNick) return;
  localStorage.setItem(plNotesKey(currentPlayerNick), ($('#plNote')?.value || '').slice(0, 500));
  alert('Заметка сохранена');
});

$('#plLike')?.addEventListener('click', async () => {
  if (!currentPlayerNick) return;
  await fetch('/api/trust/' + encodeURIComponent(currentPlayerNick) + '/like', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ uid: window.__tgUser?.id || 0 }),
  });
  searchPlayer();
});

$('#plReport')?.addEventListener('click', () => {
  if (!currentPlayerNick) return;
  $('#plRepName').textContent = currentPlayerNick;
  $('#plReportForm')?.classList.remove('hidden');
});
$('#plRepCancel')?.addEventListener('click', () => $('#plReportForm')?.classList.add('hidden'));

$('#plRepSend')?.addEventListener('click', async () => {
  if (!currentPlayerNick) return;
  const reason = $('#plRepReason')?.value || 'other';
  const text = ($('#plRepText')?.value || '').trim().slice(0, 400);
  await fetch('/api/trust/' + encodeURIComponent(currentPlayerNick) + '/report', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ uid: window.__tgUser?.id || 0, reason, text }),
  });
  $('#plRepText').value = '';
  $('#plReportForm')?.classList.add('hidden');
  searchPlayer();
});

$('#plBl')?.addEventListener('click', () => {
  if (!currentPlayerNick) return;
  try {
    const key = 'sz_player_bl';
    const arr = JSON.parse(localStorage.getItem(key) || '[]');
    if (!arr.includes(currentPlayerNick)) arr.unshift(currentPlayerNick);
    localStorage.setItem(key, JSON.stringify(arr.slice(0, 100)));
    alert('Добавлен в личный ЧС игроков: ' + currentPlayerNick);
  } catch {}
});


function isArtifactItem(item) {
  const c = (item?.category || item?.color || item?.name || '').toString().toLowerCase();
  if (/арт|artifact|артефакт/.test(c)) return true;
  return [...(rawLots||[]), ...(rawHistory||[])].some(r => {
    const a = getAdd(r);
    return a.qlt != null || a.ptn != null;
  });
}

function updateArtifactGates(item) {
  const art = isArtifactItem(item || currentItem);
  const rarOk = !art || (fRarity && fRarity.value !== '');
  if (rarOk) {
    $('#chartBox')?.classList.remove('hidden');
    $('#itemActions')?.classList.remove('hidden');
    $('#rarityTable')?.classList.remove('hidden');
    try { loadChart((item || currentItem).id); bindChartTouch(); } catch {}
    try { updateFavSearchBtn(); } catch {}
    try { updatePriceRec(); } catch {}
  } else {
    $('#chartBox')?.classList.add('hidden');
    $('#itemActions')?.classList.add('hidden');
    $('#rarityTable')?.classList.add('hidden');
    $('#priceRec')?.classList.add('hidden');
    const fb = $('#favSearchBtn');
    if (fb) fb.classList.add('hidden');
  }
}

fRarity?.addEventListener('change', () => {
  applySort();
  updateArtifactGates(currentItem);
});




/* ===== CRAFT (отдельный экран, FAB) ===== */
let craftMode = false;
function setCraftMode(on) {
  craftMode = !!on;
  const craft = $('#viewCraft');
  const mainViews = ['viewHome','viewMarket','viewPortfolio','viewPlayer','viewProfile'];
  const nav = $('#bottomNav');
  const sw = $('#modeSwitch');
  if (craftMode) {
    mainViews.forEach(id => $('#' + id)?.classList.add('hidden'));
    craft?.classList.remove('hidden');
    nav?.classList.add('nav-dimmed');
    sw?.classList.add('is-craft');
    document.body.classList.add('craft-mode');
    $('#menuBtn')?.classList.add('hidden');
    loadCraftDeals();
  } else {
    craft?.classList.add('hidden');
    nav?.classList.remove('nav-dimmed');
    sw?.classList.remove('is-craft');
    document.body.classList.remove('craft-mode');
    const active = document.querySelector('.nav-item.active')?.dataset?.view || 'market';
    mainViews.forEach(id => $('#' + id)?.classList.add('hidden'));
    const map = { home:'viewHome', market:'viewMarket', portfolio:'viewPortfolio', player:'viewPlayer', profile:'viewProfile' };
    const vid = map[active] || 'viewMarket';
    $('#' + vid)?.classList.remove('hidden');
  }
}
$('#modeSwitch')?.addEventListener('click', () => setCraftMode(!craftMode));

async function loadCraftDeals() {
  const row = $('#craftDealsRow');
  if (!row) return;
  row.innerHTML = '<span class="home-hint">Считаем…</span>';
  try {
    const region = regionSelect?.value || 'RU';
    const r = await fetch('/api/craft/deals?region=' + region + '&limit=12');
    const d = await r.json();
    const deals = d.deals || [];
    if (!deals.length) {
      row.innerHTML = '<span class="home-hint">Пока пусто — попробуй позже</span>';
      return;
    }
    row.innerHTML = deals.map(x => `
      <button type="button" class="craft-deal-card" data-id="${x.item.id}">
        <div class="cdc-name">${escapeHtml(x.item.name || '')}</div>
        <div class="cdc-profit">+${formatPrice(x.profit)}</div>
        <div class="cdc-meta">${formatPrice(x.cost)} → ${formatPrice(x.sell_net)}</div>
      </button>`).join('');
    row.querySelectorAll('.craft-deal-card').forEach(b => {
      b.addEventListener('click', () => {
        if ($('#craftQ')) $('#craftQ').value = b.querySelector('.cdc-name')?.textContent || '';
        loadCraftItem(b.dataset.id);
      });
    });
  } catch (e) {
    row.innerHTML = '<span class="home-hint">Ошибка загрузки</span>';
  }
}

async function craftSearch() {
  const q = ($('#craftQ')?.value || '').trim();
  const box = $('#craftSuggest');
  if (!box) return;
  if (q.length < 1) { box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  box.innerHTML = '<p class="home-hint">Поиск…</p>';
  try {
    const r = await fetch('/api/craft/search?q=' + encodeURIComponent(q) + '&limit=20');
    const d = await r.json();
    const rows = d.results || [];
    if (!rows.length) { box.innerHTML = '<p class="home-hint">Ничего не найдено</p>'; return; }
    box.innerHTML = rows.map(it => `
      <button type="button" class="craft-sug" data-id="${it.id}">
        <span>${escapeHtml(it.name)}</span>
        ${it.has_craft ? '<span class="tag-craft">есть крафт</span>' : '<span class="tag-no">без рецепта</span>'}
      </button>`).join('');
    box.querySelectorAll('.craft-sug').forEach(btn => {
      btn.addEventListener('click', () => loadCraftItem(btn.dataset.id));
    });
  } catch (e) {
    box.innerHTML = '<p class="home-hint">Ошибка поиска</p>';
  }
}
$('#craftSearchBtn')?.addEventListener('click', craftSearch);
$('#craftQ')?.addEventListener('keydown', e => { if (e.key === 'Enter') craftSearch(); });

async function loadCraftItem(id) {
  const body = $('#craftBody');
  const sug = $('#craftSuggest');
  if (sug) sug.classList.add('hidden');
  if (!body) return;
  body.innerHTML = '<p class="home-hint">Считаем цены по ауку…</p>';
  const region = regionSelect?.value || 'RU';
  try {
    const r = await fetch('/api/craft/' + encodeURIComponent(id) + '?region=' + region);
    const d = await r.json();
    if (!r.ok) throw new Error(d.detail || 'error');
    const item = d.item || {};
    let html = `<div class="craft-hero">
      <div class="craft-hero-name">${escapeHtml(item.name || id)}</div>
      <div class="craft-sell-grid">
        <div>Медиана аука<b>${d.sell_median != null ? formatPrice(d.sell_median) : '—'}</b></div>
        <div>После 5%<b>${d.sell_net != null ? formatPrice(d.sell_net) : '—'}</b></div>
      </div>
    </div>`;
    const recipes = d.recipes || [];
    if (!recipes.length) {
      html += '<p class="home-hint">Рецептов крафта/бартера в базе нет. Цену продажи смотри выше.</p>';
      body.innerHTML = html;
      return;
    }
    html += recipes.map(rec => {
      const profit = rec.profit_per_item;
      const pcls = profit == null ? '' : (profit >= 0 ? 'up' : 'down');
      const ptxt = profit == null ? 'н/д' : ((profit >= 0 ? '+' : '') + formatPrice(profit));
      const ings = (rec.ingredients || []).map(ing => `
        <div class="craft-ing">
          <span>${escapeHtml(ing.item?.name || ing.item?.id || '')} <span class="amt">×${ing.amount}</span></span>
          <span>${ing.line_cost != null ? formatPrice(ing.line_cost) : '—'}</span>
        </div>`).join('');
      const money = rec.money_cost ? `<div class="craft-ing"><span>Деньги (NPC)</span><span>${formatPrice(rec.money_cost)}</span></div>` : '';
      return `<div class="craft-rec">
        <div class="craft-rec-head">
          <div>
            <div class="craft-rec-type">${rec.type === 'barter' ? 'Бартер' : 'Крафт'} · ${escapeHtml(rec.bench || '')}</div>
            <div class="home-hint">${escapeHtml([rec.category, rec.subcategory].filter(Boolean).join(' / '))}</div>
          </div>
          <div class="craft-rec-profit ${pcls}">${ptxt}</div>
        </div>
        ${ings}${money}
        <div class="craft-totals">
          Себестоимость ${rec.result_amount > 1 ? '(за шт) ' : ''}<b>${formatPrice(rec.cost_per_item)}</b>
        </div>
        ${rec.prices_missing ? '<p class="home-hint">Часть цен не нашлась на ауке</p>' : ''}
      </div>`;
    }).join('');
    body.innerHTML = html;
  } catch (e) {
    body.innerHTML = '<p class="home-hint">Ошибка: ' + escapeHtml(e.message || String(e)) + '</p>';
  }
}

// меню скрыто пока не рынок
try { $('#menuBtn')?.classList.add('hidden'); } catch {}
