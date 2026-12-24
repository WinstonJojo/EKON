import React, { useEffect, useState } from 'react';
import type { LanguageMode } from '../engine/types';
import './battleHud.css';

export interface QuotaLampExtinguishEvent {
  nonce: number;
  /** Index 0 = institution lamp; indices 1..3 = policy lamps; -1 when spent policy lamp immediately relit */
  extinguishedIndex: number;
  /** Lamp indices (1..3) relit via immediate POLICY_REFUNDED kill reward on this play */
  refundedIndices?: number[];
  /** Number of policy actions refunded on this play */
  refundCount?: number;
  minionPlaysLeft: number;
  policyPlaysLeft: number;
  cardTitle: string;
}

export interface QuotaLampOverlayProps {
  event: QuotaLampExtinguishEvent | null;
  lang: LanguageMode;
  reducedMotion?: boolean;
}

/**
 * V3.4 Desk-side quota notice:
 * Driven by post-dispatch state & events: dims newly spent lamps or crisply relights
 * refunded policy lamps when POLICY_REFUNDED triggers (+1 返还 / REFUND +1).
 * Drawn as the same shells as the counter beside the settle button; honours reduced motion.
 */
export const QuotaLampOverlay: React.FC<QuotaLampOverlayProps> = ({
  event,
  lang,
  reducedMotion = false,
}) => {
  const [visibleNonce, setVisibleNonce] = useState<number>(0);
  const [relightLit, setRelightLit] = useState<boolean>(false);

  useEffect(() => {
    if (!event || event.nonce <= 0) {
      setVisibleNonce(0);
      setRelightLit(false);
      return;
    }
    setVisibleNonce(event.nonce);
    const hasRefund = (event.refundCount ?? 0) > 0;
    let relightTimer: number | null = null;
    if (hasRefund) {
      if (reducedMotion) {
        setRelightLit(true);
      } else {
        setRelightLit(false);
        relightTimer = window.setTimeout(() => {
          setRelightLit(true);
        }, 190);
      }
    } else {
      setRelightLit(false);
    }

    const timer = window.setTimeout(() => {
      setVisibleNonce((curr) => (curr === event.nonce ? 0 : curr));
    }, 1180);
    return () => {
      if (relightTimer !== null) window.clearTimeout(relightTimer);
      window.clearTimeout(timer);
    };
  }, [event, reducedMotion]);

  if (!event || visibleNonce !== event.nonce) return null;

  const isEn = lang === 'en';
  const totalLeft = event.minionPlaysLeft + event.policyPlaysLeft;
  const refundCount = event.refundCount ?? 0;
  const isRefunded = refundCount > 0;
  const refundedSet = new Set(event.refundedIndices ?? []);

  const lamps: Array<{
    idx: number;
    label: string;
    isLit: boolean;
    justExtinguished: boolean;
    justRefunded: boolean;
    kind: 'unit' | 'policy';
  }> = [
    {
      idx: 0,
      label: isEn ? 'UNIT' : '机构',
      isLit: event.minionPlaysLeft > 0,
      justExtinguished: !refundedSet.has(0) && event.extinguishedIndex === 0,
      justRefunded: refundedSet.has(0),
      kind: 'unit',
    },
    {
      idx: 1,
      label: isEn ? 'POL 1' : '政策 1',
      isLit: event.policyPlaysLeft >= 1,
      justExtinguished: !refundedSet.has(1) && event.extinguishedIndex === 1,
      justRefunded: refundedSet.has(1),
      kind: 'policy',
    },
    {
      idx: 2,
      label: isEn ? 'POL 2' : '政策 2',
      isLit: event.policyPlaysLeft >= 2,
      justExtinguished: !refundedSet.has(2) && event.extinguishedIndex === 2,
      justRefunded: refundedSet.has(2),
      kind: 'policy',
    },
    {
      idx: 3,
      label: isEn ? 'POL 3' : '政策 3',
      isLit: event.policyPlaysLeft >= 3,
      justExtinguished: !refundedSet.has(3) && event.extinguishedIndex === 3,
      justRefunded: refundedSet.has(3),
      kind: 'policy',
    },
  ];

  return (
    <div
      key={event.nonce}
      className="pointer-events-none fixed bottom-[15%] right-5 z-30 select-none"
      data-testid="quota-lamp-overlay"
      data-remaining-quota={totalLeft}
      data-refund-count={refundCount}
    >
      <div
        className="hud-ui hud-panel animate-lamp-overlay px-4 py-3 flex flex-col items-center gap-2 min-w-[240px]"
      >
        {/* Top Enacted / Refunded Card Caption */}
        {isRefunded ? (
          <div className="flex items-center justify-center gap-2 flex-wrap">
            <span className="text-xs tracking-[0.08em] text-[#dd9a45] font-bold">
              {isEn ? `ACTION REFUNDED · ${event.cardTitle}` : `行动返还 · ${event.cardTitle}`}
            </span>
            <span
              data-testid="quota-lamp-refund-badge"
              className="px-1.5 py-0.5 bg-[#dd9a45] text-[11px] font-bold text-[#140d0a] whitespace-nowrap"
            >
              {isEn ? `REFUND +${refundCount}` : `+${refundCount} 返还`}
            </span>
          </div>
        ) : (
          <div className="text-xs tracking-[0.08em] text-[#a3958a] font-bold">
            {isEn ? `ACTION USED · ${event.cardTitle}` : `已消耗行动 · ${event.cardTitle}`}
          </div>
        )}

        {/* One blue unit shell, three red policy shells */}
        <div className="flex items-center gap-3 pt-1">
          {lamps.map((lamp) => (
            <div key={lamp.idx} className="flex flex-col items-center gap-1.5 relative">
              {/* Rising Ash Smoke Wisp on Newly Extinguished Lamp */}
              {lamp.justExtinguished && (
                <span
                  className="animate-lamp-smoke pointer-events-none absolute -top-4 w-5 h-5 rounded-full bg-[#B8B0A4]/45 blur-[2px]"
                  aria-hidden="true"
                />
              )}

              {/* +1 above a shell that came back */}
              {lamp.justRefunded && (
                <span
                  aria-hidden="true"
                  className={`pointer-events-none absolute -top-4 px-1 bg-[#dd9a45] text-[10px] font-bold leading-tight text-[#140d0a] transition-all duration-300 ease-out motion-reduce:transition-none ${
                    relightLit || reducedMotion ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-1'
                  }`}
                >
                  +1
                </span>
              )}

              <span
                data-testid={`quota-lamp-${lamp.idx}`}
                data-state={
                  lamp.justRefunded
                    ? 'refunded'
                    : lamp.justExtinguished
                      ? 'extinguishing'
                      : lamp.isLit
                        ? 'lit'
                        : 'spent'
                }
                data-kind={lamp.kind}
                data-loaded={(lamp.justRefunded ? relightLit || reducedMotion : lamp.isLit) || undefined}
                className="hud-quota-shell"
              />

              <span
                className={`text-xs font-bold ${
                  lamp.justRefunded
                    ? 'text-[#dd9a45]'
                    : lamp.justExtinguished
                      ? 'text-[#f0594a]'
                      : lamp.isLit
                        ? 'text-[#ddd3c1]'
                        : 'text-[#7d6f68]'
                }`}
              >
                {lamp.label}
              </span>
            </div>
          ))}
        </div>

        {/* Crisp Remaining Turn Quota Readout */}
        <div className="pt-2 border-t border-[#4a3a37] w-full text-center">
          <div className="font-bold text-sm text-[#ddd3c1]">
            {isEn
              ? `Actions left: Unit ${event.minionPlaysLeft}/${Math.max(1, event.minionPlaysLeft)} · Policy ${event.policyPlaysLeft}/${Math.max(3, event.policyPlaysLeft)}`
              : `剩余行动：机构 ${event.minionPlaysLeft}/${Math.max(1, event.minionPlaysLeft)} · 政策 ${event.policyPlaysLeft}/${Math.max(3, event.policyPlaysLeft)}`}
          </div>
          {(event.policyPlaysLeft > 3 || event.minionPlaysLeft > 1) && (
            <div className="text-[11px] font-bold text-[#dd9a45] mt-0.5">
              {event.policyPlaysLeft > 3
                ? isEn
                  ? `Bonus Policy Actions +${event.policyPlaysLeft - 3}`
                  : `额外政策行动 +${event.policyPlaysLeft - 3}`
                : isEn
                  ? `Bonus Unit Deployments +${event.minionPlaysLeft - 1}`
                  : `额外机构部署 +${event.minionPlaysLeft - 1}`}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
