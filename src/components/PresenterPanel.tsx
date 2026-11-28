import { useState } from "react";
import { useExperience } from "../app/ExperienceProvider";
import { sceneLabels, sceneOrder, type SceneId } from "../app/sceneOrder";
import { stopVoice } from "../audio/voice";
import { QualityControls } from "./QualityControls";
import { VoiceControls } from "./VoiceControls";

export function PresenterPanel() {
  const { state, dispatch, scenario } = useExperience();
  const [scene, setScene] = useState<SceneId>(state.scene);
  return (
    <aside className="presenter-panel" aria-label="演示工具">
      <div className="panel-title-row">
        <div>
          <p className="eyebrow">PRESENTER</p>
          <h2>演示工具</h2>
        </div>
        <button type="button" className="icon-button" aria-label="關閉演示工具" onClick={() => dispatch({ type: "TOGGLE_PRESENTER", open: false })}>×</button>
      </div>
      <label>
        <span>場景</span>
        <select value={scene} onChange={(event) => setScene(event.target.value as SceneId)}>
          {sceneOrder.map((id, index) => <option key={id} value={id}>{String(index + 1).padStart(2, "0")} · {sceneLabels[id]}</option>)}
        </select>
      </label>
      <button type="button" className="primary-button" onClick={() => { stopVoice(); dispatch({ type: "LOAD_PRESENTER_FIXTURE", scene, scenario }); }}>跳至所選場景</button>
      <div className="panel-actions">
        <button type="button" onClick={() => { stopVoice(); dispatch({ type: "REPLAY_SCENE", scenario }); }}>重播當幕</button>
        <button type="button" onClick={() => { stopVoice(); dispatch({ type: "RESET_EXPERIENCE" }); }}>重新開始</button>
      </div>
      <QualityControls />
      <VoiceControls />
      <a className="ghost-button admin-link" href="?admin" target="_blank" rel="noopener">開啟後台（換題目、改每一站）</a>
      <p className="panel-note">快捷鍵 D 開／關。直接跳到後段時，前面幾站會自動補上演示預設結果（站 2 預設用 AI 的分法、抽中答案第一個字）。</p>
    </aside>
  );
}
