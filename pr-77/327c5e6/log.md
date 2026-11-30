# PR #77 test log (327c5e6)

Issue #13: precache content and audio packs; request persistent storage.

## Commands
- `npm ci`: ok
- `npm run build`: ok (precache 14 entries, 20.52 KiB; no audio precached)
- `npm test`: 9 files / 48 tests passed, 0 failed

## Browser run
Chromium headless (Playwright), phone 390x844 and desktop 1280x800, deviceScaleFactor 2.
- "pr" = the PR build served by `vite preview`.
- "scratch" = a copy of the PR outside the worktree with a 1 s, 4407-byte placeholder mp3 at
  `content/audio/vocab/pfoertner.mp3` (the sample bundle references it but it isn't in the repo), rebuilt and served.

```

## phone 390x844
SW active: true
PR online settings: {"status":"Ready to work offline","persistence":"Not persistent: the browser may clear offline content and audio if the device runs low on space.","packsStatus":"Download a module’s audio to practise it offline.","packs":[{"label":"Ankommen","button":"No audio yet, Ankommen audio","ariaDisabled":"true","disabled":false}]}
persist API: {"persisted":false}
precache: {"probe-audio":[],"workbox-precache-v2-http://localhost:4177/":["/pwa-64x64.png","/pwa-512x512.png","/pwa-192x192.png","/maskable-icon-512x512.png","/index.html","/icon.svg","/favicon.ico","/apple-touch-icon-180x180.png","/content/packs.json","/content/bundle.json","/assets/workbox-window.prod.es5-Bd17z0YL.js","/assets/index-URSwrHx-.css","/assets/index-DqP9Mbrq.js","/manifest.webmanifest"]}
PR offline reload: title= Probe h1= Probe controlled= true
PR offline settings: {"status":"Offline: running from cache","persistence":"Not persistent: the browser may clear offline content and audio if the device runs low on space.","packsStatus":"Download a module’s audio to practise it offline.","packs":[{"label":"Ankommen","button":"No audio yet, Ankommen audio","ariaDisabled":"true","disabled":false}]}
PR offline content fetch: {"status":200,"version":1,"tracks":["Ankommen"],"packs":1}
controlled: true
scratch settings before: {"status":"Online","persistence":"Not persistent: the browser may clear offline content and audio if the device runs low on space.","packsStatus":"Download a module’s audio to practise it offline.","packs":[{"label":"Ankommen","button":"Download 4.4 kB, Ankommen audio","ariaDisabled":null,"disabled":false}]}
Tab presses to reach pack button: 1; focused name: Download 4.4 kB, Ankommen audio
after Enter: {"status":"Online","persistence":"Not persistent: the browser may clear offline content and audio if the device runs low on space.","packsStatus":"Download a module’s audio to practise it offline.","packs":[{"label":"Ankommen","button":"Downloaded (4.4 kB), Ankommen audio","ariaDisabled":"true","disabled":false}]}
focus retained on button: true
live region announcements: ["Downloading Ankommen audio, 4.4 kB","Ankommen audio downloaded"] role= status
audio cache: ["/content/audio/vocab/pfoertner.mp3"]
after re-activation: [{"label":"Ankommen","button":"Downloaded (4.4 kB), Ankommen audio","ariaDisabled":"true","disabled":false}] announcer: Ankommen audio downloaded
offline after download: {"status":"Offline: running from cache","persistence":"Not persistent: the browser may clear offline content and audio if the device runs low on space.","packsStatus":"Download a module’s audio to practise it offline.","packs":[{"label":"Ankommen","button":"Downloaded (4.4 kB), Ankommen audio","ariaDisabled":"true","disabled":false}]}
offline audio fetch: {"status":200,"bytes":4407}
offline range fetch: {"status":206,"bytes":100,"range":"bytes 0-99/4407"}
offline <audio> playback: {"duration":1,"currentTime":0.333165,"playing":true}
console errors (phone): []

## desktop 1280x800
SW active: true
PR online settings: {"status":"Ready to work offline","persistence":"Not persistent: the browser may clear offline content and audio if the device runs low on space.","packsStatus":"Download a module’s audio to practise it offline.","packs":[{"label":"Ankommen","button":"No audio yet, Ankommen audio","ariaDisabled":"true","disabled":false}]}
persist API: {"persisted":false}
precache: {"probe-audio":[],"workbox-precache-v2-http://localhost:4177/":["/pwa-64x64.png","/pwa-512x512.png","/pwa-192x192.png","/maskable-icon-512x512.png","/index.html","/icon.svg","/favicon.ico","/apple-touch-icon-180x180.png","/content/packs.json","/content/bundle.json","/assets/workbox-window.prod.es5-Bd17z0YL.js","/assets/index-URSwrHx-.css","/assets/index-DqP9Mbrq.js","/manifest.webmanifest"]}
PR offline reload: title= Probe h1= Probe controlled= true
PR offline settings: {"status":"Offline: running from cache","persistence":"Not persistent: the browser may clear offline content and audio if the device runs low on space.","packsStatus":"Download a module’s audio to practise it offline.","packs":[{"label":"Ankommen","button":"No audio yet, Ankommen audio","ariaDisabled":"true","disabled":false}]}
PR offline content fetch: {"status":200,"version":1,"tracks":["Ankommen"],"packs":1}
controlled: true
scratch settings before: {"status":"Online","persistence":"Not persistent: the browser may clear offline content and audio if the device runs low on space.","packsStatus":"Download a module’s audio to practise it offline.","packs":[{"label":"Ankommen","button":"Download 4.4 kB, Ankommen audio","ariaDisabled":null,"disabled":false}]}
Tab presses to reach pack button: 1; focused name: Download 4.4 kB, Ankommen audio
after Space: {"status":"Online","persistence":"Not persistent: the browser may clear offline content and audio if the device runs low on space.","packsStatus":"Download a module’s audio to practise it offline.","packs":[{"label":"Ankommen","button":"Downloaded (4.4 kB), Ankommen audio","ariaDisabled":"true","disabled":false}]}
focus retained on button: true
live region announcements: ["Downloading Ankommen audio, 4.4 kB","Ankommen audio downloaded"] role= status
audio cache: ["/content/audio/vocab/pfoertner.mp3"]
after re-activation: [{"label":"Ankommen","button":"Downloaded (4.4 kB), Ankommen audio","ariaDisabled":"true","disabled":false}] announcer: Ankommen audio downloaded
offline after download: {"status":"Offline: running from cache","persistence":"Not persistent: the browser may clear offline content and audio if the device runs low on space.","packsStatus":"Download a module’s audio to practise it offline.","packs":[{"label":"Ankommen","button":"Downloaded (4.4 kB), Ankommen audio","ariaDisabled":"true","disabled":false}]}
offline audio fetch: {"status":200,"bytes":4407}
offline range fetch: {"status":206,"bytes":100,"range":"bytes 0-99/4407"}
offline <audio> playback: {"duration":1,"currentTime":0.357981,"playing":true}
console errors (desktop): []```
