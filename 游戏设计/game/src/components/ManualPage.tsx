import React from 'react';
import { Print, Ring } from './Held';

/** One page of the open manual: running head, text, page number */
export const ManualPage: React.FC<React.PropsWithChildren<{ side: 'left' | 'right'; folio: number; run: [string, string]; lang: 'zh' | 'en' }>> = ({
  side,
  folio,
  run,
  lang,
  children,
}) => (
  <Print on={side} className="book" data-side={side} lang={lang}>
    <header className="book-run">
      <span>{run[0]}</span>
      <span>{run[1]}</span>
    </header>
    {children}
    <i className="book-folio">{folio}</i>
  </Print>
);

const GAUGES = [
  ['CT', '通胀控制', 'Inflation Control', '物价稳定的程度。蜡烛越短，物价越危险。', 'How stable prices are. The shorter the candle, the greater the danger.'],
  ['FS', '金融稳定', 'Financial Stability', '银行的流动性与储备。铁笼里的金条就是储备。', 'The liquidity of the banks and their reserves: the gold in the cage.'],
  ['RO', '实体产出', 'Real Output', '生产与就业的水平。工厂还在冒烟，就还有产出。', 'Production and jobs. While the works still smoke, there is output.'],
] as const;

/** The three things on the table that show the indicators, engraved (scripts/build_manual_figures.py) */
export const Gauges: React.FC<{ lang: 'zh' | 'en'; ringed?: string; explained?: boolean }> = ({ lang, ringed, explained }) => (
  <figure className="book-plate">
    <div className="book-gauges" lang={lang}>
      {GAUGES.map(([key, zh, en, noteZh, noteEn]) => (
        <div key={key}>
          <span className="book-engraving">
            <img src={`./assets/site/manual_${key.toLowerCase()}.webp`} alt="" draggable={false} />
            {ringed === key && <Ring />}
          </span>
          <b>
            {key} {lang === 'en' ? en : zh}
          </b>
          {explained && <span className="book-note">{lang === 'en' ? noteEn : noteZh}</span>}
        </div>
      ))}
    </div>
  </figure>
);
