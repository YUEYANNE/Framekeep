# Framekeep · Video downloads for X

Save MP4 videos you own or have permission to download on the X website, where platform rules allow it. Framekeep adds a download button to the player. Choose a resolution or save the highest available bitrate in one click. A green checkmark marks a previously completed download even after the file has moved.

[中文](README.md) · [Privacy policy](PRIVACY.md) · [Report an issue](https://github.com/YUEYANNE/Framekeep/issues) · [License](LICENSE)

![Resolution picker on an example video](docs/download.png)

## Install from source

1. [Download the source](https://github.com/YUEYANNE/Framekeep/archive/refs/heads/main.zip) and extract it to a permanent folder.
2. Open `chrome://extensions/` or `edge://extensions/` on desktop, enable Developer mode, and choose **Load unpacked**.
3. Select the **extension** directory containing `manifest.json`. No compilation or external packages are required.
4. Open Framekeep from the toolbar. Read the data disclosure and choose whether to enable video detection. After enabling it, refresh any X tabs that were already open. The interface is in Simplified Chinese.

The toolbar panel can search completed downloads, return to a post, and import or export JSON records. Export before switching profiles or installation methods. A new installation may have a different extension ID and separate storage. Backups are **unencrypted** and exclude video files and preferences.

## How it works

Once enabled, Framekeep processes post responses and player metadata locally on supported X and Twitter pages. If you ask for a download or a quality list and the media is missing, Framekeep may query X’s public embed service or temporarily open the original post in a background tab. Downloads use HTTPS MP4 files hosted on `video.twimg.com`. HLS-only streams, live broadcasts, and DRM protected content are unsupported.

On other regular websites the toolbar action uses temporary tab access to display the library and settings. Restricted browser pages use a native popup. Records and download settings are encrypted within the browser profile. Anyone using that unlocked profile can still view them. See the [privacy policy](PRIVACY.md) for data flows and deletion options.

Use this extension only where you have the necessary rights and platform permission. Framekeep cannot verify licenses on your behalf. Framekeep is independent of X, Google, and Microsoft.

## Build and test

With Node.js 22+ and Python 3.10+, run these commands from the repository root.

```sh
node --test
python scripts/package.py
```

The script verifies the ZIP contents and prints the SHA-256 checksum. The store package is written to `dist/`. When reporting an issue, omit personal links, user data, backups, and credentials.

Copyright © 2026 YUEYANNE. Licensed under [GPL-3.0-only](LICENSE), without warranty. Third-party videos and trademarks are outside this license.
