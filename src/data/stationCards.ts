import type { ExperienceState, StationCardState } from "../app/experienceReducer";
import type { SceneId } from "../app/sceneOrder";
import { tokenText } from "./attention";
import type { ScenarioFixture } from "./scenarioTypes";
import type { VoiceSegment } from "../audio/voice";

export interface StationCardContent {
  /** Small line above the title, e.g. "站 2 / 4". */
  kicker: string;
  title: string;
  lines: string[];
  /** Which station dot (0–4) is lit on the progress row. */
  station: number;
}

const STATIONS: Record<SceneId, { number: number; name: string }> = {
  input: { number: 0, name: "入口" },
  tokenization: { number: 1, name: "切字" },
  vector: { number: 2, name: "星團引力" },
  generation: { number: 3, name: "生成" },
  output: { number: 4, name: "輸出" },
};

export const STATION_DOTS = ["入口", "切字", "星團引力", "生成", "輸出"];

/**
 * The voice guide (語音引導 5 站版): played once when the visitor steps into a station,
 * shown here as captions. The visitor is called 模型 (or no one) until station 4's 「現在，換你問了。」
 * Station 4's second half (after the avatar fades) lives in OutputScene.
 */
export const VOICE_GUIDE: Record<SceneId, { title: string; lines: string[] }> = {
  input: {
    title: "成為 AI",
    lines: [
      "每一天，有無數個問題被送出。問的人按下送出，然後等待。很少有人想過，另一端是什麼在等著它們。",
      "站到光的前面，讓它讀一讀這個輪廓。輪廓會被拆成點與線。",
      "接下來這一段路，站在另一端的，是一個模型。它會收到一個問題，來自一個不認識、也已經離開的人。那個人問的時候，心裡在想什麼，模型不會知道。模型只會擁有他的字。",
      "準備好了，就打開它。",
    ],
  },
  tokenization: {
    title: "把它劈開",
    lines: [
      "一句話在被說出口的時候，是完整的。",
      "但在模型裡，完整的東西無法被處理。它必須先被打碎。",
      "舉起手，把它劈開。有些地方一劈就裂，有些地方怎麼也劈不動。裂縫早就在那裡了，不是模型決定的，也不是這句話的意思決定的。",
      "碎片落下的時候，它們就不再是字了。",
    ],
  },
  vector: {
    title: "星團引力",
    lines: [
      "每一個碎片，都會變成一顆星，落在自己的位置上。",
      "在這片星空裡，沒有一顆星知道自己的意思。它們只知道，自己離誰比較近，又被誰拉得比較緊。",
      "握拳抓住發光的星，它會跟著手走。碰到拉得最緊的星，就把它吃下；碰到引力太弱的，會被彈開。張開手，整條星蛇會捲起來，撞成一顆新星。三回合之間轉動旋鈕換一組法則，最後按下塌縮。",
      "那麼，是誰決定了這些引力？不是模型，也不是說這句話的人。是無數句，早就說完了的話。",
    ],
  },
  generation: {
    title: "壓出答案",
    lines: [
      "現在，該回答了。",
      "答案不會一次出現。它一個字、一個字地浮上來；每一個字，都要把剛剛走過的路，重新走一遍。",
      "壓下去，持續地壓。停下來，它就停下來。",
      "在另一端等待的人，不會看見這些。只有一行流暢的字，好像它本來就在那裡。",
    ],
  },
  output: {
    title: "一個問題，一個答案",
    lines: [
      "這是最熟悉的畫面：一個問題，一個答案。",
      "模型剛剛回答了：〔問題〕。答得很完整，也很流暢。",
      "這個問題，對那個人意味著什麼？他讀到答案的時候，是釋懷了，還是更難過了？模型沒有答案。從頭到尾，模型只擁有他的字。",
    ],
  },
};

/** Station 4, after 「現在，換你問了。」: the first time the visitor is called 你. */
export const RETURN_LINES = [
  "輪廓散去了。你回來了。",
  "這是一顆新的 token。寫下一個你真正想知道的問題，然後放手。它會去到另一端，被一個不認識你的人，認真地回答。",
];

const QUESTION_FIELD = "〔問題〕";

/** The intro voice of a station, line by line. A line with the live question is split around it. */
export function introVoice(scene: SceneId, scenario: ScenarioFixture): VoiceSegment[] {
  return VOICE_GUIDE[scene].lines.flatMap((line, index) => {
    const id = `${scene}-intro-${index + 1}`;
    if (!line.includes(QUESTION_FIELD)) return [{ id, text: line }];
    const [before, after] = line.split(QUESTION_FIELD);
    return [
      ...(before ? [{ id: `${id}a`, text: before }] : []),
      { text: scenario.question },
      ...(after ? [{ id: `${id}b`, text: after }] : []),
    ];
  });
}

/** The system's lines inside the stations (逐站腳本「系統：」), with their recorded clip names. */
export const SYSTEM_LINES = {
  inputAbsorb: { id: "input-system", text: "收到一個輸入。模型，開始處理。" },
  tokenizationDone: (count: number) => ({ id: count === 7 ? "tokenization-system" : undefined, text: `${count} 個 token。對模型來說，這句話現在是 ${count} 個數字。` }),
  vectorFirstBeam: { id: "vector-system-1", text: "它們靠得很近。原因：未知。" },
  vectorMerged: { id: "vector-system-2", text: "人看的是意思。模型看的是引力。" },
  generationDone: { id: "generation-system", text: "生成完成。" },
  outputAnswer: { id: "output-system-1", text: "這個答案由模型生成。但這個問題對提問的人代表什麼，模型不知道。" },
  outputTurn: { id: "output-system-2", text: "現在，換你問了。" },
} satisfies Record<string, VoiceSegment | ((count: number) => VoiceSegment)>;

export const RETURN_VOICE: VoiceSegment[] = RETURN_LINES.map((text, index) => ({ id: `output-return-${index + 1}`, text }));

/** Every recorded clip the exhibition can play, for the recording session (README / ?voice-list). */
export function voiceClipList(scenario: ScenarioFixture): Array<{ id: string; text: string }> {
  const intros = (Object.keys(VOICE_GUIDE) as SceneId[]).flatMap((scene) => introVoice(scene, scenario));
  const system = [SYSTEM_LINES.inputAbsorb, SYSTEM_LINES.tokenizationDone(7), SYSTEM_LINES.vectorFirstBeam, SYSTEM_LINES.vectorMerged, SYSTEM_LINES.generationDone, SYSTEM_LINES.outputAnswer, SYSTEM_LINES.outputTurn];
  return [...intros, ...system, ...RETURN_VOICE].filter((segment): segment is { id: string; text: string } => Boolean(segment.id));
}

/** The system's closing line of each station (逐站腳本 「系統：」), shown when the station ends. */
function outroLines(scene: SceneId, state: ExperienceState, scenario: ScenarioFixture): { title: string; lines: string[] } {
  switch (scene) {
    case "input":
      return { title: "收到一個輸入。", lines: ["模型，開始處理。", state.avatar ? `模型編號 ${state.avatar.modelNumber} 帶著彈珠，飛向第一站。` : "影像帶著彈珠，飛向第一站。"] };
    case "tokenization":
      return { title: `${scenario.inputTokens.length} 個 token。`, lines: [`對模型來說，這句話現在是 ${scenario.inputTokens.length} 個數字。`, "切好的字片留在這一站。一排數字飛向下一站。"] };
    case "vector": {
      const merged = state.gravity.mergedIds.map((id) => tokenText(scenario, id));
      return { title: "人看的是意思。模型看的是引力。", lines: [merged.length ? `「${merged.join("」「")}」撞成了一顆新星。` : "星團裡的星，彼此拉扯。", "新星累積能量，沿著進度帶射向下一站，成為答案第一個字的種子。"] };
    }
    case "generation":
      return { title: "生成完成。", lines: [`水泵被壓了 ${state.generation.pumpCount} 次，答案一共冒出 ${scenario.answer.tokens.length} 塊。`] };
    default:
      return { title: "", lines: [] };
  }
}

export function stationCardContent(card: StationCardState, state: ExperienceState, scenario: ScenarioFixture): StationCardContent | null {
  const station = STATIONS[card.scene];
  if (card.kind === "intro") {
    const intro = VOICE_GUIDE[card.scene];
    const lines = intro.lines.map((line) => line.replace("〔問題〕", `「${scenario.question}」`));
    return { kicker: `站 ${station.number} / 4 · ${station.name}`, title: intro.title, lines, station: station.number };
  }
  const outro = outroLines(card.scene, state, scenario);
  if (!outro.title) return null;
  return { kicker: `站 ${station.number} 完成`, title: outro.title, lines: outro.lines, station: station.number };
}
