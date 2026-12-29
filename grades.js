const { db } = require('./db');
const round = (n) => Math.round(n * 10) / 10;

// Percent per quarter (null = N/A) and the overall course grade.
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
    quarters[q] = possible ? round((earned / possible) * 100) : null;
    if (quarters[q] !== null) vals.push(quarters[q]);
  }
  const overall = vals.length ? round(vals.reduce((x, y) => x + y, 0) / vals.length) : null;
  return { quarters, overall };
}

module.exports = { courseGrades };