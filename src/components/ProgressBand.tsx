import { useExperience } from "../app/ExperienceProvider";
import { sceneLabels, sceneOrder, type SceneId } from "../app/sceneOrder";

/** The progress band projected above the five screens. It only lights up once the visitor has become a model. */
const stations: Array<{ scene: SceneId; label: string }> = [
  { scene: "input", label: "入口" },
  { scene: "tokenization", label: "切字" },
  { scene: "vector", label: "星團引力" },
  { scene: "generation", label: "生成" },
  { scene: "output", label: "輸出" },
];

export function ProgressBand() {
  const { state } = useExperience();
  const current = sceneOrder.indexOf(state.scene);
  const lit = state.avatar !== null;
  const position = ((current + 0.5) / stations.length) * 100;
  // Station 4: the earlier screens and the band go dark one by one, left to right.
  const dimmed = state.scene === "output";
  // Station 3: every popped bubble re-runs the earlier stations, so their screens flash once.
  const pulse = state.scene === "generation" ? state.generation.appendedCount : 0;
  return (
    <div className={`progress-band${lit ? " is-lit" : ""}${dimmed ? " is-dimmed" : ""}`} aria-label={`${sceneLabels[state.scene]}，第 ${current + 1} 站，共 ${sceneOrder.length} 站`} data-progress-station={state.scene}>
      <ol>
        {stations.map((station, index) => (
          <li key={station.scene} className={index < current ? "is-done" : index === current ? "is-current" : ""} style={{ ["--i" as string]: index }}>
            {pulse > 0 && index < current && <i key={pulse} className="band-flash" aria-hidden="true" />}
            <span>{`站 ${index}`}</span>
            {station.label}
          </li>
        ))}
      </ol>
      {lit && state.avatar && (
        <span className={`progress-avatar${dimmed ? " is-leaving" : ""}`} style={{ left: `${position}%` }} data-progress-avatar={state.avatar.modelNumber}>
          <i aria-hidden="true" />
          {state.avatar.modelNumber}
        </span>
      )}
    </div>
  );
}
