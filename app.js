/* Learn City homework portal — student front end.

   SETUP: paste the deployed Apps Script /exec URL into ENDPOINT below. It is
   the same URL the Spark Points staff portal uses.

   Written in plain ES5 with XMLHttpRequest rather than fetch and arrow
   functions, because the phones this runs on are not all recent. Requests are
   form-encoded into a `data` field, exactly as app.js in the staff portal does
   — that shape is what lets Apps Script answer without a CORS preflight.

   The answer key never reaches this file until the student submits. Draft
   answers are kept in sessionStorage so a refresh mid-homework does not lose
   work; the marked result is deliberately never stored. */

/* A script error would otherwise leave a pupil staring at a frozen page with no
   idea why. Same visible bar the staff portals use. */
function fatal(message) {
  var bar = document.getElementById('lcFatal');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'lcFatal';
    bar.style.cssText = 'position:fixed;left:0;right:0;top:0;z-index:99999;background:#9b1c1c;' +
      'color:#fff;padding:12px 16px;font:14px/1.5 Arial,Helvetica,sans-serif;white-space:pre-wrap';
    (document.body || document.documentElement).appendChild(bar);
  }
  bar.textContent = 'Something went wrong on this page. Show this line to your teacher:\n' + message;
}
window.addEventListener('error', function (e) {
  fatal((e.message || 'Unknown error') + '  [' + (e.filename || '?').split('/').pop() +
    ' line ' + (e.lineno || '?') + ']');
});

(function () {
  'use strict';

  /* The same /exec URL Spark Points, Results and Appraisal all use — homework
     is a fourth add-on file in that one Apps Script project. It survives a
     re-deploy as long as that is done with Manage deployments > Edit > New
     version; only "New deployment" would mint a new URL. */
  var ENDPOINT = 'https://script.google.com/macros/s/AKfycbxahzgarriiZeHw-RCWr8PivATnm1ajQa3cUcadNyyj0eNYdUFT4zbt8_yqxQSxSBqW/exec';

  var AUTH = { studentEmail: '', studentCode: '' };
  /* Practice, the mock and progress are all one subject at a time. Empty until
     the first reply says which subjects exist; the server decides the default so
     the two screens cannot disagree. */
  var SUBJECT = '';
  var ME = { name: '', className: '' };
  var Q = { attempt: null, questions: [], answers: {}, i: 0 };
  var SELF = { attempt: null, questions: [], i: 0 };
  var THEORY = { attempt: null, questions: [], label: '', assigned: false };
  var LAST = null;
  var TAB = 'List';
  var TIMER = null;
  var THTIMER = null;
  /* Which exam board the pupil last chose, and what each board can currently
     offer. An exam is one board at a time, as a real paper is. */
  var BOARD = '';
  var EXAMS = {};
  /* A school exam in progress: which sitting, the leaving-the-page events not
     yet sent, and whether answers are waiting to be saved. */
  var CBT = { active: false, sittingId: '', paperId: '', cards: [], events: [], awayAt: 0, count: 0,
    dirty: false, picks: 0, saveTimer: null, beat: null, dialog: false, submitting: false };

  var POINTS_NOTE = {
    late: 'This was handed in after the due date, so it does not earn Spark Points. It is still recorded.',
    too_fast: 'This was finished too quickly to count for Spark Points. Take your time and your next one will count.',
    retry_no_points: 'Retries do not earn extra Spark Points — they are for practice.',
    points_not_enabled: '',
    already_awarded: '',
    below_min_score: 'A higher score is needed for Spark Points on this one.',
    category_not_in_library: '',
    library_value_zero: '',
    spark_log_failed: '',
    practice_no_points: '',
    mock_no_points: '',
    exam_no_points: 'Practice papers you set yourself do not earn Spark Points. An exam your teacher sets does.',
    theory_marked_by_teacher: ''
  };

  /* ---------- small helpers ---------- */

  function $(id) { return document.getElementById(id); }

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* Question text may carry **bold** (English items point at a word that way).
     Escape first, then turn the markers into <b>, so nothing else can inject markup. */
  function fmt(v) {
    return esc(v).replace(/\*\*([^*\n]+?)\*\*/g, '<b>$1</b>');
  }

  /* A prompt with a blank line in it is a passage and then its question:
     English comprehension and cloze, and every Literature question. The
     passage is set apart in reading type, smaller than the question, so a line
     of verse fits a phone. Verse and scripts are short lines, and one that is
     still too long wraps indented under itself, so a reader can see where each
     line of the poem really ends. Prose keeps ordinary paragraphs. */
  function fmtPrompt(v) {
    var s = String(v == null ? '' : v);
    var cut = s.lastIndexOf('\n\n');
    if (cut < 0) return fmt(s);
    var lines = s.slice(0, cut).split('\n');
    var verse = lines.filter(function (l) { return l; }).length >= 3 &&
      lines.every(function (l) { return l.length <= 90; });
    return '<div class="passage' + (verse ? ' verse' : '') + '">' + lines.map(function (l) {
      return l ? '<span class="ln">' + fmt(l) + '</span>' : '<span class="gap"></span>';
    }).join('') + '</div>' + fmt(s.slice(cut + 2));
  }

  /* A question's diagram, if it has one. The id is checked again here so a bad
     sheet value can never become anything but a file name under figures/. */
  function figHtml(q) {
    return (q && /^[A-Za-z0-9_-]{1,80}$/.test(q.figure || ''))
      ? '<img class="fig" src="figures/' + q.figure + '.svg" alt="Diagram for this question">' : '';
  }

  /* Physics names a paper the portal cannot give ("Paper 3, the practical").
     Every place a grade or a paper list leaves it out says so, in one wording. */
  function capFirst(t) { return t ? t.charAt(0).toUpperCase() + t.slice(1) : ''; }

  function notInPortalText(name) {
    return name ? capFirst(name) + ' is not in the portal.' : '';
  }

  function say(id, cls, text) {
    var el = $(id);
    el.className = 'msg' + (cls ? ' ' + cls : '');
    el.textContent = text || '';
  }

  var DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  /* "2026-10-30" reads as a date, not a serial number. Parsed as local noon so
     a timezone cannot nudge it onto the wrong day. */
  function prettyDate(ymd) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(ymd || ''));
    if (!m) return String(ymd || '');
    var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0);
    var today = new Date();
    today.setHours(12, 0, 0, 0);
    var days = Math.round((d - today) / 86400000);
    if (days === 0) return 'today';
    if (days === 1) return 'tomorrow';
    if (days === -1) return 'yesterday';
    return DAYS[d.getDay()] + ' ' + d.getDate() + ' ' + MONTHS[d.getMonth()];
  }

  /* Read by hand rather than with URLSearchParams, which older Android
     WebViews do not have. */
  function queryParam(name) {
    var m = new RegExp('[?&]' + name + '=([^&#]*)').exec(location.search);
    return m ? decodeURIComponent(m[1].replace(/\+/g, ' ')) : '';
  }

  /* Storage can be absent or throw in a private window, and it is never
     required for the page to work. */
  function store(kind, op, key, value) {
    try {
      var s = kind === 'local' ? window.localStorage : window.sessionStorage;
      if (!s) return null;
      if (op === 'get') return s.getItem(key);
      if (op === 'set') { s.setItem(key, value); return null; }
      s.removeItem(key);
      return null;
    } catch (e) { return null; }
  }

  /* ---------- last-seen cache ----------
     The first thing a pupil sees should not wait for the school server. What was
     on screen last time is kept on this device and drawn at once; the fresh copy
     replaces it a moment later. Keyed to the signed-in email, kept where the
     sign-in itself is kept, and removed on sign-out. Never needed for the page
     to work. */
  var CKEY = 'lc_hw_cache';

  function cacheKind() { return store('local', 'get', 'lc_hw_id') ? 'local' : 'session'; }

  function cacheGet(part) {
    var raw = store(cacheKind(), 'get', CKEY);
    if (!raw) return null;
    try {
      var o = JSON.parse(raw);
      return (o && o.email === AUTH.studentEmail.toLowerCase() && o.parts) ? (o.parts[part] || null) : null;
    } catch (e) { return null; }
  }

  function cachePut(part, value) {
    var o = null;
    try { o = JSON.parse(store(cacheKind(), 'get', CKEY) || 'null'); } catch (e) { o = null; }
    if (!o || o.email !== AUTH.studentEmail.toLowerCase()) o = { email: AUTH.studentEmail.toLowerCase(), parts: {} };
    o.parts[part] = value;
    store(cacheKind(), 'set', CKEY, JSON.stringify(o));
  }

  function cacheClear() {
    store('local', 'remove', CKEY);
    store('session', 'remove', CKEY);
  }

  function sameData(a, b) { try { return JSON.stringify(a) === JSON.stringify(b); } catch (e) { return false; } }

  /* Grey placeholder cards, so a slow connection shows the shape of the page
     rather than a blank. */
  function skeleton(n) {
    var h = '';
    for (var i = 0; i < n; i++) h += '<div class="card skel"><i></i><i></i><i></i></div>';
    return h;
  }

  var SCREENS = ['SignIn', 'List', 'Practice', 'Progress', 'Quiz', 'Results', 'Self', 'Theory', 'Cbt', 'CbtDone'];

  function show(name) {
    SCREENS.forEach(function (s) {
      $('screen' + s).classList.toggle('hidden', s !== name);
    });
    $('quizNav').classList.toggle('hidden', name !== 'Quiz');
    $('signOut').classList.toggle('hidden', name === 'SignIn');
    /* The tabs stay visible only on the three top-level screens; mid-quiz they
       would let a student wander off and lose their place. */
    var top = ['List', 'Practice', 'Progress'].indexOf(name) >= 0;
    $('tabs').classList.toggle('hidden', !top);
    if (top) {
      TAB = name;
      Array.prototype.forEach.call(document.querySelectorAll('.tabs .tab'), function (b) {
        b.classList.toggle('on', b.getAttribute('data-tab') === name);
      });
    }
    window.scrollTo(0, 0);
  }

  function pctClass(p) {
    if (p === null || p === undefined) return 'none';
    if (p < 50) return 'weak';
    if (p < 75) return 'mid';
    return 'strong';
  }

  function mmss(sec) {
    sec = Math.max(0, Math.round(sec));
    var m = Math.floor(sec / 60), r = sec % 60;
    return m + ':' + (r < 10 ? '0' : '') + r;
  }

  function api(action, extra, cb) {
    var payload = { action: action, studentEmail: AUTH.studentEmail, studentCode: AUTH.studentCode };
    if (extra) {
      for (var k in extra) {
        if (Object.prototype.hasOwnProperty.call(extra, k)) payload[k] = extra[k];
      }
    }
    /* Catches an unconfigured or blanked ENDPOINT. Deliberately "is this a URL"
       rather than "is this script.google.com", so the portal can also be pointed
       at a local stub for testing. */
    if (!/^https?:\/\//.test(ENDPOINT)) {
      cb({ success: false, error: 'This page is not connected: ENDPOINT in app.js is not a URL.' });
      return;
    }
    var xhr = new XMLHttpRequest();
    xhr.open('POST', ENDPOINT, true);
    xhr.setRequestHeader('Content-Type', 'application/x-www-form-urlencoded');
    xhr.onreadystatechange = function () {
      if (xhr.readyState !== 4) return;
      if (xhr.status < 200 || xhr.status >= 400) {
        cb({ success: false, error: 'Could not reach the school server. Check your connection and try again.' });
        return;
      }
      var r;
      try { r = JSON.parse(xhr.responseText); }
      catch (e) { r = { success: false, error: 'The server sent something unexpected. Please tell your teacher.' }; }
      cb(r || { success: false, error: 'The server sent an empty reply.' });
    };
    xhr.onerror = function () {
      cb({ success: false, error: 'Could not reach the school server. Check your connection and try again.' });
    };
    xhr.send('data=' + encodeURIComponent(JSON.stringify(payload)));
  }

  /* ---------- sign in ---------- */

  function signIn() {
    var id = $('semail').value.trim();
    var code = $('scode').value.trim();
    if (!id || !code) { say('signInMsg', 'error', 'Enter your school email and access code.'); return; }
    AUTH.studentEmail = id;
    AUTH.studentCode = code;
    $('signInBtn').disabled = true;
    say('signInMsg', '', 'Checking...');
    api('homework.listAssignments', null, function (r) {
      $('signInBtn').disabled = false;
      if (!r.success) {
        AUTH.studentCode = '';
        say('signInMsg', 'error', r.error);
        return;
      }
      say('signInMsg', '', '');
      $('scode').value = '';
      keepAuth($('remember').checked);
      onSignedIn(r);
    });
  }

  /* Remembered on this device means localStorage; otherwise sessionStorage, so
     a refresh mid-homework does not throw the student out but closing the
     browser does. Same split the staff portals use. */
  function keepAuth(remember) {
    var keep = remember ? 'local' : 'session';
    var drop = remember ? 'session' : 'local';
    store(keep, 'set', 'lc_hw_id', AUTH.studentEmail);
    store(keep, 'set', 'lc_hw_code', AUTH.studentCode);
    store(drop, 'remove', 'lc_hw_id');
    store(drop, 'remove', 'lc_hw_code');
  }

  function clearAuth() {
    ['local', 'session'].forEach(function (k) {
      store(k, 'remove', 'lc_hw_id');
      store(k, 'remove', 'lc_hw_code');
    });
    cacheClear();
  }

  function onSignedIn(r) {
    ME.name = r.student.name;
    ME.className = r.student.className;
    $('who').textContent = ME.name + ' · ' + ME.className;
    cachePut('list', { student: r.student, assignments: r.assignments, cbt: r.cbt || [] });
    renderList(r.assignments, r.cbt);
    show('List');
  }

  function signOut() {
    if (CBT.active && !cbtConfirm('Sign out in the middle of your exam? Your answers so far are saved, and the clock keeps running.')) return;
    cbtStop();
    stopTimer();
    stopTheoryTimer();
    AUTH = { studentEmail: '', studentCode: '' };
    SUBJECT = '';
    clearAuth();
    $('who').textContent = 'Learn City Academy';
    $('semail').value = '';
    $('scode').value = '';
    show('SignIn');
  }

  /* Shared by the email link and a remembered session. A link sign-in is kept
     only for this browser session: the email is the way back in, and these are
     often shared phones. */
  function autoSignIn(id, code, remembered) {
    AUTH.studentEmail = id;
    AUTH.studentCode = code;
    /* A returning pupil sees their last list straight away while the server wakes. */
    var seen = remembered ? cacheGet('list') : null;
    if (seen && seen.student) {
      ME.name = seen.student.name;
      ME.className = seen.student.className;
      $('who').textContent = ME.name + ' \u00b7 ' + ME.className;
      renderList(seen.assignments, seen.cbt);
      say('listMsg', '', 'Updating...');
      show('List');
    } else {
      say('signInMsg', '', 'Signing you in...');
    }
    api('homework.listAssignments', null, function (r) {
      if (r.success) {
        say('signInMsg', '', '');
        keepAuth(remembered && $('remember').checked);
        if (seen && TAB === 'List' && !$('screenList').classList.contains('hidden')) {
          say('listMsg', '', '');
          cachePut('list', { student: r.student, assignments: r.assignments, cbt: r.cbt || [] });
          renderList(r.assignments, r.cbt);
        } else if (!seen) {
          onSignedIn(r);
        }
        return;
      }
      /* Only a refusal from the server signs the pupil out; a dropped connection
         keeps what they were looking at. */
      if (seen && /Could not reach|unexpected|empty reply/.test(r.error || '')) {
        say('listMsg', 'error', 'Could not refresh. Showing what you saw last time.');
        return;
      }
      AUTH.studentCode = '';
      clearAuth();
      $('semail').value = id;
      show('SignIn');
      say('signInMsg', 'error', r.error || 'Please sign in again.');
    });
  }

  /* ---------- assignment list ---------- */

  function refreshList(message) {
    var seen = cacheGet('list');
    if (seen) { renderList(seen.assignments, seen.cbt); show('List'); say('listMsg', '', 'Updating...'); }
    else { $('listRows').innerHTML = skeleton(3); say('listMsg', '', ''); show('List'); }
    api('homework.listAssignments', null, function (r) {
      if (!r.success) {
        say('listMsg', 'error', seen ? 'Could not refresh. Showing what you saw last time.' : r.error);
        return;
      }
      say('listMsg', message ? 'ok' : '', message || '');
      cachePut('list', { student: r.student, assignments: r.assignments, cbt: r.cbt || [] });
      renderList(r.assignments, r.cbt);
      show('List');
    });
  }

  function renderList(list, cbt) {
    renderCbtCards(cbt || []);
    var box = $('listRows');
    if (!list.length) {
      box.innerHTML = '<div class="card"><p>Nothing has been set for ' + esc(ME.className) +
        ' yet. Check again after your next lesson.</p></div>';
      return;
    }
    var order = { todo: 0, in_progress: 1, done: 2 };
    list.sort(function (a, b) {
      return (order[a.state] - order[b.state]) || String(a.due).localeCompare(String(b.due));
    });
    box.innerHTML = list.map(function (a) {
      if (a.mode === 'Exam') return examCardHtml(a);
      var tag, label, st;
      var when = prettyDate(a.due);
      if (a.state === 'done') {
        tag = 'done'; st = 'st-done';
        label = a.mode === 'Self-Check' ? 'Finished' : 'Scored ' + a.score + '/' + a.total;
      } else if (a.overdue) { tag = 'late'; st = 'st-late'; label = 'Overdue'; }
      else if (when === 'today') { tag = 'late'; st = 'st-late'; label = 'Due today'; }
      else if (a.state === 'in_progress') { tag = 'open'; st = 'st-open'; label = 'Started'; }
      else if (when === 'tomorrow') { tag = 'soon'; st = 'st-todo'; label = 'Due tomorrow'; }
      else { tag = 'todo'; st = 'st-todo'; label = 'To do'; }

      var topics = a.topics.length ? a.topics.join(', ') : a.subject;
      var bits = [];
      bits.push(a.mode === 'Self-Check' ? 'Self-check, not marked' : a.questionCount + ' questions');
      bits.push('Due ' + esc(when));
      if (a.retryAvailable) bits.push('retry available');

      return '<button class="card hw ' + st + '" type="button" data-id="' + esc(a.assignmentId) +
        '" data-mode="' + esc(a.mode) + '" data-state="' + esc(a.state) +
        '" data-retry="' + (a.retryAvailable ? '1' : '') + '">' +
        '<span class="top"><span class="kicker">' + esc(a.subject || 'Homework') + '</span>' +
        '<span class="tag ' + tag + '">' + esc(label) + '</span></span>' +
        '<span class="ttl">' + esc(topics) + '</span>' +
        '<span class="meta">' + bits.join(' \u00b7 ') + '</span></button>';
    }).join('');
  }

  /* An exam is two or three papers under one card, so it cannot be a single
     button like the other homework. Each paper is opened on its own. Literature
     has only the one paper the portal can set. */
  function examCardHtml(a) {
    var when = prettyDate(a.due);
    var done = a.state === 'done';
    var tag = done ? 'done' : (a.overdue ? 'late' : (when === 'today' ? 'late' : (when === 'tomorrow' ? 'soon' : 'todo')));
    var label = done ? 'Finished' : (a.overdue ? 'Overdue' : (when === 'today' ? 'Due today' : (when === 'tomorrow' ? 'Due tomorrow' : 'To do')));
    var st = done ? 'st-done' : ((a.overdue || when === 'today') ? 'st-late' : 'st-todo');

    function paperBtn(p, which) {
      var state = p.state === 'done'
        ? (p.score !== null ? 'Done — ' + p.score + '/' + p.total : 'Handed in')
        : (p.state === 'in_progress' ? 'Started — carry on' : p.questions + ' questions, ' + p.minutes + ' min');
      return '<button class="paper" type="button" data-id="' + esc(a.assignmentId) + '" data-paper="' + which +
        '"' + (p.state === 'done' ? ' disabled' : '') + '>' +
        '<span class="pname">' + esc(p.label) + ' \u00b7 ' + (which === 'objective' ? 'objective' : 'theory') + '</span>' +
        '<span class="pmeta">' + esc(state) + '</span></button>';
    }

    return '<div class="card hw exam ' + st + '">' +
      '<span class="top"><span class="kicker">' + esc(a.board + ' ' + a.subject + ' exam') + '</span>' +
      '<span class="tag ' + tag + '">' + esc(label) + '</span></span>' +
      '<span class="ttl">' + (a.papers.theory ? 'Full paper, whole syllabus' : 'Objective questions, whole syllabus') + '</span>' +
      '<span class="meta">Due ' + esc(when) + ' · ' + (a.papers.theory2 ? 'all three papers' : a.papers.theory ? 'both papers' : 'one paper') + '</span>' +
      (a.notInPortal ? '<span class="meta">' + esc(notInPortalText(a.notInPortal)) + '</span>' : '') +
      '<div class="papers">' + paperBtn(a.papers.objective, 'objective') +
      (a.papers.theory ? paperBtn(a.papers.theory, 'theory') : '') +
      (a.papers.theory2 ? paperBtn(a.papers.theory2, 'theory2') : '') + '</div></div>';
  }

  function openAssignment(btn) {
    var id = btn.getAttribute('data-id');
    var mode = btn.getAttribute('data-mode');
    var state = btn.getAttribute('data-state');
    var canRetry = btn.getAttribute('data-retry') === '1';

    if (state === 'done' && !canRetry) {
      say('listMsg', '', mode === 'Self-Check'
        ? 'You have already worked through that self-check.'
        : 'That one is finished. Your teacher can see your score.');
      return;
    }
    say('listMsg', '', 'Opening...');
    if (mode === 'Self-Check') {
      api('homework.startSelfCheck', { assignmentId: id }, function (r) {
        if (!r.success) { say('listMsg', 'error', r.error); return; }
        startSelf(r);
      });
      return;
    }
    if (state === 'done' && canRetry) { say('listMsg', '', 'Open it to retry the ones you missed.'); }
    api('homework.startAttempt', { assignmentId: id }, function (r) {
      if (!r.success) { say('listMsg', 'error', r.error); return; }
      startQuiz(r);
    });
  }

  /* ---------- school exams (CBT) ----------
     Papers the school sets for the end of term, sat in a classroom on the day.
     The card says when it opens; the paper needs the invigilator's start code;
     leaving the page is recorded and the pupil is told so on coming back. */

  /* Exam text carries a little markup from the Word papers: [u]underlined[/u]
     (English questions turn on the underlined word), [f]top|bottom[/f] for a
     stacked fraction, and [sup]/[sub]. Escaped first, like everything else, so
     only these few tags can become markup. */
  function fmtCbt(v) {
    var s = fmt(v);
    s = s.replace(/\[u\]([\s\S]*?)\[\/u\]/g, '<u>$1</u>');
    for (var i = 0; i < 3; i++) {
      s = s.replace(/\[f\]([^\[\]|]*(?:\[(?!\/?f\])[^\]]*\][^\[\]|]*)*)\|([\s\S]*?)\[\/f\]/g,
        '<span class="fr"><span class="n">$1</span><span class="d">$2</span></span>');
    }
    return s.replace(/\[sup\]([\s\S]*?)\[\/sup\]/g, '<sup>$1</sup>')
      .replace(/\[sub\]([\s\S]*?)\[\/sub\]/g, '<sub>$1</sub>');
  }

  /* A section's instruction (and any passage or data with it) sits above every
     question in that section, set apart in reading type. */
  function cbtPassage(text) {
    if (!text) return '';
    return '<div class="passage">' + String(text).split('\n').map(function (l) {
      return l ? '<span class="ln">' + fmtCbt(l) + '</span>' : '<span class="gap"></span>';
    }).join('') + '</div>';
  }

  /* Exam diagrams come inside the paper, never from the public figures folder,
     and only a plain image data address is accepted. */
  function cbtFig(src) {
    return /^data:image\/(png|jpeg|gif|svg\+xml);base64,[A-Za-z0-9+\/=]+$/.test(src || '')
      ? '<img class="fig" src="' + src + '" alt="Diagram for this question">' : '';
  }

  var CBT_STATE = {
    upcoming: { tag: 'soon', st: 'st-todo', label: 'Coming up' },
    open: { tag: 'late', st: 'st-late', label: 'Open now' },
    in_progress: { tag: 'open', st: 'st-late', label: 'Started' },
    handed_in: { tag: 'done', st: 'st-done', label: 'Handed in' },
    missed: { tag: 'late', st: 'st-late', label: 'Missed' }
  };

  function renderCbtCards(cards) {
    CBT.cards = cards;
    var box = $('cbtRows');
    if (!box) return;
    if (!cards.length) { box.innerHTML = ''; return; }
    box.innerHTML = '<h2 class="sect">Exams</h2>' + cards.map(function (c) {
      var k = CBT_STATE[c.state] || CBT_STATE.upcoming;
      var when = c.state === 'upcoming' ? 'Opens ' + c.opensLabel
        : (c.state === 'open' || c.state === 'in_progress') ? 'Closes ' + c.closesLabel
        : c.state === 'handed_in' ? (c.score === null || c.score === undefined ? 'Handed in.'
          : 'Your score: ' + c.score + ' out of ' + c.total + ' (' + c.percent + '%)')
        : 'This paper has closed.';
      var inner = '<span class="top"><span class="kicker">' + esc(c.subject) + ' exam</span>' +
        '<span class="tag ' + k.tag + '">' + esc(k.label) + '</span></span>' +
        '<span class="ttl">' + esc(c.title) + '</span>' +
        '<span class="meta">' + c.questions + ' questions \u00b7 ' + c.minutes + ' minutes</span>' +
        '<span class="meta">' + esc(when) + '</span>';
      var canOpen = c.state === 'open' || c.state === 'in_progress';
      return canOpen
        ? '<button class="card hw cbt ' + k.st + '" type="button" data-cbt="' + esc(c.paperId) + '">' + inner +
          '<span class="go">' + (c.state === 'open' ? 'Start the exam' : 'Carry on') + '</span></button>'
        : '<div class="card hw cbt ' + k.st + '">' + inner + '</div>';
    }).join('') + '<h2 class="sect">Homework</h2>';
  }

  function openCbt(paperId) {
    var c = null;
    CBT.cards.forEach(function (x) { if (x.paperId === paperId) c = x; });
    if (!c) return;
    CBT.paperId = paperId;
    $('cbtKicker').textContent = c.subject + ' exam';
    $('cbtTitle').textContent = c.title;
    $('cbtMeta').textContent = c.questions + ' questions \u00b7 ' + c.minutes + ' minutes \u00b7 closes ' + c.closesLabel;
    $('cbtCode').value = store('session', 'get', 'lc_cbt_code_' + paperId) || '';
    $('cbtStartBtn').textContent = c.state === 'in_progress' ? 'Carry on' : 'Start';
    say('cbtMsg', '', '');
    show('Cbt');
    if (!$('cbtCode').value) $('cbtCode').focus();
  }

  function startCbt() {
    var code = $('cbtCode').value.trim();
    if (!code) { say('cbtMsg', 'error', 'Type the start code your invigilator gives you.'); return; }
    $('cbtStartBtn').disabled = true;
    say('cbtMsg', '', 'Opening the paper...');
    api('homework.cbtStart', { paperId: CBT.paperId, startCode: code }, function (r) {
      $('cbtStartBtn').disabled = false;
      if (!r.success) { say('cbtMsg', 'error', r.error); return; }
      say('cbtMsg', '', '');
      store('session', 'set', 'lc_cbt_code_' + CBT.paperId, code);
      startQuiz(r);
      say('quizMsg', '', r.resumed
        ? 'Welcome back. Your answers so far are here, and the clock kept running.'
        : 'The clock has started. Good luck.');
    });
  }

  /* ---- leaving the page ----
     Switching tab, switching app or minimising all hide the page or take its
     focus. Each time the pupil comes back, how long they were away is recorded
     and they are told, in words, that it has been. Under a second is a flicker
     (a keyboard opening, a system pop-up) and is not counted. */
  function cbtEventsKey() { return 'lc_cbt_events_' + CBT.sittingId; }

  function cbtLeave() {
    if (!CBT.active || CBT.dialog || CBT.awayAt) return;
    CBT.awayAt = Date.now();
  }

  function cbtReturn() {
    if (!CBT.active || !CBT.awayAt) return;
    if (document.hidden || (document.hasFocus && !document.hasFocus())) return;
    var secs = Math.round((Date.now() - CBT.awayAt) / 1000);
    var when = CBT.awayAt;
    CBT.awayAt = 0;
    if (secs < 1) return;
    CBT.events.push({ at: when, away: secs });
    store('session', 'set', cbtEventsKey(), JSON.stringify(CBT.events));
    CBT.count++;
    showAway();
    cbtScheduleSave(1500);
  }

  function showAway() {
    var el = $('qAway');
    if (!CBT.count) { el.classList.add('hidden'); return; }
    el.innerHTML = '<b>You left the exam page.</b> That is recorded, with how long you were away, and your teacher sees it. ' +
      'Times so far: <b>' + CBT.count + '</b>.';
    el.classList.remove('hidden');
  }

  function cbtTrack(on) {
    var f = on ? 'addEventListener' : 'removeEventListener';
    document[f]('visibilitychange', cbtVisibility);
    window[f]('blur', cbtLeave);
    window[f]('focus', cbtReturn);
    window[f]('beforeunload', cbtBeforeUnload);
  }

  function cbtVisibility() { if (document.hidden) cbtLeave(); else cbtReturn(); }

  /* Closing or reloading the tab mid-exam asks first. The answers are safe
     either way; the question is only there to stop it happening by accident. */
  function cbtBeforeUnload(e) {
    if (!CBT.active) return undefined;
    e.preventDefault();
    e.returnValue = '';
    return '';
  }

  /* The browser's own pop-ups take the page's focus; these are ours, so they
     are not counted as leaving. */
  function cbtConfirm(text) {
    CBT.dialog = true;
    var yes = window.confirm(text);
    window.setTimeout(function () { CBT.dialog = false; }, 300);
    return yes;
  }

  function cbtBegin(r) {
    cbtStop();
    CBT.active = true;
    CBT.sittingId = r.sittingId;
    CBT.paperId = r.paperId || CBT.paperId;
    CBT.count = r.timesLeftPage || 0;
    CBT.picks = 0;
    CBT.dirty = false;
    CBT.submitting = false;
    CBT.awayAt = 0;
    try { CBT.events = JSON.parse(store('session', 'get', cbtEventsKey()) || '[]') || []; } catch (e) { CBT.events = []; }
    showAway();
    cbtTrack(true);
    /* A steady save, so a pupil who answers slowly still has their work on the
       server if the device dies. */
    CBT.beat = window.setInterval(function () { if (CBT.dirty || CBT.events.length) cbtSave(); }, 30000);
  }

  function cbtStop() {
    cbtTrack(false);
    if (CBT.saveTimer) { window.clearTimeout(CBT.saveTimer); CBT.saveTimer = null; }
    if (CBT.beat) { window.clearInterval(CBT.beat); CBT.beat = null; }
    CBT.active = false;
    $('qAway').classList.add('hidden');
  }

  function cbtScheduleSave(ms) {
    if (CBT.saveTimer) window.clearTimeout(CBT.saveTimer);
    CBT.saveTimer = window.setTimeout(cbtSave, ms);
  }

  function cbtSave() {
    if (!CBT.active || CBT.submitting) return;
    if (CBT.saveTimer) { window.clearTimeout(CBT.saveTimer); CBT.saveTimer = null; }
    var events = CBT.events.slice();
    CBT.dirty = false;
    api('homework.cbtSave', { sittingId: CBT.sittingId, answers: Q.answers, events: events }, function (r) {
      if (!r.success) {
        CBT.dirty = true;
        if (/already been handed in/.test(r.error || '')) cbtFinished({ answered: answeredCount(), total: Q.questions.length });
        return;
      }
      /* Only the events that went are cleared; any that happened meanwhile stay. */
      CBT.events = CBT.events.slice(events.length);
      store('session', 'set', cbtEventsKey(), JSON.stringify(CBT.events));
      if (typeof r.timesLeftPage === 'number' && r.timesLeftPage > CBT.count) { CBT.count = r.timesLeftPage; showAway(); }
      /* The server's clock is the one that counts. */
      if (typeof r.secondsLeft === 'number' && TIMER) restartTimerIfDrifted(r.secondsLeft);
    });
  }

  function answeredCount() {
    var n = 0;
    Q.questions.forEach(function (x) { if (Q.answers[x.id]) n++; });
    return n;
  }

  function cbtSubmit(auto) {
    if (CBT.submitting) return;
    var n = Q.questions.length, missing = n - answeredCount();
    if (!auto && !cbtConfirm(missing > 0
      ? 'You have left ' + missing + ' question' + (missing === 1 ? '' : 's') + ' unanswered. Hand in your exam anyway? You cannot change it afterwards.'
      : 'Hand in your exam? You cannot change it afterwards.')) return;
    CBT.submitting = true;
    stopTimer();
    $('nextBtn').disabled = true;
    say('quizMsg', '', auto ? 'Time is up. Handing in your exam...' : 'Handing in...');
    var events = CBT.events.slice();
    api('homework.cbtSubmit', { sittingId: CBT.sittingId, answers: Q.answers, events: events, auto: auto === true }, function (r) {
      $('nextBtn').disabled = false;
      if (!r.success) {
        if (/already been handed in/.test(r.error || '')) { cbtFinished({ answered: answeredCount(), total: n }); return; }
        CBT.submitting = false;
        /* Never leave a pupil stuck when the time is up: the answers are already
           saved, so keep trying quietly. */
        if (auto) { say('quizMsg', 'error', 'Could not reach the school server. Trying again...'); window.setTimeout(function () { cbtSubmit(true); }, 8000); }
        else say('quizMsg', 'error', r.error);
        return;
      }
      cbtFinished(r);
    });
  }

  function cbtFinished(r) {
    cbtStop();
    store('session', 'remove', draftKey(CBT.sittingId));
    store('session', 'remove', cbtEventsKey());
    /* The score and nothing else: which questions were right is never shown. */
    $('cbtDoneText').textContent = 'You answered ' + r.answered + ' of ' + r.total + ' questions. ' +
      (r.late ? 'It was handed in after the time ran out, so only the answers saved in time count. ' : '');
    var sc = $('cbtDoneScore');
    if (typeof r.score === 'number') {
      sc.innerHTML = 'Your score<b>' + r.score + ' / ' + r.total + '</b><span>' + r.percent + '%</span>';
      sc.classList.remove('hidden');
    } else {
      sc.classList.add('hidden');
    }
    say('quizMsg', '', '');
    show('CbtDone');
  }

  /* The question grid: every number, answered ones filled in, so a pupil on a
     long paper can go straight back to the ones they skipped. */
  function renderGrid() {
    var g = $('qGrid');
    if (g.classList.contains('hidden')) return;
    g.innerHTML = Q.questions.map(function (q, i) {
      return '<button type="button" data-i="' + i + '" class="' + (Q.answers[q.id] ? 'done' : '') +
        (i === Q.i ? ' on' : '') + '" aria-label="Question ' + (i + 1) + (Q.answers[q.id] ? ', answered' : ', not answered') + '">' +
        (i + 1) + '</button>';
    }).join('');
  }

  /* ---------- practice ---------- */

  function paintPractice(r) {
    renderSubjects(r);
    $('weakBtn').disabled = !r.weakReady;
    $('mockBtn').disabled = !r.mockReady;
    $('mockNote').textContent = r.mockReady
      ? 'A full paper across ' + r.mockTopics + ' topics, timed like the real thing.'
      : 'A mock test needs questions ready across at least 5 topics. Only ' + r.mockTopics +
        ' ' + (r.mockTopics === 1 ? 'is' : 'are') + ' ready so far.';
    $('weakNote').textContent = r.weakReady
      ? 'Pulls from the topics you get wrong most.'
      : 'Answer a few more questions and this will find the topics you need to work on.';
    renderDomains(r.domains);
  }

  /* Which boards can currently fill a paper. Kept beside the practice menu
     because it is the same question: what is released. */
  function loadExamOptions() {
    var part = 'exams:' + (SUBJECT || '');
    var seen = cacheGet(part);
    if (seen) paintExams(seen);
    api('homework.examOptions', { subject: SUBJECT || undefined }, function (r) {
      if (!r.success) { $('examCard').classList.add('hidden'); return; }
      cachePut('exams:' + (SUBJECT || ''), r);
      paintExams(r);
    });
  }

  function paintExams(r) {
    var boards = r.boards || [];
    var card = $('examCard');
    if (!boards.length) { card.classList.add('hidden'); return; }
    var sel = $('examBoard');
    if (sel.options.length !== boards.length) {
      sel.innerHTML = boards.map(function (b) {
        return '<option value="' + esc(b.board) + '">' + esc(b.board) + '</option>';
      }).join('');
    }
    $('boardBar').classList.toggle('hidden', boards.length < 2);
    if (!BOARD || !boards.some(function (b) { return b.board === BOARD; })) BOARD = boards[0].board;
    sel.value = BOARD;
    EXAMS = {};
    boards.forEach(function (b) { EXAMS[b.board] = b; });
    paintExamNotes();
    card.classList.remove('hidden');
  }

  function paintExamNotes() {
    var b = EXAMS[BOARD];
    if (!b) return;
    var o = b.objective, t = b.theory;
    $('examObjBtn').disabled = !(o && o.ready);
    $('examObjBtn').textContent = o ? o.label + ' \u2014 objective' : 'Objective paper';
    $('examObjNote').textContent = (o && o.ready)
      ? o.questions + ' questions in ' + o.minutes + ' minutes, marked as soon as you hand it in.'
      : 'Not enough topics have been released for a full paper yet. Only ' +
        ((o && o.outcomesReady) || 0) + ' so far.';
    $('examMissing').textContent = notInPortalText(b.notInPortal);
    $('examMissing').classList.toggle('hidden', !b.notInPortal);
    if (!t) {
      $('examTheoryBtn').classList.add('hidden');
      $('examTheoryNote').textContent = '';
      $('examTheory2Btn').classList.add('hidden');
      $('examTheory2Note').classList.add('hidden');
      return;
    }
    $('examTheoryBtn').classList.remove('hidden');
    $('examTheoryBtn').disabled = !t.ready;
    $('examTheoryBtn').textContent = t.label + ' \u2014 theory';
    $('examTheoryNote').textContent = theoryNote(t);
    /* Geography has a second written paper; every other subject hides it. */
    var t2 = b.theory2;
    $('examTheory2Btn').classList.toggle('hidden', !t2);
    $('examTheory2Note').classList.toggle('hidden', !t2);
    if (t2) {
      $('examTheory2Btn').disabled = !t2.ready;
      $('examTheory2Btn').textContent = t2.label + ' \u2014 theory';
      $('examTheory2Note').textContent = theoryNote(t2);
    }
  }

  function theoryNote(t) {
    return t.ready
      ? t.questions + ' questions in ' + t.minutes + ' minutes. You write on paper; the answers are shown when you finish.'
      : 'Not enough written tasks have been released for a full theory paper yet.';
  }

  function openPractice() {
    var part = 'practice:' + (SUBJECT || '');
    var seen = cacheGet(part);
    if (seen) { paintPractice(seen); say('practiceMsg', '', 'Updating...'); }
    else { $('domainRows').innerHTML = skeleton(3); say('practiceMsg', '', ''); }
    show('Practice');
    api('homework.practiceTopics', { subject: SUBJECT || undefined }, function (r) {
      if (!r.success) {
        say('practiceMsg', 'error', seen ? 'Could not refresh. Showing what you saw last time.' : r.error);
        return;
      }
      say('practiceMsg', '', '');
      if (r.subject) SUBJECT = r.subject;
      cachePut('practice:' + (SUBJECT || ''), r);
      cachePut(part, r);
      if (!seen || !sameData(seen, r)) paintPractice(r);
    });
    loadExamOptions();
  }

  function renderDomains(domains) {
    var box = $('domainRows');
    if (!domains.length) {
      box.innerHTML = '<div class="card"><p>No topics are open for practice yet. Your teacher releases them a few at a time.</p></div>';
      return;
    }
    box.innerHTML = domains.map(function (d, i) {
      return '<div class="dom"><button class="head" type="button" data-domain="' + i + '">' +
        '<span class="nm">' + esc(d.domain) + '</span>' +
        '<span class="ct">' + d.topics.length + (d.topics.length === 1 ? ' topic' : ' topics') + '</span></button>' +
        '<div class="topics hidden" id="dom' + i + '">' +
        d.topics.map(function (t) {
          var pct = t.correctPct === null
            ? '<span class="pct none">not tried</span>'
            : '<span class="pct ' + pctClass(t.correctPct) + '">' + t.correctPct + '%</span>';
          return '<button type="button" data-outcomes="' + esc(t.outcomeIds.join(',')) + '">' +
            '<span>' + esc(t.topic) + '</span>' + pct + '</button>';
        }).join('') + '</div></div>';
    }).join('');
  }

  /* One subject in the bank is the normal case, and a dropdown with a single
     option is just clutter — so the bar only appears once there are two. */
  function renderSubjects(r) {
    if (r.subject) SUBJECT = r.subject;
    var list = r.subjects || [];
    var bar = $('subjectBar'), sel = $('subject');
    if (!bar || !sel) return;   /* stale index.html without the subject picker */
    if (list.length < 2) { bar.classList.add('hidden'); return; }
    if (sel.options.length !== list.length) {
      sel.innerHTML = list.map(function (s) {
        return '<option value="' + esc(s) + '">' + esc(s) + '</option>';
      }).join('');
    }
    sel.value = SUBJECT;
    bar.classList.remove('hidden');
  }

  function startPractice(extra, action) {
    say('practiceMsg', '', 'Setting up...');
    extra = extra || {};
    if (SUBJECT) extra.subject = SUBJECT;
    api(action, extra, function (r) {
      if (!r.success) { say('practiceMsg', 'error', r.error); return; }
      say('practiceMsg', '', '');
      startQuiz(r);
      var notes = [];
      if (r.weakTopics && r.weakTopics.length) notes.push('Your weakest topics: ' + r.weakTopics.join(', ') + '.');
      if (r.repeatsAllowed) notes.push('You have seen some of these before \u2014 there were not enough new ones left.');
      if (notes.length) say('quizMsg', '', notes.join(' '));
    });
  }

  /* ---------- progress ---------- */

  function openProgress() {
    var part = 'progress:' + (SUBJECT || '');
    var seen = cacheGet(part);
    if (seen) { renderProgress(seen); say('progressMsg', '', 'Updating...'); }
    else { $('progressBody').innerHTML = skeleton(2); say('progressMsg', '', ''); }
    show('Progress');
    api('homework.myProgress', { subject: SUBJECT || undefined }, function (r) {
      if (!r.success) {
        say('progressMsg', 'error', seen ? 'Could not refresh. Showing what you saw last time.' : r.error);
        return;
      }
      say('progressMsg', '', '');
      if (r.subject) SUBJECT = r.subject;
      cachePut('progress:' + (SUBJECT || ''), r);
      if (!seen || !sameData(seen, r)) renderProgress(r);
    });
  }

  function renderProgress(r) {
    var t = r.totals;
    if (!t.questionsAnswered) {
      $('progressBody').innerHTML = '<div class="card"><h2>Your progress</h2>' +
        '<p>Nothing to show yet. Once you have answered some questions, this page shows which topics you are strong on and which need work.</p></div>';
      return;
    }
    var html = '<div class="card"><h2>Your progress</h2><div class="stats">' +
      '<div class="stat"><b>' + t.questionsAnswered + '</b><span>Questions</span></div>' +
      '<div class="stat"><b>' + (t.correctPct === null ? '\u2013' : t.correctPct + '%') + '</b><span>Correct</span></div>' +
      '<div class="stat"><b>' + t.homeworkDone + '</b><span>Homework</span></div>' +
      '<div class="stat"><b>' + t.practiceSessions + '</b><span>Practice</span></div>' +
      '</div></div>';

    if (r.byDomain.length) {
      html += '<div class="card"><h2>By part of the syllabus</h2>' +
        r.byDomain.map(function (d) {
          return '<div class="barrow"><div class="lbl"><span>' + esc(d.domain) +
            '</span><span>' + d.correctPct + '% of ' + d.asked + '</span></div>' +
            '<div class="meter"><span class="' + pctClass(d.correctPct) +
            '" style="width:' + d.correctPct + '%"></span></div></div>';
        }).join('') + '</div>';
    }

    if (r.weakest.length) {
      html += '<div class="card"><h2>Worth going back to</h2>' +
        r.weakest.map(function (x) {
          return '<div class="barrow"><div class="lbl"><span>' + esc(x.topic) +
            '</span><span>' + x.correctPct + '% of ' + x.asked + '</span></div>' +
            '<div class="meter"><span class="' + pctClass(x.correctPct) +
            '" style="width:' + x.correctPct + '%"></span></div></div>';
        }).join('') +
        '<button class="primary block" id="weakFromProgress" type="button" style="margin-top:6px">Practise these now</button></div>';
    }
    if (r.strongest.length) {
      html += '<div class="card"><h2>Going well</h2>' +
        r.strongest.map(function (x) {
          return '<div class="hist"><span>' + esc(x.topic) + '</span><span class="r pct ' +
            pctClass(x.correctPct) + '">' + x.correctPct + '%</span></div>';
        }).join('') + '</div>';
    }
    if (r.recent.length) {
      var label = { Scored: 'Homework', Practice: 'Practice', Mock: 'Mock test', 'Self-Check': 'Self-check' };
      html += '<div class="card"><h2>Recently</h2>' +
        r.recent.map(function (x) {
          var sc = x.score === null ? '' : x.score + '/' + x.total;
          var over = /over_time/.test(x.flags) ? ' (over time)' : '';
          return '<div class="hist"><span>' + esc(label[x.mode] || x.mode) + '</span>' +
            '<span class="r">' + esc(prettyDate(x.when)) + ' ' + sc + over + '</span></div>';
        }).join('') + '</div>';
    }
    $('progressBody').innerHTML = html;
    var btn = $('weakFromProgress');
    if (btn) btn.addEventListener('click', function () { startPractice({}, 'homework.startWeakPractice'); });
  }

  /* ---------- quiz ---------- */

  function draftKey(attemptId) { return 'lc_hw_draft_' + attemptId; }

  function startQuiz(r) {
    Q.attempt = r;
    Q.questions = r.questions;
    Q.answers = {};
    Q.i = 0;
    Q.mode = r.mode || 'Scored';
    /* An exam's attempt is its sitting. What the server saved comes first; what
       this device has that the server does not yet is laid over it. */
    if (Q.mode === 'CBT') {
      r.attemptId = r.sittingId;
      Q.answers = r.answers || {};
    }
    var saved = store('session', 'get', draftKey(r.attemptId));
    if (saved) {
      try {
        var d = JSON.parse(saved) || {};
        for (var k in d) { if (Object.prototype.hasOwnProperty.call(d, k)) Q.answers[k] = d[k]; }
      } catch (e) { /* a broken draft is ignored */ }
    }
    $('qGridBtn').classList.toggle('hidden', Q.mode !== 'CBT');
    $('qGrid').classList.add('hidden');
    if (Q.mode === 'CBT') cbtBegin(r); else cbtStop();
    say('quizMsg', '', r.late
      ? 'This is past its due date. You can still finish it, but it will not earn Spark Points.'
      : (r.round > 1 ? 'Retry — these are new questions on the topics you missed.' : ''));
    stopTimer();
    if (typeof r.secondsLeft === 'number') startTimer(r.secondsLeft);
    renderQuestion();
    show('Quiz');
  }

  /* The countdown is a convenience, not the rule. The server records when the
     paper actually started and flags one handed in over time, so closing the
     tab buys a student nothing. */
  function startTimer(seconds) {
    var endsAt = Date.now() + seconds * 1000;
    TIMER_ENDS = endsAt;
    var el = $('qTimer');
    el.classList.remove('hidden');
    var tick = function () {
      var left = Math.round((endsAt - Date.now()) / 1000);
      el.textContent = mmss(left);
      el.classList.toggle('low', left <= 300);
      if (left <= 0) {
        stopTimer();
        say('quizMsg', 'error', 'Time is up. Handing in what you have.');
        if (Q.mode === 'CBT') cbtSubmit(true); else submitQuiz(true);
      }
    };
    tick();
    TIMER = window.setInterval(tick, 1000);
  }

  var TIMER_ENDS = 0;
  function restartTimerIfDrifted(secondsLeft) {
    if (Math.abs((TIMER_ENDS - Date.now()) / 1000 - secondsLeft) > 5) { stopTimer(); startTimer(secondsLeft); }
  }

  function stopTimer() {
    if (TIMER) { window.clearInterval(TIMER); TIMER = null; }
    var el = $('qTimer');
    el.classList.add('hidden');
    el.classList.remove('low');
  }

  function renderQuestion() {
    var q = Q.questions[Q.i];
    var n = Q.questions.length;
    $('qProgress').textContent = 'Question ' + (Q.i + 1) + ' of ' + n;
    $('qTrack').style.width = Math.round(100 * (Q.i + 1) / n) + '%';
    var cbt = Q.mode === 'CBT';
    $('qPrompt').innerHTML = cbt
      ? cbtPassage(q.instruction) + '<div>' + fmtCbt(q.prompt) + '</div>' + cbtFig(q.figure)
      : (q.topic ? '<span class="topic">' + esc(q.topic) + '</span>' : '') + fmtPrompt(q.prompt) + figHtml(q);

    var picked = Q.answers[q.id] || '';
    $('qOptions').innerHTML = ['A', 'B', 'C', 'D'].filter(function (L) {
      return q.options[L] !== '' && q.options[L] != null;
    }).map(function (L) {
      return '<button class="card opt' + (picked === L ? ' picked' : '') +
        '" type="button" data-letter="' + L + '">' +
        '<span class="ltr">' + L + '</span><span>' + (cbt ? fmtCbt(q.options[L]) : esc(q.options[L])) + '</span></button>';
    }).join('');
    if (cbt) renderGrid();

    var answered = 0;
    Q.questions.forEach(function (x) { if (Q.answers[x.id]) answered++; });
    $('answeredCount').textContent = answered + '/' + n;
    $('prevBtn').disabled = Q.i === 0;
    $('nextBtn').textContent = (Q.i === n - 1) ? (cbt ? 'Hand in' : 'Finish') : 'Next';
  }

  function pick(letter) {
    Q.answers[Q.questions[Q.i].id] = letter;
    store('session', 'set', draftKey(Q.attempt.attemptId), JSON.stringify(Q.answers));
    if (Q.mode === 'CBT') {
      CBT.dirty = true;
      CBT.picks++;
      /* Every fifth answer goes straight away; otherwise within twenty seconds. */
      if (CBT.picks % 5 === 0) cbtSave(); else cbtScheduleSave(20000);
    }
    renderQuestion();
    if (Q.i < Q.questions.length - 1) {
      window.setTimeout(function () { Q.i++; renderQuestion(); }, 180);
    }
  }

  function submitQuiz(force) {
    if (Q.mode === 'CBT') { cbtSubmit(force === true); return; }
    var n = Q.questions.length, answered = 0;
    Q.questions.forEach(function (x) { if (Q.answers[x.id]) answered++; });
    var missing = n - answered;
    if (!force) {
      if (missing > 0 && !window.confirm('You have left ' + missing + ' question' +
        (missing === 1 ? '' : 's') + ' unanswered. They will be marked wrong. Hand it in anyway?')) return;
      if (missing === 0 && !window.confirm('Hand in your answers? You cannot change them afterwards.')) return;
    }
    stopTimer();

    $('nextBtn').disabled = true;
    say('quizMsg', '', 'Marking...');
    api('homework.submitAttempt', { attemptId: Q.attempt.attemptId, answers: Q.answers }, function (r) {
      $('nextBtn').disabled = false;
      if (!r.success) { say('quizMsg', 'error', r.error); return; }
      store('session', 'remove', draftKey(Q.attempt.attemptId));
      say('quizMsg', '', '');
      renderResults(r);
    });
  }

  /* ---------- exam papers ---------- */

  function startExamPaper(extra) {
    say('practiceMsg', '', 'Setting up your paper...');
    api('homework.startExam', extra || {}, function (r) {
      if (!r.success) { say('practiceMsg', 'error', r.error); say('listMsg', 'error', r.error); return; }
      say('practiceMsg', '', '');
      say('listMsg', '', '');
      startQuiz(r);
      var bits = [r.board + ' ' + r.paperLabel + '. ' + r.questions.length + ' questions in ' +
        Math.round(r.timeLimit / 60) + ' minutes.'];
      if (r.repeatsAllowed) bits.push('Some of these you have seen before — there were not enough new ones left.');
      say('quizMsg', '', bits.join(' '));
    });
  }

  function startTheoryPaper(extra) {
    say('practiceMsg', '', 'Setting up your paper...');
    api('homework.startExamTheory', extra || {}, function (r) {
      if (!r.success) { say('practiceMsg', 'error', r.error); say('listMsg', 'error', r.error); return; }
      say('practiceMsg', '', '');
      say('listMsg', '', '');
      renderTheory(r);
    });
  }

  /* The theory paper is one long page rather than one question at a time: a
     pupil writing on paper needs to see what is coming, exactly as they would
     with a printed paper in front of them. */
  function renderTheory(r) {
    THEORY = { attempt: r, questions: r.questions, label: r.paperLabel, assigned: r.assigned === true };
    $('thTitle').textContent = (r.board ? r.board + ' ' : '') + (r.subject || '') + ' — ' + r.paperLabel;
    $('thProgress').textContent = r.questions.length + ' questions · ' + r.paperMarks + ' marks · ' +
      Math.round(r.timeLimit / 60) + ' minutes';
    $('thNote').textContent = r.paperNote || '';
    $('thBody').innerHTML = r.questions.map(function (q, i) {
      return '<div class="card tq"><div class="tqHead"><b>Question ' + (i + 1) + '</b>' +
        '<span class="marks">' + esc(q.marks || '') + ' marks</span></div>' +
        '<div class="tqPrompt">' + fmtPrompt(q.prompt) + figHtml(q) + '</div></div>';
    }).join('');
    $('thFinishBtn').classList.remove('hidden');
    $('thExitBtn').classList.remove('hidden');
    say('theoryMsg', '', '');
    stopTheoryTimer();
    if (typeof r.secondsLeft === 'number') startTheoryTimer(r.secondsLeft);
    show('Theory');
  }

  /* Same arrangement as the quiz clock: a convenience, not the rule. The server
     records when the paper started and flags one handed in over time. */
  function startTheoryTimer(seconds) {
    var endsAt = Date.now() + seconds * 1000;
    var el = $('thTimer');
    el.classList.remove('hidden');
    var tick = function () {
      var left = Math.round((endsAt - Date.now()) / 1000);
      el.textContent = mmss(left);
      el.classList.toggle('low', left <= 600);
      if (left <= 0) {
        stopTheoryTimer();
        say('theoryMsg', 'error', 'Time is up. Press Finish and hand your paper in.');
      }
    };
    tick();
    THTIMER = window.setInterval(tick, 1000);
  }

  function stopTheoryTimer() {
    if (THTIMER) { window.clearInterval(THTIMER); THTIMER = null; }
    var el = $('thTimer');
    el.classList.add('hidden');
    el.classList.remove('low');
  }

  function finishTheory() {
    if (!window.confirm('Finish the paper? Your teacher marks it from the paper you hand in.')) return;
    $('thFinishBtn').disabled = true;
    say('theoryMsg', '', 'Handing in...');
    api('homework.finishExamTheory', { attemptId: THEORY.attempt.attemptId }, function (r) {
      $('thFinishBtn').disabled = false;
      if (!r.success) { say('theoryMsg', 'error', r.error); return; }
      stopTheoryTimer();
      $('thFinishBtn').classList.add('hidden');
      var mins = Math.round(r.secondsTaken / 60);
      var head = '<div class="banner ' + (r.overTime ? 'warn' : 'good') + '">' +
        (r.overTime
          ? 'Handed in after the time ran out, which is recorded with your paper. You took ' + mins + ' minutes.'
          : 'Handed in, and you took ' + mins + ' minutes.') +
        (r.assigned ? ' Give your written paper to your teacher — they mark it and enter your score.' : '') +
        '</div>';
      if (r.answers && r.answers.length) {
        $('thBody').innerHTML = head + r.answers.map(function (a, i) {
          var ex = '';
          if (a.modelAnswer) ex += '<p><b>Model answer.</b> ' + fmt(a.modelAnswer) + '</p>';
          if (a.markScheme) ex += '<p><b>Where the marks come from.</b> ' + fmt(a.markScheme) + '</p>';
          if (a.workedSolution) ex += '<p><b>How to get there.</b> ' + fmt(a.workedSolution) + '</p>';
          return '<div class="card tq"><div class="tqHead"><b>Question ' + (i + 1) + '</b>' +
            '<span class="marks">' + esc(a.marks || '') + ' marks</span></div>' +
            '<div class="tqPrompt">' + fmtPrompt(a.prompt) + figHtml(a) + '</div>' +
            (ex ? '<div class="explain">' + ex + '</div>' : '') + '</div>';
        }).join('');
        say('theoryMsg', 'ok', 'Mark your own work against these, honestly.');
      } else {
        $('thBody').innerHTML = head;
        say('theoryMsg', 'ok', 'Your teacher will mark it.');
      }
      $('thExitBtn').textContent = 'Back';
      window.scrollTo(0, 0);
    });
  }

  /* ---------- results ---------- */

  function renderResults(r) {
    LAST = r;
    $('rScore').textContent = r.score + '/' + r.total;
    $('rOf').textContent = r.grade
      ? r.percent + '%' + (r.paperLabel ? ' \u00b7 ' + r.board + ' ' + r.paperLabel : '')
      : r.percent + '% \u00b7 ' + (r.round > 1 ? 'retry ' + (r.round - 1) : 'first attempt');
    $('rGrade').classList.toggle('hidden', !r.grade);
    if (r.grade) $('rGrade').textContent = r.grade + ' \u2014 ' + r.gradeMeaning;

    var html = '';
    if (r.overTime) {
      html += '<div class="banner warn">This was handed in after the time ran out, so treat the score with that in mind.</div>';
    }
    /* Said plainly, because a grade from half an exam reads far better or worse
       than the real thing. */
    if (r.objectiveOnly && r.theoryPapers && !r.theoryPapers.length) {
      /* Literature: no written paper in the portal, so nothing is "still to
         come" here; what is missing is the set-text part, said plainly. */
      html += '<div class="banner warn">This grade covers only what the portal can set.' +
        (r.notInPortal ? ' ' + esc(capFirst(r.notInPortal)) + ' is not in the portal, so your real grade depends on it too.' : '') + '</div>';
    } else if (r.objectiveOnly) {
      var still = r.theoryPapers && r.theoryPapers.length > 1
        ? ' ' + r.theoryPapers.map(function (p) { return esc(p.label) + ' (' + p.marks + ' marks)'; }).join(' and ') +
          ' are still to come, so your real grade depends on them too.'
        : (r.theoryMarks ? ' ' + esc(r.theoryLabel || 'The theory paper') + ' is worth ' + r.theoryMarks +
          ' marks, so your real grade depends on it too.' : ' Your real grade depends on the theory paper too.');
      html += '<div class="banner warn">This grade is for the objective paper only.' + still +
        (r.notInPortal ? ' ' + esc(capFirst(r.notInPortal)) + ' is not in the portal, so it is not in this grade either.' : '') + '</div>';
    }
    /* Appended, not assigned: an over-time paper that also missed its points
       needs to say both. */
    if (r.pointsAwarded > 0) {
      html += '<div class="banner good">Well done — ' + r.pointsAwarded +
        ' Spark Point' + (r.pointsAwarded === 1 ? '' : 's') + ' added for handing this in on time.</div>';
    } else if (POINTS_NOTE[r.pointsNote]) {
      html += '<div class="banner warn">' + esc(POINTS_NOTE[r.pointsNote]) + '</div>';
    }
    $('rBanner').innerHTML = html;

    $('retryBtn').classList.toggle('hidden', !r.retryAvailable);
    if (r.retryAvailable) {
      $('retryBtn').textContent = 'Try the ' + r.retryQuestions + ' I missed';
    }
    $('backBtn').textContent = (r.mode === 'Scored' || !r.mode) ? 'Back to my homework'
      : (r.mode === 'Exam' && !r.pointsNote ? 'Back to my homework' : 'Back to Self-learning');

    /* A mock is read by section of the syllabus, not question by question. */
    var hasDomains = !!(r.byDomain && r.byDomain.length);
    $('rDomainCard').classList.toggle('hidden', !hasDomains);
    if (hasDomains) {
      $('rDomain').innerHTML = r.byDomain.map(function (d) {
        return '<div class="barrow"><div class="lbl"><span>' + esc(d.domain) +
          '</span><span>' + d.correct + '/' + d.asked + '</span></div>' +
          '<div class="meter"><span class="' + pctClass(d.pct) + '" style="width:' + d.pct + '%"></span></div></div>';
      }).join('');
    }

    var byId = {};
    Q.questions.forEach(function (q) { byId[q.id] = q; });
    var wrong = r.results.filter(function (x) { return !x.isCorrect; });
    var list = wrong.length ? wrong : r.results;
    $('rReviewHead').textContent = wrong.length ? 'Where you went wrong' : 'Worked answers';

    $('rReview').innerHTML = (wrong.length
      ? ''
      : '<p class="muted">Everything correct. The worked answers are below if you want to check your method.</p>') +
      list.map(function (x) {
        var q = byId[x.id] || { prompt: '', options: {}, topic: '' };
        var num = 0;
        r.results.forEach(function (y, i) { if (y.id === x.id) num = i + 1; });
        var opts = ['A', 'B', 'C', 'D'].filter(function (L) {
          return q.options[L] !== '' && q.options[L] != null;
        }).map(function (L) {
          var cls = (L === x.correct) ? ' right' : (L === x.given ? ' wrong' : '');
          return '<div class="card opt' + cls + '"><span class="ltr">' + L + '</span><span>' +
            esc(q.options[L]) + '</span></div>';
        }).join('');

        var ex = '';
        if (!x.isCorrect) {
          ex += x.given
            ? '<p><b>You chose ' + esc(x.given) + '.</b> ' + esc(stripLetter(x.rationaleGiven)) + '</p>'
            : '<p><b>You left this one blank.</b></p>';
        }
        ex += '<p><b>The answer is ' + esc(x.correct) + '.</b> ' + esc(stripLetter(x.rationaleCorrect)) + '</p>';
        if (x.workedSolution) ex += '<p><b>How to get there:</b> ' + esc(x.workedSolution) + '</p>';
        if (x.commonError) ex += '<p><b>Watch out for:</b> ' + esc(x.commonError) + '</p>';

        return '<div class="review"><div class="q"><span class="n">Question ' + num + '</span><br>' +
          fmtPrompt(q.prompt) + figHtml(q) + '</div>' + opts + '<div class="explain">' + ex + '</div></div>';
      }).join('');

    show('Results');
  }

  /* The bank stores each rationale prefixed with its own letter ("C: Correct.
     ..."). The letter is already shown beside the option, so drop it here. */
  function stripLetter(text) {
    return String(text == null ? '' : text).replace(/^\s*[A-D]\s*:\s*/, '');
  }

  function doRetry() {
    $('retryBtn').disabled = true;
    api('homework.startRetry', { attemptId: LAST.attemptId }, function (r) {
      $('retryBtn').disabled = false;
      if (!r.success) { say('listMsg', 'error', r.error); show('List'); return; }
      startQuiz(r);
      if (r.fewerThanMissed) {
        say('quizMsg', '', 'There were fewer new questions left than you missed, so this retry is shorter.');
      }
    });
  }

  /* ---------- self check ---------- */

  function startSelf(r) {
    SELF.attempt = r;
    SELF.questions = r.questions;
    SELF.i = 0;
    say('selfMsg', '', '');
    renderSelf();
    show('Self');
  }

  function renderSelf() {
    var q = SELF.questions[SELF.i], n = SELF.questions.length;
    $('sProgress').textContent = 'Question ' + (SELF.i + 1) + ' of ' + n;
    $('sTrack').style.width = Math.round(100 * (SELF.i + 1) / n) + '%';
    $('sPrompt').innerHTML = (q.topic ? '<span class="topic">' + esc(q.topic) + '</span>' : '') + fmtPrompt(q.prompt) + figHtml(q);
    $('sAnswer').classList.add('hidden');
    $('sAnswer').innerHTML = '';
    $('sRate').classList.add('hidden');
    $('revealBtn').classList.remove('hidden');
    $('revealBtn').disabled = false;
  }

  function reveal() {
    var q = SELF.questions[SELF.i];
    $('revealBtn').disabled = true;
    api('homework.revealSelfCheck', {
      attemptId: SELF.attempt.attemptId, questionId: q.id, rating: ''
    }, function (r) {
      if (!r.success) { say('selfMsg', 'error', r.error); $('revealBtn').disabled = false; return; }
      /* Geography's written tasks come with a mark scheme and no model answer;
         an empty "Model answer" heading would read as something missing. */
      var html = '<div class="explain">' +
        (r.modelAnswer ? '<p><b>Model answer</b></p><p>' + esc(r.modelAnswer) + '</p>' : '');
      if (r.workedSolution) html += '<p><b>Working</b></p><p>' + esc(r.workedSolution) + '</p>';
      if (r.markScheme) html += '<p><b>How marks are given</b></p><p>' + esc(r.markScheme) + '</p>';
      if (r.commonError) html += '<p><b>Watch out for:</b> ' + esc(r.commonError) + '</p>';
      html += '</div>';
      $('sAnswer').innerHTML = html;
      $('sAnswer').classList.remove('hidden');
      $('revealBtn').classList.add('hidden');
      $('sRate').classList.remove('hidden');
    });
  }

  function rate(value) {
    var q = SELF.questions[SELF.i];
    api('homework.revealSelfCheck', {
      attemptId: SELF.attempt.attemptId, questionId: q.id, rating: value
    }, function (r) {
      if (!r.success) { say('selfMsg', 'error', r.error); return; }
      if (SELF.i < SELF.questions.length - 1) { SELF.i++; renderSelf(); return; }
      refreshList('Self-check finished. Nothing to hand in — it is not marked.');
    });
  }

  /* ---------- wiring ---------- */

  document.addEventListener('DOMContentLoaded', function () {
    $('signInBtn').addEventListener('click', signIn);
    $('scode').addEventListener('keydown', function (e) { if (e.key === 'Enter') signIn(); });
    $('semail').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('scode').focus(); });
    $('signOut').addEventListener('click', signOut);

    $('cbtRows').addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-cbt]') : null;
      if (b) openCbt(b.getAttribute('data-cbt'));
    });
    $('cbtStartBtn').addEventListener('click', startCbt);
    $('cbtCode').addEventListener('keydown', function (e) { if (e.key === 'Enter') startCbt(); });
    $('cbtBackBtn').addEventListener('click', function () { refreshList(); });
    $('cbtDoneBtn').addEventListener('click', function () { refreshList(); });
    $('qGridBtn').addEventListener('click', function () {
      $('qGrid').classList.toggle('hidden');
      $('qGridBtn').textContent = $('qGrid').classList.contains('hidden') ? 'See all questions' : 'Hide the list';
      renderGrid();
    });
    $('qGrid').addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-i]') : null;
      if (!b) return;
      Q.i = Number(b.getAttribute('data-i'));
      $('qGrid').classList.add('hidden');
      $('qGridBtn').textContent = 'See all questions';
      renderQuestion();
    });

    $('listRows').addEventListener('click', function (e) {
      /* An exam card holds a button per paper; everything else is one button. */
      var paper = e.target.closest ? e.target.closest('.paper') : null;
      if (paper) {
        var id = paper.getAttribute('data-id');
        var which = paper.getAttribute('data-paper');
        if (which === 'theory' || which === 'theory2') startTheoryPaper({ assignmentId: id, paper: which });
        else startExamPaper({ assignmentId: id });
        return;
      }
      var btn = e.target.closest ? e.target.closest('button.hw') : null;
      if (btn) openAssignment(btn);
    });

    /* Wired once, here. It used to be wired inside renderProgress, so on a fresh
       page the subject picker did nothing until the Progress tab had been drawn,
       and each visit to Progress added another copy of the handler. */
    if ($('subject')) $('subject').addEventListener('change', function () {
      SUBJECT = $('subject').value;
      BOARD = '';
      openPractice();
    });
    $('examBoard').addEventListener('change', function () {
      BOARD = $('examBoard').value;
      paintExamNotes();
    });
    $('examObjBtn').addEventListener('click', function () {
      if (!window.confirm('An exam paper is timed and should be done in one sitting. Start now?')) return;
      startExamPaper({ board: BOARD, subject: SUBJECT || undefined });
    });
    $('examTheoryBtn').addEventListener('click', function () {
      if (!window.confirm('Get paper and a pen first \u2014 you write your answers by hand. Start the clock now?')) return;
      startTheoryPaper({ board: BOARD, subject: SUBJECT || undefined });
    });
    $('examTheory2Btn').addEventListener('click', function () {
      if (!window.confirm('Get paper and a pen first \u2014 you write your answers by hand. Start the clock now?')) return;
      startTheoryPaper({ board: BOARD, subject: SUBJECT || undefined, paper: 'theory2' });
    });
    $('thFinishBtn').addEventListener('click', finishTheory);
    $('thPrintBtn').addEventListener('click', function () { window.print(); });
    $('thExitBtn').addEventListener('click', function () {
      stopTheoryTimer();
      if (THEORY.assigned) refreshList(); else openPractice();
    });

    $('qOptions').addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('.opt') : null;
      if (btn) pick(btn.getAttribute('data-letter'));
    });
    $('prevBtn').addEventListener('click', function () {
      if (Q.i > 0) { Q.i--; renderQuestion(); }
    });
    $('nextBtn').addEventListener('click', function () {
      if (Q.i < Q.questions.length - 1) { Q.i++; renderQuestion(); } else submitQuiz();
    });

    $('retryBtn').addEventListener('click', doRetry);
    $('backBtn').addEventListener('click', function () {
      if (LAST && LAST.mode && LAST.mode !== 'Scored') openPractice(); else refreshList();
    });

    $('tabs').addEventListener('click', function (e) {
      var t = e.target.getAttribute && e.target.getAttribute('data-tab');
      if (!t || t === TAB) return;
      if (t === 'List') refreshList();
      else if (t === 'Practice') openPractice();
      else openProgress();
    });

    $('weakBtn').addEventListener('click', function () {
      startPractice({}, 'homework.startWeakPractice');
    });
    $('mockBtn').addEventListener('click', function () {
      if (!window.confirm('A mock test is timed and should be done in one sitting. Start now?')) return;
      startPractice({}, 'homework.startMock');
    });
    $('domainRows').addEventListener('click', function (e) {
      var head = e.target.closest ? e.target.closest('.head') : null;
      if (head) {
        $('dom' + head.getAttribute('data-domain')).classList.toggle('hidden');
        return;
      }
      var topic = e.target.closest ? e.target.closest('[data-outcomes]') : null;
      if (topic) {
        startPractice({ outcomeIds: topic.getAttribute('data-outcomes').split(',') }, 'homework.startPractice');
      }
    });
    $('revealBtn').addEventListener('click', reveal);
    $('selfExit').addEventListener('click', function () { refreshList(); });
    $('sRate').addEventListener('click', function (e) {
      var v = e.target.getAttribute && e.target.getAttribute('data-rate');
      if (v) rate(v);
    });

    /* A link from the access email looks like ?email=...&code=... — sign in with
       it, then strip it from the address bar so the code is not left visible in
       history or in a bookmark. Same shape as the staff portals. */
    var linkId = queryParam('email'), linkCode = queryParam('code');
    if (linkId && linkCode) {
      if (window.history && history.replaceState) {
        history.replaceState({}, document.title, location.pathname);
      }
      autoSignIn(linkId, linkCode, false);
      return;
    }

    /* Wake the school server while the pupil is still typing. */
    if (!store('local', 'get', 'lc_hw_id') && !store('session', 'get', 'lc_hw_id')) {
      api('homework.ping', null, function () {});
    }

    var savedId = store('local', 'get', 'lc_hw_id') || store('session', 'get', 'lc_hw_id');
    var savedCode = store('local', 'get', 'lc_hw_code') || store('session', 'get', 'lc_hw_code');
    if (savedId && savedCode) {
      $('remember').checked = !!store('local', 'get', 'lc_hw_id');
      autoSignIn(savedId, savedCode, true);
    }
  });
})();
