// Interface sounds are synthesised; the loudspeaker and buzzer play what the simulator computed.
import { useLab } from './store';

type Name = 'plug' | 'unplug' | 'drop' | 'detent' | 'switch' | 'button' | 'deny' | 'fail';
class Fx {
  private ac: AudioContext | null = null; private noise: AudioBuffer | null = null; private lastDetent = 0;
  private voice: { src: AudioBufferSourceNode; g: GainNode } | null = null; private buzzer: { o: OscillatorNode; g: GainNode } | null = null;
  /** browsers allow sound only after a gesture */
  wake() { if (!this.ac && typeof AudioContext !== 'undefined') { this.ac = new AudioContext(); const b = (this.noise = this.ac.createBuffer(1, this.ac.sampleRate / 4, this.ac.sampleRate)), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; } if (this.ac?.state === 'suspended') void this.ac.resume(); }
  private get vol() { const s = useLab.getState().settings; return s.sound ? s.volume : 0; }
  private hit(f: number, q: number, len: number, gain: number, at = 0, body = 0) {
    const a = this.ac, v = this.vol; if (!a || !this.noise || !v) return; const t = a.currentTime + at, s = a.createBufferSource(), b = a.createBiquadFilter(), g = a.createGain();
    s.buffer = this.noise; b.type = 'bandpass'; b.frequency.value = f; b.Q.value = q; g.gain.setValueAtTime(gain * v, t); g.gain.exponentialRampToValueAtTime(1e-4, t + len); s.connect(b).connect(g).connect(a.destination); s.start(t, Math.random() * 0.1, len + 0.02);
    if (body) { const o = a.createOscillator(), h = a.createGain(); o.frequency.setValueAtTime(body, t); o.frequency.exponentialRampToValueAtTime(body * 0.6, t + len); h.gain.setValueAtTime(gain * 0.35 * v, t); h.gain.exponentialRampToValueAtTime(1e-4, t + len); o.connect(h).connect(a.destination); o.start(t); o.stop(t + len + 0.02); }
  }
  play(n: Name) {
    if (n === 'detent') { const t = performance.now(); if (t - this.lastDetent < 28) return; this.lastDetent = t; }
    switch (n) {
      case 'plug': this.hit(2600, 2, 0.05, 0.5, 0, 190); this.hit(4200, 3, 0.03, 0.35, 0.028); break;
      case 'unplug': this.hit(3400, 2.5, 0.045, 0.35, 0, 240); break;
      case 'drop': this.hit(700, 1.2, 0.09, 0.4, 0, 120); break;
      case 'detent': this.hit(3000, 5, 0.014, 0.28); break;
      case 'switch': this.hit(2100, 2, 0.035, 0.75, 0, 160); this.hit(3600, 3, 0.02, 0.4, 0.018); break;
      case 'button': this.hit(1700, 2, 0.028, 0.4, 0, 210); break;
      case 'deny': this.hit(420, 2, 0.08, 0.5, 0, 130); break;
      case 'fail': this.hit(5200, 1, 0.12, 0.6); this.hit(900, 1, 0.2, 0.4, 0.02, 90); break;
    }
  }
  buzz(ms: number) { if (useLab.getState().settings.haptic && navigator.userActivation?.hasBeenActive) navigator.vibrate?.(ms); }
  /** loop a computed piece of loudspeaker voltage; 2 V peak is full volume */
  speaker(pcm: Float32Array | null, rate: number) {
    const a = this.ac; if (!a) return; const t = a.currentTime;
    if (this.voice) { this.voice.g.gain.setTargetAtTime(0, t, 0.012); this.voice.src.stop(t + 0.08); this.voice = null; }
    if (!pcm || pcm.length < 32 || !this.vol) return;
    const b = a.createBuffer(1, pcm.length, rate); b.getChannelData(0).set(pcm); const src = a.createBufferSource(), g = a.createGain(), lim = a.createDynamicsCompressor();
    src.buffer = b; src.loop = true; g.gain.setValueAtTime(0, t); g.gain.setTargetAtTime(this.vol * 0.35, t, 0.012); src.connect(g).connect(lim).connect(a.destination); src.start(); this.voice = { src, g };
  }
  buzzerOn(level: number) {
    const a = this.ac; if (!a) return; const v = level * this.vol * 0.12;
    if (!this.buzzer) { if (!v) return; const o = a.createOscillator(), g = a.createGain(); o.type = 'square'; o.frequency.value = 2300; g.gain.value = 0; o.connect(g).connect(a.destination); o.start(); this.buzzer = { o, g }; }
    this.buzzer.g.gain.setTargetAtTime(v, a.currentTime, 0.01);
  }
  silence() { this.speaker(null, 44100); this.buzzerOn(0); }
}
export const fx = new Fx();
