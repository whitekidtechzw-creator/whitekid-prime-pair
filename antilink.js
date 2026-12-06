'use strict';
/*
 * WHITEKID PRIME — ANTILINK (v9.8)
 * "Whoever sends a link in the group gets removed."
 *
 *   .antilink on            → delete the message AND remove the sender (default)
 *   .antilink kick|delete|warn → pick the action ("warn" = delete + warning, removed on the 3rd strike)
 *   .antilink off
 *
 * What changed in 9.8
 *  • `on` now kicks. Before it only deleted, so nobody was ever removed unless you typed `on kick`.
 *  • Admins are found by comparing every id WhatsApp may use (phone number, LID, alt number), so admins in
 *    LID-addressed groups are no longer mistaken for members. If the group list cannot be read the bot does nothing
 *    instead of guessing (a wrong guess would kick an admin).
 *  • The bot checks that it is an admin first, and says so once if it is not.
 *  • Plain domains (example.com/x), invite links, t.me, wa.me, discord.gg and shorteners are all caught.
 *  • The member is removed with the exact id the group uses for them.
 */
const { getAntilink } = require('./store');

const digits = s => String(s || '').split('@')[0].split(':')[0].replace(/\D/g, '');

// ───── group list (cached for a few seconds so busy groups do not hammer WhatsApp) ─────
const META = new Map();
async function groupMeta(sock, chatId, maxAge = 30000) {
    const hit = META.get(chatId);
    if (hit && Date.now() - hit.at < maxAge) return hit.meta;
    try {
        const meta = await sock.groupMetadata(chatId);
        if (!meta || !Array.isArray(meta.participants)) return null;
        META.set(chatId, { at: Date.now(), meta });
        if (META.size > 200) META.delete(META.keys().next().value);
        return meta;
    } catch { return null; }
}
const forgetMeta = chatId => META.delete(chatId);

/** every id a participant may be known by (phone jid, LID, alt number …) as plain digit strings */
function idsOf(p) {
    const out = new Set();
    for (const k of ['id', 'lid', 'jid', 'phoneNumber', 'pn', 'participant', 'user']) { const d = digits(p && p[k]); if (d) out.add(d); }
    return out;
}
/** the participant entry that matches any of the given jids/numbers, or null */
function findParticipant(meta, ...jids) {
    const want = jids.map(digits).filter(Boolean); if (!want.length || !meta) return null;
    return (meta.participants || []).find(p => { const have = idsOf(p); return want.some(w => have.has(w)); }) || null;
}
const isAdminP = p => !!p && (p.admin === 'admin' || p.admin === 'superadmin' || p.isAdmin === true || p.isSuperAdmin === true);
const botJids = sock => [sock && sock.user && sock.user.id, sock && sock.user && sock.user.lid, sock && sock.user && sock.user.jid].filter(Boolean);

// ───── what counts as a link ─────
const BARE_TLDS = 'com|net|org|io|me|co|xyz|app|info|link|gg|ly|tv|ru|site|online|club|top|vip|shop|store|live|dev|cc|to|biz|tk|ws|fun|icu|click|cloud|space|tech|page|xxx|porn|sex|bet';
const RE = {
    wag: /chat\.whatsapp\.com\/[A-Za-z0-9]{10,}/i,
    wac: /whatsapp\.com\/channel\/[A-Za-z0-9]{10,}|wa\.me\/channel\/[A-Za-z0-9]+/i,
    wame: /\bwa\.me\/\+?\d{5,}/i,
    tg: /\b(?:t|telegram)\.me\/[A-Za-z0-9_+]+/i,
    dc: /\bdiscord(?:app)?\.(?:gg|com\/invite)\/[A-Za-z0-9-]+/i,
    url: /(?:https?:\/\/|www\.)[^\s]+/i,
    bare: new RegExp(`(?<![@\\w.-])(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+(?:${BARE_TLDS})(?![a-z0-9-])(?:[\\/:?#][^\\s]*)?`, 'i')
};
const LABEL = { wag: 'WhatsApp group', wac: 'WhatsApp channel', wame: 'WhatsApp', tg: 'Telegram', dc: 'Discord', url: 'link', bare: 'link' };
/** → { type, label } for the first link found in the text, otherwise null */
function findLink(text) {
    const t = String(text || '').replace(/[​-‏⁠﻿]/g, '');   // zero-width characters used to dodge filters
    if (!t) return null;
    for (const k of ['wag', 'wac', 'wame', 'tg', 'dc', 'url', 'bare']) if (RE[k].test(t)) return { type: k, label: LABEL[k] };
    return null;
}
/** all the text of a message that could hold a link (caption, text, and the link preview WhatsApp attached) */
function textOf(message, body) {
    const m = (message && message.message) || {};
    const x = m.extendedTextMessage || {};
    return [body, x.text, x.matchedText, x.canonicalUrl].filter(Boolean).join('\n');
}

// ───── enforcement ─────
const strikes = new Map();                 // `${chat}|${user}` -> count (warn mode, kept in memory)
const noAdminNote = new Map();             // chat -> time of the last "make me admin" notice
const NOTE_EVERY = 10 * 60 * 1000;

/**
 * Called by the handler for every group text. Returns true when it acted on the message.
 * (isGroupAdmin is accepted for backwards compatibility but not trusted: admins are re-checked here.)
 */
async function handleLinkDetection(sock, chatId, message, userMessage, senderId, _isGroupAdmin, isOwner) {
    try {
        if (!String(chatId).endsWith('@g.us') || !message || !message.key || message.key.fromMe) return false;
        const al = await getAntilink(chatId); if (!al || !al.enabled || isOwner) return false;
        const hit = findLink(textOf(message, userMessage)); if (!hit) return false;
        const alt = message.key.participantPn || message.key.participantAlt || message.key.senderPn;
        const sender = senderId || message.key.participant;
        let meta = await groupMeta(sock, chatId); if (!meta) return false;                  // cannot tell who is an admin → do nothing
        let who = findParticipant(meta, sender, alt, message.key.participant);
        if (!who) { forgetMeta(chatId); meta = await groupMeta(sock, chatId, 0); who = findParticipant(meta, sender, alt, message.key.participant); }
        if (isAdminP(who)) return false;                                                    // admins may post links
        const me = findParticipant(meta, ...botJids(sock));
        if (!isAdminP(me)) {
            if (Date.now() - (noAdminNote.get(chatId) || 0) > NOTE_EVERY) { noAdminNote.set(chatId, Date.now()); try { await sock.sendMessage(chatId, { text: '⚠️ Antilink is ON but I am not an admin here, so I cannot delete links or remove anyone. Please make me an admin.' }); } catch { /* ignore */ } }
            return false;
        }
        const target = (who && who.id) || sender;                                           // the id this group uses for the person
        const mention = [target];
        const tag = '@' + digits(target);
        const action = ['kick', 'delete', 'warn'].includes(al.action) ? al.action : 'kick';
        try { await sock.sendMessage(chatId, { delete: message.key }); } catch (e) { console.error('[antilink delete]', e.message); }
        if (action === 'delete') { await sock.sendMessage(chatId, { text: `⚠️ ${tag}, ${hit.label} links are not allowed here.`, mentions: mention }); return true; }
        if (action === 'warn') {
            const key = chatId + '|' + digits(target), n = (strikes.get(key) || 0) + 1; strikes.set(key, n);
            if (n < 3) { await sock.sendMessage(chatId, { text: `⚠️ ${tag}, ${hit.label} links are not allowed. Warning ${n}/3.`, mentions: mention }); return true; }
            strikes.delete(key);
        }
        try {
            await sock.groupParticipantsUpdate(chatId, [target], 'remove');
            forgetMeta(chatId);
            await sock.sendMessage(chatId, { text: `🚫 ${tag} was removed for sending a ${hit.label} link.`, mentions: mention });
        } catch (e) {
            console.error('[antilink kick]', e.message);
            await sock.sendMessage(chatId, { text: `⚠️ I deleted the link from ${tag} but could not remove them (${e.message || 'WhatsApp refused'}).`, mentions: mention });
        }
        return true;
    } catch (e) { console.error('Antilink:', e); return false; }
}

module.exports = { handleLinkDetection, findLink, textOf, groupMeta, forgetMeta, findParticipant, isAdminP, idsOf, botJids, digits, strikes };
