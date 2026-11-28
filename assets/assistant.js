/* ============================================================
   85squadron — «Адъютант», помощник сайта
   ------------------------------------------------------------
   • поддерживает живой разговор и отвечает по базе сайта;
   • голос всегда один — «Светлана», сменить его нельзя;
   • если серверная озвучка недоступна, ответ остаётся текстом;
   • настройки и ключи живут только на сервере, в браузер не попадают;
   • анимации построены на transform/opacity и уважают reduce-motion.
   ============================================================ */
(function () {
    'use strict';

    if (window.__bkAssistantLoaded) return;
    window.__bkAssistantLoaded = true;

    const CONFIG_URL = '/api/assistant/config';
    const CHAT_URL = '/api/assistant/chat';
    const TTS_URL = '/api/assistant/tts';
    const AVATAR_URL = '/assets/brand/adjoint-avatar.png?v=20261129k';
    const STORAGE_KEY = 'bekut.assistant.v1';
    const PAGE = (() => {
        const path = String(window.location.pathname || '').toLowerCase();
        if (path.indexOf('/dashboard') === 0) return 'dashboard';
        if (path.indexOf('/members') === 0) return 'members';
        if (path.indexOf('/lineups') === 0) return 'lineups';
        return 'home';
    })();

    const REDUCED_QUERY = typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;

    const ICONS = {
        headset: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 13a8 8 0 0 1 16 0"/><path d="M4 13v4a2 2 0 0 0 2 2h2v-6H6a2 2 0 0 0-2 2Z"/><path d="M20 13v4a2 2 0 0 1-2 2h-2v-6h2a2 2 0 0 1 2 2Z"/><path d="M12 21h2a2 2 0 0 0 2-2"/></svg>',
        sliders: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/><circle cx="9" cy="6" r="2"/><circle cx="15" cy="12" r="2"/><circle cx="8" cy="18" r="2"/></svg>',
        soundOn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4V5Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18 6a8.5 8.5 0 0 1 0 12"/></svg>',
        soundOff: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4V5Z"/><path d="m16 9 5 5"/><path d="m21 9-5 5"/></svg>',
        close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>',
        mic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v3"/></svg>',
        send: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12 20 4l-4 16-4-6-8-2Z"/><path d="m12 14 8-10"/></svg>',
        play: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4V5Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/></svg>'
    };

    const FALLBACK_VOICE = {
        id: 'svetlana',
        label: 'Светлана',
        tone: 'постоянный',
        hint: 'естественный, мягкий'
    };

    const QUICK_QUESTIONS = {
        home: ['Что нового?', 'Как вступить?', 'Кто командир?', 'Состав полка', 'Статистика полков'],
        members: ['Что нового?', 'Мой статус', 'Мои заявки', 'Как вступить?', 'Связаться с офицером'],
        dashboard: ['Что нового?', 'Открытые тикеты', 'Бот на связи?', 'Настройки сайта', 'Как вступить?'],
        lineups: ['Что нового?', 'Свежий полковой бой', 'Состав 85mm', 'Кто командир?', 'Как вступить?']
    };

    const FOOTER_HINT = 'Enter — отправить · Shift+Enter — новая строка';

    const state = {
        config: null,
        settings: loadSettings(),
        messages: [],
        open: false,
        busy: false,
        speaking: false,
        speechPending: false,
        recording: false,
        settingsOpen: false,
        voices: [],
        typing: null,
        audio: null,
        speakToken: 0,
        ttsCooldownUntil: 0,
        ttsCache: new Map(),
        noteTimer: 0,
        recognition: null,
        els: {}
    };

    const timeFmt = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' });

    /* ── Настройки пользователя ── */

    function loadSettings() {
        const result = { voice: 'svetlana', muted: false };
        try {
            const raw = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || 'null');
            if (raw && typeof raw === 'object') {
                if (typeof raw.muted === 'boolean') result.muted = raw.muted;
            }
        } catch (error) {
            /* localStorage может быть недоступен — работаем с настройками по умолчанию */
        }
        return result;
    }

    function saveSettings() {
        try {
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state.settings));
        } catch (error) {
            /* тихо игнорируем: помощник продолжит работать без сохранения */
        }
    }

    /* ── Вспомогательные функции ── */

    function prefersReducedMotion() {
        if (document.documentElement.classList.contains('reduce-motion')) return true;
        return Boolean(REDUCED_QUERY && REDUCED_QUERY.matches);
    }

    function escapeHtml(value) {
        return String(value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function formatMessage(value) {
        let html = escapeHtml(value)
            .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
            .replace(/`([^`\n]+)`/g, '<code>$1</code>');
        html = html.replace(/(https?:\/\/[^\s<]+)/g, (url) => {
            const match = url.match(/[.,;:!?)\]]+$/);
            const trailing = match ? match[0] : '';
            const clean = trailing ? url.slice(0, -trailing.length) : url;
            return `<a href="${clean}" target="_blank" rel="noopener noreferrer">${clean}</a>${trailing}`;
        });
        return html.replace(/\n/g, '<br>');
    }

    function clamp(value, min, max) {
        return Math.min(max, Math.max(min, value));
    }

    function withTimeout(ms) {
        if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
            return { signal: AbortSignal.timeout(ms), cancel() {} };
        }
        const controller = new AbortController();
        const timer = window.setTimeout(() => controller.abort(), ms);
        return { signal: controller.signal, cancel: () => window.clearTimeout(timer) };
    }

    async function requestJson(url, body, timeoutMs) {
        const timeout = withTimeout(timeoutMs);
        try {
            const response = await fetch(url, {
                method: 'POST',
                credentials: 'same-origin',
                cache: 'no-store',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
                signal: timeout.signal
            });
            let data = null;
            try { data = await response.json(); } catch (error) { data = null; }
            return { ok: response.ok, status: response.status, data };
        } finally {
            timeout.cancel();
        }
    }

    async function fetchConfig() {
        const timeout = withTimeout(8000);
        try {
            const response = await fetch(CONFIG_URL, {
                credentials: 'same-origin',
                cache: 'no-store',
                headers: { Accept: 'application/json' },
                signal: timeout.signal
            });
            if (!response.ok) throw new Error('config ' + response.status);
            return await response.json();
        } finally {
            timeout.cancel();
        }
    }

    function normalizeConfig(raw) {
        const source = raw && typeof raw === 'object' ? raw : {};
        let voices = Array.isArray(source.voices)
            ? source.voices.filter(item => item && item.id).map(item => ({
                id: String(item.id),
                label: String(item.label || item.id),
                tone: item.tone ? String(item.tone) : '',
                hint: item.hint ? String(item.hint) : ''
            }))
            : [];
        // Голос зафиксирован: показываем только «Светлану», даже если сервер
        // когда-нибудь пришлёт другой список.
        const locked = voices.find(item => item.id === 'svetlana');
        voices = [locked || FALLBACK_VOICE];
        const tts = Boolean(source.tts);
        return {
            enabled: source.enabled !== false,
            tts,
            voices,
            defaults: { voice: voices[0].id },
            limits: {
                chatChars: clamp(Number(source.limits && source.limits.chatChars) || 1000, 100, 4000),
                ttsChars: clamp(Number(source.limits && source.limits.ttsChars) || 450, 120, 1200)
            },
            authenticated: Boolean(source.authenticated)
        };
    }

    function voiceLabel() {
        if (!state.config) return 'на связи';
        if (!state.config.tts) return 'без озвучки';
        const voice = state.voices[0];
        return voice ? voice.label : 'Светлана';
    }

    /* ── Стили ── */

    function ensureStyles() {
        if (document.getElementById('bk-as-styles')) return;
        const style = document.createElement('style');
        style.id = 'bk-as-styles';
        style.textContent = `
            .bk-as-launcher, .bk-as-panel {
                --bk-as-accent: var(--accent, var(--red, #ff2d3f));
                --bk-as-accent-rgb: var(--accent-rgb, var(--red-rgb, 255, 45, 63));
                --bk-as-accent-text: var(--site-surface-accent-text, var(--accent-text, var(--accent, #ff8d98)));
                --bk-as-ink: var(--site-surface-ink, var(--ink, #f6f1f1));
                --bk-as-muted: var(--site-surface-muted, var(--muted, #a89fa1));
                --bk-as-muted-2: var(--site-surface-muted-2, var(--muted-2, #8b8183));
                --bk-as-line: var(--site-surface-line, var(--line, rgba(255, 255, 255, .1)));
                --bk-as-panel: var(--site-surface, #120b0d);
                --bk-as-font: var(--font, 'Golos Text', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif);
            }
            .bk-as-scrim {
                position: fixed; inset: 0; z-index: 1230;
                background: rgba(4, 3, 4, .44);
                -webkit-backdrop-filter: blur(3px);
                backdrop-filter: blur(3px);
                opacity: 0; visibility: hidden;
                transition: opacity .26s ease, visibility 0s linear .26s;
            }
            .bk-as-scrim.open {
                opacity: 1; visibility: visible;
                transition: opacity .26s ease, visibility 0s;
            }
            .bk-as-launcher {
                position: fixed; right: 18px; bottom: 78px; z-index: 1220;
                display: inline-flex; align-items: center; gap: 9px;
                height: 50px; padding: 0 17px 0 13px;
                border-radius: 16px;
                border: 1px solid rgba(var(--bk-as-accent-rgb), .4);
                background: linear-gradient(180deg, rgba(var(--bk-as-accent-rgb), .98), rgba(var(--bk-as-accent-rgb), .7));
                color: #fff;
                box-shadow: 0 16px 38px rgba(0, 0, 0, .5), 0 0 0 1px rgba(255, 255, 255, .08) inset, 0 0 26px rgba(var(--bk-as-accent-rgb), .2);
                font: 800 12.5px/1 var(--bk-as-font);
                letter-spacing: .02em;
                cursor: pointer;
                opacity: 0; transform: translate3d(0, 14px, 0) scale(.92);
                transition: opacity .36s ease, transform .46s cubic-bezier(.2, 1.1, .3, 1), box-shadow .2s ease, filter .2s ease;
                will-change: transform, opacity;
            }
            .bk-as-launcher.in { opacity: 1; transform: none; }
            .bk-as-launcher:hover { transform: translateY(-2px); filter: brightness(1.06); }
            .bk-as-launcher:active { transform: translateY(0) scale(.97); }
            .bk-as-launcher:focus-visible { outline: 2px solid rgba(var(--bk-as-accent-rgb), .8); outline-offset: 3px; }
            .bk-as-launch-icon { display: grid; place-items: center; width: 22px; height: 22px; flex: 0 0 auto; }
            .bk-as-launch-icon svg, .bk-as-launch-icon img { width: 21px; height: 21px; border-radius: 50%; display: block; object-fit: cover; }
            .bk-as-launch-text { white-space: nowrap; }
            .bk-as-dot {
                position: absolute; top: 9px; right: 9px; width: 7px; height: 7px; border-radius: 50%;
                background: #6ee7b7; box-shadow: 0 0 0 3px rgba(110, 231, 183, .16);
            }
            .bk-as-launcher.local .bk-as-dot { background: #fbbf24; box-shadow: 0 0 0 3px rgba(251, 191, 36, .16); }
            .bk-as-panel {
                position: fixed; right: 18px; bottom: 140px; z-index: 1240;
                width: min(392px, calc(100vw - 24px));
                height: min(590px, calc(100vh - 158px));
                height: min(590px, calc(100dvh - 158px));
                display: flex; flex-direction: column;
                border-radius: 22px;
                border: 1px solid var(--bk-as-line);
                background-color: var(--bk-as-panel);
                background-image:
                    radial-gradient(120% 70% at 100% 0%, rgba(var(--bk-as-accent-rgb), .15), transparent 58%),
                    linear-gradient(180deg, rgba(255, 255, 255, .045), transparent 38%);
                box-shadow: 0 34px 90px rgba(0, 0, 0, .72), 0 0 0 1px rgba(255, 255, 255, .04) inset;
                color: var(--bk-as-ink);
                font-family: var(--bk-as-font);
                overflow: hidden;
                opacity: 0; visibility: hidden;
                transform: translate3d(0, 22px, 0) scale(.94);
                transform-origin: 100% 100%;
                transition: opacity .2s ease, transform .24s cubic-bezier(.4, 0, .2, 1), visibility 0s linear .24s;
                will-change: transform, opacity;
            }
            .bk-as-panel.open {
                opacity: 1; visibility: visible; transform: none;
                transition: opacity .24s ease, transform .42s cubic-bezier(.18, 1.12, .32, 1), visibility 0s;
            }
            .bk-as-panel::before {
                content: ''; position: absolute; top: 0; left: 0; right: 0; height: 2px; z-index: 2;
                background: linear-gradient(90deg, transparent, rgba(var(--bk-as-accent-rgb), .9), transparent);
                pointer-events: none;
            }
            .bk-as-head {
                flex: 0 0 auto; display: flex; align-items: center; gap: 10px;
                padding: 12px 12px 11px 14px;
                border-bottom: 1px solid var(--bk-as-line);
                background: rgba(0, 0, 0, .14);
            }
            .bk-as-avatar {
                flex: 0 0 auto; width: 36px; height: 36px; border-radius: 50%; overflow: hidden;
                display: grid; place-items: center; color: #fff;
                background: linear-gradient(160deg, rgba(var(--bk-as-accent-rgb), 1), rgba(var(--bk-as-accent-rgb), .55));
                box-shadow: 0 6px 18px rgba(var(--bk-as-accent-rgb), .25), 0 0 0 1px rgba(255, 255, 255, .12) inset;
            }
            .bk-as-avatar svg, .bk-as-avatar img { width: 100%; height: 100%; border-radius: 50%; object-fit: cover; display: block; }
            .bk-as-id { flex: 1 1 auto; min-width: 0; }
            .bk-as-id b { display: block; font-size: 14px; font-weight: 800; letter-spacing: .01em; }
            .bk-as-id small {
                display: block; margin-top: 2px; color: var(--bk-as-muted); font-size: 10.5px;
                white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
            }
            .bk-as-eq { display: flex; align-items: flex-end; gap: 2px; height: 14px; width: 16px; opacity: 0; transition: opacity .2s ease; flex: 0 0 auto; }
            .bk-as-eq i { width: 3px; height: 5px; border-radius: 2px; background: var(--bk-as-accent); animation: bkAsEq .9s ease-in-out infinite; }
            .bk-as-eq i:nth-child(2) { animation-delay: .15s; }
            .bk-as-eq i:nth-child(3) { animation-delay: .3s; }
            .bk-as-panel.speaking .bk-as-eq { opacity: 1; }
            .bk-as-head-actions { display: flex; align-items: center; gap: 2px; flex: 0 0 auto; }
            .bk-as-icon {
                width: 32px; height: 32px; border: 0; border-radius: 10px; display: grid; place-items: center;
                background: transparent; color: var(--bk-as-muted); cursor: pointer;
                transition: background .16s ease, color .16s ease, transform .16s ease;
            }
            .bk-as-icon:hover { background: rgba(255, 255, 255, .07); color: var(--bk-as-ink); }
            .bk-as-icon:active { transform: scale(.92); }
            .bk-as-icon:focus-visible, .bk-as-play:focus-visible, .bk-as-chip:focus-visible,
            .bk-as-voice:focus-visible, .bk-as-test:focus-visible,
            .bk-as-mic:focus-visible, .bk-as-send:focus-visible, .bk-as-retry:focus-visible {
                outline: 2px solid rgba(var(--bk-as-accent-rgb), .8); outline-offset: 2px;
            }
            .bk-as-icon svg { width: 17px; height: 17px; }
            .bk-as-icon.on { color: var(--bk-as-accent-text); background: rgba(var(--bk-as-accent-rgb), .12); }
            .bk-as-icon.off { color: #f0a3a3; }
            .bk-as-settings {
                position: absolute; top: 60px; left: 0; right: 0; z-index: 5;
                max-height: min(72%, 430px); overflow-y: auto; overscroll-behavior: contain;
                padding: 14px 14px 12px;
                background: var(--bk-as-panel);
                background-image: linear-gradient(180deg, rgba(255, 255, 255, .035), transparent 45%);
                border-bottom: 1px solid var(--bk-as-line);
                box-shadow: 0 18px 40px rgba(0, 0, 0, .5);
                opacity: 0; visibility: hidden; transform: translate3d(0, -8px, 0);
                pointer-events: none;
                transition: opacity .18s ease, transform .26s cubic-bezier(.2, 1.05, .35, 1), visibility 0s linear .26s;
            }
            .bk-as-settings.open {
                opacity: 1; visibility: visible; transform: none; pointer-events: auto;
                transition: opacity .18s ease, transform .3s cubic-bezier(.2, 1.05, .35, 1), visibility 0s;
            }
            .bk-as-set-title {
                display: flex; align-items: center; justify-content: space-between; gap: 8px;
                margin: 2px 0 8px; color: var(--bk-as-muted-2);
                font-size: 10px; font-weight: 800; letter-spacing: .12em; text-transform: uppercase;
            }
            .bk-as-set-title em {
                font-style: normal; font-size: 9.5px; letter-spacing: .04em;
                color: var(--bk-as-accent-text); background: rgba(var(--bk-as-accent-rgb), .12);
                border: 1px solid rgba(var(--bk-as-accent-rgb), .25); padding: 3px 7px; border-radius: 999px;
            }
            .bk-as-voices {
                display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px;
                margin-bottom: 13px;
            }
            .bk-as-voice {
                display: flex; flex-direction: column; gap: 2px; align-items: flex-start;
                padding: 7px 9px; border-radius: 10px; border: 1px solid var(--bk-as-line);
                background: rgba(255, 255, 255, .03); color: var(--bk-as-muted);
                font: inherit; text-align: left; cursor: default; min-width: 0;
            }
            .bk-as-voice b { font-size: 11.5px; font-weight: 800; color: inherit; }
            .bk-as-voice small {
                max-width: 100%; color: var(--bk-as-muted-2); font-size: 9.5px;
                white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
            }
            .bk-as-voice.on { color: var(--bk-as-ink); border-color: rgba(var(--bk-as-accent-rgb), .65); background: rgba(var(--bk-as-accent-rgb), .13); }
            .bk-as-voice.on small { color: var(--bk-as-accent-text); }
            .bk-as-empty { grid-column: 1 / -1; margin: 2px 0; color: var(--bk-as-muted-2); font-size: 10.5px; line-height: 1.4; }
            .bk-as-test {
                width: 100%; min-height: 34px; margin-bottom: 9px;
                border-radius: 10px; border: 1px solid var(--bk-as-line);
                background: rgba(255, 255, 255, .04); color: var(--bk-as-ink);
                font: 700 11.5px/1 var(--bk-as-font); cursor: pointer;
                transition: border-color .16s ease, background .16s ease, transform .16s ease;
            }
            .bk-as-test:hover { border-color: rgba(var(--bk-as-accent-rgb), .5); background: rgba(var(--bk-as-accent-rgb), .1); }
            .bk-as-test:active { transform: scale(.99); }
            .bk-as-test:disabled { opacity: .45; cursor: default; }
            .bk-as-note { margin: 0; color: var(--bk-as-muted-2); font-size: 9.5px; line-height: 1.45; }
            .bk-as-log {
                flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain;
                display: flex; flex-direction: column; gap: 10px;
                padding: 14px 14px 6px;
                scrollbar-width: thin; scrollbar-color: rgba(255, 255, 255, .16) transparent;
            }
            .bk-as-log::-webkit-scrollbar { width: 6px; }
            .bk-as-log::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, .16); border-radius: 999px; }
            .bk-as-msg { display: flex; flex-direction: column; align-items: flex-start; max-width: 100%; animation: bkAsMsgIn .34s cubic-bezier(.2, .9, .3, 1) both; }
            .bk-as-msg.user { align-items: flex-end; }
            .bk-as-bubble {
                max-width: 88%; padding: 9px 12px; border-radius: 15px 15px 15px 5px;
                border: 1px solid var(--bk-as-line); background: rgba(255, 255, 255, .055);
                color: var(--bk-as-ink); font-size: 12.5px; line-height: 1.5; overflow-wrap: anywhere;
            }
            .bk-as-bubble a { color: var(--bk-as-accent-text); text-decoration: underline; text-underline-offset: 2px; }
            .bk-as-bubble code {
                padding: 1px 4px; border-radius: 4px; background: rgba(0, 0, 0, .28);
                font-family: ui-monospace, Consolas, monospace; font-size: 11.5px;
            }
            .bk-as-bubble strong { color: #fff; font-weight: 800; }
            .bk-as-bubble.news { max-width: 96%; width: 96%; }
            .bk-as-news { display: grid; gap: 7px; margin-top: 9px; }
            .bk-as-news-card {
                display: grid; gap: 4px;
                padding: 9px 10px;
                border-radius: 11px;
                border: 1px solid rgba(255, 255, 255, .09);
                background: rgba(0, 0, 0, .18);
            }
            .bk-as-news-card b { color: #fff; font-size: 12px; line-height: 1.35; font-weight: 800; }
            .bk-as-news-card p { margin: 0; color: var(--bk-as-muted); font-size: 11.5px; line-height: 1.45; }
            .bk-as-news-foot {
                display: flex; align-items: center; justify-content: space-between; gap: 8px;
                margin-top: 2px;
            }
            .bk-as-news-foot small { color: var(--bk-as-muted-2); font-size: 9.5px; }
            .bk-as-news-foot a {
                color: var(--bk-as-accent-text); font-size: 10.5px; font-weight: 800;
                text-decoration: none;
            }
            .bk-as-news-foot a:hover { text-decoration: underline; }
            .bk-as-msg.user .bk-as-bubble {
                border-radius: 15px 15px 5px 15px;
                border-color: rgba(var(--bk-as-accent-rgb), .5);
                background: linear-gradient(160deg, rgba(var(--bk-as-accent-rgb), .96), rgba(var(--bk-as-accent-rgb), .72));
                color: #fff; box-shadow: 0 8px 22px rgba(var(--bk-as-accent-rgb), .16);
            }
            .bk-as-msg.error .bk-as-bubble { border-color: rgba(248, 113, 113, .4); background: rgba(248, 113, 113, .08); color: #fecaca; }
            .bk-as-meta {
                display: flex; align-items: center; gap: 7px; min-height: 16px;
                margin-top: 4px; padding: 0 2px; color: var(--bk-as-muted-2);
                font-size: 9px; letter-spacing: .02em;
            }
            .bk-as-msg.user .bk-as-meta { justify-content: flex-end; }
            .bk-as-play {
                width: 20px; height: 20px; border: 0; border-radius: 6px; display: grid; place-items: center;
                background: rgba(255, 255, 255, .06); color: var(--bk-as-muted); cursor: pointer;
                transition: background .16s ease, color .16s ease, transform .16s ease;
            }
            .bk-as-play:hover { color: var(--bk-as-ink); background: rgba(var(--bk-as-accent-rgb), .16); }
            .bk-as-play:active { transform: scale(.92); }
            .bk-as-play svg { width: 11px; height: 11px; }
            .bk-as-retry {
                padding: 2px 8px; border-radius: 999px;
                border: 1px solid rgba(var(--bk-as-accent-rgb), .35);
                background: rgba(var(--bk-as-accent-rgb), .1); color: var(--bk-as-accent-text);
                font: 700 9.5px/1.4 var(--bk-as-font); cursor: pointer;
            }
            .bk-as-typing { display: flex; align-items: center; gap: 4px; padding: 12px 14px; }
            .bk-as-typing i {
                width: 5px; height: 5px; border-radius: 50%; background: var(--bk-as-muted);
                animation: bkAsDot 1.1s ease-in-out infinite;
            }
            .bk-as-typing i:nth-child(2) { animation-delay: .14s; }
            .bk-as-typing i:nth-child(3) { animation-delay: .28s; }
            .bk-as-quick {
                flex: 0 0 auto; display: flex; gap: 6px; max-height: 54px;
                padding: 4px 14px 10px; overflow-x: auto; scrollbar-width: none;
                opacity: 1; transition: max-height .3s ease, opacity .22s ease, padding .3s ease;
            }
            .bk-as-quick::-webkit-scrollbar { display: none; }
            .bk-as-quick.used { max-height: 0; opacity: 0; padding-top: 0; padding-bottom: 0; overflow: hidden; pointer-events: none; }
            .bk-as-chip {
                flex: 0 0 auto; padding: 7px 10px; border-radius: 999px;
                border: 1px solid var(--bk-as-line); background: rgba(255, 255, 255, .035);
                color: var(--bk-as-muted); font: 700 10.5px/1 var(--bk-as-font);
                white-space: nowrap; cursor: pointer;
                transition: color .16s ease, border-color .16s ease, background .16s ease, transform .16s ease;
            }
            .bk-as-chip:hover { color: var(--bk-as-ink); border-color: rgba(var(--bk-as-accent-rgb), .45); background: rgba(var(--bk-as-accent-rgb), .1); transform: translateY(-1px); }
            .bk-as-chip:active { transform: translateY(0) scale(.98); }
            .bk-as-composer {
                flex: 0 0 auto; display: flex; align-items: flex-end; gap: 7px;
                padding: 9px 12px 8px; border-top: 1px solid var(--bk-as-line);
                background: rgba(0, 0, 0, .16);
            }
            .bk-as-input {
                flex: 1 1 auto; min-width: 0; min-height: 38px; max-height: 96px;
                resize: none; padding: 9px 11px; border-radius: 12px;
                border: 1px solid var(--bk-as-line); background: rgba(0, 0, 0, .24);
                color: var(--bk-as-ink); font: 400 12.5px/1.45 var(--bk-as-font); outline: none;
                transition: border-color .16s ease, box-shadow .16s ease;
            }
            .bk-as-input::placeholder { color: var(--bk-as-muted-2); }
            .bk-as-input:focus { border-color: rgba(var(--bk-as-accent-rgb), .55); box-shadow: 0 0 0 3px rgba(var(--bk-as-accent-rgb), .1); }
            .bk-as-mic, .bk-as-send {
                flex: 0 0 auto; width: 38px; height: 38px; border-radius: 12px;
                border: 1px solid var(--bk-as-line); display: grid; place-items: center;
                background: rgba(255, 255, 255, .04); color: var(--bk-as-muted); cursor: pointer;
                transition: background .16s ease, color .16s ease, border-color .16s ease, transform .16s ease, opacity .16s ease;
            }
            .bk-as-mic svg, .bk-as-send svg { width: 16px; height: 16px; }
            .bk-as-mic:hover, .bk-as-send:hover:not(:disabled) { color: var(--bk-as-ink); border-color: rgba(var(--bk-as-accent-rgb), .45); }
            .bk-as-mic:active, .bk-as-send:active:not(:disabled) { transform: scale(.94); }
            .bk-as-mic.on {
                color: #fff; background: rgba(var(--bk-as-accent-rgb), .9); border-color: transparent;
                animation: bkAsMic 1.1s ease-in-out infinite;
            }
            .bk-as-send {
                color: #fff; border-color: rgba(var(--bk-as-accent-rgb), .4);
                background: linear-gradient(180deg, rgba(var(--bk-as-accent-rgb), .98), rgba(var(--bk-as-accent-rgb), .72));
                box-shadow: 0 6px 16px rgba(var(--bk-as-accent-rgb), .18);
            }
            .bk-as-send:disabled { opacity: .38; cursor: default; box-shadow: none; }
            .bk-as-mic[hidden] { display: none !important; }
            .bk-as-foot {
                flex: 0 0 auto; padding: 0 14px 9px; color: var(--bk-as-muted-2);
                font-size: 9px; line-height: 1.4; text-align: center;
            }
            .bk-as-foot.note { color: var(--bk-as-accent-text); }
            html.bk-as-lock, html.bk-as-lock body { overflow: hidden !important; }
            @keyframes bkAsMsgIn {
                from { opacity: 0; transform: translate3d(0, 9px, 0) scale(.985); }
                to { opacity: 1; transform: none; }
            }
            @keyframes bkAsDot {
                0%, 80%, 100% { transform: translateY(0); opacity: .35; }
                40% { transform: translateY(-4px); opacity: 1; }
            }
            @keyframes bkAsEq {
                0%, 100% { height: 4px; opacity: .5; }
                50% { height: 13px; opacity: 1; }
            }
            @keyframes bkAsMic {
                0%, 100% { box-shadow: 0 0 0 0 rgba(var(--bk-as-accent-rgb), .35); }
                50% { box-shadow: 0 0 0 6px rgba(var(--bk-as-accent-rgb), 0); }
            }
            @media (max-width: 560px) {
                .bk-as-launcher { right: 18px; bottom: 76px; width: 50px; padding: 0; justify-content: center; }
                .bk-as-launch-text { display: none; }
                .bk-as-panel {
                    right: 10px; left: 10px; width: auto; bottom: 138px;
                    height: min(calc(100dvh - 150px), 620px); border-radius: 20px;
                }
            }
            @media (max-height: 560px) {
                .bk-as-panel { height: calc(100dvh - 150px); }
                .bk-as-settings { max-height: 78%; }
            }
            @media (prefers-reduced-motion: reduce) {
                .bk-as-launcher, .bk-as-panel, .bk-as-settings, .bk-as-scrim, .bk-as-msg,
                .bk-as-chip, .bk-as-icon, .bk-as-send, .bk-as-mic, .bk-as-voice,
                .bk-as-play, .bk-as-test, .bk-as-quick {
                    transition-duration: .001ms !important;
                    animation-duration: .001ms !important;
                    animation-iteration-count: 1 !important;
                }
                .bk-as-eq i, .bk-as-typing i, .bk-as-mic.on { animation: none !important; }
            }
            html.reduce-motion .bk-as-launcher,
            html.reduce-motion .bk-as-panel,
            html.reduce-motion .bk-as-settings,
            html.reduce-motion .bk-as-scrim,
            html.reduce-motion .bk-as-msg,
            html.reduce-motion .bk-as-chip,
            html.reduce-motion .bk-as-icon,
            html.reduce-motion .bk-as-send,
            html.reduce-motion .bk-as-mic,
            html.reduce-motion .bk-as-voice,
            html.reduce-motion .bk-as-play,
            html.reduce-motion .bk-as-test,
            html.reduce-motion .bk-as-quick {
                transition-duration: .001ms !important;
                animation-duration: .001ms !important;
                animation-iteration-count: 1 !important;
            }
            html.reduce-motion .bk-as-eq i,
            html.reduce-motion .bk-as-typing i,
            html.reduce-motion .bk-as-mic.on { animation: none !important; }
            @media print {
                .bk-as-launcher, .bk-as-panel, .bk-as-scrim { display: none !important; }
            }
        `;
        (document.head || document.documentElement).appendChild(style);
    }

    /* ── Разметка ── */

    function createWidget() {
        ensureStyles();

        const scrim = document.createElement('div');
        scrim.className = 'bk-as-scrim';
        scrim.setAttribute('aria-hidden', 'true');
        scrim.addEventListener('pointerdown', (event) => {
            event.preventDefault();
            closePanel();
        });

        const launcher = document.createElement('button');
        launcher.type = 'button';
        launcher.id = 'bk-as-launcher';
        launcher.className = 'bk-as-launcher';
        launcher.setAttribute('aria-label', 'Открыть помощника Адъютанта');
        launcher.setAttribute('aria-expanded', 'false');
        launcher.setAttribute('aria-controls', 'bk-as-panel');
        launcher.innerHTML = `
            <span class="bk-as-launch-icon"><img src="${AVATAR_URL}" alt="" width="22" height="22"></span>
            <span class="bk-as-launch-text">Адъютант</span>
            <span class="bk-as-dot" aria-hidden="true"></span>
        `;
        launcher.addEventListener('click', togglePanel);

        const panel = document.createElement('section');
        panel.id = 'bk-as-panel';
        panel.className = 'bk-as-panel';
        panel.setAttribute('role', 'dialog');
        panel.setAttribute('aria-modal', 'true');
        panel.setAttribute('aria-label', 'Адъютант — помощник сайта 85squadron');
        panel.innerHTML = `
            <div class="bk-as-head">
                <span class="bk-as-avatar" aria-hidden="true"><img src="${AVATAR_URL}" alt="" width="36" height="36"></span>
                <div class="bk-as-id">
                    <b>Адъютант</b>
                    <small data-as-status>На связи</small>
                </div>
                <span class="bk-as-eq" data-as-eq aria-hidden="true"><i></i><i></i><i></i></span>
                <div class="bk-as-head-actions">
                    <button type="button" class="bk-as-icon" data-as-settings aria-label="Голос и настройки" aria-expanded="false">${ICONS.sliders}</button>
                    <button type="button" class="bk-as-icon" data-as-mute aria-label="Выключить озвучку" aria-pressed="false">${ICONS.soundOn}</button>
                    <button type="button" class="bk-as-icon" data-as-close aria-label="Закрыть помощника">${ICONS.close}</button>
                </div>
            </div>
            <div class="bk-as-settings" data-as-settings-panel aria-hidden="true">
                <div class="bk-as-set-title"><span>Голос</span><em data-as-mode>постоянный</em></div>
                <div class="bk-as-voices" data-as-voices role="radiogroup" aria-label="Голос помощника"></div>
                <button type="button" class="bk-as-test" data-as-test>Прослушать голос</button>
                <p class="bk-as-note" data-as-note></p>
            </div>
            <div class="bk-as-log" data-as-log role="log" aria-live="polite" aria-relevant="additions" aria-label="Сообщения помощника"></div>
            <div class="bk-as-quick" data-as-quick aria-label="Быстрые вопросы"></div>
            <form class="bk-as-composer" data-as-form>
                <button type="button" class="bk-as-mic" data-as-mic aria-label="Голосовой ввод" aria-pressed="false">${ICONS.mic}</button>
                <textarea class="bk-as-input" data-as-input rows="1" maxlength="1000" placeholder="Спросите Адъютанта…" aria-label="Вопрос помощнику"></textarea>
                <button type="submit" class="bk-as-send" data-as-send aria-label="Отправить" disabled>${ICONS.send}</button>
            </form>
            <div class="bk-as-foot" data-as-foot>${FOOTER_HINT}</div>
        `;

        document.body.appendChild(scrim);
        document.body.appendChild(launcher);
        document.body.appendChild(panel);

        state.els = {
            scrim,
            launcher,
            panel,
            status: panel.querySelector('[data-as-status]'),
            eq: panel.querySelector('[data-as-eq]'),
            settings: panel.querySelector('[data-as-settings-panel]'),
            settingsBtn: panel.querySelector('[data-as-settings]'),
            mute: panel.querySelector('[data-as-mute]'),
            close: panel.querySelector('[data-as-close]'),
            mode: panel.querySelector('[data-as-mode]'),
            voices: panel.querySelector('[data-as-voices]'),
            test: panel.querySelector('[data-as-test]'),
            note: panel.querySelector('[data-as-note]'),
            log: panel.querySelector('[data-as-log]'),
            quick: panel.querySelector('[data-as-quick]'),
            form: panel.querySelector('[data-as-form]'),
            input: panel.querySelector('[data-as-input]'),
            send: panel.querySelector('[data-as-send]'),
            mic: panel.querySelector('[data-as-mic]'),
            foot: panel.querySelector('[data-as-foot]')
        };

        bindEvents();
    }

    function bindEvents() {
        const els = state.els;

        els.close.addEventListener('click', closePanel);
        els.settingsBtn.addEventListener('click', toggleSettings);
        els.mute.addEventListener('click', toggleMute);
        els.test.addEventListener('click', testVoice);

        els.form.addEventListener('submit', (event) => {
            event.preventDefault();
            send(els.input.value);
        });

        els.input.addEventListener('input', () => {
            autoGrow();
            updateSendState();
        });

        els.input.addEventListener('keydown', (event) => {
            if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
            event.preventDefault();
            if (!state.busy) send(els.input.value);
        });

        els.panel.addEventListener('pointerdown', (event) => {
            if (!state.settingsOpen) return;
            if (event.target.closest('.bk-as-settings') || event.target.closest('[data-as-settings]')) return;
            closeSettings();
        }, true);

        els.panel.addEventListener('keydown', trapFocus);

        document.addEventListener('keydown', (event) => {
            if (event.key !== 'Escape') return;
            if (state.settingsOpen) {
                closeSettings();
                return;
            }
            if (state.open) {
                event.preventDefault();
                closePanel();
            }
        });

        window.addEventListener('pagehide', () => {
            stopSpeaking();
            state.ttsCache.forEach(url => {
                try { URL.revokeObjectURL(url); } catch (error) {}
            });
            state.ttsCache.clear();
        });

        window.addEventListener('resize', () => {
            if (!state.open) return;
            document.documentElement.classList.toggle('bk-as-lock', window.innerWidth <= 640);
        });

        setupMic();
    }

    function setupMic() {
        const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!Recognition) {
            state.els.mic.hidden = true;
            return;
        }
        const recognition = new Recognition();
        recognition.lang = 'ru-RU';
        recognition.continuous = false;
        recognition.interimResults = false;
        recognition.maxAlternatives = 1;

        recognition.onstart = () => {
            state.recording = true;
            state.els.mic.classList.add('on');
            state.els.mic.setAttribute('aria-pressed', 'true');
            updateStatus();
        };
        recognition.onend = () => {
            state.recording = false;
            state.els.mic.classList.remove('on');
            state.els.mic.setAttribute('aria-pressed', 'false');
            updateStatus();
        };
        recognition.onerror = (event) => {
            const code = event && event.error;
            if (code === 'not-allowed' || code === 'service-not-allowed') {
                showNote('Разрешите доступ к микрофону в настройках браузера.');
            } else if (code === 'no-speech') {
                showNote('Не расслышала. Попробуйте ещё раз.');
            } else if (code !== 'aborted') {
                showNote('Голосовой ввод недоступен.');
            }
        };
        recognition.onresult = (event) => {
            const transcript = Array.from(event.results || [])
                .map(result => (result[0] && result[0].transcript) || '')
                .join(' ')
                .trim();
            if (!transcript) return;
            state.els.input.value = transcript;
            autoGrow();
            updateSendState();
            state.els.input.focus({ preventScroll: true });
        };

        state.recognition = recognition;
        state.els.mic.addEventListener('click', () => {
            if (state.recording) {
                try { recognition.stop(); } catch (error) {}
                return;
            }
            stopSpeaking();
            try {
                recognition.start();
            } catch (error) {
                showNote('Микрофон уже запущен.');
            }
        });
    }

    /* ── Панель ── */

    function togglePanel() {
        if (state.open) closePanel();
        else openPanel();
    }

    function openPanel() {
        if (state.open) return;
        state.open = true;
        state.els.panel.classList.add('open');
        state.els.scrim.classList.add('open');
        state.els.launcher.classList.add('open');
        state.els.launcher.setAttribute('aria-expanded', 'true');
        state.els.launcher.setAttribute('aria-label', 'Закрыть помощника Адъютанта');
        if (window.innerWidth <= 640) document.documentElement.classList.add('bk-as-lock');
        const delay = prefersReducedMotion() ? 0 : 260;
        window.setTimeout(() => {
            if (!state.open) return;
            try { state.els.input.focus({ preventScroll: true }); } catch (error) {}
        }, delay);
        scrollLog(true);
    }

    function closePanel() {
        if (!state.open) return;
        state.open = false;
        closeSettings();
        stopSpeaking();
        state.els.panel.classList.remove('open');
        state.els.scrim.classList.remove('open');
        state.els.launcher.classList.remove('open');
        state.els.launcher.setAttribute('aria-expanded', 'false');
        state.els.launcher.setAttribute('aria-label', 'Открыть помощника Адъютанта');
        document.documentElement.classList.remove('bk-as-lock');
        try { state.els.launcher.focus({ preventScroll: true }); } catch (error) {}
    }

    function toggleSettings() {
        if (state.settingsOpen) {
            closeSettings();
            return;
        }
        state.settingsOpen = true;
        renderSettings();
        state.els.settings.classList.add('open');
        state.els.settings.setAttribute('aria-hidden', 'false');
        state.els.settingsBtn.classList.add('on');
        state.els.settingsBtn.setAttribute('aria-expanded', 'true');
        state.els.settings.scrollTop = 0;
    }

    function closeSettings() {
        if (!state.settingsOpen) return;
        state.settingsOpen = false;
        state.els.settings.classList.remove('open');
        state.els.settings.setAttribute('aria-hidden', 'true');
        state.els.settingsBtn.classList.remove('on');
        state.els.settingsBtn.setAttribute('aria-expanded', 'false');
    }

    function trapFocus(event) {
        if (event.key !== 'Tab' || !state.open) return;
        const items = Array.from(state.els.panel.querySelectorAll('button:not([disabled]), textarea, a[href], [tabindex]:not([tabindex="-1"])'))
            .filter(element => !element.disabled && !element.closest('[aria-hidden="true"]') && (element.offsetWidth || element.offsetHeight));
        if (!items.length) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
        }
    }

    /* ── Настройки голоса ── */

    function renderSettings() {
        const els = state.els;
        const config = state.config;
        els.mode.textContent = config && config.tts ? 'постоянный' : 'без озвучки';

        els.voices.textContent = '';
        if (config && config.tts) {
            const voice = state.voices[0] || FALLBACK_VOICE;
            const card = document.createElement('div');
            card.className = 'bk-as-voice on';
            card.setAttribute('role', 'radio');
            card.setAttribute('aria-checked', 'true');
            card.setAttribute('aria-disabled', 'true');
            const name = document.createElement('b');
            name.textContent = voice.label;
            const hint = document.createElement('small');
            hint.textContent = 'постоянный голос';
            card.append(name, hint);
            els.voices.appendChild(card);
        } else {
            const empty = document.createElement('p');
            empty.className = 'bk-as-empty';
            empty.textContent = 'Озвучка сейчас недоступна.';
            els.voices.appendChild(empty);
        }

        els.test.disabled = !config || !config.tts;
        els.note.textContent = config && config.tts
            ? 'Голос постоянный — «Светлана». Он уже настроен, менять ничего не нужно. Звук можно выключить кнопкой динамика.'
            : 'Озвучка сейчас недоступна — ответы останутся текстом.';
    }

    function testVoice() {
        if (!state.config) return;
        if (state.settings.muted) {
            state.settings.muted = false;
            saveSettings();
            updateMute();
        }
        speak('Связь установлена. Адъютант на связи.');
    }

    function updateMute() {
        const muted = Boolean(state.settings.muted);
        state.els.mute.innerHTML = muted ? ICONS.soundOff : ICONS.soundOn;
        state.els.mute.classList.toggle('off', muted);
        state.els.mute.setAttribute('aria-pressed', muted ? 'true' : 'false');
        state.els.mute.setAttribute('aria-label', muted ? 'Включить озвучку' : 'Выключить озвучку');
        updateStatus();
    }

    function toggleMute() {
        state.settings.muted = !state.settings.muted;
        saveSettings();
        if (state.settings.muted) stopSpeaking();
        updateMute();
        if (!state.settings.muted) showNote('Озвучка включена.');
    }

    /* ── Сообщения ── */

    function renderNewsCards(bubble, items) {
        if (!Array.isArray(items) || !items.length) return;
        const wrap = document.createElement('div');
        wrap.className = 'bk-as-news';
        for (const item of items.slice(0, 4)) {
            if (!item || !item.title) continue;
            const card = document.createElement('div');
            card.className = 'bk-as-news-card';

            const title = document.createElement('b');
            title.textContent = String(item.title);
            card.appendChild(title);

            if (item.summary) {
                const summary = document.createElement('p');
                summary.textContent = String(item.summary);
                card.appendChild(summary);
            }

            const foot = document.createElement('div');
            foot.className = 'bk-as-news-foot';
            const date = document.createElement('small');
            date.textContent = String(item.date || '');
            foot.appendChild(date);
            if (item.url) {
                const link = document.createElement('a');
                link.href = String(item.url);
                link.target = '_blank';
                link.rel = 'noopener noreferrer';
                link.textContent = 'Читать';
                foot.appendChild(link);
            }
            card.appendChild(foot);
            wrap.appendChild(card);
        }
        if (wrap.children.length) {
            bubble.classList.add('news');
            bubble.appendChild(wrap);
        }
    }

    function addMessage(role, text, options) {
        const opts = options || {};
        const row = document.createElement('div');
        row.className = 'bk-as-msg ' + (role === 'user' ? 'user' : 'assistant') + (opts.error ? ' error' : '');

        const bubble = document.createElement('div');
        bubble.className = 'bk-as-bubble';
        bubble.innerHTML = formatMessage(text);
        renderNewsCards(bubble, opts.news);
        row.appendChild(bubble);

        const meta = document.createElement('div');
        meta.className = 'bk-as-meta';

        if (role !== 'user' && !opts.error) {
            const play = document.createElement('button');
            play.type = 'button';
            play.className = 'bk-as-play';
            play.setAttribute('aria-label', 'Озвучить сообщение');
            play.title = 'Озвучить';
            play.innerHTML = ICONS.play;
            play.addEventListener('click', () => speak(opts.speech || text));
            meta.appendChild(play);
        }

        const time = document.createElement('span');
        time.textContent = timeFmt.format(new Date());
        meta.appendChild(time);

        if (opts.retry) {
            const retry = document.createElement('button');
            retry.type = 'button';
            retry.className = 'bk-as-retry';
            retry.textContent = 'Повторить';
            retry.addEventListener('click', () => {
                row.remove();
                send(opts.retry);
            });
            meta.appendChild(retry);
        }

        row.appendChild(meta);
        state.els.log.appendChild(row);
        scrollLog();
        return row;
    }

    function showTyping() {
        if (state.typing) return;
        const row = document.createElement('div');
        row.className = 'bk-as-msg assistant';
        row.innerHTML = '<div class="bk-as-bubble bk-as-typing" aria-label="Адъютант печатает"><i></i><i></i><i></i></div>';
        state.els.log.appendChild(row);
        state.typing = row;
        scrollLog();
    }

    function hideTyping() {
        if (!state.typing) return;
        state.typing.remove();
        state.typing = null;
    }

    function scrollLog(instant) {
        if (!state.els.log) return;
        const behavior = instant || prefersReducedMotion() ? 'auto' : 'smooth';
        window.requestAnimationFrame(() => {
            state.els.log.scrollTo({ top: state.els.log.scrollHeight, behavior });
        });
    }

    function setBusy(value) {
        state.busy = value;
        state.els.log.setAttribute('aria-busy', value ? 'true' : 'false');
        updateSendState();
        updateStatus();
    }

    function updateSendState() {
        if (!state.els.send) return;
        state.els.send.disabled = state.busy || !state.els.input.value.trim();
    }

    function autoGrow() {
        const input = state.els.input;
        if (!input) return;
        input.style.height = 'auto';
        input.style.height = Math.min(input.scrollHeight, 96) + 'px';
    }

    function showNote(text) {
        if (!state.els.foot) return;
        state.els.foot.textContent = text;
        state.els.foot.classList.add('note');
        window.clearTimeout(state.noteTimer);
        state.noteTimer = window.setTimeout(() => {
            state.els.foot.textContent = FOOTER_HINT;
            state.els.foot.classList.remove('note');
        }, 6000);
    }

    async function send(value) {
        const text = String(value || '').trim();
        if (!text || state.busy) return;

        closeSettings();
        state.els.quick.classList.add('used');
        window.setTimeout(() => {
            if (state.els.quick.classList.contains('used')) state.els.quick.hidden = true;
        }, prefersReducedMotion() ? 0 : 340);
        addMessage('user', text);

        const history = state.messages.slice(-6).map(item => ({
            role: item.role,
            text: item.text,
            data: item.data === true,
            news: item.news === true,
            newsIds: Array.isArray(item.newsIds) ? item.newsIds : [],
            newsTitles: Array.isArray(item.newsTitles) ? item.newsTitles : [],
        }));
        state.els.input.value = '';
        autoGrow();
        updateSendState();
        setBusy(true);
        showTyping();

        const wasOpen = state.open;
        try {
            const result = await requestJson(CHAT_URL, { message: text, page: PAGE, history }, 32000);
            const reply = String((result.data && result.data.reply) || '').trim();
            const speech = String((result.data && result.data.speech) || reply).trim();
            if (!result.ok || !reply) {
                const error = new Error((result.data && result.data.message) || 'Помощник не ответил.');
                error.status = result.status;
                throw error;
            }
            const news = Array.isArray(result.data && result.data.news) ? result.data.news : [];
            const newsIds = Array.isArray(result.data && result.data.newsIds) ? result.data.newsIds : [];
            hideTyping();
            addMessage('assistant', reply, { speech, news });
            state.messages.push({ role: 'user', text });
            state.messages.push({
                role: 'assistant',
                text: reply,
                data: Boolean(result.data && result.data.data),
                news: news.length > 0,
                newsIds,
                newsTitles: news.map(item => String((item && item.title) || '')).filter(Boolean),
            });
            if (!state.settings.muted && state.open && wasOpen) speak(speech || reply);
        } catch (error) {
            hideTyping();
            const status = Number(error && error.status) || 0;
            const message = status === 429
                ? (error.message || 'Слишком много запросов. Попробуйте позже.')
                : 'Связь с Адъютантом прервалась. Проверьте подключение и попробуйте ещё раз.';
            addMessage('assistant', message, { error: true, retry: status === 429 ? '' : text });
        } finally {
            setBusy(false);
        }
    }

    /* ── Озвучка ── */

    function updateStatus() {
        const el = state.els.status;
        if (!el) return;
        if (state.recording) {
            el.textContent = 'Слушает…';
            return;
        }
        if (state.busy) {
            el.textContent = 'Печатает…';
            return;
        }
        if (state.speaking) {
            el.textContent = 'Говорит…';
            return;
        }
        if (state.speechPending) {
            el.textContent = 'Готовит голос…';
            return;
        }
        if (!state.config) {
            el.textContent = 'Связь…';
            return;
        }
        const voice = state.settings.muted ? 'без звука' : voiceLabel();
        el.textContent = 'на связи · ' + voice;
    }

    function setSpeaking(value) {
        state.speaking = value;
        if (state.els.panel) state.els.panel.classList.toggle('speaking', value);
        updateStatus();
    }

    function stopSpeaking() {
        state.speakToken += 1;
        state.speechPending = false;
        if (state.audio) {
            try { state.audio.pause(); } catch (error) {}
            state.audio = null;
        }
        setSpeaking(false);
    }

    async function getTtsUrl(text) {
        const key = text;
        const cached = state.ttsCache.get(key);
        if (cached) return cached;

        const timeout = withTimeout(35000);
        try {
            const response = await fetch(TTS_URL, {
                method: 'POST',
                credentials: 'same-origin',
                cache: 'no-store',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ text }),
                signal: timeout.signal
            });
            if (!response.ok) {
                let data = null;
                try { data = await response.json(); } catch (error) {}
                const failure = new Error((data && data.message) || 'Озвучка недоступна.');
                failure.status = response.status;
                throw failure;
            }
            const blob = await response.blob();
            if (!blob.size) throw new Error('Пустой аудиофайл.');
            const url = URL.createObjectURL(blob);
            state.ttsCache.set(key, url);
            while (state.ttsCache.size > 10) {
                const oldestKey = state.ttsCache.keys().next().value;
                const oldestUrl = state.ttsCache.get(oldestKey);
                state.ttsCache.delete(oldestKey);
                if (oldestUrl) {
                    try { URL.revokeObjectURL(oldestUrl); } catch (error) {}
                }
            }
            return url;
        } finally {
            timeout.cancel();
        }
    }

    async function speak(value) {
        const text = String(value || '').trim();
        if (!text || state.settings.muted) return;
        stopSpeaking();
        const token = state.speakToken;

        if (state.config && state.config.tts && Date.now() >= state.ttsCooldownUntil) {
            state.speechPending = true;
            updateStatus();
            try {
                const url = await getTtsUrl(text);
                if (token !== state.speakToken) return;
                const audio = new Audio(url);
                state.audio = audio;
                audio.addEventListener('play', () => setSpeaking(true));
                audio.addEventListener('ended', () => {
                    if (state.audio === audio) state.audio = null;
                    setSpeaking(false);
                });
                audio.addEventListener('error', () => {
                    if (state.audio === audio) state.audio = null;
                    setSpeaking(false);
                });
                await audio.play();
                return;
            } catch (error) {
                if (token !== state.speakToken) return;
                if (error && (error.name === 'NotAllowedError' || error.name === 'SecurityError')) {
                    showNote('Браузер не разрешил автозвук — нажмите ▶ у сообщения.');
                    return;
                }
                state.ttsCooldownUntil = Date.now() + 2 * 60 * 1000;
                showNote(error && error.status === 429
                    ? 'Озвучка перегружена. Попробуйте позже.'
                    : 'Озвучка временно недоступна. Попробуйте позже.');
            } finally {
                if (token === state.speakToken) {
                    state.speechPending = false;
                    updateStatus();
                }
            }
        }
    }

    /* ── Стартовое приветствие и быстрые вопросы ── */

    function welcomeText() {
        return 'Здравствуйте! Я Адъютант — помощница сайта 85squadron. Расскажу про вступление, составы и полковые бои, загляну в свежие новости. Спрашивайте — я на связи.';
    }

    function renderQuick() {
        const questions = QUICK_QUESTIONS[PAGE] || QUICK_QUESTIONS.home;
        state.els.quick.textContent = '';
        for (const question of questions) {
            const chip = document.createElement('button');
            chip.type = 'button';
            chip.className = 'bk-as-chip';
            chip.textContent = question;
            chip.addEventListener('click', () => send(question));
            state.els.quick.appendChild(chip);
        }
    }

    function mount() {
        createWidget();

        const config = state.config;
        state.voices = config.voices;
        state.settings.voice = 'svetlana';
        saveSettings();

        state.els.input.maxLength = config.limits.chatChars;
        updateMute();
        renderQuick();
        renderSettings();
        addMessage('assistant', welcomeText());
        updateStatus();

        window.requestAnimationFrame(() => {
            state.els.launcher.classList.add('in');
        });
    }

    /* ── Запуск ── */

    (async function boot() {
        let raw = null;
        try {
            raw = await fetchConfig();
        } catch (error) {
            raw = null;
        }
        if (raw && raw.enabled === false) return;
        state.config = normalizeConfig(raw);
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', mount, { once: true });
        } else {
            mount();
        }
    })();
})();
