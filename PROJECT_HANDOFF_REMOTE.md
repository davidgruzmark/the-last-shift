# KFIR: THE LAST SHIFT — Project Handoff (Remote Session)

> **Purpose:** Self-contained technical handoff for continuing development of **KFIR: THE LAST SHIFT** in a fresh Antigravity Remote session using the GitHub repository (`davidgruzmark/the-last-shift`).

---

## 1. FIRST ACTIONS FOR THE NEW REMOTE SESSION

1. **Verify Git & Workspace State:**
   ```bash
   git status -sb
   git log -n 5 --oneline
   ```
   Confirm `main` is synchronized with `origin/main` and contains the Polish Pass (`b0825ff`) and this handoff commit.
2. **Install & Validate Baseline:**
   ```bash
   npm install
   npm run dialogue:validate
   npx tsc --noEmit
   npm test
   npm run build
   ```
3. **Run Local Dev Server (when doing browser checks):**
   ```bash
   npx vite --port 5174
   ```
   QA query helpers supported in `src/game/GameEngine.ts`: `?qa=1&qaMission=1` (or `1..8`).
4. **Decide Immediate Priority with User / Roadmap:**
   - **Option A (Recommended first):** Fix the 3 outstanding Polish Pass UX/interaction items (Mazda 3 `E` entry prompt reachability, Phone vs. Dialogue UI overlap, M08 banner vs. F3 Debug Overlay overlap) and verify David's Hebrew dialogue + Mazda 3 driving live in-browser.
   - **Option B (Next Story Milestone):** Proceed to **M09: The Last Shift** (the finale specified in `GAME_SPEC copy.md`, since **Phase 6.6 — M08: Security Breach** is already implemented at `9e5d628`).

---

## 2. ACTUAL REPOSITORY STATE & DISCREPANCIES

- **Branch:** `main`
- **Codebase State:**
  - `b0825ff` (`origin/main` before this handoff): **Polish Pass** (reordered campaign `M01 → M08 → M03 → M04 → M05 → M07`, skipped `mission-02` while preserving `ARCHIVED_M02_MISSION`, added `DistantHorizonBuilder`, Mazda 3 styling, escalator clearance & green/red signage, M01 yellow cart collision fix, Warehouse football relocation, Control Room mandatory door lock on M01, 12 casual customers / 6 carts with Restaurant seating & escalator riding, authentic IKEA placards, David's Hebrew dialogue, and Mor's updated build/outfit).
  - `9e5d628`: **Phase 6.6 — M08: Security Breach** (`BreachIntruderSystem`, CAM 04 + CAM 02 sweep, Warehouse junction box & F2 jammer, Parking Lot intruder confrontation, duffel recovery, `SaveManager` v1).
- **Important Discrepancy Note:**
  - Historical handoff notes sometimes referred to **Phase 6.6 (M08: Security Breach)** as "not started / next stage". **The repository wins:** M08 is already implemented (`9e5d628`) and moved to immediately follow M01 (`b0825ff`). The next unimplemented story mission in `GAME_SPEC copy.md` is **Mission 9 — The Last Shift**.

### Implementation Status Matrix
- **Implemented & Automated-Test Verified (`95/95` Vitest tests across 24 files, `tsc --noEmit` 0 errors, `dialogue:validate` 535 keys, `vite build` clean):**
  - Core engine, 3D low-poly world, multi-floor navigation (F1, F2, F3 Service Corridor, Parking Lot, Employee Yard).
  - Control Room, CCTV (`SurveillanceCameraSystem`, CAM 01–04), Door lock/unlock & M01 mandatory door-lock reminder (`MissionManager` + `SaveManager`).
  - Missions: **M01**, **M03**, **M04**, **M05**, **M07** (Steak Emergency), **M08** (Security Breach), plus **M02** preserved in `ARCHIVED_M02_MISSION` (skipped in active progression via `SKIPPED_MISSION_IDS`).
  - Optional **M06 Football** (`FootballMiniGame`) in Employee Yard, relocated Warehouse pickup `(12.2, 0, -15.6)`.
  - Collectibles: Perfumes, Watches, 4 Real-World Beers, and Secret Beer Fridge (`Frostvault Reserve`) in F3 Service Corridor.
  - Modular arcade firearm (`WeaponController`, `HitscanSystem`, `WeaponModel`, `WeaponHUD`).
  - Bilingual EN/HE RTL/LTR localization & CSV pipeline (`535` keys).
  - 12 casual civilian customers (`CustomerAISystem`), 6 with carts, Restaurant seating, and smooth Up/Down escalator riding.
  - Distant urban horizon (`DistantHorizonBuilder`), authentic IKEA product placards (`HEMNES`, `BESTÅ`, `LACK`, `ALEX`, `PAX`, `MARKUS`, `BILLY`, `KALLAX`, `POÄNG`, `MALM`).
- **Implemented & Partially Browser-Verified (QA timed out at Step 288 in `eef8e4e5-8a22-4feb-b95d-75fdeeb48e22`):**
  - **Dark Blue Mazda 3 (`car-kfir`):** Visually verified in Parking Lot; entering/driving/exiting was **not** verified (no `E` prompt appeared from east/north/rear sides; west-side check hit Step 288 timeout).
  - **David's 3-line Hebrew dialogue:** Verified in `tests/PolishPassVerification.test.ts` (`ambient.david.1/2/3`), **not** verified live in-browser due to Step 288 timeout.
- **Known Outstanding Issues:**
  1. **Mazda 3 Entry Prompt:** No `E` enter-vehicle prompt triggered from east/north/rear sides of `car-kfir` near `(10, 35)`.
  2. **Phone vs. Dialogue UI Overlap:** Active incoming Smartphone call panel on the right occludes the Dialogue box `Next`/`Close` buttons.
  3. **Objective Banner vs. F3 Debug Overlay:** M08 objective banner overlaps the top of the F3 Debug Overlay.
- **Planned / Not Implemented:**
  - **Mission 9 — The Last Shift** (final story mission in `GAME_SPEC copy.md`).

---

## 3. PROJECT OVERVIEW & ARCHITECTURE

- **Concept & Genre:** Stylized low-poly 3D third-person security-shift adventure set in **IKEA Rishon LeZion** ("KFIR: THE LAST SHIFT").
- **Tech Stack:** TypeScript (`~5.8.2`), Three.js (`^0.174.0`), Vite (`^6.2.0`), Vitest (`^3.0.8`), Node CSV dialogue pipeline (`scripts/dialogue-csv.mjs`).
- **Key Directories (`src/`):**
  - `src/game/`: `GameEngine.ts` (main loop, QA query `?qa=1&qaMission=N`, wiring), `GameState.ts`, `TimeScaleController.ts`.
  - `src/world/`: `WorldManager.ts`, `EnvironmentBuilder.ts` (F1, escalators, Warehouse, Parking Lot), `ShowroomFloor2Builder.ts`, `ControlRoomBuilder.ts`, `EmergencyStairwellBuilder.ts`, `EmergencyStairFloor2Trigger.ts`, `DistantHorizonBuilder.ts`, `CollisionManager.ts`, `DayNightSystem.ts`, `WorldAnchors.ts`, `WorldProgressionManager.ts`, `NavGraph.ts`.
  - `src/missions/`: `MissionDefinitions.ts` (`CAMPAIGN_MISSIONS`, `ALL_CAMPAIGN_MISSIONS`, `ARCHIVED_M02_MISSION`, `SKIPPED_MISSION_IDS`), `MissionManager.ts`, `MissionPropsController.ts`, `BreachIntruderSystem.ts`, `MissionObjectives.ts`, `ObjectiveMarker.ts`.
  - `src/npcs/`: `CustomerAI.ts` (12 customers, 6 carts, seating, escalators), `ControlRoomStaffingSystem.ts`, `DialogueManager.ts`, `NPCInteraction.ts`.
  - `src/player/` & `src/camera/`: `PlayerController.ts`, `PlayerAnimation.ts`, `ThirdPersonCamera.ts`, `SurveillanceCameraSystem.ts`.
  - `src/weapons/`: `WeaponController.ts`, `HitscanSystem.ts`, `WeaponModel.ts`, `WeaponHUD.ts`.
  - `src/vehicles/`: `VehicleManager.ts`, `VehicleController.ts`, `DynamicPropSystem.ts`.
  - `src/collectibles/` & `src/minigames/`: `CollectibleManager.ts`, `BeerCollection.ts`, `SecretBeerFridge.ts`, `PerfumeCollection.ts`, `WatchCollection.ts`, `FootballMiniGame.ts`, `SteakMiniGame.ts`.
  - `src/i18n/` & `content/`: `LocalizationManager.ts`, `translations.ts`, `content/dialogue.csv` (UTF-8 BOM).
  - `src/core/`: `EventBus.ts`, `InputManager.ts`, `AssetManager.ts`, `SaveManager.ts`.
  - `src/ui/`: `PrototypeHUD.ts`, `PhoneManager.ts`, `MissionUI.ts`, `InteractionUI.ts`, `CollectionUI.ts`, `SettingsUI.ts`, `FootballUI.ts`, `SteakUI.ts`.

---

## 4. DEVELOPMENT HISTORY (KEY COMMITS)

- `3df2251` — **Phase 6.4B:** Modular arcade firearm system, hitscan, over-the-shoulder aim, SFX, HUD.
- `a4b5da2` — **Phase 6.4.1:** Low-ready pose & laptop `V`/`F` aim & shoot controls.
- `0eca0f2` — **Phase 6.4.2:** M01–M04 upgrades (M03 CAM 01 & Friends leads, M02/M04 shootable targets).
- `f8b896f` — **Phase 6.4.3:** M05 Perfume Heist with live discreet suspect tail, Lior lead, warning-shot surrender.
- `32c9182` — **Phase 6.5.1:** Updated 3D character models for Mor, David, and Lior.
- `8e790bf` — **Phase 2D:** 3-floor exterior emergency stairwell, Floor 2 trigger, keycard door, Floor 3 Service Corridor.
- `2f097df` — **Phase 6.5:** M07 Steak Emergency 3D cooking mini-game, Beer Collection, Shiran `m7-complete`.
- `517a3e3` — **Phase 6.5.4:** DEV QA spawn snap helpers & LTR collection progress pill.
- `dc07eef` — **Phase 2D.1:** Galvanized steel stairwell, solid collision, F3 corridor Z-fighting fix, David beard.
- `7cef5d8` — **Phase 2D.2:** Secret Beer Fridge & `Frostvault Reserve` collectible in F3 Service Corridor.
- `4edda8c` — **Phase 2C:** Spec v2.1, civilian customers & carts, furnishing enrichment, 4 real beer brands, F2 monologue.
- `9e5d628` — **Phase 6.6:** M08 Security Breach, `BreachIntruderSystem`, versioned `SaveManager`.
- `b0825ff` — **Polish Pass:** M08 moved after M01, M02 skipped/archived, `DistantHorizonBuilder`, Mazda 3, escalator clearance & green/red signs, M01 cart collision & football corner, Control Room door lock, 12 customers, David/Mor updates.

---

## 5. NON-NEGOTIABLE DESIGN CONSTRAINTS

- **Visual & Brand Identity:** Preserve stylized low-poly 3D aesthetic and authentic IKEA Rishon LeZion signage/products (`HEMNES`, `BESTÅ`, `LACK`, `ALEX`, `PAX`, `MARKUS`, `BILLY`, `KALLAX`, `POÄNG`, `MALM`).
- **Bilingual & CSV Pipeline:** Maintain Hebrew RTL and English LTR parity. Always edit `content/dialogue.csv` / `src/i18n/translations.ts` via `npm run dialogue:export` / `import` / `validate`.
- **Save Compatibility:** Preserve `SaveManager` backward compatibility (including legacy `mission-02` save migration).
- **Preserved Systems:**
  - Keep `mission-02` intact in `ALL_CAMPAIGN_MISSIONS` / `ARCHIVED_M02_MISSION` (do not delete).
  - Keep **M06 Football** optional (must never block campaign progression) and do not rebalance it unprompted.
  - Keep Emergency Stairwell keycard access and one-time ascending-only Floor 2 monologue.
  - Reuse existing systems (`EventBus`, `InteractionManager`, `CollisionManager`, `MissionManager`, `DialogueManager`, `PhoneManager`) rather than building parallel ones.

---

## 6. WORKING PREFERENCES

- Be autonomous within the requested scope; inspect before editing; ask approval only for major architectural changes, destructive actions, or genuine blockers.
- Avoid repetitive browser QA loops: run focused automated tests (`npm run dialogue:validate && npx tsc --noEmit && npm test && npm run build`) and **one** focused browser verification pass when appropriate.
- Commit meaningful completed work locally; **do not push to GitHub unless explicitly instructed**.
- Report only verified facts, exact file paths, symbol names, and observed command/test results.
