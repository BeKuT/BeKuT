/* ============================================================
   «Составы полковых боёв» — клиентская логика страницы.
   Список полков: /api/lineups/leaderboard (топ-800).
   Составы полка: /api/lineups/clan?tag=...&name=...
   ============================================================ */
(function () {
    'use strict';

    const PAGE_SIZE = 24;
    const AUTO_REFRESH_MS = 60 * 1000;
    const listView = document.getElementById('clanListView');
    const detailView = document.getElementById('clanDetailView');
    const heroView = document.getElementById('lineupsHero');
    const listEl = document.getElementById('clanList');
    const emptyEl = document.getElementById('listEmpty');
    const emptyTitle = emptyEl ? emptyEl.querySelector('h3') : null;
    const emptyText = emptyEl ? emptyEl.querySelector('p') : null;
    const emptyAction = document.getElementById('resetSearch');
    const loadMoreBtn = document.getElementById('loadMore');
    const searchInput = document.getElementById('clanSearch');
    const searchBox = document.getElementById('searchBox');
    const searchClear = document.getElementById('searchClear');
    const listNote = document.getElementById('listNote');
    const statClans = document.getElementById('statClans');
    const statLineups = document.getElementById('statLineups');
    const statUpdated = document.getElementById('statUpdated');
    const statUpdatedWrap = document.getElementById('statUpdatedWrap');
    const filterRoot = document.getElementById('lineupFilter');
    const filterToggle = document.getElementById('filterToggle');
    const filterMenu = document.getElementById('filterMenu');
    const filterLabel = document.getElementById('filterLabel');
    const filterCount = document.getElementById('filterCount');
    const settingsButton = document.getElementById('lineupSettings');
    const mobileMenuToggle = document.getElementById('lineupMenuToggle');
    const mobileMenu = document.getElementById('lineupMobileMenu');
    const autoRefreshStatus = document.getElementById('autoRefreshStatus');
    const autoRefreshText = document.getElementById('autoRefreshText');

    const FILTERS = {
        all: { label: 'Все полки', note: 'Полный рейтинг топ-800' },
        lineups: { label: 'С составами', note: 'Есть разобранные полковые бои' },
        recent: { label: 'Самые свежие', note: 'Сначала недавно игравшие' },
        today: { label: 'За сегодня', note: 'Составы за текущий день' },
        morning: { label: 'Утренние ПБ', note: 'Сессия 04:00–10:00 МСК' },
        evening: { label: 'Вечерние ПБ', note: 'Сессия 17:00–01:00 МСК' }
    };

    function intlLocale() {
        const language = String(window.BekutAppearance?.get?.().language || document.documentElement.lang || 'ru').toLowerCase();
        const map = {
            en: 'en-US',
            uk: 'uk-UA',
            de: 'de-DE',
            fr: 'fr-FR',
            es: 'es-ES',
            it: 'it-IT',
            pl: 'pl-PL',
            tr: 'tr-TR',
            zh: 'zh-CN'
        };
        const short = language.slice(0, 2);
        return map[short] || 'ru-RU';
    }

    const state = {
        rows: [],
        leaderboardData: null,
        filters: [],
        filterCounts: {},
        query: '',
        shown: PAGE_SIZE,
        loaded: false,
        leaderboardError: false,
        emptyAction: 'reset',
        selected: null,
        detail: null,
        active: 0,
        detailSeq: 0,
        detailInFlight: false,
        listSeq: 0,
        detailPushed: false,
        programmaticScrollUntil: 0
    };

    let lastAutoRefreshAt = Date.now();
    let autoRefreshInFlight = false;
    let autoRefreshErrorUntil = 0;
    let autoRefreshTimer = 0;

    const reducedMotion = () =>
        document.documentElement.classList.contains('reduce-motion') ||
        (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

    /* ── Утилиты ── */

    function escapeHtml(value) {
        return String(value == null ? '' : value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function normalize(value) {
        return String(value == null ? '' : value).trim().toLowerCase();
    }

    function formatNumber(value) {
        const number = Number(value);
        if (!Number.isFinite(number)) return '—';
        return new Intl.NumberFormat(intlLocale()).format(number);
    }

    function plural(count, one, few, many) {
        const abs = Math.abs(Number(count) || 0);
        const mod10 = abs % 10;
        const mod100 = abs % 100;
        if (mod10 === 1 && mod100 !== 11) return one;
        if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return few;
        return many;
    }

    function cleanTag(value) {
        return String(value || '').replace(/[^\p{L}\p{N}_-]/gu, '').trim();
    }

    function displayTag(tag, fallback) {
        const clean = cleanTag(tag).replace(/^[-_]+|[-_]+$/g, '');
        return clean || String(fallback || '').trim() || '—';
    }

    function shortTag(tag, name) {
        const clean = cleanTag(tag).replace(/^[-_]+|[-_]+$/g, '');
        if (clean) return clean.slice(0, 6).toUpperCase();
        const words = String(name || '').trim().split(/\s+/).filter(Boolean);
        if (!words.length) return 'ПБ';
        return words.slice(0, 2).map(word => word[0]).join('').toUpperCase();
    }

    function vehicleIconUrl(player) {
        const id = String(player && player.unitId || '').trim();
        const name = String(player && player.vehicle || '').trim();
        if (!id && (!name || name === '—')) return '';
        const params = new URLSearchParams();
        if (id) params.set('id', id);
        if (name && name !== '—') params.set('name', name);
        return `/api/lineups/vehicle-icon?${params.toString()}`;
    }

    function wireVehicleIcons(root) {
        if (!root) return;
        root.querySelectorAll('img.ln-vehicle-icon').forEach(image => {
            const tile = image.closest('.ln-player-ico');
            const loaded = () => {
                if (tile) tile.classList.add('has-vehicle');
            };
            if (image.complete && image.naturalWidth > 0) {
                loaded();
                return;
            }
            image.addEventListener('load', loaded, { once: true });
            image.addEventListener('error', () => {
                image.remove();
            }, { once: true });
        });
    }

    function iconSvg(kind) {
        if (kind === 'air') {
            return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 13.5 12 4l9 9.5-4.5-.8L12 20l-4.5-7.3z"/><path d="M12 8.5v6"/></svg>';
        }
        if (kind === 'aa') {
            return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="7.5"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/><circle cx="12" cy="12" r="2.4"/></svg>';
        }
        return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 16h16v3H4z"/><path d="M7 16V9h10v7"/><path d="M9 9V6h6v3"/><circle cx="8" cy="19" r="1.4"/><circle cx="16" cy="19" r="1.4"/></svg>';
    }

    function categoryMeta(category) {
        const code = String(category || 'G').toUpperCase();
        if (code === 'F') return { kind: 'air', label: 'самолёт' };
        if (code === 'H') return { kind: 'air', label: 'вертолёт' };
        if (code === 'AA') return { kind: 'aa', label: 'ПВО' };
        return { kind: 'ground', label: 'наземная техника' };
    }

    function pointsTier(points) {
        if (!Number.isFinite(points)) return 'muted';
        if (points <= 0) return 'tier-zero';
        if (points < 1300) return 'tier-low';
        if (points < 1500) return 'tier-mid';
        return 'tier-high';
    }

    function resultMeta(result) {
        if (result === 'win') return { label: 'Победа', short: 'Победа' };
        if (result === 'loss') return { label: 'Поражение', short: 'Поражение' };
        return { label: 'Ничья', short: 'Ничья' };
    }

    function formatGameDate(timestamp) {
        const seconds = Number(timestamp);
        if (!Number.isFinite(seconds) || seconds <= 0) return 'дата неизвестна';
        const date = new Date(seconds * 1000);
        return new Intl.DateTimeFormat(intlLocale(), {
            day: 'numeric',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit'
        }).format(date).replace(/\s*г\.$/, '');
    }

    function formatGameTime(timestamp) {
        const seconds = Number(timestamp);
        if (!Number.isFinite(seconds) || seconds <= 0) return '—';
        return new Intl.DateTimeFormat(intlLocale(), {
            hour: '2-digit',
            minute: '2-digit'
        }).format(new Date(seconds * 1000));
    }

    function timeAgo(timestamp) {
        const seconds = Number(timestamp);
        if (!Number.isFinite(seconds) || seconds <= 0) return '';
        const diff = Math.max(0, Math.floor(Date.now() / 1000 - seconds));
        if (diff < 60) return 'только что';
        if (diff < 3600) {
            const minutes = Math.floor(diff / 60);
            return `${minutes} ${plural(minutes, 'минуту', 'минуты', 'минут')} назад`;
        }
        if (diff < 86400) {
            const hours = Math.floor(diff / 3600);
            return `${hours} ${plural(hours, 'час', 'часа', 'часов')} назад`;
        }
        if (diff < 172800) return 'вчера';
        if (diff < 604800) {
            const days = Math.floor(diff / 86400);
            return `${days} ${plural(days, 'день', 'дня', 'дней')} назад`;
        }
        return formatGameDate(timestamp);
    }

    function formatUpdated(timestamp) {
        const seconds = Number(timestamp);
        if (!Number.isFinite(seconds) || seconds <= 0) return 'только что';
        return new Intl.DateTimeFormat(intlLocale(), { hour: '2-digit', minute: '2-digit' }).format(new Date(seconds));
    }

    function routeParams() {
        try {
            return new URLSearchParams(window.location.search);
        } catch (error) {
            return new URLSearchParams('');
        }
    }

    function pushRoute(tag, name) {
        const url = new URL(window.location.href);
        url.pathname = '/lineups';
        url.search = '';
        if (tag) url.searchParams.set('clan', cleanTag(tag) || tag);
        if (name) url.searchParams.set('name', name);
        try {
            window.history.pushState({ lineups: true }, '', url.toString());
        } catch (error) {
            // История недоступна — страница продолжит работать без смены URL.
        }
    }

    function clearRoute(options = {}) {
        try {
            const method = options.replace ? 'replaceState' : 'pushState';
            window.history[method]({ lineups: true }, '', '/lineups');
        } catch (error) {
            // Ничего страшного: просто останемся на текущем URL.
        }
    }

    /* ── Список полков ── */

    function startOfMskDay() {
        const now = new Date(Date.now() + 3 * 60 * 60 * 1000);
        const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
        return Math.floor(midnight / 1000) - 3 * 60 * 60;
    }

    function activeFilters() {
        return Array.isArray(state.filters) ? state.filters : [];
    }

    function matchesFilter(row, filter) {
        const hasLineups = Boolean(row.hasLineups);
        if (filter === 'lineups') return hasLineups;
        if (filter === 'recent') return hasLineups && Number(row.lastLineupAt) > 0;
        if (filter === 'today') {
            return hasLineups && Number(row.lastLineupAt) >= startOfMskDay();
        }
        const weekAgo = Math.floor(Date.now() / 1000) - 7 * 24 * 60 * 60;
        if (filter === 'morning') return Number(row.lastMorningAt) >= weekAgo;
        if (filter === 'evening') return Number(row.lastEveningAt) >= weekAgo;
        return true;
    }

    function matchesFilters(row, filters) {
        if (!filters.length) return true;
        return filters.every(filter => matchesFilter(row, filter));
    }

    function filteredRows() {
        const filters = activeFilters();
        const query = normalize(state.query);
        const rows = state.rows.filter(row => {
            if (!matchesFilters(row, filters)) return false;
            if (!query) return true;
            const haystack = `${row.tag || ''} ${row.tagKey || ''} ${row.name || ''}`.toLowerCase();
            return haystack.includes(query);
        });

        const byRank = (a, b) => (Number(a.rank) || 9999) - (Number(b.rank) || 9999);
        if (filters.includes('recent')) {
            rows.sort((a, b) =>
                (Number(b.lastLineupAt) || 0) - (Number(a.lastLineupAt) || 0) || byRank(a, b)
            );
        } else if (filters.includes('morning') && filters.includes('evening')) {
            const sessionAt = row => Math.max(Number(row.lastMorningAt) || 0, Number(row.lastEveningAt) || 0);
            rows.sort((a, b) => sessionAt(b) - sessionAt(a) || byRank(a, b));
        } else if (filters.includes('morning')) {
            rows.sort((a, b) =>
                (Number(b.lastMorningAt) || 0) - (Number(a.lastMorningAt) || 0) || byRank(a, b)
            );
        } else if (filters.includes('evening')) {
            rows.sort((a, b) =>
                (Number(b.lastEveningAt) || 0) - (Number(a.lastEveningAt) || 0) || byRank(a, b)
            );
        }
        return rows;
    }

    function rowTemplate(row, index) {
        const tag = displayTag(row.tag, row.tagKey);
        const name = row.name || 'Без названия';
        const rank = Number(row.rank) || 0;
        const points = formatNumber(row.points);
        const lineupCount = Number(row.lineupCount) || 0;
        const members = Number(row.members) || 0;
        const label = `${tag} ${name}`;
        return `
            <button class="ln-clan" type="button"
                style="--row-index:${Math.min(Number(index) || 0, 14)}"
                data-tag="${escapeHtml(row.tagKey || row.tag || '')}"
                data-name="${escapeHtml(row.name || '')}"
                aria-label="${escapeHtml(label)} — открыть составы">
                <span class="ln-rank${rank > 0 && rank <= 3 ? ' top' : ''}">${rank || '—'}</span>
                <span class="ln-clan-main">
                    <span class="ln-clan-tag">${escapeHtml(tag)}</span>
                    <span class="ln-clan-name">${escapeHtml(name)}</span>
                    <span class="ln-clan-meta">
                        <span>${points} очков</span>
                        <i aria-hidden="true"></i>
                        <span title="Участников в полку: ${formatNumber(members)}">${formatNumber(lineupCount)} ${plural(lineupCount, 'состав', 'состава', 'составов')}</span>
                        ${row.hasLineups && Number(row.lastLineupAt)
                            ? `<i aria-hidden="true"></i><span class="ln-last" title="Последний разобранный полковой бой">состав ${escapeHtml(timeAgo(row.lastLineupAt))}</span>`
                            : ''}
                    </span>
                </span>
                <span class="ln-clan-side">
                    <span class="ln-badge${row.hasLineups ? ' has' : ''}">
                        <span class="ln-dot" aria-hidden="true"></span>
                        ${row.hasLineups ? 'составы' : 'нет данных'}
                    </span>
                    <span class="ln-arrow" aria-hidden="true">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg>
                    </span>
                </span>
            </button>
        `;
    }

    function renderSkeletons(count) {
        listEl.innerHTML = new Array(Math.max(2, count)).fill('<div class="ln-skel"></div>').join('');
    }

    function showEmpty(title, text, action, actionLabel) {
        state.emptyAction = action;
        if (emptyTitle) emptyTitle.textContent = title;
        if (emptyText) emptyText.textContent = text;
        if (emptyAction) emptyAction.textContent = actionLabel;
        emptyEl.hidden = false;
        listEl.hidden = true;
        loadMoreBtn.hidden = true;
    }

    function hideEmpty() {
        emptyEl.hidden = true;
        listEl.hidden = false;
    }

    function renderList() {
        if (!state.loaded) return;
        const filters = activeFilters();
        const filterLabels = filters.map(key => FILTERS[key]?.label).filter(Boolean);
        const rows = filteredRows();
        const visible = rows.slice(0, state.shown);

        if (!visible.length) {
            if (filters.length && !normalize(state.query)) {
                const onlyLineups = filters.length === 1 && filters[0] === 'lineups';
                const empty = onlyLineups
                    ? {
                        title: 'Пока нет полков с составами',
                        text: 'В кэше ещё нет разобранных полковых боёв. Попробуйте позже или посмотрите все полки рейтинга.'
                    }
                    : {
                        title: 'По выбранным фильтрам пусто',
                        text: `Среди полков топ-800 нет подходящих под фильтры «${filterLabels.join(', ')}». Снимите часть фильтров или посмотрите весь рейтинг.`
                    };
                showEmpty(empty.title, empty.text, 'all', 'Показать все полки');
            } else {
                showEmpty(
                    'Полк не найден',
                    'Проверьте тег или название. В рейтинге участвуют полки из топ-800.',
                    'reset',
                    'Сбросить поиск'
                );
            }
            listNote.innerHTML = 'Найдено <b>0</b> полков';
            return;
        }

        hideEmpty();
        listEl.innerHTML = visible.map((row, index) => rowTemplate(row, index)).join('');
        loadMoreBtn.hidden = rows.length <= state.shown;

        const suffix = filterLabels.length
            ? ` · ${filterLabels.map(label => label.charAt(0).toLowerCase() + label.slice(1)).join(', ')}`
            : '';
        listNote.innerHTML = `Найдено <b>${formatNumber(rows.length)}</b> ${plural(rows.length, 'полк', 'полка', 'полков')}${suffix}`;
    }

    function updateFilterCounts(rows) {
        const counts = { all: 0, lineups: 0, recent: 0, today: 0, morning: 0, evening: 0 };
        const todayStart = startOfMskDay();
        const weekAgo = Math.floor(Date.now() / 1000) - 7 * 24 * 60 * 60;
        (Array.isArray(rows) ? rows : []).forEach(row => {
            counts.all += 1;
            if (row.hasLineups) counts.lineups += 1;
            if (Number(row.lastLineupAt) > 0) counts.recent += 1;
            if (Number(row.lastLineupAt) >= todayStart) counts.today += 1;
            if (Number(row.lastMorningAt) >= weekAgo) counts.morning += 1;
            if (Number(row.lastEveningAt) >= weekAgo) counts.evening += 1;
        });
        state.filterCounts = counts;
        if (filterMenu) {
            filterMenu.querySelectorAll('[data-count]').forEach(el => {
                el.textContent = formatNumber(counts[el.dataset.count] || 0);
            });
        }
    }

    function applyStats(data) {
        const rows = Array.isArray(data.rows) ? data.rows : [];
        if (statClans) statClans.textContent = formatNumber(rows.length);
        if (statLineups) statLineups.textContent = formatNumber(rows.filter(row => row.hasLineups).length);
        updateFilterCounts(rows);
        syncFilterButtons();
        if (statUpdated) {
            statUpdated.textContent = data.stale
                ? 'из кэша'
                : `${formatUpdated(data.updatedAt)} МСК`;
        }
        if (statUpdatedWrap) statUpdatedWrap.title = data.partial
            ? 'Часть страниц рейтинга временно недоступна'
            : 'Время обновления рейтинга';
    }

    async function loadLeaderboard() {
        const seq = ++state.listSeq;
        state.leaderboardError = false;
        state.loaded = false;
        state.leaderboardData = null;
        hideEmpty();
        renderSkeletons(4);
        listNote.textContent = 'Загружаем рейтинг…';

        try {
            const response = await fetch('/api/lineups/leaderboard', {
                headers: { Accept: 'application/json' },
                cache: 'no-store'
            });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const data = await response.json();
            if (seq !== state.listSeq) return;

            state.rows = Array.isArray(data.rows) ? data.rows : [];
            state.leaderboardData = data;
            state.loaded = true;
            state.shown = PAGE_SIZE;
            applyStats(data);
            renderList();

            const params = routeParams();
            const tag = params.get('clan') || '';
            const name = params.get('name') || '';
            if (tag || name) openClan(tag, name, { fromRoute: true });
        } catch (error) {
            if (seq !== state.listSeq) return;
            state.leaderboardError = true;
            state.loaded = false;
            listEl.innerHTML = '';
            listEl.hidden = true;
            if (statClans) statClans.textContent = '—';
            if (statLineups) statLineups.textContent = '—';
            if (statUpdated) statUpdated.textContent = 'недоступно';
            listNote.textContent = 'Рейтинг временно недоступен';
            showEmpty(
                'Рейтинг временно недоступен',
                'Не удалось получить таблицу полков. Попробуйте обновить страницу через минуту.',
                'reload',
                'Повторить'
            );
        }
    }

    /* ── Детальная страница полка ── */

    function findRow(tag, name) {
        const wantedTag = normalize(cleanTag(tag) || tag);
        const wantedName = normalize(name);
        if (wantedTag) {
            const byTag = state.rows.find(row =>
                normalize(row.tagKey) === wantedTag ||
                normalize(cleanTag(row.tag)) === wantedTag
            );
            if (byTag) return byTag;
        }
        if (wantedName) {
            return state.rows.find(row => normalize(row.name) === wantedName) || null;
        }
        return null;
    }

    function backButtonTemplate() {
        return `
            <button class="ln-back" id="backToClans" type="button">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg>
                Все полки
            </button>
        `;
    }

    function showDetailLoading(tag, name) {
        const label = name || cleanTag(tag) || 'полк';
        detailView.innerHTML = `
            ${backButtonTemplate()}
            <div class="ln-clan-hero">
                <div class="ln-clan-emblem">${escapeHtml(shortTag(tag, name))}</div>
                <div class="ln-clan-hero-main">
                    <span class="ln-clan-hero-tag">${escapeHtml(cleanTag(tag) || 'ПОЛК')}</span>
                    <h2>${escapeHtml(label)}</h2>
                    <div class="ln-clan-hero-meta"><span class="ln-chip">Загружаем данные полка…</span></div>
                </div>
            </div>
            <div class="ln-skel" style="height:46px;margin-top:14px"></div>
            <div class="ln-skel" style="height:88px;margin-top:12px"></div>
            <div class="ln-skel" style="height:300px;margin-top:12px"></div>
        `;
    }

    function renderDetailError(message) {
        detailView.innerHTML = `
            ${backButtonTemplate()}
            <div class="ln-detail-error">
                <h3>Не удалось загрузить составы</h3>
                <p>${escapeHtml(message || 'Попробуйте ещё раз через минуту.')}</p>
                <button class="ln-retry" type="button" data-retry="1">Повторить</button>
            </div>
        `;
    }

    function openClan(tag, name, options = {}) {
        const row = findRow(tag, name);
        const clean = row
            ? { tag: row.tagKey || row.tag || tag, name: row.name || name || '' }
            : { tag: tag || '', name: name || '' };

        if (!clean.tag && !clean.name) return;
        if (!options.fromRoute) {
            pushRoute(clean.tag, clean.name);
            state.detailPushed = true;
        } else {
            state.detailPushed = Boolean(window.history.state && window.history.state.lineups);
        }

        state.selected = { ...clean, row };
        state.detail = null;
        state.active = 0;

        listView.hidden = true;
        if (heroView) heroView.hidden = true;
        detailView.hidden = false;
        showDetailLoading(clean.tag, clean.name);
        window.scrollTo({ top: 0, behavior: reducedMotion() ? 'auto' : 'smooth' });

        loadDetail(clean.tag, clean.name);
    }

    async function loadDetail(tag, name, options = {}) {
        const seq = ++state.detailSeq;
        const previousDetail = state.detail;
        const previousActive = state.active;
        state.detailInFlight = true;
        if (options.showLoading !== false) showDetailLoading(tag, name);

        const params = new URLSearchParams();
        if (tag) params.set('tag', tag);
        if (name) params.set('name', name);
        if (options.bust) params.set('_', String(Date.now()));

        try {
            const response = await fetch(`/api/lineups/clan?${params.toString()}`, {
                headers: { Accept: 'application/json' },
                cache: 'no-store'
            });
            if (seq !== state.detailSeq) return false;
            if (!response.ok) {
                let message = 'Сервер не смог получить данные полка.';
                try {
                    const payload = await response.json();
                    if (payload && payload.message) message = payload.message;
                } catch (error) {
                    // Ответ без JSON — оставим общий текст.
                }
                throw new Error(message);
            }
            const data = await response.json();
            if (seq !== state.detailSeq) return false;

            const sameVisibleData = options.silent && previousDetail &&
                JSON.stringify([previousDetail.clan, previousDetail.session, previousDetail.games]) ===
                JSON.stringify([data.clan, data.session, data.games]);
            state.detail = data;
            if (sameVisibleData) return true;

            const gamesCount = Array.isArray(data.games) ? data.games.length : 0;
            state.active = options.preserveActive
                ? Math.min(previousActive, Math.max(0, gamesCount - 1))
                : 0;
            const scrollTop = options.preservePosition ? window.scrollY : null;
            const focusedTab = options.preservePosition && document.activeElement
                ? document.activeElement.closest('.ln-switch-btn')
                : null;
            const focusedIndex = focusedTab ? Number(focusedTab.dataset.index) : null;
            renderDetail(data);
            if (scrollTop !== null) {
                requestAnimationFrame(() => {
                    const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
                    window.scrollTo({ top: Math.min(scrollTop, maxScroll), behavior: 'auto' });
                    if (Number.isInteger(focusedIndex)) {
                        detailView.querySelector(`.ln-switch-btn[data-index="${focusedIndex}"]`)
                            ?.focus({ preventScroll: true });
                    }
                });
            }
            return true;
        } catch (error) {
            if (seq !== state.detailSeq) return false;
            if (!options.silent) renderDetailError(error && error.message);
            return false;
        } finally {
            if (seq === state.detailSeq) state.detailInFlight = false;
        }
    }

    async function refreshLeaderboardQuietly() {
        if (!state.loaded || state.leaderboardError) {
            await loadLeaderboard();
            return state.loaded;
        }

        const focusedCard = document.activeElement && document.activeElement.closest
            ? document.activeElement.closest('.ln-clan')
            : null;
        const focusTag = focusedCard ? focusedCard.dataset.tag || '' : '';
        const focusName = focusedCard ? focusedCard.dataset.name || '' : '';

        const response = await fetch('/api/lineups/leaderboard', {
            headers: { Accept: 'application/json' },
            cache: 'no-store'
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        if (!Array.isArray(data.rows)) throw new Error('Некорректный ответ рейтинга');

        const rowsChanged = JSON.stringify(state.rows) !== JSON.stringify(data.rows);
        state.rows = data.rows;
        state.loaded = true;
        state.leaderboardError = false;
        applyStats(data);

        if (state.selected) {
            state.selected.row = findRow(state.selected.tag, state.selected.name);
        }
        if (rowsChanged) {
            renderList();
            if (focusTag || focusName) {
                requestAnimationFrame(() => {
                    const card = [...listEl.querySelectorAll('.ln-clan')].find(item =>
                        item.dataset.tag === focusTag && item.dataset.name === focusName
                    );
                    card?.focus({ preventScroll: true });
                });
            }
        }
        return true;
    }

    function updateAutoRefreshStatus() {
        if (!autoRefreshStatus || !autoRefreshText) return;
        const now = Date.now();
        const secondsLeft = Math.max(0, Math.ceil((AUTO_REFRESH_MS - (now - lastAutoRefreshAt)) / 1000));
        const countdown = `${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, '0')}`;
        const showingError = now < autoRefreshErrorUntil;

        autoRefreshStatus.classList.toggle('is-refreshing', autoRefreshInFlight);
        autoRefreshStatus.classList.toggle('is-error', showingError);
        if (autoRefreshInFlight) {
            autoRefreshText.textContent = 'обновляем…';
        } else if (document.hidden) {
            autoRefreshText.textContent = 'обновим при возвращении';
        } else if (showingError) {
            autoRefreshText.textContent = `ошибка · ${countdown}`;
        } else {
            autoRefreshText.textContent = `автообновление через ${countdown}`;
        }
    }

    async function refreshVisibleData() {
        if (autoRefreshInFlight || document.hidden || navigator.onLine === false) return;
        if (state.detailInFlight) {
            lastAutoRefreshAt = Date.now();
            updateAutoRefreshStatus();
            return;
        }

        autoRefreshInFlight = true;
        updateAutoRefreshStatus();
        let refreshed = false;
        try {
            if (state.selected && !detailView.hidden) {
                refreshed = await loadDetail(state.selected.tag, state.selected.name, {
                    bust: true,
                    showLoading: false,
                    silent: true,
                    preserveActive: true,
                    preservePosition: true
                });
            } else {
                refreshed = await refreshLeaderboardQuietly();
            }
        } catch (error) {
            console.warn('Lineups auto-refresh failed:', error && error.message);
        } finally {
            autoRefreshInFlight = false;
            lastAutoRefreshAt = Date.now();
            autoRefreshErrorUntil = refreshed ? 0 : Date.now() + 5000;
            updateAutoRefreshStatus();
        }
    }

    function startAutoRefresh() {
        lastAutoRefreshAt = Date.now();
        updateAutoRefreshStatus();
        if (autoRefreshTimer) window.clearInterval(autoRefreshTimer);
        autoRefreshTimer = window.setInterval(() => {
            updateAutoRefreshStatus();
            if (Date.now() - lastAutoRefreshAt >= AUTO_REFRESH_MS) refreshVisibleData();
        }, 1000);
    }

    function closeDetail(options = {}) {
        state.detailSeq += 1;
        state.detailInFlight = false;
        state.detail = null;
        state.selected = null;
        detailView.hidden = true;
        detailView.innerHTML = '';
        listView.hidden = false;
        if (heroView) heroView.hidden = false;
        if (!options.fromRoute) {
            if (state.detailPushed) {
                state.detailPushed = false;
                try {
                    window.history.back();
                } catch (error) {
                    clearRoute({ replace: true });
                }
            } else {
                clearRoute({ replace: true });
            }
        }
        window.scrollTo({ top: 0, behavior: reducedMotion() ? 'auto' : 'smooth' });
    }

    function sessionTemplate(session, gamesCount) {
        if (!session || !session.label) return '';
        const note = gamesCount
            ? `${formatNumber(gamesCount)} ${plural(gamesCount, 'бой', 'боя', 'боёв')} в кэше`
            : '';
        return `
            <div class="ln-session${session.active ? ' live' : ''}">
                <span class="ln-session-dot" aria-hidden="true"></span>
                <span>${session.active ? 'Текущая сессия' : 'Последняя сессия'} <b>${escapeHtml(session.label)}</b></span>
                ${note ? `<span class="ln-session-note">${note}</span>` : ''}
            </div>
        `;
    }

    function renderDetail(data) {
        const clan = data.clan || {};
        const row = state.selected && state.selected.row;
        const tag = clan.tag || (state.selected && state.selected.tag) || '';
        const name = clan.name || (state.selected && state.selected.name) || 'Полк';
        const rank = row && Number(row.rank) ? Number(row.rank) : null;
        const points = row && Number(row.points) ? Number(row.points) : null;
        const membersCount = Number(clan.membersCount) || (row && Number(row.members)) || 0;
        const rating = Number(clan.rating) || null;
        const games = Array.isArray(data.games) ? data.games : [];

        detailView.innerHTML = `
            ${backButtonTemplate()}
            <div class="ln-clan-hero">
                <div class="ln-clan-emblem">${escapeHtml(shortTag(tag, name))}</div>
                <div class="ln-clan-hero-main">
                    <span class="ln-clan-hero-tag">${escapeHtml(displayTag(tag, '') || 'ПОЛК')}</span>
                    <h2>${escapeHtml(name)}</h2>
                    <div class="ln-clan-hero-meta">
                        ${rank ? `<span class="ln-chip accent">#${formatNumber(rank)} в топ-800</span>` : ''}
                        ${points ? `<span class="ln-chip"><b>${formatNumber(points)}</b> очков</span>` : ''}
                        ${membersCount ? `<span class="ln-chip"><b>${formatNumber(membersCount)}</b> ${plural(membersCount, 'участник', 'участника', 'участников')}</span>` : ''}
                        ${rating && rating !== points ? `<span class="ln-chip">Рейтинг <b>${formatNumber(rating)}</b></span>` : ''}
                    </div>
                </div>
                <button class="ln-refresh" id="refreshClan" type="button" aria-label="Обновить составы полка" title="Обновить">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 5v6h-6"/></svg>
                </button>
            </div>
            ${sessionTemplate(data.session, games.length)}
            <div class="ln-lineups-head">
                <h3>Составы</h3>
                <span class="ln-count">${formatNumber(games.length)}</span>
                ${games.length ? '<span class="ln-head-note">Все составы подряд — выберите номер, чтобы перейти</span>' : ''}
            </div>
            <div id="lineupBody"></div>
        `;

        renderLineupArea();
    }

    function centerActiveTab(behavior) {
        const track = document.getElementById('lineupTrack');
        const activeTab = track && track.querySelector('.ln-switch-btn.on');
        if (!track || !activeTab) return;
        const left = activeTab.offsetLeft - (track.clientWidth - activeTab.clientWidth) / 2;
        track.scrollTo({
            left: Math.max(0, left),
            behavior: behavior || (reducedMotion() ? 'auto' : 'smooth')
        });
    }

    function syncActiveLineupUI(options = {}) {
        const games = state.detail && Array.isArray(state.detail.games) ? state.detail.games : [];
        if (!games.length) return;

        detailView.querySelectorAll('.ln-switch-btn').forEach(tab => {
            const on = Number(tab.dataset.index) === state.active;
            tab.classList.toggle('on', on);
            tab.setAttribute('aria-selected', on ? 'true' : 'false');
            tab.tabIndex = on ? 0 : -1;
        });

        detailView.querySelectorAll('.ln-game').forEach(card => {
            card.classList.toggle('is-active', Number(card.dataset.lineupIndex) === state.active);
        });

        detailView.querySelectorAll('.ln-switch-arrow').forEach(arrow => {
            const step = Number(arrow.dataset.step) || 0;
            arrow.disabled = step < 0 ? state.active <= 0 : state.active >= games.length - 1;
        });

        if (options.scrollTrack) centerActiveTab(options.trackBehavior);
    }

    function scrollToLineup(index) {
        const card = detailView.querySelector(`.ln-game[data-lineup-index="${index}"]`);
        if (!card) return;
        state.programmaticScrollUntil = Date.now() + 900;
        card.scrollIntoView({
            behavior: reducedMotion() ? 'auto' : 'smooth',
            block: 'start'
        });
    }

    function renderLineupArea(options = {}) {
        const body = document.getElementById('lineupBody');
        if (!body) return;
        const games = state.detail && Array.isArray(state.detail.games) ? state.detail.games : [];

        if (!games.length) {
            body.innerHTML = `
                <div class="ln-empty" id="lineupEmpty">
                    <div class="ln-empty-ico" aria-hidden="true">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16v13H4z"/><path d="M8 7V4h8v3"/><path d="M8 12h8M8 16h5"/></svg>
                    </div>
                    <h3>Полковых составов не обнаружено</h3>
                    <p>В кэше пока нет разобранных полковых боёв этого полка. Составы появляются после обработки новых реплеев.</p>
                </div>
            `;
            return;
        }

        if (!Number.isInteger(state.active) || state.active < 0 || state.active >= games.length) {
            state.active = 0;
        }

        const tabs = games.map((game, index) => {
            const result = resultMeta(game.result);
            const map = game.map || 'Неизвестная карта';
            const time = formatGameTime(game.timestamp);
            const on = index === state.active;
            return `
                <button class="ln-switch-btn${on ? ' on' : ''}" type="button"
                    role="tab" id="lineupTab${index}" aria-selected="${on ? 'true' : 'false'}"
                    aria-controls="lineupGame${index}" tabindex="${on ? '0' : '-1'}"
                    data-index="${index}" title="${escapeHtml(map)} — ${escapeHtml(result.label)}">
                    <span class="ln-switch-num">${index + 1}</span>
                    <span class="ln-switch-map">${escapeHtml(map)}</span>
                    <span class="ln-switch-sub"><i class="${game.result || 'draw'}" aria-hidden="true"></i>${result.short} · ${escapeHtml(time)}</span>
                </button>
            `;
        }).join('');

        const cards = games.map((game, index) => gameCardTemplate(game, index)).join('');

        body.innerHTML = `
            <div class="ln-switcher">
                <button class="ln-switch-arrow" type="button" data-step="-1" aria-label="Предыдущий состав" ${state.active === 0 ? 'disabled' : ''}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg>
                </button>
                <div class="ln-switch-track" id="lineupTrack" role="tablist" aria-label="Составы полка">
                    ${tabs}
                </div>
                <button class="ln-switch-arrow" type="button" data-step="1" aria-label="Следующий состав" ${state.active === games.length - 1 ? 'disabled' : ''}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>
                </button>
            </div>
            <div class="ln-games-stack">${cards}</div>
        `;
        wireVehicleIcons(body);
        syncActiveLineupUI({ scrollTrack: Boolean(options.scrollTrack) });

        requestAnimationFrame(() => {
            if (options.scrollCard) scrollToLineup(state.active);
            else syncActiveFromScroll();
        });
    }

    function gameCardTemplate(game, index) {
        const result = resultMeta(game.result);
        const map = game.map || 'Неизвестная карта';
        const mode = game.mode || '';
        const players = Array.isArray(game.players) ? game.players : [];
        const air = Number(game.air) || 0;
        const aa = Number(game.aa) || 0;
        const ground = Number(game.ground) || 0;
        const timestamp = Number(game.timestamp) || 0;
        const ago = timeAgo(timestamp);
        const opponent = game.opponent || 'соперник';

        const playerRows = players.map(player => {
            const meta = categoryMeta(player.category);
            const points = player.points == null ? null : Number(player.points);
            const pointsText = Number.isFinite(points) ? formatNumber(points) : '—';
            const tier = pointsTier(points);
            const iconUrl = vehicleIconUrl(player);
            const vehicleLabel = `${meta.label}: ${player.vehicle}`;
            return `
                <div class="ln-player" role="listitem">
                    <span class="ln-player-ico ${meta.kind}${iconUrl ? ' has-vehicle-icon' : ''}" title="${escapeHtml(vehicleLabel)}" aria-label="${escapeHtml(vehicleLabel)}">
                        <span class="ln-player-ico-fallback">${iconSvg(meta.kind)}</span>
                        ${iconUrl ? `<img class="ln-vehicle-icon" src="${escapeHtml(iconUrl)}" alt="" width="52" height="27" loading="lazy" decoding="async">` : ''}
                    </span>
                    <span class="ln-player-nick" title="${escapeHtml(player.nick)}">${escapeHtml(player.nick)}</span>
                    <span class="ln-player-vehicle ${meta.kind}" title="${escapeHtml(player.vehicle)}">${escapeHtml(player.vehicle)}</span>
                    <span class="ln-player-points ${tier}" title="Очки игрока в полку">${pointsText}</span>
                </div>
            `;
        }).join('');

        return `
            <article class="ln-game${index === state.active ? ' is-active' : ''}" id="lineupGame${index}" role="tabpanel" aria-labelledby="lineupTab${index}" data-lineup-index="${index}">
                <div class="ln-game-head">
                    <div class="ln-game-map">
                        <span class="ln-game-kicker"><b>Состав ${index + 1}</b> · Полковой бой${game.inSession ? ' · текущая сессия' : ''}</span>
                        <h3>${escapeHtml(map)}${mode ? `<span class="ln-mode">${escapeHtml(mode)}</span>` : ''}</h3>
                    </div>
                    <span class="ln-result ${game.result || 'draw'}"><i aria-hidden="true"></i>${result.label}</span>
                </div>
                <div class="ln-game-meta">
                    <span>Соперник: <b class="ln-opp">${escapeHtml(opponent)}</b></span>
                    <i aria-hidden="true"></i>
                    <span>${escapeHtml(formatGameDate(timestamp))}</span>
                    ${ago ? `<i aria-hidden="true"></i><span>${escapeHtml(ago)}</span>` : ''}
                    ${game.inSession ? '<span class="ln-session-chip">текущая сессия</span>' : ''}
                </div>
                <div class="ln-game-stats">
                    <div class="ln-game-stat"><b>${formatNumber(players.length)}</b><span>игроков</span></div>
                    <div class="ln-game-stat"><b>${formatNumber(air)}</b><span>авиация</span></div>
                    <div class="ln-game-stat"><b>${formatNumber(aa)}</b><span>ПВО</span></div>
                    <div class="ln-game-stat"><b>${formatNumber(ground)}</b><span>наземная</span></div>
                </div>
                <div class="ln-players" role="list" aria-label="Игроки состава">
                    ${playerRows || '<div class="ln-empty" style="border:0;padding:24px 12px"><p>Состав этого боя пуст.</p></div>'}
                </div>
            </article>
        `;
    }

    function setActiveLineup(index, options = {}) {
        const games = state.detail && Array.isArray(state.detail.games) ? state.detail.games : [];
        if (!games.length) return;
        const next = Math.max(0, Math.min(games.length - 1, Number(index) || 0));
        state.active = next;
        syncActiveLineupUI({ scrollTrack: options.scrollTrack !== false });
        if (options.scrollCard !== false) scrollToLineup(next);
        if (options.focus) {
            const active = detailView.querySelector('.ln-switch-btn.on');
            if (active) active.focus({ preventScroll: true });
        }
    }

    let scrollFrame = 0;
    function syncActiveFromScroll() {
        if (detailView.hidden || !state.detail) return;
        if (Date.now() < state.programmaticScrollUntil) return;
        const cards = detailView.querySelectorAll('.ln-game[data-lineup-index]');
        if (!cards.length) return;

        const anchor = window.innerHeight * 0.34;
        let next = 0;
        for (const card of cards) {
            if (card.getBoundingClientRect().top > anchor) break;
            next = Number(card.dataset.lineupIndex) || 0;
        }
        if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) {
            next = cards.length - 1;
        }
        if (next === state.active) return;
        state.active = next;
        syncActiveLineupUI({ scrollTrack: true, trackBehavior: 'auto' });
    }

    window.addEventListener('scroll', () => {
        if (scrollFrame) return;
        scrollFrame = requestAnimationFrame(() => {
            scrollFrame = 0;
            syncActiveFromScroll();
        });
    }, { passive: true });

    /* ── События ── */

    function syncFilterButtons() {
        const filters = activeFilters();
        const labels = filters.map(key => FILTERS[key]?.label).filter(Boolean);

        if (filterMenu) {
            filterMenu.querySelectorAll('button[data-filter]').forEach(button => {
                const filter = button.dataset.filter;
                const on = filter === 'all' ? filters.length === 0 : filters.includes(filter);
                button.classList.toggle('on', on);
                button.setAttribute('aria-checked', on ? 'true' : 'false');
            });
        }

        if (filterLabel) {
            filterLabel.textContent = filters.length === 1 ? (labels[0] || 'Фильтры') : 'Фильтры';
        }
        if (filterToggle) {
            const description = filters.length
                ? `Выбрано фильтров: ${filters.length} (${labels.join(', ')}).`
                : 'Фильтры полков.';
            filterToggle.classList.toggle('on', filters.length > 0);
            filterToggle.setAttribute('aria-label', `${description} Изменить фильтры`);
        }
        if (filterCount) {
            const matched = filters.length
                ? state.rows.filter(row => matchesFilters(row, filters)).length
                : 0;
            filterCount.textContent = filters.length ? formatNumber(matched) : '';
            filterCount.hidden = filters.length === 0;
        }

        const reset = document.getElementById('filterReset');
        if (reset) reset.hidden = filters.length === 0;
    }

    function updateFilterMenuPlacement() {
        if (!filterMenu || !filterToggle || filterMenu.hidden) return;
        // Сначала примеряем положение вниз: высота меню может измениться
        // после загрузки шрифта или переноса подсказки.
        filterMenu.classList.remove('up');
        const menuRect = filterMenu.getBoundingClientRect();
        const toggleRect = filterToggle.getBoundingClientRect();
        const spaceAbove = toggleRect.top - 16;
        if (menuRect.bottom > window.innerHeight - 12 && spaceAbove > menuRect.height) {
            filterMenu.classList.add('up');
        }
    }

    function setFilterMenu(open) {
        if (!filterMenu || !filterToggle) return;
        filterMenu.hidden = !open;
        filterMenu.classList.remove('up');
        filterToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
        if (filterRoot) filterRoot.classList.toggle('open', open);
        if (!open) return;
        updateFilterMenuPlacement();
    }

    function resetSearch() {
        state.query = '';
        state.filters = [];
        state.shown = PAGE_SIZE;
        if (searchInput) searchInput.value = '';
        if (searchBox) searchBox.classList.remove('has-value');
        syncFilterButtons();
        if (state.leaderboardError || !state.loaded) {
            loadLeaderboard();
            return;
        }
        renderList();
        if (searchInput) searchInput.focus({ preventScroll: true });
    }

    listEl.addEventListener('click', event => {
        const card = event.target.closest('.ln-clan');
        if (!card) return;
        openClan(card.dataset.tag || '', card.dataset.name || '');
    });

    emptyAction.addEventListener('click', () => {
        if (state.emptyAction === 'reload') {
            loadLeaderboard();
            return;
        }
        if (state.emptyAction === 'all') {
            state.filters = [];
            state.shown = PAGE_SIZE;
            syncFilterButtons();
            renderList();
            return;
        }
        resetSearch();
    });

    if (filterToggle && filterMenu) {
        filterToggle.addEventListener('click', event => {
            event.stopPropagation();
            setFilterMenu(filterMenu.hidden);
        });
    }

    if (filterMenu) {
        filterMenu.addEventListener('click', event => {
            const option = event.target.closest('button[data-filter]');
            if (!option) return;
            const filter = option.dataset.filter;
            if (filter === 'all') {
                state.filters = [];
            } else if (FILTERS[filter]) {
                const current = activeFilters();
                state.filters = current.includes(filter)
                    ? current.filter(item => item !== filter)
                    : [...current, filter];
            } else {
                return;
            }
            state.shown = PAGE_SIZE;
            syncFilterButtons();
            renderList();
        });

        const filterReset = document.getElementById('filterReset');
        if (filterReset) {
            filterReset.addEventListener('click', () => {
                state.filters = [];
                state.shown = PAGE_SIZE;
                syncFilterButtons();
                renderList();
            });
        }

        filterMenu.addEventListener('keydown', event => {
            if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
            const options = [...filterMenu.querySelectorAll('button[data-filter]')];
            const index = options.indexOf(document.activeElement);
            if (index === -1) return;
            event.preventDefault();
            const step = event.key === 'ArrowDown' ? 1 : -1;
            options[(index + step + options.length) % options.length].focus();
        });

        if (typeof ResizeObserver === 'function') {
            new ResizeObserver(() => updateFilterMenuPlacement()).observe(filterMenu);
        }
        if (document.fonts && document.fonts.ready) {
            document.fonts.ready.then(() => updateFilterMenuPlacement()).catch(() => {});
        }
    }

    window.addEventListener('resize', () => {
        if (filterMenu && !filterMenu.hidden) updateFilterMenuPlacement();
    });

    document.addEventListener('click', event => {
        if (!filterMenu || filterMenu.hidden) return;
        if (filterRoot && filterRoot.contains(event.target)) return;
        setFilterMenu(false);
    });

    if (settingsButton) {
        settingsButton.addEventListener('click', () => {
            const api = window.BekutAppearance;
            if (api && typeof api.openPanel === 'function') api.openPanel();
        });
    }

    function setMobileMenu(open) {
        if (!mobileMenu || !mobileMenuToggle) return;
        mobileMenu.hidden = !open;
        mobileMenuToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
        if (open) mobileMenu.querySelector('a')?.focus({ preventScroll: true });
    }

    if (mobileMenuToggle && mobileMenu) {
        mobileMenuToggle.addEventListener('click', event => {
            event.stopPropagation();
            setMobileMenu(mobileMenu.hidden);
        });
        mobileMenu.addEventListener('click', event => {
            if (event.target.closest('a')) setMobileMenu(false);
        });
        document.addEventListener('click', event => {
            if (mobileMenu.hidden) return;
            if (mobileMenu.contains(event.target) || mobileMenuToggle.contains(event.target)) return;
            setMobileMenu(false);
        });
        document.addEventListener('keydown', event => {
            if (event.key !== 'Escape' || mobileMenu.hidden) return;
            setMobileMenu(false);
            mobileMenuToggle.focus({ preventScroll: true });
        });
        window.addEventListener('resize', () => {
            if (window.innerWidth > 720) setMobileMenu(false);
        }, { passive: true });
    }

    loadMoreBtn.addEventListener('click', () => {
        state.shown += PAGE_SIZE;
        renderList();
    });

    searchInput.addEventListener('input', () => {
        state.query = searchInput.value || '';
        state.shown = PAGE_SIZE;
        if (searchBox) searchBox.classList.toggle('has-value', Boolean(state.query));
        if (!detailView.hidden) closeDetail();
        if (state.loaded) renderList();
    });

    searchClear.addEventListener('click', () => {
        state.query = '';
        searchInput.value = '';
        state.shown = PAGE_SIZE;
        if (searchBox) searchBox.classList.remove('has-value');
        if (state.loaded) renderList();
        searchInput.focus({ preventScroll: true });
    });

    document.addEventListener('keydown', event => {
        const target = event.target;
        const typing = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

        if (event.key === '/' && !typing && !event.metaKey && !event.ctrlKey && !event.altKey) {
            event.preventDefault();
            searchInput.focus();
            searchInput.select();
            return;
        }

        if (event.key === 'Escape') {
            if (filterMenu && !filterMenu.hidden) {
                setFilterMenu(false);
                if (filterToggle) filterToggle.focus({ preventScroll: true });
                return;
            }
            if (typing && searchInput.value) {
                searchClear.click();
                return;
            }
            if (!detailView.hidden) {
                closeDetail();
                return;
            }
            if (document.activeElement === searchInput) searchInput.blur();
        }
    });

    detailView.addEventListener('click', event => {
        const back = event.target.closest('#backToClans');
        if (back) {
            closeDetail();
            return;
        }

        const refresh = event.target.closest('#refreshClan');
        if (refresh) {
            if (!state.selected) return;
            refresh.classList.add('busy');
            refresh.disabled = true;
            loadDetail(state.selected.tag, state.selected.name, { bust: true, showLoading: false });
            return;
        }

        const retry = event.target.closest('[data-retry]');
        if (retry && state.selected) {
            loadDetail(state.selected.tag, state.selected.name, { bust: true });
            return;
        }

        const tab = event.target.closest('.ln-switch-btn');
        if (tab) {
            setActiveLineup(Number(tab.dataset.index) || 0, { focus: true });
            return;
        }

        const arrow = event.target.closest('.ln-switch-arrow');
        if (arrow) {
            const step = Number(arrow.dataset.step) || 0;
            setActiveLineup(state.active + step, { focus: true });
        }
    });

    detailView.addEventListener('keydown', event => {
        const tab = event.target.closest('.ln-switch-btn');
        if (!tab) return;
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
            event.preventDefault();
            setActiveLineup(state.active + (event.key === 'ArrowRight' ? 1 : -1), { focus: true });
        } else if (event.key === 'Home') {
            event.preventDefault();
            setActiveLineup(0, { focus: true });
        } else if (event.key === 'End') {
            event.preventDefault();
            const games = state.detail && Array.isArray(state.detail.games) ? state.detail.games : [];
            setActiveLineup(games.length - 1, { focus: true });
        }
    });

    window.addEventListener('popstate', () => {
        const params = routeParams();
        const tag = params.get('clan') || '';
        const name = params.get('name') || '';
        if (tag || name) {
            openClan(tag, name, { fromRoute: true });
            return;
        }
        if (!detailView.hidden) closeDetail({ fromRoute: true });
    });

    /* ── Старт ── */

    let displayLocale = intlLocale();
    async function rerenderForLanguage() {
        const nextLocale = intlLocale();
        const localeChanged = nextLocale !== displayLocale;
        displayLocale = nextLocale;

        if (state.leaderboardData) {
            applyStats(state.leaderboardData);
            renderList();
        }

        if (state.detail && !detailView.hidden) {
            const scrollY = window.scrollY;
            renderDetail(state.detail);
            window.scrollTo({ top: scrollY, behavior: 'auto' });
        }
        updateAutoRefreshStatus();

        // Свежая разметка создана на русском — переводим её общим движком.
        if (localeChanged && window.BekutI18n) {
            requestAnimationFrame(() => {
                window.BekutI18n.applyLanguage(window.BekutI18n.currentLanguage(), false);
            });
        }
    }

    document.addEventListener('bekut:appearance', rerenderForLanguage);
    document.addEventListener('bekut:i18n', rerenderForLanguage);

    syncFilterButtons();
    document.addEventListener('visibilitychange', () => {
        updateAutoRefreshStatus();
        if (!document.hidden && Date.now() - lastAutoRefreshAt >= AUTO_REFRESH_MS) {
            refreshVisibleData();
        }
    });
    window.addEventListener('online', () => {
        if (Date.now() - lastAutoRefreshAt >= AUTO_REFRESH_MS) refreshVisibleData();
    });
    loadLeaderboard().finally(startAutoRefresh);
})();
