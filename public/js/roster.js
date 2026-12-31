(async () => {
  const ORDER = ['District Team', 'Campus Leadership', 'Discipline Team', 'Guidance Counselor', 'Office Manager', 'Office Secretary', 'Instructional'];
  const list = $('#roster');

  const card = (s) => h('div', { class: 'rcard' },
    h('div', { class: 'frame' }, s.avatar ? h('img', { src: s.avatar, alt: '', loading: 'lazy' }) : h('span', {}, s.name[0])),
    h('div', {}, h('b', {}, s.name), h('p', {}, s.position + (s.subject ? ', ' + s.subject : '')), s.title && h('p', {}, s.title)));

  try {
    const { staff } = await api('/api/roster');
    if (!staff.length) return mount(list, h('p', { class: 'muted' }, 'The staff roster will be posted soon.'));
    const groups = {};
    staff.forEach((s) => (groups[s.position] ||= []).push(s));
    // Any position missing from ORDER is still listed, at the end.
    const names = [...new Set([...ORDER, ...Object.keys(groups)])].filter((p) => groups[p]);
    mount(list, names.map((p) =>
      h('section', { class: 'rgroup' }, h('h2', {}, p), h('div', { class: 'rgrid' }, groups[p].map(card)))));
  } catch {
    mount(list, h('p', { class: 'muted' }, 'The roster is unavailable right now. Please check back later.'));
  }
})();
