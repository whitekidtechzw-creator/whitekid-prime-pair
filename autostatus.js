'use strict';
// Auto status view + like. Settings are per linked number.
const fs = require('fs'), path = require('path');
const { DATA_DIR } = require('./config');
const FILE = path.join(DATA_DIR, 'autostatus-v2.json');
const num = j => String(j || '').split('@')[0].split(':')[0];
const bare = j => j ? num(j) + '@' + String(j).split('@')[1] : '';
const load = () => { try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return {}; } };

function get(n) {
    let old = {}; try { old = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'autoStatus.json'), 'utf8')); } catch { /* no old settings */ }
    return { view: !!old.enabled, like: !!(old.enabled && old.reactOn), emojis: ['💚'], ...load()[n] };
}
function set(n, patch) {
    const all = load(); all[n] = { ...get(n), ...patch };
    fs.mkdirSync(DATA_DIR, { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(all, null, 2));
    return all[n];
}

const seen = new Set(), queues = new WeakMap();
const wait = ms => new Promise(r => setTimeout(r, ms));

function handle(sock, m, pause = () => wait(1500 + Math.random() * 2500)) {
    const k = m?.key, me = num(sock?.user?.id);
    if (!me || k?.remoteJid !== 'status@broadcast' || k.fromMe || !k.participant) return;
    if (!m.message || m.message.protocolMessage || m.message.reactionMessage) return;   // deletes and reactions are not statuses
    if (Date.now() / 1000 - Number(m.messageTimestamp || Date.now() / 1000) > 86400) return;
    const tag = me + k.id; if (seen.has(tag)) return;
    const cfg = get(me); if (!cfg.view && !cfg.like) return;
    seen.add(tag); if (seen.size > 3000) seen.delete(seen.values().next().value);
    const next = (queues.get(sock) || Promise.resolve()).then(async () => {
        await pause();
        try {
            await sock.readMessages([k]);
            if (!cfg.like) return;
            const author = bare(k.participant);
            // recipients must use the same address type as the author (@lid or phone number)
            const phone = me + '@s.whatsapp.net', own = author.endsWith('@lid') && sock.user.lid ? bare(sock.user.lid) : phone;
            const text = cfg.emojis[Math.floor(Math.random() * cfg.emojis.length)] || '💚';
            await sock.sendMessage('status@broadcast', { react: { text, key: k } }, { statusJidList: [author, own] });
        } catch (e) { console.error('[autostatus]', e.message); }
    });
    queues.set(sock, next);
    return next;
}
module.exports = { get, set, handle, num };
