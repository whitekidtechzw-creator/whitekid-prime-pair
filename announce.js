'use strict';
// After an update, each linked number gets one message in its own chat.
const fs = require('fs'), path = require('path');
const { DATA_DIR, config } = require('./config');
function attach(sock) {
    sock.ev.on('connection.update', async ({ connection }) => {
        if (connection !== 'open') return;
        try {
            const n = String(sock.user.id).split(':')[0].split('@')[0], file = path.join(DATA_DIR, 'version-' + n + '.txt');
            const now = config.VERSION + ' ' + String(require('./updater').status().sha || '').slice(0, 7);
            let before = ''; try { before = fs.readFileSync(file, 'utf8'); } catch { /* first run */ }
            if (before === now) return;
            fs.mkdirSync(DATA_DIR, { recursive: true }); fs.writeFileSync(file, now);
            if (before) await sock.sendMessage(n + '@s.whatsapp.net', { text: `🚀 *Bot updated*\nVersion: ${now}\nYou stay paired. Send .menu to see what is new.` });
        } catch (e) { console.error('[announce]', e.message); }
    });
}
module.exports = { attach };
