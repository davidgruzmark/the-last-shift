import * as THREE from 'three';
import type { KfirRig } from '../assets/characters/KfirModel';
import { i18n } from '../i18n/LocalizationManager';
import type { DialogueManager } from '../npcs/DialogueManager';
import type { PhoneManager } from '../ui/PhoneManager';
import { CALL_SCENARIOS } from '../ui/PhoneManager';
import type { EndingUI } from '../ui/EndingUI';
import { WORLD_ANCHORS } from '../world/WorldAnchors';

export type EndingPhase =
  | 'idle'
  | 'arrive'
  | 'door'
  | 'dialogue'
  | 'keys'
  | 'kitchen'
  | 'sit'
  | 'pullback'
  | 'complete'
  | 'call'
  | 'hangup'
  | 'end'
  | 'done';

export interface EndingCameraPose {
  position: THREE.Vector3;
  lookAt: THREE.Vector3;
}

export interface HomeSweetHomeEndingDeps {
  worldRoot: THREE.Object3D;
  kfirRig: KfirRig;
  dialogue: DialogueManager;
  phone: PhoneManager;
  endingUI: EndingUI;
  onFinished: () => void;
}

/**
 * In-engine HOME SWEET HOME cinematic: door, dialogue, kitchen beat, complete cards,
 * IKEA Security call, then THE END.
 */
export class HomeSweetHomeEnding {
  private readonly deps: HomeSweetHomeEndingDeps;
  private phase: EndingPhase = 'idle';
  private elapsed = 0;
  private dialogueStarted = false;
  private callStarted = false;
  private finished = false;
  private readonly cameraPos = new THREE.Vector3();
  private readonly cameraLook = new THREE.Vector3();

  constructor(deps: HomeSweetHomeEndingDeps) {
    this.deps = deps;
  }

  isActive(): boolean {
    return this.phase !== 'idle' && this.phase !== 'done';
  }

  getPhase(): EndingPhase {
    return this.phase;
  }

  getCameraPose(): EndingCameraPose {
    return { position: this.cameraPos.clone(), lookAt: this.cameraLook.clone() };
  }

  start(): void {
    if (this.isActive()) return;
    this.phase = 'arrive';
    this.elapsed = 0;
    this.dialogueStarted = false;
    this.callStarted = false;
    this.finished = false;
    this.deps.endingUI.hide();
    this.placeKfir(WORLD_ANCHORS.home.frontDoor.position, 0);
    this.restoreStandingPose();
    this.setDoorOpen(false);
    this.setKitchenLit(false);
    this.setShiranPosition(WORLD_ANCHORS.home.shiran.position, Math.PI);
    this.frameCamera(
      new THREE.Vector3(50.5, 2.4, 94.6),
      new THREE.Vector3(50.5, 1.3, 100.4),
    );
  }

  update(dt: number): void {
    if (!this.isActive()) return;
    this.elapsed += dt;

    if (this.phase === 'arrive' && this.elapsed >= 1.1) {
      this.enterPhase('door');
    } else if (this.phase === 'door') {
      const t = Math.min(1, this.elapsed / 1.2);
      this.setDoorOpen(t > 0.15);
      this.setShiranPosition(
        new THREE.Vector3(
          THREE.MathUtils.lerp(48.55, 50.5, t),
          0,
          THREE.MathUtils.lerp(102.35, 100.18, t),
        ),
        Math.PI,
      );
      this.placeKfir(new THREE.Vector3(49.82, 0, 98.85), 0.47);
      this.frameCamera(
        new THREE.Vector3(51.45, 1.86, 96.45),
        new THREE.Vector3(50.22, 1.38, 99.85),
      );
      if (this.elapsed >= 1.3) this.enterPhase('dialogue');
    } else if (this.phase === 'dialogue') {
      this.setShiranPosition(new THREE.Vector3(50.5, 0, 100.18), Math.PI);
      this.placeKfir(new THREE.Vector3(49.82, 0, 98.85), 0.47);
      this.restoreStandingPose();
      this.frameCamera(
        new THREE.Vector3(51.45, 1.86, 96.45),
        new THREE.Vector3(50.22, 1.38, 99.85),
      );
      if (!this.dialogueStarted) {
        this.dialogueStarted = true;
        this.deps.dialogue.start(i18n.t('speaker.SHIRAN'), [
          {
            speaker: 'SHIRAN',
            speakerKey: 'speaker.SHIRAN',
            text: i18n.t('ending.shiran.1'),
            textKey: 'ending.shiran.1',
          },
          {
            speaker: 'KFIR',
            speakerKey: 'speaker.KFIR',
            text: i18n.t('ending.kfir.1'),
            textKey: 'ending.kfir.1',
          },
        ]);
      }
      if (this.deps.dialogue.isActive() && this.elapsed >= 2.2) {
        this.deps.dialogue.advance();
        this.elapsed = 0.35;
      }
      if (!this.deps.dialogue.isActive() && this.elapsed > 0.4) {
        this.enterPhase('keys');
      }
    } else if (this.phase === 'keys') {
      this.setDoorOpen(false);
      // Stand south of the table so Kfir is not inside the keys mesh.
      this.placeKfir(new THREE.Vector3(52.85, 0, 101.72), 0);
      this.dropKeysAndWatch();
      this.frameCamera(
        new THREE.Vector3(54.35, 1.92, 100.85),
        new THREE.Vector3(52.85, 0.95, 102.35),
      );
      if (this.elapsed >= 1.4) this.enterPhase('kitchen');
    } else if (this.phase === 'kitchen') {
      const t = Math.min(1, this.elapsed / 2.2);
      this.placeKfir(
        new THREE.Vector3(
          THREE.MathUtils.lerp(52.85, 53.05, t),
          0,
          THREE.MathUtils.lerp(101.72, 105.15, t),
        ),
        Math.PI / 2,
      );
      if (t > 0.45) this.setKitchenLit(true);
      if (t > 0.7) this.placeSteakAndBeer();
      this.frameCamera(
        new THREE.Vector3(51.4, 2.05, 104.2),
        new THREE.Vector3(53.6, 1.15, 105.2),
      );
      if (this.elapsed >= 2.4) this.enterPhase('sit');
    } else if (this.phase === 'sit') {
      this.applySeatedBeat();
      this.frameCamera(
        new THREE.Vector3(50.4, 1.85, 103.2),
        new THREE.Vector3(47.9, 1.05, 105.15),
      );
      if (this.elapsed >= 1.6) this.enterPhase('pullback');
    } else if (this.phase === 'pullback') {
      const t = Math.min(1, this.elapsed / 1.6);
      this.setDoorOpen(false);
      this.applySeatedBeat();
      // Start far enough outside that the facade, not the door slab, fills the shot.
      this.frameCamera(
        new THREE.Vector3(
          THREE.MathUtils.lerp(50.5, 50.5, t),
          THREE.MathUtils.lerp(2.45, 2.85, t),
          THREE.MathUtils.lerp(93.4, 88.8, t),
        ),
        new THREE.Vector3(50.5, 1.6, 100.2),
      );
      if (this.elapsed >= 1.7) this.enterPhase('complete');
    } else if (this.phase === 'complete') {
      this.deps.endingUI.showComplete();
      if (this.elapsed >= 2.4) this.enterPhase('call');
    } else if (this.phase === 'call') {
      this.deps.endingUI.showCall();
      if (!this.callStarted) {
        this.callStarted = true;
        this.deps.phone.triggerIncomingCall({
          ...CALL_SCENARIOS.ikea_security,
        });
      }
      this.deps.kfirRig.headGroup.rotation.y = 0.55;
      if (this.elapsed >= 1.8) this.enterPhase('hangup');
    } else if (this.phase === 'hangup') {
      const lookShiran = this.elapsed > 0.7;
      this.deps.kfirRig.headGroup.rotation.y = lookShiran ? -0.7 : 0.55;
      if (this.elapsed > 1.3) {
        if (this.deps.phone.getActiveCall()) this.deps.phone.declineCall();
        if (this.deps.phone.isOpen()) this.deps.phone.closePhone();
      }
      if (this.elapsed >= 2.0) this.enterPhase('end');
    } else if (this.phase === 'end') {
      this.deps.endingUI.showTheEnd();
      if (this.elapsed >= 3.4 && !this.finished) {
        this.finished = true;
        this.deps.onFinished();
      }
    }
  }

  isHoldingTheEnd(): boolean {
    return this.phase === 'end';
  }

  applyHeldPoses(): void {
    if (this.phase === 'sit' || this.phase === 'pullback') {
      this.applySeatedBeat();
    }
  }

  dismiss(): void {
    if (this.phase !== 'end' && this.phase !== 'done') return;
    this.restoreStandingPose();
    this.restoreShiranStandingPose();
    this.deps.endingUI.hide();
    this.phase = 'done';
  }

  skipToEnd(): void {
    if (!this.isActive()) return;
    if (this.deps.dialogue.isActive()) this.deps.dialogue.close();
    if (this.deps.phone.getActiveCall()) this.deps.phone.declineCall();
    if (this.deps.phone.isOpen()) this.deps.phone.closePhone();
    this.enterPhase('end');
    this.deps.endingUI.showTheEnd();
  }

  private enterPhase(phase: EndingPhase): void {
    this.phase = phase;
    this.elapsed = 0;
  }

  private placeKfir(pos: THREE.Vector3, yaw: number): void {
    this.deps.kfirRig.root.position.copy(pos);
    this.deps.kfirRig.root.rotation.y = yaw;
    this.restoreStandingPose();
  }

  private restoreStandingPose(): void {
    this.deps.kfirRig.hips.position.y = 0.78;
    this.deps.kfirRig.leftLeg.rotation.x = 0;
    this.deps.kfirRig.rightLeg.rotation.x = 0;
    this.deps.kfirRig.leftArm.rotation.x = 0;
    this.deps.kfirRig.rightArm.rotation.x = 0;
    this.deps.kfirRig.leftArm.rotation.z = 0;
    this.deps.kfirRig.rightArm.rotation.z = 0;
  }

  private applySeatedBeat(): void {
    // Sofa yaw PI/2: local +Z maps to world +X, so seated characters face +X.
    this.placeKfir(new THREE.Vector3(47.85, 0, 104.72), Math.PI / 2);
    this.applySeatedPose(this.deps.kfirRig);
    this.setShiranPosition(new THREE.Vector3(47.85, 0, 105.58), Math.PI / 2);
    this.applyShiranSeatedPose();
  }

  private applySeatedPose(rig: {
    hips: THREE.Object3D;
    leftLeg: THREE.Object3D;
    rightLeg: THREE.Object3D;
    leftArm: THREE.Object3D;
    rightArm: THREE.Object3D;
  }): void {
    rig.hips.position.y = 0.46;
    rig.leftLeg.rotation.x = -1.2;
    rig.rightLeg.rotation.x = -1.2;
    rig.leftArm.rotation.x = -0.35;
    rig.rightArm.rotation.x = -0.35;
  }

  private applyShiranSeatedPose(): void {
    const hips = this.deps.worldRoot.getObjectByName('npc-shiran-hips');
    const leftLeg = this.deps.worldRoot.getObjectByName('npc-shiran-left-leg');
    const rightLeg = this.deps.worldRoot.getObjectByName('npc-shiran-right-leg');
    const leftArm = this.deps.worldRoot.getObjectByName('npc-shiran-left-arm');
    const rightArm = this.deps.worldRoot.getObjectByName('npc-shiran-right-arm');
    if (!hips || !leftLeg || !rightLeg || !leftArm || !rightArm) return;
    this.applySeatedPose({ hips, leftLeg, rightLeg, leftArm, rightArm });
  }

  private restoreShiranStandingPose(): void {
    const hips = this.deps.worldRoot.getObjectByName('npc-shiran-hips');
    const leftLeg = this.deps.worldRoot.getObjectByName('npc-shiran-left-leg');
    const rightLeg = this.deps.worldRoot.getObjectByName('npc-shiran-right-leg');
    const leftArm = this.deps.worldRoot.getObjectByName('npc-shiran-left-arm');
    const rightArm = this.deps.worldRoot.getObjectByName('npc-shiran-right-arm');
    if (hips) hips.position.y = 0.78;
    if (leftLeg) leftLeg.rotation.x = 0;
    if (rightLeg) rightLeg.rotation.x = 0;
    if (leftArm) leftArm.rotation.x = 0;
    if (rightArm) rightArm.rotation.x = 0;
  }

  private setShiranPosition(pos: THREE.Vector3, yaw: number): void {
    const shiran = this.deps.worldRoot.getObjectByName('npc-shiran');
    if (!shiran) return;
    shiran.position.copy(pos);
    shiran.rotation.y = yaw;
  }

  private setDoorOpen(open: boolean): void {
    const door = this.deps.worldRoot.getObjectByName('home-front-door');
    if (!door) return;
    if (open) {
      // Swing inward along the west jamb, clear of the north wall (z <= 100.28) and both characters.
      door.position.set(49.64, 1.1, 101.08);
      door.rotation.y = Math.PI / 2;
    } else {
      door.position.set(50.5, 1.1, 99.96);
      door.rotation.y = 0;
    }
  }

  private dropKeysAndWatch(): void {
    const keys = this.deps.worldRoot.getObjectByName('home-keys');
    const watch = this.deps.worldRoot.getObjectByName('home-watch');
    keys?.position.set(52.72, 0.78, 102.55);
    watch?.position.set(52.98, 0.78, 102.55);
  }

  private setKitchenLit(lit: boolean): void {
    const pan = this.deps.worldRoot.getObjectByName('home-pan');
    if (!(pan instanceof THREE.Mesh)) return;
    if (!(pan.material instanceof THREE.MeshStandardMaterial) || pan.userData.endingOwnedMat !== true) {
      const src = pan.material;
      pan.material =
        src instanceof THREE.MeshStandardMaterial
          ? src.clone()
          : new THREE.MeshStandardMaterial({ color: 0x394554, flatShading: true });
      pan.userData.endingOwnedMat = true;
    }
    const mat = pan.material as THREE.MeshStandardMaterial;
    mat.emissive = new THREE.Color(lit ? 0xff6a1a : 0x000000);
    mat.emissiveIntensity = lit ? 0.85 : 0;
  }

  private placeSteakAndBeer(): void {
    const steak = this.deps.worldRoot.getObjectByName('home-steak');
    const beer = this.deps.worldRoot.getObjectByName('home-beer');
    steak?.position.set(54.55, 1.12, 104.55);
    beer?.position.set(53.55, 1.13, 105.55);
  }

  private frameCamera(position: THREE.Vector3, lookAt: THREE.Vector3): void {
    this.cameraPos.copy(position);
    this.cameraLook.copy(lookAt);
  }
}
