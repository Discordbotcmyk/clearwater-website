const BY_GRADE = {
  10: [
    ['bio', 'Biology', 1], ['bca', 'Business Computer Applications', 2],
    ['geo', 'Geometry', 3], ['photo', 'Digital Photography', 4],
    ['us', 'US Studies', 5], ['eng', 'English Language Arts 10', 6],
    ['art', 'Art I', 7],
  ],
  11: [
    ['chem', 'Chemistry', 1], ['alg2', 'Algebra II', 2],
    ['eng', 'English Language Arts 11', 3], ['hist', 'World History', 4],
    ['pe', 'Physical Education', 5],
  ],
  12: [
    ['phys', 'Physics', 1], ['calc', 'Pre-Calculus', 2],
    ['eng', 'English Language Arts 12', 3], ['gov', 'Government', 4],
    ['econ', 'Economics', 5],
  ],
};

const all = [];
for (const [grade, list] of Object.entries(BY_GRADE)) {
  for (const [key, name, period] of list) {
    all.push({ id: `${grade}-${key}`, grade: Number(grade), key, name, period });
  }
}

const { db } = require('./db');
const apply = (c) => Object.assign(c, db.courseEdits?.[c.id], { banner: db.banners?.[c.id] || '' });
all.push(...(db.customCourses || []));
for (let n = all.length - 1; n >= 0; n--) if ((db.removedCourses || []).includes(all[n].id)) all.splice(n, 1);
all.forEach(apply);

module.exports = {
  apply,
  addCourse(name, grade) {
    const id = `${grade}-c${Date.now().toString(36)}`;
    const course = { id, grade, key: id, name, period: all.filter((c) => c.grade === grade).length + 1 };
    (db.customCourses ||= []).push({ ...course });
    all.push(apply(course));
  },
  removeCourse(id) {
    const index = all.findIndex((c) => c.id === id);
    if (index === -1) return;
    (db.removedCourses ||= []).push(id);
    all.splice(index, 1);
  },
  allCourses: () => all,
  coursesForGrade: (g) => all.filter((c) => c.grade === g),
  getCourse: (id) => all.find((c) => c.id === id),
};
