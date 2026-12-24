'use strict';
// AI pictures and videos. With POLLINATIONS_API_KEY the keyed API is used first; free services are the fallback.
const GEN = 'https://gen.pollinations.ai';
const key = () => process.env.POLLINATIONS_API_KEY || '';
const axios = () => require('./deps').axios;

const isImage = b => b.length > 2000 && ((b[0] === 0xFF && b[1] === 0xD8) || (b[0] === 0x89 && b[1] === 0x50) || b.subarray(8, 12).toString() === 'WEBP');
const isVideo = b => b.length > 10000 && b.subarray(4, 8).toString() === 'ftyp';
const findUrl = d => [d?.result?.url, d?.result?.image, d?.result, d?.data?.url, d?.imageUrl, d?.url, d?.image].find(v => typeof v === 'string' && /^https?:\/\//.test(v));

// accepts a service that answers with the picture itself, or with JSON holding its link
async function grab(url, opts = {}, depth = 0) {
    const { data } = await axios().get(url, { responseType: 'arraybuffer', timeout: 60000, maxContentLength: 20 * 1024 * 1024, ...opts });
    const buf = Buffer.from(data);
    if (isImage(buf)) return buf;
    if (depth === 0) { let link; try { link = findUrl(JSON.parse(buf.toString())); } catch { /* not JSON */ } if (link) return grab(link, {}, 1); }
    throw new Error('not a picture');
}

async function image(prompt, { width = 1024, height = 1024, fallbacks = [] } = {}) {
    const e = encodeURIComponent(String(prompt).slice(0, 1500)), q = `width=${width}&height=${height}&seed=${Math.floor(Math.random() * 1e6)}`;
    const list = [
        ...(key() ? [[`${GEN}/image/${e}?${q}`, { headers: { Authorization: 'Bearer ' + key() }, timeout: 120000 }]] : []),
        [`https://image.pollinations.ai/prompt/${e}?${q}&nologo=true`],
        ...fallbacks.map(u => [u])
    ];
    const errors = [];
    for (const [url, opts] of list) { try { return await grab(url, opts); } catch (err) { errors.push(err.response?.status || err.message); } }
    console.error('[AI image]', errors.join(', '));
    throw new Error(key() ? 'every picture service is busy, try again shortly' : 'the free picture services are not answering. The bot owner can add POLLINATIONS_API_KEY');
}

async function video(prompt) {
    if (!key()) throw new Error('no key');
    const model = process.env.AI_VIDEO_MODEL ? '?model=' + encodeURIComponent(process.env.AI_VIDEO_MODEL) : '';
    const { data } = await axios().get(`${GEN}/video/${encodeURIComponent(String(prompt).slice(0, 1000))}${model}`, { responseType: 'arraybuffer', timeout: 240000, maxContentLength: 60 * 1024 * 1024, headers: { Authorization: 'Bearer ' + key() } });
    const buf = Buffer.from(data);
    if (!isVideo(buf)) throw new Error('not a video');
    return buf;
}
module.exports = { image, video, grab, isImage, isVideo, hasKey: () => !!key() };
