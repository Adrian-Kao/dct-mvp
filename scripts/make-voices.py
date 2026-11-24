"""
用微軟的自然語音（edge-tts）把語音引導生成成 mp3，放進 public/voice/。

第一次使用：
    pip install edge-tts

先聽兩種聲音的試聽（存到 voice-samples/）：
    python scripts/make-voices.py --samples

選好聲音後，生成全部台詞（會覆蓋 public/voice/ 裡同名的檔案）：
    python scripts/make-voices.py --voice zh-TW-HsiaoChenNeural

可以再調語速與音高，例如更慢、更低沉一點：
    python scripts/make-voices.py --voice zh-TW-HsiaoChenNeural --rate -12% --pitch -4Hz

需要網路（會連到微軟的語音服務）。台詞清單在 scripts/voice-clips.json，
改了 src/data/stationCards.ts 的台詞後，跑 `npm test` 會提醒你更新清單。
"""
import argparse
import asyncio
import json
import pathlib

import edge_tts

ROOT = pathlib.Path(__file__).resolve().parent.parent
CLIPS = json.loads((ROOT / "scripts" / "voice-clips.json").read_text(encoding="utf-8"))
# 微軟已停用男聲 zh-TW-YunJheNeural，台灣口音目前只剩這兩個女聲。
SAMPLE_VOICES = ["zh-TW-HsiaoChenNeural", "zh-TW-HsiaoYuNeural"]
SAMPLE_IDS = ["input-intro-1", "vector-intro-2", "output-system-1"]


async def say(text: str, voice: str, rate: str, pitch: str, path: pathlib.Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    try:
        await edge_tts.Communicate(text, voice, rate=rate, pitch=pitch).save(str(path))
    except edge_tts.exceptions.NoAudioReceived:
        raise SystemExit(f"✗ {voice} 沒有回傳聲音：這個聲音可能已被微軟停用，或 --rate / --pitch 格式不對（例如 -8%、-2Hz）。")
    print("✓", path.relative_to(ROOT))


async def main() -> None:
    parser = argparse.ArgumentParser(description="生成語音引導 mp3")
    parser.add_argument("--voice", default="zh-TW-HsiaoChenNeural", help="zh-TW-HsiaoChenNeural 或 zh-TW-HsiaoYuNeural")
    parser.add_argument("--rate", default="-8%", help="語速，例如 -8%%（慢一點）、+0%%")
    parser.add_argument("--pitch", default="-2Hz", help="音高，例如 -2Hz（低一點）")
    parser.add_argument("--samples", action="store_true", help="只做兩種聲音的試聽")
    args = parser.parse_args()

    if args.samples:
        texts = "".join(clip["text"] for clip in CLIPS if clip["id"] in SAMPLE_IDS)
        for voice in SAMPLE_VOICES:
            await say(texts, voice, args.rate, args.pitch, ROOT / "voice-samples" / f"{voice}.mp3")
        print("\n試聽檔在 voice-samples/，選好後用 --voice 生成全部台詞。")
        return

    for clip in CLIPS:
        await say(clip["text"], args.voice, args.rate, args.pitch, ROOT / "public" / "voice" / f"{clip['id']}.mp3")
    print(f"\n完成：{len(CLIPS)} 個檔案在 public/voice/。重新整理展場頁面就會播這個聲音。")


asyncio.run(main())
