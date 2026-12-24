'use strict';
// Channel auto-like. Per linked number and off by default: each owner opts their own account in.
const fs = require('fs'), path = require('path');
const { DATA_DIR } = require('./config');
const FILE = path.join(DATA_DIR, 'autolike.json');
const done = new Set(), subscribed = new Map(), queues = new WeakMap(), timers = new Map();

const load = () => { try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return {}; } };
const me = s => String(s?.user?.id || '').split(':')[0].split('@')[0];
const get = n => ({ on: false, emoji: '❤️', channels: [], ...load()[n] });
function set(n, patch) {
    const all = load(); all[n] = { ...get(n), ...patch };
    fs.mkdirSync(DATA_DIR, { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(all, null, 2));
    return all[n];
}
const serverId = m => String(m?.newsletterServerId || m?.key?.server_id || m?.key?.serverId || (/^\d{1,9}$/.test(m?.key?.id || '') ? m.key.id : ''));

// one reaction at a time, spaced out, so WhatsApp does not flag the account
function like(sock, jid, id) {
    const tag = me(sock) + jid + id;
    if (!id || done.has(tag)) return;
    done.add(tag); if (done.size > 3000) done.delete(done.values().next().value);
    const run = async () => {
        await new Promise(r => setTimeout(r, 3000 + Math.random() * 5000));
        const c = get(me(sock));
        if (!c.on || !c.channels.includes(jid)) { done.delete(tag); return; }
        try { await sock.newsletterReactMessage(jid, id, c.emoji); console.log('[autolike]', c.emoji, jid, id); }
        catch (e) { done.delete(tag); console.error('[autolike]', e.message); }
    };
    queues.set(sock, (queues.get(sock) || Promise.resolve()).then(run));
}

// WhatsApp only pushes live channel posts to subscribers, and the subscription expires
async function subscribe(sock) {
    const c = get(me(sock));
    if (!c.on || typeof sock.subscribeNewsletterUpdates !== 'function') return;
    for (const jid of c.channels) { try { await sock.subscribeNewsletterUpdates(jid); subscribed.set(jid, Date.now()); } catch (e) { console.error('[autolike subscribe]', e.message); } }
}

function attach(sock) {
    sock.ev.on('messages.upsert', ({ messages }) => {
        const c = get(me(sock)); if (!c.on) return;
        for (const m of messages || []) { const jid = m.key?.remoteJid; if (c.channels.includes(jid)) like(sock, jid, serverId(m)); }
    });
    sock.ev.on('connection.update', ({ connection }) => {
        if (connection !== 'open' && connection !== 'close') return;
        clearInterval(timers.get(sock)); timers.delete(sock);
        if (connection !== 'open') return;
        subscribe(sock);
        const t = setInterval(() => subscribe(sock), 4 * 60 * 1000); if (t.unref) t.unref(); timers.set(sock, t);
    });
}

module.exports = { attach, get, set, like, subscribe, serverId, me };
