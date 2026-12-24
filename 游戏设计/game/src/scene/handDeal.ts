import { useEffect, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { audioDirector } from '../audio/AudioDirector';
import {
  aimDealer,
  claimDealer,
  DECK_SCALE,
  fireDealer,
  followDeal,
  planDealToHand,
  releaseDealer,
  ROLL_OUT,
} from './cardDealer';
import type { DealtPath } from './cardDealer';
import { getHandSlotPose, HAND_REST_SCALE } from './spatialAnchors';

/** Every new hand comes out of the dealing machine, one card after the other, from left to right. */

/** Seconds until the machine is up to speed and throws the first card, between two cards, and that a card is on its way */
const FIRST = 0.36;
const EVERY = 0.24;
const FLIGHT = 0.58;
const SHAKE = 0.27;
const DROP = 0.38;
/** A click or a key makes it this much faster */
const HURRY = 5;
/** The click that opened the turn may be a double click */
const TOO_SOON_MS = 350;
/** A card arrives a little too high and leaning back, then drops into the fan */
const ARRIVES_ABOVE = [0, 0.17, -0.1] as const;
const ARRIVES_LEANING = -0.16;

/** Puts a card where it is on its way; false as long as it is still in the machine */
export type CardFlight = (card: THREE.Object3D) => boolean;

interface DealtCard {
  uid: string;
  path: DealtPath;
  firesAt: number;
  fired: boolean;
  landed: boolean;
  overflow: boolean;
  flight: CardFlight;
}

interface Deal {
  cards: DealtCard[];
  elapsed: number;
  rate: number;
}

export interface HandDealOptions {
  /** Held positions include retained cards. Only new UIDs fly. */
  uids: readonly string[];
  newUids?: readonly string[];
  overflow: readonly string[];
  /** Places in the fan, including those that are not dealt */
  slotCount: number;
  /** One batch per turn, including any overflow. */
  handKey: string;
  /** The player is looking at the fan and can use it */
  open: boolean;
  speed: number;
  reducedMotion: boolean;
}

export interface HandDeal {
  /** Not everything of this hand has arrived yet */
  dealing: boolean;
  /** This card has not arrived yet */
  isWaiting: (uid: string) => boolean;
  flightOf: (uid: string) => CardFlight | undefined;
}

export function useHandDeal({ uids, newUids = uids, overflow, slotCount, handKey, open, speed, reducedMotion }: HandDealOptions): HandDeal {
  const [dealt, setDealt] = useState<{ handKey: string | null; waiting: readonly string[] }>({ handKey: null, waiting: [] });
  const deal = useRef<Deal | null>(null);
  const isNew = dealt.handKey !== handKey;

  useEffect(() => {
    if (!open || !isNew) return;
    const batch = [...uids.filter((uid) => newUids.includes(uid)), ...overflow];
    if (reducedMotion || batch.length === 0) {
      setDealt({ handKey, waiting: [] });
      return;
    }
    const running: Deal = { cards: [], elapsed: 0, rate: 1 };
    let firesAt = FIRST;
    running.cards = batch.map((uid) => {
      const excess = overflow.includes(uid);
      // The undo card stays tucked away, leaving a temporary landing spot on the right.
      const slot = excess ? uids.length : uids.indexOf(uid);
      const { position, rotation } = getHandSlotPose(slot, slotCount);
      const to = new THREE.Vector3(...position).add(new THREE.Vector3(...ARRIVES_ABOVE));
      const card: DealtCard = {
        uid,
        path: planDealToHand(to, new THREE.Euler(rotation[0] + ARRIVES_LEANING, rotation[1], rotation[2])),
        firesAt,
        overflow: excess,
        fired: false,
        landed: false,
        flight: (mesh) => {
          if (!card.fired) return false;
          const age = running.elapsed - card.firesAt;
          const s = followDeal(card.path, age / FLIGHT, mesh.position, mesh.quaternion);
          if (excess && age >= FLIGHT) {
            const t = age - FLIGHT;
            const shake = Math.sin(Math.PI * 8 * Math.min(1, t / SHAKE));
            const fall = Math.max(0, (t - SHAKE) / DROP);
            mesh.position.set(
              position[0] + shake * 0.045 + fall * 0.16,
              position[1] + 0.17 * Math.max(0, 1 - t / 0.09) - 2.6 * fall * fall,
              position[2] + 0.12 + 0.32 * fall,
            );
            mesh.rotation.set(rotation[0] + fall * 0.55, rotation[1], rotation[2] + shake * 0.09 - fall * 0.5);
          }
          mesh.scale.setScalar(THREE.MathUtils.lerp((DECK_SCALE * 1.1) / 1.22, HAND_REST_SCALE, s));
          return true;
        },
      };
      firesAt += excess ? SHAKE + 0.14 : EVERY;
      return card;
    });
    deal.current = running;
    claimDealer('player');
    setDealt({ handKey, waiting: batch });
  }, [open, isNew, handKey, uids, newUids, overflow, slotCount, reducedMotion]);

  // Whatever takes the fan away also ends the deal: the rest of the hand is simply there when it comes back
  useEffect(() => {
    if (open) return;
    if (deal.current) {
      deal.current = null;
      releaseDealer('player');
      setDealt((prev) => ({ ...prev, waiting: [] }));
    }
  }, [open]);

  useEffect(
    () => () => {
      deal.current = null;
      releaseDealer('player');
    },
    [],
  );

  const dealing = !isNew && dealt.waiting.length > 0;
  useEffect(() => {
    if (!dealing) return;
    const since = performance.now();
    const hurry = () => {
      if (deal.current && performance.now() - since > TOO_SOON_MS) deal.current.rate = HURRY;
    };
    window.addEventListener('pointerdown', hurry);
    window.addEventListener('keydown', hurry);
    return () => {
      window.removeEventListener('pointerdown', hurry);
      window.removeEventListener('keydown', hurry);
    };
  }, [dealing]);

  useFrame((_, rawDelta) => {
    const running = deal.current;
    if (!running) return;
    const rate = speed * running.rate;
    running.elapsed += Math.min(rawDelta, 0.05) * rate;
    const { cards, elapsed } = running;

    const next = cards.findIndex((card) => !card.fired);
    if (next >= 0) {
      const card = cards[next];
      const free = next === 0 ? 0 : cards[next - 1].firesAt + (ROLL_OUT + 0.04) * FLIGHT;
      if (elapsed >= free) aimDealer(card.path, (card.firesAt - elapsed) / rate);
      if (elapsed >= card.firesAt) {
        card.fired = true;
        fireDealer();
      }
    } else if (elapsed >= cards[cards.length - 1].firesAt + (ROLL_OUT + 0.1) * FLIGHT) {
      releaseDealer('player');
    }

    cards.forEach((card, i) => {
      if (card.landed || elapsed < card.firesAt + FLIGHT) return;
      card.landed = true;
      audioDirector.playDealtIntoHand(i);
    });
    const waiting = cards.filter(
      (card) => !card.landed || (card.overflow && elapsed < card.firesAt + FLIGHT + SHAKE + DROP),
    );
    if (waiting.length === dealt.waiting.length) return;
    if (waiting.length === 0) deal.current = null;
    setDealt((prev) => ({ ...prev, waiting: waiting.map((card) => card.uid) }));
  });

  return {
    dealing: isNew || dealing,
    isWaiting: (uid) => (isNew ? newUids.includes(uid) || overflow.includes(uid) : dealt.waiting.includes(uid)),
    flightOf: (uid) => deal.current?.cards.find((card) => card.uid === uid)?.flight,
  };
}
