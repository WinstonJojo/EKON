import React, { useEffect, useRef } from 'react';
import type { LanguageMode } from '../engine/types';
import type { TrainingLesson } from '../data/training';
import { TRAINING_GUIDE } from '../data/trainingGuide';
import { vitalColor, VITAL_THRESHOLDS } from '../data/vitalColor';
import { Hung, Ring } from './Held';

export type { TutorialFocusTarget } from '../data/trainingGuide';
const gaugeValues = [100, VITAL_THRESHOLDS.green, VITAL_THRESHOLDS.yellow, VITAL_THRESHOLDS.red];

export interface TutorialOverlayProps {
  active: boolean;
  lesson: TrainingLesson;
  stepIndex: number;
  lang: LanguageMode | 'zh';
  onPrev: () => void;
  onNext: () => void;
  onSkip: () => void;
}

/** A long explanation is set a little smaller, so that all of it can be read without scrolling */
const fit = (text: HTMLElement | null): void => {
  if (!text) return;
  text.style.fontSize = '';
  for (let size = 0.98; size > 0.79 && text.scrollHeight > text.clientHeight + 1; size -= 0.02) text.style.fontSize = `${size}em`;
};

/** One leaf of the manual, hung up on a cord beside what it explains */
export const TutorialOverlay: React.FC<TutorialOverlayProps> = ({ active, lesson, stepIndex, lang, onPrev, onNext, onSkip }) => {
  const previous = useRef<HTMLButtonElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const skip = useRef<HTMLButtonElement>(null);
  const steps = TRAINING_GUIDE[lesson];
  const step = active && steps[stepIndex];
  useEffect(() => {
    if (!step) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.isComposing ||
          document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      const target = event.target as HTMLElement;
      if (target.isContentEditable || target.closest?.('input, textarea, select')) return;
      const activate = event.key === 'Enter' || event.key === ' ';
      if (activate && target.closest?.('button, a, [role=button]')) return;
      const button = event.key === 'ArrowLeft' ? previous.current
        : event.key === 'Escape' ? skip.current
        : event.key === 'ArrowRight' || activate ? next.current : null;
      if (!button) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.repeat) button.click();
    };
    window.addEventListener('keydown', handleKey, true);
    return () => window.removeEventListener('keydown', handleKey, true);
  }, [step]);

  if (!step) return null;
  const en = lang === 'en';
  const say = (zh: string, english: string) => (en ? english : zh);
  const last = stepIndex === steps.length - 1;
  const tip = say(step.tipZh, step.tipEn);
  const bands = lesson === 1 && stepIndex === 1;

  return (
    <Hung
      of="page"
      className="leaf"
      body="leaf-words"
      aria-label={say('教学讲解', 'Tutorial')}
      data-testid="tutorial-overlay"
      data-tutorial-lesson={lesson}
      data-tutorial-target={step.focusTarget}
      data-tutorial-step={stepIndex + 1}
      data-side={step.side}
    >
      <p className="leaf-head">
        <span>
          {say(`第 ${lesson} 局`, `Game ${lesson}`)}
        </span>
        <span
          role="progressbar"
          aria-label={say('本局讲解进度', 'Lesson progress')}
          aria-valuenow={stepIndex + 1}
          aria-valuemin={0}
          aria-valuemax={steps.length}
          data-testid="tutorial-step-progress"
        >
          {stepIndex + 1} / {steps.length}
        </span>
      </p>
      <div key={`${lesson}-${stepIndex}`} ref={fit} className="leaf-text" aria-live="polite" aria-atomic="true">
        <h3>{say(step.titleZh, step.titleEn)}</h3>
        <p>{say(step.bodyZh, step.bodyEn)}</p>
        {bands ? (
          <ul>
            {tip.split(' · ').map((band, i) => (
              <li key={band}>
                <i style={{ background: vitalColor(gaugeValues[i]) }} />
                {band}
              </li>
            ))}
          </ul>
        ) : (
          <p className="leaf-tip">{tip}</p>
        )}
      </div>
      <nav>
        <button type="button" ref={skip} onClick={onSkip} data-testid="tutorial-skip-btn" aria-keyshortcuts="Escape">
          {say('跳过', 'Skip')} <kbd>Esc</kbd>
        </button>
        <button type="button" ref={previous} onClick={onPrev} data-testid="tutorial-prev-btn" disabled={stepIndex === 0} aria-keyshortcuts="ArrowLeft">
          {say('上一步', 'Back')} <kbd>←</kbd>
        </button>
        <button type="button" ref={next} onClick={onNext} data-testid="tutorial-next-btn" data-next aria-keyshortcuts="ArrowRight Enter Space">
          <Ring />
          {last ? say('开始推演', 'Start Playing') : say('下一步', 'Next')} <kbd>→</kbd>
        </button>
      </nav>
    </Hung>
  );
};
