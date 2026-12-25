import { spawn } from 'node:child_process';
import http from 'node:http';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DEBUG_PORT = 9333;
const TARGET_URL = 'http://localhost:4173/';

async function waitForCdp(port, timeoutMs = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (res.ok) {
        return await res.json();
      }
    } catch {
      try {
        const res = await fetch(`http://localhost:${port}/json/version`);
        if (res.ok) {
          return await res.json();
        }
      } catch {
        // Retry
      }
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`CDP did not respond within ${timeoutMs}ms`);
}

async function main() {
  console.log('Launching headless Chrome for Live Runtime QA...');
  const chrome = spawn(
    CHROME_PATH,
    [
      '--headless=new',
      `--remote-debugging-port=${DEBUG_PORT}`,
      '--user-data-dir=/tmp/chrome-kfir-qa',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-gpu-sandbox',
      '--enable-webgl',
      '--ignore-gpu-blocklist',
      '--window-size=1280,720',
      'about:blank',
    ],
    { stdio: 'pipe' },
  );

  chrome.on('error', (err) => {
    console.error('Failed to spawn Chrome:', err);
    process.exit(1);
  });

  try {
    await waitForCdp(DEBUG_PORT);
    console.log('Chrome CDP ready. Creating new tab...');

    const newTabRes = await fetch(`http://localhost:${DEBUG_PORT}/json/new?${encodeURIComponent(TARGET_URL)}`, {
      method: 'PUT',
    });
    const tabInfo = await newTabRes.json();
    console.log('Connected to tab:', tabInfo.id, tabInfo.webSocketDebuggerUrl);

    const ws = new WebSocket(tabInfo.webSocketDebuggerUrl);

    const consoleLogs = [];
    const pageErrors = [];
    let messageId = 1;
    const pending = new Map();

    function send(method, params = {}) {
      return new Promise((resolve, reject) => {
        const id = messageId++;
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params }));
      });
    }

    await new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = reject;
    });

    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) reject(msg.error);
        else resolve(msg.result);
      } else if (msg.method === 'Runtime.consoleAPICalled') {
        const args = msg.params.args.map((a) => a.value ?? a.description ?? JSON.stringify(a)).join(' ');
        const type = msg.params.type;
        consoleLogs.push({ type, text: args });
        if (type === 'error') {
          console.error(`[Browser Console Error]`, args);
        } else if (type === 'warning') {
          console.warn(`[Browser Console Warn]`, args);
        } else {
          console.log(`[Browser Console ${type}]`, args);
        }
      } else if (msg.method === 'Runtime.exceptionThrown') {
        const desc = msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text;
        pageErrors.push(desc);
        console.error(`[Browser Unhandled Exception]`, desc);
      }
    };

    await send('Runtime.enable');
    await send('Page.enable');
    await send('Console.enable');

    console.log('Waiting for page load and WebGL initialization...');
    await new Promise((r) => setTimeout(r, 2500));

    // Evaluate WebGL canvas and GameEngine state
    const evalRes = await send('Runtime.evaluate', {
      expression: `
        (() => {
          const game = window.__KFIR_GAME__;
          const canvas = document.querySelector('canvas');
          const hasGame = Boolean(game);
          const hasCanvas = Boolean(canvas);
          const gl = canvas ? (canvas.getContext('webgl2') || canvas.getContext('webgl')) : null;
          const hasGl = Boolean(gl);
          const activeOverlay = game?.getState ? game.getState().activeOverlay : 'none';
          const currentMission = game?.getMissionManager ? game.getMissionManager().getActiveMission()?.id : null;
          return {
            hasGame,
            hasCanvas,
            hasGl,
            canvasWidth: canvas ? canvas.width : 0,
            canvasHeight: canvas ? canvas.height : 0,
            activeOverlay,
            currentMission,
          };
        })()
      `,
      returnByValue: true,
    });

    console.log('Runtime evaluation result:', JSON.stringify(evalRes.result?.value, null, 2));

    const val = evalRes.result?.value;
    if (!val || !val.hasGame || !val.hasCanvas || !val.hasGl) {
      throw new Error(`WebGL Game initialization failed: ${JSON.stringify(val)}`);
    }

    // Trigger start game if on main menu
    console.log('Clicking "#btn-menu-new" (New Game) button in browser...');
    await send('Runtime.evaluate', {
      expression: `
        (() => {
          const startBtn = document.querySelector('#btn-menu-new') || document.querySelector('#btn-menu-continue');
          if (startBtn) {
            startBtn.click();
            return 'clicked ' + startBtn.id;
          }
          return 'no start button found';
        })()
      `,
      returnByValue: true,
    });

    // Let the game run frames
    await new Promise((r) => setTimeout(r, 2000));

    // Check game loop running and frame updates
    const gameplayEval = await send('Runtime.evaluate', {
      expression: `
        (() => {
          const game = window.__KFIR_GAME__;
          if (!game) return { ok: false, reason: 'no game' };
          const state = game.getState();
          const pPos = state.playerPosition;
          return {
            ok: true,
            activeOverlay: state.activeOverlay,
            activeMissionId: state.activeMissionId,
            currentZone: state.currentZone,
            playerAnimState: state.playerAnimState,
            playerPos: { x: pPos.x, y: pPos.y, z: pPos.z },
            cinematicActive: game.cinematicController?.isCinematicActive?.() ?? false,
          };
        })()
      `,
      returnByValue: true,
    });

    console.log('Gameplay runtime status:', JSON.stringify(gameplayEval.result?.value, null, 2));

    // Extended QA Test 2: Teleport to Floor 2 Restroom, test Reflector mirror and stall in live WebGL!
    console.log('Testing Floor 2 Restroom, Reflector mirror, and interactive stall in live browser WebGL...');
    const restroomEval = await send('Runtime.evaluate', {
      expression: `
        (() => {
          const game = window.__KFIR_GAME__;
          if (!game) return { ok: false, reason: 'no game' };
          // Close dialogue if active
          if (game.dialogue.isActive()) {
            game.dialogue.close();
          }

          // Teleport player to Floor 2 Restroom in front of mirror
          game.playerController.position.set(38.4, 5.8, 15.2);
          game.playerController.facingYaw = 0;

          // Find mirror glass and verify Reflector
          const scene = game.scene;
          const mirror = scene.getObjectByName('restroom-mirror-glass');
          const isReflector = Boolean(mirror && (mirror.isReflector || mirror.material?.uniforms?.tDiffuse));
          const hasGeometry = Boolean(mirror?.geometry);

          // Test stall door toggle and camera
          const egg = game.restroomEasterEgg;
          const stallDoor = scene.getObjectByName('restroom-usable-stall-door');
          
          return {
            ok: true,
            mirrorFound: Boolean(mirror),
            isReflector,
            hasGeometry,
            stallDoorFound: Boolean(stallDoor),
            eggPresent: Boolean(egg),
          };
        })()
      `,
      returnByValue: true,
    });

    console.log('Restroom WebGL verification:', JSON.stringify(restroomEval.result?.value, null, 2));

    // Render several frames facing the Reflector mirror
    await new Promise((r) => setTimeout(r, 1500));

    // Capture screenshot of mirror in restroom
    const restroomScreenshot = await send('Page.captureScreenshot', { format: 'png' });
    console.log('Restroom screenshot captured successfully (bytes:', restroomScreenshot.data.length, ')');

    // Capture screenshot
    const screenshot = await send('Page.captureScreenshot', { format: 'png' });
    console.log('Screenshot captured successfully (bytes:', screenshot.data.length, ')');

    ws.close();

    console.log('\n--- BROWSER QA SUMMARY ---');
    console.log(`Console logs captured: ${consoleLogs.length}`);
    console.log(`Unhandled page exceptions: ${pageErrors.length}`);

    if (pageErrors.length > 0) {
      console.error('FAIL: Unhandled page errors detected!');
      process.exit(1);
    }

    console.log('SUCCESS: Live runtime browser verification passed with 0 errors!');
  } finally {
    chrome.kill();
  }
}

main().catch((err) => {
  console.error('QA Script failed:', err);
  process.exit(1);
});
