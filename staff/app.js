/* Learn City Homework — staff portal.
   Same structure as the Results and Appraisal portals: one /exec endpoint, an
   action prefix, staff email + code verified server-side, tabs gated by what
   the account is allowed to do.

   SETUP: paste the deployed /exec URL into ENDPOINT below — the same URL Spark
   Points, Results and Appraisal already use. */
'use strict';

function fatal(message) {
  var bar = document.getElementById('fatal');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'fatal';
    (document.body || document.documentElement).appendChild(bar);
  }
  bar.textContent = 'Homework staff portal problem — report this line to Head of IT:\n' + message;
}
window.addEventListener('error', function (e) {
  fatal((e.message || 'Unknown error') + '  [' + (e.filename || '?').split('/').pop() + ' line ' + (e.lineno || '?') + ']');
});

/* The same /exec URL Spark Points, Results and Appraisal all use. Re-deploying
   with Manage deployments > Edit > New version keeps it; "New deployment" would
   mint a new one and every portal would need updating. */
const ENDPOINT = 'https://script.google.com/macros/s/AKfycbxahzgarriiZeHw-RCWr8PivATnm1ajQa3cUcadNyyj0eNYdUFT4zbt8_yqxQSxSBqW/exec';
const ACTION_PREFIX = 'homework.';
const STORE_EMAIL = 'LC_HOMEWORK_EMAIL';
const STORE_CODE = 'LC_HOMEWORK_CODE';

const $ = function (id) { return document.getElementById(id); };

let state = { email: '', code: '', staff: null, topics: [], assignments: [], tab: 'assignments',
  category: '', subject: '', subjects: [], examBoards: [], examSubjects: [], report: null,
  cbt: { enabled: false, papers: [], paper: null, report: null, current: '' } };

/* One subject at a time, everywhere topics are listed. A bank with one subject
   behaves exactly as before, because the filter then matches everything. */
function subjectTopics() {
  if (!state.subject) return state.topics;
  return state.topics.filter(function (t) { return (t.subject || state.subject) === state.subject; });
}

function call(action, extra) {
  /* "Is this a URL", not "is this script.google.com", so the portal can also be
     pointed at a local stub for testing. */
  if (!/^https?:\/\//.test(ENDPOINT)) {
    return Promise.resolve({ success: false, error: 'This page is not connected: ENDPOINT in app.js is not a URL.' });
  }
  const payload = Object.assign({ action: ACTION_PREFIX + action, email: state.email, code: state.code }, extra || {});
  return fetch(ENDPOINT, {
    method: 'POST', mode: 'cors',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
    body: new URLSearchParams({ data: JSON.stringify(payload) })
  }).then(function (r) { return r.json(); });
}

/* ---------- helpers ---------- */

function esc(s) {
  return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
function msg(id, cls, text) {
  const el = $(id);
  if (!el) return;
  el.className = 'msg' + (cls ? ' ' + cls : '');
  el.textContent = text || '';
}
function options(list, selected, blank) {
  return (blank !== undefined ? '<option value="">' + esc(blank) + '</option>' : '') +
    list.map(function (o) {
      const v = Array.isArray(o) ? o[0] : o, l = Array.isArray(o) ? o[1] : o;
      return '<option value="' + esc(v) + '"' + (String(v) === String(selected) ? ' selected' : '') + '>' + esc(l) + '</option>';
    }).join('');
}
function pctClass(p) {
  if (p === null || p === undefined) return 'none';
  if (p < 50) return 'weak';
  if (p < 75) return 'mid';
  return 'strong';
}
function pct(p) {
  return p === null || p === undefined ? '<span class="pct none">–</span>'
    : '<span class="pct ' + pctClass(p) + '">' + p + '%</span>';
}
/* For a "got wrong" column the scale runs the other way: a high number is the
   bad one. Without this, 0% wrong came out red. */
function pctWrong(p) {
  if (p === null || p === undefined) return '<span class="pct none">–</span>';
  const cls = p >= 50 ? 'weak' : p >= 25 ? 'mid' : 'strong';
  return '<span class="pct ' + cls + '">' + p + '%</span>';
}
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function prettyDate(ymd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(ymd || ''));
  if (!m) return String(ymd || '');
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0);
  return DAYS[d.getDay()] + ' ' + d.getDate() + ' ' + MONTHS[d.getMonth()];
}
function todayPlus(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

/* Topics come back one row per learning outcome. Teachers think in topics, so
   they are grouped the same way the pupil's practice menu groups them, and a
   checked topic means every outcome inside it. */
function groupTopics(topics) {
  const byDomain = {};
  topics.forEach(function (t) {
    const d = t.domain || 'Other';
    if (!byDomain[d]) byDomain[d] = {};
    const key = t.topic || t.outcomeId;
    if (!byDomain[d][key]) {
      byDomain[d][key] = { topic: key, domain: d, outcomeIds: [], live: 0, reviewed: 0, liveTheory: 0, years: [] };
    }
    const slot = byDomain[d][key];
    slot.outcomeIds.push(t.outcomeId);
    /* A topic can span two classes, and one outcome can too — a junior-secondary
       foundation tagged "JSS 3, SSS 1" is taught in JSS 3 and revised in SSS 1,
       so it should be offered under both. Keep every level, not the first seen. */
    String(t.yearLevel || '').split(',').forEach(function (y) {
      var v = y.trim();
      if (v && slot.years.indexOf(v) < 0) slot.years.push(v);
    });
    slot.live += t.liveMcq || 0;
    slot.reviewed += t.reviewedMcq || 0;
    slot.liveTheory += t.liveTheory || 0;
  });
  return Object.keys(byDomain).sort().map(function (d) {
    return {
      domain: d,
      topics: Object.keys(byDomain[d]).sort().map(function (k) {
        byDomain[d][k].years.sort();
        return byDomain[d][k];
      })
    };
  });
}

/* Shown only once the bank holds two subjects; with one it would be a dropdown
   that can only say what it already says. */
function renderSubjectBars() {
  ['pickSubject', 'bankSubject'].forEach(function (id) {
    const sel = $(id), bar = $(id + 'Bar');
    if (!sel || !bar) return;
    if (state.subjects.length < 2) { bar.classList.add('hidden'); return; }
    if (sel.options.length !== state.subjects.length) {
      sel.innerHTML = state.subjects.map(function (s) {
        return '<option value="' + esc(s) + '">' + esc(s) + '</option>';
      }).join('');
    }
    sel.value = state.subject;
    bar.classList.remove('hidden');
  });
}

/* Changing subject changes which topics exist, so the year filter has to be
   rebuilt from scratch rather than kept from the previous subject. */
function changeSubject(value) {
  state.subject = value;
  ['pickYear', 'bankYear'].forEach(function (id) {
    const sel = $(id);
    if (sel) { sel.innerHTML = '<option value="">any</option>'; }
  });
  renderSubjectBars();
  fillYearFilter('pickYear');
  fillYearFilter('bankYear');
  renderNewTopicPicker();
  if (state.staff && state.staff.canManageUsers) { renderBankPicker(); renderBankExplain(); }
}

/* The year filter hides topics taught in other classes. It never unticks
   anything, so a topic chosen before the filter was set still counts. */
function yearFilter(selectId) {
  const want = $(selectId) ? $(selectId).value : '';
  return function (t) { return !want || t.years.indexOf(want) >= 0; };
}

function fillYearFilter(selectId) {
  const years = [];
  subjectTopics().forEach(function (t) {
    String(t.yearLevel || '').split(',').forEach(function (y) {
      const v = y.trim();
      if (v && years.indexOf(v) < 0) years.push(v);
    });
  });
  years.sort();
  const sel = $(selectId);
  if (!sel || sel.options.length > 1) return;
  years.forEach(function (y) {
    const o = document.createElement('option');
    o.value = y; o.textContent = y;
    sel.appendChild(o);
  });
}

function renderPicker(elId, countId, filterFn, labelFn) {
  const groups = groupTopics(subjectTopics());
  let html = '';
  groups.forEach(function (g) {
    const rows = g.topics.filter(filterFn);
    if (!rows.length) return;
    html += '<div class="dom"><div class="domName">' + esc(g.domain) + '</div>' +
      rows.map(function (t) {
        const info = labelFn(t);
        const yr = t.years.length ? '<span class="yr">' + esc(t.years.join(', ')) + '</span>' : '';
        return '<label class="' + (info.dim ? 'dim' : '') + '">' +
          '<input type="checkbox" value="' + esc(t.outcomeIds.join(',')) + '"' + (info.disabled ? ' disabled' : '') + '>' +
          '<span class="tName">' + esc(t.topic) + '</span>' + yr +
          (info.preview ? '<button type="button" class="linkBtn preview" data-outcomes="' + esc(t.outcomeIds.join(',')) +
            '" data-name="' + esc(t.topic) + '">Preview</button>' : '') +
          '<span class="avail">' + info.note + '</span></label>';
      }).join('') + '</div>';
  });
  $(elId).innerHTML = html || '<p class="muted" style="margin:6px 0">' +
    (elId === 'topicPicker'
      ? 'No questions have been released yet. Ask the Head of IT to release some topics in the Question Bank tab.'
      : 'Nothing to show.') + '</p>';
  updateCount(elId, countId);
}

function chosenOutcomes(elId) {
  const out = [];
  $(elId).querySelectorAll('input:checked').forEach(function (b) {
    b.value.split(',').forEach(function (o) { if (o) out.push(o); });
  });
  return out;
}
function chosenTopicCount(elId) { return $(elId).querySelectorAll('input:checked').length; }

function updateCount(elId, countId) {
  const n = chosenTopicCount(elId);
  $(countId).textContent = n ? n + (n === 1 ? ' topic chosen' : ' topics chosen') : 'none chosen';
}

/* ---------- sign in ---------- */

function trySignIn(email, code) {
  state.email = String(email).trim().toLowerCase();
  state.code = String(code).trim();
  $('signInBtn').disabled = true;
  $('signInError').textContent = 'Checking...';
  call('teacherBootstrap').then(function (r) {
    $('signInBtn').disabled = false;
    if (!r || !r.success) { $('signInError').textContent = (r && r.error) || 'Sign in failed.'; return; }
    $('signInError').textContent = '';
    $('staffCode').value = '';
    try {
      const keep = $('rememberMeToggle').checked ? localStorage : sessionStorage;
      const drop = keep === localStorage ? sessionStorage : localStorage;
      keep.setItem(STORE_EMAIL, state.email); keep.setItem(STORE_CODE, state.code);
      drop.removeItem(STORE_EMAIL); drop.removeItem(STORE_CODE);
    } catch (e) {}
    applyBootstrap(r);
    $('signInScreen').classList.add('hidden');
    $('mainScreen').classList.remove('hidden');
    $('refreshBtn').classList.remove('hidden');
    $('signOutBtn').classList.remove('hidden');
  }).catch(function () {
    $('signInBtn').disabled = false;
    $('signInError').textContent = 'Could not reach the server. Check your connection and try again.';
  });
}

function signOut() {
  try { [localStorage, sessionStorage].forEach(function (s) { s.removeItem(STORE_EMAIL); s.removeItem(STORE_CODE); }); } catch (e) {}
  location.reload();
}

function applyBootstrap(r) {
  state.staff = r.staff;
  state.topics = r.topics || [];
  state.assignments = r.assignments || [];
  state.category = r.achievementCategory || '';
  state.subjects = r.subjects || [];
  if (!state.subject || state.subjects.indexOf(state.subject) < 0) {
    state.subject = state.subjects[0] || r.defaultSubject || '';
  }
  renderSubjectBars();

  $('who').textContent = r.staff.name + ' · ' + r.staff.role +
    ' · ' + (r.staff.classes.length ? r.staff.classes.join(', ') : 'no classes assigned');
  /* Releasing questions and issuing codes are deliberate admin actions — a
     second pair of eyes on the bank before anything reaches a pupil — so a
     class teacher is not shown those tabs at all, rather than shown them and
     then refused. */
  /* The usage page is for the school leadership, by role — the server sends the
     verdict rather than the portal working it out, so the list lives in one
     place. A Section Head would see colleagues outside their section, which is
     a different conversation from the one that page is for, so it is not shown
     rather than shown and then refused. */
  $('usageCard').classList.toggle('hidden', !r.staff.canSeeUsage);
  if (r.staff.canSeeUsage && !$('usageTo').value) {
    $('usageTo').value = todayPlus(0);
    $('usageFrom').value = todayPlus(-90);
  }

  /* The Bursar is on that list and has no class access at all, by design. With
     no classes there is nothing to set homework for and nothing to report on,
     so the class-scoped parts are hidden rather than left as empty dropdowns
     that look broken. This catches a misconfigured teacher too, who equally
     cannot do anything with an empty class list. */
  const noClasses = !r.staff.classes.length;
  $('tab-assignments').classList.toggle('hidden', noClasses || state.tab !== 'assignments');
  document.querySelector('.tabs button[data-tab="assignments"]').classList.toggle('hidden', noClasses);
  $('classReportCard').classList.toggle('hidden', noClasses);
  $('practiceReportCard').classList.toggle('hidden', noClasses);
  $('noClassesNote').classList.toggle('hidden', !noClasses);
  if (noClasses && state.tab === 'assignments') showTab('reports');
  $('studentsTabBtn').classList.toggle('hidden', !r.staff.canManageUsers);
  /* Shown only to someone with an exam to check, schedule or invigilate; the
     server works that out, so the rule lives in one place. */
  state.cbt.enabled = !!(r.cbt && r.cbt.enabled);
  $('cbtTabBtn').classList.toggle('hidden', !state.cbt.enabled);
  if (!state.cbt.enabled && state.tab === 'cbt') showTab('assignments');
  $('bankTabBtn').classList.toggle('hidden', !r.staff.canManageUsers);
  if (!r.staff.canManageUsers && (state.tab === 'bank' || state.tab === 'students')) showTab('assignments');

  /* Rebuilding the dropdowns must not throw away what the teacher had chosen —
     they often set two or three pieces of homework for the same class in a row,
     and the list is refreshed after every save. */
  const classes = r.staff.classes;
  ['newClass', 'pracClass', 'codeClass'].forEach(function (id) {
    const had = $(id).value;
    const keep = classes.indexOf(had) !== -1 ? had : (classes.length === 1 ? classes[0] : '');
    $(id).innerHTML = options(classes, keep, classes.length === 1 ? undefined : 'Choose a class...');
  });
  if (!$('newDue').value) $('newDue').value = todayPlus(7);

  $('pointsNote').textContent = state.category
    ? 'How much it is worth is set once in the ACHIEVEMENT LIBRARY, under "' + state.category + '".'
    : '';

  state.examBoards = r.examBoards || [];
  state.examSubjects = r.examSubjects || [];
  fillExamPickers();
  renderAssignments();
  renderNewTopicPicker();
  fillYearFilter('pickYear');
  fillYearFilter('bankYear');
  if (r.staff.canManageUsers) { renderBankPicker(); renderBankExplain(); }
}

function reload(after) {
  return call('teacherBootstrap').then(function (r) {
    if (!r || !r.success) { msg('listMsg', 'error', (r && r.error) || 'Could not reload.'); return; }
    applyBootstrap(r);
    if (after) after();
  });
}

/* ---------- preview a topic's questions ----------
   Read-only, and only what pupils could actually be given (Live). Staff see the
   key; pupils never do until after they have answered. */

let preview = { outcomes: [], name: '', shown: 0, total: 0 };

function openPreview(outcomes, name) {
  preview = { outcomes: outcomes, name: name, shown: 0, total: 0 };
  $('previewTitle').textContent = 'Preview: ' + name;
  $('previewBody').innerHTML = '';
  $('previewNote').textContent = 'Loading...';
  $('previewMore').classList.add('hidden');
  $('previewBox').classList.remove('hidden');
  $('previewBox').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  loadPreview();
}

function loadPreview() {
  call('previewTopic', { outcomeIds: preview.outcomes, offset: preview.shown, limit: 10 }).then(function (r) {
    if (!r || !r.success) { $('previewNote').textContent = (r && r.error) || 'Could not load the preview.'; return; }
    preview.total = r.total;
    $('previewBody').insertAdjacentHTML('beforeend', r.questions.map(function (q, i) {
      return renderPreviewQuestion(q, preview.shown + i + 1);
    }).join(''));
    if (r.theory && r.theory.length) {
      $('previewBody').insertAdjacentHTML('beforeend',
        '<h3>Written tasks (' + r.theoryTotal + ' live' + (r.theoryTotal > r.theory.length ? ', first ' + r.theory.length + ' shown' : '') + ')</h3>' +
        r.theory.map(function (t) {
          return '<div class="pq"><div class="pqHead"><span class="chip">' + esc(t.marks || '') + ' marks</span> <span class="muted">' + esc(t.id) + '</span></div>' +
            '<div class="pqPrompt">' + fmtText(t.prompt) + figImg(t.figure) + '</div>' +
            (t.modelAnswer ? '<div class="pqKey"><b>Model answer.</b> ' + fmtText(t.modelAnswer) + '</div>' : '') + '</div>';
        }).join(''));
    }
    preview.shown += r.questions.length;
    $('previewNote').textContent = r.total
      ? 'Showing ' + preview.shown + ' of ' + r.total + ' live questions. A homework gives each pupil a random selection from these. The correct answer is marked for you; pupils never see it before they answer.'
      : 'This topic has no live questions yet.';
    $('previewMore').classList.toggle('hidden', preview.shown >= preview.total);
  }).catch(function () { $('previewNote').textContent = 'Could not reach the school server.'; });
}

/* Question text may carry **bold** and line breaks; escape first, then format. */
function fmtText(v) { return esc(v).replace(/\*\*([^*\n]+?)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>'); }

function figImg(id) {
  return /^[A-Za-z0-9_-]{1,80}$/.test(id || '')
    ? '<img class="fig" src="../figures/' + id + '.svg" alt="Diagram for this question">' : '';
}

function renderPreviewQuestion(q, n) {
  const opts = ['A', 'B', 'C', 'D'].map(function (L) {
    return '<div class="pqOpt' + (q.correct === L ? ' right' : '') + '"><span class="ltr">' + L + '</span><span>' +
      fmtText(q.options[L]) + '</span>' + (q.correct === L ? '<span class="tick">Correct</span>' : '') + '</div>';
  }).join('');
  return '<div class="pq"><div class="pqHead"><b>' + n + '.</b> <span class="chip">' + esc(q.difficulty || 'Mixed') +
    '</span> <span class="muted">' + esc(q.id) + '</span></div><div class="pqPrompt">' + fmtText(q.prompt) +
    figImg(q.figure) + '</div>' + opts + '</div>';
}

/* ---------- assignments ---------- */

function renderNewTopicPicker() {
  const scored = $('newMode').value === 'Scored';
  const onlyReady = $('pickOnlyReady').checked;
  const inYear = yearFilter('pickYear');
  renderPicker('topicPicker', 'pickCount',
    function (t) {
      if (!inYear(t)) return false;
      const n = scored ? t.live : t.liveTheory;
      return onlyReady ? n > 0 : true;
    },
    function (t) {
      const n = scored ? t.live : t.liveTheory;
      return {
        dim: n === 0, disabled: n === 0, preview: n > 0,
        note: n > 0 ? n + ' ready' : (t.reviewed > 0 ? t.reviewed + ' waiting to be released' : 'none yet')
      };
    });
}

function renderAssignments() {
  const body = $('assignmentRows');
  if (!state.assignments.length) {
    body.innerHTML = '<tr><td colspan="9" class="muted">Nothing set yet.</td></tr>';
    return;
  }
  const names = {};
  state.topics.forEach(function (t) { names[t.outcomeId] = t.topic; });
  body.innerHTML = state.assignments.map(function (a) {
    const topics = [];
    a.outcomeIds.forEach(function (o) {
      const n = names[o] || o;
      if (topics.indexOf(n) === -1) topics.push(n);
    });
    const next = a.status === 'Draft' ? 'Published' : a.status === 'Published' ? 'Closed' : '';
    const label = a.status === 'Draft' ? 'Publish' : a.status === 'Published' ? 'Close' : '';
    return '<tr><td>' + esc(a.assignmentId) + '</td><td>' + esc(a.className) + '</td>' +
      '<td>' + (a.mode === 'Self-Check' ? 'Self-check' : a.mode === 'Exam' ? 'Exam' : 'Scored') + '</td>' +
      '<td>' + (a.mode === 'Exam'
        ? esc((a.board || '') + ' ' + (a.subject || '') + ' \u2014 whole syllabus')
        : esc(topics.join(', '))) + '</td><td>' + a.count + '</td>' +
      '<td>' + esc(prettyDate(a.due)) + '</td>' +
      '<td><span class="chip ' + esc(a.status) + '">' + esc(a.status) + '</span></td>' +
      '<td>' + esc(a.teacher) + '</td>' +
      '<td>' + (next ? '<button class="small" data-act="status" data-id="' + esc(a.assignmentId) +
        '" data-next="' + next + '">' + label + '</button>' : '') + '</td></tr>';
  }).join('');
}

function createAssignment(publish) {
  const className = $('newClass').value;
  const outcomeIds = chosenOutcomes('topicPicker');
  const count = Number($('newCount').value);
  const due = $('newDue').value;
  const mode = $('newMode').value;
  const isExam = mode === 'Exam';

  if (!className) { msg('createMsg', 'error', 'Choose a class.'); return; }
  if (!due) { msg('createMsg', 'error', 'Set a due date.'); return; }
  if (!isExam && !outcomeIds.length) { msg('createMsg', 'error', 'Tick at least one topic.'); return; }
  if (!isExam && !(count > 0)) { msg('createMsg', 'error', 'Set how many questions.'); return; }

  const body = isExam
    ? { className: className, mode: 'Exam', due: due, publish: publish,
        board: $('examBoard').value, subject: $('examSubject').value,
        awardPoints: $('newPoints').checked }
    : { className: className, outcomeIds: outcomeIds, mode: mode, count: count, due: due,
        publish: publish, awardPoints: mode === 'Scored' && $('newPoints').checked };

  const btn = publish ? $('createPublishBtn') : $('createDraftBtn');
  btn.disabled = true;
  msg('createMsg', '', publish ? 'Creating and publishing...' : 'Saving...');
  call('createAssignment', body).then(function (r) {
    btn.disabled = false;
    if (!r || !r.success) { msg('createMsg', 'error', (r && r.error) || 'Could not create it.'); return; }
    msg('createMsg', 'ok', r.assignmentId + ' ' +
      (publish ? 'is published — pupils in ' + className + ' will see it now.' : 'saved as a draft. Publish it when you are ready.') +
      notifyNote(r));
    $('topicPicker').querySelectorAll('input:checked').forEach(function (b) { b.checked = false; });
    updateCount('topicPicker', 'pickCount');
    reload();
  }).catch(function () {
    btn.disabled = false;
    msg('createMsg', 'error', 'Could not reach the server. Nothing was created.');
  });
}

/* ---------- exam papers ----------
   An exam is set by board and subject. The blueprint below shows the shape of
   the paper the class will sit, so a Head of Department can check the weighting
   before anyone sits it. */

function fillExamPickers() {
  const fill = function (id, values) {
    const sel = $(id);
    if (!sel || sel.options.length === values.length) return;
    sel.innerHTML = values.map(function (v) {
      return '<option value="' + esc(v) + '">' + esc(v) + '</option>';
    }).join('');
  };
  fill('examBoard', state.examBoards);
  const subs = state.examSubjects.length ? state.examSubjects
    : (state.subjects.length ? state.subjects : ['Mathematics']);
  fill('examSubject', subs);
  /* Start on the subject the teacher is already working in, not whichever comes
     first alphabetically. */
  const want = subs.indexOf(state.subject) >= 0 ? state.subject : subs[0];
  if (want) $('examSubject').value = want;
}

function examMode() { return $('newMode').value === 'Exam'; }

function toggleExamSetup() {
  const on = examMode();
  msg('createMsg', '', '');
  $('examSetup').classList.toggle('hidden', !on);
  $('topicSetup').classList.toggle('hidden', on);
  $('newCount').closest('div').classList.toggle('hidden', on);
  $('newPointsWrap').classList.toggle('hidden', $('newMode').value === 'Self-Check');
  if (on) loadExamBlueprint();
}

function loadExamBlueprint() {
  const board = $('examBoard').value, subject = $('examSubject').value;
  if (!board || !subject) return;
  msg('examMsg', '', 'Working out the paper...');
  $('examBlueprint').innerHTML = '';
  call('examPreview', { board: board, subject: subject }).then(function (r) {
    if (!r || !r.success) { msg('examMsg', 'error', (r && r.error) || 'Could not load the paper.'); return; }
    msg('examMsg', r.objective.ready ? '' : 'warn',
      r.objective.ready ? '' : 'Not enough has been released for a full paper yet. Release more topics in the Question Bank first.');
    $('examBlueprint').innerHTML = blueprintHtml(r);
  }).catch(function () { msg('examMsg', 'error', 'Could not reach the server.'); });
}

function blueprintHtml(r) {
  const o = r.objective, t = r.theory, t2 = r.theory2;
  const writtenStats = function (w) {
    return w ? '<div class="stat"><b>' + w.questions + '</b><span>' + esc(w.label) + ' questions</span></div>' +
      '<div class="stat"><b>' + w.minutes + '</b><span>' + esc(w.label) + ' minutes</span></div>' +
      '<div class="stat"><b>' + w.marks + '</b><span>' + esc(w.label) + ' marks</span></div>' : '';
  };
  let html = '<div class="stats">' +
    '<div class="stat"><b>' + o.questions + '</b><span>' + esc(o.label) + ' questions</span></div>' +
    '<div class="stat"><b>' + o.minutes + '</b><span>minutes</span></div>' +
    '<div class="stat"><b>' + o.marks + '</b><span>marks</span></div>' +
    writtenStats(t) + writtenStats(t2) +
    '</div>';
  /* Literature: the portal can set none of the written papers, so the grade is
     this paper's own and nothing is typed in afterwards. */
  html += !t
    ? '<p class="muted">The paper is marked by the portal and its grade appears in the class report straight away. There is no written paper in the portal for this subject.</p>'
    : t2
    ? '<p class="muted">The objective paper is marked by the portal. ' + esc(t.label) + ' and ' + esc(t2.label) +
      ' are each shown on the clock, written on paper and handed to you; type both marks into the class report afterwards and the portal shows a combined grade.</p>'
    : '<p class="muted">The objective paper is marked by the portal. The theory paper is shown on the clock, written on paper and handed to you; type the mark into the class report afterwards and the portal shows a combined grade.</p>';
  /* Said before the exam is set, not only on the report, so nobody reads the
     combined grade as the whole Physics result. */
  if (o.notInPortal) html += '<p class="muted"><b>Not in the portal:</b> ' + esc(o.notInPortal) +
    (t ? '. The combined grade leaves it out.</p>' : '. The grade leaves it out.</p>');
  html += '<h3>How ' + esc(o.label) + ' is made up</h3>' +
    /* Biology's parts carry set weights rather than outcome counts, and the
       Topics column would otherwise read as the reason for the split. */
    '<p class="muted">' + (o.weighting === 'set'
      ? 'Each part of the syllabus carries a set share of the paper, agreed for this subject, not one based on how many outcomes it has.'
      : 'Weighted by the number of learning outcomes each part of the syllabus has.') +
    ' Every pupil gets a different draw to this same shape.</p>' +
    '<div class="tableWrap"><table><thead><tr><th>Part of the syllabus</th><th>Topics</th>' +
    '<th>Questions</th><th>Released</th></tr></thead><tbody>' +
    o.rows.map(function (x) {
      return '<tr><td>' + esc(x.domain) + '</td><td>' + x.topics + '</td><td><b>' + x.questions +
        '</b></td><td>' + x.live + '</td></tr>';
    }).join('') +
    '<tr><td><b>Total</b></td><td><b>' + o.outcomesReady + '</b></td><td><b>' + o.questions +
    '</b></td><td><b>' + o.available + '</b></td></tr>' +
    '</tbody></table></div>';
  /* Geography's two written papers each draw from their own parts, so say
     which, or the split between them is invisible until a pupil sits them. */
  [t, t2].forEach(function (w) {
    if (!w) return;
    const from = t2 && w.rows && w.rows.length
      ? ' Drawn from: ' + w.rows.map(function (x) { return x.domain; }).join(', ') + '.' : '';
    if (w.note || from) html += '<p class="muted"><b>' + esc(w.label) + ':</b> ' + esc((w.note || '') + from) + '</p>';
  });
  return html;
}

/* The mark a teacher has worked out on paper. One number per pupil, out of the
   theory paper's own total. */
function saveTheoryScore(btn, studentId, paper) {
  paper = paper === 'theory2' ? 'theory2' : 'theory';
  const box = document.querySelector('[data-theory="' + studentId + '"][data-paper="' + paper + '"]');
  if (!box) return;
  const raw = String(box.value).trim();
  btn.disabled = true;
  msg('repMsg', '', 'Saving the mark...');
  call('enterTheoryScore', { assignmentId: $('repAssignment').value, studentId: studentId, score: raw, paper: paper })
    .then(function (r) {
      btn.disabled = false;
      if (!r || !r.success) { msg('repMsg', 'error', (r && r.error) || 'Could not save the mark.'); return; }
      loadClassReport(raw === '' ? 'Mark cleared.' : 'Mark saved.');
    }).catch(function () {
      btn.disabled = false;
      msg('repMsg', 'error', 'Could not reach the server. The mark was not saved.');
    });
}

function setStatus(btn, id, next) {
  if (next === 'Closed' && !window.confirm('Close ' + id + '? Pupils will not be able to start or finish it.')) return;
  btn.disabled = true;
  msg('listMsg', '', 'Updating ' + id + '...');
  call('setAssignmentStatus', { assignmentId: id, status: next }).then(function (r) {
    if (!r || !r.success) { btn.disabled = false; msg('listMsg', 'error', (r && r.error) || 'Could not update it.'); return; }
    msg('listMsg', 'ok', id + ' is now ' + next + '.' + notifyNote(r));
    reload();
  }).catch(function () { btn.disabled = false; msg('listMsg', 'error', 'Could not reach the server.'); });
}

/* ---------- reports ---------- */

function fillReportPicker() {
  const list = state.assignments.map(function (a) {
    return [a.assignmentId, a.assignmentId + ' — ' + a.className + ', due ' + prettyDate(a.due) +
      ' (' + a.status + ')'];
  });
  $('repAssignment').innerHTML = options(list, '', list.length ? 'Choose a homework...' : 'Nothing set yet');
}

/* `after` is shown once the fresh report is on screen. Without it, reloading
   after an award wiped the very message that confirmed the award happened. */
function loadClassReport(after) {
  const id = $('repAssignment').value;
  if (!id) { msg('repMsg', 'error', 'Choose a homework first.'); return Promise.resolve(); }
  msg('repMsg', '', 'Loading...');
  $('repBody').innerHTML = '';
  return call('classReport', { assignmentId: id }).then(function (r) {
    if (!r || !r.success) { msg('repMsg', 'error', (r && r.error) || 'Could not load the report.'); return; }
    msg('repMsg', after ? 'ok' : '', after || '');
    const s = r.summary;
    let html = '<div class="stats">' +
      '<div class="stat"><b>' + s.completionPct + '%</b><span>Handed in</span></div>' +
      '<div class="stat"><b>' + s.completed + '/' + s.total + '</b><span>Pupils</span></div>' +
      '<div class="stat"><b>' + (s.averagePct === null ? '–' : s.averagePct + '%') + '</b><span>Average</span></div>' +
      '<div class="stat"><b>' + s.onTime + '</b><span>On time</span></div>' +
      '<div class="stat"><b>' + s.pointsAwarded + '</b><span>Spark Points</span></div>' +
      '</div>';

    if (r.weakestOutcomes && r.weakestOutcomes.length) {
      html += '<h3>What the class found hardest</h3><div class="tableWrap"><table>' +
        '<thead><tr><th>Topic</th><th>Asked</th><th>Got wrong</th></tr></thead><tbody>' +
        r.weakestOutcomes.map(function (x) {
          return '<tr><td>' + esc(x.topic) + '</td><td>' + x.asked + '</td><td>' +
            pctWrong(x.wrongPct) + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }

    const isExam = r.mode === 'Exam';
    const theoryMarks = isExam && r.papers && r.papers.theory ? r.papers.theory.marks : 0;
    const t2 = isExam && r.papers && r.papers.theory2 ? r.papers.theory2 : null;
    const t1Label = isExam && r.papers && r.papers.theory ? r.papers.theory.label : 'Theory';
    /* An exam with no written paper in the portal (Literature) has no mark box;
       its grade is the objective paper's own. */
    const noWritten = isExam && r.papers && !r.papers.theory;
    html += '<h3>Pupil by pupil</h3>' +
      '<p class="muted">The point for handing in on time is given automatically. The extra ' +
      'two are yours to give, after reading the work, when it is of an appreciable standard.' +
      (isExam && t2 ? ' Type each pupil\'s ' + esc(t1Label) + ' mark out of ' + theoryMarks + ' and ' + esc(t2.label) +
        ' mark out of ' + t2.marks + ' once you have marked their papers; the combined grade appears when both are in.' : '') +
      (isExam && !t2 && !noWritten ? ' Type each pupil\'s theory mark out of ' + theoryMarks +
        ' once you have marked their paper, and the combined grade appears beside it.' : '') +
      (noWritten ? ' There is no written paper in the portal for this subject, so the grade is the objective paper\'s own.' : '') +
      (isExam && r.papers && r.papers.notInPortal ? ' ' + esc(r.papers.notInPortal.charAt(0).toUpperCase() +
        r.papers.notInPortal.slice(1)) + ' is not in the portal, so the ' + (noWritten ? '' : 'combined ') + 'grade leaves it out.' : '') + '</p>' +
      '<div class="tableWrap"><table>' +
      '<thead><tr><th>Pupil</th><th>State</th><th>' + (isExam ? 'Objective' : 'Score') + '</th>' +
      (noWritten ? '<th>Grade</th>'
        : isExam ? (t2 ? '<th>' + esc(t1Label) + ' mark</th><th>' + esc(t2.label) + ' mark</th>' : '<th>Theory mark</th>') +
        '<th>Combined</th>' : '') +
      '<th>On time</th><th>Auto</th>' +
      '<th>Quality</th>' + (isExam ? '' : '<th>Retries</th>') + '<th>Handed in</th></tr></thead><tbody>' +
      r.students.map(function (x) {
        const state_ = x.state === 'done' ? 'Done' : x.state === 'in_progress' ? 'Started' : 'Not started';
        const flag = /too_fast/.test(x.flags) ? ' <span class="chip Closed">rushed</span>' : '';
        let merit;
        if (x.meritAwarded) {
          merit = '+' + x.meritAwarded + '<br><span class="muted">' + esc(x.meritBy) + '</span>';
        } else if (x.state === 'done') {
          merit = '<button class="small" data-act="merit" data-id="' + esc(x.studentId) +
            '" data-name="' + esc(x.name) + '">Give +2</button>';
        } else {
          merit = '<span class="muted">–</span>';
        }
        let examCells = '';
        if (noWritten) {
          examCells = '<td>' + (x.combined ? '<b>' + esc(x.combined.grade) + '</b> ' + x.combined.percent + '%'
            : '<span class="muted">–</span>') + '</td>';
        } else if (isExam) {
          const markCell = function (paper, score, marks, by) {
            const val = (score === null || score === undefined) ? '' : score;
            return '<td class="theoryCell"><input type="number" min="0" max="' + marks +
              '" data-theory="' + esc(x.studentId) + '" data-paper="' + paper + '" value="' + esc(val) +
              '" placeholder="/' + marks + '">' +
              '<button class="small" data-act="theory" data-paper="' + paper + '" data-id="' + esc(x.studentId) + '">Save</button>' +
              (by ? '<span class="muted">' + esc(by) + '</span>' : '') + '</td>';
          };
          examCells = markCell('theory', x.theoryScore, theoryMarks, x.theoryMarkedBy) +
            (t2 ? markCell('theory2', x.theory2Score, t2.marks, x.theory2MarkedBy) : '') +
            '<td>' + (x.combined
              ? '<b>' + esc(x.combined.grade) + '</b> ' + x.combined.percent + '%<br>' +
                '<span class="muted">' + x.combined.objectiveMark + ' + ' + x.combined.theoryMark +
                (t2 ? ' + ' + x.combined.theory2Mark : '') + ' of ' + x.combined.totalMarks + '</span>'
              : '<span class="muted">' + (t2 ? 'needs both theory marks' : 'needs the theory mark') + '</span>') + '</td>';
        }
        return '<tr data-row="' + esc(x.studentId) + '"><td>' + esc(x.name) +
          '<br><span class="muted">' + esc(x.studentId) + '</span></td>' +
          '<td>' + state_ + flag + '</td>' +
          '<td>' + (x.score === null ? '–' : x.score + '/' + x.total + ' ' + pct(x.percent)) + '</td>' +
          examCells +
          '<td>' + (x.onTime === null ? '–' : x.onTime ? 'Yes' : 'No') + '</td>' +
          '<td>' + (x.pointsAwarded || (x.pointsNote ? '<span class="muted">' + esc(x.pointsNote.replace(/_/g, ' ')) + '</span>' : '0')) + '</td>' +
          '<td>' + merit + '</td>' +
          (isExam ? '' : '<td>' + x.retries + '</td>') + '<td>' + esc(x.submittedAt) + '</td></tr>';
      }).join('') + '</tbody></table></div>';
    $('repBody').innerHTML = html;
  }).catch(function () { msg('repMsg', 'error', 'Could not reach the server.'); });
}

function giveMerit(btn, studentId, name) {
  const id = $('repAssignment').value;
  if (!window.confirm('Give ' + name + ' the extra 2 Spark Points for work done to an appreciable standard?\n\n' +
    'It goes on the Spark Points log under your name, and can only be given once.')) return;
  btn.disabled = true;
  btn.textContent = 'Giving...';
  call('awardMerit', { assignmentId: id, studentId: studentId }).then(function (r) {
    if (!r || !r.success) {
      btn.disabled = false;
      btn.textContent = 'Give +2';
      msg('repMsg', 'error', (r && r.error) || 'Could not give the award.');
      return;
    }
    loadClassReport(name + ' has been given ' + r.points + ' Spark Points.');
  }).catch(function () {
    btn.disabled = false;
    btn.textContent = 'Give +2';
    msg('repMsg', 'error', 'Could not reach the server. Nothing was given.');
  });
}

function loadPracticeReport() {
  const className = $('pracClass').value;
  if (!className) { msg('pracMsg', 'error', 'Choose a class first.'); return; }
  msg('pracMsg', '', 'Loading...');
  $('pracBody').innerHTML = '';
  call('classPracticeReport', { className: className }).then(function (r) {
    if (!r || !r.success) { msg('pracMsg', 'error', (r && r.error) || 'Could not load the activity.'); return; }
    msg('pracMsg', '', '');
    const s = r.summary;
    let html = '<div class="stats">' +
      '<div class="stat"><b>' + s.active + '/' + s.total + '</b><span>Revising</span></div>' +
      '<div class="stat"><b>' + s.questionsAnswered + '</b><span>Questions</span></div>' +
      '<div class="stat"><b>' + s.practiceSessions + '</b><span>Practice</span></div>' +
      '<div class="stat"><b>' + s.mockPapers + '</b><span>Mock tests</span></div>' +
      '</div>';
    if (r.hardestTopics && r.hardestTopics.length) {
      html += '<h3>Topics the class struggles with in revision</h3><div class="tableWrap"><table>' +
        '<thead><tr><th>Topic</th><th>Asked</th><th>Got wrong</th></tr></thead><tbody>' +
        r.hardestTopics.map(function (x) {
          return '<tr><td>' + esc(x.topic) + '</td><td>' + x.asked + '</td><td>' + pctWrong(x.wrongPct) + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    html += '<h3>Pupil by pupil</h3><div class="tableWrap"><table>' +
      '<thead><tr><th>Pupil</th><th>Practice</th><th>Mock tests</th><th>Questions</th><th>Correct</th><th>Last active</th></tr></thead><tbody>' +
      r.students.map(function (x) {
        return '<tr><td>' + esc(x.name) + '</td><td>' + x.practiceSessions + '</td><td>' + x.mockPapers +
          '</td><td>' + x.questionsAnswered + '</td><td>' + pct(x.correctPct) + '</td><td>' +
          esc(x.lastActive || '–') + '</td></tr>';
      }).join('') + '</tbody></table></div>';
    $('pracBody').innerHTML = html;
  }).catch(function () { msg('pracMsg', 'error', 'Could not reach the server.'); });
}

/* The assignment is saved whether or not the emails went out, so the two are
   reported separately — a mail problem must not read as a failure to publish. */
function notifyNote(r) {
  if (r.notifyError) return ' Pupils were not emailed: ' + r.notifyError;
  const n = r.notified;
  if (!n) return '';
  if (n.note === 'already sent') return ' Pupils had already been emailed about it.';
  let out = ' ' + n.sent + ' pupil' + (n.sent === 1 ? '' : 's') + ' emailed';
  if (n.noEmail && n.noEmail.length) out += ', ' + n.noEmail.length + ' have no email address';
  if (n.failures && n.failures.length) out += ', ' + n.failures.length + ' failed';
  return out + '.';
}

/* ---------- how the portal is being used ----------
   Whole-school only, and deliberately not a scorecard. Three rules hold the
   shape: nothing is sorted by a number, because a page ordered by a figure is
   read as a ranking of the people on it whatever the heading says; the things
   worth a conversation are written out in words above the table, because that
   is what someone will act on; and the figures that lead are follow-through and
   hand-in rate, with how much was set present only as context in the row. */

function usageLooseHtml(list) {
  if (!list.length) {
    return '<p class="msg ok">Nothing is sitting unfinished, and every class has had something set.</p>';
  }
  /* Grouped so the same kind of loose end reads as one item of business rather
     than a scattered list, and ordered by what someone can act on today. */
  const ORDER = [
    ['unmarked', 'Work handed in and not yet marked'],
    ['nothing', 'Set, past due, nothing handed in'],
    ['draft', 'Drafts left unpublished'],
    ['quiet', 'Classes with nothing set']
  ];
  let html = '<h3>Worth a conversation</h3>';
  ORDER.forEach(function (pair) {
    const items = list.filter(function (x) { return x.kind === pair[0]; });
    if (!items.length) return;
    html += '<p class="muted" style="margin-bottom:4px"><b>' + esc(pair[1]) +
      '</b> (' + items.length + ')</p><ul class="issues">' +
      items.map(function (x) { return '<li>' + esc(x.text) + '</li>'; }).join('') + '</ul>';
  });
  return html;
}

/* Follow-through is the one figure on the page that carries a judgement, so it
   is the one that gets a colour. A dash where there was nothing to follow up on
   is not a bad score. */
function usagePct(v) {
  return v === null || v === undefined
    ? '<span class="pct none">–</span>'
    : '<span class="pct ' + pctClass(v) + '">' + v + '%</span>';
}

function usageHtml(r) {
  const s = r.summary;
  let html = '<div class="stats">' +
    '<div class="stat"><b>' + (s.followThroughPct === null ? '–' : s.followThroughPct + '%') +
      '</b><span>Read and awarded</span></div>' +
    '<div class="stat"><b>' + (s.handedInPct === null ? '–' : s.handedInPct + '%') +
      '</b><span>Handed in</span></div>' +
    '<div class="stat"><b>' + s.shortNotice + '</b><span>Under a day\'s notice</span></div>' +
    '<div class="stat"><b>' + s.drafts + '</b><span>Drafts unpublished</span></div>' +
    '<div class="stat"><b>' + s.set + '</b><span>Pieces set</span></div>' +
    '</div>';

  html += usageLooseHtml(r.looseEnds);

  if (!r.rows.length) {
    html += '<p class="msg">No homework was set anywhere in the school between ' +
      esc(r.from) + ' and ' + esc(r.to) + '.</p>';
    return html;
  }

  html += '<h3>By class</h3>' +
    '<p class="muted"><b>Read and awarded</b> is the share of the work handed in that the ' +
    'teacher went back to and gave the extra Spark Points for &mdash; the one judgement the ' +
    'portal cannot make itself, and so the clearest sign that someone read what came in. ' +
    '<b>Notice</b> is the usual gap between a piece being ' +
    (r.noticeBasis === 'published' ? 'published' : 'created') + ' and its due date.' +
    (r.noticeBasis === 'published' ? ''
      : ' Add a <b>Published At</b> column to HW ASSIGNMENTS and this becomes the gap from ' +
        'publishing instead, which is the one pupils actually get.') + '</p>' +
    '<div class="tableWrap"><table><thead><tr>' +
    '<th>Class</th><th>Subject</th><th>Teacher</th>' +
    '<th>Read and awarded</th><th>Handed in</th><th>Notice</th>' +
    '<th>Marks owed</th><th>Topics</th><th>Set</th><th>Last set</th>' +
    '</tr></thead><tbody>' +
    r.rows.map(function (x) {
      const notice = x.noticeDays === null ? '<span class="pct none">–</span>'
        : (x.shortNotice
            ? '<span class="pct weak">' + x.noticeDays + 'd</span>'
            : x.noticeDays + 'd');
      const owed = x.theoryHandedIn - x.theoryMarked;
      return '<tr><td>' + esc(x.className) + '</td><td>' + esc(x.subject) + '</td>' +
        '<td>' + esc(x.teacher) + '</td>' +
        '<td>' + usagePct(x.followThroughPct) +
          (x.awardable ? '<br><span class="muted">' + x.awarded + ' of ' + x.awardable + '</span>' : '') + '</td>' +
        '<td>' + usagePct(x.handedInPct) +
          (x.expected ? '<br><span class="muted">' + x.handedIn + ' of ' + x.expected + '</span>' : '') + '</td>' +
        '<td>' + notice +
          (x.shortNotice ? '<br><span class="muted">' + x.shortNotice + ' under a day</span>' : '') + '</td>' +
        '<td>' + (owed > 0 ? '<span class="pct weak">' + owed + '</span>' : '<span class="muted">–</span>') + '</td>' +
        '<td>' + x.topics + '</td>' +
        '<td>' + x.set + (x.drafts ? '<br><span class="muted">' + x.drafts + ' draft</span>' : '') + '</td>' +
        '<td>' + esc(prettyDate(x.lastSet)) + '</td></tr>';
    }).join('') + '</tbody></table></div>';

  /* Said on the page, not only in the handover note: someone reading a low
     figure here deserves to know what it cannot see. */
  html += '<p class="muted"><b>What this cannot see.</b> It reads what is already ' +
    'recorded, so it shows what a teacher produced, never what they looked at. ' +
    'Previewing questions before setting them and reading a class report leave no ' +
    'trace. A quiet row is a reason to ask, not a finding.</p>';
  return html;
}

function loadUsageReport() {
  const from = $('usageFrom').value, to = $('usageTo').value;
  msg('usageMsg', '', 'Working through the school...');
  $('usageBody').innerHTML = '';
  $('usageLoadBtn').disabled = true;
  call('usageReport', { from: from, to: to }).then(function (r) {
    $('usageLoadBtn').disabled = false;
    if (!r || !r.success) { msg('usageMsg', 'error', (r && r.error) || 'Could not load it.'); return; }
    msg('usageMsg', '', '');
    $('usageFrom').value = r.from;
    $('usageTo').value = r.to;
    $('usageBody').innerHTML = usageHtml(r);
  }).catch(function () {
    $('usageLoadBtn').disabled = false;
    msg('usageMsg', 'error', 'Could not reach the server.');
  });
}

/* ---------- question bank ---------- */

function renderBankExplain() {
  let live = 0, reviewed = 0;
  subjectTopics().forEach(function (t) { live += t.liveMcq || 0; reviewed += t.reviewedMcq || 0; });
  $('bankExplain').innerHTML = '<b>Nothing reaches a pupil until it is released.</b> ' +
    'Questions start as <i>Reviewed</i> or <i>Draft</i>. Releasing a topic turns its <i>Reviewed</i> ' +
    'questions into <i>Live</i>; <i>Draft</i> ones are never released automatically, because those are ' +
    'the items the source bank flagged as a weaker match to the Nigerian syllabus. ' +
    'Check a topic yourself before releasing it. ' +
    '<br><b>' + live + '</b> question' + (live === 1 ? '' : 's') + ' released so far, <b>' + reviewed +
    '</b> waiting.';
}

function renderBankPicker() {
  const onlyPending = $('bankOnlyPending').checked;
  const inYear = yearFilter('bankYear');
  renderPicker('bankPicker', 'bankCount',
    function (t) { return inYear(t) && (onlyPending ? t.reviewed > 0 : true); },
    function (t) {
      return {
        dim: t.reviewed === 0, disabled: t.reviewed === 0,
        note: t.reviewed > 0 ? t.reviewed + ' waiting · ' + t.live + ' live' : t.live + ' live, none waiting'
      };
    });
}

function promote() {
  const outcomeIds = chosenOutcomes('bankPicker');
  if (!outcomeIds.length) { msg('promoteMsg', 'error', 'Tick the topics you have checked and want to release.'); return; }
  const n = chosenTopicCount('bankPicker');
  if (!window.confirm('Release ' + n + (n === 1 ? ' topic' : ' topics') +
    ' to pupils? Only questions a second teacher has already marked as Reviewed will go live.')) return;
  $('promoteBtn').disabled = true;
  msg('promoteMsg', '', 'Releasing...');
  call('promoteToLive', { outcomeIds: outcomeIds }).then(function (r) {
    $('promoteBtn').disabled = false;
    if (!r || !r.success) { msg('promoteMsg', 'error', (r && r.error) || 'Could not release them.'); return; }
    msg('promoteMsg', 'ok', r.promoted + ' question' + (r.promoted === 1 ? ' is' : 's are') + ' now live for pupils.');
    reload();
  }).catch(function () { $('promoteBtn').disabled = false; msg('promoteMsg', 'error', 'Could not reach the server.'); });
}

/* Now that the second-marker pass is done across the bank, releasing the lot in
   one go is a reasonable thing to want. Draft items are still left alone. */
function promoteAll() {
  const ids = [];
  state.topics.forEach(function (t) {
    if ((t.reviewedMcq || 0) > 0) ids.push(t.outcomeId);
  });
  if (!ids.length) { msg('promoteMsg', 'ok', 'Everything checked has already been released.'); return; }
  if (!window.confirm('Release every checked question in the bank to pupils?\n\n' +
    'Draft questions are not included — those are the ones flagged as a weaker match to the ' +
    'Nigerian syllabus, and stay for you to decide on topic by topic.')) return;
  $('promoteAllBtn').disabled = true;
  msg('promoteMsg', '', 'Releasing the whole bank — this can take a moment...');
  call('promoteToLive', { outcomeIds: ids }).then(function (r) {
    $('promoteAllBtn').disabled = false;
    if (!r || !r.success) { msg('promoteMsg', 'error', (r && r.error) || 'Could not release them.'); return; }
    msg('promoteMsg', 'ok', r.promoted + ' question' + (r.promoted === 1 ? ' is' : 's are') + ' now live for pupils.');
    reload();
  }).catch(function () { $('promoteAllBtn').disabled = false; msg('promoteMsg', 'error', 'Could not reach the server.'); });
}

function runCheck() {
  msg('checkMsg', '', 'Checking...');
  $('checkBody').innerHTML = '';
  call('checkAssignments').then(function (r) {
    if (!r || !r.success) { msg('checkMsg', 'error', (r && r.error) || 'Could not run the check.'); return; }
    if (!r.issues.length) { msg('checkMsg', 'ok', 'Nothing wrong.'); return; }
    msg('checkMsg', 'warn', r.issues.length + ' thing' + (r.issues.length === 1 ? '' : 's') + ' to look at:');
    $('checkBody').innerHTML = '<ul class="issues">' +
      r.issues.map(function (i) { return '<li>' + esc(i) + '</li>'; }).join('') + '</ul>';
  }).catch(function () { msg('checkMsg', 'error', 'Could not reach the server.'); });
}

/* ---------- student codes ---------- */

function issueCodes(reset) {
  const className = $('codeClass').value;
  if (!className) { msg('codeMsg', 'error', 'Choose a class first.'); return; }
  if (reset && !window.confirm('Reset every code in ' + className +
    '? Codes pupils already have will stop working, and links in old emails will stop working too.')) return;

  const btn = reset ? $('resetCodesBtn') : $('issueBtn');
  btn.disabled = true;
  msg('codeMsg', '', 'Working — emails can take a moment...');
  $('codeBody').innerHTML = '';
  call('issueStudentCodes', { className: className, notify: $('codeNotify').checked, reset: !!reset })
    .then(function (r) {
      btn.disabled = false;
      if (!r || !r.success) { msg('codeMsg', 'error', (r && r.error) || 'Could not issue codes.'); return; }
      const noEmail = r.noEmail || [], shared = r.sharedEmail || [];
      const stuck = r.failed + noEmail.length + shared.length;
      msg('codeMsg', stuck ? 'warn' : 'ok',
        r.issued + ' code' + (r.issued === 1 ? '' : 's') + ' issued, ' + r.emailed + ' emailed, ' +
        r.skippedExisting + ' already had one' +
        (noEmail.length ? ', ' + noEmail.length + ' have no email address' : '') +
        (shared.length ? ', ' + shared.length + ' share an address with another pupil' : '') +
        (r.failed ? ', ' + r.failed + ' could not be emailed' : '') + '.');

      /* Pupils sign in with their email, so no address means no way in at all
         — a different problem from an email that bounced. Listed apart. */
      let html = '';
      if (noEmail.length) {
        html += '<p class="muted"><b>No email address, so they cannot sign in.</b> ' +
          'Add one to STUDENTS and run this again.</p><ul class="issues">' +
          noEmail.map(function (f) { return '<li>' + esc(f) + '</li>'; }).join('') + '</ul>';
      }
      if (shared.length) {
        html += '<p class="muted"><b>Address used by more than one pupil.</b> ' +
          'Sign-in cannot tell them apart, so each needs their own address.</p><ul class="issues">' +
          shared.map(function (f) { return '<li>' + esc(f) + '</li>'; }).join('') + '</ul>';
      }
      if (r.failures && r.failures.length) {
        html += '<p class="muted"><b>Code issued but the email did not send.</b> ' +
          'Give those pupils their code by hand, or try again.</p><ul class="issues">' +
          r.failures.map(function (f) { return '<li>' + esc(f) + '</li>'; }).join('') + '</ul>';
      }
      $('codeBody').innerHTML = html;
      /* The one-pupil list below shows who has a code, so it would now be out of
         date. Redrawn only if it is already open. */
      if ($('pupilCodes').innerHTML) loadPupilCodes();
    }).catch(function () { btn.disabled = false; msg('codeMsg', 'error', 'Could not reach the server.'); });
}

/* ---------- one pupil's code ----------
   The class list with a Resend and a New code button per pupil. The codes are
   never shown in the list: it is open on a teacher's screen, and the email
   reaches the pupil without passing anyone else's eyes. A new code appears on
   screen only when the teacher chose not to email it, or the email failed. */

function pupilStatus(p) {
  if (p.noId) return '<span class="chip Closed">No student ID</span><br><span class="muted">Add one in STUDENTS.</span>';
  if (p.noEmail) return '<span class="chip Closed">No email</span><br><span class="muted">Cannot sign in until STUDENTS has one.</span>';
  if (p.sharedEmail) return '<span class="chip Closed">Shared email</span><br><span class="muted">Another pupil has this address.</span>';
  return (p.hasCode ? '<span class="chip Published">Has a code</span>' : '<span class="chip Draft">No code</span>') +
    (p.lockedOut ? ' <span class="chip Closed">Locked out</span><br><span class="muted">Too many wrong tries. ' +
      'Either button lets them in now; otherwise it clears within 15 minutes.</span>' : '');
}

function pupilButtons(p) {
  if (p.noId || p.noEmail || p.sharedEmail) return '';
  const data = ' data-id="' + esc(p.studentId) + '" data-name="' + esc(p.name) + '" data-has="' + (p.hasCode ? '1' : '') + '"';
  return (p.hasCode ? '<button class="small" type="button" data-code-act="resend"' + data + '>Resend</button> ' : '') +
    '<button class="small" type="button" data-code-act="new"' + data + '>' + (p.hasCode ? 'New code' : 'Give a code') + '</button>';
}

/* `after` is the message for what was just done, shown once the fresh list is
   on screen, so the redraw does not wipe the confirmation. */
function loadPupilCodes(after, cls) {
  const className = $('codeClass').value;
  if (!className) { msg('pupilMsg', 'error', 'Choose a class first.'); return Promise.resolve(); }
  if (!after) msg('pupilMsg', '', 'Loading...');
  return call('listStudentCodes', { className: className }).then(function (r) {
    if (!r || !r.success) { msg('pupilMsg', 'error', (r && r.error) || 'Could not load the class.'); return; }
    msg('pupilMsg', after ? (cls || 'ok') : '', after || '');
    $('pupilCodes').innerHTML = '<div class="tableWrap"><table><thead><tr><th>Pupil</th><th>Email</th>' +
      '<th>Code</th><th></th></tr></thead><tbody>' +
      r.pupils.map(function (p) {
        return '<tr data-pupil="' + esc(p.studentId) + '"><td>' + esc(p.name) + '<br><span class="muted">' + esc(p.studentId) + '</span></td>' +
          '<td>' + (p.email ? esc(p.email) : '<span class="muted">–</span>') + '</td>' +
          '<td>' + pupilStatus(p) + '</td><td class="codeActs" style="white-space:nowrap">' + pupilButtons(p) + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }).catch(function () { msg('pupilMsg', 'error', 'Could not reach the server.'); });
}

function pupilCodeAction(btn) {
  const act = btn.getAttribute('data-code-act'), id = btn.getAttribute('data-id'), name = btn.getAttribute('data-name');
  const hasCode = !!btn.getAttribute('data-has');
  if (act === 'new' && hasCode && !window.confirm('Give ' + name + ' a new code?\n\n' +
    'The code they have now, and the button in any earlier email, will stop working.')) return;
  const notify = $('codeNotify').checked;
  btn.disabled = true;
  msg('pupilMsg', '', act === 'resend' ? 'Sending...' : 'Making a new code...');
  const request = act === 'resend'
    ? call('resendStudentCode', { studentId: id })
    : call('resetStudentCode', { studentId: id, notify: notify });
  request.then(function (r) {
    btn.disabled = false;
    if (!r || !r.success) { msg('pupilMsg', 'error', (r && r.error) || 'Could not do that.'); return; }
    let text, cls = 'ok';
    if (act === 'resend') {
      text = r.name + '’s code has been emailed to ' + r.emailedTo + ' again. They can sign in straight away.';
    } else if (r.emailed) {
      text = r.name + (r.hadCode ? ' has a new code' : ' has a code') + ', emailed to ' + r.emailedTo + '.' +
        (r.hadCode ? ' The old one no longer works.' : '');
    } else {
      /* Not emailed, by choice or because the email failed: the code is shown
         so the pupil is not left with no way in. */
      cls = r.emailError ? 'warn' : 'ok';
      text = (r.emailError ? 'The email did not send (' + r.emailError + '). ' : '') +
        r.name + '’s ' + (r.hadCode ? 'new ' : '') + 'code is ' + r.code + '. Give it to them yourself' +
        (r.hadCode ? '; the old one no longer works.' : '.');
    }
    loadPupilCodes(text, cls);
  }).catch(function () {
    btn.disabled = false;
    msg('pupilMsg', 'error', 'Could not reach the server. Nothing was changed.');
  });
}

/* ---------- CBT exams ----------
   School exam papers sat on screen. This tab is the paper list, then one of
   three panels: checking the answers (subject teacher), scheduling (Head of
   School, Head Teacher, Head of IT) and results. The questions are only ever
   sent to someone who may check them. */

const CBT_STATUS = {
  draft: ['Draft', 'Draft'], scheduled: ['Scheduled', ''], open: ['Open now', 'Published'], closed: ['Closed', 'Closed']
};

/* Exam text carries a little markup from the Word papers. Escaped first. */
function fmtCbt(v) {
  let s = fmtText(v);
  s = s.replace(/\[u\]([\s\S]*?)\[\/u\]/g, '<u>$1</u>');
  for (let i = 0; i < 3; i++) {
    s = s.replace(/\[f\]([^\[\]|]*(?:\[(?!\/?f\])[^\]]*\][^\[\]|]*)*)\|([\s\S]*?)\[\/f\]/g,
      '<span class="fr"><span class="n">$1</span><span class="d">$2</span></span>');
  }
  return s.replace(/\[sup\]([\s\S]*?)\[\/sup\]/g, '<sup>$1</sup>').replace(/\[sub\]([\s\S]*?)\[\/sub\]/g, '<sub>$1</sub>');
}
function cbtFigImg(src) {
  return /^data:image\/(png|jpeg|gif|svg\+xml);base64,[A-Za-z0-9+\/=]+$/.test(src || '')
    ? '<img class="fig" src="' + src + '" alt="Diagram for this question">' : '';
}

/* The pickers give and take Lagos wall-clock time. */
function cbtLocalInput(ms) {
  return ms ? new Date(ms + 3600000).toISOString().slice(0, 16) : '';
}

function mmssAway(sec) {
  sec = Number(sec) || 0;
  const m = Math.floor(sec / 60), r = sec % 60;
  return m + ':' + (r < 10 ? '0' : '') + r;
}

function cbtPanels(show) {
  ['cbtReviewCard', 'cbtScheduleCard', 'cbtResultsCard'].forEach(function (id) {
    $(id).classList.toggle('hidden', id !== show);
  });
  if (show) $(show).scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function loadCbtPapers(after) {
  msg('cbtMsg', '', 'Loading...');
  return call('cbtPapers').then(function (r) {
    if (!r || !r.success) { msg('cbtMsg', 'error', (r && r.error) || 'Could not load the exam papers.'); return; }
    state.cbt.papers = r.papers;
    state.cbt.isLead = r.isLead;
    msg('cbtMsg', after ? 'ok' : '', after || (r.papers.length ? '' : 'No exam papers for you yet.'));
    renderCbtPapers();
  }).catch(function () { msg('cbtMsg', 'error', 'Could not reach the server.'); });
}

function cbtPaperById(id) {
  return state.cbt.papers.find(function (p) { return p.paperId === id; }) || null;
}

function renderCbtPapers() {
  $('cbtRows').innerHTML = state.cbt.papers.map(function (p) {
    const st = CBT_STATUS[p.status] || CBT_STATUS.draft;
    const k = p.keys;
    const checked = k.confirmed + '/' + k.total +
      (k.confirmed === k.total ? ' <span class="chip Published">all checked</span>' : '') +
      (k.stillOpen ? '<br><span class="pct weak">' + k.stillOpen + ' still open</span>' : '') +
      (k.withNotes ? '<br><span class="muted">' + k.withNotes + ' with a note</span>' : '');
    const when = p.status === 'draft' ? '<span class="muted">not scheduled</span>'
      : esc(p.opensLabel) + '<br><span class="muted">to ' + esc(p.closesLabel) + ', ' + p.minutes + ' min</span>';
    const code = p.startCode ? '<span class="startCode">' + esc(p.startCode) + '</span>'
      : (p.status === 'scheduled' ? '<span class="muted">shown an hour before</span>' : '<span class="muted">–</span>');
    const sat = (p.started ? '<br><span class="muted">' + p.handedIn + ' handed in, ' + (p.started - p.handedIn) + ' sitting</span>' : '') +
      (p.sittingAfterClose ? '<br><span class="pct mid">' + p.sittingAfterClose + ' on time given after closing</span>' : '');
    return '<tr><td><b>' + esc(p.subject) + '</b><br><span class="muted">' + esc(p.paperId) + ' · ' + p.questions + ' questions</span></td>' +
      '<td>' + esc(p.year) + '</td><td>' + checked + '</td>' +
      '<td><span class="chip ' + st[1] + '">' + st[0] + '</span>' + sat + '</td>' +
      '<td>' + when + '</td><td>' + code + '</td><td class="cbtActs">' +
      (p.canView ? '<button class="small" data-cbt-act="review" data-id="' + esc(p.paperId) + '">Check answers</button>' : '') +
      (p.canSchedule ? '<button class="small" data-cbt-act="schedule" data-id="' + esc(p.paperId) + '">Schedule</button>' : '') +
      '<button class="small" data-cbt-act="results" data-id="' + esc(p.paperId) + '">Results</button></td></tr>';
  }).join('') || '<tr><td colspan="7" class="muted">No exam papers for you yet.</td></tr>';
}

/* ---- checking the answers ---- */

function openCbtReview(id) {
  state.cbt.current = id;
  msg('cbtReviewMsg', '', 'Loading the paper...');
  $('cbtReviewBody').innerHTML = '';
  cbtPanels('cbtReviewCard');
  call('cbtPaper', { paperId: id }).then(function (r) {
    if (!r || !r.success) { msg('cbtReviewMsg', 'error', (r && r.error) || 'Could not load the paper.'); return; }
    state.cbt.paper = r;
    $('cbtReviewTitle').textContent = 'Check the answers: ' + r.year + ' ' + r.subject;
    $('cbtFilter').value = r.keys.confirmed < r.keys.total ? 'todo' : 'all';
    msg('cbtReviewMsg', '', '');
    renderCbtReview();
  }).catch(function () { msg('cbtReviewMsg', 'error', 'Could not reach the server.'); });
}

function cbtQuestionHtml(q) {
  const done = !!q.confirmed;
  const opts = Object.keys(q.options).map(function (L) {
    const right = done && q.key === L;
    const proposed = !done && q.key === L;
    return '<button type="button" class="pqOpt cbtOpt' + (right ? ' right' : '') + '" data-no="' + q.no + '" data-key="' + L + '">' +
      '<span class="ltr">' + L + '</span><span>' + fmtCbt(q.options[L]) + '</span>' +
      (right ? '<span class="tick">Correct</span>' : proposed ? '<span class="tick prop">Proposed</span>' : '') + '</button>';
  }).join('');
  return '<div class="pq" id="cbtq-' + q.no + '"><div class="pqHead"><b>' + q.no + '.</b> ' +
    (q.section ? '<span class="chip">' + esc(q.section) + '</span> ' : '') +
    (done ? '<span class="chip Published">Checked</span> <span class="muted">' + esc(q.confirmed) + '</span>'
      : '<span class="chip Draft">Not checked</span> <span class="muted">' + esc(q.keySource || '') + '</span>') + '</div>' +
    (q.keyNote ? '<div class="bankNote">' + esc(q.keyNote) + '</div>' : '') +
    (q.instruction ? '<div class="pqKey">' + fmtCbt(q.instruction) + '</div>' : '') +
    '<div class="pqPrompt">' + fmtCbt(q.prompt) + cbtFigImg(q.figure) + '</div>' + opts + '</div>';
}

function renderCbtReview() {
  const r = state.cbt.paper;
  if (!r) return;
  const f = $('cbtFilter').value;
  const list = r.questions.filter(function (q) {
    return f === 'all' || (f === 'todo' && !q.confirmed) || (f === 'notes' && q.keyNote);
  });
  $('cbtReviewCount').textContent = r.keys.confirmed + ' of ' + r.keys.total + ' checked';
  $('cbtReviewBody').innerHTML = list.map(cbtQuestionHtml).join('') ||
    '<p class="msg ok">' + (f === 'todo' ? 'Every answer on this paper has been checked.' : 'Nothing to show.') + '</p>';
}

function setCbtKey(btn) {
  const no = Number(btn.getAttribute('data-no')), key = btn.getAttribute('data-key');
  const box = document.getElementById('cbtq-' + no);
  box.querySelectorAll('button').forEach(function (b) { b.disabled = true; });
  call('cbtSetKey', { paperId: state.cbt.current, no: no, key: key }).then(function (r) {
    if (!r || !r.success) {
      box.querySelectorAll('button').forEach(function (b) { b.disabled = false; });
      msg('cbtReviewMsg', 'error', (r && r.error) || 'Could not save that answer.');
      return;
    }
    const q = state.cbt.paper.questions.find(function (x) { return x.no === no; });
    q.key = r.key;
    q.confirmed = r.confirmed;
    state.cbt.paper.keys = r.keys;
    /* Redrawn in place rather than filtered away, so the teacher sees what they
       just did before moving on. */
    box.outerHTML = cbtQuestionHtml(q);
    $('cbtReviewCount').textContent = r.keys.confirmed + ' of ' + r.keys.total + ' checked';
    msg('cbtReviewMsg', 'ok', 'Question ' + no + ': ' + r.key + ' is the answer.' +
      (r.keys.confirmed === r.keys.total ? ' Every answer on this paper is now checked.' : ''));
    const p = cbtPaperById(state.cbt.current);
    if (p) { p.keys = Object.assign({}, p.keys, r.keys); renderCbtPapers(); }
  }).catch(function () {
    box.querySelectorAll('button').forEach(function (b) { b.disabled = false; });
    msg('cbtReviewMsg', 'error', 'Could not reach the server. Nothing was saved.');
  });
}

/* ---- scheduling ---- */

function openCbtSchedule(id) {
  const p = cbtPaperById(id);
  if (!p) return;
  state.cbt.current = id;
  $('cbtScheduleTitle').textContent = 'Schedule: ' + p.year + ' ' + p.subject;
  $('cbtOpens').value = cbtLocalInput(p.opens);
  $('cbtCloses').value = cbtLocalInput(p.closes);
  $('cbtMinutes').value = p.minutes || '';
  $('cbtTeachers').value = (p.teacherEmails || []).join(', ');
  $('cbtNewCode').checked = false;
  $('cbtWithdraw').classList.toggle('hidden', p.status === 'draft');
  msg('cbtScheduleMsg', p.keys.confirmed < p.keys.total ? 'warn' : '',
    p.keys.confirmed < p.keys.total ? (p.keys.total - p.keys.confirmed) +
      ' answers are not checked yet, so this paper cannot be scheduled. You can name its teachers now.' : '');
  cbtPanels('cbtScheduleCard');
}

function saveCbtSchedule(kind) {
  const body = { paperId: state.cbt.current, teacherEmails: $('cbtTeachers').value };
  if (kind === 'teachers') body.teachersOnly = true;
  else if (kind === 'withdraw') {
    if (!window.confirm('Take this paper back to draft? Pupils will not be able to open it.')) return;
    body.status = 'Draft';
  } else {
    body.opens = $('cbtOpens').value;
    body.closes = $('cbtCloses').value;
    body.minutes = Number($('cbtMinutes').value);
    body.newCode = $('cbtNewCode').checked;
  }
  msg('cbtScheduleMsg', '', 'Saving...');
  call('cbtSchedule', body).then(function (r) {
    if (!r || !r.success) { msg('cbtScheduleMsg', 'error', (r && r.error) || 'Could not save it.'); return; }
    const text = kind === 'teachers' ? 'Teachers saved.'
      : kind === 'withdraw' ? 'The paper is back in draft.'
      : 'Scheduled: ' + r.opensLabel + ' to ' + r.closesLabel + '. The start code shows in the list from an hour before.';
    msg('cbtScheduleMsg', 'ok', text);
    loadCbtPapers(text);
  }).catch(function () { msg('cbtScheduleMsg', 'error', 'Could not reach the server. Nothing was saved.'); });
}

/* ---- results ---- */

const CBT_STATE_WORDS = { not_started: 'Not started', sitting: 'Sitting now', time_up: 'Time ran out', handed_in: 'Handed in' };

function openCbtResults(id) {
  state.cbt.current = id;
  cbtPanels('cbtResultsCard');
  loadCbtResults();
}

function loadCbtResults() {
  msg('cbtResultsMsg', '', 'Loading...');
  $('cbtResultsBody').innerHTML = '';
  return call('cbtReport', { paperId: state.cbt.current }).then(function (r) {
    if (!r || !r.success) { msg('cbtResultsMsg', 'error', (r && r.error) || 'Could not load the results.'); return; }
    state.cbt.report = r;
    $('cbtResultsTitle').textContent = 'Results: ' + (r.title || (r.year + ' ' + r.paperId));
    msg('cbtResultsMsg', '', r.showMarks ? '' : 'Marks appear here once the paper has closed.');
    const s = r.summary;
    let html = '<div class="stats">' +
      '<div class="stat"><b>' + s.handedIn + '/' + s.pupils + '</b><span>Handed in</span></div>' +
      '<div class="stat"><b>' + s.sitting + '</b><span>Sitting now</span></div>' +
      '<div class="stat"><b>' + s.notStarted + '</b><span>Not started</span></div>' +
      '<div class="stat"><b>' + s.leftPage + '</b><span>Left the page</span></div>' +
      (r.showMarks ? '<div class="stat"><b>' + (s.averagePct === null ? '–' : s.averagePct + '%') + '</b><span>Average</span></div>' : '') +
      '</div>';
    html += '<p class="muted">Marked against the answers as they stand now, so a corrected answer corrects every mark. ' +
      'A pupil whose time ran out without handing in is marked on what was saved. ' +
      '<b>Left the page</b> counts each time the pupil switched tab or app, or minimised the window, and how long they were away in all.</p>';
    if (r.canGiveTime) html += cbtGiveTimeHtml(r);
    html += '<div class="tableWrap"><table><thead><tr><th>Pupil</th><th>Class</th><th>State</th><th>Answered</th>' +
      (r.showMarks ? '<th>Score</th>' : '') + '<th>Time taken</th><th>Left the page</th>' +
      (r.canGiveTime ? '<th>Time</th>' : '') + '</tr></thead><tbody>' +
      r.students.map(function (x) {
        const flags = /handed_in_after_time/.test(x.flags || '') ? ' <span class="chip Closed">after time</span>' : '';
        const left = x.timesLeft ? '<span class="pct ' + (x.timesLeft > 2 ? 'weak' : 'mid') + '">' + x.timesLeft +
          (x.timesLeft === 1 ? ' time' : ' times') + '</span><br><span class="muted">' + mmssAway(x.secondsAway) + ' away</span>'
          : (x.state === 'not_started' ? '<span class="muted">–</span>' : 'Never');
        return '<tr><td>' + esc(x.name) + '<br><span class="muted">' + esc(x.studentId) + '</span></td>' +
          '<td>' + esc(x.className) + '</td><td>' + (CBT_STATE_WORDS[x.state] || x.state) + flags +
          (x.endsLabel ? '<br><span class="muted">until ' + esc(x.endsLabel.replace(/^.*, /, '')) + '</span>' : '') +
          (x.timeGiven && x.timeGiven.length ? '<br><span class="chip">time given</span>' + x.timeGiven.map(function (t) {
            return '<br><span class="muted">' + esc(t) + '</span>';
          }).join('') : '') + '</td>' +
          '<td>' + (x.state === 'not_started' ? '–' : x.answered + '/' + x.total) + '</td>' +
          (r.showMarks ? '<td>' + (x.score === null || x.score === undefined ? '–' : x.score + '/' + x.total + ' ' + pct(x.percent)) + '</td>' : '') +
          '<td>' + (x.state === 'not_started' ? '–' : x.minutesTaken + ' min') + '</td><td>' + left + '</td>' +
          (r.canGiveTime ? '<td style="white-space:nowrap">' + cbtTimeButtons(x) + '</td>' : '') + '</tr>';
      }).join('') + '</tbody></table></div>';
    $('cbtResultsBody').innerHTML = html;
  }).catch(function () { msg('cbtResultsMsg', 'error', 'Could not reach the server.'); });
}

/* ---- giving one pupil time ----
   For the pupil logged out when the clock ran out, the one whose device died,
   or the one who came in late to a paper that closed on time. Only the people
   who schedule papers see these buttons. Every grant is recorded against the
   pupil, with who gave it, and shows in this table. */

function cbtGiveTimeHtml(r) {
  const m = state.cbt.giveMinutes || 15;
  return '<div class="bankNote"><b>A pupil short of time?</b> <b>Give more time</b> or <b>Let them continue</b> keeps ' +
    'the answers they saved and adds the minutes below: to what they have left if they are still sitting, otherwise from now. ' +
    '<b>Start again</b> clears their answers and gives the paper\'s full ' + r.minutes + ' minutes from now. ' +
    '<b>Let them sit it</b> does the same for a pupil who never started. Each works even after the paper has closed, ' +
    'for that pupil only, and they need the start code to get back in.</div>' +
    '<div class="row"><div><label for="cbtGiveMinutes">Minutes to give</label>' +
    '<input id="cbtGiveMinutes" type="number" min="1" max="600" value="' + m + '"></div></div>';
}

function cbtTimeButtons(x) {
  const b = function (act, label) {
    return '<button class="small" type="button" data-time-act="' + act + '" data-id="' + esc(x.studentId) +
      '" data-name="' + esc(x.name) + '">' + label + '</button> ';
  };
  if (x.state === 'not_started') return b('sit', 'Let them sit it');
  if (x.state === 'handed_in') return b('more', 'Let them continue') + b('again', 'Start again');
  if (x.state === 'time_up') return b('more', 'Give more time') + b('again', 'Start again');
  return b('more', 'Give more time');
}

function giveCbtTime(btn) {
  const act = btn.getAttribute('data-time-act'), id = btn.getAttribute('data-id'), name = btn.getAttribute('data-name');
  const r = state.cbt.report;
  const minutes = Number($('cbtGiveMinutes').value);
  if (act === 'more' && !(minutes >= 1 && minutes <= 600 && Math.round(minutes) === minutes)) {
    msg('cbtResultsMsg', 'error', 'Type the minutes to give, a whole number from 1 to 600.');
    return;
  }
  const question = act === 'more'
    ? 'Give ' + name + ' ' + minutes + ' more minute' + (minutes === 1 ? '' : 's') + '?\n\n' +
      'The answers they saved stay. If the paper was handed in when their time ran out, it is reopened.'
    : act === 'again'
    ? 'Start ' + name + '\'s paper again from the beginning?\n\n' +
      'Their answers so far are deleted, and they get the full ' + r.minutes + ' minutes from now.'
    : 'Let ' + name + ' sit the paper now?\n\nThey get the full ' + r.minutes + ' minutes from now.';
  if (!window.confirm(question)) return;
  state.cbt.giveMinutes = minutes || state.cbt.giveMinutes;
  btn.disabled = true;
  msg('cbtResultsMsg', '', 'Saving...');
  const body = { paperId: state.cbt.current, studentId: id };
  if (act === 'more') body.minutes = minutes;
  else body.fresh = true;
  call('cbtGiveTime', body).then(function (g) {
    btn.disabled = false;
    if (!g || !g.success) { msg('cbtResultsMsg', 'error', (g && g.error) || 'Could not give the time.'); return; }
    const text = (act === 'more' ? g.name + ' can carry on until ' + g.endsLabel + '.'
      : act === 'again' ? g.name + ' starts again, with ' + g.minutes + ' minutes until ' + g.endsLabel + '.'
      : g.name + ' can sit the paper now, with ' + g.minutes + ' minutes until ' + g.endsLabel + '.') +
      ' They open the exam in the portal and type the start code: ' + g.startCode + '.';
    /* The table redraws with the new state; the message is set after it so the
       redraw does not wipe it. */
    loadCbtResults().then(function () { msg('cbtResultsMsg', 'ok', text); });
    loadCbtPapers();
  }).catch(function () {
    btn.disabled = false;
    msg('cbtResultsMsg', 'error', 'Could not reach the server. Nothing was changed.');
  });
}

/* For entering marks elsewhere (the Results system). Plain CSV, opens in Sheets
   or Excel. */
function downloadCbtCsv() {
  const r = state.cbt.report;
  if (!r) return;
  /* Names typed by people go into a spreadsheet: a leading = + @ or - would be
     read as a formula, so they are made harmless the same way as elsewhere. */
  const q = function (v) {
    let t = String(v === null || v === undefined ? '' : v);
    if (typeof v === 'string') t = t.replace(/^([=+@])/, ' $1').replace(/^-/, '‑');
    return /[",\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
  };
  const rows = [['Student ID', 'Pupil', 'Class', 'State', 'Answered', 'Score', 'Out of', 'Percent', 'Minutes', 'Times left page', 'Seconds away']];
  r.students.forEach(function (x) {
    rows.push([x.studentId, x.name, x.className, CBT_STATE_WORDS[x.state] || x.state, x.answered === undefined ? '' : x.answered,
      x.score === null || x.score === undefined ? '' : x.score, x.total || r.questions, x.percent === null || x.percent === undefined ? '' : x.percent,
      x.minutesTaken === undefined ? '' : x.minutesTaken, x.timesLeft || 0, x.secondsAway || 0]);
  });
  const blob = new Blob([rows.map(function (row) { return row.map(q).join(','); }).join('\r\n')], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = r.paperId + '-results.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/* ---------- tabs and wiring ---------- */

function showTab(name) {
  state.tab = name;
  ['assignments', 'reports', 'bank', 'students', 'cbt'].forEach(function (t) {
    $('tab-' + t).classList.toggle('hidden', t !== name);
  });
  document.querySelectorAll('.tabs button').forEach(function (b) {
    b.classList.toggle('on', b.getAttribute('data-tab') === name);
  });
  if (name === 'reports') fillReportPicker();
  if (name === 'cbt') loadCbtPapers();
  window.scrollTo(0, 0);
}

function wire() {
  $('signInForm').addEventListener('submit', function (e) {
    e.preventDefault();
    trySignIn($('staffEmail').value, $('staffCode').value);
  });
  $('signOutBtn').addEventListener('click', signOut);
  $('refreshBtn').addEventListener('click', function () {
    msg('listMsg', '', 'Refreshing...');
    reload(function () { msg('listMsg', 'ok', 'Up to date.'); });
  });

  document.querySelector('.tabs').addEventListener('click', function (e) {
    const t = e.target.getAttribute && e.target.getAttribute('data-tab');
    if (t) showTab(t);
  });

  $('newMode').addEventListener('change', function () {
    $('newPointsWrap').classList.toggle('hidden', $('newMode').value === 'Self-Check');
    toggleExamSetup();
    renderNewTopicPicker();
  });
  $('pickOnlyReady').addEventListener('change', renderNewTopicPicker);
  $('topicPicker').addEventListener('click', function (e) {
    const b = e.target.closest ? e.target.closest('.preview') : null;
    if (b) { e.preventDefault(); openPreview(b.getAttribute('data-outcomes').split(','), b.getAttribute('data-name')); }
  });
  $('previewClose').addEventListener('click', function () { $('previewBox').classList.add('hidden'); });
  $('previewMore').addEventListener('click', loadPreview);
  $('pickClear').addEventListener('click', function () {
    $('topicPicker').querySelectorAll('input:checked').forEach(function (b) { b.checked = false; });
    updateCount('topicPicker', 'pickCount');
  });
  $('topicPicker').addEventListener('change', function () { updateCount('topicPicker', 'pickCount'); });

  $('createPublishBtn').addEventListener('click', function () { createAssignment(true); });
  $('createDraftBtn').addEventListener('click', function () { createAssignment(false); });

  $('assignmentRows').addEventListener('click', function (e) {
    const b = e.target.closest ? e.target.closest('[data-act="status"]') : null;
    if (b) setStatus(b, b.getAttribute('data-id'), b.getAttribute('data-next'));
  });

  $('repLoadBtn').addEventListener('click', function () { loadClassReport(); });
  $('repBody').addEventListener('click', function (e) {
    const t = e.target.closest ? e.target.closest('[data-act="theory"]') : null;
    if (t) { saveTheoryScore(t, t.getAttribute('data-id'), t.getAttribute('data-paper')); return; }
    const b = e.target.closest ? e.target.closest('[data-act="merit"]') : null;
    if (b) giveMerit(b, b.getAttribute('data-id'), b.getAttribute('data-name'));
  });
  /* Enter saves the mark, which is how anyone types a column of marks. */
  $('repBody').addEventListener('keydown', function (e) {
    if (e.key !== 'Enter') return;
    const box = e.target.closest ? e.target.closest('[data-theory]') : null;
    if (!box) return;
    e.preventDefault();
    const btn = box.parentNode.querySelector('[data-act="theory"]');
    if (btn) saveTheoryScore(btn, box.getAttribute('data-theory'), box.getAttribute('data-paper'));
  });
  $('pracLoadBtn').addEventListener('click', loadPracticeReport);
  $('usageLoadBtn').addEventListener('click', loadUsageReport);

  $('bankOnlyPending').addEventListener('change', renderBankPicker);
  $('bankYear').addEventListener('change', renderBankPicker);
  $('pickSubject').addEventListener('change', function () { changeSubject(this.value); });
  $('bankSubject').addEventListener('change', function () { changeSubject(this.value); });
  $('pickYear').addEventListener('change', renderNewTopicPicker);
  $('examBoard').addEventListener('change', loadExamBlueprint);
  $('examSubject').addEventListener('change', loadExamBlueprint);
  $('bankClear').addEventListener('click', function () {
    $('bankPicker').querySelectorAll('input:checked').forEach(function (b) { b.checked = false; });
    updateCount('bankPicker', 'bankCount');
  });
  $('bankPicker').addEventListener('change', function () { updateCount('bankPicker', 'bankCount'); });
  $('promoteBtn').addEventListener('click', promote);
  $('promoteAllBtn').addEventListener('click', promoteAll);
  $('checkBtn').addEventListener('click', runCheck);

  $('cbtRefreshBtn').addEventListener('click', function () { loadCbtPapers('Up to date.'); });
  $('cbtRows').addEventListener('click', function (e) {
    const b = e.target.closest ? e.target.closest('[data-cbt-act]') : null;
    if (!b) return;
    const act = b.getAttribute('data-cbt-act'), id = b.getAttribute('data-id');
    if (act === 'review') openCbtReview(id);
    else if (act === 'schedule') openCbtSchedule(id);
    else openCbtResults(id);
  });
  document.querySelectorAll('[data-cbt-close]').forEach(function (b) {
    b.addEventListener('click', function () { cbtPanels(''); window.scrollTo(0, 0); });
  });
  $('cbtFilter').addEventListener('change', renderCbtReview);
  $('cbtReviewBody').addEventListener('click', function (e) {
    const b = e.target.closest ? e.target.closest('.cbtOpt') : null;
    if (b && !b.disabled) setCbtKey(b);
  });
  $('cbtSaveSchedule').addEventListener('click', function () { saveCbtSchedule('schedule'); });
  $('cbtSaveTeachers').addEventListener('click', function () { saveCbtSchedule('teachers'); });
  $('cbtWithdraw').addEventListener('click', function () { saveCbtSchedule('withdraw'); });
  $('cbtResultsRefresh').addEventListener('click', function () { loadCbtResults(); });
  $('cbtResultsBody').addEventListener('click', function (e) {
    const b = e.target.closest ? e.target.closest('[data-time-act]') : null;
    if (b && !b.disabled) giveCbtTime(b);
  });
  $('cbtResultsCsv').addEventListener('click', downloadCbtCsv);

  $('issueBtn').addEventListener('click', function () { issueCodes(false); });
  $('resetCodesBtn').addEventListener('click', function () { issueCodes(true); });
  $('showPupilsBtn').addEventListener('click', function () { loadPupilCodes(); });
  $('pupilCodes').addEventListener('click', function (e) {
    const b = e.target.closest ? e.target.closest('[data-code-act]') : null;
    if (b && !b.disabled) pupilCodeAction(b);
  });
  /* A list left open for one class must not take a click meant for another. */
  $('codeClass').addEventListener('change', function () {
    $('pupilCodes').innerHTML = '';
    msg('pupilMsg', '', '');
  });

  /* A link from the access email: ?email=...&code=... — sign in and strip it,
     exactly as the Results and Spark Points portals do. */
  const params = new URLSearchParams(location.search);
  if (params.get('email') && params.get('code')) {
    $('staffEmail').value = params.get('email');
    $('staffCode').value = params.get('code');
    history.replaceState({}, document.title, location.pathname);
    trySignIn(params.get('email'), params.get('code'));
    return;
  }

  let se, sc;
  try {
    se = localStorage.getItem(STORE_EMAIL) || sessionStorage.getItem(STORE_EMAIL);
    sc = localStorage.getItem(STORE_CODE) || sessionStorage.getItem(STORE_CODE);
  } catch (e) {}
  if (se && sc) {
    $('staffEmail').value = se;
    $('staffCode').value = sc;
    try { if (localStorage.getItem(STORE_EMAIL)) $('rememberMeToggle').checked = true; } catch (e) {}
    trySignIn(se, sc);
  }
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire);
else wire();
