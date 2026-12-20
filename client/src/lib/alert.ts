/** Grab the player's attention when it's their turn: vibration, a short beep, the tab title and a system notification. */
let audio: AudioContext | null = null;

function beep() {
  try {
    audio ??= new AudioContext();
    const t = audio.currentTime;
    for (const [i, freq] of [880, 1320].entries()) {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.25, t + i * 0.18);
      gain.gain.exponentialRampToValueAtTime(0.001, t + i * 0.18 + 0.15);
      osc.connect(gain).connect(audio.destination);
      osc.start(t + i * 0.18);
      osc.stop(t + i * 0.18 + 0.16);
    }
  } catch {
    /* sound is a bonus */
  }
}

let titleTimer: number | undefined;
function flashTitle(text: string) {
  const original = document.title.startsWith('🏓') ? 'TT Arena' : document.title;
  window.clearInterval(titleTimer);
  let on = false;
  titleTimer = window.setInterval(() => {
    on = !on;
    document.title = on ? `🏓 ${text}` : original;
    if (!document.hidden && on) {
      window.clearInterval(titleTimer);
      window.setTimeout(() => (document.title = original), 4000);
    }
  }, 1000);
}

export function canAskNotifications(): boolean {
  return typeof Notification !== 'undefined' && Notification.permission === 'default';
}

export async function askNotifications(): Promise<boolean> {
  if (typeof Notification === 'undefined') return false;
  beep(); // unlocks audio on iOS/Chrome while we have a user gesture
  return (await Notification.requestPermission()) === 'granted';
}

let lastAlert = 0;
export function alertPlayer(text: string) {
  if (Date.now() - lastAlert < 5000) return; // socket notice and status change can arrive together
  lastAlert = Date.now();
  if ('vibrate' in navigator) navigator.vibrate?.([300, 150, 300, 150, 300]);
  beep();
  flashTitle(text);
  if (document.hidden && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
    try {
      new Notification('TT Arena', { body: text, tag: 'tt-turn' });
    } catch {
      /* some mobile browsers only allow notifications from a service worker */
    }
  }
}
