import { App } from './app.js';
import { Shell } from './shell.js';

const canvas = document.getElementById('screen');
const start = document.getElementById('start');

async function boot() {
  const [app, order] = await Promise.all([App.create(canvas), fetch('data/order.json').then(r => r.json())]);
  const shell = new Shell(app, order);
  window.electranoid = { app, shell };
  app.bindTextField(document.getElementById('nameField'), document.getElementById('nameForm'), document.getElementById('typeHint'));
  app.sys.onUserGesture = () => app.snd.unlock();
  const go = () => {
    start.remove();
    app.snd.unlock();
    app.sys.run(() => shell.main());
  };
  let started = false;
  const once = () => { if (started) return; started = true; window.removeEventListener('keydown', once); go(); };
  if (new URLSearchParams(location.search).has('autostart')) once();
  else { start.addEventListener('click', once); window.addEventListener('keydown', once); }
}
boot();
