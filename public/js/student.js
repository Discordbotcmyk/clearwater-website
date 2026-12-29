(async () => {
  const main = $('#main');
  let ME = await api('/api/student/me');

  if (!ME.name) await askName();
  $('#who').textContent = ME.name;
  setupBell();
  addEventListener('hashchange', route);
  route();

  function askName() {
    return new Promise((resolve) => {
      const first = h('input', { maxlength: 40, autocomplete: 'given-name' });
      const last = h('input', { maxlength: 40, autocomplete: 'family-name' });
      const err = h('p', { class: 'error' });
      const box = h('div', { class: 'overlay' }, h('div', { class: 'panel' },
        h('h1', {}, 'Welcome, Shark!'),
        h('p', { class: 'muted' }, `Signed in as a grade ${ME.grade} student. Enter your name to continue.`),
        h('br'), field('First name', first), field('Last name', last), err,
        h('button', { class: 'btn', onclick: async () => {
          try {
            await api('/api/student/name', { method: 'POST', body: { first: first.value, last: last.value } });
            ME = await api('/api/student/me');
            box.remove();
            resolve();
          } catch (e) { err.textContent = e.message; }
        } }, 'Continue')));
      document.body.append(box);
    });
  }

  function setupBell() {
    const dot = $('#dot'), notes = $('#notes');
    if (ME.notifications.length) { dot.hidden = false; dot.textContent = ME.notifications.length; }
    $('#bell').addEventListener('click', async () => {
      notes.hidden = !notes.hidden;
      if (!notes.hidden) {
        mount(notes, ME.notifications.length ? ME.notifications.map((n) => h('p', {}, n.text)) : h('p', { class: 'muted' }, 'No new notifications.'));
        if (ME.notifications.length) { dot.hidden = true; ME.notifications = []; await api('/api/student/notifications/clear', { method: 'POST', body: {} }); }
      }
    });
  }

  function route() {
    const [page, arg] = (location.hash.slice(1) || 'courses').split('/');
    document.querySelectorAll('#nav a').forEach((a) => a.classList.toggle('active', a.dataset.page === (page === 'course' ? 'courses' : page)));
    mount(main, h('p', { class: 'muted' }, 'Loading…'));
    const view = { courses: vCourses, course: vCourse, counseling: vCounseling }[page] || vCourses;
    view(arg).catch((e) => mount(main, h('p', { class: 'error' }, e.message)));
  }

  async function vCourses() {
    const courses = await api('/api/student/courses');
    mount(main, h('h1', {}, 'Courses'),
      courses.length
        ? h('div', { class: 'grid' }, courses.map((c) => courseCard(c, '#course/' + c.id)))
        : h('p', { class: 'muted' }, 'You have no available courses right now.'));
  }

  // Course page: Materials, Grades, Members.
  async function vCourse(id) {
    const d = await api('/api/student/course/' + id);
    const area = h('div');
    const side = h('div', { class: 'side' });
    const banner = h('div', { class: 'sbanner' }, d.course.name[0]);
    banner.style.background = COLORS[[...d.course.name].reduce((a, ch) => a + ch.charCodeAt(0), 0) % COLORS.length];
    if (d.course.banner) { banner.textContent = ''; banner.style.background = `center / cover url(${d.course.banner})`; }
    const buttons = ['Materials', 'Grades', 'Members'].map((t) => h('button', { onclick: () => show(t) }, t));
    side.append(banner, ...buttons);
    const show = (name) => {
      buttons.forEach((b) => b.classList.toggle('active', b.textContent === name));
      ({ Materials: tMaterials, Grades: tGrades, Members: tMembers })[name](area, d);
    };
    mount(main, h('a', { href: '#courses', class: 'back' }, '← Courses'),
      h('div', { class: 'chead' },
        h('small', { class: 'crumb' }, `${d.course.name.toUpperCase()}: Grade ${d.course.grade}, Period ${d.course.period}`),
        h('h1', {}, d.course.name),
        h('small', { class: 'school' }, 'Clearwater High School')),
      h('div', { class: 'layout' }, side, area));
    show('Materials');
  }

  function tMaterials(area, d) {
    if (!d.materials.length) return mount(area, h('div', { class: 'panel muted' }, 'No materials available'));
    const list = h('div');
    mount(area, list);
    const showList = () => mount(list, d.materials.map((a) => h('div', { class: 'panel' },
      h('span', { class: 'tag' }, a.type.toUpperCase()), h('span', { class: 'tag' }, 'Quarter ' + a.quarter),
      h('h2', {}, a.title),
      h('p', { class: 'muted' }, a.submitted ? (a.score != null ? `Score: ${a.score}/${a.points}` : 'Submitted · waiting to be graded') : `${a.points} points`),
      h('br'), h('button', { class: 'btn small', onclick: () => openAssignment(a) }, a.submitted ? 'View' : 'Open'))));
    function openAssignment(a) {
      const form = h('div');
      a.questions.forEach((q, i) => {
        form.append(h('div', { class: 'field' }, h('span', {}, `${i + 1}. ${q.text}`),
          q.type === 'mc'
            ? q.options.map((o) => h('label', { class: 'check' }, h('input', { type: 'radio', name: 'q' + i, value: o, checked: a.answers?.[i] === o, disabled: a.submitted }), o))
            : h('textarea', { rows: 3, name: 'q' + i, disabled: a.submitted }, a.answers?.[i] || '')));
      });
      mount(list, h('button', { class: 'btn small ghost', onclick: showList }, '← Back'), h('div', { class: 'panel' },
        h('h2', {}, a.title), h('p', { class: 'muted' }, `${a.points} points`), h('p', {}, a.instructions), h('br'), form,
        a.submitted ? h('p', { class: 'muted' }, a.score != null ? `Score: ${a.score}/${a.points}` : 'Submitted · waiting to be graded')
          : h('button', { class: 'btn', onclick: async () => {
            const answers = a.questions.map((q, i) => (q.type === 'mc'
              ? form.querySelector(`input[name=q${i}]:checked`)?.value || ''
              : form.querySelector(`textarea[name=q${i}]`).value));
            if (!confirm('Submit this? You cannot change your answers afterward.')) return;
            try { await api('/api/student/submit/' + a.id, { method: 'POST', body: { answers } }); toast('Submitted!'); vCourse(d.course.id); }
            catch (e) { toast(e.message); }
          } }, 'Submit')));
    }
    showList();
  }

  // Grades tab, styled like the reference: quarter rows, then the Course Grade box.
  function tGrades(area, d) {
    const rows = [1, 2, 3, 4].map((q) => {
      const graded = d.materials.filter((a) => a.quarter === q && a.score != null);
      const detail = h('div', { class: 'gdetail' });
      detail.hidden = true;
      mount(detail, graded.length
        ? graded.map((a) => h('div', { class: 'gitem' }, h('span', {}, a.title), h('span', {}, `${a.score}/${a.points}`)))
        : h('p', { class: 'muted' }, 'No grades yet.'));
      const chev = h('span', { class: 'chev' }, '›');
      const row = h('div', { class: 'grow', onclick: () => { detail.hidden = !detail.hidden; chev.textContent = detail.hidden ? '›' : '⌄'; } },
        chev, h('b', {}, 'Quarter ' + q), h('span', { class: 'wt' }, '(25%)'), h('span', { class: 'gval' }, pct(d.grades.quarters[q])));
      return h('div', {}, row, detail);
    });
    mount(area, h('div', { class: 'panel gpanel' }, rows,
      h('div', { class: 'gradebox' }, h('b', {}, 'Course Grade: '), h('span', { class: 'val' }, pct(d.grades.overall)))));
  }

  // Members tab: everyone enrolled at this course's grade level.
  function tMembers(area, d) {
    mount(area, h('div', { class: 'panel' }, h('h2', {}, `Members (${d.members.length})`),
      d.members.length
        ? h('table', {}, h('tr', {}, h('th', {}, 'Name')), d.members.map((m) => h('tr', {}, h('td', {}, m.name + (m.you ? ' (you)' : '')))))
        : h('p', { class: 'muted' }, 'No members to show yet.')));
  }

  function vCounseling() {
    let reason = null;
    const details = h('textarea', { rows: 4, placeholder: 'Tell the counselor what you need…' });
    const detailsField = field('What do you need to see the counselor about?', details);
    detailsField.hidden = true;
    const extra = h('textarea', { rows: 3, placeholder: 'Anything else you would like the counselors to know?' });
    const pull = h('input', { placeholder: 'e.g. Tuesday during 3rd period, or after lunch' });
    const buttons = [['academic', 'Academic'], ['health', 'Health Issues'], ['other', 'Other']].map(([k, label]) =>
      h('button', { type: 'button', class: 'choice', onclick: (e) => {
        reason = k;
        buttons.forEach((b) => b.classList.remove('on'));
        e.target.classList.add('on');
        detailsField.hidden = k !== 'other';
      } }, label));
    mount(main, h('h1', {}, 'Counseling Request'), h('div', { class: 'panel' },
      h('h2', {}, 'Why do you need to visit the counselor?'), h('div', { class: 'choices' }, buttons), detailsField,
      field('Is there anything else you would like to notify the counselors about?', extra),
      field('When should we pull you from class?', pull),
      h('button', { class: 'btn', onclick: async () => {
        try {
          await api('/api/student/counseling', { method: 'POST', body: { reason, details: details.value, extra: extra.value, pullTime: pull.value } });
          mount(main, h('div', { class: 'panel' }, h('h2', {}, 'Request sent'), h('p', {}, 'Your counselors will review it soon. You will get a notification when it has been reviewed.')));
        } catch (e) { toast(e.message); }
      } }, 'Submit')));
  }
})();