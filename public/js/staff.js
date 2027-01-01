(async () => {
  const ME = await api('/api/staff/me');
  const main = $('#main'), nav = $('#nav');
  $('#who').textContent = ME.name;
  $('#adminbadge').hidden = !ME.flags.admin;

  function links() {
    const l = [['courses', 'Courses'], ['discipline', 'Discipline']];
    if (ME.flags.counselor || ME.flags.admin || ME.flags.discipline) l.push(['counseling', 'Counseling']);
    if (ME.seeAll) l.push(['students', 'Students']);
    if (ME.flags.admin) l.push(['referrals', 'Referrals'], ['teachers', 'Teachers'], ['roster', 'Roster'], ['namereq', 'Name Requests'], ['careers', 'Careers']);
    if (ME.flags.discipline && !ME.flags.admin) l.push(['referrals', 'Referrals']);
    if (ME.flags.titles && !ME.flags.admin) l.push(['roster', 'Roster']);
    if (ME.flags.district) l.push(['district', 'District Team']);
    l.push(['mail', 'Mail'], ['profile', 'My Profile']);
    return l;
  }

  async function route() {
    const [page, arg] = (location.hash.slice(1) || 'courses').split('/');
    const base = page === 'course' ? 'courses' : page === 'student' ? 'students' : page;
    mount(nav, links().map(([k, label]) => h('a', { href: '#' + k, class: k === base ? 'active' : '' }, label)));
    mount(main, h('p', { class: 'muted' }, 'Loading…'));
    const views = {
      courses: vCourses, course: vCourse, discipline: vDiscipline, counseling: vCounseling, students: vStudents,
      student: vStudent, referrals: vReferrals, teachers: vTeachers, roster: vRoster, namereq: vNameRequests,
      careers: vCareers, mail: vMail, profile: vProfile, district: vDistrict,
    };
    try { await (views[page] || vCourses)(arg); } catch (e) { mount(main, h('p', { class: 'error' }, e.message)); }
  }

  /* ---------- First sign-in setup ---------- */
  function vOnboarding() {
    mount(nav);
    const first = h('input', { maxlength: 40 }), last = h('input', { maxlength: 40 });
    const roblox = h('input', { maxlength: 20, placeholder: 'Your Roblox username (not your display name)', autocomplete: 'off' });
    const err = h('p', { class: 'error' });
    const picker = ME.catalog.length ? [h('h2', {}, 'Which courses do you teach?'),
      [10, 11, 12].map((g) => h('fieldset', {}, h('legend', {}, 'Grade ' + g),
        ME.catalog.filter((c) => c.grade === g).map((c) => h('label', { class: 'check' }, h('input', { type: 'checkbox', value: c.id }), c.name))))] : null;
    const box = h('div', { class: 'panel' },
      h('h1', {}, 'Welcome to the Staff Portal'),
      ME.detected
        ? h('p', {}, 'We found your name from Discord: ', h('b', {}, `${ME.detected.first} ${ME.detected.last}`))
        : [h('p', { class: 'muted' }, 'Your Discord name is not a first and last name, so please enter your roleplay name.'), h('br'), field('First name', first), field('Last name', last)],
      h('br'), field('Roblox username', roblox),
      h('p', { class: 'muted' }, 'Your Roblox username is used for the staff roster and is permanent once you submit it.'),
      picker, err, h('br'),
      h('button', { class: 'btn', onclick: async () => {
        if (!confirm('Your Roblox username cannot be changed after you submit. Continue?')) return;
        err.textContent = '';
        try {
          await api('/api/staff/onboarding', { method: 'POST', body: {
            first: first.value, last: last.value, roblox: roblox.value,
            courses: [...box.querySelectorAll('input[type=checkbox]:checked')].map((i) => i.value),
          } });
          location.reload();
        } catch (e) { err.textContent = e.message; }
      } }, 'Submit'));
    mount(main, box);
  }

  /* ---------- Profile ---------- */
  async function vProfile() {
    const m = await api('/api/staff/me');
    const first = h('input', { maxlength: 40 }), last = h('input', { maxlength: 40 }), reason = h('input', { maxlength: 300 });
    const p = m.pendingNameRequest;
    mount(main, h('h1', {}, 'My Profile'),
      h('div', { class: 'panel' },
        h('p', {}, h('b', {}, 'Name: '), m.name),
        h('p', {}, h('b', {}, 'Position: '), m.position || '—'),
        h('p', {}, h('b', {}, 'School email: '), m.email || '—'),
        h('p', {}, h('b', {}, 'Roblox username: '), m.robloxUsername || '—', ' ', h('span', { class: 'tag' }, 'permanent'))),
      p ? h('div', { class: 'panel' }, h('h2', {}, 'Name change request pending'),
        h('p', {}, `You asked to change your name to ${p.first} ${p.last}. An administrator will review it.`))
        : h('div', { class: 'panel' }, h('h2', {}, 'Request a name change'),
          field('New first name', first), field('New last name', last), field('Reason (optional)', reason),
          h('button', { class: 'btn', onclick: async () => {
            try {
              await api('/api/staff/name-request', { method: 'POST', body: { first: first.value, last: last.value, reason: reason.value } });
              toast('Sent to the administrators'); vProfile();
            } catch (e) { toast(e.message); }
          } }, 'Send request')));
  }

  /* ---------- Courses ---------- */
  async function vCourses() {
    const d = await api('/api/staff/courses');
    const mine = d.all.filter((c) => d.mine.includes(c.id));
    const none = h('p', { class: 'muted' }, 'You have no available courses right now.');
    const parts = [];

    // Only the Instructional team chooses which courses they teach.
    if (ME.flags.teacher) {
      parts.push(h('h1', {}, 'My Courses'), mine.length ? h('div', { class: 'grid' }, mine.map((c) => courseCard(c, '#course/' + c.id))) : none);
      if (d.all.length) {
        const picker = h('details', { class: 'panel' }, h('summary', {}, 'Choose the courses I teach'),
          [10, 11, 12].map((g) => h('fieldset', {}, h('legend', {}, 'Grade ' + g),
            d.all.filter((c) => c.grade === g).map((c) => h('label', { class: 'check' }, h('input', { type: 'checkbox', value: c.id, checked: d.mine.includes(c.id) }), c.name)))),
          h('button', { class: 'btn', onclick: async () => {
            const ids = [...picker.querySelectorAll('input:checked')].map((i) => i.value);
            await api('/api/staff/my-courses', { method: 'POST', body: { courses: ids } });
            toast('Saved'); route();
          } }, 'Save my courses'));
        parts.push(h('br'), picker);
      }
    }

    // Campus leadership, counselors and office staff can open every course.
    if (ME.seeAll) {
      parts.push(ME.flags.teacher ? h('h2', {}, 'All Courses') : h('h1', {}, 'Courses'),
        d.all.length ? h('div', { class: 'grid' }, d.all.map((c) => courseCard(c, '#course/' + c.id))) : none);
    }

    if (!parts.length) parts.push(h('h1', {}, 'Courses'), none);
    mount(main, parts);
  }

  // Course page: Materials, Attendance, Grades, Members.
  async function vCourse(id) {
    const d = await api('/api/staff/course/' + id);
    const body = h('div'), bar = h('div', { class: 'side' });
    const show = (name) => {
      [...bar.children].forEach((b) => b.classList.toggle('active', b.textContent === name));
      ({ Materials: tMaterials, Attendance: tAttendance, Grades: tGrades, Members: tMembers })[name](body, d);
    };
    ['Materials', 'Attendance', 'Grades', 'Members'].forEach((t) => bar.append(h('button', { class: 'tab', onclick: () => show(t) }, t)));
    mount(main, h('a', { href: '#courses', class: 'back' }, '← Courses'),
      h('div', { class: 'chead' },
        h('small', { class: 'crumb' }, `${d.course.name.toUpperCase()}: Grade ${d.course.grade}, Period ${d.course.period}`),
        h('h1', {}, d.course.name), h('small', { class: 'school' }, 'Clearwater High School')),
      d.course.banner && h('img', { class: 'cbanner', src: d.course.banner, alt: '' }),
      d.perms.materials && field('Change course banner (under 200 KB)', h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', onchange: async (e) => {
        try { await api('/api/staff/banner/' + id, { method: 'POST', body: { picture: await readImage(e.target.files[0]) } }); vCourse(id); }
        catch (x) { toast(x.message); }
      } })),
      h('div', { class: 'layout' }, bar, body));
    show('Materials');
  }

  function questionRow(onRemove) {
    const text = h('input', { placeholder: 'Question' });
    const type = h('select', {}, h('option', { value: 'mc' }, 'Multiple choice'), h('option', { value: 'short' }, 'Short answer'));
    const opts = [0, 1, 2, 3].map((i) => h('input', { placeholder: 'Option ' + 'ABCD'[i] }));
    const ans = h('select', {}, [0, 1, 2, 3].map((i) => h('option', { value: i }, 'Correct answer: ' + 'ABCD'[i])));
    const mc = h('div', { class: 'qrow' }, opts, ans);
    type.addEventListener('change', () => { mc.hidden = type.value !== 'mc'; });
    const row = h('div', { class: 'qrow' }, text, type, mc, h('button', { type: 'button', class: 'btn small ghost', onclick: () => { row.remove(); onRemove(row); } }, 'Remove question'));
    row.read = () => ({ text: text.value, type: type.value, options: opts.map((o) => o.value), answer: opts[ans.value].value });
    return row;
  }

  function tMaterials(body, d) {
    const nameOf = Object.fromEntries(d.students.map((s) => [s.id, s.name]));
    const list = d.assignments.map((a) => h('div', { class: 'panel' },
      h('span', { class: 'tag' }, a.type.toUpperCase()), h('span', { class: 'tag' }, 'Quarter ' + a.quarter),
      h('h2', {}, `${a.title} (${a.points} pts)`), h('p', { class: 'muted' }, a.instructions),
      h('details', {}, h('summary', {}, `Submissions (${d.submissions.filter((s) => s.assignmentId === a.id).length})`),
        d.submissions.filter((s) => s.assignmentId === a.id).map((s) => h('div', { class: 'panel' },
          h('b', {}, nameOf[s.studentId] || 'Student'),
          a.questions.map((q, i) => h('p', {}, `${i + 1}. ${q.text} → `, h('b', {}, s.answers[i] || '(blank)'))))))));
    const parts = [h('h2', {}, 'Materials'), list.length ? list : h('p', { class: 'muted' }, 'No materials available')];

    // Only this course's own instructor can post materials.
    if (d.perms.materials) {
      const rows = [];
      const qbox = h('div');
      const title = h('input'), instr = h('textarea', { rows: 3 });
      const type = h('select', {}, ['assignment', 'quiz', 'test'].map((t) => h('option', { value: t }, t[0].toUpperCase() + t.slice(1))));
      const quarter = h('select', {}, [1, 2, 3, 4].map((q) => h('option', { value: q }, 'Quarter ' + q)));
      const points = h('input', { type: 'number', min: 1, value: 100 });
      parts.push(h('h2', {}, 'Create new'), h('div', { class: 'panel' },
        field('Title', title), field('Type', type), field('Quarter', quarter), field('Total points', points), field('Instructions', instr),
        qbox, h('button', { type: 'button', class: 'btn ghost small', onclick: () => { const r = questionRow((x) => rows.splice(rows.indexOf(x), 1)); rows.push(r); qbox.append(r); } }, '+ Add question'),
        h('br'), h('br'),
        h('button', { class: 'btn', onclick: async () => {
          try {
            await api('/api/staff/assignment', { method: 'POST', body: {
              courseId: d.course.id, title: title.value, type: type.value, quarter: Number(quarter.value), points: Number(points.value),
              instructions: instr.value, questions: rows.map((r) => r.read()).filter((q) => q.text.trim()),
            } });
            toast('Posted to students'); vCourse(d.course.id);
          } catch (e) { toast(e.message); }
        } }, 'Post to students')));
    }
    mount(body, parts);
  }

  function tAttendance(body, d) {
    const date = h('input', { type: 'date', value: today() });
    const table = h('div');
    async function load() {
      const att = await api(`/api/staff/attendance/${d.course.id}?date=${date.value}`);
      const sels = d.students.map((s) => [s, h('select', { disabled: !d.perms.attend },
        h('option', { value: '' }, 'Not marked'),
        Object.entries(STATUS).map(([k, v]) => h('option', { value: k, selected: att[s.id] === k }, v)))]);
      mount(table, d.students.length ? [h('table', {}, h('tr', {}, h('th', {}, 'Student'), h('th', {}, 'Status')),
        sels.map(([s, sel]) => h('tr', {}, h('td', {}, s.name), h('td', {}, sel)))),
      d.perms.attend && h('p', {}, h('br'), h('button', { class: 'btn', onclick: async () => {
        const records = {};
        sels.forEach(([s, sel]) => { if (sel.value) records[s.id] = sel.value; });
        try { await api('/api/staff/attendance/' + d.course.id, { method: 'POST', body: { date: date.value, records } }); toast('Attendance saved to record'); }
        catch (e) { toast(e.message); }
      } }, 'Save to record'))] : h('p', { class: 'muted' }, 'No students have signed in for this grade level yet.'));
    }
    date.addEventListener('change', load);
    mount(body, h('div', { class: 'panel' }, field('Date', date), table));
    load();
  }

  function tGrades(body, d) {
    if (!d.assignments.length || !d.students.length) return mount(body, h('p', { class: 'muted' }, 'Create an assignment first, and students must have signed in to appear here.'));
    mount(body, h('div', { class: 'scroll' }, h('table', {},
      h('tr', {}, h('th', {}, 'Student'), d.assignments.map((a) => h('th', {}, a.title, h('br'), h('small', {}, `Q${a.quarter} · out of ${a.points}`)))),
      d.students.map((s) => h('tr', {}, h('td', {}, s.name), d.assignments.map((a) => {
        const inp = h('input', { type: 'number', step: '0.01', min: 0, max: a.points, value: d.scores[a.id]?.[s.id] ?? '', disabled: !d.perms.teach, class: 'score' });
        inp.addEventListener('change', async () => {
          try { await api('/api/staff/score', { method: 'POST', body: { assignmentId: a.id, studentId: s.id, score: inp.value === '' ? null : Number(inp.value) } }); toast('Grade saved'); }
          catch (e) { toast(e.message); }
        });
        return h('td', {}, inp);
      }))))));
  }

  function tMembers(body, d) {
    mount(body, h('div', { class: 'panel' }, h('h2', {}, `Members (${d.students.length})`),
      d.students.length
        ? h('table', {}, h('tr', {}, h('th', {}, 'Name')), d.students.map((s) => h('tr', {}, h('td', {}, s.name))))
        : h('p', { class: 'muted' }, 'No members to show yet.')));
  }

  /* ---------- Discipline ---------- */
  function vDiscipline() {
    let picked = null;
    const q = h('input', { placeholder: 'Start typing a student name…', autocomplete: 'off' });
    const results = h('div', { class: 'results' });
    const chosen = h('p', { class: 'muted' }, 'No student selected');
    let timer;
    q.addEventListener('input', () => {
      picked = null; chosen.textContent = 'No student selected';
      clearTimeout(timer);
      timer = setTimeout(async () => {
        if (q.value.trim().length < 2) return mount(results);
        const r = await api('/api/staff/students/search?q=' + encodeURIComponent(q.value.trim()));
        mount(results, r.students.map((s) => h('button', { type: 'button', class: 'result', onclick: () => {
          picked = s; q.value = s.name; chosen.textContent = `Selected: ${s.name} (Grade ${s.grade})`; mount(results);
        } }, `${s.name} · Grade ${s.grade}`)));
      }, 250);
    });
    const reason = h('select', {}, h('option', { value: '' }, 'Choose a reason…'), ME.reasons.map((r) => h('option', { value: r }, r)));
    const narrative = h('textarea', { rows: 6, placeholder: 'Describe the situation…' });
    mount(main, h('h1', {}, 'Disciplinary Referral'), h('div', { class: 'panel' },
      field('Student name', q), results, chosen, h('br'),
      field('Reason', reason), field('Narrative', narrative),
      h('button', { class: 'btn', onclick: async () => {
        if (!picked) return toast('Pick a student from the list.');
        try { await api('/api/staff/discipline', { method: 'POST', body: { studentId: picked.id, reason: reason.value, narrative: narrative.value } }); toast('Referral submitted'); vDiscipline(); }
        catch (e) { toast(e.message); }
      } }, 'Submit')));
  }

  /* ---------- Counseling ---------- */
  const counselingCard = (r, reload) => h('div', { class: 'panel' },
    h('span', { class: 'tag ' + (r.status === 'open' ? 'open' : 'done') }, r.status), h('span', { class: 'tag' }, r.reason),
    h('h2', {}, `${r.studentName} · Grade ${r.grade}`),
    r.details && h('p', {}, h('b', {}, 'Details: '), r.details),
    r.extra && h('p', {}, h('b', {}, 'Also: '), r.extra),
    r.pullTime && h('p', {}, h('b', {}, 'Pull from class: '), r.pullTime),
    r.status === 'open' && (ME.flags.counselor || ME.flags.admin) && h('p', {}, h('br'), h('button', { class: 'btn small', onclick: async () => { await api(`/api/staff/counseling/${r.id}/handle`, { method: 'POST', body: {} }); reload(); } }, 'Mark handled')));

  async function vCounseling() {
    const { requests } = await api('/api/staff/counseling');
    mount(main, h('h1', {}, 'Counseling Requests'), requests.length ? requests.map((r) => counselingCard(r, vCounseling)) : h('p', { class: 'muted' }, 'No requests yet.'));
  }

  /* ---------- Students (admin / counselor / office) ---------- */
  async function vStudents() {
    const grade = h('select', {}, h('option', { value: '' }, 'All grades'), [10, 11, 12].map((g) => h('option', { value: g }, 'Grade ' + g)));
    const search = h('input', { placeholder: 'Search by name…' });
    const out = h('div');
    let all = [];
    const draw = () => mount(out, h('table', {}, h('tr', {}, h('th', {}, 'Student'), h('th', {}, 'Grade')),
      all.filter((s) => s.name.toLowerCase().includes(search.value.toLowerCase())).map((s) => h('tr', {}, h('td', {}, h('a', { href: '#student/' + s.id }, s.name)), h('td', {}, s.grade)))));
    async function load() { all = (await api('/api/staff/students?grade=' + grade.value)).students; draw(); }
    grade.addEventListener('change', load); search.addEventListener('input', draw);
    mount(main, h('h1', {}, 'Students'), h('div', { class: 'panel' }, field('Grade level', grade), field('Search', search)), out);
    load();
  }

  // Counseling requests first, then courses with current grades, then discipline history.
  async function vStudent(id) {
    const s = await api('/api/staff/student/' + id);
    const gsel = h('select', {}, [10, 11, 12].map((g) => h('option', { value: g, selected: g === s.grade }, 'Grade ' + g)));
    mount(main, h('a', { href: '#students', class: 'back' }, '← Students'), h('h1', {}, `${s.name} · Grade ${s.grade}`),
      ME.flags.admin && h('div', { class: 'panel' }, field('Change grade level', gsel),
        h('button', { class: 'btn small', onclick: async () => { await api(`/api/staff/student/${s.id}/grade`, { method: 'POST', body: { grade: Number(gsel.value) } }); toast('Grade level updated'); vStudent(id); } }, 'Save')),
      s.counseling && [h('h2', {}, 'Counseling requests'), s.counseling.length ? s.counseling.map((r) => counselingCard(r, () => vStudent(id))) : h('p', { class: 'muted' }, 'No counseling requests.')],
      h('h2', {}, 'Courses and current grades'),
      s.courses.length
        ? h('div', { class: 'scroll' }, h('table', {}, h('tr', {}, ['Course', 'Q1', 'Q2', 'Q3', 'Q4', 'Overall'].map((t) => h('th', {}, t))),
          s.courses.map((c) => h('tr', {}, h('td', {}, h('a', { href: '#course/' + c.id }, c.name)),
            [1, 2, 3, 4].map((q) => h('td', {}, pct(c.quarters[q]))), h('td', {}, pct(c.overall))))))
        : h('p', { class: 'muted' }, 'You have no available courses right now.'),
      s.discipline && [h('h2', {}, 'Disciplinary history'), s.discipline.length ? s.discipline.map(referralCard) : h('p', { class: 'muted' }, 'None on record.')]);
  }

  /* ---------- Administrator ---------- */
  const referralCard = (d) => h('div', { class: 'panel' },
    h('span', { class: 'tag ' + (d.status === 'pending' ? 'open' : 'done') }, d.status), h('span', { class: 'tag' }, d.reason),
    h('h2', {}, `${d.studentName} · Grade ${d.grade}`), h('p', {}, d.narrative),
    h('p', { class: 'muted' }, `Written by ${d.by} on ${new Date(d.createdAt).toLocaleDateString()}`),
    d.handledBy && h('p', { class: 'muted' }, `Handled by ${d.handledBy}`),
    d.status === 'pending' && (ME.flags.admin || ME.flags.discipline) && h('p', {}, h('br'), h('button', { class: 'btn small', onclick: async () => { await api(`/api/staff/discipline/${d.id}/handle`, { method: 'POST', body: {} }); route(); } }, 'Mark handled')));

  async function vReferrals() {
    const { referrals } = await api('/api/staff/discipline');
    mount(main, h('h1', {}, 'Disciplinary Referrals'), referrals.length ? referrals.map(referralCard) : h('p', { class: 'muted' }, 'No referrals yet.'));
  }

  async function vTeachers() {
    const { staff } = await api('/api/staff/teachers');
    mount(main, h('h1', {}, 'Staff'), h('table', {}, h('tr', {}, ['Name', 'Roles', 'Courses'].map((t) => h('th', {}, t))),
      staff.map((p) => h('tr', {}, h('td', {}, p.name),
        h('td', {}, [p.isAdmin && 'Administrator', p.isTeacher && 'Instructional', p.isCounselor && 'Counselor', p.isOffice && 'Office'].filter(Boolean).join(', ')),
        h('td', {}, p.courses.join(', ') || '—')))));
  }

  async function vDistrict() {
    const d = await api('/api/staff/district');
    const send = async (url, body) => {
      try { await api(url, { method: 'POST', body }); toast('Saved'); } catch (e) { toast(e.message); }
    };
    const person = (p) => {
      const user = h('input', { value: p.roblox, maxlength: 20, placeholder: 'Roblox username' }), file = imageInput();
      return h('tr', {}, h('td', {}, p.name), h('td', {}, user), h('td', {}, file),
        h('td', {}, h('button', { class: 'btn small', onclick: async () => send('/api/staff/district/staff/' + p.id, { roblox: user.value, picture: await readImage(file.files[0]) }) }, 'Save')));
    };
    const course = (c) => {
      const name = h('input', { value: c.name, maxlength: 80 });
      const grade = h('select', {}, [10, 11, 12].map((g) => h('option', { value: g, selected: g === c.grade }, 'Grade ' + g)));
      return h('tr', {}, h('td', {}, name), h('td', {}, grade),
        h('td', {}, h('button', { class: 'btn small', onclick: () => send('/api/staff/district/course/' + c.id, { name: name.value, grade: grade.value }) }, 'Save'), ' ', h('button', { class: 'btn small ghost', onclick: async () => {
          if (confirm(`Remove ${c.name}?`) && await call('/api/staff/district/course/' + c.id, 'DELETE')) vDistrict();
        } }, 'Remove')));
    };
    const newName = h('input', { maxlength: 80, placeholder: 'New course name' });
    const newGrade = h('select', {}, [10, 11, 12].map((g) => h('option', { value: g }, 'Grade ' + g)));
    const addRow = h('p', {}, newName, newGrade, h('button', { class: 'btn small', onclick: async () => {
      if (await call('/api/staff/district/courses', 'POST', { name: newName.value, grade: newGrade.value })) vDistrict();
    } }, 'Add course'));
    const titleRow = (p) => {
      const title = h('input', { value: p.title, maxlength: 60, placeholder: 'Exact position, e.g. Superintendent' });
      return h('tr', {}, h('td', {}, p.name), h('td', {}, p.active ? p.position || 'None' : 'No staff role'), h('td', {}, title),
        h('td', {}, h('button', { class: 'btn small', onclick: () => send('/api/staff/district/title/' + p.id, { title: title.value }) }, 'Save')));
    };
    const refresh = h('button', { class: 'btn', onclick: async () => {
      refresh.disabled = true; refresh.textContent = 'Refreshing…';
      try {
        const r = await api('/api/staff/roster/refresh', { method: 'POST', body: {} });
        toast(`Refreshed: ${r.added} added, ${r.updated} checked, ${r.needSignIn} still need to sign in`);
      } catch (e) { toast(e.message); }
      vDistrict();
    } }, 'Refresh roster');
    const table = (heads, rows) => h('div', { class: 'scroll' }, h('table', {}, h('tr', {}, heads.map((t) => h('th', {}, t))), rows));
    mount(main, h('h1', {}, 'District Team'),
      h('h2', {}, 'Roster positions'), h('p', {}, refresh), table(['Name', 'Position', 'Exact position', ''], d.staff.map(titleRow)),
      h('h2', {}, 'Staff usernames and roster pictures'), table(['Name', 'Roblox username', 'Picture (under 200 KB)', ''], d.staff.map(person)),
      h('h2', {}, 'Courses'), addRow, table(['Course name', 'Grade', ''], d.courses.map(course)));
  }

  async function vRoster() {
    const d = await api('/api/staff/roster');
    const rows = d.staff.map((p) => {
      const sel = h('select', {}, h('option', { value: '' }, 'Auto: ' + (p.rolePosition || 'none')),
        d.positions.map((pos) => h('option', { value: pos, selected: p.override === pos }, pos)));
      const title = h('input', { value: p.title, maxlength: 60, placeholder: 'Job title' });
      return h('tr', {}, h('td', {}, p.name), h('td', {}, p.roblox || '—'),
        h('td', {}, p.active ? (p.onboarded ? 'On roster' : 'Waiting for first sign-in') : 'No staff role'),
        h('td', {}, p.district ? 'District Team' : ME.flags.admin ? sel : p.override || p.rolePosition || 'None'),
        ME.flags.titles && h('td', {}, title, h('button', { class: 'btn small', onclick: async () => {
          try { await api('/api/staff/district/title/' + p.id, { method: 'POST', body: { title: title.value } }); toast('Job title saved'); }
          catch (e) { toast(e.message); }
        } }, 'Save title')),
        h('td', {}, ME.flags.admin && !p.district && h('button', { class: 'btn small', onclick: async () => {
          try { await api(`/api/staff/roster/${p.id}/position`, { method: 'POST', body: { position: sel.value } }); toast('Position updated'); }
          catch (e) { toast(e.message); }
        } }, 'Save')));
    });
    mount(main, h('h1', {}, 'Staff Roster'),
      h('p', { class: 'muted' }, 'This controls the public roster. Changing a position here changes how it is shown, not what the person can access.'),
      h('p', {}, h('button', { class: 'btn', onclick: async (e) => {
        e.target.disabled = true; e.target.textContent = 'Refreshing…';
        try {
          const r = await api('/api/staff/roster/refresh', { method: 'POST', body: {} });
          toast(`Refreshed: ${r.added} added, ${r.updated} checked, ${r.needSignIn} still need to sign in`);
        } catch (x) { toast(x.message); }
        vRoster();
      } }, 'Refresh from Discord')), h('br'),
      h('div', { class: 'scroll' }, h('table', {}, h('tr', {}, ['Name', 'Roblox', 'Status', 'Roster position', ME.flags.titles && 'Job title', ''].filter((t) => t !== false && t !== undefined).map((t) => h('th', {}, t))), rows)));
  }

  async function vNameRequests() {
    const { requests } = await api('/api/staff/name-requests');
    mount(main, h('h1', {}, 'Name Change Requests'), requests.length ? requests.map((r) => h('div', { class: 'panel' },
      h('span', { class: 'tag ' + (r.status === 'pending' ? 'open' : 'done') }, r.status),
      h('h2', {}, `${r.oldName} → ${r.first} ${r.last}`),
      r.reason && h('p', {}, h('b', {}, 'Reason: '), r.reason),
      r.status === 'pending' && h('p', {}, h('br'),
        h('button', { class: 'btn small', onclick: async () => { await api(`/api/staff/name-requests/${r.id}/approve`, { method: 'POST', body: {} }); vNameRequests(); } }, 'Approve'), ' ',
        h('button', { class: 'btn small ghost', onclick: async () => { await api(`/api/staff/name-requests/${r.id}/deny`, { method: 'POST', body: {} }); vNameRequests(); } }, 'Deny')))) : h('p', { class: 'muted' }, 'No requests.'));
  }

  const popup = (...content) => {
    const box = h('div', { class: 'mail-backdrop' });
    box.append(h('div', { class: 'mail-modal' }, content, h('p', {}, h('button', { class: 'btn ghost', onclick: () => box.remove() }, 'Close'))));
    document.body.append(box);
    return box;
  };
  const call = async (url, method, body) => {
    try { await api(url, { method, body }); return true; } catch (e) { toast(e.message); return false; }
  };

  // The same form adds a new position and edits an existing one.
  function positionForm(p, done) {
    const title = h('input', { value: p?.title || '' }), logo = imageInput();
    const desc = h('textarea', { rows: 4 }, p?.description || '');
    const qs = h('textarea', { rows: 5, placeholder: 'One application question per line' }, (p?.questions || []).join('\n'));
    return h('div', { class: 'panel' }, h('h2', {}, p ? 'Edit position' : 'Add a position'),
      field('Position name', title), field(p ? 'New image (leave empty to keep)' : 'Position image', logo), field('Description', desc), field('Application questions', qs),
      h('button', { class: 'btn', onclick: async () => {
        const body = { title: title.value, description: desc.value, questions: qs.value.split('\n'), logo: await readImage(logo.files[0]) };
        if (!(await call(p ? `/api/staff/positions/${p.id}/edit` : '/api/staff/positions', 'POST', body))) return;
        toast(p ? 'Saved. It updates in 15 seconds.' : 'Position added');
        if (p) setTimeout(() => { if (location.hash === '#careers') vCareers(); }, 16000);
        done();
      } }, p ? 'Save' : 'Add position'));
  }

  async function vCareers() {
    const d = await api('/api/staff/careers');
    const positions = d.positions.map((p) => h('div', { class: 'panel' }, h('b', {}, p.title), p.postedBy && h('span', { class: 'muted' }, ` (posted by ${p.postedBy})`), ' ',
      p.canEdit && h('button', { class: 'btn small', onclick: () => { const box = popup(positionForm(p, () => box.remove())); } }, 'Edit'), ' ',
      p.canEdit && h('button', { class: 'btn small ghost', onclick: async () => { if (confirm('Move this position to the archive?') && await call('/api/staff/positions/' + p.id, 'DELETE')) vCareers(); } }, 'Delete')));
    const decide = (a) => {
      const choose = async (decision) => {
        box.remove();
        if (await call(`/api/staff/applications/${a.id}/handle`, 'POST', { decision })) { toast(decision === 'approve' ? 'Approved and messaged' : 'Denied'); vCareers(); }
      };
      const box = popup(h('h2', {}, `Approve or deny ${a.name}?`),
        h('button', { class: 'btn', onclick: () => choose('approve') }, 'Approve'), ' ',
        h('button', { class: 'btn ghost', onclick: () => choose('deny') }, 'Deny'));
    };
    const appCard = (a) => h('div', { class: 'panel' }, h('span', { class: 'tag' }, a.positionTitle), a.decision && h('span', { class: 'tag done' }, a.decision),
      h('h2', {}, a.name), h('p', { class: 'muted' }, 'Discord: ' + a.discord),
      a.answers.map((x) => h('p', {}, h('b', {}, x.q), h('br'), x.a || '(blank)')),
      a.status === 'awaiting' && a.canHandle && h('button', { class: 'btn small', onclick: () => decide(a) }, 'Handle'),
      a.status === 'archived' && a.canHandle && h('button', { class: 'btn small ghost', onclick: async () => {
        if (confirm('Permanently delete this application?') && await call('/api/staff/applications/' + a.id, 'DELETE')) vCareers();
      } }, 'Delete'));
    const openArchive = () => {
      const box = popup(h('h2', {}, 'Archived positions'), d.archived.length ? d.archived.map((p) => h('p', {}, h('b', {}, p.title), ' ',
        h('button', { class: 'btn small', onclick: async () => {
          if (confirm('Restore this position? Its old responses will be deleted.') && await call(`/api/staff/positions/${p.id}/restore`, 'POST', {})) { box.remove(); vCareers(); }
        } }, 'Restore'))) : h('p', { class: 'muted' }, 'Nothing archived.'));
    };
    const fab = h('button', { class: 'btn', onclick: openArchive }, '🗄 Archive');
    Object.assign(fab.style, { position: 'fixed', right: '24px', bottom: '24px' });
    const awaiting = d.applications.filter((a) => a.status === 'awaiting'), handled = d.applications.filter((a) => a.status === 'archived');
    mount(main, h('h1', {}, 'Careers'), positionForm(null, vCareers), h('h2', {}, 'Open positions'), positions.length ? positions : h('p', { class: 'muted' }, 'None yet.'),
      h('h2', {}, `Awaiting applications (${awaiting.length})`), awaiting.length ? awaiting.map(appCard) : h('p', { class: 'muted' }, 'None awaiting.'),
      h('h2', {}, `Handled applications (${handled.length})`), handled.length ? handled.map(appCard) : h('p', { class: 'muted' }, 'None yet.'), fab);
  }

  /* ---------- School mail ---------- */
  const fmtDate = (t) => new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
  const mailAvatar = (p) => h('div', { class: 'mav' }, p.avatar ? h('img', { src: p.avatar, alt: '' }) : (p.name || '?')[0]);

  // A To / CC / BCC box: type a name or email, pick from the suggestions.
  function recipientField(label, dir, initial = []) {
    const chosen = new Map(initial.map((p) => [p.id, p]));
    const chips = h('div', { class: 'chips' });
    const input = h('input', { placeholder: 'Type a name or email…', autocomplete: 'off' });
    const sug = h('div', { class: 'suggest' });
    sug.hidden = true;
    const draw = () => mount(chips, [...chosen.values()].map((p) => h('span', { class: 'chip' }, p.name, h('button', { type: 'button', onclick: () => { chosen.delete(p.id); draw(); } }, '×'))));
    input.addEventListener('input', () => {
      const q = input.value.trim().toLowerCase();
      if (!q) { sug.hidden = true; return; }
      const hits = dir.filter((p) => !chosen.has(p.id) && (p.name.toLowerCase().includes(q) || p.email.includes(q))).slice(0, 6);
      mount(sug, hits.map((p) => h('button', { type: 'button', class: 'sug', onclick: () => { chosen.set(p.id, p); input.value = ''; sug.hidden = true; draw(); } }, h('b', {}, p.name), ' ', h('small', { class: 'muted' }, p.email))));
      sug.hidden = !hits.length;
    });
    draw();
    return { el: h('div', { class: 'field rcpt' }, h('span', {}, label), chips, input, sug), ids: () => [...chosen.keys()] };
  }

  function openCompose(dir, preset, onDone) {
    const to = recipientField('To', dir, preset.to), cc = recipientField('CC (carbon copy)', dir, preset.cc), bcc = recipientField('BCC (blind carbon copy)', dir, preset.bcc);
    const subject = h('input', { maxlength: 200, value: preset.subject || '' });
    const body = h('textarea', { rows: 10 }, preset.body || '');
    const err = h('p', { class: 'error' });
    const box = h('div', { class: 'mail-backdrop' });
    const payload = () => ({ to: to.ids(), cc: cc.ids(), bcc: bcc.ids(), subject: subject.value, body: body.value, draftId: preset.draftId });
    box.append(h('div', { class: 'mail-modal' },
      h('h2', {}, 'New message'), to.el, cc.el, bcc.el, field('Subject', subject), field('Message', body), err,
      h('div', { class: 'mail-btns' },
        h('button', { class: 'btn ghost', onclick: () => box.remove() }, 'Close'),
        h('button', { class: 'btn ghost', onclick: async () => {
          try { const p = payload(); await api('/api/staff/mail/draft', { method: 'POST', body: { ...p, id: p.draftId } }); toast('Draft saved'); box.remove(); onDone(); }
          catch (e) { err.textContent = e.message; }
        } }, 'Save draft'),
        h('button', { class: 'btn', onclick: async () => {
          try { await api('/api/staff/mail/send', { method: 'POST', body: payload() }); toast('Message sent'); box.remove(); onDone(); }
          catch (e) { err.textContent = e.message; }
        } }, 'Send'))));
    document.body.append(box);
  }

  async function vMail() {
    const { people } = await api('/api/staff/mail/directory');
    const FOLDERS = [['inbox', 'Inbox', '📥'], ['starred', 'Starred', '⭐'], ['sent', 'Sent', '➤'], ['drafts', 'Drafts', '📄'], ['archive', 'Archive', '🗂'], ['trash', 'Trash', '🗑']];
    let folder = 'inbox', q = '', items = [], unread = 0;
    const sel = new Set();
    const side = h('div', { class: 'mail-side' });
    const bar = h('div', { class: 'mail-bar' });
    const rows = h('div');
    const search = h('input', { placeholder: 'Search mail' });
    const area = h('div', { class: 'mail-main' });
    const home = [h('div', { class: 'mail-search' }, search), bar, rows];

    const act = async (mids, action) => { await api('/api/staff/mail/action', { method: 'POST', body: { mids, action } }); };
    const keyOf = (m) => m.mid || m.id;

    async function load() {
      const r = await api(`/api/staff/mail?folder=${folder}&q=${encodeURIComponent(q)}`);
      items = r.messages; unread = r.unread; sel.clear();
      drawSide(); drawList();
    }
    const showHome = () => { mount(area, home); load(); };

    function drawSide() {
      mount(side, FOLDERS.map(([k, label, icon]) => h('button', { class: k === folder ? 'active' : '', onclick: () => { folder = k; load(); } },
        icon, label, k === 'inbox' && unread ? h('span', { class: 'count' }, unread) : null)));
    }

    function drawList() {
      const all = h('input', { type: 'checkbox', checked: items.length > 0 && sel.size === items.length, onchange: (e) => {
        sel.clear(); if (e.target.checked) items.forEach((m) => sel.add(keyOf(m))); drawList();
      } });
      const bulk = (label, fn, ghost = true) => h('button', { class: 'btn small' + (ghost ? ' ghost' : ''), onclick: async () => { await fn([...sel]); await load(); } }, label);
      let tools = [];
      if (sel.size) {
        if (folder === 'drafts') tools = [bulk('Delete drafts', (m) => act(m, 'deletedraft'))];
        else if (folder === 'trash') tools = [bulk('Restore', (m) => act(m, 'restore')), bulk('Delete forever', (m) => act(m, 'delete'))];
        else tools = [bulk('Archive', (m) => act(m, 'archive')), bulk('Trash', (m) => act(m, 'trash')), bulk('Mark read', (m) => act(m, 'read')), bulk('Mark unread', (m) => act(m, 'unread'))];
      }
      mount(bar, h('label', { class: 'check' }, all, 'Select all'), tools);

      mount(rows, items.length ? items.map((m) => {
        const key = keyOf(m);
        const who = m.draft ? 'Draft' : folder === 'sent' ? 'To: ' + (m.to.map((p) => p.name).join(', ') || '—') : m.from.name;
        const star = m.draft ? h('span', { style: '' }) : h('button', { class: 'mstar' + (m.starred ? ' on' : ''), onclick: async (e) => {
          e.stopPropagation(); await act([m.mid], m.starred ? 'unstar' : 'star'); m.starred = !m.starred; drawList();
        } }, m.starred ? '★' : '☆');
        const cb = h('input', { type: 'checkbox', checked: sel.has(key), onclick: (e) => e.stopPropagation(), onchange: (e) => { if (e.target.checked) sel.add(key); else sel.delete(key); drawList(); } });
        return h('div', { class: 'mrow' + (m.read === false ? ' unread' : ''), onclick: () => (m.draft
          ? openCompose(people, { draftId: m.id, to: m.to, cc: m.cc, bcc: m.bcc, subject: m.rawSubject, body: m.body }, load)
          : openMessage(m.mid)) },
        cb, star, mailAvatar(m.draft ? { name: 'D' } : folder === 'sent' ? (m.to[0] || { name: '?' }) : m.from),
        h('div', { class: 'mtext' }, h('div', { class: 'mname' }, who), h('div', { class: 'msub' }, m.subject), h('div', { class: 'mprev' }, m.preview)),
        h('div', { class: 'mdate' }, fmtDate(m.sentAt)));
      }) : h('p', { class: 'muted', style: '' }, folder === 'inbox' ? 'Your inbox is empty.' : 'Nothing here.'));
    }

    async function openMessage(mid) {
      const m = await api('/api/staff/mail/message/' + mid);
      const list = (l) => l.map((p) => `${p.name} <${p.email}>`).join(', ');
      mount(area, h('div', { class: 'mail-read' },
        h('div', { class: 'rbar' },
          h('button', { class: 'btn small ghost', onclick: showHome }, '← Back'),
          h('button', { class: 'btn small', onclick: () => openCompose(people, {
            to: [m.from], subject: /^re:/i.test(m.subject) ? m.subject : 'Re: ' + m.subject,
            body: `\n\n— On ${fmtDate(m.sentAt)}, ${m.from.name} wrote:\n${m.body}`,
          }, showHome) }, 'Reply'),
          h('button', { class: 'btn small ghost', onclick: async () => { await act([mid], 'archive'); toast('Archived'); showHome(); } }, 'Archive'),
          h('button', { class: 'btn small ghost', onclick: async () => { await act([mid], 'trash'); toast('Moved to trash'); showHome(); } }, 'Trash')),
        h('h2', {}, m.subject),
        h('div', { class: 'meta' },
          h('div', {}, h('b', {}, 'From: '), `${m.from.name} <${m.from.email}>`),
          h('div', {}, h('b', {}, 'To: '), list(m.to)),
          m.cc.length ? h('div', {}, h('b', {}, 'CC: '), list(m.cc)) : null,
          m.bcc.length ? h('div', {}, h('b', {}, 'BCC: '), list(m.bcc)) : null,
          h('div', {}, fmtDate(m.sentAt))),
        h('div', { class: 'mail-body' }, m.body)));
    }

    let timer;
    search.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { q = search.value.trim(); load(); }, 250); });

    mount(main,
      h('div', { class: 'mail-head' },
        h('div', {}, h('h1', {}, 'School mail'), h('div', { class: 'mail-addr' }, ME.email || ''), h('div', { class: 'muted' }, 'Internal staff mail for Clearwater High School.')),
        h('div', { class: 'mail-tools' },
          h('button', { class: 'sq', title: 'Refresh', onclick: load }, '↻'),
          h('button', { class: 'btn', onclick: () => openCompose(people, {}, load) }, '✉ Compose'))),
      h('div', { class: 'mail' }, side, area));
    mount(area, home);
    await load();
  }

  /* ---------- Start ---------- */
  if (!ME.onboarded) {
    vOnboarding();
  } else {
    addEventListener('hashchange', route);
    route();
  }
})();
