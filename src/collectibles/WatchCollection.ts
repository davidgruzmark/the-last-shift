import type { EventBus, GameEvents } from '../core/EventBus';
import { i18n } from '../i18n/LocalizationManager';
import { getCampaignOrdinal } from '../missions/MissionDefinitions';
import type { CollectibleManager } from './CollectibleManager';

export type WatchRarity = 'Epic' | 'Legendary';

export interface WatchDefinition {
  readonly id: string;
  readonly nameKey: string;
  readonly descriptionKey: string;
  readonly sourceKey: string;
  readonly sourceMissionId?: string;
  readonly flavorKey: string;
  readonly rarity: WatchRarity;
  readonly obtainableInBuild: boolean;
  readonly accentColor: string;
  readonly grantsSlowMotion?: boolean;
}

export interface WatchEntry extends WatchDefinition {
  readonly name: string;
  readonly description: string;
  readonly acquisitionSource: string;
  readonly flavorText: string;
  readonly rarityLabel: string;
  readonly collected: boolean;
}

export const WATCH_CATALOG: readonly WatchDefinition[] = [
  {
    id: 'watch-tag-carrera',
    nameKey: 'item.watch-tag-carrera',
    descriptionKey: 'watch.tag-carrera.desc',
    sourceKey: 'watch.tag-carrera.source',
    flavorKey: 'watch.tag-carrera.flavor',
    rarity: 'Epic',
    obtainableInBuild: true,
    accentColor: '#C98A2C',
  },
  {
    // Hidden for now (Part C): data/model kept so the Rolex can return later,
    // but it is not visible, collectible, or counted in progress/achievements.
    id: 'watch-rolex-daytona',
    nameKey: 'item.watch-rolex-daytona',
    descriptionKey: 'watch.rolex-daytona.desc',
    sourceKey: 'watch.rolex-daytona.source',
    flavorKey: 'watch.rolex-daytona.flavor',
    rarity: 'Legendary',
    obtainableInBuild: false,
    accentColor: '#ffda1a',
    grantsSlowMotion: true,
  },
] as const;

/**
 * Watch Collection wrapping CollectibleManager. Only the TAG Heuer Carrera
 * is obtainable now; Casio/Omega were removed entirely and the Gold Rolex
 * Daytona (Slow-Mo) is hidden with its data kept for a later return.
 */
export class WatchCollection {
  private readonly collectibles: CollectibleManager;
  private readonly eventBus?: EventBus<GameEvents>;

  constructor(collectibles: CollectibleManager, eventBus?: EventBus<GameEvents>) {
    this.collectibles = collectibles;
    this.eventBus = eventBus;
  }

  getEntries(): WatchEntry[] {
    return WATCH_CATALOG.filter((def) => def.obtainableInBuild).map((def) => {
      const ord = def.sourceMissionId ? getCampaignOrdinal(def.sourceMissionId) : null;
      return {
        ...def,
        name: i18n.t(def.nameKey),
        description: i18n.t(def.descriptionKey),
        acquisitionSource:
          ord !== null ? i18n.t(def.sourceKey, { num: ord }) : i18n.t(def.sourceKey),
        flavorText: i18n.t(def.flavorKey),
        rarityLabel: i18n.t(`rarity.${def.rarity}`),
        collected: def.obtainableInBuild && this.collectibles.hasCollected(def.id),
      };
    });
  }

  hasWatch(id: string): boolean {
    const def = WATCH_CATALOG.find((w) => w.id === id);
    if (!def || !def.obtainableInBuild) return false;
    return this.collectibles.hasCollected(def.id);
  }

  hasLegendaryWatch(): boolean {
    return WATCH_CATALOG.some(
      (w) => w.grantsSlowMotion && w.obtainableInBuild && this.collectibles.hasCollected(w.id),
    );
  }

  unlockWatch(id: string): boolean {
    const def = WATCH_CATALOG.find((w) => w.id === id);
    if (!def || !def.obtainableInBuild) return false;
    if (this.collectibles.hasCollected(def.id)) return false;
    this.collectibles.grantRewardItem(def.id, i18n.t(def.nameKey));
    this.eventBus?.emit('collection:changed', {
      category: 'watches',
      ...this.getProgress(),
    });
    return true;
  }

  getProgress(): { collected: number; total: number } {
    const obtainable = WATCH_CATALOG.filter((w) => w.obtainableInBuild);
    const collected = obtainable.filter((w) => this.collectibles.hasCollected(w.id)).length;
    return { collected, total: obtainable.length };
  }
}
