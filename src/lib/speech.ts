"use client";

/** Reads English text aloud with the browser's built-in voices (free). */
export function speak(text: string) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  const synth = window.speechSynthesis;
  synth.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "en-US";
  u.rate = text.length < 40 ? 0.85 : 0.95;
  const voices = synth.getVoices();
  const voice =
    voices.find((v) => v.lang === "en-US" && /google|natural/i.test(v.name)) ??
    voices.find((v) => v.lang.startsWith("en"));
  if (voice) u.voice = voice;
  synth.speak(u);
}

export const canSpeak = () =>
  typeof window !== "undefined" && "speechSynthesis" in window;
