/**
 * The voice guide. Every line has a clip id: if `public/voice/<id>.mp3` exists it is played,
 * otherwise the computer's own Chinese text-to-speech voice reads the line (works offline on
 * Windows / macOS). Lines with a live field (the last visitor's question) have no clip id and are
 * always read by text-to-speech.
 */
export interface VoiceSegment {
  /** Recorded clip name without extension, e.g. "vector-intro-1". Omit for live text. */
  id?: string;
  text: string;
}

export interface VoiceSettings {
  enabled: boolean;
  /** 0..1 */
  volume: number;
  /** Text-to-speech speed, 0.6..1.2 */
  rate: number;
}

const KEY = "before-the-answer.voice";
const listeners = new Set<() => void>();
const missingClips = new Set<string>();
let settings: VoiceSettings = { enabled: false, volume: 0.9, rate: 0.9 };
let session = 0;
let currentAudio: HTMLAudioElement | null = null;
/** The browser refused to play before the visitor touched anything; retried on the first touch / key. */
let pendingRetry: (() => void) | null = null;
let unlockedAt = -Infinity;

/** True right after a touch / key press was used to unlock blocked audio (so it should not also skip a card). */
export function justUnlocked(): boolean {
  return performance.now() - unlockedAt < 300;
}

function load(): void {
  if (typeof window === "undefined") return;
  const param = new URLSearchParams(window.location.search).get("voice");
  let saved: Partial<VoiceSettings> = {};
  try {
    saved = JSON.parse(window.localStorage.getItem(KEY) ?? "{}") as Partial<VoiceSettings>;
  } catch {
    // ignore broken storage
  }
  // On for visitors, off under browser automation unless ?voice=on; ?voice=off always wins.
  const enabled = param ? param !== "off" : saved.enabled ?? !navigator.webdriver;
  settings = { ...settings, ...saved, enabled };
  const retry = () => {
    const run = pendingRetry;
    if (!run) return;
    pendingRetry = null;
    unlockedAt = performance.now();
    run();
  };
  window.addEventListener("pointerdown", retry, true);
  window.addEventListener("keydown", retry, true);
}
load();

export function getVoiceSettings(): VoiceSettings {
  return settings;
}

export function setVoiceSettings(patch: Partial<VoiceSettings>): void {
  settings = { ...settings, ...patch };
  try {
    window.localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // storage blocked: the setting lasts until the page reloads
  }
  if (!settings.enabled) stopVoice();
  if (currentAudio) currentAudio.volume = settings.volume;
  listeners.forEach((listener) => listener());
}

export function subscribeVoice(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function synth(): SpeechSynthesis | null {
  return typeof window !== "undefined" && "speechSynthesis" in window ? window.speechSynthesis : null;
}

/** A Traditional Chinese voice if the computer has one, then any Chinese voice. */
export function pickChineseVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  const rank = (voice: SpeechSynthesisVoice) => {
    const lang = voice.lang.toLowerCase().replace("_", "-");
    if (lang === "zh-tw" || lang.startsWith("zh-hant")) return 0;
    if (lang === "zh-hk") return 1;
    if (lang.startsWith("zh")) return 2;
    return 9;
  };
  // Neural voices (Edge: "Microsoft HsiaoChen Online (Natural)") sound far less robotic than the old local ones.
  const natural = (voice: SpeechSynthesisVoice) => (/natural|neural/iu.test(voice.name) ? 0 : 1);
  return [...voices].filter((voice) => rank(voice) < 9).sort((a, b) => rank(a) - rank(b) || natural(a) - natural(b) || Number(b.localService) - Number(a.localService))[0] ?? null;
}

function speakText(text: string, token: number): Promise<void> {
  const engine = synth();
  if (!engine || token !== session) return Promise.resolve();
  return new Promise((resolve) => {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "zh-TW";
    const voice = pickChineseVoice(engine.getVoices());
    if (voice) utterance.voice = voice;
    utterance.rate = settings.rate;
    utterance.volume = settings.volume;
    // Some engines never fire "end"; don't let a station wait forever.
    const guard = window.setTimeout(() => resolve(), 2500 + Array.from(text).length * 400);
    const finish = () => { window.clearTimeout(guard); resolve(); };
    utterance.onend = finish;
    utterance.onerror = (event) => {
      if (event.error === "not-allowed" && token === session) {
        window.clearTimeout(guard);
        pendingRetry = () => { void speakText(text, token).then(resolve); };
        return;
      }
      finish();
    };
    engine.speak(utterance);
  });
}

function playClip(id: string, token: number): Promise<boolean> {
  if (missingClips.has(id) || token !== session) return Promise.resolve(false);
  return new Promise((resolve) => {
    const audio = new Audio(`${import.meta.env.BASE_URL}voice/${encodeURIComponent(id)}.mp3`);
    audio.volume = settings.volume;
    currentAudio = audio;
    const done = (played: boolean) => {
      if (currentAudio === audio) currentAudio = null;
      resolve(played);
    };
    audio.onended = () => done(true);
    audio.onerror = () => { missingClips.add(id); done(false); };
    audio.play().catch((error: unknown) => {
      if (error instanceof DOMException && error.name === "NotAllowedError" && token === session) {
        pendingRetry = () => { void audio.play().catch(() => done(true)); };
        return;
      }
      if (!(error instanceof DOMException && error.name === "AbortError")) { missingClips.add(id); done(false); }
    });
  });
}

/**
 * Say the segments in order. Starting a new line stops whatever was playing.
 * Resolves when everything has been said (at once when the voice is off or stopped).
 */
export async function speak(segments: VoiceSegment[]): Promise<void> {
  stopVoice();
  if (!settings.enabled) return;
  const token = session;
  for (const segment of segments) {
    if (token !== session) return;
    const played = segment.id ? await playClip(segment.id, token) : false;
    if (played) continue;
    // Sentence by sentence: natural pauses, and long lines never hit an engine's length limit.
    for (const sentence of segment.text.split(/(?<=[。？！；])/u).map((part) => part.trim()).filter(Boolean)) {
      if (token !== session) return;
      await speakText(sentence, token);
    }
  }
}

export function stopVoice(): void {
  session += 1;
  pendingRetry = null;
  if (currentAudio) {
    currentAudio.pause();
    currentAudio = null;
  }
  synth()?.cancel();
}
