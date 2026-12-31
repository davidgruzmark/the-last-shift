import { afterEach, describe, expect, it } from 'vitest';
import { createWatchModel, type WatchVisualRarity } from '../src/assets/collectibles/WatchModel';
import { CollectibleManager } from '../src/collectibles/CollectibleManager';
import { WATCH_CATALOG, WatchCollection } from '../src/collectibles/WatchCollection';
import { EventBus, type GameEvents } from '../src/core/EventBus';
import { SLOW_MO_CONFIG, TimeScaleController } from '../src/game/TimeScaleController';
import { i18n } from '../src/i18n/LocalizationManager';

describe('Watch Collection (TAG only; Casio/Omega removed, Rolex hidden) & Slow-Motion', () => {
  afterEach(() => {
    i18n.setLanguage('en');
  });

  it('only the TAG Heuer is obtainable; Casio/Omega are gone and the Rolex is hidden', () => {
    const bus = new EventBus<GameEvents>();
    const cm = new CollectibleManager(bus);
    const watches = new WatchCollection(cm, bus);

    // Catalog keeps TAG (obtainable) + Rolex data (hidden, not obtainable).
    expect(WATCH_CATALOG.map((w) => w.id)).toEqual(['watch-tag-carrera', 'watch-rolex-daytona']);
    expect(WATCH_CATALOG.find((w) => w.id === 'watch-rolex-daytona')?.obtainableInBuild).toBe(false);
    expect(watches.getEntries().map((w) => w.id)).toEqual(['watch-tag-carrera']);
    expect(watches.getProgress()).toEqual({ collected: 0, total: 1 });
    expect(watches.hasLegendaryWatch()).toBe(false);

    // Removed/hidden watches can never be granted or unlocked.
    expect(cm.grantRewardItem('watch-gshock', 'Casio')).toBe(false);
    expect(cm.grantRewardItem('watch-omega-seamaster', 'Omega')).toBe(false);
    expect(cm.grantRewardItem('watch-rolex-daytona', 'Rolex')).toBe(false);
    expect(watches.unlockWatch('watch-gshock')).toBe(false);
    expect(watches.unlockWatch('watch-omega-seamaster')).toBe(false);
    expect(watches.unlockWatch('watch-rolex-daytona')).toBe(false);
    expect(watches.hasWatch('watch-rolex-daytona')).toBe(false);
    expect(watches.hasLegendaryWatch()).toBe(false);
    expect(watches.getProgress()).toEqual({ collected: 0, total: 1 });

    // TAG unlocks cleanly without duplicates and completes the collection.
    expect(watches.unlockWatch('watch-tag-carrera')).toBe(true);
    expect(watches.unlockWatch('watch-tag-carrera')).toBe(false);
    expect(watches.getProgress()).toEqual({ collected: 1, total: 1 });

    // Localized Hebrew watch label
    i18n.setLanguage('he');
    const heEntries = watches.getEntries();
    expect(heEntries).toHaveLength(1);
    expect(heEntries[0].name).toBe('TAG Heuer Carrera Chronograph');
  });

  it('builds the 2 remaining detailed low-poly 3D wristwatches (TAG + hidden Rolex) with cases, dials, crystals, crowns, and straps', () => {
    const rarities: WatchVisualRarity[] = ['Epic', 'Legendary'];
    const childCounts: number[] = [];
    for (const rarity of rarities) {
      const rig = createWatchModel(rarity);
      expect(rig.group.name).toBe(`WatchModel_${rarity}`);
      expect(rig.group.getObjectByName('WatchAssembly')).toBeDefined();
      expect(rig.group.getObjectByName('WatchStrapLoop')).toBeDefined();
      expect(rig.group.getObjectByName('WatchCase')).toBeDefined();
      expect(rig.group.getObjectByName('WatchDial')).toBeDefined();
      expect(rig.group.getObjectByName('WatchCrown')).toBeDefined();
      expect(rig.group.getObjectByName('WatchCrystal')).toBeDefined();
      expect(rig.group.getObjectByName('WatchClasp')).toBeDefined();
      childCounts.push(rig.group.getObjectByName('WatchAssembly')!.children.length);
      expect(rig.sparkles).toHaveLength(4);
    }
    // Verify Gold Rolex Daytona contains 3 Daytona chronograph subdials & physically connected strap links
    const legRig = createWatchModel('Legendary');
    expect(legRig.group.getObjectByName('DaytonaSubdial')).toBeDefined();
    expect(childCounts).toHaveLength(2);

    for (const rarity of rarities) {
      const rig = createWatchModel(rarity);
      const strap = rig.group.getObjectByName('WatchStrapLoop')!;
      const links = strap.children.filter((c) => c.name.startsWith('WatchStrapLink_'));
      expect(links.length).toBeGreaterThanOrEqual(18);
      for (let i = 1; i < links.length; i++) {
        const prev = links[i - 1];
        const curr = links[i];
        const segLen = Number(curr.userData.segmentLength);
        expect(prev.position.distanceTo(curr.position)).toBeLessThan(segLen);
      }
    }
  });

  it('gates 4s Slow-Motion ability behind Legendary Watch and enforces cooldown cleanly', () => {
    const bus = new EventBus<GameEvents>();
    const ctrl = new TimeScaleController(bus);
    const notices: string[] = [];
    bus.on('slowmo:changed', ({ notice }) => {
      if (notice) notices.push(notice);
    });

    // Locked initially
    expect(ctrl.tryActivate()).toBe(false);
    expect(ctrl.isActive()).toBe(false);
    expect(ctrl.getWorldScale()).toBe(1.0);
    expect(notices.at(-1)).toContain('Legendary');

    // Unlock Legendary Watch -> activate slow-mo
    ctrl.setUnlocked(true);
    expect(ctrl.tryActivate()).toBe(true);
    expect(ctrl.isActive()).toBe(true);
    expect(ctrl.getWorldScale()).toBe(SLOW_MO_CONFIG.worldScale);
    expect(ctrl.getPlayerScale()).toBe(SLOW_MO_CONFIG.playerScale);

    // Advances for 4.0 seconds then enters cooldown
    ctrl.update(2.0);
    expect(ctrl.isActive()).toBe(true);
    expect(ctrl.getRemainingSec()).toBeCloseTo(2.0);
    expect(ctrl.tryActivate()).toBe(false);

    ctrl.update(2.0);
    expect(ctrl.isActive()).toBe(false);
    expect(ctrl.getWorldScale()).toBe(1.0);
    expect(ctrl.getPlayerScale()).toBe(1.0);
    expect(ctrl.getCooldownSec()).toBe(SLOW_MO_CONFIG.cooldownSec);

    // Blocked during cooldown
    expect(ctrl.tryActivate()).toBe(false);
    expect(notices.at(-1)).toContain('recharging');

    // Finishes cooldown and allows clean re-activation
    ctrl.update(SLOW_MO_CONFIG.cooldownSec);
    expect(ctrl.getCooldownSec()).toBe(0);
    expect(ctrl.tryActivate()).toBe(true);
    expect(ctrl.isActive()).toBe(true);
  });
});
