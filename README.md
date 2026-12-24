<div align="center">

<img src="assets/banner.svg" alt="Prime X: WhatsApp bot with web pairing" width="100%">

**Link your number once, then enjoy the new updates as they land.**

</div>

## 🔗 Pair your number
1. Open your bot’s web page.
2. Enter your number with the country code.
3. In WhatsApp, go to **Linked devices → Link a device → Link with phone number**.
4. Type the code. Send `.menu`.

## ✨ What’s new
| Feature | Commands |
|---|---|
| ❤️ Channel autolike | `.autolike add <link>` · `.autolike on` |
| 👀 Auto status view and like | `.autostatus on` · `.autostatus emoji 🔥 💯` |
| 👁️ View-once (experimental) | `.vv` · `.vvcheck` |
| 🎨 AI pictures | `.imagine` · `.portrait` · `.landscape` · `.avatarai` · `.variations` |
| 🎬 AI video | `.sora` · `.veo` |
| 🩺 Bot health | `.health` |
| 🚀 Auto update | New files on `main` install by themselves |
| 💅 New look | New cards, menu, images and pairing page |

## ⚙️ Run it
```bash
npm install
npm start
```

| Setting | Why |
|---|---|
| `DATA_DIR` | Folder on a persistent disk, so nobody has to pair again |
| `POLLINATIONS_API_KEY` | Better AI pictures, and AI video (uses credits) |
| `VV_ANDROID=true` | Needed to try view-once. Not for Business accounts |
| `AUTO_UPDATE=false` | Turns auto update off |
