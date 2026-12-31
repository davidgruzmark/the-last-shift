import type { BeerVariant } from '../assets/collectibles/BeerModel';
import type { EventBus, GameEvents } from '../core/EventBus';
import { i18n } from '../i18n/LocalizationManager';
import type { CollectibleManager } from './CollectibleManager';

export type BeerRarity = 'Common' | 'Rare' | 'Epic' | 'Legendary';

export interface BeerStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const DEFAULT_BEER_STORAGE_KEY = 'kfir_last_shift_collected_beers';

function getDefaultBeerStorage(): BeerStorage | null {
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  if (typeof localStorage !== 'undefined') {
    return localStorage;
  }
  return null;
}

export interface BeerDefinition {
  readonly id: string;
  readonly variant: BeerVariant;
  readonly nameKey: string;
  readonly descriptionKey: string;
  readonly sourceKey: string;
  readonly flavorKey: string;
  readonly rarity: BeerRarity;
  readonly accentColor: string;
}

export interface BeerEntry extends BeerDefinition {
  readonly name: string;
  readonly description: string;
  readonly acquisitionSource: string;
  readonly flavorText: string;
  readonly rarityLabel: string;
  readonly collected: boolean;
}

/**
 * Four real beer brands for Kfir's Beer Collection (purely cosmetic, no combat/driving effect).
 */
export const BEER_CATALOG: readonly BeerDefinition[] = [
  {
    id: 'beer-heineken',
    variant: 'heineken',
    nameKey: 'item.beer-heineken',
    descriptionKey: 'beer.heineken.desc',
    sourceKey: 'beer.heineken.source',
    flavorKey: 'beer.heineken.flavor',
    rarity: 'Common',
    accentColor: '#22c55e',
  },
  {
    id: 'beer-weihenstephaner',
    variant: 'weihenstephaner',
    nameKey: 'item.beer-weihenstephaner',
    descriptionKey: 'beer.weihenstephaner.desc',
    sourceKey: 'beer.weihenstephaner.source',
    flavorKey: 'beer.weihenstephaner.flavor',
    rarity: 'Rare',
    accentColor: '#3b82f6',
  },
  {
    // Goldstar replaced Maccabi; it sits on the yard bench but can only be
    // earned by beating Yossi 1-on-1 (see WorldCollectionProps/FootballMiniGame).
    id: 'beer-goldstar',
    variant: 'goldstar',
    nameKey: 'item.beer-goldstar',
    descriptionKey: 'beer.goldstar.desc',
    sourceKey: 'beer.goldstar.source',
    flavorKey: 'beer.goldstar.flavor',
    rarity: 'Epic',
    accentColor: '#f59e0b',
  },
  {
    id: 'beer-stella-artois',
    variant: 'stella-artois',
    nameKey: 'item.beer-stella-artois',
    descriptionKey: 'beer.stella.desc',
    sourceKey: 'beer.stella.source',
    flavorKey: 'beer.stella.flavor',
    rarity: 'Legendary',
    accentColor: '#eab308',
  },
] as const;

export class BeerCollection {
  private readonly collectibles: CollectibleManager;
  private readonly eventBus?: EventBus<GameEvents>;
  private readonly persistKey: string | null;
  private readonly storage: BeerStorage | null;
  private persistenceEnabled = true;

  constructor(
    collectibles: CollectibleManager,
    eventBus?: EventBus<GameEvents>,
    persistKey: string | null = DEFAULT_BEER_STORAGE_KEY,
    storage: BeerStorage | null = getDefaultBeerStorage(),
  ) {
    this.collectibles = collectibles;
    this.eventBus = eventBus;
    this.persistKey = persistKey;
    this.storage = storage;
    this.restorePersistedBeers();
  }

  setPersistenceEnabled(enabled: boolean): void {
    this.persistenceEnabled = enabled;
  }

  getEntries(): BeerEntry[] {
    return BEER_CATALOG.map((def) => ({
      ...def,
      name: i18n.t(def.nameKey),
      description: i18n.t(def.descriptionKey),
      acquisitionSource: i18n.t(def.sourceKey),
      flavorText: i18n.t(def.flavorKey),
      rarityLabel: i18n.t(`rarity.${def.rarity}`),
      collected: this.collectibles.hasCollected(def.id),
    }));
  }

  hasBeer(id: string): boolean {
    return BEER_CATALOG.some((b) => b.id === id) && this.collectibles.hasCollected(id);
  }

  unlockBeer(id: string): boolean {
    const def = BEER_CATALOG.find((b) => b.id === id);
    if (!def || this.collectibles.hasCollected(def.id)) return false;
    this.collectibles.grantRewardItem(def.id, i18n.t(def.nameKey));
    this.savePersistedBeers();
    const progress = this.getProgress();
    this.eventBus?.emit('collection:changed', {
      category: 'beers',
      collected: progress.collected,
      total: progress.total,
    });
    return true;
  }

  getProgress(): { collected: number; total: number } {
    let collected = 0;
    for (const def of BEER_CATALOG) {
      if (this.collectibles.hasCollected(def.id)) collected += 1;
    }
    return { collected, total: BEER_CATALOG.length };
  }

  resetPersisted(): void {
    if (!this.persistKey || !this.storage) return;
    try {
      this.storage.removeItem(this.persistKey);
    } catch {
      // Ignore storage errors
    }
  }

  private restorePersistedBeers(): void {
    if (!this.persistKey || !this.storage) return;
    try {
      const raw = this.storage.getItem(this.persistKey);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return;
      for (const rawId of parsed) {
        if (typeof rawId !== 'string') continue;
        // Maccabi was replaced by Goldstar: grandfather already-collected saves.
        const id = rawId === 'beer-maccabi' ? 'beer-goldstar' : rawId;
        const def = BEER_CATALOG.find((b) => b.id === id);
        if (def && !this.collectibles.hasCollected(def.id)) {
          this.collectibles.grantRewardItem(def.id, i18n.t(def.nameKey));
        }
      }
    } catch {
      // Ignore corrupted storage entries
    }
  }

  private savePersistedBeers(): void {
    if (!this.persistenceEnabled || !this.persistKey || !this.storage) return;
    try {
      const collectedIds = BEER_CATALOG.filter((b) => this.collectibles.hasCollected(b.id)).map(
        (b) => b.id,
      );
      this.storage.setItem(this.persistKey, JSON.stringify(collectedIds));
    } catch {
      // Ignore storage errors
    }
  }
}
