export type NotificationSoundKind = 'pass' | 'fail' | 'info' | 'warn';

let sharedAudioCtx: AudioContext | null = null;
let unlockRegistered = false;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;

  if (!sharedAudioCtx) {
    try {
      sharedAudioCtx = new Ctx();
    } catch {
      return null;
    }
  }
  return sharedAudioCtx;
}

export function registerAudioUnlock(): void {
  if (typeof window === 'undefined' || unlockRegistered) return;
  unlockRegistered = true;

  const unlock = () => {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }
  };

  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });
}

function scheduleTone(
  ctx: AudioContext,
  freq: number,
  startOffsetSec: number,
  durationSec: number,
  type: OscillatorType,
  peakGain: number
): void {
  const now = ctx.currentTime + startOffsetSec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(peakGain, now + 0.018);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + durationSec + 0.02);
}

export function playNotificationSound(kind: NotificationSoundKind): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const play = () => {
    try {
      if (kind === 'pass') {
        // Warm ascending major triad chime (C5 -> E5 -> G5)
        scheduleTone(ctx, 523.25, 0, 0.24, 'sine', 0.09);
        scheduleTone(ctx, 659.25, 0.09, 0.26, 'sine', 0.09);
        scheduleTone(ctx, 783.99, 0.18, 0.42, 'triangle', 0.075);
      } else if (kind === 'fail') {
        // Calm descending two-tone alert (G4 -> D4)
        scheduleTone(ctx, 392.0, 0, 0.24, 'triangle', 0.085);
        scheduleTone(ctx, 293.66, 0.14, 0.38, 'sine', 0.09);
      } else if (kind === 'warn') {
        // Double soft attention ping
        scheduleTone(ctx, 493.88, 0, 0.16, 'sine', 0.07);
        scheduleTone(ctx, 493.88, 0.18, 0.22, 'sine', 0.06);
      } else {
        // Single clean crystal chime
        scheduleTone(ctx, 587.33, 0, 0.26, 'sine', 0.075);
      }
    } catch {
      // Ignore audio errors when browser blocks playback
    }
  };

  if (ctx.state === 'suspended') {
    void ctx
      .resume()
      .then(play)
      .catch(() => undefined);
  } else {
    play();
  }
}
