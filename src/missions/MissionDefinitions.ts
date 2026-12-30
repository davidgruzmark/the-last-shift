import * as THREE from 'three';
import { WORLD_ANCHORS } from '../world/WorldAnchors';
import { i18n } from '../i18n/LocalizationManager';
import type { MissionDefinition } from './MissionObjectives';

export const SKIPPED_MISSION_IDS: ReadonlySet<string> = new Set([
  'mission-01',
  'mission-02',
  'mission-03',
  'mission-04',
  'mission-05',
]);

export const REMOVED_MISSION_IDS: ReadonlySet<string> = new Set(['mission-04']);

export const ALL_CAMPAIGN_MISSIONS: readonly MissionDefinition[] = [
  {
    id: 'mission-00',
    number: 0,
    title: "LIOR'S LOSS",
    titleKey: 'm0.title',
    description:
      "Lior's car was broken into in the Parking Lot and his beloved Jimmy Choo Man bottle was stolen. Check the cameras, stop the thieves, and bring the perfume home.",
    descriptionKey: 'm0.desc',
    openingRadioMessage: {
      sender: 'SHIFT MANAGER',
      senderKey: 'speaker.SHIFT MANAGER',
      text: 'Kfir, Lior is waiting for you by Checkout, looking like someone stole his wedding ring. His car was broken into in the Parking Lot—go hear him out.',
      textKey: 'm0.phone',
    },
    openingDialogue: {
      title: 'Shift Start — Control Room',
      titleKey: 'm0.openTitle',
      lines: [
        {
          speaker: 'SHIFT MANAGER',
          speakerKey: 'speaker.SHIFT MANAGER',
          text: 'Morning, Kfir. Before coffee, before anything: Lior is waiting by Checkout, pacing like a groom whose hall just cancelled. Someone broke into his car in the Parking Lot.',
          textKey: 'm0.open.1',
        },
        {
          speaker: 'KFIR',
          speakerKey: 'speaker.KFIR',
          text: 'Lior? Pacing? Either they stole the car or something much more personal. Heading to him now.',
          textKey: 'm0.open.2',
        },
        {
          speaker: 'SHIFT MANAGER',
          speakerKey: 'speaker.SHIFT MANAGER',
          text: 'Hear him out, then check CAM 02 on the control computer before you go charging outside. Cameras first, heroics second.',
          textKey: 'm0.open.3',
        },
      ],
    },
    objectives: [
      {
        id: 'm0-talk-lior',
        type: 'talk_npc',
        title: 'Talk to Lior by Checkout — what happened to his car?',
        titleKey: 'm0.obj.talk',
        targetIds: ['friend-lior'],
        floor: WORLD_ANCHORS.friends.lior.floor,
        targetNpcPositions: {
          'friend-lior': WORLD_ANCHORS.friends.lior.position.clone(),
        },
        npcDialogues: {
          'friend-lior': [
            {
              speaker: 'LIOR',
              speakerKey: 'speaker.LIOR',
              text: 'Kfir! Kfir, brother, they broke into my car! Smashed the window, turned the whole thing upside down—and stole my beloved Jimmy Choo!',
              textKey: 'm0.lior.1',
            },
            {
              speaker: 'KFIR',
              speakerKey: 'speaker.KFIR',
              text: 'Wait. The car is still there, the radio is still there... and you are crying over a perfume bottle?',
              textKey: 'm0.lior.2',
            },
            {
              speaker: 'LIOR',
              speakerKey: 'speaker.LIOR',
              text: 'Not "a bottle"! That Jimmy Choo has been with me through weddings, dates, and one very serious shawarma incident. A Bukharian without his perfume is just a man in a nice shirt!',
              textKey: 'm0.lior.3',
            },
            {
              speaker: 'KFIR',
              speakerKey: 'speaker.KFIR',
              text: 'Okay, okay—breathe. Row B, right? I will check CAM 02 on the control computer and find who did this. Nobody steals from family on my shift.',
              textKey: 'm0.lior.4',
            },
          ],
        },
      },
      {
        id: 'm0-check-cctv',
        type: 'inspect_camera',
        title: 'Check CAM 02 (Parking Lot) on the control computer',
        titleKey: 'm0.obj.cctv',
        targetCamIndex: 1,
        targetPos: WORLD_ANCHORS.controlRoom.computer.position.clone(),
        floor: WORLD_ANCHORS.controlRoom.computer.floor,
        completionDialogue: {
          speaker: 'Kfir',
          speakerKey: 'speaker.KFIR',
          lines: [
            {
              speaker: 'KFIR',
              speakerKey: 'speaker.KFIR',
              text: 'There they are—three guys in black, right by Lior\'s car in row B. One of them is holding something small and shiny... that is the Jimmy Choo.',
              textKey: 'm0.cctvDone.1',
            },
            {
              speaker: 'KFIR',
              speakerKey: 'speaker.KFIR',
              text: 'They are still in the lot, drifting between the cars. Time to head outside and have a friendly chat.',
              textKey: 'm0.cctvDone.2',
            },
          ],
        },
      },
      {
        id: 'm0-head-outside',
        type: 'reach_location',
        title: 'Exit the Control Room and head out to the Parking Lot',
        titleKey: 'm0.obj.outside',
        targetPos: new THREE.Vector3(21.0, 0, 28.5),
        floor: 1,
        radius: 5.0,
      },
      {
        id: 'm0-question-suspects',
        type: 'interact',
        title: 'Approach the thieves by Lior\'s car and question them ([E])',
        titleKey: 'm0.obj.question',
        targetId: 'm0-suspects-question',
        targetPos: new THREE.Vector3(21.5, 0, 39.4),
        floor: 1,
        onCompleteEvent: 'm0_suspects_flee',
      },
      {
        id: 'm0-stop-suspects',
        type: 'interact',
        title: 'Stop the fleeing thieves ([E] up close or draw pistol [1])',
        titleKey: 'm0.obj.stop',
        targetId: 'm0-suspects-stopped',
        dynamicTargetKey: 'm0_suspects',
        targetPos: new THREE.Vector3(21.5, 0, 39.4),
        floor: 1,
        completionDialogue: {
          speaker: 'Kfir',
          speakerKey: 'speaker.KFIR',
          lines: [
            {
              speaker: 'KFIR',
              speakerKey: 'speaker.KFIR',
              text: 'Manager, copy? Three car thieves stopped in the lot, Lior\'s Jimmy Choo accounted for. Send the police to pick them up before they start admiring paint jobs again.',
              textKey: 'm0.done.1',
            },
            {
              speaker: 'SHIFT MANAGER',
              speakerKey: 'speaker.SHIFT MANAGER',
              text: 'Copy, Kfir—police are on their way to the lot. Keep the three of them right there and do not let anyone spray anything.',
              textKey: 'm0.done.2',
            },
          ],
        },
      },
      {
        id: 'm0-police-pickup',
        type: 'interact',
        title: 'Wait for the police to collect the thieves',
        titleKey: 'm0.obj.police',
        hideMarker: true,
        targetId: 'm0-police-done',
        targetPos: new THREE.Vector3(21.5, 0, 39.4),
        floor: 1,
        onStartEvent: 'm0_police_arrive',
      },
      {
        id: 'm0-recover-perfume',
        type: 'collect',
        title: "Pick up Lior's Jimmy Choo bottle",
        titleKey: 'm0.obj.perfume',
        targetId: 'm0-jimmy-choo-bottle',
        // 'm0_perfume' is added to DynamicTargetKey by the thieves/police system (part B).
        dynamicTargetKey: 'm0_perfume',
        targetPos: new THREE.Vector3(21.5, 0, 39.4),
        floor: 1,
        completionDialogue: {
          speaker: 'Kfir',
          speakerKey: 'speaker.KFIR',
          lines: [
            {
              speaker: 'KFIR',
              speakerKey: 'speaker.KFIR',
              text: 'Got it—one Jimmy Choo, slightly shaken, still smelling like Lior before a wedding. Let us get you home, little guy.',
              textKey: 'm0.perfumeDone.1',
            },
          ],
        },
      },
      {
        id: 'm0-return-lior',
        type: 'talk_npc',
        title: 'Return the Jimmy Choo to Lior by Checkout',
        titleKey: 'm0.obj.return',
        targetIds: ['friend-lior'],
        floor: WORLD_ANCHORS.friends.lior.floor,
        targetNpcPositions: {
          'friend-lior': WORLD_ANCHORS.friends.lior.position.clone(),
        },
        npcDialogues: {
          'friend-lior': [
            {
              speaker: 'LIOR',
              speakerKey: 'speaker.LIOR',
              text: 'Is that...? Kfir. KFIR. That is my Jimmy Choo! You brought him back! Come here, let me check he still smells like a king—',
              textKey: 'm0.return.1',
            },
            {
              speaker: 'KFIR',
              speakerKey: 'speaker.KFIR',
              text: 'Lior, wait, not in my face— *cough cough* —okay. Yep. Still a king. A very strong, very close king.',
              textKey: 'm0.return.2',
            },
            {
              speaker: 'LIOR',
              speakerKey: 'speaker.LIOR',
              text: 'You saved my honor, brother. Tonight I walk in smelling like a Bukharian prince, and it is all because of you.',
              textKey: 'm0.return.3',
            },
            {
              speaker: 'KFIR',
              speakerKey: 'speaker.KFIR',
              text: 'Anytime. Just... maybe keep the prince in the glovebox from now on, not on display for every thief in row B.',
              textKey: 'm0.return.4',
            },
          ],
        },
        completionDialogue: {
          speaker: 'Shift Manager',
          speakerKey: 'speaker.SHIFT MANAGER',
          lines: [
            {
              speaker: 'SHIFT MANAGER',
              speakerKey: 'speaker.SHIFT MANAGER',
              text: 'Kfir, police confirmed the pickup and Lior just floated past Checkout smelling like a wedding hall. Outstanding work—$850 bonus logged.',
              textKey: 'm0.return.5',
            },
            {
              speaker: 'KFIR',
              speakerKey: 'speaker.KFIR',
              text: 'Copy that. One perfume saved, one Bukharian restored. Standing by for the next call.',
              textKey: 'm0.return.6',
            },
          ],
        },
      },
    ],
    reward: {
      money: 850,
    },
    completionMessage:
      "Lior's Jimmy Choo returned safe and sound! Thieves arrested, Bukharian honor restored, $850 bonus earned.",
    completionMessageKey: 'm0.complete',
  },
  {
    id: 'mission-01',
    number: 1,
    title: 'ANOTHER DAY AT IKEA',
    titleKey: 'm1.title',
    description: 'Start your 08:00 AM security shift and investigate motion on Camera 04.',
    descriptionKey: 'm1.desc',
    openingDialogue: {
      title: 'Shift Start — 08:00 AM',
      titleKey: 'm1.openTitle',
      lines: [
        {
          speaker: 'SHIFT MANAGER',
          speakerKey: 'speaker.SHIFT MANAGER',
          text: 'Morning, Kfir. Everything quiet over there?',
          textKey: 'm1.open.1',
        },
        { speaker: 'KFIR', speakerKey: 'speaker.KFIR', text: 'Yeah. So far.', textKey: 'm1.open.2' },
        {
          speaker: 'SECURITY SYSTEM',
          speakerKey: 'speaker.SECURITY SYSTEM',
          text: 'CAMERA 04 — MOTION DETECTED in the Self-Serve Warehouse!',
          textKey: 'm1.open.3',
        },
        {
          speaker: 'SHIFT MANAGER',
          speakerKey: 'speaker.SHIFT MANAGER',
          text: 'Check Camera 04 on your desk terminal, grab your security radio, and go check the Warehouse.',
          textKey: 'm1.open.4',
        },
      ],
    },
    objectives: [
      {
        id: 'm1-check-cam04',
        type: 'inspect_camera',
        title: 'Inspect Camera 04 (Warehouse) on the control desk computer',
        titleKey: 'm1.obj.cam04',
        targetCamIndex: 3,
        targetPos: WORLD_ANCHORS.controlRoom.computer.position.clone(),
        floor: WORLD_ANCHORS.controlRoom.computer.floor,
      },
      {
        id: 'm1-pickup-radio',
        type: 'interact',
        title: 'Pick up the security radio',
        titleKey: 'm1.obj.radio',
        targetId: 'm1-radio',
        targetPos: WORLD_ANCHORS.controlRoom.m1Radio.position.clone(),
        floor: WORLD_ANCHORS.controlRoom.m1Radio.floor,
      },
      {
        id: 'm1-leave-control',
        type: 'reach_location',
        title: 'Open the door and leave the control room',
        titleKey: 'm1.obj.leave',
        targetPos: WORLD_ANCHORS.controlRoom.eastDoorExit.position.clone(),
        floor: WORLD_ANCHORS.controlRoom.eastDoorExit.floor,
        radius: 2.2,
      },
      {
        id: 'm1-reach-warehouse',
        type: 'reach_location',
        title: 'Reach the Self-Serve Warehouse',
        titleKey: 'm1.obj.reachWh',
        targetPos: WORLD_ANCHORS.warehouse.entrance.position.clone(),
        floor: WORLD_ANCHORS.warehouse.entrance.floor,
        radius: 2.8,
      },
      {
        id: 'm1-investigate-clue',
        type: 'interact',
        title: 'Halt & inspect the loose Aisle 02 pallet cart ([E] or shoot wheel chock)',
        titleKey: 'm1.obj.clue',
        targetId: 'm1-warehouse-clue',
        targetPos: WORLD_ANCHORS.warehouse.m1Clue.position.clone(),
        floor: WORLD_ANCHORS.warehouse.m1Clue.floor,
        completionDialogue: {
          speaker: 'Kfir',
          speakerKey: 'speaker.KFIR',
          lines: [
            {
              speaker: 'KFIR',
              speakerKey: 'speaker.KFIR',
              text: 'Sheared wheel-lock pin on this Aisle 02 pallet cart... Wait—something much heavier just tore loose down Aisle 01!',
              textKey: 'm1.clueDone.1',
            },
          ],
        },
      },
    ],
    reward: {
      money: 150,
    },
    completionMessage: 'First patrol complete! Wait... what was that noise down Aisle 01?',
    completionMessageKey: 'm1.complete',
  },
  {
    id: 'mission-02',
    number: 2,
    title: 'WAREHOUSE INCIDENT',
    titleKey: 'm2.title',
    description: 'A giant loaded furniture cart is tearing through the Warehouse!',
    descriptionKey: 'm2.desc',
    openingRadioMessage: {
      sender: 'SHIFT MANAGER',
      senderKey: 'speaker.SHIFT MANAGER',
      text: 'Kfir! A massive furniture cart just broke loose in the Warehouse! Stop it before it flattens Aisle 03!',
      textKey: 'm2.phone',
    },
    objectives: [
      {
        id: 'm2-reach-incident',
        type: 'reach_location',
        title: 'Reach the Warehouse incident location',
        titleKey: 'm2.obj.reach',
        targetPos: WORLD_ANCHORS.warehouse.m2Reach.position.clone(),
        floor: WORLD_ANCHORS.warehouse.m2Reach.floor,
        radius: 2.8,
        onCompleteEvent: 'm2_start_cart',
      },
      {
        id: 'm2-follow-cart',
        type: 'reach_location',
        title: 'Dodge falling boxes and chase the runaway cart',
        titleKey: 'm2.obj.follow',
        dynamicTargetKey: 'm2_cart',
        chaseDistance: 4.5,
        minTravelDistance: 8,
        targetPos: new THREE.Vector3(25.5, 0, -24.0),
        floor: 1,
      },
      {
        id: 'm2-stop-cart',
        type: 'interact',
        title: 'Stop the runaway cart ([E] up close or shoot its orange brake latch)',
        titleKey: 'm2.obj.stop',
        dynamicTargetKey: 'm2_cart',
        targetId: 'm2-runaway-cart',
        targetPos: new THREE.Vector3(26.0, 0, -20.5),
        floor: 1,
      },
      {
        id: 'm2-investigate-cause',
        type: 'interact',
        title: 'Inspect the cart clipboard',
        titleKey: 'm2.obj.cause',
        dynamicTargetKey: 'm2_clipboard',
        targetId: 'm2-cart-clipboard',
        targetPos: new THREE.Vector3(24.8, 0, -19.5),
        floor: 1,
        completionDialogue: {
          speaker: 'Kfir',
          speakerKey: 'speaker.KFIR',
          lines: [
            {
              speaker: 'KFIR',
              speakerKey: 'speaker.KFIR',
              text: 'No brake lock engaged... Who leaves a cart like that?!',
              textKey: 'm2.causeDone.1',
            },
          ],
        },
      },
    ],
    reward: {
      money: 250,
      itemId: 'golden-wrench',
      itemName: 'Golden Flat-Pack Wrench',
      itemNameKey: 'item.golden-wrench',
    },
    completionMessage: 'You halted the runaway cart and saved the KALLAX stock!',
    completionMessageKey: 'm2.complete',
  },
  {
    id: 'mission-03',
    number: 3,
    title: 'THE MISSING WATCH',
    titleKey: 'm3.title',
    description:
      'An 18k gold Rolex Daytona disappeared from the Showroom. Question staff and inspect clues to track it down.',
    descriptionKey: 'm3.desc',
    openingRadioMessage: {
      sender: 'SHIFT MANAGER',
      senderKey: 'speaker.SHIFT MANAGER',
      text: 'Showroom desk call: a customer says an 18k gold Rolex Daytona vanished near the MALM beds. Head upstairs and check in with Danny.',
      textKey: 'm3.phone',
    },
    openingDialogue: {
      title: 'Showroom Radio Call',
      titleKey: 'm3.openTitle',
      lines: [
        {
          speaker: 'SHIFT MANAGER',
          speakerKey: 'speaker.SHIFT MANAGER',
          text: 'Kfir, copy on the radio? While you wrap up at the lot, Danny just called from Floor 2 Showroom—an 18k gold Rolex Daytona disappeared near the MALM beds.',
          textKey: 'm3.open.1',
        },
        {
          speaker: 'KFIR',
          speakerKey: 'speaker.KFIR',
          text: 'Great, I barely brushed the parking-lot dust off my boots. Tell Danny I am heading straight upstairs to the Showroom.',
          textKey: 'm3.open.2',
        },
      ],
    },
    objectives: [
      {
        id: 'm3-reach-showroom',
        type: 'reach_location',
        title: 'Head to Floor 2 Showroom (or check CAM 01 on the Control Room PC)',
        titleKey: 'm3.obj.reach',
        targetPos: WORLD_ANCHORS.showroomF2.livingRoom.position.clone(),
        floor: WORLD_ANCHORS.showroomF2.livingRoom.floor,
        radius: 2.8,
      },
      {
        id: 'm3-gather-clues',
        type: 'talk_npc',
        title: 'Gather 2 leads from Showroom staff, Mor, or CAM 01',
        titleKey: 'm3.obj.clues',
        requiredCount: 2,
        targetIds: ['employee-danny', 'employee-maya', 'employee-yossi', 'friend-mor'],
        targetNpcPositions: {
          'employee-danny': WORLD_ANCHORS.showroom.danny.position.clone(),
          'employee-maya': WORLD_ANCHORS.showroom.maya.position.clone(),
          'employee-yossi': WORLD_ANCHORS.warehouse.yossi.position.clone(),
          'friend-mor': WORLD_ANCHORS.friends.mor.position.clone(),
        },
        npcDialogues: {
          'friend-mor': [
            {
              speaker: 'MOR',
              speakerKey: 'speaker.MOR',
              text: 'Bro, some guy in a loud blazer was hanging by the MALM bed with an empty green watch box, muttering that he was starving. I thought he was just looking for lunch.',
              textKey: 'm3.mor.1',
            },
            {
              speaker: 'KFIR',
              speakerKey: 'speaker.KFIR',
              text: 'Empty green box by the MALM bed, and he was starving? That sounds like the Daytona. Thanks, Mor.',
              textKey: 'm3.mor.2',
            },
          ],
          'employee-danny': [
            {
              speaker: 'DANNY (SHOWROOM)',
              speakerKey: 'speaker.DANNY (SHOWROOM)',
              text: 'Kfir, thank god you are here. I keep staring at this empty case like the watch is going to come back. A customer left a gold Rolex by the MALM bed, and now it is gone. Management has been on me nonstop.',
              textKey: 'm3.danny.1',
            },
            {
              speaker: 'KFIR',
              speakerKey: 'speaker.KFIR',
              text: 'A Daytona? Okay. I will start at that bedroom display. If someone else saw anything, I will come find you.',
              textKey: 'm3.danny.2',
            },
          ],
          'employee-maya': [
            {
              speaker: 'MAYA (LIVING ROOM)',
              speakerKey: 'speaker.MAYA (LIVING ROOM)',
              text: 'Danny already told you? Then yes. Someone hurried past the living room with that empty MALM watch box, and he looked really hungry.',
              textKey: 'm3.maya.1',
            },
            {
              speaker: 'KFIR',
              speakerKey: 'speaker.KFIR',
              text: 'Got it. Gold Rolex, MALM, and he looked hungry. I will check that box.',
              textKey: 'm3.maya.2',
            },
          ],
          'employee-yossi': [
            {
              speaker: 'YOSSI (WAREHOUSE)',
              speakerKey: 'speaker.YOSSI (WAREHOUSE)',
              text: 'A gold Rolex? No. Nothing like that came through my warehouse. If it vanished upstairs, I would start at the MALM display.',
              textKey: 'm3.yossi.1',
            },
            {
              speaker: 'KFIR',
              speakerKey: 'speaker.KFIR',
              text: 'Thanks. Warehouse looks clean, so I am heading up to the bedroom display.',
              textKey: 'm3.yossi.2',
            },
          ],
        },
        npcDialogueResolver: {
          'employee-danny': (inv) =>
            inv.hasSpokenTo('employee-maya')
              ? [
                  {
                    speaker: 'DANNY (SHOWROOM)',
                    speakerKey: 'speaker.DANNY (SHOWROOM)',
                    text: 'Maya saw him too? Alright, then I am not imagining it. Empty case, someone rushing off, and he looked starving. Please check MALM before this gets worse.',
                    textKey: 'm3.dannyAfterMaya.1',
                  },
                  {
                    speaker: 'KFIR',
                    speakerKey: 'speaker.KFIR',
                    text: 'Yeah. I am going there now. You stay on the floor, okay?',
                    textKey: 'm3.dannyAfterMaya.2',
                  },
                ]
              : [
                  {
                    speaker: 'DANNY (SHOWROOM)',
                    speakerKey: 'speaker.DANNY (SHOWROOM)',
                    text: 'Kfir, thank god you are here. I keep staring at this empty case like the watch is going to come back. A customer left a gold Rolex by the MALM bed, and now it is gone. Management has been on me nonstop.',
                    textKey: 'm3.danny.1',
                  },
                  {
                    speaker: 'KFIR',
                    speakerKey: 'speaker.KFIR',
                    text: 'A Daytona? Okay. I will start at that bedroom display. If someone else saw anything, I will come find you.',
                    textKey: 'm3.danny.2',
                  },
                ],
          'employee-maya': (inv) =>
            inv.hasSpokenTo('employee-danny')
              ? [
                  {
                    speaker: 'MAYA (LIVING ROOM)',
                    speakerKey: 'speaker.MAYA (LIVING ROOM)',
                    text: 'Danny already told you? Then yes. Someone hurried past the living room with that empty MALM watch box, and he looked really hungry.',
                    textKey: 'm3.maya.1',
                  },
                  {
                    speaker: 'KFIR',
                    speakerKey: 'speaker.KFIR',
                    text: 'Got it. Gold Rolex, MALM, and he looked hungry. I will check that box.',
                    textKey: 'm3.maya.2',
                  },
                ]
              : [
                  {
                    speaker: 'MAYA (LIVING ROOM)',
                    speakerKey: 'speaker.MAYA (LIVING ROOM)',
                    text: 'I did not want to make a scene, but someone rushed past the living room with an empty watch box from the MALM bed. He looked starving.',
                    textKey: 'm3.mayaBeforeDanny.1',
                  },
                  {
                    speaker: 'KFIR',
                    speakerKey: 'speaker.KFIR',
                    text: 'An empty box, and he looked hungry? I will check that display, and I will ask Danny too.',
                    textKey: 'm3.mayaBeforeDanny.2',
                  },
                ],
        },
      },
      {
        id: 'm3-inspect-watch-box',
        type: 'interact',
        title: 'Search the MALM bedroom display for clues',
        titleKey: 'm3.obj.box',
        hideMarker: true,
        targetId: 'm3-watch-box-clue',
        targetPos: WORLD_ANCHORS.showroom.malmWatchBox.position.clone(),
        floor: WORLD_ANCHORS.showroom.malmWatchBox.floor,
        completionDialogue: {
          speaker: 'Kfir',
          speakerKey: 'speaker.KFIR',
          lines: [
            {
              speaker: 'KFIR',
              speakerKey: 'speaker.KFIR',
              text: 'An empty green Rolex Daytona presentation case... with a Swedish meatball napkin and receipt from the IKEA Restaurant counter! That is where it went!',
              textKey: 'm3.boxDone.1',
            },
          ],
        },
      },
      {
        id: 'm3-find-watch',
        type: 'collect',
        title: 'Follow the Restaurant clue to find the gold Rolex Daytona',
        titleKey: 'm3.obj.watch',
        hideMarker: true,
        targetId: 'm3-missing-watch',
        targetPos: WORLD_ANCHORS.restaurant.missingWatch.position.clone(),
        floor: WORLD_ANCHORS.restaurant.missingWatch.floor,
      },
      {
        id: 'm3-return-watch',
        type: 'talk_npc',
        title: 'Return the gold Rolex Daytona to Danny in the hall by Control',
        titleKey: 'm3.obj.return',
        targetIds: ['employee-danny'],
        floor: WORLD_ANCHORS.showroom.danny.floor,
        targetNpcPositions: {
          'employee-danny': WORLD_ANCHORS.showroom.danny.position.clone(),
        },
        npcDialogues: {
          'employee-danny': [
            {
              speaker: 'DANNY (SHOWROOM)',
              speakerKey: 'speaker.DANNY (SHOWROOM)',
              text: 'You found it? By the meatball counter? I was already practicing the speech I would give management.',
              textKey: 'm3.return.1',
            },
            {
              speaker: 'KFIR',
              speakerKey: 'speaker.KFIR',
              text: 'The VIP left it next to the jam. I will lock it in the safe.',
              textKey: 'm3.return.2',
            },
          ],
        },
      },
    ],
    reward: {
      money: 350,
      itemId: 'watch-rolex-daytona',
      itemName: 'Gold Rolex Daytona (Ref. 126508)',
      itemNameKey: 'item.watch-rolex-daytona',
    },
    completionMessage: '18k Gold Rolex Daytona recovered! Slow-Motion ability [Q] unlocked!',
    completionMessageKey: 'm3.complete',
  },
  {
    id: 'mission-04',
    number: 4,
    title: 'THE FORKLIFT CHASE',
    titleKey: 'm4.title',
    description: 'Forklift #2 is malfunctioning in the Warehouse! Hit the emergency stop switch!',
    descriptionKey: 'm4.desc',
    openingPhoneMessage: {
      sender: 'YOSSI',
      senderKey: 'speaker.YOSSI',
      text: 'EMERGENCY! Forklift #2 is out of control in the Warehouse! Get back here and hit the North wall Emergency Stop!',
      textKey: 'm4.phone',
    },
    objectives: [
      {
        id: 'm4-reach-forklift-area',
        type: 'reach_location',
        title: 'Rush to the Warehouse forklift area',
        titleKey: 'm4.obj.reach',
        targetPos: WORLD_ANCHORS.warehouse.m4Reach.position.clone(),
        floor: WORLD_ANCHORS.warehouse.m4Reach.floor,
        radius: 2.8,
        onCompleteEvent: 'm4_start_forklift',
      },
      {
        id: 'm4-follow-forklift',
        type: 'reach_location',
        title: 'Chase the runaway forklift through the Warehouse aisles',
        titleKey: 'm4.obj.follow',
        dynamicTargetKey: 'm4_forklift',
        chaseDistance: 5.5,
        minTravelDistance: 6,
        maxPlayerZ: -22,
        targetPos: new THREE.Vector3(21.0, 0, -33.5),
        floor: 1,
      },
      {
        id: 'm4-pull-emergency-switch',
        type: 'activate_switch',
        title: 'Cut Forklift #2 power: hit North Wall Switch [E] or shoot its red fuse box',
        titleKey: 'm4.obj.switch',
        targetId: 'm4-emergency-switch',
        targetPos: WORLD_ANCHORS.warehouse.m4EmergencySwitch.position.clone(),
        floor: WORLD_ANCHORS.warehouse.m4EmergencySwitch.floor,
        onCompleteEvent: 'm4_stop_forklift',
      },
      {
        id: 'm4-confirm-stopped',
        type: 'interact',
        title: 'Inspect the stopped Forklift #2',
        titleKey: 'm4.obj.confirm',
        dynamicTargetKey: 'm4_forklift',
        targetId: 'm4-forklift-inspect',
        targetPos: new THREE.Vector3(16.2, 0, -31.5),
        floor: 1,
        completionDialogue: {
          speaker: 'Yossi',
          speakerKey: 'speaker.YOSSI',
          lines: [
            {
              speaker: 'YOSSI (WAREHOUSE)',
              speakerKey: 'speaker.YOSSI (WAREHOUSE)',
              text: 'Power cut right in time! You just saved half our inventory, Kfir!',
              textKey: 'm4.confirmDone.1',
            },
            {
              speaker: 'KFIR',
              speakerKey: 'speaker.KFIR',
              text: 'Just another shift at IKEA.',
              textKey: 'm4.confirmDone.2',
            },
          ],
        },
      },
    ],
    reward: {
      money: 500,
      itemId: 'warehouse-hero-badge',
      itemName: 'Warehouse Hero Badge',
      itemNameKey: 'item.warehouse-hero-badge',
    },
    completionMessage: 'Forklift #2 shut down! Warehouse secured — ready for the next shift alert!',
    completionMessageKey: 'm4.complete',
  },
  {
    id: 'mission-05',
    number: 5,
    title: 'THE PERFUME HEIST',
    titleKey: 'm5.title',
    description:
      'A bottle of Jean Paul Gaultier Le Male Le Parfum vanished from the Showroom luxury display. Track down the clues and recover it.',
    descriptionKey: 'm5.desc',
    openingRadioMessage: {
      sender: 'SHIFT MANAGER',
      senderKey: 'speaker.SHIFT MANAGER',
      text: 'Wild catch at the gate, Kfir—while you wrapped up outside, Showroom reported a Jean Paul Gaultier Le Male Le Parfum bottle missing! Head up to the display.',
      textKey: 'm5.phone',
    },
    objectives: [
      {
        id: 'm5-reach-display',
        type: 'reach_location',
        title: 'Head to the Showroom luxury fragrance display',
        titleKey: 'm5.obj.reach',
        targetPos: WORLD_ANCHORS.showroom.m5Reach.position.clone(),
        floor: WORLD_ANCHORS.showroom.m5Reach.floor,
        radius: 2.8,
      },
      {
        id: 'm5-inspect-display',
        type: 'interact',
        title: 'Inspect the empty Le Male Le Parfum display stand',
        titleKey: 'm5.obj.inspect',
        targetId: 'm5-empty-display',
        targetPos: WORLD_ANCHORS.showroom.m5EmptyDisplay.position.clone(),
        floor: WORLD_ANCHORS.showroom.m5EmptyDisplay.floor,
        completionDialogue: {
          speaker: 'Kfir',
          speakerKey: 'speaker.KFIR',
          lines: [
            {
              speaker: 'KFIR',
              speakerKey: 'speaker.KFIR',
              text: 'Empty velvet slot, tipped price card, and sweet cardamom-vanilla clouds hanging in the air...',
              textKey: 'm5.inspectDone.1',
            },
            {
              speaker: 'KFIR',
              speakerKey: 'speaker.KFIR',
              text: 'Somebody sprayed half the tester on themselves while grabbing it. Let me question Danny and Maya.',
              textKey: 'm5.inspectDone.2',
            },
          ],
        },
      },
      {
        id: 'm5-interview-witnesses',
        type: 'talk_npc',
        title: 'Question 2 witnesses (Danny, Maya, or Lior in Checkout)',
        titleKey: 'm5.obj.witnesses',
        requiredCount: 2,
        onCompleteEvent: 'm5_start_tail',
        targetIds: ['employee-danny', 'employee-maya', 'friend-lior'],
        targetNpcPositions: {
          'employee-danny': WORLD_ANCHORS.showroom.danny.position.clone(),
          'employee-maya': WORLD_ANCHORS.showroom.maya.position.clone(),
          'friend-lior': WORLD_ANCHORS.friends.lior.position.clone(),
        },
        npcDialogues: {
          'friend-lior': [
            {
              speaker: 'LIOR',
              speakerKey: 'speaker.LIOR',
              text: 'Bro, that cloud of sweet cardamom-vanilla definitely is not my Jimmy Choo Man—a jittery guy in a bright yellow hoodie is sneaking around Market Hall clutching a blue IKEA bag!',
              textKey: 'm5.lior.1',
            },
            {
              speaker: 'KFIR',
              speakerKey: 'speaker.KFIR',
              text: 'Yellow hoodie with a blue IKEA bag in Market Hall—if I tail him discreetly, he will lead me straight to the stashed bottle.',
              textKey: 'm5.lior.2',
            },
          ],
          'employee-danny': [
            {
              speaker: 'DANNY (SHOWROOM)',
              speakerKey: 'speaker.DANNY (SHOWROOM)',
              text: 'A guy in a bright yellow hoodie bolted past here five minutes ago! I swear he smelled like sweet vanilla cologne!',
              textKey: 'm5.danny.1',
            },
            {
              speaker: 'KFIR',
              speakerKey: 'speaker.KFIR',
              text: 'Wait—you always blame guys in yellow hoodies when free coffee opens. Did Maya see anything?',
              textKey: 'm5.danny.2',
            },
            {
              speaker: 'DANNY (SHOWROOM)',
              speakerKey: 'speaker.DANNY (SHOWROOM)',
              text: 'Okay, maybe he was carrying a black sailor bottle, or maybe a thermos. Ask Maya!',
              textKey: 'm5.danny.3',
            },
          ],
          'employee-maya': [
            {
              speaker: 'MAYA (LIVING ROOM)',
              speakerKey: 'speaker.MAYA (LIVING ROOM)',
              text: 'Danny is guessing again. The yellow hoodie guy was delivery support—the real trail of Le Male Le Parfum went South toward the Checkout Hall!',
              textKey: 'm5.maya.1',
            },
            {
              speaker: 'KFIR',
              speakerKey: 'speaker.KFIR',
              text: 'Checkout Hall? Let me search down there for cologne clues.',
              textKey: 'm5.maya.2',
            },
          ],
        },
        npcDialogueResolver: {
          'employee-danny': (inv) =>
            inv.hasSpokenTo('employee-maya')
              ? [
                  {
                    speaker: 'DANNY (SHOWROOM)',
                    speakerKey: 'speaker.DANNY (SHOWROOM)',
                    text: 'I thought I saw someone in a yellow hoodie bolt past here, though Maya is right—the JPG Le Male trail clearly went South toward the Checkout Hall.',
                    textKey: 'm5.dannyAfterMaya.1',
                  },
                  {
                    speaker: 'KFIR',
                    speakerKey: 'speaker.KFIR',
                    text: 'Both accounts confirm the Checkout Hall trail. Let me track down the bottle.',
                    textKey: 'm5.dannyAfterMaya.2',
                  },
                ]
              : [
                  {
                    speaker: 'DANNY (SHOWROOM)',
                    speakerKey: 'speaker.DANNY (SHOWROOM)',
                    text: 'A guy in a bright yellow hoodie bolted past here five minutes ago! I swear he smelled like sweet vanilla cologne!',
                    textKey: 'm5.danny.1',
                  },
                  {
                    speaker: 'KFIR',
                    speakerKey: 'speaker.KFIR',
                    text: 'Wait—you always blame guys in yellow hoodies when free coffee opens. Did Maya see anything?',
                    textKey: 'm5.danny.2',
                  },
                  {
                    speaker: 'DANNY (SHOWROOM)',
                    speakerKey: 'speaker.DANNY (SHOWROOM)',
                    text: 'Okay, maybe he was carrying a black sailor bottle, or maybe a thermos. Ask Maya!',
                    textKey: 'm5.danny.3',
                  },
                ],
          'employee-maya': (inv) =>
            inv.hasSpokenTo('employee-danny')
              ? [
                  {
                    speaker: 'MAYA (LIVING ROOM)',
                    speakerKey: 'speaker.MAYA (LIVING ROOM)',
                    text: 'Danny is guessing again. The yellow hoodie guy was delivery support—the real trail of Le Male Le Parfum went South toward the Checkout Hall!',
                    textKey: 'm5.maya.1',
                  },
                  {
                    speaker: 'KFIR',
                    speakerKey: 'speaker.KFIR',
                    text: 'Checkout Hall? Let me search down there for cologne clues.',
                    textKey: 'm5.maya.2',
                  },
                ]
              : [
                  {
                    speaker: 'MAYA (LIVING ROOM)',
                    speakerKey: 'speaker.MAYA (LIVING ROOM)',
                    text: 'If you are investigating the missing Le Male Le Parfum: the guy in the yellow hoodie was just delivery support—the real trail went South toward the Checkout Hall!',
                    textKey: 'm5.mayaBeforeDanny.1',
                  },
                  {
                    speaker: 'KFIR',
                    speakerKey: 'speaker.KFIR',
                    text: 'Checkout Hall? Let me search down there for cologne clues and check with Danny too.',
                    textKey: 'm5.mayaBeforeDanny.2',
                  },
                ],
        },
      },
      {
        id: 'm5-tail-suspect',
        type: 'reach_location',
        title: 'Discreetly tail the Yellow-Hoodie Suspect on Floor 1 (keep 3m–16m back)',
        titleKey: 'm5.obj.tail',
        dynamicTargetKey: 'm5_suspect',
        chaseDistance: 17.5,
        minTravelDistance: 10.5,
        targetPos: new THREE.Vector3(18.2, 0, 5.5),
        floor: 1,
      },
      {
        id: 'm5-inspect-bag-clue',
        type: 'interact',
        title: 'Confront the Cologne Suspect ([E] / warning shot) or check his dropped bag',
        titleKey: 'm5.obj.bag',
        hideMarker: true,
        targetId: 'm5-clue-bag',
        targetPos: WORLD_ANCHORS.checkout.bagClue.position.clone(),
        floor: WORLD_ANCHORS.checkout.bagClue.floor,
        completionDialogue: {
          speaker: 'Kfir',
          speakerKey: 'speaker.KFIR',
          lines: [
            {
              speaker: 'KFIR',
              speakerKey: 'speaker.KFIR',
              text: 'Busted! A blue IKEA bag soaked in Le Male Le Parfum and a full confession:',
              textKey: 'm5.bagDone.1',
            },
            {
              speaker: 'KFIR',
              speakerKey: 'speaker.KFIR',
              text: '"Stashed the JPG Le Male bottle behind East Checkout Lane 4 until break time." Let us go grab it!',
              textKey: 'm5.bagDone.2',
            },
          ],
        },
      },
      {
        id: 'm5-recover-perfume',
        type: 'collect',
        title: 'Recover JPG Le Male Le Parfum behind East Checkout Lane 4',
        titleKey: 'm5.obj.recover',
        hideMarker: true,
        targetId: 'm5-jpg-le-male-bottle',
        targetPos: WORLD_ANCHORS.checkout.jpgLeMale.position.clone(),
        floor: WORLD_ANCHORS.checkout.jpgLeMale.floor,
        onCompleteEvent: 'm5_collect_perfume',
        completionDialogue: {
          speaker: 'Kfir',
          speakerKey: 'speaker.KFIR',
          lines: [
            {
              speaker: 'KFIR',
              speakerKey: 'speaker.KFIR',
              text: 'Found it! Smells like black cardamom, vanilla, and terrible getaway planning. Time to report back to Danny.',
              textKey: 'm5.recoverDone.1',
            },
          ],
        },
      },
      {
        id: 'm5-report-back',
        type: 'talk_npc',
        title: 'Report back to Danny in the Showroom',
        titleKey: 'm5.obj.report',
        targetIds: ['employee-danny'],
        floor: WORLD_ANCHORS.showroom.danny.floor,
        targetNpcPositions: {
          'employee-danny': WORLD_ANCHORS.showroom.danny.position.clone(),
        },
        npcDialogues: {
          'employee-danny': [
            {
              speaker: 'DANNY (SHOWROOM)',
              speakerKey: 'speaker.DANNY (SHOWROOM)',
              text: 'You recovered Le Male Le Parfum! Good thing—the Shift Manager told me the promo bottle actually belongs to Security now.',
              textKey: 'm5.report.1',
            },
            {
              speaker: 'KFIR',
              speakerKey: 'speaker.KFIR',
              text: 'Finally, a bonus that smells better than meatball gravy.',
              textKey: 'm5.report.2',
            },
            {
              speaker: 'DANNY (SHOWROOM)',
              speakerKey: 'speaker.DANNY (SHOWROOM)',
              text: 'Good shift hustle, Kfir. Things are calm for a bit—swing back to the Control Room and take your lunch break.',
              textKey: 'm5.report.3',
            },
          ],
        },
      },
    ],
    reward: {
      money: 600,
      itemId: 'perfume-jpg-le-male',
      itemName: 'JPG Le Male Le Parfum',
      itemNameKey: 'item.perfume-jpg-le-male',
    },
    completionMessage: 'Jean Paul Gaultier Le Male Le Parfum recovered and added to your Perfume Collection!',
    completionMessageKey: 'm5.complete',
  },
  {
    id: 'mission-07',
    number: 7,
    title: 'STEAK EMERGENCY',
    titleKey: 'm7.title',
    description:
      'Return to the Control Room for your lunch break—and head down to the Floor 2 restaurant after your Wolt order goes missing.',
    descriptionKey: 'm7.desc',
    openingPhoneMessage: {
      sender: 'AVI (SECURITY)',
      senderKey: 'speaker.AVI (SECURITY)',
      text: 'Avi here—store feeds are quiet. Clock your break back in the Control Room and go eat your Wolt order at the staff table upstairs before it goes cold.',
      textKey: 'm7.phone',
    },
    objectives: [
      {
        id: 'm7-return-control',
        type: 'reach_location',
        title: 'Return to the Control Room to start your lunch break',
        titleKey: 'm7.obj.returnControl',
        phaseTitle: 'LUNCH BREAK',
        phaseTitleKey: 'm7.phase.lunch',
        targetPos: WORLD_ANCHORS.controlRoom.spawn.position.clone(),
        floor: 1,
        radius: 4.5,
        completionDialogue: {
          speaker: 'AVI (SECURITY)',
          speakerKey: 'speaker.AVI (SECURITY)',
          lines: [
            {
              speaker: 'AVI (SECURITY)',
              speakerKey: 'speaker.AVI (SECURITY)',
              text: 'All calm on the screens, Kfir. You earned your break—your Wolt bag is waiting on the staff table upstairs in the restaurant.',
              textKey: 'm7.ctrlDone.1',
            },
            {
              speaker: 'KFIR',
              speakerKey: 'speaker.KFIR',
              text: 'Music to my ears. Heading upstairs before someone eyes my fries.',
              textKey: 'm7.ctrlDone.2',
            },
          ],
        },
      },
      {
        id: 'm7-check-wolt',
        type: 'interact',
        title: 'Check your Wolt lunch order at the upstairs staff corridor table ([E])',
        titleKey: 'm7.obj.wolt',
        phaseTitle: 'LUNCH BREAK',
        phaseTitleKey: 'm7.phase.lunch',
        targetId: 'm7-wolt-bag',
        targetPos: WORLD_ANCHORS.floor3.woltOrder.position.clone(),
        floor: WORLD_ANCHORS.floor3.woltOrder.floor,
        completionDialogue: {
          speaker: 'KFIR',
          speakerKey: 'speaker.KFIR',
          lines: [
            {
              speaker: 'KFIR',
              speakerKey: 'speaker.KFIR',
              text: 'Wait... the blue Wolt bag is wide open, my name is still on the receipt, and there are literally three cold fries left inside!',
              textKey: 'm7.wolt.1',
            },
            {
              speaker: 'KFIR',
              speakerKey: 'speaker.KFIR',
              text: 'Somebody demolished half my shawarma and licked the garlic dip clean. Unbelievable—not even safe at the staff table upstairs.',
              textKey: 'm7.wolt.2',
            },
            {
              speaker: 'KFIR',
              speakerKey: 'speaker.KFIR',
              text: 'Fine. No way I am finishing this shift hungry—I will grab something hot at the restaurant counter.',
              textKey: 'm7.wolt.3',
            },
          ],
        },
      },
      {
        id: 'm7-reach-kitchen',
        type: 'reach_location',
        title: 'Head down to the Floor 2 IKEA Restaurant for lunch',
        titleKey: 'm7.obj.reach',
        phaseTitle: 'LUNCH BREAK',
        phaseTitleKey: 'm7.phase.lunch',
        targetPos: WORLD_ANCHORS.restaurant.steakStation.position.clone(),
        floor: 2,
        radius: 4.5,
        completionDialogue: {
          speaker: 'KFIR',
          speakerKey: 'speaker.KFIR',
          lines: [
            {
              speaker: 'KFIR',
              speakerKey: 'speaker.KFIR',
              text: 'Hold on—do you smell burning butter and garlic? Something is smoking on that cast-iron skillet behind the counter!',
              textKey: 'm7.discover.1',
            },
            {
              speaker: 'SHIFT MANAGER',
              speakerKey: 'speaker.SHIFT MANAGER',
              text: 'Kfir! Thank goodness you came down for lunch—our grill cook ran to grab stock and a thick ribeye is seconds from setting off the sprinklers!',
              textKey: 'm7.discover.2',
            },
            {
              speaker: 'KFIR',
              speakerKey: 'speaker.KFIR',
              text: 'Zero luck with lunch today, huh? Stand back—I will flip and sear it to Medium myself before I eat.',
              textKey: 'm7.discover.3',
            },
          ],
        },
      },
      {
        id: 'm7-cook-steak',
        type: 'interact',
        title: 'Save & sear the steak to Medium in Steak Master ([E] at the skillet)',
        titleKey: 'm7.obj.cook',
        targetId: 'm7-steak-complete',
        targetPos: WORLD_ANCHORS.restaurant.steakStation.position.clone(),
        floor: 2,
        completionDialogue: {
          speaker: 'Kfir',
          speakerKey: 'speaker.KFIR',
          lines: [
            {
              speaker: 'KFIR',
              speakerKey: 'speaker.KFIR',
              text: 'Medium perfection—golden crust, butter-basted with garlic and rosemary, zero sprinkler disaster.',
              textKey: 'm7.done.1',
            },
            {
              speaker: 'SHIFT MANAGER',
              speakerKey: 'speaker.SHIFT MANAGER',
              text: 'You saved our kitchen—lunch is on the house, plus I just logged a $700 bonus and the Golden Steak trophy on your tab!',
              textKey: 'm7.done.2',
            },
          ],
        },
      },
    ],
    reward: {
      money: 700,
      itemId: 'golden-steak',
      itemName: 'Golden Steak',
      itemNameKey: 'item.golden-steak',
    },
    completionMessage: 'Steak Emergency solved! You saved the kitchen, got a proper lunch, and earned $700 + the Golden Steak trophy!',
    completionMessageKey: 'm7.complete',
  },
  {
    id: 'mission-08',
    number: 8,
    title: 'SECURITY BREACH',
    titleKey: 'm8.title',
    description:
      'Coordinated security breach across the store! Sweep CCTV cameras, secure tampered hardware on Floor 1 & Floor 2, and stop the intruders in the Parking Lot.',
    descriptionKey: 'm8.desc',
    openingPhoneMessage: {
      sender: 'SECURITY SYSTEM',
      senderKey: 'speaker.SECURITY SYSTEM',
      text: 'BREACH ALERT: Perimeter door forced and CCTV telemetry spiked across Warehouse CAM 04 and Parking Lot CAM 02!',
      textKey: 'm8.phone',
    },
    openingDialogue: {
      title: 'Priority Breach Alert',
      titleKey: 'm8.openTitle',
      lines: [
        {
          speaker: 'SECURITY SYSTEM',
          speakerKey: 'speaker.SECURITY SYSTEM',
          text: 'INTRUSION ALERT — Warehouse Zone 04 and Loading Perimeter Zone 02 triggered simultaneous tamper sensors.',
          textKey: 'm8.open.1',
        },
        {
          speaker: 'SHIFT MANAGER',
          speakerKey: 'speaker.SHIFT MANAGER',
          text: 'Kfir, first those guys snooping around the Parking Lot and now forced-door tamper alarms—get to the Control Room terminal and check CAM 04 and CAM 02 right now!',
          textKey: 'm8.open.2',
        },
        {
          speaker: 'KFIR',
          speakerKey: 'speaker.KFIR',
          text: 'Heading back to the Control Room terminal right now. Sidearm is ready in case they are still inside.',
          textKey: 'm8.open.3',
        },
      ],
    },
    objectives: [
      {
        id: 'm8-cctv-sweep',
        type: 'inspect_camera',
        title: 'Inspect CAM 04 (Warehouse) & CAM 02 (Parking Lot) on the security terminal',
        titleKey: 'm8.obj.cctv',
        requiredCamIndices: [3, 1],
        targetPos: WORLD_ANCHORS.controlRoom.computer.position.clone(),
        floor: WORLD_ANCHORS.controlRoom.computer.floor,
        completionDialogue: {
          speaker: 'KFIR',
          speakerKey: 'speaker.KFIR',
          lines: [
            {
              speaker: 'KFIR',
              speakerKey: 'speaker.KFIR',
              text: 'Two intruders—one prowling Warehouse Aisle 02 and a second staging by a dark van outside! Starting in the Warehouse before they cut the power.',
              textKey: 'm8.cctvDone.1',
            },
          ],
        },
      },
      {
        id: 'm8-warehouse-breach',
        type: 'interact',
        title: 'Inspect & disarm the tampered Warehouse junction box ([E] or shoot fuse lock)',
        titleKey: 'm8.obj.wh',
        targetId: 'm8-wh-junction',
        targetPos: new THREE.Vector3(22.5, 0, -25.0),
        floor: 1,
        onStartEvent: 'm8_stage_warehouse',
        onCompleteEvent: 'm8_wh_secured',
        completionDialogue: {
          speaker: 'KFIR',
          speakerKey: 'speaker.KFIR',
          lines: [
            {
              speaker: 'KFIR',
              speakerKey: 'speaker.KFIR',
              text: 'Lookout bolted toward the exit, and he planted a signal jammer on Floor 2 to blind Showroom feeds. Heading upstairs!',
              textKey: 'm8.whDone.1',
            },
          ],
        },
      },
      {
        id: 'm8-f2-trace',
        type: 'interact',
        title: 'Disable the Floor 2 Showroom signal jammer ([E] or shoot antenna)',
        titleKey: 'm8.obj.f2',
        targetId: 'm8-f2-jammer',
        targetPos: new THREE.Vector3(33.6, 5.8, 2.2),
        floor: 2,
        onStartEvent: 'm8_stage_f2',
        onCompleteEvent: 'm8_jammer_disabled',
        completionDialogue: {
          speaker: 'KFIR',
          speakerKey: 'speaker.KFIR',
          lines: [
            {
              speaker: 'KFIR',
              speakerKey: 'speaker.KFIR',
              text: 'Jammer is dead! Sensors pinged both intruders regrouping by their dark van in the Parking Lot—time to end this.',
              textKey: 'm8.f2Done.1',
            },
          ],
        },
      },
      {
        id: 'm8-confront-intruders',
        type: 'interact',
        title: 'Neutralize both intruders in the Parking Lot (shoot 3x or [E] up close)',
        titleKey: 'm8.obj.confront',
        targetId: 'm8-intruders-neutralized',
        dynamicTargetKey: 'm8_intruders',
        targetPos: new THREE.Vector3(24.5, 0, 44.5),
        floor: 1,
        onStartEvent: 'm8_stage_confront',
        completionDialogue: {
          speaker: 'KFIR',
          speakerKey: 'speaker.KFIR',
          lines: [
            {
              speaker: 'KFIR',
              speakerKey: 'speaker.KFIR',
              text: 'Both intruders are down and zip-tied! Now secure the stolen hardware duffel before backup clears the lot.',
              textKey: 'm8.confrontDone.1',
            },
          ],
        },
      },
      {
        id: 'm8-secure-loot',
        type: 'interact',
        title: 'Recover the stolen security hardware bag ([E])',
        titleKey: 'm8.obj.loot',
        targetId: 'm8-stolen-duffel',
        dynamicTargetKey: 'm8_loot',
        targetPos: new THREE.Vector3(24.2, 0, 45.2),
        floor: 1,
        onCompleteEvent: 'm8_resolved',
        completionDialogue: {
          speaker: 'SHIFT MANAGER',
          speakerKey: 'speaker.SHIFT MANAGER',
          lines: [
            {
              speaker: 'KFIR',
              speakerKey: 'speaker.KFIR',
              text: 'Breach neutralized—intruders contained outside and all stolen hardware recovered.',
              textKey: 'm8.resolveDone.1',
            },
            {
              speaker: 'SHIFT MANAGER',
              speakerKey: 'speaker.SHIFT MANAGER',
              text: 'Outstanding work, Kfir! Police are taking custody at the gate, and we’re awarding you the Chief Security Badge plus $1,000.',
              textKey: 'm8.resolveDone.2',
            },
          ],
        },
      },
    ],
    reward: {
      money: 1000,
      itemId: 'security-commendation',
      itemName: 'IKEA Chief Security Badge',
      itemNameKey: 'item.security-commendation',
    },
    completionMessage:
      'Security Breach resolved! You neutralized the break-in across the store, earned $1,000, and unlocked the IKEA Chief Security Badge!',
    completionMessageKey: 'm8.complete',
  },
  {
    id: 'mission-09',
    number: 9,
    title: 'THE LAST SHIFT',
    titleKey: 'm9.title',
    description: 'The shift is ending. Get home to Shiran.',
    descriptionKey: 'm9.desc',
    objectives: [
      {
        id: 'm9-hang-up',
        type: 'interact',
        title: 'Hear the Shift Manager on the radio — then switch it off',
        titleKey: 'm9.obj.hangup',
        hideMarker: true,
        targetId: 'm9-manager-call',
      },
      {
        id: 'm9-leave-store',
        type: 'reach_location',
        title: 'Leave the store',
        titleKey: 'm9.obj.leave',
        targetPos: WORLD_ANCHORS.checkout.mainEntrance.position.clone(),
        floor: 1,
        radius: 6.0,
      },
      {
        id: 'm9-find-car',
        type: 'reach_location',
        title: "Find Kfir's car in the Parking Lot",
        titleKey: 'm9.obj.car',
        targetPos: WORLD_ANCHORS.parking.kfirCar.position.clone(),
        floor: 1,
        radius: 4.8,
      },
      {
        id: 'm9-drive-home',
        type: 'reach_location',
        title: 'Drive home to Shiran',
        titleKey: 'm9.obj.home',
        targetPos: WORLD_ANCHORS.home.frontDoor.position.clone(),
        floor: 1,
        radius: 4.6,
        minPlayerZ: 90,
      },
    ],
    reward: {
      money: 1000,
    },
    completionMessage: 'KFIR HAS SURVIVED ANOTHER SHIFT.',
    completionMessageKey: 'ending.survived',
  },
  {
    id: 'mission-10',
    number: 10,
    title: 'CODE BROWN',
    titleKey: 'm10.title',
    description:
      'A sudden stomach emergency strikes! Rush to the Floor 2 restroom before catastrophe strikes.',
    descriptionKey: 'm10.desc',
    openingPhoneMessage: {
      sender: 'KFIR',
      senderKey: 'speaker.KFIR',
      text: 'Ugh... that food is not sitting well. Code Brown! Need to get to the Floor 2 restroom right now!',
      textKey: 'm10.phone',
    },
    openingDialogue: {
      title: 'Sudden Emergency',
      titleKey: 'm10.openTitle',
      lines: [
        {
          speaker: 'KFIR',
          speakerKey: 'speaker.KFIR',
          text: 'Ugh... my stomach is making sounds that violate building codes. I need a restroom NOW!',
          textKey: 'm10.open.1',
        },
      ],
    },
    objectives: [
      {
        id: 'm10-use-stall',
        type: 'interact',
        title: 'Rush to the Floor 2 restroom and enter the closed stall ([E])',
        titleKey: 'm10.obj.stall',
        targetId: 'restroom-usable-stall-door',
        targetPos: new THREE.Vector3(40.75, 5.8, 17.15),
        floor: 2,
        radius: 3.0,
      },
      {
        id: 'm10-wash-hands',
        type: 'interact',
        title: 'Wash hands at the restroom sink ([E])',
        titleKey: 'm10.obj.wash',
        targetId: 'restroom-sink-mirror',
        targetPos: new THREE.Vector3(38.4, 5.8, 14.35),
        floor: 2,
        radius: 2.6,
      },
    ],
    reward: {
      money: 500,
    },
    completionMessage: 'Crisis averted! You survived the urgent call of nature and washed your hands.',
    completionMessageKey: 'm10.complete',
  },
] as const;

const MISSION_BY_ID = new Map(ALL_CAMPAIGN_MISSIONS.map((m) => [m.id, m]));

/** Preserved archived M01 definition (removed from active campaign flow; available in F3 Mission Testing). */
export const ARCHIVED_M01_MISSION: MissionDefinition = MISSION_BY_ID.get('mission-01')!;

/** Preserved skipped M02 Warehouse Incident definition (available in F3 Mission Testing). */
export const ARCHIVED_M02_MISSION: MissionDefinition = MISSION_BY_ID.get('mission-02')!;

/** Preserved archived M03 Missing Watch definition (disabled from active campaign; available in F3 Mission Testing). */
export const ARCHIVED_M03_MISSION: MissionDefinition = MISSION_BY_ID.get('mission-03')!;

/** Preserved removed M04 Forklift Chase definition for legacy save migration & unit tests (non-playable in active design). */
export const ARCHIVED_M04_MISSION: MissionDefinition = MISSION_BY_ID.get('mission-04')!;

/** Preserved archived M05 Perfume Heist definition (removed from active campaign flow; available in F3 Mission Testing). */
export const ARCHIVED_M05_MISSION: MissionDefinition = MISSION_BY_ID.get('mission-05')!;

export function getMissionById(id: string): MissionDefinition | undefined {
  return MISSION_BY_ID.get(id);
}

/**
 * Active campaign progression order:
 * mission-00 (Mission 1 — Lior's Loss, 08:05),
 * mission-07 (Mission 2 — Steak Emergency / Lunch Break, 12:15),
 * mission-10 (Mission 3 — Code Brown / מצוקקה, 12:55),
 * mission-08 (Mission 4 — Security Breach, 14:15), and
 * mission-09 (Mission 5 — The Last Shift, 15:45).
 * M01, M02, M03 & M05 remain preserved/excluded (playable in F3);
 * M04 remains removed; M06 remains optional.
 */
export const CAMPAIGN_MISSIONS: readonly MissionDefinition[] = [
  MISSION_BY_ID.get('mission-00')!,
  MISSION_BY_ID.get('mission-07')!,
  MISSION_BY_ID.get('mission-10')!,
  MISSION_BY_ID.get('mission-08')!,
  MISSION_BY_ID.get('mission-09')!,
] as const;

/**
 * Authoritative 1-based player-facing campaign ordinal (Mission 1 .. Mission N)
 * derived solely from the active campaign sequence. Returns null for archived or optional missions.
 */
export function getCampaignOrdinal(
  missionId: string | null | undefined,
  campaignMissions: readonly MissionDefinition[] = CAMPAIGN_MISSIONS,
): number | null {
  if (!missionId) return null;
  const idx = campaignMissions.findIndex((m) => m.id === missionId);
  return idx >= 0 ? idx + 1 : null;
}

export type MissionTestStatus =
  | 'campaign'
  | 'excluded'
  | 'skipped'
  | 'removed'
  | 'optional'
  | 'unimplemented';

export interface MissionTestSpawn {
  readonly position: THREE.Vector3;
  readonly floor: 1 | 2 | 3;
  readonly facingYaw: number;
}

export interface MissionTestCatalogEntry {
  readonly id: string;
  readonly number: number;
  readonly titleKey: string;
  readonly fallbackTitle: string;
  readonly status: MissionTestStatus;
  readonly playable: boolean;
  readonly launchKind: 'story' | 'football' | 'none';
  readonly spawn?: MissionTestSpawn;
}

/**
 * Complete catalog of missions exposed in the F3 Developer Mission Testing selector.
 * Removed (M04) entries are intentionally flagged `playable: false`.
 */
export const MISSION_TEST_CATALOG: readonly MissionTestCatalogEntry[] = [
  {
    id: 'mission-00',
    number: 0,
    titleKey: 'm0.title',
    fallbackTitle: "LIOR'S LOSS",
    status: 'campaign',
    playable: true,
    launchKind: 'story',
    spawn: {
      position: WORLD_ANCHORS.controlRoom.spawn.position.clone(),
      floor: 1,
      facingYaw: WORLD_ANCHORS.controlRoom.spawn.facingYaw ?? Math.PI,
    },
  },
  {
    id: 'mission-07',
    number: 7,
    titleKey: 'm7.title',
    fallbackTitle: 'STEAK EMERGENCY',
    status: 'campaign',
    playable: true,
    launchKind: 'story',
    spawn: {
      position: WORLD_ANCHORS.controlRoom.eastDoorExit.position.clone(),
      floor: 1,
      facingYaw: -Math.PI / 2,
    },
  },
  {
    id: 'mission-10',
    number: 10,
    titleKey: 'm10.title',
    fallbackTitle: 'CODE BROWN',
    status: 'campaign',
    playable: true,
    launchKind: 'story',
    spawn: {
      position: new THREE.Vector3(33.0, 5.8, 17.0),
      floor: 2,
      facingYaw: 0,
    },
  },
  {
    id: 'mission-08',
    number: 8,
    titleKey: 'm8.title',
    fallbackTitle: 'SECURITY BREACH',
    status: 'campaign',
    playable: true,
    launchKind: 'story',
    spawn: {
      position: WORLD_ANCHORS.controlRoom.spawn.position.clone(),
      floor: 1,
      facingYaw: WORLD_ANCHORS.controlRoom.spawn.facingYaw ?? Math.PI,
    },
  },
  {
    id: 'mission-09',
    number: 9,
    titleKey: 'm9.title',
    fallbackTitle: 'THE LAST SHIFT',
    status: 'campaign',
    playable: true,
    launchKind: 'story',
    spawn: {
      position: new THREE.Vector3(41.8, 5.8, -9.8),
      floor: 2,
      facingYaw: Math.PI,
    },
  },
  {
    id: 'mission-05',
    number: 5,
    titleKey: 'm5.title',
    fallbackTitle: 'THE PERFUME HEIST',
    status: 'excluded',
    playable: true,
    launchKind: 'story',
    spawn: {
      position: new THREE.Vector3(21.0, 5.8, 0.4),
      floor: 2,
      facingYaw: -Math.PI / 2,
    },
  },
  {
    id: 'mission-01',
    number: 1,
    titleKey: 'm1.title',
    fallbackTitle: 'ANOTHER DAY AT IKEA',
    status: 'excluded',
    playable: true,
    launchKind: 'story',
    spawn: {
      position: WORLD_ANCHORS.controlRoom.spawn.position.clone(),
      floor: 1,
      facingYaw: WORLD_ANCHORS.controlRoom.spawn.facingYaw ?? Math.PI,
    },
  },
  {
    id: 'mission-02',
    number: 2,
    titleKey: 'm2.title',
    fallbackTitle: 'WAREHOUSE INCIDENT',
    status: 'skipped',
    playable: true,
    launchKind: 'story',
    spawn: {
      position: WORLD_ANCHORS.warehouse.entrance.position.clone(),
      floor: 1,
      facingYaw: Math.PI,
    },
  },
  {
    id: 'mission-03',
    number: 3,
    titleKey: 'm3.title',
    fallbackTitle: 'THE MISSING WATCH',
    status: 'excluded',
    playable: true,
    launchKind: 'story',
    spawn: {
      position: WORLD_ANCHORS.controlRoom.spawn.position.clone(),
      floor: 1,
      facingYaw: WORLD_ANCHORS.controlRoom.spawn.facingYaw ?? Math.PI,
    },
  },
  {
    id: 'mission-06',
    number: 6,
    titleKey: 'debug.test.m6Title',
    fallbackTitle: 'FIFA AT IKEA',
    status: 'optional',
    playable: true,
    launchKind: 'football',
    spawn: {
      position: new THREE.Vector3(58.5, 0, 46.0),
      floor: 1,
      facingYaw: Math.PI / 2,
    },
  },
  {
    id: 'mission-04',
    number: 4,
    titleKey: 'm4.title',
    fallbackTitle: 'THE FORKLIFT CHASE',
    status: 'removed',
    playable: false,
    launchKind: 'none',
  },
] as const;

export type MissionDisplayCategory = 'campaign' | 'archive' | 'optional' | 'removed' | 'planned';

export interface MissionDisplayInfo {
  readonly missionId: string;
  readonly internalCode: string;
  readonly campaignOrdinal: number | null;
  readonly category: MissionDisplayCategory;
}

/** Single authoritative source mapping internal mission IDs to player-facing numbering and debug metadata. */
export function getMissionDisplayInfo(
  missionId: string | null | undefined,
  campaignMissions: readonly MissionDefinition[] = CAMPAIGN_MISSIONS,
  overrideOrdinal?: number | null,
): MissionDisplayInfo {
  const id = missionId ?? '';
  const catalogEntry = MISSION_TEST_CATALOG.find((entry) => entry.id === id);
  const defEntry = catalogEntry ?? MISSION_BY_ID.get(id);
  const internalCode =
    id === 'mission-06'
      ? 'M06'
      : defEntry
        ? defEntry.number < 10
          ? `M0${defEntry.number}`
          : `M${defEntry.number}`
        : id;
  const campaignOrdinal =
    overrideOrdinal !== undefined ? overrideOrdinal : getCampaignOrdinal(id, campaignMissions);

  let category: MissionDisplayCategory;
  if (campaignOrdinal !== null) {
    category = 'campaign';
  } else if (id === 'mission-06') {
    category = 'optional';
  } else if (id === 'mission-04') {
    category = 'removed';
  } else {
    category = 'archive';
  }

  return {
    missionId: id,
    internalCode,
    campaignOrdinal,
    category,
  };
}

export function formatMissionBadgeText(
  missionId: string | null | undefined,
  status: 'idle' | 'active' | 'completed_screen' | 'completed' | 'campaign_complete' | 'ending',
  campaignOrdinal?: number | null,
  campaignMissions: readonly MissionDefinition[] = CAMPAIGN_MISSIONS,
): string {
  if (status === 'campaign_complete') return i18n.t('mission.badge.done');
  if (!missionId) return '';
  const info = getMissionDisplayInfo(missionId, campaignMissions, campaignOrdinal);
  if (info.campaignOrdinal !== null) {
    return i18n.t('mission.badge.active', { num: info.campaignOrdinal });
  }
  if (info.category === 'optional') {
    return i18n.t('mission.badge.optional');
  }
  return i18n.t('mission.badge.archive');
}

export function formatMissionBannerTitle(
  missionId: string | null | undefined,
  kind: 'started' | 'completed',
  campaignOrdinal?: number | null,
  campaignMissions: readonly MissionDefinition[] = CAMPAIGN_MISSIONS,
): string {
  const info = getMissionDisplayInfo(missionId, campaignMissions, campaignOrdinal);
  if (info.campaignOrdinal !== null) {
    return i18n.t(kind === 'started' ? 'mission.banner.started' : 'mission.banner.completed', {
      num: info.campaignOrdinal,
    });
  }
  return i18n.t(
    kind === 'started' ? 'mission.banner.archiveStarted' : 'mission.banner.archiveCompleted',
  );
}

export function formatMissionModalTitle(
  missionId: string | null | undefined,
  localizedTitle: string,
  campaignOrdinal?: number | null,
  campaignMissions: readonly MissionDefinition[] = CAMPAIGN_MISSIONS,
): string {
  const info = getMissionDisplayInfo(missionId, campaignMissions, campaignOrdinal);
  if (info.campaignOrdinal !== null) {
    return i18n.t('mission.modal.title', { num: info.campaignOrdinal, title: localizedTitle });
  }
  return i18n.t('mission.modal.archiveTitle', { title: localizedTitle });
}

export function formatDebugMissionLabel(
  missionId: string,
  localizedTitle: string,
  statusLabel?: string,
  campaignMissions: readonly MissionDefinition[] = CAMPAIGN_MISSIONS,
): string {
  const info = getMissionDisplayInfo(missionId, campaignMissions);
  let prefix: string;
  if (info.campaignOrdinal !== null) {
    prefix = i18n.t('debug.test.cat.campaign', { num: info.campaignOrdinal });
  } else if (info.category === 'optional') {
    prefix = i18n.t('debug.test.cat.optional');
  } else if (info.category === 'removed') {
    prefix = i18n.t('debug.test.cat.removed');
  } else if (info.category === 'planned') {
    prefix = i18n.t('debug.test.cat.planned');
  } else {
    prefix = i18n.t('debug.test.cat.archive');
  }
  const base = `${prefix} (${missionId}) — ${localizedTitle}`;
  return statusLabel ? `${base} [${statusLabel}]` : base;
}

/** Resolves the deterministic next playable mission ID for the F3 "Skip Current" testing control. */
export function resolveNextSkipMissionId(currentMissionId: string | null): string {
  const activeOrder = CAMPAIGN_MISSIONS.map((m) => m.id);
  if (activeOrder.length === 0) return 'mission-00';
  if (
    !currentMissionId ||
    currentMissionId === 'mission-01' ||
    currentMissionId === 'mission-02' ||
    currentMissionId === 'mission-03' ||
    currentMissionId === 'mission-05'
  ) {
    return activeOrder[0];
  }
  if (currentMissionId === 'mission-06') {
    return activeOrder.includes('mission-07') ? 'mission-07' : activeOrder[0];
  }
  const idx = activeOrder.indexOf(currentMissionId);
  if (idx >= 0) {
    return activeOrder[(idx + 1) % activeOrder.length];
  }
  return activeOrder[0];
}
