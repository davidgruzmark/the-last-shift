import type { BeerVariant } from '../assets/collectibles/BeerModel';
import type { EventBus, GameEvents } from '../core/EventBus';
import { i18n } from '../i18n/LocalizationManager';
import type { CollectibleManager } from './CollectibleManager';

export type BeerRarity = 'Common' | 'Rare' | 'Epic' | 'Legendary';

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
] as const;

export class BeerCollection {
  private readonly collectibles: CollectibleManager;
  private readonly eventBus?: EventBus<GameEvents>;

  constructor(collectibles: CollectibleManager, eventBus?: EventBus<GameEvents>) {
    this.collectibles = collectibles;
    this.eventBus = eventBus;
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
}
