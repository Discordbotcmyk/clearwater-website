
const express = require('express');
const { db, save, uid } = require('./db');
const { coursesForGrade, getCourse } = require('./courses');
const { getMemberAccess } = require('./bot/bot');

const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const byRoblox = (list, id) => Object.values(list).find((p) => String(p.robloxId) === id);

module.exports = ({ reasons, effGrade }) => {
  const r = express.Router();
  r.use(express.json({ limit: '20kb' }));
  r.use((req, res, next) => {
    const key = process.env.GAME_API_KEY;
    if (!key || req.get('x-game-key') !== key) return res.status(403).json({ error: 'Game key is wrong or missing.' });
    next();
  });

  const student = (req, res) => {
    const s = byRoblox(db.students, req.params.id);
    if (!s) res.status(404).json({ error: 'You need to register first. Use /registration in the school Discord.' });
    return s;
  };

  const staff = async (req, res) => {
    const p = byRoblox(db.staff, req.params.id);
    const a = p && p.active !== false && (await getMemberAccess(p.id));
    if (a && (a.isTeacher || a.isAdmin || a.isCounselor || a.isOffice || a.isDiscipline)) return { p, a };
    res.status(404).json({ error: 'No staff account found. Sign in on the website first.' });
  };
  const name = (p) => (p.first ? `${p.first} ${p.last}` : p.displayName);

  r.get('/sis/:id', (req, res) => {
    const s = student(req, res);
    if (!s) return;
    const grade = effGrade(s);
    res.json({
      name: name(s), grade,
      courses: coursesForGrade(grade).map((c) => `Period ${c.period}: ${c.name}`),
      requests: db.counseling.filter((c) => c.studentId === s.id).slice(-5).map((c) => `${c.reason}: ${c.status}`),
    });
  });

  r.post('/sis/:id/counseling', (req, res) => {
    const s = student(req, res);
    if (!s) return;
    const reason = str(req.body.reason, 20).toLowerCase(), details = str(req.body.details, 500);
    if (!['academic', 'health', 'other'].includes(reason)) return res.status(400).json({ error: 'Type academic, health or other.' });
    if (reason === 'other' && !details) return res.status(400).json({ error: 'Tell the counselor what you need.' });
    db.counseling.push({ id: uid(), studentId: s.id, studentName: name(s), grade: effGrade(s), reason, details, extra: '', pullTime: '', status: 'open', createdAt: Date.now() });
    save();
    res.json({ ok: true });
  });

  const visible = ({ p, a }) => {
    const all = a.isAdmin || a.isDiscipline || a.isCounselor || a.isOffice;
    const grades = (p.courses || []).map((c) => getCourse(c)?.grade);
    return Object.values(db.students).filter((s) => all || grades.includes(effGrade(s)));
  };

  r.get('/staff/:id', async (req, res) => {
    const me = await staff(req, res);
    if (!me) return;
    res.json({
      name: name(me.p), position: me.p.title || me.p.rolePosition || 'Staff', reasons: reasons(),
      students: visible(me).map((s) => ({ id: s.id, name: `${name(s)} (${effGrade(s)})` })),
      referrals: db.discipline.filter((d) => d.byId === me.p.id).slice(-5).map((d) => `${d.studentName}: ${d.reason} (${d.status})`),
    });
  });

  r.post('/staff/:id/referral', async (req, res) => {
    const me = await staff(req, res);
    if (!me) return;
    const s = visible(me).find((x) => x.id === req.body.studentId);
    const reason = str(req.body.reason, 100), narrative = str(req.body.narrative, 1000);
    if (!s || !reasons().includes(reason) || !narrative) return res.status(400).json({ error: 'Choose a student and reason, then describe what happened.' });
    db.discipline.push({ id: uid(), studentId: s.id, studentName: name(s), grade: effGrade(s), reason, narrative, by: name(me.p), byId: me.p.id, status: 'pending', createdAt: Date.now() });
    save();
    res.json({ ok: true });
  });

  return r;
};
