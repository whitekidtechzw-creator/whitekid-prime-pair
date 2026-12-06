'use strict';
/*
 * WHITEKID PRIME — FILE UPLOADER (v9.8)
 * One place that turns a Buffer into a public link, trying several free hosts in order.
 * Uses Node's built-in fetch + FormData + Blob only (no `form-data` package, no temp files), which is
 * exactly what Node 18-24 supports. Every host is tried with a timeout; the first valid link wins.
 *
 *   const { uploadBuffer } = require('./uploader');
 *   const { url, host } = await uploadBuffer(buffer, 'image/jpeg', 'photo.jpg');
 */

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

const EXT = {
    'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif',
    'video/mp4': 'mp4', 'video/webm': 'webm', 'video/3gpp': '3gp', 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/ogg': 'ogg',
    'audio/mp4': 'm4a', 'audio/aac': 'aac', 'audio/wav': 'wav', 'application/pdf': 'pdf', 'application/zip': 'zip',
    'text/plain': 'txt', 'application/json': 'json'
};

/** file extension (no dot) for a mime type such as "image/jpeg; codecs=…" */
function extOf(mime) {
    const base = String(mime || '').split(';')[0].trim().toLowerCase();
    if (EXT[base]) return EXT[base];
    const sub = base.split('/')[1] || '';
    return /^[a-z0-9]{1,5}$/.test(sub) ? sub : 'bin';
}

async function timed(url, init, ms) {
    const ac = new AbortController(); const t = setTimeout(() => ac.abort(), ms);
    try { return await fetch(url, { ...init, signal: ac.signal, headers: { 'user-agent': UA, ...(init && init.headers) } }); }
    finally { clearTimeout(t); }
}

const blobOf = (buf, mime) => new Blob([buf], { type: String(mime || 'application/octet-stream').split(';')[0] });

// each host: (buffer, mime, name) => url string; throws when it fails
const HOSTS = [
    {
        name: 'catbox.moe', run: async (buf, mime, name) => {
            const fd = new FormData(); fd.append('reqtype', 'fileupload'); fd.append('fileToUpload', blobOf(buf, mime), name);
            const r = await timed('https://catbox.moe/user/api.php', { method: 'POST', body: fd }, 60000);
            const t = (await r.text()).trim(); if (!/^https:\/\/files\.catbox\.moe\//i.test(t)) throw new Error(t.slice(0, 120) || 'HTTP ' + r.status); return t;
        }
    },
    {
        name: 'litterbox (72h)', run: async (buf, mime, name) => {
            const fd = new FormData(); fd.append('reqtype', 'fileupload'); fd.append('time', '72h'); fd.append('fileToUpload', blobOf(buf, mime), name);
            const r = await timed('https://litterbox.catbox.moe/resources/internals/api.php', { method: 'POST', body: fd }, 60000);
            const t = (await r.text()).trim(); if (!/^https?:\/\//i.test(t)) throw new Error(t.slice(0, 120) || 'HTTP ' + r.status); return t;
        }
    },
    {
        name: 'uguu.se', run: async (buf, mime, name) => {
            const fd = new FormData(); fd.append('files[]', blobOf(buf, mime), name);
            const r = await timed('https://uguu.se/upload', { method: 'POST', body: fd }, 60000);
            const j = await r.json(); const u = j && j.files && j.files[0] && j.files[0].url; if (!u) throw new Error('no url'); return u;
        }
    },
    {
        name: 'tmpfiles.org', run: async (buf, mime, name) => {
            const fd = new FormData(); fd.append('file', blobOf(buf, mime), name);
            const r = await timed('https://tmpfiles.org/api/v1/upload', { method: 'POST', body: fd }, 60000);
            const j = await r.json(); const u = j && j.data && j.data.url; if (!u) throw new Error('no url');
            return String(u).replace('http://', 'https://').replace('tmpfiles.org/', 'tmpfiles.org/dl/');
        }
    },
    {
        name: '0x0.st', run: async (buf, mime, name) => {
            const fd = new FormData(); fd.append('file', blobOf(buf, mime), name);
            const r = await timed('https://0x0.st', { method: 'POST', body: fd }, 60000);
            const t = (await r.text()).trim(); if (!/^https?:\/\//i.test(t)) throw new Error(t.slice(0, 120) || 'HTTP ' + r.status); return t;
        }
    }
];

/**
 * Upload a Buffer and return { url, host }. Throws one error listing every host's reason when all fail.
 * opts.hosts = ['catbox.moe', …] limits/reorders the hosts; opts.hostList = custom [{name, run}] (used by tests).
 */
async function uploadBuffer(buf, mime = 'application/octet-stream', name = '', opts = {}) {
    if (!Buffer.isBuffer(buf) || !buf.length) throw new Error('nothing to upload (empty file)');
    const file = name || `whitekid_${Date.now()}.${extOf(mime)}`;
    let list = opts.hostList || HOSTS;
    if (opts.hosts) list = opts.hosts.map(n => list.find(h => h.name.startsWith(n))).filter(Boolean);
    const errs = [];
    for (const h of list) {
        try { const url = await h.run(buf, mime, file); if (typeof url === 'string' && /^https?:\/\//i.test(url)) return { url, host: h.name }; errs.push(`${h.name}: bad reply`); }
        catch (e) { errs.push(`${h.name}: ${e && e.name === 'AbortError' ? 'timeout' : (e && e.message) || e}`); }
    }
    const err = new Error('All upload hosts failed → ' + errs.join(' | ')); err.errors = errs; throw err;
}

module.exports = { uploadBuffer, extOf, HOSTS, UA };
