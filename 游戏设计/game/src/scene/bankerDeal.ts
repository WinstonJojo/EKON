import * as THREE from 'three';
import { audioDirector } from '../audio/AudioDirector';
import { elbowBehind, FORE, restingElbow } from './bankerArms';
import type { BankerArm } from './bankerArms';
import {
  aimDealer,
  cardDealer,
  claimDealer,
  DEALER_POS,
  DECK_SCALE,
  fireDealer,
  followDeal,
  planDealToTable,
  releaseDealer,
  ROLL_OUT,
} from './cardDealer';
import type { DealtPath } from './cardDealer';
import { ANCHOR_POSITIONS } from './spatialAnchors';

/**
 * How the opponent plays his cards. The machine throws them face down onto his side of the table, one right after the other.
 * Then he takes them in turn: he lays his fingertips on the end nearest to him, gets his thumb under it, turns his wrist until
 * the player sees the face, and lets the card drop into its place.
 */
const DEG = Math.PI / 180;
const ROOT = new THREE.Vector3(...ANCHOR_POSITIONS.shadowEnemyRoot);
const { clamp, lerp, smoothstep } = THREE.MathUtils;
const FORE_LENGTH = FORE * 4;

/** For each of his five places, how he gets at it. Neither hand can reach past his clock: the middle one is taken from the side. */
interface Place {
  /** The hand that takes it, as seen by the player */
  left: boolean;
  /** Which way that hand points, inwards from straight ahead */
  yaw: number;
  /** Where it takes the end of the card: this far off its middle, outwards */
  out: number;
  /** How the card lies, turned the same way as the hand; the turn of his wrist mirrors that, and it comes out straight */
  lies: number;
  /** 1 if the hand has to go round the clock */
  detour: number;
  /** Where the forearm comes from: inwards from straight ahead, and up. The elbow stays low, clear of the machine and the clock. */
  fore: readonly [yaw: number, pitch: number];
  /** How far his chest turns with it (to the player's right is positive), which draws that shoulder back or pushes it out */
  turn: number;
  /** ... and how far he leans in over the table */
  lean: number;
}
const PLACES: readonly Place[] = [
  { left: true, yaw: -22 * DEG, out: 0, lies: -16 * DEG, detour: 0, fore: [-1 * DEG, 9 * DEG], turn: -0.3, lean: 0.25 },
  { left: true, yaw: 19 * DEG, out: 0.12, lies: 14 * DEG, detour: 0, fore: [9 * DEG, 9 * DEG], turn: -0.24, lean: 0.45 },
  { left: false, yaw: 53 * DEG, out: 0.13, lies: 90 * DEG, detour: 1, fore: [30 * DEG, 1 * DEG], turn: -0.13, lean: 1.9 },
  { left: false, yaw: 19 * DEG, out: 0.12, lies: 14 * DEG, detour: 0, fore: [23 * DEG, 5 * DEG], turn: 0.17, lean: 0.5 },
  { left: false, yaw: -3 * DEG, out: 0, lies: -3 * DEG, detour: 0, fore: [14 * DEG, 5 * DEG], turn: 0.24, lean: 0.3 },
];
/** As he turns a card over, his elbow goes along with the wrist this much */
const ELBOW_GIVES = 0.35;

/** Cards on the table are this large in the units of the card model, which makes half their width and height this ... */
const TABLE_SCALE = 0.86;
const HALF_W = 0.61 * TABLE_SCALE;
const HALF_H = 0.915 * TABLE_SCALE;
/** ... lie this high, and touch down from here (Card3D lets a card that has just appeared settle by the difference) */
const LYING_Y = 0.049;
const ARRIVING_Y = 0.18;
/** The air under a falling card slows it down from here */
const CUSHION = 0.13;
/** One that has come out of the machine later lies on top where they overlap */
const PILE = 0.012;
/** The machine throws them a little further than their places, so that he can draw them towards him */
const AHEAD = 0.12;

/**
 * The grip, from the wrist to the pads of his forefinger and middle finger with the hand pitched by PITCH (scratch solver,
 * together with the finger angles in BlackMistBoss.tsx); x is towards the thumb.
 */
const PITCH = 4 * DEG;
const PADS_TOUCHING = new THREE.Vector3(0.104, -0.745, 1.555);
const PADS_HOLDING = new THREE.Vector3(0.108, -0.745, 1.525);
/** How far from the end of the card the pads are, and how steeply it lies between them and the thumb */
const TOUCHING = 0.38;
const HOLDING = 0.46;
const TILT = 14 * DEG;
/** The fingers lie on the back of the card, not in it */
const CLEAR = 0.024;

/** He turns his wrist this far, thumb up and over, lifts the card meanwhile and draws it back by this much */
const ROLL = 104 * DEG;
const LIFT = 0.34;
const DRAW = 0.1;

/** What he does when, in shares of `turnSec`: 1 is when the card lies there face up */
const CUE = { reach: 0.15, touch: 0.49, held: 0.6, letGo: 0.867 } as const;
/** ... how long his hand then needs to get home, and a card from the machine to its place */
const HOME = 0.745;
const FLIGHT = 0.385;

export interface DealCue {
  slotIndex: number;
  /** The card that will lie there once this is over */
  instanceId?: string;
  target: readonly [number, number, number];
  /** When the machine throws it and when it lies there face up, in seconds from the start of the wave */
  thrown: number;
  open: number;
  /** How long he takes over it */
  turnSec: number;
}

interface DealtCard extends DealCue {
  place: Place;
  /** 1 for the hand on the screen's left, -1 for the other: the two mirror each other */
  side: 1 | -1;
  path: DealtPath;
  aimed: boolean;
  fired: boolean;
  touched: boolean;
  lifted: boolean;
  /** The wrist as his fingertips come down, and the card as the hand sees it: flat on the table, and up on his thumb */
  wrist: THREE.Vector3;
  elbow: THREE.Vector3;
  turn: THREE.Quaternion;
  flatAt: THREE.Vector3;
  flat: THREE.Quaternion;
  raisedAt: THREE.Vector3;
  raised: THREE.Quaternion;
  /** Middle of the card as he lets go of it, and of its place */
  drop: THREE.Vector3;
  slot: THREE.Vector3;
}

/** Shares of his three finger poses: x open, y touching the card, z holding it. What is missing to 1 is the resting hand. */
export type Grip = THREE.Vector3;

export interface HandPose {
  wrist: THREE.Vector3;
  /** The direction in which the elbow is */
  elbow: THREE.Vector3;
  turn: THREE.Euler;
  fingers: Grip;
  thumb: Grip;
}

interface HandState {
  card: DealtCard | null;
  now: HandPose;
  /** Where it let go, which way it pointed there, and 0…1 on the way home */
  from: HandPose;
  ahead: THREE.Vector3;
  detour: number;
  back: number;
  backSec: number;
}

export interface BankerDeal {
  /** In the order in which he takes them, and in that in which the machine throws them */
  cards: DealtCard[];
  thrown: DealtCard[];
  elapsed: number;
  /** How far he leans in over the table, and which way his chest is turned */
  lean: number;
  turn: number;
  hands: { left: HandState; right: HandState };
}

const makePose = (): HandPose => ({
  wrist: new THREE.Vector3(),
  elbow: new THREE.Vector3(),
  turn: new THREE.Euler(0, 0, 0, 'YXZ'),
  fingers: new THREE.Vector3(),
  thumb: new THREE.Vector3(),
});

function copyPose(to: HandPose, from: HandPose): void {
  to.wrist.copy(from.wrist);
  to.elbow.copy(from.elbow);
  to.turn.copy(from.turn);
  to.fingers.copy(from.fingers);
  to.thumb.copy(from.thumb);
}

const restingHand = (): HandState => ({
  card: null,
  now: makePose(),
  from: makePose(),
  ahead: new THREE.Vector3(0, 0, 1),
  detour: 0,
  back: 1,
  backSec: 0.6,
});

export const createBankerDeal = (): BankerDeal => ({
  cards: [],
  thrown: [],
  elapsed: 0,
  lean: 0,
  turn: 0,
  hands: { left: restingHand(), right: restingHand() },
});

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const FACE_UP = new THREE.Quaternion().setFromAxisAngle(X, -Math.PI / 2);
const FACE_DOWN = FACE_UP.clone().multiply(new THREE.Quaternion().setFromAxisAngle(Y, Math.PI));
const OPEN: Grip = new THREE.Vector3(1, 0, 0);
const TOUCH: Grip = new THREE.Vector3(0, 1, 0);
const REST: Grip = new THREE.Vector3(0, 0, 0);

/** Works out the grip for one card: where the hand has to be for its fingertips to land on it, and how it holds it then. */
function planCard(cue: DealCue, below: number): DealtCard {
  const index = clamp(cue.slotIndex, 0, PLACES.length - 1);
  const place = PLACES[index];
  const side = place.left ? 1 : -1;
  const pointing = new THREE.Quaternion().setFromAxisAngle(Y, place.yaw * side);
  const ahead = new THREE.Vector3(0, 0, 1).applyQuaternion(pointing);
  const outwards = new THREE.Vector3(-side, 0, 0).applyQuaternion(pointing).multiplyScalar(place.out);
  const inHand = (pads: THREE.Vector3) => pads.clone().setX(pads.x * side).applyQuaternion(pointing);

  const slot = new THREE.Vector3(cue.target[0], 0, cue.target[2]);
  const lying = slot.clone().addScaledVector(ahead, AHEAD).setY(LYING_Y + below * PILE);
  const lies = new THREE.Quaternion().setFromAxisAngle(Y, place.lies * side);
  const nearEnd = new THREE.Vector3(0, 0, -1).applyQuaternion(lies);
  lies.multiply(FACE_DOWN);

  const wrist = lying.clone().addScaledVector(nearEnd, HALF_H - TOUCHING).add(outwards).sub(inHand(PADS_TOUCHING));
  const turn = pointing.clone().multiply(new THREE.Quaternion().setFromAxisAngle(X, PITCH));
  const unturn = turn.clone().invert();

  const tilt = pointing.clone().multiply(new THREE.Quaternion().setFromAxisAngle(X, TILT)).multiply(pointing.clone().invert());
  const raisedAt = nearEnd
    .clone()
    .multiplyScalar(HOLDING - HALF_H)
    .sub(outwards)
    .setY(-CLEAR)
    .applyQuaternion(tilt)
    .add(inHand(PADS_HOLDING));

  return {
    ...cue,
    place,
    side,
    path: planDealToTable(index, lying, place.lies * side),
    aimed: false,
    fired: false,
    touched: false,
    lifted: false,
    wrist,
    elbow: elbowBehind(wrist, -side, ...place.fore, FORE_LENGTH, new THREE.Vector3()),
    turn,
    flatAt: lying.clone().sub(wrist).applyQuaternion(unturn),
    flat: unturn.clone().multiply(lies),
    raisedAt: raisedAt.applyQuaternion(unturn),
    raised: unturn.clone().multiply(tilt).multiply(lies),
    drop: slot.clone().addScaledVector(ahead, -DRAW),
    slot,
  };
}

export function startDeal(deal: BankerDeal, cues: readonly DealCue[]): void {
  deal.elapsed = 0;
  deal.cards = cues.map((cue) => planCard(cue, cues.filter((other) => other.thrown < cue.thrown).length));
  deal.thrown = [...deal.cards].sort((a, b) => a.thrown - b.thrown);
  if (deal.cards.length > 0) claimDealer('opponent');
}

export function stopDeal(deal: BankerDeal): void {
  deal.cards = [];
  deal.thrown = [];
  releaseDealer('opponent');
}

/** How far he is with a card, on the scale of CUE */
const at = (deal: BankerDeal, card: DealtCard) => 1 + (deal.elapsed - card.open) / card.turnSec;

/** Runs the machine. The hands go home by themselves once there is nothing left to deal. */
export function advanceDeal(deal: BankerDeal, dt: number): void {
  let lean = 0;
  let turn = 0;
  if (deal.cards.length > 0) {
    deal.elapsed += dt;
    let ready = 0;
    for (const card of deal.thrown) {
      if (!card.aimed && deal.elapsed >= ready) {
        card.aimed = true;
        aimDealer(card.path, card.thrown - deal.elapsed);
      }
      if (!card.fired) {
        if (deal.elapsed < card.thrown) break;
        card.fired = true;
        fireDealer();
      }
      ready = card.thrown + (ROLL_OUT + 0.04) * FLIGHT * card.turnSec;
    }
    if (deal.thrown.every((card) => card.fired) && deal.elapsed >= ready + 0.1 && cardDealer.owner === 'opponent') {
      releaseDealer('opponent');
    }
    for (const card of deal.cards) {
      const t = at(deal, card);
      if (!card.touched && t >= CUE.touch) {
        card.touched = true;
        audioDirector.playCardTouched(card.target[0]);
      }
      if (!card.lifted && t >= CUE.held) {
        card.lifted = true;
        audioDirector.playCardPickedUp(card.target[0]);
      }
      const busy = smoothstep(t, CUE.reach - 0.1, CUE.held) * (1 - smoothstep(t, CUE.letGo, 1.4));
      lean = Math.max(lean, busy * card.place.lean);
      turn += (card.place.turn - turn) * busy;
    }
    // The sequencer may take a moment longer to put the real card there
    if (at(deal, deal.cards[deal.cards.length - 1]) >= 1.6) deal.cards = deal.thrown = [];
  }
  deal.lean = THREE.MathUtils.damp(deal.lean, lean, 9, Math.min(dt, 0.1));
  deal.turn = THREE.MathUtils.damp(deal.turn, turn, 8, Math.min(dt, 0.1));
}

/** Half the height a card takes up when it is turned like this */
const halfHeight = ({ x, y, z, w }: THREE.Quaternion) =>
  HALF_W * Math.abs(2 * (x * y + w * z)) + HALF_H * Math.abs(1 - 2 * (x * x + z * z));

const _turn = new THREE.Quaternion();
const _inHand = new THREE.Vector3();
const _middle = new THREE.Vector3();
const _cardTurn = new THREE.Quaternion();
const _held = makePose();

/** From the first touch until he lets go, hand and card are one: the hand goes into `hand`, the card into `_middle`, `_cardTurn` */
function holdCard(card: DealtCard, t: number, hand: HandPose): void {
  const { place, side } = card;
  const raised = smoothstep(t, CUE.touch + 0.033, CUE.held);
  const u = clamp((t - CUE.held + 0.022) / (CUE.letGo - CUE.held + 0.022), 0, 1);
  const s = u * u * (3 - 2 * u);
  // Slowly at first; the wrist is still turning when he lets go
  hand.turn.set(PITCH - 5 * DEG * s, side * (place.yaw - (place.yaw > 0 ? 8 * DEG * s : 0)), side * ROLL * (0.72 * s + 0.28 * u ** 3));
  _turn.setFromEuler(hand.turn);
  _cardTurn.slerpQuaternions(card.flat, card.raised, raised).premultiply(_turn);
  _inHand.lerpVectors(card.flatAt, card.raisedAt, raised);
  _middle.copy(_inHand).applyQuaternion(card.turn).add(card.wrist).lerp(card.drop, s);
  _middle.y = LYING_Y + LIFT * s + halfHeight(_cardTurn);
  hand.wrist.copy(_middle).sub(_inHand.applyQuaternion(_turn));
  hand.elbow.copy(hand.wrist).sub(card.wrist).multiplyScalar(ELBOW_GIVES).add(card.elbow);
  // The fingers give a little as they come down
  hand.wrist.y -= 0.022 * Math.sin(Math.PI * clamp((t - CUE.touch) / 0.1, 0, 1)) * (1 - raised);
  hand.fingers.set(0, 1 - raised, raised);
  hand.thumb.copy(hand.fingers);
}

/** Moves one dealt card until the real one lies in its place; `lies` tells whether it does. False while there is nothing to show. */
export function poseDealtCard(deal: BankerDeal, index: number, mesh: THREE.Object3D, lies: (instanceId: string) => boolean): boolean {
  const card = deal.cards[index];
  if (!card || !card.fired || (card.instanceId !== undefined && lies(card.instanceId))) return false;
  const t = at(deal, card);
  if (t < CUE.touch) {
    const s = followDeal(card.path, (deal.elapsed - card.thrown) / (FLIGHT * card.turnSec), mesh.position, mesh.quaternion);
    mesh.scale.setScalar(lerp((DECK_SCALE * 1.1) / 1.22, TABLE_SCALE, s));
  } else {
    holdCard(card, Math.min(t, CUE.letGo), _held);
    if (t > CUE.letGo) {
      // It tips over, falls and rides in on the air under it. The real card takes a few frames to appear.
      const u = Math.min(1, (t - CUE.letGo) / (1 - CUE.letGo));
      const height =
        lerp(_middle.y - halfHeight(_cardTurn), ARRIVING_Y, u ** 1.8) +
        CUSHION * u ** 1.8 * Math.exp((Math.min(0, 1 - t) * card.turnSec) / 0.032);
      _middle.lerp(card.slot, 1 - (1 - u) ** 2);
      _cardTurn.slerp(FACE_UP, u ** 2.1);
      _middle.y = height + halfHeight(_cardTurn);
    }
    mesh.position.copy(_middle);
    mesh.quaternion.copy(_cardTurn);
    mesh.scale.setScalar(TABLE_SCALE);
  }
  mesh.position.sub(ROOT);
  return true;
}

/** Where his eyes are, as x on the table: on the machine, on the card he takes, or on the player. Their cards get a glance. */
export function dealingLookX(deal: BankerDeal): number | null {
  if (deal.cards.length === 0) return cardDealer.owner === 'player' ? DEALER_POS.x * 0.5 : null;
  if (deal.thrown.some((card) => !card.fired)) return DEALER_POS.x;
  return deal.cards.find((card) => at(deal, card) < 0.95)?.slot.x ?? null;
}

const _offset = new THREE.Vector3();
const _bezier = new THREE.Vector3();
const _rest = makePose();
const _base = makePose();
const minimumJerk = (u: number) => u * u * u * (10 - 15 * u + 6 * u * u);

/** The way home: the fingers slip out from under the falling card first, the wrist turns back on the way */
function comeHome(state: HandState, side: number, home: HandPose, out: HandPose): void {
  const { from, ahead, back: p, detour } = state;
  const held = from.fingers.z;
  const q = 1 - (1 - p) ** 2.2;
  const k = 1 - q;
  out.wrist.copy(from.wrist).multiplyScalar(k * k * k);
  _bezier.copy(from.wrist).addScaledVector(ahead, -0.25 - 0.7 * held);
  _bezier.x -= side * 0.1;
  _bezier.y += 0.06;
  out.wrist.addScaledVector(_bezier, 3 * k * k * q);
  _bezier.copy(home.wrist).addScaledVector(ahead, lerp(-0.1, 0.35, detour));
  _bezier.x -= side * 0.55 * detour;
  _bezier.y += 0.3;
  out.wrist.addScaledVector(_bezier, 3 * k * q * q).addScaledVector(home.wrist, q * q * q);

  const s = p * p * (3 - 2 * p);
  out.elbow.lerpVectors(from.elbow, home.elbow, s);
  // The palm turns down again as soon as the card is let go, not only when the hand arrives
  const roll = smoothstep(p, 0.02, 0.6);
  out.turn.set(
    lerp(from.turn.x, home.turn.x, s) - 10 * DEG * Math.sin(Math.PI * p),
    lerp(from.turn.y, home.turn.y, s),
    lerp(from.turn.z, home.turn.z, roll),
  );
  out.fingers.lerpVectors(from.fingers, OPEN, smoothstep(p, 0.12, 0.3)).lerp(REST, smoothstep(p, 0.38, 1));
  out.thumb.lerpVectors(from.thumb, OPEN, smoothstep(p, 0, 0.08)).lerp(REST, smoothstep(p, 0.38, 1));
}

/** Out to the card from wherever the hand is: up off the table, open, and down with the fingertips first */
function reachFor(card: DealtCard, t: number, base: HandPose, out: HandPose): void {
  const { place, side, wrist } = card;
  const u = clamp((t - CUE.reach) / (CUE.touch - CUE.reach), 0, 1);
  const e = minimumJerk(u);
  const arc = Math.sin(Math.PI * u);
  // It starts gently: the card may still be on its way past
  const lift = arc * smoothstep(u, 0, 0.45);
  const detour = (0.06 + 0.28 * place.detour) * arc;
  out.wrist.set(
    lerp(base.wrist.x, wrist.x, e) - side * detour,
    lerp(base.wrist.y, wrist.y, minimumJerk(Math.min(1, u * 1.25))) + 0.3 * lift * (1 - 0.3 * u),
    lerp(base.wrist.z, wrist.z, e) + 0.35 * detour,
  );
  out.elbow.lerpVectors(base.elbow, card.elbow, minimumJerk(Math.min(1, u * 1.12)));
  out.turn.set(
    lerp(base.turn.x, PITCH, e) - 9 * DEG * lift,
    lerp(base.turn.y, side * place.yaw, e),
    lerp(base.turn.z, 0, minimumJerk(Math.min(1, u * 1.2))),
  );
  out.fingers.lerpVectors(base.fingers, OPEN, smoothstep(u, 0, 0.55)).lerp(TOUCH, smoothstep(u, 0.62, 1));
  out.thumb.lerpVectors(base.thumb, OPEN, smoothstep(u, 0, 0.55)).lerp(TOUCH, smoothstep(u, 0.62, 1));
}

/**
 * Takes over one hand while it has a card to see to, and brings it back afterwards. `hand` has to be in its resting pose
 * already; `scale` is that of the group it hangs in. The result says what its fingers do.
 */
export function poseDealingHand(
  deal: BankerDeal,
  isLeft: boolean,
  hand: THREE.Object3D,
  arm: BankerArm,
  scale: number,
  dt: number,
): HandPose {
  const state = isLeft ? deal.hands.left : deal.hands.right;
  const side = isLeft ? 1 : -1;
  const { now } = state;
  _offset.copy(arm.wristLocal).multiply(hand.scale);
  _rest.wrist.copy(_offset).applyQuaternion(hand.quaternion).add(hand.position).multiplyScalar(scale).add(ROOT);
  _rest.turn.copy(hand.rotation);
  restingElbow(arm, _rest.wrist, FORE * scale, _rest.elbow);

  let card: DealtCard | null = null;
  let t = 0;
  for (const next of deal.cards) {
    if (next.place.left !== isLeft) continue;
    const share = at(deal, next);
    if (share >= CUE.reach && share < CUE.letGo) {
      card = next;
      t = share;
    }
  }
  if (state.card && state.card !== card) {
    copyPose(state.from, now);
    state.ahead.set(Math.sin(now.turn.y), 0, Math.cos(now.turn.y));
    state.detour = state.card.place.detour;
    state.back = 0;
    state.backSec = Math.max(0.3, HOME * state.card.turnSec);
  }
  state.card = card;

  if (state.back < 1) {
    state.back = Math.min(1, state.back + dt / state.backSec);
    comeHome(state, side, _rest, _base);
  } else {
    copyPose(_base, _rest);
    if (!card) {
      copyPose(now, _rest);
      return now;
    }
  }
  if (!card) copyPose(now, _base);
  else if (t < CUE.touch) reachFor(card, t, _base, now);
  else holdCard(card, t, now);

  hand.quaternion.setFromEuler(now.turn);
  hand.position.copy(now.wrist).sub(ROOT).divideScalar(scale).sub(_offset.applyQuaternion(hand.quaternion));
  return now;
}
