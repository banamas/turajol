# Tura Zhol: algorithm specification (TypeScript, runs offline on a mini-PC)

**Conventions.** Internally all values are SI: metres, seconds and kg. Timestamps are epoch ms in UTC. Display uses Asia/Almaty, which has been UTC+5 nationwide since 1 March 2024. Every algorithm is a pure function `(state, input, params, now) → result`. Defaults live in one `params.ts` file, and the clock is passed in so a recorded day can be replayed. The structure is `packages/algorithms/{eta,slots,weight,stock,anpr,kpi}`, with Vitest unit tests and property tests (fast-check) for the fairness rules. Every decision returns `reasons: ReasonCode[]`, which the UI renders in RU and KZ.

---

## 1. ETA prediction

### 1.1 Route and remaining distance
- Each supplier→plant route has a stored polyline. It comes from the map service the first time the system is online, or it is learned from the first three GPS traces, simplified with Douglas–Peucker at ε = 30 m. Precompute `cum[i]` (distance along the route) and `segLen[i]`.
- Projection uses a local equirectangular approximation: x = R·Δλ·cos φ₀ and y = R·Δφ, with segment projection `t = clamp(((p−a)·(b−a))/|b−a|², 0, 1)`.
- **Monotone search.** Only look at segments `[lastIdx−5, lastIdx+40]`. This stops a ping from snapping onto the opposite carriageway or onto a loop.
- `s = cum[i] + t·segLen[i]`, and `D_rem = total − s`.
- **Off-route.** If the lateral distance is over 300 m for 3 pings in a row, use `D_rem = haversine × 1.3` (detour factor) until the truck rejoins the route.

### 1.2 Speed and drive time
```ts
// progress speed, not GPS speed; update only while moving
if (dt >= 20 && vObs > 2) { const a = 1 - Math.exp(-dt / 300); vEma = a*vObs + (1-a)*vEma }
// integrate remaining distance in 2 km chunks across hour bins
let T = 0, d = 0
while (d < dRem) {
  const step = Math.min(2000, dRem - d)
  const w = Math.exp(-d / 15000)                  // current speed matters only near-term
  const vProf = profile[routeId][hourBin(now + T)] // 24 bins, prior 14 m/s (~50 km/h)
  const v = Math.max(3, w*vEma + (1-w)*vProf) / trafficFactor(d)
  T += step / v; d += step
}
T = T * (1 + bDriver) + expectedStopTime(dRem, stopState)
```
- **Profile learning.** After each completed trip, `profile[h] ← 0.9·profile[h] + 0.1·v_trip,h`.
- **Traffic factor (online only).** `f = clamp(T_live/T_freeflow, 0.8, 2.0)`, taken from a routing API for the remaining route. It applies to chunks within 30 km and decays to 1 once the cached value is 10 minutes old. Offline, f = 1.
- **Expected stops.** `λ_stop·D_rem`, where λ_stop is learned per route (default 0.1 min/km). If the truck is currently stopped, add `max(0, medianStop − elapsed)`.

### 1.3 Stop vs breakdown
- **Stationary:** displacement under 50 m over 3 minutes.
- **Planned stop:** inside a POI geofence (fuel, café, rest area, post or checkpoint), or the night-rest window 22:00–06:00 with a stop over 60 minutes.
- **Suspected breakdown:** stationary for more than 20 minutes, no POI, lateral offset under 50 m from the route, not night rest. The driver gets a push or SMS with three large buttons: **[Еду дальше] [Поломка] [Отдыхаю]** ("Driving on", "Breakdown", "Resting"). If there is no answer within 10 minutes, the dispatcher sees "possible breakdown". The slot is **never** cancelled automatically.
- **GPS silence over 10 minutes:** dead reckoning at profile speed, with σ growing twice as fast.

### 1.4 Per-driver bias
At checkpoints D_rem ∈ {100, 50, 20, 5} km, record `ρ = actual/predicted − 1`.
- `b ← 0.8·b + 0.2·ρ`
- Shrink toward zero: `b_eff = b·n/(n+5)`
- Clamp to ±25%

### 1.5 Probabilistic output
The lognormal error model is right-skewed, which matches how lateness behaves:
- `s = sqrt(κ² + (σ₀/T)²)`, with σ₀ = 3 min and κ = 0.12 at cold start.
- κ² is learned per route as an EMA (α = 0.05) of `(ln(T_act/T_pred))²`.
- `deadline = slotEnd + grace`, with grace = 15 min.
- `P_late = 1 − Φ((ln(deadline − now) − ln T)/s)`. Implement Φ with the Abramowitz–Stegun erf approximation 7.1.26.
- The UI shows the median and P90: «≈14:20 (14:05–14:40)».
- **Status levels:** P_late > 0.5 is "at risk" (yellow). P_late > 0.8 on two consecutive evaluations is "late" and triggers re-planning (section 2). This hysteresis prevents flapping.
- **Calibration targets:** Brier score, and MAE at 60 and 30 minutes before arrival.

### 1.6 Fallback without GPS
- When the driver taps «Выехал» ("I've left"): `T = median(T_hist[route][departure hour]) × (1 + b_eff)`, with `s = IQR/(1.35·median)`.
- With no history, use `T = 1.3·haversine/50 km/h` and s = 0.25.
- If there has been no tap by `slotStart − P80(T_hist)`, send an SMS: «Вы выехали? 1 — да, 2 — опаздываю, 3 — отмена» ("Have you left? 1 — yes, 2 — running late, 3 — cancel"). Replies such as `2 40` (late by 40 minutes) are parsed.

---

## 2. Slot booking and re-planning

### 2.1 Capacity
`C_slot = min_r ⌊ρ_r · m_r · L / s_r⌋`, taken over the resources r: weighbridges, unloading points per material, and the lab.
- Defaults: L = 60 min, ρ = 0.85.
- Weighbridge service per truck = 2 weighings × 4 min = 8 min.
- Example: 2 weighbridges give ⌊0.85·2·60/8⌋ = 12 trucks/h.
- **Reserve.** Hold 15% for walk-ins and urgent trucks. It is released 2 h before the slot if unused.
- **Overbooking.** `C_book = ⌊C·min(1.10, 1/(1−p_ns))⌋`, used only once the no-show estimate has n ≥ 50 bookings.

### 2.2 Predicted wait
Run a 1-minute fluid simulation of the day. Arrivals per minute are booked × p_show + expected walk-ins. Service rate is `m/s`. The queue evolves as `q(t+1) = max(0, q(t) + λ(t) − μ)`. Wait at slot k is `W_k ≈ q(t_k)/μ`. This is cheap enough to rerun on every booking.

### 2.3 Recommendation score (lower is better)
`score(k) = 1.0·W_k + 0.5·|t_k − t_feasible| + 20·u_k² − 15·U_m·[t_k early]`
- `t_feasible = now + P80(ETA)`. Slots that start before t_feasible are hidden.
- u_k is the slot's utilisation. The convex term flattens peaks, the approach used with vessel-dependent time windows [3].
- U_m is material urgency (section 4).
- Show **at most three** options, each with a plain label: «Без очереди» ("No queue"), «Ближайший» ("Earliest"), «Нужен заводу» ("Plant needs this"). The first option is preselected.

### 2.4 Fairness invariants
These are enforced by `assertFair(planBefore, planAfter)`, which rejects any plan diff that breaks them.
- **F1 — No harm.** For every truck t other than the delayed one, `newStart(t) ≤ oldStart(t)` unless t consented. Moving a truck earlier is only ever an **offer** that the driver accepts within 5 minutes.
- **F2 — Honesty pays.** A delay reported at least 60 minutes before slot start earns `early_report = true`. Such a truck gets first claim on capacity in its new window, ahead of trucks that were late without notice.
- **F3 — Grace.** A truck arriving within slotEnd + 15 min is served normally. A later arrival goes to **stand-by** and is fitted into gaps.
- **F4 — Aging, no starvation.** Stand-by priority is `π = 1.0·wait_min + 30·U_m + 20·early_report − 10·late_silent`. A truck that has waited 120 minutes is served at the next free gap, whatever its π.
- **Move limit.** At most 2 automatic moves per visit.

### 2.5 Re-planning
```ts
function replan(v: Visit, plan: Plan, mode: Mode): Change[] {
  if (!(v.lateConfirmed || v.reportedDelay || v.breakdown)) return []
  const to = plan.slots.find(s => s.start >= v.etaP80 - 15*MIN && s.free > 0) ?? STANDBY
  const changes = [{ visit: v.id, from: v.slot, to, reasons: explain(v) }]
  changes.push(...fillFreed(v.slot, plan))   // 1) stand-by on site by π  2) pull-forward offers (ETA_P80 < slot.start)
  assertFair(plan, applyAll(plan, changes))
  return mode === 'SUGGEST' ? queueForApproval(changes) : applyAllowed(changes, mode)
}
```
- **Autonomy modes:**
  - `SUGGEST` (the default for the first 2 pilot weeks): the dispatcher approves every change.
  - `AUTO_SAFE`: changes that move only the late truck itself, or fill freed capacity from stand-by, apply automatically.
  - `AUTO`: pull-forward offers are also sent automatically.
  - Every mode has an audit log and a kill switch.
- **Example reason shown to a driver:** «Слот перенесён на 15:00: по пробкам вы будете ≈14:40 (опоздание 85%). Приоритет сохранён — вы предупредили заранее.» ("Slot moved to 15:00: with traffic you'll arrive ≈14:40 (85% chance of being late). Your priority is kept because you warned us early.")
- **No-show.** A booking is a no-show when slotEnd + grace has passed with no gate event, no GPS within 30 km and no reply. Its capacity is released.
  - Driver reliability uses a Beta(8, 2) prior, updated from history. It feeds p_show.
  - A cancellation made at least 2 h ahead is **not** a no-show, so honesty is rewarded.
  - 3 no-shows in 30 days means the driver must confirm 2 h before future slots. This is a soft penalty.

**Literature basis**
- [1] reviews truck appointment systems (TAS) in practice, including quota and no-show problems.
- [2] negotiates arrival times between trucking companies and the terminal.
- [3] flattens peaks with time windows.
- [4] pairs ML-based ETA with real-time slot rescheduling at a loading facility. This is the closest analogue to Tura Zhol.

---

## 3. Weight verification

### 3.1 Net weight
- **Inbound** (raw material): gross on entry, tare on exit. `net = G_in − T_out`.
- **Outbound** (cement): tare on entry, gross on exit. `net = G_out − T_in`.
- `Δ = declared − net`. For inbound, Δ > 0 is a shortfall, meaning the plant pays for weight it did not receive.

### 3.2 Stable-weight detection
Read the terminal over Modbus RTU/TCP or RS-232 at 10 Hz. Scale division d is 20 kg (class III, 60 t). A reading is stable only when all of these hold:
- Over a 3 s window (30 samples), `std ≤ 1·d` and `max − min ≤ 2·d`
- The reading stays stable for at least 2 s
- `mean > 1000 kg`
- The terminal's own stable flag is set
- The position sensors or IR barriers show the truck is fully on the platform

The recorded weight is the median of the window, rounded to d. If two stable readings differ by more than 2d, re-weigh. After 60 s without a stable reading, hand over to the operator.

### 3.3 Tolerance
`tol = max(abs_kg, pct·declared)`. The 100 kg floor covers two in-service weighing errors (in-service error ≈ ±2×1.5e at 3000e).

| Material | abs, kg | pct |
|---|---|---|
| Cement, bulk (outbound) | 100 | 0.3% |
| Clinker, limestone, gypsum | 150 | 1.0% |
| Coal | 200 | 1.5% |
| Sand, clay (wet) | 200 | 2.0% |
| Grain (elevator) | 100 | 0.5% + moisture adjustment |

- `|Δ| ≤ tol` → OK
- up to 2·tol → WARN (reviewed, does not block the truck)
- over 2·tol → ALERT (hold at exit until a supervisor clears it)
- Separately, flag a gross weight over the vehicle-class limit.

### 3.4 Tare anomaly
Key on the (tractor, trailer) pair, with tractor-only as a fallback. Take the last 10 tares:
- `z = (T − median)/(1.4826·MAD + d)`
- Flag when `|z| > 3.5` **and** `|T − median| > max(150 kg, 1%)`.
- Reason codes:
  - `TARE_LOW_ON_EXIT`: possible ballast or water dumped on site, which inflates inbound net.
  - `TARE_HIGH_ON_ENTRY`: residue or extra load on entry, which deflates outbound net.

### 3.5 Systematic supplier bias (CUSUM)
This catches many small inflations, each within tolerance. Run it per (supplier, material):
- `x_i = (declared − net)/declared`
- μ₀ is the per-material baseline across all suppliers, which absorbs moisture effects.
- σ is a robust estimate: 1.4826·MAD, default 0.5%.
```ts
const z = clamp((x - mu0) / sigma, -4, 4)   // winsorize; big outliers already handled by tolerance
S = Math.max(0, S + z - 0.5)                 // k = 0.5 → tuned to a 1σ shift
if (S > 5) { alarm({ supplier, shift: mean(x since S last 0), trips, kgLost, kzt }); S = 0 }
```
- With k = 0.5 and h = 5: about 465 deliveries between false alarms (ARL₀), and about 10 deliveries to detect a 1σ shift (ARL₁).
- **Demo case:** a supplier who inflates every delivery by 0.6% (1.2σ) is caught in about 8–9 deliveries. The report reads «≈3.2 т, ≈N ₸» (tonnes lost, cost in tenge). CUSUM is equivalent to repeated SPRTs.

---

## 4. Raw-material stock forecast

- **Expected stock:** `E[S(t)] = S₀ + Σ_j p_j(t)·q_j − ∫₀ᵗ c(τ)dτ`, over a 72 h horizon in 15-minute steps.
  - S₀ comes from the 1C balance or silo sensors, plus weighed deliveries.
  - c(τ) is taken from the production plan, or from an hour-of-week EMA over 7 days.
- **Arrival probability p_j(t):**
  - On site: 1.
  - En route: `P(ETA_j ≤ t)` from the lognormal in section 1.5.
  - Booked but not departed: `p_show,j · P(arrive ≤ t)`.
- **Variance:** `Var = Σ p_j(1−p_j)q_j²`. Pessimistic stock: `S_P10 = E − 1.28·√Var`.
- **Stockout ETA:** the first t where `S_P10(t) < S_min`.
- **Urgency:** `U_m = clamp((48 − τ_m)/(48 − 8), 0, 1)`, where τ_m is hours to the pessimistic stockout.
  - U_m feeds the slot score (2.3) and stand-by priority (2.4). It can **never** break F1.
  - At U ≥ 0.7, alert the dispatcher: «Клинкер: запас ≈7 ч, 3 машины в пути» ("Clinker: ≈7 h of stock left, 3 trucks on the way").
- **Outbound mirror:** when a cement silo is over 90% full, outbound trucks get urgency, because a full silo stops the mill.

---

## 5. Licence-plate reading

### 5.1 In-browser demo (tesseract.js, fully offline)
- **Capture.** `getUserMedia` at 1280×720. Overlay a guide frame at the KZ plate's 520×112 mm ratio (≈4.64:1) and crop to it, so the demo needs no plate detector. Process one frame every 300 ms.
- **Preprocessing.**
  - Grayscale: 0.299R + 0.587G + 0.114B.
  - Upscale until characters are about 50 px tall.
  - Contrast stretch between the 2nd and 98th percentiles.
  - Otsu threshold. Under uneven light, use an adaptive mean threshold instead (block 31, C = 10).
  - Crop the left ≈13% (flag and "KZ"). OCR the main field and the region code (right of the separator) separately.
- **Tesseract.** Create one reusable worker with `createWorker('eng')`. Serve the traineddata from the local server. Settings:
  - `tessedit_pageseg_mode = 7` (single line)
  - `tessedit_char_whitelist = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'`
- **Format-aware correction.** There are two templates: `DDD LLL RR` (the standard, e.g. 123 ABC 02) and a 2-letter variant, `DDD LL RR`. The 2-letter variant for legal entities is unconfirmed, so verify it with real fleet plates at the pilot.
  - Where a template expects a digit, map O,Q,D→0, I,L→1, Z→2, A→4, S→5, G→6, B→8.
  - Where it expects a letter, apply the inverse mapping.
  - Each substitution costs 1. Also try dropping one character at either edge. Keep the candidate with the lowest cost.
  - Validate the region code against the set 01–20.
- **Temporal voting.** Over the last 5 frames, take a per-position majority weighted by symbol confidence. Accept a string once it appears in at least 3 of 5 frames.
- **Matching against expected plates.** Expected plates are those with slots in `[now − 2h, now + 3h]`, plus trucks on stand-by. Use Levenshtein distance, where substituting a confusable pair costs 0.3 and other edits cost 1. Decision rules:

| Condition | Action |
|---|---|
| Exact match, conf ≥ 85, ≥3/5 votes, valid slot and waybill, no open visit for this plate | **AUTO_OPEN** |
| Distance ≤ 1.0, unique (second-best ≥ best + 1.5), conf ≥ 70 | Operator confirms with one tap (prefilled) |
| Otherwise, or foreign plate | Manual search. No slot → walk-in or stand-by |

### 5.2 Production version
- The ONVIF camera's RTSP stream is triggered by a loop detector or IR barrier. Cameras need an 850 nm IR illuminator and a 1/1000 s shutter for night reading. If the camera has built-in ANPR, consume its ONVIF events directly.
- Otherwise, decode frames with ffmpeg and detect plates with YOLOv8n/11n exported to ONNX, running on `onnxruntime-node` on the CPU (≈30–50 ms per 640 px frame on an i5). Rectify perspective, then recognise with an LPRNet/CRNN in ONNX, fine-tuned on KZ plates. Training happens offline. Runtime is TypeScript only.
- Vote across frames, and read the trailer plate too.
- **Latency budget (target ≤ 3 s):**
  - trigger → frame: 0.2 s
  - 5 frames × (detect + OCR): ≈0.5 s
  - match: 0.01 s
  - barrier relay: 0.5 s

---

## 6. KPI definitions

These are computed from gate, weighing and ANPR events. Baselines come from the audit week (approach camera or manual log).

| KPI | Definition | Target |
|---|---|---|
| % arrivals by slot | Arrivals at gate within `[slotStart−15, slotEnd+15]` ÷ **all** arrivals, walk-ins included | ≥80% |
| Gate waiting time | `t_entryWeighStart − t_firstDetection` (approach camera or geofence 500 m). Report median, mean and P90, plus an adjusted version that starts the clock at `max(t_arrival, slotStart−15)` | −50% vs baseline |
| Turnaround on site | `t_gateOut − t_gateIn`, split into stages: weigh-in, to unloading, unloading, weigh-out | — |
| Trucks per shift | Completed visits (gate-out) per shift. Count only capacity-bound shifts, otherwise demand limits the number | +20% |
| Weighbridge utilisation | Σ time platform loaded > 1 t ÷ (B × available shift time). Also report the peak-to-average ratio of hourly arrivals, which tracks peak flattening | — |
| No-show rate | NO_SHOW ÷ bookings not cancelled ≥2 h ahead. Late cancellations reported separately | — |
| Quality | ANPR auto-open rate and plate-level accuracy, ETA MAE at 60 and 30 min, P(late) Brier score, weight alerts per 100 trucks | — |

**References**
1. Huynh, Smith, Harder (2016). Truck Appointment Systems: Where We Are and Where to Go from Here. *Transportation Research Record* 2548 — https://www.trb.org/Main/Blurbs/174798.aspx. The title and issue were confirmed online; the author names were not.
2. Phan, Kim (2015). Negotiating truck arrival times among trucking companies and a container terminal. *Transportation Research Part E* 75:132–144 — https://ideas.repec.org/a/eee/transe/v75y2015icp132-144.html
3. Chen, Govindan, Yang (2013). Managing truck arrivals with time windows to alleviate gate congestion at container terminals. *International Journal of Production Economics* 141(1):179–188 — https://ideas.repec.org/a/eee/proeco/v141y2013i1p179-188.html
4. Prakoso, Maknoon, Pel, Tavasszy, Vanga (2022). A Predictive–Proactive Approach for Slot Management of a Loading Facility With Truck ETA Information. *Frontiers in Future Transportation* 3:815267 — https://www.frontiersin.org/articles/10.3389/ffutr.2022.815267

Sources consulted: [Gracia et al. 2025 TAS review](https://mdpi.com/2227-7390/13/3/503), [Abdelmagid et al. 2022](https://ideas.repec.org/a/taf/transr/v42y2022i1p102-126.html), [Azab et al. 2017](https://www.scitepress.org/Papers/2017/61881), [egov.kz plate info](https://egov.kz/cms/en/articles/vehicle/grnz), [Tengrinews region codes](https://tengrinews.kz/autonews/nomera-regionov-kazahstana-avtomobilnyih-nomerah-polnyiy-596775/).