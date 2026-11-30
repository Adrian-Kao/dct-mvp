# Kinect v2 接線與測試說明書

這份說明書帶你把 Kinect v2 接到《Before the Answer》的網頁，並測試站 1 揮刀和站 2 握拳。照順序做，大約 40 分鐘可以完成。

## 運作方式

```
Kinect v2 ──USB 3.0──▶ 電腦（Kinect SDK 2.0）
                          │
                 KinectBridge.exe（橋接程式，這個專案附的）
                          │  WebSocket：ws://127.0.0.1:8181，每秒約 30 筆骨架資料
                          ▼
              展場網頁 http://localhost:5173/?kinect
              ├─ 站 1：手快速揮過去＝揮刀
              └─ 站 2：握拳＝抓住，張開＝放開，手移動＝游標移動
```

Kinect 用自己打出的紅外線看人，所以全暗的展場也能追蹤骨架和握拳。

## 1. 準備東西

| 項目 | 說明 |
| --- | --- |
| Kinect v2 | Xbox One 版或 Kinect for Windows v2 都可以 |
| Kinect Windows 轉接器 | **一定要有**。Kinect v2 的接頭不是一般 USB，要靠轉接器供電並轉成 USB 3.0 |
| Windows 10 或 11 電腦（64 位元） | Kinect SDK 只支援 Windows，Mac 不行 |
| USB 3.0 孔 | 通常是藍色的。請插在主機板或筆電本身的孔，不要經過 USB Hub 或延長線 |
| 腳架或桌面 | Kinect 放在約 0.8 到 1.2 公尺高，正對體驗者 |

## 2. 安裝 Kinect SDK 2.0（只要做一次）

1. 到微軟下載頁下載 **Kinect for Windows SDK 2.0**：<https://www.microsoft.com/en-us/download/details.aspx?id=44561>，檔名是 `KinectSDK-v2.0_1409-Setup.exe`。
2. 安裝完後重新開機。
3. 把轉接器接上電源，再接 Kinect 和電腦的 USB 3.0 孔。轉接器上的燈會亮，Windows 會自動裝驅動程式，等一兩分鐘。
4. 打開 Windows「設定 → 隱私權與安全性」，確認「**相機**」和「**麥克風**」都有允許桌面應用程式存取。Kinect 會被當成相機和麥克風，其中一個被關掉的話，它常常會一直斷線。
5. 從開始選單打開 **SDK Browser v2.0 (Kinect for Windows)**：
   - 執行 **Kinect Configuration Verifier**，大部分項目要是綠色勾。USB 控制器那一項如果是黃色驚嘆號，通常還是能用。
   - 執行 **Body Basics-WPF**，站到 Kinect 前面 1.5 到 2.5 公尺，畫面上看到自己的骨架，就代表硬體沒問題。

## 3. 取得 Kinect 分支

程式碼在 `kinect.bundle` 裡，分支名稱是 `kinect`。它接在「站 2 星團引力 v2」（`e7f340e`）之後。

在專案資料夾打開終端機（PowerShell），執行：

```powershell
git fetch <kinect.bundle 的路徑> kinect:kinect
git checkout kinect
npm install
```

如果出現 `Repository lacks these prerequisite commits`，代表你的資料夾還沒套用 `star-gravity-v2.bundle`。先套用那個 bundle，再重來一次。

## 4. 編譯並啟動橋接程式

1. 打開專案裡的 `kinect-bridge` 資料夾，雙擊 **`build.bat`**。看到 `[OK] KinectBridge.exe is ready` 就完成了。它用的是 Windows 內建的 C# 編譯器，不用另外安裝 Visual Studio。
2. 雙擊 **`start-bridge.bat`**，會跳出一個黑色視窗，正常的話會顯示：
   ```
   [Kinect] connected
   [status] Kinect ok | 150 frames in last 5 s | pages connected: 0
   ```
   5 秒大約 150 筆（每秒 30 筆）就是正常的。
3. **展出期間這個視窗不要關。** 按 Enter 會結束它。

Windows 第一次執行時，如果跳出「Windows 已保護您的電腦」，點「其他資訊 → 仍要執行」。

## 5. 打開網頁

另外開一個終端機：

```powershell
npm run dev
```

用 Chrome 打開 **`http://localhost:5173/?kinect`**。

- 畫面左下角會有一條 Kinect 狀態，例如「Kinect：1 人 · 右手 張開 · 30 fps」，橋接程式視窗也會顯示 `pages connected: 1`。
- 畫面上會出現一個圓形**手部游標**：握拳時變成金色實心，揮刀時變成白色發光。
- 按 **`K`** 會打開骨架小視窗。金色的是目前在操作的人；手的顏色：綠色是張開，紅色是握拳，藍色是剪刀手，灰色是看不清楚。
- 原本的滑鼠和鍵盤操作都還能用，可以和 Kinect 一起用。

### 網址參數

| 網址 | 作用 |
| --- | --- |
| `?kinect` | 開啟 Kinect（連 `ws://127.0.0.1:8181`） |
| `?kinect=8282` | 橋接程式改用其他埠時用（橋接程式要用 `start-bridge.bat 8282` 啟動） |
| `?kinect&kinectHand=right` | 只用右手（`left` 只用左手）。預設是自動：哪隻手伸得比較前面就用哪隻 |
| `?kinect&kinectFlip=1` | 游標左右顛倒時加這個 |
| `?kinect&renderer=2d` | 可以和其他參數一起用 |

## 6. 測試清單

站位：人站在 Kinect 前方 **1.5 到 2.5 公尺**，手**往前伸**再操作。手伸在胸前正中間的時候，游標應該在畫面正中央。

**游標**
- [ ] 手往右移，游標也往右移。如果相反，網址加 `&kinectFlip=1`。
- [ ] 手在胸前一個肩寬的範圍內移動，就能碰到畫面四邊。

**站 1 切字**（按 `D` 打開演示工具跳到站 1）
- [ ] 手往前伸，照畫面中間箭頭的方向快速揮一下：游標變白，刀光會出現。
- [ ] 揮完把手收回來，不會被算成反方向的第二刀（有 0.45 秒冷卻時間）。
- [ ] 手垂在身體旁邊亂晃，不會誤觸揮刀。

**站 2 星團引力**
- [ ] 磁星階段：握拳就抓住磁星，張開就放開。
- [ ] 注意力階段：手指向哪顆星，就往哪顆星倒能量；握拳就「注入」。
- [ ] 握拳要撐大約 0.1 秒才會算。手勢在張開和握拳之間閃爍時，游標不會亂跳。

**展場環境**
- [ ] 關燈到全暗，再測一次揮刀和握拳，確認 fps 還是 30 左右。
- [ ] 後面有其他人走動時，游標仍然跟著站在最前面的人。換人時要等前一個人離開畫面。
- [ ] 穿黑色或反光的衣服測一次。有些黑色布料會吸收紅外線，手可能會追不到。

## 7. 調靈敏度

所有可以調的數字都在 `src/input/kinect.ts` 最上面的 `KINECT_TUNING`。改完存檔，網頁會自動更新。

| 參數 | 預設 | 說明 |
| --- | --- | --- |
| `boxWidth` / `boxHeight` | 0.8 / 0.55 公尺 | 手在多大的範圍內移動對應整個畫面。數字越小，手動一點游標就跑很遠 |
| `boxDrop` | 0.12 公尺 | 範圍的中心在肩膀下面多少。覺得手要舉很高時，把這個數字調大 |
| `smoothing` | 0.55 | 游標平滑程度。數字越小越穩但越慢 |
| `slashStartSpeed` | 1.5 m/s | 手速超過這個就開始揮刀。太難觸發就調低，太容易誤觸就調高 |
| `slashEndSpeed` / `slashEndMs` | 0.7 m/s / 120 ms | 手慢下來多久算揮完 |
| `slashCooldownMs` | 450 ms | 揮完後多久內不算新的一刀，避免收手被當成反方向的刀 |
| `slashMinReach` | 0.15 公尺 | 手要比肩膀往前伸多少才能揮刀 |
| `fistFrames` / `openFrames` | 3 / 4 | 連續幾格（每秒 30 格）握拳才算抓住、張開才算放開 |

骨架小視窗（`K`）的說明文字會顯示目前的**手速**，可以用來決定 `slashStartSpeed` 要設多少。

## 8. 還沒有 Kinect 時

可以用假的 Kinect 測網頁：

```powershell
npm run kinect:sim
```

再打開 `http://localhost:5173/?kinect`。會有一個假的人：右手慢慢晃，每 6 秒往下揮一刀，再握拳 1.5 秒。

## 9. 常見問題

| 狀況 | 怎麼辦 |
| --- | --- |
| 左下角顯示「連不到橋接程式」 | `start-bridge.bat` 的視窗沒有開，或者埠號不一樣 |
| 顯示「找不到感測器」，或橋接程式顯示 `NOT available` | 檢查轉接器的燈、換一個 USB 3.0 孔、檢查相機和麥克風的隱私權設定，再用 Body Basics-WPF 測一次 |
| `build.bat` 說找不到 `Microsoft.Kinect.dll` | 還沒裝 Kinect SDK 2.0，回到第 2 步 |
| 每 5 秒少於 100 筆，或者常常斷線 | USB 控制器不相容，換插主機板後面的孔。有些 AMD 和 ASMedia 晶片比較不穩，Intel 晶片最穩 |
| 握拳判斷不準 | 手掌正對 Kinect、手離開身體，距離 1.5 到 2.5 公尺，不要戴手套。Kinect 在手擋在胸口前面時最容易看錯 |
| 游標一直抖 | 把 `smoothing` 調小，例如 0.35 |
| 游標左右相反 | 網址加 `&kinectFlip=1` |

## 範圍說明

- 這個分支只接了**站 1 揮刀**和**站 2 握拳、手部游標**。
- 站 0 掃臉還是用網路攝影機加 MediaPipe。Kinect 的彩色鏡頭在 Windows 上也會出現成一個攝影機（「Kinect V2 Video Sensor」），但彩色鏡頭在暗處看不到，所以掃臉那一刻還是要打光。
- 站 3 壓泵、站 2 的旋鈕和按鈕，還是先用鍵盤代替。
- 網頁只接受本機的 Kinect 連線（`127.0.0.1`）。橋接程式也只開在本機，區網的其他電腦連不進來。
- 站 1、站 2 之後如果改玩法，只要新的畫面一樣聽 `before-the-answer:blade` 和 `before-the-answer:hand` 這兩個事件，Kinect 就能直接用。程式說明在 `src/input/kinect.ts`。
