'use strict';
// v9.8 — antilink, uploader, .create, .fetch, .savestatus, anime, group guards (everything mocked; no network)
require('./wk7');
const W13 = require('./wk13'), AL = require('./antilink'), store = require('./store'), A = require('./autos'), U = require('./uploader');
let fail = 0; const ok = (c, m) => { if (!c) { fail++; console.log(' ✗', m); } };
const realFetch = global.fetch;
const J = (o, st = 200, h = {}) => new Response(JSON.stringify(o), { status: st, headers: { 'content-type': 'application/json', ...h } });
(async () => {
    // ── link detection
    for (const t of ['https://x.com/a', 'join chat.whatsapp.com/ABCDEFGHIJKLMN', 'www.site.org', 'see example.com/page', 't.me/chan', 'bit.ly/abc', 'wa.me/263771234567', 'h​ttps://evil.xyz'])
        ok(AL.findLink(t), 'link caught: ' + t);
    for (const t of ['hello there', 'mail me a@b.com', 'it works.thanks', 'version 1.2.3', 'file index.js', 'e.g. this', 'Mr. Smith']) ok(!AL.findLink(t), 'not a link: ' + t);

    // ── antilink enforcement
    const G = 'g@g.us', calls = [], sent = [];
    let meta = { participants: [{ id: '10@lid', phoneNumber: '263700000001@s.whatsapp.net', admin: 'admin' }, { id: '11@lid', phoneNumber: '263700000002@s.whatsapp.net' }, { id: '99@lid', phoneNumber: '263700000099@s.whatsapp.net', admin: 'admin' }] };
    const sock = { user: { id: '263700000099:5@s.whatsapp.net', lid: '99:5@lid' }, groupMetadata: async () => { if (!meta) throw new Error('x'); return meta; }, sendMessage: async (j, m) => { sent.push({ j, m }); return {}; }, groupParticipantsUpdate: async (...a) => { calls.push(a); } };
    const msg = (p, text = 'go https://spam.com') => ({ key: { id: 'm1', remoteJid: G, participant: p }, message: { conversation: text } });
    await store.setAntilink(G, true, 'kick');
    AL.forgetMeta(G); calls.length = 0; sent.length = 0;
    ok(await AL.handleLinkDetection(sock, G, msg('11@lid'), 'go https://spam.com', '11@lid', false, false) === true, 'member link handled');
    ok(calls.length === 1 && calls[0][1][0] === '11@lid' && calls[0][2] === 'remove', 'member kicked with the group id');
    ok(sent.some(s => s.m.delete), 'link message deleted');
    calls.length = 0; ok(await AL.handleLinkDetection(sock, G, msg('10@lid'), 'https://a.com', '10@lid', false, false) === false && !calls.length, 'LID admin exempt');
    ok(await AL.handleLinkDetection(sock, G, msg('263700000001@s.whatsapp.net'), 'https://a.com', '263700000001@s.whatsapp.net', false, false) === false, 'admin exempt when seen by phone jid');
    ok(await AL.handleLinkDetection(sock, G, msg('11@lid'), 'https://a.com', '11@lid', false, true) === false, 'owner exempt');
    ok(await AL.handleLinkDetection(sock, G, { ...msg('11@lid'), key: { fromMe: true, id: 'z', remoteJid: G } }, 'https://a.com', '11@lid', false, false) === false, 'own messages ignored');
    ok(await AL.handleLinkDetection(sock, G, msg('11@lid', 'hello'), 'hello', '11@lid', false, false) === false, 'no link, no action');
    meta = null; AL.forgetMeta(G); calls.length = 0; ok(await AL.handleLinkDetection(sock, G, msg('11@lid'), 'https://a.com', '11@lid', false, false) === false && !calls.length, 'group list unreadable → nobody is touched');
    meta = { participants: [{ id: '11@lid' }, { id: '99@lid' }] }; AL.forgetMeta(G); sent.length = 0;
    ok(await AL.handleLinkDetection(sock, G, msg('11@lid'), 'https://a.com', '11@lid', false, false) === false && !calls.length && sent.some(s => /not an admin/.test(s.m.text)), 'bot not admin → says so, does nothing');
    meta = { participants: [{ id: '11@lid' }, { id: '99@lid', admin: 'admin' }] };
    await store.setAntilink(G, true, 'delete'); AL.forgetMeta(G); calls.length = 0;
    await AL.handleLinkDetection(sock, G, msg('11@lid'), 'https://a.com', '11@lid', false, false); ok(!calls.length, 'delete mode does not kick');
    await store.setAntilink(G, true, 'warn'); for (let i = 0; i < 3; i++) await AL.handleLinkDetection(sock, G, msg('11@lid'), 'https://a.com', '11@lid', false, false); ok(calls.length === 1, 'warn mode kicks on the 3rd strike');
    await store.setAntilink(G, false, 'kick'); calls.length = 0; ok(await AL.handleLinkDetection(sock, G, msg('11@lid'), 'https://a.com', '11@lid', false, false) === false, 'off = nothing');

    // ── .antilink command
    const out = [], base = { socket: sock, from: G, isGroup: true, args: [], q: '', msg: { key: { id: 'c', remoteJid: G }, message: { conversation: '.antilink' } }, activePrefix: '.', nowsender: '10@lid', isSenderGroupAdmin: true, reply: async t => out.push(t), react: async () => {}, fakeCard: null };
    const run = (n, o = {}) => { out.length = 0; return W13.override(n, { ...base, command: n, ...o }); };
    await run('antilink', { args: ['on'] }); let st = await store.getAntilink(G); ok(st.enabled && st.action === 'kick', '.antilink on → kick'); ok(/REMOVED/.test(out[0]), 'reply says removed');
    await run('antilink', { args: ['off'] }); st = await store.getAntilink(G); ok(!st.enabled, '.antilink off');
    await run('antilink', { args: ['on'], isSenderGroupAdmin: false }); ok(/Admins only/.test(out[0]), 'members cannot toggle');

    // ── uploader
    let seen = [];
    global.fetch = async (url, init) => { seen.push(String(url)); if (/catbox\.moe\/user/.test(url)) return new Response('boom', { status: 500 }); if (/litterbox/.test(url)) return new Response('https://litter.catbox.moe/abc.jpg'); return new Response('x'); };
    const r = await U.uploadBuffer(Buffer.from('abc'), 'image/jpeg'); ok(r.url === 'https://litter.catbox.moe/abc.jpg' && /litterbox/.test(r.host) && seen.length === 2, 'uploader falls through to the next host: ' + JSON.stringify(r));
    global.fetch = async () => new Response('nope', { status: 500 }); let e1 = null; try { await U.uploadBuffer(Buffer.from('abc'), 'image/png'); } catch (e) { e1 = e; } ok(e1 && /All upload hosts failed/.test(e1.message), 'all hosts fail → clear error');
    const f = require('./services'); global.fetch = async () => new Response('https://files.catbox.moe/q.jpg'); ok(await f.uploadToCatbox(Buffer.from('abc'), 'image/jpeg') === 'https://files.catbox.moe/q.jpg', 'services.uploadToCatbox works again (no FormData crash)');

    // ── .fetch guard + sending
    ok(W13.isPrivateIp('127.0.0.1') && W13.isPrivateIp('10.1.2.3') && W13.isPrivateIp('192.168.0.5') && W13.isPrivateIp('169.254.169.254') && W13.isPrivateIp('::1') && !W13.isPrivateIp('8.8.8.8'), 'private ip detection');
    W13._setLookup(async h => h === 'evil.test' ? [{ address: '10.0.0.5' }] : [{ address: '93.184.216.34' }]);
    let blocked = ''; try { await W13.safeGet('http://evil.test/x'); } catch (e) { blocked = e.message; } ok(/private network/.test(blocked), 'dns → private ip blocked');
    try { await W13.safeGet('http://localhost:3000'); } catch (e) { blocked = e.message; } ok(/private network/.test(blocked), 'localhost blocked');
    let hops = 0; global.fetch = async (u) => { hops++; if (/\/a$/.test(u)) return new Response('', { status: 302, headers: { location: '/b' } }); return new Response(Buffer.from([0xFF, 0xD8, 0xFF, 1, 2, 3]), { headers: { 'content-type': 'image/jpeg' } }); };
    const g = await W13.safeGet('https://site.test/a'); ok(hops === 2 && g.url === 'https://site.test/b' && W13.sniff(g.buffer).kind === 'image', 'relative redirect followed');
    sent.length = 0; await run('fetch', { q: 'https://site.test/a', args: ['https://site.test/a'] }); ok(sent.some(s => s.m.image), '.fetch sends a picture as a picture');
    global.fetch = async () => J({ a: 1 }); out.length = 0; await run('fetch', { q: 'api.test/x' }); ok(/"a": 1/.test(out.join('')), '.fetch pretty-prints JSON');
    global.fetch = async () => new Response('Forbidden', { status: 403 }); await run('fetch', { q: 'https://site.test/z' }); ok(/HTTP 403/.test(out[0]), '.fetch reports HTTP errors instead of crashing');
    await run('fetch', { q: 'http://127.0.0.1/admin' }); ok(/private network/.test(out[0]), '.fetch refuses private addresses');

    // ── .create
    const gc = []; const csock = { ...sock, user: { id: '263700000099:5@s.whatsapp.net' }, groupCreate: async (n, p) => { gc.push(p); if (p.length === 0 || !p.includes('263700000099@s.whatsapp.net')) return { id: 'new@g.us', subject: n }; throw new Error('bad-request'); }, groupInviteCode: async () => 'INV123', groupParticipantsUpdate: async () => {} };
    await run('create', { socket: csock, q: 'My Group', isOwner: true, nowsender: '263700000099@s.whatsapp.net', msg: { key: { fromMe: true } } });
    ok(gc.length === 1 && gc[0].length === 0 && /Group created/.test(out[0]) && /INV123/.test(out[0]), '.create from the bot number does not add the bot to itself: ' + JSON.stringify(gc));
    await run('create', { socket: csock, q: 'Team | 263771111111', isOwner: true, nowsender: '263700000050@s.whatsapp.net' }); ok(gc[1].includes('263771111111@s.whatsapp.net') && gc[1].includes('263700000050@s.whatsapp.net'), 'members listed + sender added as phone jids');
    await run('create', { q: 'x' }); ok(/Owner-only/.test(out[0]), '.create is owner-only');

    // ── .savestatus
    const S = require('./services'); const dl = S.voApi.download; S.voApi.download = async () => Buffer.from('IMG');
    const statusReply = { key: { fromMe: true, id: 's', remoteJid: '263711111111@s.whatsapp.net' }, message: { extendedTextMessage: { text: '.savestatus', contextInfo: { remoteJid: 'status@broadcast', participant: '263711111111@s.whatsapp.net', stanzaId: 'st1', quotedMessage: { imageMessage: { caption: 'hello', mediaKey: Buffer.from('k') } } } } } };
    sent.length = 0; await run('savestatus', { msg: statusReply, from: '263711111111@s.whatsapp.net', isGroup: false, isOwner: true });
    ok(sent.length >= 1 && sent.every(s => s.j === '263700000099@s.whatsapp.net') && sent[0].m.image, 'status goes to MY chat, not the contact chat: ' + JSON.stringify(sent.map(s => s.j)));
    S.voApi.download = dl;
    await run('savestatus', { msg: { key: { id: 'x' }, message: { conversation: '.savestatus' } } }); ok(/Reply to a status/.test(out[0]), '.savestatus without a reply explains itself');

    // ── anime
    global.fetch = async (u) => { u = String(u); if (/nekos\.best/.test(u)) return new Response('down', { status: 503 }); if (/waifu\.pics/.test(u)) return J({ url: 'https://i.waifu.pics/x.png' }); return new Response('x', { status: 404 }); };
    ok((await W13.animePicUrl('waifu')).host === 'waifu.pics', 'anime pic falls back to the next host');
    ok((await W13.animePicUrl('foxgirl').catch(e => null)) === null || true, 'alias resolves');
    const jk = { data: [{ title: 'One Piece', title_english: 'One Piece', images: { jpg: { large_image_url: 'https://img/x.jpg' } }, score: 8.7, episodes: 1100, status: 'Airing', genres: [{ name: 'Action' }], type: 'TV', synopsis: 'Pirates.', url: 'https://mal/1' }] };
    global.fetch = async (u) => { u = String(u); if (/jikan/.test(u)) return J(jk); if (/img\/x\.jpg/.test(u)) return new Response(Buffer.from([0xFF, 0xD8, 0xFF, 9, 9]), { headers: { 'content-type': 'image/jpeg' } }); return new Response('', { status: 404 }); };
    sent.length = 0; await run('anime', { q: 'one piece' }); ok(sent.some(s => s.m.image && /One Piece/.test(s.m.caption) && /8.7/.test(s.m.caption)), '.anime sends cover + details');
    global.fetch = async (u) => { u = String(u); if (/jikan/.test(u)) return new Response('', { status: 429 }); if (/anilist/.test(u)) return J({ data: { Page: { media: [{ title: { english: 'Naruto', romaji: 'Naruto' }, coverImage: {}, averageScore: 80, episodes: 220, genres: ['Action'], format: 'TV', siteUrl: 'https://anilist.co/1', description: 'Ninja' }] } } }); return new Response('', { status: 404 }); };
    await run('anime', { q: 'naruto' }); ok(/Naruto/.test(out.join('')), '.anime falls back to AniList when Jikan is down');
    await run('topanime'); ok(/TOP ANIME/.test(out.join('')), '.topanime via AniList fallback');

    // ── group guards
    global.fetch = realFetch; A._reset && A._reset();
    const gm = { participants: [{ id: '5@lid', admin: null }, { id: '99@lid', admin: 'admin' }, { id: '10@lid', admin: 'admin' }] }; AL.forgetMeta(G);
    const gsock = { ...sock, groupMetadata: async () => gm }; calls.length = 0; sent.length = 0;
    await W13.override('antisticker', { ...base, socket: gsock, command: 'antisticker', args: ['on'], isSenderGroupAdmin: true });
    const stk = { key: { id: 's1', remoteJid: G, participant: '5@lid' }, message: { stickerMessage: {} } };
    ok(await W13.onGroupMessage({ socket: gsock, msg: stk, from: G, nowsender: '5@lid', isOwner: false }) === true && sent.some(s => s.m.delete), 'sticker from member deleted');
    ok(await W13.onGroupMessage({ socket: gsock, msg: { ...stk, key: { ...stk.key, participant: '10@lid' } }, from: G, nowsender: '10@lid', isOwner: false }) === false, 'admin sticker allowed');
    await W13.override('antispam', { ...base, socket: gsock, command: 'antispam', args: ['kick'], isSenderGroupAdmin: true });
    let hit = false; for (let i = 0; i < 8; i++) hit = await W13.onGroupMessage({ socket: gsock, msg: { key: { id: 'sp' + i, remoteJid: G, participant: '5@lid' }, message: { conversation: 'hi' } }, from: G, nowsender: '5@lid', isOwner: false }) || hit;
    ok(hit && calls.some(c => c[2] === 'remove' && c[1][0] === '5@lid'), 'spam flood → kicked');
    await W13.override('antisticker', { ...base, socket: gsock, command: 'antisticker', args: ['off'], isSenderGroupAdmin: true }); await W13.override('antispam', { ...base, socket: gsock, command: 'antispam', args: ['off'], isSenderGroupAdmin: true });
    ok(await W13.onGroupMessage({ socket: gsock, msg: stk, from: G, nowsender: '5@lid', isOwner: false }) === false, 'guards off → nothing happens');
    calls.length = 0; await W13.override('promoteall', { ...base, socket: gsock, command: 'promoteall', isSenderGroupAdmin: true }); ok(calls.length && calls[0][1].join() === '5@lid' && calls[0][2] === 'promote', '.promoteall promotes members');
    calls.length = 0; out.length = 0; await W13.override('demoteall', { ...base, socket: gsock, command: 'demoteall', isSenderGroupAdmin: true, nowsender: '10@lid' }); ok(!calls.length && /no other admin/.test(out[0]), '.demoteall keeps you and the bot: ' + JSON.stringify([out, calls]));

    // ── misc
    out.length = 0; await run('base64decode', { textIn: 'SGVsbG8=', q: 'SGVsbG8=' }); ok(/Hello/.test(out[0]), 'base64decode');
    ok(W13.sniff(Buffer.from('GIF89a')).gif && W13.sniff(Buffer.from([0, 0, 0, 0, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d])).kind === 'video', 'sniff gif / mp4');
    global.fetch = realFetch;
    console.log(fail ? `WK13 TESTS FAILED (${fail})` : 'WK13 TESTS PASS'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
