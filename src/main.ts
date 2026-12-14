// Glue: canvas, HUD, voice commands, countdown.
import { Game, type Hud } from './game';
import { Voice, type Command } from './voice';

const app = document.querySelector<HTMLElement>('#app');
if (app === null) throw new Error('Missing #app in index.html');

app.innerHTML = `
  <canvas id="scene"></canvas>
  <div id="hud" hidden>
    <div id="stats">
      <span id="speed">0 km/h</span>
      <span id="lap">Lap 1</span>
      <span id="time">0.00</span>
      <span id="best"></span>
    </div>
    <div id="warn" hidden>OFF TRACK — say "straight" and slow down</div>
    <div id="boost" hidden>BOOST!</div>
    <div id="heard"></div>
    <div id="msg"></div>
    <button id="mute" title="Toggle microphone">🎤 mic on</button>
  </div>
  <div id="overlay">
    <h1>Backseat Driver</h1>
    <p>A racing game you drive with your voice. Say:</p>
    <ul>
      <li><b>"gas"</b> — accelerate</li>
      <li><b>"brake"</b> / <b>"stop"</b> — slow down</li>
      <li><b>"left"</b> / <b>"right"</b> / <b>"straight"</b> — steer</li>
      <li><b>"boost"</b> — nitro burst</li>
      <li><b>"restart"</b> — back to the line</li>
    </ul>
    <p id="unsupported" hidden>Sorry, this browser has no speech recognition. Try Chrome or Edge.</p>
    <button id="start">🎤 Start engine</button>
    <p class="hint">Works best in Chrome or Edge, with the mic allowed. One lap around the island.</p>
  </div>
`;

const css = `
  * { box-sizing: border-box; margin: 0; }
  html, body { height: 100%; overflow: hidden; font-family: system-ui, sans-serif; }
  #scene { position: fixed; inset: 0; width: 100%; height: 100%; display: block; }
  #hud { position: fixed; inset: 0; pointer-events: none; color: #fff; text-shadow: 0 1px 3px #000a; }
  #stats {
    position: absolute; top: 3.2rem; left: 0.75rem;
    display: flex; flex-direction: column; gap: 0.2rem;
    font: 700 1.15rem/1.2 system-ui, sans-serif;
  }
  #best { font-weight: 400; font-size: 0.9rem; opacity: 0.85; }
  #warn, #boost {
    position: absolute; top: 40%; left: 50%; translate: -50% -50%;
    font: 800 2rem/1.2 system-ui, sans-serif;
  }
  #warn { color: #ffb3b3; }
  #boost { color: #ffe27a; }
  #heard {
    position: absolute; bottom: 3.4rem; left: 50%; translate: -50%;
    max-width: 90vw; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    font: 400 0.95rem/1.4 system-ui, sans-serif; opacity: 0.9;
  }
  #msg {
    position: absolute; top: 8rem; left: 50%; translate: -50%;
    font: 700 1.3rem/1.3 system-ui, sans-serif; color: #ffe27a;
  }
  #mute {
    position: absolute; bottom: 0.75rem; left: 50%; translate: -50%;
    pointer-events: auto; border: 0; border-radius: 2rem; padding: 0.5rem 1.1rem;
    background: #0f3b2d; color: #f6ecd6; font: 600 0.95rem/1 system-ui, sans-serif; cursor: pointer;
  }
  #overlay {
    position: fixed; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center;
    gap: 0.9rem; padding: 1rem; text-align: center;
    background: #0f3b2dE8; color: #f6ecd6;
  }
  #overlay[hidden] { display: none; }
  #overlay h1 { font-size: 2.2rem; color: #e2ab2f; }
  #overlay ul { text-align: left; line-height: 1.7; }
  #overlay b { color: #e2ab2f; }
  #start {
    border: 0; border-radius: 2rem; padding: 0.8rem 2rem;
    background: #e2ab2f; color: #1c1a17; font: 800 1.2rem/1 system-ui, sans-serif; cursor: pointer;
  }
  #unsupported { color: #ffb3b3; font-weight: 700; }
  .hint { font-size: 0.85rem; opacity: 0.75; max-width: 30rem; }
`;
const style = document.createElement('style');
style.textContent = css;
document.head.append(style);

const $ = <T extends HTMLElement>(id: string) => document.querySelector<T>('#' + id)!;
const hud = $('hud');
const overlay = $('overlay');
const startBtn = $('start');
const muteBtn = $('mute');
const speedEl = $('speed');
const lapEl = $('lap');
const timeEl = $('time');
const bestEl = $('best');
const warnEl = $('warn');
const boostEl = $('boost');
const heardEl = $('heard');
const msgEl = $('msg');

const canvas = $('scene');
if (!(canvas instanceof HTMLCanvasElement)) throw new Error('Missing canvas');

let started = false;
let msgTimer = 0;

const game = new Game(canvas, (h: Hud) => {
  speedEl.textContent = `${h.speed} km/h`;
  lapEl.textContent = `Lap ${h.lap + 1}`;
  timeEl.textContent = `${h.lapTime.toFixed(2)}s`;
  bestEl.textContent = h.best === null ? '' : `Best lap: ${h.best.toFixed(2)}s`;
  warnEl.hidden = !h.offTrack;
  boostEl.hidden = !h.boost;
  if (game.lastLapMsg !== null && game.lastLapMsg !== msgEl.textContent) {
    msgEl.textContent = game.lastLapMsg;
    clearTimeout(msgTimer);
    msgTimer = window.setTimeout(() => (msgEl.textContent = ''), 3000);
  }
});

const voice = new Voice(
  (cmd: Command, heard: string) => {
    heardEl.textContent = `Heard: "${heard}" → ${cmd}`;
    if (cmd === 'start' && !started) startRace();
    else if (cmd === 'restart') startRace();
    else game.command(cmd);
  },
  (text) => {
    if (!started) heardEl.textContent = `Heard: "${text.trim()}"`;
  },
);

function say(text: string) {
  if (!('speechSynthesis' in window)) return;
  const u = new SpeechSynthesisUtterance(text);
  u.rate = 1.1;
  speechSynthesis.speak(u);
}

function startRace() {
  if (!voice.supported) return;
  started = true;
  overlay.hidden = true;
  hud.hidden = false;
  game.restart();
  voice.listen();
  muteBtn.textContent = '🎤 mic on';
  say('Three');
  setTimeout(() => say('Two'), 1000);
  setTimeout(() => say('One'), 2000);
  setTimeout(() => say('Go!'), 3000);
}

if (!voice.supported) {
  startBtn.hidden = true;
  $('unsupported').hidden = false;
}

startBtn.addEventListener('click', startRace);
muteBtn.addEventListener('click', () => {
  if (voice.listening) {
    voice.mute();
    muteBtn.textContent = '🎤 mic off';
  } else {
    voice.listen();
    muteBtn.textContent = '🎤 mic on';
  }
});