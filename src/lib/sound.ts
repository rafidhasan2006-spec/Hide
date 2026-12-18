// Sound cues strictly for discrete game events (capture, leave, boundary out, match end).
// NEVER play audio or vibration for Impostor proximity.

let audioCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return null;
    audioCtx = new AudioContextClass();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(freq: number, durationMs: number, delayMs = 0, volume = 0.08): void {
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime + delayMs / 1000;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(volume, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationMs / 1000);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + durationMs / 1000 + 0.02);
}

export function playEventSound(
  event: 'CAPTURE' | 'LEAVE' | 'BOUNDARY_OUT' | 'GAME_END' | 'ROLE_REVEAL',
  enabled: boolean
): void {
  if (!enabled) return;
  switch (event) {
    case 'CAPTURE':
      playTone(440, 140, 0, 0.09);
      playTone(311, 240, 110, 0.09);
      break;
    case 'LEAVE':
      playTone(392, 120, 0, 0.07);
      playTone(293, 180, 100, 0.06);
      break;
    case 'BOUNDARY_OUT':
      playTone(330, 160, 0, 0.08);
      playTone(260, 220, 140, 0.08);
      break;
    case 'GAME_END':
      playTone(523, 160, 0, 0.08);
      playTone(659, 160, 120, 0.08);
      playTone(784, 320, 240, 0.09);
      break;
    case 'ROLE_REVEAL':
      playTone(261, 180, 0, 0.07);
      playTone(392, 260, 120, 0.08);
      break;
  }
}
