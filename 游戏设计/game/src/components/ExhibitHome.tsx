import React, { useEffect, useState } from 'react';
import type { LanguageMode } from '../engine/types';
import { audioDirector, type AudioMode } from '../audio/AudioDirector';
import { vitalColor } from '../data/vitalColor';
import { CardLibrary } from './CardLibrary';
import { fetchHeldPictures, Held, Print, PushButton } from './Held';
import { Gauges, ManualPage } from './ManualPage';
import { around, Cutout, hold, SiteTools, type Box, type PictureName } from './SiteBackdrop';
import './battleHud.css';
import './site.css';

export interface ExhibitHomeProps {
  lang: LanguageMode;
  audioMode: AudioMode;
  onToggleLang: () => void;
  onCycleAudio: () => void;
  onOpenSettings: () => void;
  onStartTutorial: () => void;
  onStartRandom: () => void;
  onOpenCountrySelect: () => void;
}

interface Mode {
  testId: string;
  /** The same thing under its own spotlight */
  light: PictureName;
  /** Where it can be taken hold of */
  hold: Box;
  /** Middle of its enamel plate */
  plate: number;
  title: { zh: string; en: string };
  line: { zh: string; en: string };
  touch: () => void;
  take: () => void;
}

/** From left to right on the table */
const MODES: Record<'tutorial' | 'historical' | 'random', Mode> = {
  tutorial: {
    testId: 'menu-btn-tutorial',
    light: 'room_manual',
    hold: [-79, 3, 43, 39],
    plate: -57.55,
    title: { zh: '快速上手', en: 'Quick Start' },
    line: { zh: '分步熟悉规则与界面', en: 'Step-by-step rules tutorial' },
    touch: () => audioDirector.playCardHover(-1),
    take: () => audioDirector.playPaperSlide(true),
  },
  historical: {
    testId: 'menu-btn-historical',
    light: 'room_dossiers',
    hold: [-22, -4, 44, 46],
    plate: 0,
    title: { zh: '史实模拟', en: 'Historical Simulation' },
    line: { zh: '按历史时期选择国家剧本', en: 'Country scenarios, 1914–2019' },
    touch: () => audioDirector.playCardHover(0),
    take: () => audioDirector.playPageFlip(),
  },
  random: {
    testId: 'menu-btn-random',
    light: 'room_dealer',
    hold: [35, -7, 44, 49],
    plate: 57.55,
    title: { zh: '随机模拟', en: 'Random Simulation' },
    line: { zh: 'Ekon Land 全牌池真随机推演', en: 'Ekon Land · Shuffled full-deck sandbox' },
    touch: () => audioDirector.playDealerTick(),
    take: () => audioDirector.playDealerShot(),
  },
};

const ALERTS = [
  [51, 100, '蓝', 'Blue'],
  [31, 50, '绿', 'Green'],
  [11, 30, '黄', 'Yellow'],
  [0, 10, '红', 'Red'],
] as const;

/** The main menu: three things on his table, each with its enamel plate. The room itself is in SiteBackdrop. */
export const ExhibitHome: React.FC<ExhibitHomeProps> = ({
  lang,
  audioMode,
  onToggleLang,
  onCycleAudio,
  onOpenSettings,
  onStartTutorial,
  onStartRandom,
  onOpenCountrySelect,
}) => {
  const [dialog, setDialog] = useState<'library' | 'howto' | null>(null);
  const en = lang === 'en';
  const key = en ? 'en' : 'zh';

  useEffect(fetchHeldPictures, []);
  const close = () => setDialog(null);

  const start = { tutorial: onStartTutorial, historical: onOpenCountrySelect, random: onStartRandom };
  return (
    <>
      <div className="site" data-testid="exhibit-home">
        <h1 className="hud-sr" data-testid="ekon-masthead">
          EKON
        </h1>
        <nav className="site-stage" aria-label={en ? 'Game Modes' : '模式入口'} data-testid="home-mode-buttons">
          {(Object.keys(MODES) as (keyof typeof MODES)[]).map((id) => {
            const mode = MODES[id];
            return (
              <button
                key={id}
                type="button"
                className="site-hold site-object"
                style={hold(mode.hold)}
                data-testid={mode.testId}
                data-sound="off"
                onPointerEnter={(e) => e.pointerType !== 'touch' && mode.touch()}
                onClick={() => {
                  mode.take();
                  start[id]();
                }}
              >
                <Cutout name={mode.light} className="site-spot" />
                {id === 'historical' && (
                  <span aria-hidden="true" className="site-piece dossier-covers" style={around(0, 13.25, 32, 23.5)} />
                )}
                <span className="site-piece site-plate" style={around(mode.plate, 34.25, 33.4, 9.6)}>
                  <b>{mode.title[key]}</b>
                  <small>{mode.line[key]}</small>
                </span>
              </button>
            );
          })}
        </nav>
        <footer className="site-foot">
          <p className="site-name">
            {en ? 'Economic Kinetics of Nations' : '国家经济动力学'}
            <span>{en ? 'Offline edition' : '离线版'}</span>
          </p>
          <SiteTools page="home" {...{ lang, audioMode, onToggleLang, onCycleAudio, onOpenSettings }}>
            <button type="button" className="site-word" onClick={() => setDialog('library')} data-testid="menu-btn-library" data-sound="off">
              {en ? 'Card library' : '卡牌库'}
            </button>
            <button type="button" className="site-word" onClick={() => setDialog('howto')} data-testid="menu-btn-howto" data-sound="off">
              {en ? 'How to play' : '玩法说明'}
            </button>
          </SiteTools>
        </footer>
      </div>

      <Held open={dialog === 'library'} label={en ? 'Card library' : '卡牌库'} picture="drawer" testId="library-modal" onClose={close} paper>
        {dialog === 'library' && (
          <>
            <Print on="name" className="drawer-name">
              <h2>{en ? 'Card library' : '卡牌库'}</h2>
            </Print>
            <Print on="shut" className="drawer-shut">
              <button type="button" onClick={close} data-sound="off">
                {en ? 'Close' : '关闭'} <kbd>Esc</kbd>
              </button>
            </Print>
            <CardLibrary lang={lang} />
          </>
        )}
      </Held>

      <Held open={dialog === 'howto'} label={en ? 'How to Play' : '玩法说明'} picture="book" testId="howto-modal" onClose={close} paper>
        {dialog === 'howto' && (
          <>
            <ManualPage side="left" folio={2} run={en ? ['EKON Operating Manual', 'The rules'] : ['EKON 操作手册', '规则篇']} lang={key}>
              <h2>{en ? 'How to Play' : '玩法说明'}</h2>
              <p>
                {en
                  ? 'Each stage follows the history of the country, one turn for every period. Playing a policy card spends the indicator shown on its seal while updating the live Money Market, Bank T-Account, and Loanable Funds models.'
                  : '每个阶段照着这个国家的历史往下走，一段时期就是一个回合。打出政策牌会直接扣减对应指标，同时实时更新货币市场、银行资产负债表与可贷资金模型。'}
              </p>
              <h3>{en ? 'Core rules' : '核心规则'}</h3>
              <ul>
                <li>
                  {en
                    ? 'Start each turn with 1 Unit Action and 3 Policy Actions. Clearing an enemy card restores 1 Policy Action, up to 3.'
                    : '每回合初始为 1 次机构行动与 3 次政策行动。每清除 1 张敌方牌可恢复 1 次政策行动，上限 3 次。'}
                </li>
                <li>
                  {en
                    ? 'Victory and defeat: keep all 3 indicators above 0, and keep Crisis Pressure at or below the Collapse Threshold by the end of the last turn.'
                    : '胜负判定：全程保持三项指标大于 0，且最后一个回合结束时危机压力不超过失控红线即可通过。'}
                </li>
              </ul>
            </ManualPage>
            <ManualPage side="right" folio={3} run={en ? ['The three indicators', 'EKON Operating Manual'] : ['三项指标', 'EKON 操作手册']} lang={key}>
              <h3>{en ? 'The three indicators' : '三项指标'}</h3>
              <Gauges lang={key} explained />
              <h3>{en ? 'Alert colours' : '警戒色'}</h3>
              <p className="manual-alerts">
                {ALERTS.map(([low, high, zh, name]) => (
                  <span key={low}>
                    <i style={{ background: vitalColor(high) }} />
                    {en ? name : zh} {low}–{high}
                  </span>
                ))}
              </p>
            </ManualPage>
            <PushButton first onPush={close} testId="howto-close-btn">
              {en ? 'Close' : '合上'}
            </PushButton>
          </>
        )}
      </Held>
    </>
  );
};
