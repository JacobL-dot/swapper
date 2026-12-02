// Floating switcher: open sessions, then saved computers. One click shows or connects.
const w = window.swapper.widget;
const $ = (id) => document.getElementById(id);

function render(list) {
  const box = $('list');
  box.innerHTML = '';
  list.forEach((s, i) => {
    if (s.state === 'saved' && i > 0 && list[i - 1].state !== 'saved') box.append(Object.assign(document.createElement('div'), { className: 'sep' }));
    const b = document.createElement('button');
    b.className = 's' + (s.active ? ' active' : '') + (s.state === 'saved' ? ' saved' : s.state !== 'live' ? ' busy' : '');
    b.innerHTML = '<span class="dot"></span><span><b></b><small></small></span><i></i>';
    b.querySelector('b').textContent = s.name;
    b.querySelector('small').textContent = s.sub || '';
    b.querySelector('i').textContent = s.state === 'live' && s.rtt != null ? `${s.rtt} ms` : '';
    b.onclick = () => w.pick(s.id);
    box.append(b);
  });
  w.resize($('panel').offsetHeight + 12);
}

const setPin = (on) => $('pin').classList.toggle('on', on);
$('home').onclick = () => w.home();
$('corner').onclick = () => w.corner();
$('pin').onclick = async () => setPin(await w.pin());
w.onSessions(render);
w.get().then((st) => {
  $('pin').title = st.labels.pin;
  $('corner').title = st.labels.corner;
  $('home').title = st.labels.home;
  setPin(st.pinned);
  render(st.list);
});
