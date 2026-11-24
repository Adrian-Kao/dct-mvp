import { useSyncExternalStore } from "react";
import { getVoiceSettings, pickChineseVoice, setVoiceSettings, speak, subscribeVoice } from "../audio/voice";
import { VOICE_GUIDE } from "../data/stationCards";

const hasSpeech = () => typeof window !== "undefined" && "speechSynthesis" in window;

function subscribeVoices(listener: () => void): () => void {
  if (!hasSpeech()) return () => {};
  window.speechSynthesis.addEventListener("voiceschanged", listener);
  return () => window.speechSynthesis.removeEventListener("voiceschanged", listener);
}

/** The Chinese voice this computer offers, "" while the list is still loading, null when there is none. */
function chineseVoiceName(): string | null {
  if (!hasSpeech()) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return "";
  return pickChineseVoice(voices)?.name ?? null;
}

/** Presenter tools: voice guide on / off, volume, speed, and a test line. */
export function VoiceControls() {
  const settings = useSyncExternalStore(subscribeVoice, getVoiceSettings);
  const voiceName = useSyncExternalStore(subscribeVoices, chineseVoiceName);
  return (
    <fieldset className="quality-controls voice-controls">
      <legend>語音引導</legend>
      <label className="toggle-row">
        <input type="checkbox" checked={settings.enabled} onChange={(event) => setVoiceSettings({ enabled: event.target.checked })} />
        <span>播放語音</span>
      </label>
      <label className="range-row">
        <span>音量</span>
        <input type="range" min={0} max={1} step={0.05} value={settings.volume} onChange={(event) => setVoiceSettings({ volume: Number(event.target.value) })} aria-label="語音音量" />
      </label>
      <label className="range-row">
        <span>語速</span>
        <input type="range" min={0.6} max={1.2} step={0.05} value={settings.rate} onChange={(event) => setVoiceSettings({ rate: Number(event.target.value) })} aria-label="語音速度" />
      </label>
      <button type="button" disabled={!settings.enabled} onClick={() => void speak([{ id: "input-intro-1", text: VOICE_GUIDE.input.lines[0] }])}>試聽</button>
      <p className="panel-note">
        有錄音檔（public/voice/）就播錄音，沒有就用電腦語音：
        {voiceName === "" ? "偵測中……" : voiceName ?? "這台電腦找不到中文語音，請在系統設定安裝「中文（台灣）」語音。"}
      </p>
    </fieldset>
  );
}
