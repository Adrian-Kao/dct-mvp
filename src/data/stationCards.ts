import type { ExperienceState, StationCardState } from "../app/experienceReducer";
import type { SceneId } from "../app/sceneOrder";
import { tokenText } from "./attention";
import { focusSetup } from "./starGravity";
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
 * The voice guide (直接版): played once when the visitor steps into a station, shown here as captions.
 * Each station says what the AI does here and what the visitor does, then one short line to feel.
 * Station 2 has two parts: part I (找鄰居) plays on entry, part II (分配注意力) when the attention part starts
 * (SYSTEM_LINES.vectorAttention). Station 4's last line (after the avatar fades) lives in OutputScene.
 */
export const VOICE_GUIDE: Record<SceneId, { title: string; lines: string[] }> = {
  input: {
    title: "成為 AI",
    lines: [
      "你現在是一個 AI。",
      "等一下你會收到一個陌生人問的問題，你要一步一步把它回答出來。",
      "你看不到他，只看得到他打的字。站到光前面，開始吧。",
    ],
  },
  tokenization: {
    title: "切字",
    lines: [
      "AI 讀不懂整句話，它要先把句子切成小塊，叫做 token。",
      "揮手把句子切開。常見的詞切不開，少見的詞會碎成很多塊。",
      "怎麼切，是 AI 早就學好的，不是看意思。",
    ],
  },
  vector: {
    title: "星團引力 I · 找鄰居",
    lines: [
      "每一塊字都會變成星空裡的一個位置。意思越像的字，住得越近。",
      "握住你的字，移動它，把跟它相像的字吸過來。越像，吸得越快。",
      "AI 不懂意思，它只知道哪些字常常在一起。",
    ],
  },
  generation: {
    title: "一個字一個字生成",
    lines: [
      "AI 每次只猜下一個字，猜完接上去，再猜下一個。",
      "壓水泵。壓一下，出一個字；停下來，答案就停住。",
      "對方只會看到一整段流暢的回答。",
    ],
  },
  output: {
    title: "一個問題，一個答案",
    lines: [
      "你剛剛做的，就是 AI 每次回答時做的事：切字、找鄰居、分配注意力、一個字一個字猜。",
      "你回答了：〔問題〕。但你不知道他看了答案之後，是好一點還是更難過。",
    ],
  },
};

/** Station 4, after 「現在，換你問了。」. */
export const RETURN_LINES = [
  "寫下一個你想問的問題，它會交給下一個人來回答。",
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
  /** Station 2 part II (星團引力 II · 分配注意力), said when the attention part starts. */
  vectorAttention: [
    { id: "vector-attention-1", text: "同一個字，在不同句子裡意思不一樣。AI 會看這個字該注意句子裡的哪些字。" },
    { id: "vector-attention-2", text: "你只有一份能量。把它分給你覺得重要的字，看中間的字變成什麼意思。" },
    { id: "vector-attention-3", text: "最後看看 AI 怎麼分。它的分法，來自它讀過的大量文字。" },
  ],
  generationDone: { id: "generation-system", text: "生成完成。" },
  outputAnswer: { id: "output-system-1", text: "這個答案由模型生成。但這個問題對提問的人代表什麼，模型不知道。" },
  outputTurn: { id: "output-system-2", text: "現在，換你問了。" },
} satisfies Record<string, VoiceSegment | VoiceSegment[] | ((count: number) => VoiceSegment)>;

export const RETURN_VOICE: VoiceSegment[] = RETURN_LINES.map((text, index) => ({ id: `output-return-${index + 1}`, text }));

/** Every recorded clip the exhibition can play, for the recording session (README / ?voice-list). */
export function voiceClipList(scenario: ScenarioFixture): Array<{ id: string; text: string }> {
  const intros = (Object.keys(VOICE_GUIDE) as SceneId[]).flatMap((scene) => introVoice(scene, scenario));
  const system = [SYSTEM_LINES.inputAbsorb, SYSTEM_LINES.tokenizationDone(7), SYSTEM_LINES.vectorFirstBeam, ...SYSTEM_LINES.vectorAttention, SYSTEM_LINES.vectorMerged, SYSTEM_LINES.generationDone, SYSTEM_LINES.outputAnswer, SYSTEM_LINES.outputTurn];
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
      const target = tokenText(scenario, focusSetup(scenario).targetId);
      const reading = state.gravity.reading;
      const picked = state.gravity.picked;
      return { title: "人看的是意思。模型看的是引力。", lines: [reading ? `這句話裡的「${target}」，讀成了「${reading}」。` : "每顆星把注意力分給其他星，吸收它們的資訊。", picked ? `從最後一個 token 算出下一個字的機率，抽中了「${picked}」，帶去站 3。` : "從最後一個 token 算出下一個字的機率，帶去站 3。"] };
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
