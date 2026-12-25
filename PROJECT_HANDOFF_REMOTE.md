# KFIR: THE LAST SHIFT — Project Handoff (Remote Session)

> **Purpose:** Self-contained technical handoff for continuing development of **KFIR: THE LAST SHIFT** in a fresh Antigravity Remote session using the GitHub repository (`davidgruzmark/the-last-shift`).

---

## 1. FIRST ACTIONS FOR THE NEW REMOTE SESSION

1. **Verify Git & Workspace State:**
   ```bash
   git status -sb
   git log -n 5 --oneline
   ```
   Confirm `main` is synchronized with `origin/main` and contains the Mission 6 finale, Phase 7 polish (`f6f514b`), and the latest QA polish fixes.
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
   QA query helpers supported in `src/game/GameEngine.ts`: `?qa=1&qaCampaign=6` (or `1..6`) and `?qa=1&qaMission=N`.
   Always stop any dev server or headless browser immediately after verification so laptop battery is not drained.
4. **Current Status:**
   - **Active 6-mission campaign (`mission-00 → mission-03 → mission-08 → mission-05 → mission-07 → mission-09`)** is implemented and complete.
   - **Phase 7 — Polish** (Main Menu, Pause Menu, Minimap & World Map, Achievements, Music & SFX, Touch Controls, Settings, Day/Night lighting) is implemented and verified.
   - **Phase 8 — QA** automated checks pass (`dialogue:validate` 699 keys, `tsc --noEmit` 0 errors, `145/145` Vitest tests across 30 files). Next focus is final manual/user playthrough feedback or additional polish as requested.

---

## 2. ACTUAL REPOSITORY STATE & DISCREPANCIES

- **Branch:** `main`
- **Codebase State:**
  - Latest QA polish pass (committed with this update): pooled and better-spaced road traffic (`RoadTrafficSystem`), character skin tone & hair/z-fighting fixes (`KfirModel`, `NpcModel` — Shiran medium-brown skin & curly hair, Giant light skin), Floor 2 staff lunch table, expanded world interactions, emergency stairwell & residential district polish, dialogue/i18n updates (`699` keys), and Phone/Interaction UI & HUD fixes.
  - `f6f514b`: **Mission 6 finale & Phase 7 polish** (`HomeSweetHomeEnding`, `ResidentialDistrictBuilder`, `RoadTrafficSystem`, `MainMenuUI`, `PauseMenuUI`, `MinimapUI`, `WorldMapUI`, `AchievementManager`, `AchievementToastUI`, `MusicSystem`, `SettingsUI`, `TouchControlsUI`, `EndingUI`).
  - `faea3fa` / `5e452d6` / `c78b7c1`: Unified sequential mission numbering (`Mission 1`..`Mission 6`), parking lot opening (`mission-00`), lunch-break Wolt intro for `mission-07`, hardened dialogue input & save transitions.
  - `c2a7b8d` / `a1eacf1` / `b0825ff` / `9e5d628`: Removed M01 & M04 from active campaign, added F3 Mission Testing tools, fixed Mazda 3 entry / Phone-Dialogue / Banner-Debug overlaps, Phase 6.6 M08 Security Breach, and earlier polish pass.

### Implementation Status Matrix
- **Implemented & Automated-Test Verified (`145/145` Vitest tests across 30 files, `tsc --noEmit` 0 errors, `dialogue:validate` 699 keys):**
  - Core engine, 3D low-poly world, multi-floor navigation (F1, F2, F3 Service Corridor, Parking Lot, Employee Yard, Residential District & Shiran's house).
  - Control Room, CCTV (`SurveillanceCameraSystem`, CAM 01–04), Door lock/unlock & door-lock reminder (`MissionManager` + `SaveManager`).
  - Active 6-mission campaign:
    1. **Mission 1 (`mission-00`)** — Suspicious Activity (Parking Lot opening)
    2. **Mission 2 (`mission-03`)** — The Missing Watch
    3. **Mission 3 (`mission-08`)** — Security Breach
    4. **Mission 4 (`mission-05`)** — The Perfume Heist
    5. **Mission 5 (`mission-07`)** — Steak Emergency / Lunch Break
    6. **Mission 6 (`mission-09`)** — The Last Shift (`HOME SWEET HOME` finale)
  - Archived/removed/optional missions preserved in code and accessible via F3 Mission Testing (`mission-01`, `mission-02`, optional `mission-06` Football; `mission-04` disabled).
  - Collectibles: Perfumes, Watches, 4 Real-World Beers, and Secret Beer Fridge (`Frostvault Reserve`) in F3 Service Corridor.
  - Modular arcade firearm (`WeaponController`, `HitscanSystem`, `WeaponModel`, `WeaponHUD`).
  - Bilingual EN/HE RTL/LTR localization & CSV pipeline (`699` keys).
  - 12 casual civilian customers (`CustomerAISystem`), 6 with carts, Restaurant seating, and smooth Up/Down escalator riding.
  - Distant urban horizon (`DistantHorizonBuilder`), residential road & pooled traffic (`RoadTrafficSystem`), authentic IKEA product placards.
  - Phase 7 polish: Main Menu, Pause Menu, Minimap & World Map, Achievements & Toasts, Music & SFX, Settings, Touch Controls, Ending UI.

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
