import type { DialogueLine } from '../npcs/DialogueManager';

/**
 * Wolt bridge segment of mission-07 (Steak Emergency): after the Security
 * Breach, Omer and Kfir are starving, Kfir radios the Giant to ask if he
 * wants in, orders Wolt on his phone, meets the courier at the main
 * entrance, discovers his own portion is missing, and heads to the Floor 2
 * restaurant — where the saleswoman (Noa), not the Shift Manager, tells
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

/** Kfir keys his walkie-talkie and asks the Giant if he wants Wolt too. */
export function buildGiantRadioLines(): DialogueLine[] {
  return [
    kfir(
      'Giant, copy? Omer and I are ordering Wolt. You want in, or is the stairwell feeding you silence again?',
      'm7.radioGiant.1',
      'radio',
    ),
    {
      speaker: 'THE GIANT',
      speakerKey: 'speaker.THE GIANT',
      text: '...Copy. Quiet here. Too quiet. My stomach is echoing off the concrete.',
      textKey: 'm7.radioGiant.2',
      channel: 'radio',
    },
    kfir('So that is a yes?', 'm7.radioGiant.3', 'radio'),
    {
      speaker: 'THE GIANT',
      speakerKey: 'speaker.THE GIANT',
      text: 'Yes. Double shawarma, extra garlic, no pickles. And tell Omer: if he touches my fries, I will come down those stairs personally.',
      textKey: 'm7.radioGiant.4',
      channel: 'radio',
    },
    kfir(
      'Copy that. Double shawarma, extra garlic, no pickles, fries under armed guard.',
      'm7.radioGiant.5',
      'radio',
    ),
    {
      speaker: 'THE GIANT',
      speakerKey: 'speaker.THE GIANT',
      text: 'Good. Giant out. ...And Kfir — thanks for asking.',
      textKey: 'm7.radioGiant.6',
      channel: 'radio',
    },
  ];
}

/** Phone ordering scene: cart summary, one player choice, app confirmation. */
export function buildWoltOrderLines(): DialogueLine[] {
  return [
    kfir(
      'Right, Wolt app open. Omer: shawarma, spicy. Giant: double shawarma, extra garlic, no pickles. Me: shawarma with everything.',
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
              'Extra fries added. The Giant\u2019s fries are now legally a protected species.',
              'm7.order.resp.fries',
            ),
          ],
        },
        {
          id: 'garlic-sauce',
          text: 'Add three garlic sauces',
          textKey: 'm7.order.choice.sauce',
          responseLines: [
            kfir(
              'Three garlic sauces. If this shift ends with a kiss, we are all doomed.',
              'm7.order.resp.sauce',
            ),
          ],
        },
        {
          id: 'keep-simple',
          text: 'Keep it simple',
          textKey: 'm7.order.choice.simple',
          responseLines: [
            kfir(
              'Keep it simple. Three shawarmas, zero regrets. Probably.',
              'm7.order.resp.simple',
            ),
          ],
        },
      ],
    },
    {
      speaker: 'WOLT APP',
      speakerKey: 'speaker.WOLT APP',
      text: 'Order confirmed! Your courier is on the way to the main entrance.',
      textKey: 'm7.order.confirmed',
    },
    kfir(
      'Done. Now we wait like professionals. Hungry, armed professionals.',
      'm7.order.done',
    ),
  ];
}

/** Courier handover at the entrance: Omer's and the Giant's portions are
 * there — Kfir's own portion is missing. */
export function buildCourierLines(): DialogueLine[] {
  const courier = (text: string, textKey: string): DialogueLine => ({
    speaker: 'WOLT COURIER',
    speakerKey: 'speaker.WOLT COURIER',
    text,
    textKey,
  });
  return [
    courier(
      'Wolt delivery for Kfir? One bag, still warm. Take it quick, before my scooter gets a ticket.',
      'm7.courier.1',
    ),
    kfir(
      'Finally. Omer\u2019s shawarma — check. Giant\u2019s double, extra garlic, no pickles — check. And mine...',
      'm7.courier.2',
    ),
    kfir(
      'Wait. Where is mine?! There is a receipt with my name on it and absolutely no shawarma under it!',
      'm7.courier.3',
    ),
    courier(
      'Oh no. The restaurant must have left one portion on the counter. I can ride back, but it will take forty minutes.',
      'm7.courier.4',
    ),
    kfir(
      'Forty minutes? I will starve into a floor model. Fine — Omer and the Giant eat, and I improvise.',
      'm7.courier.5',
    ),
    kfir(
      'Restaurant counter, here I come. No way I am finishing this shift hungry.',
      'm7.courier.6',
    ),
  ];
}
