# Agent Guidelines — KFIR: THE LAST SHIFT

This document outlines the technical stack, repository conventions, and available agent skills for AI assistants working in this codebase.

---

## 1. Project Overview & Tech Stack

- **Game**: *KFIR: THE LAST SHIFT* — A 3D low-poly narrative-driven stealth/adventure game set in an IKEA store and surrounding district.
- **Rendering & 3D Engine**: **Three.js** (`three` ^0.174.0) with pure WebGL canvas rendering.
- **Language**: **TypeScript** (^5.8.2), ES modules (`"type": "module"`).
- **Bundler & Dev Server**: **Vite** (^6.2.0).
- **Testing**: **Vitest** (^3.0.8).
- **UI & HUD**: DOM/HTML overlays styled with modern CSS (`src/styles/main.css`, `#hud-root`), with vanilla TypeScript controllers (`src/ui/`, `src/weapons/WeaponHUD.ts`).
- **Data & Localization**: CSV/JSON content pipelines (`content/dialogue.csv`, `content/friends-profiles.json`, `src/i18n/`).

---

## 2. Core Commands

```bash
# Type-checking
npm run typecheck       # tsc --noEmit

# Automated tests
npm test                # vitest run

# Build validation
npm run build           # tsc --noEmit && vite build

# Dialogue validation
npm run dialogue:validate
```

---

## 3. Installed Agent Skills

Agent skills are located in `.agents/skills/` and tracked via `skills-lock.json`.

### A. Game Development Router
- **Location**: `.agents/skills/router/SKILL.md`
- **Usage**: Automatically routes game development tasks to the appropriate skill based on engine detection (Three.js / Web) and task intent.

### B. Three.js & Web Game Skills
- **`threejs-scene-setup`**: Scene setup, camera, renderer, animation loop, resize handling.
- **`threejs-materials-lighting`**: Standard/Physical materials, shadow maps, tone mapping, lighting setups.
- **`threejs-gltf-loading`**: Asset loading, GLTF/GLB models, skeletal animations.
- **`web-game-playtest`**: Automated browser/canvas playtesting and validation.

### C. Web UI & Animation Skills (from `emilkowalski/skills`)
Relevant for the game's HUD, dialogue boxes, pause/settings menus, toasts, and minigame overlays:
- **`animate`**: Designing and implementing fluid, purposeful UI transitions and animations.
- **`animation-performance`**: Keeping DOM animations composite-only to avoid dropping frames while the WebGL loop runs at 60 FPS.
- **`choreograph`**: Coordinating multi-element UI transitions (menus, objective toasts, inventory cards).
- **`emil-design-eng`**: UI polish, press/hover states, tooltips, and component craft bar.
- **`interrupt-ui`**: Ensuring all menu and HUD animations can be canceled or reversed instantly without jank.
- **`review-animations`**: Auditing and critiquing UI motion against design engineering standards.
- **`break-ui`**: Stress-testing HUD elements against worst-case data, long localized text, and extreme numbers.
- **`find-animation-opportunities`**: Identifying static HUD elements that would benefit from subtle motion.
- **`improve-animations`**: Roadmap and audit for polishing existing interface motion.
- **`remove-animations`**: Removing unnecessary motion that slows down player navigation.

### D. Engine-Neutral Gamedev Disciplines
- **AI & NPCs**: `game-ai`, `ai-behavior-trees-utility-ai`
- **Audio & Music**: `audio-design`
- **Cameras**: `camera-systems` (third-person follow, CCTV, deadzones, camera shake)
- **Juice & Game Feel**: `game-feel` (screen shake, hit-stop, easing, feedback)
- **Dialogue**: `dialogue-systems`
- **Input & Controls**: `input-systems`
- **Physics & Collisions**: `physics-tuning`
- **Optimization**: `performance-optimization`
- **Progression & Saves**: `save-systems`
- **Level & World Design**: `level-design`
