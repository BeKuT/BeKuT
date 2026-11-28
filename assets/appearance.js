/* ============================================================
   85squadron — единая система оформления
   Один выбор цвета/фона для сайта, кабинета, панели и транскриптов.
   Настройки хранятся в localStorage и, для вошедших пользователей,
   в профиле на сервере (/api/user/appearance).
   ============================================================ */
(function () {
    'use strict';

    const STORAGE_KEY = 'bekut.appearance.v1';
    const LEGACY_THEME_KEY = 'bekut.site.theme';
    const LEGACY_BG_KEY = 'bekut.site.bg';
    const LEGACY_ACCENT_KEY = 'bekut.site.accent';
    const LEGACY_LANG_KEY = 'bekut.site.lang';
    const DEFAULTS = {
        accent: '#ff2d3f',
        preset: 'red',
        background: 'default',
        density: 'comfortable',
        motion: 'full',
        language: 'ru',
        hasChoice: false,
        updatedAt: 0
    };

    const PRESETS = {
        red:     { label: 'Красный',    accent: '#ff2d3f' },
        blue:    { label: 'Синий',      accent: '#4f8dff' },
        emerald: { label: 'Изумрудный', accent: '#2ee6a8' },
        violet:  { label: 'Фиолетовый', accent: '#a855f7' },
        amber:   { label: 'Янтарный',   accent: '#ffb020' },
        rose:    { label: 'Розовый',    accent: '#ff5c8a' },
        cyan:    { label: 'Бирюзовый',  accent: '#22d3ee' },
        lime:    { label: 'Лаймовый',   accent: '#a3e635' }
    };

    const BACKGROUNDS = {
        default: { label: 'Стандарт',  css: 'radial-gradient(circle at 25% 25%, #ff5a63 0%, #8c0614 38%, #12080a 78%)' },
        dawn:    { label: 'Рассвет',   css: 'linear-gradient(180deg, #2a0f18 0%, #7d2b2a 42%, #e0803f 68%, #160a0d 100%)' },
        night:   { label: 'Ночь',      css: 'linear-gradient(180deg, #16224a 0%, #0b1020 55%, #05070e 100%)' },
        storm:   { label: 'Бой',       css: 'linear-gradient(180deg, #180609 0%, #52121b 50%, #1b0709 100%)' },
        wt:      { label: 'Поле боя',  css: "url('/assets/bg/wt.webp') center 34% / cover no-repeat" }
    };

    let state = normalize(DEFAULTS);
    let defaults = null;
    let authenticated = null;
    let syncStarted = false;
    let lastSyncAt = 0;
    let previewFrame = 0;
    let pendingPreview = null;
    let globalTheme = { backgroundColor: null, surfaceColor: null };
    const panels = new Set();

    /* ── Цветовые утилиты ── */

    function normalizeHex(value) {
        if (typeof value !== 'string') return null;
        let raw = value.trim().toLowerCase();
        if (!raw.startsWith('#')) raw = '#' + raw;
        if (/^#[0-9a-f]{3}$/.test(raw)) {
            raw = '#' + raw[1] + raw[1] + raw[2] + raw[2] + raw[3] + raw[3];
        }
        return /^#[0-9a-f]{6}$/.test(raw) ? raw : null;
    }

    function hexToRgb(hex) {
        const clean = (normalizeHex(hex) || DEFAULTS.accent).slice(1);
        return {
            r: parseInt(clean.slice(0, 2), 16),
            g: parseInt(clean.slice(2, 4), 16),
            b: parseInt(clean.slice(4, 6), 16)
        };
    }

    function rgbToHex(r, g, b) {
        const to = value => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, '0');
        return '#' + to(r) + to(g) + to(b);
    }

    function mix(hexA, hexB, weight = 0.5) {
        const a = hexToRgb(hexA);
        const b = hexToRgb(hexB);
        const t = Math.max(0, Math.min(1, weight));
        return rgbToHex(
            a.r + (b.r - a.r) * t,
            a.g + (b.g - a.g) * t,
            a.b + (b.b - a.b) * t
        );
    }

    function luminance(hex) {
        const { r, g, b } = hexToRgb(hex);
        const channel = value => {
            const v = value / 255;
            return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
        };
        return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
    }

    function paletteFor(accent) {
        const base = normalizeHex(accent) || DEFAULTS.accent;
        const rgb = hexToRgb(base);
        return {
            accent: base,
            rgb: `${rgb.r}, ${rgb.g}, ${rgb.b}`,
            bright: mix(base, '#ffffff', 0.18),
            text: mix(base, '#ffffff', 0.58),
            deep: mix(base, '#000000', 0.34),
            dark: mix(base, '#000000', 0.62),
            soft: mix(base, '#ffffff', 0.88),
            onAccent: luminance(base) > 0.62 ? '#160d0f' : '#ffffff'
        };
    }

    function presetFor(accent) {
        const normalized = normalizeHex(accent);
        if (!normalized) return 'red';
        for (const [id, preset] of Object.entries(PRESETS)) {
            if (preset.accent.toLowerCase() === normalized) return id;
        }
        return 'custom';
    }

    /* ── Нормализация и хранение ── */

    function normalize(raw) {
        const source = raw && typeof raw === 'object' ? raw : {};
        let accent = normalizeHex(source.accent);
        let preset = typeof source.preset === 'string' && (PRESETS[source.preset] || source.preset === 'custom')
            ? source.preset
            : null;
        if (!accent && preset && PRESETS[preset]) accent = PRESETS[preset].accent;
        if (!accent) accent = DEFAULTS.accent;
        if (!preset || (preset !== 'custom' && !PRESETS[preset])) preset = presetFor(accent);
        if (preset !== 'custom' && PRESETS[preset] && PRESETS[preset].accent.toLowerCase() !== accent) {
            preset = presetFor(accent);
        }
        return {
            accent,
            preset,
            background: Object.prototype.hasOwnProperty.call(BACKGROUNDS, source.background) ? source.background : 'default',
            density: source.density === 'compact' ? 'compact' : 'comfortable',
            motion: source.motion === 'reduce' ? 'reduce' : 'full',
            language: typeof source.language === 'string' ? source.language : 'ru',
            hasChoice: Boolean(source.hasChoice),
            updatedAt: Number(source.updatedAt) || 0
        };
    }

    function normalizeGlobalTheme(raw) {
        const source = raw && typeof raw === 'object' ? raw : {};
        return {
            backgroundColor: normalizeHex(source.backgroundColor),
            surfaceColor: normalizeHex(source.surfaceColor),
        };
    }

    function readStorage() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (!raw) return null;
            const parsed = JSON.parse(raw);
            return parsed && typeof parsed === 'object' ? normalize(parsed) : null;
        } catch (e) {
            return null;
        }
    }

    function writeStorage(next) {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        } catch (e) { /* приватный режим — работаем без сохранения */ }
    }

    function removeStorage() {
        try { localStorage.removeItem(STORAGE_KEY); } catch (e) {}
    }

    // Перенос старых настроек сайта (bekut.site.*) в общий формат.
    function migrateLegacy() {
        const existing = readStorage();
        if (existing) return existing;
        let theme = null;
        let bg = null;
        let accent = null;
        let language = null;
        try {
            const rawTheme = localStorage.getItem(LEGACY_THEME_KEY);
            if (rawTheme) {
                try {
                    const parsed = JSON.parse(rawTheme);
                    theme = parsed && typeof parsed === 'object' ? parsed.value : rawTheme;
                } catch (e) { theme = rawTheme; }
            }
            const rawBg = localStorage.getItem(LEGACY_BG_KEY);
            if (rawBg) {
                try {
                    const parsed = JSON.parse(rawBg);
                    bg = parsed && typeof parsed === 'object' ? parsed.value : rawBg;
                } catch (e) { bg = rawBg; }
            }
            accent = localStorage.getItem(LEGACY_ACCENT_KEY);
            const rawLang = localStorage.getItem(LEGACY_LANG_KEY);
            if (rawLang) {
                try {
                    const parsed = JSON.parse(rawLang);
                    language = parsed && typeof parsed === 'object' ? parsed.value : rawLang;
                } catch (e) { language = rawLang; }
            }
        } catch (e) {}
        if (!theme && !bg && !accent && !language) return null;
        const preset = PRESETS[theme] ? theme : (normalizeHex(accent) ? 'custom' : 'red');
        const next = normalize({
            accent: normalizeHex(accent) || (PRESETS[preset] ? PRESETS[preset].accent : DEFAULTS.accent),
            preset,
            background: bg || 'default',
            language: language || 'ru',
            hasChoice: true,
            updatedAt: 0
        });
        writeStorage(next);
        return next;
    }

    /* ── Применение ── */

    function applyGlobalTheme() {
        const root = document.documentElement;
        // Личный фон пользователя важнее глобального цвета: если участник
        // выбрал сцену, не перекрываем её фоном из настроек сайта.
        const personalBackground = state.hasChoice && state.background !== 'default';
        const bg = personalBackground ? null : globalTheme.backgroundColor;
        if (bg) {
            root.style.setProperty('--site-bg', bg);
            root.dataset.siteBg = '1';
            const meta = document.querySelector('meta[name="theme-color"]');
            if (meta) meta.setAttribute('content', bg);
        } else {
            root.style.removeProperty('--site-bg');
            delete root.dataset.siteBg;
        }

        const surface = globalTheme.surfaceColor;
        if (!surface) {
            delete root.dataset.siteSurface;
            for (const name of [
                '--site-surface', '--site-surface-rgb', '--site-surface-2',
                '--site-surface-ink', '--site-surface-muted', '--site-surface-muted-2',
                '--site-surface-line', '--site-surface-line-soft', '--site-surface-hover',
                '--site-surface-accent-text'
            ]) root.style.removeProperty(name);
            return;
        }

        const rgb = hexToRgb(surface);
        const surfaceIsLight = luminance(surface) > 0.56;
        const ink = surfaceIsLight ? '#160d0f' : '#f7f2f2';
        const inkRgb = hexToRgb(ink);
        root.style.setProperty('--site-surface', surface);
        root.style.setProperty('--site-surface-rgb', `${rgb.r}, ${rgb.g}, ${rgb.b}`);
        root.style.setProperty('--site-surface-2', mix(surface, ink, 0.045));
        root.style.setProperty('--site-surface-ink', ink);
        root.style.setProperty('--site-surface-muted', mix(ink, surface, 0.42));
        root.style.setProperty('--site-surface-muted-2', mix(ink, surface, 0.60));
        root.style.setProperty('--site-surface-line', `rgba(${inkRgb.r}, ${inkRgb.g}, ${inkRgb.b}, .14)`);
        root.style.setProperty('--site-surface-line-soft', `rgba(${inkRgb.r}, ${inkRgb.g}, ${inkRgb.b}, .08)`);
        root.style.setProperty('--site-surface-hover', mix(surface, ink, 0.07));
        root.style.setProperty('--site-surface-accent-text', surfaceIsLight
            ? mix(state.accent, ink, 0.42)
            : mix(state.accent, '#ffffff', 0.58));
        root.dataset.siteSurface = '1';
    }

    function applyToDocument(next) {
        const normalized = normalize(next);
        state = normalized;
        const palette = paletteFor(normalized.accent);
        const root = document.documentElement;
        root.style.setProperty('--red', palette.accent);
        root.style.setProperty('--red-rgb', palette.rgb);
        root.style.setProperty('--red-bright', palette.bright);
        root.style.setProperty('--red-text', palette.text);
        root.style.setProperty('--red-deep', palette.deep);
        root.style.setProperty('--red-dark', palette.dark);
        root.style.setProperty('--red-soft', palette.soft);
        root.style.setProperty('--on-accent', palette.onAccent);
        root.style.setProperty('--accent', palette.accent);
        root.style.setProperty('--accent-rgb', palette.rgb);
        root.style.setProperty('--accent-bright', palette.bright);
        root.style.setProperty('--accent-text', palette.text);
        root.style.setProperty('--accent-deep', palette.deep);
        root.style.setProperty('--accent-dark', palette.dark);
        root.style.setProperty('--accent-soft', palette.soft);
        root.dataset.theme = normalized.preset;
        root.dataset.bg = normalized.background;
        root.dataset.density = normalized.density;
        root.dataset.motion = normalized.motion;
        if (normalized.density === 'compact') root.classList.add('compact-ui');
        else root.classList.remove('compact-ui');
        if (normalized.motion === 'reduce') root.classList.add('reduce-motion');
        else root.classList.remove('reduce-motion');
        const meta = document.querySelector('meta[name="theme-color"]');
        if (meta) meta.setAttribute('content', '#070506');
        applyGlobalTheme();
        renderPanels();
        try {
            document.dispatchEvent(new CustomEvent('bekut:appearance', { detail: { ...normalized, palette } }));
        } catch (e) {}
        return normalized;
    }

    function save(next, options = {}) {
        const merged = normalize({
            ...state,
            ...next,
            hasChoice: true,
            updatedAt: Date.now()
        });
        state = merged;
        writeStorage(merged);
        applyToDocument(merged);
        if (options.sync !== false) pushToServer(merged);
        return merged;
    }

    function preview(next) {
        pendingPreview = { ...(pendingPreview || state), ...next };
        if (previewFrame) return state;
        previewFrame = requestAnimationFrame(() => {
            previewFrame = 0;
            const snapshot = pendingPreview;
            pendingPreview = null;
            if (snapshot) applyToDocument(snapshot);
        });
        return state;
    }

    function reset(options = {}) {
        removeStorage();
        // Старые ключи оформления тоже очищаем, иначе migrateLegacy()
        // вернёт прежний выбор при следующей загрузке страницы.
        try {
            localStorage.removeItem(LEGACY_THEME_KEY);
            localStorage.removeItem(LEGACY_BG_KEY);
            localStorage.removeItem(LEGACY_ACCENT_KEY);
            localStorage.removeItem(LEGACY_LANG_KEY);
        } catch (e) { /* приватный режим */ }
        const fallback = defaults
            ? normalize({ ...defaults, hasChoice: false, updatedAt: 0 })
            : normalize(DEFAULTS);
        state = fallback;
        applyToDocument(fallback);
        if (options.sync !== false && authenticated !== false) {
            fetch('/api/user/appearance', {
                method: 'DELETE',
                credentials: 'same-origin',
                headers: { Accept: 'application/json' }
            }).catch(() => {});
        }
        return fallback;
    }

    function pushToServer(next) {
        if (typeof fetch !== 'function') return;
        // Гостю нечего сохранять в профиль — не шлём заведомо 401-запрос.
        if (authenticated === false) return;
        fetch('/api/user/appearance', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({
                accent: next.accent,
                preset: next.preset,
                background: next.background,
                density: next.density,
                motion: next.motion,
                language: next.language,
                updatedAt: next.updatedAt
            })
        }).then(response => (response.ok ? response.json() : null))
            .then(data => {
                if (data && data.appearance && Number(data.appearance.updatedAt) > Number(state.updatedAt)) {
                    const serverState = normalize({ ...data.appearance, hasChoice: true });
                    state = serverState;
                    writeStorage(serverState);
                    applyToDocument(serverState);
                }
            })
            .catch(() => {});
    }

    function sync(options = {}) {
        if (typeof fetch !== 'function') return Promise.resolve(state);
        const force = Boolean(options.force);
        if (!force && syncStarted && Date.now() - lastSyncAt < 15000) return Promise.resolve(state);
        syncStarted = true;
        lastSyncAt = Date.now();
        return fetch('/api/user/appearance', {
            credentials: 'same-origin',
            headers: { Accept: 'application/json' }
        })
            .then(response => (response.ok ? response.json() : null))
            .then(data => {
                if (!data) return state;
                authenticated = Boolean(data.authenticated);
                globalTheme = normalizeGlobalTheme(data.globals);
                defaults = data.defaults ? normalize({ ...data.defaults, hasChoice: false, updatedAt: 0 }) : defaults;
                const local = readStorage();
                const server = data.appearance ? normalize(data.appearance) : null;
                if (server && (!local || !local.hasChoice || Number(server.updatedAt) >= Number(local.updatedAt))) {
                    const merged = normalize({ ...server, hasChoice: true });
                    state = merged;
                    writeStorage(merged);
                    applyToDocument(merged);
                } else if (!local && defaults) {
                    state = defaults;
                    applyToDocument(defaults);
                } else if (local && local.hasChoice && data.authenticated && (!server || Number(local.updatedAt) > Number(server.updatedAt))) {
                    // Локальный выбор новее серверного (например, POST не дошёл) —
                    // отправляем его в профиль, чтобы он не потерялся.
                    pushToServer(local);
                } else if (local) {
                    state = local;
                    applyToDocument(local);
                }
                applyGlobalTheme();
                return state;
            })
            .catch(() => state);
    }

    function setPreset(name, options = {}) {
        if (!PRESETS[name]) return state;
        return save({ accent: PRESETS[name].accent, preset: name }, options);
    }

    function setAccent(value, options = {}) {
        const accent = normalizeHex(value);
        if (!accent) return null;
        return save({ accent, preset: presetFor(accent) }, options);
    }

    function setBackground(name, options = {}) {
        if (!Object.prototype.hasOwnProperty.call(BACKGROUNDS, name)) return state;
        return save({ background: name }, options);
    }

    function setDensity(value, options = {}) {
        return save({ density: value === 'compact' ? 'compact' : 'comfortable' }, options);
    }

    function setMotion(value, options = {}) {
        return save({ motion: value === 'reduce' ? 'reduce' : 'full' }, options);
    }

    function setLanguage(code, options = {}) {
        if (typeof code !== 'string' || !code) return state;
        return save({ language: code }, options);
    }

    /* ── Стили панели и общих фонов ── */

    function ensureStyles() {
        if (document.getElementById('bekut-appearance-styles')) return;
        const style = document.createElement('style');
        style.id = 'bekut-appearance-styles';
        style.textContent = `
            /* Общие доступные состояния и аккуратные микровзаимодействия */
            :where(a, button, input, select, textarea, [role="button"]) {
                -webkit-tap-highlight-color: transparent;
            }
            :where(a, button, input, select, textarea, [role="button"]):focus-visible {
                outline: 2px solid var(--red, #ff2d3f);
                outline-offset: 3px;
            }
            @media (hover: hover) and (prefers-reduced-motion: no-preference) {
                .site-gear, .hub-icon-btn, .hub-tab, .nav-item, .auth-user,
                .lang-trigger, .bg-option, .seg button, .ln-settings {
                    transition-timing-function: var(--ease, cubic-bezier(.22, 1, .36, 1));
                }
                .site-gear:hover, .hub-icon-btn:hover, .ln-settings:hover {
                    transform: translateY(-1px);
                }
            }

            /* Общие фоны для страниц без собственной сцены */
            html[data-bg="dawn"]:not([data-appearance-native-bg]) body {
                background: linear-gradient(180deg, #120a10 0%, #3d1620 30%, #8d3830 56%, #d8823f 74%, #7c3a26 87%, #140a0c 100%) !important;
                background-attachment: fixed !important;
            }
            html[data-bg="night"]:not([data-appearance-native-bg]) body {
                background: radial-gradient(130% 95% at 50% 4%, #1d2b52 0%, #101a33 34%, #080c18 62%, #04050a 100%) !important;
                background-attachment: fixed !important;
            }
            html[data-bg="storm"]:not([data-appearance-native-bg]) body {
                background: linear-gradient(180deg, #0a0507 0%, #24080d 30%, #4e1119 56%, #2a0a10 78%, #0a0507 100%) !important;
                background-attachment: fixed !important;
            }
            html[data-bg="wt"]:not([data-appearance-native-bg]) body {
                background:
                    radial-gradient(120% 95% at 52% 32%, rgba(6,4,5,.08) 0%, rgba(6,4,5,.42) 58%, rgba(6,4,5,.88) 100%),
                    linear-gradient(180deg, rgba(7,9,15,.6) 0%, rgba(7,9,15,.16) 34%, rgba(9,7,8,.52) 78%, #0b0808 100%),
                    url('/assets/bg/wt.webp') center 34% / cover no-repeat fixed,
                    #0b0808 !important;
            }
            html[data-bg]:not([data-bg="default"]):not([data-appearance-native-bg]) .bg {
                background: transparent !important;
            }
            html[data-bg]:not([data-bg="default"]):not([data-appearance-native-bg]) .bg .blob {
                opacity: .18 !important;
            }
            html[data-bg]:not([data-bg="default"]):not([data-appearance-native-bg]) .bg::after {
                background: radial-gradient(120% 90% at 55% 52%, transparent 34%, rgba(0,0,0,.62) 100%) !important;
            }

            /* Глобальные цвета сайта: фон страницы и панели/вкладки. */
            html[data-site-bg] { background-color: var(--site-bg) !important; }
            html[data-site-bg]:not([data-appearance-native-bg]) body {
                background:
                    radial-gradient(55% 45% at 8% -8%, rgba(var(--red-rgb), .16), transparent 70%),
                    radial-gradient(45% 40% at 100% 0%, rgba(var(--red-rgb), .12), transparent 72%),
                    var(--site-bg) !important;
                background-attachment: fixed !important;
            }
            html[data-site-bg] .bg {
                background:
                    radial-gradient(85% 70% at 10% -10%, rgba(var(--red-rgb), .16), transparent 64%),
                    radial-gradient(70% 60% at 100% 0%, rgba(var(--red-rgb), .1), transparent 62%),
                    var(--site-bg) !important;
            }
            html[data-site-bg] .bg .blob { opacity: .2 !important; }
            html[data-site-bg] .bg::after {
                background: radial-gradient(120% 90% at 55% 52%, transparent 38%, rgba(0,0,0,.45) 100%) !important;
            }

            html[data-site-surface] .panel,
            html[data-site-surface] .stat-card,
            html[data-site-surface] .guild-box,
            html[data-site-surface] .glass,
            html[data-site-surface] .soft,
            html[data-site-surface] .cta,
            html[data-site-surface] .hub-panel,
            html[data-site-surface] .hub-table-wrap,
            html[data-site-surface] .stat,
            html[data-site-surface] .section-list,
            html[data-site-surface] .drawer,
            html[data-site-surface] .transcript-card,
            html[data-site-surface] .apps-panel,
            html[data-site-surface] .access-card,
            html[data-site-surface] .error-panel,
            html[data-site-surface] .site-card,
            html[data-site-surface] .command-card,
            html[data-site-surface] .ticket-panel-preview,
            html[data-site-surface] .appearance-preview,
            html[data-site-surface] .site-pop,
            html[data-site-surface] .lang-menu,
            html[data-site-surface] .site-gear,
            html[data-site-surface] .auth-user,
            html[data-site-surface] .lang-trigger,
            html[data-site-surface] .bg-option,
            html[data-site-surface] .seg button,
            html[data-site-surface] .hub-tab,
            html[data-site-surface] .hub-icon-btn,
            html[data-site-surface] .top .nav a,
            html[data-site-surface] .nav a,
            html[data-site-surface] .sidebar .nav,
            html[data-site-surface] .topbar,
            html[data-site-surface] .top {
                --ink: var(--site-surface-ink);
                --muted: var(--site-surface-muted);
                --muted-2: var(--site-surface-muted-2);
                --line: var(--site-surface-line);
                --line-soft: var(--site-surface-line-soft);
                --red-text: var(--site-surface-accent-text);
                --accent-text: var(--site-surface-accent-text);
                color: var(--site-surface-ink);
                background:
                    radial-gradient(120% 110% at 100% 0%, rgba(var(--red-rgb), .07), transparent 54%),
                    var(--site-surface) !important;
            }
            html[data-site-surface] .top .nav a,
            html[data-site-surface] .nav a,
            html[data-site-surface] .site-gear,
            html[data-site-surface] .auth-user,
            html[data-site-surface] .lang-trigger,
            html[data-site-surface] .bg-option,
            html[data-site-surface] .seg button,
            html[data-site-surface] .hub-tab,
            html[data-site-surface] .hub-icon-btn {
                background: var(--site-surface) !important;
                border-color: var(--site-surface-line) !important;
            }
            html[data-site-surface] .top .nav a:hover,
            html[data-site-surface] .nav a:hover,
            html[data-site-surface] .site-gear:hover,
            html[data-site-surface] .auth-user:hover,
            html[data-site-surface] .lang-trigger:hover,
            html[data-site-surface] .bg-option:hover,
            html[data-site-surface] .seg button:hover,
            html[data-site-surface] .hub-tab:hover,
            html[data-site-surface] .hub-icon-btn:hover {
                background: var(--site-surface-hover) !important;
                color: var(--site-surface-ink) !important;
            }
            html[data-site-surface] .top .nav a.active,
            html[data-site-surface] .nav a.active,
            html[data-site-surface] .hub-tab.on {
                background:
                    linear-gradient(180deg, rgba(var(--red-rgb), .26), rgba(var(--red-rgb), .12)),
                    var(--site-surface) !important;
                color: var(--site-surface-ink) !important;
            }
            html[data-site-surface] .panel-head,
            html[data-site-surface] .site-card-head {
                background: var(--site-surface-2) !important;
                border-color: var(--site-surface-line) !important;
            }
            html[data-site-surface] .command-title code,
            html[data-site-surface] .site-card-head h3 {
                color: var(--site-surface-ink);
            }
            html[data-site-surface] .glass .soft,
            html[data-site-surface] .soft .soft {
                background: var(--site-surface-2) !important;
            }
            html[data-site-surface] .nav-item { color: var(--site-surface-muted); }
            html[data-site-surface] .nav-item:hover { background: var(--site-surface-hover) !important; color: var(--site-surface-ink); }
            html[data-site-surface] .nav-item.active {
                background:
                    linear-gradient(90deg, rgba(var(--red-rgb), .22), rgba(var(--red-rgb), .05) 62%, transparent) !important;
                color: var(--site-surface-ink);
            }
            html[data-site-surface] .topbar,
            html[data-site-surface] .top {
                background:
                    linear-gradient(180deg, color-mix(in srgb, var(--site-surface) 94%, transparent), color-mix(in srgb, var(--site-surface) 70%, transparent)) !important;
                border-color: var(--site-surface-line) !important;
            }
            html[data-site-surface] .site-pop,
            html[data-site-surface] .lang-menu,
            html[data-site-surface] .section-list,
            html[data-site-surface] .drawer {
                background: var(--site-surface) !important;
            }

            /* Транскрипты: основной блок сообщений и шапка тоже должны получать
               глобальный цвет панелей. Страницы сайта помечены data-appearance,
               поэтому их секции это правило не затрагивает. */
            html[data-site-surface]:not([data-appearance]) .hero,
            html[data-site-surface]:not([data-appearance]) .header,
            html[data-site-surface]:not([data-appearance]) .section,
            html[data-site-surface]:not([data-appearance]) .participants-section,
            html[data-site-surface]:not([data-appearance]) .messages-section {
                --ink: var(--site-surface-ink);
                --muted: var(--site-surface-muted);
                --muted-2: var(--site-surface-muted-2);
                --line: var(--site-surface-line);
                --line-soft: var(--site-surface-line-soft);
                --red-text: var(--site-surface-accent-text);
                --accent-text: var(--site-surface-accent-text);
                color: var(--site-surface-ink);
                background:
                    radial-gradient(120% 110% at 100% 0%, rgba(var(--red-rgb), .07), transparent 54%),
                    var(--site-surface) !important;
            }
            html[data-site-surface]:not([data-appearance]) .section-head,
            html[data-site-surface]:not([data-appearance]) .messages-header {
                background: var(--site-surface-2) !important;
                border-color: var(--site-surface-line) !important;
            }
            html[data-site-surface]:not([data-appearance]) .participant,
            html[data-site-surface]:not([data-appearance]) .search input {
                background: var(--site-surface-2) !important;
                border-color: var(--site-surface-line) !important;
                color: var(--site-surface-ink) !important;
            }
            html[data-site-surface]:not([data-appearance]) .server-details h1,
            html[data-site-surface]:not([data-appearance]) .stat-value,
            html[data-site-surface]:not([data-appearance]) .section-title,
            html[data-site-surface]:not([data-appearance]) .participant .username,
            html[data-site-surface]:not([data-appearance]) .author-name,
            html[data-site-surface]:not([data-appearance]) .message-author,
            html[data-site-surface]:not([data-appearance]) .message-text,
            html[data-site-surface]:not([data-appearance]) .btn:hover {
                color: var(--site-surface-ink) !important;
            }
            html[data-site-surface]:not([data-appearance]) .stat-label,
            html[data-site-surface]:not([data-appearance]) .participant .discriminator,
            html[data-site-surface]:not([data-appearance]) .participant-role.system,
            html[data-site-surface]:not([data-appearance]) .message-time,
            html[data-site-surface]:not([data-appearance]) .message-tag,
            html[data-site-surface]:not([data-appearance]) .footer {
                color: var(--site-surface-muted-2) !important;
            }
            html[data-site-surface]:not([data-appearance]) .channel-name {
                color: var(--site-surface-accent-text) !important;
            }
            html[data-site-surface]:not([data-appearance]) .message:hover {
                background: var(--site-surface-hover) !important;
            }
            html[data-site-surface]:not([data-appearance]) .footer {
                border-color: var(--site-surface-line) !important;
            }

            /* Старые сохранённые транскрипты: акцентные элементы на цвет пользователя.
               У страниц сайта есть data-appearance, поэтому правило их не задевает. */
            html:not([data-appearance]) .header { border-left-color: var(--red) !important; }
            html:not([data-appearance]) .participant .role {
                background: var(--red) !important;
                color: var(--on-accent) !important;
            }

            /* Компактная плотность */
            html.compact-ui { --radius: 16px; --radius-sm: 11px; }
            html.compact-ui .panel-body { padding: 13px; }
            html.compact-ui .page-head { margin-bottom: 14px; }
            html.compact-ui .stat-card { padding: 13px 14px; }
            html.compact-ui .command-card { padding: 10px 12px; }
            html.compact-ui .list-row { padding: 8px 10px; }
            html.compact-ui .topbar-inner { min-height: 60px; padding-top: 8px; padding-bottom: 8px; }
            html.compact-ui .nav-item { padding: 7px 10px; }
            html.compact-ui .nav-group + .nav-group { margin-top: 4px; padding-top: 4px; }
            html.compact-ui .guild-box { padding: 12px; }
            html.reduce-motion *, html.reduce-motion *::before, html.reduce-motion *::after {
                animation-duration: .001ms !important;
                animation-iteration-count: 1 !important;
                transition-duration: .001ms !important;
                scroll-behavior: auto !important;
            }

            /* Плавающая кнопка */
            .bk-ap-fab {
                position: fixed; right: 18px; bottom: 18px; z-index: 1200;
                width: 48px; height: 48px; border-radius: 16px; border: 1px solid rgba(var(--red-rgb), .35);
                display: grid; place-items: center; cursor: pointer;
                color: #fff; background: linear-gradient(180deg, var(--red-bright), var(--red-deep));
                box-shadow: 0 14px 34px rgba(0,0,0,.45), 0 0 0 1px rgba(255,255,255,.06) inset;
                transition: transform .18s ease, filter .18s ease;
            }
            .bk-ap-fab:hover { transform: translateY(-2px); filter: brightness(1.06); }
            .bk-ap-fab svg { width: 22px; height: 22px; }
            .bk-ap-overlay {
                position: fixed; inset: 0; z-index: 1300; display: grid; place-items: end end;
                padding: 18px; background: rgba(0,0,0,.42); backdrop-filter: blur(3px);
                animation: bkApFade .16s ease;
            }
            @keyframes bkApFade { from { opacity: 0; } }
            .bk-ap-card {
                width: min(400px, calc(100vw - 24px)); max-height: min(86vh, 760px); overflow: auto;
                border-radius: 20px; border: 1px solid var(--line, rgba(255,255,255,.1));
                background: linear-gradient(160deg, rgba(36,20,23,.99), rgba(10,7,8,.99));
                box-shadow: 0 30px 80px rgba(0,0,0,.65); color: var(--ink, #f6f1f1);
                font-family: var(--font, system-ui, sans-serif); animation: bkApIn .2s ease;
            }
            @keyframes bkApIn { from { opacity: 0; transform: translateY(10px) scale(.98); } }
            .bk-ap-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 16px 18px 12px; border-bottom: 1px solid rgba(255,255,255,.08); }
            .bk-ap-head b { display: block; font-size: 15px; letter-spacing: .01em; }
            .bk-ap-head span { display: block; color: var(--muted-2, #8b8183); font-size: 11.5px; margin-top: 2px; }
            .bk-ap-close { border: 0; background: transparent; color: var(--muted, #a8a0a2); font-size: 22px; line-height: 1; cursor: pointer; }
            .bk-ap-body { padding: 14px 18px 16px; }
            .bk-ap-label { margin: 2px 0 8px; color: var(--muted-2, #8b8183); font-size: 10px; font-weight: 800; letter-spacing: .12em; text-transform: uppercase; }
            .bk-ap-swatches { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 7px; margin-bottom: 12px; }
            .bk-ap-swatch {
                display: flex; align-items: center; gap: 7px; padding: 8px 9px; border-radius: 10px;
                border: 1px solid rgba(255,255,255,.09); background: rgba(255,255,255,.03);
                color: var(--muted, #a8a0a2); font: inherit; font-size: 10.5px; font-weight: 700; cursor: pointer;
                text-align: left; min-width: 0;
            }
            .bk-ap-swatch:hover { color: var(--ink, #fff); border-color: rgba(var(--red-rgb), .4); }
            .bk-ap-swatch.on { color: #fff; border-color: rgba(var(--red-rgb), .6); background: rgba(var(--red-rgb), .15); }
            .bk-ap-dot { width: 14px; height: 14px; border-radius: 50%; flex: 0 0 auto; box-shadow: inset 0 1px 0 rgba(255,255,255,.4); }
            .bk-ap-swatch em { overflow: hidden; text-overflow: ellipsis; white-space: normal; line-height: 1.15; font-style: normal; }
            .bk-ap-custom { display: flex; gap: 7px; align-items: center; margin-bottom: 14px; }
            .bk-ap-custom input[type="color"] {
                width: 42px; height: 38px; padding: 3px; border-radius: 10px; border: 1px solid rgba(255,255,255,.12);
                background: rgba(0,0,0,.3); cursor: pointer; flex: 0 0 auto;
            }
            .bk-ap-custom input[type="text"] {
                flex: 1; min-width: 0; min-height: 38px; padding: 8px 10px; border-radius: 10px;
                border: 1px solid rgba(255,255,255,.12); background: rgba(0,0,0,.32); color: var(--ink, #fff);
                font: inherit; font-size: 12.5px; font-family: ui-monospace, Consolas, monospace;
            }
            .bk-ap-custom button, .bk-ap-reset {
                min-height: 38px; padding: 0 12px; border-radius: 10px; border: 1px solid rgba(255,255,255,.12);
                background: rgba(255,255,255,.04); color: var(--ink, #fff); font: inherit; font-size: 12px;
                font-weight: 700; cursor: pointer; white-space: nowrap;
            }
            .bk-ap-custom button:hover, .bk-ap-reset:hover { border-color: rgba(var(--red-rgb), .5); background: rgba(var(--red-rgb), .1); }
            .bk-ap-bgs { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 6px; margin-bottom: 14px; }
            .bk-ap-bg {
                border: 1px solid rgba(255,255,255,.1); border-radius: 9px; background: rgba(255,255,255,.03);
                color: var(--muted-2, #8b8183); font: inherit; font-size: 9.5px; font-weight: 700; cursor: pointer;
                padding: 4px 4px 5px; display: flex; flex-direction: column; gap: 4px; align-items: center;
            }
            .bk-ap-bg:hover { color: var(--ink, #fff); border-color: rgba(var(--red-rgb), .4); }
            .bk-ap-bg.on { color: #fff; border-color: rgba(var(--red-rgb), .6); background: rgba(var(--red-rgb), .12); }
            .bk-ap-bg i { width: 100%; height: 26px; border-radius: 6px; background: var(--thumb); box-shadow: inset 0 0 0 1px rgba(255,255,255,.08); }
            .bk-ap-toggle { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 9px 0; border-top: 1px solid rgba(255,255,255,.06); font-size: 12.5px; color: var(--muted, #a8a0a2); cursor: pointer; }
            .bk-ap-toggle > span { order: 1; flex: 1; line-height: 1.3; }
            .bk-ap-toggle input {
                order: 2;
                appearance: none;
                -webkit-appearance: none;
                width: 34px;
                min-width: 34px;
                height: 20px;
                margin: 0;
                border: 1px solid rgba(255,255,255,.22);
                border-radius: 999px;
                background: rgba(255,255,255,.08);
                position: relative;
                cursor: pointer;
                transition: background .16s ease, border-color .16s ease;
                outline-offset: 3px;
            }
            .bk-ap-toggle input::after {
                content: "";
                position: absolute;
                top: 2px;
                left: 2px;
                width: 14px;
                height: 14px;
                border-radius: 50%;
                background: rgba(255,255,255,.78);
                box-shadow: 0 1px 3px rgba(0,0,0,.38);
                transition: transform .16s ease, background .16s ease;
            }
            .bk-ap-toggle input:hover { border-color: rgba(var(--red-rgb), .5); }
            .bk-ap-toggle input:focus-visible { outline: 2px solid rgba(var(--red-rgb), .75); }
            .bk-ap-toggle input:checked {
                border-color: var(--red, #ff2d3f);
                background: var(--red, #ff2d3f);
            }
            .bk-ap-toggle input:checked::after {
                transform: translateX(14px);
                background: #fff;
            }
            .bk-ap-foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-top: 12px; padding-top: 12px; border-top: 1px solid rgba(255,255,255,.08); }
            .bk-ap-status { color: var(--muted-2, #8b8183); font-size: 11px; min-width: 0; overflow-wrap: anywhere; }
            .bk-ap-status.ok { color: #6ee7b7; }
            .bk-ap-status.err { color: #fca5a5; }

            /* Встроенная панель (страница «Внешний вид» в панели управления) */
            .bk-ap-card.bk-ap-inline {
                width: 100%; max-height: none; border-radius: 16px; box-shadow: none;
                background: linear-gradient(160deg, rgba(255,255,255,.035), rgba(0,0,0,.18));
            }
            .bk-ap-card.bk-ap-inline .bk-ap-body { padding: 16px; }
            .bk-ap-card.bk-ap-inline .bk-ap-swatches { grid-template-columns: repeat(auto-fit, minmax(108px, 1fr)); }
            .bk-ap-card.bk-ap-inline .bk-ap-bgs { grid-template-columns: repeat(auto-fit, minmax(76px, 1fr)); }
            .bk-ap-card.bk-ap-inline .bk-ap-head { padding: 15px 16px 11px; }
            .bk-ap-card.bk-ap-inline .bk-ap-head b { font-size: 13px; }
            .bk-ap-card.bk-ap-inline .bk-ap-close { display: none; }
            @media print {
                .bk-ap-fab, .bk-ap-overlay { display: none !important; }
            }

            @media (max-width: 480px) {
                .bk-ap-swatches { grid-template-columns: repeat(3, minmax(0, 1fr)); }
                .bk-ap-bgs { grid-template-columns: repeat(5, minmax(0, 1fr)); }
                .bk-ap-overlay { padding: 10px; }
            }
        `;
        (document.head || document.documentElement).appendChild(style);
    }

    function createPanel() {
        ensureStyles();
        const card = document.createElement('div');
        card.className = 'bk-ap-card';
        card.innerHTML = `
            <div class="bk-ap-head">
                <div><b>Внешний вид</b><span>Цвет и фон на всех страницах сайта</span></div>
                <button type="button" class="bk-ap-close" data-ap-close aria-label="Закрыть">×</button>
            </div>
            <div class="bk-ap-body">
                <div class="bk-ap-label">Цвет акцента</div>
                <div class="bk-ap-swatches" data-ap-presets></div>
                <div class="bk-ap-custom">
                    <input type="color" data-ap-color aria-label="Свой цвет">
                    <input type="text" data-ap-hex maxlength="7" spellcheck="false" placeholder="#ff2d3f" aria-label="HEX-код цвета">
                    <button type="button" data-ap-apply>Применить</button>
                </div>
                <div class="bk-ap-label">Фон</div>
                <div class="bk-ap-bgs" data-ap-bgs></div>
                <label class="bk-ap-toggle"><span>Компактная плотность</span><input type="checkbox" data-ap-density></label>
                <label class="bk-ap-toggle"><span>Меньше анимаций</span><input type="checkbox" data-ap-motion></label>
                <div class="bk-ap-foot">
                    <span class="bk-ap-status" data-ap-status>Настройки сохраняются автоматически</span>
                    <button type="button" class="bk-ap-reset" data-ap-reset>Сбросить</button>
                </div>
            </div>`;

        const presets = card.querySelector('[data-ap-presets]');
        presets.innerHTML = Object.entries(PRESETS).map(([id, preset]) => `
            <button type="button" class="bk-ap-swatch" data-ap-preset="${id}" title="${preset.label}">
                <span class="bk-ap-dot" style="background:${preset.accent}"></span><em>${preset.label}</em>
            </button>`).join('');

        const bgs = card.querySelector('[data-ap-bgs]');
        bgs.innerHTML = Object.entries(BACKGROUNDS).map(([id, bg]) => `
            <button type="button" class="bk-ap-bg" data-ap-bg="${id}" title="${bg.label}">
                <i style="--thumb:${bg.css}"></i>${bg.label}
            </button>`).join('');

        const color = card.querySelector('[data-ap-color]');
        const hex = card.querySelector('[data-ap-hex]');
        const status = card.querySelector('[data-ap-status]');

        const setStatus = (text, kind) => {
            status.textContent = text;
            status.className = 'bk-ap-status' + (kind ? ' ' + kind : '');
        };

        presets.addEventListener('click', event => {
            const button = event.target.closest('[data-ap-preset]');
            if (!button) return;
            setPreset(button.dataset.apPreset);
            setStatus('Сохранено', 'ok');
        });

        bgs.addEventListener('click', event => {
            const button = event.target.closest('[data-ap-bg]');
            if (!button) return;
            setBackground(button.dataset.apBg);
            setStatus('Фон сохранён', 'ok');
        });

        color.addEventListener('input', () => {
            const value = normalizeHex(color.value);
            if (!value) return;
            preview({ accent: value, preset: presetFor(value) });
            hex.value = value;
        });
        color.addEventListener('change', () => {
            const value = normalizeHex(color.value);
            if (!value) return;
            setAccent(value);
            setStatus('Свой цвет сохранён', 'ok');
        });

        const applyHex = () => {
            const value = normalizeHex(hex.value);
            if (!value) {
                setStatus('Нужен HEX-код вида #ff2d3f', 'err');
                return;
            }
            setAccent(value);
            setStatus('Свой цвет сохранён', 'ok');
        };
        card.querySelector('[data-ap-apply]').addEventListener('click', applyHex);
        hex.addEventListener('input', () => {
            const value = normalizeHex(hex.value);
            if (!value) return;
            preview({ accent: value, preset: presetFor(value) });
            color.value = value;
        });
        hex.addEventListener('keydown', event => {
            if (event.key === 'Enter') {
                event.preventDefault();
                applyHex();
            }
        });

        card.querySelector('[data-ap-density]').addEventListener('change', event => {
            setDensity(event.target.checked ? 'compact' : 'comfortable');
            setStatus('Плотность интерфейса сохранена', 'ok');
        });
        card.querySelector('[data-ap-motion]').addEventListener('change', event => {
            setMotion(event.target.checked ? 'reduce' : 'full');
            setStatus('Анимации настроены', 'ok');
        });
        card.querySelector('[data-ap-reset]').addEventListener('click', () => {
            reset();
            setStatus('Возвращены настройки сайта по умолчанию', 'ok');
        });

        const panel = {
            card,
            update() {
                const current = state;
                card.querySelectorAll('[data-ap-preset]').forEach(button => {
                    button.classList.toggle('on', current.preset === button.dataset.apPreset);
                });
                card.querySelectorAll('[data-ap-bg]').forEach(button => {
                    button.classList.toggle('on', current.background === button.dataset.apBg);
                });
                color.value = current.accent;
                hex.value = current.accent;
                card.querySelector('[data-ap-density]').checked = current.density === 'compact';
                card.querySelector('[data-ap-motion]').checked = current.motion === 'reduce';
            }
        };
        panel.update();
        panels.add(panel);
        return panel;
    }

    function renderPanels() {
        panels.forEach(panel => {
            try { panel.update(); } catch (e) {}
        });
    }

    function mount(container) {
        const target = typeof container === 'string' ? document.querySelector(container) : container;
        if (!target) return null;
        const panel = createPanel();
        panel.card.classList.add('bk-ap-inline');
        // Встроенной панели на странице «Внешний вид» крестик не нужен:
        // она не закрывается, а просто живёт в контейнере.
        const close = panel.card.querySelector('[data-ap-close]');
        if (close) close.hidden = true;
        target.appendChild(panel.card);
        return panel;
    }

    let overlay = null;
    let floatingPanel = null;
    let overlayKeyHandler = null;

    function closePanel() {
        if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
        overlay = null;
        floatingPanel = null;
        if (overlayKeyHandler) {
            document.removeEventListener('keydown', overlayKeyHandler);
            overlayKeyHandler = null;
        }
    }

    function openPanel() {
        if (overlay) {
            closePanel();
            return;
        }
        ensureStyles();
        overlay = document.createElement('div');
        overlay.className = 'bk-ap-overlay';
        overlay.addEventListener('click', event => {
            if (event.target === overlay) closePanel();
        });
        floatingPanel = createPanel();
        overlay.appendChild(floatingPanel.card);
        document.body.appendChild(overlay);
        floatingPanel.card.querySelector('[data-ap-close]').addEventListener('click', closePanel);
        overlayKeyHandler = event => {
            if (event.key === 'Escape') closePanel();
        };
        document.addEventListener('keydown', overlayKeyHandler);
    }

    function addFloatingButton() {
        if (document.getElementById('bk-ap-fab')) return;
        ensureStyles();
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'bk-ap-fab';
        button.id = 'bk-ap-fab';
        button.title = 'Настроить цвет и фон';
        button.setAttribute('aria-label', 'Настроить цвет и фон');
        button.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.11-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.6 8.9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 8.96 4.6a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87V9a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1z"/></svg>';
        button.addEventListener('click', openPanel);
        document.body.appendChild(button);
    }

    /* ── Инициализация ── */

    // Общие стили фонов и панели нужны сразу, а не только после открытия
    // шестерёнки: иначе выбранный фон не применялся на страницах без FAB.
    ensureStyles();

    const stored = migrateLegacy();
    if (stored) applyToDocument(stored);
    else applyToDocument(DEFAULTS);

    window.__SITE_THEMES__ = {};
    Object.entries(PRESETS).forEach(([id, preset]) => {
        const palette = paletteFor(preset.accent);
        window.__SITE_THEMES__[id] = {
            label: preset.label,
            accent: palette.accent,
            rgb: palette.rgb,
            deep: palette.deep,
            dark: palette.dark,
            soft: palette.soft,
            bright: palette.bright,
            text: palette.text,
            onAccent: palette.onAccent
        };
    });
    window.__SITE_BACKGROUNDS__ = Object.keys(BACKGROUNDS);
    window.__applySiteTheme = name => {
        if (PRESETS[name]) setPreset(name, { sync: false });
    };
    window.__applySiteBg = name => setBackground(name, { sync: false });

    const api = {
        STORAGE_KEY,
        PRESETS,
        BACKGROUNDS,
        get: () => ({ ...state }),
        getPalette: accent => paletteFor(accent),
        normalizeHex,
        apply: applyToDocument,
        preview,
        save,
        setPreset,
        setAccent,
        setBackground,
        setDensity,
        setMotion,
        setLanguage,
        reset,
        sync,
        mount,
        openPanel,
        closePanel,
        createPanel,
        addFloatingButton
    };
    window.BekutAppearance = api;

    function boot() {
        const mode = document.documentElement.dataset.appearance;
        if (mode !== 'manual' && mode !== 'off') addFloatingButton();
        sync();
        window.addEventListener('storage', event => {
            if (event.key !== STORAGE_KEY) return;
            const next = readStorage();
            if (next) {
                state = next;
                applyToDocument(next);
            } else {
                state = defaults
                    ? normalize({ ...defaults, hasChoice: false, updatedAt: 0 })
                    : normalize(DEFAULTS);
                applyToDocument(state);
            }
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot, { once: true });
    } else {
        boot();
    }
})();
