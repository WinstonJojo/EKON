import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CardDef, CountryId, LanguageMode, StageNumber } from '../engine/types';
import {
  COUNTRY_SCENARIOS,
  getStageBannedCardTooltips,
  getStageSignatureCardTooltips,
  type CountryScenarioDossier,
  type ScenarioCardTooltipMeta,
  type StageDossierMeta,
} from '../data/scenarios';
import { audioDirector, type AudioMode } from '../audio/AudioDirector';
import { fetchHeldPictures, Other, Photograph, Print, PushButton } from './Held';
import { at, SiteTools, type Box } from './SiteBackdrop';
import './battleHud.css';
import './site.css';

export interface CountrySelectViewProps {
  lang: LanguageMode;
  audioMode: AudioMode;
  onToggleLang: () => void;
  onCycleAudio: () => void;
  onOpenSettings: () => void;
  onBack: () => void;
  initialCountry: CountryId;
  onLaunchScenario: (stage: StageNumber, country: CountryId) => void;
  /** Nobody is at the desk: it lies ready under the main menu, or settings are open in front of it */
  paused?: boolean;
  /** The camera is still on its way here */
  arriving?: boolean;
}

const CODE = { argentina: 'ar', germany: 'de', zimbabwe: 'zw' } as const satisfies Record<CountryId, string>;

const SunOfMay: React.FC = () => (
  <g transform="translate(45, 30)">
    {Array.from({ length: 16 }, (_, i) => (
      <line
        key={i}
        y1="-4.6"
        y2={i % 2 ? -6.4 : -8.2}
        stroke="#C98A1C"
        strokeWidth={i % 2 ? 0.85 : 1.15}
        strokeLinecap="round"
        transform={`rotate(${i * 22.5})`}
      />
    ))}
    <circle r="4.6" fill="#F6B40E" stroke="#8A5810" strokeWidth="0.6" />
    <circle cx="-1.3" cy="-0.8" r="0.55" fill="#8A5810" />
    <circle cx="1.3" cy="-0.8" r="0.55" fill="#8A5810" />
    <path d="M-1.4,1.3 Q0,2.3 1.4,1.3" fill="none" stroke="#8A5810" strokeWidth="0.65" />
  </g>
);

/** Printed on the label of the case */
const Flag: React.FC<{ id: CountryId; name: string }> = ({ id, name }) => (
  <svg viewBox="0 0 90 60" className="case-flag" role="img" aria-label={name} data-testid={`${id}-flag-svg`}>
    {id === 'argentina' && (
      <>
        <rect width="90" height="60" fill="#74ACDF" />
        <rect y="20" width="90" height="20" fill="#FFFFFF" />
        <SunOfMay />
      </>
    )}
    {id === 'germany' && (
      <>
        <rect width="90" height="20" fill="#161616" />
        <rect y="20" width="90" height="20" fill="#da211b" />
        <rect y="40" width="90" height="20" fill="#ffce00" />
      </>
    )}
    {id === 'zimbabwe' && (
      <>
        {['#118944', '#ffcf21', '#d62122', '#161616', '#d62122', '#ffcf21', '#118944'].map((fill, i) => (
          <rect key={i} width="90" height="9" y={(60 * i) / 7} fill={fill} />
        ))}
        <path fill="white" stroke="#171717" strokeWidth="2" d="M-1 -1L39 30L-1 61Z" />
        <path fill="#d62229" d="M14 16L17 25L27 25L19 31L22 41L14 35L6 41L9 31L1 25L11 25Z" />
        <path
          fill="#ffd321"
          stroke="#473522"
          strokeWidth=".65"
          d="M7 24L12 22L14 23L15 27L24 33L19 33L18 39L10 39L10 33L12 32L10 25Z"
        />
      </>
    )}
  </svg>
);

/** The tabs and the label already say which stage and which years */
const shortTitle = (title: string): string =>
  title.replace(/^(第.阶段|Stage \d)\s*[:：]\s*/, '').replace(/\s*[（(][^）)]*\d{4}[^）)]*[）)]$/, '');

const STAT_NAMES = {
  CT: { zh: '通胀控制', en: 'Inflation' },
  FS: { zh: '金融稳定', en: 'Stability' },
  RO: { zh: '实体产出', en: 'Output' },
} as const;

function costOf(card: CardDef, en: boolean): string {
  const costs = Object.entries(card.cost).filter(([, v]) => (v ?? 0) > 0);
  if (!costs.length) return en ? 'No cost' : '无费用';
  return costs.map(([k, v]) => (en ? `−${v} ${k}` : `${STAT_NAMES[k as keyof typeof STAT_NAMES].zh} −${v}`)).join(' · ');
}

interface Open {
  country: CountryId;
  stage: StageNumber;
}

/** About where a thing's middle is, so that it turns round that when it is put down */
const pivot = (x: number, y: number): React.CSSProperties => ({ transformOrigin: `calc(50% + var(--u) * ${x}) calc(50% + var(--u) * ${y})` });

const ZH_STAGE: Record<StageNumber, string> = { 1: '一', 2: '二', 3: '三', 4: '四' };

interface FormProps {
  country: CountryScenarioDossier;
  stage: StageDossierMeta;
  en: boolean;
  /** True when the country has >2 stages and uses vertical index tabs on the right margin */
  multiStage: boolean;
  /** Of the sheets in the folder this one lies on top */
  top: boolean;
  /** It has been taken from below and laid on top; before that it just lay there */
  turned: boolean;
  /** Something new is being put down on it */
  under: boolean;
  onStage: (stage: StageNumber) => void;
  onCard: (card: ScenarioCardTooltipMeta | null) => void;
}

/** Right in the folder: one form for each stage, with an index tab that shows from under the other */
const Form: React.FC<FormProps> = ({ country, stage, en, multiStage, top, turned, under, onStage, onCard }) => {
  const key = en ? 'en' : 'zh';
  const said = top && !under;
  const sheetKey = multiStage ? `sheet_v${stage.stage}` : `sheet_${stage.stage}`;
  const tabKey = multiStage ? `vstage_${stage.stage}` : `stage_${stage.stage}`;
  const tabBox: Box = multiStage ? [-2.1, -8.3, 4.7, 16.6] : [-10.8, -4.7, 21.6, 4.8];
  const sheetBox: Box = multiStage ? [-18.25, -36.8, 39.5, 74] : [-19.5, -36.8, 41.6, 74];
  const cards = (kind: ScenarioCardTooltipMeta['kind']) => {
    const list = kind === 'banned' ? getStageBannedCardTooltips(stage.stage, country.id) : getStageSignatureCardTooltips(stage.stage, country.id);
    return (
      <p className="file-cards" data-kind={kind}>
        {list.map((meta) => (
          <button
            key={meta.cardId}
            type="button"
            data-sound="off"
            data-testid={said ? `${kind}-card-pill-${meta.cardId}` : undefined}
            onPointerEnter={(e) => {
              if (e.pointerType === 'touch') return;
              audioDirector.playCardHover(0.6);
              onCard(meta);
            }}
            onPointerLeave={(e) => e.pointerType !== 'touch' && onCard(null)}
            onFocus={() => onCard(meta)}
            onBlur={() => onCard(null)}
            // Safari gives a button no focus of its own when it is tapped
            onClick={(e) => e.currentTarget.focus()}
          >
            {meta.card.name[key]}
          </button>
        ))}
      </p>
    );
  };
  return (
    <section
      className={`file-part file-form ${multiStage ? 'file-form-multi' : ''} ${top && turned ? 'file-over' : ''}`}
      style={pivot(50, -5)}
      data-top={top}
      data-testid={said ? 'scenario-detail-card' : undefined}
    >
      <Other state={sheetKey} />
      <Print on={tabKey} box={tabBox} className={multiStage ? 'file-vtab' : 'file-tab'} lang={en ? 'en' : 'zh-CN'}>
        <button
          type="button"
          aria-pressed={top}
          data-sound="off"
          data-testid={under ? undefined : `stage-select-${stage.stage}`}
          onClick={() => onStage(stage.stage)}
        >
          <b>{en ? `Stage ${stage.stage}` : `第${ZH_STAGE[stage.stage]}阶段`}</b>
          {multiStage ? <span>{stage.period}</span> : <> {stage.period}</>}
        </button>
      </Print>
      <Print
        on={sheetKey}
        box={sheetBox}
        className="form file-text"
        lang={en ? 'en' : 'zh-CN'}
      >
        {/* What is written on the lower one cannot be reached */}
        <div {...(said ? {} : { inert: '' })}>
          <p className="file-head">
            <span>{en ? country.regionLabel.en.split(' · ').pop() : country.regionLabel.zh}</span>
            <span>{stage.duration[key]}</span>
          </p>
          <h2>{shortTitle(stage.title[key])}</h2>
          <p className="file-crisis">
            {en ? 'Crisis' : '主要危机'}
            <b>{stage.bossName[key]}</b>
          </p>
          <dl>
            <div>
              <dt>{en ? 'Pressure' : '危机压力'}</dt>
              <dd className="typed">{stage.bossStartP}</dd>
            </div>
            <div>
              <dt>{en ? 'Contain' : '化解阈值'}</dt>
              <dd className="typed">≤{stage.bossTargetP}</dd>
            </div>
            <div data-red>
              <dt>{en ? 'Collapse' : '失控红线'}</dt>
              <dd className="typed">&gt;{stage.bossMaxControlP}</dd>
            </div>
          </dl>
          <h3>{en ? 'Starting indicators' : '初始三项指标'}</h3>
          <dl>
            {(['CT', 'FS', 'RO'] as const).map((stat) => (
              <div key={stat}>
                <dt>
                  <b>{stat}</b> {STAT_NAMES[stat][key]}
                </dt>
                <dd className="typed">{stage.startingStats[stat]}</dd>
              </div>
            ))}
          </dl>
          <h3>{en ? 'Key cards' : '主要卡牌'}</h3>
          {cards('signature')}
          <h3>{en ? 'Restricted cards' : '禁用卡牌'}</h3>
          {cards('banned')}
        </div>
      </Print>
    </section>
  );
};

type ContentsProps = Pick<FormProps, 'country' | 'en' | 'under' | 'onStage' | 'onCard'> & {
  stage: StageNumber;
  /** Just taken out of its case */
  arriving: boolean;
};

/** What lies in the folder: a photograph and a cutting on the left, the stage forms (and vertical tabs for 3+ stages) on the right */
const Contents: React.FC<ContentsProps> = ({ country, stage, en, arriving, under, onStage, onCard }) => {
  const event = country.superEvent!;
  const key = en ? 'en' : 'zh';
  const lang = en ? 'en' : 'zh-CN';
  const stages = country.stages!;
  const multiStage = stages.length > 2;
  const first = useRef(stage);
  const turned = useRef(false);
  if (stage !== first.current) turned.current = true;
  const put = arriving ? 'file-put' : '';
  return (
    <div className="file-set" aria-hidden={under || undefined}>
      <section className={`file-part ${put}`} style={pivot(-2, -3)} data-testid={under ? undefined : 'super-event-panel'} lang={lang}>
        <Other state="slip" className="file-cutting" />
        <Print on="slip" box={[-19.4, -13.2, 39, 27.4]} className="file-quote">
          <blockquote>
            <p>{event.quote[key]}</p>
            {/* A line may end after an office, never inside a name */}
            <footer>{event.quoteAttribution[key].replace(/(主席|总统)/, '$1\u200b').replace(/·/g, '\u2060·\u2060')}</footer>
          </blockquote>
        </Print>
        <Other state={`photo_${CODE[country.id]}`} />
        <Print on="photo" box={[-22, 13.3, 44, 5.6]} className="file-caption">
          {event.title[key]}
        </Print>
      </section>
      <div className={`file-part ${put}`} style={{ ...pivot(50, -5), animationDelay: '45ms' }}>
        {stages.map((s) => (
          <Form
            key={s.stage}
            country={country}
            stage={s}
            multiStage={multiStage}
            top={s.stage === stage}
            turned={turned.current}
            {...{ en, under, onStage, onCard }}
          />
        ))}
      </div>
    </div>
  );
};

/** Type that gets smaller until all of it is on the card; the ruled lines stay where they are */
function fitToCard(text: HTMLElement): void {
  text.style.fontSize = '';
  for (let size = 0.97; size > 0.72 && text.scrollHeight > text.clientHeight + 1; size -= 0.03) text.style.fontSize = `${size}em`;
}

/** A card from the index: what a card on the form does, and why it is struck out */
const IndexCard: React.FC<{ meta: ScenarioCardTooltipMeta; stage: StageDossierMeta; en: boolean }> = ({ meta, stage, en }) => {
  const key = en ? 'en' : 'zh';
  const { card } = meta;
  const banned = meta.kind === 'banned';
  const lines = (en ? card.effectLinesEn : card.effectLinesZh) ?? [];
  const reason = (en ? meta.banReasonEn : meta.banReasonZh) ?? stage.lockNote[key];
  const text = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (text.current) fitToCard(text.current);
  });
  return (
    <aside className="file-part file-index" data-testid={banned ? 'banned-card-tooltip' : 'signature-card-tooltip'} role="tooltip" lang={en ? 'en' : 'zh-CN'}>
      <Other state="index" />
      <Print on="index" className="file-card">
        <header>
          <h3>{card.name[key]}</h3>
          <span>{card.typeLabel[key]}</span>
          <em>{costOf(card, en)}</em>
        </header>
        <div ref={text}>
          <ul>
            {(lines.length ? lines : card.effectSummary[key].split('\n')).map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
          <p>{card.historyNote[key]}</p>
          {banned && (
            <p data-red>
              <b>{en ? 'Restricted: ' : '禁用原因：'}</b>
              {reason.replace(/^(Restriction Reason|Restriction|Ban Reason|Banned|禁用原因|锁定原因)\s*[:：]\s*/i, '')}
            </p>
          )}
        </div>
      </Print>
    </aside>
  );
};

/** Where each of the closed files can be taken hold of; the one in front lies on the other two */
const HOLD: Record<CountryId, Box> = {
  argentina: [-72.6, -42.4, 45.2, 27.6],
  germany: [-79, -18.6, 48.6, 31.6],
  zimbabwe: [-84.6, 9.4, 52.4, 40.6],
};

/** How long a paper takes to land on the others (site.css) */
const PUT_MS = 340;

/** The archive's table at night: the closed files on the left, the open one on the right, and a button to begin. */
export const CountrySelectView: React.FC<CountrySelectViewProps> = ({
  lang,
  audioMode,
  onToggleLang,
  onCycleAudio,
  onOpenSettings,
  onBack,
  initialCountry,
  onLaunchScenario,
  paused = false,
  arriving = false,
}) => {
  const en = lang === 'en';
  const key = en ? 'en' : 'zh';
  const [open, setOpen] = useState<Open>({ country: initialCountry, stage: 1 });
  const [under, setUnder] = useState<Open | null>(null);
  const [changed, setChanged] = useState(false);
  const [card, setCard] = useState<ScenarioCardTooltipMeta | null>(null);
  const [launched, setLaunched] = useState<Open | null>(null);
  const landing = useRef<number>();
  const start = useRef<HTMLButtonElement>(null);

  useEffect(fetchHeldPictures, []);
  useEffect(() => () => window.clearTimeout(landing.current), []);
  useEffect(() => {
    if (!paused) start.current?.focus({ preventScroll: true });
  }, [paused]);
  const back = useRef(onBack);
  back.current = onBack;
  useEffect(() => {
    if (paused) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.repeat) back.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [paused]);

  // Pressed too early, the button stays down and the game begins when the camera has come to rest
  const launch = useRef(onLaunchScenario);
  launch.current = onLaunchScenario;
  useEffect(() => {
    if (launched && !arriving) launch.current(launched.stage, launched.country);
  }, [launched, arriving]);

  const put = useCallback(
    (country: CountryId, stage: StageNumber) => {
      if (country === open.country && stage === open.stage) return;
      setCard(null);
      setOpen({ country, stage });
      if (country === open.country) {
        audioDirector.playPaperSlide(true);
        return;
      }
      audioDirector.playPageFlip();
      setChanged(true);
      setUnder(open);
      window.clearTimeout(landing.current);
      landing.current = window.setTimeout(() => setUnder(null), PUT_MS + 60);
    },
    [open],
  );

  const lying = under ? [under, open] : [open];
  const stage = COUNTRY_SCENARIOS.find((c) => c.id === open.country)!.stages!.find((s) => s.stage === open.stage)!;
  return (
    <div className="site site-desk" data-testid="country-select-view">
      <h1 className="hud-sr">{en ? 'Historical Simulation' : '史实模拟'}</h1>
      <main>
        <Photograph of="file" className="file-desk">
          <aside aria-label={en ? 'Country List' : '国家列表'} data-testid="country-list">
            {COUNTRY_SCENARIOS.map((country) => {
              const chosen = open.country === country.id;
              const place = `case_${CODE[country.id]}`;
              const [x, y] = HOLD[country.id];
              const name = country.id === 'argentina' ? (en ? 'Argentina' : '阿根廷') : country.name[key];
              return (
                <button
                  key={country.id}
                  type="button"
                  className="held-part file-case"
                  style={at(HOLD[country.id])}
                  aria-pressed={chosen}
                  data-selected={chosen}
                  data-sound="off"
                  data-testid={`country-card-${country.id}`}
                  onPointerEnter={(e) => e.pointerType !== 'touch' && audioDirector.playCardHover(-0.7)}
                  onClick={() => put(country.id, 1)}
                >
                  <span className="file-pulled" style={{ left: `calc(var(--u) * ${-x})`, top: `calc(var(--u) * ${-y})` }}>
                    <Other state={place} />
                    <Print on={place} box={[-16.6, -7.5, 33.2, 15]} className="file-label" lang={en ? 'en' : 'zh-CN'}>
                      <Flag id={country.id} name={name} />
                      <span>
                        <b>{name}</b>
                        <i>{country.eraRange}</i>
                        <small>{country.superEvent?.subtitle[key].replace('与', '\u200b与')}</small>
                      </span>
                    </Print>
                    {/* Red wax pencil: this one */}
                    <Print on={place} box={[12.4, -14.4, 10.6, 9]} ink="wax" className="file-tick">
                      <svg viewBox="0 0 60 50" data-testid={`country-red-arrow-${country.id}`} aria-hidden="true">
                        <path d="M7 27 C12 32 16 38 20 45 C27 28 38 14 55 5" />
                      </svg>
                    </Print>
                  </span>
                </button>
              );
            })}
          </aside>

          {lying.map((o) => (
            <Contents
              key={o.country}
              country={COUNTRY_SCENARIOS.find((c) => c.id === o.country)!}
              stage={o.stage}
              en={en}
              arriving={changed && o === open}
              under={o !== open}
              onStage={(s) => put(o.country, s)}
              onCard={setCard}
            />
          ))}
          {card && <IndexCard meta={card} stage={stage} en={en} />}

          <PushButton
            hold={start}
            testId="country-start-btn"
            down={!!launched}
            onPush={() => setLaunched(open)}
          >
            {en ? 'Begin' : '开始推演'}
          </PushButton>
        </Photograph>
      </main>

      <header className="site-head">
        <button type="button" className="site-word" onClick={onBack} data-testid="country-back-btn">
          <span aria-hidden="true">←</span> {en ? 'Main menu' : '主界面'}
        </button>
        <SiteTools page="country" {...{ lang, audioMode, onToggleLang, onCycleAudio, onOpenSettings }} />
      </header>
    </div>
  );
};
