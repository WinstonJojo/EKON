import React, { useCallback, useEffect, useRef, useState } from 'react';

export interface HoldConfirmButtonProps {
  onConfirm: () => void;
  holdDurationMs?: number;
  disabled?: boolean;
  className?: string;
  fillClassName?: string;
  testId?: string;
  title?: string;
  children: React.ReactNode;
}

/**
 * V3.4 "Hold to Publish" Button — strictly reserved for irreversible high-risk decisions
 * (e.g., Sovereign Default, Pesification Shock, or lethal-danger End Turn).
 * Releasing early cancels cleanly with a crisp <=160ms spring recoil shake.
 */
export const HoldConfirmButton: React.FC<HoldConfirmButtonProps> = ({
  onConfirm,
  holdDurationMs = 620,
  disabled = false,
  className = '',
  fillClassName = 'bg-[#B82A20]/55',
  testId,
  title,
  children,
}) => {
  const [holding, setHolding] = useState(false);
  const [progress, setProgress] = useState(0);
  const [recoiling, setRecoiling] = useState(false);

  const rafRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(0);
  const confirmedRef = useRef<boolean>(false);
  const onConfirmRef = useRef(onConfirm);
  onConfirmRef.current = onConfirm;

  const stopLoop = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  useEffect(() => () => stopLoop(), [stopLoop]);

  const startHold = useCallback(() => {
    if (disabled) return;
    stopLoop();
    confirmedRef.current = false;
    setRecoiling(false);
    setHolding(true);
    setProgress(0);
    startTimeRef.current = performance.now();

    const tick = (now: number) => {
      const ratio = Math.min(1, (now - startTimeRef.current) / holdDurationMs);
      setProgress(ratio);
      if (ratio >= 1) {
        confirmedRef.current = true;
        setHolding(false);
        setProgress(0);
        stopLoop();
        onConfirmRef.current();
        return;
      }
      rafRef.current = window.requestAnimationFrame(tick);
    };

    rafRef.current = window.requestAnimationFrame(tick);
  }, [disabled, holdDurationMs, stopLoop]);

  const cancelHold = useCallback(() => {
    if (!holding) return;
    stopLoop();
    setHolding(false);
    const hadPartial = !confirmedRef.current && progress > 0.06;
    setProgress(0);
    if (hadPartial) {
      setRecoiling(true);
      window.setTimeout(() => setRecoiling(false), 180);
    }
  }, [holding, progress, stopLoop]);

  return (
    <button
      type="button"
      disabled={disabled}
      title={title}
      data-testid={testId}
      data-hold-active={holding ? 'true' : 'false'}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        startHold();
      }}
      onPointerUp={cancelHold}
      onPointerLeave={cancelHold}
      onPointerCancel={cancelHold}
      onKeyDown={(e) => {
        if ((e.key === 'Enter' || e.code === 'Space') && !e.repeat) {
          e.preventDefault();
          startHold();
        }
      }}
      onKeyUp={(e) => {
        if (e.key === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          cancelHold();
        }
      }}
      className={`relative overflow-hidden select-none ${
        recoiling ? 'animate-padlock-shake' : ''
      } ${className}`}
    >
      {/* Smooth Linear Hold-to-Publish Fill Progress */}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute inset-y-0 left-0 ${fillClassName}`}
        style={{
          width: `${Math.round(progress * 100)}%`,
          transition: holding ? 'none' : 'width 140ms ease-out',
        }}
      />
      <span className="relative z-10 flex items-center justify-center gap-2 w-full">
        {children}
      </span>
    </button>
  );
};
