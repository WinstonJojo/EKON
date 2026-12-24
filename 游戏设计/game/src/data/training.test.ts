import { CARD_CATALOG } from '../engine/cards';
import {
  TRAINING_CARDS, TRAINING_LESSONS, trainingCard, trainingTurn,
  type TrainingId,
} from './training';

function check(value: boolean, message: string) {
  if (!value) throw new Error(message);
}

check(new Set(TRAINING_CARDS.map(card => card.id)).size === TRAINING_CARDS.length, 'Duplicate training card');
for (const card of TRAINING_CARDS) {
  check(!(card.id in CARD_CATALOG), 'Training IDs leaked into the campaign');
  check(TRAINING_LESSONS[card.lesson].hand.includes(card.id), 'Missing introductory card');
}

// Exhaust every legal play order, including the decision to end immediately after any card.
for (const lesson of [1, 2, 3] as const) {
  const hand = TRAINING_LESSONS[lesson].hand.map(trainingCard);
  const seen = (['CT', 'RO', 'FS'] as const).slice(0, lesson);
  let wins = 0;
  let attempts = 0;
  function visit(played: TrainingId[]) {
    attempts++;
    const turn = trainingTurn(lesson, played);
    check(turn.keys.join() === seen.join(), 'Wrong indicators exposed');
    for (const card of hand) {
      check(card.lesson <= lesson, 'Card revealed too early');
      for (const key of Object.keys({ ...card.cost, ...card.gain, ...card.guard })) {
        check(seen.some(stat => stat === key), 'A card refers to a hidden stat');
      }
      if (!turn.canPlay(card)) continue;
      check(!played.includes(card.id), 'Card reused');
      visit([...played, card.id]);
    }
    check(turn.policies >= 0 && turn.units >= 0, 'Negative action quota');
    check(seen.every(key => turn.stats[key]! > 0 && turn.final[key]! >= 0), 'Negative stat');
    check(turn.loss + turn.absorbed === turn.incoming, 'Inconsistent attack');
    if (turn.won) {
      wins++;
      check(seen.every(key => turn.final[key]! > 0), 'Won with a collapsed stat');
      if (lesson === 3) check(!turn.curse && played.includes('practice_reserves'), 'Won without handling the bank run');
    } else {
      check(hand.some(turn.canPlay), 'No way to avoid a loss');
    }
  }
  visit([]);
  check(wins > 0 && wins < attempts, 'Missing winning or losing path');
  console.log(`Training ${lesson}: ${attempts} legal branches, ${wins} winning branches`);
}

const first = trainingTurn(1, ['practice_guidance', 'practice_relief']);
check(first.final.CT === 2 && first.absorbed === 8 && first.policies === 1, 'CT cost and protection');
check(!trainingTurn(2, []).canPlay(trainingCard('practice_hike')), 'Cost could take RO to zero');
check(trainingTurn(2, ['practice_credit', 'practice_hike']).won, 'Missing credit-to-rates combo');
const untreated = trainingTurn(3, ['practice_reserves']);
check(untreated.final.FS === 0 && untreated.damage === 24, 'Unpurged curse must bypass shield');
const narrow = trainingTurn(3, ['practice_flight', 'practice_reserves']);
check(narrow.won && !narrow.clean && narrow.policies === 2 && narrow.units === 0, 'Invalid narrow win');
const clean = trainingTurn(3, ['practice_credit', 'practice_hike', 'practice_reserves', 'practice_flight']);
check(clean.clean && clean.damage === 12 && clean.final.FS === 7, 'Invalid clean win');
