import { useEffect, useRef } from "react";
import { speak, type VoiceSegment } from "./voice";

/** Say a system line once, the moment `when` becomes true (per mounted station). */
export function useVoiceLine(when: boolean, segments: VoiceSegment[]): void {
  const said = useRef(false);
  const latest = useRef(segments);
  useEffect(() => { latest.current = segments; });
  useEffect(() => {
    if (!when || said.current) return;
    said.current = true;
    void speak(latest.current);
  }, [when]);
}
