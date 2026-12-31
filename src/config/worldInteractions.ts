import * as THREE from 'three';
import { IKEA_COLORS } from './constants';
import type { CollectibleDefinition } from '../collectibles/CollectibleManager';
import type { MissionManager } from '../missions/MissionManager';
import type { NpcDefinition, NPCInteraction } from '../npcs/NPCInteraction';
import { WORLD_ANCHORS } from '../world/WorldAnchors';

export const EMPLOYEE_NPCS: NpcDefinition[] = [
  {
    id: 'employee-danny',
    name: 'Danny',
    nameKey: 'npc.Danny',
    position: WORLD_ANCHORS.showroom.danny.position.clone(),
    floor: WORLD_ANCHORS.showroom.danny.floor,
    facingYaw: WORLD_ANCHORS.showroom.danny.facingYaw ?? -Math.PI * 0.35,
    visual: { skinColor: 0xeac0a2, hairColor: 0x3b281c, badgeLabel: 'DANNY' },
    lines: [
      { speaker: 'DANNY (SHOWROOM)', speakerKey: 'speaker.DANNY (SHOWROOM)', text: 'Hey Kfir, everything okay?', textKey: 'ambient.danny.1' },
      { speaker: 'KFIR', speakerKey: 'speaker.KFIR', text: 'Yeah, just doing my rounds.', textKey: 'ambient.danny.2' },
      {
        speaker: 'DANNY (SHOWROOM)',
        speakerKey: 'speaker.DANNY (SHOWROOM)',
        text: 'Keep an eye on the warehouse. Things are getting weird today.',
        textKey: 'ambient.danny.3',
      },
    ],
  },
  {
    id: 'employee-maya',
    name: 'Maya',
    nameKey: 'npc.Maya',
    position: WORLD_ANCHORS.showroom.maya.position.clone(),
    floor: WORLD_ANCHORS.showroom.maya.floor,
    facingYaw: WORLD_ANCHORS.showroom.maya.facingYaw ?? Math.PI * 0.75,
    visual: { skinColor: 0xf0c9b2, hairColor: 0x5c331c, variant: 'female', hairStyle: 'ponytail', badgeLabel: 'MAYA' },
    lines: [
      {
        speaker: 'MAYA (LIVING ROOM)',
        speakerKey: 'speaker.MAYA (LIVING ROOM)',
        text: 'Customers keep asking if the POÄNG chair comes pre-assembled.',
        textKey: 'ambient.maya.1',
      },
      { speaker: 'KFIR', speakerKey: 'speaker.KFIR', text: 'Tell them that is half the IKEA experience.', textKey: 'ambient.maya.2' },
      {
        speaker: 'MAYA (LIVING ROOM)',
        speakerKey: 'speaker.MAYA (LIVING ROOM)',
        text: 'True. By the way, someone left Swedish meatballs on every display table again!',
        textKey: 'ambient.maya.3',
      },
    ],
  },
  {
    id: 'employee-yossi',
    name: 'Yossi',
    nameKey: 'npc.Yossi',
    position: WORLD_ANCHORS.warehouse.yossi.position.clone(),
    floor: WORLD_ANCHORS.warehouse.yossi.floor,
    facingYaw: WORLD_ANCHORS.warehouse.yossi.facingYaw ?? 0.2,
    patrolPoints: [
      WORLD_ANCHORS.warehouse.yossi.position.clone(),
      new THREE.Vector3(18.6, 0, -26.8),
    ],
    patrolSpeed: 1.6,
    visual: { skinColor: 0xd9a886, hairColor: 0x241c18, badgeLabel: 'YOSSI' },
    lines: [
      {
        speaker: 'YOSSI (WAREHOUSE)',
        speakerKey: 'speaker.YOSSI (WAREHOUSE)',
        text: 'Kfir! Good timing. Forklift #2 has been acting up all morning.',
        textKey: 'ambient.yossi.1',
      },
      {
        speaker: 'KFIR',
        speakerKey: 'speaker.KFIR',
        text: 'I saw something on CAM 04. Everything secure in the aisles?',
        textKey: 'ambient.yossi.2',
      },
      {
        speaker: 'YOSSI (WAREHOUSE)',
        speakerKey: 'speaker.YOSSI (WAREHOUSE)',
        text: 'For now, yeah. Let me know if you spot any stray KALLAX pallets blocking the exit.',
        textKey: 'ambient.yossi.3',
      },
    ],
  },
  {
    // Restaurant cashier behind the Floor 2 counter. In mission-07 she
    // (not the Shift Manager) tells Kfir about the kitchen emergency.
    // She is talked to from the customer side: the interaction point sits
    // in front of the counter so its collider never blocks the talk LOS.
    id: 'employee-noa',
    name: 'The Cashier',
    nameKey: 'npc.Noa',
    position: new THREE.Vector3(37.6, 5.8, -13.25),
    interactionPoint: new THREE.Vector3(37.6, 5.8, -11.35),
    floor: 2,
    facingYaw: 0,
    pinned: true,
    visual: {
      skinColor: 0xe6be9c,
      hairColor: 0x3b2618,
      variant: 'female',
      hairStyle: 'ponytail',
      shirtColor: 0xffda1a,
      pantsColor: 0x1f2b3a,
      badgeLabel: 'CASHIER',
    },
    lines: [
      {
        speaker: 'THE CASHIER (RESTAURANT)',
        speakerKey: 'speaker.NOA (RESTAURANT)',
        text: 'Hungry, Kfir? Meatballs are fresh, and the ribeye special is Medium or nothing in my kitchen.',
        textKey: 'ambient.noa.1',
      },
      {
        speaker: 'KFIR',
        speakerKey: 'speaker.KFIR',
        text: 'Careful. Talk like that and I will move in behind the counter.',
        textKey: 'ambient.noa.2',
      },
    ],
  },
  {
    id: 'npc-giant',
    name: 'The Giant',
    nameKey: 'npc.Giant',
    position: WORLD_ANCHORS.emergencyStair.giant.position.clone(),
    floor: WORLD_ANCHORS.emergencyStair.giant.floor,
    facingYaw: WORLD_ANCHORS.emergencyStair.giant.facingYaw ?? -Math.PI / 2,
    seated: true,
    extraColliderIds: ['stair-giant-chair'],
    visual: {
      skinColor: 0xf0c9b2,
      hairColor: 0x1b1410,
      shirtColor: IKEA_COLORS.securityShirt,
      pantsColor: IKEA_COLORS.securityPants,
      securityUniform: true,
      badgeLabel: 'GIANT',
      badgeText: 'GIANT',
      buildScale: { width: 1.38, depth: 1.32, height: 1.24 },
    },
    lines: [
      {
        speaker: 'THE GIANT',
        speakerKey: 'speaker.THE GIANT',
        text: 'Easy, Kfir. Short break. This landing is the only quiet spot I get.',
        textKey: 'ambient.giant.1',
      },
      {
        speaker: 'KFIR',
        speakerKey: 'speaker.KFIR',
        text: 'Fair. Enjoy it while it lasts.',
        textKey: 'ambient.giant.2',
      },
    ],
  },
];

export const FRIEND_NPCS: NpcDefinition[] = [
  {
    id: 'friend-david',
    name: 'David',
    nameKey: 'npc.David',
    position: WORLD_ANCHORS.friends.david.position.clone(),
    floor: WORLD_ANCHORS.friends.david.floor,
    facingYaw: WORLD_ANCHORS.friends.david.facingYaw ?? 0.4,
    patrolPoints: [
      WORLD_ANCHORS.friends.david.position.clone(),
      new THREE.Vector3(37.2, 5.8, -1.6),
      new THREE.Vector3(33.0, 5.8, -0.5),
      new THREE.Vector3(21.6, 5.8, 1.4),
      new THREE.Vector3(24.4, 5.8, 1.4),
      new THREE.Vector3(36.8, 5.8, -5.5),
    ],
    patrolSpeed: 1.05,
    visual: {
      skinColor: 0xe3b695,
      hairColor: 0xa38252, // Blonde leaning toward natural light brown
      beardColor: 0x9c6b43, // Light warm brown-blonde beard with subtle reddish-brown tint
      beardAccentColor: 0xa6633c,
      beardStyle: 'light',
      glasses: 'round',
      glassesScale: 1.18,
      glassesColor: 0x8f9aa5,
      glassesMetalness: 0.88,
      glassesRoughness: 0.32,
      shirtColor: 0xf8fafc, // White shirt
      jacketColor: 0x1e3f2b, // Dark green jacket over white shirt
      pantsColor: 0x1e293b,
      shoeColor: 0xf4f6f8, // White shoes
      casual: true,
    },
    lines: [
      {
        speaker: 'KFIR',
        speakerKey: 'speaker.KFIR',
        text: 'Did you see the TikTok I sent you?',
        textKey: 'ambient.david.1',
      },
      {
        speaker: 'DAVID',
        speakerKey: 'speaker.DAVID',
        text: "Sorry, I didn't have time.",
        textKey: 'ambient.david.2',
      },
      {
        speaker: 'KFIR',
        speakerKey: 'speaker.KFIR',
        text: 'Yet you have time for soft-serve ice cream.',
        textKey: 'ambient.david.3',
      },
    ],
  },
  {
    id: 'friend-mor',
    name: 'Mor',
    nameKey: 'npc.Mor',
    position: WORLD_ANCHORS.friends.mor.position.clone(),
    floor: WORLD_ANCHORS.friends.mor.floor,
    facingYaw: WORLD_ANCHORS.friends.mor.facingYaw ?? -0.4,
    patrolPoints: [
      WORLD_ANCHORS.friends.mor.position.clone(),
      new THREE.Vector3(18.2, 5.8, 10.2),
      new THREE.Vector3(18.2, 5.8, 5.5),
      new THREE.Vector3(15.2, 5.8, 5.5),
      new THREE.Vector3(18.8, 5.8, 5.5),
      new THREE.Vector3(18.8, 5.8, 1.4),
      new THREE.Vector3(27.9, 5.8, 1.4),
      new THREE.Vector3(32.8, 5.8, 1.4),
      new THREE.Vector3(32.8, 5.8, 14.8),
      new THREE.Vector3(36.5, 5.8, 10.5),
      new THREE.Vector3(36.8, 5.8, -5.5),
    ],
    patrolSpeed: 1.0,
    visual: {
      skinColor: 0xe8bfa2,
      hairColor: 0x16161a, // Black hair
      beardColor: 0x1a1718, // Black beard with subtle brown accents
      beardAccentColor: 0x5c4033,
      kippahColor: 0x141418, // Black kippah
      buildScale: { width: 1.32, depth: 1.28, height: 1.055 }, // Matches Kfir's height
      shirtColor: 0xf8fafc, // White shirt
      jacketColor: 0x111827, // Black jacket over white shirt
      pantsColor: 0x27272a,
      shoeColor: 0x16171a, // Black All Star sneakers
      shoeStyle: 'allstar',
      casual: true,
    },
    lines: [
      {
        speaker: 'MOR',
        speakerKey: 'speaker.MOR',
        text: 'Look at our head of security—how is the night watch treating you, brother?',
        textKey: 'ambient.mor.1',
      },
      {
        speaker: 'KFIR',
        speakerKey: 'speaker.KFIR',
        text: 'Busy. Tell Shiran I am surviving on espresso and CCTV feeds.',
        textKey: 'ambient.mor.2',
      },
      {
        speaker: 'MOR',
        speakerKey: 'speaker.MOR',
        text: 'Wrap it up clean so we can all grab a proper steak after your shift.',
        textKey: 'ambient.mor.3',
      },
    ],
  },
  {
    id: 'friend-lior',
    name: 'Lior',
    nameKey: 'npc.Lior',
    position: WORLD_ANCHORS.friends.lior.position.clone(),
    floor: WORLD_ANCHORS.friends.lior.floor,
    facingYaw: WORLD_ANCHORS.friends.lior.facingYaw ?? Math.PI * 0.85,
    patrolPoints: [
      WORLD_ANCHORS.friends.lior.position.clone(),
      new THREE.Vector3(17.8, 0, 13.8),
      new THREE.Vector3(32.4, 0, 15.2),
      WORLD_ANCHORS.vertical.stairsBottom.position.clone(),
      WORLD_ANCHORS.vertical.stairsMid.position.clone(),
      WORLD_ANCHORS.vertical.stairsTop.position.clone(),
      WORLD_ANCHORS.vertical.stairsMid.position.clone(),
      WORLD_ANCHORS.vertical.stairsBottom.position.clone(),
      new THREE.Vector3(24.8, 0, 15.2),
      new THREE.Vector3(27.0, 0, 15.2),
      new THREE.Vector3(32.4, 0, 15.2),
      new THREE.Vector3(24.8, 0, 15.2),
      new THREE.Vector3(24.8, 0, 13.8),
      new THREE.Vector3(17.8, 0, 13.8),
      new THREE.Vector3(17.8, 0, 4.0),
    ],
    patrolSpeed: 1.1,
    visual: {
      skinColor: 0xddb08d,
      hairColor: 0x1b191d, // Short top hair with high-fade haircut
      hairStyle: 'highFade',
      beardColor: 0x17171b, // Black beard
      buildScale: { width: 1.26, depth: 1.18, height: 0.9 }, // Slightly wider & somewhat shorter
      shirtColor: 0x6b7280, // Grey shirt
      jacketColor: 0x14161a, // Black jacket over grey shirt
      pantsColor: 0x334155,
      casual: true,
    },
    lines: [
      {
        speaker: 'LIOR',
        speakerKey: 'speaker.LIOR',
        text: 'Bro, I just came in for one lamp and somehow I am carrying three KALLAX shelves and a fragrance.',
        textKey: 'ambient.lior.1',
      },
      {
        speaker: 'KFIR',
        speakerKey: 'speaker.KFIR',
        text: 'Let me guess—two sprays of Jimmy Choo Man and an emergency hot dog?',
        textKey: 'ambient.lior.2',
      },
      {
        speaker: 'LIOR',
        speakerKey: 'speaker.LIOR',
        text: 'Zero regrets. Also, if you head out back, Yossi left the warehouse ball near the yard!',
        textKey: 'ambient.lior.3',
      },
    ],
  },
];

export const COLLECTIBLE_DEFS: CollectibleDefinition[] = [
  {
    id: 'keycard-spare',
    name: 'Spare Security Keycard',
    nameKey: 'item.keycard-spare',
    position: WORLD_ANCHORS.controlRoom.spareKeycard.position.clone(),
    floor: WORLD_ANCHORS.controlRoom.spareKeycard.floor,
    color: 0x1e90ff,
    kind: 'keycard',
  },
];

/**
 * Registers mission- and world-state-aware ambient dialogue resolvers on IKEA NPCs
 * so casual conversations reflect resolved incidents (Forklift #2, Missing Watch, Perfume Heist).
 */
export function bindContextAwareNpcDialogues(
  npcs: readonly NPCInteraction[],
  missions: MissionManager,
): void {
  for (const npc of npcs) {
    if (npc.id === 'employee-yossi') {
      npc.setAmbientDialogueResolver(() => {
        if (missions.hasCompletedMission('mission-04')) {
          return [
            {
              speaker: 'YOSSI (WAREHOUSE)',
              speakerKey: 'speaker.YOSSI (WAREHOUSE)',
              text: 'Forklift #2 is finally shut down and tagged for maintenance—hitting that emergency stop saved our shelves, Kfir.',
              textKey: 'ambient.yossi.m4.1',
            },
            {
              speaker: 'KFIR',
              speakerKey: 'speaker.KFIR',
              text: 'Glad power cut in time. No more runaway rides in Aisle 01.',
              textKey: 'ambient.yossi.m4.2',
            },
            {
              speaker: 'YOSSI (WAREHOUSE)',
              speakerKey: 'speaker.YOSSI (WAREHOUSE)',
              text: 'Rest of the warehouse is clear. Holler if anything else rolls loose.',
              textKey: 'ambient.yossi.m4.3',
            },
          ];
        }
        if (missions.hasCompletedMission('mission-02')) {
          return [
            {
              speaker: 'YOSSI (WAREHOUSE)',
              speakerKey: 'speaker.YOSSI (WAREHOUSE)',
              text: 'Thanks for halting that runaway furniture cart earlier. Watch out though—Forklift #2 is still acting weird.',
              textKey: 'ambient.yossi.m2.1',
            },
            {
              speaker: 'KFIR',
              speakerKey: 'speaker.KFIR',
              text: 'I will keep an eye on the forklift aisles, Yossi.',
              textKey: 'ambient.yossi.m2.2',
            },
          ];
        }
        return [
          {
            speaker: 'YOSSI (WAREHOUSE)',
            speakerKey: 'speaker.YOSSI (WAREHOUSE)',
            text: 'Kfir! Good timing. Forklift #2 has been acting up all morning.',
            textKey: 'ambient.yossi.1',
          },
          {
            speaker: 'KFIR',
            speakerKey: 'speaker.KFIR',
            text: 'I saw something on CAM 04. Everything secure in the aisles?',
            textKey: 'ambient.yossi.2',
          },
          {
            speaker: 'YOSSI (WAREHOUSE)',
            speakerKey: 'speaker.YOSSI (WAREHOUSE)',
            text: 'For now, yeah. Let me know if you spot any stray KALLAX pallets blocking the exit.',
            textKey: 'ambient.yossi.3',
          },
        ];
      });
    } else if (npc.id === 'employee-danny') {
      npc.setAmbientDialogueResolver(() => {
        if (missions.hasCompletedMission('mission-05')) {
          return [
            {
              speaker: 'DANNY (SHOWROOM)',
              speakerKey: 'speaker.DANNY (SHOWROOM)',
              text: 'Showroom fragrance display is quiet again—and Le Male Le Parfum is safer with Security anyway.',
              textKey: 'ambient.danny.m5.1',
            },
            {
              speaker: 'KFIR',
              speakerKey: 'speaker.KFIR',
              text: 'Glad it stayed on the property. Keep an eye on the main aisles, Danny.',
              textKey: 'ambient.danny.m5.2',
            },
          ];
        }
        if (missions.hasCompletedMission('mission-03')) {
          return [
            {
              speaker: 'DANNY (SHOWROOM)',
              speakerKey: 'speaker.DANNY (SHOWROOM)',
              text: 'Still cannot believe that gold Rolex Daytona turned up next to the Swedish meatballs.',
              textKey: 'ambient.danny.m3.1',
            },
            {
              speaker: 'KFIR',
              speakerKey: 'speaker.KFIR',
              text: 'Never underestimate someone’s lunch break around here.',
              textKey: 'ambient.danny.m3.2',
            },
            {
              speaker: 'DANNY (SHOWROOM)',
              speakerKey: 'speaker.DANNY (SHOWROOM)',
              text: 'Let me know if you spot anything else unusual on the Showroom floor.',
              textKey: 'ambient.danny.m3.3',
            },
          ];
        }
        return [
          {
            speaker: 'DANNY (SHOWROOM)',
            speakerKey: 'speaker.DANNY (SHOWROOM)',
            text: 'Hey Kfir, everything okay?',
            textKey: 'ambient.danny.1',
          },
          {
            speaker: 'KFIR',
            speakerKey: 'speaker.KFIR',
            text: 'Yeah, just doing my rounds.',
            textKey: 'ambient.danny.2',
          },
          {
            speaker: 'DANNY (SHOWROOM)',
            speakerKey: 'speaker.DANNY (SHOWROOM)',
            text: 'Keep an eye on the warehouse. Things are getting weird today.',
            textKey: 'ambient.danny.3',
          },
        ];
      });
    } else if (npc.id === 'employee-maya') {
      npc.setAmbientDialogueResolver(() => {
        if (missions.hasCompletedMission('mission-05')) {
          return [
            {
              speaker: 'MAYA (LIVING ROOM)',
              speakerKey: 'speaker.MAYA (LIVING ROOM)',
              text: 'Missing watches, runaway forklifts, stolen cologne... quite a shift you are having, Kfir.',
              textKey: 'ambient.maya.m5.1',
            },
            {
              speaker: 'KFIR',
              speakerKey: 'speaker.KFIR',
              text: 'Tell me about it. At least the Showroom smells better now.',
              textKey: 'ambient.maya.m5.2',
            },
          ];
        }
        return [
          {
            speaker: 'MAYA (LIVING ROOM)',
            speakerKey: 'speaker.MAYA (LIVING ROOM)',
            text: 'Customers keep asking if the POÄNG chair comes pre-assembled.',
            textKey: 'ambient.maya.1',
          },
          {
            speaker: 'KFIR',
            speakerKey: 'speaker.KFIR',
            text: 'Tell them that is half the IKEA experience.',
            textKey: 'ambient.maya.2',
          },
          {
            speaker: 'MAYA (LIVING ROOM)',
            speakerKey: 'speaker.MAYA (LIVING ROOM)',
            text: 'True. By the way, someone left Swedish meatballs on every display table again!',
            textKey: 'ambient.maya.3',
          },
        ];
      });
    } else if (npc.id === 'friend-david') {
      const baseLines = FRIEND_NPCS.find((f) => f.id === 'friend-david')?.lines ?? [];
      npc.setAmbientDialogueResolver(() =>
        missions.hasCompletedMission('mission-03')
          ? [
              {
                speaker: 'DAVID',
                speakerKey: 'speaker.DAVID',
                text: 'Wait—you actually found a solid gold Rolex Daytona near the meatballs?! Only on your shift, Kfir.',
                textKey: 'ambient.david.m3.1',
              },
              {
                speaker: 'KFIR',
                speakerKey: 'speaker.KFIR',
                text: 'Just another Tuesday at IKEA Rishon LeZion.',
                textKey: 'ambient.david.m3.2',
              },
            ]
          : baseLines,
      );
    } else if (npc.id === 'friend-mor') {
      const baseLines = FRIEND_NPCS.find((f) => f.id === 'friend-mor')?.lines ?? [];
      npc.setAmbientDialogueResolver(() =>
        missions.hasCompletedMission('mission-05')
          ? [
              {
                speaker: 'MOR',
                speakerKey: 'speaker.MOR',
                text: 'Recovered a Daytona and chased down stolen Jean Paul Gaultier—Shiran is never going to believe half this shift.',
                textKey: 'ambient.mor.m5.1',
              },
              {
                speaker: 'KFIR',
                speakerKey: 'speaker.KFIR',
                text: 'Almost done. Keep a seat ready for later.',
                textKey: 'ambient.mor.m5.2',
              },
            ]
          : baseLines,
      );
    } else if (npc.id === 'friend-lior') {
      const baseLines = FRIEND_NPCS.find((f) => f.id === 'friend-lior')?.lines ?? [];
      npc.setAmbientDialogueResolver(() => {
        // Campaign: after Lior's Loss (mission-00) his Jimmy Choo is back home safe.
        if (missions.hasCompletedMission('mission-00')) {
          return [
            {
              speaker: 'LIOR',
              speakerKey: 'speaker.LIOR',
              text: 'Brother, I still check the glovebox every hour. My Jimmy Choo sleeps there now—locked, blessed, and far from row B.',
              textKey: 'ambient.lior.m0.1',
            },
            {
              speaker: 'KFIR',
              speakerKey: 'speaker.KFIR',
              text: 'Good. Next thief who wants it can file a request with Security first.',
              textKey: 'ambient.lior.m0.2',
            },
          ];
        }
        // Archived Perfume Heist (F3 testing) keeps its original ambient beat.
        if (missions.hasCompletedMission('mission-05')) {
          return [
            {
              speaker: 'LIOR',
              speakerKey: 'speaker.LIOR',
              text: 'Wait, someone boosted Le Male Le Parfum right off the display?! Good thing my Jimmy Choo bottle is safe in my pocket.',
              textKey: 'ambient.lior.m5.1',
            },
            {
              speaker: 'KFIR',
              speakerKey: 'speaker.KFIR',
              text: 'Please keep your cologne budget away from my crime scenes, Lior.',
              textKey: 'ambient.lior.m5.2',
            },
          ];
        }
        return baseLines;
      });
    }
  }
}
