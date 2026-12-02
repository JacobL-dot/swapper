// Always-on-top switcher: one row per open session, click to show it in the main window.
const w = window.swapper.widget;
const list = document.getElementById('list');

function render(sessions) {
  list.innerHTML = '';
  for (const s of sessions) {
    const b = document.createElement('button');
    b.className = 's' + (s.active ? ' active' : '') + (s.state !== 'live' ? ' busy' : '');
    b.innerHTML = '<span class="dot"></span><span><b></b><small></small></span><i></i>';
    b.querySelector('b').textContent = s.name;
    b.querySelector('small').textContent = s.platform;
    b.querySelector('i').textContent = s.state === 'live' && s.rtt != null ? `${s.rtt} ms` : s.state === 'live' ? '' : '…';
    b.onclick = () => w.pick(s.id);
    list.append(b);
  }
  w.resize(document.getElementById('panel').offsetHeight + 12);
}

document.getElementById('home').onclick = () => w.home();
w.onSessions(render);
w.get().then(render);
