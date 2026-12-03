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
 * Fictional cosmetic beer catalog (purely cosmetic, no combat/driving effect).
 */
export const BEER_CATALOG: readonly BeerDefinition[] = [
  {
    id: 'beer-nordic-lager',
    variant: 'nordic-lager',
    nameKey: 'item.beer-nordic-lager',
    descriptionKey: 'beer.nordic.desc',
    sourceKey: 'beer.nordic.source',
    flavorKey: 'beer.nordic.flavor',
    rarity: 'Common',
    accentColor: '#ffda1a',
  },
  {
    id: 'beer-malm-ipa',
    variant: 'malm-ipa',
    nameKey: 'item.beer-malm-ipa',
    descriptionKey: 'beer.malm.desc',
    sourceKey: 'beer.malm.source',
    flavorKey: 'beer.malm.flavor',
    rarity: 'Rare',
    accentColor: '#fb923c',
  },
  {
    id: 'beer-shift-stout',
    variant: 'shift-stout',
    nameKey: 'item.beer-shift-stout',
    descriptionKey: 'beer.stout.desc',
    sourceKey: 'beer.stout.source',
    flavorKey: 'beer.stout.flavor',
    rarity: 'Epic',
    accentColor: '#94a3b8',
  },
  {
    id: 'beer-kallax-wheat',
    variant: 'kallax-wheat',
    nameKey: 'item.beer-kallax-wheat',
    descriptionKey: 'beer.kallax.desc',
    sourceKey: 'beer.kallax.source',
    flavorKey: 'beer.kallax.flavor',
    rarity: 'Legendary',
    accentColor: '#f59e0b',
  },
  {
    id: 'beer-secret-corridor',
    variant: 'secret-reserve',
    nameKey: 'item.beer-secret-corridor',
    descriptionKey: 'beer.secret.desc',
    sourceKey: 'beer.secret.source',
    flavorKey: 'beer.secret.flavor',
    rarity: 'Legendary',
    accentColor: '#38bdf8',
  },
] as const;

export class BeerCollection {
  private readonly collectibles: CollectibleManager;
  private readonly eventBus?: EventBus<GameEvents>;
  private readonly persistKey: string | null;
  private readonly storage: BeerStorage | null;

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
      for (const id of parsed) {
        if (typeof id !== 'string') continue;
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
    if (!this.persistKey || !this.storage) return;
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
