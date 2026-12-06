import type { PhysicsEvent } from './types';

class BilliardSoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private lastBallClackAt = 0;

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (!this.noiseBuffer && this.ctx) {
      const sampleRate = this.ctx.sampleRate;
      const length = Math.floor(sampleRate * 0.25);
      const buf = this.ctx.createBuffer(1, length, sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buf;
    }
    return this.ctx;
  }

  public setMuted(m: boolean): void {
    this.muted = m;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public unlock(): void {
    this.ensureContext();
  }

  public playCueStrike(power: number): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    const gainScale = Math.max(0.12, Math.min(0.85, 0.14 + power * 0.7));

    // Leather tip thump
    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(190 + power * 90, now);
    osc.frequency.exponentialRampToValueAtTime(58, now + 0.055);
    oscGain.gain.setValueAtTime(gainScale * 0.65, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    osc.connect(oscGain);
    oscGain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.07);

    // Crisp phenolic tip click + chalk burst
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2400 + power * 900, now);
    filter.Q.setValueAtTime(3.2, now);
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(gainScale * 0.45, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.032);
    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + 0.04);
  }

  public playBallCollision(intensity: number): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    // Throttle ultra-dense break clacks slightly so audio stays crisp
    if (now - this.lastBallClackAt < 0.012 && intensity < 0.4) return;
    this.lastBallClackAt = now;

    const clamped = Math.max(0.04, Math.min(1, intensity));
    const vol = Math.pow(clamped, 0.85) * 0.55;
    const pitchJitter = 0.94 + Math.random() * 0.12;

    // Sharp phenolic click transient (two resonant partials)
    const freqs = [2850 * pitchJitter, 4950 * pitchJitter];
    for (let i = 0; i < freqs.length; i++) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freqs[i], now);
      osc.frequency.exponentialRampToValueAtTime(freqs[i] * 0.82, now + 0.025);
      gain.gain.setValueAtTime(vol * (i === 0 ? 0.55 : 0.28), now);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.028);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.032);
    }

    // Brief impulse noise snap
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(1800, now);
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(vol * 0.35, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.014);
    noise.connect(hp);
    hp.connect(nGain);
    nGain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + 0.018);
  }

  public playRailBounce(intensity: number): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const clamped = Math.max(0.05, Math.min(1, intensity));
    const vol = Math.pow(clamped, 0.9) * 0.42;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(135 + clamped * 45, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.075);
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  public playPocketDrop(isScratch: boolean): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    // Soft leather pocket thud + rattle
    const times = [0, 0.055, 0.12];
    times.forEach((offset, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime((isScratch ? 115 : 155) - idx * 24, now + offset);
      osc.frequency.exponentialRampToValueAtTime(48, now + offset + 0.07);
      gain.gain.setValueAtTime(0.24 / (idx + 1), now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.075);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.08);
    });
  }

  public playChime(type: 'win' | 'foul'): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = type === 'win' ? [440, 554.37, 659.25, 880] : [260, 215];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.09);
      gain.gain.setValueAtTime(0.12, now + i * 0.09);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.09 + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.09);
      osc.stop(now + i * 0.09 + 0.38);
    });
  }

  public playPhysicsEvents(events: PhysicsEvent[]): void {
    for (const ev of events) {
      if (ev.type === 'ball_ball') {
        this.playBallCollision(ev.intensity);
      } else if (ev.type === 'ball_rail') {
        this.playRailBounce(ev.intensity);
      } else if (ev.type === 'ball_pocket') {
        this.playPocketDrop(ev.ballA === 0);
      }
    }
  }
}

export const soundEngine = new BilliardSoundEngine();
