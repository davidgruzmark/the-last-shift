# PROJECT HANDOFF — KFIR: THE LAST SHIFT (Remote Session)

**Repository:** `https://github.com/davidgruzmark/the-last-shift.git`  
**Branch:** `main` (synchronized with `origin/main`)  
**Code HEAD at handoff:** `b0825ff` (`Polish pass: move M08 after M01, skip M02, add horizon, Mazda 3, escalator/cart/door fixes, and enhanced customers`)  
**Specification:** [`GAME_SPEC copy.md`](./GAME_SPEC%20copy.md) (Version 2.1 — Expanded World & Gameplay Edition)

> **Important State Note:** Contrary to older roadmap notes that listed Phase 6.6 (M08) as upcoming, **Phase 6.6 — M08: Security Breach (`9e5d628`) is already implemented**, and **`b0825ff` moved M08 to run immediately after M01** (`M01 → M08 → M03 → M04 → M05 → M07`), temporarily skipping `mission-02` while preserving it in `ARCHIVED_M02_MISSION`. The next unimplemented story mission in `GAME_SPEC copy.md` is **M09: The Last Shift**.

---

## 1. FIRST ACTIONS FOR THE NEW REMOTE SESSION

1. Verify environment and baseline:
   ```bash
   git status -sb && git log -n 5 --oneline
   npm ci
   npm run dialogue:validate && npx tsc --noEmit && npm test && npm run build
   ```
2. Decide with the user (or follow their first prompt) whether to:
   - **Option A (Recommended first):** Fix the 3–4 outstanding Polish Pass items from `b0825ff` (Mazda 3 `E` entry prompt reach, Phone vs. Dialogue button overlap, F3 Debug vs. Objective banner overlap, and live browser verification of David's Hebrew dialogue).
   - **Option B:** Begin **M09: The Last Shift** (final escape/driving mission to Shiran) per `GAME_SPEC copy.md` §8.

---

## 2. ACTUAL PROJECT STATE

### Implemented & Verified (Automated + Live Browser QA)
- **World & Multi-Floor Store (`src/world/`):**
  - Floor 1 (Control Room, Showroom/Market Hall, Checkout, Self-Serve Warehouse, Entrance/Bistro, Parking Lot, Employee Yard with optional 1v1 Football Pitch).
  - Floor 2 (Showroom F2 with single `MALM` display, `HEMNES`/`BESTÅ`/`LACK`/`ALEX`/`PAX`/`MARKUS` displays & placards, IKEA Restaurant with seating, F2 Exterior Balcony).
  - **Phase 2D (`8e790bf`, `dc07eef`, `7cef5d8`):** 3-floor exterior galvanized-steel emergency stairwell, Floor 2 ascending-only monologue trigger, keycard-locked Floor 3 Service Corridor, and interactive **Secret Beer Fridge** (`Frostvault Reserve`).
  - **Escalators (`830bc89`, `b0825ff`):** Animated Up/Down escalators with Green (`▲ UP`) and Red (`▼ DOWN`) signage/plates and walkable clearance underneath the elevated north half (`x ~ 23.0, z ~ 3.5`).
  - **Distant Urban Horizon (`b0825ff`):** `DistantHorizonBuilder.ts` instanced skyline ring + day/night fog blend.
- **Missions & Progression (`src/missions/`):**
  - Active campaign order: `mission-01` → `mission-08` → `mission-03` → `mission-04` → `mission-05` → `mission-07` (`CAMPAIGN_MISSIONS` in `src/missions/MissionDefinitions.ts`).
  - `mission-02` is skipped in active progression but preserved intact in `ALL_CAMPAIGN_MISSIONS` and `ARCHIVED_M02_MISSION`; legacy `mission-02` saves migrate cleanly to `mission-08`.
  - **M01 Control Room Door Lock (`b0825ff`):** Leaving the Control Room east door unlocked during M01 triggers a Shift Supervisor call and blocks M01 progression until locked; locking before leaving suppresses the call.
  - **M01 Yellow Cart & Warehouse Football (`b0825ff`):** M01 pallet cart (`m1-cart-col`) runs clear of Yossi; Warehouse football is stowed in the SW corner `(12.2, 0, -15.6)`.
  - **M06 Football (`e9e5dfc`, `540e2cb`):** Optional 1v1 match in the Employee Yard; never blocks campaign progression.
  - **M07 Steak Emergency (`2f097df`):** Interactive 3D steak cooking mini-game in Floor 2 Kitchen.
  - **M08 Security Breach (`9e5d628`):** CCTV sweep (`CAM 04` + `CAM 02`), Warehouse junction box & F2 jammer (shootable or `[E]`), 2 intruders in Parking Lot, duffel recovery, and `SaveManager` persistence.
- **Characters, NPCs & Customers (`src/npcs/`, `src/assets/characters/`):**
  - Kfir, Control Room guard Avi, employees (Yossi, Danny, Maya), and friends (**David, Mor, Lior**) with reactive bilingual dialogue.
  - **Mor (`b0825ff`):** Broader build (`width: 1.21, depth: 1.17`), white shirt (`0xf8fafc`), open black jacket (`0x111827`), black kippah, and beard.
  - **Casual Customers (`src/npcs/CustomerAI.ts`, `b0825ff`):** 12 customers (6 with shopping carts), Restaurant seating, and smooth Up/Down escalator riding.
- **Collectibles, Firearm, Vehicles, Phone & i18n:**
  - 4 Perfumes, 4 Watches (`Gold Rolex Daytona` in M03), 4 real-world Beers + 1 Secret Beer (`Frostvault Reserve`), `Personal Football`, `Golden Steak`, `Security Commendation`.
  - Modular arcade pistol (`1` draw/holster, `V`/RMB aim, `F`/LMB shoot, `R` reload, hitscan).
  - Drivable **Mazda 3** (`car-kfir`, deep metallic blue `0x0f2b5b`) in Parking Lot + `DynamicPropSystem` vehicle-object physics.
  - Bilingual **English (LTR) / Hebrew (RTL)** via `content/dialogue.csv` (535 keys, UTF-8 BOM).

### Implemented & Automated-Test-Verified Only (Not Verified Live in Browser)
- **David's updated Hebrew 3-line dialogue (`b0825ff`):**
  1. `ראית את הטיקטוק ששלחתי לך?`
  2. `סורי לא היה לי זמן`
  3. `אבל זמן לגלידה אמריקאית יש לך`
  *(Verified in `tests/PolishPassVerification.test.ts`; live browser QA timed out at Step 288 before switching to Hebrew and talking to David.)*
- **Mazda 3 driving & exit in `b0825ff`:** Visually confirmed parked in the west Parking Lot, but entering/driving was not verified in browser QA.

### Known Bugs / Outstanding Issues (Observed in `b0825ff` Browser QA)
1. **Mazda 3 Entry Prompt Reach:** Standing on the east, north, and rear sides of `car-kfir` near `(10, 35)` did not trigger an `[E]` enter-vehicle prompt (west/driver door was not tested due to Step 288 browser script timeout).
2. **Phone vs. Dialogue UI Overlap:** When an incoming Smartphone call is active, the right-side phone panel occludes the `Next`/`Close` buttons of the NPC Dialogue box.
3. **Objective Banner vs. F3 Debug Overlay:** The M08 objective banner overlaps the top of the F3 Debug Overlay panel.

### Planned / Not Implemented
- **Mission 9 — The Last Shift** (`GAME_SPEC copy.md` §8: drive home to Shiran, traffic/road navigation, cinematic ending).
- **Achievements System** (`GAME_SPEC copy.md` §16).
- **Mobile Touch Controls** (`GAME_SPEC copy.md` §6).

---

## 3. ARCHITECTURE & KEY DIRECTORIES

- **Tech Stack:** TypeScript (`^5.8.2`), Three.js (`^0.174.0`), Vite (`^6.2.0`), Vitest (`^3.0.8`). Zero external UI/physics frameworks.
- **Important Directories:**
  - `src/game/GameEngine.ts` — Main loop, orchestrator, input bindings, DEV `?qa=1&qaMission=N` helpers, `window.__KFIR_GAME__`.
  - `src/world/` — `WorldManager`, `EnvironmentBuilder`, `ShowroomFloor2Builder`, `ControlRoomBuilder`, `EmergencyStairwellBuilder`, `DistantHorizonBuilder`, `CollisionManager`, `WorldAnchors`, `DayNightSystem`.
  - `src/missions/` — `MissionDefinitions.ts`, `MissionManager.ts`, `MissionPropsController.ts`, `BreachIntruderSystem.ts`.
  - `src/npcs/` — `NPCInteraction.ts`, `DialogueManager.ts`, `CustomerAI.ts`.
  - `src/player/` — `PlayerController.ts`, `PlayerAnimation.ts`.
  - `src/vehicles/` — `VehicleManager.ts`, `DynamicPropSystem.ts`.
  - `src/weapons/` — `WeaponController.ts`, `WeaponModel.ts`, `HitscanSystem.ts`, `WeaponHUD.ts`.
  - `src/minigames/` — `FootballMiniGame.ts`, `SteakMiniGame.ts`.
  - `src/ui/` — `HUD`, `PhoneManager.ts`, `PauseMenu`, `Settings`, `CollectionModal`.
  - `src/i18n/` & `content/dialogue.csv` — Bilingual localization & CSV pipeline.
  - `tests/` — 24 Vitest test files (95 tests total at `b0825ff`).

---

## 4. DEVELOPMENT HISTORY (KEY COMMITS)

| Commit | Milestone / Summary |
| :--- | :--- |
| `b0825ff` | **Polish Pass:** Moved M08 after M01, skipped M02 (`ARCHIVED_M02_MISSION`), M01 Control Room door lock, `DistantHorizonBuilder`, Mazda 3 styling, escalator under-clearance & red/green signs, M01 yellow cart fix, Warehouse football SW corner, 12 customers / 6 carts + seating + escalators, IKEA placards, Mor outfit/build, David dialogue. |
| `9e5d628` | **Phase 6.6:** M08 Security Breach, `BreachIntruderSystem`, versioned `SaveManager`. |
| `4edda8c` | **Phase 2C:** Spec v2.1, civilian customers & carts, furnishing, 4 real beer brands, F2 monologue. |
| `7cef5d8` | **Phase 2D.2:** Secret Beer Fridge & `Frostvault Reserve` in F3 Service Corridor. |
| `dc07eef` | **Phase 2D.1:** Galvanized steel stairwell, solid collision, F3 corridor Z-fighting fix. |
| `2f097df` | **Phase 6.5:** M07 Steak Emergency 3D cooking mini-game & Beer Collection. |
| `8e790bf` | **Phase 2D:** 3-floor exterior emergency stairwell, keycard door, F3 Service Corridor. |
| `3df2251` | **Phase 6.4B:** Modular arcade firearm system, hitscan, over-the-shoulder aim, SFX, HUD. |
| `16662f6` | **Phase 6.4A:** David, Mor, and Lior casual NPCs with reactive bilingual dialogue. |
| `24e3cb2` | **Stage W3:** Outdoor Day/Night sky toggle & `DynamicPropSystem`. |
| `830bc89` | **Stage W2:** Moving escalator steps, open atrium, single F2 MALM display. |
| `e9e5dfc` | **Stage W1:** Optional employee yard football pitch & post-goal resets. |

---

## 5. NON-NEGOTIABLE CONSTRAINTS & WORKING PREFERENCES

### Design Constraints
- Preserve the stylized low-poly 3D visual identity and authentic IKEA branding/products/layouts.
- Maintain both **Hebrew (RTL)** and **English (LTR)**; edit/validate all dialogue through `content/dialogue.csv` (`npm run dialogue:export` / `import` / `validate`).
- Preserve `SaveManager` backward compatibility.
- Reuse existing systems (`InteractionManager`, `CollisionManager`, `MissionManager`, `PhoneManager`, `DialogueManager`) rather than building parallel ones.
- Keep `mission-02` preserved in `ALL_CAMPAIGN_MISSIONS` / `ARCHIVED_M02_MISSION` even though it is skipped in active progression.
- Keep M06 Football optional and do not rebalance it unless explicitly asked.
- Preserve established character appearances, emergency stairwell keycard access, and one-time ascending-only F2 monologue.

### Working Preferences
- Inspect before editing; be autonomous within the requested scope.
- Ask for approval only for major architectural decisions, destructive changes, data loss, or genuine blockers.
- Avoid excessive QA loops: run focused tests, then one meaningful browser verification pass when appropriate.
- Commit meaningful completed work, **but do NOT push to GitHub unless explicitly instructed**.
- Report only what was actually implemented and verified.

---

## 6. COMMANDS

```bash
npm install                  # Install dependencies
npm run dev                  # Start Vite dev server (use --port 5174 if needed)
npm run typecheck            # npx tsc --noEmit
npm test                     # vitest run (24 files, 95 tests)
npm run build                # tsc --noEmit && vite build
npm run dialogue:validate    # Validate content/dialogue.csv (535 keys, UTF-8 BOM)
npm run dialogue:export      # Export translations.ts -> content/dialogue.csv
npm run dialogue:import      # Import content/dialogue.csv -> translations.ts
```
