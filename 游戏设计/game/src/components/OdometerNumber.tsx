import React from 'react';

export interface OdometerNumberProps {
  /** Formatted numeric value string, e.g. "37", "18.5%", "-6.2%", "$42" */
  value: string;
  className?: string;
  testId?: string;
}

const DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

/**
 * V3.4 Mechanical Odometer Rolling Number (`tabular-nums`, 280–340ms damped vertical wheel).
 * Zero external animation libraries; strictly honors `prefers-reduced-motion`.
 */
export const OdometerNumber: React.FC<OdometerNumberProps> = ({
  value,
  className = '',
  testId,
}) => {
  const chars = value.split('');

  return (
    <span
      className={`inline-flex items-baseline font-num leading-none ${className}`}
      data-testid={testId}
      aria-label={value}
    >
      {chars.map((ch, idx) => {
        const digit = ch >= '0' && ch <= '9' ? Number(ch) : -1;
        if (digit < 0) {
          return (
            <span key={`sym-${idx}-${ch}`} className="inline-block leading-none">
              {ch}
            </span>
          );
        }

        // Rightmost digits start slightly earlier so carry ripples cleanly leftward
        const rightOffset = Math.max(0, chars.length - 1 - idx);
        const delayMs = Math.min(70, rightOffset * 14);

        return (
          <span
            key={`dig-${idx}`}
            className="relative inline-block h-[1.06em] overflow-hidden align-baseline leading-[1.06em]"
            style={{ width: '0.58em' }}
            aria-hidden="true"
          >
            <span
              className="odometer-reel flex flex-col items-center will-change-transform"
              style={{
                transform: `translateY(-${digit * 10}%)`,
                transition: `transform 230ms cubic-bezier(0.22, 1, 0.36, 1) ${delayMs}ms`,
              }}
            >
              {DIGITS.map((d) => (
                <span key={d} className="block h-[1.06em] leading-[1.06em] text-center">
                  {d}
                </span>
              ))}
            </span>
          </span>
        );
      })}
    </span>
  );
};
