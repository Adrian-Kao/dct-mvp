# 感測器測試說明書（Kinect × Leap Motion）

這個分支（`sensor`）讓 **切西瓜（站 1）** 和 **星團引力（站 2）** 可以用三種方式操作，並且在網頁上隨時切換來比較：

| 裝置 | 怎麼揮刀（站 1） | 怎麼拍發光的外圈（站 2） |
| --- | --- | --- |
| 滑鼠／鍵盤 | 拖曳劃過句子，或按 `Space` | 點發光的格子，或按 `1`～`8`、`Space` |
| Kinect v2 | 手伸向前，快速揮一下 | 游標移到發光的格子上，握拳＝拍下 |
| Leap Motion | 手在裝置上方快速揮一下 | 游標移到發光的格子上，握拳＝拍下 |

滑鼠和鍵盤**永遠都能用**，就算開了感測器也一樣。網址沒有加 `?input=` 的時候，網頁跟以前完全一樣。

## 運作方式

瀏覽器不能直接讀感測器，所以每個裝置都有一個小小的**橋接程式**，把資料用 WebSocket 送給網頁：

```
Kinect v2 ──USB 3.0──▶ Kinect SDK 2.0 ──▶ kinect-bridge\KinectBridge.exe ──ws://127.0.0.1:8181──┐
                                                                                                 ├─▶ 網頁 http://localhost:5173/?input=…
Leap Motion ──USB──▶ Ultraleap Hyperion ──▶ leap-bridge\LeapBridge.exe ──ws://127.0.0.1:8282──┘
```

兩個橋接程式都是 C#，用 **Windows 內建的編譯器**就能編，不用另外裝 Visual Studio。它們只開在本機（127.0.0.1），區網其他電腦連不進來。

## 1. 第一次：取得分支

在專案資料夾（`dct-mvp`）打開 PowerShell：

```powershell
git checkout sensor
npm install
```

## 2. Leap Motion

### 2-1 確認 Hyperion 看得到裝置
1. 插上 Leap Motion（盡量插電腦本身的 USB 孔，不要經過 Hub）。
2. 打開 **Ultraleap Control Panel**（開始選單搜尋 Ultraleap），確認有看到裝置、手放上去畫面有手的骨架。
3. 追蹤模式選 **Desktop**（裝置平放在桌上、朝上）。

### 2-2 編譯並啟動橋接程式
1. 打開 `leap-bridge` 資料夾，雙擊 **`build.bat`**。看到 `[OK] LeapBridge.exe is ready` 就好了。
2. 雙擊 **`start-bridge.bat`**，正常會看到：
   ```
   Using LeapC.dll from C:\Program Files\Ultraleap\LeapSDK\lib\x64
   [Leap] tracking service connected
   [Leap] device connected
   [status] service ok | device ok | 550 frames, 300 sent in last 5 s | pages connected: 0
   ```
   `frames` 是裝置的速度（原始 Leap 大約每秒 90～120 格），`sent` 是送給網頁的筆數（最多每秒 60 筆）。
3. **測試期間這個視窗不要關。** 按 Enter 結束。

如果顯示找不到 `LeapC.dll`：到 `C:\Program Files\Ultraleap` 裡搜尋 `LeapC.dll`，把它複製到 `leap-bridge` 資料夾（和 `LeapBridge.exe` 放一起），再開一次。

### 2-3 打開網頁
另外開一個 PowerShell：
```powershell
npm run dev
```
用 Chrome 打開 **`http://localhost:5173/?input=leap`**。左下角會出現「Leap Motion · 1 隻手 · 右手 握 5% · 裝置 110 fps」這樣的狀態列。

站位：裝置平放在桌上，手掌朝下、在裝置正上方 **15～40 公分**。手在裝置上方大約 30 公分寬、22 公分高的範圍內移動，就能碰到畫面四邊（按 `K` 會看到這個虛線框）。

## 3. Kinect v2

### 3-1 安裝 Kinect SDK 2.0（只要一次）
1. 下載 **Kinect for Windows SDK 2.0**：<https://www.microsoft.com/en-us/download/details.aspx?id=44561>，裝完重開機。
2. Kinect 接上**轉接器**（要接電源）再接電腦的 **USB 3.0** 孔（藍色），等驅動程式自動裝好。
3. Windows「設定 → 隱私權與安全性」：**相機**、**麥克風**都要允許桌面應用程式存取，不然 Kinect 常會斷線。
4. 開始選單打開 **SDK Browser v2.0**，執行 **Body Basics-WPF**，站到前面 1.5～2.5 公尺，看得到骨架就代表硬體沒問題。

> 這個分支是給 **Kinect v2**（Xbox One 版／Kinect for Windows v2）用的。如果你的是舊的 Xbox 360 版（Kinect v1），SDK 不一樣，跟我說一聲。

### 3-2 編譯並啟動橋接程式
1. `kinect-bridge` 資料夾，雙擊 **`build.bat`**，看到 `[OK] KinectBridge.exe is ready`。
2. 雙擊 **`start-bridge.bat`**，正常會看到 `[Kinect] connected` 和 `150 frames in last 5 s`（每秒 30 筆）。

### 3-3 打開網頁
`npm run dev` 之後打開 **`http://localhost:5173/?input=kinect`**。人站在 Kinect 前方 **1.5～2.5 公尺**，手**往前伸**再操作；手在胸前正中間時，游標在畫面中央。

## 4. 在網頁上切換、比較

- 按 **`I`**：滑鼠 → Kinect → Leap Motion → 滑鼠……網址會跟著改，重新整理還是同一個裝置。兩個橋接程式可以同時開著。
- 按 **`K`**：打開除錯面板。Kinect 顯示骨架（金色＝目前操作的人，手：綠張開、紅握拳）；Leap 顯示從正面看裝置上方的手（綠張開、黃半握、紅握拳）和游標範圍。兩個都會顯示**手速**，可以拿來調揮刀門檻。
- 狀態列右邊的「**揮刀 N · 抓取 N**」會一直累加，換裝置時歸零，方便比較同樣玩一輪誰比較穩。
- 畫面下方中間會提示這一站的手勢；畫面上的**圓圈游標**就是手的位置（握拳變金色、揮刀變白色）。
- 按 **`D`** 打開演示工具，可以直接跳到「站 1 切字」或「站 2 星團引力」。

### 網址參數

| 網址 | 作用 |
| --- | --- |
| `?input=leap` / `?input=kinect` / `?input=mouse` | 選裝置（之後可以按 `I` 換） |
| `&hand=right` / `&hand=left` | 只跟右手／左手。預設自動 |
| `&flip=1` | 游標左右顛倒時加這個 |
| `&leapPort=8383` / `&kinectPort=8282` | 橋接程式改用別的埠時（啟動時寫 `start-bridge.bat 8383`） |
| `&renderer=2d` | 可以和其他參數一起用 |

舊的 `?kinect` 寫法還是能用。

## 5. 測試清單（兩個裝置各做一次）

**游標**
- [ ] 手往右，游標往右（相反就加 `&flip=1`）。
- [ ] 不用很大的動作就能碰到畫面四邊。
- [ ] 手不動的時候游標不會抖。

**站 1 切西瓜**
- [ ] 照畫面中間的箭頭方向快速揮一下，游標變白、有刀光，句子有切開或彈刀。
- [ ] 揮完收手，不會被算成反方向的第二刀。
- [ ] 手慢慢移動不會誤觸揮刀。
- [ ] 能不能在句子落地前切完一整句？

**站 2 星團引力（發光圓盤）**
- [ ] 游標移到外圈的格子上時，那一格會出現白色虛線框（表示「現在握拳會拍到這格」）。
- [ ] 移到發光的格子上握拳：拍中（游標變金色一下）。張開手再握一次才能拍下一格。
- [ ] 發光的時間內來得及移過去拍嗎？
- [ ] 每一輪都打完後，握拳一下＝按大按鈕。

**環境**
- [ ] 關燈測一次（兩個都是紅外線，暗處應該還是能用）。
- [ ] 旁邊有人走動、或兩隻手都放進來時，游標還是跟著原本那隻手。
- [ ] Leap：裝置上方有強光（窗戶、投射燈）直射時會變差，測一下展場燈光。

建議記下來比較：誰比較容易揮中、握拳誤判幾次、站多遠／手多高最好用、會不會累。

## 6. 調靈敏度

改完存檔，網頁會自動更新。

**Leap Motion**：`src/input/leap.ts` 最上面的 `LEAP_TUNING`

| 參數 | 預設 | 說明 |
| --- | --- | --- |
| `centerY` | 230 mm | 游標範圍的中心在裝置上方多高 |
| `boxWidth` / `boxHeight` | 300 / 220 mm | 手在多大的範圍內移動對應整個畫面。越小越靈敏 |
| `smoothing` | 0.5 | 游標平滑程度，越小越穩但越慢 |
| `slashStartSpeed` | 1.0 m/s | 手速超過這個開始揮刀。太難觸發就調低，太容易誤觸就調高 |
| `slashEndSpeed` / `slashEndMs` | 0.4 m/s / 90 ms | 手慢下來多久算揮完 |
| `slashCooldownMs` | 400 ms | 揮完之後多久不算新的一刀 |
| `fistOn` / `fistOff` | 0.8 / 0.4 | 握的力道超過多少算握拳、低於多少算張開（中間是緩衝，避免閃爍） |
| `fistMs` / `openMs` | 70 / 110 ms | 要維持多久才算握拳／張開 |

**Kinect**：`src/input/kinect.ts` 最上面的 `KINECT_TUNING`

| 參數 | 預設 | 說明 |
| --- | --- | --- |
| `boxWidth` / `boxHeight` | 0.8 / 0.55 m | 手的移動範圍對應整個畫面 |
| `boxDrop` | 0.12 m | 範圍中心在肩膀下方多少。覺得手要舉很高就調大 |
| `smoothing` | 0.55 | 游標平滑程度 |
| `slashStartSpeed` | 1.5 m/s | 揮刀門檻 |
| `slashEndSpeed` / `slashEndMs` | 0.7 m/s / 120 ms | 手慢下來多久算揮完 |
| `slashCooldownMs` | 450 ms | 揮完後的冷卻時間 |
| `slashMinReach` | 0.15 m | 手要比肩膀往前伸多少才能揮刀 |
| `fistFrames` / `openFrames` | 3 / 4 | 連續幾格（每秒 30 格）握拳才算抓住、張開才算放開 |

## 7. 沒有裝置時

可以用假的橋接程式測網頁：

```powershell
npm run leap:sim      # 假的 Leap，埠 8282
npm run kinect:sim    # 假的 Kinect，埠 8181
```

假的手會慢慢晃、每 6 秒往下揮一刀，再握拳 1.5 秒。

自動測試：`npx playwright test e2e/sensors.spec.ts` 會開兩個假橋接程式，檢查游標、握拳、揮刀、`I` 切換，以及用 Leap 的手在星團引力拍中發光的格子、在切西瓜揮刀。

## 8. 常見問題

| 狀況 | 怎麼辦 |
| --- | --- |
| 狀態列寫「連不到橋接程式」 | 那個裝置的 `start-bridge.bat` 視窗沒開，或埠號不一樣 |
| Leap：「連不到 Ultraleap Tracking 服務」 | Ultraleap 的服務沒在跑。打開 Ultraleap Control Panel，或重開機 |
| Leap：「找不到 Leap Motion」 | 換一條線或一個 USB 孔，先在 Control Panel 確認看得到手 |
| Leap：`start-bridge.bat` 找不到 `LeapC.dll` | 照 2-2 把 `LeapC.dll` 複製到 `leap-bridge` 資料夾 |
| Leap：游標上下顛倒或很難碰到上面 | Control Panel 的追蹤模式要選 Desktop；或調 `centerY` |
| Kinect：「找不到感測器」或橋接程式顯示 `NOT available` | 檢查轉接器的燈、換 USB 3.0 孔、檢查相機和麥克風的隱私權設定 |
| Kinect：`build.bat` 找不到 `Microsoft.Kinect.dll` | 還沒裝 Kinect SDK 2.0 |
| Kinect：每 5 秒少於 100 筆或常斷線 | USB 控制器不相容，換主機板後面的孔（Intel 晶片最穩） |
| 握拳判斷不準 | Kinect：手掌正對鏡頭、離開身體。Leap：手掌朝下、手指不要指向裝置 |
| 游標一直抖 | 把 `smoothing` 調小 |
| 「Windows 已保護您的電腦」 | 點「其他資訊 → 仍要執行」 |

## 給之後改程式的人

- 兩個裝置最後都變成同樣兩個事件：`before-the-answer:blade`（start／move／end，站 1）和 `before-the-answer:hand`（grab／move／open，站 2：move 會框出游標下的格子，grab 拍下）。站 1、站 2 改玩法時只要繼續聽這兩個事件，感測器就能直接用。事件定義在 `src/input/sensorEvents.ts`。
- 裝置資料怎麼變成事件：`src/input/kinect.ts`、`src/input/leap.ts`（都是純函式，有單元測試）。畫面上的游標、狀態列、切換：`src/components/SensorLayer.tsx`。
- 站 0 掃臉還是用網路攝影機；站 3、站 4 還是用鍵盤和滑鼠。
