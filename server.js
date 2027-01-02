require('dotenv').config();
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const helmet = require('helmet');
const session = require('express-session');
const rateLimit = require('express-rate-limit');
const { getMemberAccess, getStaffMembers } = require('./bot/bot');
const notify_ = require('./bot/notify');
const { db, save, uid } = require('./db');
const { apply, addCourse, removeCourse, allCourses, coursesForGrade, getCourse } = require('./courses');
const { lookupRoblox, robloxAvatar } = require('./roblox');

db.nameRequests ||= [];
db.mailMsgs ||= {};
db.mailbox ||= {};
db.drafts ||= {};

const app = express();
const PAGES = ['about', 'campus', 'roster', 'careers'];
app.use((req, res, next) => {
  const [url, query] = req.url.split('?');
  const search = query ? '?' + query : '';
  if (url === '/index.html') return res.redirect(301, '/' + search);
  const name = url.slice(1).replace(/\.html$/, '');
  if (!PAGES.includes(name)) return next();
  if (url.endsWith('.html')) return res.redirect(301, `/${name}${search}`);
  req.url = `/${name}.html${search}`; // serve the file, but keep the clean address
  next();
});
app.use(require('./maintenance'));
const isProd = process.env.NODE_ENV === 'production';
const GRADES = [10, 11, 12];
// District Team always shows as District Team, even over a saved position.
const shownPosition = (p) => (p.isDistrict ? 'District Team' : p.positionOverride || p.rolePosition);
const POSITIONS = ['District Team', 'Campus Leadership', 'Discipline Team', 'Guidance Counselor', 'Office Manager', 'Office Secretary', 'Instructional'];
const REASONS = [
  'Disrespect toward staff', 'Disruption in class', 'Tardy / skipping class',
  'Dress code violation', 'Cell phone / device misuse', 'Inappropriate language',
  'Bullying / harassment', 'Fighting / physical aggression', 'Academic dishonesty', 'Other',
];
const STATUSES = ['present', 'tardy_excused', 'tardy_unexcused', 'absent_unexcused', 'absent_excused'];

/* ---------- Security + parsing ---------- */
app.set('trust proxy', 1);
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'"],
      imgSrc: ["'self'", 'data:', 'https://*.rbxcdn.com'], // Roblox avatars
      formAction: ["'self'"],
      frameAncestors: ["'none'"],
      upgradeInsecureRequests: isProd ? [] : null,
    },
  },
}));
app.use('/api/staff/positions', express.json({ limit: '400kb' })); // logo uploads
app.use(['/api/staff/district', '/api/staff/banner', '/api/staff/positions'], express.json({ limit: '400kb' }));
app.use('/api/game', require('./gameapi')({ reasons: () => REASONS, effGrade: (s) => effGrade(s) }));
app.use(express.json({ limit: '50kb' }));
app.use(rateLimit({ windowMs: 60_000, max: 240 }));
app.use(session({
  name: 'khs.sid',
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', secure: isProd, maxAge: 1000 * 60 * 60 * 8 },
}));
app.use(express.static(path.join(__dirname, 'public')));

app.use('/api', (req, res, next) => {
  if (req.method !== 'GET' && req.get('x-requested-with') !== 'khs') {
    return res.status(403).json({ error: 'Forbidden' });
  }
  next();
});

/* ---------- Helpers ---------- */
const str = (v, max = 500) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const cleanName = (v) => { const s = str(v, 40); return /^\p{L}[\p{L}'\- ]*$/u.test(s) ? s : ''; };
const effGrade = (s) => s.gradeOverride ?? s.roleGrade;
const fullName = (s) => `${s.first} ${s.last}`;
const studentsInGrade = (g) => Object.values(db.students).filter((s) => effGrade(s) === g);
const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });
const me = (req) => req.session.user.discordId;
const A = (req) => req.session.user.access;
const notify = (id, text) => { (db.notifications[id] ||= []).push({ text, at: Date.now() }); };
const isStaff = (a) => a.isTeacher || a.isAdmin || a.isCounselor || a.isOffice || a.isDistrict || a.isDiscipline || a.isOpsAP;

// "Jane Smith" -> { first, last }. Returns null if a Discord name isn't a real name.
function parseName(display) {
  const parts = str(display, 80).split(/\s+/).filter(Boolean);
  if (parts.length < 2 || parts.length > 3 || !parts.every((p) => /^\p{L}[\p{L}'\-]*$/u.test(p))) return null;
  return { first: parts[0], last: parts.slice(1).join(' ') };
}
const rolePosition = (a) =>
  a.isDistrict ? 'District Team' : a.isAdmin ? 'Campus Leadership'
    : a.isDiscipline ? 'Discipline Team'
    : a.isCounselor ? 'Guidance Counselor'
      : a.isOfficeManager ? 'Office Manager'
        : a.isOfficeSecretary ? 'Office Secretary'
          : a.isTeacher ? 'Instructional' : null;
const subjectOf = (p) => [...new Set((p.courses || []).map((id) => getCourse(id)?.name).filter(Boolean))].join(' / ');
const staffName = (p) => (p.first ? `${p.first} ${p.last}` : p.displayName);

// Percent per quarter (null = N/A) and the overall course grade.
const round1 = (n) => Math.round(n * 10) / 10;
function courseGrades(courseId, studentId) {
  const quarters = {};
  const vals = [];
  for (const q of [1, 2, 3, 4]) {
    let earned = 0, possible = 0;
    for (const a of db.assignments) {
      if (a.courseId !== courseId || a.quarter !== q) continue;
      const s = db.scores[a.id]?.[studentId];
      if (typeof s === 'number') { earned += s; possible += a.points; }
    }
    quarters[q] = possible ? round1((earned / possible) * 100) : null;
    if (quarters[q] !== null) vals.push(quarters[q]);
  }
  const overall = vals.length ? round1(vals.reduce((x, y) => x + y, 0) / vals.length) : null;
  return { quarters, overall };
}

// Staff email: first letter of first name + last name @chs.edu (jsmith@chs.edu).
function makeEmail(p) {
  const clean = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, '');
  const base = (clean(p.first).slice(0, 1) + clean(p.last)) || 'staff';
  let email = `${base}@chs.edu`, n = 2;
  while (Object.values(db.staff).some((o) => o.id !== p.id && o.email === email)) email = `${base}${n++}@chs.edu`;
  return email;
}

/* ---------- Discord login ---------- */
app.get('/auth/login', (req, res) => {
  const type = req.query.type === 'staff' ? 'staff' : 'student';
  const state = crypto.randomBytes(16).toString('hex');
  req.session.oauthState = state;
  req.session.loginType = type;
  const params = new URLSearchParams({
    client_id: process.env.CLIENT_ID,
    redirect_uri: process.env.REDIRECT_URI,
    response_type: 'code',
    scope: 'identify',
    state,
  });
  res.redirect(`https://discord.com/oauth2/authorize?${params}`);
});

app.get('/auth/callback', async (req, res) => {
  const { code, state } = req.query;
  if (!code || !state || state !== req.session.oauthState) return res.status(400).send('Invalid login attempt.');
  try {
    const tokenRes = await fetch('https://discord.com/api/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: process.env.CLIENT_ID,
        client_secret: process.env.CLIENT_SECRET,
        grant_type: 'authorization_code',
        code,
        redirect_uri: process.env.REDIRECT_URI,
      }),
    });
    const token = await tokenRes.json();
    if (!token.access_token) return res.redirect('/?error=login');
    const user = await (await fetch('https://discord.com/api/users/@me', {
      headers: { Authorization: `Bearer ${token.access_token}` },
    })).json();

    const type = req.session.loginType;
    const fail = type === 'staff' ? 'nostaff' : 'nograde'; // popup message on the home page
    const access = await getMemberAccess(user.id);
    if (!access) return res.redirect(`/?error=${fail}`);
    if (type === 'student' ? !access.isStudent : !isStaff(access)) return res.redirect(`/?error=${fail}`);

    req.session.regenerate((err) => {
      if (err) return res.redirect('/?error=login');
      req.session.user = { discordId: user.id, type, access, checkedAt: Date.now() };
      res.redirect(type === 'student' ? '/student' : '/staff');
    });
  } catch (e) {
    console.error(e);
    res.redirect('/?error=login');
  }
});

app.get('/auth/logout', (req, res) => req.session.destroy(() => res.redirect('/')));

/* ---------- Access control ---------- */
app.use(async (req, res, next) => {
  const u = req.session.user;
  if (u && Date.now() - u.checkedAt > 5 * 60_000) {
    try {
      const a = await getMemberAccess(u.discordId);
      if (!a) return req.session.destroy(() => res.redirect('/'));
      u.access = a;
      u.checkedAt = Date.now();
    } catch { /* keep the old roles if Discord is briefly unreachable */ }
  }
  next();
});

const guard = (kind, api) => (req, res, next) => {
  const u = req.session.user;
  const ok = u && u.type === kind && (kind === 'student' ? u.access.isStudent : isStaff(u.access));
  if (ok) return next();
  return api ? bad(res, 'Not signed in', 401) : res.redirect(`/auth/login?type=${kind}`);
};
const page = (file) => (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.sendFile(path.join(__dirname, 'views', file));
};
app.get('/student', guard('student', false), page('student.html'));
app.get('/staff', guard('staff', false), page('staff.html'));

/* ================= STUDENT API ================= */
const S = express.Router();
app.use('/api/student', guard('student', true), S);
const student = (req) => db.students[me(req)];
const gradeOf = (req) => student(req)?.gradeOverride ?? A(req).grade;

S.use((req, res, next) => {
  const s = student(req);
  if (s && s.roleGrade !== A(req).grade) { s.roleGrade = A(req).grade; save(); }
  next();
});

S.get('/me', (req, res) => {
  const s = student(req);
  res.json({
    name: s ? fullName(s) : null,
    grade: gradeOf(req),
    notifications: (db.notifications[me(req)] || []).slice(-20).reverse(),
  });
});

S.post('/name', (req, res) => {
  if (student(req)) return bad(res, 'Your name is already set. Ask the office to change it.');
  const first = cleanName(req.body.first), last = cleanName(req.body.last);
  if (!first || !last) return bad(res, 'Enter your first and last name (letters only).');
  db.students[me(req)] = { id: me(req), first, last, roleGrade: A(req).grade };
  save();
  res.json({ ok: true });
});

S.post('/notifications/clear', (req, res) => { db.notifications[me(req)] = []; save(); res.json({ ok: true }); });

S.use((req, res, next) => (student(req) ? next() : bad(res, 'Enter your name first.', 403)));

S.get('/courses', (req, res) => res.json(coursesForGrade(gradeOf(req))));

S.get('/course/:id', (req, res) => {
  const c = getCourse(req.params.id);
  if (!c || c.grade !== gradeOf(req)) return bad(res, 'Course not found', 404);
  const sid = me(req);
  const materials = db.assignments.filter((a) => a.courseId === c.id).map((a) => {
    const sub = db.submissions.find((x) => x.assignmentId === a.id && x.studentId === sid);
    return {
      id: a.id, title: a.title, type: a.type, quarter: a.quarter, points: a.points,
      instructions: a.instructions,
      questions: a.questions.map((q) => ({ type: q.type, text: q.text, options: q.options })),
      submitted: Boolean(sub), answers: sub?.answers || null, score: db.scores[a.id]?.[sid] ?? null,
    };
  });
  // Members: every student at this course's grade level.
  const members = studentsInGrade(c.grade)
    .map((s) => ({ name: fullName(s), you: s.id === sid }))
    .sort((a, b) => a.name.localeCompare(b.name));
  res.json({ course: c, materials, members, grades: courseGrades(c.id, sid) });
});

S.post('/submit/:id', (req, res) => {
  const a = db.assignments.find((x) => x.id === req.params.id);
  const c = a && getCourse(a.courseId);
  if (!a || c.grade !== gradeOf(req)) return bad(res, 'Assignment not found', 404);
  const sid = me(req);
  if (db.submissions.some((x) => x.assignmentId === a.id && x.studentId === sid)) return bad(res, 'Already submitted.');
  const given = Array.isArray(req.body.answers) ? req.body.answers : [];
  const answers = a.questions.map((q, i) => str(given[i], 1000));
  db.submissions.push({ id: uid(), assignmentId: a.id, studentId: sid, answers, submittedAt: Date.now() });
  if (a.questions.length && a.questions.every((q) => q.type === 'mc')) {
    const right = a.questions.filter((q, i) => answers[i] === q.answer).length;
    (db.scores[a.id] ||= {})[sid] = Math.round((right / a.questions.length) * a.points * 100) / 100;
  }
  save();
  res.json({ ok: true });
});

S.post('/counseling', (req, res) => {
  const reason = ['academic', 'health', 'other'].includes(req.body.reason) ? req.body.reason : null;
  const details = str(req.body.details, 1000);
  if (!reason) return bad(res, 'Choose a reason.');
  if (reason === 'other' && !details) return bad(res, 'Tell the counselor what you need.');
  const s = student(req);
  db.counseling.push({
    id: uid(), studentId: s.id, studentName: fullName(s), grade: gradeOf(req),
    reason, details, extra: str(req.body.extra, 1000), pullTime: str(req.body.pullTime, 200),
    status: 'open', createdAt: Date.now(),
  });
  save();
  res.json({ ok: true });
});

/* ================= STAFF API ================= */
const T = express.Router();
app.use('/api/staff', guard('staff', true), T);

T.use((req, res, next) => {
  const a = A(req);
  const p = (db.staff[me(req)] ||= { id: me(req), courses: [] });
  Object.assign(p, {
    displayName: a.displayName, isTeacher: a.isTeacher, isAdmin: a.isAdmin,
    isCounselor: a.isCounselor, isOffice: a.isOffice, isDistrict: a.isDistrict, isDiscipline: a.isDiscipline, rolePosition: rolePosition(a), active: true,
  });
  req.profile = p;
  next();
});
const who = (req) => staffName(req.profile);

T.get('/me', (req, res) => {
  const a = A(req), p = req.profile;
  res.json({
    name: staffName(p), onboarded: Boolean(p.onboarded), reasons: REASONS, seeAll: seeAll(req),
    flags: { teacher: a.isTeacher, admin: a.isAdmin, counselor: a.isCounselor, office: a.isOffice, district: a.isDistrict, discipline: a.isDiscipline, titles: a.isDistrict || a.isOpsAP },
    position: shownPosition(p),
    email: p.email || null,
    detected: parseName(a.displayName),
    robloxUsername: p.robloxUsername || null,
    pendingNameRequest: db.nameRequests.find((r) => r.staffId === p.id && r.status === 'pending') || null,
    catalog: a.isTeacher && !p.onboarded ? allCourses() : [],
  });
});

// First sign-in setup: name, Roblox username (permanent) and courses taught.
T.post('/onboarding', async (req, res) => {
  const p = req.profile, a = A(req);
  if (p.onboarded) return bad(res, 'You have already finished setup.');
  const det = parseName(a.displayName);
  const first = det ? det.first : cleanName(req.body.first);
  const last = det ? det.last : cleanName(req.body.last);
  if (!first || !last) return bad(res, 'Enter your first and last name (your roleplay name).');
  const uname = str(req.body.roblox, 20);
  if (!/^[A-Za-z0-9_]{3,20}$/.test(uname)) return bad(res, 'Enter your Roblox username (not your display name).');
  let courses = [];
  if (a.isTeacher && allCourses().length) {
    courses = [...new Set((Array.isArray(req.body.courses) ? req.body.courses : []).filter((id) => getCourse(id)))];
    if (!courses.length) return bad(res, 'Choose at least one course you teach.');
  }
  const rb = await lookupRoblox(uname);
  if (!rb) return bad(res, 'We could not find that Roblox username. Check the spelling and try again.');
  Object.assign(p, { first, last, robloxUsername: rb.name, robloxId: rb.id, avatar: rb.avatar, onboarded: true });
  if (a.isTeacher) p.courses = courses;
  p.email = makeEmail(p);
  save();
  res.json({ ok: true });
});

// Everything below requires finishing setup first.
T.use((req, res, next) => (req.profile.onboarded ? next() : bad(res, 'Finish your setup first.', 403)));
T.use((req, res, next) => {
  if (!req.profile.email?.endsWith('@chs.edu')) { req.profile.email = makeEmail(req.profile); save(); }
  next();
});

const seeAll = (req) => A(req).isAdmin || A(req).isCounselor || A(req).isOffice || A(req).isDiscipline;
// Only the course's own instructor can post materials.
const isInstructor = (req, cid) => A(req).isTeacher && db.staff[me(req)].courses.includes(cid);
// Campus leadership can also grade and edit any course.
const canTeach = (req, cid) => A(req).isAdmin || isInstructor(req, cid);
const canAttend = (req, cid) => canTeach(req, cid) || A(req).isCounselor || A(req).isOffice;
const adminOnly = (req, res, next) => (A(req).isAdmin ? next() : bad(res, 'Administrators only', 403));
const myGrades = (req) => (seeAll(req) ? GRADES : [...new Set(db.staff[me(req)].courses.map((id) => getCourse(id)?.grade))]);

T.get('/courses', (req, res) => res.json({ all: allCourses(), mine: db.staff[me(req)].courses }));

// Only the Instructional team chooses which courses they teach.
T.post('/my-courses', (req, res) => {
  if (!A(req).isTeacher) return bad(res, 'Only instructional staff choose courses.', 403);
  const ids = (Array.isArray(req.body.courses) ? req.body.courses : []).filter((id) => getCourse(id));
  db.staff[me(req)].courses = [...new Set(ids)];
  save();
  res.json({ ok: true });
});

/* ---- Name change requests ---- */
T.post('/name-request', (req, res) => {
  const first = cleanName(req.body.first), last = cleanName(req.body.last);
  if (!first || !last) return bad(res, 'Enter a first and last name.');
  if (db.nameRequests.some((r) => r.staffId === me(req) && r.status === 'pending')) return bad(res, 'You already have a pending request.');
  db.nameRequests.push({
    id: uid(), staffId: me(req), oldName: who(req), first, last,
    reason: str(req.body.reason, 300), status: 'pending', createdAt: Date.now(),
  });
  save();
  res.json({ ok: true });
});

T.get('/name-requests', adminOnly, (req, res) => res.json({ requests: [...db.nameRequests].reverse() }));

T.post('/name-requests/:id/:action', adminOnly, (req, res) => {
  const r = db.nameRequests.find((x) => x.id === req.params.id);
  if (!r || r.status !== 'pending' || !['approve', 'deny'].includes(req.params.action)) return bad(res, 'Request not found.', 404);
  if (req.params.action === 'approve' && db.staff[r.staffId]) {
    const p = db.staff[r.staffId];
    p.first = r.first;
    p.last = r.last;
    p.email = makeEmail(p);
  }
  r.status = req.params.action === 'approve' ? 'approved' : 'denied';
  r.reviewedBy = who(req);
  save();
  res.json({ ok: true });
});

/* ---- Roster management (administrators) ---- */
T.get('/roster', (req, res, next) => rosterViewer(req, res, next), (req, res) => {
  res.json({
    positions: POSITIONS,
    staff: Object.values(db.staff).map((p) => ({
      id: p.id, name: staffName(p), rolePosition: p.rolePosition, override: p.positionOverride || '',
      active: p.active !== false, onboarded: Boolean(p.onboarded), roblox: p.robloxUsername || '', title: p.title || '', district: Boolean(p.isDistrict),
    })).sort((a, b) => a.name.localeCompare(b.name)),
  });
});

T.post('/roster/:id/position', adminOnly, (req, res) => {
  const p = db.staff[req.params.id];
  if (!p) return bad(res, 'Staff member not found', 404);
  const pos = str(req.body.position, 40);
  if (pos && !POSITIONS.includes(pos)) return bad(res, 'Invalid position.');
  if (pos) p.positionOverride = pos; else delete p.positionOverride;
  save();
  res.json({ ok: true });
});

// Re-checks everyone's Discord roles and adds new staff to the roster.
T.post('/roster/refresh', (req, res, next) => rosterViewer(req, res, next), async (req, res) => {
  try {
    const members = await getStaffMembers();
    const seen = new Set();
    let added = 0, updated = 0, needSignIn = 0;
    for (const m of members) {
      seen.add(m.id);
      let p = db.staff[m.id];
      if (!p) {
        const n = parseName(m.displayName);
        if (!n) needSignIn++; // listed by their Discord name until they sign in
        p = db.staff[m.id] = { id: m.id, courses: [], ...(n || {}), onboarded: false };
        added++;
      } else if (!p.first) {
        const n = parseName(m.displayName);
        if (n) { p.first = n.first; p.last = n.last; }
      }
      Object.assign(p, {
        displayName: m.displayName, isTeacher: m.access.isTeacher, isAdmin: m.access.isAdmin,
        isCounselor: m.access.isCounselor, isOffice: m.access.isOffice, isDistrict: m.access.isDistrict, isDiscipline: m.access.isDiscipline,
        rolePosition: rolePosition(m.access), active: true,
      });
      if (p.robloxId) p.avatar = (await robloxAvatar(p.robloxId)) || p.avatar || '';
      updated++;
    }
    for (const p of Object.values(db.staff)) if (!seen.has(p.id)) p.active = false;
    save();
    res.json({ added, updated, needSignIn });
  } catch (e) {
    console.error(e);
    bad(res, 'Could not reach Discord. Try again in a moment.', 502);
  }
});

/* ---- Courses, materials, attendance, grades ---- */
T.get('/course/:id', (req, res) => {
  const c = getCourse(req.params.id);
  if (!c) return bad(res, 'Course not found', 404);
  if (!canTeach(req, c.id) && !seeAll(req)) return bad(res, 'Not allowed', 403);
  const assignments = db.assignments.filter((a) => a.courseId === c.id);
  const ids = new Set(assignments.map((a) => a.id));
  res.json({
    course: c, assignments,
    students: studentsInGrade(c.grade).map((s) => ({ id: s.id, name: fullName(s) })).sort((a, b) => a.name.localeCompare(b.name)),
    scores: Object.fromEntries(Object.entries(db.scores).filter(([k]) => ids.has(k))),
    submissions: db.submissions.filter((s) => ids.has(s.assignmentId)),
    perms: { teach: canTeach(req, c.id), materials: isInstructor(req, c.id), attend: canAttend(req, c.id) },
  });
});

T.post('/assignment', (req, res) => {
  const b = req.body, c = getCourse(b.courseId);
  if (!c || !isInstructor(req, c.id)) return bad(res, 'Only the instructor of this course can post materials.', 403);
  const title = str(b.title, 120);
  const type = ['assignment', 'quiz', 'test'].includes(b.type) ? b.type : null;
  const quarter = Number(b.quarter), points = Number(b.points);
  if (!title || !type || ![1, 2, 3, 4].includes(quarter) || !(points > 0 && points <= 1000)) {
    return bad(res, 'Fill in the title, type, quarter and points.');
  }
  const questions = (Array.isArray(b.questions) ? b.questions : []).slice(0, 50).map((q) => {
    const text = str(q.text, 500);
    if (!text) return null;
    if (q.type === 'mc') {
      const options = (Array.isArray(q.options) ? q.options : []).map((o) => str(o, 200)).filter(Boolean).slice(0, 6);
      const answer = str(q.answer, 200);
      return options.length >= 2 && options.includes(answer) ? { type: 'mc', text, options, answer } : null;
    }
    return { type: 'short', text, options: [], answer: '' };
  });
  if (questions.some((q) => !q)) return bad(res, 'Every question needs text, and multiple choice needs 2+ options and a correct answer.');
  const a = { id: uid(), courseId: c.id, title, type, quarter, points, instructions: str(b.instructions, 2000), questions, createdBy: me(req), createdByDistrict: Boolean(A(req).isDistrict), createdAt: Date.now() };
  db.assignments.push(a);
  studentsInGrade(c.grade).forEach((s) => notify(s.id, `New ${type} in ${c.name}: ${title}`));
  save();
  res.json({ ok: true });
});

T.post('/score', (req, res) => {
  const a = db.assignments.find((x) => x.id === req.body.assignmentId);
  const c = a && getCourse(a.courseId);
  const s = db.students[req.body.studentId];
  if (!a || !s || effGrade(s) !== c.grade || !canTeach(req, c.id)) return bad(res, 'Not allowed', 403);
  const score = req.body.score;
  if (score === null) { delete (db.scores[a.id] || {})[s.id]; }
  else if (typeof score === 'number' && score >= 0 && score <= a.points) { (db.scores[a.id] ||= {})[s.id] = score; }
  else return bad(res, `Score must be between 0 and ${a.points}.`);
  save();
  res.json({ ok: true });
});

T.get('/attendance/:id', (req, res) => {
  const c = getCourse(req.params.id);
  if (!c || (!canTeach(req, c.id) && !seeAll(req))) return bad(res, 'Not allowed', 403);
  const date = str(req.query.date, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return bad(res, 'Pick a valid date.');
  res.json(db.attendance[c.id]?.[date] || {});
});

T.post('/attendance/:id', (req, res) => {
  const c = getCourse(req.params.id);
  if (!c || !canAttend(req, c.id)) return bad(res, 'Not allowed', 403);
  const date = str(req.body.date, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return bad(res, 'Pick a valid date.');
  const day = ((db.attendance[c.id] ||= {})[date] ||= {});
  for (const [sid, st] of Object.entries(req.body.records || {})) {
    const s = db.students[sid];
    if (s && effGrade(s) === c.grade && STATUSES.includes(st)) day[sid] = st;
  }
  save();
  res.json({ ok: true });
});

/* ---- Discipline ---- */
T.get('/students/search', (req, res) => {
  const q = str(req.query.q, 40).toLowerCase();
  if (q.length < 2) return res.json({ students: [] });
  const grades = myGrades(req);
  res.json({
    students: Object.values(db.students)
      .filter((s) => grades.includes(effGrade(s)) && fullName(s).toLowerCase().includes(q))
      .slice(0, 8).map((s) => ({ id: s.id, name: fullName(s), grade: effGrade(s) })),
  });
});

T.post('/discipline', (req, res) => {
  const s = db.students[req.body.studentId];
  const reason = str(req.body.reason, 100), narrative = str(req.body.narrative, 3000);
  if (!s || !myGrades(req).includes(effGrade(s))) return bad(res, 'Choose a student from the list.');
  if (!REASONS.includes(reason) || !narrative) return bad(res, 'Choose a reason and describe what happened.');
  db.discipline.push({
    id: uid(), studentId: s.id, studentName: fullName(s), grade: effGrade(s), reason, narrative,
    by: who(req), byId: me(req), status: 'pending', createdAt: Date.now(),
  });
  save();
  res.json({ ok: true });
});

const disciplineOrAdmin = (req, res, next) => (A(req).isDiscipline || A(req).isAdmin ? next() : bad(res, 'Not allowed', 403));
T.get('/discipline', disciplineOrAdmin, (req, res) => res.json({ referrals: [...db.discipline].reverse() }));
T.post('/discipline/:id/handle', disciplineOrAdmin, (req, res) => {
  const d = db.discipline.find((x) => x.id === req.params.id);
  if (!d) return bad(res, 'Not found', 404);
  if (d.status !== 'pending') return bad(res, 'This referral was already handled.');
  d.status = 'handled'; d.handledBy = who(req);
  // Tell the person who wrote it through the portal mail.
  const mid = uid();
  db.mailMsgs[mid] = {
    id: mid, from: me(req), to: [d.byId], cc: [], bcc: [], sentAt: Date.now(),
    subject: `Referral handled: ${d.studentName}`,
    body: `Your referral for ${d.studentName} (${d.reason}) was handled by ${d.handledBy}.`,
  };
  (db.mailbox[d.byId] ||= []).push({ mid, folder: 'inbox', read: false, starred: false });
  notify_.mailAlert(d.byId);
  save();
  res.json({ ok: true });
});

/* ---- Counseling inbox ---- */
const counselorOrAdmin = (req, res, next) => (A(req).isCounselor || A(req).isAdmin ? next() : bad(res, 'Not allowed', 403));
T.get('/counseling', (req, res, next) => (A(req).isDiscipline ? next() : counselorOrAdmin(req, res, next)), (req, res) => res.json({ requests: [...db.counseling].reverse() }));
T.post('/counseling/:id/handle', counselorOrAdmin, (req, res) => {
  const r = db.counseling.find((x) => x.id === req.params.id);
  if (!r) return bad(res, 'Not found', 404);
  r.status = 'handled'; r.handledBy = who(req); save();
  notify(r.studentId, 'A counselor has reviewed your counseling request.');
  res.json({ ok: true });
});

/* ---- Student records (admin / counselor / office) ---- */
const needSeeAll = (req, res, next) => (seeAll(req) ? next() : bad(res, 'Not allowed', 403));

T.get('/students', needSeeAll, (req, res) => {
  const g = Number(req.query.grade);
  res.json({
    students: Object.values(db.students)
      .filter((s) => !GRADES.includes(g) || effGrade(s) === g)
      .map((s) => ({ id: s.id, name: fullName(s), grade: effGrade(s) }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  });
});

// Student page: counseling requests, courses + current grades, and discipline history.
T.get('/student/:id', needSeeAll, (req, res) => {
  const s = db.students[req.params.id];
  if (!s) return bad(res, 'Student not found', 404);
  const courses = coursesForGrade(effGrade(s)).map((c) => ({ id: c.id, name: c.name, ...courseGrades(c.id, s.id) }));
  res.json({
    id: s.id, name: fullName(s), grade: effGrade(s), courses,
    counseling: A(req).isCounselor || A(req).isAdmin || A(req).isDiscipline ? db.counseling.filter((r) => r.studentId === s.id).reverse() : null,
    discipline: A(req).isAdmin || A(req).isDiscipline ? db.discipline.filter((d) => d.studentId === s.id).reverse() : null,
  });
});

T.post('/student/:id/grade', adminOnly, (req, res) => {
  const s = db.students[req.params.id], g = Number(req.body.grade);
  if (!s || !GRADES.includes(g)) return bad(res, 'Invalid grade level.');
  s.gradeOverride = g; save();
  res.json({ ok: true });
});

T.get('/teachers', adminOnly, (req, res) => {
  res.json({
    staff: Object.values(db.staff).map((p) => ({
      name: staffName(p), isTeacher: p.isTeacher, isAdmin: p.isAdmin, isCounselor: p.isCounselor, isOffice: p.isOffice,
      courses: (p.courses || []).map((id) => getCourse(id)?.name + ' (Gr ' + getCourse(id)?.grade + ')'),
    })),
  });
});

/* ---- District Team: usernames, pictures, courses ---- */
const titleEditor = (req, res, next) => (A(req).isDistrict || A(req).isOpsAP ? next() : bad(res, 'Not allowed', 403));
const rosterViewer = (req, res, next) => (A(req).isAdmin || A(req).isOpsAP ? next() : bad(res, 'Not allowed', 403));
const districtOnly = (req, res, next) => (A(req).isDistrict ? next() : bad(res, 'District Team only', 403));
const picture = (v) => typeof v === 'string' && v.length < 300_000 && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(v);

T.get('/district', districtOnly, (req, res) => res.json({
  courses: allCourses(),
  staff: Object.values(db.staff).map((p) => ({ id: p.id, name: staffName(p), roblox: p.robloxUsername || '', position: shownPosition(p) || '', title: p.title || '', active: p.active !== false }))
    .sort((a, b) => a.name.localeCompare(b.name)),
}));

T.post('/district/staff/:id', districtOnly, async (req, res) => {
  const p = db.staff[req.params.id];
  if (!p) return bad(res, 'Staff member not found', 404);
  const uname = str(req.body.roblox, 20);
  if (req.body.picture && !picture(req.body.picture)) return bad(res, 'Picture must be a PNG, JPG or WEBP under 200 KB.');
  if (uname && uname !== p.robloxUsername) {
    const rb = await lookupRoblox(uname);
    if (!rb) return bad(res, 'Roblox username not found.');
    Object.assign(p, { robloxUsername: rb.name, robloxId: rb.id, avatar: rb.avatar });
  }
  if (req.body.picture) p.customAvatar = req.body.picture;
  save();
  res.json({ ok: true });
});

T.post('/district/title/:id', titleEditor, (req, res) => {
  const p = db.staff[req.params.id];
  if (!p) return bad(res, 'Staff member not found', 404);
  p.title = str(req.body.title, 60);
  save();
  res.json({ ok: true });
});

T.post('/district/courses', districtOnly, (req, res) => {
  const name = str(req.body.name, 80), grade = Number(req.body.grade);
  if (!name || !GRADES.includes(grade)) return bad(res, 'Enter a course name and grade.');
  addCourse(name, grade);
  save();
  res.json({ ok: true });
});

T.delete('/district/course/:id', districtOnly, (req, res) => {
  if (!getCourse(req.params.id)) return bad(res, 'Course not found', 404);
  removeCourse(req.params.id);
  save();
  res.json({ ok: true });
});

T.post('/district/course/:id', districtOnly, (req, res) => {
  const c = getCourse(req.params.id), name = str(req.body.name, 80), grade = Number(req.body.grade);
  if (!c || !name || !GRADES.includes(grade)) return bad(res, 'Enter a course name and grade.');
  (db.courseEdits ||= {})[c.id] = { name, grade };
  apply(c);
  save();
  res.json({ ok: true });
});

T.post('/banner/:id', (req, res) => {
  const c = getCourse(req.params.id);
  if (!c || !isInstructor(req, c.id)) return bad(res, 'Only the course teacher can change the banner.', 403);
  if (!picture(req.body.picture)) return bad(res, 'Banner must be a PNG, JPG or WEBP under 200 KB.');
  (db.banners ||= {})[c.id] = req.body.picture;
  apply(c);
  save();
  res.json({ ok: true });
});

/* ---- Staff mail ---- */
const mailable = (p) => p && p.onboarded && p.active !== false && p.email;
const person = (id) => {
  const p = db.staff[id];
  return p ? { id, name: staffName(p), email: p.email || '', avatar: p.avatar || '' } : { id, name: 'Former staff member', email: '', avatar: '' };
};
const resolveIds = (arr) => [...new Set((Array.isArray(arr) ? arr : []).map((x) => str(x, 40)).filter((id) => mailable(db.staff[id])))].slice(0, 50);
const MB = (req) => (db.mailbox[me(req)] ||= []);
const MAIL_FOLDERS = ['inbox', 'starred', 'sent', 'drafts', 'archive', 'trash'];

// What this person is allowed to see of a message (BCC is only visible to the sender).
function mailItem(userId, e, full) {
  const m = db.mailMsgs[e.mid];
  if (!m) return null;
  return {
    mid: e.mid, folder: e.folder, read: e.read, starred: e.starred,
    from: person(m.from), to: m.to.map(person), cc: m.cc.map(person),
    bcc: m.from === userId ? m.bcc.map(person) : [],
    subject: m.subject || '(no subject)',
    preview: m.body.replace(/\s+/g, ' ').slice(0, 120),
    sentAt: m.sentAt,
    ...(full ? { body: m.body } : {}),
  };
}

T.get('/mail/directory', (req, res) => {
  res.json({
    people: Object.values(db.staff).filter(mailable).map((p) => ({
      id: p.id, name: staffName(p), email: p.email, avatar: p.avatar || '', position: shownPosition(p) || '',
    })).sort((a, b) => a.name.localeCompare(b.name)),
  });
});

T.get('/mail', (req, res) => {
  const f = MAIL_FOLDERS.includes(req.query.folder) ? req.query.folder : 'inbox';
  const q = str(req.query.q, 60).toLowerCase();
  const unread = MB(req).filter((e) => e.folder === 'inbox' && !e.read).length;

  if (f === 'drafts') {
    const drafts = (db.drafts[me(req)] || [])
      .filter((d) => !q || `${d.subject} ${d.body}`.toLowerCase().includes(q))
      .map((d) => ({
        draft: true, id: d.id, to: d.to.map(person), cc: d.cc.map(person), bcc: d.bcc.map(person),
        subject: d.subject || '(no subject)', rawSubject: d.subject, body: d.body,
        preview: d.body.replace(/\s+/g, ' ').slice(0, 120), sentAt: d.updatedAt,
      }))
      .sort((a, b) => b.sentAt - a.sentAt);
    return res.json({ messages: drafts, unread });
  }

  const messages = MB(req)
    .filter((e) => (f === 'starred' ? e.starred && e.folder !== 'trash' : e.folder === f))
    .map((e) => mailItem(me(req), e))
    .filter(Boolean)
    .filter((m) => !q || [m.subject, m.preview, m.from.name, ...m.to.map((x) => x.name)].join(' ').toLowerCase().includes(q))
    .sort((a, b) => b.sentAt - a.sentAt)
    .slice(0, 200);
  res.json({ messages, unread });
});

T.get('/mail/message/:mid', (req, res) => {
  const e = MB(req).find((x) => x.mid === req.params.mid);
  const item = e && mailItem(me(req), e, true);
  if (!item) return bad(res, 'Message not found', 404);
  if (!e.read) { e.read = true; save(); }
  res.json(item);
});

T.post('/mail/send', (req, res) => {
  const to = resolveIds(req.body.to), cc = resolveIds(req.body.cc), bcc = resolveIds(req.body.bcc);
  const subject = str(req.body.subject, 200), body = str(req.body.body, 10000);
  if (!to.length) return bad(res, 'Add at least one recipient in the To field.');
  if (!body) return bad(res, 'Write a message before sending.');
  const mid = uid();
  db.mailMsgs[mid] = { id: mid, from: me(req), to, cc, bcc, subject, body, sentAt: Date.now() };
  MB(req).push({ mid, folder: 'sent', read: true, starred: false });
  for (const id of new Set([...to, ...cc, ...bcc])) {
    (db.mailbox[id] ||= []).push({ mid, folder: 'inbox', read: false, starred: false });
  }
  for (const id of new Set([...to, ...cc, ...bcc])) if (id !== me(req)) notify_.mailAlert(id);
  if (req.body.draftId) db.drafts[me(req)] = (db.drafts[me(req)] || []).filter((d) => d.id !== req.body.draftId);
  save();
  res.json({ ok: true });
});

T.post('/mail/draft', (req, res) => {
  const list = (db.drafts[me(req)] ||= []);
  const data = {
    to: resolveIds(req.body.to), cc: resolveIds(req.body.cc), bcc: resolveIds(req.body.bcc),
    subject: str(req.body.subject, 200), body: str(req.body.body, 10000), updatedAt: Date.now(),
  };
  const d = list.find((x) => x.id === req.body.id);
  if (d) Object.assign(d, data);
  else {
    if (list.length >= 50) return bad(res, 'Too many drafts. Delete some first.');
    list.push({ id: uid(), ...data });
  }
  save();
  res.json({ ok: true });
});

T.post('/mail/action', (req, res) => {
  const ids = (Array.isArray(req.body.mids) ? req.body.mids : []).map((x) => str(x, 40)).slice(0, 200);
  const action = str(req.body.action, 12);
  const box = MB(req);
  const set = {
    star: (e) => { e.starred = true; },
    unstar: (e) => { e.starred = false; },
    read: (e) => { e.read = true; },
    unread: (e) => { e.read = false; },
    archive: (e) => { e.folder = 'archive'; },
    trash: (e) => { if (e.folder !== 'trash') e.prev = e.folder; e.folder = 'trash'; },
    restore: (e) => { e.folder = e.prev || 'inbox'; delete e.prev; },
  };
  if (action === 'delete') {
    db.mailbox[me(req)] = box.filter((e) => !(ids.includes(e.mid) && e.folder === 'trash'));
  } else if (action === 'deletedraft') {
    db.drafts[me(req)] = (db.drafts[me(req)] || []).filter((d) => !ids.includes(d.id));
  } else if (set[action]) {
    box.filter((e) => ids.includes(e.mid)).forEach(set[action]);
  } else {
    return bad(res, 'Unknown action.');
  }
  save();
  res.json({ ok: true });
});

/* ---- Careers management (admin) ---- */
// Only the person who added a position manages it. Positions added before this update have no owner.
const owns = (req, p) => Boolean(p) && (!p.createdBy || p.createdBy === me(req));
// District Team sees every position. A position posted by District Team can be handled by any District member.
const byDistrict = (p) => Boolean(p.createdByDistrict || db.staff[p.createdBy]?.isDistrict);
const canHandle = (req, p) => owns(req, p) || (Boolean(p) && A(req).isDistrict && byDistrict(p));
const canView = (req, p) => A(req).isDistrict || owns(req, p);
const myApplication = (req) => db.applications.find((a) => a.id === req.params.id && canHandle(req, db.positions.find((p) => p.id === a.positionId)));

function readPosition(body) {
  const title = str(body.title, 100), description = str(body.description, 3000);
  const questions = (Array.isArray(body.questions) ? body.questions : []).map((q) => str(q, 300)).filter(Boolean).slice(0, 15);
  const logo = typeof body.logo === 'string' ? body.logo : '';
  if (!title || !description) return { error: 'Add a position name and description.' };
  if (logo && !picture(logo)) return { error: 'Logo must be a PNG, JPG or WEBP under 200 KB.' };
  return { data: { title, description, questions, ...(logo && { logo }) } };
}

T.get('/careers', adminOnly, (req, res) => {
  const positions = db.positions.filter((p) => canView(req, p));
  const byId = new Map(positions.map((p) => [p.id, p]));
  res.json({
    positions: positions.map((p) => ({ ...p, canEdit: owns(req, p), postedBy: db.staff[p.createdBy] ? staffName(db.staff[p.createdBy]) : '' })),
    applications: db.applications.filter((a) => byId.has(a.positionId)).reverse()
      .map((a) => ({ ...a, canHandle: canHandle(req, byId.get(a.positionId)) })),
    archived: (db.archive || []).filter((p) => owns(req, p)).reverse(),
  });
});

T.post('/positions', adminOnly, (req, res) => {
  const { error, data } = readPosition(req.body);
  if (error) return bad(res, error);
  db.positions.push({ logo: '', ...data, id: uid(), createdBy: me(req), createdByDistrict: Boolean(A(req).isDistrict), createdAt: Date.now() });
  save();
  res.json({ ok: true });
});

// Edits go live 15 seconds after saving.
T.post('/positions/:id/edit', adminOnly, (req, res) => {
  if (!owns(req, db.positions.find((p) => p.id === req.params.id))) return bad(res, 'Not found', 404);
  const { error, data } = readPosition(req.body);
  if (error) return bad(res, error);
  setTimeout(() => {
    const p = db.positions.find((x) => x.id === req.params.id);
    if (p) { Object.assign(p, data); save(); }
  }, 15_000);
  res.json({ ok: true });
});

T.delete('/positions/:id', adminOnly, (req, res) => {
  const p = db.positions.find((x) => x.id === req.params.id);
  if (!owns(req, p)) return bad(res, 'Not found', 404);
  (db.archive ||= []).push(p);
  db.positions = db.positions.filter((x) => x !== p);
  save();
  res.json({ ok: true });
});

T.post('/positions/:id/restore', adminOnly, (req, res) => {
  const p = (db.archive || []).find((x) => x.id === req.params.id);
  if (!owns(req, p)) return bad(res, 'Not found', 404);
  db.archive = db.archive.filter((x) => x !== p);
  db.applications = db.applications.filter((a) => a.positionId !== p.id);
  db.positions.push(p);
  save();
  res.json({ ok: true });
});

T.post('/applications/:id/handle', adminOnly, async (req, res) => {
  const a = myApplication(req);
  if (!a || a.status !== 'awaiting') return bad(res, 'Not found', 404);
  const approve = req.body.decision === 'approve';
  if (!approve && req.body.decision !== 'deny') return bad(res, 'Choose approve or deny.');
  if (approve) {
    try { await notify_.acceptance(a.discord, a.positionTitle); } catch (e) { return bad(res, e.message); }
  }
  a.status = 'archived'; a.decision = approve ? 'approved' : 'denied'; a.handledBy = who(req); save();
  res.json({ ok: true });
});

// Only archived (already handled) applications can be deleted.
T.delete('/applications/:id', adminOnly, (req, res) => {
  const a = myApplication(req);
  if (!a) return bad(res, 'Not found', 404);
  if (a.status !== 'archived') return bad(res, 'Only archived applications can be deleted.');
  db.applications = db.applications.filter((x) => x.id !== a.id);
  save();
  res.json({ ok: true });
});

/* ================= PUBLIC API ================= */
app.get('/api/roster', (req, res) => {
  const staff = Object.values(db.staff)
    .filter((p) => p.active !== false && (p.first || p.displayName))
    .map((p) => {
      const position = shownPosition(p);
      return { name: staffName(p), last: p.last || p.displayName || '', position, title: p.title || '', subject: position === 'Instructional' ? subjectOf(p) : '', avatar: p.customAvatar || p.avatar || '' };
    })
    .filter((p) => p.position)
    .sort((a, b) => POSITIONS.indexOf(a.position) - POSITIONS.indexOf(b.position) || a.last.localeCompare(b.last))
    .map(({ last, ...rest }) => rest);
  res.json({ staff });
});

app.get('/api/careers', (req, res) => {
  res.json({ positions: db.positions.map(({ id, title, description, logo, questions }) => ({ id, title, description, logo, questions })) });
});

// Which of this browser's earlier applications are still waiting to be handled.
app.get('/api/careers/status', (req, res) => {
  const ids = str(req.query.ids, 400).split(',').slice(0, 20);
  res.json({ pending: db.applications.filter((a) => ids.includes(a.id) && a.status === 'awaiting').map((a) => a.id) });
});

app.post('/api/careers/apply', rateLimit({ windowMs: 3_600_000, max: 10 }), (req, res) => {
  const p = db.positions.find((x) => x.id === req.body.positionId);
  const name = str(req.body.name, 80), discord = str(req.body.discord, 60);
  if (!p || !name || !discord) return bad(res, 'Fill in your name and Discord username.');
  // One waiting application per person per position.
  if (db.applications.some((a) => a.positionId === p.id && a.status === 'awaiting' && a.discord.toLowerCase() === discord.toLowerCase())) {
    return bad(res, 'You already have an application waiting for this position.');
  }
  const given = Array.isArray(req.body.answers) ? req.body.answers : [];
  const id = uid();
  db.applications.push({
    id, positionId: p.id, positionTitle: p.title, name, discord,
    answers: p.questions.map((q, i) => ({ q, a: str(given[i], 2000) })),
    status: 'awaiting', createdAt: Date.now(),
  });
  save();
  res.json({ ok: true, id });
});

/* ---------- Errors ---------- */
app.use((err, req, res, next) => {
  console.error(err.message);
  res.status(err.status || 500).json({ error: err.status === 413 ? 'That upload is too large.' : 'Something went wrong.' });
});

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`Clearwater site running on port ${port}`));
