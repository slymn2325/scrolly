# Scrolly — Chrome New Tab Extension (Manifest V3)

Every new Chrome tab displays **1 primary-source Scrolly micro-fact** with an interactive **Quick Guess slider** and a direct link to [scrolly.live](https://scrolly.live).

## Features

- **Manifest V3** (`chrome_url_overrides.newtab`) — lightweight HTML/CSS/JS with zero external runtime dependencies.
- **Interactive Quick Guess Slider** — masks the numeric spoiler until you lock in your estimate, then calculates accuracy and reveals the scientific explanation and primary source link.
- **Bilingual (TR / EN)** — switch instantly between Turkish and English; preference is persisted in `chrome.storage.local`.
- **Offline Resilient** — caches the latest `/api/facts` feed locally and includes a verified built-in fallback deck if you are offline.

## Local Installation (Developer Mode)

1. Open Chrome and navigate to `chrome://extensions`.
2. Toggle **Developer mode** on (top-right corner).
3. Click **Load unpacked** and select this `extensions/chrome-newtab/` directory.
4. Open a new tab (`Ctrl+T` / `Cmd+T`) to test the Scrolly New Tab card.

## Permissions

- `storage`: caches fetched Scrolly cards and remembers your TR/EN language choice locally.
- `host_permissions` (`https://scrolly.live/*`): fetches fresh micro-learning cards from `https://scrolly.live/api/facts`.
