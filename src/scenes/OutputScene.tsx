import { useEffect, useRef, useState } from "react";
import { useExperience } from "../app/ExperienceProvider";
import { selectAnswer } from "../app/selectors";
import { MissionCard } from "../components/MissionCard";
import { SceneHeading } from "../components/SceneHeading";
import { pushQuestion, QUESTION_LIMIT, QUICK_QUESTIONS, questionProblem } from "../data/questionChain";
import { speak } from "../audio/voice";
import { RETURN_LINES, RETURN_VOICE, SYSTEM_LINES } from "../data/stationCards";
import { playCrack } from "../input/sliceSounds";
import { AvatarCanvas } from "../visual/AvatarCanvas";

type Stage = "dialog" | "return" | "ask";
const RESTART_AFTER_MS = 20_000;

/**
 * Station 4 · Output: back to being a user. The familiar chat box (the last visitor's question and the
 * answer the visitor just generated as a model), the avatar fades, a marble arrives, and the visitor's
 * own question (≤ 20 characters, or one of 4 quick cards) is sealed in it and handed to the next model.
 */
export function OutputScene() {
  const { state, dispatch, scenario } = useExperience();
  const answer = selectAnswer(state, scenario);
  const ready = state.scenePhase === "ready" && state.scene === "output";
  const reduced = state.settings.reducedMotion;
  const { question, marbleIn, sent } = state.output;
  const [stage, setStage] = useState<Stage>("dialog");
  const [dissolve, setDissolve] = useState(0.5);
  const [touched, setTouched] = useState(false);
  const savedRef = useRef(false);

  // Dialog → the avatar fades → a marble arrives. Each step waits for its system line / voice,
  // and can also be skipped with the button.
  useEffect(() => {
    if (!ready || stage === "ask") return;
    let alive = true;
    const wait = stage === "dialog" ? (reduced ? 600 : 6500) : (reduced ? 600 : 5500);
    const voice = stage === "dialog" ? [SYSTEM_LINES.outputAnswer] : [SYSTEM_LINES.outputTurn, ...RETURN_VOICE];
    const minimum = new Promise((resolve) => window.setTimeout(resolve, wait));
    void Promise.all([speak(voice), minimum]).then(() => {
      if (alive) setStage(stage === "dialog" ? "return" : "ask");
    });
    return () => { alive = false; };
  }, [ready, reduced, stage]);

  useEffect(() => {
    if (stage === "dialog") return;
    const timer = window.setInterval(() => setDissolve((value) => Math.min(1, value + 0.04)), reduced ? 20 : 120);
    return () => window.clearInterval(timer);
  }, [reduced, stage]);

  // The hand-off happens once: the question goes into the chain for the next visitor.
  useEffect(() => {
    if (!sent || savedRef.current) return;
    savedRef.current = true;
    pushQuestion({ text: question, via: state.output.via ?? "typed", at: new Date().toISOString() });
    playCrack();
  }, [question, sent, state.output.via]);

  useEffect(() => {
    if (!sent || !ready) return;
    const timer = window.setTimeout(() => dispatch({ type: "REQUEST_RESTART" }), RESTART_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [dispatch, ready, sent]);

  if (!answer) return (
    <div className="scene-shell error-shell"><h1>找不到完整回答</h1><button type="button" onClick={() => dispatch({ type: "RESET_EXPERIENCE" })}>重新開始</button></div>
  );

  const problem = questionProblem(question);
  const count = Array.from(question.trim()).length;
  const askHint = sent
    ? null
    : marbleIn
      ? (problem ?? "")
      : problem === null
        ? "問題已暫存。把彈珠投入投入孔。"
        : touched ? problem : `在提問螢幕寫下一個問題（最多 ${QUESTION_LIMIT} 字），或選一張快速問題卡。`;

  return (
    <div className={`scene-shell output-shell output-${stage}${sent ? " is-sent" : ""}`} data-output-stage={stage} data-output-sent={sent}>
      <SceneHeading eyebrow="站 4 · OUTPUT 輸出" title={stage === "ask" ? "現在，換你問了。" : "一個問題，一個答案。"} />
      <MissionCard
        station="站 4 · 輸出"
        task={stage === "ask" ? "你回到使用者的身分了。寫下自己真心想問的問題，再把彈珠投入投入孔。" : "這是最熟悉的畫面：上方是上一位觀眾的問題，下方是模型剛剛生成的答案。"}
        steps={[
          { text: "讀完這段問答", done: stage !== "dialog" },
          { text: "虛擬影像散去，回到使用者", done: stage === "ask" },
          { text: `寫下一個問題（最多 ${QUESTION_LIMIT} 字），或選一張快速問題卡`, done: problem === null && touched },
          { text: "把彈珠投入投入孔，交給下一個模型", keys: ["投入"], done: sent },
        ]}
        learned="你剛剛完整地生成了一個答案，卻不知道它對提問的人代表什麼；生成答案，不等於理解答案。而你交出去的問題，也會被下一個「不懂它的人」回答。"
        showLearned={sent}
      />

      <article className="chat-window" data-entry-target="true" data-entry-order="1" data-transition-item="true" data-transition-id="output-answer" data-transition-role="retained" data-transition-source="dom">
        <p className="chat-bubble is-user"><small>上一位觀眾</small>{scenario.question}</p>
        <p className="chat-bubble is-model"><small>{state.avatar ? `模型 ${state.avatar.modelNumber}` : "模型"}</small>{answer.fullAnswer}</p>
      </article>

      <div className="output-console" data-entry-target="true" data-entry-order="3">
        {stage === "dialog" && (
          <>
            <p className="system-line" role="status"><span>系統</span>這個答案由模型生成。但這個問題對提問的人代表什麼，模型不知道。</p>
            <button type="button" className="ghost-button" disabled={!ready} onClick={() => setStage("return")}>繼續</button>
          </>
        )}
        {stage === "return" && (
          <div className="return-moment">
            {state.avatar && <AvatarCanvas className="return-avatar" points={state.avatar.points} edges={state.avatar.edges} reveal={1} dissolve={dissolve} size={120} />}
            <p className="screen-words">AI 看見的是向量與關聯。<br />你看見的是記憶、情感與意義。</p>
            <p className="system-line" role="status"><span>系統</span>現在，換你問了。</p>
            {RETURN_LINES.map((line) => <p key={line} className="voice-caption">{line}</p>)}
            <button type="button" className="ghost-button" disabled={!ready} onClick={() => setStage("ask")}>繼續</button>
          </div>
        )}
        {stage === "ask" && !sent && (
          <div className="ask-panel">
            <p className={`marble-delivered${marbleIn ? " is-dropped" : ""}`} aria-hidden="true"><i />{marbleIn ? "彈珠已投入" : "一顆 token 彈珠送到你手中"}</p>
            <label className="ask-field">
              <span>你真心想問的問題</span>
              <input
                value={question}
                maxLength={QUESTION_LIMIT + 10}
                placeholder="在這裡輸入……"
                disabled={!ready}
                onChange={(event) => { setTouched(true); dispatch({ type: "OUTPUT_SET_QUESTION", text: event.target.value, via: "typed" }); }}
              />
              <small className={count > QUESTION_LIMIT ? "is-over" : ""}>{count} / {QUESTION_LIMIT}</small>
            </label>
            <div className="quick-cards" role="group" aria-label="快速問題卡">
              {QUICK_QUESTIONS.map((text) => (
                <button key={text} type="button" className={`quick-card${question === text ? " is-picked" : ""}`} disabled={!ready} onClick={() => { setTouched(true); dispatch({ type: "OUTPUT_SET_QUESTION", text, via: "card" }); }}>{text}</button>
              ))}
            </div>
            <p className={`interaction-hint${touched && problem && !marbleIn ? " is-miss" : ""}`} role="status">{askHint}</p>
            <button type="button" className="primary-button drop-button" disabled={!ready || marbleIn} onClick={() => dispatch({ type: "OUTPUT_MARBLE_IN" })}>把彈珠投入投入孔</button>
          </div>
        )}
        {sent && (
          <div className="handoff" role="status">
            <span className="handoff-marble" aria-hidden="true" />
            <p className="screen-words">你的問題已交給下一個模型。</p>
            <p className="handoff-question">「{question}」</p>
            <p className="voice-caption">入口螢幕上，下一位觀眾的 token 亮起。</p>
            <button type="button" className="primary-button" disabled={!ready} onClick={() => dispatch({ type: "REQUEST_RESTART" })}>下一位入場</button>
          </div>
        )}
      </div>
    </div>
  );
}
