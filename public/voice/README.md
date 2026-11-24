# 語音錄音檔

## 最快：用微軟自然語音自動生成

```bash
pip install edge-tts
python scripts/make-voices.py --samples                     # 兩種聲音的試聽，存在 voice-samples/
python scripts/make-voices.py --voice zh-TW-HsiaoChenNeural # 選好後生成全部台詞到這裡
```

可加 `--rate -12%`（更慢）、`--pitch -4Hz`（更低沉）調整。需要網路。

## 或是自己錄音

把錄好的語音存成 mp3，檔名照下表放在這個資料夾（`public/voice/`）。有檔案的句子會播錄音，沒有檔案的句子會用電腦內建的中文語音念出來，所以可以一句一句慢慢換。

- 〔問題〕那一句被拆成前後兩段（`output-intro-2a`、`output-intro-2b`），中間的問題本身每次都不一樣，一律由電腦語音念。
- `tokenization-system` 是 7 個 token 的版本；後台換成 token 數不同的題目時，這一句會自動改用電腦語音。
- 改了 `src/data/stationCards.ts` 裡的台詞後，記得重錄對應的檔案。

| 檔名 | 台詞 |
| --- | --- |
| `input-intro-1.mp3` | 每一天，有無數個問題被送出。問的人按下送出，然後等待。很少有人想過，另一端是什麼在等著它們。 |
| `input-intro-2.mp3` | 站到光的前面，讓它讀一讀這個輪廓。輪廓會被拆成點與線。 |
| `input-intro-3.mp3` | 接下來這一段路，站在另一端的，是一個模型。它會收到一個問題，來自一個不認識、也已經離開的人。那個人問的時候，心裡在想什麼，模型不會知道。模型只會擁有他的字。 |
| `input-intro-4.mp3` | 準備好了，就打開它。 |
| `tokenization-intro-1.mp3` | 一句話在被說出口的時候，是完整的。 |
| `tokenization-intro-2.mp3` | 但在模型裡，完整的東西無法被處理。它必須先被打碎。 |
| `tokenization-intro-3.mp3` | 舉起手，把它劈開。有些地方一劈就裂，有些地方怎麼也劈不動。裂縫早就在那裡了，不是模型決定的，也不是這句話的意思決定的。 |
| `tokenization-intro-4.mp3` | 碎片落下的時候，它們就不再是字了。 |
| `vector-intro-1.mp3` | 每一個碎片，都會變成一顆星，落在自己的位置上。 |
| `vector-intro-2.mp3` | 在這片星空裡，沒有一顆星知道自己的意思。它們只知道，自己離誰比較近，又被誰拉得比較緊。 |
| `vector-intro-3.mp3` | 握拳抓住發光的星，它會跟著手走。碰到拉得最緊的星，就把它吃下；碰到引力太弱的，會被彈開。張開手，整條星蛇會捲起來，撞成一顆新星。三回合之間轉動旋鈕換一組法則，最後按下塌縮。 |
| `vector-intro-4.mp3` | 那麼，是誰決定了這些引力？不是模型，也不是說這句話的人。是無數句，早就說完了的話。 |
| `generation-intro-1.mp3` | 現在，該回答了。 |
| `generation-intro-2.mp3` | 答案不會一次出現。它一個字、一個字地浮上來；每一個字，都要把剛剛走過的路，重新走一遍。 |
| `generation-intro-3.mp3` | 壓下去，持續地壓。停下來，它就停下來。 |
| `generation-intro-4.mp3` | 在另一端等待的人，不會看見這些。只有一行流暢的字，好像它本來就在那裡。 |
| `output-intro-1.mp3` | 這是最熟悉的畫面：一個問題，一個答案。 |
| `output-intro-2a.mp3` | 模型剛剛回答了： |
| `output-intro-2b.mp3` | 。答得很完整，也很流暢。 |
| `output-intro-3.mp3` | 這個問題，對那個人意味著什麼？他讀到答案的時候，是釋懷了，還是更難過了？模型沒有答案。從頭到尾，模型只擁有他的字。 |
| `input-system.mp3` | 收到一個輸入。模型，開始處理。 |
| `tokenization-system.mp3` | 7 個 token。對模型來說，這句話現在是 7 個數字。 |
| `vector-system-1.mp3` | 它們靠得很近。原因：未知。 |
| `vector-system-2.mp3` | 人看的是意思。模型看的是引力。 |
| `generation-system.mp3` | 生成完成。 |
| `output-system-1.mp3` | 這個答案由模型生成。但這個問題對提問的人代表什麼，模型不知道。 |
| `output-system-2.mp3` | 現在，換你問了。 |
| `output-return-1.mp3` | 輪廓散去了。你回來了。 |
| `output-return-2.mp3` | 這是一顆新的 token。寫下一個你真正想知道的問題，然後放手。它會去到另一端，被一個不認識你的人，認真地回答。 |
