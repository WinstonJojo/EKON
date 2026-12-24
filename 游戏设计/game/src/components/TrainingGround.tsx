import { useEffect, useMemo, useRef, useState } from 'react';
import { audioDirector, type AudioMode } from '../audio/AudioDirector';
import { practiceDesk } from '../data/practiceDesk';
import { TRAINING_LESSONS, trainingCard, type TrainingId, type TrainingLesson } from '../data/training';
import { TRAINING_GUIDE } from '../data/trainingGuide';
import type { CardId, LanguageMode } from '../engine/types';
import { BankerDeskScene, type ManualCameraView } from '../scene/BankerDeskScene';
import { getStatueCameraPreset } from '../scene/spatialAnchors';
import type { GraphicsSettings } from '../settings/graphicsSettings';
import { useActionSequencer } from '../sequencer/useActionSequencer';
import { CARD_CATALOG } from '../engine/cards';
import { BattleHudOverlay } from './BattleHudOverlay';
import { fetchHeldPictures, Held, Hung, Print, PushButton } from './Held';
import { ManualPage, Gauges } from './ManualPage';
import { PauseMenu } from './PauseMenu';
import { settlingLoses } from './settlingLoses';
import { TutorialOverlay } from './TutorialOverlay';
import './battleHud.css';
import './training.css';

interface TrainingProps {
  lang: LanguageMode;
  audioTier: AudioMode;
  graphicsSettings: GraphicsSettings;
  paused: boolean;
  reducedMotion: boolean;
  settingsOpen: boolean;
  onToggleLang: () => void;
  onCycleAudio: () => void;
  onEntered?: () => void;
  onExit: () => void;
  onFinish: () => void;
  onSettings: () => void;
}

const cues = { 1: 'CT', 2: 'RO', 3: 'FS' } as const;
const noop = () => {};
/** When the stamp comes down on the report: it starts on its way 130 ms before */
const STAMP_MS = 480;
export function TrainingGround({lang: mode, onExit, onFinish, onSettings, audioTier, graphicsSettings,
  paused, reducedMotion, settingsOpen, onToggleLang, onCycleAudio, onEntered}: TrainingProps) {
  const lang = mode === 'en' ? 'en' : 'zh';
  const isEn = lang === 'en';
  const [lesson, setLesson] = useState<TrainingLesson>(1);
  const [resetNonce, setResetNonce] = useState(0);
  const [played, setPlayed] = useState<TrainingId[]>([]);
  const [ready, setReady] = useState(false);
  const [entered, setEntered] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [step, setStep] = useState(0);
  const [camera, setCamera] = useState<ManualCameraView>('overview');
  const [hover, setHover] = useState<string | null>(null);
  const [inspected, setInspected] = useState<CardId | null>(null);
  const [inspectedInstanceId, setInspectedInstanceId] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [flat, setFlat] = useState(false);
  const exercise = TRAINING_LESSONS[lesson];
  const { state: live, resolved, validations, turn, faces } = useMemo(() =>
    practiceDesk(lesson, played, mode), [lesson, played, mode]);
  const sequence = useActionSequencer({truthState:resolving ? resolved : live,
    paused:paused || settingsOpen || menuOpen, reducedMotion, lang:mode});
  const state = sequence.presentedState;
  const settled = resolving && !sequence.isAnimating && state === resolved;
  useEffect(() => {
    if (!settled) return;
    audioDirector.playTrainingCue(turn.won ? 'win' : 'fail');
    const stamp = window.setTimeout(() => audioDirector.playStampSlam(), reducedMotion ? 0 : STAMP_MS);
    return () => window.clearTimeout(stamp);
  }, [settled,turn.won,reducedMotion]);
  useEffect(fetchHeldPictures, []);
  const battlePhase = settled ? 'over' : resolving ? 'settle' : 'think';
  useEffect(() => {
    audioDirector.setBattleTension('normal');
    audioDirector.setBattlePhase(battlePhase);
  }, [battlePhase]);
  const enemy = CARD_CATALOG[exercise.enemy];
  const strike = resolved.lastEvents.find(e => e.type === 'ENEMY_MINION_ATTACK')!.amount!;
  const hit = turn.damage;
  const pending = sequence.activeBeatKind;
  // First the enemy card strikes, then the crisis; Crisis Pressure itself is settled last of all
  const strikes = sequence.choreography.bossAttackNonce;
  const strikesBefore = useRef(0);
  const direct = strikes === strikesBefore.current;
  const guard = lesson === 3 ? trainingCard('practice_reserves') : trainingCard('practice_relief');
  const blockedFirst = Math.min(strike,turn.absorbed);
  const blockedSecond = turn.absorbed - blockedFirst;
  const actionCaption = () => {
    if (!pending || pending === 'ENEMY_CARD_DROP_IN') return isEn ? 'Enemy deploys ' + enemy.name.en : '敌方入场：「' + enemy.name.zh + '」';
    if (pending === 'ENEMY_CARD_SPOTLIGHT') return isEn ? 'New enemy card: ' + enemy.name.en : '新增敌方牌：「' + enemy.name.zh + '」';
    if (pending === 'CURSE_EXILE')
      return isEn ? 'Capital Flight bypasses shields · FS −10 · P +6' : '「资本外逃」无视护盾 · FS −10 · P +6';
    if (
      pending === 'STATUE_SETTLE_CONS' ||
      pending === 'STATUE_SETTLE_GAINS' ||
      pending === 'STATUE_SETTLE_ENEMY'
    )
      return isEn
        ? `Settling ${exercise.target} · ${turn.stats[exercise.target]} → ${turn.final[exercise.target]}`
        : `指标结算 · ${exercise.target} ${turn.stats[exercise.target]} → ${turn.final[exercise.target]}`;
    if (pending === 'ENEMY_HQ_FLAP_SETTLE')
      return isEn
        ? `Crisis Pressure · ${turn.pressure} → ${hit}`
        : `危机压力 ${turn.pressure} → ${hit}`;
    if (pending === 'ENEMY_HQ_NIXIE_ADVANCE')
      return isEn
        ? 'The clock moves on to the next wave'
        : '时钟进到下一波';
    if (pending === 'ENEMY_SETTLE_PAUSE')
      return isEn
        ? `${exercise.target} held · ${turn.stats[exercise.target]} → ${turn.final[exercise.target]}`
        : `冲击已抵挡 · ${exercise.target} ${turn.stats[exercise.target]} → ${turn.final[exercise.target]}`;
    if (pending === 'CARD_TO_CARD_LINK')
      return isEn ? `Crisis Pressure rises · P +${hit - turn.pressure}` : `危机压力上升 · P +${hit - turn.pressure}`;
    const amount = direct ? strike : hit;
    const blocked = direct ? blockedFirst : blockedSecond;
    const source = direct ? enemy.name[lang] : (isEn ? 'Crisis Impact' : '危机冲击');
    const shield = blocked ? (isEn ? ` · ${guard.name.en} blocks ${blocked}` : ` · ${guard.name.zh}抵挡 ${blocked}`) : '';
    return `${source} ${amount}${shield} · ${exercise.target} ${amount === blocked ? '±0' : '−'+(amount-blocked)}`;
  };
  // An indicator that shakes does so because of the step before
  const said = useRef('');
  if (pending !== 'STATUE_FEEDBACK') said.current = actionCaption();
  const complete = lesson === 3 && turn.won;
  const guide = TRAINING_GUIDE[lesson];
  const focus = guide[step]?.focusTarget;
  const blocked = !entered || !!focus || resolving || sequence.isAnimating || settingsOpen || menuOpen;
  const lethal = !blocked && settlingLoses(state);
  const practice = {lesson, visibleStats: turn.keys, faces, guiding: blocked, resolving};
  const cameraOverride = focus === 'statues' ? getStatueCameraPreset([cues[lesson]]) : null;

  function clearFocus() {
    setHover(null);
    setInspected(null);
    setInspectedInstanceId(null);
    setCamera('overview');
  }
  function start(next: TrainingLesson) {
    clearFocus();
    setResetNonce((n) => n + 1);
    setPlayed([]);
    setResolving(false);
    setStep(next === lesson ? guide.length : 0);
    setLesson(next);
    audioDirector.playTrainingCue('draw');
  }
  function play(uid: string) {
    const inst = state.hand.find(c => c.uid === uid);
    if (blocked || !inst) return;
    if (!validations[uid].playable) {
      setHover(uid);
      audioDirector.playDangerPulse();
      return;
    }
    const id = uid as TrainingId;
    setPlayed([...played,id]);
    setHover(null);
    setInspected(null);
    setInspectedInstanceId(null);

  }
  function settle() {
    if (blocked) return;
    clearFocus();
    strikesBefore.current = strikes;
    setResolving(true);
  }
  /** Esc and the right mouse button: first back to the overview, then the menu */
  function stepBack(): boolean {
    if (blocked || (camera === 'overview' && !inspected)) return false;
    clearFocus();
    return true;
  }
  useEffect(() => {
    if (!entered || settled || settingsOpen || menuOpen) return;
    const key = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === 'Escape' && !focus && !stepBack()) setMenuOpen(true);
      if (event.code === 'Space' && sequence.isAnimating) {
        event.preventDefault();
        sequence.skipAll();
      }
      if (blocked) return;
      if (event.key.toLowerCase() === 'r') start(lesson);
      if (/^[1-4]$/.test(event.key)) {
        const card = state.hand[Number(event.key) - 1];
        if (card) play(card.uid);
      }
    };
    window.addEventListener('keydown',key);
    return () => window.removeEventListener('keydown',key);
  });

  function hint() {
    if (hover && validations[hover] && !validations[hover].playable) {
      const [key, cost] = Object.entries(trainingCard(hover as TrainingId).cost)[0];
      return isEn ? `Paying ${cost} ${key} would take it to 0 or below. Play a card that restores ${key} first.`
        : `支付 ${cost} 点 ${key} 将使其降至 0 或以下，请先打出其他牌补充 ${key}。`;
    }
    if (turn.won) {
      if (!turn.clean) return isEn ? 'You can pass now. For full Crisis Contained, retry and play Targeted Credit and Rate Increase first.' : '当前已可险胜通过。如需达成危机化解，可重练本局并先后打出「定向信贷」与「小幅加息」。';
      return isEn ? 'Requirements met. Throw the switch on the right to settle.' : '已满足过关条件，请拉下右侧的结算闸刀。';
    }
    if (lesson === 1) {
      if (played.length) return isEn ? 'One card is insufficient to absorb this impact. Play the remaining card.' : '仅打出一张牌不足以承受本回合冲击，请继续打出另一张牌。';
      return isEn ? 'Click a card to play it. The left seal shows its cost; each policy puts out one amber lamp on the switch box.' : '点击手牌打出。左侧印章为指标费用，每张政策牌会熄灭闸刀旁的一盏琥珀灯。';
    }
    if (lesson === 2) {
      return played.includes('practice_credit')
        ? (isEn ? 'RO is now sufficient to pay the cost of Rate Increase.' : '当前实体产出（RO）已足够支付加息费用，可打出「小幅加息」。')
        : (isEn ? 'Rate Increase would reduce RO to 0. Play Targeted Credit first to raise RO.' : '直接加息会使 RO 降至 0，请先打出「定向信贷」补充 RO。');
    }
    if (turn.curse && !turn.canPlay(trainingCard('practice_flight'))) return isEn ? 'Play Rate Increase to rebuild CT, then play Capital Flight to remove it.' : '请先加息补充 CT，再打出「资本外逃」清除滞留负面牌。';
    if (turn.curse) return isEn ? 'Play Capital Flight to remove it. Its end-of-turn penalty bypasses shields.' : '请打出「资本外逃」将其清除。留在手牌中的负面牌将无视护盾直接扣减。';
    if (!turn.canPlay(trainingCard('practice_reserves'))) return isEn ? 'Play Targeted Credit to gain enough RO for Reserve Buffer.' : '请先使用「定向信贷」补充 RO，再部署「应急准备金」。';
    return isEn ? 'Deploy Reserve Buffer to absorb withdrawal losses. Unit cards use 1 Unit Action.' : '请部署「应急准备金」抵挡提现冲击，机构牌消耗独立的机构行动。';
  }

  const result = !turn.won ? (isEn ? 'Not Passed' : '本局未通过')
    : !turn.clean ? (isEn ? 'Narrow Victory' : '险胜通过')
    : complete ? (isEn ? 'Training Complete' : '训练完成')
    : (isEn ? 'Lesson Passed' : '本局通过');


  const changeCamera = (next: ManualCameraView) => {
    if (blocked) return;
    if (next === 'enemy_hq' && lesson < 3) return;
    setHover(null);
    setInspected(null);
    setInspectedInstanceId(null);
    setCamera(next);
  };
  return (
    <div className="fixed inset-0" data-testid="training-ground" data-lesson={lesson}
      onContextMenu={(e) => {
        e.preventDefault();
        if (entered && !menuOpen && !settingsOpen) stepBack();
      }}>
      <div className="absolute inset-0" ref={node => { if (node) node.inert = !entered || settled || menuOpen; }}>
        <BankerDeskScene state={state} practice={practice} lang={mode} onReady={() => setReady(true)}
          silentInit={!ready || !entered} initNonce={resetNonce}
          paused={paused || settingsOpen} graphicsSettings={graphicsSettings} reducedMotion={reducedMotion}
          choreography={sequence.choreography} isAnimating={sequence.isAnimating} sequencerSpeed={sequence.speed}
          cameraMode={camera} cameraOverride={sequence.cameraOverride ?? cameraOverride} onCameraModeChange={blocked ? undefined : changeCamera}
          tutorialFocusTarget={focus ?? null} parallaxLocked={blocked}
          hoveredCardUid={blocked ? null : hover} selectedCardUid={null} validations={validations}
          onHoverCard={setHover} onClickCard={play} onClickLockedCard={play}
          onPrepareCardOrigin={sequence.recordHandOrigin}
          onTargetEnemy={noop} onTargetBoss={noop} onTargetShield={noop}
          onInspectBoardCard={(cardId, instanceId) => {
            setInspected(cardId);
            setInspectedInstanceId(cardId ? (instanceId ?? null) : null);
          }}
          lethal={lethal} settling={resolving} onEndTurn={settle} onFlat={setFlat} />
        <BattleHudOverlay state={state} practice={practice} lang={mode} flat={flat}
          cameraMode={camera} isAnimating={sequence.isAnimating} hoveredCardUid={blocked ? null : hover}
          inspectedBoardCardId={blocked ? null : inspected} inspectedBoardInstanceId={inspectedInstanceId}
          paused={paused || settingsOpen} reducedMotion={reducedMotion}
          selectedCardUid={null} validations={validations} lethal={lethal}
          enemySpotlight={sequence.choreography.enemySpotlight}
          onOpenMenu={() => setMenuOpen(true)} onSelectCameraMode={changeCamera}
          onSkipAnimation={sequence.skipAll} onDismissSpotlight={sequence.dismissSpotlight}
          onEndTurn={settle} onCancelSelection={clearFocus}
          onTargetEnemy={noop} onTargetBoss={noop} onTargetShield={noop} />
        {resolving && !settled && <Hung of="slip" className="training-tip" body="training-words" aria-live="polite" data-testid="training-enemy-action">
          <b>{isEn ? 'Turn-End Resolution' : '回合末结算'}</b><p>{said.current}</p>
        </Hung>}
        {!blocked && camera === 'overview' && <Hung of="slip" className="training-tip" body="training-words" aria-live="polite">
          <b>{exercise.title[lang]}</b><p>{hint()}</p>
        </Hung>}
      </div>
      <PauseMenu open={menuOpen} lang={mode} place={exercise.title[lang]} audioTier={audioTier} speed={sequence.speed}
        inert={settingsOpen} onClose={() => setMenuOpen(false)}
        briefingLabel={isEn ? 'Show the guide again' : '重看引导'}
        onOpenBriefing={() => {setMenuOpen(false); start(lesson); setStep(0);}}
        onReset={() => {setMenuOpen(false); start(lesson);}}
        onCycleAudio={onCycleAudio} onToggleLang={onToggleLang}
        onToggleSpeed={() => sequence.setSpeed(sequence.speed === 1 ? 2 : 1)}
        onOpenSettings={onSettings} onReturnHome={onExit} />
      <Held open={!entered} label={isEn ? 'Tutorial' : '教学'} picture="book" onClose={onExit}>
        {!entered && <>
          <ManualPage side="left" folio={lesson * 2 + 2} run={isEn ? ['EKON Operating Manual', 'Practice'] : ['EKON 操作手册', '教学篇']} lang={lang}>
            <p className="book-lead">{isEn ? `Game ${lesson}` : `第${'一二三'[lesson - 1]}局`}</p>
            <h2>{exercise.title[lang]}</h2>
            <p>{exercise.brief[lang]}</p>
            <Gauges lang={lang} ringed={cues[lesson]} />
          </ManualPage>
          <ManualPage side="right" folio={lesson * 2 + 3} run={isEn ? [exercise.title.en, 'EKON Operating Manual'] : [`第${'一二三'[lesson - 1]}局　${exercise.title.zh}`, 'EKON 操作手册']} lang={lang}>
            <h3>{isEn ? 'In this lesson' : '这一局讲什么'}</h3>
            <ol>
              {guide.map((g, i) => <li key={g.titleEn}><b>{i + 1}</b>{isEn ? g.titleEn : g.titleZh}</li>)}
            </ol>
            <table><tbody>
              {([1, 2, 3] as const).map((n) =>
                <tr key={n} data-now={n === lesson || undefined}>
                  <th scope="row">{isEn ? `Game ${n}` : `第${'一二三'[n - 1]}局`}</th>
                  <td>{TRAINING_LESSONS[n].title[lang]}</td>
                </tr>)}
            </tbody></table>
          </ManualPage>
          <Print on="table" ink="chalk" box={[-60, 41, 60, 10]}>
            <button type="button" className="chalk-word" onClick={onExit}>{isEn ? 'Back' : '返回主界面'}</button>
          </Print>
          <PushButton first testId="training-enter" disabled={!ready}
            onPush={() => {setEntered(true); onEntered?.(); audioDirector.playTrainingCue('draw');}}>
            {ready ? (isEn ? 'Begin' : '开始') : (isEn ? 'Wait…' : '请稍候')}
          </PushButton>
          {!ready && <p className="hud-sr" role="status">{isEn ? 'Laying the table…' : '正在布置牌桌…'}</p>}
        </>}
      </Held>
      <TutorialOverlay active={entered && !settled && !!focus} lesson={lesson} stepIndex={step} lang={mode}
        onPrev={() => setStep(Math.max(0,step-1))} onNext={() => setStep(step+1)} onSkip={() => setStep(guide.length)} />
      <Held open={settled} label={isEn ? 'Lesson report' : '本局成绩'} picture="report" testId="training-result" data={{ 'data-won': turn.won }} paper>
        {settled && <>
          <Print on="a" className="form report" lang={lang}>
            <p className="form-head"><b>{isEn ? 'Report' : '成绩单'}</b><span>{isEn ? `Game ${lesson}, ${exercise.title.en}` : `第${'一二三'[lesson - 1]}局　${exercise.title.zh}`}</span></p>
            <div className="report-gap" />
            <table><tbody>
              {turn.curse && <tr data-red><th>{trainingCard('practice_flight').name[lang]}</th><td className="typed">FS −10　P +6</td></tr>}
              <tr data-red><th>{enemy.name[lang]}</th><td className="typed">−{strike}</td></tr>
              <tr data-red><th>{isEn ? 'Crisis impact' : '危机冲击'}</th><td className="typed">−{hit}</td></tr>
              {turn.absorbed > 0 && <tr><th>{guard.name[lang]}{isEn ? ' (shield)' : '（护盾）'}</th><td className="typed">+{turn.absorbed}</td></tr>}
              {turn.keys.map((key, i) =>
                <tr key={key} data-red={turn.final[key]! <= 0 || undefined} data-sum={i === 0 || undefined}>
                  <th>{key} {{ CT: isEn ? 'Inflation Control' : '通胀控制', FS: isEn ? 'Financial Stability' : '金融稳定', RO: isEn ? 'Real Output' : '实体产出' }[key]}</th>
                  <td className="typed">{turn.stats[key]} → {turn.final[key]}</td>
                </tr>)}
              {lesson === 3 && <tr><th>P {isEn ? 'Crisis Pressure' : '危机压力'}</th><td className="typed">{turn.pressure} → {hit}</td></tr>}
            </tbody></table>
            {!turn.won ? (
              <p className="form-note">{turn.curse ? (isEn ? 'The hold-penalty card deducted FS before shields applied. Play Capital Flight to remove it.' : '滞留负面牌先于护盾扣减了 FS。请打出「资本外逃」将其清除。')
                : isEn ? `${exercise.target} fell to 0. ${hint()}` : `${exercise.target} 已降至 0。${hint()}`}</p>
            ) : complete ? (
              <p className="form-note">{isEn ? 'Each campaign stage lasts 3 or 4 turns, one for each turning point of its history. Every turn starts with 3 Policy Actions and 1 Unit Action. Clearing an enemy card restores 1 Policy Action (up to 3). Keep all three indicators above 0 and Crisis Pressure within the Collapse Threshold after the last turn.' : '正式对局每阶段 3 至 4 回合，一回合对应一个历史节点，每回合初始为 3 次政策行动与 1 次机构行动。每清除 1 张敌方牌可恢复 1 次政策行动（上限 3 次）。须全程保持三项指标大于 0，并在最后一回合末将危机压力控制在失控红线以内。'}</p>
            ) : (
              <p className="form-note">{lesson === 1 ? (isEn ? 'Price Guidance restored CT. Price Relief spent 4 CT but blocked a larger 8-point loss.' : '「稳价指引」补充了 CT；「短期补贴」消耗了 4 点 CT，但抵挡了 8 点更大扣减。')
                : (isEn ? 'Targeted Credit raised RO first, allowing you to afford Rate Increase. Card play order determines whether later costs can be paid.' : '先打出「定向信贷」补充产出，使后续「小幅加息」的费用得以支付。出牌顺序直接影响可行性。')}</p>
            )}
          </Print>
          <Print on="a" box={[-15, -30, 30, 11]} ink="stamp" className="stamp report-stamp" lean={-3.6} data-bad={!turn.won || undefined}>
            <span>{result}</span>
          </Print>
          <Print on="table" ink="chalk" box={[-66, 41, 70, 10]}>
            <button type="button" className="chalk-word" onClick={onExit}>{isEn ? 'Back' : '返回主界面'}</button>
            {turn.won && <button type="button" className="chalk-word" onClick={() => start(lesson)}>{isEn ? 'Retry' : '重练本局'}</button>}
          </Print>
          <PushButton first testId="training-next"
            onPush={() => complete ? onFinish() : start(turn.won ? (lesson === 1 ? 2 : 3) : lesson)}>
            {!turn.won ? (isEn ? 'Try again' : '重试本局') : complete ? (isEn ? 'Countries' : '选择国家') : (isEn ? 'Next game' : '下一局')}
          </PushButton>
        </>}
      </Held>
    </div>
  );
}
