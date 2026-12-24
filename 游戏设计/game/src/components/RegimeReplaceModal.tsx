import React, { Fragment, useEffect, useRef, useState } from 'react';
import { audioDirector } from '../audio/AudioDirector';
import type { CardDef, LanguageMode, MinionInstance, OngoingInstance } from '../engine/types';
import { CardFace } from './CardFace';
import { Gone, Held, place, Print } from './Held';

export interface RegimeReplaceModalProps {
  open: boolean;
  incomingCard: CardDef | null;
  existingRegimes: OngoingInstance[];
  /** Units on the same five places, which can make room just as well */
  existingMinions?: MinionInstance[];
  lang: LanguageMode;
  onSelectReplace: (instanceId: string) => void;
  onCancel: () => void;
}

/** Until the torn card is gone; the same time as in held.css */
const TORN_MS = 380;
/** Where the cards lie on the photograph, from left to right; the new one apart from the rest */
const PLACES = [-34.8, -9.4, 16, 41.4, 66.8];
const NEW = -66.8;

/** All five places on the table are taken: the cards on them are picked up, and one of them has to go */
export const RegimeReplaceModal: React.FC<RegimeReplaceModalProps> = ({ open, incomingCard, existingRegimes, existingMinions = [], lang, onSelectReplace, onCancel }) => {
  const shown = open && incomingCard !== null;
  return (
    <Held open={shown} label={lang === 'en' ? 'Make room for the new card' : '撤下一张牌'} picture="cards" testId="regime-replace-modal" onClose={onCancel} paper>
      {shown && <FiveCards incoming={incomingCard} regimes={existingRegimes} units={existingMinions} lang={lang} onTake={onSelectReplace} onCancel={onCancel} />}
    </Held>
  );
};

const FiveCards: React.FC<{
  incoming: CardDef;
  regimes: OngoingInstance[];
  units: MinionInstance[];
  lang: LanguageMode;
  onTake: (instanceId: string) => void;
  onCancel: () => void;
}> = ({ incoming, regimes, units, lang, onTake, onCancel }) => {
  const [torn, setTorn] = useState<string | null>(null);
  const take = useRef(onTake);
  take.current = onTake;
  const en = lang === 'en';
  const say = (zh: string, english: string) => (en ? english : zh);

  useEffect(() => {
    if (!torn) return;
    const still = document.documentElement.dataset.reducedMotion === 'true';
    const timer = window.setTimeout(() => take.current(torn), still ? 0 : TORN_MS);
    return () => window.clearTimeout(timer);
  }, [torn]);

  const cards = [
    ...regimes.map((ongoing) => ({
      ...ongoing,
      face: { cardId: ongoing.cardId, lang, stamped: true, ongoing },
      loses: ongoing.projectTarget
        ? ongoing.projectCompleted
          ? say('已完成', 'completed')
          : say(`进度 ${ongoing.projectProgress ?? 0}/${ongoing.projectTarget} 作废`, `loses ${ongoing.projectProgress ?? 0}/${ongoing.projectTarget} progress`)
        : say('持续效果停止', 'its effect stops'),
    })),
    ...units.map((minion) => ({
      ...minion,
      face: { cardId: minion.cardId, lang, hp: minion.hp, baseMaxHp: minion.baseMaxHp, minion },
      loses: say(`失去 ${minion.hp} 点护盾`, `loses a shield of ${minion.hp}`),
    })),
  ].sort((a, b) => a.slotIndex - b.slotIndex);

  return (
    <>
      <Print on="table" ink="chalk" box={[-76, -46, 152, 16]} className="held-title">
        <h2>{say(`桌上没有空位了，撤下一张给「${incoming.name.zh}」`, `No room on the table: take one card off for ${incoming.name.en}`)}</h2>
        <p>{say('撤下的牌立刻失效，不能收回手里', 'It stops working at once and does not return to your hand')}</p>
      </Print>
      <Print on="c0" ink="flat" className="card-spot">
        <CardFace card={{ cardId: incoming.id, lang }} label={incoming.name[en ? 'en' : 'zh']} />
      </Print>
      {PLACES.map((_, i) => {
        const on = `c${i + 1}`;
        const card = cards[i];
        if (!card) return <Gone key={on} on={on} />;
        const going = torn === card.instanceId;
        return (
          <Fragment key={card.instanceId}>
            {going && <Gone on={on} />}
            <Print on={on} ink="flat" loose={going} className={going ? 'card-spot card-torn' : 'card-spot'}>
              <button
                type="button"
                className="card-take"
                data-first={i === 0 || undefined}
                data-testid={`regime-repeal-${card.cardId}`}
                data-shredding={going}
                data-sound="off"
                disabled={torn !== null}
                onPointerEnter={(e) => {
                  if (e.pointerType === 'touch') return;
                  // One cross at a time, wherever the keyboard was before
                  e.currentTarget.focus({ preventScroll: true });
                  audioDirector.playCardHover(i - 2);
                }}
                onClick={() => {
                  audioDirector.playWaxCrack();
                  setTorn(card.instanceId);
                }}
              >
                {/* Two halves of the same card: whole until it is torn */}
                <span>
                  <CardFace card={card.face} label={card.name[en ? 'en' : 'zh']} />
                </span>
                <span aria-hidden="true">
                  <CardFace card={card.face} label="" />
                </span>
              </button>
            </Print>
            {!going && (
              <Print on={on} ink="wax" className="card-cross">
                <svg viewBox="0 0 100 150" aria-hidden="true">
                  <path d="M14 26C38 52 63 88 88 126" />
                  <path d="M87 22C66 56 40 92 13 130" />
                </svg>
              </Print>
            )}
          </Fragment>
        );
      })}
      <Print on="table" ink="chalk" box={[-85, 19.5, 170, 9]} className="card-notes">
        <span className="held-place" style={place(NEW - 13, -4.5, 26, 9)} data-new>
          {say('新牌', 'New card')}
        </span>
        {cards.map((card, i) => (
          <span key={card.instanceId} className="held-place" style={place(PLACES[i] - 13, -4.5, 26, 9)}>
            {card.loses}
          </span>
        ))}
      </Print>
      <Print on="table" ink="chalk" box={[-40, 38, 80, 10]} className="held-centre">
        <button type="button" className="chalk-word" disabled={torn !== null} onClick={onCancel}>
          {say('算了，先不出这张', 'Keep them, do not play it')} <kbd>Esc</kbd>
        </button>
      </Print>
    </>
  );
};
