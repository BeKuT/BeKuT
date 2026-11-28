/* ============================================================
   85squadron — единая локализация интерфейса.
   Берёт язык из BekutAppearance и переводит текст, атрибуты,
   динамические блоки и всплывающие панели на всех страницах.
   ============================================================ */
(() => {
    'use strict';

    const DICTS = window.__SITE_I18N__ || {};
    const TEXT_ATTRS = ['aria-label', 'title', 'placeholder', 'alt'];
    const SKIP_TAGS = /^(SCRIPT|STYLE|NOSCRIPT|TEXTAREA|CODE|PRE)$/;
    const textState = new WeakMap();
    const attrState = new WeakMap();
    let scheduled = false;
    let observer = null;
    let baseTitle = '';
    let baseDescription = '';
    const headingState = new WeakMap();

    const LANGUAGES = ['ru', 'en', 'uk', 'de', 'fr', 'es', 'it', 'pl', 'tr', 'zh'];

    function normalizeText(value) {
        return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
    }

    function currentLanguage() {
        let raw = null;
        if (window.parent && window.parent !== window) {
            try {
                raw = window.parent.window?.BekutAppearance?.get?.().language
                    || window.parent.document.documentElement.lang;
            } catch {
                // Cross-origin parent: fall back to the iframe settings.
            }
        }
        raw = raw || window.BekutAppearance?.get?.().language || document.documentElement.lang || 'ru';
        const code = String(raw || '').toLowerCase();
        if (code.startsWith('zh')) return 'zh';
        const short = code.slice(0, 2);
        return LANGUAGES.includes(short) ? short : 'ru';
    }

    function dictionaryFor(language) {
        return DICTS[language] && Object.keys(DICTS[language]).length ? DICTS[language] : null;
    }

    function lookup(dict, text) {
        if (!dict) return null;
        if (Object.prototype.hasOwnProperty.call(dict, text)) return dict[text];
        const lower = text.toLowerCase();
        for (const key of Object.keys(dict)) {
            if (key.toLowerCase() === lower) return dict[key];
        }
        return null;
    }

    /* Динамические формы: «12 очков», «3 состава», «2 часа назад» и т.п. */
    function translateDynamic(value, dict, language) {
        const text = normalizeText(value);
        if (!text) return null;
        const direct = lookup(dict, text);
        if (direct) return direct;

        // «123 очков» / «3 состава» / «2 полка»
        let m = text.match(/^([\d\s,. ]+)\s+([A-Za-zА-Яа-яЁё]+(?:\s+[A-Za-zА-Яа-яЁё]+)?)$/);
        if (m) {
            const amount = m[1].trim();
            const phrase = lookup(dict, m[2]);
            if (phrase) return `${amount} ${phrase}`;
        }

        // «12:35 МСК»
        m = text.match(/^(.+?)\s+(МСК)$/);
        if (m) {
            const head = translateDynamic(m[1], dict, language) || m[1];
            const zone = lookup(dict, 'МСК') || 'MSK';
            return `${head} ${zone}`;
        }

        // «автообновление через 0:47»
        m = text.match(/^автообновление через\s+(.+)$/i);
        if (m) {
            const prefix = lookup(dict, 'автообновление через');
            if (prefix) return `${prefix} ${m[1].trim()}`;
        }

        // «состав 15 часов назад», «Lineup yesterday»
        m = text.match(/^(состав|Lineup)\s+(.+)$/i);
        if (m) {
            const label = lookup(dict, m[1]) || m[1];
            const rest = translateDynamic(m[2], dict, language) || m[2];
            return `${label} ${rest}`;
        }

        // Время вида «5 минут назад», «2 часа назад», «3 дня назад»
        m = text.match(/^(\d+)\s+(минуту|минуты|минут|час|часа|часов|день|дня|дней)\s+(назад)$/i);
        if (m) {
            const unit = lookup(dict, m[2]);
            const ago = lookup(dict, m[3]);
            if (unit && ago) return `${m[1]} ${unit} ${ago}`;
        }

        // «#12 в топ-800»
        m = text.match(/^#\s*([\d\s,. ]+)\s+(в топ-800)$/i);
        if (m) {
            const suffix = lookup(dict, m[2]);
            if (suffix) return `#${m[1].trim()} ${suffix}`;
        }

        // «7 боёв в кэше»
        m = text.match(/^(\d+)\s+(боёв в кэше|в кэше)$/i);
        if (m) {
            const suffix = lookup(dict, m[2]);
            if (suffix) return `${m[1]} ${suffix}`;
        }

        // «Соперник: название»
        m = text.match(/^(Соперник:)\s*(.*)$/i);
        if (m) {
            const label = lookup(dict, 'Соперник:') || lookup(dict, 'Соперник');
            if (label) return `${label} ${m[2]}`.trim();
        }

        // «Фильтры полков. Изменить фильтры»
        m = text.match(/^(.+?)\.\s+(Изменить фильтры)$/);
        if (m) {
            const head = lookup(dict, `${m[1]}.`) || lookup(dict, m[1]) || m[1];
            const tail = lookup(dict, m[2]);
            if (tail) return `${head} ${tail}`;
        }

        // «Захват #3», «Превосходство 2»
        m = text.match(/^(Превосходство|Захват|Битва|Прорыв|Штурм)\s+#?(\d+)$/i);
        if (m) {
            const label = lookup(dict, m[1]);
            if (label) return `${label} #${m[2]}`;
        }

        // «Сезон ноя–дек 2026 · 01.11 — 31.12 · осталось 33 дня»
        m = text.match(/^(.*·)\s+(осталось)\s+(.+)$/);
        if (m) {
            const head = translateDynamic(m[1], dict, language) || m[1];
            const tail = lookup(dict, m[2]);
            if (tail) return `${head} ${tail} ${m[3]}`;
        }

        // «Победа · 20:56», «Поражение · 09:21»
        m = text.match(/^(Победа|Поражение|Ничья)\s+·\s+(.+)$/);
        if (m) {
            const label = lookup(dict, m[1]);
            if (label) return `${label} · ${m[2]}`;
        }

        // «Найдено 800 полков»
        m = text.match(/^Найдено\s+(\d+)\s+(полк|полка|полков)$/i);
        if (m) {
            const found = lookup(dict, 'Найдено') || 'Found';
            const noun = lookup(dict, m[2]);
            return `${found} ${m[1]} ${noun || m[2]}`;
        }

        return null;
    }

    function translateString(value, dict, language) {
        if (language === 'ru' || !dict) return value;
        const text = normalizeText(value);
        if (!text) return value;
        const translated = translateDynamic(text, dict, language);
        if (!translated) return value;
        const lead = (String(value).match(/^\s*/) || [''])[0];
        const trail = (String(value).match(/\s*$/) || [''])[0];
        return lead + translated + trail;
    }

    function applyTextNode(node, dict, language) {
        const current = node.nodeValue;
        let state = textState.get(node);
        if (!state || state.applied !== current) {
            state = { base: current, applied: current };
            textState.set(node, state);
        }
        const next = translateString(state.base, dict, language);
        if (current !== next) node.nodeValue = next;
        state.applied = next;
    }

    function applyAttribute(element, attribute, dict, language) {
        const current = element.getAttribute(attribute);
        if (current === null) return;
        let store = attrState.get(element);
        if (!store) {
            store = {};
            attrState.set(element, store);
        }
        let state = store[attribute];
        if (!state || state.applied !== current) {
            state = { base: current, applied: current };
            store[attribute] = state;
        }
        const next = translateString(state.base, dict, language);
        if (current !== next) element.setAttribute(attribute, next);
        state.applied = next;
    }

    function walk(root, dict, language) {
        if (!root) return;
        if (root.nodeType === Node.TEXT_NODE) {
            applyTextNode(root, dict, language);
            return;
        }
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
            acceptNode(node) {
                const parent = node.parentElement;
                if (!parent || SKIP_TAGS.test(parent.tagName)) return NodeFilter.FILTER_REJECT;
                if (parent.closest('[data-no-translate]') || parent.closest('#pageTitle')) return NodeFilter.FILTER_REJECT;
                return NodeFilter.FILTER_ACCEPT;
            }
        });
        const nodes = [];
        while (walker.nextNode()) nodes.push(walker.currentNode);
        nodes.forEach(node => applyTextNode(node, dict, language));

        root.querySelectorAll('[aria-label], [title], [placeholder], [alt]').forEach(element => {
            TEXT_ATTRS.forEach(attr => {
                if (element.hasAttribute(attr)) applyAttribute(element, attr, dict, language);
            });
        });
    }

    function localizedHeading(element, lang, meta) {
        if (!element) return;
        let state = headingState.get(element);
        if (!state) {
            state = { baseHtml: element.innerHTML, baseText: element.textContent.trim() };
            headingState.set(element, state);
        }
        if (lang === 'ru' || !meta?.title) {
            if (state.applied !== state.baseHtml) {
                element.innerHTML = state.baseHtml;
                state.applied = state.baseHtml;
            }
            return;
        }
        const short = meta.title.replace(/[\s —–-]+85squadron\s*$/i, '').trim();
        const next = short || state.baseText;
        if (element.getAttribute('data-i18n-heading') !== next) {
            element.setAttribute('data-i18n-heading', next);
            element.textContent = next;
            state.applied = next;
        }
    }

    let lastNotified = '';

    function applyLanguage(language, notify = true) {
        const lang = LANGUAGES.includes(language) ? language : currentLanguage();
        const dict = dictionaryFor(lang);
        document.documentElement.lang = lang;
        walk(document.body, dict, lang);

        const allMeta = window.__SITE_I18N_META__ || {};
        const pathKey = location.pathname.replace(/\/+$/, '').split('/').pop() || 'home';
        const pageMeta = allMeta[pathKey] || allMeta.home || {};
        const meta = pageMeta[lang];
        localizedHeading(document.getElementById('pageTitle'), lang, meta);

        if (!baseTitle) {
            baseTitle = document.title;
            const node = document.querySelector('meta[name="description"]');
            baseDescription = node ? node.getAttribute('content') : '';
        }
        if (meta?.title) document.title = meta.title;
        else if (lang === 'ru') document.title = baseTitle;

        const descriptionNode = document.querySelector('meta[name="description"]');
        if (descriptionNode) {
            if (meta?.description) descriptionNode.setAttribute('content', meta.description);
            else if (lang === 'ru') descriptionNode.setAttribute('content', baseDescription);
        }

        if (notify && lastNotified !== lang) {
            lastNotified = lang;
            document.dispatchEvent(new CustomEvent('bekut:i18n', { detail: { language: lang } }));
        }
    }

    function schedule(notify = false) {
        if (scheduled) return;
        scheduled = true;
        requestAnimationFrame(() => {
            scheduled = false;
            applyLanguage(currentLanguage(), notify);
        });
    }

    function rememberHeading(element) {
        if (!element || headingState.has(element)) return;
        headingState.set(element, {
            baseHtml: element.innerHTML,
            baseText: element.textContent.trim(),
            applied: null
        });
    }

    function boot() {
        rememberHeading(document.getElementById('pageTitle'));
        applyLanguage(currentLanguage());
        requestAnimationFrame(() => document.documentElement.classList.remove('boot-hidden'));
        setTimeout(() => document.documentElement.classList.remove('boot-hidden'), 2500);
        observer = new MutationObserver(records => {
            if (records.some(record => record.type === 'attributes'
                && TEXT_ATTRS.includes(record.attributeName))) {
                schedule();
                return;
            }
            if (records.some(record => record.type === 'childList' && record.addedNodes.length)) {
                schedule();
            }
        });
        observer.observe(document.body, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: TEXT_ATTRS,
            characterData: true
        });

        document.addEventListener('bekut:appearance', event => {
            applyLanguage(event.detail?.language || currentLanguage());
        });
        window.addEventListener('storage', event => {
            if (event.key === window.BekutAppearance?.STORAGE_KEY || event.key === 'bekut.site.lang') schedule(true);
        });

        if (window.parent && window.parent !== window) {
            try {
                new MutationObserver(() => schedule(true)).observe(window.parent.document.documentElement, {
                    attributes: true,
                    attributeFilter: ['lang']
                });
            } catch {
                // Cross-origin parent: rely on storage/cookie sync instead.
            }
        }
    }

    window.BekutI18n = { applyLanguage, currentLanguage };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot, { once: true });
    } else {
        boot();
    }
})();
