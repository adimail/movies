import { flight } from "../flight";

/**
 * A quiet synthesised drone with a wind layer that rises with flight speed. Nothing is downloaded,
 * and nothing is created until the listener turns it on.
 */
const MASTER_LEVEL = 0.16;
const CHORD = [55, 82.41, 110, 164.81, 246.94];

interface Ambience {
  context: AudioContext;
  master: GainNode;
  wind: GainNode;
  windTone: BiquadFilterNode;
}

let ambience: Ambience | null = null;
let windTimer = 0;
let waitingForGesture = false;

function build(): Ambience {
  const context = new AudioContext();
  const master = context.createGain();
  master.gain.value = 0;
  master.connect(context.destination);

  const padTone = context.createBiquadFilter();
  padTone.type = "lowpass";
  padTone.frequency.value = 420;
  padTone.connect(master);

  CHORD.forEach((frequency, i) => {
    const voice = context.createGain();
    voice.gain.value = 0.2 / (1 + i * 0.5);
    voice.connect(padTone);
    for (const detune of [-5, 5]) {
      const oscillator = context.createOscillator();
      oscillator.type = i < 2 ? "triangle" : "sine";
      oscillator.frequency.value = frequency;
      oscillator.detune.value = detune + i;
      oscillator.connect(voice);
      oscillator.start();
    }
    // Each voice breathes at its own pace, so the chord never repeats exactly.
    const lfo = context.createOscillator();
    const depth = context.createGain();
    lfo.frequency.value = 0.03 + i * 0.017;
    depth.gain.value = voice.gain.value * 0.6;
    lfo.connect(depth).connect(voice.gain);
    lfo.start();
  });

  const noise = context.createBuffer(1, context.sampleRate * 3, context.sampleRate);
  const samples = noise.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  const source = context.createBufferSource();
  source.buffer = noise;
  source.loop = true;
  const windTone = context.createBiquadFilter();
  windTone.type = "bandpass";
  windTone.frequency.value = 260;
  windTone.Q.value = 0.6;
  const wind = context.createGain();
  wind.gain.value = 0;
  source.connect(windTone).connect(wind).connect(master);
  source.start();

  return { context, master, wind, windTone };
}

function resumeOnGesture() {
  if (waitingForGesture) return;
  waitingForGesture = true;
  const resume = () => {
    waitingForGesture = false;
    window.removeEventListener("pointerdown", resume);
    window.removeEventListener("keydown", resume);
    if (windTimer) ambience?.context.resume();
  };
  window.addEventListener("pointerdown", resume);
  window.addEventListener("keydown", resume);
}

export function setAmbience(on: boolean) {
  if (!on) {
    if (!ambience) return;
    clearInterval(windTimer);
    windTimer = 0;
    const { context, master } = ambience;
    master.gain.setTargetAtTime(0, context.currentTime, 0.25);
    setTimeout(() => {
      if (!windTimer) context.suspend();
    }, 1200);
    return;
  }

  ambience ??= build();
  const { context, master, wind, windTone } = ambience;
  context.resume();
  // Browsers block sound until the first interaction, e.g. when the setting was saved earlier.
  if (context.state !== "running") resumeOnGesture();
  master.gain.setTargetAtTime(MASTER_LEVEL, context.currentTime, 1.2);
  clearInterval(windTimer);
  windTimer = window.setInterval(() => {
    wind.gain.setTargetAtTime(flight.warp * 0.9, context.currentTime, 0.12);
    windTone.frequency.setTargetAtTime(260 + flight.warp * 900, context.currentTime, 0.15);
  }, 80);
}
