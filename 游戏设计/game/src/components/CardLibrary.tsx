import React, { useEffect, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { audioDirector } from '../audio/AudioDirector';
import { CARD_CATALOG, CORRALITO_GATE_TOKEN, isMinionPlayCard } from '../engine/cards';
import type { LanguageMode } from '../engine/types';
import { practiceFace } from '../data/practiceDesk';
import { TRAINING_CARDS } from '../data/training';
import { place, Print, Ring } from './Held';
import './cardLibrary.css';

const gate = CORRALITO_GATE_TOKEN;
const catalog = Object.values(CARD_CATALOG);
const training = TRAINING_CARDS.map(card => {
  const face = practiceFace(card, card.lesson);
  return {
    ...face, id: card.id, practice: face, effectSummary: card.effect,
    originLabel: { zh: '训练专用 · 第 ' + card.lesson + ' 局', en: 'Training only · Game ' + card.lesson },
  };
});
const cards = [...catalog, { ...gate, id: gate.cardId }, ...training];
/** One divider for each (scripts/build_held_things.py) */
const filters = [
  ['all', '全部', 'All'], ['player', '玩家牌', 'Player'],
  ['enemy', '敌方', 'Enemy'], ['curse', '负面牌', 'Penalty'], ['token', '衍生', 'Token'],
  ['training', '训练专用', 'Training'],
] as const;
type Filter = typeof filters[number][0];
type Card = typeof cards[number];

function group(card: Card) {
  if ('practice' in card) return 'training';
  if (!('origin' in card) || card.isToken) return 'token';
  return card.origin === 'enemy' || card.origin === 'curse' ? card.origin : 'player';
}

function expense(card: Card, en: boolean) {
  if (!('cost' in card)) return en ? 'Created by Corralito' : '由存款冻结令生成';
  if (card.origin === 'enemy') return en ? 'Enemy deployment' : '敌方部署';
  const action = isMinionPlayCard('practice' in card ? card.practice : card) ? (en ? 'Unit' : '机构') : (en ? 'Policy' : '政策');
  const cost = Object.entries(card.cost).map(([k,v]) => k + ' −' + v).join(' · ');
  return action + ' × 1 · ' + (cost || (en ? 'No stat cost' : '无费用'));
}

function DeskFace({card, lang, onEnlarge}: {card: Card; lang: LanguageMode; onEnlarge: (face: HTMLCanvasElement) => void}) {
  const surface = useRef<HTMLCanvasElement>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const en = lang === 'en';
  useEffect(() => {
    let current = true;
    const req = 'practice' in card
      ? { cardId: card.practice.id, practiceFace: card.practice, lang }
      : { cardId: card.id, lang };
    import('../scene/CardTextureCache').then(async ({ loadCardFaceArt, renderV3CardToCanvas }) => {
      if (!current) return;
      const art = await loadCardFaceArt(req);
      if (!current || !surface.current) return;
      if (!art) throw new Error('Unavailable artwork: ' + card.id);
      renderV3CardToCanvas(surface.current, req);
      setStatus('ready');
    }).catch(() => { if (current) setStatus('failed'); });
    return () => { current = false; };
  }, [card, lang]);

  return <div className="library-face" data-status={status}>
    <button type="button" onClick={() => surface.current && onEnlarge(surface.current)} disabled={status !== 'ready'}
      title={en ? 'Enlarge card' : '放大牌面'}>
      <canvas ref={surface} width={640} height={960} role="img" data-testid="library-face"
        aria-label={en ? card.name.en + ' card face' : card.name.zh + '完整牌面'} />
    </button>
    {status !== 'ready' && <span role="status">{status === 'loading'
      ? (en ? 'Loading card…' : '正在读取牌面…')
      : (en ? 'Card image unavailable' : '牌面暂时无法载入')}</span>}
  </div>;
}

/** The inside of the card drawer */
export function CardLibrary({lang}: {lang: LanguageMode | 'zh'}) {
  const en = lang === 'en';
  const key = en ? 'en' : 'zh';
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [selected, setSelected] = useState<Card['id']>();
  const [closeUp, setCloseUp] = useState<HTMLCanvasElement | null>(null);
  useEffect(() => {
    if (!closeUp) return;
    const back = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopImmediatePropagation();
      setCloseUp(null);
    };
    window.addEventListener('keydown', back, true);
    return () => window.removeEventListener('keydown', back, true);
  }, [closeUp]);
  const needle = query.trim().toLowerCase();
  const visible = cards.filter(card => {
    if (filter !== 'all' && filter !== group(card)) return false;
    if (!needle) return true;
    return [card.id, ...Object.values(card.name), ...Object.values(card.subtitle), ...Object.values(card.typeLabel),
      ...Object.values(card.effectSummary), 'origin' in card ? Object.values(card.originLabel).join(' ') : 'Token 衍生牌',
      expense(card, false), expense(card, true)]
      .join(' ').toLowerCase().includes(needle);
  });
  const current = visible.find(c => c.id === selected) ?? visible[0];

  const tokenCount = cards.filter(c => group(c) === 'token').length;
  const regularCatalogCount = catalog.filter(c => !c.isToken).length;
  return <section className="card-library" data-testid="card-library" aria-label={en ? 'Card library' : '卡牌库'}>
    <Print on="find" className="library-find">
      <label>
        <Search aria-hidden="true" />
        <input type="search" placeholder={en ? 'Name or effect' : '搜索牌名或效果'} value={query}
          aria-label={en ? 'Find a card' : '搜索卡牌'} onChange={event => setQuery(event.target.value)} />
      </label>
    </Print>
    <Print on="tabs" className="library-tabs">
      {filters.map(([id, zh, english], i) =>
        <button type="button" className="held-place library-tab" style={place(-53.8 + i * 17.9, -3.75, 17, 7.5)} key={id}
          aria-pressed={filter === id} data-testid={'library-filter-' + id} data-sound="off"
          onClick={() => { audioDirector.playPageFlip(i); setFilter(id); setSelected(undefined); }}>
          {filter === id && <Ring />}
          <span>{en ? english : zh}</span>
        </button>)}
    </Print>
    {current && <Print on="list" className="library-list">
      <div className="held-scroll library-index" key={filter + needle}
        onKeyDown={event => {
          if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
          event.preventDefault();
          const target = event.target as HTMLButtonElement;
          const sibling = event.key === 'ArrowUp' ? target.previousElementSibling : target.nextElementSibling;
          if (sibling instanceof HTMLButtonElement) { sibling.focus(); sibling.click(); }
        }}>
        {visible.map(card => <button key={card.id} type="button" data-testid={`library-${card.id}`} data-sound="off"
          data-first={card.id === current.id || undefined} aria-pressed={card.id === current.id}
          onClick={() => { audioDirector.playCardHover(-1); setSelected(card.id); }}>
          <img src={card.artPath} alt="" loading="lazy" decoding="async" />
          <span>{card.name[key]}<small>{'practice' in card ? (en ? 'Training · ' : '训练 · ') : ''}
            {group(card) === 'token' ? (en ? 'Token' : '衍生牌') : card.typeLabel[key]}</small></span>
        </button>)}
      </div>
    </Print>}
    <Print on="record" className="library-record" lang={key}>
      {current ? <article key={current.id + key} className="library-page" data-testid="library-detail">
        <DeskFace card={current} lang={en ? 'en' : 'bilingual'} onEnlarge={setCloseUp} />
        <div className="held-scroll library-copy" tabIndex={0}>
          <p className="library-kind">{'originLabel' in current ? current.originLabel[key] : (en ? 'Token' : '衍生牌')}</p>
          <h2>{current.name[key]}</h2>
          <p className="library-cost">{expense(current, en)}</p>
          <h3>{en ? 'Card effects' : '卡牌效果'}</h3>
          <p className="whitespace-pre-line">{current.effectSummary[key]}</p>
          <h3>{'practice' in current ? (en ? 'Training rule' : '训练规则') : (en ? 'Background' : '历史背景')}</h3>
          <p className="library-history">{current.historyNote[key]}</p>
          {'apConceptTag' in current && !('practice' in current) &&
            <p className="library-concept">{current.apConceptTag[key]}</p>}
          <p className="library-count">
            <span aria-live="polite">{en ? `${visible.length} shown` : `显示 ${visible.length} 张`}</span>
            {en ? `${regularCatalogCount} catalog · ${tokenCount} tokens · ${training.length} training only`
              : `正式牌 ${regularCatalogCount} 张 · 衍生牌 ${tokenCount} 张 · 训练专用 ${training.length} 张`}
          </p>
        </div>
      </article> : <p role="status" className="library-none">
        {en ? 'No match. Try another name or category.' : '没有匹配的卡牌，请更换关键词或分类。'}</p>}
    </Print>
    {closeUp && <button type="button" className="library-close-up held-place" style={place(-83, -50, 166, 100)} data-takes-esc data-sound="off"
      aria-label={en ? 'Back' : '收起'} onClick={() => setCloseUp(null)}
      onContextMenu={event => { event.preventDefault(); event.stopPropagation(); setCloseUp(null); }}>
      <canvas width={640} height={960} ref={to => { to?.getContext('2d')?.drawImage(closeUp, 0, 0); }} />
    </button>}
  </section>;
}
