// 用電腦上的 Google Chrome（無視窗模式、每次全新的空白設定檔，不登入）做三件事：
//   node browser.mjs timetree <輸出.json> <月數>      打開 TimeTree 公開行事曆，收下頁面自己載入的活動資料
//   node browser.mjs shorts   <輸出.json>             打開 YouTube Shorts 清單，捲到底，記下標題與觀看次數
//   node browser.mjs check    <輸出.json> <網址> <截圖資料夾> 開本站三頁，回報 console 錯誤與畫面上的資料
// 只用 Node 內建功能，不需要安裝套件。
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync, existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const [mode, out, ...args] = process.argv.slice(2);

async function launch() {
  if (!existsSync(CHROME)) throw new Error(`找不到 Chrome：${CHROME}`);
  const profile = mkdtempSync(join(tmpdir(), 'hzme-update-'));
  const proc = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run',
    '--no-default-browser-check', '--mute-audio', '--lang=ja', '--accept-lang=ja', '--window-size=1280,900', 'about:blank'], { stdio: 'ignore' });
  const portFile = join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 100 && !existsSync(portFile); i++) await sleep(100);
  await sleep(100);
  const [port, path] = readFileSync(portFile, 'utf8').trim().split('\n');
  const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('連不上 Chrome')); });
  let n = 0;
  const waiting = new Map();
  const listeners = [];
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id) {
      const w = waiting.get(d.id);
      waiting.delete(d.id);
      if (d.error) w.no(new Error(d.error.message)); else w.ok(d.result);
    } else listeners.forEach((f) => f(d));
  };
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => {
    waiting.set(++n, { ok, no });
    ws.send(JSON.stringify({ id: n, method, params, sessionId }));
  });
  const page = async () => {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const s = (method, params) => send(method, params, sessionId);
    await Promise.all([s('Page.enable'), s('Runtime.enable'), s('Network.enable'), s('Log.enable')]);
    return {
      s,
      on: (method, f) => listeners.push((d) => d.sessionId === sessionId && d.method === method && f(d.params)),
      eval: async (expression) => {
        const r = await s('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
        if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
        return r.result.value;
      },
      close: () => send('Target.closeTarget', { targetId }),
    };
  };
  const close = async () => {
    const gone = new Promise((r) => proc.once('exit', r));
    try { await Promise.race([send('Browser.close'), sleep(2000)]); } catch { /* 已關閉 */ }
    if (proc.exitCode === null) { proc.kill(); await Promise.race([gone, sleep(3000)]); }
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  };
  return { page, close };
}

async function timetree(b, months) {
  const events = new Map();
  const loaded = [];
  const p = await b.page();
  const ids = new Map();
  p.on('Network.responseReceived', (e) => { if (/\/public_events\?/.test(e.response.url)) ids.set(e.requestId, e.response); });
  p.on('Network.loadingFinished', async (e) => {
    const res = ids.get(e.requestId);
    if (!res) return;
    const { body } = await p.s('Network.getResponseBody', { requestId: e.requestId });
    const d = JSON.parse(body);
    if (!d.public_events) return;
    d.public_events.forEach((x) => events.set(x.id, x));
    const from = Number(new URL(res.url).searchParams.get('from'));
    loaded.push({ from: new Date(from).toISOString().slice(0, 10), count: d.public_events.length, more: !!d.paging?.next });
  });
  await p.s('Page.navigate', { url: 'https://timetreeapp.com/public_calendars/hzme?view=monthly' });
  for (let i = 0; i < months; i++) {
    if (i) await p.eval(`document.querySelector('button[aria-label="翌月"]').click()`); // 按頁面上的「下個月」
    for (let t = 0; t < 60 && loaded.length <= i; t++) await sleep(250);
    if (loaded.length <= i) throw new Error(`第 ${i + 1} 個月的行程沒有載入（已讀到 ${loaded.length} 個月）`);
    await sleep(700);
  }
  return { loaded, events: [...events.values()] };
}

async function shorts(b) {
  const p = await b.page();
  await p.s('Page.navigate', { url: 'https://www.youtube.com/@HzMe-official/shorts?hl=ja' });
  const count = () => p.eval(`document.querySelectorAll('ytm-shorts-lockup-view-model').length`);
  for (let t = 0; t < 60 && !(await count()); t++) await sleep(250);
  let last = 0;
  for (let same = 0; same < 4;) {
    await p.eval('window.scrollTo(0, document.documentElement.scrollHeight)');
    await sleep(900);
    const c = await count();
    same = c === last ? same + 1 : 0;
    last = c;
  }
  return p.eval(`[...document.querySelectorAll('ytm-shorts-lockup-view-model')].map((el) => ({
    id: el.querySelector('a[href*="/shorts/"]')?.getAttribute('href').split('/shorts/')[1].slice(0, 11),
    lines: el.innerText.split('\\n').map((x) => x.trim()).filter(Boolean) }))`);
}

async function check(b, base, shots) {
  mkdirSync(shots, { recursive: true });
  const result = { url: base, errors: [], pages: [] };
  const origin = new URL(base).origin;
  for (const [width, height] of [[1280, 900], [390, 844]]) {
    const p = await b.page();
    let route = '';
    const err = (t) => result.errors.push(`${width}px #${route} ${t}`);
    p.on('Runtime.exceptionThrown', (e) => err(`程式錯誤：${e.exceptionDetails.exception?.description || e.exceptionDetails.text}`));
    p.on('Runtime.consoleAPICalled', (e) => { if (e.type === 'error') err(`console：${e.args.map((a) => a.value ?? a.description).join(' ')}`); });
    p.on('Log.entryAdded', ({ entry: e }) => { if (e.level === 'error') err(`${e.text} ${e.url || ''}`); });
    p.on('Network.loadingFailed', (e) => { if (!e.canceled && e.type !== 'Image') err(`載入失敗：${e.type} ${e.errorText}`); });
    await p.s('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 });
    await p.s('Network.setCacheDisabled', { cacheDisabled: true });
    for (route of ['home', 'sui', 'mv']) {
      await p.s('Page.navigate', { url: 'about:blank' });
      await p.s('Page.navigate', { url: `${base}#${route}` });
      for (let t = 0; t < 40; t++) {
        if (await p.eval(`document.readyState === 'complete' && location.origin === '${origin}'`)) break;
        await sleep(250);
      }
      await sleep(1200);
      if (route === 'sui') {
        // 捲到 IG 照片牆並掃過整排卡片，觸發全部延遲載入以驗證每一張 IG 照片比例
        await p.eval(`(async () => {
          const wall = document.getElementById('ig-wall');
          const row = document.getElementById('ig-row');
          if (!wall || wall.hidden || !row) return;
          wall.scrollIntoView({ behavior: 'instant', block: 'center' });
          const step = Math.max(300, row.clientWidth || 300);
          for (let x = 0; x <= row.scrollWidth; x += step) {
            row.scrollLeft = x;
            await new Promise((r) => setTimeout(r, 80));
          }
          row.scrollLeft = 0;
        })()`);
        for (let t = 0; t < 40; t++) {
          const settled = await p.eval(`(() => {
            const frames = [...document.querySelectorAll('.ig-frame')];
            if (!frames.length) return true;
            return frames.every((f) => f.classList.contains('is-ready') || f.classList.contains('is-failed'));
          })()`);
          if (settled) break;
          await sleep(250);
        }
        await sleep(250);
      }
      const info = await p.eval(`(() => {
        const q = (s) => document.querySelectorAll(s).length;
        const D = window.HZME_DATA;
        const igPhotos = [...document.querySelectorAll('.ig-photo')];
        const igDistorted = [];
        let igLoaded = 0;
        for (const img of igPhotos) {
          if (!img.complete || !(img.naturalWidth > 0) || !(img.naturalHeight > 0)) continue;
          const r = img.getBoundingClientRect();
          if (!(r.width > 0) || !(r.height > 0)) continue;
          igLoaded++;
          const natR = img.naturalWidth / img.naturalHeight;
          const renR = r.width / r.height;
          const diff = Math.abs(renR - natR) / natR;
          if (diff > 0.03) {
            igDistorted.push({
              code: img.closest('.ig-frame')?.dataset?.ig || '',
              nat: [img.naturalWidth, img.naturalHeight],
              ren: [Math.round(r.width), Math.round(r.height)],
              diff: +diff.toFixed(3),
            });
          }
        }
        const brokenEmbeds = [];
        for (const box of document.querySelectorAll('.ig-frame.is-embed.is-ready')) {
          const f = box.querySelector('iframe');
          const r = f ? f.getBoundingClientRect() : null;
          if (!r || r.width < 200 || r.height < 300) {
            brokenEmbeds.push({ code: box.dataset.ig || '', rect: r ? [Math.round(r.width), Math.round(r.height)] : null });
          }
        }
        return {
          title: document.title, shown: document.querySelector('.view-section.active')?.id || '',
          updated: document.getElementById('data-updated')?.textContent, dataUpdatedAt: D?.updatedAt,
          events: [...document.querySelectorAll('[id^="detail-ev-"]')].map((x) => x.id.slice(7)), dataEvents: D?.events.map((x) => x.id),
          shortCards: q('.short-card'), videoButtons: q('.video-btn'), dataVideos: D?.videos.length,
          brokenText: (document.body.innerText.match(/undefined|NaN|\\[object Object\\]/g) || []).length,
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          igCheck: {
            cards: q('.ig-card'),
            singleCards: q('.ig-frame[data-ig-kind="single"]'),
            carouselCards: q('.ig-frame[data-ig-kind="carousel"]'),
            singleIframes: q('.ig-frame[data-ig-kind="single"] iframe'),
            readyEmbeds: q('.ig-frame.is-embed.is-ready'),
            loaded: igLoaded,
            failed: q('.ig-frame.is-failed'),
            distorted: igDistorted,
            brokenEmbeds,
          },
        };
      })()`);
      if (route === 'sui') {
        await p.eval('window.scrollTo(0, 0)');
        await sleep(150);
      }
      const shot = await p.s('Page.captureScreenshot', { format: 'jpeg', quality: 70 });
      writeFileSync(join(shots, `${width}-${route}.jpg`), Buffer.from(shot.data, 'base64'));
      result.pages.push({ width, route, ...info });
    }
    await p.close();
  }
  return result;
}

const b = await launch();
const deadline = setTimeout(async () => { console.error('逾時（90 秒）'); await b.close(); process.exit(1); }, 90000);
try {
  const r = mode === 'timetree' ? await timetree(b, Number(args[0] || 3)) : mode === 'shorts' ? await shorts(b) : await check(b, args[0], args[1]);
  writeFileSync(out, JSON.stringify(r, null, 1));
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
} finally {
  clearTimeout(deadline);
  await b.close();
}
