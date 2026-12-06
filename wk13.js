'use strict';
/*
 * WHITEKID PRIME v13 — FIXES + TOXIC-MD PORTS
 *
 * 1. OVERRIDES (fixed commands). These names already existed but were broken or fragile. The dispatcher in
 *    commands.js asks this file first (`WK13.override(command, ctx)`), so the fixed version wins over the old
 *    switch-case. If this file ever fails to load, the old code is still there as a fallback.
 *      .antilink                    on = delete + REMOVE the sender · kick | delete | warn · off
 *      .create / .newgroup          group creation that no longer tries to add the bot to its own group
 *      .fetch / .get                browser-like request, redirects, private-network guard, sends the right media type
 *      .url / .tourl / .catbox      uploads through five hosts (catbox, litterbox, uguu, tmpfiles, 0x0)
 *      .savestatus (+ aliases)      goes to YOUR chat when you reply to a status from your linked number
 *      .anime .topanime .currentanime .animechar   Jikan (MyAnimeList) with AniList as backup
 *      .waifu .neko .kitsune .husbando …           several image hosts, picture downloaded first, gifs → mp4
 *    (.vv / .sora are fixed inside services.js; their commands.js cases are unchanged.)
 *
 * 2. NEW COMMANDS ported or rebuilt from Toxic-MD (ESM bot, different framework → rewritten for this one):
 *      anime pics   .maid .miko .uniform .shinobu .megumin + 20 more · .randomanime
 *      downloads    .applemusic .bilibili .douyin .snackvideo .terabox .tikaudio .ttimg .npmdl
 *      tools        .base64decode .readqr .checkhost .subdomain .inspectweb .npminfo
 *      search       .robloxstalk
 *      group        .promoteall .demoteall .antisticker .antispam
 *      owner/info   .joingc .botstats
 *    Left out on purpose: eval / shell / run-code commands, nude editors, Heroku var editors, and anything that
 *    needs somebody else's private API key.
 */
const core = require('./wk7-core');
const { REG, CATS, category, U, clip, rnd } = core;
const { config } = require('./config');
const W8 = require('./wk8');
const { snd, jget, getBuf, mediaOf, deepUrls, kindOf, ff } = W8.H;
const S = require('./services');
const AL = require('./antilink');
const autos = require('./autos');
const store = require('./store');
const { uploadBuffer, UA } = require('./uploader');
const fs = require('fs'), path = require('path'), net = require('net'), dns = require('dns');
const enc = encodeURIComponent;
const digits = AL.digits;

// ───── every external endpoint this pack uses (also tested by .apicheck) ─────
const API = {
    NB: 'https://nekos.best/api/v2', WP: 'https://api.waifu.pics/sfw', NL: 'https://nekos.life/api/v2/img', WIM: 'https://api.waifu.im/search',
    JIKAN: 'https://api.jikan.moe/v4', ANILIST: 'https://graphql.anilist.co', TIKWM: 'https://www.tikwm.com/api/',
    NEXRAY: [config.NEXRAY_EU || 'https://api.nexray.eu.cc', config.NEXRAY_API || 'https://api.nexray.web.id'],
    NPM: 'https://registry.npmjs.org', NPMDL: 'https://api.npmjs.org/downloads/point/last-week', CRT: 'https://crt.sh', CHECKHOST: 'https://check-host.net',
    QR: 'https://api.qrserver.com/v1/read-qr-code/', ROBLOX_USERS: 'https://users.roblox.com/v1', ROBLOX_FRIENDS: 'https://friends.roblox.com/v1'
};
const PROBES = [
    ['nekos.best (anime pics)', `${API.NB}/neko`], ['waifu.pics', `${API.WP}/waifu`], ['nekos.life', `${API.NL}/neko`], ['waifu.im', `${API.WIM}?included_tags=waifu&is_nsfw=false`],
    ['jikan search', `${API.JIKAN}/anime?q=naruto&limit=1`], ['jikan top', `${API.JIKAN}/top/anime?limit=1`], ['jikan season', `${API.JIKAN}/seasons/now?limit=1`],
    ['anilist', API.ANILIST], ['tikwm', `${API.TIKWM}?url=https://www.tiktok.com/@tiktok/video/1`], ['npm registry', `${API.NPM}/axios/latest`],
    ['crt.sh', `${API.CRT}/?q=example.com&output=json`], ['check-host', API.CHECKHOST], ['qrserver read', `${API.QR}?fileurl=https://api.qrserver.com/v1/create-qr-code/?data=hi`],
    ['roblox users', `${API.ROBLOX_USERS}/users/1`], ['catbox', 'https://catbox.moe/'], ['litterbox', 'https://litterbox.catbox.moe/'], ['uguu', 'https://uguu.se/'],
    ['tmpfiles', 'https://tmpfiles.org/'], ['0x0.st', 'https://0x0.st/'], ['nexray douyin', `${API.NEXRAY[0]}/downloader/douyin?url=https://v.douyin.com/x`]
];

// ───── registries ─────
const CASES = new Set();
try { for (const m of fs.readFileSync(path.join(__dirname, 'commands.js'), 'utf8').matchAll(/case\s*'([^'\n]+)'\s*:/g)) CASES.add(m[1]); } catch { /* optional */ }
const OVR = new Map();            // command name -> fixed implementation (asked BEFORE the old switch-case)
const NAMES = new Set();          // names this pack adds to the menu
const tag = (id, icon, title) => { category(id, icon, title); CATS.get(id).tag = 'V13'; };
tag('tgrp', '🛡️', 'GROUP GUARDS'); tag('tdl', '📥', 'MORE DOWNLOADS'); tag('ttool', '🧰', 'MORE TOOLS'); tag('tsrch', '🔎', 'MORE SEARCH'); tag('tanim', '🌸', 'ANIME PICS'); tag('tgen', '⚙️', 'BOT INFO');
/** add NEW commands to the menu (a name that already exists anywhere is skipped, so nothing is ever listed twice) */
function def(cat, names, help, fn) {
    const arr = [].concat(names).filter(n => !REG.has(n) && !CASES.has(n) && !OVR.has(n));
    if (arr.length) { core.def(cat, arr, help, fn); arr.forEach(n => NAMES.add(n)); for (const n of arr) OVR.set(n, fn); }
}
/** replace an EXISTING command */
function over(names, fn) { for (const n of [].concat(names)) OVR.set(n, fn); }

const own = c => c.isOwner || c.isDevOverride;
const OWN_MSG = '🔐 Owner-only command.';
const canAdmin = c => c.isSenderGroupAdmin || c.isOwner || c.isDevOverride;
const onoff = a => { const v = String(a || '').toLowerCase(); if (['on', 'enable', 'true', '1', 'yes'].includes(v)) return true; if (['off', 'disable', 'false', '0', 'no'].includes(v)) return false; return null; };
const fmtBytes = n => { n = Number(n) || 0; if (n < 1024) return n + ' B'; const u = ['KB', 'MB', 'GB']; let i = -1; do { n /= 1024; i++; } while (n >= 1024 && i < 2); return n.toFixed(n < 10 ? 2 : 1) + ' ' + u[i]; };
const selfJid = sock => digits(sock && sock.user && sock.user.id) + '@s.whatsapp.net';

/** run a fixed/new command; errors become a short readable message instead of a crash */
async function override(cmd, ctx) {
    const fn = OVR.get(cmd); if (!fn) return false;
    const c = { ...ctx, command: cmd, p: ctx.activePrefix || '.', me: ctx.nowsender, textIn: ctx.q || ctx.quotedText || '' };
    try { await fn(c); }
    catch (err) {
        console.error('[WK13]', cmd, err && err.message);
        const net_ = /All sources failed|fetch failed|timeout|aborted|HTTP \d+|ENOTFOUND|ECONN/i.test((err && err.message) || '');
        await ctx.reply(net_ ? '⚠️ That service did not respond right now. Please try again in a minute.' : `⚠️ ${(err && err.message) || 'Something went wrong.'}`);
    }
    return true;
}

// ═════════════════════════════ HTTP with a private-network guard (.fetch .inspectweb .npmdl) ═════════════════════════════
let lookupAll = host => dns.promises.lookup(host, { all: true });
const _setLookup = fn => { lookupAll = fn; };
function isPrivateIp(ip) {
    if (net.isIPv4(ip)) { const [a, b] = ip.split('.').map(Number); return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224; }
    if (net.isIPv6(ip)) { const x = ip.toLowerCase(); if (x === '::' || x === '::1' || /^fe[89ab]/.test(x) || /^f[cd]/.test(x)) return true; const m4 = x.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/); return m4 ? isPrivateIp(m4[1]) : false; }
    return true;
}
async function assertPublic(urlStr) {
    let u; try { u = new URL(urlStr); } catch { throw new Error('that is not a valid link'); }
    if (!/^https?:$/.test(u.protocol)) throw new Error('only http and https links are allowed');
    const host = u.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    if (!host || host === 'localhost' || /\.(local|internal|localhost)$/.test(host)) throw new Error('that address is on a private network, so it is blocked');
    if (net.isIP(host)) { if (isPrivateIp(host)) throw new Error('that address is on a private network, so it is blocked'); return u; }
    let addrs; try { addrs = await lookupAll(host); } catch { throw new Error('could not find that website (' + host + ')'); }
    if (!addrs || !addrs.length || addrs.some(a => isPrivateIp(a.address))) throw new Error('that address is on a private network, so it is blocked');
    return u;
}
/** GET with manual redirects (each hop re-checked), size cap and timeout. → { status, headers, buffer, url } */
async function safeGet(input, opt = {}) {
    const max = opt.maxBytes || 64 * 1024 * 1024; let cur = /^[a-z][a-z0-9+.-]*:\/\//i.test(String(input).trim()) ? String(input).trim() : 'https://' + String(input).trim();
    for (let hop = 0; hop <= 8; hop++) {
        const u = await assertPublic(cur);
        const ac = new AbortController(), timer = setTimeout(() => ac.abort(), opt.timeout || 30000);
        try {
            const res = await fetch(u.href, { redirect: 'manual', signal: ac.signal, headers: { 'user-agent': UA, accept: '*/*', 'accept-language': 'en-US,en;q=0.9', ...(opt.headers || {}) } });
            if ([301, 302, 303, 307, 308].includes(res.status) && res.headers.get('location')) { cur = new URL(res.headers.get('location'), u.href).href; try { await res.arrayBuffer(); } catch { /* drain */ } continue; }
            const len = Number(res.headers.get('content-length') || 0); if (len > max) throw new Error(`the file is too big (${fmtBytes(len)}; limit ${fmtBytes(max)})`);
            const parts = []; let got = 0;
            if (res.body && typeof res.body.getReader === 'function') {
                const rd = res.body.getReader();
                for (;;) { const { done, value } = await rd.read(); if (done) break; got += value.length; if (got > max) { try { await rd.cancel(); } catch { /* */ } throw new Error(`the file is too big (limit ${fmtBytes(max)})`); } parts.push(Buffer.from(value)); }
            } else { const b = Buffer.from(await res.arrayBuffer()); if (b.length > max) throw new Error(`the file is too big (limit ${fmtBytes(max)})`); parts.push(b); }
            return { status: res.status, headers: res.headers, buffer: Buffer.concat(parts), url: u.href };
        } catch (e) { if (e && e.name === 'AbortError') throw new Error('the website took too long to answer'); throw e; }
        finally { clearTimeout(timer); }
    }
    throw new Error('too many redirects');
}
/** what a downloaded buffer is, from its first bytes (falls back to the Content-Type) */
function sniff(buf, contentType = '') {
    const b = buf || Buffer.alloc(0), ct = String(contentType).split(';')[0].trim().toLowerCase();
    if (b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF) return { kind: 'image', mime: 'image/jpeg', ext: 'jpg' };
    if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47) return { kind: 'image', mime: 'image/png', ext: 'png' };
    if (b.slice(0, 3).toString() === 'GIF') return { kind: 'image', mime: 'image/gif', ext: 'gif', gif: true };
    if (b.slice(0, 4).toString() === 'RIFF' && b.slice(8, 12).toString() === 'WEBP') return { kind: 'image', mime: 'image/webp', ext: 'webp', webp: true };
    if (b.slice(4, 8).toString() === 'ftyp') return /^(M4A|mp4a)/.test(b.slice(8, 12).toString()) ? { kind: 'audio', mime: 'audio/mp4', ext: 'm4a' } : { kind: 'video', mime: 'video/mp4', ext: 'mp4' };
    if (b[0] === 0x1A && b[1] === 0x45 && b[2] === 0xDF && b[3] === 0xA3) return { kind: 'video', mime: 'video/webm', ext: 'webm' };
    if (b.slice(0, 3).toString() === 'ID3' || (b[0] === 0xFF && (b[1] & 0xE0) === 0xE0)) return { kind: 'audio', mime: 'audio/mpeg', ext: 'mp3' };
    if (b.slice(0, 4).toString() === 'OggS') return { kind: 'audio', mime: 'audio/ogg; codecs=opus', ext: 'ogg' };
    if (b.slice(0, 4).toString() === '%PDF') return { kind: 'document', mime: 'application/pdf', ext: 'pdf' };
    if (b.slice(0, 2).toString() === 'PK') return { kind: 'document', mime: 'application/zip', ext: 'zip' };
    if (/^image\//.test(ct)) return { kind: 'image', mime: ct, ext: ct.split('/')[1] };
    if (/^video\//.test(ct)) return { kind: 'video', mime: ct, ext: ct.split('/')[1] };
    if (/^audio\//.test(ct)) return { kind: 'audio', mime: ct, ext: ct.split('/')[1] };
    return { kind: 'other', mime: ct || 'application/octet-stream', ext: 'bin' };
}
const fileNameOf = (headers, url) => {
    const cd = headers && headers.get && headers.get('content-disposition'); const m = cd && cd.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i);
    if (m) { try { return decodeURIComponent(m[1]).replace(/[\\/:*?"<>|]/g, '_'); } catch { /* fall through */ } }
    try { return decodeURIComponent(path.basename(new URL(url).pathname)) || 'file'; } catch { return 'file'; }
};

// ═════════════════════════════ media sending helper ═════════════════════════════
/** send a downloaded buffer as the right kind of WhatsApp message */
async function sendBuf(c, buf, info, caption = '', extra = {}) {
    const k = info.kind, o = { quoted: c.fakeCard || c.msg };
    if (k === 'image' && info.webp) return c.socket.sendMessage(c.from, { sticker: buf }, o);
    if (k === 'image' && info.gif) { try { const mp4 = await ff(['-movflags', 'faststart', '-pix_fmt', 'yuv420p', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2'], buf, 'gif', 'mp4'); return c.socket.sendMessage(c.from, { video: mp4, gifPlayback: true, caption, ...extra }, o); } catch { /* ffmpeg missing → plain image */ } }
    if (k === 'image') return c.socket.sendMessage(c.from, { image: buf, caption, ...extra }, o);
    if (k === 'video') return c.socket.sendMessage(c.from, { video: buf, mimetype: info.mime || 'video/mp4', caption, ...extra }, o);
    if (k === 'audio') return c.socket.sendMessage(c.from, { audio: buf, mimetype: info.mime || 'audio/mpeg', ptt: false, ...extra }, o);
    return c.socket.sendMessage(c.from, { document: buf, mimetype: info.mime || 'application/octet-stream', fileName: info.fileName || `file.${info.ext || 'bin'}`, caption, ...extra }, o);
}

// ═════════════════════════════ 1. .antilink ═════════════════════════════
over(['antilink'], async c => {
    if (!c.isGroup) return c.reply('⚠️ Groups only!');
    if (!canAdmin(c)) return c.reply('⚠️ Admins only!');
    const sub = String(c.args[0] || '').toLowerCase(), arg2 = String(c.args[1] || '').toLowerCase();
    const cur = await store.getAntilink(c.from);
    const set = async (en, action) => { await store.setAntilink(c.from, en, action); };
    const MODES = { kick: 'every link is deleted and the sender is REMOVED', delete: 'links are deleted and the sender is warned (nobody is removed)', warn: 'links are deleted; the 3rd warning removes the sender' };
    let mode = null;
    if (sub === 'on' || sub === 'enable') mode = ['kick', 'delete', 'warn'].includes(arg2) ? arg2 : 'kick';
    else if (['kick', 'delete', 'warn'].includes(sub)) mode = sub;
    if (sub === 'off' || sub === 'disable') { await set(false, cur.action || 'kick'); return c.reply('⚠️ Antilink is now OFF — links are allowed.'); }
    if (mode) {
        await set(true, mode);
        let note = ''; try { const meta = await AL.groupMeta(c.socket, c.from, 0); const me = AL.findParticipant(meta, ...AL.botJids(c.socket)); if (!AL.isAdminP(me)) note = '\n\n⚠️ I am not an admin in this group yet — make me an admin or I cannot delete links or remove anyone.'; } catch { /* ignore */ }
        return c.reply(`✅ Antilink is ON — ${MODES[mode]}.\nAdmins and owners may still post links.${note}`);
    }
    const act = ['kick', 'delete', 'warn'].includes(cur.action) ? cur.action : 'kick';
    return c.reply(`🚫 *Antilink:* ${cur.enabled ? 'ON' : 'OFF'}\nAction: ${act} — ${MODES[act]}\n\nUsage:\n${c.p}antilink on  (remove senders)\n${c.p}antilink kick | delete | warn\n${c.p}antilink off`);
});

// ═════════════════════════════ 2. .create ═════════════════════════════
over(['create', 'newgroup', 'newgc'], async c => {
    if (!own(c)) return c.reply(OWN_MSG);
    const [namePart, numsPart] = c.q.split('|').map(s => s.trim());
    if (!namePart) return c.reply(`${U(c.p, 'create My New Group')}\n\nAdd people too: ${c.p}create My Group | 263771234567, 263781234567`);
    const bot = digits(c.socket.user && c.socket.user.id);
    // phone-number JIDs only (a LID or the bot's own number makes WhatsApp refuse the request)
    const wanted = new Set();
    for (const n of String(numsPart || '').split(/[,\s]+/)) { const d = digits(n); if (d.length >= 7) wanted.add(d); }
    const alt = digits(c.msg && c.msg.key && (c.msg.key.participantPn || c.msg.key.senderPn || c.msg.key.participantAlt));
    const senderPn = /@s\.whatsapp\.net$/.test(String(c.nowsender || '')) ? digits(c.nowsender) : alt;
    if (senderPn) wanted.add(senderPn);
    wanted.delete(bot);
    const jids = [...wanted].map(d => d + '@s.whatsapp.net');
    const subject = namePart.slice(0, 100);
    let g, firstErr = null;
    try { g = await c.socket.groupCreate(subject, jids); }
    catch (e) { firstErr = e; if (jids.length) { try { g = await c.socket.groupCreate(subject, []); } catch (e2) { throw new Error(`WhatsApp refused to create the group (${e2.message || e.message}).`); } } else throw new Error(`WhatsApp refused to create the group (${e.message}).`); }
    let link = ''; try { link = 'https://chat.whatsapp.com/' + await c.socket.groupInviteCode(g.id); } catch { /* optional */ }
    let promoted = '';
    if (senderPn && senderPn !== bot) { try { await c.socket.groupParticipantsUpdate(g.id, [senderPn + '@s.whatsapp.net'], 'promote'); promoted = '\n👑 You are an admin.'; } catch { /* optional */ } }
    await c.reply(`✅ Group created: ${g.subject || subject}\n👥 Members added: ${jids.length && !firstErr ? jids.length : 0}${promoted}${link ? '\n🔗 ' + link : ''}${firstErr && jids.length ? '\n\nℹ️ I could not add the members you listed (they may have restricted who can add them) — share the link instead.' : ''}`);
});

// ═════════════════════════════ 3. .fetch / .get ═════════════════════════════
over(['fetch', 'get'], async c => {
    const raw = (c.q || '').trim();
    if (!raw) return c.reply(`${U(c.p, 'fetch <url>')}\n\nOpens any web link and sends back what is there: pictures, video, audio, files, JSON or the page text.`);
    await c.react('📡');
    const r = await safeGet(raw.split(/\s+/)[0], { maxBytes: 64 * 1024 * 1024 });
    const ct = (r.headers.get('content-type') || '').toLowerCase(), info = sniff(r.buffer, ct), name = fileNameOf(r.headers, r.url), head = `📡 ${r.status} · ${fmtBytes(r.buffer.length)}\n🔗 ${r.url.slice(0, 90)}`;
    if (info.kind !== 'other') { await sendBuf(c, r.buffer, { ...info, fileName: name }, head); return c.react('✅'); }
    const text = r.buffer.toString('utf8');
    const looksText = /text|json|xml|javascript|html|csv|svg/.test(ct) || !/[\u0000-\u0008\u000e-\u001f]/.test(text.slice(0, 2000));
    if (!looksText) { await sendBuf(c, r.buffer, { kind: 'document', mime: ct.split(';')[0] || 'application/octet-stream', fileName: name }, head); return c.react('✅'); }
    let shown = text, ext = /html/.test(ct) ? 'html' : /json/.test(ct) ? 'json' : /xml/.test(ct) ? 'xml' : 'txt';
    if (/json/.test(ct) || /^\s*[\[{]/.test(text)) { try { shown = JSON.stringify(JSON.parse(text), null, 2); ext = 'json'; } catch { /* keep raw */ } }
    if (r.status >= 400) return c.reply(`⚠️ The website answered HTTP ${r.status}.\n\n${clip(shown.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(), 600)}`);
    if (shown.length <= 3200) await c.reply(`${head}\n\n${shown}`);
    else await c.socket.sendMessage(c.from, { document: Buffer.from(shown), mimetype: ext === 'json' ? 'application/json' : ext === 'html' ? 'text/html' : 'text/plain', fileName: /\.\w{1,5}$/.test(name) ? name : `${name}.${ext}`, caption: head }, { quoted: c.fakeCard || c.msg });
    await c.react('✅');
});

// ═════════════════════════════ 4. .url / .tourl / .catbox ═════════════════════════════
over(['url', 'tourl', 'catbox'], async c => {
    await c.react('📤');
    const m = await mediaOf(c, ['image', 'video', 'audio', 'sticker', 'document']);
    if (!m) return c.reply(`⚠️ Reply to a picture, video, audio, sticker or document with ${c.p}${c.command} to get a link.`);
    const o = m.obj || {}, mime = m.mime || o.mimetype || 'application/octet-stream';
    await c.reply(`⏳ Uploading ${fmtBytes(m.buffer.length)}…`);
    const up = await uploadBuffer(m.buffer, mime, o.fileName || '');
    await c.reply(`📤 *Uploaded!*\n\n🔗 ${up.url}\n📁 ${fmtBytes(m.buffer.length)}\n🌐 ${up.host}${/litterbox|tmpfiles|uguu/.test(up.host) ? '\n⏳ This host keeps files for a limited time only.' : ''}`);
    await c.react('✅');
});

// ═════════════════════════════ 5. .savestatus ═════════════════════════════
over(['savestatus', 'savest', 'savesm', 'ssave', 'sv'], async c => {
    await c.react('💾');
    const ci = S.getContextInfo(c.msg.message) || {}, qm = ci.quotedMessage;
    if (!qm) return c.reply(`❗ Reply to a status (or any photo / video / voice note / text) with ${c.p}${c.command} to save it.\n\nOpen the status, swipe up to reply, and type the command.`);
    const me = selfJid(c.socket), fromStatus = ci.remoteJid === 'status@broadcast';
    // your own number linked to the bot: saved items go to YOUR chat — never into the contact's chat you are standing in
    const toSelf = fromStatus || String(c.args[0] || '').toLowerCase() === 'dm' || !!(c.msg.key && c.msg.key.fromMe);
    const dest = toSelf ? me : c.from, o = toSelf && c.from !== me ? undefined : { quoted: c.fakeCard || c.msg };
    const who = ci.participant ? '+' + digits(ci.participant) : '';
    const head = `💾 *Saved${fromStatus ? ' status' : ''}*${who ? '\n👤 ' + who : ''}`;
    const found = S.findMedia(qm);
    if (!found) {
        const t = S.findText(qm); if (!t) return c.reply('⚠️ That message has nothing to save (no photo, video, audio or text).');
        await c.socket.sendMessage(dest, { text: `${head}\n\n${t}` }, o); return c.react('✅');
    }
    const { kind, obj } = found;
    const buf = await S.voApi.download(obj, kind);
    if (!buf || !buf.length) throw new Error('the media is empty — the status may have expired');
    const cap = `${head}${obj.caption ? '\n\n' + obj.caption : ''}`;
    if (kind === 'image') await c.socket.sendMessage(dest, { image: buf, caption: cap }, o);
    else if (kind === 'video') await c.socket.sendMessage(dest, { video: buf, caption: cap, mimetype: obj.mimetype || 'video/mp4' }, o);
    else if (kind === 'audio') { await c.socket.sendMessage(dest, { audio: buf, mimetype: obj.mimetype || 'audio/ogg; codecs=opus', ptt: !!obj.ptt }, o); await c.socket.sendMessage(dest, { text: head }); }
    else if (kind === 'sticker') await c.socket.sendMessage(dest, { sticker: buf }, o);
    else await c.socket.sendMessage(dest, { document: buf, mimetype: obj.mimetype || 'application/octet-stream', fileName: obj.fileName || 'file_' + Date.now(), caption: cap }, o);
    await c.react('✅');
    if (toSelf && c.from !== me && !c.msg.key.fromMe) await c.reply('✅ Saved to your own chat.');
});

// ═════════════════════════════ 6. ANIME ═════════════════════════════
const UAH = { 'user-agent': UA };
const WP_OK = new Set('waifu neko shinobu megumin bully cuddle cry hug awoo kiss lick pat smug bonk yeet blush smile wave highfive handhold nom bite glomp slap kill kick happy wink poke dance cringe'.split(' '));
const NB_OK = new Set('neko kitsune waifu husbando baka bite blush bored cry cuddle dance facepalm feed handhold handshake happy highfive hug kick kiss laugh lurk nod nom nope pat peck poke pout punch run shoot shrug slap sleep smile smug stare think thumbsup tickle wave wink yawn yeet'.split(' '));
const NL_OK = new Set('neko waifu kiss hug pat smug slap cuddle poke feed tickle baka'.split(' '));
const WIM_TAG = { maid: 'maid', uniform: 'uniform', waifu: 'waifu', miko: 'waifu', megumin: 'waifu' };
const REMAP = { catgirl: 'neko', nekopic: 'neko', foxgirl: 'kitsune', animeguy: 'husbando', animemaid: 'maid', maidpic: 'maid', mikoanimegirl: 'miko', animeuniform: 'uniform', schoolgirl: 'uniform', shinobukocho: 'shinobu' };
/** a picture URL for an anime category, trying every host that knows it */
async function animePicUrl(cat) {
    const real = REMAP[cat] || cat, errs = [], tries = [];
    const wim = async () => { const d = await jget(`${API.WIM}?included_tags=${WIM_TAG[real]}&is_nsfw=false`, { timeout: 15000, headers: UAH }); const u = d && d.images && d.images[0] && d.images[0].url; if (!u) throw new Error('empty'); return u; };
    const nb = async () => { const d = await jget(`${API.NB}/${NB_OK.has(real) ? real : 'waifu'}`, { timeout: 15000, headers: UAH }); const u = d && d.results && d.results[0] && d.results[0].url; if (!u) throw new Error('empty'); return u; };
    const wp = async () => { const d = await jget(`${API.WP}/${WP_OK.has(real) ? real : 'waifu'}`, { timeout: 15000, headers: UAH }); if (!d || !d.url) throw new Error('empty'); return d.url; };
    const nl = async () => { const d = await jget(`${API.NL}/${NL_OK.has(real) ? real : 'waifu'}`, { timeout: 15000, headers: UAH }); if (!d || !d.url) throw new Error('empty'); return d.url; };
    if (WIM_TAG[real] && ['maid', 'uniform'].includes(real)) tries.push(['waifu.im', wim]);
    if (NB_OK.has(real)) tries.push(['nekos.best', nb]); if (WP_OK.has(real)) tries.push(['waifu.pics', wp]); if (NL_OK.has(real)) tries.push(['nekos.life', nl]);
    if (WIM_TAG[real] && !['maid', 'uniform'].includes(real)) tries.push(['waifu.im', wim]);
    if (!tries.length) tries.push(['waifu.pics', wp], ['nekos.best', nb]);   // unknown name → a waifu picture
    for (const [name, fn] of tries) { try { return { url: await fn(), host: name }; } catch (e) { errs.push(`${name}: ${e.message}`); } }
    throw new Error('No anime picture service answered — try again in a minute. (' + errs.join('; ') + ')');
}
const ANIME_PICS = { waifu: ['animegirl', 'waifupic'], neko: ['catgirl', 'nekopic'], kitsune: ['foxgirl'], husbando: ['animeguy'], maid: ['animemaid', 'maidpic'], miko: ['mikoanimegirl'], uniform: ['animeuniform', 'schoolgirl'], shinobu: [], megumin: [], bully: [], awoo: [], lick: [], bonk: [], yeet: [], glomp: [], highfive: [], handhold: [], nom: [], bite: [], kill: [], kick: [], cringe: [], poke: [], cuddle: [], megu: [] };
delete ANIME_PICS.megu;
const animePic = cat => async c => {
    await c.react('🌸');
    const { url, host } = await animePicUrl(cat);
    const buf = await getBuf(url, { timeout: 45000, headers: UAH }); const info = sniff(buf);
    if (info.kind === 'other') throw new Error('the picture service returned something that is not a picture');
    await sendBuf(c, buf, info.webp ? { ...info, webp: false, kind: 'image' } : info, `🌸 ${cat}`);
    await c.react('✅');
};
for (const [cat, al] of Object.entries(ANIME_PICS)) { const fn = animePic(cat); over([cat, ...al], fn); def('tanim', [cat, ...al], '', fn); }
// wk12's reaction gifs were sent as raw gif "videos", which WhatsApp cannot play → same commands, gif converted to mp4
try {
    const W12 = require('./wk12');
    for (const n of W12.NAMES) if (REG.get(n) && REG.get(n).cat === 'react' && W12.REACTS && W12.REACTS[n]) {
        over([n], async c => {
            const d = await jget(`${API.NB}/${n}`, { timeout: 15000, headers: UAH }); const r = d && d.results && d.results[0]; if (!r || !r.url) throw new Error('No gif came back — try again.');
            const buf = await getBuf(r.url, { timeout: 45000, headers: UAH }), info = sniff(buf);
            const t = (c.msg.message && (c.msg.message.extendedTextMessage || {}).contextInfo) || {}, target = (t.mentionedJid && t.mentionedJid[0]) || (t.quotedMessage && t.participant) || null, me = digits(c.nowsender);
            const text = target ? `@${me} ${W12.REACTS[n]} @${digits(target)}` : `@${me} ${W12.REACTS[n]} everyone`;
            await sendBuf(c, buf, info, text, { mentions: [c.nowsender, ...(target ? [target] : [])] });
        });
    }
} catch (e) { console.error('[wk13 reactions]', e.message); }

const clean = s => String(s || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
async function anilistQ(query, variables) {
    const r = await fetch(API.ANILIST, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json', ...UAH }, body: JSON.stringify({ query, variables }) });
    if (!r.ok) throw new Error('HTTP ' + r.status); const d = await r.json(); if (d.errors) throw new Error(d.errors[0].message); return d.data;
}
const ALQ_MEDIA = 'id title{romaji english} coverImage{extraLarge large} description(asHtml:false) episodes averageScore status genres format season seasonYear siteUrl';
const fromJikan = a => ({ title: a.title_english || a.title, jp: a.title, image: a.images && a.images.jpg && (a.images.jpg.large_image_url || a.images.jpg.image_url), score: a.score, episodes: a.episodes, status: a.status, genres: (a.genres || []).map(g => g.name).join(', '), type: a.type, year: a.year || (a.aired && a.aired.prop && a.aired.prop.from && a.aired.prop.from.year), synopsis: clean(a.synopsis), url: a.url, rank: a.rank });
const fromAni = a => ({ title: (a.title && (a.title.english || a.title.romaji)) || '?', jp: a.title && a.title.romaji, image: a.coverImage && (a.coverImage.extraLarge || a.coverImage.large), score: a.averageScore ? a.averageScore / 10 : null, episodes: a.episodes, status: a.status, genres: (a.genres || []).join(', '), type: a.format, year: a.seasonYear, synopsis: clean(a.description), url: a.siteUrl });
const animeCaption = (a, i) => `🐉 *${a.title}*${a.jp && a.jp !== a.title ? `\n_${a.jp}_` : ''}\n${a.score ? '⭐ ' + a.score : ''}${a.episodes ? ' · 📺 ' + a.episodes + ' eps' : ''}${a.type ? ' · ' + a.type : ''}${a.year ? ' · ' + a.year : ''}${a.status ? '\n📡 ' + a.status : ''}${a.genres ? '\n🎭 ' + a.genres : ''}${a.synopsis ? '\n\n' + clip(a.synopsis, 450) : ''}${a.url ? '\n\n🔗 ' + a.url : ''}`;
async function sendAnime(c, a, extra = '') {
    let img = null; if (a.image) { try { img = await getBuf(a.image, { timeout: 30000, headers: UAH }); } catch { /* text only */ } }
    if (img && sniff(img).kind === 'image') await c.socket.sendMessage(c.from, { image: img, caption: animeCaption(a) + extra }, { quoted: c.fakeCard || c.msg });
    else await c.reply(animeCaption(a) + extra);
}
async function animeSearch(q) {
    try { const d = await jget(`${API.JIKAN}/anime?q=${enc(q)}&limit=5&sfw=true&order_by=popularity`, { timeout: 20000, headers: UAH }); const l = (d && d.data || []).map(fromJikan); if (l.length) return l; } catch { /* AniList */ }
    const d = await anilistQ(`query($q:String){Page(perPage:5){media(search:$q,type:ANIME,isAdult:false,sort:SEARCH_MATCH){${ALQ_MEDIA}}}}`, { q });
    return ((d.Page && d.Page.media) || []).map(fromAni);
}
over(['anime', 'animesearch'], async c => {
    if (!c.q) return c.reply(U(c.p, 'anime one piece'));
    await c.react('🐉'); const list = await animeSearch(c.q); if (!list.length) return c.reply('⚠️ No anime found. Check the spelling.');
    const more = list.slice(1).map((a, i) => `${i + 2}. ${a.title}${a.score ? ' ⭐' + a.score : ''}`).join('\n');
    await sendAnime(c, list[0], more ? `\n\n*Other matches*\n${more}` : '');
});
const listCard = (title, rows) => `${title}\n\n${rows.map((a, i) => `${i + 1}. *${a.title}*${a.score ? ' ⭐' + a.score : ''}${a.episodes ? ' · ' + a.episodes + ' eps' : ''}${a.year ? ' · ' + a.year : ''}`).join('\n')}\n\nDetails: ${'.'}anime <name>`;
over(['topanime'], async c => {
    await c.react('🏆'); let rows = [];
    try { rows = ((await jget(`${API.JIKAN}/top/anime?limit=10&sfw=true`, { timeout: 20000, headers: UAH })).data || []).map(fromJikan); } catch { /* AniList */ }
    if (!rows.length) rows = ((await anilistQ(`query{Page(perPage:10){media(type:ANIME,isAdult:false,sort:SCORE_DESC){${ALQ_MEDIA}}}}`, {})).Page.media || []).map(fromAni);
    if (!rows.length) throw new Error('No ranking came back.'); await c.reply(listCard('🏆 *TOP ANIME*', rows).replace('.anime', c.p + 'anime'));
});
over(['currentanime'], async c => {
    await c.react('📺'); let rows = [];
    try { rows = ((await jget(`${API.JIKAN}/seasons/now?limit=10&sfw=true`, { timeout: 20000, headers: UAH })).data || []).map(fromJikan); } catch { /* AniList */ }
    if (!rows.length) rows = ((await anilistQ(`query{Page(perPage:10){media(type:ANIME,isAdult:false,status:RELEASING,sort:POPULARITY_DESC){${ALQ_MEDIA}}}}`, {})).Page.media || []).map(fromAni);
    if (!rows.length) throw new Error('No airing list came back.'); await c.reply(listCard('📺 *AIRING NOW*', rows).replace('.anime', c.p + 'anime'));
});
over(['animechar'], async c => {
    if (!c.q) return c.reply(U(c.p, 'animechar Luffy'));
    await c.react('👤'); let ch = null;
    try { const x = ((await jget(`${API.JIKAN}/characters?q=${enc(c.q)}&limit=1&order_by=favorites&sort=desc`, { timeout: 20000, headers: UAH })).data || [])[0]; if (x) ch = { name: x.name, kanji: x.name_kanji, image: x.images && x.images.jpg && x.images.jpg.image_url, about: clean(x.about), fav: x.favorites, url: x.url }; } catch { /* AniList */ }
    if (!ch) { const x = ((await anilistQ('query($q:String){Page(perPage:1){characters(search:$q){name{full native} image{large} description favourites siteUrl}}}', { q: c.q })).Page.characters || [])[0]; if (x) ch = { name: x.name.full, kanji: x.name.native, image: x.image && x.image.large, about: clean(x.description), fav: x.favourites, url: x.siteUrl }; }
    if (!ch) return c.reply('⚠️ No character found.');
    const cap = `👤 *${ch.name}*${ch.kanji ? ' (' + ch.kanji + ')' : ''}${ch.fav ? '\n❤️ ' + Number(ch.fav).toLocaleString('en-US') + ' favourites' : ''}${ch.about ? '\n\n' + clip(ch.about, 500) : ''}${ch.url ? '\n\n🔗 ' + ch.url : ''}`;
    let img = null; if (ch.image) { try { img = await getBuf(ch.image, { timeout: 30000, headers: UAH }); } catch { /* text only */ } }
    if (img && sniff(img).kind === 'image') await c.socket.sendMessage(c.from, { image: img, caption: cap }, { quoted: c.fakeCard || c.msg }); else await c.reply(cap);
});
def('tanim', ['randomanime', 'animerandom', 'ranime'], '', async c => {
    await c.react('🎲'); const page = rnd.int(1, 40);
    const d = await anilistQ(`query($p:Int){Page(page:$p,perPage:25){media(type:ANIME,isAdult:false,sort:POPULARITY_DESC){${ALQ_MEDIA}}}}`, { p: page });
    const l = (d.Page && d.Page.media) || []; if (!l.length) throw new Error('No anime came back.'); await sendAnime(c, fromAni(rnd.pick(l)));
});

// ═════════════════════════════ 7. NEW DOWNLOADERS ═════════════════════════════
const isUrl = s => /^https?:\/\/\S+$/i.test(String(s || '').trim());
async function nexrayDl(pathName, url) {
    const errs = [];
    for (const host of API.NEXRAY) {
        try {
            const d = await jget(`${host}${pathName}?url=${enc(url)}`, { timeout: 60000, headers: UAH });
            if (d && d.status === false) throw new Error(d.error || d.message || 'service said no');
            const links = deepUrls(d && (d.result || d.data || d)); if (links.length) return { links, raw: d };
            errs.push(host + ': no link');
        } catch (e) { errs.push(host + ': ' + e.message); }
    }
    throw new Error('Could not get that file — the link may be private or the service is busy. (' + errs[0] + ')');
}
const dlCmd = (names, pathName, host, label, icon) => def('tdl', names, `<${label} link>`, async c => {
    const u = (c.textIn || '').trim().split(/\s+/)[0];
    if (!isUrl(u) || !host.test(u)) return c.reply(`${U(c.p, `${names[0]} <${label} link>`)}\n\nSend a ${label} link.`);
    await c.react(icon); const { links, raw } = await nexrayDl(pathName, u);
    const pick = links.find(x => ['video', 'audio'].includes(kindOf(x))) || links.find(x => kindOf(x) === 'image') || links[0];
    const buf = await getBuf(pick, { timeout: 120000, headers: UAH }); if (buf.length > 95 * 1024 * 1024) throw new Error('That file is too big to send on WhatsApp.');
    const info = sniff(buf); const title = clip(String((raw.result && raw.result.title) || (raw.data && raw.data.title) || raw.title || label), 100);
    await sendBuf(c, buf, info.kind === 'other' ? { kind: kindOf(pick) === 'file' ? 'document' : kindOf(pick), mime: 'application/octet-stream', fileName: fileNameOf(null, pick) } : info, `${icon} ${title}`); await c.react('✅');
});
dlCmd(['douyin'], '/downloader/douyin', /douyin\.com|iesdouyin\.com/i, 'Douyin', '🎬');
dlCmd(['bilibili'], '/downloader/bilibili', /bilibili\.(com|tv)|b23\.tv/i, 'Bilibili', '📺');
dlCmd(['snackvideo', 'snack'], '/downloader/snackvideo', /snackvideo\.com|sck\.io/i, 'Snack Video', '🍿');
dlCmd(['terabox', 'tbox'], '/downloader/terabox', /terabox|1024tera|teraboxapp|4funbox|mirrobox|nephobox/i, 'Terabox', '📦');
dlCmd(['applemusic', 'applem'], '/downloader/applemusic', /music\.apple\.com/i, 'Apple Music', '🍎');
async function tikwm(url) { const d = await jget(`${API.TIKWM}?url=${enc(url)}&hd=1`, { timeout: 30000, headers: UAH }); if (!d || d.code !== 0 || !d.data) throw new Error((d && d.msg) || 'TikTok did not give that link back (private or removed?)'); return d.data; }
const TT = /tiktok\.com|vm\.tiktok|vt\.tiktok/i;
def('tdl', ['tikaudio', 'ttaudio', 'tiktokaudio', 'ttmp3'], '<tiktok link>', async c => {
    const u = (c.textIn || '').trim().split(/\s+/)[0]; if (!isUrl(u) || !TT.test(u)) return c.reply(U(c.p, 'tikaudio https://vt.tiktok.com/xxxx'));
    await c.react('🎵'); const d = await tikwm(u); const a = d.music || (d.music_info && d.music_info.play); if (!a) throw new Error('This TikTok has no audio to extract.');
    const buf = await getBuf(/^https?:/.test(a) ? a : 'https://www.tikwm.com' + a, { timeout: 60000, headers: UAH });
    await sendBuf(c, buf, { kind: 'audio', mime: 'audio/mpeg' }); await c.react('✅');
});
def('tdl', ['ttimg', 'tiktokimg', 'ttslide', 'ttphotos'], '<tiktok photo-post link>', async c => {
    const u = (c.textIn || '').trim().split(/\s+/)[0]; if (!isUrl(u) || !TT.test(u)) return c.reply(U(c.p, 'ttimg https://vt.tiktok.com/xxxx'));
    await c.react('🖼️'); const d = await tikwm(u); const imgs = (d.images || []).slice(0, 10); if (!imgs.length) throw new Error('That TikTok is a video, not a photo post. Use the video downloader.');
    let n = 0; for (const x of imgs) { try { const b = await getBuf(x, { timeout: 30000, headers: UAH }); await sendBuf(c, b, sniff(b).kind === 'image' ? sniff(b) : { kind: 'image', mime: 'image/jpeg' }, n === 0 ? `🖼️ ${clip(d.title || 'TikTok photos', 90)} (${imgs.length})` : ''); n++; } catch { /* skip one */ } }
    if (!n) throw new Error('Could not download the pictures.'); await c.react('✅');
});
def('tdl', ['npmdl', 'npmdownload'], '<package>[@version]', async c => {
    const spec = (c.textIn || '').trim().split(/\s+/)[0]; if (!spec) return c.reply(U(c.p, 'npmdl axios'));
    const m = spec.match(/^(@?[^@]+)(?:@(.+))?$/), name = m[1], ver = m[2] || 'latest';
    if (!/^(@[a-z0-9~-][a-z0-9._~-]*\/)?[a-z0-9~-][a-z0-9._~-]*$/i.test(name)) throw new Error('That is not a valid npm package name.');
    await c.react('📦'); const meta = await jget(`${API.NPM}/${name.replace('/', '%2F')}/${enc(ver)}`, { timeout: 20000, headers: UAH });
    if (!meta || !meta.dist || !meta.dist.tarball) throw new Error('Package or version not found.');
    const buf = await getBuf(meta.dist.tarball, { timeout: 90000, headers: UAH }); if (buf.length > 95 * 1024 * 1024) throw new Error('Package is too big to send.');
    await sendBuf(c, buf, { kind: 'document', mime: 'application/gzip', fileName: `${name.replace(/[@/]/g, '_')}-${meta.version}.tgz` }, `📦 ${meta.name}@${meta.version}\n${fmtBytes(buf.length)}`); await c.react('✅');
});

// ═════════════════════════════ 8. NEW TOOLS ═════════════════════════════
def('ttool', ['base64decode', 'unbase64', 'debase64', 'decode64', 'b64decode'], '<base64 text>  (or reply to it)', async c => {
    const t = (c.textIn || '').trim().replace(/\s+/g, ''); if (!t) return c.reply(U(c.p, 'base64decode SGVsbG8='));
    if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(t)) throw new Error('That does not look like base64.');
    const out = Buffer.from(t.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'); if (!out) throw new Error('Nothing came out — is it complete?');
    await c.reply(`🔓 *DECODED*\n\n${clip(out, 3000)}`);
});
def('ttool', ['readqr', 'qrdecode', 'scanqr'], '(reply to a QR picture)', async c => {
    const m = await mediaOf(c, ['image']); if (!m) return c.reply(`⚠️ Reply to a picture with a QR code using ${c.p}${c.command}.`);
    await c.react('🔍'); const fd = new FormData(); fd.append('file', new Blob([m.buffer], { type: m.mime || 'image/jpeg' }), 'qr.jpg');
    const r = await fetch(API.QR, { method: 'POST', body: fd, headers: UAH }); if (!r.ok) throw new Error('HTTP ' + r.status);
    const d = await r.json(); const sym = d && d[0] && d[0].symbol && d[0].symbol[0]; if (!sym || !sym.data) throw new Error((sym && sym.error) || 'No QR code found in that picture.');
    await c.reply(`🔍 *QR CONTENT*\n\n${clip(sym.data, 3000)}`);
});
const hostOf = s => { let t = String(s || '').trim().replace(/^[a-z]+:\/\//i, '').replace(/[/?#].*$/, '').toLowerCase(); return /^[a-z0-9.-]+\.[a-z]{2,}$/.test(t) ? t : null; };
def('ttool', ['subdomain', 'subdomains', 'subfinder'], '<domain>', async c => {
    const d = hostOf(c.textIn); if (!d) return c.reply(U(c.p, 'subdomain example.com'));
    await c.react('🔎'); const rows = await jget(`${API.CRT}/?q=${enc('%.' + d)}&output=json`, { timeout: 60000, headers: UAH });
    const set = new Set(); for (const r of Array.isArray(rows) ? rows : []) for (const n of String(r.name_value || '').split('\n')) { const h = n.trim().toLowerCase().replace(/^\*\./, ''); if (h && h.endsWith(d)) set.add(h); }
    const list = [...set].sort(); if (!list.length) return c.reply(`🔎 No subdomains found for ${d}.`);
    await c.reply(`🔎 *SUBDOMAINS OF ${d}* (${list.length})\n\n${list.slice(0, 40).map((x, i) => `${i + 1}. ${x}`).join('\n')}${list.length > 40 ? `\n…and ${list.length - 40} more` : ''}`);
});
def('ttool', ['checkhost', 'isup', 'downcheck'], '<website>', async c => {
    const h = hostOf(c.textIn); if (!h) return c.reply(U(c.p, 'checkhost example.com'));
    await c.react('📡'); const start = await jget(`${API.CHECKHOST}/check-http?host=${enc('https://' + h)}&max_nodes=4`, { timeout: 20000, headers: { ...UAH, accept: 'application/json' } });
    if (!start || !start.request_id) throw new Error('The checker did not accept that host.');
    let res = {}; for (let i = 0; i < 6; i++) { await new Promise(r => setTimeout(r, 2500)); res = await jget(`${API.CHECKHOST}/check-result/${start.request_id}`, { timeout: 20000, headers: { ...UAH, accept: 'application/json' } }); if (res && Object.values(res).every(v => v)) break; }
    const nodes = start.nodes || {}, lines = Object.entries(res || {}).map(([n, v]) => { const r = Array.isArray(v) && Array.isArray(v[0]) ? v[0] : null; const loc = (nodes[n] && nodes[n][1]) || n; return r ? (r[0] ? `🟢 ${loc} — ${r[3] || 'OK'} ${r[1] ? '(' + Number(r[1]).toFixed(2) + 's)' : ''}` : `🔴 ${loc} — ${r[2] || 'failed'}`) : `⏳ ${loc} — no answer yet`; });
    await c.reply(`📡 *CHECK-HOST: ${h}*\n\n${lines.join('\n') || 'No answer yet — try again.'}`);
});
def('ttool', ['inspectweb', 'webinfo', 'siteinfo'], '<website>', async c => {
    const raw = (c.textIn || '').trim().split(/\s+/)[0]; if (!raw) return c.reply(U(c.p, 'inspectweb example.com'));
    await c.react('🕵️'); const r = await safeGet(raw, { maxBytes: 4 * 1024 * 1024, timeout: 20000 }); const html = r.buffer.toString('utf8');
    const pick = re => { const m = html.match(re); return m ? clean(m[1]).slice(0, 200) : ''; };
    const count = re => (html.match(re) || []).length;
    await c.reply(`🕵️ *${r.url.slice(0, 80)}*\n\n📡 Status: ${r.status}\n🖥️ Server: ${r.headers.get('server') || '—'}\n📦 Type: ${(r.headers.get('content-type') || '—').split(';')[0]}\n📏 Size: ${fmtBytes(r.buffer.length)}\n\n🏷️ Title: ${pick(/<title[^>]*>([\s\S]*?)<\/title>/i) || '—'}\n📝 Description: ${pick(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i) || '—'}\n🔠 H1: ${pick(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || '—'}\n🔗 Links: ${count(/<a\s/gi)} · 🖼️ Images: ${count(/<img\s/gi)} · 📜 Scripts: ${count(/<script/gi)} · 🎨 Stylesheets: ${count(/rel=["']stylesheet/gi)}`);
});
def('ttool', ['npminfo', 'npmpackage', 'npmlookup'], '<package>', async c => {
    const name = (c.textIn || '').trim().split(/\s+/)[0]; if (!name) return c.reply(U(c.p, 'npminfo axios'));
    if (!/^(@[a-z0-9~-][a-z0-9._~-]*\/)?[a-z0-9~-][a-z0-9._~-]*$/i.test(name)) throw new Error('That is not a valid npm package name.');
    await c.react('📦'); const p = await jget(`${API.NPM}/${name.replace('/', '%2F')}/latest`, { timeout: 20000, headers: UAH }); if (!p || !p.name) throw new Error('Package not found.');
    let dl = ''; try { const d = await jget(`${API.NPMDL}/${name.replace('/', '%2F')}`, { timeout: 15000, headers: UAH }); if (d && d.downloads != null) dl = `\n📈 Weekly downloads: ${Number(d.downloads).toLocaleString('en-US')}`; } catch { /* optional */ }
    await c.reply(`📦 *${p.name}* v${p.version}\n\n${clip(p.description || '', 300)}\n\n👤 ${(p.author && (p.author.name || p.author)) || '—'}\n⚖️ ${typeof p.license === 'string' ? p.license : '—'}${dl}\n🔗 https://www.npmjs.com/package/${p.name}\n\n⬇️ ${c.p}npmdl ${p.name}`);
});

// ═════════════════════════════ 9. SEARCH ═════════════════════════════
def('tsrch', ['robloxstalk', 'roblox', 'robloxuser'], '<username>', async c => {
    const name = (c.textIn || '').trim().split(/\s+/)[0]; if (!name) return c.reply(U(c.p, 'robloxstalk Roblox'));
    await c.react('🎮');
    const r = await fetch(`${API.ROBLOX_USERS}/usernames/users`, { method: 'POST', headers: { 'content-type': 'application/json', ...UAH }, body: JSON.stringify({ usernames: [name], excludeBannedUsers: false }) });
    if (!r.ok) throw new Error('HTTP ' + r.status); const hit = ((await r.json()).data || [])[0]; if (!hit) return c.reply('⚠️ No Roblox user with that name.');
    const u = await jget(`${API.ROBLOX_USERS}/users/${hit.id}`, { timeout: 15000, headers: UAH });
    const cnt = async p => { try { const d = await jget(`${API.ROBLOX_FRIENDS}/users/${hit.id}/${p}/count`, { timeout: 10000, headers: UAH }); return d.count; } catch { return '—'; } };
    const [fr, fo] = await Promise.all([cnt('friends'), cnt('followers')]);
    const cap = `🎮 *${u.name}*${u.hasVerifiedBadge ? ' ✔️' : ''}\nDisplay: ${u.displayName}\n🆔 ${u.id}\n📅 Joined: ${String(u.created || '').slice(0, 10) || '—'}\n🚫 Banned: ${u.isBanned ? 'Yes' : 'No'}\n👥 Friends: ${fr} · Followers: ${fo}\n📝 ${clip(u.description || '—', 250)}\n\n🔗 https://www.roblox.com/users/${u.id}/profile`;
    let img = null; try { const t = await jget(`https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${u.id}&size=420x420&format=Png&isCircular=false`, { timeout: 15000, headers: UAH }); const iu = t && t.data && t.data[0] && t.data[0].imageUrl; if (iu) img = await getBuf(iu, { timeout: 20000 }); } catch { /* text only */ }
    if (img) await c.socket.sendMessage(c.from, { image: img, caption: cap }, { quoted: c.fakeCard || c.msg }); else await c.reply(cap);
});

// ═════════════════════════════ 10. GROUP: promoteall / demoteall / antisticker / antispam ═════════════════════════════
async function groupGuard(c, needBotAdmin = true) {
    if (!c.isGroup) { await c.reply('⚠️ Groups only!'); return null; }
    if (!canAdmin(c)) { await c.reply('⚠️ Admins only!'); return null; }
    const meta = await AL.groupMeta(c.socket, c.from, 0); if (!meta) { await c.reply('⚠️ I could not read this group right now. Try again.'); return null; }
    const me = AL.findParticipant(meta, ...AL.botJids(c.socket));
    if (needBotAdmin && !AL.isAdminP(me)) { await c.reply('⚠️ Make me a group admin first.'); return null; }
    return { meta, me };
}
const chunk = (a, n) => { const o = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; };
def('tgrp', ['promoteall', 'pall', 'makealladmin'], '(admin) — makes every member an admin', async c => {
    const g = await groupGuard(c); if (!g) return;
    const ids = g.meta.participants.filter(p => !AL.isAdminP(p)).map(p => p.id); if (!ids.length) return c.reply('ℹ️ Everyone here is already an admin.');
    let done = 0; for (const part of chunk(ids, 20)) { try { await c.socket.groupParticipantsUpdate(c.from, part, 'promote'); done += part.length; } catch (e) { console.error('[promoteall]', e.message); } }
    AL.forgetMeta(c.from); await c.reply(done ? `👑 Promoted ${done} member${done > 1 ? 's' : ''} to admin.` : '⚠️ WhatsApp did not accept the change.');
});
def('tgrp', ['demoteall', 'dall', 'removealladmin'], '(admin) — removes admin rights from every other admin', async c => {
    const g = await groupGuard(c); if (!g) return;
    const keep = new Set([...(config.OWNER_NUMBERS || []), ...autos.get().sudo, digits(c.nowsender), ...AL.botJids(c.socket).map(digits)].filter(Boolean));
    const ids = g.meta.participants.filter(p => p.admin === 'admin' && ![...AL.idsOf(p)].some(x => keep.has(x))).map(p => p.id);   // the group creator ("superadmin") cannot be demoted
    if (!ids.length) return c.reply('ℹ️ There is no other admin to demote.');
    let done = 0; for (const part of chunk(ids, 20)) { try { await c.socket.groupParticipantsUpdate(c.from, part, 'demote'); done += part.length; } catch (e) { console.error('[demoteall]', e.message); } }
    AL.forgetMeta(c.from); await c.reply(done ? `⬇️ Removed admin rights from ${done} member${done > 1 ? 's' : ''} (you, the owners and the group creator were kept).` : '⚠️ WhatsApp did not accept the change.');
});
const guardToggle = (kind, label, what, icon) => async c => {
    if (!c.isGroup) return c.reply('⚠️ Groups only!'); if (!canAdmin(c)) return c.reply('⚠️ Admins only!');
    const sub = String(c.args[0] || '').toLowerCase(), cur = autos.groupSetting(kind, c.from);
    const v = sub === 'kick' ? 'kick' : onoff(sub) === true ? 'delete' : onoff(sub) === false ? 'off' : null;
    if (!v) return c.reply(`${icon} *${label}:* ${cur ? (cur === 'kick' ? 'ON (removes the sender)' : 'ON (deletes it)') : 'OFF'}\n\n${what}\n\n${c.p}${c.command} on | kick | off`);
    autos.setGroupSetting(kind, c.from, v === 'off' ? null : v);
    let note = ''; if (v !== 'off') { const meta = await AL.groupMeta(c.socket, c.from, 0); if (!AL.isAdminP(AL.findParticipant(meta, ...AL.botJids(c.socket)))) note = '\n\n⚠️ I am not an admin here yet, so I cannot delete anything.'; }
    await c.reply(v === 'off' ? `${icon} ${label} is now OFF.` : `${icon} ${label} is ON${v === 'kick' ? ' — offenders are removed' : ''}. Admins and owners are never affected.${note}`);
};
def('tgrp', ['antisticker', 'nosticker', 'blocksticker'], 'on | kick | off — delete stickers sent by members', guardToggle('antisticker', 'Anti-sticker', 'Stickers sent by non-admins are deleted.', '🚫'));
def('tgrp', ['antispam', 'nospam', 'antiflood'], 'on | kick | off — stop message flooding', guardToggle('antispam', 'Anti-spam', `More than ${7} messages in ${8} seconds is treated as flooding: the messages are deleted.`, '🛑'));
const SPAM_LIMIT = 7, SPAM_WINDOW = 8000, spamLog = new Map();
/** called by the handler for every group message BEFORE it is read as a command (stickers have no text) */
async function onGroupMessage(x) {
    const { socket, msg, from, nowsender, isOwner } = x;
    if (!from || !from.endsWith('@g.us') || !msg || !msg.key || msg.key.fromMe || isOwner) return false;
    const stickerMode = autos.groupSetting('antisticker', from), spamMode = autos.groupSetting('antispam', from);
    const isSticker = !!(msg.message && msg.message.stickerMessage);
    if (!(isSticker && stickerMode) && !spamMode) return false;      // nothing switched on → no group lookup at all
    const meta = await AL.groupMeta(socket, from); if (!meta) return false;
    const alt = msg.key.participantPn || msg.key.participantAlt || msg.key.senderPn;
    const who = AL.findParticipant(meta, nowsender, alt, msg.key.participant); if (AL.isAdminP(who)) return false;
    if (!AL.isAdminP(AL.findParticipant(meta, ...AL.botJids(socket)))) return false;
    const target = (who && who.id) || nowsender, tag = '@' + digits(target);
    const kick = async why => { try { await socket.groupParticipantsUpdate(from, [target], 'remove'); AL.forgetMeta(from); await socket.sendMessage(from, { text: `🚫 ${tag} was removed ${why}.`, mentions: [target] }); } catch (e) { await socket.sendMessage(from, { text: `⚠️ I could not remove ${tag} (${e.message || 'WhatsApp refused'}).`, mentions: [target] }); } };
    if (isSticker && stickerMode) {
        try { await socket.sendMessage(from, { delete: msg.key }); } catch { /* ignore */ }
        if (stickerMode === 'kick') await kick('for sending a sticker'); else await socket.sendMessage(from, { text: `🚫 ${tag}, stickers are not allowed here.`, mentions: [target] });
        return true;
    }
    if (spamMode) {
        const k = from + '|' + digits(target), now = Date.now(), log = (spamLog.get(k) || []).filter(e => now - e.t < SPAM_WINDOW); log.push({ t: now, key: msg.key }); spamLog.set(k, log);
        if (spamLog.size > 500) spamLog.delete(spamLog.keys().next().value);
        if (log.length >= SPAM_LIMIT) {
            spamLog.delete(k); for (const e of log) { try { await socket.sendMessage(from, { delete: e.key }); } catch { /* ignore */ } }
            if (spamMode === 'kick') await kick('for flooding the chat'); else await socket.sendMessage(from, { text: `🛑 ${tag}, please slow down — flooding is not allowed here.`, mentions: [target] });
            return true;
        }
    }
    return false;
}

// ═════════════════════════════ 11. OWNER / INFO ═════════════════════════════
def('tgen', ['joingc', 'joingroup'], '<invite link>  (owner only)', async c => {
    if (!own(c)) return c.reply(OWN_MSG);
    const m = (c.textIn || '').match(/chat\.whatsapp\.com\/(?:invite\/)?([A-Za-z0-9_-]{10,})/); if (!m) return c.reply(U(c.p, 'joingc https://chat.whatsapp.com/XXXXXXXX'));
    await c.react('➕'); const id = await c.socket.groupAcceptInvite(m[1]); await c.reply(`✅ Joined the group${id ? ' (' + id + ')' : ''}.`);
});
def('tgen', ['botstats', 'stats', 'statistics'], '', async c => {
    const mem = process.memoryUsage(), up = process.uptime(), d = Math.floor(up / 86400), h = Math.floor(up % 86400 / 3600), mi = Math.floor(up % 3600 / 60);
    let total = '—'; try { total = await require('./helpers').totalcmds(); } catch { /* optional */ }
    await c.reply(`📊 *BOT STATS*\n\n⏱️ Uptime: ${d ? d + 'd ' : ''}${h}h ${mi}m\n💾 RAM: ${fmtBytes(mem.rss)} (heap ${fmtBytes(mem.heapUsed)})\n🟢 Node: ${process.version} · ${process.platform}\n📦 Commands: ${total}+ (${REG.size} in the packs)\n👥 Sessions: ${store.activeSockets ? store.activeSockets.size : '—'}\n🌐 Mode: ${store.isPublicMode() ? 'Public' : 'Private'}`);
});

module.exports = { override, isOverride: n => OVR.has(n), overrideNames: () => [...OVR.keys()], NAMES, API, PROBES, onGroupMessage, animePicUrl, safeGet, assertPublic, isPrivateIp, sniff, nexrayDl, ANIME_PICS, _setLookup };
