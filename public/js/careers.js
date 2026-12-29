(async () => {
  const list = $('#positions');
  const KEY = 'khs_apps'; // this browser's applications, so the Apply button can lock
  const read = () => {
    try { const v = JSON.parse(localStorage.getItem(KEY)); return Array.isArray(v) ? v : []; } catch { return []; }
  };
  const write = (v) => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* storage unavailable */ } };

  let positions;
  try {
    positions = (await api('/api/careers')).positions;
  } catch {
    return mount(list, h('p', { class: 'muted empty' }, 'Positions could not be loaded right now. Please try again later.'));
  }
  if (!positions.length) {
    return mount(list, h('p', { class: 'muted empty' }, 'No open positions right now. Check back soon!'));
  }

  // Keep only the applications that are still waiting to be handled.
  let mine = read();
  if (mine.length) {
    try {
      const r = await api('/api/careers/status?ids=' + mine.map((a) => a.id).join(','));
      mine = mine.filter((a) => r.pending.includes(a.id));
      write(mine);
    } catch { /* offline: keep what we have */ }
  }
  const isLocked = (positionId) => mine.some((a) => a.positionId === positionId);

  function render() {
    mount(list, positions.map((p) => h('div', { class: 'position' },
      p.logo ? h('img', { src: p.logo, alt: '' }) : h('div'),
      h('div', {}, h('h3', {}, p.title), h('p', {}, p.description), h('br'),
        isLocked(p.id)
          ? h('button', { class: 'btn small locked', disabled: true }, 'Application submitted')
          : h('button', { class: 'btn small', onclick: () => openApply(p) }, 'Apply')))));
  }

  // The popup: a rectangle card with every question, an answer box for each, and a Submit button.
  function openApply(p) {
    const name = h('input', { maxlength: 80, autocomplete: 'name' });
    const discord = h('input', { maxlength: 60, placeholder: 'Your Discord username' });
    const answers = p.questions.map(() => h('textarea', { rows: 3 }));
    const err = h('div', { class: 'aerr' });
    const backdrop = h('div', { class: 'apply-backdrop' });
    const modal = h('div', { class: 'apply-modal', role: 'dialog', 'aria-modal': 'true' });
    const finish = () => { backdrop.remove(); render(); };

    const afield = (label, el) => h('label', { class: 'afield' }, h('span', {}, label), el);
    const submitBtn = h('button', { class: 'abtn primary', onclick: submit }, 'Submit');

    async function submit() {
      submitBtn.disabled = true;
      err.textContent = '';
      try {
        const r = await api('/api/careers/apply', { method: 'POST', body: {
          positionId: p.id, name: name.value, discord: discord.value, answers: answers.map((a) => a.value),
        } });
        mine.push({ id: r.id, positionId: p.id });
        write(mine);
        mount(modal, h('div', { class: 'adone' },
          h('div', { class: 'done-icon' }),
          h('h2', {}, 'Application submitted'),
          h('p', {}, 'Thank you for applying. We will review your application soon.'),
          h('button', { class: 'abtn primary', onclick: finish }, 'Close')));
      } catch (e) {
        err.textContent = e.message;
        submitBtn.disabled = false;
      }
    }

    mount(modal,
      h('h2', {}, 'Apply: ' + p.title),
      h('p', { class: 'sub' }, p.questions.length ? 'Answer each question below, then press Submit.' : 'Fill in your details, then press Submit.'),
      afield('Your name', name),
      afield('Discord username', discord),
      p.questions.map((q, i) => afield(q, answers[i])),
      err,
      h('div', { class: 'abtns' }, h('button', { class: 'abtn', onclick: () => backdrop.remove() }, 'Cancel'), submitBtn));
    backdrop.append(modal);
    document.body.append(backdrop);
    name.focus();
  }

  render();
})();