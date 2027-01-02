(function () {
  'use strict';

  const DATA = window.HZME_DATA;
  if (!DATA) return;

  const $ = (id) => document.getElementById(id);
  const esc = (v) =>
    String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // 資料裡的分類名稱前面帶表情符號，顯示時拿掉（data.js 不改）
  const plain = (v) => String(v == null ? '' : v).replace(/^\p{Extended_Pictographic}\uFE0F?\s*/u, '');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const SMOOTH = reduceMotion ? 'auto' : 'smooth';

  function setPressed(selector, activeEl) {
    document.querySelectorAll(selector).forEach((c) => {
      const on = c === activeEl;
      c.classList.toggle('active', on);
      c.setAttribute('aria-pressed', String(on));
    });
  }

  // =========================================================
  // 0. 手機換行
  //    中文可以在任何字之間換行，窄畫面會把「18:45–19:15」「22 項」「（代官山）」拆成兩行。
  //    只在手機寬度把這些片段包成 .nb（不可拆），文字內容不變；桌機不套用。
  // =========================================================
  const glueMq = window.matchMedia('(max-width: 640px)');
  const GLUE_RE = (() => {
    const time = String.raw`\d{1,2}:\d{2}`;
    const week = String.raw`(?:\s?[（(][一二三四五六日](?:・[一二三四五六日])?[)）])?`;
    const parts = [
      '三浦翠（Sui Miura）非官方應援站 ｜',
      String.raw`【\d+\/\d+】${time}[–-]${time}`, // 兩日場次
      String.raw`[（「『《〈【(][^（）「」『』《》〈〉【】()]{1,16}[）」』》〉】)]`, // 短括號
      String.raw`${time}(?:\s?[–〜-]\s?${time}|\s?頃?〜)?`,
      String.raw`\d{4}\/\d{1,2}\/\d{1,2}${week}(?:\s${time})?`,
      String.raw`\d{1,2}[./]\d{1,2}(?![\d/])${week}(?:\s${time})?(?:\s(?:截止|開賣))?`,
      String.raw`(?:[^\s¥（）／/、。，；]{1,7}\s?)?\+?¥[\d,]*\d`,
      String.raw`(?:OPEN|START)\s${time}`,
      String.raw`(?:\d{4}\s?)?年賀狀`,
      String.raw`(?:[剩第約共滿]\s?)?(?:\d[\d,.]*\s?(?:小節|cm|BPM|[項天支年月日場張枚字部回個萬秒分]))+`,
      String.raw`[@#]?[A-Za-z0-9]+(?:-[A-Za-z0-9]+)+`,
      String.raw`[A-G][b♭♯#]?[A-Za-z0-9]*\/[A-G][b♭♯#]?`, // 分數和弦
      String.raw`#[^\s#]{1,12}`,
      '[ァ-ヴー]{2,12}',
      '\\s・' // 分隔點不放在行首
    ];
    return new RegExp(`[（「『《〈【(]*(?:${parts.join('|')})[、。，．！？!?）」』》〉】)；：]*`, 'g');
  })();
  // 名稱與日文：連同單字一起保護
  const GLUE_WORDS = '.gantt-row-title, .slot-name, .tt-info-title, .event-title, .tt-venue, .gi-title, .short-title, .k-line-jp, .analysis-card-quote';
  // 逐項並列的說明：優先在「、」「／」後面換行
  const GLUE_PHRASES = '.time-note, .tt-price, .meta-item, .gi-info, #detail-section-label';
  // 一段最寬幾個全形字：窄欄和大字要短一點才放得下
  const glueMax = (el) => (el.closest('.site-footer') ? 20 : el.closest('.short-card') ? 9 : el.closest('.tt-slot, .slot-time') ? 10.2 : el.closest('.k-line-jp') ? 9 : 13);
  const GLUE_BLOCKS = '.short-title, .short-desc, .time-note, .gantt-row-title, .slot-name';
  const GLUE_SKIP = 'script, .nb, .btn, .badge, .chip, .k-chip, .nav-btn, .video-btn, .gantt-track, .gantt-days-grid, .gantt-lane-bar, .song-map-viewport, .milestone-strip, .chord-ribbon, .chord-stage, .sui-name-row, .mv-title';
  const glueWidth = (t) => [...t].reduce((n, ch) => n + (ch.charCodeAt(0) > 0x2e7f ? 1 : 0.58), 0);
  const jaWords = window.Intl && Intl.Segmenter ? new Intl.Segmenter('ja', { granularity: 'word' }) : null;

  // 把一段文字切成 [文字, 是否不可拆]
  function gluePieces(text, { words, max, tail }) {
    const out = [];
    const push = (t, nb) => { if (t) out.push([t, nb && glueWidth(t) <= max]); };
    const plain = (t) => {
      if (!words || !jaWords) {
        push(t, false);
        return;
      }
      for (const { segment } of jaWords.segment(t)) {
        const prev = out[out.length - 1];
        // 助詞、語尾和收尾標點跟著前一個詞；左括號跟著後一個詞
        const follows = /^(?:[ぁ-ゖー]+|[、。，．！？!?」』）》〉】…]+)$/.test(segment);
        const joins = prev && !/\s$/.test(prev[0]) && (follows || /[（「『《〈【(]$/.test(prev[0])) && glueWidth(prev[0] + segment) <= max - 1;
        if (joins) {
          prev[0] += segment;
          prev[1] = true;
        } else {
          push(segment, /\S/.test(segment));
          out[out.length - 1][2] = true; // 由單字組成，必要時可以從中間分開
        }
      }
    };
    let at = 0;
    GLUE_RE.lastIndex = 0;
    for (let m; (m = GLUE_RE.exec(text));) {
      if (glueWidth(m[0]) > max) { // 整段太長，改找裡面較短的片段
        GLUE_RE.lastIndex = m.index + 1;
        continue;
      }
      plain(text.slice(at, m.index));
      push(m[0], true);
      at = m.index + m[0].length;
    }
    plain(text.slice(at));
    if (!tail || glueWidth(text.trim()) <= 8) return out;

    const end = out[out.length - 1];
    if (end[1] && /^[（「『《〈【(]/.test(end[0])) return out; // 收在完整的括號，自成一行也清楚

    // 最後一行至少留四個字
    let cut = text.length;
    for (let need = 4; cut > 0 && need > 0;) {
      cut--;
      if (/[^\s、。，．！？!?）」』》〉】)…]/.test(text[cut])) need--;
    }
    while (cut > 0 && /[A-Za-z0-9]/.test(text[cut]) && /[A-Za-z0-9]/.test(text[cut - 1])) cut--;
    let i = 0;
    let len = 0;
    while (len + out[i][0].length <= cut) len += out[i++][0].length;
    const keep = out[i][1] ? 0 : cut - len;
    const last = text.slice(len + keep);
    if (glueWidth(last.trim()) > max + (max > 10 ? 4 : 0)) {
      if (!out[i][2] || cut === len) return out;
      return [...out.slice(0, i), [text.slice(len, cut), true], [text.slice(cut), true]];
    }
    return [...out.slice(0, i), ...(keep ? [[text.slice(len, len + keep), false]] : []), [last, true]];
  }

  function glue(root) {
    if (!glueMq.matches) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const jobs = [];
    while (walker.nextNode()) {
      const n = walker.currentNode;
      const el = n.parentElement;
      if (!n.data.trim() || el.closest(GLUE_SKIP)) continue;
      let block = el;
      while (/^(SPAN|A|B|STRONG|SMALL)$/.test(block.tagName) && !block.matches(GLUE_BLOCKS)) block = block.parentElement;
      if (block.querySelector('.nb, .ph, .ln')) continue; // 這一段處理過了
      jobs.push({ n, block, phrases: !!el.closest(GLUE_PHRASES), words: !!el.closest(GLUE_WORDS), max: glueMax(el) });
    }
    const PHRASE = /.+?(?:[、；，｜]|\s?[／/](?=\s)|／|$)/gs;
    const PHRASE_OR_PAREN = /（[^（）]{12,}）|.+?(?:[、；，｜]|\s?[／/](?=\s)|／|(?=（[^（）]{12,}）)|$)/gs;
    const TIME_NOTE = /^(\d{1,2}:\d{2}(?:\s*[–-]\s*\d{1,2}:\d{2}|〜)?)([（〈].*)$/s;
    const span = (cls, text = '') => Object.assign(document.createElement('span'), { className: cls, textContent: text });
    jobs.forEach(({ n, block, phrases, words, max }, i) => {
      const isTail = !jobs[i + 1] || jobs[i + 1].block !== block;
      const fill = (text, tail) => gluePieces(text, { words, max, tail }).map(([t, nb]) => (nb ? span('nb', t) : t));
      // 長括號自成一段（放得下就整段同一行），裡面再依標點分段
      const split = (text, re) => {
        const parts = text.match(re);
        if (parts.length === 1 && re !== PHRASE) return split(text, PHRASE);
        return parts.flatMap((p, k) => {
          const tail = isTail && k === parts.length - 1;
          if (parts.length === 1 || !p.trim()) return fill(p, tail);
          const [, lead, body, trail] = p.match(/^(\s*)(.*?)(\s*)$/s);
          const ph = span('ph');
          ph.append(...(/^（[^（）]{12,}）$/.test(body) ? split(body, PHRASE) : fill(body, tail)));
          return [lead, ph, trail];
        });
      };
      const run = (text) => (phrases ? split(text, PHRASE_OR_PAREN) : fill(text, isTail));
      const line = (text) => {
        const el = span('ln');
        el.append(...run(text));
        return el;
      };
      const noted = n.parentElement.closest('.meta-item') && n.data.match(TIME_NOTE);
      if (noted) n.replaceWith(span('nb', noted[1]), line(noted[2])); // 時間後面的括號備註另起一行
      else if (n.parentElement.matches('.gi-info')) { // 甘特圖重點：地點、時間、售票各一行
        n.replaceWith(...n.data.split('　').flatMap((t, k) => [...(k ? [span('ln-sep', '　')] : []), line(t)]));
      } else n.replaceWith(...run(n.data));
    });
  }

  function unglue(root) {
    root.querySelectorAll('.nb, .ph, .ln, .ln-sep').forEach((el) => el.replaceWith(...el.childNodes));
    root.normalize();
  }
  glueMq.addEventListener('change', () => (glueMq.matches ? glue : unglue)(document.body));

  // 讓非 <button> 的可點元素也能用鍵盤 Enter / 空白鍵操作
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const el = e.target;
    if (el.matches && el.matches('[role="button"][tabindex]')) {
      e.preventDefault();
      el.click();
    }
  });

  // =========================================================
  // 1. ROUTER & HEADER INIT
  //    #home / #sui / #mv / #mv/<影片ID>（舊網址 #live、#sales 仍可用）
  // =========================================================
  const PAGE_TITLES = {
    home: 'HzMe 行程・線上販售總覽',
    sui: '三浦翠專頁・Shorts 影廳',
    mv: '歌曲 MV・歌詞解析'
  };
  let currentRoute = 'home';

  function updateDocTitle() {
    let t = PAGE_TITLES[currentRoute];
    if (currentRoute === 'mv') t = `${videoTitle(currentVideo)}｜${t}`;
    document.title = `${t}｜HzMe 三浦翠非官方應援站`;
  }

  function mvHash() {
    return currentVideo.id === DATA.videos[0].id ? '#mv' : `#mv/${currentVideo.id}`;
  }

  function setRoute(rawRoute, pushHash = true) {
    let [route, sub] = String(rawRoute).split('/');
    if (route === 'live' || route === 'sales') {
      setFilter(route === 'sales' ? ['online-sales'] : ['live-solo', 'live-taiban']);
      route = 'home';
    }
    if (!PAGE_TITLES[route]) route = 'home';
    const leavingMv = currentRoute === 'mv' && route !== 'mv';
    currentRoute = route;

    document.querySelectorAll('.view-section').forEach((sec) => {
      sec.classList.toggle('active', sec.id === `view-${route}`);
    });
    document.querySelectorAll('.nav-btn').forEach((btn) => {
      const on = btn.dataset.route === route;
      btn.classList.toggle('active', on);
      if (on) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });

    if (route !== 'sui') closeShortModal();
    if (leavingMv) {
      stopDemo();
      pausePlayer();
    }
    if (route === 'mv' && sub) selectVideo(sub, { updateHash: false });

    const hash = route === 'mv' ? mvHash() : `#${route}`;
    if (pushHash && window.location.hash !== hash) history.pushState(null, '', hash);
    updateDocTitle();
    window.scrollTo({ top: 0, behavior: 'instant' });
    if (route === 'mv') revealVideoBtn('instant');
  }

  document.addEventListener('click', (e) => {
    const routeEl = e.target.closest('[data-route]');
    if (routeEl) {
      e.preventDefault();
      setRoute(routeEl.dataset.route);
    }
  });

  window.addEventListener('hashchange', () => {
    setRoute(window.location.hash.replace('#', '') || 'home', false);
  });

  // 頂端固定列的高度會隨寬度改變，量出來給捲動停點用
  const siteHeader = document.querySelector('.site-header');
  const syncHeaderHeight = () => document.documentElement.style.setProperty('--header-h', `${siteHeader.offsetHeight}px`);
  syncHeaderHeight();
  new ResizeObserver(syncHeaderHeight).observe(siteHeader);

  $('brand-avatar').src = DATA.group.avatar;
  $('data-updated').textContent = DATA.updatedAt;

  // =========================================================
  // 2. TIME：全站「今天」一律依日本時間即時計算
  // =========================================================
  const DAY_MS = 86400000;
  const HOUR_MS = 3600000;
  const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

  // 把時間點換成日本時間的 YYYY-MM-DD / HH:MM（日本沒有日光節約時間，固定 +9）
  const jstISO = (ms) => new Date(ms + 9 * HOUR_MS).toISOString();
  const jstDate = (ms) => jstISO(ms).slice(0, 10);
  const jstTime = (ms) => jstISO(ms).slice(11, 16);
  const ymdUTC = (ymd) => Date.parse(`${ymd}T00:00:00Z`);
  const diffDays = (a, b) => Math.round((ymdUTC(b) - ymdUTC(a)) / DAY_MS);
  const addDays = (ymd, n) => new Date(ymdUTC(ymd) + n * DAY_MS).toISOString().slice(0, 10);
  const mmdd = (ymd, sep = '/') => ymd.slice(5).replace('-', sep);
  const todayStr = () => jstDate(Date.now());

  // 每週固定節目：找出 now 之後（含播出中）的下一次播出
  function nextWeekly(w, now) {
    let d = jstDate(now);
    if (d < w.from) d = w.from;
    for (let i = 0; i < 8; i++, d = addDays(d, 1)) {
      if (new Date(ymdUTC(d)).getUTCDay() !== w.weekday) continue;
      const start = Date.parse(`${d}T${w.start}:00+09:00`);
      const end = Date.parse(`${d}T${w.end}:00+09:00`);
      if (now <= end) return { date: d, start, end };
    }
    return null;
  }

  // 由資料裡的起訖時間算出活動與售票狀態，不再寫死「今天／剩幾天」
  function eventState(ev, now = Date.now()) {
    const today = jstDate(now);
    if (ev.weekly) {
      const nx = nextWeekly(ev.weekly, now);
      const isToday = nx.date === today;
      return {
        phase: 'upcoming', isToday, start: nx.start, end: nx.end, sales: 'none', urgent: false,
        text: isToday ? `今晚 ${ev.weekly.start} 播出` : `下次 ${mmdd(nx.date)} ${ev.weekly.start}`
      };
    }
    const start = Date.parse(ev.startAt);
    const end = Date.parse(ev.endAt);
    const sStart = ev.salesStartAt ? Date.parse(ev.salesStartAt) : null;
    const sEnd = ev.salesEndAt ? Date.parse(ev.salesEndAt) : null;
    const ended = now > end;
    const phase = ended ? 'ended' : now >= start && !ev.timeTba ? 'ongoing' : 'upcoming';
    const isToday = !ended && jstDate(start) <= today && today <= jstDate(end) && !ev.isOnlineSales;

    let sales = 'none';
    if (sEnd) sales = now > sEnd ? 'closed' : sStart && now < sStart ? 'before' : 'open';

    let text = '';
    let urgent = false;
    if (ended) text = '已結束';
    else if (sales === 'before') text = `${mmdd(jstDate(sStart))} ${jstTime(sStart)} 開賣`;
    else if (sales === 'open') {
      const days = diffDays(today, jstDate(sEnd));
      const cut = ev.deadlineNote || `${mmdd(jstDate(sEnd))} ${jstTime(sEnd)} 截止`;
      text = days === 0 ? `今日截止｜${cut}` : `剩 ${days} 天｜${cut}`;
      urgent = days <= 1;
    } else if (sales === 'closed') text = ev.isOnlineSales ? '販售已截止' : '網路售票已截止';
    else text = isToday ? '今日舉行' : '現場販售';
    return { phase, isToday, start, end, sales, text, urgent };
  }

  // 把開頭的時間抽出來放大，其餘說明縮小；開頭不是時間就整段照原樣顯示
  // 桌機不跑 glue()，時間區間在這裡包成不可拆
  const keepTimes = (t) => (glueMq.matches ? t : t.replace(/(?:【[^】]+】)?\d{1,2}:\d{2}\s?[–〜-]\s?\d{1,2}:\d{2}/g, '<span class="nb">$&</span>'));
  function timeHtml(text) {
    const m = String(text).match(/^(\d{1,2}:\d{2}(?:\s*[–-]\s*\d{1,2}:\d{2}|〜)?)\s*(.*)$/s);
    if (!m) return `<span class="time-note${/尚未公布/.test(text) ? ' is-tba' : ''}">${keepTimes(text)}</span>`;
    return `<span class="time-main">${m[1]}</span>${m[2] ? `<span class="time-note">${keepTimes(m[2])}</span>` : ''}`;
  }

  // 票根上的日期：「12.26 (六)」拆成大數字和星期；日期區間較長，另外標記才能縮一級
  function dateHtml(ev) {
    const m = ev.dateLabel.match(/^([\d.–]+)\s*(\(.+\))?$/);
    const day = ev.isOnlineSales ? 'ONLINE' : ev.day;
    if (!m) return `<span class="tt-date-main is-text">${ev.dateLabel}</span><span class="tt-date-day">${day}</span>`;
    return `<span class="tt-date-main ${m[1].length > 5 ? 'is-long' : ''}">${m[1]}</span><span class="tt-date-day">${m[2] || ''} <span class="en">${day}</span></span>`;
  }

  // 「剩 5 天｜12/29 15:00 截止」拆成兩行：先看剩幾天，再看確切時間
  function stateHtml(text) {
    const [lead, ...rest] = text.split('｜');
    return `<b>${lead}</b>${rest.length ? `<small>${rest.join('｜')}</small>` : ''}`;
  }

  function sortedEvents(list) {
    const now = Date.now();
    return list
      .map((ev) => ({ ev, st: eventState(ev, now) }))
      .sort((a, b) => {
        const ae = a.st.phase === 'ended';
        const be = b.st.phase === 'ended';
        if (ae !== be) return ae ? 1 : -1;
        if (ae) return b.st.end - a.st.end;
        if (a.ev.isOnlineSales !== b.ev.isOnlineSales) return a.ev.isOnlineSales ? -1 : 1;
        return a.st.start - b.st.start;
      });
  }

  // =========================================================
  // 3. SCHEDULE HUB: SPOTLIGHT + SWIMLANE GANTT + LIST
  // =========================================================
  const TICKET_PHOTO = 'HDy-VholbWw/oar3'; // 《ノノノイズ》三浦翠ver. 這支影片裡睜眼的影格
  function renderSpotlight() {
    const all = sortedEvents(DATA.events);
    const live = all.filter(({ ev, st }) => !ev.isOnlineSales && !ev.weekly && st.phase !== 'ended');
    const todays = live.filter(({ st }) => st.isToday);
    const next = live.find(({ st }) => !st.isToday);
    const sales = all.filter(({ ev, st }) => ev.isOnlineSales && st.sales === 'open');
    const today = todayStr();
    const doneToday = all.some(({ ev, st }) => !ev.isOnlineSales && !ev.weekly && st.phase === 'ended' && ev.eventEnd === today);

    const row = (lane, strong, name, time, lead) => `
      <div class="slot-row lane-${lane} ${lead ? 'is-lead' : ''}">
        <span class="slot-label">${strong}</span>
        <span class="slot-name">${name}</span>
        ${time ? `<span class="slot-time">${timeHtml(time)}</span>` : ''}
      </div>`;
    const leadRows = [
      ...todays.map(({ ev }) => row(ev.lane, '今日', ev.shortName, ev.liveTime, true)),
      ...(next && !todays.length ? [row(next.ev.lane, `下一場 ${mmdd(jstDate(next.st.start))}`, next.ev.shortName, next.ev.liveTime, true)] : [])
    ];
    const sideRows = [
      ...(next && todays.length ? [row(next.ev.lane, `下一場 ${mmdd(jstDate(next.st.start))}`, next.ev.shortName, next.ev.liveTime, false)] : []),
      ...sales.map(({ ev, st }) => row(ev.lane, st.text.split('｜')[0], ev.shortName))
    ];
    const rows = [...leadRows, ...sideRows];
    // 同一家商店同時有好幾項在賣時，只放一顆按鈕連到商店首頁，免得出現好幾顆長得一樣的購買鈕
    const shops = new Map();
    sales.forEach(({ ev }) => {
      const host = new URL(ev.url).host;
      if (!shops.has(host)) shops.set(host, []);
      shops.get(host).push(ev);
    });
    const shopBtns = [...shops].map(([host, evs]) => {
      const one = evs.length === 1;
      const label = one ? evs[0].urlLabel : `前往 ${evs[0].shortName.split('：')[0]}`;
      return `<a class="btn btn-sm btn-online" href="${one ? evs[0].url : `https://${host}/`}" target="_blank" rel="noopener">${label} ↗</a>`;
    });
    const main = todays[0] || next;
    const status = todays.length ? '今天有 HzMe 的現場活動' : doneToday ? '今天的現場活動已結束' : next ? '今天沒有現場活動' : '目前沒有已公布的後續場次';
    $('today-spotlight').innerHTML = `
      <div class="spotlight-tag-row">
        <svg class="glyph ticket-num" role="img" aria-label="成員號碼 07"><use href="#g-07-line" /></svg>
        <span class="ticket-photo"><img src="https://i.ytimg.com/vi/${TICKET_PHOTO}.jpg" alt="三浦翠" width="1080" height="1920" /></span>
        <span class="ticket-day">TODAY ${mmdd(today, '.')}（${WEEKDAYS[new Date(ymdUTC(today)).getUTCDay()]}）<small>日本時間</small></span>
        ${rows.length ? `<span class="spotlight-title">${status}</span>` : ''}
      </div>
      <div class="spotlight-slots">
        <div class="slot-main">${leadRows.join('') || (rows.length ? '' : `<p class="slot-empty">${status}</p>`)}</div>
        <div class="slot-side">
          ${sideRows.join('')}
          <div class="spotlight-foot">
            ${main ? `<button class="btn btn-sm btn-primary" data-jump-id="${main.ev.id}">看${todays.length ? '今日' : '下一場'}詳情 ↓</button>` : ''}
            ${shopBtns.join('')}
          </div>
        </div>
      </div>
    `;
    glue($('today-spotlight'));
    const photo = $('today-spotlight').querySelector('.ticket-photo img');
    if (photo) {
      photo.addEventListener('error', () => { photo.hidden = true; }, { once: true });
      if (photo.complete && !photo.naturalWidth) photo.hidden = true;
    }
  }

  const activeLanes = new Set(); // 選了哪些分類（LANE_DEFS 的 key）；空的代表全部
  let onlyTimed = false; // 只看已公布出演時間
  let currentViewMode = 'timetable'; // 'timetable' | 'cards'
  let phoneGantt = false; // 手機一次只顯示一種畫面；true 時顯示甘特圖，否則顯示 currentViewMode
  const phoneMq = window.matchMedia('(max-width: 640px)');
  let currentGanttZoom = '2w'; // '2w' | 'all'
  let selectedGanttId = null;
  const collapsedGanttLanes = {};

  // 甘特圖的泳道，也是篩選分類；name 是全站統一的分類名稱，note 只在甘特圖標題補充
  const LANE_DEFS = [
    { key: 'online-sales', name: '線上販售', note: '（在家／海外可買）' },
    { key: 'remote-media', name: '線上廣播', note: '' },
    { key: 'venue-tokuten', name: '現場特典・物販', note: '（需到場）' },
    { key: 'live-solo', name: '單獨・生誕祭', note: '（含事務所祭）' },
    { key: 'live-taiban', name: '對盤・Fes', note: '（含サーキット）' }
  ];

  // 演出時間寫得出幾點就算已公布（只有開始時間也算）；販售、廣播與沒有演出的特典會不算
  function hasLiveTime(ev) {
    return !ev.isRemote && /\d{1,2}:\d{2}/.test(ev.liveTime);
  }

  function getFilteredEvents() {
    return DATA.events.filter((ev) => (!activeLanes.size || activeLanes.has(ev.lane)) && (!onlyTimed || hasLiveTime(ev)));
  }

  function renderFilterChips() {
    $('unified-filters').innerHTML = `
      <button class="chip" data-lane-filter="all">全部</button>
      ${LANE_DEFS.map((l) => `<button class="chip chip-lane lane-${l.key}" data-lane-filter="${l.key}"><span class="legend-swatch" aria-hidden="true"></span>${l.name}</button>`).join('')}
      <button class="chip chip-check" data-only-timed><span class="chip-tick" aria-hidden="true"></span>只看已公布出演時間</button>`;
  }

  function syncFilterChips() {
    const mark = (el, on) => {
      el.classList.toggle('active', on);
      el.setAttribute('aria-pressed', String(on));
    };
    document.querySelectorAll('[data-lane-filter]').forEach((el) => {
      const key = el.dataset.laneFilter;
      mark(el, key === 'all' ? !activeLanes.size : activeLanes.has(key));
    });
    mark(document.querySelector('[data-only-timed]'), onlyTimed);
  }

  function setFilter(lanes, timed = false) {
    activeLanes.clear();
    lanes.forEach((k) => activeLanes.add(k));
    onlyTimed = timed;
    syncFilterChips();
    renderUnifiedSchedule();
  }

  const emptyFilterHtml = () => `
    <div class="filter-empty">
      <p>沒有符合的活動。${onlyTimed ? '可以取消「只看已公布出演時間」，或改選其他分類。' : '可以改選其他分類。'}</p>
      <button class="btn btn-sm" data-clear-filter>看全部活動</button>
    </div>`;

  // 2 週檢視：前天起 16 天；全期：第一場到最後一場
  function ganttRange() {
    const today = todayStr();
    if (currentGanttZoom === '2w') return { start: addDays(today, -2), days: 16 };
    const dates = DATA.events.filter((e) => e.eventStart && !e.isOnlineSales).flatMap((e) => [e.eventStart, e.eventEnd]).sort();
    const start = addDays(dates[0] < today ? dates[0] : today, -1);
    const last = dates[dates.length - 1] > today ? dates[dates.length - 1] : today;
    return { start, days: diffDays(start, last) + 2 };
  }

  function syncGanttZoomLabels() {
    const t = todayStr();
    document.querySelector('[data-gzoom="2w"]').textContent = `近 2 週 (${mmdd(addDays(t, -2))}–${mmdd(addDays(t, 13))})`;
  }

  function buildGanttDays(startStr, totalDays) {
    const today = todayStr();
    return Array.from({ length: totalDays }, (_, idx) => {
      const ymd = addDays(startStr, idx);
      const dow = new Date(ymdUTC(ymd)).getUTCDay();
      return { idx, month: Number(ymd.slice(5, 7)), day: Number(ymd.slice(8)), dowLabel: WEEKDAYS[dow], isWeekend: dow === 0 || dow === 6, isToday: ymd === today };
    });
  }

  function getEventBadgeClass(ev) {
    if (ev.isOnlineSales) return 'badge-online';
    if (ev.lane === 'live-solo') return 'badge-mint';
    if (ev.lane === 'remote-media') return 'badge-violet';
    if (ev.lane === 'venue-tokuten') return 'badge-tokuten';
    return 'badge-blue';
  }

  function ganttBars(ev, startStr, totalDays) {
    const pct = (n) => `${((n / totalDays) * 100).toFixed(2)}%`;
    const clip = (a, b) => {
      const s = Math.max(0, diffDays(startStr, a));
      const e = Math.min(totalDays - 1, diffDays(startStr, b));
      return e >= s ? { s, e } : null;
    };
    let html = '';
    let inRange = false;
    // 色塊寬度等於實際天數；夠長才把文字放進去，否則寫在旁邊（靠右側時改放左邊，免得被裁掉）
    const dayBar = (s, e, kind, label) => {
      const bar = (inner) => `<div class="gantt-event-bar kind-${kind}" style="left:${pct(s)};width:${pct(e - s + 1)};">${inner}</div>`;
      if (e - s >= 4) return bar(label);
      const pos = totalDays - 1 - e < 3 ? `right:calc(${pct(totalDays - s)} + 5px)` : `left:calc(${pct(e + 1)} + 5px)`;
      return `${bar('')}<span class="gantt-bar-label" style="${pos};">${label}</span>`;
    };

    if (ev.weekly) {
      for (let i = 0; i < totalDays; i++) {
        const ymd = addDays(startStr, i);
        if (ymd < ev.weekly.from || new Date(ymdUTC(ymd)).getUTCDay() !== ev.weekly.weekday) continue;
        inRange = true;
        html += dayBar(i, i, 'media', ev.weekly.start);
      }
      return { html, inRange };
    }

    if (ev.salesStart && ev.salesEnd) {
      const c = clip(ev.salesStart, ev.salesEnd);
      if (c) html += `<div class="gantt-sales-bar ${ev.isOnlineSales ? 'is-online-window' : ''}" style="left:${pct(c.s)};width:${pct(c.e - c.s + 1)};"></div>`;
      const endIdx = diffDays(startStr, ev.salesEnd);
      if (endIdx >= 0 && endIdx < totalDays) {
        html += `<div class="gantt-deadline-dot" style="left:calc(${pct(endIdx + 0.85)} - 5.5px);"></div>`;
      }
    }
    const c = clip(ev.eventStart, ev.eventEnd);
    if (c) {
      inRange = true;
      const label = `${ev.ganttTag || ev.dateLabel}`;
      html += dayBar(c.s, c.e, ev.barKind || 'live', label);
    }
    return { html, inRange };
  }

  // 點開的那一列下面顯示的重點
  function ganttDetailHtml(ev, st) {
    return `
      <div class="gantt-inspector">
        <div>
          <span class="badge ${getEventBadgeClass(ev)}">${plain(ev.typeBadge)}</span> ${stateBadge(st)}
          <strong class="gi-title" >${ev.title}</strong>
          <div class="gi-info">會場 ${ev.venue}　演出 ${ev.liveTime}　售票 ${st.text}</div>
          <div class="gi-info">販售期間：${ev.salesWindow}</div>
        </div>
        <div class="tt-actions is-row">
          <button class="btn btn-sm" data-jump-id="${ev.id}">看下方詳情 ↓</button>
          ${eventActions(ev, st)}
        </div>
      </div>`;
  }

  function renderGanttChart(events) {
    const table = $('gantt-table');
    const isFull = currentGanttZoom === 'all';
    const { start: startStr, days: totalDays } = ganttRange();
    const days = buildGanttDays(startStr, totalDays);
    const todayIdx = diffDays(startStr, todayStr());
    const cellMin = isFull ? 30 : 42;
    // 左右兩欄的寬度由 CSS 決定（手機版沒有左右欄，日期格也較窄）
    table.style.setProperty('--days', totalDays);
    table.style.setProperty('--cell', `${cellMin}px`);
    const gridTemplate = `repeat(${totalDays}, minmax(0, 1fr))`;

    const headerCells = days
      .map((d) => `
      <div class="gantt-day-cell ${d.isWeekend ? 'is-weekend' : ''} ${d.isToday ? 'is-today' : ''}">
        <span class="g-month">${d.day === 1 || d.idx === 0 ? `${d.month}月` : d.dowLabel}</span>
        <span>${d.day}</span>
      </div>`)
      .join('');
    const bgCells = days
      .map((d) => `<div class="gantt-bg-cell ${d.isWeekend ? 'is-weekend' : ''} ${d.isToday ? 'is-today' : ''}"></div>`)
      .join('');

    let bodyHtml = '';
    let hiddenCount = 0;

    LANE_DEFS.forEach((lane) => {
      const rows = events
        .filter((e) => e.lane === lane.key)
        .map((ev) => ({ ev, st: eventState(ev), bars: ganttBars(ev, startStr, totalDays) }))
        .filter((r) => {
          if (!r.bars.inRange) hiddenCount++;
          return r.bars.inRange;
        })
        .sort((a, b) => a.st.start - b.st.start);
      if (!rows.length) return;

      const isCol = !!collapsedGanttLanes[lane.key];
      bodyHtml += `
        <div class="gantt-lane-bar lane-${lane.key}" data-toggle-lane="${lane.key}" role="button" tabindex="0" aria-expanded="${!isCol}">
          <span class="gantt-lane-title">${isCol ? '▸' : '▾'} ${lane.name}${lane.note}（${rows.length}）<span class="gantt-lane-hint">${isCol ? '點擊展開' : '點擊收合'}</span></span>
        </div>`;
      if (isCol) return;

      rows.forEach(({ ev, st, bars }) => {
        bodyHtml += `
          <div class="gantt-row ${ev.isOnlineSales ? 'row-online' : ''} ${st.phase === 'ended' ? 'is-ended' : ''} ${selectedGanttId === ev.id ? 'is-selected' : ''}" data-gantt-id="${ev.id}" role="button" tabindex="0" aria-expanded="${selectedGanttId === ev.id}" aria-label="${esc(ev.dateLabel)} ${esc(ev.title)}，${esc(st.text)}">
            <div class="gantt-label-col">
              <span class="gantt-row-title">${ev.shortName || ev.title}</span>
              <span class="gantt-row-sub">${ev.dateLabel}${st.isToday ? ' · <b>今天</b>' : ''}</span>
            </div>
            <div class="gantt-track" style="grid-template-columns: ${gridTemplate};">
              ${bgCells}
              ${bars.html}
            </div>
            <div class="gantt-deadline-col ${st.urgent ? 'is-urgent' : ''}"><span>${stateHtml(st.text)}</span></div>
          </div>${selectedGanttId === ev.id ? ganttDetailHtml(ev, st) : ''}`;
      });
    });

    if (hiddenCount && !isFull) {
      bodyHtml += `<div class="gantt-more"><button class="btn btn-sm" data-gantt-all>另有 ${hiddenCount} 項不在這 2 週內，切換全期總覽</button></div>`;
    }

    table.innerHTML = `
      <div class="gantt-header-row">
        <div class="gantt-label-col">
          <span>項目</span>
          <span class="gantt-today-label">TODAY ${mmdd(todayStr())}</span>
        </div>
        <div class="gantt-days-grid" style="grid-template-columns: ${gridTemplate};">${headerCells}</div>
        <div class="gantt-deadline-col">售票／截止</div>
      </div>
      ${bodyHtml || emptyFilterHtml()}
    `;
    glue(table);
  }

  // 購票鈕依狀態變化：可買 → 主按鈕；已截止／已結束 → 只留資訊連結
  function eventActions(ev, st) {
    const open = st.phase !== 'ended' && (st.sales === 'open' || st.sales === 'none');
    const cls = !open ? '' : ev.isOnlineSales ? 'btn-online' : 'btn-primary';
    const links = [{ url: ev.url, label: open ? ev.urlLabel : ev.weekly ? ev.urlLabel : '活動頁面' }, ...(st.phase === 'ended' ? [] : ev.links || [])];
    const btns = links.map((l, i) => `<a class="btn btn-sm ${i === 0 ? cls : ''}" href="${l.url}" target="_blank" rel="noopener">${l.label} ↗</a>`);
    if (st.phase !== 'ended' && !ev.isOnlineSales && !ev.weekly) {
      btns.push(`<button class="btn btn-sm" data-ics="${ev.id}">加入行事曆</button>`);
    }
    return btns.join('');
  }

  function stateBadge(st) {
    if (st.phase === 'ended') return '<span class="badge badge-ended">已結束</span>';
    if (st.isToday) return '<span class="badge badge-today">今天</span>';
    return '';
  }

  function renderUnifiedSchedule() {
    const list = sortedEvents(getFilteredEvents());
    const activeCount = list.filter(({ st }) => st.phase !== 'ended').length;
    const endedCount = list.length - activeCount;
    renderGanttChart(list.map((x) => x.ev));

    const picked = LANE_DEFS.filter((l) => activeLanes.has(l.key)).map((l) => l.name);
    $('detail-section-label').textContent =
      `${picked.join('＋') || '行程與線上販售'}${onlyTimed ? '・已公布出演時間' : ''}（進行中／即將到來 ${activeCount} 項${endedCount ? `，已結束 ${endedCount} 項` : ''}）`;

    const guideLanes = ['online-sales', 'remote-media', 'venue-tokuten'];
    $('sales-guide-strip').style.display = !onlyTimed && (!activeLanes.size || guideLanes.some((k) => activeLanes.has(k))) ? '' : 'none';

    const isTable = currentViewMode === 'timetable';
    $('unified-timetable-wrap').style.display = isTable ? 'block' : 'none';
    $('unified-cards-grid').style.display = isTable ? 'none' : 'grid';
    // 只保留一份清單，避免兩種檢視出現重複的元素 ID
    (isTable ? $('unified-cards-grid') : $('unified-timetable-list')).innerHTML = '';

    const divider = '<div class="ended-divider">以下活動已結束</div>';
    const withDivider = (render) =>
      list.map((x, i) => `${x.st.phase === 'ended' && (i === 0 || list[i - 1].st.phase !== 'ended') ? divider : ''}${render(x)}`).join('') ||
      emptyFilterHtml();

    if (isTable) {
      $('unified-timetable-list').innerHTML = withDivider(({ ev, st }) => `
          <div class="tt-row lane-${ev.lane} ${st.isToday ? 'is-today' : ''} ${st.phase === 'ended' ? 'is-ended' : ''}" id="detail-${ev.id}">
            <div class="tt-date">
              ${dateHtml(ev)}
            </div>
            <div class="tt-main">
              <div class="tt-info-title">${ev.title}</div>
              <div class="tt-venue">${ev.venue}</div>
              <div class="tt-tags">${stateBadge(st)}<span class="badge ${getEventBadgeClass(ev)}">${plain(ev.typeBadge)}</span></div>
            </div>
            <div class="tt-slot">
              <span class="tt-slot-label">演出 / 配信</span>
              ${timeHtml(ev.liveTime)}
            </div>
            <div class="tt-slot">
              <span class="tt-slot-label">特典會 / 內容</span>
              ${timeHtml(ev.tokutenTime)}
            </div>
            <div class="tt-sale">
              <span class="tt-state ${st.urgent ? 'is-urgent' : ''}">${stateHtml(st.text)}</span>
              <span class="tt-price">${ev.price}</span>
            </div>
            <div class="tt-actions">${eventActions(ev, st)}</div>
          </div>`);
    } else {
      $('unified-cards-grid').innerHTML = withDivider(({ ev, st }) => `
        <article class="event-card lane-${ev.lane} ${st.phase === 'ended' ? 'is-ended' : ''}" id="detail-${ev.id}">
          <div>
            <div class="event-card-top">
              <span class="event-date-pill">${ev.dateLabel}</span>
              <span>${stateBadge(st)} <span class="badge ${getEventBadgeClass(ev)}">${plain(ev.typeBadge)}</span></span>
            </div>
            <h3 class="event-title">${ev.title}</h3>
            <div class="event-meta-list">
              <div class="meta-item"><span class="meta-key">會場/通路</span><span>${ev.venue}</span></div>
              <div class="meta-item"><span class="meta-key">開場</span><span>${ev.openStart}</span></div>
              <div class="meta-item"><span class="meta-key">演出/配信</span><strong>${ev.liveTime}</strong></div>
              <div class="meta-item"><span class="meta-key">特典/內容</span><span>${ev.tokutenTime}</span></div>
              <div class="meta-item"><span class="meta-key">票價/售價</span><span>${ev.price}</span></div>
              <div class="meta-item"><span class="meta-key">販售期間</span><span>${ev.salesWindow}</span></div>
            </div>
          </div>
          <div>
            <div class="event-highlight">${ev.highlight}</div>
            <div class="event-card-foot">
              <span class="sales-window-text ${st.urgent ? 'is-urgent' : ''}">${st.text}</span>
              <span class="event-card-btns">${eventActions(ev, st)}</span>
            </div>
          </div>
        </article>`);
    }
    glue($('detail-head'));
    glue($(isTable ? 'unified-timetable-list' : 'unified-cards-grid'));
  }

  $('unified-filters').addEventListener('click', (e) => {
    if (e.target.closest('[data-only-timed]')) {
      setFilter([...activeLanes], !onlyTimed);
      return;
    }
    const chip = e.target.closest('[data-lane-filter]');
    if (!chip) return;
    const key = chip.dataset.laneFilter;
    const next = new Set(key === 'all' ? [] : activeLanes);
    if (key !== 'all' && !next.delete(key)) next.add(key);
    setFilter([...next], onlyTimed);
  });

  function setGanttZoom(zoom) {
    currentGanttZoom = zoom;
    setPressed('#gantt-zoom-toggle .chip', document.querySelector(`[data-gzoom="${zoom}"]`));
    renderGanttChart(getFilteredEvents());
  }

  $('gantt-zoom-toggle').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-gzoom]');
    if (chip) setGanttZoom(chip.dataset.gzoom);
  });

  function syncViewMode() {
    const mode = phoneMq.matches && phoneGantt ? 'gantt' : currentViewMode;
    setPressed('#schedule-view-toggle .chip', document.querySelector(`[data-vmode="${mode}"]`));
    $('view-home').classList.toggle('is-phone-gantt', phoneGantt);
  }

  $('schedule-view-toggle').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-vmode]');
    if (!chip) return;
    phoneGantt = chip.dataset.vmode === 'gantt';
    if (!phoneGantt) currentViewMode = chip.dataset.vmode;
    syncViewMode();
    renderUnifiedSchedule();
  });

  // 手機的切換鈕放在篩選下面，桌機放在甘特圖和列表之間
  function placeDetailHead() {
    (phoneMq.matches ? document.querySelector('.gantt-card') : $('unified-timetable-wrap')).before($('detail-head'));
    syncViewMode();
  }
  placeDetailHead();
  phoneMq.addEventListener('change', placeDetailHead);

  $('gantt-table').addEventListener('click', (e) => {
    if (e.target.closest('[data-gantt-all]')) {
      setGanttZoom('all');
      return;
    }
    const laneEl = e.target.closest('[data-toggle-lane]');
    if (laneEl) {
      const key = laneEl.dataset.toggleLane;
      collapsedGanttLanes[key] = !collapsedGanttLanes[key];
      renderGanttChart(getFilteredEvents());
      const again = document.querySelector(`[data-toggle-lane="${key}"]`);
      if (again) again.focus({ preventScroll: true });
      return;
    }
    const row = e.target.closest('[data-gantt-id]');
    if (!row) return;
    const id = row.dataset.ganttId;
    const topBefore = row.getBoundingClientRect().top;
    selectedGanttId = selectedGanttId === id ? null : id;
    renderGanttChart(getFilteredEvents());
    const again = document.querySelector(`[data-gantt-id="${id}"]`);
    again.focus({ preventScroll: true });
    // 上面另一列收起來時版面會往上縮，捲回去讓點的那一列留在原位
    window.scrollBy({ top: again.getBoundingClientRect().top - topBefore, behavior: 'instant' });
  });

  function jumpToDetail(id) {
    if (phoneMq.matches && phoneGantt) { // 手機正在看甘特圖，先切回列表或卡片才捲得到
      phoneGantt = false;
      syncViewMode();
    }
    let target = $(`detail-${id}`);
    if (!target) {
      setFilter([]); // 目前的篩選把這場藏起來了，先回到全部
      target = $(`detail-${id}`);
    }
    if (!target) return;
    // 放得下就置中，放不下就從活動的開頭看起
    const room = window.innerHeight - siteHeader.offsetHeight - 32;
    target.scrollIntoView({ behavior: SMOOTH, block: target.offsetHeight > room ? 'start' : 'center' });
    target.classList.add('flash-focus');
    setTimeout(() => target.classList.remove('flash-focus'), 2000);
  }

  // 產生單場活動的 .ics（起訖時間不確定或跨日的活動存成全天）
  function downloadIcs(id) {
    const ev = DATA.events.find((x) => x.id === id);
    const utc = (iso) => new Date(iso).toISOString().replace(/[-:]|\.\d{3}/g, '');
    const text = (v) => String(v).replace(/\\/g, '\\\\').replace(/([,;])/g, '\\$1').replace(/\n/g, '\\n');
    const allDay = ev.timeTba || ev.endApprox || ev.eventStart !== ev.eventEnd;
    const when = allDay
      ? [`DTSTART;VALUE=DATE:${ev.eventStart.replace(/-/g, '')}`, `DTEND;VALUE=DATE:${addDays(ev.eventEnd, 1).replace(/-/g, '')}`]
      : [`DTSTART:${utc(ev.startAt)}`, `DTEND:${utc(ev.endAt)}`];
    const lines = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//HzMe Sui Portal//ZH', 'BEGIN:VEVENT',
      `UID:${ev.id}@hzme-sui-portal`, `DTSTAMP:${utc(new Date().toISOString())}`, ...when,
      `SUMMARY:${text(ev.title)}`, `LOCATION:${text(ev.venue)}`,
      `DESCRIPTION:${text(`開場：${ev.openStart}\n演出：${ev.liveTime}\n特典會：${ev.tokutenTime}\n票價：${ev.price}\n${ev.url}`)}`,
      'END:VEVENT', 'END:VCALENDAR'
    ];
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/calendar' }));
    a.download = `${ev.id}.ics`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  $('view-home').addEventListener('click', (e) => {
    const jump = e.target.closest('[data-jump-id]');
    if (jump) jumpToDetail(jump.dataset.jumpId);
    if (e.target.closest('[data-clear-filter]')) {
      setFilter([]);
      document.querySelector('[data-lane-filter="all"]').focus({ preventScroll: true });
    }
    const ics = e.target.closest('[data-ics]');
    if (ics) {
      downloadIcs(ics.dataset.ics);
      if (!ics.parentElement.querySelector('.ics-note')) {
        ics.insertAdjacentHTML('afterend', '<span class="ics-note" role="status">已下載 .ics 檔，可匯入手機或電腦行事曆</span>');
      }
    }
  });

  function refreshSchedule() {
    syncGanttZoomLabels();
    renderSpotlight();
    renderUnifiedSchedule();
    const now = Date.now();
    document.querySelectorAll('[data-hide-after]').forEach((el) => {
      el.hidden = now > Date.parse(el.dataset.hideAfter);
    });
  }

  // 頁面一直開著時，跨日、截止或散場後自動更新（狀態沒變就不重畫）
  const scheduleSignature = () => todayStr() + DATA.events.map((ev) => { const s = eventState(ev); return s.phase + s.text; }).join();
  let lastSignature = scheduleSignature();
  setInterval(() => {
    const sig = scheduleSignature();
    if (sig === lastSignature) return;
    lastSignature = sig;
    refreshSchedule();
  }, 60000);

  // =========================================================
  // 4. OSHI PAGE: SUI MIURA PROFILE, SNS & ALL SHORTS
  // =========================================================
  let shortsMode = 'solo'; // 'solo' | 'variety'
  let varietySubFilter = 'all'; // 'all' | 'games' | 'unit' | 'stage'
  let shortsSort = 'latest'; // 'latest' | 'popular'
  let shortsQuery = '';
  let activeShortsList = [];
  let modalIndex = 0;
  const SHORTS_PAGE = 24; // 一次只畫 24 張，按「載入更多」再加
  let shortsShown = SHORTS_PAGE;

  function renderSuiProfile() {
    const s = DATA.sui;
    document.getElementById('sui-hero-img').src = s.heroThumb;
    document.getElementById('sui-name-jp').textContent = s.name;
    document.getElementById('sui-name-en').textContent = s.romaji;
    document.getElementById('sui-kana').textContent = s.kana;
    document.getElementById('sui-charm').textContent = s.charm;

    // 全部都未確認時只在最前面說一次；之後有任何一項查到官方公布，就自動改回逐項標示
    const flag = '<span class="spec-flag">未確認</span>';
    const allUnconfirmed = s.specs.every((x) => x.unconfirmed);
    $('sui-specs-lead').hidden = !allUnconfirmed;
    $('sui-specs-lead').innerHTML = `${flag}以下 ${s.specs.length} 項都還沒有官方公布`;
    document.getElementById('sui-specs').innerHTML = s.specs
      .map((x) => `<div class="spec-pill"><strong>${x.label}${x.unconfirmed && !allUnconfirmed ? flag : ''}</strong>${x.value}</div>`)
      .join('');
    document.getElementById('sui-specs-note').innerHTML = s.specsNote;

    document.getElementById('sui-sns-grid').innerHTML = s.sns
      .map(
        (item) => `
      <a class="sns-card" href="${item.url}" target="_blank" rel="noopener">
        <div>
          <div class="sns-top">
            <span>${item.platform}</span>
            <span>↗</span>
          </div>
          <div class="sns-handle">${item.handle}</div>
        </div>
        <div class="sns-desc">${item.desc}</div>
      </a>
    `
      )
      .join('');

    const sh = s.shorts;
    const totalVariety = sh.varietyGames.length + sh.unitBehind.length + sh.stageMv.length;
    document.getElementById('count-solo').textContent = `${sh.solo.length} 支`;
    document.getElementById('count-variety').textContent = `${totalVariety} 支`;

    // Update subfilter counts
    const vsubBtns = document.querySelectorAll('#variety-subfilters [data-vsub]');
    vsubBtns.forEach((btn) => {
      const k = btn.dataset.vsub;
      if (k === 'all') btn.textContent = `全部團體影片 (${totalVariety})`;
      if (k === 'games') btn.textContent = `遊戲綜藝企劃 (${sh.varietyGames.length})`;
      if (k === 'unit') btn.textContent = `小組＆幕後花絮 (${sh.unitBehind.length})`;
      if (k === 'stage') btn.textContent = `團體舞台＆MV (${sh.stageMv.length})`;
    });
  }

  // IG 照片牆：依貼文類型分流，捲到附近才載入
  // 多圖輪播（kind: "carousel"）用官方 /embed/ 保留左右切換；單圖（kind: "single"，預設）直連 /media/?size=l 避開 /embed/ 單圖 srcset 1:1 拉伸缺陷
  // 加一篇：data.js 的 sui.instagram 加一筆並執行 `python3 tools/update/update.py ig-classify` 自動標記 kind
  const IG_TIMEOUT = 12000;
  const igPosts = (DATA.sui.instagram || [])
    .map((p) => ({
      ...p,
      code: (/instagram\.com\/(?:[\w.]+\/)?p\/([\w-]+)/.exec(p.url) || [])[1],
      kind: p.kind === 'carousel' ? 'carousel' : 'single',
    }))
    .filter((p) => p.code);

  function igCardHtml(p) {
    const [y, m, d] = (p.date || '').split('-');
    const modeCls = p.kind === 'carousel' ? 'is-embed' : 'is-single';
    return `
      <div class="ig-cell"><article class="ig-card">
        <div class="ig-stub">
          ${p.date ? `<time class="ig-date" datetime="${esc(p.date)}"><span class="ig-date-main">${m}.${d}</span><span class="ig-date-year">${y}</span></time>` : ''}
          <svg class="glyph ig-num" aria-hidden="true" focusable="false"><use href="#g-07-line" /></svg>
          <p class="ig-desc">${esc(p.desc)}</p>
          <a class="btn ig-open" href="https://www.instagram.com/p/${p.code}/" target="_blank" rel="noopener">在 Instagram 開啟</a>
        </div>
        <div class="ig-frame ${modeCls}" data-ig="${p.code}" data-ig-kind="${p.kind}"><p class="ig-note" role="status">貼文載入中…</p></div>
      </article></div>`;
  }

  function loadIgSingle(box, post) {
    if (box.querySelector('.ig-media-link')) return;
    box.classList.remove('is-embed');
    box.classList.add('is-single');
    const link = document.createElement('a');
    link.className = 'ig-media-link';
    link.href = `https://www.instagram.com/p/${post.code}/`;
    link.target = '_blank';
    link.rel = 'noopener';
    link.setAttribute('aria-label', `在 Instagram 開啟：${post.desc}`);

    const img = document.createElement('img');
    img.className = 'ig-photo';
    img.src = `https://www.instagram.com/p/${post.code}/media/?size=l`;
    img.alt = post.desc;
    img.loading = 'lazy';
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';

    const fail = () => {
      clearTimeout(box.igTimer);
      if (box.classList.contains('is-ready') || box.classList.contains('is-failed')) return;
      link.remove();
      box.classList.add('is-failed');
      const note = box.querySelector('.ig-note');
      if (note) note.textContent = '這篇照片無法載入，請改在 Instagram 開啟。';
    };

    const done = () => {
      clearTimeout(box.igTimer);
      if (!img.naturalWidth || !img.naturalHeight) return fail();
      box.classList.add('is-ready');
    };

    img.addEventListener('load', done, { once: true });
    img.addEventListener('error', fail, { once: true });
    box.igTimer = setTimeout(fail, IG_TIMEOUT);

    link.append(img);
    box.append(link);
    if (img.complete && img.naturalWidth > 0) done();
  }

  function loadIgCarousel(box, post) {
    if (box.querySelector('iframe')) return;
    const frame = document.createElement('iframe');
    frame.title = `Instagram 貼文：${post.desc}`;
    frame.setAttribute('scrolling', 'no');
    frame.src = `https://www.instagram.com/p/${post.code}/embed/`;
    box.append(frame);
    // 逾時未回報高度時回退為原比例單圖，避免整張卡片空白或拉伸
    box.igTimer = setTimeout(() => {
      if (box.classList.contains('is-ready')) return;
      frame.remove();
      loadIgSingle(box, post);
    }, IG_TIMEOUT);
  }

  function loadIgPost(box) {
    const post = igPosts.find((p) => p.code === box.dataset.ig);
    if (!post) return;
    if (post.kind === 'carousel') loadIgCarousel(box, post);
    else loadIgSingle(box, post);
  }

  window.addEventListener('message', (e) => {
    if (e.origin !== 'https://www.instagram.com') return;
    const frame = [...document.querySelectorAll('.ig-frame.is-embed iframe')].find((f) => f.contentWindow === e.source);
    if (!frame) return;
    let msg = e.data;
    try {
      if (typeof msg === 'string') msg = JSON.parse(msg);
    } catch (err) {
      return;
    }
    const height = msg && msg.type === 'MEASURE' && msg.details ? Number(msg.details.height) : 0;
    if (!(height > 0)) return;
    const box = frame.parentElement;
    const apply = () => {
      box.classList.add('is-ready');
      frame.style.height = `${Math.ceil(height)}px`;
    };
    clearTimeout(box.igTimer);
    // IG 重新量高度時會先報一個錯的小數字、馬上再更正，所以第二次起等它停下來才套用
    if (box.classList.contains('is-ready')) box.igTimer = setTimeout(apply, 150);
    else apply();
  });

  function renderIgWall() {
    if (!igPosts.length) return;
    const wall = $('ig-wall');
    const row = $('ig-row');
    wall.hidden = false;
    wall.dataset.count = igPosts.length > 2 ? 'many' : String(igPosts.length);
    row.innerHTML = igPosts.map(igCardHtml).join('');

    // 先等照片牆接近畫面，再載入橫排裡看得到和下一篇的貼文
    const near = new IntersectionObserver((entries) => {
      if (!entries.some((en) => en.isIntersecting)) return;
      near.disconnect();
      const cards = new IntersectionObserver((list) => {
        list.filter((en) => en.isIntersecting).forEach((en) => {
          cards.unobserve(en.target);
          loadIgPost(en.target);
        });
      }, { root: row, rootMargin: '0px 50%' });
      row.querySelectorAll('.ig-frame').forEach((el) => cards.observe(el));
    }, { rootMargin: '300px 0px' });
    // 等這一頁自己的東西載完再開始，不和首屏搶網路
    if (document.readyState === 'complete') near.observe(wall);
    else window.addEventListener('load', () => near.observe(wall), { once: true });

    // 放不下時才出現左右按鈕
    const syncNav = () => {
      const max = row.scrollWidth - row.clientWidth;
      $('ig-nav').hidden = max < 2;
      $('ig-prev').setAttribute('aria-disabled', String(row.scrollLeft < 2));
      $('ig-next').setAttribute('aria-disabled', String(row.scrollLeft > max - 2));
    };
    const step = (dir) => {
      const [a, b] = row.children;
      row.scrollBy({ left: dir * (b.offsetLeft - a.offsetLeft), behavior: SMOOTH });
    };
    $('ig-prev').addEventListener('click', () => step(-1));
    $('ig-next').addEventListener('click', () => step(1));
    row.addEventListener('scroll', syncNav, { passive: true });
    new ResizeObserver(syncNav).observe(row);
  }

  // 預設封面（oar2）剛好閉眼的影片，改用同一支影片裡睜眼的影格
  const COVER_FRAME = { ruqBdY3OQYQ: 'oar3', e1RqGCEIx2Y: 'oardefault' };

  function shortCardHtml(item, index) {
    return `
      <button type="button" class="short-card" data-short-idx="${index}" aria-label="播放：${esc(item.title)}">
        <span class="short-thumb-wrap">
          <img src="https://i.ytimg.com/vi/${item.id}/${COVER_FRAME[item.id] || 'oar2'}.jpg" data-vid="${item.id}" data-step="0" alt="" loading="lazy" decoding="async" width="270" height="480" />
          <span class="short-cat-tag">${item.sub}</span>
          <span class="short-play-pill"><span>站內播放</span>${item.views ? `<span>觀看 ${item.views}</span>` : ''}</span>
        </span>
        <span class="short-body">
          <span class="short-title">${esc(item.title)}</span>
          ${item.desc ? `<span class="short-desc">${esc(item.desc)}</span>` : ''}
        </span>
      </button>`;
  }

  function renderShortsPage() {
    $('shorts-grid').innerHTML = activeShortsList.slice(0, shortsShown).map(shortCardHtml).join('');
    glue($('shorts-grid'));
    const rest = activeShortsList.length - shortsShown;
    $('shorts-more').hidden = rest <= 0;
    $('shorts-more').textContent = `載入更多（還有 ${rest} 支）`;
  }

  function renderShortsGrid() {
    shortsShown = SHORTS_PAGE;
    const sh = DATA.sui.shorts;
    let pool = [];

    if (shortsMode === 'solo') {
      pool = sh.solo.slice();
    } else {
      if (varietySubFilter === 'games') pool = sh.varietyGames.slice();
      else if (varietySubFilter === 'unit') pool = sh.unitBehind.slice();
      else if (varietySubFilter === 'stage') pool = sh.stageMv.slice();
      else pool = [...sh.varietyGames, ...sh.unitBehind, ...sh.stageMv];
    }

    if (shortsQuery.trim()) {
      const q = shortsQuery.trim().toLowerCase();
      pool = pool.filter(
        (item) =>
          item.title.toLowerCase().includes(q) ||
          (item.sub && item.sub.toLowerCase().includes(q)) ||
          (item.desc && item.desc.toLowerCase().includes(q))
      );
    }

    if (shortsSort === 'popular') {
      pool.sort((a, b) => b.viewNum - a.viewNum);
    } else {
      pool.sort((a, b) => a.idx - b.idx);
    }

    activeShortsList = pool;
    const q = shortsQuery.trim();
    $('shorts-status').textContent = q ? `「${q}」找到 ${pool.length} 支` : `共 ${pool.length} 支`;
    renderShortsPage();
    if (!pool.length) {
      const other = shortsMode === 'solo' ? '「團體影片」' : '「單獨個拍」或「全部團體影片」';
      $('shorts-grid').innerHTML = `<div class="shorts-empty">這一區找不到符合「${esc(q)}」的影片，可以換個關鍵字，或切到${other}找找看。</div>`;
    }
  }

  $('shorts-more').addEventListener('click', () => {
    const firstNew = shortsShown;
    shortsShown += SHORTS_PAGE;
    renderShortsPage();
    const card = document.querySelector(`[data-short-idx="${firstNew}"]`);
    if (card) card.focus({ preventScroll: true });
  });

  // 縮圖備援：oar2 → oardefault → hqdefault（error 事件不冒泡，用 capture 統一處理）
  $('shorts-grid').addEventListener('error', (e) => {
    const img = e.target;
    if (!img.dataset || !img.dataset.vid) return;
    const step = Number(img.dataset.step);
    if (step > 1) return;
    img.dataset.step = String(step + 1);
    if (step === 1) img.classList.add('is-fallback-thumb');
    img.src = `https://i.ytimg.com/vi/${img.dataset.vid}/${step === 0 ? 'oardefault' : 'hqdefault'}.jpg`;
  }, true);

  document.querySelectorAll('[data-shorts-mode]').forEach((tab) => {
    tab.addEventListener('click', () => {
      shortsMode = tab.dataset.shortsMode;
      setPressed('[data-shorts-mode]', tab);
      document.getElementById('variety-subfilters').style.display = shortsMode === 'variety' ? 'flex' : 'none';
      renderShortsGrid();
    });
  });

  document.getElementById('variety-subfilters').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-vsub]');
    if (!chip) return;
    varietySubFilter = chip.dataset.vsub;
    setPressed('#variety-subfilters .chip', chip);
    renderShortsGrid();
  });

  document.getElementById('shorts-search').addEventListener('input', (e) => {
    shortsQuery = e.target.value;
    renderShortsGrid();
  });

  ['sort-latest', 'sort-popular'].forEach((id) => {
    document.getElementById(id).addEventListener('click', (e) => {
      shortsSort = e.currentTarget.dataset.sort;
      setPressed('[data-sort]', e.currentTarget);
      renderShortsGrid();
    });
  });

  // Shorts Modal Theater
  const shortModal = document.getElementById('short-modal');
  const shortModalFrame = document.getElementById('short-modal-frame');

  let modalReturnFocus = null;

  function openShortModal(idx) {
    if (!activeShortsList.length) return;
    const wasOpen = shortModal.classList.contains('open');
    if (!wasOpen) modalReturnFocus = document.activeElement;
    modalIndex = (idx + activeShortsList.length) % activeShortsList.length;
    const item = activeShortsList[modalIndex];
    shortModalFrame.innerHTML = `<iframe src="https://www.youtube.com/embed/${item.id}?autoplay=1&rel=0&playsinline=1" allow="autoplay; encrypted-media; picture-in-picture" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen title="${esc(item.title)}"></iframe>`;
    document.getElementById('modal-short-tag').textContent = `${item.sub} (${modalIndex + 1}/${activeShortsList.length})`;
    document.getElementById('modal-short-views').textContent = item.views ? `觀看 ${item.views}（${DATA.sui.shortsViewsAsOf} 收錄）` : '';
    document.getElementById('modal-short-title').textContent = item.title;
    glue(document.querySelector('.short-modal-foot'));
    document.getElementById('modal-yt-link').href = `https://www.youtube.com/shorts/${item.id}`;
    shortModal.classList.add('open');
    document.body.classList.add('modal-open');
    if (!wasOpen) $('modal-close-btn').focus();
  }

  function closeShortModal() {
    if (!shortModal.classList.contains('open')) return;
    shortModal.classList.remove('open');
    document.body.classList.remove('modal-open');
    shortModalFrame.innerHTML = '';
    if (modalReturnFocus && modalReturnFocus.isConnected) modalReturnFocus.focus({ preventScroll: true });
  }

  document.getElementById('shorts-grid').addEventListener('click', (e) => {
    const card = e.target.closest('[data-short-idx]');
    if (!card) return;
    openShortModal(Number(card.dataset.shortIdx));
  });

  document.getElementById('modal-prev-btn').addEventListener('click', () => openShortModal(modalIndex - 1));
  document.getElementById('modal-next-btn').addEventListener('click', () => openShortModal(modalIndex + 1));
  document.getElementById('modal-close-btn').addEventListener('click', closeShortModal);
  shortModal.addEventListener('click', (e) => {
    if (e.target === shortModal) closeShortModal();
  });
  document.addEventListener('keydown', (e) => {
    if (!shortModal.classList.contains('open')) return;
    if (e.key === 'Escape') closeShortModal();
    if (e.key === 'Tab') {
      // 焦點留在播放視窗內
      const f = [...shortModal.querySelectorAll('button, a[href], iframe')];
      const edge = e.shiftKey ? f[0] : f[f.length - 1];
      if (document.activeElement === edge || !shortModal.contains(document.activeElement)) {
        e.preventDefault();
        (e.shiftKey ? f[f.length - 1] : f[0]).focus();
      }
    }
    if (e.key === 'ArrowLeft') openShortModal(modalIndex - 1);
    if (e.key === 'ArrowRight') openShortModal(modalIndex + 1);
  });

  // =========================================================
  // 5. MV PAGE
  //    影片（DATA.videos）→ 歌曲（DATA.songs）→ 解析（song.analysis）
  //    只有「類型允許同步」且「歌曲已有 analysis」的影片才顯示同步內容。
  //    analysis 至少要有 lyricLines；曲式圖、和弦、解析各自有資料才顯示（見 SYNC_PARTS）。
  // =========================================================
  const songOf = (v) => DATA.songs[v.songId];
  const typeOf = (v) => DATA.videoTypes[v.type];
  const videoTitle = (v) => `${songOf(v).title}（${typeOf(v).label}）`;
  const hasSync = (v) => typeOf(v).sync && !!songOf(v).analysis;

  let currentVideo = DATA.videos[0];
  let SYNC = null; // 目前影片的解析資料；沒有同步內容時為 null

  const SYNC_PARTS = {
    lyrics: (a) => !!a.lyricLines,
    map: (a) => !!a.structure, // milestones、小節數可省略
    chords: (a) => !!a.chords,
    analyses: (a) => !!a.analyses // theory（和聲）可省略，沒有就收起分頁
  };

  // 和弦可直接給 chords（每個都有 start/end 秒數），或給較短的 chordChart 由這裡換算：
  //   chordChart: { pickup: 弱起秒數, items: [{ bar, chord, shift?: 切分偏移秒數, degree?, note? }] }
  //   start = pickup + (bar - 1) × (240 / BPM) + shift（4/4 拍）
  Object.values(DATA.songs).forEach(({ analysis: a }) => {
    if (!a || a.chords || !a.chordChart || !a.bpm) return;
    const { pickup, items } = a.chordChart;
    const starts = items.map((c) => +(pickup + (c.bar - 1) * (240 / a.bpm) + (c.shift || 0)).toFixed(2));
    a.chords = items.map((c, i) => {
      const sec = (a.structure || []).filter((x) => x.start <= starts[i] + 0.05).pop();
      return { ...c, start: starts[i], end: i + 1 < items.length ? starts[i + 1] : a.duration, section: c.section || (sec ? sec.fullLabel : '') };
    });
  });

  const hasPart = (key) => !!SYNC && SYNC_PARTS[key](SYNC);

  // 播放器：'idle' 只顯示封面 → 點了才載入 YouTube → 'api'（可同步）或 'iframe'（備援，不可同步）
  let playerMode = 'idle';
  let ytPlayer = null;
  let ytReady = false;
  let ytPlaying = false;

  let position = 0; // 目前時間（秒）
  let syncOffset = 0;
  let demoRunning = false;
  let lastTick = 0;
  let seekHold = null; // 跳轉後 YouTube 會短暫回報舊時間，先不採用，免得高亮跳回上一句
  let rafId = 0;

  let autoScrollLyrics = true;
  let lyricLangMode = 'both'; // 'both' | 'jp' | 'zh'
  let largeLyrics = false;
  let userManualScrollUntil = 0;
  const THEATER_KEY = 'hzme_mv_theater';
  let theaterMode = false;
  try { theaterMode = localStorage.getItem(THEATER_KEY) === '1'; } catch {}

  let last = { chord: -1, line: -1, sec: -1, card: -1 };

  function fmtTime(sec) {
    const s = Math.max(0, sec);
    const m = Math.floor(s / 60);
    return `${String(m).padStart(2, '0')}:${(Math.floor((s - m * 60) * 10) / 10).toFixed(1).padStart(4, '0')}`;
  }

  function fmtMMSS(sec) {
    const s = Math.max(0, Math.floor(sec));
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  }

  // ---------- 影片選單與基本資訊 ----------
  function renderVideoPicker() {
    $('video-picker').innerHTML = DATA.videoGroups
      .map((g) => `
      <div class="video-group" role="group" aria-label="${g.title}">
        <div class="video-group-head"><strong>${plain(g.title)}</strong><span>${g.hint}</span></div>
        <div class="video-group-list">
          ${DATA.videos
            .filter((v) => typeOf(v).group === g.key)
            .map((v) => `
            <button type="button" class="video-btn" data-vid="${v.id}" aria-pressed="false" title="${esc(songOf(v).title)}">
              <span class="video-btn-song">${esc(songOf(v).title)}</span>
              <span class="video-btn-type">${typeOf(v).label}・${v.duration}</span>
            </button>`)
            .join('')}
        </div>
      </div>`)
      .join('');
  }

  // 手機的選片區是橫向一排：把目前這支捲到中間。只捲這一排，不用 scrollIntoView，免得整頁跟著動
  function revealVideoBtn(behavior, btn = document.querySelector('.video-btn.active')) {
    const row = $('video-picker');
    if (btn && row.scrollWidth > row.clientWidth) {
      const b = btn.getBoundingClientRect();
      const r = row.getBoundingClientRect();
      row.scrollTo({ left: row.scrollLeft + b.left - r.left - (r.width - b.width) / 2, behavior });
    }
    markRowEnd();
  }
  function markRowEnd() {
    const row = $('video-picker');
    row.classList.toggle('is-end', row.scrollLeft + row.clientWidth >= row.scrollWidth - 4);
  }
  $('video-picker').addEventListener('scroll', markRowEnd, { passive: true });
  $('video-picker').addEventListener('focusin', (e) => {
    if (e.target.matches('.video-btn:focus-visible')) revealVideoBtn('instant', e.target); // 鍵盤走到的那支也要整顆看得到
  });

  function renderVideoInfo() {
    const v = currentVideo;
    const song = songOf(v);
    const sync = hasSync(v);
    const pending = typeOf(v).sync && !song.analysis;

    $('mv-title').innerHTML = `<span class="mv-song" lang="ja">${esc(song.title)}</span><span class="mv-kind">（${typeOf(v).label}）</span>`;
    $('mv-title').classList.toggle('is-long', [...song.title].length > 6);
    $('mv-title').classList.toggle('is-xlong', [...song.title].length > 14);
    $('mv-desc').textContent = sync
      ? song.analysis.intro
      : pending
      ? '本曲目前只收錄官方影片，歌詞與解析尚未收錄。'
      : v.note;

    const watch = `https://www.youtube.com/watch?v=${v.id}`;
    // 歌名、類型、片長在上方的標題與選片區已經有，這裡只放別處沒有的
    const facts = [`公開 ${v.published.replace(/-/g, '/')}`];
    if (song.releaseDate) facts.push(`配信 ${song.releaseDate.replace(/-/g, '/')}`);
    $('mv-info').innerHTML = `
      <div class="mv-info-facts">${facts.map((f) => `<span class="badge badge-blue">${f}</span>`).join('')}</div>
      <p>${song.credits}</p>
      ${typeOf(v).sync && v.note ? `<p>${v.note}</p>` : ''}
      <a class="btn btn-sm" href="${watch}" target="_blank" rel="noopener">在 YouTube 開啟 ↗</a>`;

    $('mv-pending').hidden = !pending;
    $('mv-pending').innerHTML = pending
      ? `<h3>本曲歌詞與解析尚未收錄</h3>
         <p>《${song.title}》的歌詞、和弦與時間軸還沒有可靠資料，這裡先不顯示。想看歌詞，請到官方頁面：</p>
         <div class="mv-pending-links">${song.links.map((l) => `<a class="btn btn-sm" href="${l.url}" target="_blank" rel="noopener">${l.label} ↗</a>`).join('')}</div>`
      : '';
    ['mv-title', 'mv-desc', 'mv-info', 'mv-pending'].forEach((id) => glue($(id)));
  }

  function selectVideo(id, { updateHash = true } = {}) {
    const v = DATA.videos.find((x) => x.id === id);
    if (!v) return;
    const changed = v !== currentVideo;
    currentVideo = v;
    setPressed('.video-btn', document.querySelector(`.video-btn[data-vid="${v.id}"]`));
    if (changed) {
      // 先停掉所有計時與高亮，再換內容
      stopDemo();
      ytPlaying = false;
      stopLoop();
      seekHold = null;
      position = 0;
      syncOffset = 0;
      if (playerMode === 'idle') renderPoster();
      else loadCurrentInPlayer();
    }
    revealVideoBtn(SMOOTH);
    renderVideoInfo();
    renderSyncPanels();
    if (updateHash && window.location.hash !== mvHash()) history.replaceState(null, '', mvHash());
    updateDocTitle();
  }

  $('video-picker').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-vid]');
    if (btn) selectVideo(btn.dataset.vid);
  });

  // ---------- 同步區塊：有資料才畫，沒有就清空並收起 ----------
  const SYNC_CONTENT_IDS = [
    'song-blocks-row', 'section-strip', 'milestone-strip', 'chord-ribbon', 'kinetic-lyrics-scroll',
    'analysis-cards-grid', 'theory-cols', 'sync-source-note', 'mv-badges', 'mv-time-readout', 'map-title',
    'map-active-pill', 'map-harmonic-highlight', 'hud-section-label', 'hud-bpm', 'kinetic-sec-badge',
    'chord-now', 'chord-degree', 'chord-prev', 'chord-next', 'chord-theory-note',
    'sub-dock-time', 'sub-dock-sec', 'sub-dock-jp', 'sub-dock-zh', 'sub-dock-next'
  ];

  function renderSyncPanels() {
    SYNC = hasSync(currentVideo) ? songOf(currentVideo).analysis : null;
    last = { chord: -1, line: -1, sec: -1, card: -1 };
    document.querySelectorAll('[data-sync]').forEach((el) => { el.hidden = !hasPart(el.dataset.sync); });
    $('mv-studio-grid').classList.toggle('is-solo', !SYNC);
    $('mv-subtitle-dock').dataset.lineIdx = '';
    syncTheaterMode();
    SYNC_CONTENT_IDS.forEach((id) => { $(id).textContent = ''; });
    if (!SYNC) return;

    $('sync-source-note').innerHTML = `<strong>非官方・推定</strong>　${SYNC.sourceNote}
      <details><summary>詳細來源</summary><p>${SYNC.sourceDetail}</p></details>`;
    if (SYNC.bpm) {
      $('mv-badges').innerHTML = `
        <span class="badge badge-blue">${SYNC.bpmText || `${SYNC.bpm} BPM・${SYNC.timeSignature}（推定）`}</span>
        <span class="badge badge-mint">${SYNC.keyText || `Key: ${SYNC.keyLabel}（推定）`}</span>`;
    }
    if (hasPart('map')) {
      $('map-title').textContent = `曲式架構（推定・${SYNC.totalBars ? `約 ${SYNC.totalBars} 小節・` : ''}${fmtMMSS(SYNC.duration)}）`;
      renderSongStructureMap();
    }
    if (hasPart('chords')) {
      $('hud-bpm').textContent = `${SYNC.bpm} BPM`;
      renderChordRibbon();
    }
    if (hasPart('analyses')) {
      const theory = SYNC.theory || [];
      $('analysis-title').textContent = theory.length ? '詞意與和聲導讀（非官方・個人解讀）' : '詞意導讀（非官方・個人解讀）';
      $('analysis-section-tabs').hidden = !theory.length;
      if (!theory.length) showAnalysisTab('narrative');
      $('theory-cols').innerHTML = theory.map((t) => `<div class="theory-item"><h4>${t.title}</h4><p>${t.body}</p></div>`).join('');
      renderAnalysisCards();
    }
    renderKineticLyrics();
    ['sync-source-note', 'analysis-title', 'theory-cols', 'analysis-cards-grid', 'map-title'].forEach((id) => glue($(id)));
    updateOffsetLabel();
    $('kinetic-lyrics-scroll').scrollTop = 0;
    updateSyncAtTime(position);
  }

  function renderSongStructureMap() {
    const dur = SYNC.duration;
    // 色塊寬度等於時間比例；太窄放不下名稱時由 CSS 整個收起（見 .sec-fit-*），點了會在上方顯示完整名稱、時間與和聲（窄螢幕另有段落按鈕）
    const fit = (label) => {
      const w = [...label].reduce((n, ch) => n + (ch.charCodeAt(0) > 255 ? 1 : 0.6), 0);
      return w <= 1.3 ? 's' : w <= 2 ? 'm' : w <= 4.5 ? 'l' : 'x';
    };
    $('song-blocks-row').innerHTML = SYNC.structure
      .map((sec, idx) => `
          <button type="button" class="sec-block sec-type-${sec.type} sec-fit-${fit(sec.label)}" id="sblk-${idx}" data-seek="${sec.start}"
            style="width:${(((sec.end - sec.start) / dur) * 100).toFixed(3)}%;" aria-label="${esc(sec.fullLabel)}">
            <span class="sec-block-name">${sec.label}</span>
            <span class="sec-block-time">${fmtMMSS(sec.start)}</span>
          </button>`)
      .join('');
    $('section-strip').innerHTML = SYNC.structure
      .map((sec) => `<button type="button" class="milestone-btn" data-seek="${sec.start}">${sec.label} ${fmtMMSS(sec.start)}</button>`)
      .join('');
    $('milestone-strip').innerHTML = '<span class="milestone-label">重點時間</span>' + (SYNC.milestones || [])
      .map((m) => `<button type="button" class="milestone-btn" data-seek="${m.time}" data-desc="${esc(m.desc)}">${m.label}</button>`)
      .join('');
    $('milestone-strip').hidden = !SYNC.milestones;
    $('milestone-note').hidden = true;
  }

  function renderChordRibbon() {
    $('chord-ribbon').innerHTML = SYNC.chords
      .map((c, idx) => `
      <button type="button" class="chord-pill" id="cpill-${idx}" data-seek="${c.start}">
        <span class="chord-pill-bar">B${c.bar}</span> ${c.chord}
      </button>`)
      .join('');
  }

  function renderKineticLyrics() {
    const scroller = $('kinetic-lyrics-scroll');
    scroller.classList.toggle('is-large', largeLyrics);
    const activeIdx = Math.max(0, last.line);
    scroller.innerHTML = SYNC.lyricLines
      .map((line, idx) => `
          <div class="k-line ${idx === activeIdx ? 'active' : ''} ${Math.abs(idx - activeIdx) === 1 ? 'is-near' : ''} ${line.instrumental ? 'is-instrumental' : ''}"
            id="kline-${idx}" data-seek="${line.start}" role="button" tabindex="0">
            <div class="k-line-head"><span>${fmtMMSS(line.start)}</span><span>${line.section}</span></div>
            ${lyricLangMode !== 'zh' ? `<div class="k-line-jp" lang="ja">${line.jp}</div>` : ''}
            ${lyricLangMode !== 'jp' ? `<div class="k-line-zh">${line.zh}</div>` : ''}
            <div class="k-line-progress-track"><div class="k-line-progress-fill" id="kfill-${idx}"></div></div>
          </div>`)
      .join('');
    glue(scroller);
  }

  function renderAnalysisCards() {
    // 導讀屬於曲式圖的哪一段：色條同色，換段才空開
    const secOf = (item) => (SYNC.structure || []).find((s) => item.start >= s.start && item.start < s.end);
    $('analysis-cards-grid').innerHTML = SYNC.analyses
      .map((item, idx) => {
        const sec = secOf(item);
        const isStart = idx === 0 || secOf(SYNC.analyses[idx - 1]) !== sec;
        return `
          <article class="analysis-card ${sec ? `sec-type-${sec.type}` : ''} ${isStart ? 'is-section-start' : ''}" id="acard-${idx}" data-seek="${item.start}" role="button" tabindex="0">
            <div class="lyric-meta-top">
              <span class="lyric-time"><b>${fmtMMSS(item.start)}</b>${item.section}</span>
              <span class="badge">跳到這段</span>
            </div>
            <div class="analysis-card-quote" lang="ja">${item.jp.split('\n').slice(0, 2).join(' / ')}</div>
            <div class="analysis-card-body">${item.analysis}</div>
          </article>`;
      })
      .join('');
  }

  // ---------- 操作 ----------
  $('song-map-viewport').addEventListener('click', (e) => {
    const blk = e.target.closest('.sec-block');
    if (blk) {
      seekMvTo(parseFloat(blk.dataset.seek));
      return;
    }
    const rect = $('song-blocks-row').getBoundingClientRect();
    seekMvTo(Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) * SYNC.duration);
  });

  ['section-strip', 'milestone-strip', 'chord-ribbon', 'kinetic-lyrics-scroll', 'analysis-cards-grid'].forEach((id) => {
    $(id).addEventListener('click', (e) => {
      const el = e.target.closest('[data-seek]');
      if (!el || e.target.closest('a')) return;
      if (el.dataset.desc) {
        $('milestone-note').hidden = false;
        $('milestone-note').textContent = `${el.textContent}：${el.dataset.desc}`;
      }
      userManualScrollUntil = 0;
      seekMvTo(parseFloat(el.dataset.seek));
    });
  });

  const kineticScroller = $('kinetic-lyrics-scroll');
  ['wheel', 'touchstart', 'touchmove'].forEach((evt) => {
    kineticScroller.addEventListener(evt, () => { userManualScrollUntil = performance.now() + 3500; }, { passive: true });
  });

  $('lyric-lang-mode').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-lang]');
    if (!chip) return;
    lyricLangMode = chip.dataset.lang;
    setPressed('#lyric-lang-mode .k-chip', chip);
    renderKineticLyrics();
    updateSubtitleDock(Math.max(0, last.line), 0, true);
    updateSyncAtTime(position);
    centerLyric('auto');
  });

  $('toggle-large-lyrics').addEventListener('click', (e) => {
    largeLyrics = !largeLyrics;
    e.currentTarget.classList.toggle('active', largeLyrics);
    e.currentTarget.setAttribute('aria-pressed', String(largeLyrics));
    kineticScroller.classList.toggle('is-large', largeLyrics);
    $('mv-subtitle-dock').classList.toggle('is-large', largeLyrics);
    centerLyric('auto');
  });

  $('toggle-autoscroll').addEventListener('click', (e) => {
    autoScrollLyrics = !autoScrollLyrics;
    e.currentTarget.classList.toggle('active', autoScrollLyrics);
    e.currentTarget.setAttribute('aria-pressed', String(autoScrollLyrics));
    e.currentTarget.textContent = autoScrollLyrics ? '自動捲動：開' : '自動捲動：關';
  });

  $('analysis-section-tabs').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-atab]');
    if (!chip) return;
    showAnalysisTab(chip.dataset.atab);
  });
  function showAnalysisTab(key) {
    setPressed('#analysis-section-tabs .chip', document.querySelector(`#analysis-section-tabs [data-atab="${key}"]`));
    $('analysis-narrative-panel').hidden = key !== 'narrative';
    $('analysis-theory-panel').hidden = key !== 'theory';
  }

  function updateOffsetLabel() {
    $('offset-label').textContent = `校正 ${syncOffset > 0 ? '+' : ''}${syncOffset.toFixed(1)}s`;
  }
  function nudgeOffset(d) {
    syncOffset = Math.round((syncOffset + d) * 10) / 10;
    updateOffsetLabel();
    updateSyncAtTime(position);
  }
  $('btn-offset-minus').addEventListener('click', () => nudgeOffset(-0.2));
  $('btn-offset-plus').addEventListener('click', () => nudgeOffset(0.2));

  // ---------- 模擬時間軸與更新迴圈（只在播放或模擬時才跑） ----------
  function setDemoButton() {
    const btn = $('btn-demo-timer');
    btn.textContent = demoRunning ? '暫停模擬' : '不播影片，模擬時間軸';
    btn.classList.toggle('btn-primary', demoRunning);
  }
  function stopDemo() {
    demoRunning = false;
    setDemoButton();
    if (!ytPlaying) stopLoop();
  }
  function stopLoop() {
    cancelAnimationFrame(rafId);
    rafId = 0;
    document.querySelectorAll('.beat-led.on').forEach((el) => el.classList.remove('on'));
  }
  function startLoop() {
    if (rafId || !SYNC) return;
    lastTick = performance.now();
    rafId = requestAnimationFrame(tick);
  }
  function tick(now) {
    rafId = 0;
    if (!SYNC || (!demoRunning && !ytPlaying)) {
      stopLoop();
      return;
    }
    if (demoRunning) {
      position += Math.max(0, now - lastTick) / 1000;
      if (position >= SYNC.duration) {
        position = SYNC.duration;
        updateSyncAtTime(position);
        stopDemo();
        return;
      }
    } else {
      const t = ytPlayer.getCurrentTime();
      if (seekHold && (now > seekHold.until || (t > seekHold.target - 0.05 && t < seekHold.target + 1.5))) seekHold = null;
      if (!seekHold && typeof t === 'number' && !Number.isNaN(t)) position = t;
    }
    lastTick = now;
    updateSyncAtTime(position);
    rafId = requestAnimationFrame(tick);
  }

  $('btn-demo-timer').addEventListener('click', () => {
    if (demoRunning) {
      stopDemo();
      return;
    }
    if (!SYNC) return;
    pausePlayer();
    if (position >= SYNC.duration - 0.5) position = 0;
    demoRunning = true;
    setDemoButton();
    startLoop();
  });

  // target 是歌曲時間軸上的時間；扣掉校正值後才是影片時間，點哪一句就停在哪一句
  function seekMvTo(target) {
    if (!SYNC) return;
    position = Math.max(0, Math.min(SYNC.duration, target - syncOffset));
    if (playerMode === 'api' && ytReady) {
      seekHold = { target: position, until: performance.now() + 2500 };
      ytPlayer.seekTo(position, true);
      if (!demoRunning) ytPlayer.playVideo();
    } else if (playerMode === 'idle') {
      renderPoster();
    }
    updateSyncAtTime(position, true);
  }

  function centerLyric(behavior) {
    const el = $(`kline-${last.line}`);
    if (!el) return;
    // 上緣鎖定：桌機保留約 1 句剛唱完的緩衝（76px），手機貼緊頂端（16px）
    const anchor = narrowMv.matches ? 16 : 76;
    kineticScroller.scrollTo({ top: Math.max(0, el.offsetTop - anchor), behavior });
  }

  function lastIndexAt(list, t) {
    let idx = 0;
    for (let i = 0; i < list.length && t >= list[i].start; i++) idx = i;
    return idx;
  }

  function updateSyncAtTime(rawTime, forceCenter = false) {
    if (!SYNC) return;
    // 加一點點容差，避免跳轉到段落起點時因浮點誤差停在前一段
    const t = Math.max(0, rawTime + syncOffset + 0.001);
    const playing = demoRunning || ytPlaying;
    $('mv-time-readout').textContent = `${fmtTime(rawTime)} / ${fmtMMSS(SYNC.duration)}`;

    if (hasPart('map')) updateMap(t);
    if (hasPart('chords')) updateChords(t, playing);
    updateLyrics(t, playing, forceCenter);
    if (hasPart('analyses')) updateCards(t);
  }

  function updateMap(t) {
    const pct = Math.max(0, Math.min(100, (t / SYNC.duration) * 100));
    $('song-playhead').style.left = `${pct.toFixed(2)}%`;
    $('playhead-tag').textContent = fmtMMSS(t);
    $('playhead-tag').style.left = pct > 88 ? '-46px' : '5px';

    const s = lastIndexAt(SYNC.structure, t);
    if (s !== last.sec) {
      last.sec = s;
      const sec = SYNC.structure[s];
      document.querySelectorAll('.sec-block').forEach((el, i) => el.classList.toggle('active', i === s));
      $('map-active-pill').textContent = `${sec.fullLabel} ${fmtMMSS(sec.start)}–${fmtMMSS(sec.end)}${sec.bars ? `（Bars ${sec.bars}）` : ''}`;
      $('map-harmonic-highlight').textContent = sec.harmonicTag ? sec.harmonicTag : '';
    }
  }

  function updateChords(t, playing) {
    const first = SYNC.chords[0].start;
    const beat = t >= first ? Math.floor((t - first) / (60 / SYNC.bpm)) % 4 : -1;
    for (let i = 0; i < 4; i++) $(`led-${i}`).classList.toggle('on', playing && i === beat);

    const c = lastIndexAt(SYNC.chords, t);
    if (c !== last.chord) {
      last.chord = c;
      const cur = SYNC.chords[c];
      const name = (x, none) => (x ? `${x.chord}${x.degree ? ` (${x.degree})` : ''}` : none);
      $('hud-section-label').textContent = `${cur.section} ｜ Bar ${cur.bar}${SYNC.totalBars ? ` / ${SYNC.totalBars}` : ''}`;
      $('chord-now').textContent = cur.chord;
      $('chord-degree').textContent = cur.degree || '';
      $('chord-prev').textContent = name(SYNC.chords[c - 1], '—');
      $('chord-next').textContent = name(SYNC.chords[c + 1], 'END');
      $('chord-theory-note').textContent = cur.note || cur.section;
      glue($('chord-theory-note'));
      document.querySelectorAll('.chord-pill.active').forEach((el) => el.classList.remove('active'));
      const pill = $(`cpill-${c}`);
      pill.classList.add('active');
      const ribbon = $('chord-ribbon');
      ribbon.scrollTo({ left: Math.max(0, pill.offsetLeft - ribbon.offsetLeft - ribbon.clientWidth / 2 + pill.clientWidth / 2), behavior: SMOOTH });
    }
  }

  function updateSubtitleDock(idx, prog, forceText = false) {
    if (!SYNC || !SYNC.lyricLines || !SYNC.lyricLines[idx]) return;
    const line = SYNC.lyricLines[idx];
    const nextLine = SYNC.lyricLines[idx + 1];
    const dock = $('mv-subtitle-dock');
    dock.classList.toggle('is-large', largeLyrics);
    $('sub-dock-prog-fill').style.width = `${prog.toFixed(1)}%`;
    if (forceText || dock.dataset.lineIdx !== String(idx)) {
      dock.dataset.lineIdx = String(idx);
      const label = hasPart('map') && SYNC.structure[last.sec] ? SYNC.structure[last.sec].label : line.section;
      $('sub-dock-time').textContent = fmtMMSS(line.start);
      $('sub-dock-sec').textContent = label;
      const jpEl = $('sub-dock-jp');
      const zhEl = $('sub-dock-zh');
      jpEl.hidden = lyricLangMode === 'zh';
      zhEl.hidden = lyricLangMode === 'jp';
      jpEl.textContent = line.jp;
      zhEl.textContent = line.zh;
      const nextEl = $('sub-dock-next');
      if (nextLine) {
        nextEl.hidden = false;
        nextEl.textContent = `NEXT：${lyricLangMode === 'zh' ? nextLine.zh : nextLine.jp}`;
      } else {
        nextEl.hidden = true;
        nextEl.textContent = '';
      }
    }
  }

  function updateLyrics(t, playing, forceCenter) {
    const l = lastIndexAt(SYNC.lyricLines, t);
    const line = SYNC.lyricLines[l];
    const label = hasPart('map') ? SYNC.structure[last.sec].label : line.section;
    if ($('kinetic-sec-badge').textContent !== label) $('kinetic-sec-badge').textContent = label;
    const prog = Math.max(0, Math.min(100, ((t - line.start) / Math.max(0.2, line.end - line.start)) * 100));
    $(`kfill-${l}`).style.width = `${prog.toFixed(1)}%`;
    const changed = l !== last.line;
    if (changed) {
      last.line = l;
      kineticScroller.querySelectorAll('.k-line').forEach((el, i) => {
        el.classList.toggle('active', i === l);
        el.classList.toggle('is-near', Math.abs(i - l) === 1);
      });
      if (autoScrollLyrics && (forceCenter || (playing && performance.now() > userManualScrollUntil))) centerLyric(SMOOTH);
    }
    updateSubtitleDock(l, prog, changed);
  }

  function updateCards(t) {
    const a = lastIndexAt(SYNC.analyses, t);
    if (a !== last.card) {
      last.card = a;
      document.querySelectorAll('.analysis-card').forEach((el, i) => el.classList.toggle('active', i === a));
    }
  }

  // ---------- 播放器 ----------
  function playerHolder() {
    $('yt-aspect').innerHTML = '<div id="yt-mv-player"></div>';
  }

  function renderPoster() {
    playerMode = 'idle';
    const v = currentVideo;
    const label = position > 0.5 ? `從 ${fmtMMSS(position)} 播放` : '播放影片';
    $('yt-aspect').innerHTML = `
      <button type="button" class="yt-poster" id="yt-poster" aria-label="${label}：${esc(videoTitle(v))}">
        <img src="https://i.ytimg.com/vi/${v.id}/hq720.jpg" alt="" width="1280" height="720" loading="lazy" />
        <span class="yt-poster-play">${label}</span>
      </button>`;
  }

  function showPlayerNote(msg) {
    $('player-note').hidden = !msg;
    $('player-note').textContent = msg || '';
  }

  function useFallbackIframe() {
    playerMode = 'iframe';
    ytPlayer = null;
    ytReady = false;
    ytPlaying = false;
    const v = currentVideo;
    $('yt-aspect').innerHTML = `<iframe src="https://www.youtube.com/embed/${v.id}?rel=0&playsinline=1&start=${Math.floor(position)}" allow="autoplay; encrypted-media; picture-in-picture" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen title="${esc(videoTitle(v))}"></iframe>`;
    showPlayerNote(hasSync(v) ? 'YouTube 同步功能載入失敗，影片仍可播放；歌詞請改用「模擬時間軸」。' : '');
  }

  let ytApiPromise = null;
  function loadYtApi() {
    if (ytApiPromise) return ytApiPromise;
    ytApiPromise = new Promise((resolve, reject) => {
      if (window.YT && window.YT.Player) {
        resolve();
        return;
      }
      const timer = setTimeout(() => reject(new Error('timeout')), 12000);
      window.onYouTubeIframeAPIReady = () => { clearTimeout(timer); resolve(); };
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      tag.onerror = () => { clearTimeout(timer); reject(new Error('load')); };
      document.head.appendChild(tag);
    });
    ytApiPromise.catch(() => { ytApiPromise = null; });
    return ytApiPromise;
  }

  function startPlayer() {
    stopDemo();
    showPlayerNote('');
    playerMode = 'loading';
    $('yt-poster').querySelector('.yt-poster-play').textContent = '載入中…';
    loadYtApi().then(createPlayer).catch(useFallbackIframe);
  }

  function createPlayer() {
    playerHolder();
    playerMode = 'api';
    ytReady = false;
    const wanted = currentVideo.id;
    ytPlayer = new window.YT.Player('yt-mv-player', {
      videoId: wanted,
      playerVars: { playsinline: 1, rel: 0, autoplay: 1, start: Math.floor(position) },
      events: {
        onReady: () => {
          ytReady = true;
          if (currentVideo.id !== wanted) loadCurrentInPlayer(); // 載入途中又換了影片
          else if (currentRoute !== 'mv') ytPlayer.pauseVideo();
        },
        onStateChange: (ev) => {
          const data = ytPlayer.getVideoData ? ytPlayer.getVideoData() : null;
          const sameVideo = !data || !data.video_id || data.video_id === currentVideo.id;
          ytPlaying = ev.data === 1 && sameVideo;
          if (ytPlaying) {
            showPlayerNote('');
            stopDemo();
            startLoop();
          } else if (!demoRunning) stopLoop();
        },
        onError: (ev) => {
          ytPlaying = false;
          stopLoop();
          const local = window.location.protocol === 'file:';
          showPlayerNote(
            ev.data === 153 || local
              ? 'YouTube 不允許從本機檔案直接播放。請用下方「在 YouTube 開啟」，或雙擊專案資料夾裡的「開啟網站.command」開啟本站。'
              : '這支影片目前無法在站內播放，請用下方「在 YouTube 開啟」。'
          );
        }
      }
    });
  }

  function loadCurrentInPlayer() {
    showPlayerNote('');
    if (playerMode === 'api' && ytReady) ytPlayer.loadVideoById(currentVideo.id);
    else if (playerMode === 'iframe') useFallbackIframe();
  }

  function pausePlayer() {
    if (playerMode === 'api' && ytReady) ytPlayer.pauseVideo();
    else if (playerMode === 'iframe') renderPoster();
  }

  // 窄螢幕單欄時的順序：影片＋字幕條（sticky）→ 歌詞 → 曲式架構 → 播放工具與影片資料 → 和弦；
  // 桌機劇院模式時：MV＋字幕條＋控制列 → 完整歌詞 → 曲式架構 → 和弦。
  // 播放器本身不動，搬動 iframe 會讓影片重新載入
  const narrowMv = window.matchMedia('(max-width: 980px)');
  function syncTheaterMode() {
    const active = theaterMode && !!SYNC && !narrowMv.matches;
    $('mv-studio-grid').classList.toggle('is-theater', active);
    const btn = $('btn-theater-mode');
    if (btn) {
      btn.setAttribute('aria-pressed', String(theaterMode));
      btn.classList.toggle('btn-primary', theaterMode);
      btn.textContent = theaterMode ? '預設檢視' : '劇院模式';
    }
    placeMvParts();
  }
  function placeMvParts() {
    const tools = [document.querySelector('.mv-controls-strip'), $('mv-info')];
    const chords = document.querySelector('.chord-hud-card');
    const songMap = $('song-map-card');
    if (narrowMv.matches) {
      $('mv-below').append(...tools);
      $('mv-studio-grid').append(songMap, $('mv-below'), chords);
    } else if (theaterMode && SYNC) {
      document.querySelector('.video-player-card').append(...tools);
      document.querySelector('.mv-left-col').append(chords);
      $('mv-studio-grid').append(songMap);
    } else {
      $('mv-studio-grid').before(songMap);
      document.querySelector('.video-player-card').append(...tools);
      document.querySelector('.mv-left-col').append(chords);
    }
  }
  $('btn-theater-mode').addEventListener('click', () => {
    theaterMode = !theaterMode;
    try { localStorage.setItem(THEATER_KEY, theaterMode ? '1' : '0'); } catch {}
    syncTheaterMode();
    if (SYNC) centerLyric('auto');
  });
  syncTheaterMode();
  narrowMv.addEventListener('change', () => {
    syncTheaterMode();
    if (SYNC) centerLyric('auto');
  });

  $('yt-aspect').addEventListener('click', (e) => {
    if (e.target.closest('#yt-poster') && playerMode === 'idle') startPlayer();
  });

  // =========================================================
  // 6. BOOTSTRAP
  // =========================================================
  renderFilterChips();
  syncFilterChips();
  refreshSchedule();
  renderSuiProfile();
  renderIgWall();
  renderShortsGrid();
  renderVideoPicker();
  // 字型載入、換頁顯示、轉向都會改變這一排的寬度，變了就重新對準
  const rowSize = new ResizeObserver(() => revealVideoBtn('instant'));
  document.querySelectorAll('.video-group').forEach((el) => rowSize.observe(el));
  renderPoster();
  selectVideo(currentVideo.id, { updateHash: false });
  glue(document.body); // 寫在 index.html 的固定文字
  setRoute(window.location.hash.replace('#', '') || 'home', false);
})();
