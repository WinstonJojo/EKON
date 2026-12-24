import React from 'react';
import { vitalColor } from '../data/vitalColor';
import { OdometerNumber } from './OdometerNumber';
import './battleHud.css';

export interface VitalReadoutProps {
  code: 'CT' | 'FS' | 'RO';
  label: string;
  value: number;
  /** Cost of the card under the pointer; wins over the turn-end forecast */
  cost: number;
  forecast: number;
  forecastTitle: string;
}

/** One national indicator: its number, its code, what is about to be lost, and a thin bar */
export const VitalReadout = React.memo<VitalReadoutProps>(
  ({ code, label, value, cost, forecast, forecastTitle }) => {
    const level = Math.max(0, Math.min(100, value));
    const drop = cost > 0 ? cost : forecast;
    const after = Math.max(0, Math.min(100, value - drop));
    const color = vitalColor(value);
    return (
      <div className="hud-vital" data-low={value <= 10 || undefined}>
        <div className="hud-vital-figure">
          <strong style={{ color }}><OdometerNumber value={String(Math.max(0, value))} /></strong>
          <span className="hud-vital-label">
            <span>
              <b>{code}</b>
              {drop > 0 && (
                <span className="hud-vital-drop" data-cost={cost > 0 || undefined} title={cost > 0 ? undefined : forecastTitle}>
                  -{drop}
                </span>
              )}
            </span>
            <small>{label}</small>
          </span>
        </div>
        <div className="hud-vital-bar" aria-hidden="true" data-testid={`pillar-microbar-${code}`}>
          <span style={{ width: `${level}%`, backgroundColor: color }} />
          {drop > 0 && <span data-loss style={{ left: `${after}%`, width: `${Math.max(0, level - after)}%` }} />}
        </div>
      </div>
    );
  },
);
