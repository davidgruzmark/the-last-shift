import type { DialogueLine } from '../npcs/DialogueManager';

/**
 * Wolt bridge segment of mission-07 (Steak Emergency): after the Security
 * Breach, Omer and Kfir are starving, Kfir radios the Giant to ask if he
 * wants in, orders Wolt on his phone, meets the courier at the main
 * entrance, discovers his own portion is missing, and heads to the Floor 2
 * restaurant — where the cashier, not the Shift Manager, tells
 * him about the kitchen emergency. Stage order is the objective order.
 */
export const WOLT_STAGE_IDS = [
  'm7-hungry-omer',
  'm7-radio-giant',
  'm7-order-wolt',
  'm7-meet-courier',
  'm7-reach-kitchen',
  'm7-cook-steak',
] as const;

export type WoltStageId = (typeof WOLT_STAGE_IDS)[number];

/** Interactable ids that drive the scripted Wolt scenes. */
export const WOLT_RADIO_INTERACT_ID = 'm7-radio-giant';
export const WOLT_ORDER_INTERACT_ID = 'm7-order-wolt';
export const WOLT_COURIER_INTERACT_ID = 'm7-courier-bag';

export const WOLT_ORDER_CHOICE_IDS = ['extra-fries', 'garlic-sauce', 'keep-simple'] as const;

/**
 * Maps a pre-Wolt-bridge (campaign revision < 4) mission-07 objective index
 * onto the new stage list. Old flow: 0 return to Control Room, 1 check the
 * stolen Wolt bag at the staff table, 2 reach the kitchen, 3 cook.
 * Anyone already past the old intro skips straight to the restaurant/steak;
 * someone standing at the old stolen-bag check meets the courier instead.
 */
export function migrateWoltObjectiveIndex(oldIndex: number): number {
  switch (oldIndex) {
    case 0:
      return 0; // lunch break just started -> hungry Omer
    case 1:
      return 3; // old stolen-bag check -> meet the courier
    case 2:
      return 4; // already heading to the restaurant
    default:
      return 5; // already cooking (or beyond) -> steak minigame
  }
}

function kfir(text: string, textKey: string, channel?: 'radio'): DialogueLine {
  return { speaker: 'KFIR', speakerKey: 'speaker.KFIR', text, textKey, channel };
}

/** Kfir radios the Giant: shawarma from HaNekhed shel Avraham, yes or no. */
export function buildGiantRadioLines(): DialogueLine[] {
  const giant = (text: string, textKey: string): DialogueLine => ({
    speaker: 'THE GIANT',
    speakerKey: 'speaker.THE GIANT',
    text,
    textKey,
    channel: 'radio',
  });
  return [
    kfir(
      'Giant, copy? Ordering shawarma from HaNekhed shel Avraham. You in?',
      'm7.radioGiant.1',
      'radio',
    ),
    giant(
      'Double shawarma, extra garlic, no pickles. Touch my fries and I come down there.',
      'm7.radioGiant.2',
    ),
    kfir('Copy. Fries under armed guard.', 'm7.radioGiant.3', 'radio'),
    giant('If this keeps up, I am moving to Australia.', 'm7.radioGiant.4'),
  ];
}

/** Phone ordering scene: one summary line, one choice, app confirmation. */
export function buildWoltOrderLines(): DialogueLine[] {
  return [
    kfir(
      'Ordering from HaNekhed shel Avraham: Omer spicy, Giant double with extra garlic, no pickles, me with everything.',
      'm7.order.1',
    ),
    {
      ...kfir('Anything else before I hit order?', 'm7.order.choice'),
      choices: [
        {
          id: 'extra-fries',
          text: 'Add extra fries',
          textKey: 'm7.order.choice.fries',
          responseLines: [
            kfir(
              'Extra fries added. The Giant\u2019s are a protected species now.',
              'm7.order.resp.fries',
            ),
          ],
        },
        {
          id: 'garlic-sauce',
          text: 'Add three garlic sauces',
          textKey: 'm7.order.choice.sauce',
          responseLines: [
            kfir('Three garlic sauces. We are all doomed.', 'm7.order.resp.sauce'),
          ],
        },
        {
          id: 'keep-simple',
          text: 'Keep it simple',
          textKey: 'm7.order.choice.simple',
          responseLines: [
            kfir('Simple. Three shawarmas, zero regrets.', 'm7.order.resp.simple'),
          ],
        },
      ],
    },
    {
      speaker: 'WOLT APP',
      speakerKey: 'speaker.WOLT APP',
      text: 'Order confirmed! Courier on the way to the main entrance.',
      textKey: 'm7.order.confirmed',
    },
  ];
}

/** Courier handover: Omer's and the Giant's portions are there — Kfir's is missing. */
export function buildCourierLines(): DialogueLine[] {
  const courier = (text: string, textKey: string): DialogueLine => ({
    speaker: 'WOLT COURIER',
    speakerKey: 'speaker.WOLT COURIER',
    text,
    textKey,
  });
  return [
    courier('Wolt for Kfir? Still warm — take it quick.', 'm7.courier.1'),
    kfir(
      'Omer\u2019s — check. Giant\u2019s double, extra garlic, no pickles — check. Wait, where is mine?!',
      'm7.courier.2',
    ),
    courier(
      'They must have left one on the counter. Riding back takes forty minutes.',
      'm7.courier.3',
    ),
    kfir(
      'Forty minutes? No. Omer and the Giant eat — I improvise at the restaurant.',
      'm7.courier.4',
    ),
  ];
}
