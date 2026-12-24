import React, { useEffect, useRef, useState } from 'react';
import type { APPreviewProjection, GameState, LanguageMode } from '../engine/types';
import { turnsInStage } from '../engine/reducer';
import { MoneyMarketChartSVG, InflationComparisonSVG, TAccountPanel, LoanableFundsPanel, FisherPanel } from './APClipboard';
import { Held, place, Print } from './Held';

export interface ChartZoomModalProps {
  open: boolean;
  onClose: () => void;
  state: GameState;
  lang: LanguageMode;
  apPreview?: APPreviewProjection | null;
  historicalRef?: number[];
}

/** Everything on the sheet was drawn for a sheet as wide as this; on another screen it is enlarged with the clipboard. English runs longer. */
const SHEET_PX = { zh: 940, en: 1010 };
/** Below this the letters would get too small: then the sheet is longer than the clipboard and scrolls */
const SMALLEST = 0.86;

/** All the charts at once, on the clipboard that the economists send over */
export const ChartZoomModal: React.FC<ChartZoomModalProps> = ({ open, lang, onClose, ...charts }) => (
  <Held open={open} label={lang === 'en' ? 'Economic charts' : '经济图表'} picture="clipboard" testId="chart-zoom-modal" onClose={onClose} paper>
    {open && <Clipboard {...charts} lang={lang} onClose={onClose} />}
  </Held>
);

const Clipboard: React.FC<Omit<ChartZoomModalProps, 'open'>> = ({ onClose, state, lang, apPreview = null, historicalRef }) => {
  const en = lang === 'en';
  const sheet = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  useEffect(() => {
    if (!sheet.current) return;
    const watch = new ResizeObserver(([entry]) => setZoom(Math.max(SMALLEST, entry.contentRect.width / SHEET_PX[en ? 'en' : 'zh'])));
    watch.observe(sheet.current);
    return () => watch.disconnect();
  }, [en]);
  const shared = { state, lang, apPreview, large: true };
  return (
    <Print on="sheet" className="charts">
      <header className="held-place charts-head" style={place(-63, -35.4, 126, 6)}>
        <h2>{en ? 'Economic charts' : '经济图表'}</h2>
        <p>
          {en ? `Stage ${state.stage} · Turn ${state.subturn} of ${turnsInStage(state)} · ${state.turnYearLabel}` : `第 ${state.stage} 阶段 · 第 ${state.subturn} 回合 · ${state.turnYearLabel}`}
        </p>
        <button type="button" className="paper-word" data-first onClick={onClose} data-testid="chart-zoom-close" data-sound="off">
          {en ? 'Put it down' : '放下'} <kbd>Esc</kbd>
        </button>
      </header>
      <div ref={sheet} className="held-place held-scroll charts-sheet archival-scroll" style={place(-63, -27.6, 126, 67)}>
        <div style={{ zoom }}>
          <section>
            <MoneyMarketChartSVG {...shared} />
          </section>
          <section>
            <InflationComparisonSVG {...shared} historicalRef={historicalRef} />
          </section>
          <section>
            <LoanableFundsPanel {...shared} />
          </section>
          <section className="charts-bank">
            <TAccountPanel {...shared} />
          </section>
          <section>
            <FisherPanel {...shared} noteElsewhere />
          </section>
        </div>
      </div>
    </Print>
  );
};
