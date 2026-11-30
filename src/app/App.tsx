import { useState } from "react";
import { useExperience } from "./ExperienceProvider";
import { StageFrame } from "../components/StageFrame";
import { StationCard } from "../components/StationCard";
import { TransitionController } from "../motion/TransitionController";
import { StageCanvas } from "../visual/StageCanvas";
import { FallbackStage2D } from "../visual/FallbackStage2D";
import { InputScene } from "../scenes/InputScene";
import { TokenizationScene } from "../scenes/TokenizationScene";
import { StarGravityScene } from "../scenes/StarGravityScene";
import { GenerationScene } from "../scenes/GenerationScene";
import { OutputScene } from "../scenes/OutputScene";
import { KinectLayer } from "../components/KinectLayer";
import { kinectSettings } from "../input/kinect";

// ?kinect turns on the Kinect v2 bridge (see KINECT.md). Read once: the page reloads to change it.
const KINECT = kinectSettings();

function shouldUse2D(): boolean {
  const params = new URLSearchParams(window.location.search);
  if (params.get("renderer") === "2d") return true;
  return typeof window.WebGLRenderingContext === "undefined";
}

export default function App() {
  const { state } = useExperience();
  const [renderer2d, setRenderer2d] = useState(shouldUse2D);
  const scenes = {
    input: <InputScene key={state.sceneInstanceId} />,
    tokenization: <TokenizationScene key={state.sceneInstanceId} />,
    vector: <StarGravityScene key={state.sceneInstanceId} />,
    generation: <GenerationScene key={state.sceneInstanceId} />,
    output: <OutputScene key={state.sceneInstanceId} />,
  };
  const visual = renderer2d ? (
    <FallbackStage2D state={state} />
  ) : (
    <StageCanvas
      state={state}
      onContextLost={() => setRenderer2d(true)}
    />
  );
  return (
    <>
      <StageFrame renderer2d={renderer2d} visual={visual} transfer={<TransitionController />}>
        {scenes[state.scene]}
      </StageFrame>
      <StationCard />
      {KINECT && <KinectLayer settings={KINECT} />}
    </>
  );
}
