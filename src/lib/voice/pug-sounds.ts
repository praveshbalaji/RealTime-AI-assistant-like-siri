/**
 * Synthesizes playful real-life pug vocalizations (snort, soft_woof, loud_bark)
 * via WebAudio so both Windows Desktop and Android/iOS play zero-latency pet sounds.
 */

export type PugSoundKind = 'none' | 'snort' | 'soft_woof' | 'loud_bark';

function singleWoof(ctx: AudioContext, startAt: number, loud: boolean) {
  const osc = ctx.createOscillator();
  const sub = ctx.createOscillator();
  const filter = ctx.createBiquadFilter();
  const gain = ctx.createGain();

  osc.type = 'sawtooth';
  sub.type = 'triangle';

  const startFreq = loud ? 340 : 280;
  const endFreq = loud ? 155 : 140;
  const dur = loud ? 0.18 : 0.14;
  const peak = loud ? 0.34 : 0.16;

  osc.frequency.setValueAtTime(startFreq, startAt);
  osc.frequency.exponentialRampToValueAtTime(endFreq, startAt + dur);
  sub.frequency.setValueAtTime(startFreq * 0.5, startAt);
  sub.frequency.exponentialRampToValueAtTime(endFreq * 0.5, startAt + dur);

  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(loud ? 680 : 520, startAt);
  filter.Q.value = 1.6;

  gain.gain.setValueAtTime(0.001, startAt);
  gain.gain.exponentialRampToValueAtTime(peak, startAt + 0.022);
  gain.gain.exponentialRampToValueAtTime(0.001, startAt + dur);

  osc.connect(filter);
  sub.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);

  osc.start(startAt);
  sub.start(startAt);
  osc.stop(startAt + dur + 0.02);
  sub.stop(startAt + dur + 0.02);
}

function playSnort(ctx: AudioContext, startAt: number) {
  const sampleRate = ctx.sampleRate;
  const len = Math.floor(sampleRate * 0.16);
  const buffer = ctx.createBuffer(1, len, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) {
    data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  }
  const src = ctx.createBufferSource();
  src.buffer = buffer;

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(420, startAt);
  filter.Q.value = 2.8;

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.001, startAt);
  gain.gain.exponentialRampToValueAtTime(0.18, startAt + 0.03);
  gain.gain.exponentialRampToValueAtTime(0.001, startAt + 0.15);

  src.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  src.start(startAt);
}

export function playPugSound(kind: PugSoundKind): void {
  if (kind === 'none' || typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime;
    if (kind === 'snort') {
      playSnort(ctx, now);
    } else if (kind === 'soft_woof') {
      singleWoof(ctx, now, false);
    } else if (kind === 'loud_bark') {
      singleWoof(ctx, now, true);
      singleWoof(ctx, now + 0.22, true);
    }
    setTimeout(() => void ctx.close().catch(() => {}), 900);
  } catch {
    /* audio playback blocked */
  }
}
