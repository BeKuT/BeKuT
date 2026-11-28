// Edge TTS — бесплатная озвучка через онлайн-сервис Microsoft Edge.
//
// Это неофициальный API: Microsoft может изменить его или ограничить доступ.
// Модуль не требует ключей и работает поверх WebSocket.
//
// Используется актуальный endpoint Edge Read Aloud (api.msedgeservices.com)
// с публичным клиентским токеном Edge. Токен Sec-MS-GEC — обычный SHA-256
// от времени и этого публичного токена.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import WebSocket from 'ws';

const TRUSTED_CLIENT_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
const CHROMIUM_FULL_VERSION = '155.0.0.0';
const SEC_MS_GEC_VERSION = '1-155.0.4283.45';
const WINDOWS_FILE_TIME_EPOCH = 11644473600n;
const WSS_URL = 'wss://api.msedgeservices.com/tts/cognitiveservices/websocket/v1';

export function generateSecMsGecToken(unixSeconds = Date.now() / 1000) {
    if (!Number.isFinite(unixSeconds)) throw new TypeError('unixSeconds must be finite');
    const epochSeconds = BigInt(Math.floor(unixSeconds)) + WINDOWS_FILE_TIME_EPOCH;
    const roundedSeconds = epochSeconds - (epochSeconds % 300n);
    const ticks = roundedSeconds * 10000000n;
    return createHash('sha256')
        .update(`${ticks}${TRUSTED_CLIENT_TOKEN}`, 'ascii')
        .digest('hex')
        .toUpperCase();
}

function escapeXml(value) {
    return String(value).replace(/[<>&"']/g, character => ({
        '<': '&lt;',
        '>': '&gt;',
        '&': '&amp;',
        '"': '&quot;',
        "'": '&apos;',
    }[character]));
}

function edgeTimestamp() {
    // Формат, который использует сам Edge: «Thu, Nov 26, 2026, 4:30:00 PM UTC».
    return new Date().toLocaleString('en-US', {
        weekday: 'short',
        year: 'numeric',
        month: 'short',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        timeZone: 'UTC',
        timeZoneName: 'short',
    });
}

/**
 * Синтезирует текст через Edge TTS и возвращает MP3-буфер.
 * @param {object} options
 * @param {string} options.text
 * @param {string} [options.voice]
 * @param {string} [options.pitch] например '+0Hz'
 * @param {string} [options.rate] например '+0%'
 * @param {string} [options.volume]
 * @param {string} [options.outputFormat]
 * @param {number} [options.timeout]
 * @returns {Promise<Buffer>}
 */
export function synthesizeEdgeTts({
    text,
    voice = 'ru-RU-SvetlanaNeural',
    pitch = '+0Hz',
    rate = '+0%',
    volume = '+0%',
    outputFormat = 'audio-24khz-48kbitrate-mono-mp3',
    timeout = 20000,
} = {}) {
    const input = String(text || '').trim();
    if (!input) return Promise.reject(new Error('Edge TTS: пустой текст'));

    const connectionId = randomUUID().replace(/-/g, '');
    const url = `${WSS_URL}?Ocp-Apim-Subscription-Key=${TRUSTED_CLIENT_TOKEN}`
        + `&Sec-MS-GEC=${generateSecMsGecToken()}`
        + `&Sec-MS-GEC-Version=${SEC_MS_GEC_VERSION}`
        + `&ConnectionId=${connectionId}`;

    return new Promise((resolve, reject) => {
        const ws = new WebSocket(url, {
            headers: {
                Pragma: 'no-cache',
                'Cache-Control': 'no-cache',
                Origin: 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold',
                'User-Agent': `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${CHROMIUM_FULL_VERSION} Safari/537.36 Edg/${CHROMIUM_FULL_VERSION}`,
                'Accept-Encoding': 'gzip, deflate, br, zstd',
                'Accept-Language': 'en-US,en;q=0.9',
                Cookie: `MUID=${randomBytes(16).toString('hex').toUpperCase()}`,
            },
        });

        const chunks = [];
        let settled = false;
        let timer = null;

        const finish = error => {
            if (settled) return;
            settled = true;
            if (timer) clearTimeout(timer);
            try { ws.close(); } catch (closeError) {}
            if (error) {
                reject(error);
                return;
            }
            const buffer = Buffer.concat(chunks);
            if (!buffer.length) {
                reject(new Error('Edge TTS вернул пустой аудиофайл'));
                return;
            }
            resolve(buffer);
        };

        timer = setTimeout(() => finish(new Error('Edge TTS не ответил вовремя')), Math.max(3000, Number(timeout) || 20000));
        if (timer.unref) timer.unref();

        ws.on('open', () => {
            if (process.env.EDGE_TTS_DEBUG) console.warn('Edge TTS open');
            try {
                const timestamp = edgeTimestamp();
                ws.send(
                    `X-Timestamp:${timestamp}\r\n`
                    + 'Content-Type:application/json; charset=utf-8\r\n'
                    + 'Path:speech.config\r\n\r\n'
                    + JSON.stringify({
                        context: {
                            synthesis: {
                                audio: {
                                    metadataoptions: {
                                        sentenceBoundaryEnabled: true,
                                        wordBoundaryEnabled: true,
                                    },
                                    outputFormat,
                                },
                            },
                        },
                    })
                );

                const requestId = randomUUID().replace(/-/g, '');
                const ssml = `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xmlns:mstts="https://www.w3.org/2001/mstts" xml:lang="en-US">`
                    + `<voice name="${escapeXml(voice)}">`
                    + `<prosody pitch="${escapeXml(pitch)}" rate="${escapeXml(rate)}" volume="${escapeXml(volume)}">`
                    + `${escapeXml(input)}`
                    + '</prosody></voice></speak>';
                ws.send(
                    `X-RequestId:${requestId}\r\n`
                    + 'Content-Type:application/ssml+xml\r\n'
                    + `X-Timestamp:${timestamp}\r\n`
                    + 'Path:ssml\r\n\r\n'
                    + ssml
                );
            } catch (error) {
                finish(error);
            }
        });

        ws.on('message', (data, isBinary) => {
            if (isBinary) {
                if (data.length < 2) {
                    finish(new Error('Edge TTS: повреждён аудиокадр'));
                    return;
                }
                const offset = data.readUInt16BE(0) + 2;
                if (offset > data.length) {
                    finish(new Error('Edge TTS: неверная длина заголовка'));
                    return;
                }
                const audio = data.subarray(offset);
                if (audio.length) chunks.push(audio);
                return;
            }

            const message = data.toString();
            if (message.includes('Path:turn.end')) {
                finish();
            } else if (message.includes('Path:error')) {
                finish(new Error('Edge TTS вернул ошибку'));
            }
        });

        ws.on('error', error => finish(error));
        ws.on('unexpected-response', (request, response) => {
            if (process.env.EDGE_TTS_DEBUG) {
                console.warn('Edge TTS handshake:', response.statusCode, response.statusMessage);
            }
            response.resume();
            const error = new Error(`Edge TTS: рукопожатие отклонено (${response.statusCode || 'без кода'})`);
            error.status = response.statusCode;
            finish(error);
        });
        ws.on('close', (code, reason) => {
            if (process.env.EDGE_TTS_DEBUG) {
                console.warn('Edge TTS close:', code, reason?.toString() || '');
            }
            if (settled) return;
            // Иногда Edge закрывает соединение сразу после последнего аудиокадра,
            // не присылая turn.end. Если аудио уже получено — отдаём его.
            finish(chunks.length ? null : new Error('Edge TTS закрыл соединение до конца озвучки'));
        });
    });
}
