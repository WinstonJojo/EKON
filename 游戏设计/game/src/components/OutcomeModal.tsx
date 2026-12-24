import React, { useEffect } from 'react';
import type { GameState, LanguageMode, StageNumber } from '../engine/types';
import { audioDirector } from '../audio/AudioDirector';
import { getScenarioOutcome, getCountryScenario } from '../data/scenarios';
import { getStageConfig, getSubturnBriefing, hasNextStage, isRandomMode } from '../engine/argentinaCampaign';
import { Held, place, Print, PushButton } from './Held';
import { cutToFit, sentences, sizeFor } from './typesetting';

export interface OutcomeModalProps {
  open: boolean;
  state: GameState;
  lang: LanguageMode;
  onReplayStage: () => void;
  onProceedStage2: () => void;
  onTryRouteB: () => void;
  onReturnHome: () => void;
  onReturnCountrySelect?: () => void;
}

/** What the paper prints on its front page: a painting from the cards, and the line under it */
const PHOTOS = {
  signed: ['currency_board_1991', '稳定方案今日正式签署。', 'The stabilization plan is signed today.'],
  calm: ['austral_plan', '银行照常营业，柜台前秩序井然。', 'Banks opened as usual, with orderly queues at the counters.'],
  talks: ['imf_bailout', '谈判持续到深夜，各方勉强达成一致。', 'Talks ran deep into the night before the parties settled.'],
  gates: ['sovereign_default', '政府大楼铁门上锁，官员未作答复。', 'Gates chained at the ministry. Officials gave no answer.'],
  shelves: ['enemy_hyperinflation', '货架已空，标价牌一天要换几回。', 'Empty shelves: price tags were changed several times a day.'],
  counter: ['enemy_bank_run', '储户挤在柜台前，要求兑付现钞。', 'Depositors crowd the counter and demand their cash.'],
  shutters: ['corralito_2001', '店铺拉下卷帘，人们在雨中等候消息。', 'Shutters down: a crowd waits for news in the rain.'],
} as const;

/** The stamp comes down once the paper lies still: it starts on its way 130 ms before */
const STAMP_MS = 750;


/** How the stage ended, on the front page of the next morning's paper */
export const OutcomeModal: React.FC<OutcomeModalProps> = (props) => {
  const open = props.open && props.state.outcome !== 'ongoing';
  const { state, lang } = props;
  const en = lang === 'en';

  useEffect(() => {
    if (!open) return;
    audioDirector.playPageFlip();
    const timer = window.setTimeout(() => audioDirector.playStampSlam(), document.documentElement.dataset.reducedMotion === 'true' ? 0 : STAMP_MS);
    return () => window.clearTimeout(timer);
  }, [open]);

  return (
    <Held
      open={open}
      label={en ? 'Result of the stage' : '本阶段结局'}
      picture="news"
      testId="outcome-modal"
      passes="r"
      data={{
        'data-outcome': state.outcome,
        'data-victory-reason': state.victoryReason ?? '',
        'data-defeat-reason': state.defeatReason ?? '',
      }}
    >
      {open && <FrontPage {...props} />}
    </Held>
  );
};

const FrontPage: React.FC<OutcomeModalProps> = ({ state, lang, onReplayStage, onProceedStage2, onTryRouteB, onReturnHome, onReturnCountrySelect }) => {
  const en = lang === 'en';
  const say = (zh: string, english: string) => (en ? english : zh);
  const { stats, boss, macro, subturn, stage } = state;
  const defeat = state.outcome === 'defeat';
  const clean = state.outcome === 'clean_victory';
  const shattered = clean && (state.victoryReason === 'CRISIS_SHATTERED' || boss.power <= 0);
  const uncontrolled = defeat && state.defeatReason === 'CRISIS_UNCONTROLLED';
  const randomMode = isRandomMode(state.mode);
  const country = getCountryScenario(state.country)!;
  const config = getStageConfig(stage, state.country, state.mode);
  const lost = {
    CT: say('通胀控制', 'Inflation Control'),
    FS: say('金融稳定', 'Financial Stability'),
    RO: say('实体产出', 'Real Output'),
  }[state.defeatReason as 'CT' | 'FS' | 'RO'];

  const headline = shattered
    ? say('危机彻底击溃', 'Crisis Shattered')
    : clean
      ? say('危机化解', 'Crisis Contained')
      : !defeat
        ? say('险胜过关', 'Narrow Escape')
        : uncontrolled
          ? say('危机全面失控', 'Out of Control')
          : say(`${lost ?? '关键指标'}归零`, `${lost ?? 'Indicator'} Lost`);
  const deck = shattered
    ? say(`第 ${subturn} 回合危机压力清零，本阶段提前结束`, `Crisis Pressure hits zero on turn ${subturn} and the stage ends early`)
    : clean
      ? say(`危机压力降至 ${boss.power}，低于化解线 ${boss.targetP}`, `Crisis Pressure down to ${boss.power}, within the containment line of ${boss.targetP}`)
      : !defeat
        ? say(`三项指标守住，但危机压力仍有 ${boss.power}`, `All three indicators hold, yet Crisis Pressure stands at ${boss.power}`)
        : uncontrolled
          ? say('三项指标虽在，危机压力已越过失控红线', 'The indicators held, but Crisis Pressure is past the collapse line')
          : say(`第 ${subturn} 回合推演中止`, `The simulation stops on turn ${subturn}`);
  const [art, captionZh, captionEn] =
    PHOTOS[
      shattered ? 'signed' : clean ? 'calm' : !defeat ? 'talks' : uncontrolled ? 'gates' : state.defeatReason === 'CT' ? 'shelves' : state.defeatReason === 'FS' ? 'counter' : 'shutters'
    ];

  const ZH_STAGE: Record<StageNumber, string> = { 1: '一', 2: '二', 3: '三', 4: '四' };
  const canAdvance = hasNextStage(state.country, stage, state.mode);
  const nextStage = (canAdvance ? stage + 1 : stage) as StageNumber;
  const next = {
    testId: 'outcome-proceed-stage2-btn',
    label: say(`进入第${ZH_STAGE[nextStage]}阶段`, `On to Stage ${nextStage}`),
    run: onProceedStage2,
  };
  const replay = { testId: 'outcome-replay-btn', label: say('重玩本阶段', 'Replay stage'), run: onReplayStage };
  const home = { testId: 'outcome-home-btn', label: say('返回主界面', 'Main menu'), run: onReturnHome };
  const countries = onReturnCountrySelect && {
    testId: 'outcome-country-btn',
    label: randomMode ? say('史实剧本', 'Historical scenarios') : say('换一个国家', 'Other countries'),
    run: onReturnCountrySelect,
  };
  const routeB = state.country === 'argentina' && stage === 2 && state.routeBranch !== 'B' && state.mode === 'historical' && {
    testId: 'outcome-route-b-btn',
    label: say('改走路线 B', 'Try Route B'),
    run: onTryRouteB,
  };
  // One way on is the button, the others are words
  const main = defeat ? replay : canAdvance ? next : routeB || countries || home;
  const others = [home, countries, replay, routeB].filter((a) => !!a && a !== main) as (typeof home)[];

  const wide = (102.8 - config.subturns.length * 1.6) / config.subturns.length;
  const told = config.subturns.map((script) => {
    const report = getSubturnBriefing(
      stage,
      script.subturn,
      randomMode ? 'random' : 'historical',
      state.routeBranch,
      state.country,
    );
    const snap = randomMode
      ? state.historyTrace.find((h) => h.stage === stage && h.subturn === script.subturn)
      : undefined;
    const recordText = snap
      ? say(
          `通胀 ${snap.inflationPct.toFixed(0)}% · 压力 ${snap.bossPower}`,
          `Inflation ${snap.inflationPct.toFixed(0)}% · P ${snap.bossPower}`,
        )
      : script.record[en ? 'en' : 'zh'];
    return {
      when: randomMode ? say(`第 ${script.subturn} 回合`, `Turn ${script.subturn}`) : script.yearLabel,
      headline: (en ? report.headlineEn.split(' · ').pop() : report.headlineZh) ?? '',
      record: recordText,
      text: en ? report.bodyEn : report.bodyZh,
    };
  });
  // One size for all years, and as much of each report as then fits. English headings and figures may take two lines.
  const column = { wide: wide - 1.5, high: en ? 10.8 : 13.9, lead: en ? 1.28 : 1.35 };
  const heading = sizeFor(told.map((year) => year.headline), { wide: wide - 1.5, high: en ? 4.6 : 3.3, lead: 1.1 }, en ? 2.4 : 2.9, 1.25);
  const figure = sizeFor(told.map((year) => year.record), { wide: wide - 1.5, high: en ? 4.4 : 2.6, lead: 1.18 }, 2.1, 1.15);
  const chronicle = sizeFor(told.map((year) => sentences(year.text)[0].trim()), column, en ? 2.1 : 2.2, 1.25);
  const years = told.map((year) => ({ ...year, text: cutToFit(year.text, chronicle, column) }));
  const story = getScenarioOutcome(state)[en ? 'en' : 'zh'];
  const storySize = sizeFor([`${say('　　', 'MM')}${story}`], { wide: 28.4, high: 24.6, lead: en ? 1.36 : 1.5 }, 3.5, 1.9);
  const figures = [
    ...(['CT', 'FS', 'RO'] as const).map((key) => ({
      key,
      name: { CT: say('通胀控制', 'Inflation Control'), FS: say('金融稳定', 'Financial Stability'), RO: say('实体产出', 'Real Output') }[key],
      note: '',
      value: String(stats[key]),
      red: stats[key] <= 0,
    })),
    {
      key: 'P',
      name: say('危机压力', 'Crisis Pressure'),
      note: say(`化解线 ${boss.targetP}，失控线 ${boss.maxControlP}`, `goal ${boss.targetP}, limit ${boss.maxControlP}`),
      value: String(boss.power),
      red: boss.power > boss.maxControlP,
    },
    {
      key: 'π',
      name: say('年通胀率', 'Yearly inflation'),
      note: '',
      value: `${macro.inflationPct.toFixed(0)}%`,
      red: false,
    },
  ];

  return (
    <>
      <Print on="front" className="news">
        <header className="held-place news-head" style={place(-54.5, -41.4, 109, 9.4)}>
          <p className="news-ear">
            <b>{say('号外', 'Extra')}</b>
          </p>
          <strong>{say('中央银行公报', 'Central Bank Gazette')}</strong>
          <p className="news-ear">
            {randomMode ? 'Ekon Land' : country.name[en ? 'en' : 'zh']}
            <br />
            {randomMode ? say(`第 ${stage} 阶段`, `Stage ${stage}`) : config.period}
          </p>
        </header>
        <p className="held-place news-date" style={place(-54.5, -31.2, 109, 3.9)}>
          <span>{say(`第 ${stage} 阶段 · 第 ${subturn} 回合`, `Stage ${stage} · Turn ${subturn}`)}</span>
          <span>
            {randomMode
              ? say(`Ekon Land · ${state.turnYearLabel}`, `Ekon Land · ${state.turnYearLabel}`)
              : say(`推演年份 ${state.turnYearLabel}`, `Simulated years ${state.turnYearLabel}`)}
          </span>
          <span>{state.mode === 'historical' ? say('史实模拟', 'Historical simulation') : say('随机模拟', 'Random simulation')}</span>
        </p>
        <h2 className="held-place news-headline" style={{ ...place(-54.5, -26.9, 109, 11.8), fontSize: `calc(var(--u) * ${Math.min(en ? 9.4 : 10.8, (en ? 178 : 76) / headline.length)})` }}>
          {headline}
        </h2>
        <p
          className="held-place news-deck"
          style={place(-54.5, -15, 109, 4.9)}
          data-testid={shattered ? 'crisis-shattered-banner' : uncontrolled ? 'crisis-uncontrolled-banner' : undefined}
        >
          {deck}
        </p>
        <figure className="held-place news-photo" style={place(-54.5, -8.7, 46, 25)}>
          <div className="halftone">
            <i style={{ backgroundImage: `url(./assets/art/art_${art}.webp)` }} />
          </div>
          <figcaption>{say(captionZh, captionEn)}</figcaption>
        </figure>
        <i className="news-line" style={place(-6.9, -8.7, 0, 25)} />
        <div className="held-place news-story" style={{ ...place(-5.4, -9.5, 28.8, 25.8), fontSize: `calc(var(--u) * ${storySize})` }}>
          <p>{story}</p>
        </div>
        <div className="held-place news-table" style={place(25.2, -8.7, 29.3, 25)}>
          <h3>{say('本阶段收盘', 'Closing figures')}</h3>
          <table>
            <tbody>
              {figures.map(({ key, name, note, value, red }) => (
                <tr key={key} data-red={red || undefined}>
                  <th scope="row">
                    <b>{key}</b> {name}
                    {note && <small>{note}</small>}
                  </th>
                  <td>{value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <i className="news-line" data-across style={place(-54.5, 17.8, 109, 0)} />
        <div className="held-place news-years" style={{ ...place(-54.5, 19, 109, 23.4), gridTemplateColumns: `auto repeat(${years.length}, minmax(0, 1fr))` }}>
          <h3>{randomMode ? say('推演纪要', 'Run chronicle') : say('史实纪要', 'As it was')}</h3>
          {years.map(({ when, headline: line, record, text }) => (
            <section key={when}>
              <small>{when}</small>
              <h4 style={{ fontSize: `calc(var(--u) * ${heading})` }}>{line}</h4>
              <p style={{ fontSize: `calc(var(--u) * ${chronicle})` }}>{text}</p>
              <strong style={{ fontSize: `calc(var(--u) * ${figure})` }}>{record}</strong>
            </section>
          ))}
        </div>
      </Print>
      <Print on="front" box={en ? [31.2, -20, 22, 10] : [29.5, -25.8, 25, 10.8]} ink="stamp" className="stamp" lean={-8} data-bad={defeat || undefined}>
        <span>{defeat ? say('未通过', 'Failed') : say('通过', 'Passed')}</span>
      </Print>
      <Print on="table" ink="chalk" box={[-52, 41.6, 84, 10]}>
        {others.map((a) => (
          <button key={a.testId} type="button" className="chalk-word" data-testid={a.testId} onClick={a.run}>
            {a.label}
          </button>
        ))}
      </Print>
      <PushButton first onPush={main.run} testId={main.testId}>
        {main.label}
      </PushButton>
    </>
  );
};
