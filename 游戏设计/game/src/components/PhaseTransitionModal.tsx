import React, { useEffect, useState } from 'react';
import { audioDirector } from '../audio/AudioDirector';
import { getStageConfig, hasNextStage } from '../engine/argentinaCampaign';
import type { CountryId, CarryOverPreview, GameMode, LanguageMode, StageNumber, TransitionChoice } from '../engine/types';
import { Held, Print } from './Held';

export interface PhaseTransitionModalProps {
  open: boolean;
  country: CountryId;
  currentStage?: StageNumber;
  mode?: GameMode;
  preview: CarryOverPreview | null;
  lang: LanguageMode;
  onConfirm: (choice: TransitionChoice) => void;
}

const ZH_ORDINAL: Record<StageNumber, string> = { 1: '一', 2: '二', 3: '三', 4: '四' };

/** The stamp is seen on the form before the form goes away */
const STAMPED_MS = 420;

/** Two forms for how the next stage begins; the one that is stamped is carried out */
export const PhaseTransitionModal: React.FC<PhaseTransitionModalProps> = ({ open, country, currentStage = 1, mode, preview, lang, onConfirm }) => {
  const shown = open && preview !== null;
  const nextStage: StageNumber = hasNextStage(country, currentStage, mode)
    ? ((currentStage + 1) as StageNumber)
    : currentStage;
  return (
    <Held
      open={shown}
      label={lang === 'en' ? `On to Stage ${nextStage}` : `进入第${ZH_ORDINAL[nextStage]}阶段`}
      picture="forms"
      testId="phase-transition-modal"
      paper
    >
      {shown && <Forms country={country} nextStage={nextStage} mode={mode} preview={preview} lang={lang} onConfirm={onConfirm} />}
    </Held>
  );
};

const Forms: React.FC<Omit<PhaseTransitionModalProps, 'open' | 'preview' | 'currentStage'> & { nextStage: StageNumber; preview: CarryOverPreview }> = ({ country, nextStage, mode, preview, lang, onConfirm }) => {
  const en = lang === 'en';
  const say = (zh: string, english: string) => (en ? english : zh);
  const next = getStageConfig(nextStage, country, mode);
  const title = next.title[en ? 'en' : 'zh'];
  const { option1HistoricalReset: afresh, option2CarryOver: carried } = preview;
  const regimes = carried.retainedRegimes;
  const [kept, setKept] = useState(() => regimes.slice(0, 2).map((r) => r.instanceId));
  const [stamped, setStamped] = useState<'historical_reset' | 'carry_over' | null>(null);
  const choosing = carried.needsRegimeSelection;

  useEffect(() => {
    if (!stamped) return;
    const timer = window.setTimeout(
      () => onConfirm(stamped === 'carry_over' ? { type: stamped, keepOngoingInstanceIds: choosing ? kept : undefined } : { type: stamped }),
      STAMPED_MS,
    );
    return () => window.clearTimeout(timer);
    // The choice is made with the stamp
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stamped]);

  const forms = [
    {
      type: 'historical_reset' as const,
      testId: 'transition-opt-reset',
      number: say('甲', 'A'),
      title: say('按新阶段的初始状态开局', 'Start the stage afresh'),
      text: say(`三项指标和危机压力都用第${ZH_ORDINAL[nextStage]}阶段的默认值。上一阶段的体制牌和滞留的负面牌全部清空。`, `Indicators and Crisis Pressure take the defaults of Stage ${nextStage}. Regimes and leftover penalty cards are cleared.`),
      stats: afresh.stats,
      pressure: afresh.bossPower,
      action: say('按此开局', 'Start afresh'),
    },
    {
      type: 'carry_over' as const,
      testId: 'transition-opt-carryover',
      number: say('乙', 'B'),
      title: say('带着上一阶段的结果继续', 'Carry the last stage over'),
      text: say('保留三项指标，每张还在场的机构牌各加 5 点。生效中的体制牌和没清掉的负面牌也一并带入。', 'Keep your indicators, plus 5 for every unit still on the table. Active regimes and leftover penalty cards come along.'),
      stats: carried.stats,
      pressure: carried.bossPower,
      action: say('带入下一阶段', 'Carry over'),
    },
  ];

  return (
    <>
      <Print on="table" ink="chalk" box={[-60, -57, 120, 11.6]} className="held-title">
        <h2>{title}</h2>
        {!title.includes(next.period) && <p>{next.period}</p>}
      </Print>
      {forms.map((form, i) => (
        <React.Fragment key={form.type}>
          <Print on={i ? 'b' : 'a'} className="form" lang={en ? 'en' : 'zh'}>
            <p className="form-head">
              <b>{say(`方案${form.number}`, `Plan ${form.number}`)}</b>
              <span>{say('二选一，盖章生效', 'Stamp one of the two')}</span>
            </p>
            <h3>{form.title}</h3>
            <p>{form.text}</p>
            <dl>
              {(['CT', 'FS', 'RO'] as const).map((key) => (
                <div key={key}>
                  <dt>{key}</dt>
                  <dd className="typed">{form.stats[key]}</dd>
                </div>
              ))}
              <div data-red>
                <dt>{say('危机压力', 'Pressure')}</dt>
                <dd className="typed">{form.pressure}</dd>
              </div>
            </dl>
            {i === 1 && (
              <div className="form-lists">
                <p>
                  {say('体制牌', 'Regimes')} <b className="typed">{regimes.length}</b>
                  {choosing && <em>{say('最多带走 2 张，勾选要留的', 'tick the 2 to keep')}</em>}
                </p>
                {regimes.map((r) => {
                  const on = !choosing || kept.includes(r.instanceId);
                  return choosing ? (
                    <button
                      key={r.instanceId}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setKept((k) => (k.includes(r.instanceId) ? k.filter((x) => x !== r.instanceId) : [...k.slice(-1), r.instanceId]))}
                    >
                      <Tick on={on} />
                      {r.name[en ? 'en' : 'zh']}
                    </button>
                  ) : (
                    <span key={r.instanceId}>{r.name[en ? 'en' : 'zh']}</span>
                  );
                })}
                <p>
                  {say('滞留的负面牌', 'Leftover penalty cards')} <b className="typed">{carried.carriedCurses.length}</b>
                </p>
              </div>
            )}
            <button
              type="button"
              className="form-choose"
              data-first={i === 0 || undefined}
              data-testid={form.testId}
              data-sound="off"
              data-stamped={stamped === form.type || undefined}
              disabled={stamped !== null || (form.type === 'carry_over' && choosing && kept.length !== 2)}
              onClick={() => {
                audioDirector.playStampSlam();
                setStamped(form.type);
              }}
            >
              {form.action}
            </button>
          </Print>
          {stamped === form.type && (
            <Print on={i ? 'b' : 'a'} box={[-20.4, 24, 40.8, 11]} ink="stamp" className="stamp form-stamp" lean={-2.4} data-bad>
              <span>{form.action}</span>
            </Print>
          )}
        </React.Fragment>
      ))}
    </>
  );
};

/** A box ticked with the red pencil */
export const Tick: React.FC<{ on: boolean }> = ({ on }) => (
  <svg className="held-tick" viewBox="0 0 24 24" aria-hidden="true">
    <rect x="3" y="4" width="17" height="17" />
    {on && <path d="M5.5 12.5 10.5 18.5 22 2.5" />}
  </svg>
);
