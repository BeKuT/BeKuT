// Discord-обвязка «Адъютанта»: определение обращения, очистка упоминаний
// и разбиение длинных ответов на сообщения. Сами ответы готовит bot.js,
// чтобы сайт и Discord использовали один и тот же разговорный слой.

export function stripAssistantMention(content, botId) {
    let text = String(content || '');
    const safeId = String(botId || '').replace(/\D/g, '');
    if (safeId) {
        text = text.replace(new RegExp(`<@!?${safeId}>`, 'g'), ' ');
    }
    return text.replace(/\s+/g, ' ').trim();
}

export function isAssistantCommand(text) {
    return /^[-/]/.test(String(text || '').trim());
}

export async function isAssistantAddressed(message, botId) {
    if (!message || !botId) return false;
    if (message.mentions?.users?.has?.(botId)) return true;
    const replied = message.mentions?.repliedUser;
    if (replied?.id === botId) return true;
    if (!replied && message.reference?.messageId && typeof message.fetchReference === 'function') {
        const reference = await message.fetchReference().catch(() => null);
        if (reference?.author?.id === botId) return true;
    }
    return false;
}

// Discord принимает не больше 2000 символов в одном сообщении. Режем по
// границе строки или предложения, чтобы ответ не обрывался посреди слова.
export function splitDiscordText(value, limit = 1900) {
    const text = String(value || '').trim();
    if (!text) return [];
    const max = Math.max(200, Number(limit) || 1900);
    if (text.length <= max) return [text];
    const chunks = [];
    let rest = text;
    while (rest.length > max) {
        let cut = rest.lastIndexOf('\n', max);
        if (cut < max * 0.5) cut = rest.lastIndexOf('. ', max);
        if (cut < max * 0.5) cut = rest.lastIndexOf('! ', max);
        if (cut < max * 0.5) cut = rest.lastIndexOf('? ', max);
        if (cut < max * 0.5) cut = rest.lastIndexOf(' ', max);
        if (cut < max * 0.5) cut = max;
        // Не разрезаем суррогатную пару (эмодзи) пополам.
        if (cut > 0 && /[\uD800-\uDBFF]/.test(rest[cut - 1])) cut -= 1;
        if (cut <= 0) cut = max;
        const chunk = rest.slice(0, cut).trim();
        if (chunk) chunks.push(chunk);
        rest = rest.slice(cut).trim();
    }
    if (rest) chunks.push(rest);
    return chunks;
}
