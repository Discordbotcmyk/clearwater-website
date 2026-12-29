(() => {
  const code = new URLSearchParams(location.search).get('error');
  const MESSAGES = {
    nostaff: ['No Position Found', 'Our system could not find your staff position, please contact a school campus leadership member.'],
    nograde: ['No Grade Level Found', 'We could not find your current grade level. Please ensure that you are registered with Clearwater High School. If you’re still having issues, please contact a guidance counselor.'],
    login: ['Sign-in Problem', 'Something went wrong while signing in. Please try again.'],
  };
  const msg = MESSAGES[code];
  if (!msg) return;

  history.replaceState(null, '', '/'); // so a refresh doesn't show it again
  const close = () => box.remove();
  const box = h('div', { class: 'popup-backdrop', onclick: (e) => { if (e.target === box) close(); } },
    h('div', { class: 'popup', role: 'alertdialog' },
      h('div', { class: 'icon' }, '!'),
      h('h2', {}, msg[0]),
      h('p', {}, msg[1]),
      h('button', { onclick: close }, 'Close')));
  document.body.append(box);
})();