"use client";

/** Two-tone "ding-dong" chime with WebAudio (no audio files needed). */
let ctx: AudioContext | null = null;

export function unlockAudio() {
  if (!ctx) ctx = new AudioContext();
  if (ctx.state === "suspended") void ctx.resume();
}

export function chime() {
  if (!ctx) return;
  const now = ctx.currentTime;
  for (const [i, freq] of [659.25, 523.25].entries()) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    const t = now + i * 0.42;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(0.35, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 1.1);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 1.2);
  }
}

/** "Token A 27, please go to Counter 3" — spelled so speech engines read it clearly. */
export function announce(displayCode: string, counterName: string) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  const spoken = displayCode.replace(/^([A-Z]+)(\d+)$/, (_m, p: string, n: string) => `${p.split("").join(" ")} ${n}`);
  const u = new SpeechSynthesisUtterance(`Token ${spoken}, please go to ${counterName}`);
  u.rate = 0.9;
  u.lang = "en-IN";
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(u);
}
