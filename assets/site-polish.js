(() => {
    'use strict';

    const TITLES = {
        ru: '85SQUADRON — Полк War Thunder',
        en: '85SQUADRON — War Thunder Squadron'
    };
    const DESCRIPTIONS = {
        ru: '85squadron — полк War Thunder: полковые бои, два состава, статистика сезона и набор участников.',
        en: '85squadron is a War Thunder squadron with two rosters, season statistics, squadron battles and open recruitment.'
    };

    const LANGUAGES = ['ru', 'en', 'uk', 'de', 'fr', 'es', 'it', 'pl', 'tr', 'zh'];

    function normalizeLanguage(value) {
        const language = String(value || '').trim().toLowerCase();
        if (!language) return null;
        if (language.startsWith('zh')) return 'zh';
        const short = language.slice(0, 2);
        return LANGUAGES.includes(short) ? short : null;
    }

    function parentLanguage() {
        if (window.parent === window) return null;
        try {
            const fromAppearance = window.parent.window?.BekutAppearance?.get?.().language;
            const code = normalizeLanguage(fromAppearance)
                || normalizeLanguage(window.parent.document.documentElement.lang);
            return code;
        } catch {
            return null;
        }
    }

    function requestedLanguage() {
        const fromParent = parentLanguage();
        if (fromParent) return fromParent;

        const query = normalizeLanguage(new URLSearchParams(location.search).get('lang'));
        if (query) return query;

        const cookie = document.cookie.match(/(?:^|;\s*)lang=([a-z]{2})(?:;|$)/i);
        const fromCookie = cookie ? normalizeLanguage(cookie[1]) : null;
        if (fromCookie) return fromCookie;

        return normalizeLanguage(document.documentElement.lang) || 'ru';
    }

    function languageButton(language) {
        return [...document.querySelectorAll('#root .lang button')]
            .find(button => normalizeLanguage(button.textContent) === language);
    }

    function syncLanguage() {
        const language = requestedLanguage();
        const button = languageButton(language);
        if (!button) return false;

        try {
            document.cookie = `lang=${language}; Path=/; Max-Age=31536000; SameSite=Lax`;
        } catch {
            // The page still works without cookie access.
        }

        if (button.getAttribute('aria-pressed') !== 'true') button.click();
        return true;
    }

    function updateMetadata() {
        const language = normalizeLanguage(document.documentElement.lang)
            ? normalizeLanguage(document.documentElement.lang)
            : requestedLanguage();

        if (TITLES[language]) document.title = TITLES[language];

        let description = document.querySelector('meta[name="description"]');
        if (!description) {
            description = document.createElement('meta');
            description.name = 'description';
            description.content = DESCRIPTIONS[language] || '';
            document.head.appendChild(description);
            return;
        }
        if (DESCRIPTIONS[language]) description.content = DESCRIPTIONS[language];
    }

    function handleLocalAnchor(event) {
        const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
        if (!link) return;

        let url;
        try {
            url = new URL(link.href, location.href);
        } catch {
            return;
        }
        if (url.origin !== location.origin) return;

        const rootRoutes = {
            '/me': '/members',
            '/panel': '/dashboard',
            '/logout': '/auth/logout'
        };
        if (window.parent !== window && rootRoutes[url.pathname]) {
            event.preventDefault();
            window.parent.location.href = rootRoutes[url.pathname] + url.search + url.hash;
            return;
        }

        if (url.pathname !== location.pathname || !url.hash) return;

        const id = decodeURIComponent(url.hash.slice(1));
        const target = document.getElementById(id);
        if (!target) return;

        event.preventDefault();
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        try {
            history.replaceState(null, '', location.pathname + location.search + url.hash);
        } catch {
            // Keep the in-page jump usable if history updates are restricted.
        }
    }

    function boot() {
        if (!syncLanguage()) {
            const root = document.getElementById('root') || document.body;
            const observer = new MutationObserver(() => {
                if (syncLanguage()) observer.disconnect();
            });
            observer.observe(root, {
                attributes: true,
                attributeFilter: ['aria-pressed'],
                childList: true,
                subtree: true
            });
            window.setTimeout(() => observer.disconnect(), 8000);
        }

        updateMetadata();
    }

    document.addEventListener('click', handleLocalAnchor);

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot, { once: true });
    } else {
        boot();
    }

    const ownLanguageObserver = new MutationObserver(() => {
        updateMetadata();
        syncLanguage();
    });
    ownLanguageObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['lang']
    });

    if (window.parent !== window) {
        try {
            const parentRoot = window.parent.document.documentElement;
            const parentLanguageObserver = new MutationObserver(syncLanguage);
            parentLanguageObserver.observe(parentRoot, {
                attributes: true,
                attributeFilter: ['lang']
            });
        } catch {
            // Cross-origin embeds fall back to the lang query parameter/cookie.
        }
    }

    window.addEventListener('storage', event => {
        if (event.key === 'bekut.site.lang' || event.key === 'bekut.appearance.v1') {
            syncLanguage();
        }
    });
})();
