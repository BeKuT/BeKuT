#!/usr/bin/env node
/**
 * Полуавтоматическое обновление WT_COOKIE для warthunder.com (список реплеев/клановых боёв).
 *
 * Режимы:
 *   --login    Открывает браузер (видимый) с постоянным профилем.
 *              Войдите на warthunder.com вручную, дождитесь загрузки страницы реплеев,
 *              затем вернитесь в терминал и нажмите Enter — cookie будут сохранены в .env.
 *   --refresh  (по умолчанию) Открывает сайт в том же профиле, извлекает cookie и
 *              обновляет WT_COOKIE в .env. Если сессия истекла — запустите --login.
 *
 * Требования: npm i -D playwright && npx playwright install chromium
 * Профиль браузера: ./.wt-browser-profile (не коммитить).
 */
import fs from 'fs';
import path from 'path';
import readline from 'readline';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const ENV_PATH = path.join(ROOT, '.env');
const PROFILE_DIR = path.join(ROOT, '.wt-browser-profile');
const REPLAY_URL = 'https://warthunder.com/ru/tournament/replay/';

const args = new Set(process.argv.slice(2));
const loginMode = args.has('--login');
const headless = !loginMode && !args.has('--headed');

function readEnvFile() {
    try {
        return fs.readFileSync(ENV_PATH, 'utf8');
    } catch {
        return '';
    }
}

function writeEnvVar(content, key, value) {
    const line = `${key}=${value}`;
    const re = new RegExp(`^${key}=.*$`, 'm');
    if (re.test(content)) return content.replace(re, line);
    const suffix = content.endsWith('\n') || content.length === 0 ? '' : '\n';
    return content + suffix + line + '\n';
}

function saveCookieToEnv(cookieHeader) {
    const content = readEnvFile();
    const next = writeEnvVar(content, 'WT_COOKIE', cookieHeader);
    fs.writeFileSync(ENV_PATH, next, 'utf8');
}

function waitEnter(prompt) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    return new Promise((resolve) => rl.question(prompt, () => { rl.close(); resolve(); }));
}

function buildCookieHeader(cookies) {
    // Берём все cookie для warthunder.com/gaijin.net доменов
    const relevant = cookies.filter(c => /warthunder\.com|gaijin\.net/i.test(c.domain || ''));
    // Убираем дубли по имени (берём последнее)
    const map = new Map();
    for (const c of relevant) map.set(c.name, c.value);
    return [...map.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
}

function hasSession(cookies) {
    const names = new Set(cookies.map(c => c.name));
    return names.has('identity_token') || names.has('identity_sid') || names.has('identity_id');
}

async function main() {
    let chromium;
    try {
        ({ chromium } = await import('playwright'));
    } catch (e) {
        console.error('Playwright не установлен. Выполните:');
        console.error('  npm install');
        console.error('  npx playwright install chromium');
        process.exit(1);
    }

    fs.mkdirSync(PROFILE_DIR, { recursive: true });

    const context = await chromium.launchPersistentContext(PROFILE_DIR, {
        headless,
        viewport: { width: 1280, height: 900 },
        locale: 'ru-RU',
        args: ['--disable-blink-features=AutomationControlled'],
    });

    try {
        const page = context.pages()[0] || await context.newPage();
        console.log('Открываю:', REPLAY_URL);
        await page.goto(REPLAY_URL, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
        // даём странице/редиректам/защите время отработать
        await page.waitForTimeout(loginMode ? 3000 : 5000);

        if (loginMode) {
            console.log('\n=== Режим входа ===');
            console.log('1) Войдите в аккаунт warthunder.com в открывшемся браузере (если требуется).');
            console.log('2) Убедитесь, что страница реплеев доступна/загружена.');
            console.log('3) Вернитесь сюда и нажмите Enter для сохранения cookie.\n');
            await waitEnter('Нажмите Enter, когда вход выполнен... ');
            await page.goto(REPLAY_URL, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
            await page.waitForTimeout(3000);
        }

        const cookies = await context.cookies(['https://warthunder.com', 'https://warthunder.com/', 'https://gaijin.net']);
        if (!hasSession(cookies)) {
            console.error('\nНе найдены cookie сессии (identity_token/identity_sid/identity_id).');
            console.error('Сессия отсутствует или истекла. Запустите: npm run wt-cookie:login');
            process.exitCode = 2;
            return;
        }

        const header = buildCookieHeader(cookies);
        if (!header) {
            console.error('Не удалось собрать Cookie header.');
            process.exitCode = 2;
            return;
        }

        saveCookieToEnv(header);
        console.log('\nWT_COOKIE обновлён в .env (' + header.length + ' символов).');
        console.log('Профиль браузера сохранён в .wt-browser-profile/ для будущих --refresh.');
        if (!process.env.WT_COOKIE) {
            console.log('Для текущего запущенного процесса перезапустите бота, чтобы подхватить .env.');
        }
        console.log('Для Railway обновите переменную WT_COOKIE в Variables и перезапустите сервис.');
    } finally {
        await context.close();
    }
}

main().catch((e) => {
    console.error('Ошибка:', e?.message || e);
    process.exit(1);
});
