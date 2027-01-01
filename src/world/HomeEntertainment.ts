import * as THREE from 'three';
import { createBeerModel } from '../assets/collectibles/BeerModel';
import type { MaterialPalette } from '../assets/materials/Palette';

export type TvScreenState = 'off' | 'boot' | 'game';

/** Seconds from TV wake-up until the live "THE LAST SHIFT" gameplay feed fades in. */
export const TV_BOOT_DURATION = 1.35;
/** Seconds for the PS5 LED strip to sweep from power-on blue to standby white. */
export const PS5_LED_POWER_DURATION = 1.1;
export const TV_CANVAS_WIDTH = 640;
export const TV_CANVAS_HEIGHT = 360;
export const TV_SCREEN_WIDTH = 1.22;
export const TV_SCREEN_HEIGHT = (TV_SCREEN_WIDTH * TV_CANVAS_HEIGHT) / TV_CANVAS_WIDTH;

const TV_UNIT_POSITION = new THREE.Vector3(51.92, 0, 105.25);
const TV_UNIT_YAW = -Math.PI / 2 - 0.22;
const TV_SCREEN_LOCAL = new THREE.Vector3(0.14, 1.1, 0.048);
const PS5_LOCAL = new THREE.Vector3(-0.86, 0.46, 0.02);

/**
 * World anchors for the living-room entertainment set and the props the ending
 * choreography moves around (controller / couch beer on the coffee table).
 */
export const HOME_ENTERTAINMENT_ANCHORS = {
  tvUnit: TV_UNIT_POSITION.clone(),
  tvUnitYaw: TV_UNIT_YAW,
  controllerTable: new THREE.Vector3(49.12, 0.58, 105.12),
  controllerTableYaw: 0.35,
  beerTable: new THREE.Vector3(49.16, 0.56, 105.42),
} as const;

const LED_BLUE = new THREE.Color(0x2f7dff);
const LED_WHITE = new THREE.Color(0xeaf6ff);

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function smoothstep(edge0: number, edge1: number, v: number): number {
  const t = clamp01((v - edge0) / Math.max(1e-5, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

/**
 * Samples the mini-Kfir walk cycle on the TV gameplay feed. Returns pixel
 * coordinates in the 640x360 TV canvas space plus the facing direction.
 */
export function sampleTvGameplayActor(t: number): {
  x: number;
  y: number;
  facing: 1 | -1;
  stride: number;
} {
  const pingPong = 0.5 - 0.5 * Math.cos(Math.max(0, t) * 0.62);
  const movingForward = Math.sin(Math.max(0, t) * 0.62) >= 0;
  const x = 178 + pingPong * 284;
  const y = 270 - Math.sin(pingPong * Math.PI) * 44 + Math.sin(t * 9) * 1.6;
  return {
    x,
    y,
    facing: movingForward ? 1 : -1,
    stride: Math.sin(t * 10.5),
  };
}

function drawTvOffScreen(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#05070d');
  grad.addColorStop(0.55, '#080d18');
  grad.addColorStop(1, '#03050a');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Faint idle glass reflection streak
  ctx.save();
  ctx.globalAlpha = 0.055;
  ctx.fillStyle = '#dbeafe';
  ctx.beginPath();
  ctx.moveTo(w * 0.14, 0);
  ctx.lineTo(w * 0.3, 0);
  ctx.lineTo(w * 0.1, h);
  ctx.lineTo(-w * 0.06, h);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawTvBootScreen(ctx: CanvasRenderingContext2D, w: number, h: number, elapsed: number): void {
  const p = clamp01(elapsed / TV_BOOT_DURATION);
  const bg = ctx.createRadialGradient(w * 0.5, h * 0.46, 12, w * 0.5, h * 0.5, w * 0.7);
  bg.addColorStop(0, '#123a86');
  bg.addColorStop(0.45, '#0a1d4a');
  bg.addColorStop(1, '#02050f');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Swirling PS-style boot ribbons
  ctx.save();
  ctx.translate(w / 2, h * 0.46);
  ctx.globalCompositeOperation = 'screen';
  for (let i = 0; i < 4; i++) {
    const angle = elapsed * 0.9 + i * (Math.PI / 2);
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(96, 165, 250, 0.34)' : 'rgba(255, 255, 255, 0.24)';
    ctx.lineWidth = 3 + i;
    ctx.beginPath();
    ctx.ellipse(
      Math.cos(angle) * 22,
      Math.sin(angle * 1.2) * 10,
      170 + Math.sin(elapsed * 2 + i) * 22,
      52 + i * 8,
      angle * 0.45,
      0,
      Math.PI * 2,
    );
    ctx.stroke();
  }
  ctx.restore();

  // Expanding reveal ring
  ctx.strokeStyle = `rgba(147, 197, 253, ${0.45 * (1 - p)})`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(w / 2, h / 2, 26 + p * 190, 0, Math.PI * 2);
  ctx.stroke();

  const titleAlpha = smoothstep(0.08, 0.42, p);
  const titleScale = 0.86 + 0.14 * smoothstep(0.08, 0.55, p);
  ctx.save();
  ctx.globalAlpha = titleAlpha;
  ctx.translate(w / 2, h * 0.5);
  ctx.scale(titleScale, titleScale);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#93c5fd';
  ctx.font = '700 15px system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.fillText('KFIR  GAMES', 0, -82);

  ctx.shadowColor = '#38bdf8';
  ctx.shadowBlur = 28;
  ctx.fillStyle = '#f8fafc';
  ctx.font = '900 64px system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.fillText('THE LAST', 0, -24);
  ctx.fillStyle = '#ffd60a';
  ctx.fillText('SHIFT', 0, 38);
  ctx.shadowBlur = 0;

  ctx.fillStyle = '#dbeafe';
  ctx.font = '600 17px system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.fillText('HOME SWEET HOME  ·  SHIFT 01', 0, 86);
  ctx.restore();

  if (p > 0.58) {
    const blink = Math.sin(elapsed * 9) > -0.2 ? 1 : 0.25;
    ctx.globalAlpha = blink * smoothstep(0.58, 0.75, p);
    ctx.fillStyle = '#e0f2fe';
    ctx.textAlign = 'center';
    ctx.font = '600 14px system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.fillText('PRESS  △  TO START', w / 2, h - 46);
    ctx.globalAlpha = 1;
  }

  // Startup spinner dots bottom-left
  ctx.fillStyle = 'rgba(191, 219, 254, 0.7)';
  ctx.font = '600 11px system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.textAlign = 'left';
  const dots = '.'.repeat(1 + (Math.floor(elapsed * 4) % 3));
  ctx.fillText(`LOADING${dots}`, 20, h - 18);

  drawGlassVignette(ctx, w, h);
}

function drawMiniKfir(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  facing: 1 | -1,
  stride: number,
): void {
  ctx.save();
  ctx.translate(x, y);

  // Ground shadow
  ctx.fillStyle = 'rgba(2, 6, 23, 0.5)';
  ctx.beginPath();
  ctx.ellipse(0, 5, 17, 6, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.scale(facing, 1);

  // Swinging beige work-trouser legs
  const legSwing = stride * 5;
  ctx.fillStyle = '#d9c29b';
  ctx.fillRect(-8, -3, 6.5, 16 + legSwing * 0.4);
  ctx.fillRect(1.5, -3, 6.5, 16 - legSwing * 0.4);
  // Dark work shoes
  ctx.fillStyle = '#1b1e25';
  ctx.fillRect(-9, 12 + legSwing * 0.4, 8.5, 5);
  ctx.fillRect(1.5, 12 - legSwing * 0.4, 8.5, 5);

  // Swinging arms: black uniform sleeves + skin hands
  ctx.fillStyle = '#151922';
  ctx.fillRect(-13, -24 - legSwing * 0.35, 5.5, 13);
  ctx.fillRect(7.5, -24 + legSwing * 0.35, 5.5, 13);
  ctx.fillStyle = '#e9b88f';
  ctx.fillRect(-13, -12 - legSwing * 0.35, 5.5, 4.5);
  ctx.fillRect(7.5, -12 + legSwing * 0.35, 5.5, 4.5);

  // Black security polo torso + beige side stripe hint
  ctx.fillStyle = '#12161f';
  roundedRectPath(ctx, -10.5, -30, 21, 29, 5);
  ctx.fill();
  // Collar
  ctx.fillStyle = '#232a36';
  ctx.fillRect(-6, -31, 12, 4);
  // Badge on chest
  ctx.fillStyle = '#ffd60a';
  ctx.fillRect(3, -24, 5, 3.5);
  // Belt
  ctx.fillStyle = '#0b0e14';
  ctx.fillRect(-10.5, -5, 21, 3.5);
  ctx.fillStyle = '#94a3b8';
  ctx.fillRect(-1.5, -5.4, 3.5, 4.2);

  // Head (skin) + dark fade haircut + subtle mustache
  ctx.fillStyle = '#e9b88f';
  roundedRectPath(ctx, -9, -48, 18, 18, 5);
  ctx.fill();
  ctx.fillStyle = '#1d1511';
  ctx.beginPath();
  ctx.arc(0, -43, 9.5, Math.PI, Math.PI * 2);
  ctx.lineTo(9.5, -40);
  ctx.lineTo(-9.5, -40);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#2c1f18';
  ctx.fillRect(1.5, -36, 6.5, 1.8);
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(3, -39.5, 2, 2);

  // Tiny floating "playing" sparkle when stepping
  if (stride > 0.82) {
    ctx.fillStyle = 'rgba(255, 214, 10, 0.85)';
    ctx.beginPath();
    ctx.arc(17, -50, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function drawTvGameplayScreen(ctx: CanvasRenderingContext2D, w: number, h: number, t: number): void {
  // Showroom backdrop
  const wall = ctx.createLinearGradient(0, 0, 0, h);
  wall.addColorStop(0, '#0b2f66');
  wall.addColorStop(0.3, '#0d3c82');
  wall.addColorStop(0.34, '#1b3156');
  wall.addColorStop(1, '#0b1426');
  ctx.fillStyle = wall;
  ctx.fillRect(0, 0, w, h);

  // Classic blue/yellow IKEA-style back wall band + logo
  ctx.fillStyle = '#0a4ea3';
  ctx.fillRect(0, 0, w, 96);
  ctx.fillStyle = '#ffd60a';
  ctx.fillRect(0, 88, w, 9);
  ctx.save();
  ctx.fillStyle = '#ffd60a';
  ctx.beginPath();
  ctx.ellipse(w / 2, 46, 76, 30, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#0a4ea3';
  ctx.font = '900 40px "Arial Black", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.strokeStyle = '#0a4ea3';
  ctx.lineWidth = 6;
  ctx.lineJoin = 'round';
  ctx.strokeText('IKEA', w / 2, 48);
  ctx.fillText('IKEA', w / 2, 48);
  ctx.restore();

  // Showroom back shelves
  const shelfColors = ['#0f5fbe', '#1565c0', '#1d4ed8', '#0e4c99'];
  for (let i = 0; i < 7; i++) {
    const sx = 18 + i * 88;
    ctx.fillStyle = shelfColors[i % shelfColors.length];
    ctx.fillRect(sx, 44, 64, 42);
    ctx.fillStyle = 'rgba(255, 214, 10, 0.85)';
    ctx.fillRect(sx, 44, 64, 5);
    for (let row = 0; row < 2; row++) {
      for (let col = 0; col < 4; col++) {
        ctx.fillStyle = (i + row + col) % 3 === 0 ? '#fef3c7' : (i + col) % 3 === 1 ? '#93c5fd' : '#fca5a5';
        ctx.fillRect(sx + 5 + col * 14, 56 + row * 14, 10, 9);
      }
    }
  }

  // Perspective showroom floor
  const floorTop = 97;
  const floorGrad = ctx.createLinearGradient(0, floorTop, 0, h);
  floorGrad.addColorStop(0, '#233a61');
  floorGrad.addColorStop(0.5, '#1a2a46');
  floorGrad.addColorStop(1, '#101a2e');
  ctx.fillStyle = floorGrad;
  ctx.fillRect(0, floorTop, w, h - floorTop);

  // Floor grid converging to the showroom horizon
  ctx.save();
  ctx.strokeStyle = 'rgba(191, 219, 254, 0.13)';
  ctx.lineWidth = 1;
  for (let i = -6; i <= 6; i++) {
    ctx.beginPath();
    ctx.moveTo(w / 2 + i * 14, floorTop);
    ctx.lineTo(w / 2 + i * 98, h);
    ctx.stroke();
  }
  for (let j = 0; j < 6; j++) {
    const y = floorTop + 16 + j * j * 7 + j * 16;
    if (y > h) break;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
  ctx.restore();

  // Yellow guided showroom path
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 214, 10, 0.78)';
  ctx.lineWidth = 5;
  ctx.setLineDash([14, 12]);
  ctx.lineDashOffset = -t * 26;
  ctx.beginPath();
  ctx.moveTo(150, 330);
  ctx.quadraticCurveTo(240, 236, 330, 260);
  ctx.quadraticCurveTo(430, 282, 498, 198);
  ctx.stroke();
  ctx.restore();

  // Midground showroom islands (shelves / baskets)
  const drawIsland = (x: number, y: number, wid: number, dep: number): void => {
    ctx.fillStyle = 'rgba(2, 6, 23, 0.42)';
    ctx.beginPath();
    ctx.ellipse(x + wid / 2, y + dep + 5, wid * 0.58, 10, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0f4ea0';
    ctx.fillRect(x, y, wid, dep);
    ctx.fillStyle = '#1d6fd1';
    ctx.fillRect(x + 5, y + 5, wid - 10, dep - 14);
    ctx.fillStyle = '#ffd60a';
    ctx.fillRect(x, y, wid, 5);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(x + 9, y + 12, wid * 0.24, dep * 0.36);
    ctx.fillStyle = '#fca5a5';
    ctx.fillRect(x + wid * 0.42, y + 12, wid * 0.22, dep * 0.36);
    ctx.fillStyle = '#bfdbfe';
    ctx.fillRect(x + wid * 0.7, y + 12, wid * 0.2, dep * 0.36);
  };
  drawIsland(54, 196, 106, 46);
  drawIsland(486, 184, 112, 46);
  drawIsland(272, 176, 96, 34);

  // Prop markers: watch collectible + guard blip
  const sparkle = 0.5 + 0.5 * Math.sin(t * 4.2);
  ctx.save();
  ctx.translate(206, 236);
  ctx.rotate(t * 0.9);
  ctx.fillStyle = `rgba(255, 214, 10, ${0.55 + sparkle * 0.45})`;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const r = i % 2 === 0 ? 10 + sparkle * 3 : 4.2;
    ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Floating interaction prompt near the path
  ctx.save();
  const promptY = 214 + Math.sin(t * 2.4) * 2.5;
  ctx.fillStyle = 'rgba(2, 6, 23, 0.82)';
  roundedRectPath(ctx, 330, promptY, 116, 26, 8);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 214, 10, 0.8)';
  ctx.lineWidth = 1.5;
  roundedRectPath(ctx, 330, promptY, 116, 26, 8);
  ctx.stroke();
  ctx.fillStyle = '#ffd60a';
  ctx.font = '800 11px system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('E  PICK UP WATCH', 388, promptY + 13.5);
  ctx.restore();

  // Mini guard showing on the showroom floor
  ctx.save();
  ctx.translate(532, 244 + Math.sin(t * 1.7) * 2);
  ctx.fillStyle = 'rgba(2, 6, 23, 0.5)';
  ctx.beginPath();
  ctx.ellipse(0, 5, 11, 4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f97316';
  ctx.fillRect(-5, -16, 10, 18);
  ctx.fillStyle = '#e9b88f';
  ctx.beginPath();
  ctx.arc(0, -21, 5.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(-5.5, -26, 11, 4);
  ctx.restore();

  // Walking mini-Kfir (black uniform shirt + beige trousers)
  const actor = sampleTvGameplayActor(t);
  drawMiniKfir(ctx, actor.x, actor.y, actor.facing, actor.stride);

  // --- HUD overlay: mission card, minimap, stats ---
  ctx.save();
  ctx.fillStyle = 'rgba(2, 6, 23, 0.72)';
  roundedRectPath(ctx, 14, 10, 216, 44, 10);
  ctx.fill();
  ctx.strokeStyle = 'rgba(147, 197, 253, 0.35)';
  ctx.lineWidth = 1.2;
  roundedRectPath(ctx, 14, 10, 216, 44, 10);
  ctx.stroke();
  ctx.fillStyle = '#ffd60a';
  ctx.font = '800 10px system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('THE LAST SHIFT', 26, 26);
  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 15px system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.fillText('FIND THE EXIT  ·  HOME SWEET HOME', 26, 44);
  ctx.restore();

  // Minimap top-right
  ctx.save();
  const mapX = w - 116;
  const mapY = 12;
  ctx.fillStyle = 'rgba(2, 6, 23, 0.8)';
  roundedRectPath(ctx, mapX, mapY, 102, 94, 10);
  ctx.fill();
  ctx.strokeStyle = 'rgba(147, 197, 253, 0.4)';
  ctx.lineWidth = 1.2;
  roundedRectPath(ctx, mapX, mapY, 102, 94, 10);
  ctx.stroke();
  // Map aisles
  ctx.fillStyle = 'rgba(59, 130, 246, 0.34)';
  ctx.fillRect(mapX + 12, mapY + 18, 22, 58);
  ctx.fillRect(mapX + 42, mapY + 18, 20, 32);
  ctx.fillRect(mapX + 70, mapY + 18, 20, 58);
  ctx.fillStyle = '#ffd60a';
  ctx.fillRect(mapX + 12, mapY + 12, 78, 3);
  // Map route
  ctx.strokeStyle = 'rgba(255, 214, 10, 0.9)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(mapX + 18, mapY + 78);
  ctx.lineTo(mapX + 38, mapY + 58);
  ctx.lineTo(mapX + 54, mapY + 62);
  ctx.lineTo(mapX + 82, mapY + 36);
  ctx.stroke();
  // Map player blip
  const u = 0.5 - 0.5 * Math.cos(t * 0.62);
  const mx = mapX + 18 + u * 64;
  const my = mapY + 78 - u * 42;
  ctx.fillStyle = '#38bdf8';
  ctx.beginPath();
  ctx.arc(mx, my, 4 + Math.sin(t * 8) * 0.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f43f5e';
  ctx.beginPath();
  ctx.arc(mapX + 86, mapY + 34, 2.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '700 8px system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('MARKETHALL', mapX + 12, mapY + 89);
  ctx.restore();

  // Bottom HUD bar: stamina + controls
  ctx.save();
  ctx.fillStyle = 'rgba(2, 6, 23, 0.68)';
  roundedRectPath(ctx, 14, h - 38, 250, 26, 8);
  ctx.fill();
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '700 10px system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('SHIFT 01', 24, h - 21);
  ctx.fillStyle = 'rgba(148, 163, 184, 0.35)';
  roundedRectPath(ctx, 82, h - 28, 108, 7, 3.5);
  ctx.fill();
  ctx.fillStyle = '#ffd60a';
  roundedRectPath(ctx, 82, h - 28, 76 + Math.sin(t * 1.6) * 12, 7, 3.5);
  ctx.fill();
  ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
  ctx.font = '700 10px system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.fillText('WASD MOVE', w - 196, h - 21);
  ctx.fillStyle = '#ffd60a';
  ctx.fillText('E INTERACT', w - 110, h - 21);
  ctx.restore();

  // Soft fade-in from the boot card
  const fadeIn = 1 - smoothstep(0, 0.4, t);
  if (fadeIn > 0) {
    ctx.fillStyle = `rgba(3, 7, 18, ${fadeIn})`;
    ctx.fillRect(0, 0, w, h);
  }
  // Tiny "LIVE" recording chip bottom-right, sells the meta inception
  ctx.fillStyle = 'rgba(248, 113, 113, 0.9)';
  ctx.beginPath();
  ctx.arc(w - 78, 26, 3.5 + Math.sin(t * 5) * 0.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 10px system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('LIVE GAMEPLAY', w - 68, 30);

  drawGlassVignette(ctx, w, h);
}

function drawGlassVignette(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  // Glass glare sweep
  ctx.save();
  const glare = ctx.createLinearGradient(0, 0, w, h);
  glare.addColorStop(0, 'rgba(255, 255, 255, 0.1)');
  glare.addColorStop(0.18, 'rgba(255, 255, 255, 0.02)');
  glare.addColorStop(0.5, 'rgba(255, 255, 255, 0)');
  glare.addColorStop(1, 'rgba(255, 255, 255, 0.05)');
  ctx.fillStyle = glare;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(w * 0.165, 0);
  ctx.lineTo(w * 0.27, 0);
  ctx.lineTo(w * 0.06, h);
  ctx.lineTo(-w * 0.045, h);
  ctx.closePath();
  ctx.stroke();
  ctx.restore();

  // Subtle scanlines
  ctx.save();
  ctx.globalAlpha = 0.06;
  ctx.fillStyle = '#000';
  for (let y = 0; y < h; y += 4) {
    ctx.fillRect(0, y, w, 1);
  }
  ctx.restore();

  // Vignette
  const vig = ctx.createRadialGradient(w / 2, h / 2, h * 0.35, w / 2, h / 2, w * 0.72);
  vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vig.addColorStop(1, 'rgba(0, 0, 0, 0.38)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);
}

function createExtrudedPlateGeometry(shape: THREE.Shape, depth: number): THREE.ExtrudeGeometry {
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: false,
    curveSegments: 8,
  });
  geo.translate(0, 0, -depth / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Living-room TV + PS5 + DualSense + couch beer set, plus the animated TV screen
 * that shows Kfir playing "THE LAST SHIFT" once the PS5 is powered on.
 */
export class HomeEntertainment extends THREE.Group {
  readonly tvUnit: THREE.Group;
  readonly tvScreen: THREE.Mesh;
  readonly ps5: THREE.Group;
  readonly ps5LedMaterial: THREE.MeshStandardMaterial;
  readonly controller: THREE.Group;
  readonly beer: THREE.Group;

  private readonly screenMaterial: THREE.MeshBasicMaterial;
  private readonly controllerLightMaterial: THREE.MeshStandardMaterial;
  private readonly tvGlowLight: THREE.PointLight;
  private readonly ps5GlowLight: THREE.PointLight;
  private readonly screenCanvas: HTMLCanvasElement | null = null;
  private readonly screenContext: CanvasRenderingContext2D | null = null;
  private readonly screenTexture: THREE.CanvasTexture | null = null;

  private powered = false;
  private powerElapsed = 0;
  private screenState: TvScreenState = 'off';
  private drawAccumulator = 0;
  private readonly ledColor = new THREE.Color(LED_BLUE);
  private readonly tmpColor = new THREE.Color();

  constructor(palette: MaterialPalette) {
    super();
    this.name = 'home-entertainment';

    const whitePlastic = new THREE.MeshStandardMaterial({
      color: 0xf3f6fb,
      roughness: 0.38,
      metalness: 0.04,
      flatShading: true,
    });
    const ps5White = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      roughness: 0.3,
      metalness: 0.05,
      flatShading: true,
    });
    const darkPlastic = new THREE.MeshStandardMaterial({
      color: 0x11151d,
      roughness: 0.5,
      metalness: 0.22,
      flatShading: true,
    });
    const cabinetMat = new THREE.MeshStandardMaterial({
      color: 0x3a2a20,
      roughness: 0.72,
      metalness: 0.04,
      flatShading: true,
    });
    const cabinetDoorMat = new THREE.MeshStandardMaterial({
      color: 0xe9e2d6,
      roughness: 0.68,
      flatShading: true,
    });

    // --- TV + media console unit (screen faces the sofa, angled slightly toward the room) ---
    this.tvUnit = new THREE.Group();
    this.tvUnit.name = 'home-tv-unit';
    this.tvUnit.position.copy(HOME_ENTERTAINMENT_ANCHORS.tvUnit);
    this.tvUnit.rotation.y = HOME_ENTERTAINMENT_ANCHORS.tvUnitYaw;
    this.add(this.tvUnit);

    const cabinet = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.44, 0.5), cabinetMat);
    cabinet.name = 'home-tv-console';
    cabinet.position.y = 0.24;
    cabinet.castShadow = true;
    cabinet.receiveShadow = true;
    this.tvUnit.add(cabinet);

    for (const dx of [-0.68, 0, 0.68]) {
      const door = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.34, 0.025), cabinetDoorMat);
      door.position.set(dx, 0.24, 0.262);
      this.tvUnit.add(door);
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.02, 0.025), whitePlastic);
      handle.position.set(dx, 0.24, 0.285);
      this.tvUnit.add(handle);
    }
    // Low plinth shadow line
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.03, 0.42), darkPlastic);
    plinth.position.y = 0.015;
    this.tvUnit.add(plinth);

    // TV stand neck + foot
    const tvNeck = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.22, 0.08), darkPlastic);
    tvNeck.position.set(0.14, 0.55, 0.0);
    this.tvUnit.add(tvNeck);
    const tvFoot = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.025, 0.22), darkPlastic);
    tvFoot.position.set(0.14, 0.472, 0.0);
    this.tvUnit.add(tvFoot);

    // TV bezel body
    const tvBody = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.83, 0.055), darkPlastic);
    tvBody.name = 'home-tv';
    tvBody.position.set(0.14, 1.1, 0.0);
    tvBody.castShadow = true;
    this.tvUnit.add(tvBody);
    const tvTrim = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.77, 0.02), new THREE.MeshStandardMaterial({
      color: 0x05070c,
      roughness: 0.32,
      metalness: 0.3,
    }));
    tvTrim.position.set(0.14, 1.1, 0.027);
    this.tvUnit.add(tvTrim);

    // TV screen plane (animated canvas texture in browsers, dark panel in Node)
    this.screenMaterial = new THREE.MeshBasicMaterial({
      color: 0x080d18,
      toneMapped: false,
    });
    this.tvScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(TV_SCREEN_WIDTH, TV_SCREEN_HEIGHT),
      this.screenMaterial,
    );
    this.tvScreen.name = 'home-tv-screen';
    this.tvScreen.position.copy(TV_SCREEN_LOCAL);
    this.tvUnit.add(this.tvScreen);

    // Tiny standby LED on the TV bezel
    const tvStandbyMat = new THREE.MeshStandardMaterial({
      color: 0x1f2937,
      emissive: 0xef4444,
      emissiveIntensity: 0.55,
      roughness: 0.3,
    });
    const tvStandby = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.012, 0.012), tvStandbyMat);
    tvStandby.position.set(0.69, 0.705, 0.035);
    tvStandby.name = 'home-tv-standby-led';
    this.tvUnit.add(tvStandby);

    // --- PS5 console: white curved side plates + black core + power LED strip ---
    this.ps5 = new THREE.Group();
    this.ps5.name = 'home-ps5';
    this.ps5.position.copy(PS5_LOCAL);
    this.tvUnit.add(this.ps5);

    const ps5Base = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.115, 0.018, 16), darkPlastic);
    ps5Base.position.y = 0.009;
    this.ps5.add(ps5Base);

    const ps5Core = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.4, 0.23), darkPlastic);
    ps5Core.name = 'home-ps5-core';
    ps5Core.position.y = 0.215;
    ps5Core.castShadow = true;
    this.ps5.add(ps5Core);

    // Curved white side plate silhouette (truncated at the top/bottom like the real console)
    const makePlateShape = (): THREE.Shape => {
      const shape = new THREE.Shape();
      shape.moveTo(0.0, -0.2);
      shape.quadraticCurveTo(0.035, -0.215, 0.06, -0.185);
      shape.quadraticCurveTo(0.095, -0.08, 0.082, 0.03);
      shape.quadraticCurveTo(0.07, 0.15, 0.045, 0.2);
      shape.lineTo(0.03, 0.2);
      shape.quadraticCurveTo(0.05, 0.09, 0.04, -0.01);
      shape.quadraticCurveTo(0.03, -0.13, 0.0, -0.2);
      shape.closePath();
      return shape;
    };
    const plateGeo = createExtrudedPlateGeometry(makePlateShape(), 0.25);
    const rightPlate = new THREE.Mesh(plateGeo, ps5White);
    rightPlate.name = 'home-ps5-plate-right';
    rightPlate.position.set(0.056, 0.215, 0);
    rightPlate.rotation.y = -0.14;
    rightPlate.castShadow = true;
    const leftPlate = new THREE.Mesh(plateGeo, ps5White);
    leftPlate.name = 'home-ps5-plate-left';
    leftPlate.scale.x = -1;
    leftPlate.position.set(-0.056, 0.215, 0);
    leftPlate.rotation.y = 0.14;
    leftPlate.castShadow = true;
    this.ps5.add(rightPlate, leftPlate);

    // LED strip on the black core front
    this.ps5LedMaterial = new THREE.MeshStandardMaterial({
      color: 0x111a2b,
      emissive: LED_BLUE.clone(),
      emissiveIntensity: 0,
      roughness: 0.3,
      metalness: 0.1,
    });
    const led = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.31, 0.012), this.ps5LedMaterial);
    led.name = 'home-ps5-led';
    led.position.set(0, 0.215, 0.12);
    this.ps5.add(led);
    for (const side of [-1, 1]) {
      const sideStrip = new THREE.Mesh(new THREE.BoxGeometry(0.007, 0.24, 0.01), this.ps5LedMaterial);
      sideStrip.position.set(side * 0.064, 0.215, 0.108);
      this.ps5.add(sideStrip);
    }
    // Tiny dark PS badge on the front of the core
    const psBadge = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.016, 0.012), whitePlastic);
    psBadge.position.set(0, 0.058, 0.121);
    this.ps5.add(psBadge);

    // --- Controller + beer props (world-space children, moved by the ending) ---
    this.controller = this.buildDualSense(whitePlastic, darkPlastic);
    this.controller.position.copy(HOME_ENTERTAINMENT_ANCHORS.controllerTable);
    this.controller.rotation.y = HOME_ENTERTAINMENT_ANCHORS.controllerTableYaw;
    this.add(this.controller);
    this.controllerLightMaterial = this.controller.userData
      .lightMaterial as THREE.MeshStandardMaterial;

    this.beer = this.buildBeer();
    this.beer.position.copy(HOME_ENTERTAINMENT_ANCHORS.beerTable);
    this.add(this.beer);

    // --- Practical lights that wake up with the TV / PS5 ---
    this.tvGlowLight = new THREE.PointLight(0x7cc4ff, 0, 7, 1.4);
    this.tvGlowLight.position.set(0.14, 1.18, 0.75);
    this.tvUnit.add(this.tvGlowLight);

    this.ps5GlowLight = new THREE.PointLight(0x66a8ff, 0, 4.5, 1.5);
    this.ps5GlowLight.position.set(-0.62, 0.9, 0.55);
    this.tvUnit.add(this.ps5GlowLight);

    // Use palette accents for small trim details so the set blends with the world palette
    void palette;

    // --- Browser-only animated TV canvas texture ---
    let canvas: HTMLCanvasElement | null = null;
    let ctx: CanvasRenderingContext2D | null = null;
    let texture: THREE.CanvasTexture | null = null;
    if (typeof document !== 'undefined') {
      canvas = document.createElement('canvas');
      canvas.width = TV_CANVAS_WIDTH;
      canvas.height = TV_CANVAS_HEIGHT;
      ctx = canvas.getContext('2d');
      if (ctx) {
        texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.minFilter = THREE.LinearFilter;
        texture.magFilter = THREE.LinearFilter;
        texture.generateMipmaps = false;
        this.screenMaterial.map = texture;
        this.screenMaterial.color.set(0xffffff);
        this.screenMaterial.needsUpdate = true;
      } else {
        canvas = null;
      }
    }
    this.screenCanvas = canvas;
    this.screenContext = ctx;
    this.screenTexture = texture;
    this.drawScreen();
  }

  private buildDualSense(
    whitePlastic: THREE.MeshStandardMaterial,
    darkPlastic: THREE.MeshStandardMaterial,
  ): THREE.Group {
    const controller = new THREE.Group();
    controller.name = 'home-dualsense';

    // White shell body
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.195, 0.036, 0.086), whitePlastic);
    body.position.set(0, 0, 0.012);
    body.castShadow = true;
    controller.add(body);

    // Two rounded grips
    const gripGeo = new THREE.CapsuleGeometry(0.029, 0.07, 5, 8);
    for (const side of [-1, 1]) {
      const grip = new THREE.Mesh(gripGeo, whitePlastic);
      grip.rotation.x = Math.PI / 2;
      grip.rotation.z = side * 0.2;
      grip.position.set(side * 0.078, -0.008, 0.062);
      grip.castShadow = true;
      controller.add(grip);
      // Dark inner grip cut-out accent
      const gripInner = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.012, 0.06), darkPlastic);
      gripInner.position.set(side * 0.064, 0.014, 0.06);
      controller.add(gripInner);
    }

    // Black center shell + touchpad
    const center = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.014, 0.088), darkPlastic);
    center.position.set(0, 0.018, 0.008);
    controller.add(center);
    const touchpad = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.008, 0.042), darkPlastic);
    touchpad.position.set(0, 0.028, 0.002);
    controller.add(touchpad);

    // Light bar strips around the touchpad
    const lightMaterial = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      emissive: 0x38bdf8,
      emissiveIntensity: 0,
      roughness: 0.3,
    });
    controller.userData.lightMaterial = lightMaterial;
    for (const side of [-1, 1]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.012, 0.05), lightMaterial);
      strip.name = side < 0 ? 'home-dualsense-light-left' : 'home-dualsense-light-right';
      strip.position.set(side * 0.034, 0.026, 0.01);
      controller.add(strip);
    }

    // Thumbsticks
    const stickGeo = new THREE.CylinderGeometry(0.015, 0.018, 0.018, 12);
    for (const side of [-1, 1]) {
      const stick = new THREE.Mesh(stickGeo, darkPlastic);
      stick.position.set(side * 0.037, 0.03, 0.05);
      controller.add(stick);
    }

    // D-pad (left) and face buttons (right)
    const dpadH = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.008, 0.011), darkPlastic);
    dpadH.position.set(-0.064, 0.024, 0.052);
    const dpadV = new THREE.Mesh(new THREE.BoxGeometry(0.011, 0.008, 0.034), darkPlastic);
    dpadV.position.set(-0.064, 0.024, 0.052);
    controller.add(dpadH, dpadV);
    const faceGeo = new THREE.SphereGeometry(0.0085, 8, 6);
    const faceOffsets: Array<[number, number]> = [
      [0, 0.014],
      [0, -0.014],
      [0.014, 0],
      [-0.014, 0],
    ];
    for (const [dx, dz] of faceOffsets) {
      const btn = new THREE.Mesh(faceGeo, darkPlastic);
      btn.position.set(0.064 + dx, 0.024, 0.052 + dz);
      controller.add(btn);
    }
    // PS home button
    const home = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.01, 0.01), lightMaterial);
    home.position.set(0, 0.03, 0.058);
    controller.add(home);

    return controller;
  }

  private buildBeer(): THREE.Group {
    // The couch beer is the beer Kfir took from the Floor 3 staff fridge
    // before driving home (mission-09 objective).
    const rig = createBeerModel('stella-artois');
    const beer = rig.group;
    beer.name = 'home-couch-beer';
    beer.userData.variant = 'stella-artois';
    // ~0.33m tall: a normal beer bottle in hand, not a miniature
    // (0.42 read tiny on the couch). Same scale as the bag bottle.
    beer.scale.setScalar(0.62);
    for (const sparkle of rig.sparkles) sparkle.visible = false;

    // Readable generic beer label plate on the bottle front.
    let labelAdded = false;
    if (typeof document !== 'undefined') {
      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 128;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#fef9ec';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = '#b91c1c';
        ctx.fillRect(0, 44, canvas.width, 40);
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.font = 'bold 30px sans-serif';
        ctx.fillText('בירה', canvas.width / 2, 68);
        ctx.font = 'bold 24px sans-serif';
        ctx.fillText('BEER', canvas.width / 2, 108);
        const tex = new THREE.CanvasTexture(canvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        const plate = new THREE.Mesh(
          new THREE.PlaneGeometry(0.13, 0.065),
          new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5 }),
        );
        plate.name = 'home-couch-beer-label';
        plate.position.set(0, 0.14, 0.09);
        beer.add(plate);
        labelAdded = true;
      }
    }
    if (!labelAdded) {
      const plate = new THREE.Mesh(
        new THREE.PlaneGeometry(0.13, 0.065),
        new THREE.MeshStandardMaterial({ color: 0xfef9ec, roughness: 0.5 }),
      );
      plate.name = 'home-couch-beer-label';
      plate.position.set(0, 0.14, 0.09);
      beer.add(plate);
    }

    return beer;
  }

  powerOn(): void {
    if (this.powered) return;
    this.powered = true;
    this.powerElapsed = 0;
    this.screenState = 'boot';
    this.drawAccumulator = 0;
    this.drawScreen();
  }

  reset(): void {
    this.powered = false;
    this.powerElapsed = 0;
    this.drawAccumulator = 0;
    this.screenState = 'off';
    this.ledColor.copy(LED_BLUE);
    this.ps5LedMaterial.emissive.copy(LED_BLUE);
    this.ps5LedMaterial.emissiveIntensity = 0;
    this.tvGlowLight.intensity = 0;
    this.ps5GlowLight.intensity = 0;
    this.controllerLightMaterial.emissiveIntensity = 0;

    this.controller.position.copy(HOME_ENTERTAINMENT_ANCHORS.controllerTable);
    this.controller.rotation.set(0, HOME_ENTERTAINMENT_ANCHORS.controllerTableYaw, 0);
    this.controller.scale.setScalar(1);
    this.beer.position.copy(HOME_ENTERTAINMENT_ANCHORS.beerTable);
    this.beer.rotation.set(0, 0, 0);
    this.drawScreen();
  }

  update(dt: number): void {
    if (!this.powered) return;
    this.powerElapsed += dt;

    const powerT = smoothstep(0, 1, clamp01(this.powerElapsed / PS5_LED_POWER_DURATION));
    this.ledColor.copy(LED_BLUE).lerp(LED_WHITE, powerT);
    this.ps5LedMaterial.emissive.copy(this.ledColor);
    this.ps5LedMaterial.emissiveIntensity = 2.6 + 1.2 * Math.min(1, this.powerElapsed / 0.2);
    this.ps5GlowLight.color.copy(this.ledColor);
    this.ps5GlowLight.intensity = 1.1 + 1.9 * powerT;

    const wake = Math.min(1, this.powerElapsed / 0.25);
    this.tvGlowLight.intensity = 3.4 * wake * (0.9 + 0.1 * Math.sin(this.powerElapsed * 2.4));
    this.controllerLightMaterial.emissiveIntensity =
      1.6 + 0.55 * Math.sin(this.powerElapsed * 4.2);

    const nextState: TvScreenState =
      this.powerElapsed < TV_BOOT_DURATION ? 'boot' : 'game';
    if (nextState !== this.screenState) {
      this.screenState = nextState;
      this.drawAccumulator = 1;
    }

    this.drawAccumulator += dt;
    if (this.drawAccumulator >= 1 / 30) {
      this.drawAccumulator = 0;
      this.drawScreen();
    }
  }

  private drawScreen(): void {
    const ctx = this.screenContext;
    if (!ctx) return;
    const w = TV_CANVAS_WIDTH;
    const h = TV_CANVAS_HEIGHT;
    if (this.screenState === 'off') {
      drawTvOffScreen(ctx, w, h);
    } else if (this.screenState === 'boot') {
      drawTvBootScreen(ctx, w, h, this.powerElapsed);
    } else {
      drawTvGameplayScreen(ctx, w, h, this.powerElapsed - TV_BOOT_DURATION);
    }
    if (this.screenTexture) this.screenTexture.needsUpdate = true;
  }

  getScreenState(): TvScreenState {
    return this.screenState;
  }

  isPoweredOn(): boolean {
    return this.powered;
  }

  getPowerElapsed(): number {
    return this.powerElapsed;
  }

  getLedColorHex(): number {
    return this.ledColor.getHex();
  }

  getLedIntensity(): number {
    return this.ps5LedMaterial.emissiveIntensity;
  }

  getTvGlowIntensity(): number {
    return this.tvGlowLight.intensity;
  }

  getPs5GlowIntensity(): number {
    return this.ps5GlowLight.intensity;
  }

  getControllerLightIntensity(): number {
    return this.controllerLightMaterial.emissiveIntensity;
  }

  getScreenTexture(): THREE.CanvasTexture | null {
    return this.screenTexture;
  }

  getScreenCanvas(): HTMLCanvasElement | null {
    return this.screenCanvas;
  }

  /** World-space position of the TV screen centre (for cinematic camera framing). */
  getTvScreenWorldPosition(target = new THREE.Vector3()): THREE.Vector3 {
    this.updateWorldMatrix(true, false);
    return this.tvScreen.getWorldPosition(target);
  }

  /** World-space position of the PS5 console (for the power-up insert shot). */
  getPs5WorldPosition(target = new THREE.Vector3()): THREE.Vector3 {
    this.updateWorldMatrix(true, false);
    return this.ps5.getWorldPosition(target);
  }

  /** Interior color used only for debug/test readouts. */
  getDebugLedColor(): number {
    this.tmpColor.copy(this.ledColor);
    return this.tmpColor.getHex();
  }
}

/** Finds the HomeEntertainment rig inside a world root (returns null if absent). */
export function getHomeEntertainment(root: THREE.Object3D): HomeEntertainment | null {
  const node = root.getObjectByName('home-entertainment');
  return node instanceof HomeEntertainment ? node : null;
}
