// site-config.js — Display config for classes.shoonyadance.com
// Derived from semester-config.json. Updated by Claude from teacher submissions.
// Each page includes this via <script src="./data/site-config.js"></script>
// and marks dynamic elements with data-cfg="key" attributes.
// ⚠️ FIVE COPIES of this file exist — one per Shoonya Pages repo (classes · info ·
//    schedule · styles · schooljaar). They are kept byte-identical below line 1.
//    A change here must be applied to all five or the sites disagree: on 2026-08-11
//    four of them still said 24 styles, three months after style #25 was added.
(function() {
  'use strict';

  var CFG = {
    schoolYear: '2026–2027',
    schoolYearWide: '2026 — 2027',
    semesterNumber: 1,
    counts: {
      // 2026-08-02: +Contemporary dance (style #25, Tono Ferriol) → classical 7→8.
      // 2026-08-11: all three counts VERIFIED against docs/sep-2026-canonical.md —
      //   25 styles (### headings) · 22 teachers · categories 7+8+10 = 25.
      //   The teacher count is distinct PEOPLE, not rows: parse the Teacher and
      //   Co-teacher columns of all 59 class rows, split cells on '·' (some name
      //   two teachers), and merge 'Swapnil' with 'Swapnil Dagliya'. Counting
      //   cells instead gives 24 — wrong. Tono is inside the 22.
      // 2026-09-29: Dance & Fit is not running Semester 1 (its only slot, Wed, was
      //   cancelled) → 24 styles, culture_wellness 10→9, weekly class rows 59→57
      //   (Pilates Wed slot also cancelled; Pilates stays, so teachers stays 22).
      styles: 26, teachers: 22, studios: 5,
      partner_social: 7, ballet_contemporary: 4, jazz_tap: 2, indian_dance: 5, world_dance: 4, performance_expression: 4, movement_wellbeing: 2, programmes: 2, offerings: 28
    },
    semester: {
      start: '2026-09-14',
      end: '2027-01-30',
      sessions: 16,
      trialWeek: { start: '2026-09-14', end: '2026-09-19' }
    },
    pricing: {
      60:  { full: 198, student: 174.24 },
      70:  { full: 223, student: 196.24 },
      75:  { full: 231, student: 203.28 },
      90:  { full: 248, student: 218.24 }
    },
    discounts: { student_pct: 12, uitpas_pct: 80 },
    // Prune dates here as they pass. open_door_1/2/next filter by date anyway, so
    // this array only needs to stay chronological — but a past date left in it will
    // resurface the moment someone adds a key that does not filter. 14 Jun 2026 was
    // removed 2026-08-11; the `open_door_all` key that exposed it went with it.
    openDoorDates: ['2026-09-13','2027-01-31','2027-06-13'],
    trialWeeks: [
      { start: '2026-09-14', end: '2026-09-19' },
      { start: '2027-02-15', end: '2027-02-20' }
    ],
    // The current semester's timetable page. schedule.shoonyadance.com/ is a gateway, not
    // the timetable, so there is no semester-stable URL — this slug turns over with the
    // semester. build-trial-banner.mjs warns once semester.end has passed.
    scheduleUrl: 'https://schedule.shoonyadance.com/schedule-sep-2026/',
    // Calendar event page per date — keyed by open-door date, or by a trial week's START.
    // The banner CTA points here when a programme exists; a date with no entry falls back
    // to the schedule, so a future door can never link to a 404. Slugs are per-edition:
    // add next season's line when its calendar event is published.
    eventUrls: {
      '2026-09-13': 'https://www.shoonyadance.com/calendar/opendeurdag-gratis-dansen-gent-13-september',
      '2026-09-14': 'https://www.shoonyadance.com/calendar/free-trial-week-14-19-september'
    }
  };

  var MF = {
    en: ['January','February','March','April','May','June','July','August','September','October','November','December'],
    nl: ['januari','februari','maart','april','mei','juni','juli','augustus','september','oktober','november','december']
  };
  var MS = {
    en: ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'],
    nl: ['jan','feb','mrt','apr','mei','jun','jul','aug','sep','okt','nov','dec']
  };

  function pd(iso) { var p = iso.split('-'); return { y: +p[0], m: +p[1] - 1, d: +p[2] }; }
  function dm(iso, lang) { var dt = pd(iso); return dt.d + ' ' + MS[lang][dt.m]; }
  function dmf(iso, lang) { var dt = pd(iso); return dt.d + ' ' + MF[lang][dt.m]; }
  function dmy(iso, lang) { return dm(iso, lang) + ' ' + pd(iso).y; }
  function dmyf(iso, lang) { return dmf(iso, lang) + ' ' + pd(iso).y; }

  function twRange(tw, lang, full) {
    var s = pd(tw.start), e = pd(tw.end);
    var names = full ? MF : MS;
    return s.d + '–' + e.d + ' ' + names[lang][s.m] + ' ' + s.y;
  }

  // openDoorDates is chronological; take the ones still AHEAD rather than slots
  // [0]/[1]. Positional slots go stale the moment a date passes and need someone
  // to prune the array by hand — which is how '14 jun 2026' was still being shown
  // as the next open door in August. Computed once, outside the language loop.
  var TODAY_ISO = new Date().toISOString().slice(0, 10);
  var UPCOMING_OD = CFG.openDoorDates.filter(function (iso) { return iso >= TODAY_ISO; });
  if (!UPCOMING_OD.length) UPCOMING_OD = CFG.openDoorDates.slice(-1); // never render blank

  var UPCOMING_TW = CFG.trialWeeks.filter(function (w) { return w.end >= TODAY_ISO; });
  if (!UPCOMING_TW.length) UPCOMING_TW = CFG.trialWeeks.slice(-1);

  var D = {};
  ['en', 'nl'].forEach(function(lang) {
    var d = {};
    var sem = CFG.semester;

    d.sem_label = 'Semester ' + CFG.semesterNumber + ', ' + CFG.schoolYear;

    var sep = lang === 'nl' ? ' tot ' : ' – ';
    d.sem_range = dmyf(sem.start, lang) + sep + dmyf(sem.end, lang);

    d.open_door_1 = dm(UPCOMING_OD[0], lang);
    d.open_door_2 = UPCOMING_OD[1] ? dmy(UPCOMING_OD[1], lang) : '';
    d.open_door_next = UPCOMING_OD[1]
      ? d.open_door_1 + ' + ' + d.open_door_2
      : dmy(UPCOMING_OD[0], lang);

    // Next trial week still ahead (self-expiring, like open_door_*); never render blank.
    var tw = UPCOMING_TW[0];
    d.trial_week_short = twRange(tw, lang, false);
    d.trial_week_long = twRange(tw, lang, true);

    d.trial_weeks_all = CFG.trialWeeks.map(function(tw) {
      return twRange(tw, lang, false);
    }).join(' · ');

    D[lang] = d;
  });

  window.SHOONYA = { cfg: CFG, display: D };

  function resolve(path, obj) {
    return path.split('.').reduce(function(o, k) {
      return o != null ? o[k] : undefined;
    }, obj);
  }

  function apply() {
    document.querySelectorAll('[data-cfg]').forEach(function(el) {
      var key = el.getAttribute('data-cfg');
      var val;

      var langEl = el.closest('[data-lang]');
      var lang = langEl ? langEl.getAttribute('data-lang') : null;

      if (lang && D[lang] && D[lang][key] !== undefined) {
        val = D[lang][key];
      } else {
        val = resolve(key, CFG);
      }

      if (val !== undefined && val !== null) {
        el.textContent = String(val);
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', apply);
  } else {
    apply();
  }
})();
