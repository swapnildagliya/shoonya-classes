// ws-embed.js — Shoonya style page embed
// Served from: https://schooljaar.shoonyadance.com/ws-embed.js  ← the LIVE host.
//   ⚠️ This line used to say classes.shoonyadance.com. It was wrong, and it cost a session:
//   all 24 Squarespace style pages load the schooljaar copy. `classes` and `styles` serve
//   older copies of this file that NOTHING loads. The classes URL is aspirational — left over
//   from a subdomain rename that was prepared and REVERTED (truth/decisions.md §599: GitHub
//   Pages 404s the old domain instead of redirecting, so there is no zero-downtime path with
//   one repo). Deploy to `shoonya-website`; the other two repos are not load-bearing.
// v6 · 2026-06-19 — inject Course/CourseInstance JSON-LD per style page from the
//                   feed (style/level/day/time/dates/teacher/studio), so weekly
//                   classes are machine-readable for search + answer engines.
//                   No price/Offer yet (prices are computed tiers — add later).
// v5.1 · 2026-06-19 — match buttons to cards by day + START TIME (was day-only,
//                   which piled both same-day levels onto one per-level card).
//                   Time parsing accepts ":" / "." / "u"/"h" (NL Weglot renders
//                   "18.30 uur"). Card-title level number as fallback if no time.
// v5 · 2026-06-19 — add inline "Add your classes to your calendar" buttons after
//                   the date list: one direct .ics download per class/level, built
//                   from the live publicSchedule feed (holiday + teacher-break aware).
// v4 · 2026-06-10 — auto-hide stale "Spring 2026 classes still running" notes
//                   baked into older Level/Pricing blocks, from 14 Jun onward
// v3 · 2026-06-09 — drop-in packs moved to the Block Studio levels block (not the
//                   embed); Yoga "also" card now reads "Tue & Wed · Open"
//
// Usage — replace the Practical code block on any style page with:
//   <div id="ws-prac-root"></div>
//   <script src="https://classes.shoonyadance.com/ws-embed.js"></script>
//
// The script reads window.location.pathname, finds the matching page data,
// and injects the Practical + Also at Shoonya block automatically.
// Update this file → all style pages get the change on next load.
// Cache-bust by appending ?v=YYYYMMDD to the src in Squarespace if needed.

(function () {
  'use strict';

  // ── Canonical slug map ────────────────────────────────────────────────────
  // Single source of truth for all style page URLs on www.shoonyadance.com.
  // Update here when a slug changes — all "Also at Shoonya" cards inherit it.
  var SLUGS = {
    'Argentine Tango':         '/argentijnse-tango-danslessen-gent',
    'Flamenco':                '/flamenco-danslessen-in-gent',
    'Ballet':                  '/ballet-voor-volwassenen-in-gent',
    'Kizomba':                 '/kizomba-danslessen-in-gent',
    'Bachata':                 '/bachata-dance-classes-in-ghent',
    'Cuban Salsa':             '/cuban-salsa-in-gent',
    'Rueda de Casino':         '/rueda-de-casino-danslessen-gent',
    'Lindy Hop':               '/lindy-hop-danslessen-in-gent',
    'Solo Jazz':               '/solo-jazz-danslessen-in-gent',
    'Tap Dance':               '/tapdans-lessen-in-gent',
    'Raqs Sharqi':             '/raqs-sharqi-danslessen-in-gent',
    'African Congolese Dance': '/afrikaanse-congolese-dans-gent',
    'Burlesque':               '/burlesque-lessen-in-gent',
    'Cissy Ball':              '/cissy-ball-danslessen-in-gent',
    'Bollyfolk':               '/bollyfolk-danslessen-in-gent',
    'Bollywood':               '/bollywood-danslessen-in-gent',
    'Bhangra':                 '/bhangra-danslessen-in-gent',
    'Indian Semi-Classical':   '/kathak-danslessen-in-gent',
    'Yoga':                    '/yoga-lessen-in-gent',
    'Indian Dance Technique':  '/indian-dance-in-belgium',
    'Pilates for Dancers':     '/pilates-voor-dansers-gent',
    'Bachata Solo Style':      '/bachata-solo-style-gent',
    'Oriental Flow':           '/oriental-flow-gent'
  };

  // ── Add-to-calendar (inline .ics download) ────────────────────────────────
  // Style pages list session dates as plain display text (no machine dates), so
  // we pull the real per-class dates from the same publicSchedule feed the
  // schedule page uses (holiday- AND teacher-break-aware), and build the .ics
  // in-browser. One file → all pages; downloads right on the style page, no jump.
  var SCHED_FEED = 'https://script.google.com/macros/s/AKfycbwh9PSrNxMUkBaMayhyfnU3XDzL76khEm7RL932CJ83qqm7dTG9afA-WB1cZYKSrcs3/exec';
  var SCHED_SEMESTER = 'Semester 1 — 2026/2027';
  var _feedPromise = null;

  function styleForPath(path) {
    for (var name in SLUGS) { if (SLUGS[name] === path) return name; }
    return null;
  }

  function stylePagePath() {
    var path = (window.location.pathname || '').replace(/\/$/, '').toLowerCase();
    return path.replace(/^\/nl(?=\/)/, '');
  }

  // Style names in the feed do not always match the SLUGS keys exactly. The sheet carries
  // "Raqs Sharqi (bellydance)" while SLUGS says "Raqs Sharqi", and an exact lowercase compare
  // silently produced NO add-to-calendar buttons on that page — for months, invisibly, because
  // the page otherwise looks fine. Normalise by dropping any trailing parenthetical and
  // collapsing whitespace before comparing. Fixes the class of bug, not just this one name.
  function styleKey(s) {
    return String(s || '').toLowerCase().replace(/\s*\([^)]*\)\s*$/, '').replace(/\s+/g, ' ').trim();
  }
  function sameStyle(a, b) { return styleKey(a) === styleKey(b); }

  // ONE shared in-flight promise for the whole page — both the calendar buttons and the
  // Levels block read it. Never add a second fetch of this URL: two concurrent requests to
  // the same Apps Script /exec get serialised per user and one of them comes back 404.
  //
  // Retry, because a single request is not reliable either: /exec 302s to
  // script.googleusercontent.com and that hop intermittently 404s. A miss used to mean the
  // Levels block silently rendered nothing (observed live on Kizomba, 2026-08-12), so a
  // transient blip must not be indistinguishable from "no data". Three attempts, ~600ms
  // apart; still resolves null if all fail, so a genuine outage degrades to "no block"
  // rather than a broken page.
  function fetchSchedule() {
    if (_feedPromise) return _feedPromise;
    var url = SCHED_FEED + '?action=publicSchedule&semester=' + encodeURIComponent(SCHED_SEMESTER);
    // 4 attempts with widening backoff (0.6s / 1.2s / 2.4s). The endpoint 404s often enough
    // that three was not always sufficient.
    // Per-attempt timeout. Measured 2026-08-12: a SUCCESSFUL response takes 3–9s, but a
    // failing one sat for ~14s before returning 404. Without a cap, one bad attempt costs
    // more than the whole retry chain. 12s is above the slowest observed success and below
    // the observed failure, so it cuts dead requests without killing slow-but-good ones.
    var attempt = function (n) {
      var ctl = (typeof AbortController === 'function') ? new AbortController() : null;
      var timer = setTimeout(function () { if (ctl) try { ctl.abort(); } catch (e) {} }, 12000);
      return fetch(url, ctl ? { signal: ctl.signal } : undefined)
        .then(function (r) { clearTimeout(timer); return r.ok ? r.json() : null; })
        .then(function (j) { return (j && j.ok && Array.isArray(j.slots)) ? j.slots : null; })
        .catch(function () { clearTimeout(timer); return null; })
        .then(function (slots) {
          if (slots || n >= 4) return slots;
          var wait = 600 * Math.pow(2, n - 1);
          return new Promise(function (res) { setTimeout(res, wait); }).then(function () { return attempt(n + 1); });
        });
    };

    // Cache, for two distinct reasons:
    //  1. SPEED — the Apps Script round-trip is ~4s on a good run and longer when it retries,
    //     which a visitor reads as "there is nothing here". A fresh cache paints instantly,
    //     including when moving between style pages.
    //  2. RESILIENCE — when every retry fails (it happens), a STALE cache is served rather
    //     than nothing. Slightly old class times beat a blank section by a mile. Only a
    //     first-ever visitor during an outage now sees no block at all.
    // The schedule changes a few times a semester, so 30 min of staleness is harmless.
    var fresh = _readFeedCache(false);
    if (fresh) { _feedPromise = Promise.resolve(fresh); return _feedPromise; }

    _feedPromise = attempt(1).then(function (slots) {
      if (slots) { _writeFeedCache(slots); return slots; }
      var stale = _readFeedCache(true);          // any age — better than an empty section
      if (stale) { try { console.warn('[ws-levels] feed unreachable — serving cached schedule'); } catch (e) {} }
      return stale;
    });
    return _feedPromise;
  }

  var FEED_CACHE_KEY = 'ws_sched_v1_' + SCHED_SEMESTER;
  var FEED_CACHE_TTL = 30 * 60 * 1000;

  // allowStale=true ignores the TTL — used only as the last resort when the feed is down.
  function _readFeedCache(allowStale) {
    try {
      var raw = localStorage.getItem(FEED_CACHE_KEY);
      if (!raw) return null;
      var o = JSON.parse(raw);
      if (!o || !Array.isArray(o.slots) || !o.slots.length || !o.t) return null;
      if (!allowStale && Date.now() - o.t > FEED_CACHE_TTL) return null;   // keep it: may serve stale later
      return o.slots;
    } catch (e) { return null; }   // private mode / quota / bad JSON → just fetch
  }

  function _writeFeedCache(slots) {
    try { localStorage.setItem(FEED_CACHE_KEY, JSON.stringify({ t: Date.now(), slots: slots })); } catch (e) {}
  }

  // Accept ":" (feed/EN), "." and "u"/"h" (NL/Weglot renders "18.30 uur" / "18u30").
  function hhmm(s) { var m = String(s).match(/(\d{1,2})[:.uh](\d{2})/i); return m ? (('0' + m[1]).slice(-2) + ':' + m[2]) : ''; }

  // Empty slotDates in the feed = full-term class → compute the STANDARD calendar
  // (school holidays only), exactly as the schedule page does. NOT "no dates".
  var TERM = { start: '2026-09-14', end: '2027-01-30' };
  var HOLIDAYS = [{ start: '2026-11-01', end: '2026-11-08' }, { start: '2026-12-20', end: '2027-01-10' }];
  var DAY_IDX = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
  function computeStdDates(dayCode) {
    var tgt = DAY_IDX[dayCode]; if (tgt == null) return [];
    var end = new Date(TERM.end + 'T12:00:00');
    var hol = HOLIDAYS.map(function (h) { return [new Date(h.start + 'T00:00:00').getTime(), new Date(h.end + 'T23:59:59').getTime()]; });
    var d = new Date(TERM.start + 'T12:00:00');
    while (d.getDay() !== tgt) d.setDate(d.getDate() + 1);
    var out = [];
    while (d.getTime() <= end.getTime()) {
      var iso = d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
      var t = d.getTime();
      if (!hol.some(function (h) { return t >= h[0] && t <= h[1]; })) out.push(iso);
      d.setDate(d.getDate() + 7);
    }
    return out;
  }
  function sessionDates(slot) { return (slot.slotDates && slot.slotDates.length) ? slot.slotDates : computeStdDates(slot.day); }

  // Build a multi-VEVENT .ics (one event per session — same logic as the schedule
  // page; DTSTART+RDATE silently drops dates in Apple/Google one-shot import).
  function buildICS(slot) {
    var dates = sessionDates(slot);
    var start = hhmm(slot.start), end = hhmm(slot.end);
    if (!dates.length || !start || !end) return null;
    var dt = function (d, t) { return d.replace(/-/g, '') + 'T' + t.replace(':', '') + '00'; };
    var e2 = function (v) { return String(v).replace(/([,;\\])/g, '\\$1').replace(/\n/g, '\\n'); };
    var slug = (slot.style + '-' + slot.day + '-' + (slot.studio || '') + '-' + start).toLowerCase().replace(/[^a-z0-9]+/g, '-');
    var summary = e2(slot.style + ' · Shoonya');
    var loc = e2((slot.studioName || slot.studio || '') + ' · Shoonya Dance Centre, Stapelplein 41, 9000 Gent');
    var desc = e2((slot.level || '') + (slot.teacher ? ' · with ' + slot.teacher : '') + '. Class times only.');
    var L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Shoonya Dance Centre//Styles//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
      'BEGIN:VTIMEZONE', 'TZID:Europe/Brussels',
      'BEGIN:DAYLIGHT', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0200', 'TZNAME:CEST', 'DTSTART:19700329T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', 'END:DAYLIGHT',
      'BEGIN:STANDARD', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0100', 'TZNAME:CET', 'DTSTART:19701025T030000', 'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU', 'END:STANDARD',
      'END:VTIMEZONE'];
    dates.forEach(function (d) {
      L.push('BEGIN:VEVENT', 'UID:' + slug + '-' + d.replace(/-/g, '') + '@styles.shoonyadance.com',
        'DTSTART;TZID=Europe/Brussels:' + dt(d, start), 'DTEND;TZID=Europe/Brussels:' + dt(d, end),
        'SUMMARY:' + summary, 'LOCATION:' + loc, 'DESCRIPTION:' + desc, 'END:VEVENT');
    });
    L.push('END:VCALENDAR');
    return L.join('\r\n');
  }

  // ── Drop-in packs ─────────────────────────────────────────────────────────
  // The casual-attendance classes (Pilates, Wednesday Yoga) offer
  // 3- and 5-session packs instead of single drop-ins. Same Zoho workshop form
  // for all three — the pack/event is selected inside the form.
  // NB: Zoho lists these under "Festivals & Events" (no native drop-in type yet).
  var DROPIN_URL = 'https://links.shoonyadance.com/go/workshop/';
  var DROPIN_PACKS = [
    { label: '3 sessions', price: '€40.50' },
    { label: '5 sessions', price: '€67.50' }
  ];

  // ── Per-page data ─────────────────────────────────────────────────────────
  // Keys = Squarespace page path (no trailing slash, lowercase).
  // also[] = [styleName, meta] — styleName must match a key in SLUGS above.
  // dropinPacks = { note, packs, url } — renders the drop-in pack section.
  var PAGES = {
    '/argentijnse-tango-danslessen-gent': {
      wear:  'Comfortable, form-fitting dancewear. Smooth-soled dance shoes that allow you to pivot easily — thick socks work fine for beginners.',
      bring: 'Water bottle. Dance shoes (or thick socks to start).',
      partner: { required: true },
      also:  [['Bachata','Tuesday · L1/L2/L3'],['Cuban Salsa','Monday · L1/L2/L3/L4'],['Flamenco','Tuesday · L1/L2/L3']]
    },
    '/flamenco-danslessen-in-gent': {
      wear:  'Comfortable clothing you can move freely in. A flamenco skirt is welcome but not required. Flamenco heels or chapins (lace boots) — change into dance shoes outside the studio, no street shoes inside.',
      bring: 'Water bottle.',
      shoeGuide: {
        brands: [
          { name: 'Senovilla',      note: 'Professional, excellent sound',  badge: 'BEST' },
          { name: 'Gallardo',       note: 'Oldest brand, very reliable' },
          { name: 'Antonio Garcia', note: 'Solid professional option' },
          { name: 'Begoña Cervera', note: 'Beautiful — mostly high heels' },
          { name: 'Menkes',         note: 'Reliable professional brand' },
          { name: 'Artefyl',        note: 'Sturdy but hard sole' },
          { name: 'Sodanza',        note: 'Semi-professional, lower price' }
        ],
        advice: 'Invest in a professional-level shoe — it improves your dancing immediately. Avoid open-sided models. Chapins (lace boots) are a great alternative to heels. Max heel height 5 cm. Width: normal (A) or extra wide (AA). Material: leather lasts longer, suede adapts faster. Some shoes take weeks to break in — borrow from a classmate before buying online.',
        whereToBuy: [
          { name: 'Flamencoschool La Juana', location: 'Houthalen-Helchteren (has a shop)' },
          { name: 'The Danceshop',           location: 'Lille, France (Begoña Cervera)' }
        ]
      },
      also:  [['Ballet','Friday · L1/L2/L3'],['Indian Semi-Classical','Wednesday · L2'],['Tap Dance','Mon–Sat · L1–L4']]
    },
    '/professional-morning-training-gent': {
      wear:  'Whatever you feel comfortable moving in — this is a space to just be yourself. Socks or bare feet; whatever you are used to. No street shoes in the studio.',
      bring: 'Water bottle. Small hand towel for sweat.',
      also:  [['Ballet','Mon & Thu mornings · Int/Adv'],['Pilates for Dancers','Tuesday · Open'],['Yoga','Tue & Wed · Open']]
    },
    '/ballet-voor-volwassenen-in-gent': {
      wear:  'Comfortable, form-fitting dancewear. Ballet shoes or socks — no street shoes in the studio.',
      bring: 'Water bottle. Small hand towel for sweat.',
      also:  [['Yoga','Tue & Wed · Open'],['Flamenco','Tuesday · L1/L2/L3'],['Indian Dance Technique','Tuesday · Open']]
    },
    '/kizomba-danslessen-in-gent': {
      wear:  'Comfortable, form-fitting dancewear. Appropriate dance shoes or socks.',
      bring: 'Water bottle.',
      partner: { required: true },
      also:  [['African Congolese Dance','Saturday · Open'],['Argentine Tango','Thursday · L1 & L2'],['Bachata','Tuesday · L1/L2/L3']]
    },
    '/bachata-dance-classes-in-ghent': {
      wear:  'Indoor dance shoes with suede or smooth leather soles — or socks. No street shoes in the studio.',
      bring: 'Water bottle. Dance shoes (or thick socks to start).',
      partner: { required: true, evening: { text: '2nd Friday of the month, 20:00–01:00', url: '/calendar' }, guide: 'No prior Bachata? Start at Level 1. Some experience? Level 2. Speak with us before joining Level 3.' },
      also:  [['Cuban Salsa','Monday · L1/L2/L3/L4'],['Rueda de Casino','Thursday · L1/L2'],['Argentine Tango','Thursday · L1 & L2']]
    },
    '/cuban-salsa-in-gent': {
      wear:  'Comfortable, form-fitting dancewear. Appropriate dance shoes or socks.',
      bring: 'Water bottle.',
      partner: { required: true, evening: { text: '2nd Friday of the month, 20:00–01:00', url: '/calendar' } },
      also:  [['Bachata','Tuesday · L1/L2/L3'],['Rueda de Casino','Thursday · L1/L2'],['Flamenco','Tuesday · L1/L2/L3']]
    },
    '/rueda-de-casino-danslessen-gent': {
      wear:  'Comfortable, form-fitting dancewear. Appropriate dance shoes or socks.',
      bring: 'Water bottle.',
      partner: { required: true, evening: { text: '2nd Friday of the month, 20:00–01:00', url: '/calendar' }, guide: 'Spring 2027 levels 1 and 2 are only for partners who both took Rueda at Shoonya in autumn 2026.', guideNL: 'Voor niveau 1 en 2 in de lente van 2027 moeten beide partners in het najaar van 2026 Rueda bij Shoonya hebben gevolgd.' },
      also:  [['Bachata','Tuesday · L1/L2/L3'],['Lindy Hop','Wednesday · L1/L2'],['African Congolese Dance','Saturday · Open']]
    },
    '/lindy-hop-danslessen-in-gent': {
      wear:  'Comfortable, form-fitting dancewear. Appropriate dance shoes or socks.',
      bring: 'Water bottle.',
      also:  [['Solo Jazz','Wednesday · Open'],['Argentine Tango','Thursday · L1 & L2'],['Tap Dance','Mon–Sat · L1–L4']]
    },
    '/solo-jazz-danslessen-in-gent': {
      wear:  'Comfortable, form-fitting dancewear. Appropriate dance shoes or socks.',
      bring: 'Water bottle.',
      also:  [['Lindy Hop','Wednesday · L1/L2'],['Tap Dance','Mon–Sat · L1–L4'],['Burlesque','Monday · L1/L2']]
    },
    '/tapdans-lessen-in-gent': {
      wear:  'Tap dance shoes. Beginners: shoes are available to borrow free of charge for your first year — no purchase needed to start.',
      bring: 'Water bottle.',
      also:  [['Lindy Hop','Wednesday · L1/L2'],['Solo Jazz','Wednesday · Open'],['Flamenco','Tuesday · L1/L2/L3']]
    },
    '/raqs-sharqi-danslessen-in-gent': {
      wear:  'Comfortable, stretchy clothing. Come barefoot.',
      bring: 'Water bottle.',
      also:  [['Flamenco','Tuesday · L1/L2/L3'],['Bachata','Tuesday · L1/L2/L3'],['Bollywood','Thursday · L2 & L3']]
    },
    '/afrikaanse-congolese-dans-gent': {
      wear:  'Comfortable, form-fitting dancewear. Appropriate dance shoes or socks.',
      bring: 'Water bottle.',
      also:  [['Kizomba','Wednesday · L1/L2/L3'],['Raqs Sharqi','Monday · L1/L2/L3'],['Bhangra','Wednesday · L2']]
    },
    '/burlesque-lessen-in-gent': {
      wear:  'Comfortable, form-fitting dancewear. Appropriate dance shoes or socks.',
      bring: 'Water bottle.',
      also:  [['Cissy Ball','Monday · Open'],['Solo Jazz','Wednesday · Open'],['Oriental Flow','Saturday · Open']]
    },
    '/cissy-ball-danslessen-in-gent': {
      wear:  'Comfortable, form-fitting dancewear. Appropriate dance shoes or socks.',
      bring: 'Water bottle.',
      also:  [['Burlesque','Monday · L1/L2'],['Argentine Tango','Thursday · L1 & L2'],['Indian Dance Technique','Tuesday · Open']]
    },
    '/bollyfolk-danslessen-in-gent': {
      wear:  'Comfortable dancewear. Come barefoot — no shoes in Studio Aakash.',
      bring: 'Water bottle.',
      also:  [['Yoga','Tue & Wed · Open'],['Bollywood','Thursday · L2 & L3'],['Flamenco','Tuesday · L1/L2/L3']]
    },
    '/bollywood-danslessen-in-gent': {
      wear:  'Comfortable dancewear. Come barefoot — no shoes in Studio Aakash.',
      bring: 'Water bottle.',
      also:  [['Bhangra','Wednesday · L2'],['Bollyfolk','Tuesday · Open'],['Raqs Sharqi','Monday · L1/L2/L3']]
    },
    '/bhangra-danslessen-in-gent': {
      wear:  'Comfortable dancewear. Come barefoot — no shoes in Studio Aakash.',
      bring: 'Water bottle.',
      also:  [['Bollyfolk','Tuesday · Open'],['Bollywood','Thursday · L2 & L3'],['Indian Semi-Classical','Wednesday · L2']]
    },
    '/kathak-danslessen-in-gent': {
      wear:  'Comfortable dancewear. Come barefoot — no shoes in Studio Aakash.',
      bring: 'Water bottle. Ghungroo (ankle bells) if you have them.',
      also:  [['Indian Dance Technique','Tuesday · Open'],['Bollyfolk','Tuesday · Open'],['Bollywood','Thursday · L2 & L3']]
    },
    '/yoga-lessen-in-gent': {
      wear:  'Comfortable, stretchy clothing. Come barefoot.',
      bring: 'Water bottle. Yoga mat if you have one — mats available at Shoonya. Using a studio mat? Bring a yoga towel to lay over it. Small hand towel for sweat.',
      dropinPacks: {
        note:  'Prefer flexibility? Choose any dates from the Wednesday schedule above and come for 3 or 5 sessions — no semester commitment needed.',
        packs: DROPIN_PACKS,
        url:   DROPIN_URL
      },
      also:  [['Indian Dance Technique','Tuesday · Open'],['Bollyfolk','Tuesday · Open'],['Pilates for Dancers','Tuesday · Open']]
    },
    '/indian-dance-in-belgium': {
      wear:  'Comfortable dancewear. Come barefoot — no shoes in Studio Aakash.',
      bring: 'Water bottle.',
      also:  [['Yoga','Tue & Wed · Open'],['Bollyfolk','Tuesday · Open'],['Ballet','Friday · L1/L2/L3']]
    },
    '/pilates-voor-dansers-gent': {
      wear:  'Comfortable, stretchy clothing. Barefoot or grip socks.',
      bring: 'Water bottle. Yoga mat if you have one — mats available at Shoonya. Using a studio mat? Bring a yoga towel to lay over it. Small hand towel for sweat.',
      dropinPacks: {
        note:  'Prefer flexibility? Choose any dates from the schedule above and come for 3 or 5 sessions — no semester commitment needed.',
        packs: DROPIN_PACKS,
        url:   DROPIN_URL
      },
      also:  [['Yoga','Tue & Wed · Open'],['Raqs Sharqi','Monday · L1/L2/L3']]
    },
    '/bachata-solo-style-gent': {
      wear:  'Indoor dance shoes with suede or smooth leather soles — or socks.',
      bring: 'Water bottle.',
      also:  [['Bachata','Tuesday · L1/L2/L3'],['Cuban Salsa','Monday · L1/L2/L3/L4'],['Rueda de Casino','Thursday · L1/L2']]
    },
    '/oriental-flow-gent': {
      wear:  'Comfortable dancewear you can move freely in. Barefoot or soft dance shoes.',
      bring: 'Water bottle. Hip scarf optional.',
      also:  [['Raqs Sharqi','Monday · Open'],['Kizomba','Wednesday · Open'],['Burlesque','Thursday · L1/L2']]
    }
  };

  // ── Component CSS ─────────────────────────────────────────────────────────
  var COMP_CSS = [
    '.wsep-prac{width:100%;font-family:\'PT Serif\',Georgia,serif;}',
    '.wsep-prac .sec-label{font-size:.72rem;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:#1a1a1a;margin:0 0 .5rem;}',
    '.wsep-prac h2.section-h{font-family:\'Marcellus\',serif;font-weight:400;font-size:1.6rem;color:#1a1a1a;margin:0 0 1.25rem;}',
    '.wsep-prac .prac-grid{display:grid;grid-template-columns:1fr 1fr;gap:1.5rem 2rem;margin-bottom:2rem;}',
    '@media(max-width:700px){.wsep-prac .prac-grid{grid-template-columns:1fr;}}',
    '.wsep-prac .prac-item h4{font-family:\'Marcellus\',serif;font-weight:400;font-size:1rem;color:#1a1a1a;margin:0 0 .4rem;}',
    '.wsep-prac .prac-item p{font-size:.88rem;color:#444;margin:0;line-height:1.55;}',
    '.wsep-prac .also-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:1rem;margin-top:.75rem;}',
    '@media(max-width:700px){.wsep-prac .also-grid{grid-template-columns:1fr;}}',
    '.wsep-prac .also-card{position:relative;background:#B564F7;color:#fff;border-radius:10px;padding:1.5rem 1.4rem;transition:opacity .15s;}',
    '.wsep-prac .also-card:hover{opacity:.9;}',
    '.wsep-prac .also-card h3{font-family:\'Marcellus\',serif;font-weight:400;font-size:1.1rem;color:#fff;margin:0 0 .35rem;}',
    '.wsep-prac .also-card .also-meta{font-size:.78rem;color:rgba(255,255,255,.85);margin:0 0 .9rem;}',
    '.wsep-prac .also-card .also-cta{font-size:.72rem;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:#fff;}',
    '.wsep-prac a.also-link,.wsep-prac a.also-link:link,.wsep-prac a.also-link:visited,.wsep-prac a.also-link:hover,.wsep-prac a.also-link:focus,.wsep-prac a.also-link:active{position:absolute;inset:0;display:block;z-index:1;background:transparent!important;background-color:transparent!important;background-image:none!important;color:transparent!important;text-decoration:none!important;border:0!important;box-shadow:none!important;outline:none!important;pointer-events:auto!important;cursor:pointer!important;}',
    '.wsep-prac .wsep-shoe{margin-bottom:2rem;}',
    '.wsep-prac .wsep-shoe-sub{font-size:.68rem;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:#888;margin:0 0 .75rem;}',
    '.wsep-prac .wsep-shoe-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:.5rem .75rem;margin-bottom:1rem;}',
    '@media(max-width:700px){.wsep-prac .wsep-shoe-grid{grid-template-columns:repeat(2,1fr);}}',
    '.wsep-prac .wsep-shoe-item{padding:.5rem .65rem;border-radius:6px;background:#faf8f4;}',
    '.wsep-prac .wsep-shoe-name{font-size:.83rem;font-weight:700;color:#1a1a1a;display:flex;align-items:center;gap:.4rem;flex-wrap:wrap;}',
    '.wsep-prac .wsep-shoe-badge{font-size:.58rem;font-weight:700;letter-spacing:.08em;text-transform:uppercase;background:#1a1a1a;color:#fff;padding:.1rem .35rem;border-radius:3px;}',
    '.wsep-prac .wsep-shoe-note{font-size:.75rem;color:#666;margin-top:.15rem;line-height:1.4;}',
    '.wsep-prac .wsep-shoe-warn .wsep-shoe-note{color:#c0392b;}',
    '.wsep-prac .wsep-shoe-advice{font-size:.83rem;color:#444;line-height:1.6;margin-bottom:.75rem;}',
    '.wsep-prac .wsep-shoe-buy-label{font-size:.68rem;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:#888;margin-bottom:.35rem;}',
    '.wsep-prac .wsep-shoe-buy-list{font-size:.83rem;color:#444;line-height:1.6;}',
    '.wsep-prac .wsep-pi-info{border:1.5px solid #e8dcf8;border-radius:8px;padding:.65rem .9rem;margin-bottom:2rem;display:flex;flex-direction:column;gap:0;}',
    '.wsep-prac .wsep-pi-row{display:flex;gap:.65rem;align-items:flex-start;padding:.55rem 0;border-bottom:1px solid #f0e8fb;}',
    '.wsep-prac .wsep-pi-row:last-child{border-bottom:none;padding-bottom:0;}',
    '.wsep-prac .wsep-pi-row:first-child{padding-top:0;}',
    '.wsep-prac .wsep-pi-icon{font-size:.9rem;margin-top:.1rem;flex-shrink:0;}',
    '.wsep-prac .wsep-pi-text{font-size:.83rem;color:#444;line-height:1.55;}',
    '.wsep-prac .wsep-pi-text strong{color:#1a1a1a;font-weight:700;}',
    '.wsep-prac .wsep-pi-text a,.wsep-prac .wsep-pi-text a:link,.wsep-prac .wsep-pi-text a:visited{color:#B564F7;text-decoration:none;pointer-events:auto!important;cursor:pointer!important;}',
    '.wsep-prac .wsep-pi-text a:hover{text-decoration:underline;}',
    '.wsep-prac .wsep-dropin{border-top:1.5px dashed #d4bef7;padding-top:1.1rem;margin:0 0 2rem;}',
    '.wsep-prac .wsep-dropin-label{font-size:.72rem;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:#B564F7;margin:0 0 .4rem;}',
    '.wsep-prac .wsep-dropin-note{font-size:.85rem;color:#444;line-height:1.55;margin:0 0 .9rem;}',
    '.wsep-prac .wsep-dropin-packs{display:flex;gap:.65rem;margin-bottom:.9rem;}',
    '.wsep-prac .wsep-dropin-pack{flex:1;border:1.5px solid #d4bef7;border-radius:8px;padding:.7rem .75rem;text-align:center;background:#faf4ff;}',
    '.wsep-prac .wsep-dropin-sessions{font-size:.68rem;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:#B564F7;margin-bottom:.2rem;}',
    '.wsep-prac .wsep-dropin-price{font-family:\'Marcellus\',serif;font-size:1.2rem;color:#1a1a1a;}',
    '.wsep-prac a.wsep-dropin-btn,.wsep-prac a.wsep-dropin-btn:link,.wsep-prac a.wsep-dropin-btn:visited,.wsep-prac a.wsep-dropin-btn:hover,.wsep-prac a.wsep-dropin-btn:focus,.wsep-prac a.wsep-dropin-btn:active{display:block;text-align:center;background:transparent!important;color:#B564F7!important;font-family:\'PT Serif\',Georgia,serif!important;font-size:.85rem;font-weight:700;letter-spacing:.04em;text-decoration:none!important;border:1.5px solid #B564F7!important;border-radius:7px;padding:.6rem 1rem;pointer-events:auto!important;cursor:pointer!important;box-shadow:none!important;outline:none!important;}',
    '.wsep-prac a.wsep-dropin-btn:hover{background:#B564F7!important;color:#fff!important;}',
    // Add-to-calendar buttons — sit outside .wsep-prac (next to the date list), so unscoped.
    '.wsep-cal-group{margin:.75rem 0 1.25rem;}',
    '.wsep-cal-head{font-size:.7rem;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:#7E4FBF;margin:0 0 .5rem;}',
    'a.wsep-cal-link,a.wsep-cal-link:link,a.wsep-cal-link:visited,a.wsep-cal-link:hover,a.wsep-cal-link:focus,a.wsep-cal-link:active{display:inline-block;margin:0 .5rem .5rem 0;font-family:\'PT Serif\',Georgia,serif!important;font-size:.82rem;font-weight:700;letter-spacing:.02em;color:#B564F7!important;background:transparent!important;text-decoration:none!important;border:1.5px solid #B564F7!important;border-radius:7px;padding:.5rem .9rem;pointer-events:auto!important;cursor:pointer!important;box-shadow:none!important;outline:none!important;}',
    'a.wsep-cal-link:hover{background:#B564F7!important;color:#fff!important;}'
  ].join('\n');

  // ── Helpers ───────────────────────────────────────────────────────────────

  function esc(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function injectStyles() {
    if (document.getElementById('wsep-css')) return;
    var link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = 'https://fonts.googleapis.com/css2?family=Marcellus&family=PT+Serif:ital,wght@0,400;0,700;1,400&display=swap';
    document.head.appendChild(link);
    var style = document.createElement('style');
    style.id = 'wsep-css';
    style.textContent = COMP_CSS;
    document.head.appendChild(style);
  }

  function buildShoeGuide(guide) {
    if (!guide) return '';
    var brandsHtml = guide.brands.map(function (b) {
      var badge = b.badge ? '<span class="wsep-shoe-badge">' + esc(b.badge) + '</span>' : '';
      return '<div class="wsep-shoe-item' + (b.warn ? ' wsep-shoe-warn' : '') + '">' +
        '<div class="wsep-shoe-name">' + esc(b.name) + badge + '</div>' +
        '<div class="wsep-shoe-note">' + esc(b.note) + '</div>' +
        '</div>';
    }).join('');
    var buyHtml = '';
    if (guide.whereToBuy && guide.whereToBuy.length) {
      var items = guide.whereToBuy.map(function (s) {
        return '<strong>' + esc(s.name) + '</strong> — ' + esc(s.location);
      }).join(' &nbsp;·&nbsp; ');
      buyHtml = '<p class="wsep-shoe-buy-label">Where to buy</p>' +
        '<p class="wsep-shoe-buy-list">' + items + '</p>';
    }
    return '<div class="wsep-shoe">' +
      '<p class="sec-label">Flamenco shoes</p>' +
      '<p class="wsep-shoe-sub">Recommended brands</p>' +
      '<div class="wsep-shoe-grid">' + brandsHtml + '</div>' +
      (guide.advice ? '<p class="wsep-shoe-advice">' + esc(guide.advice) + '</p>' : '') +
      buyHtml +
      '</div>';
  }

  function buildPartnerStrip(partner) {
    if (!partner) return '';
    var rows = [];
    var forumUrl = 'https://www.facebook.com/groups/1405926722822445';
    if (partner.required) {
      rows.push(
        '<div class="wsep-pi-row">' +
          '<span class="wsep-pi-icon" aria-hidden="true">👫</span>' +
          '<span class="wsep-pi-text"><strong>Partner registration required</strong> — please register together with your dance partner. ' +
          'Looking for a partner? <a href="' + forumUrl + '" target="_blank" rel="noopener noreferrer">Join the Shoonya Dance Forum →</a></span>' +
        '</div>'
      );
    }
    if (partner.evening) {
      var pe = partner.evening;
      var peLink = pe.url
        ? '<a href="' + esc(pe.url) + '">' + esc(pe.text) + '</a>'
        : esc(pe.text);
      rows.push(
        '<div class="wsep-pi-row">' +
          '<span class="wsep-pi-icon" aria-hidden="true">🎵</span>' +
          '<span class="wsep-pi-text"><strong>Practice evening</strong> — Salsa &amp; Bachata social: ' + peLink + '</span>' +
        '</div>'
      );
    }
    if (partner.guide) {
      rows.push(
        '<div class="wsep-pi-row">' +
          '<span class="wsep-pi-icon" aria-hidden="true">💬</span>' +
          '<span class="wsep-pi-text"><strong>Which level?</strong> — ' + (partner.guideNL ? '<span data-wg-notranslate><span class="ca-en">'+esc(partner.guide)+'</span><span class="ca-nl">'+esc(partner.guideNL)+'</span></span>' : esc(partner.guide)) + '</span>' +
        '</div>'
      );
    }
    if (!rows.length) return '';
    return '<div class="wsep-pi-info">' + rows.join('') + '</div>';
  }

  function buildDropinPacks(dp) {
    if (!dp || !dp.packs || !dp.packs.length) return '';
    var tiles = dp.packs.map(function (p) {
      return '<div class="wsep-dropin-pack">' +
        '<div class="wsep-dropin-sessions">' + esc(p.label) + '</div>' +
        '<div class="wsep-dropin-price">' + esc(p.price) + '</div>' +
        '</div>';
    }).join('');
    return '<div class="wsep-dropin">' +
      '<p class="wsep-dropin-label">Drop-in packs</p>' +
      (dp.note ? '<p class="wsep-dropin-note">' + esc(dp.note) + '</p>' : '') +
      '<div class="wsep-dropin-packs">' + tiles + '</div>' +
      '<a class="wsep-dropin-btn" href="' + esc(dp.url) + '" target="_blank" rel="noopener noreferrer">Book drop-in pack →</a>' +
      '</div>';
  }

  function buildPractical(data) {
    var cards = data.also.map(function (pair) {
      var name = pair[0], meta = pair[1];
      var slug = SLUGS[name] || '#';
      return '<div class="also-card">' +
        '<h3>' + esc(name) + '</h3>' +
        '<div class="also-meta">' + esc(meta) + '</div>' +
        '<span class="also-cta">View →</span>' +
        '<a class="also-link" href="' + slug + '" aria-label="' + esc(name) + '"></a>' +
        '</div>';
    }).join('');

    return '<div class="wsep-prac">' +
      '<p class="sec-label">Practical</p>' +
      '<div class="prac-grid">' +
        '<div class="prac-item"><h4>What to wear</h4><p>' + esc(data.wear) + '</p></div>' +
        '<div class="prac-item"><h4>What to bring</h4><p>' + esc(data.bring) + '</p></div>' +
      '</div>' +
      buildShoeGuide(data.shoeGuide) +
      buildPartnerStrip(data.partner) +
      // Drop-in packs now live in the Block Studio levels block (per-day cards),
      // NOT here — rendering them in the embed too would duplicate them on the page.
      '<p class="sec-label">Also at Shoonya</p>' +
      '<h2 class="section-h">You might also like</h2>' +
      '<div class="also-grid">' + cards + '</div>' +
      '</div>';
  }

  // ── Seasonal note auto-hide ───────────────────────────────────────────────
  // Older pasted Level/Pricing blocks have a static <p class="spring-note"> baked
  // in at generation time (no build-time date logic). Once spring 2026 has ended
  // (last class 13 Jun 2026) that note reads wrong, so hide it everywhere from
  // 14 Jun onward. Runs on a few delayed passes because Squarespace injects code
  // blocks asynchronously. Safe no-op before the cutoff and on pages with no
  // stale spring note.
  //
  // 2026-08-16: the match was previously the single phrase /spring 2026 classes
  // still running/i, which matched only ONE of the three wordings actually pasted
  // into Squarespace. The other two say "Spring 2026 classes run until 9 June",
  // so they slipped through and were still visible to the public in mid-August —
  // verified live on /kathak-danslessen-in-gent. Matching on /spring 2026/i
  // instead catches every wording, including any future one, which is the whole
  // point of a safety net. The date guard already scopes this to "after spring
  // ended", so hiding ANY spring-2026 note past that date is exactly the intent.
  //
  // This is a NET, not the fix. The real fix is deleting the paragraphs from the
  // Squarespace page bodies — the copy is false ("classes run until 9 June" in
  // August), not merely mislinked. Do not treat this as closing that task.
  function hideExpiredSpringNotes() {
    try {
      if (new Date() < new Date('2026-06-14T00:00:00')) return;
      var notes = document.querySelectorAll('.spring-note');
      for (var i = 0; i < notes.length; i++) {
        if (/spring\s*2026/i.test(notes[i].textContent || '')) {
          notes[i].style.display = 'none';
        }
      }
    } catch (e) {}
  }

  // ── Hero CTA safety repair ───────────────────────────────────────────────
  // Native Squarespace hero buttons are edited by hand. If a copied page keeps
  // another style's URL on the "REGISTER FOR SEP 2026" button, repair it to the
  // local registration section instead of sending visitors to the wrong class.
  function repairHeroRegisterLinks() {
    try {
      var path = stylePagePath();
      if (!PAGES[path]) return;
      var links = document.querySelectorAll('a[href]');
      for (var i = 0; i < links.length; i++) {
        var link = links[i];
        var text = (link.textContent || '').replace(/\s+/g, ' ').trim().toUpperCase();
        if (text.indexOf('REGISTER FOR SEP 2026') < 0) continue;
        var href = link.getAttribute('href') || '';
        if (href === '#register') continue;
        link.setAttribute('href', '#register');
        link.removeAttribute('target');
        link.removeAttribute('rel');
      }
    } catch (e) {}
  }

  // ── #register hero-anchor repair ──────────────────────────────────────────
  // The hero CTA links to #register but the jump did nothing — on EVERY style
  // page, not just Oriental Flow. Two independent causes, both verified live
  // 2026-09-13 on /oriental-flow-gent and /kathak-danslessen-in-gent:
  //
  // 1. target="_blank" on the button (Squarespace's "Open in new window" is
  //    checked in the block editor). A same-page anchor with target=_blank does
  //    not scroll — it opens a SECOND TAB at <path>#register.
  // 2. Duplicate id. Squarespace renders the header nav FOLDER whose URL slug is
  //    /register as <div class='header-nav-folder-content' id='register'>, and
  //    it renders that header twice (desktop + mobile copies). So the document
  //    holds THREE #register elements; the two nav ones are display:none, zero
  //    height, at y=0, and they come BEFORE the page content. The browser
  //    anchors to the FIRST match, so even in the new tab the page sits at the
  //    top. document.getElementById('register') returns a DIV, not the section.
  //
  // Section ID = register is therefore unusable on www while that folder exists,
  // and the folder slug cannot change: /register IS the real registration page,
  // linked from every generated block and from semester-config.json.
  //
  // Fix without touching Squarespace, and without re-iding anything (custom CSS
  // or another block may key on the section id): strip the stray target, and
  // intercept the click to scroll to section[id='register'] ourselves — the nav
  // duplicates are DIVs, so that selector is unambiguous. A #register hash that
  // arrived in the URL is honoured once on load for the same reason.
  var _regWired = false;

  function registerSection() {
    return document.querySelector('section[id="register"]');
  }

  function fixRegisterAnchor() {
    try {
      var sec = registerSection();
      if (!sec) return;

      // Read .hash/.pathname off the <a> element, not the raw attribute: the
      // browser resolves them, so '#register', '/oriental-flow-gent#register'
      // and the absolute URL all match, while another page's #register never does.
      var links = document.querySelectorAll('a[href*="#register"]'), i;
      for (i = 0; i < links.length; i++) {
        if (links[i].hash !== '#register') continue;
        if (links[i].pathname !== location.pathname) continue;
        links[i].removeAttribute('target');
        links[i].removeAttribute('rel');
      }

      if (!_regWired) {
        _regWired = true;
        document.addEventListener('click', function (ev) {
          try {
            if (ev.defaultPrevented || ev.button || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
            var a = ev.target && ev.target.closest && ev.target.closest('a[href*="#register"]');
            if (!a || a.hash !== '#register' || a.pathname !== location.pathname) return;
            var target = registerSection();
            if (!target) return;   // nothing to scroll to: let the browser do whatever it does
            ev.preventDefault();
            target.scrollIntoView({ behavior: 'smooth', block: 'start' });
            // replaceState, not the hash itself: setting location.hash would send
            // the browser back to the hidden nav div we are working around.
            if (history.replaceState) history.replaceState(null, '', '#register');
          } catch (e) {}
        }, true);
      }

      // Arrived with #register already in the URL (a shared link, a bookmark, or
      // the extra tab the target=_blank button used to open): the browser has
      // already anchored to the hidden nav div, so do the jump ourselves, once.
      if (location.hash === '#register' && !fixRegisterAnchor._jumped) {
        fixRegisterAnchor._jumped = true;
        sec.scrollIntoView(true);
      }
    } catch (e) {}
  }

  // ── Add-to-calendar buttons ───────────────────────────────────────────────
  // Adds direct-download .ics buttons under each date-list block. The style
  // pages already group classes by day (Mon/Wed/Thu cards, one date list each),
  // so we attach THAT day's level buttons to THAT day's card — keeping the page's
  // existing day grouping intact. Purely additive: only READS the page (anchor,
  // language, day) and INSERTS its own blocks; never edits or removes content.
  // Idempotent (_calDone flag). Runs on delayed passes (date blocks load async).
  var DAY_ORDER = { mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6, sun: 7 };
  var _calDone = false;

  // Day code from a token like "ma", "Mon", "vrijdag", "Thursday" (NL + EN).
  function dayCode(tok) {
    tok = String(tok).toLowerCase().replace(/[^a-z]/g, '');
    if (tok === 'ma' || tok === 'mon' || tok.indexOf('maan') === 0 || tok.indexOf('mon') === 0) return 'mon';
    if (tok === 'di' || tok.indexOf('dins') === 0 || tok.indexOf('tue') === 0) return 'tue';
    if (tok === 'wo' || tok.indexOf('woen') === 0 || tok.indexOf('wed') === 0) return 'wed';
    if (tok === 'do' || tok.indexOf('dond') === 0 || tok.indexOf('thu') === 0) return 'thu';
    if (tok === 'vr' || tok.indexOf('vrij') === 0 || tok.indexOf('fri') === 0) return 'fri';
    if (tok === 'za' || tok.indexOf('zat') === 0 || tok.indexOf('sat') === 0) return 'sat';
    if (tok === 'zo' || tok.indexOf('zon') === 0 || tok.indexOf('sun') === 0) return 'sun';
    return null;
  }

  // Which day does this date-list block belong to? Read its first listed date.
  function blockDay(details) {
    try {
      var span = details.querySelector('[class*="date-grid"] span') || (details.querySelector('div') && details.querySelector('div').querySelector('span'));
      if (!span) return null;
      return dayCode(span.textContent.trim().split(/\s+/)[0]);
    } catch (e) { return null; }
  }

  // The class START times shown in this block's card. Generator layouts differ:
  // a 'per-level' card shows ONE class time → matches one class; a 'day' card shows
  // several level rows → matches several. We take the START of each "HH:MM–HH:MM"
  // range (group 1 only, so a class's END time never collides with the next's START).
  function cardStarts(details) {
    var card = details.closest('[class*="level-card"]') || details.closest('[class*="card"]') || details.parentElement;
    var set = {};
    var txt = card ? card.textContent : '';
    // Time separators: ":" (EN/feed), "." and "u"/"h" (NL/Weglot). Requires a range
    // (two times + dash) so prices like "€34.6" never register as a time.
    var re = /(\d{1,2}[:.uh]\d{2})\s*[–\-—]\s*\d{1,2}[:.uh]\d{2}/gi, m;
    while ((m = re.exec(txt))) { var t = hhmm(m[1]); if (t) set[t] = 1; }
    return set;
  }

  // Level number from the card's TITLE only (e.g. "Niveau 2" / "Level 2") — not the
  // whole card, because descriptions reference other levels ("…eerst niveau 2…").
  // Fallback signal for per-level cards if the time format ever fails to parse.
  function cardLevel(details) {
    var card = details.closest('[class*="level-card"]') || details.closest('[class*="card"]') || details.parentElement;
    var t = card && (card.querySelector('[class*="level-title"]') || card.querySelector('h1,h2,h3,h4'));
    var txt = t ? t.textContent.toLowerCase() : '';
    var m = txt.match(/(?:niveau|level)\s*(\d)/) || txt.match(/\bl(\d)\b/);
    return m ? m[1] : null;
  }

  function calButton(slot, nl) {
    var ics = buildICS(slot); if (!ics) return null;
    var lvl = (slot.level || '').trim(); if (nl) lvl = lvl.replace(/Level/i, 'Niveau');
    var dayShort = (nl
      ? { mon: 'ma', tue: 'di', wed: 'wo', thu: 'do', fri: 'vr', sat: 'za', sun: 'zo' }
      : { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' })[slot.day] || slot.day;
    var a = document.createElement('a');
    a.className = 'wsep-cal-link';
    a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
    a.download = (slot.style + '-' + (slot.level || '') + '-' + slot.day + '-shoonya').toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.ics';
    a.textContent = '📅 ' + (lvl ? lvl + ' · ' : '') + dayShort + ' ' + hhmm(slot.start) + (nl ? ' — agenda' : ' — calendar');
    return a;
  }

  function injectCalendarButtons() {
    try {
      if (_calDone) return;
      var path = stylePagePath();
      var styleName = styleForPath(path);
      if (!styleName) return;
      if (!document.querySelector('details[class*="date-list"]')) return; // not in DOM yet
      fetchSchedule().then(function (slots) {
        if (_calDone || !slots) return;
        var anchors = [].slice.call(document.querySelectorAll('details[class*="date-list"]'));
        if (!anchors.length) return;
        var mine = slots.filter(function (s) { return sameStyle(s.style, styleName); });
        if (!mine.length) return;
        mine.sort(function (a, b) { return (DAY_ORDER[a.day] || 9) - (DAY_ORDER[b.day] || 9) || hhmm(a.start).localeCompare(hhmm(b.start)); });
        injectStyles();
        _calDone = true;
        var rendered = {};
        var key = function (s) { return s.day + '|' + hhmm(s.start); };
        function makeGroup(list, nl) {
          var g = document.createElement('div'); g.className = 'wsep-cal-group';
          var h = document.createElement('div'); h.className = 'wsep-cal-head';
          h.textContent = nl ? 'Zet je lessen in je agenda' : 'Add your classes to your calendar';
          g.appendChild(h);
          list.forEach(function (s) { var b = calButton(s, nl); if (b) { g.appendChild(b); rendered[key(s)] = 1; } });
          return g;
        }
        // Attach buttons to each date-list block. Match the block's classes by:
        //  1) day (from the block's first date) + class START time shown in its card
        //     → handles per-level cards (one time) and day cards (several rows).
        //  2) if no time parses, fall back to the card's TITLE level number + day.
        // If neither signal is present, render nothing for that block (safe — never
        // dump all-day buttons onto one card, which mis-assigned same-day levels).
        anchors.forEach(function (a) {
          var sum = a.querySelector('summary');
          var nl = /bekijk|sessies/.test((sum ? sum.textContent : '').toLowerCase());
          var day = blockDay(a);
          var starts = cardStarts(a);
          var hasStarts = Object.keys(starts).length > 0;
          var lvl = hasStarts ? null : cardLevel(a);
          var list = mine.filter(function (s) {
            if (rendered[key(s)]) return false;
            if (day && s.day !== day) return false;
            if (hasStarts) return !!starts[hhmm(s.start)];
            if (lvl) { var n = (String(s.level).match(/\d/) || [])[0]; return n === lvl; }
            return false;
          });
          if (!list.length) return;
          var g = makeGroup(list, nl);
          if (g.children.length > 1 && a.parentNode) a.parentNode.insertBefore(g, a.nextSibling);
        });
      });
    } catch (e) {}
  }

  // ── Course / CourseInstance schema (F-07) ─────────────────────────────────
  // Inject Course + CourseInstance JSON-LD built from the same feed, so weekly
  // classes are machine-readable for search + answer engines (style/level/day/
  // time/dates/teacher/studio). No price/Offer yet — prices are computed tiers;
  // add later from a sync-safe source. One graph per style page, injected once.
  var _courseDone = false;
  var COURSE_DAYNAME = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };
  function toMin(t) { var m = String(t).match(/(\d{1,2}):(\d{2})/); return m ? (+m[1] * 60 + +m[2]) : 0; }

  function injectCourseSchema() {
    try {
      if (_courseDone || document.getElementById('wsep-course-jsonld') || document.documentElement.classList.contains('sdc-native')) return;   // new-look pages carry their own spring Course graph in the block (audit 16 Nov)
      var path = stylePagePath();
      var styleName = styleForPath(path);
      if (!styleName) return;
      fetchSchedule().then(function (slots) {
        if (_courseDone || document.getElementById('wsep-course-jsonld') || document.documentElement.classList.contains('sdc-native') || !slots) return;
        var mine = slots.filter(function (s) { return sameStyle(s.style, styleName); });
        if (!mine.length) return;
        mine.sort(function (a, b) { return (DAY_ORDER[a.day] || 9) - (DAY_ORDER[b.day] || 9) || hhmm(a.start).localeCompare(hhmm(b.start)); });
        var base = (location.origin + location.pathname).replace(/\/$/, '');
        var levels = [], days = [];
        mine.forEach(function (s) {
          var lv = (s.level || '').trim(); if (lv && levels.indexOf(lv) < 0) levels.push(lv);
          var d = COURSE_DAYNAME[s.day]; if (d && days.indexOf(d) < 0) days.push(d);
        });
        var instances = mine.map(function (s) {
          var dates = sessionDates(s); if (!dates.length) return null;
          var start = hhmm(s.start), end = hhmm(s.end), dur = toMin(end) - toMin(start);
          var teacher = (s.teacher || '').split('(')[0].trim();
          var ci = {
            '@type': 'CourseInstance',
            '@id': base + '/#instance-' + s.day + '-' + start.replace(':', ''),
            name: s.style + (s.level ? (' — ' + s.level) : ''),
            courseMode: 'onsite',
            startDate: dates[0],
            endDate: dates[dates.length - 1],
            location: {
              '@type': 'Place',
              name: (s.studioName || s.studio || 'Shoonya Dance Centre') + ' · Shoonya Dance Centre',
              address: { '@type': 'PostalAddress', streetAddress: 'Stapelplein 41', postalCode: '9000', addressLocality: 'Gent', addressCountry: 'BE' }
            }
          };
          if (dur > 0) ci.courseWorkload = 'PT' + dur + 'M';
          if (teacher) ci.instructor = { '@type': 'Person', name: teacher };
          return ci;
        }).filter(Boolean);
        if (!instances.length) return;
        _courseDone = true;
        var descr = 'Weekly ' + styleName + ' classes for adults in Ghent at Shoonya Dance Centre'
          + (levels.length ? (' — levels: ' + levels.join(', ')) : '')
          + (days.length ? (' · ' + days.join(', ')) : '') + '. Sep 2026 to Jan 2027.';
        var graph = {
          '@context': 'https://schema.org',
          '@graph': [
            { '@type': 'Organization', '@id': 'https://www.shoonyadance.com/#organization', name: 'Shoonya Dance Centre', url: 'https://www.shoonyadance.com/' },
            {
              '@type': 'Course',
              '@id': base + '/#course',
              name: styleName + ' classes in Ghent',
              description: descr,
              provider: { '@id': 'https://www.shoonyadance.com/#organization' },
              inLanguage: 'en',
              hasCourseInstance: instances
            }
          ]
        };
        var sc = document.createElement('script');
        sc.type = 'application/ld+json';
        sc.id = 'wsep-course-jsonld';
        sc.textContent = JSON.stringify(graph);
        document.head.appendChild(sc);
      });
    } catch (e) {}
  }

  // ── Approved teacher bios (from the app) ──────────────────────────────────
  // Block Studio's teacher cards tag the short bio and the "Read full bio" text with
  // data-teacher-bio="<slug>" data-bio="short|long". When the app serves an approved bio for
  // that slug, it replaces the hand-written text on the page; no pasting needed when a
  // teacher edits their bio. Any failure (feed down, slow, empty, bad JSON, no match, empty
  // field) leaves the hand-written text exactly as it is. Text only: nothing from the feed is
  // ever parsed as HTML.
  var BIO_FEED = 'https://portal.shoonyadance.com/api/public/teacher-bios';
  // Photos (16 Nov 2026): <img data-teacher-photo="<slug>"> gets the teacher's MAIN photo from the same feed
  // (photo_url, a stable app URL). Only that app path is ever used as a src. The hand-placed image stays as the
  // fallback: no feed, no photo, or the new picture failing to load puts the old src back. The block's own
  // object-position crop is not touched.
  var PHOTO_PREFIX = 'https://portal.shoonyadance.com/api/public/teacher-photo/';
  var _bioStarted = false;

  function applyTeacherBios(data) {
    var list = data && data.teachers;
    if (!list || typeof list.length !== 'number') return;
    var bySlug = {};
    for (var i = 0; i < list.length; i++) {
      if (list[i] && typeof list[i].slug === 'string') bySlug[list[i].slug] = list[i];
    }
    var imgs = document.querySelectorAll('img[data-teacher-photo]');
    for (var m = 0; m < imgs.length; m++) {
      var img = imgs[m], pt = bySlug[img.getAttribute('data-teacher-photo')], url = pt && pt.photo_url;
      if (typeof url !== 'string' || url.indexOf(PHOTO_PREFIX) !== 0 || img.getAttribute('data-photo-swapped')) continue;
      (function (el, u) {
        var old = el.getAttribute('src');
        el.setAttribute('data-photo-swapped', '1');
        el.addEventListener('error', function () { if (el.getAttribute('src') === u && old) el.setAttribute('src', old); });
        el.removeAttribute('srcset');
        el.setAttribute('src', u);
      })(img, url);
    }
    var nodes = document.querySelectorAll('[data-teacher-bio]');
    for (var n = 0; n < nodes.length; n++) {
      var el = nodes[n];
      var t = bySlug[el.getAttribute('data-teacher-bio')];
      if (!t) continue;
      var isLong = el.getAttribute('data-bio') === 'long';
      var text = isLong ? t.bio_long : t.bio_short;
      if (typeof text !== 'string' || !text.replace(/\s+/g, '')) continue;
      // Weglot only translates nodes it already knows; this attribute (in its dynamics list) makes it
      // translate the replaced text too, else the Dutch page shows the English bio (3 Dec 2026).
      el.setAttribute('data-dynamic-strings', '');
      while (el.firstChild) el.removeChild(el.firstChild);
      var paras = isLong ? text.split(/\n\s*\n/) : [text];
      for (var k = 0; k < paras.length; k++) {
        if (k) { el.appendChild(document.createElement('br')); el.appendChild(document.createElement('br')); }
        el.appendChild(document.createTextNode(paras[k].replace(/^\s+|\s+$/g, '')));
      }
    }
  }

  // One request per page, and only when a tagged card exists. Called again on the delayed
  // passes in init() because Squarespace injects code blocks asynchronously.
  function loadTeacherBios() {
    if (_bioStarted || typeof fetch !== 'function') return;
    if (!document.querySelector('[data-teacher-bio], img[data-teacher-photo]')) return;
    _bioStarted = true;
    try {
      var ctl = (typeof AbortController === 'function') ? new AbortController() : null;
      var timer = setTimeout(function () { if (ctl) try { ctl.abort(); } catch (e) {} }, 4000);
      fetch(BIO_FEED, ctl ? { signal: ctl.signal } : undefined)
        .then(function (r) { clearTimeout(timer); return r.ok ? r.json() : null; })
        .then(applyTeacherBios)
        .catch(function () { clearTimeout(timer); });
    } catch (e) {}
  }

  // ── Entry point ───────────────────────────────────────────────────────────
  // Squarespace injects code blocks asynchronously, so #ws-prac-root may not
  // exist when DOMContentLoaded fires. Poll until it appears (max 3 seconds).

  function render() {
    var path = stylePagePath();
    var data = PAGES[path];
    if (!data) return; // no entry for this URL — do nothing

    var pracRoot = document.getElementById('ws-prac-root');
    if (pracRoot) {
      injectStyles();
      pracRoot.innerHTML = buildPractical(data);
    }
  }

  function init() {
    render();
    // Levels block first: injectCalendarButtons() anchors on the dates list it renders, so
    // ordering matters. injectLevelsBlock re-runs the calendar pass itself once it has painted.
    injectLevelsBlock();
    repairHeroRegisterLinks();
    fixRegisterAnchor();
    // Hide expired seasonal notes now and on a few delayed passes (the static
    // spring-note block is a separate Squarespace code block, injected async).
    hideExpiredSpringNotes();
    injectCalendarButtons();
    injectCourseSchema();
    setTimeout(repairHeroRegisterLinks, 500);
    setTimeout(fixRegisterAnchor, 500);
    setTimeout(repairHeroRegisterLinks, 1500);
    setTimeout(fixRegisterAnchor, 1500);
    setTimeout(repairHeroRegisterLinks, 3000);
    setTimeout(fixRegisterAnchor, 3000);
    setTimeout(hideExpiredSpringNotes, 500);
    setTimeout(hideExpiredSpringNotes, 1500);
    setTimeout(hideExpiredSpringNotes, 3000);
    setTimeout(injectCalendarButtons, 600);
    setTimeout(injectCalendarButtons, 1600);
    setTimeout(injectCalendarButtons, 3200);
    loadTeacherBios();
    setTimeout(loadTeacherBios, 500);
    setTimeout(loadTeacherBios, 1500);
    setTimeout(loadTeacherBios, 3000);
    // If a root div wasn't in the DOM yet, poll every 100ms until it appears.
    //
    // ⚠️ #ws-levels-root MUST be polled for, exactly like #ws-prac-root. Squarespace injects
    // code blocks asynchronously, so on a real page the div frequently does not exist when
    // init() runs. injectLevelsBlock() bails on its FIRST line when the root is missing —
    // and that is the one exit path that logs no warning, so the failure looks like "the
    // feed broke" when it is really "the div wasn't there yet". This cost a blank Kizomba
    // block on 2026-08-12: it passed every local test because a static fixture always has
    // the div before the script runs, which is the one condition Squarespace never meets.
    var _pracSeen  = !!document.getElementById('ws-prac-root');
    var _levelSeen = !!document.getElementById('ws-levels-root');
    if (!_pracSeen || !_levelSeen) {
      var attempts = 0;
      var poll = setInterval(function () {
        attempts++;
        if (!_pracSeen && document.getElementById('ws-prac-root')) { _pracSeen = true; render(); }
        // injectLevelsBlock() self-guards via data-ws-done, so a repeat call is harmless.
        if (!_levelSeen && document.getElementById('ws-levels-root')) { _levelSeen = true; injectLevelsBlock(); }
        if ((_pracSeen && _levelSeen) || attempts >= 100) clearInterval(poll); // give up after 10s
      }, 100);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  // ── Levels & Registration, rendered live ──────────────────────────────────
  // Replaces the pasted, frozen Levels block. The renderer is extracted from
  // semester-content-generator.html into the GENERATED region below by
  // scripts/build-ws-embed.mjs, so the generator stays the single source of truth.
  //
  // ⚠️ Reads `publicSchedule`, NOT the Block Studio feed. The Block Studio endpoint carries
  // the same data in a friendlier shape, but it is served BY Apps Script and is therefore
  // same-origin only — from www.shoonyadance.com it returns 404. That cost a blank block on
  // a live page (2026-08-12). Any feed used here must be fetched from the page's own origin
  // in a real browser before it is trusted; curl proves nothing about CORS.
  // ⚠️ Delegates to fetchSchedule() — do NOT give this its own fetch again.
  // It previously issued its own identical request, so init() fired TWO concurrent calls to
  // the same /exec URL (one from injectCalendarButtons, one from injectLevelsBlock). Apps
  // Script serialises concurrent executions per user: one request came back 200 and the other
  // 404, non-deterministically. Whichever pass lost the race got null and bailed with
  // "[ws-levels] publicSchedule feed unavailable", so the levels block rendered NOTHING.
  // That race — not the feed shape — is what made the Kizomba block go blank (2026-08-12);
  // it also explains why the same page rendered fine on one load and empty on the next.
  // Both callers want the identical URL and the identical slot array, so they now share one
  // in-flight promise. Reproduced and verified in a browser, not by curl.
  function fetchPublicSlots() {
    return fetchSchedule();
  }

  var WS_DAY_LONG = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday',
                      fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };

  // publicSchedule is a FLAT slot list; the renderer wants
  // { name, meta:{descByLevel}, levels:[{ level, sessionCount, slots:[…] }] }.
  function wsStyleFromSlots(styleName, allSlots) {
    var ws = (WS_LEVELS.styleData && WS_LEVELS.styleData[styleName]) || {};
    var names = [styleName].concat(ws.mergeStyles || []);
    // Tolerant compare, same reason as injectCalendarButtons: the feed's "Raqs Sharqi
    // (bellydance)" does not equal the SLUGS key "Raqs Sharqi".
    var mine = allSlots.filter(function (s) {
      for (var i = 0; i < names.length; i++) if (sameStyle(s.style, names[i])) return true;
      return false;
    });

    // A teacher moved to their own page must not appear here too.
    if (ws.excludeTeachers && ws.excludeTeachers.length) {
      mine = mine.filter(function (s) { return ws.excludeTeachers.indexOf(s.teacher) < 0; });
    }
    if (!mine.length) return null;

    // GROUP by levelName ("Level 1"), but DISPLAY the full label ("Level 1 — Flamenco &
    // Sevillanas"). The feed splits "Level 1 — Foundation" into levelName + displayLabel; an
    // earlier version of this adapter keyed and displayed on levelName only, which silently
    // dropped the label — the block showed a bare "Level 1" while the pasted block and the
    // add-to-calendar button both carried the full name. Grouping still uses the short key so
    // alternate timings for one level merge correctly.
    // descByLevel stays keyed on the SHORT name; the renderer falls back to
    // descs['Level ' + n], so descriptions still resolve against the long display label.
    var byLevel = {}, order = [], descByLevel = {}, displayByKey = {};
    mine.forEach(function (s) {
      var key = s.levelName || s.level || 'Open Level';
      if (!byLevel[key]) { byLevel[key] = []; order.push(key); displayByKey[key] = s.level || key; }
      if (s.levelDescription && !descByLevel[key]) descByLevel[key] = s.levelDescription;
      byLevel[key].push({
        day: WS_DAY_LONG[s.day] || s.day,
        start: s.start, end: s.end, duration: s.duration,
        teacher: s.teacher,
        // The renderer does `slot.coTeachers ? ' & ' + slot.coTeachers : ''` — it wants a
        // STRING. publicSchedule already sends one; an array here would render a stray '&'.
        coTeachers: (typeof s.coTeachers === 'string') ? s.coTeachers : (s.coTeachers || []).join(', '),
        studio: s.studioName || s.studio,
        dates: s.dates || s.slotDates || []
      });
    });

    var levels = order.map(function (key) {
      var sl = byLevel[key];
      // Multiple weekly slots for ONE level are alternate timings, not extra sessions:
      // sessions = MAX across slots, never the sum. (CLAUDE.md, multi-slot rule.)
      var counts = sl.map(function (x) { return (x.dates || []).length; });
      return { level: displayByKey[key] || key, _realLevel: key,
               sessionCount: Math.max.apply(null, counts.concat([0])), slots: sl };
    });

    return { name: styleName, meta: { descByLevel: descByLevel }, levels: levels };
  }

  function injectLevelsBlock() {
    var root = document.getElementById('ws-levels-root');
    if (!root || root.getAttribute('data-ws-done')) return;
    var warn = function (m) { try { console.warn('[ws-levels] ' + m); } catch (e) {} };
    var styleName = styleForPath(stylePagePath());
    if (!styleName) return warn('no style mapped to ' + window.location.pathname);
    fetchPublicSlots().then(function (allSlots) {
      if (!allSlots) return warn('publicSchedule feed unavailable');
      try {
        var style = wsStyleFromSlots(styleName, allSlots);
        if (!style) return warn('no slots in the feed for "' + styleName + '"');
        var ws = (WS_LEVELS.styleData && WS_LEVELS.styleData[styleName]) || {};
        var descs = Object.keys(style.meta.descByLevel).length
          ? style.meta.descByLevel : (ws.descriptionsByLevel || null);
        root.innerHTML = WS_LEVELS.render(style, descs, ws);
        root.setAttribute('data-ws-done', '1');
        if (typeof injectCalendarButtons === 'function') { _calDone = false; injectCalendarButtons(); }
      } catch (e) { warn('render failed: ' + (e && e.message)); }
    });
  }

  // ─── BEGIN GENERATED — from semester-content-generator.html · do not hand-edit ───
  // Regenerate with: node scripts/build-ws-embed.mjs — never hand-edit inside the markers.
  var WS_LEVELS = (function () {

  var WS_STYLE_DATA = {
    "Argentine Tango": {
      "descriptionsByLevel": {
        "Level 1": "An unpredictable encounter unfolds between two individuals — a unique and privileged moment filled with spontaneity. In Level 1, our exploration centers on unveiling the true essence of tango: a floating, intense, and timeless dance where two bodies gracefully unite in space, merging into a single rhythmic harmony. You will discover this social, sensual, and improvisational couple's dance, learning how to connect in a comfortable embrace while smoothly navigating the dance floor in the traditional counterclockwise direction.",
        "Level 2": "A breeze from Buenos Aires rustles through Ghent. Building on your foundations, Level 2 introduces the intricate rules and codes that govern the traditional milonga. You will learn the conventional signs of the mirada and cabeceo — the gentle exchanges affirming a mutual invitation to dance. We will also deepen your musicality by exploring Tandas (sets of four pieces) and Cortinas (musical interludes). In this realm, barriers of age or language dissolve; what matters most is your shared experience of this deeply improvised dance for two."
      },
      "partnerRequired": true,
      "partnerForumUrl": "https://www.facebook.com/groups/1405926722822445",
      "teacherLabel": "Gisela & Sergio"
    },
    "Ballet": {
      "excludeTeachers": [
        "Tono Ferriol"
      ]
    },
    "Contemporary dance": {
      "descriptionsByLevel": {
        "Contemporary": "Join a professional yet pressure-free contemporary class designed for professional and semi-professional dancers. Our focus is to stay in shape and refine technique in a warm, welcoming environment. Beyond the structured training, there will be space to explore and connect with your own personal movement.",
        "Ballet": "Join a professional yet pressure-free classical ballet class designed for professional and semi-professional dancers. Our focus is to stay in shape and refine technique in a warm, welcoming environment. Beyond the structured training, there will be space to explore and connect with your own personal movement."
      },
      "passPricing": {
        "label": "Class passes",
        "cta": "Book a pass →",
        "note": "One pass covers Tono’s four morning classes — spend it on ballet, contemporary, or any mix of the two. It does not cover other ballet classes at Shoonya. No semester commitment. A pass is valid until the end of this term. In the registration form choose <strong>Festivals &amp; Events</strong>, then this class, then your pass size."
      },
      "mergeStyles": [
        {
          "style": "Ballet",
          "teacher": "Tono Ferriol",
          "label": "Ballet"
        }
      ],
      "trialFirstClass": true
    },
    "Kizomba": {
      "partnerRequired": true,
      "partnerForumUrl": "https://www.facebook.com/groups/1405926722822445"
    },
    "Bachata": {
      "partnerRequired": true,
      "partnerForumUrl": "https://www.facebook.com/groups/1405926722822445"
    },
    "Cuban Salsa": {
      "partnerRequired": true,
      "partnerForumUrl": "https://www.facebook.com/groups/1405926722822445"
    },
    "Rueda de Casino": {
      "partnerRequired": true,
      "partnerForumUrl": "https://www.facebook.com/groups/1405926722822445"
    },
    "Lindy Hop": {
      "descriptionsByLevel": {
        "Level 1": "Foundation is the entry point to Lindy Hop at Shoonya. No experience needed — the class builds from scratch: the pulse, the basic footwork patterns, and the connection between lead and follow. Following Upside Down's Everybody Leads, Everybody Follows principle, both roles are taught from day one.",
        "Foundation": "Foundation is the entry point to Lindy Hop at Shoonya. No experience needed — the class builds from scratch: the pulse, the basic footwork patterns, and the connection between lead and follow. Following Upside Down's Everybody Leads, Everybody Follows principle, both roles are taught from day one.",
        "Level 2": "Open is for dancers who have completed Foundation or have equivalent social dance experience. The focus moves to developing personal style, musicality, and the improvisational vocabulary that makes every dance feel unique. Both roles are always welcome.",
        "Open": "Open is for dancers who have completed Foundation or have equivalent social dance experience. The focus moves to developing personal style, musicality, and the improvisational vocabulary that makes every dance feel unique. Both roles are always welcome."
      },
      "teacherLabel": "Upside Down"
    },
    "Solo Jazz": {
      "teacherLabel": "Upside Down"
    },
    "Tap Dance": {
      "teacherLabel": "Tapdance Promotion"
    },
    "Raqs Sharqi": {
      "descriptionsByLevel": {
        "Level 1": "This class is your entry point into the world of raqs sharqi — the elegant classical dance of Egypt. We work on building solid foundations: correct posture and alignment, essential body mechanics, and the basic vocabulary of movement that Raqs Sharqi (oriental dance / bellydance) is built on. Alongside technique, we begin developing musical awareness — learning to listen to the music and respond to it with our bodies. Through dance combinations and guided movement exploration, you'll start to discover what your body is capable of and how to move with intention and ease. No previous dance experience is required.",
        "Level 2": "This class is for dancers who already have a solid grounding in raqs sharqi fundamentals (equivalent to Level 1 or comparable experience). Each year, the group focuses on a specific thematic topic. This year, we work with a variety of Egyptian rhythmic patterns — saidi, baladi, malfuf, ayoub, fellahi, vox, masmoudi kabir, samai and others — and through them, we explore the distinct dance styles, aesthetics and characters that belong to each tradition. Hip technique is refined and deepened in context, so the body learns not just how to move, but why.",
        "Level 3": "This is the most advanced group, and a space for dancers who are ready to expand beyond the familiar. This year, building on a strong foundation in traditional raqs sharqi, we explore a conscious, feeling-full approach to movement — bringing sensitivity and personal artistry into dialogue with the dance. This year, we are drawn into the world of contemporary qanun music, moving to the lyrical and luminous sounds of artists such as Farah Fersi and Maya Youssef. Here, tradition and innovation meet, and you are invited to shape your own dance expression — refined, personal, and alive."
      }
    },
    "Bollyfolk": {
      "descriptionsByLevel": {
        "Level 2": "<strong>This semester: Cheraw & Lavani.</strong> Cheraw is the bamboo dance of Mizoram — dancers step in and out of clapping bamboo poles, light feet and sharp timing. Lavani comes from Maharashtra: bold, theatrical, full of hip work and strong eye expression. Deeper material, longer choreography, more cultural context. Builds on Bollyfolk Open. Age 12+.",
        "Open": "<strong>This semester: Garba Choreography & Khoriya.</strong> Garba comes from Gujarat — a Navratri circle dance built on light footwork, gentle claps, and community. Khoriya is the women's celebration dance of Haryana — strong, grounded footwork, swinging arms, and the joy of the village square. Age 12+.",
        "Open Level": "<strong>This semester: Garba Choreography & Khoriya.</strong> Garba comes from Gujarat — a Navratri circle dance built on light footwork, gentle claps, and community. Khoriya is the women's celebration dance of Haryana — strong, grounded footwork, swinging arms, and the joy of the village square. Age 12+.",
        "Level 1": "<strong>This semester: Garba Choreography & Khoriya.</strong> Garba comes from Gujarat — a Navratri circle dance built on light footwork, gentle claps, and community. Khoriya is the women's celebration dance of Haryana — strong, grounded footwork, swinging arms, and the joy of the village square. Age 12+."
      },
      "teacherLabel": "Swapnil Dagliya"
    },
    "Bollywood": {
      "teacherLabel": "Swapnil Dagliya"
    },
    "Bhangra": {
      "teacherLabel": "Swapnil Dagliya"
    },
    "Indian Semi-Classical": {
      "teacherLabel": "Swapnil Dagliya"
    },
    "Yoga": {
      "dropinDays": [
        "Wednesday"
      ],
      "teacherLabel": "Swapnil Dagliya"
    },
    "Indian Dance Technique": {
      "teacherLabel": "Swapnil Dagliya"
    },
    "Pilates for Dancers": {
      "dropinDays": [
        "Tuesday"
      ]
    },
    "Bachata Solo Style": {
      "trialFirstClass": true,
      "trialFirstClassNote": "Try week 1 before committing to the series."
    },
    "Oriental Flow": {
      "descriptionsByLevel": {
        "Open": "Oriental Flow is a technique that sits at the intersection of several practices I have been working with for years: contemporary dance and oriental dance, yoga, and somatic techniques that have helped me reconnect with my body, release tension, and find some flow. The first part of this training, which will last 90 mins in each session, will focus on preparing the physical body to connect with the breath, the spine, and the joints, encouraging freedom in the joints, so that we can move into the second part of the class. In the second part, we will begin working with oriental dance technique itself and its fundamental principles, such as isolations, fragmentations, and spirals.",
        "Level 1": "Oriental Flow is a technique that sits at the intersection of several practices I have been working with for years: contemporary dance and oriental dance, yoga, and somatic techniques that have helped me reconnect with my body, release tension, and find some flow. The first part of this training, which will last 90 mins in each session, will focus on preparing the physical body to connect with the breath, the spine, and the joints, encouraging freedom in the joints, so that we can move into the second part of the class. In the second part, we will begin working with oriental dance technique itself and its fundamental principles, such as isolations, fragmentations, and spirals."
      }
    }
  };

const WS_PRICE_TIERS = {
  30:  { full: 124, student: 109.12 },  // 10-session starter / miniseries baseline
  60:  { full: 198, student: 174.24 },
  70:  { full: 223, student: 196.24 },
  75:  { full: 231, student: 203.28 },
  90:  { full: 248, student: 218.24 },
  105: { full: 272, student: 239.36 },
};

const WS_STD_SESSIONS = 16;

const WS_REG_URL = 'https://www.shoonyadance.com/register/';

const WS_SPRING_SCHEDULE_URL = 'https://classes.shoonyadance.com/schedule-spring-2026';

const WS_SPRING_NOTE = null;

const WS_SEMESTER_DATES = 'Sep 14 – Jan 30';

const WS_ZOHO_STARTER_URL = 'https://links.shoonyadance.com/go/workshop/';

const WS_DROPIN_URL = WS_ZOHO_STARTER_URL;

const WS_DROPIN_PACKS = [{ n: '3 sessions', price: '€40.50' }, { n: '5 sessions', price: '€67.50' }];

const WS_DROPIN_NOTE = 'Prefer flexibility? Pick any 3 or 5 dates from the schedule above — no semester commitment needed.';

const WS_PASS_URL = WS_ZOHO_STARTER_URL;

const WS_PASS_PACKS = [
  { n: '5 classes',  price: '€80'  },
  { n: '10 classes', price: '€150' },
  { n: '15 classes', price: '€215' },
  { n: '20 classes', price: '€280' }
];

const WS_GOOGLE_FONTS = "https://fonts.googleapis.com/css2?family=Marcellus&family=PT+Serif:ital,wght@0,400;0,700;1,400&display=swap";

const WS_SEO = {
  'Argentine Tango':       { title: 'Argentine Tango Classes in Ghent | Shoonya Dance Centre',          description: 'Argentine Tango in Ghent with Gisela & Sergio, co-founders of Estación Tango Brussels. All levels — from first embrace to social milonga. Register for September 2026.' },
  'Flamenco':              { title: 'Flamenco Classes in Ghent | Shoonya Dance Centre',                 description: 'Authentic flamenco in Ghent with La Liz — trained in Seville and Jerez, 25+ years experience. Braceos, zapateado, choreography. All levels, September 2026.' },
  'Flamenco & Sevillanas': { title: 'Flamenco and Sevillanas in Ghent | Shoonya Dance Centre',         description: 'Flamenco and Sevillanas classes in Ghent with La Liz. Monthly Sevillanas practice evenings included. Trained in Seville and Jerez. All levels welcome.' },
  'Ballet':                { title: 'Adult Ballet Classes in Ghent | Shoonya Dance Centre',             description: 'Ballet for adults in Ghent with Shirley De Muer — graduate of the Royal Ballet School of Antwerp. Technique, posture, and musicality for all levels.' },
  'Contemporary dance':    { title: 'Contemporary & Ballet Training in Ghent | Shoonya Dance Centre',   description: 'Morning contemporary and ballet training in Ghent for professional and semi-professional dancers, with Tono Ferriol. Monday and Thursday, flexible class passes.' },
  'Kizomba':               { title: 'Kizomba Classes in Ghent | Shoonya Dance Centre',                 description: 'Kizomba in Ghent with Sonja KikiZomba — Belgium\'s pioneer of Kizomba teaching since 2006. Levels 2, 3 and 4. Authentic Angolan partner dance, Ghent.' },
  'Bachata':               { title: 'Bachata Classes in Ghent | Shoonya Dance Centre',                 description: 'Bachata classes in Ghent with 3× World Champion Alex and Lenka Badriyah. Dominican partner dance — rhythm, connection, and confidence. All levels, Gent.' },
  'Cuban Salsa':           { title: 'Cuban Salsa Classes in Ghent | Shoonya Dance Centre',             description: 'Cuban Salsa (Casino) in Ghent with 3× World Champion Alex and Ioanna. Circular partner dance rooted in son cubano. All levels from beginner to advanced.' },
  'Rueda de Casino':       { title: 'Rueda de Casino Classes in Ghent | Shoonya Dance Centre',         description: 'Rueda de Casino in Ghent — Cuban Salsa in a circle with partner changes. With 3× World Champion Alex and Ioanna. For spring 2027 both partners must have taken Rueda at Shoonya in autumn 2026.' },
  'Lindy Hop':             { title: 'Lindy Hop Classes in Ghent | Shoonya Dance Centre',               description: 'Lindy Hop swing dance classes in Ghent with Upside Down — Ghent\'s own swing & jazz organisation. All levels, everybody leads and follows. September 2026.' },
  'Solo Jazz':             { title: 'Solo Jazz Dance Classes in Ghent | Shoonya Dance Centre',         description: 'Solo Jazz in Ghent — Harlem steps, swing vocabulary and improvisation with the Upside Down team. Open level, no experience needed. September 2026, Gent.' },
  'Jazzy Workout':         { title: 'Jazzy Workout Classes in Ghent | Shoonya Dance Centre',           description: 'Jazzy Workout in Ghent — jazz dance and swing movement in a feel-good fitness class. Taught by the Upside Down team. No partner needed, all levels welcome.' },
  'Tap Dance':             { title: 'Tap Dance Classes in Ghent | Shoonya Dance Centre',               description: 'Tap dance classes in Ghent with Tapdance Promotion — Lut Vermeulen and team. Levels 1–4, home of the annual Ghent Tap Festival. Register September 2026.' },
  'Raqs Sharqi':           { title: 'Belly Dance Classes in Ghent | Shoonya Dance Centre',             description: 'Raqs Sharqi (belly dance) in Ghent with Lenka Badriyah, Silver Belly Dancer of the Universe 2012, and Nathalie El Ghoul. Egyptian classical bellydance, levels 1–3. September 2026.' },
  'African Congolese Dance':{ title: 'African Dance Classes in Ghent | Shoonya Dance Centre',          description: 'Congolese traditional dance and Congolese Rumba in Ghent with Joseph Simako Said — choreographer from DR Congo. Body rhythm, energy, and community spirit.' },
  'Burlesque':             { title: 'Burlesque Classes in Ghent | Shoonya Dance Centre',               description: 'Burlesque performance classes in Ghent for adults 18+. Stage presence, storytelling and confidence with Zoe Bizoe, Hendrik Lebon and Tine De Pauw.' },
  'Cissy Ball':            { title: 'Cissy Ball Classes in Ghent | Shoonya Dance Centre',              description: 'Cissy Ball in Ghent — dance from your inner joy with Hendrik Lebon. No steps to memorise, no counts. Performance skills and pure expression for all levels.' },
  'Bollyfolk':             { title: 'Bollyfolk Dance Classes in Ghent | Shoonya Dance Centre',         description: 'Bollyfolk in Ghent — Bollywood and Indian folk dance in one feel-good class with Swapnil Dagliya. Open level, no experience needed. September 2026.' },
  'Bollywood':             { title: 'Bollywood Dance Classes in Ghent | Shoonya Dance Centre',         description: 'Bollywood dance classes in Ghent with Swapnil Dagliya. Indian cinema dance — energetic, expressive, and always moving. Levels 2 and 3, September 2026.' },
  'Bhangra':               { title: 'Bhangra Dance Classes in Ghent | Shoonya Dance Centre',           description: 'Bhangra in Ghent with certified Learn Bhangra® instructor Swapnil Dagliya. The most exuberant folk dance of Punjab — big arms, big energy. Level 2.' },
  'Indian Semi-Classical': { title: 'Indian Classical Dance Classes in Ghent | Shoonya',              description: 'Indian Semi-Classical dance in Ghent — Kathak footwork, expressive gestures, and storytelling through movement. Taught by Swapnil Dagliya. Level 2.' },
  'Yoga':                  { title: 'Yoga Classes in Ghent | Shoonya Dance Centre',                   description: 'Yoga classes in Ghent for dancers and non-dancers. Iyengar-lineage practice taught by Swapnil Dagliya, certified yoga teacher since 2011, Pune.' },
  'Indian Dance Technique':{ title: 'Indian Dance Technique in Ghent | Shoonya Dance Centre',         description: 'Indian Dance Technique in Ghent — foundation of Indian classical and folk dance. Vocabulary, posture, and coordination. Open level, Shoonya Dance Centre.' },
  'Pilates for Dancers':   { title: 'Pilates for Dancers in Ghent | Shoonya Dance Centre',            description: 'Pilates for Dancers in Ghent with Lenka Badriyah. Core stability, joint mobility, and deep strength for movers of all backgrounds. Shoonya Dance Centre.' },
  'Bachata Solo Style':  { title: 'Bachata Solo Style in Ghent | Shoonya Dance Centre',           description: 'Bachata Solo Style classes in Ghent with Ioanna — 10-session miniseries, October to December. Body movement, arm styling, and footwork. No partner needed. All genders welcome.' },
  'Oriental Flow':         { title: 'Oriental Flow Classes in Ghent | Shoonya Dance Centre',          description: 'Oriental Flow in Ghent — traditional Middle Eastern dance meets contemporary movement. Taught by Nathalie El Ghoul, dance artist with 30+ years experience.' },
};

const WS_ABSENCE_REASON = 'teacher away';

const WS_HOLIDAYS = [
  { name: 'Herfstvakantie', start: '2026-11-01', end: '2026-11-08' },
  { name: 'Kerstvakantie', start: '2026-12-20', end: '2027-01-10' }
];

function wsDateGridHtml(dates, p) {
  const DAYS = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  const MON  = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const fmt  = d => MON[d.getMonth()] + ' ' + d.getDate();
  const holidayFor = d => WS_HOLIDAYS.find(h =>
    d >= new Date(h.start + 'T00:00:00') && d <= new Date(h.end + 'T23:59:59')) || null;

  const sorted = [...dates].sort();
  const out = [];
  sorted.forEach((iso, i) => {
    if (i > 0) {
      const prev = new Date(sorted[i - 1] + 'T12:00:00');
      const cur  = new Date(iso + 'T12:00:00');
      // Every weekly slot that falls between two consecutive class dates.
      const skipped = [];
      for (const t = new Date(prev); ; ) {
        t.setDate(t.getDate() + 7);
        if (t >= cur) break;
        skipped.push(new Date(t));
      }
      // A single gap can be BOTH a school holiday and a teacher absence — exclusions are
      // per teacher, so two teachers on the same weekday can have different gaps. Group the
      // skipped weeks by cause, in order, and emit one row per run.
      let run = [];
      const flush = () => {
        if (!run.length) return;
        const hol = run[0].hol;
        if (hol) {
          const hs = new Date(hol.start + 'T12:00:00'), he = new Date(hol.end + 'T12:00:00');
          const range = hs.getMonth() === he.getMonth()
            ? MON[hs.getMonth()] + ' ' + hs.getDate() + '\u2013' + he.getDate()
            : fmt(hs) + ' \u2013 ' + fmt(he);
          out.push(`<span class="date-skip">\u2014 ${hol.name} (${range}) \u2014</span>`);
        } else {
          // "Dec 9 & 16", not "Dec 9 & Dec 16" — repeat the month only when it changes.
          let lastMon = -1;
          const label = run.map(x => {
            const t = x.d.getMonth() === lastMon ? String(x.d.getDate()) : fmt(x.d);
            lastMon = x.d.getMonth();
            return t;
          }).join(' & ');
          out.push(`<span class="date-skip">\u2014 ${label}: no class (${WS_ABSENCE_REASON}) \u2014</span>`);
        }
        run = [];
      };
      skipped.forEach(d => {
        const hol = holidayFor(d);
        if (run.length && (run[0].hol || null) !== hol) flush();
        run.push({ d, hol });
      });
      flush();
    }
    const dt = new Date(iso + 'T12:00:00');
    out.push(`<span>${DAYS[dt.getDay()]} ${dt.getDate()} ${MON[dt.getMonth()]}</span>`);
  });
  return out.join('');
}

function wsEur(n) {
  const v = Number(n);
  if (!isFinite(v)) return n;
  return Number.isInteger(v) ? String(v) : v.toFixed(2);
}

function wsComputePrice(duration, sessionCount, fallbackFull, fallbackStudent) {
  const tier = WS_PRICE_TIERS[duration];
  const sc   = sessionCount || WS_STD_SESSIONS;
  const base = tier || (fallbackFull ? { full: fallbackFull, student: fallbackStudent || null } : null);
  if (!base || !base.full) return null;
  const isStd = sc === WS_STD_SESSIONS;
  const fp = isStd ? base.full    : Math.round(base.full    * sc / WS_STD_SESSIONS);
  // Student = exactly 12 % off the (prorated) full price, two decimals — what the app and Zoho charge (owner, 26 Oct 2026). Never round up.
  const sp = base.student ? Math.round(fp * 88) / 100 : null;
  const up = Math.round(fp * 0.2 * 100) / 100;
  return { full: fp, student: sp, uitpas: up };
}

function wsMakePrefix(styleName) {
  return (styleName || '').toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ').trim().split(/\s+/)
    .map(w => w[0] || '').join('').slice(0, 5) || 'st';
}

function wsShortDay(day) {
  return (day || '').slice(0, 3);
}

function wsClassifyLayout(levels) {
  if (!levels || !levels.length) return 'none';
  const dayCounts = {};
  levels.forEach(lv => {
    (lv.slots || []).forEach(s => {
      if (s.day) dayCounts[s.day] = (dayCounts[s.day] || 0) + 1;
    });
  });
  const distinctDays = Object.keys(dayCounts).length;
  // Day-based: 5+ levels
  if (levels.length >= 5) return 'day';
  // Day-based: single day with 3+ levels (e.g. Bachata L1/L2/L3 all Tuesday)
  if (distinctDays === 1 && levels.length >= 3) return 'day';
  // Day-based: multiple days where at least one day has 2+ levels
  if (distinctDays > 1 && Object.values(dayCounts).some(c => c > 1)) return 'day';
  return 'per-level';
}

const WS_TRIAL_WEEK = { end: '2026-09-19', label: '14–19 September' };

function wsTrialPillHtml(style, wsData) {
  const DAY_ORDER = ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
  const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const SHORT  = { Monday:'Mon', Tuesday:'Tue', Wednesday:'Wed', Thursday:'Thu',
                   Friday:'Fri', Saturday:'Sat', Sunday:'Sun' };
  // First session per weekday, across every level of this style.
  const firstByDay = {};
  ((style && style.levels) || []).forEach(lv => (lv.slots || []).forEach(s => {
    const d = (s.dates || [])[0];
    if (!d || !s.day) return;
    if (!firstByDay[s.day] || d < firstByDay[s.day]) firstByDay[s.day] = d;
  }));
  const days = Object.keys(firstByDay).sort((a, b) => DAY_ORDER.indexOf(a) - DAY_ORDER.indexOf(b));
  const earliest = days.length ? days.map(d => firstByDay[d]).sort()[0] : null;
  const startsLate = earliest && earliest > WS_TRIAL_WEEK.end;

  // Starts late and not opted in → render nothing rather than a trial it cannot honour.
  if (startsLate && !(wsData && wsData.trialFirstClass)) return '';

  let title, sub;
  if (startsLate) {
    const fmt = iso => { const p = iso.split('-'); return SHORT[days.find(d => firstByDay[d] === iso)] + ' ' + (+p[2]) + ' ' + MONTHS[+p[1] - 1]; };
    const list = days.map(d => fmt(firstByDay[d]));
    title = 'Free trial class · ' + (list.length > 1
      ? list.slice(0, -1).join(', ') + ' &amp; ' + list[list.length - 1]
      : list[0]);
    // What they do AFTER the free class depends on how the class is sold — a pass
    // style says "pick a pass", a miniseries has no pass to pick. Override per
    // class with `trialFirstClassNote` when neither default fits.
    const after = (wsData && wsData.trialFirstClassNote)
      || (wsData && wsData.passPricing ? 'Come once, then pick a pass.'
                                       : 'Come once, then sign up for the rest of the series.');
    // Plural only when the style actually runs on more than one weekday — Tono's
    // page covers four classes across two days, Bachata Solo Style is one Thursday.
    sub = (days.length > 1 ? 'These classes start' : 'This class starts')
        + ' after the trial week — your first class is free, no registration needed. ' + after;
  } else {
    title = 'Free trial week · ' + WS_TRIAL_WEEK.label;
    sub = 'Drop in to any class, no registration needed — subject to availability';
  }

  return `<link href="https://fonts.googleapis.com/css2?family=PT+Serif:ital,wght@0,400;0,700;1,400&display=swap" rel="stylesheet">
<div style="display:flex;align-items:center;gap:1rem;border-left:4px solid #D85A30;padding:.85rem 1.25rem;background:#FAECE7;border-radius:0 10px 10px 0;">
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#D85A30" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex-shrink:0;"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
  <div>
    <div style="font-size:.85rem;font-weight:700;color:#4A1B0C;font-family:'PT Serif',serif;line-height:1.4;">${title}</div>
    <div style="font-size:.75rem;color:#993C1D;font-family:'PT Serif',serif;margin-top:.1rem;line-height:1.4;">${sub}</div>
  </div>
</div>`;
}

function wsDropinSectionHtml(prefix, note, cfg) {
  const p = prefix;
  cfg = cfg || {};
  const packs = cfg.packs || WS_DROPIN_PACKS;
  // 2026-08-17: customer-facing wording is "session pass", never "drop-in" / "losse les".
  // These are 3- and 5-session packs (beurtenkaart), not turn-up-any-time drop-ins, and the
  // old label mis-sold what is actually bought. CSS class names keep the `dropin` stem on
  // purpose — they are internal identifiers wired to WS_STYLE_DATA and the pasted blocks.
  const label = cfg.label || 'Session passes';
  const cta   = cfg.cta   || 'Book a session pass →';
  const url   = cfg.url   || WS_DROPIN_URL;
  const tiles = packs.map(pk =>
    `<div class="${p}-dropin-pack"><div class="${p}-dropin-sessions">${pk.n}</div><div class="${p}-dropin-price">${pk.price}</div></div>`
  ).join('');
  // 2026-09-16 (Swapnil): a 3/5-session pass is bound to ONE class and expires at the end of the
  // semester it was bought in. Stated on every session-pass block so the question does not reach the
  // inbox. Pro-training class passes (cfg.label set) run on their own terms and do not get it.
  const validity = cfg.label ? '' : ' A pass is valid for this class only, until the end of the current semester.';
  return `<div class="${p}-dropin-section">
            <div><p class="${p}-dropin-label">${label}</p>
            <p class="${p}-dropin-note">${note || WS_DROPIN_NOTE}${validity}</p></div>
            <div class="${p}-dropin-packs">${tiles}</div>
            <a class="${p}-dropin-register dropin-register" href="${url}" target="_blank" rel="noopener">${cta}</a>
          </div>`;
}

function wsPerLevelCard(lv, idx, meta, prefix, isStarterSeries, levelDesc, opts) {
  opts = opts || {};
  const p = prefix;
  const slots = (opts.slotOverride ? [opts.slotOverride] : lv.slots) || [];
  const slot = slots[0] || {};
  const sc    = lv.sessionCount || WS_STD_SESSIONS;
  // Canonical price from slot duration (correct even when multiple levels share one meta.fullPrice)
  const price = wsComputePrice(slot.duration || null, sc, meta.fullPrice, meta.studentPrice);

  // Multi-slot: parallel timings (same level, different days e.g. Tue + Wed)
  const isMultiSlot = slots.length > 1;

  let priceLabel = '';
  // Pass-priced styles carry no semester term price — the shared pass table below
  // the cards is the only pricing. Never fall through to wsComputePrice here: the
  // tier price would be flatly wrong for a pass product.
  if (opts.passOnly) {
    priceLabel = `<p class="${p}-semester-only-note">Sold as a flexible pass — see pricing below</p>`;
  } else if (price) {
    const { full: fp, student: sp, uitpas: up } = price;
    if (isStarterSeries) {
      priceLabel = `<div class="${p}-price-row">
          <div class="${p}-price-col"><div class="${p}-price-amount">€${wsEur(fp)}</div><div class="${p}-price-label">Full price</div></div>
        </div>`;
    } else {
      priceLabel = `<div class="${p}-price-row">
          <div class="${p}-price-col"><div class="${p}-price-amount">€${wsEur(fp)}</div><div class="${p}-price-label">Full</div></div>
          <div class="${p}-price-col"><div class="${p}-price-amount">€${sp ? wsEur(sp) : '—'}</div><div class="${p}-price-label">Student / 2+</div></div>
          <div class="${p}-price-col"><div class="${p}-price-amount">€${wsEur(up)}</div><div class="${p}-price-label">UiTPAS −80%</div></div>
        </div>`;
    }
  }

  const levelName = opts.title || lv.level || ('Level ' + (idx + 1));
  // Level source for the badge: `_realLevel` is the feed's own level, preserved
  // by wsMergedStyle when a merged page relabels its cards. Without it an
  // "Int/Adv" class relabelled to "Ballet" would look unlevelled.
  const _lvlSrc = lv._realLevel || (opts.title ? (lv.level || '') : levelName);
  // Word-based levels ("Int/Adv", "Advanced", "Intermediate") are NOT beginner
  // classes. Before 2026-08-02 only "Level N" was recognised, so every one of
  // them rendered "Beginners welcome" + "No experience needed. Start here." —
  // the exact opposite of the truth for an Int/Adv professional class.
  const _isAdvWord = /int\s*\/?\s*adv|advanced|intermediate|gevorderd/i.test(_lvlSrc);
  const isL2plus = /level [2-9]|l[2-9]/i.test(_lvlSrc) || _isAdvWord;
  const _lvNum = parseInt((levelName.match(/\d+/) || [])[0]);
  const _l2Label = _isAdvWord
    ? (/int\s*\/?\s*adv/i.test(_lvlSrc) ? 'Int / Adv'
       : /advanced/i.test(_lvlSrc) ? 'Advanced' : 'Intermediate')
    : (_lvNum >= 4 ? 'Advanced' : _lvNum === 3 ? 'Intermediate' : 'Prior experience needed');
  const badgeClass = isStarterSeries ? '' : (isL2plus ? `${p}-badge-l2` : '');
  const badgeText = isStarterSeries ? '4-week series' : (isL2plus ? _l2Label : 'Beginners welcome');
  const cardClass = isStarterSeries ? `${p}-level-card ${p}-starter` : `${p}-level-card`;

  // When field: show all slots if parallel timings, otherwise just slot[0]
  const whenHtml = isMultiSlot
    ? slots.map(s => `<span style="display:block;">${s.day || '?'} ${s.start || ''}–${s.end || ''}</span>`).join('')
    : `${slot.day || '?'} ${slot.start || ''}–${slot.end || ''}`;

  // Dates: merge all slots' dates, dedupe, sort
  const _allDates = [...new Set(slots.flatMap(s => s.dates || []))].sort();
  // Month span of THIS card's dates. Was hardcoded "Sep–Jan", which is wrong for
  // any class that stops early (Tono's mornings end 10 Dec).
  const _mAbbr = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const _mOf = d => _mAbbr[new Date(d + 'T12:00:00').getMonth()];
  const _runMonths = _allDates.length
    ? (_mOf(_allDates[0]) === _mOf(_allDates[_allDates.length - 1])
        ? _mOf(_allDates[0])
        : _mOf(_allDates[0]) + '–' + _mOf(_allDates[_allDates.length - 1]))
    : 'Sep–Jan';
  const datesHtml = _allDates.length
    ? `<details class="${p}-date-list"><summary>${sc} sessions · ${_runMonths} · see all dates</summary>
          <div class="${p}-date-grid" translate="no">${wsDateGridHtml(_allDates, p)}</div>
        </details>`
    : `<!-- dates not yet in sheet — run runApplyPersonalExclusions() to populate col S -->`;

  const teacherAnchor = (slot.teacher || '').toLowerCase().split(' ')[0] || 'teacher';

  const registerUrl = isStarterSeries ? WS_ZOHO_STARTER_URL : WS_REG_URL;

  const descBlock = levelDesc
    ? `<div class="${p}-level-desc">${levelDesc}</div>`
    : '';

  return `        <div class="${cardClass}">
          <div class="${p}-card-top">
            <div>
              <div class="${p}-level-title">${levelName}</div>
              ${isStarterSeries
                ? `<div class="${p}-level-who">4-week intro — enrol any semester start</div>`
                : isL2plus
                  ? `<div class="${p}-level-who"><!-- tagline e.g. "Building on the foundation." --></div>`
                  : `<div class="${p}-level-who">No experience needed. Start here.</div>`
              }
            </div>
            <div class="${p}-level-badge ${badgeClass}">${badgeText}</div>
          </div>
          ${descBlock}
          <div class="${p}-level-meta">
            <div class="${p}-meta-item"><strong>When</strong><span>${whenHtml}</span></div>
            <div class="${p}-meta-item"><strong>Where</strong><span>${slot.studio ? 'Studio ' + String(slot.studio).replace(/^Studio\s+/i, '') : '?'}</span></div>
            <div class="${p}-meta-item"><strong>Teacher</strong><span>${slot.teacher || '?'}${slot.coTeachers ? ' & ' + slot.coTeachers : ''}</span></div>
            <div class="${p}-meta-item"><strong>Duration</strong><span>${slot.duration || '?'} min</span></div>
          </div>
          ${datesHtml}
          ${priceLabel}
          ${opts.semesterOnly ? `<p class="${p}-semester-only-note">Semester registration only</p>` : ''}
          ${opts.passOnly ? '' : `<a class="${p}-register-link register-link" href="${registerUrl}">${opts.dropinHtml ? 'Register for semester →' : 'Register →'}</a>`}
          ${opts.dropinHtml || ''}
        </div>`;
}

function wsDayCard(dayName, dayLevels, meta, prefix, descs) {
  const p = prefix;

  // Sort chronologically by start time so cards read in clock order
  dayLevels = [...dayLevels].sort((a, b) => (a.slot.start || '').localeCompare(b.slot.start || ''));

  // Detect whether all levels share the same teacher
  const _uniqueTeachers = [...new Set(dayLevels.map(e => (e.slot.teacher || '').trim()).filter(Boolean))];
  const _allSameTeacher = _uniqueTeachers.length <= 1;

  // Build level-by-level time rows
  const levelRows = dayLevels.map((entry, i) => {
    const lv = entry.lv;
    const slot = entry.slot;
    const sc = lv.sessionCount || WS_STD_SESSIONS;
    // Canonical price from slot duration — correct even for mixed-duration day cards
    const price = wsComputePrice(slot.duration || null, sc, meta.fullPrice, meta.studentPrice);
    const fp = price ? price.full    : null;
    const sp = price ? price.student : null;
    const up = price ? price.uitpas  : null;
    // Same word-based-level fix as wsPerLevelCard: "Int/Adv" is not a beginner
    // class. Ballet carries Shirley's Level 1/2/3 alongside Tono's Int/Adv, so
    // this path renders both and must label each correctly.
    const _dSrc = lv._realLevel || lv.level || '';
    const _dAdvWord = /int\s*\/?\s*adv|advanced|intermediate|gevorderd/i.test(_dSrc);
    const isL2plus = /level [2-9]|l[2-9]/i.test(_dSrc) || _dAdvWord;
    const _dNum = parseInt((_dSrc.match(/\d+/) || [])[0]);
    const _dLabel = _dAdvWord
      ? (/int\s*\/?\s*adv/i.test(_dSrc) ? 'Int / Adv'
         : /advanced/i.test(_dSrc) ? 'Advanced' : 'Intermediate')
      : (isL2plus ? (_dNum >= 4 ? 'Advanced' : _dNum === 3 ? 'Intermediate' : 'Prior experience needed') : 'Beginners welcome');
    const levelDesc = descs ? (descs[lv.level] || descs['Level ' + _dNum] || '') : '';
    return `<div class="${p}-day-level">
              <div class="${p}-day-level-row">
                <span class="${p}-day-level-name">${lv.level || 'Level'}</span>
                <span class="${p}-day-level-time">${slot.start || ''}–${slot.end || ''} · ${slot.duration || '?'} min</span>
                <span class="${p}-day-level-badge ${isL2plus ? p + '-badge-l2' : ''}">${_dLabel}</span>
              </div>
              ${fp ? `<div class="${p}-day-pricing">€${wsEur(fp)}${sp ? ' · €' + wsEur(sp) + ' student' : ''} · €${wsEur(up)} UiTPAS</div>` : ''}
              ${!_allSameTeacher ? `<div class="${p}-day-level-teacher">Teacher: ${slot.teacher || '?'}</div>` : ''}
              ${levelDesc ? `<details class="${p}-day-desc"${i === 0 ? ' open' : ''}><summary class="${p}-day-desc-sum">About this level</summary><p class="${p}-day-desc-text">${levelDesc}</p></details>` : ''}
            </div>`;
  }).join('');

  // Use first slot for When/Where/Teacher
  const firstSlot = (dayLevels[0] && dayLevels[0].slot) || {};
  const lastSlot  = (dayLevels[dayLevels.length - 1] && dayLevels[dayLevels.length - 1].slot) || {};
  const timeRange = `${firstSlot.start || ''}–${lastSlot.end || ''}`;
  const teacherAnchor = (firstSlot.teacher || '').toLowerCase().split(' ')[0] || 'teacher';

  // Month span from this card's own dates — was hardcoded "Sep–Jan", which printed
  // on Bachata Solo Style (8 Oct – 17 Dec) until 2026-09-28.
  const _fsMonths = (() => {
    const ds = [...(firstSlot.dates || [])].sort();
    if (!ds.length) return 'Sep–Jan';
    const m = d => ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][new Date(d + 'T12:00:00').getMonth()];
    return m(ds[0]) === m(ds[ds.length - 1]) ? m(ds[0]) : m(ds[0]) + '–' + m(ds[ds.length - 1]);
  })();
  const datesHtml = (firstSlot.dates && firstSlot.dates.length)
    ? `<details class="${p}-date-list"><summary>${dayLevels[0].lv.sessionCount || 14} sessions · ${_fsMonths} · see all dates</summary>
          <div class="${p}-date-grid" translate="no">${wsDateGridHtml(firstSlot.dates, p)}</div>
        </details>`
    : '';

  return `        <div class="${p}-level-card">
          <div class="${p}-card-top">
            <div>
              <div class="${p}-level-title">${dayName} evenings</div>
              <div class="${p}-level-who">${dayLevels.map(e => e.lv.level || 'Level').join(' + ')}</div>
            </div>
            <div class="${p}-level-badge">${dayLevels.length} classes</div>
          </div>
          <div class="${p}-day-levels">${levelRows}</div>
          <hr style="border:none;border-top:1px solid #e4e0db;margin:.85rem 0;">
          <div class="${p}-level-meta">
            <div class="${p}-meta-item"><strong>When</strong><span>${dayName} ${timeRange}</span></div>
            <div class="${p}-meta-item"><strong>Where</strong><span>${firstSlot.studio ? 'Studio ' + String(firstSlot.studio).replace(/^Studio\s+/i, '') : '?'}</span></div>
            <div class="${p}-meta-item"><strong>Teacher</strong><span>${_allSameTeacher
              ? (firstSlot.teacher || '?') + (firstSlot.coTeachers ? ' & ' + firstSlot.coTeachers : '')
              : dayLevels.map(e => `${e.lv.level}: ${e.slot.teacher || '?'}`).join('<br>')
            }</span></div>
          </div>
          ${datesHtml}
          <a class="${p}-register-link register-link" href="${WS_REG_URL}">Register →</a>
        </div>`;
}

function wsLevelsHtml(style, descsByLevel, wsData) {
  const meta   = style.meta   || {};
  let   levels = Array.isArray(style.levels) ? style.levels : [];

  // ── Starter Series ────────────────────────────────────────────────────────
  // A 4-week on-ramp sold alongside the semester course (Bhangra EUR 50, ISC EUR 58).
  // It is NOT a level in the sheet, so it has to be synthesised: same day / time /
  // teacher / studio as the style's first slot, the first `sessions` dates of that
  // slot, and the standard tier prorated 4/16 — which is exactly where 50 and 58 come
  // from, so nothing is hardcoded.
  //
  // Restored 2026-08-12. It had vanished from both the generator and the feed while the
  // offering was still running and still advertised in the pages' own About text; the
  // pasted blocks were the only place it survived. Confirmed still running by Swapnil.
  // `isStarterSeries` is keyed on /starter/i in the level name, so the label must
  // contain the word "Starter".
  const _starter = wsData && wsData.starterSeries;
  if (_starter && levels.length) {
    const _base = (levels[0].slots || [])[0];
    if (_base) {
      const _n = _starter.sessions || 4;
      levels = levels.concat([{
        level: _starter.label || (_n + '-Week Starter Series'),
        sessionCount: _n,
        slots: [Object.assign({}, _base, { dates: (_base.dates || []).slice(0, _n) })]
      }]);
    }
  }
  const _descs = (descsByLevel && Object.keys(descsByLevel).length ? descsByLevel : null) || meta.descByLevel || {};
  const p      = wsMakePrefix(style.name);
  // Pass-priced styles always render per-level (one card per day-slot) so each
  // class gets its own card above the shared pass table. Without this override
  // wsClassifyLayout sees two levels back-to-back on the same day (Tono's Ballet
  // 10:00 + Contemporary 11:30) and picks the day-based layout, which has no
  // pass-table branch.
  const layout = (wsData && wsData.passPricing) ? 'per-level' : wsClassifyLayout(levels);

  // The "Semester" stat used to print the WS_SEMESTER_DATES constant on every
  // block, which is wrong for any class that does not run the whole semester
  // (Tono's mornings are Sep 28 – Dec 10, not Sep 14 – Jan 30). Derive it from
  // this style's own slot dates and fall back to the constant only when the
  // sheet has no dates yet.
  const _runDates = [...new Set(levels.flatMap(lv => (lv.slots || []).flatMap(s => s.dates || [])))].sort();
  const _fmtRun = d => {
    const dt = new Date(d + 'T12:00:00');
    const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    return months[dt.getMonth()] + ' ' + dt.getDate();
  };
  const _styleRunRange = _runDates.length
    ? _fmtRun(_runDates[0]) + ' – ' + _fmtRun(_runDates[_runDates.length - 1])
    : WS_SEMESTER_DATES;

  // Collect all unique days for semester-tag
  const allDays = [];
  levels.forEach(lv => (lv.slots || []).forEach(s => { if (s.day && !allDays.includes(s.day)) allDays.push(s.day); }));
  const dayOrder = ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
  allDays.sort((a, b) => dayOrder.indexOf(a) - dayOrder.indexOf(b));
  // Determine time-of-day label per day from first matching slot
  const _slotsByDay = {};
  levels.forEach(lv => (lv.slots || []).forEach(s => { if (s.day && !_slotsByDay[s.day]) _slotsByDay[s.day] = s; }));
  const _timeLabel = s => {
    const h = parseInt((s.start || '00:00').split(':')[0]);
    return h < 12 ? 'mornings' : h < 17 ? 'afternoons' : 'evenings';
  };
  const semesterTagDays = allDays.map(d => wsShortDay(d) + ' ' + (_slotsByDay[d] ? _timeLabel(_slotsByDay[d]) : 'evenings')).join(' + ');

  // Drop-in styles (Pilates / Wed Yoga) render one card per day-slot.
  // Pass-priced styles reuse the drop-in day-card machinery: every day they run on
  // is a "pass day", so each slot gets its own card and ONE shared pass table
  // renders below them (the pass is spendable across all of them).
  const _passCfg = (wsData && wsData.passPricing) ? wsData.passPricing : null;
  const _dropinDays = _passCfg
    ? [...new Set(levels.flatMap(lv => (lv.slots || []).map(s => s.day)).filter(Boolean))]
    : ((wsData && Array.isArray(wsData.dropinDays)) ? wsData.dropinDays : null);
  const _totalSlots = levels.reduce((n, lv) => n + ((lv.slots || []).length), 0);
  // Count how many cards will actually render — per-level: one per level (or one per
  // day-slot for drop-in styles); day-based: one per unique day.
  const renderedCardCount = layout === 'day'
    ? dayOrder.filter(d => allDays.includes(d)).length
    : (_dropinDays ? _totalSlots : levels.length);
  const isSingleCard = renderedCardCount === 1;
  const gridCols = isSingleCard ? '1fr' : '1fr 1fr';
  const gridExtra = isSingleCard ? 'max-width:640px;margin:0 auto;' : '';

  // Generate cards
  let cardsHtml = '';
  let dropinBelowHtml = '';   // shared drop-in section rendered below the cards (multi-day drop-in styles)
  if (layout === 'per-level' && _dropinDays) {
    // Drop-in styles: one card per day-slot.
    // • Single drop-in day (e.g. Wed Yoga): drop-in block under that day's card,
    //   "Semester registration only" note on the others.
    // • Multiple drop-in days (e.g. Pilates Tue+Wed): ONE shared drop-in section
    //   below both cards — the pack covers any day, so don't repeat it per card.
    const _tod = s => { const h = parseInt((s.start || '0').split(':')[0]); return h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening'; };
    const _multiDropin = _dropinDays.length > 1;
    const cards = [];
    levels.forEach((lv, i) => {
      const levelDesc = _descs[lv.level] || _descs['Level ' + (i + 1)] || '';
      // This path renders ONE CARD PER SLOT, so a level taught on two days (Yoga Tue+Thu,
      // Pilates Tue+Wed) produced the same description twice on one page. The description
      // belongs to the level, not the slot — emit it on the first card only (D-024: each
      // fact exactly once per surface).
      let _descUsed = false;
      (lv.slots || []).forEach(s => {
        const isDropin = _dropinDays.includes(s.day);
        cards.push(wsPerLevelCard(lv, i, meta, p, false, _descUsed ? '' : levelDesc, {
          slotOverride: s,
          // Pass/merged pages carry more than one style, so the card title leads
          // with the level label; drop-in pages keep the plain "Monday morning".
          title: (_passCfg && lv.level ? lv.level + ' · ' : '') + (s.day || '') + ' ' + _tod(s),
          dropinHtml: (!_passCfg && !_multiDropin && isDropin) ? wsDropinSectionHtml(p) : '',
          semesterOnly: (!_passCfg && !_multiDropin && !isDropin),
          passOnly: !!_passCfg
        }));
        _descUsed = true;
      });
    });
    cardsHtml = cards.join('\n');
    if (_passCfg) {
      dropinBelowHtml = '\n  <div style="max-width:640px;margin:1.5rem auto 0;">' +
        wsDropinSectionHtml(p, _passCfg.note, {
          packs: _passCfg.packs || WS_PASS_PACKS,
          label: _passCfg.label || 'Class passes',
          cta:   _passCfg.cta   || 'Book a pass →',
          url:   _passCfg.url   || WS_PASS_URL
        }) + '</div>';
    } else if (_multiDropin) {
      const _note = 'Prefer flexibility? Come to any ' + _dropinDays.join(' or ') +
        ' session — pick 3 or 5 dates, no semester commitment needed.';
      dropinBelowHtml = '\n  <div style="max-width:640px;margin:1.5rem auto 0;">' + wsDropinSectionHtml(p, _note) + '</div>';
    }
  } else if (layout === 'per-level') {
    cardsHtml = levels.map((lv, i) => {
      const isStarter = /starter/i.test(lv.level || '');
      // A starter series is NOT "level i+1". The positional fallback handed it whatever level
      // happened to sit at that index, so the identical description rendered twice on one page
      // — observed on Indian Semi-Classical 2026-08-12, where the Level 2 text repeated verbatim
      // on the 4-Week Starter card. A starter card gets a description only if one is keyed to it.
      const levelDesc = _descs[lv.level] || (isStarter ? '' : (_descs['Level ' + (i + 1)] || ''));
      return wsPerLevelCard(lv, i, meta, p, isStarter, levelDesc);
    }).join('\n');
  } else {
    // Day-based: group slots by day
    const byDay = {};
    levels.forEach(lv => {
      (lv.slots || []).forEach(slot => {
        const day = slot.day || 'Unknown';
        if (!byDay[day]) byDay[day] = [];
        byDay[day].push({ lv, slot });
      });
    });
    dayOrder.filter(d => byDay[d]).forEach(day => {
      cardsHtml += wsDayCard(day, byDay[day], meta, p, _descs) + '\n';
    });
  }

  const fullCss = `<link href="${WS_GOOGLE_FONTS}" rel="stylesheet">
<style>
.${p}-reg{width:100%;font-family:'PT Serif',Georgia,serif;}
.${p}-reg .section-label{font-size:.72rem;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:#1a1a1a;font-family:'Marcellus',serif;margin:0 0 .5rem;}
.${p}-reg h2.section-h{font-family:'Marcellus',serif;font-weight:400;font-size:1.6rem;color:#1a1a1a;margin:0 0 .5rem;}
.${p}-reg .stat-row{display:flex;flex-wrap:wrap;gap:.75rem 2rem;margin:.65rem 0 1.5rem;align-items:flex-start;}
.${p}-reg .stat-item{display:flex;flex-direction:column;gap:.15rem;}
.${p}-reg .stat-val{font-size:.85rem;font-weight:400;color:#1a1a1a;font-family:'Marcellus',serif;}
.${p}-reg .stat-key{font-size:.72rem;font-weight:700;text-transform:uppercase;letter-spacing:.1em;color:#6b6b6b;}
.${p}-reg .stat-div{width:1px;background:rgba(0,0,0,.12);align-self:stretch;margin:.1rem 0;}
@media(max-width:500px){.${p}-reg .stat-div{display:none;}}
.${p}-reg .level-cards{display:grid;grid-template-columns:${gridCols};gap:1rem;width:100%;${gridExtra}}
@media(max-width:700px){.${p}-reg .level-cards{grid-template-columns:1fr;}}
@media(max-width:480px){.${p}-reg .${p}-level-meta{grid-template-columns:1fr;}}
.${p}-reg .${p}-level-card{background:#fff;border:1.5px solid #e4e0db;border-radius:10px;padding:1.35rem 1.4rem;display:flex;flex-direction:column;gap:.85rem;}
.${p}-reg .${p}-starter{background:#F5ECFF;border-color:#B564F7;}
.${p}-reg .${p}-card-top{display:flex;justify-content:space-between;align-items:flex-start;gap:.75rem;}
.${p}-reg .${p}-level-title{font-family:'Marcellus',serif;font-weight:400;font-size:1.15rem;color:#1a1a1a;margin:0;}
.${p}-reg .${p}-level-who{font-size:.8rem;color:#6b6b6b;margin-top:.2rem;}
.${p}-reg .${p}-level-badge{font-size:.65rem;font-weight:700;letter-spacing:.06em;text-transform:uppercase;background:#F5ECFF;color:#B564F7;border-radius:99px;padding:.25rem .75rem;white-space:nowrap;flex-shrink:0;}
.${p}-reg .${p}-badge-l2{background:#1a1a1a;color:#fff;}
.${p}-reg .${p}-level-prereq{font-size:.78rem;color:#555;line-height:1.55;font-style:italic;background:#FAF8F4;border-left:3px solid #B564F7;padding:.55rem .8rem;border-radius:0 4px 4px 0;}
.${p}-reg .${p}-level-desc{font-size:.82rem;color:#555;line-height:1.55;margin-bottom:.25rem;}
.${p}-reg .${p}-level-meta{display:grid;grid-template-columns:1fr 1fr;gap:.5rem .75rem;}
.${p}-reg .${p}-meta-item{font-size:.8rem;color:#6b6b6b;display:flex;flex-direction:column;gap:.1rem;}
.${p}-reg .${p}-meta-item strong{font-size:.72rem;font-weight:700;text-transform:uppercase;letter-spacing:.07em;color:#1a1a1a;}
.${p}-reg .${p}-meta-item a{color:#1a1a1a;text-decoration:underline;}
.${p}-reg .${p}-date-list{border:1px solid #e4e0db;border-radius:6px;overflow:hidden;}
.${p}-reg .${p}-date-list summary{padding:.55rem .85rem;font-size:.72rem;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:#B564F7;cursor:pointer;min-height:44px;display:flex;align-items:center;}
.${p}-reg .${p}-date-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:.3rem;padding:.65rem .85rem;background:#faf8f4;}
.${p}-reg .${p}-date-grid span{font-size:.72rem;color:#444;}
.${p}-reg .${p}-date-grid .date-skip{grid-column:1/-1;text-align:center;font-size:.7rem;color:#B564F7;font-style:italic;padding:.25rem 0;border-top:1px dashed #e4e0db;}
.${p}-reg .${p}-price-row{display:flex;border:1.5px solid #e4e0db;border-radius:8px;overflow:hidden;}
.${p}-reg .${p}-price-col{flex:1;padding:.65rem .75rem;text-align:center;border-right:1px solid #e4e0db;}
.${p}-reg .${p}-price-col:last-child{border-right:none;}
@media(max-width:480px){.${p}-reg .${p}-price-row{flex-direction:column;}.${p}-reg .${p}-price-col{border-right:none;border-bottom:1px solid #e4e0db;}.${p}-reg .${p}-price-col:last-child{border-bottom:none;}}
.${p}-reg .${p}-price-amount{font-family:'Marcellus',serif;font-size:1.1rem;color:#1a1a1a;}
.${p}-reg .${p}-price-label{font-size:.72rem;font-weight:700;text-transform:uppercase;letter-spacing:.07em;color:#5a5a5a;margin-top:.15rem;}
.${p}-reg .${p}-day-levels{display:flex;flex-direction:column;gap:.65rem;}
.${p}-reg .${p}-day-level{background:#faf8f4;border-radius:6px;padding:.6rem .8rem;}
.${p}-reg .${p}-day-level-row{display:flex;align-items:center;gap:.5rem;flex-wrap:wrap;}
.${p}-reg .${p}-day-level-name{font-size:.85rem;font-weight:700;color:#1a1a1a;flex:1;}
.${p}-reg .${p}-day-level-time{font-size:.78rem;color:#6b6b6b;}
.${p}-reg .${p}-day-level-badge{font-size:.72rem;font-weight:700;text-transform:uppercase;background:#F5ECFF;color:#B564F7;border-radius:99px;padding:.15rem .55rem;}
.${p}-reg .${p}-day-pricing{font-size:.75rem;color:#6b6b6b;margin-top:.3rem;}
.${p}-reg .${p}-day-desc{border-top:1px solid #e4e0db;margin-top:.5rem;padding-top:.4rem;}
.${p}-reg .${p}-day-level-teacher{font-size:.75rem;color:#666;margin-top:.2rem;}
.${p}-reg .${p}-day-desc-sum{font-size:.7rem;font-weight:700;text-transform:uppercase;letter-spacing:.07em;color:#B564F7;cursor:pointer;list-style:none;padding:.1rem 0;}
.${p}-reg .${p}-day-desc-sum::-webkit-details-marker{display:none;}
.${p}-reg .${p}-day-desc-text{font-size:.8rem;color:#555;line-height:1.6;margin:.5rem 0 0;}
.${p}-reg a.register-link,
.${p}-reg a.register-link:link,
.${p}-reg a.register-link:visited,
.${p}-reg a.register-link:hover,
.${p}-reg a.register-link:focus,
.${p}-reg a.register-link:active{display:block!important;width:100%!important;box-sizing:border-box!important;padding:.75rem 1rem!important;background:#000!important;background-color:#000!important;background-image:none!important;color:#ffffff!important;text-align:center!important;text-decoration:none!important;font-size:.82rem!important;font-weight:700!important;letter-spacing:.08em!important;text-transform:uppercase!important;border-radius:8px!important;border:0!important;box-shadow:none!important;transition:background .15s!important;pointer-events:auto!important;cursor:pointer!important;}
.${p}-reg a.register-link:hover{background:#B564F7!important;background-color:#B564F7!important;}
.${p}-reg .spring-note{display:flex;align-items:center;gap:.5rem;font-size:.8rem;color:#5a3a7a;background:#f5ecff;border:1px solid #e0ccf8;border-radius:6px;padding:.55rem .9rem;margin-top:1.25rem;}
.${p}-reg .spring-note a{color:#B564F7;text-decoration:none;font-weight:700;}
.${p}-reg .spring-note a:hover{text-decoration:underline;}
.${p}-reg .${p}-semester-only-note{font-size:.75rem;color:#6b6b6b;text-align:center;padding:.35rem 0 0;margin:0;}
.${p}-reg .${p}-dropin-section{border-top:1.5px dashed #d4bef7;padding-top:1rem;margin-top:.25rem;display:flex;flex-direction:column;gap:.75rem;}
.${p}-reg .${p}-dropin-label{font-size:.68rem;font-weight:700;letter-spacing:.13em;text-transform:uppercase;color:#B564F7;margin:0 0 .35rem;}
.${p}-reg .${p}-dropin-note{font-size:.78rem;color:#6b6b6b;margin:0;line-height:1.5;}
.${p}-reg .${p}-dropin-packs{display:flex;gap:.65rem;}
.${p}-reg .${p}-dropin-pack{flex:1;border:1.5px solid #d4bef7;border-radius:8px;padding:.7rem .75rem;text-align:center;background:#faf4ff;}
.${p}-reg .${p}-dropin-sessions{font-size:.68rem;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:#B564F7;margin-bottom:.2rem;}
.${p}-reg .${p}-dropin-price{font-family:'Marcellus',serif;font-size:1.2rem;color:#1a1a1a;}
.${p}-reg a.dropin-register,
.${p}-reg a.dropin-register:link,
.${p}-reg a.dropin-register:visited,
.${p}-reg a.dropin-register:hover,
.${p}-reg a.dropin-register:focus,
.${p}-reg a.dropin-register:active{display:block!important;text-align:center!important;background:transparent!important;background-color:transparent!important;background-image:none!important;color:#B564F7!important;font-family:'PT Serif',Georgia,serif!important;font-size:.85rem!important;font-weight:700!important;letter-spacing:.04em!important;text-decoration:none!important;border:1.5px solid #B564F7!important;border-radius:7px!important;padding:.6rem 1rem!important;box-shadow:none!important;outline:none!important;pointer-events:auto!important;cursor:pointer!important;}
.${p}-reg a.dropin-register:hover{background:#B564F7!important;background-color:#B564F7!important;color:#fff!important;}
.${p}-reg .${p}-partner-callout{display:flex;gap:.6rem;align-items:flex-start;background:#F5ECFF;border:1.5px solid #dbc5f8;border-radius:8px;padding:.7rem 1rem;margin-bottom:1.25rem;font-size:.83rem;color:#3a1a5c;line-height:1.55;}
.${p}-reg .${p}-partner-callout strong{font-weight:700;}
.${p}-reg .${p}-partner-callout a{color:#B564F7;text-decoration:none;}
.${p}-reg .${p}-partner-callout a:hover{text-decoration:underline;}
</style>
<div class="${p}-reg">
  ${isSingleCard ? `<div style="max-width:640px;margin:0 auto;">` : ''}
  <h2 class="section-h">Levels &amp; registration</h2>
  <div class="stat-row">
    <div class="stat-item"><span class="stat-val">${_styleRunRange}</span><span class="stat-key">Semester</span></div>
    <div class="stat-div"></div>
    <div class="stat-item"><span class="stat-val">${Math.max(...levels.map(lv => lv.sessionCount || 16))} sessions</span><span class="stat-key">Classes</span></div>
    <div class="stat-div"></div>
    <div class="stat-item"><span class="stat-val">${semesterTagDays || '—'}</span><span class="stat-key">Schedule</span></div>
    <div class="stat-div"></div>
    <div class="stat-item"><span class="stat-val">${levels.length} ${levels.length === 1 ? 'level' : 'levels'}</span><span class="stat-key">Levels</span></div>
  </div>
  ${wsData && wsData.partnerRequired ? `<div class="${p}-partner-callout">
    <span aria-hidden="true">&#128107;</span>
    <span><strong>Partner required</strong> — please register together with your dance partner.${wsData.partnerForumUrl ? ` Looking for one? <a href="${wsData.partnerForumUrl}">Join the Shoonya Dance Forum →</a>` : ''}</span>
  </div>` : ''}
  <div class="level-cards">
${cardsHtml}  </div>${dropinBelowHtml}
  ${WS_SPRING_NOTE ? `<p class="spring-note"><span aria-hidden="true">&#127800;</span><span>${WS_SPRING_NOTE} — <a href="${WS_SPRING_SCHEDULE_URL}">view the spring schedule →</a></span></p>` : ''}
  ${isSingleCard ? `</div>` : ''}
</div>`;

  return fullCss;
}

  return { render: wsLevelsHtml, styleData: WS_STYLE_DATA, computePrice: wsComputePrice,
           classifyLayout: wsClassifyLayout, makePrefix: wsMakePrefix };
  })();
  // ─── END GENERATED ───

})();

// ─── NATIVE LOOK for the Practical / Also-at-Shoonya block (owner 16 Nov 2026). Scoped: the style-page block sets html.sdc-native; pages without it keep the old look.
(function(){var s=document.createElement('style');s.id='wsep-native';s.textContent="/* ws-embed.js html.sdc-native .wsep-prac \u2014 NATIVE LOOK (owner 16 Nov 2026): white, black text, thin lines, purple only on hover and focus. */\nhtml.sdc-native .wsep-prac .sec-label{color:#000;letter-spacing:.1em}\nhtml.sdc-native .wsep-prac h2.section-h{color:#000}\nhtml.sdc-native .wsep-prac .prac-item h4{color:#000}\nhtml.sdc-native .wsep-prac .prac-item p{color:#4a4a4a}\n/* related-style cards: hairline box instead of solid purple */\nhtml.sdc-native .wsep-prac .also-card{background:#fff;color:#000;border:1px solid rgba(0,0,0,.2);border-radius:0;padding:1.5rem 1.4rem;transition:border-color .15s,box-shadow .15s}\nhtml.sdc-native .wsep-prac .also-card:hover{opacity:1;border-color:#B564F7;box-shadow:inset 0 0 0 1px #B564F7}\nhtml.sdc-native .wsep-prac .also-card:focus-within{outline:3px solid #B564F7;outline-offset:3px}\nhtml.sdc-native .wsep-prac .also-card h3{color:#000}\nhtml.sdc-native .wsep-prac .also-card .also-meta{color:#4a4a4a}\nhtml.sdc-native .wsep-prac .also-card .also-cta{color:#000;text-decoration:underline;text-underline-offset:3px}\nhtml.sdc-native .wsep-prac .also-card:hover .also-cta{text-decoration-color:#B564F7;text-decoration-thickness:2px}\n/* practical facts list: top rule black, hairlines, no emoji icons, black links */\nhtml.sdc-native .wsep-prac .wsep-pi-info{border:0;border-top:1px solid #000;border-bottom:1px solid rgba(0,0,0,.2);border-radius:0;padding:.25rem 0}\nhtml.sdc-native .wsep-prac .wsep-pi-row{border-bottom:1px solid rgba(0,0,0,.1);padding:.7rem 0}\nhtml.sdc-native .wsep-prac .wsep-pi-row:first-child{padding-top:.45rem}\nhtml.sdc-native .wsep-prac .wsep-pi-row:last-child{padding-bottom:.45rem}\nhtml.sdc-native .wsep-prac .wsep-pi-icon{display:none}\nhtml.sdc-native .wsep-prac .wsep-pi-text{font-size:.95rem;color:#222}\nhtml.sdc-native .wsep-prac .wsep-pi-text strong{color:#000}\nhtml.sdc-native .wsep-prac .wsep-pi-text a,html.sdc-native .wsep-prac .wsep-pi-text a:link,html.sdc-native .wsep-prac .wsep-pi-text a:visited{color:#000;text-decoration:underline;text-underline-offset:3px}\nhtml.sdc-native .wsep-prac .wsep-pi-text a:hover{text-decoration-color:#B564F7;text-decoration-thickness:2px}\nhtml.sdc-native .wsep-prac .wsep-pi-text a:focus-visible{outline:3px solid #B564F7;outline-offset:3px}\n/* drop-in packs and shoe grid: no tint, no dashed purple */\nhtml.sdc-native .wsep-prac .wsep-dropin{border-top:1px solid #000;padding-top:1.1rem}\nhtml.sdc-native .wsep-prac .wsep-dropin-label,html.sdc-native .wsep-prac .wsep-dropin-sessions{color:#000}\nhtml.sdc-native .wsep-prac .wsep-dropin-pack{background:#fff;border:1px solid rgba(0,0,0,.2);border-radius:0}\nhtml.sdc-native .wsep-prac .wsep-shoe-item{background:#fff;border:1px solid rgba(0,0,0,.2);border-radius:0}\nhtml.sdc-native .wsep-prac .wsep-shoe-sub,html.sdc-native .wsep-prac .wsep-shoe-buy-label{color:#4a4a4a}\n\n/* PALETTE (owner 16 Nov): white block, pink #F2B8B4 header bands, black text */\nhtml.sdc-native .wsep-prac .also-card{padding:0;border:1px solid #000;display:flex;flex-direction:column;background:#fff}\nhtml.sdc-native .wsep-prac .also-card h3{background:#F2B8B4;color:#000;margin:0;padding:14px 20px;font-size:1.25rem}\nhtml.sdc-native .wsep-prac .also-card .also-meta{margin:0;padding:16px 20px 0}\nhtml.sdc-native .wsep-prac .also-card .also-cta{margin:14px 20px 20px;align-self:flex-start}\nhtml.sdc-native .wsep-prac .prac-item{border:1px solid #000;padding:0;background:#fff}\nhtml.sdc-native .wsep-prac .prac-item h4{background:#F2B8B4;margin:0;padding:12px 20px;color:#000}\nhtml.sdc-native .wsep-prac .prac-item p{margin:0;padding:16px 20px 20px;color:#222}\n/* FACTS CARD (owner 16 Nov, variant A): generated from the app's data by the block, moved under the hero by the script below */\n.sdc-facts-card .ca-nl,.sdc-sec-label .ca-nl,.sfc-jump .ca-nl{display:none}html[lang^=nl] .sdc-facts-card .ca-nl,html[lang^=nl] .sdc-sec-label .ca-nl,html[lang^=nl] .sfc-jump .ca-nl{display:inline}html[lang^=nl] .sdc-facts-card .ca-en,html[lang^=nl] .sdc-sec-label .ca-en,html[lang^=nl] .sfc-jump .ca-en{display:none}\nhtml.sdc-native .sdc-facts-card{box-sizing:border-box;border:1px solid #000;background:#fff;color:#000;margin:0 0 28px;font-family:'PT Serif',Georgia,serif;font-variant-numeric:tabular-nums}\nhtml.sdc-native .sdc-facts-card .sfc-hd{background:#F2B8B4;padding:12px 20px;display:flex;flex-wrap:wrap;gap:2px 16px;align-items:baseline}\nhtml.sdc-native .sdc-facts-card .sfc-hd b{font:400 22px/1.25 Marcellus,Georgia,serif}html.sdc-native .sdc-facts-card .sfc-hd span{font-size:15px}\nhtml.sdc-native .sdc-facts-card .sfc-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr))}\nhtml.sdc-native .sdc-facts-card .sfc-c{padding:14px 20px;border-top:1px solid rgba(0,0,0,.15);display:flex;flex-direction:column;gap:6px;min-width:0}\nhtml.sdc-native .sdc-facts-card .sfc-c:nth-child(3n+2),html.sdc-native .sdc-facts-card .sfc-c:nth-child(3n){border-left:1px solid rgba(0,0,0,.15)}\nhtml.sdc-native .sdc-facts-card .sfc-k{font:600 11px/1 Inter,Arial,sans-serif;letter-spacing:.1em;text-transform:uppercase;color:#4a4a4a}\nhtml.sdc-native .sdc-facts-card .sfc-v{font-size:18px;line-height:1.35}html.sdc-native .sdc-facts-card .sfc-v small{font-size:14px;color:#333}\nhtml.sdc-native .sdc-facts-card .sfc-jump{padding:12px 20px 16px;border-top:1px solid #000;display:flex;flex-wrap:wrap;gap:6px 22px;font-size:16px}\nhtml.sdc-native .sdc-facts-card .sfc-jump span{color:#4a4a4a}html.sdc-native .sdc-facts-card .sfc-jump a{color:#000;text-decoration:underline;text-underline-offset:3px;cursor:pointer}\nhtml.sdc-native .sdc-facts-card .sfc-jump a:hover{text-decoration-color:#B564F7;text-decoration-thickness:2px}\n@media(max-width:700px){html.sdc-native .sdc-facts-card .sfc-grid{grid-template-columns:repeat(2,minmax(0,1fr))}html.sdc-native .sdc-facts-card .sfc-c:nth-child(3n+2),html.sdc-native .sdc-facts-card .sfc-c:nth-child(3n){border-left:0}html.sdc-native .sdc-facts-card .sfc-c:nth-child(2n){border-left:1px solid rgba(0,0,0,.15)}}\n/* SECTION LABELS: a rule and a colour tab above every section */\nhtml.sdc-native .sdc-sec-label{box-sizing:border-box;border-top:1px solid #000;padding:12px 0 0;margin-top:36px;background:#fff}\nhtml.sdc-native .sdc-sec-label>span{display:inline-block;color:#000;font:600 12px/1 Inter,Arial,sans-serif;letter-spacing:.1em;text-transform:uppercase;padding:6px 10px}\n\n/* FACTS CARD, vertical (owner 16 Nov: \"like mockup 2\" = card on the hero photo, rows stacked) */\nhtml.sdc-native .sdc-facts-card.sfc-vert{margin:0;box-shadow:0 4px 28px rgba(0,0,0,.28)}\nhtml.sdc-native .sdc-facts-card.sfc-vert .sfc-grid{grid-template-columns:minmax(0,1fr)}\nhtml.sdc-native .sdc-facts-card.sfc-vert .sfc-c{flex-direction:row;justify-content:space-between;align-items:baseline;gap:16px;border-left:0!important;padding:11px 20px}\nhtml.sdc-native .sdc-facts-card.sfc-vert .sfc-v{text-align:right;font-size:17px}\nhtml.sdc-native .sdc-facts-card.sfc-vert .sfc-k{flex:none}\nhtml.sdc-native .sdc-facts-card.sfc-vert .sfc-jump{gap:4px 16px;font-size:15px}\n\n/* SPACING (owner 16 Nov \"spacing feels off\"): the Squarespace grid keeps empty rows and 51px section padding; collapse them between hero and footer */\nhtml.sdc-native .page-section:not(:first-of-type):not(:last-of-type) .content-wrapper{padding-top:20px!important;padding-bottom:28px!important}\nhtml.sdc-native .page-section:not(:first-of-type):not(:last-of-type) .fluid-engine{grid-template-rows:none!important;row-gap:14px!important}\nhtml.sdc-native .sdc-sec-label{margin-top:28px}\nhtml.sdc-native section#sdcblk{padding-top:0!important;padding-bottom:0!important}\nhtml.sdc-native .wsep-prac .sdc-hide-dup{display:none!important}\nhtml.sdc-native #sdcblk .sdc-wrap{max-width:none!important;margin:0!important}\n\n/* GOOD TO KNOW panel (option B) */\nhtml.sdc-native .ca-split{display:grid;grid-template-columns:minmax(0,1fr) 330px;gap:32px;align-items:start}\n@media(max-width:1000px){html.sdc-native .ca-split{grid-template-columns:1fr}}\nhtml.sdc-native .sdc-gtk{box-sizing:border-box;border:1px solid #000;background:#fff;color:#000;font-family:'PT Serif',Georgia,serif}\nhtml.sdc-native .sdc-gtk-below{margin:28px 0 0;max-width:760px}\nhtml.sdc-native .sdc-gtk .hd{background:#F2B8B4;padding:12px 20px;font:400 22px/1.25 Marcellus,Georgia,serif}\nhtml.sdc-native .sdc-gtk .hd .ca-nl{display:none}html[lang^=nl] .sdc-gtk .hd .ca-nl{display:inline}html[lang^=nl] .sdc-gtk .hd .ca-en{display:none}\nhtml.sdc-native .sdc-gtk .prac-item,html.sdc-native .sdc-gtk .wsep-pi-row{display:block;border:0!important;border-top:1px solid rgba(0,0,0,.15)!important;border-radius:0!important;background:#fff!important;padding:12px 20px!important;margin:0!important}\nhtml.sdc-native .sdc-gtk .prac-item h4{background:none!important;padding:0!important;margin:0 0 5px!important;font:600 11px/1 Inter,Arial,sans-serif!important;letter-spacing:.1em;text-transform:uppercase;color:#4a4a4a!important}\nhtml.sdc-native .sdc-gtk .prac-item p{padding:0!important;margin:0!important;font-size:16px!important;line-height:1.45;color:#000!important}\nhtml.sdc-native .sdc-gtk .wsep-pi-icon{display:none!important}\nhtml.sdc-native .sdc-gtk .wsep-pi-text{display:block;font-size:16px;line-height:1.45;color:#000}\nhtml.sdc-native .sdc-gtk .wsep-pi-text strong{display:block;font:600 11px/1 Inter,Arial,sans-serif;letter-spacing:.1em;text-transform:uppercase;color:#4a4a4a;margin-bottom:5px}\nhtml.sdc-native .sdc-gtk a{color:#000;text-decoration:underline;text-underline-offset:3px}\n/* the old Practical block keeps only a shoe guide, if the page has one; \"You might also like\" is gone everywhere */\nhtml.sdc-native .wsep-prac.sdc-lite .sec-label,html.sdc-native .wsep-prac.sdc-lite .section-h,html.sdc-native .wsep-prac.sdc-lite .also-grid,html.sdc-native .wsep-prac.sdc-lite .wsep-pi-info,html.sdc-native .wsep-prac.sdc-lite .prac-grid{display:none!important}\nhtml.sdc-native .wsep-prac .also-grid,html.sdc-native .wsep-prac .section-h{display:none!important}\nhtml.sdc-native .wsep-prac .sec-label:not(.wsep-lite-keep){display:none!important}\n\n/* level headers: one row; long titles stack the time under the title */\nhtml.sdc-native #sdcblk .ca-card{grid-template-columns:minmax(0,1fr) auto!important;align-content:start}\nhtml.sdc-native #sdcblk .ca-card .ca-lv{white-space:nowrap!important;font-size:22px!important;padding:14px 8px 14px 16px!important}\nhtml.sdc-native #sdcblk .ca-card .ca-time{white-space:nowrap!important;font-size:15px!important;padding:14px 16px 14px 8px!important}\nhtml.sdc-native #sdcblk .ca-card.ca-long{grid-template-columns:1fr!important}\nhtml.sdc-native #sdcblk .ca-card.ca-long .ca-lv{grid-column:1/-1!important;padding:14px 16px 2px!important}\nhtml.sdc-native #sdcblk .ca-card.ca-long .ca-time{grid-column:1/-1!important;grid-row:2!important;padding:0 16px 14px!important}\n/* pills on the yellow teacher card */\nhtml.sdc-native .b-ted-tag:not([class*=award]),html.sdc-native .cs-ted-tag:not([class*=award]),html.sdc-native .f-sc-chip,html.sdc-native .cb-sc-chip,html.sdc-native .td-av-tag:not([class*=award]),html.sdc-native .b-sc-chip,html.sdc-native [aria-label$='teacher profile'] [class$='-sc-chip']{background:#fff!important;color:#111!important;border:1px solid #111!important;padding:3px 11px!important;font-weight:600}\nhtml.sdc-native .sdc-gtk .gtk-b{display:block}\nhtml.sdc-native .cs-ted{background:#FFCF5A!important}\nhtml.sdc-native .cs-ted-bio{color:#000!important}\n\n/* audit 16 Nov: contrast, focus, width, supporting text */\nhtml.sdc-native .sdc-light a.sdc-btn,html.sdc-native .sdc-light a.sdc-btn:link,html.sdc-native .sdc-light a.sdc-btn:visited{background:#9A3FE0!important;color:#fff!important}\nhtml.sdc-native .sdc-sec-label{scroll-margin-top:110px}\nhtml.sdc-native .sdc-facts-card .sfc-jump a:focus-visible,html.sdc-native .sdc-gtk a:focus-visible{outline:3px solid #000;outline-offset:3px}\n@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto!important}}\nhtml.sdc-native .page-section:not(:first-child) .sqs-block-html p,html.sdc-native [class$=\"-bio\"]{max-width:72ch}\nhtml.sdc-native .sdc-facts-card .sfc-k,html.sdc-native .sdc-gtk .prac-item h4,html.sdc-native .sdc-gtk .wsep-pi-text strong{font-size:13px}\nhtml.sdc-native .sdc-sec-label>span{font-size:13px}\nhtml.sdc-native [class$=\"-origin\"]{font-size:13px!important}\nhtml.sdc-native [role=region][aria-label$='teacher profile'],html.sdc-native .f-sc,html.sdc-native .cb-sc,html.sdc-native .b-sc{background:#FFCF5A!important;border-radius:12px}\nhtml.sdc-native [aria-label$='teacher profile'] [class$='-sc-bio'],html.sdc-native .f-sc-bio,html.sdc-native .cb-sc-bio,html.sdc-native .b-sc-bio{color:#000!important}\n/* Dutch view: the 'Your teacher' kicker is CSS content (Weglot cannot translate it) */\nhtml[lang^=nl].sdc-native [role=region][aria-label$='teacher profile'] [class$='-sc-body']::before{content:'Jouw docent'}\n/* phone: smaller chat launcher, tucked into the corner so it covers less of the cards (audit 16 Nov) */\n@media(max-width:600px){html.sdc-native #boei_button{width:46px!important;height:46px!important;right:10px!important;bottom:10px!important}html.sdc-native #boei_button svg,html.sdc-native #boei_button img{width:22px!important;height:22px!important}}\n/* dates, owner 17 Nov ('a is better'): one compact line per month instead of five tall columns */\nhtml.sdc-native .sdc-light .ca-cols{display:block!important;grid-template-columns:none!important;gap:0!important;padding:4px 0 2px!important;margin:0 0 16px!important}\nhtml.sdc-native .sdc-light .ca-col{display:flex!important;flex-direction:row!important;flex-wrap:wrap;align-items:baseline;gap:0 4px;padding:5px 0;border-bottom:1px solid #eee;line-height:1.5}\nhtml.sdc-native .sdc-light .ca-col:last-child{border-bottom:0}\nhtml.sdc-native .sdc-light .ca-col b{border-bottom:0!important;margin:0 10px 0 0!important;width:46px;flex:none}\nhtml.sdc-native .sdc-light .ca-col>span{display:inline-flex;align-items:baseline;gap:5px}\nhtml.sdc-native .sdc-light .ca-col>span:not(:last-child)::after{content:'\\00b7';color:#777;margin-left:8px;text-decoration:none}\nhtml.sdc-native .sdc-light .ca-col>span em{display:inline!important;margin:0!important;font-size:12px}\n/* holiday dates crossed out, label and dot not (owner 30 Nov: 'I don't see the dates crossed out'). inline, not flex: a flex item would inherit the line */\nhtml.sdc-native .sdc-light .ca-col>span.off{display:inline!important;text-decoration:line-through!important}\nhtml.sdc-native .sdc-light .ca-col>span.off em{display:inline-block!important;margin-left:5px!important;text-decoration:none!important}\nhtml.sdc-native .sdc-light .ca-col>span.off::after{display:inline-block;text-decoration:none}\n";document.head.appendChild(s);})();

// ─── NATIVE LOOK layout (owner 16 Nov 2026): on pages whose style block sets html.sdc-native, move the facts card under the hero and put a labelled rule above every section.
(function(){
  var LAB={about:['About this style','Over de stijl','#F2B8B4'],classes:['Classes & dates','Lessen & data','#9A3FE0'],teachers:['Teachers','Docenten','#FFCF5A'],events:['Coming up','Binnenkort','#FFCF5A'],practical:null};
  var JUMP=[['teachers','Teachers','Docenten'],['classes','Classes & dates','Lessen & data'],['events','Coming up','Binnenkort']];
  function dual(el,en,nl){ el.setAttribute('data-wg-notranslate',''); var a=document.createElement('span'); a.className='ca-en'; a.textContent=en; var b=document.createElement('span'); b.className='ca-nl'; b.textContent=nl; el.appendChild(a); el.appendChild(b); }
  var n=0,labelled=false,moved=false,geo=null,found={},geoSrc=null,cardW=null;
  function measure(el){ var bl=[].slice.call(el.querySelectorAll('.sqs-block')), lo=1e9, hi=0; bl.forEach(function(b){var q=b.getBoundingClientRect(); if(q.width<40) return; lo=Math.min(lo,q.left); hi=Math.max(hi,q.right);}); if(!bl.length||hi<=lo){var q0=(el.querySelector('.content-wrapper')||el).getBoundingClientRect(); lo=q0.left; hi=q0.right;} var L=Math.max(lo,16); return {L:L,W:Math.min(hi-lo,window.innerWidth-2*L)}; }
  // owner 27 Nov "It says teachers even if there is one teacher": one name in the facts card's Teachers row -> singular everywhere
  function teacherCell(){ return [].filter.call(document.querySelectorAll('.sdc-facts-card .sfc-c'),function(c){ var k=c.querySelector('.sfc-k .ca-en'); return k && /^teachers?$/i.test(k.textContent.trim()); })[0]; }
  function soloTeacher(){ var c=teacherCell(), v=c&&c.querySelector('.sfc-v'); if(!v) return false; var t=v.textContent.trim(); return !!t && !/,|·|&|\+|\/| and | en /i.test(t); }
  function singularTeacherKey(){ var c=teacherCell(); if(!c||!soloTeacher()) return; var en=c.querySelector('.sfc-k .ca-en'), nl=c.querySelector('.sfc-k .ca-nl'); if(en) en.textContent='Teacher'; if(nl) nl.textContent='Docent'; }
  // owner 27 Nov: "find a consistent size without losing details on face, hands, poses": every teacher photo sits in one 3:4 frame
  // (desktop 360x480, phone full width). Portrait photos fill it (cut <=15%, focal point kept); square or wide photos are shown
  // whole on a blurred copy of themselves, so nothing is cut off.
  function framePhotos(){
    [].forEach.call(document.querySelectorAll('[role=region][aria-label$="teacher profile"]'),function(card){
      var ph=card.querySelector('[class$="-sc-photo"],[class*="-sc-photo "]'), img=ph&&ph.querySelector('img:not(.sdc-ph-blur)'); if(!img) return;
      var col=getComputedStyle(card).flexDirection==='column';
      var S=function(el,k,v){ el.style.setProperty(k,v,'important'); };
      S(ph,'width',col?'100%':'360px'); S(ph,'height','auto'); S(ph,'aspect-ratio','3 / 4'); S(ph,'align-self','flex-start'); S(ph,'flex','none'); S(ph,'position','relative'); S(ph,'overflow','hidden'); S(ph,'padding','0');
      S(img,'position','absolute'); S(img,'inset','0'); S(img,'width','100%'); S(img,'height','100%'); S(img,'padding','0'); S(img,'box-sizing','border-box');
      var go=function(){ var w=img.naturalWidth,h=img.naturalHeight; if(!w||!h) return; var r=w/h, loss=1-Math.min(r/0.75,0.75/r);
        if(loss<=0.15){ S(img,'object-fit','cover'); var b=ph.querySelector('.sdc-ph-blur'); if(b) b.remove(); return; }
        S(img,'object-fit','contain'); S(img,'z-index','1');
        if(!ph.querySelector('.sdc-ph-blur')){ var bl=document.createElement('img'); bl.className='sdc-ph-blur'; bl.alt=''; bl.setAttribute('aria-hidden','true'); bl.src=img.currentSrc||img.src;
          bl.style.cssText='position:absolute;inset:0;width:100%;height:100%;object-fit:cover;filter:blur(18px) brightness(.8);transform:scale(1.15);z-index:0;'; ph.insertBefore(bl,img); } };
      if(img.complete) go(); else img.addEventListener('load',go,{once:true});
    });
  }
  (function(){ var t=null; window.addEventListener('resize',function(){ clearTimeout(t); t=setTimeout(function(){ try{framePhotos();}catch(e){} },200); }); })();
  function kind(s){ if(s.querySelector('.td-av,.b-ted,.b-sc,.cs-ted,.f-sc,.cb-sc,[role=region][aria-label$="teacher profile"],[role=region][aria-label="Teaching team"],[role=region][aria-label="Teacher"]')) return 'teachers'; if(s.querySelector('#sdcblk')) return 'classes'; if(s.querySelector('.summary-block-wrapper')) return 'events'; if(s.querySelector('#ws-prac-root,.wsep-prac')) return 'practical'; return null; }
  function labels(){
    var secs=[].slice.call(document.querySelectorAll('.page-section')); if(secs.length<3) return false;
    var about=null; if(!kind(secs[1])) about=secs[1];
    var bl=[].slice.call((about||secs[1]).querySelectorAll('.sqs-block')), lo=1e9, hi=0; bl.forEach(function(b){var q=b.getBoundingClientRect(); if(q.width<40) return; lo=Math.min(lo,q.left); hi=Math.max(hi,q.right);}); if(!bl.length||hi<=lo){var q0=((about||secs[1]).querySelector('.content-wrapper')||secs[1]).getBoundingClientRect(); lo=q0.left; hi=q0.right;}
    var L=Math.max(lo,16), W=Math.min(hi-lo,window.innerWidth-2*L); geo={L:L,W:W,hero:secs[0]}; geoSrc=(about||secs[1]);
    secs.slice(1).forEach(function(s){ var k=(s===about)?'about':kind(s); if(!k||found[k]||!LAB[k]) return; found[k]=1;
      var d=document.createElement('div'); d.className='sdc-sec-label'; d.id='sdc-sec-'+k; d.style.marginLeft=L+'px'; d.style.width=W+'px';
      var sp=document.createElement('span'); sp.style.background=LAB[k][2]; if(LAB[k][2]==='#9A3FE0'){sp.style.color='#fff'; sp.style.fontWeight='700'; sp.style.fontSize='13px';} var one=(k==='teachers'&&soloTeacher()); dual(sp,one?'Teacher':LAB[k][0],one?'Docent':LAB[k][1]); d.appendChild(sp); s.parentNode.insertBefore(d,s); });
    return true;
  }
  function place(){
    var w=cardW; if(!w||!geo) return; var hero=geo.hero, card=w.firstChild;
    hero.style.minHeight='';
    if(window.innerWidth>1000){   // desktop: vertical card on the right of the hero photo
      var rightGap=Math.max(window.innerWidth-(geo.L+geo.W),16);
      if(getComputedStyle(hero).position==='static') hero.style.position='relative';
      var hdr=document.querySelector('header'), hh=hdr?Math.round(hdr.getBoundingClientRect().height):0, off=hh+24;   // the site header overlays the top of the hero
      w.style.cssText='position:absolute;right:'+rightGap+'px;top:'+off+'px;width:360px;z-index:6;'; if(w.parentNode!==hero) hero.appendChild(w);
      clearHero(hero);   // owner 26 Nov: "on some sizes the hero text is behind the card" (1024-1366 px): keep the title and text left of the card
      var cl=card.getBoundingClientRect().left;
      if(heroUnderCard(hero,card,cl)){ var cw=hero.querySelector('.content-wrapper'); if(cw){ cw.style.boxSizing='border-box'; cw.style.paddingRight=Math.ceil(window.innerWidth-cl+24)+'px'; } }
      var need=card.offsetHeight+off+48; if(hero.offsetHeight<need) hero.style.minHeight=need+'px';
    } else {                       // phone / tablet: vertical card directly under the hero
      clearHero(hero);
      w.style.cssText='margin:24px 0 0 '+geo.L+'px;width:'+geo.W+'px;'; if(w.previousSibling!==hero) hero.parentNode.insertBefore(w,hero.nextSibling);
    }
  }
  function clearHero(hero){ var cw=hero.querySelector('.content-wrapper'); if(cw) cw.style.paddingRight=''; }
  function heroUnderCard(hero,card,cl){   // true when any line of hero text reaches under the card (its line boxes, not the block box)
    var hit=false; [].forEach.call(hero.querySelectorAll('h1,h2,h3,p,a.sqs-block-button-element'),function(el){ if(hit||card.contains(el)) return;
      var rg=document.createRange(); rg.selectNodeContents(el); [].forEach.call(rg.getClientRects(),function(t){ if(t.width&&t.right>cl-16) hit=true; }); });
    return hit;
  }
  function relayout(){ if(!geo||!geoSrc) return; var m=measure(geoSrc); geo.L=m.L; geo.W=m.W; [].forEach.call(document.querySelectorAll('.sdc-sec-label'),function(d){ d.style.marginLeft=m.L+'px'; d.style.width=m.W+'px'; }); place(); }
  (function(){ var t=null; window.addEventListener('resize',function(){ clearTimeout(t); t=setTimeout(relayout,150); }); window.addEventListener('orientationchange',function(){ setTimeout(relayout,300); }); })();
  // owner 27 Nov ("took me a few minutes to find the exact timing"): when every class on the page runs at one time, the Days row shows it too
  function addTime(card){
    if(card.querySelector('.sfc-time')) return;
    var times={}; [].forEach.call(document.querySelectorAll('#sdcblk .ca-time'),function(t){ var x=t.textContent.replace(/\s+/g,'').replace(/-/g,'\u2013'); if(/^\d{1,2}:\d{2}\u2013\d{1,2}:\d{2}$/.test(x)) times[x]=1; });
    var keys=Object.keys(times); if(keys.length!==1) return;
    var cell=[].filter.call(card.querySelectorAll('.sfc-c'),function(c){ var k=c.querySelector('.sfc-k .ca-en'); return k && /^days?$/i.test(k.textContent.trim()); })[0];
    var v=cell&&cell.querySelector('.sfc-v'); if(!v||/\d{1,2}:\d{2}/.test(v.textContent)) return;   // some cards already say the time
    var t=document.createElement('span'); t.className='sfc-time'; t.setAttribute('data-wg-notranslate',''); t.textContent=' \u00b7 '+keys[0]; v.appendChild(t);
  }
  function moveCard(){
    var card=document.querySelector('.sdc-facts-card'); if(!card||!geo) return false;
    try{ addTime(card); }catch(e){}
    try{ singularTeacherKey(); }catch(e){}
    try{ framePhotos(); }catch(e){}
    var jump=document.createElement('div'); jump.className='sfc-jump'; var lead=document.createElement('span'); dual(lead,'Jump to','Ga naar'); jump.appendChild(lead);
    var one=soloTeacher(); JUMP.forEach(function(j){ if(!found[j[0]]) return; var a=document.createElement('a'); if(j[0]==='teachers'&&one) dual(a,'Teacher','Docent'); else dual(a,j[1],j[2]); a.href='#sdc-sec-'+j[0]; a.addEventListener('click',function(e){var t=document.getElementById('sdc-sec-'+j[0]); if(!t) return; e.preventDefault(); var rm=window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches; t.scrollIntoView({behavior:rm?'auto':'smooth',block:'start'}); try{history.replaceState(null,'','#sdc-sec-'+j[0]);}catch(x){} }); jump.appendChild(a); });
    card.appendChild(jump); card.classList.add('sfc-vert'); var w=document.createElement('div');
    w.appendChild(card); cardW=w; place();
    // Weglot swaps the hero words AFTER this runs (Dutch is longer): re-measure when the hero's text changes (text only, not styles, so no loop)
    if(window.MutationObserver&&geo&&geo.hero){ var mt=null; new MutationObserver(function(){ clearTimeout(mt); mt=setTimeout(place,250); }).observe(geo.hero,{childList:true,characterData:true,subtree:true}); }
    return true;
  }

  // Good to know (owner 16 Nov, option B): the Practical block's own rows (what to wear / bring, partner, practice evening, which level) are MOVED
  // (not copied, so Weglot keeps translating them) into one panel beside the first row of level cards (3 cards or fewer), else below the classes.
  var gtkDone=false, partnerDone=false;
  function pracRoot(){ return document.querySelector('.wsep-prac'); }
  function partnerRow(){
    if(partnerDone) return true; var pr=pracRoot(); var grid=document.querySelector('.sdc-facts-card .sfc-grid'); if(!pr||!grid) return false;
    var row=[].slice.call(pr.querySelectorAll('.wsep-pi-row')).filter(function(r){ var s=r.querySelector('strong'); return s && /^partner/i.test(s.textContent); })[0];
    partnerDone=true; if(!row) return true;
    var a=row.querySelector('a'); var href=a?a.getAttribute('href'):'#';
    var cell=document.createElement('div'); cell.className='sfc-c';
    var k=document.createElement('span'); k.className='sfc-k'; dual(k,'Partner','Partner');
    var v=document.createElement('span'); v.className='sfc-v'; v.setAttribute('data-wg-notranslate','');
    v.innerHTML='<span class="ca-en">Required · </span><span class="ca-nl">Verplicht · </span>';
    var l=document.createElement('a'); l.href=href; l.target='_blank'; l.rel='noopener noreferrer'; l.style.cssText='color:#000;text-decoration:underline;text-underline-offset:3px'; l.innerHTML='<span class="ca-en">Dance Forum →</span><span class="ca-nl">Dance Forum →</span>'; v.appendChild(l);
    cell.appendChild(k); cell.appendChild(v); grid.appendChild(cell); return true;
  }
  function cleanGtk(panel){
    [].forEach.call(panel.querySelectorAll('.gtk-b,.prac-item p'),function(b){
      var w=document.createTreeWalker(b,NodeFilter.SHOW_TEXT,null,false), n;
      while((n=w.nextNode())){ if(!n.nodeValue.trim()) continue; var v=n.nodeValue.replace(/^[\s\u2014\u2013\-.:,;]+/,'').replace(/^([a-z\u00e0-\u00ff])/,function(c){return c.toUpperCase();}); if(v!==n.nodeValue) n.nodeValue=v; break; }
    });
  }
  function fitHeads(){
    [].forEach.call(document.querySelectorAll('#sdcblk .ca-card'),function(c){ c.classList.remove('ca-long'); var l=c.querySelector('.ca-lv'); if(l&&l.scrollWidth>l.clientWidth+1) c.classList.add('ca-long'); });
  }
  (function(){ var tm=null; function go(){ clearTimeout(tm); tm=setTimeout(fitHeads,80); }
    [600,1800,4000,8000].forEach(function(ms){ setTimeout(fitHeads,ms); });
    window.addEventListener('resize',go); try{ document.fonts&&document.fonts.ready.then(go); }catch(e){}
    try{ new MutationObserver(go).observe(document.body,{childList:true,subtree:true,characterData:true}); }catch(e){}
  })();
  function watchGtk(panel){ try{ var busy=false, t=null, mo=new MutationObserver(function(){ if(busy) return; clearTimeout(t); t=setTimeout(function(){ busy=true; try{ cleanGtk(panel); }catch(e){} setTimeout(function(){busy=false;},50); },120); }); mo.observe(panel,{childList:true,characterData:true,subtree:true}); }catch(e){} }
  // pages where every weekday row holds exactly one class: put the days next to each other (Tap, Cuban Salsa keep a row per day)
  function sideDays(){
    var first=null;
    [].forEach.call(document.querySelectorAll('#sdcblk section.ca-day'),function(sec){
      if(sec.querySelector(':scope > .ca-days')) return;
      var rows=[].filter.call(sec.children,function(c){ return c.classList&&c.classList.contains('ca-row'); });
      if(rows.length<2) return;
      if(!rows.every(function(r){ return r.querySelectorAll('.ca-card').length===1; })) return;
      var box=document.createElement('div'); box.className='ca-days'; sec.insertBefore(box,rows[0]);
      rows.forEach(function(r){ box.appendChild(r); });
      if(!first&&sec.closest('.sdc-p-next')) first=box;
    });
    return first;
  }
  function goodToKnow(){
    if(gtkDone) return true; var pr=pracRoot(); if(!pr) return false;
    var items=[].slice.call(pr.querySelectorAll('.prac-item,.wsep-pi-row')); var sec=pr.closest('.page-section');
    var hasShoes=!!pr.querySelector('[class*="wsep-shoe"]');
    gtkDone=true;
    if(items.length){
      var panel=document.createElement('div'); panel.className='sdc-gtk'; panel.id='sdc-gtk';
      var hd=document.createElement('div'); hd.className='hd'; dual(hd,'Good to know','Goed om te weten'); panel.appendChild(hd);
      items.forEach(function(it){
        var tx=it.querySelector&&it.querySelector('.wsep-pi-text');
        var st=tx&&tx.querySelector('strong');
        if(st&&!tx.querySelector('.gtk-b')){ var b=document.createElement('div'); b.className='gtk-b'; while(st.nextSibling) b.appendChild(st.nextSibling); tx.appendChild(b); }
        panel.appendChild(it); });
      cleanGtk(panel);
      watchGtk(panel);
      var row=null, rows=[].slice.call(document.querySelectorAll('#sdcblk .sdc-p-next .ca-row'));
      for(var i=0;i<rows.length;i++){ if(rows[i].querySelectorAll('.ca-grid .ca-card').length<=3){ row=rows[i]; break; } }
      // one class per day (owner 7 Dec 2026, Yoga/Bollyfolk): the days sit side by side, the panel after them
      var side=sideDays();
      if(side){ side.appendChild(panel); }
      else if(row){ var cards=row.querySelector('.ca-grid'); var split=document.createElement('div'); split.className='ca-split'; cards.parentNode.replaceChild(split,cards); split.appendChild(cards); split.appendChild(panel); }
      else { var host=document.querySelector('#sdcblk .sdc-p-next .ca-spring')||document.querySelector('#sdcblk .sdc-p-next'); if(host){ panel.className+=' sdc-gtk-below'; host.appendChild(panel); } }
    }
    // keep the same guidance under the current term too (the first panel is only inside 'next semester')
    try{ var nowP=document.querySelector('#sdcblk .sdc-p-now'), src=document.getElementById('sdc-gtk'); if(nowP&&src){ var c2=src.cloneNode(true); c2.removeAttribute('id'); c2.className='sdc-gtk sdc-gtk-below'; nowP.appendChild(c2); watchGtk(c2);
      // 18 Nov review P1: the clone is made before Weglot translates the original, so the NL 'Dit semester' tab kept English. Re-copy the original's content whenever it changes (Weglot swaps its text nodes after load / on the NL switch).
      var syncT=null, syncNow=function(){ try{ if(!c2.isConnected) return; var h=src.innerHTML; if(c2.__sdcSrc===h) return; c2.__sdcSrc=h; c2.innerHTML=h; var ids=c2.querySelectorAll('[id]'); for(var k=0;k<ids.length;k++) ids[k].removeAttribute('id'); }catch(e){} };
      new MutationObserver(function(){ clearTimeout(syncT); syncT=setTimeout(syncNow,150); }).observe(src,{childList:true,characterData:true,subtree:true,attributes:true});
      setTimeout(syncNow,600); } }catch(e){}
    // the old Practical section: gone, unless it still holds a shoe guide (Argentine Tango)
    if(sec){ if(hasShoes){ pr.classList.add('sdc-lite'); } else { sec.style.display='none'; } }
    return true;
  }
  // a11y (audit 16 Nov): filename alt text on decorative section backgrounds, and heading-before-paragraph reading order in the About section
  var a11yDone=false;
  function a11y(){
    if(a11yDone) return; a11yDone=true;
    try{ [].forEach.call(document.querySelectorAll('.section-background img,.sqs-video-background-native__fallback-image,.section-background-content img'),function(i){ if(/\.(jpe?g|png|webp|gif)$/i.test(i.getAttribute('alt')||'')) i.setAttribute('alt',''); }); }catch(e){}
    try{ var secs=document.querySelectorAll('.page-section'); var s=secs[1]; if(!s) return; var bl=[].slice.call(s.querySelectorAll('.fe-block')); if(bl.length<2) return;
      var par=bl[0].parentNode; if(!bl.every(function(b){return b.parentNode===par;})) return;
      var vis=bl.slice().sort(function(a,b){var ra=a.getBoundingClientRect(),rb=b.getBoundingClientRect(); return (ra.top-rb.top)||(ra.left-rb.left);});
      var changed=vis.some(function(b,i){return b!==bl[i];}); if(changed){ vis.forEach(function(b){ par.appendChild(b); }); }
    }catch(e){}
  }
  function run(){
    if(!document.documentElement.classList.contains('sdc-native')) return false;
    if(!document.querySelector('.sdc-facts-card')) return false;   // Tap-only trial: pages whose block has no facts card keep their structure
    if(!labelled) labelled=labels();
    if(labelled){ var dup=document.querySelector('.wsep-prac .sec-label'); if(dup&&!dup.classList.contains('sdc-hide-dup')) dup.classList.add('sdc-hide-dup'); }   // the block's own PRACTICAL label repeats the new tab
    if(labelled&&!moved) moved=moveCard();
    if(labelled&&moved){ partnerRow(); goodToKnow(); a11y(); try{ framePhotos(); }catch(e){} }
    return labelled&&moved&&partnerDone&&gtkDone;
  }
  var iv=setInterval(function(){ if(run()||++n>80) clearInterval(iv); },250);
})();

// ─── Teacher block: no empty space under it (owner 30 Nov 2026: "Too much gap between teacher and the rest", "Gaps exist for many other styles").
// The Squarespace editor runs no scripts, so it shows every full bio open and sizes the block's grid rows to that (41-209 rows on 14 pages).
// Live, the bios are folded, and the reserved rows stayed empty. When the teacher block is alone in its grid, the grid gets one row that
// fits its content, so it grows again when a visitor opens a full bio. A grid shared with other blocks is left alone.
(function(){
  function fix(){
    if(!document.documentElement.classList.contains('sdc-native')) return false;
    var body=document.querySelector('[class*="-sc-body"]'); if(!body) return false;
    var blk=body.closest('.fe-block'); if(!blk||!blk.parentNode) return false;
    var grid=blk.parentNode, n=[].filter.call(grid.children,function(c){ return c.classList&&c.classList.contains('fe-block'); }).length;
    if(n!==1) return true;
    grid.style.setProperty('grid-template-rows','auto','important');
    grid.style.setProperty('row-gap','0','important');
    blk.style.setProperty('grid-row','1 / 2','important');
    return true;
  }
  var n=0, iv=setInterval(function(){ if(fix()||++n>80) clearInterval(iv); },250);
})();

// ─── Teacher photo credit readable on the yellow card (owner 30 Nov 2026: "Stijn is not visible"; #aaa on yellow was about 1.6:1).
(function(){ if(document.getElementById('wsep-credit')) return; var s=document.createElement('style'); s.id='wsep-credit';
  s.textContent='html.sdc-native [class$="-sc-credit"],html.sdc-native [class*="-sc-credit "]{color:#4a4a4a!important;font-size:.78rem!important}';
  (document.head||document.documentElement).appendChild(s); })();

// ─── "Two ways to start" beside the style description (owner 30 Nov 2026: Bhangra, Kathak; any page whose Spring tab has .ca-ways).
// Desktop only (>=1024px): the description keeps its ~75-character lines in the left column, the two cards sit in the right column.
// Phone and tablet keep the cards where they are, in the Classes section.
(function(){
  var css='.sdc-ways-side .ca-nl{display:none}html[lang^=nl] .sdc-ways-side .ca-nl{display:inline}html[lang^=nl] .sdc-ways-side .ca-en{display:none}'
    +'.sdc-ways-side{background:none!important;padding:0!important;margin:0!important}'
    +'.sdc-ways-side .ca-ways{margin:0!important;padding:0!important;border:0!important}'
    +'.sdc-ways-side .ca-ways h4{margin:0 0 14px!important}'
    +'.sdc-ways-side .ca-ways-grid{grid-template-columns:1fr!important;gap:16px!important}';
  function run(){
    var de=document.documentElement; if(!de.classList.contains('sdc-native')) return false;
    if(document.querySelector('.sdc-ways-side')) return true;
    var ways=document.querySelector('.ca-ways'); if(!ways) return false;
    if(!window.matchMedia('(min-width:1024px)').matches) return true;
    var secs=document.querySelectorAll('.page-section'); if(secs.length<2) return false;
    var best=null,bn=0; [].forEach.call(secs[1].querySelectorAll('.sqs-html-content'),function(h){ var n=h.querySelectorAll(':scope>p').length; if(n>bn){bn=n;best=h;} });
    if(!best) return false;
    var p=best.querySelector(':scope>p'), mw=p?getComputedStyle(p).maxWidth:'none'; if(!mw||mw==='none') mw='75ch';
    if(!document.getElementById('wsep-ways-side')){
      // copy the cards' own styles (.sdc-light .ca-way…) to the new wrapper. The wrapper must NOT carry .sdc-light: a page rule
      // (.fluid-engine:has(.sdc-light) > .fe-block {grid-row:1/2}) would put the heading and the text in one row, on top of each other.
      var copied=''; [].forEach.call(document.styleSheets,function(sh){ try{ [].forEach.call(sh.cssRules,function(r){ var sel=r.selectorText;
        if(sel&&/\.sdc-light \.ca-ways?\b/.test(sel)) copied+=r.cssText.replace(/\.sdc-light \.ca-way/g,'.sdc-ways-side .ca-way')+'\n'; }); }catch(e){} });
      var st=document.createElement('style'); st.id='wsep-ways-side'; st.textContent=copied+css; document.head.appendChild(st); }
    var box=document.createElement('div'); box.className='sdc-ways-side'; box.appendChild(ways);
    [].forEach.call(best.children,function(c){ c.style.gridColumn='1'; });
    best.style.setProperty('display','grid','important'); best.style.gridTemplateColumns='minmax(0,'+mw+') minmax(300px,1fr)'; best.style.columnGap='56px'; best.style.alignItems='start';
    box.style.gridColumn='2'; box.style.gridRow='1 / span 30';
    best.appendChild(box);
    return true;
  }
  var n=0, iv=setInterval(function(){ if(run()||++n>80) clearInterval(iv); },250);
})();

// ─── Readability floor from the 30 Nov 2026 rendered sweep (_estate/audits/style-visual-2026-11-30/report.md; owner: "find other visibility issues on your own").
// Teacher origin line was #888 on the yellow card (2.4:1); labels, chips and badges were 9-11.5px.
(function(){ if(document.getElementById('wsep-floor')) return; var s=document.createElement('style'); s.id='wsep-floor';
  s.textContent=[
    'html.sdc-native [class$="-sc-origin"]{color:#4a4a4a!important}',
    'html.sdc-native [data-section-theme="white"] .sqsrte-text-color--accent{color:#1a1a1a!important}',   // pink accent on white was 1.7:1 (Burlesque: HENDRIK LEBON)
    'html.sdc-native .wsep-prac .prac-item h4,html.sdc-native .sdc-gtk .prac-item h4{font-size:13px!important}',
    'html.sdc-native [class$="-sc-chip"]{font-size:13px!important}',
    'html.sdc-native [class$="-sc-badge"],html.sdc-native .sdc-launch-new{font-size:12.5px!important}',
    'html.sdc-native .wsep-shoe-sub,html.sdc-native .wsep-shoe-buy-label,html.sdc-native .wsep-shoe-badge{font-size:12.5px!important}',
    'html.sdc-native .sec-label,html.sdc-native p[style*="font-size:.65rem"],html.sdc-native p[style*="font-size:0.65rem"],html.sdc-native p[style*="font-size: 0.65rem"],html.sdc-native p[style*="font-size: .65rem"]{font-size:12.5px!important}'
  ].join('\n');
  (document.head||document.documentElement).appendChild(s); })();

// ─── Teacher cards (owner 30 Nov 2026, Tap on a phone: "grey and dark smeared bands" + "so many teachers it takes a long time before you reach the class information").
// 1. Logo cards (class *-logo): no blurred copy behind the logo, plain white instead (the blur of a white-background logo showed as grey bands).
// 2. Pages with 3+ teacher cards, phones only: compact cards: photo 88px beside the name, the bio cut to 4 lines (Read full bio still opens all of it).
(function(){
  var css=[
    'html.sdc-native [class*="-sc-photo"][class*="-logo"] img.sdc-ph-blur{display:none!important}',
    'html.sdc-native [class*="-sc-photo"][class*="-logo"]{background:#fff!important}',
    '@media(max-width:767px){',
    ' html.sdc-native .sdc-many .sdc-card-c{display:grid!important;grid-template-columns:88px minmax(0,1fr);gap:12px 16px;padding:20px!important;box-sizing:border-box!important;align-items:center}',
    ' html.sdc-native .sdc-many .sdc-card-c>[class*="-sc-body"]{display:contents!important}',
    ' html.sdc-native .sdc-many .sdc-card-c>[class*="-sc-body"]::before{display:none!important}',
    ' html.sdc-native .sdc-many .sdc-card-c>[class*="-sc-photo"]{grid-column:1;grid-row:1;width:88px!important;height:110px!important;margin:0!important}',
    ' html.sdc-native .sdc-many .sdc-card-c>[class*="-sc-photo"] img.sdc-ph-blur{display:none!important}',
    ' html.sdc-native .sdc-many .sdc-card-c [class*="-sc-head"]{grid-column:2;grid-row:1;margin:0!important;min-width:0}',
    ' html.sdc-native .sdc-many .sdc-card-c [class*="-sc-head"] h3,html.sdc-native .sdc-many .sdc-card-c [class*="-sc-name"]{font-size:28px!important;line-height:1.1!important}',
    ' html.sdc-native .sdc-many .sdc-card-c>[class*="-sc-body"]>*:not([class*="-sc-head"]){grid-column:1/-1;margin-top:0!important}',
    ' html.sdc-native .sdc-many [class*="-sc-badge"]{position:static!important;display:inline-block!important;margin:6px 0 0!important;transform:none!important}',
    ' html.sdc-native .sdc-many [class*="-sc-bio"]{display:-webkit-box!important;-webkit-line-clamp:4;-webkit-box-orient:vertical;overflow:hidden;font-size:16px!important}',
    ' html.sdc-native .sdc-many .sdc-card-c.sdc-logo-card>[class*="-sc-photo"]{grid-column:1/-1;width:100%!important;height:120px!important}',
    ' html.sdc-native .sdc-many .sdc-card-c.sdc-logo-card [class*="-sc-head"]{grid-column:1/-1;grid-row:2}',
    '}'].join('\n');
  function run(){
    if(!document.documentElement.classList.contains('sdc-native')) return false;
    if(!document.querySelector('[class*="-sc-photo"]')) return false;
    if(!document.getElementById('wsep-many')){ var s=document.createElement('style'); s.id='wsep-many'; s.textContent=css; document.head.appendChild(s); }
    var phone=window.matchMedia('(max-width:767px)').matches;
    [].forEach.call(document.querySelectorAll('[class$="-wrap"]'),function(w){
      var cards=[].filter.call(w.children,function(c){ return c.querySelector&&c.querySelector('[class*="-sc-body"]'); });
      if(cards.length<3) return;
      w.classList.add('sdc-many');
      cards.forEach(function(c){ c.classList.add('sdc-card-c'); var p=c.querySelector('[class*="-sc-photo"]'); if(!p) return;
        var logo=/-logo/.test(p.className); if(logo) c.classList.add('sdc-logo-card');
        if(!phone) return;   // the photo frame sets inline sizes; only phones get the compact ones
        p.style.setProperty('aspect-ratio','auto','important'); p.style.removeProperty('width'); p.style.removeProperty('height');
        if(!logo) [].forEach.call(p.querySelectorAll('img:not(.sdc-ph-blur)'),function(i){ i.style.setProperty('object-fit','cover','important'); });
      });
    });
    return true;
  }
  // the photo frame (framePhotos) writes its inline sizes after load: run a few times so ours land last
  var n=0, iv=setInterval(function(){ run(); if(++n>40) clearInterval(iv); },300);
})();

/* Level cards (owner 7 Dec 2026: "what is the point of the empty space, and the arrow landing on the next line?").
   The grid used auto-fill, which keeps empty columns: two cards sat left and a wide empty gap sat before "Good to know",
   and the cards shrank to ~248px so "Inschrijven voor deze les →" broke before the arrow.
   Now: cards wrap as flex items of 280–340px, the card column is only as wide as its cards, "Good to know" sits right next to them. */
(function(){
  if(document.getElementById('wsep-cards')) return;
  var s=document.createElement('style'); s.id='wsep-cards';
  s.textContent=[
    '@media(min-width:821px){',
    ' html.sdc-native #sdcblk .ca-grid{display:flex!important;flex-wrap:wrap;gap:16px;grid-template-columns:none!important}',
    ' html.sdc-native #sdcblk .ca-grid>.ca-card{flex:1 1 280px;max-width:340px;min-width:0}',
    ' html.sdc-native #sdcblk .ca-card a:not(.ca-ics)>span{white-space:nowrap}',
    '}',
    '@media(min-width:821px){',
    ' html.sdc-native #sdcblk .ca-split{grid-template-columns:minmax(0,max-content) 330px!important;justify-content:start}',
    ' html.sdc-native #sdcblk .ca-days{display:flex;flex-wrap:wrap;align-items:flex-start;gap:0 32px}',
    ' html.sdc-native #sdcblk .ca-days>.ca-row{flex:1 1 300px;max-width:480px;min-width:0;padding-top:4px!important;border-top:0!important}',
    ' html.sdc-native #sdcblk .ca-days .ca-grid>.ca-card{flex:1 1 100%;max-width:none}',
    ' html.sdc-native #sdcblk .ca-days>.sdc-gtk{flex:0 0 330px;margin-top:0}',
    '}',
    '@media(max-width:820px){ html.sdc-native #sdcblk .ca-days>.sdc-gtk{margin-top:28px} }'
  ].join('\n');
  document.head.appendChild(s);
})();

// "Coming up" twice (owner 7 Dec 2026: "Why does this show up twice on some pages?"). Bhangra, Bollyfolk and Argentine Tango
// keep an old COMING UP heading inside their events code block, right under the yellow section label. Hide that old one.
(function(){
  var n=0, iv=setInterval(function(){
    var lab=document.getElementById('sdc-sec-events');
    if(lab){
      var top=lab.getBoundingClientRect().top;
      [].forEach.call(document.querySelectorAll('.sqs-code-container p,.sqs-code-container h2,.sqs-code-container h3,.sqs-code-container h4,.sqs-html-content h2'),function(x){
        if(x.children.length||!/^\s*(coming up|binnenkort|upcoming events|aankomende evenementen)\s*$/i.test(x.textContent)) return;
        if(x.closest('.sdc-sec-label,.sfc-jump')) return;
        var d=x.getBoundingClientRect().top-top; if(d>0&&d<260){ var blk=x.closest('.sqs-html-content')&&x.closest('.sqs-block'); (blk&&blk.textContent.trim()===x.textContent.trim()?blk:x).style.setProperty('display','none','important'); }
      });
    }
    if(++n>40) clearInterval(iv);
  },300);
})();

// Yoga teacher photo (owner 7 Dec 2026: "I'd rather have a picture of me"; picked A, the gold whirl). The Squarespace code block
// still points at the DIHP group-class photo; swap it before the photo frame copies the src for its backdrop.
(function(){
  var NEW='https://classes.shoonyadance.com/images/swapnil-dagliya-gold.jpg', n=0;
  function swap(){ [].forEach.call(document.querySelectorAll('img'),function(i){ if(/Dihp\+yoga_Original/.test(i.getAttribute('src')||'')){ i.removeAttribute('srcset'); i.src=NEW; }
    if(i.getAttribute('src')===NEW){ i.style.setProperty('object-position','50% 30%','important');
      var ph=i.parentNode, b=ph&&ph.querySelector('.sdc-ph-blur'); if(b){ b.remove(); i.style.setProperty('object-fit','cover','important'); } } }); }
  swap(); var iv=setInterval(function(){ swap(); if(++n>30) clearInterval(iv); },200);
})();

// Ioanna teacher photo (owner 8 Dec 2026: "it does need a color fix", picked B). The Squarespace code blocks
// (Bachata Solo Style, Cuban Salsa) use a square photo that left a blurred band in the portrait frame; this is
// the same photo cropped to 3:4 with a gentle colour fix.
(function(){
  var NEW='https://classes.shoonyadance.com/images/ioanna-petta-b.jpg', n=0;
  function swap(){ [].forEach.call(document.querySelectorAll('img'),function(i){ if(/Ioanna\+Petta\.jpg/.test(i.getAttribute('src')||'')){ i.removeAttribute('srcset'); i.src=NEW; }
    if(i.getAttribute('src')===NEW){ i.style.setProperty('object-position','50% 20%','important');
      var ph=i.parentNode, b=ph&&ph.querySelector('.sdc-ph-blur'); if(b){ b.remove(); i.style.setProperty('object-fit','cover','important'); } } }); }
  swap(); var iv=setInterval(function(){ swap(); if(++n>30) clearInterval(iv); },200);
})();

// Teacher photos that were not 3:4 and showed blurred bands in the portrait frame (owner 8 Dec 2026, picks from
// Shoonya SEO/style-page-review-2026-12-07.md; Alexandre: "use full body then"). Same idea as Ioanna's block above:
// the live Squarespace image (matched by its file name, only inside teacher cards) is pointed at a 3:4 file here.
(function(){
  var B='https://classes.shoonyadance.com/images/', MAP={
    '708A4410leylahesna_AnnSofie.jpg':'ann-sofie-van-enis-34.jpg',
    'DSC04522.JPG':'nathalie-el-ghoul-34.jpg',
    'LUT.jpg':'lut-vermeulen-34.jpg',
    'Alexandre.jpg':'alexandre-34.jpg',
    'Teddy.jpg':'teddy-34.jpg',
    'Jordan+Tap.jpeg':'jordan-souvandjiev-34.jpg',
    'IMG_4724+2.jpg':'swapnil-dagliya-gidf-34.jpg',
    'Joseph.png':'joseph-saidi-simako-34.jpg'
  }, n=0;
  function swap(){ [].forEach.call(document.querySelectorAll('[role=region][aria-label$="teacher profile"] img:not(.sdc-ph-blur)'),function(i){
    var s=(i.getAttribute('src')||'').split('?')[0], f=s.slice(s.lastIndexOf('/')+1);
    if(MAP[f]){ i.removeAttribute('srcset'); i.src=B+MAP[f]; }
    if((i.getAttribute('src')||'').indexOf(B)===0 && /-34\.jpg$/.test(i.getAttribute('src'))){
      var ph=i.parentNode, b=ph&&ph.querySelector('.sdc-ph-blur'); if(b) b.remove(); i.style.setProperty('object-fit','cover','important'); } }); }
  swap(); var iv=setInterval(function(){ swap(); if(++n>30) clearInterval(iv); },200);
})();

// Hero photos for three style pages that opened on plain black (owner 8 Dec 2026: "Put live - Pilates C").
// Oriental Flow + Bachata Solo Style: a wide picture (the approved photo on the left, fading into the black, already
// darkened 30% in the file) as the hero background. Pilates for Dancers: Lenka's photo as a panel beside the title,
// no darkening; on phones the photo sits above the title. Board: Design System/higgsfield-hero-audit/black-hero-options.jpg
(function(){
  var B='https://classes.shoonyadance.com/images/', p=location.pathname.replace(/^\/nl(?=\/)/,'').replace(/\/+$/,'');
  var BG={'/oriental-flow-gent':'hero-oriental-flow.jpg','/bachata-solo-style-gent':'hero-bachata-solo-style.jpg'};
  var PANEL={'/pilates-voor-dansers-gent':{src:'hero-pilates-lenka.jpg',alt:'Lenka Badriyah, teacher of Pilates for Dancers'}};
  if(!BG[p]&&!PANEL[p]) return;
  function hero(){ return document.querySelector('section.page-section'); }
  function bg(){ var s=hero(), b=s&&s.querySelector('.section-background'); if(!b) return false;
    if(b.querySelector('img.sdc-hero-bg')) return true;
    var i=new Image(); i.className='sdc-hero-bg'; i.alt=''; i.decoding='async';
    i.style.cssText='position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:0% 50%;display:block;opacity:0;transition:opacity .4s';
    i.onload=function(){ i.style.opacity='1'; }; i.src=B+BG[p]; b.appendChild(i); return true; }
  function lay(){ var s=hero(), i=s&&s.querySelector('img.sdc-hero-panel'); if(!i) return;
    var cw=s.querySelector('.content-wrapper'), hdr=document.querySelector('header'), st=s.getBoundingClientRect().top;
    var hb=hdr?Math.max(0,Math.round(hdr.getBoundingClientRect().bottom-st)):0, W=window.innerWidth;
    var blocks=[].filter.call(s.querySelectorAll('.fluid-engine .fe-block'),function(fb){ return fb.querySelector('h1,p'); });
    blocks.forEach(function(fb){ fb.style.left=''; }); if(cw) cw.style.paddingTop='';
    if(W>=768){   // laptop and tablet: photo panel on the left, title and text centred between it and the facts card
      var H=s.getBoundingClientRect().height, ih=Math.max(300,Math.round(H-hb-48)), iw=Math.round(ih*0.76), L=Math.round(W*0.04);
      i.style.cssText='position:absolute;left:'+L+'px;top:'+(hb+24)+'px;width:'+iw+'px;height:'+ih+'px;object-fit:cover;object-position:50% 0%;display:block;z-index:2';
      var card=s.querySelector('.sdc-facts-card'), C=(card&&W>1000)?card.getBoundingClientRect().left:W, mid=(L+iw+C)/2;
      blocks.forEach(function(fb){ var r=fb.getBoundingClientRect(); if(getComputedStyle(fb).position==='static') fb.style.position='relative'; fb.style.left=Math.round(mid-(r.left+r.width/2))+'px'; });
    } else {      // phone: photo above the title
      var ph=Math.round(Math.min(400,(W-46)*1.16));
      i.style.cssText='position:absolute;left:23px;top:'+(hb+22)+'px;width:calc(100% - 46px);height:'+ph+'px;object-fit:cover;object-position:50% 0%;display:block;z-index:2';
      if(cw) cw.style.paddingTop=(parseFloat(getComputedStyle(cw).paddingTop)+ph+8)+'px';
    } }
  function panel(){ var s=hero(); if(!s||!s.querySelector('.content-wrapper')) return false;
    if(!s.querySelector('img.sdc-hero-panel')){ var i=new Image(); i.className='sdc-hero-panel'; i.alt=PANEL[p].alt; i.decoding='async'; i.src=B+PANEL[p].src;
      if(getComputedStyle(s).position==='static') s.style.position='relative'; s.appendChild(i); }
    lay(); return true; }
  var run=BG[p]?bg:panel, n=0, iv=setInterval(function(){ if(run()&&BG[p]) clearInterval(iv); if(++n>25) clearInterval(iv); },200);
  if(PANEL[p]){ var t; window.addEventListener('resize',function(){ clearTimeout(t); t=setTimeout(lay,150); });
    window.addEventListener('load',function(){ setTimeout(lay,300); setTimeout(lay,1500); });
    if(document.fonts&&document.fonts.ready) document.fonts.ready.then(function(){ setTimeout(lay,100); });
    // the Dutch switch rewrites the hero words (longer title): re-centre when the text changes
    var mo, s0=hero(); if(window.MutationObserver&&s0){ new MutationObserver(function(){ clearTimeout(mo); mo=setTimeout(lay,300); }).observe(s0,{characterData:true,childList:true,subtree:true}); } }
})();

// Coming up panels (Squarespace event summary blocks), owner 8 Dec 2026 "yes, start with 1 and 2"
// (Shoonya SEO/style-page-review-2026-12-07.md, N1 + E1).
// N1: in Dutch, Weglot turned the badge day "23" into "23 januari", which spilled out of the badge, and machine-
//     translated event names ("Retourreis naar Cuba"). The day stays a number (the month still translates) and the
//     event title and categories stay as published.
// E1: with a single event the yellow panel was ~75% empty; on desktop that event is shown as a wide card.
(function(){
  var st=document.createElement('style'); st.id='sdc-coming-up';
  st.textContent="@media (min-width:768px){"
   +".sdc-cu-one .summary-item-list{height:auto!important;}"
   +".sdc-cu-one .summary-item{position:static!important;width:auto!important;height:auto!important;display:flex!important;align-items:center;gap:48px;text-align:left!important;}"
   +".sdc-cu-one .summary-thumbnail-outer-container{flex:0 0 340px;width:340px!important;margin:0!important;}"
   +".sdc-cu-one .summary-content{flex:1 1 auto;text-align:left!important;margin:0!important;padding:0!important;}"
   +".sdc-cu-one .summary-title,.sdc-cu-one .summary-title a{font-size:30px!important;line-height:1.2!important;margin:0 0 12px!important;text-align:left!important;}"
   +".sdc-cu-one .summary-metadata-container,.sdc-cu-one .summary-metadata-item{font-size:17px!important;text-align:left!important;}"
   +"}";
  (document.head||document.documentElement).appendChild(st);
  var ta=document.createElement('textarea');
  function dec(s){ ta.innerHTML=s; return ta.value; }
  var MEN=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'],
      MNL=['jan','feb','mrt','apr','mei','jun','jul','aug','sep','okt','nov','dec'],
      MI={jan:0,feb:1,mar:2,maa:2,mrt:2,apr:3,may:4,mei:4,jun:5,jul:6,aug:7,sep:8,oct:9,okt:9,nov:10,dec:11};
  function lang(){ try{ if(window.Weglot&&Weglot.getCurrentLang) return Weglot.getCurrentLang(); }catch(e){} return (document.documentElement.lang||'en').slice(0,2); }
  function fix(){
    [].forEach.call(document.querySelectorAll('.summary-block-wrapper[class*="collection-type-events"]'),function(w){
      var items=w.querySelectorAll('.summary-item');
      if(items.length===1) w.classList.add('sdc-cu-one'); else w.classList.remove('sdc-cu-one');
      // Same gap under the label on every page (owner 8 Dec: "All Binnenkort spacing and padding are not the same?"):
      // the panel sat 1-5 grid rows down, under old headings that are now hidden. When it is the only visible block
      // in its section, those empty rows are collapsed so it starts at the top like on most pages.
      var fe=w.closest('.fe-block'), grid=fe&&fe.parentElement;
      if(grid && !grid.hasAttribute('data-sdc-cu')){
        var others=[].filter.call(grid.children,function(c){ return c!==fe && c.classList.contains('fe-block'); });
        var empty=others.every(function(c){ var bl=c.querySelector('.sqs-block'); return !bl || getComputedStyle(bl).display==='none' || (!c.innerText.trim() && !c.querySelector('img,iframe,video,svg')); });
        if(empty){ grid.setAttribute('data-sdc-cu','');
          others.forEach(function(c){ c.style.setProperty('display','none','important'); });
          grid.style.setProperty('grid-template-rows','auto','important'); grid.style.setProperty('grid-auto-rows','auto','important');
          fe.style.setProperty('grid-row','1 / 2','important'); }
      }
      [].forEach.call(items,function(it){
        var d=it.querySelector('.summary-thumbnail-event-date-day');
        if(d){ d.setAttribute('data-wg-notranslate',''); var n=(d.textContent.match(/\d{1,2}/)||[])[0]; if(n && d.textContent.trim()!==n) d.textContent=n; }
        // Month stays a short form in both languages (owner 8 Dec 2026 "Yes, fix both": Weglot wrote "FEBRUARI",
        // which made that badge wider than the others). EN jan…dec, NL jan feb mrt apr mei jun jul aug sep okt nov dec.
        var mo=it.querySelector('.summary-thumbnail-event-date-month');
        if(mo){ mo.setAttribute('data-wg-notranslate','');
          var k=MI[mo.textContent.trim().toLowerCase().slice(0,3)];
          if(k!==undefined){ var want=(lang()==='nl'?MNL:MEN)[k]; if(mo.textContent.trim()!==want) mo.textContent=want; } }
        var a=it.querySelector('a[data-title]'), t=it.querySelector('.summary-title-link')||it.querySelector('.summary-title');
        if(t){ t.setAttribute('data-wg-notranslate',''); var o=a&&dec(a.getAttribute('data-title')); if(o && t.textContent.trim()!==o) t.textContent=o; }
        [].forEach.call(it.querySelectorAll('.summary-metadata--secondary'),function(m){ m.setAttribute('data-wg-notranslate',''); });
      });
    });
  }
  var q=null; function soon(){ if(q) return; q=setTimeout(function(){ q=null; try{fix();}catch(e){} },60); }
  try{ new MutationObserver(soon).observe(document.documentElement,{childList:true,subtree:true,characterData:true}); }catch(e){}
  try{ if(window.Weglot&&Weglot.on) Weglot.on('languageChanged',soon); }catch(e){}
  soon();
})();

// Vertical hero videos shown whole on laptops and tablets (owner 8 Dec 2026, same pattern as Pilates "C").
// Five style pages run a phone video (1080x1920) as the hero background; in the wide slot only its middle band showed.
// From 768 px the existing Squarespace video container becomes a portrait panel on the left (the native player keeps
// running, nothing is moved) without the Squarespace blur, and the title and text are centred between it and the facts card. Phones unchanged.
// Audit: Design System/higgsfield-hero-audit/AUDIT.md. Board: Design System/higgsfield-hero-audit/vertical-video-panel.jpg
(function(){
  var p=location.pathname.replace(/^\/nl(?=\/)/,'').replace(/\/+$/,'');
  var V={'/afrikaanse-congolese-dans-gent':'hero-african-congolese.mp4','/argentijnse-tango-danslessen-gent':'hero-argentine-tango.mp4','/ballet-voor-volwassenen-in-gent':'hero-ballet.mp4','/lindy-hop-danslessen-in-gent':'hero-lindy-hop.mp4','/solo-jazz-danslessen-in-gent':'hero-solo-jazz.mp4'};
  var VB='https://classes.shoonyadance.com/videos/';
  // In the panel the Squarespace stream dropped to its 360p copy near the clip end and stalled at every loop. The panel
  // plays our own copy of the same clip instead (608x1080, 30 fps, crossfaded so the loop has no seam; Ballet and Solo
  // Jazz have Squarespace's half speed baked in from the 60 fps original). Phones keep the Squarespace player.
  function own(f,on){ var o=f.querySelector('video.sdc-hero-vid'), pl=f.querySelector('.sqs-video-background-native__video-player');
    if(on){ if(!o){ o=document.createElement('video'); o.className='sdc-hero-vid'; o.muted=true; o.defaultMuted=true; o.loop=true; o.autoplay=true; o.playsInline=true;
        o.setAttribute('muted',''); o.setAttribute('playsinline',''); o.setAttribute('aria-hidden','true'); o.preload='auto';
        o.style.cssText='position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block;z-index:1;background:#000';
        o.style.setProperty('filter','none','important');   // Squarespace's blur rule also targets any video in the container on touch widths
        // Squarespace re-applies its filter to every child of this container (on init and on resize): keep ours clear
        if(window.MutationObserver) new MutationObserver(function(){ if(o.style.getPropertyValue('filter')!=='none'||o.style.getPropertyPriority('filter')!=='important') o.style.setProperty('filter','none','important'); }).observe(o,{attributes:true,attributeFilter:['style']});
        o.src=VB+V[p]; f.appendChild(o); }
      if(o.paused){ var pr=o.play(); if(pr&&pr.catch) pr.catch(function(){}); }
      if(pl) pl.style.setProperty('visibility','hidden','important');
      var sv=pl&&pl.querySelector('video'); if(sv&&!sv.paused) sv.pause();
    } else { if(o) o.remove(); if(pl) pl.style.removeProperty('visibility'); var sv2=pl&&pl.querySelector('video'); if(sv2&&sv2.paused){ var q=sv2.play(); if(q&&q.catch) q.catch(function(){}); } } }
  if(!V[p]) return;
  var PROPS=['left','top','right','bottom','width','height'];
  function hero(){ return document.querySelector('section.page-section'); }
  function lay(){ var s=hero(), f=s&&s.querySelector('.section-background .sqs-video-background-native'); if(!f) return false;
    var v=f.querySelector('.sqs-video-background-native__video-player video')||f.querySelector('video'), ar=(v&&v.videoWidth&&v.videoHeight)?v.videoWidth/v.videoHeight:0.5625;
    var hdr=document.querySelector('header'), sr=s.getBoundingClientRect(), W=window.innerWidth;
    var hb=hdr?Math.max(0,Math.round(hdr.getBoundingClientRect().bottom-sr.top)):0;
    var blocks=[].filter.call(s.querySelectorAll('.fluid-engine .fe-block'),function(fb){ return fb.querySelector('h1,p'); });
    var pl=f.querySelector('.sqs-video-background-native__video-player')||f;
    blocks.forEach(function(fb){ fb.style.left=''; }); PROPS.forEach(function(k){ f.style.removeProperty(k); }); pl.style.removeProperty('filter');
    if(W<768||ar>=1){ own(f,false); return true; }   // phones: the Squarespace video already fills a tall hero
    var H=sr.height, ih=Math.max(160,Math.round(H-hb-48)), iw=Math.round(ih*ar), L=Math.round(W*0.04);
    var cb=f.offsetParent?f.offsetParent.getBoundingClientRect():sr;   // the .section-background box
    f.style.setProperty('left',Math.round(sr.left+L-cb.left)+'px','important'); f.style.setProperty('top',Math.round(sr.top+hb+24-cb.top)+'px','important');
    f.style.setProperty('width',iw+'px','important'); f.style.setProperty('height',ih+'px','important');
    f.style.setProperty('right','auto','important'); f.style.setProperty('bottom','auto','important');
    pl.style.setProperty('filter','none','important');   // the Squarespace blur only hid the blown-up band; the whole video stays sharp
    own(f,true);
    var card=s.querySelector('.sdc-facts-card'), C=(card&&W>1000)?card.getBoundingClientRect().left:W, mid=(L+iw+C)/2;
    blocks.forEach(function(fb){ var r=fb.getBoundingClientRect(); if(getComputedStyle(fb).position==='static') fb.style.position='relative'; fb.style.left=Math.round(mid-(r.left+r.width/2))+'px'; });
    return true; }
  var n=0, iv=setInterval(function(){ if(lay()){ var v=hero().querySelector('.section-background .sqs-video-background-native__video-player video'); if(v&&!v.__sdcV){ v.__sdcV=1; v.addEventListener('loadedmetadata',function(){ setTimeout(lay,50); }); } } if(++n>25) clearInterval(iv); },200);
  var t; window.addEventListener('resize',function(){ clearTimeout(t); t=setTimeout(lay,150); });
  window.addEventListener('load',function(){ setTimeout(lay,300); setTimeout(lay,1500); });
  if(document.fonts&&document.fonts.ready) document.fonts.ready.then(function(){ setTimeout(lay,100); });
  // the Dutch switch rewrites the hero words: re-centre when the text changes
  var mo, s0=hero(); if(window.MutationObserver&&s0){ new MutationObserver(function(){ clearTimeout(mo); mo=setTimeout(lay,300); }).observe(s0,{characterData:true,childList:true,subtree:true}); }
})();

// Readability and layout fixes from the style-page review, owner 8 Dec 2026 "yes, start with the code fixes"
// (Shoonya SEO/style-page-review-2026-12-07.md, R1 R2 E2 R3).
// R1: calendar notes ("free trial", "No class"), teacher-card badges and photo credits, the "New" tag and the shoe
//     lists were 12-12.5px; now 14px. Squarespace's own cookie bar, newsletter form and video controls are left alone.
// R2: the "Free tap shoes for beginners" box (inline styles in the Tap page's code block) was 13.6/12.8px; now 16/15px.
// E2: "Good to know" under a full row of class cards was capped at 760px with the other half empty; on desktop it now
//     spans the row with its items in two columns (each column keeps a readable line length).
// R3: on phones the chat button sat on the right end of the facts card's rows (Lindy Hop: the price); the values now
//     stop short of the button's column.
(function(){
  var st=document.createElement('style'); st.id='sdc-readability';
  st.textContent=[
    'html.sdc-native #sdcblk .ca-dline em{font-size:14px!important}',
    'html.sdc-native [class$="-sc-badge"],html.sdc-native [class*="-sc-badge "],html.sdc-native .sdc-launch-new{font-size:14px!important}',
    'html.sdc-native [class$="-sc-credit"],html.sdc-native [class*="-sc-credit "]{font-size:14px!important}',
    'html.sdc-native .wsep-prac .wsep-shoe-note,html.sdc-native .wsep-prac .wsep-shoe-sub,html.sdc-native .wsep-prac .wsep-shoe-badge,html.sdc-native .wsep-prac .wsep-shoe-buy-label{font-size:14px!important}',
    // Shoe brand names and the where-to-buy shops (Flamenco) were still .83rem = 13.3px; owner 8 Dec 2026 "Yes, fix both".
    'html.sdc-native .wsep-prac .wsep-shoe-name,html.sdc-native .wsep-prac .wsep-shoe-buy-list{font-size:14px!important}',
    '.sqs-block-code div[style*="border-left:4px solid #1a1a1a"] div[style*="font-size:.85rem"]{font-size:16px!important}',
    '.sqs-block-code div[style*="border-left:4px solid #1a1a1a"] div[style*="font-size:.8rem"]{font-size:15px!important}',
    '@media(min-width:1001px){html.sdc-native .sdc-gtk-below{max-width:none;display:grid;grid-template-columns:1fr 1fr;column-gap:0}',
    ' html.sdc-native .sdc-gtk-below>.hd{grid-column:1/-1}',
    ' html.sdc-native .sdc-gtk-below>:not(.hd):nth-child(odd){border-left:1px solid rgba(0,0,0,.15)!important}}',
    '@media(max-width:767px){html.sdc-native .sdc-facts-card.sfc-vert .sfc-c{padding-right:62px}}'
  ].join('\n');
  (document.head||document.documentElement).appendChild(st);
})();
