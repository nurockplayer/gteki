# 山手線全線下車逛街｜Astra 執行手冊

2026-12-29 JST · 給已獲指派的 GTEki 整合者。工作來源為 [YAMANOTE 驗收表](plan.yaml)，頁面為 `/plan#YAMANOTE`。本手冊不授予角色、發版、外部服務或額度權限。

從一般網站進入新宿，走到月台，搭車至代々木，自己選擇下車，出站逛店，回到月台搭下一班車。讓這段旅程逐站延伸，直到玩家在任一站都能決定「留下來逛」或「繼續搭」。

## 開工順序

|階段|可交付的玩家旅程|何時進入下一階段|
|---|---|---|
|pilot|新宿 → 代々木 → 原宿 → 渋谷。先做新宿與代々木一站往返，再將逛店與續乘串起來。|四站的 EXIT、SHOP 與 JY-PILOT 通過|
|west|新宿往北補新大久保、高田馬場、目白、池袋。整段雙向實走。|新增四站各兩列及 JY-WEST 通過|
|loop|從渋谷經品川到有楽町，另一端從池袋經上野到東京。兩端可獨立推進，在東京與有楽町接合。|新增二十二站 EXIT、兩圈 JY-RING 通過|
|shops|沿線補店，再用同一候選版本重走全線。|三十站 SHOP 和 JY-FINAL 通過即停。精雕另排，保留現有發版程序。|

[JR 東日本站序](https://www.jreast.co.jp/equipment/equipment_1/wheelchair/pdf/yamanote.pdf) 的內回為 JY01 → 02 → … → 30 → 01，外回逆序。編號只用於識別，不能自行推測月台或出入口。沿線商圈及三種業態是美術調研題，逐站查核公共資料與授權後才能選店。若方向不符現況，改用同區有來源的目的地並記錄理由。

## GitHub 紀錄與喚醒

[總議題 #2681](https://github.com/nurockplayer/gteki/issues/2681) 追蹤四個跨站里程碑。[專案 3](https://github.com/users/nurockplayer/projects/3) 是工作看板，需專案權限。每站沿用同一張子議題，勿重開。驗收依此分支整合後的 plan.yaml，工作中狀態依 GitHub。Owner 暫停優先。

| JY01–10 | JY11–20 | JY21–30 |
|---|---|---|
| [JY01 #2711](https://github.com/nurockplayer/gteki/issues/2711) | [JY11 #2701](https://github.com/nurockplayer/gteki/issues/2701) | [JY21 #2690](https://github.com/nurockplayer/gteki/issues/2690) |
| [JY02 #2710](https://github.com/nurockplayer/gteki/issues/2710) | [JY12 #2700](https://github.com/nurockplayer/gteki/issues/2700) | [JY22 #2691](https://github.com/nurockplayer/gteki/issues/2691) |
| [JY03 #2709](https://github.com/nurockplayer/gteki/issues/2709) | [JY13 #2689](https://github.com/nurockplayer/gteki/issues/2689) | [JY23 #2692](https://github.com/nurockplayer/gteki/issues/2692) |
| [JY04 #2708](https://github.com/nurockplayer/gteki/issues/2708) | [JY14 #2688](https://github.com/nurockplayer/gteki/issues/2688) | [JY24 #2693](https://github.com/nurockplayer/gteki/issues/2693) |
| [JY05 #2707](https://github.com/nurockplayer/gteki/issues/2707) | [JY15 #2687](https://github.com/nurockplayer/gteki/issues/2687) | [JY25 #2694](https://github.com/nurockplayer/gteki/issues/2694) |
| [JY06 #2706](https://github.com/nurockplayer/gteki/issues/2706) | [JY16 #2686](https://github.com/nurockplayer/gteki/issues/2686) | [JY26 #2695](https://github.com/nurockplayer/gteki/issues/2695) |
| [JY07 #2705](https://github.com/nurockplayer/gteki/issues/2705) | [JY17 #2683](https://github.com/nurockplayer/gteki/issues/2683) | [JY27 #2696](https://github.com/nurockplayer/gteki/issues/2696) |
| [JY08 #2704](https://github.com/nurockplayer/gteki/issues/2704) | [JY18 #2682](https://github.com/nurockplayer/gteki/issues/2682) | [JY28 #2697](https://github.com/nurockplayer/gteki/issues/2697) |
| [JY09 #2703](https://github.com/nurockplayer/gteki/issues/2703) | [JY19 #2684](https://github.com/nurockplayer/gteki/issues/2684) | [JY29 #2698](https://github.com/nurockplayer/gteki/issues/2698) |
| [JY10 #2702](https://github.com/nurockplayer/gteki/issues/2702) | [JY20 #2685](https://github.com/nurockplayer/gteki/issues/2685) | [JY30 #2699](https://github.com/nurockplayer/gteki/issues/2699) |

專案的[繁體中文](https://github.com/users/nurockplayer/projects/3/views/3)、[日本語](https://github.com/users/nurockplayer/projects/3/views/4)與 [English](https://github.com/users/nurockplayer/projects/3/views/5) 檢視共用原議題、Status 和 PR。每站同一張卡維護三個文字欄位。私人看板資料留在本機。

每次收到指派、重啟或完成事件，Astra 在同一輪執行以下紀錄工作，只有狀態變化時寫入。既有 inbox 與 watchdog 負責喚醒。看板不會自行派工。

1. 讀取 #2681、所有 yamanote 議題及 PR。用 `gh project item-list 3 --owner nurockplayer --limit 50 --format json` 核對看板。先補齊上次中斷的回填。若有歧義保留限制，禁止重複派工。[2026-12-29 JST 已解除擴站暫停](https://github.com/nurockplayer/gteki/issues/2681#issuecomment-8170766262)，池袋品質試行並行。先完成新宿、代々木、原宿、渋谷各站兩列與 JY-PILOT，合計九列，交付首期報告後續行至 64 列。新暫停及其他個別限制仍須遵守。
2. 總議題及未輪到的站保留 deferred。初期一次只開放一站。只對已解鎖的下一列將其站卡移到 Ready，移除該站 deferred，記錄列 ID、唯一經手者和下一步。動工後轉 Developing 並恢復 deferred 防止重派。連結 PR 用 Refs，禁止由單一 PR 自動關閉整站。準備獨立審查轉 Review，候選可實走轉 Playtest。
3. 逐列在原議題更新核取方塊。每次實質變更以一則紀錄寫明時區、列 ID、第一個失敗步驟或結果、修復次數、候選 SHA、PR、證據與下一步。變更看板 Status 後重讀確認。只公開可分享的資訊。遇阻先標 deferred，再轉 Blocked，記錄解鎖條件。EXIT 通過而 SHOP 未輪到時回 Backlog。兩列都通過才 Accepted 並關閉。退回重驗時重開原議題並撤銷失效的勾選。
4. 階段完成、阻塞變更、交接時在 #2681 更新四個里程碑及通過數、未解決問題和下一列。同步 plan.yaml 的驗收變更走既有 PR 流程。每次交接留下待處理事件、檢查中的 PR 與證據位置。使用已綁定的主責收件匣，禁止啟動第二個巡檢程序。

## 每次接手與完成事件

1. 僅由已受指派的單一主責處理。依現行規則查 fleet-mode、pane-role、herdr、lead-inbox、現行 Owner 指示、GitHub issue/PR、工作樹與待驗收紀錄。已有工作先接續。另一位整合者在處理時只交接。既有 hold、緊急暫停、資料權利與審查優先。
2. 在最新整合分支跑下方選工指令。表內順序為優先序，`needs` 是必要的前置 PASS。核對候選列有無已派工、合併待驗、衝突或新限制。第一個可動的列就是本輪目標。所有前置都通過才可開始。遇到等待，保留等待原因並取下一個獨立候選。只有同一主責可更新驗收表。
3. 從一般玩家入口重現，先記「第一個走不通的動作」。完全可走就直接驗收。否則只交付修復這一個動作的工作，列出可編輯檔案、共用檔唯一持有人、固定驗收案例、精確 tachi-run 命令與停止點。Astra 負責情境、整合與驗收，按 fleet-pick、wt-add、lead-wait 與既有審查程序派工。禁止為了增加並行度而另造車站或路網實作。
4. 完成事件到達時檢查模型、拒絕紀錄、差異、測試和實際畫面。從相同起點重新操作，成功後回填結果。失敗時保存第一個失敗步驟和重現方式，同一案例跨人、模型與工作階段累計最多兩次修復。達上限寫 BLOCKED 和解鎖條件，只有新證據或修訂任務才恢復。若新的問題屬另一個步驟，保留已通過範圍。
5. 更新同一份表，執行 `tachi-run --light -- pnpm plan:check`，再選下一列。既有工作優先於新派工。等待中的事件靠原有 inbox 喚醒，不設輪詢、定時空轉或第二個排程器。遇全域暫停立即依 Owner 暫停流程處理。沒有候選就交接等待，全部通過就結案。

### 選工指令

在已安裝專案依賴的工作樹根目錄執行。只讀取目前版本，不派工或寫檔。第一行為建議動作，後續為可替代工作。既有排程與即時指示仍須由整合者核對。

```sh
sed -n '/^\/\/ jy-start$/,/^\/\/ jy-end$/p' docs/release/yamanote.md | sed '1d;$d' | node --input-type=module
```

```js
// jy-start
import {readFileSync} from 'node:fs'
import {parse} from 'yaml'
import {validatePlan} from './tools/plan/build.mjs'
const plan = validatePlan(parse(readFileSync('docs/release/plan.yaml', 'utf8')))
const rows = plan.workstreams.find(s => s.id === 'YAMANOTE').criteria
const pass = new Set()
const seen = new Set()
const available = []
for (const row of rows) {
  const needs = row.needs ?? []
  if (!needs.every(id => seen.has(id))) throw Error('Check dependency order at ' + row.id)
  seen.add(row.id)
  if (!needs.every(id => pass.has(id))) continue
  if (row.status === 'PASS') pass.add(row.id)
  else if (['NOT JUDGED', 'STALE', 'FAIL'].includes(row.status))
    available.push([row.id, row.status, row.requirement, row.status_detail].filter(Boolean).join(' · '))
}
if (plan.state !== 'ACTIVE') console.log('HOLD')
else if (available.length) console.log(available.join('\n'))
else console.log(pass.size === rows.length ? 'DONE' : 'WAIT')
// jy-end
```

### 回填與交接

- `NOT JUDGED` 首次實走，`FAIL` 修理可重現缺陷，`STALE` 重驗受影響路徑。已有工作由主責在交接紀錄保留該列 ID、分支、執行者、進度與未處理事件 ID。不得重複派工。
- `REVIEW` 等審查或候選驗收，`BLOCKED` 等外部條件。兩者在 `status_detail` 填入卡點、責任人、解除證據與下個動作。待審查失敗回 FAIL，解除阻塞回 STALE。相關前置退回時，把受影響的 PASS 一起改為 STALE，先修前置再重驗。
- `PASS` 依 [原有格式](plan-schema.md) 填 judge、verified_at（含時區）、verified_sha、evidence。記錄入口、版本、平台、裝置、操作順序、預期與實際、全畫面及獨立判定。僅連結可公開證據。手機以 ego-lite 手機版驗收，不需實機；結果註明 ego-lite，不得寫成實機。驗收一列須同版，里程碑重跑整段，最終同一版本重驗全部。更新 current_phase 與 next_step，原有 RELEASE、STATIONS、DEPATO 獨立。
- 交接範例（非實測）｜JY18-EXIT · 新宿南口 → 月台 → 代々木 · 未能選擇下車 · 修復 0/2 · 下一步驗證可否選站與落地。附上 issue、PR、SHA、證據、待收事件、接收者和確認紀錄。

## 一列如何判定

**EXIT**　從相鄰站街頭進站，辨認方向，上車、在目標月台下車，走過樓梯或通道、改札、出口到街道，轉身進站並反向搭回。兩端都要能正常控制，鏡頭與碰撞正確。截圖、途經站名、點地圖跳轉、開發傳送或直接載入目的站均不足以通過。第一列只測新宿至代々木往返，原宿尚未接通也能驗收。

**SHOP**　由月台走到街上，憑地標找到一段有辨識度的商業街。逐一跨過三個不同店門，看到可探索且有差別的室內與陳列，從每家店走回街上，再回站搭車。記錄三個目的地、出入口和回程。純立面、選單或複製同一家店不計。結帳與全棟樓層不列入本輪。

**跨站**　逐段記起訖、方向、停靠、下車點、回站和續乘結果。JY-RING 另驗坐過一站再下、錯過後反向搭回、跨編號接縫及繞回起點。記錄冷啟動、連續換站、回到同站的載入時間、畫面、記憶體與幀率，沿用既有效能預算。若持續累積、失控或場景殘留，附重現路徑。最終清單須能對應 60 個有向相鄰區段及 90 個不同店內目的地。

## 既有系統與邊界

- 先讀 [地圖](../map/INDEX.md) 與 [跨站乘車](../map/station-tokyo-shibuya.md)。目前 railRoutes 將代々木、原宿列為新宿至渋谷的途經站。從 Explorer 驗證上下車，保留原有跨站選擇。Grand、集章、私人樓層或預覽連結的結果另列，不能頂替一般入口。
- 依 [現有驗收契約](../acceptance.md) 保留 G0–G4 與視覺 L2 要求。遊戲可探索範圍和有證據的公共導航分開，明示示意與最後可驗證位置。未授權平面圖、商戶、無障礙路徑及時刻不可推定。維持大江戶線、既有發版和美術審查限制。
- 依 [素材重用](../assets/reuse.md) 查共用列車、場景元件與店面。池袋中央 2 至 35 號出口遵守 [既有場景流程](../visual/scene-loop.md)。先確認來源、參照與權利，再動可見場景。保留桌機和手機全畫面判定，技術通過、局部改善、整體可交付分別記錄。
