import { useCallback, useEffect, useRef, useState } from "react";
import { useExperience } from "../app/ExperienceProvider";
import { getVoiceSettings, justUnlocked, speak, stopVoice } from "../audio/voice";
import { introVoice, STATION_DOTS, stationCardContent } from "../data/stationCards";

const CHAR_MS = 38;
const MIN_SKIP_MS = 500;

/**
 * Full-screen black card at the start and end of each station: what this station is about and how far
 * along the visitor is. Text types itself in; it leaves on its own, or on any key / click.
 */
export function StationCard() {
  const { state, dispatch, scenario } = useExperience();
  const card = state.card;
  const content = card ? stationCardContent(card, state, scenario) : null;
  const reduced = state.settings.reducedMotion;
  const shownAt = useRef(0);
  const cardKey = card ? `${card.kind}-${card.scene}-${state.sceneInstanceId}` : "";
  const [leavingKey, setLeavingKey] = useState("");
  const leaving = cardKey !== "" && leavingKey === cardKey;

  const text = content ? content.title + content.lines.join("") : "";
  // Long enough to read the voice guide captions after they finish typing.
  const holdMs = reduced ? 2600 : 1400 + text.length * CHAR_MS + Math.max(1800, text.length * 40);

  // With the voice on, an intro card stays until the voice guide has been said (語音結束、畫面亮起，互動才開始).
  const voiced = card?.kind === "intro" && getVoiceSettings().enabled;

  const leave = useCallback(() => {
    if (leaving || performance.now() - shownAt.current < MIN_SKIP_MS) return;
    // The browser held the voice back until the first touch: that touch starts the voice instead of skipping.
    if (justUnlocked()) return;
    if (voiced) stopVoice();
    setLeavingKey(cardKey);
  }, [cardKey, leaving, voiced]);

  // A new card starts fresh.
  useEffect(() => {
    if (!cardKey) return;
    shownAt.current = performance.now();
  }, [cardKey]);

  useEffect(() => {
    if (!cardKey || leaving || voiced) return;
    const timer = window.setTimeout(() => setLeavingKey(cardKey), holdMs);
    return () => window.clearTimeout(timer);
  }, [cardKey, holdMs, leaving, voiced]);

  // Say the station's voice guide; the card leaves a moment after the last word.
  const introScene = voiced ? card?.scene : undefined;
  useEffect(() => {
    if (!cardKey || !introScene) return;
    let alive = true;
    let timer = 0;
    void speak(introVoice(introScene, scenario)).then(() => {
      if (alive) timer = window.setTimeout(() => setLeavingKey(cardKey), 900);
    });
    return () => { alive = false; window.clearTimeout(timer); };
  }, [cardKey, introScene, scenario]);

  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(() => dispatch({ type: "CARD_DONE" }), reduced ? 150 : 550);
    return () => window.clearTimeout(timer);
  }, [dispatch, leaving, reduced]);

  // While the card is up it owns the keyboard (except D for the presenter tools).
  useEffect(() => {
    if (!cardKey) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "d" || event.key === "D") return;
      if ((event.target as HTMLElement | null)?.closest(".presenter-panel")) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.repeat) leave();
    };
    window.addEventListener("keydown", handleKey, true);
    return () => window.removeEventListener("keydown", handleKey, true);
  }, [cardKey, leave]);

  if (!card || !content) return null;
  let index = 0;
  const typed = (value: string) => Array.from(value).map((char) => {
    index += 1;
    return <span key={index} className="card-char" style={{ ["--i" as string]: index }}>{char}</span>;
  });

  return (
    <div
      key={cardKey}
      className={`station-card is-${card.kind}${leaving ? " is-leaving" : ""}${reduced ? " is-reduced" : ""}${voiced ? " is-voiced" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label={`${content.kicker}：${content.title}`}
      data-station-card={card.kind}
      onClick={leave}
      style={{ ["--hold" as string]: `${holdMs}ms` }}
    >
      <div className="card-body">
        <p className="card-kicker">{content.kicker}</p>
        <h2 className="card-title">{typed(content.title)}</h2>
        {content.lines.map((line) => <p key={line} className="card-line">{typed(line)}</p>)}
        <ol className="card-progress" aria-label="進度">
          {STATION_DOTS.map((name, station) => (
            <li
              key={name}
              className={station < content.station || (station === content.station && card.kind === "outro") ? "is-done" : station === content.station ? "is-current" : ""}
            >
              <span aria-hidden="true" />{name}
            </li>
          ))}
        </ol>
      </div>
      <p className="card-skip">{voiced ? "語音結束後自動開始；按任意鍵或點一下可跳過" : "按任意鍵或點一下繼續"}<span className="card-timer" aria-hidden="true" /></p>
    </div>
  );
}
