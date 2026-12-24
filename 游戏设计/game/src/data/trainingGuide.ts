import type { TutorialSpotlightId, TutorialStepDef } from '../engine/types';
import type { TrainingLesson } from './training';

export type TutorialFocusTarget = TutorialSpotlightId;
type GuideStep = Omit<TutorialStepDef, 'step' | 'focusTarget'> & {
  focusTarget: TutorialFocusTarget;
  /** Where the leaf hangs when what it explains is on the right */
  side?: 'left';
};

/**
 * Explicit, formal, step-by-step tabletop onboarding across all 3 training games (20 steps total).
 */
export const TRAINING_GUIDE: Record<TrainingLesson, GuideStep[]> = {
  1: [
    {
      focusTarget: 'statues',
      titleZh: '通胀控制指标（CT）',
      titleEn: 'Inflation Control (CT)',
      bodyZh:
        '左侧的蜡烛仪表代表「通胀控制（CT）」，反映国家稳定物价的能力。该指标一旦降至 0 即判失败。请查看仪表底座的数字：本局初始 CT 为 12。',
      bodyEn:
        'The candle gauge on the left tracks Inflation Control (CT), measuring price stability. If it drops to 0, you lose immediately. Check the dial on its base: you start this lesson with 12 CT.',
      tipZh: '第 1 局仅需守住 CT 一项指标，确保回合结算后 CT 大于 0。',
      tipEn: 'In Game 1, keep CT above 0 after end-of-turn resolution.',
    },
    {
      focusTarget: 'statues',
      titleZh: '指标警戒色分级',
      titleEn: 'Four-Tier Status Colors',
      bodyZh:
        '仪表底座与左下角的数字会按当前数值切换四档警戒色。当前 12 点处于黄色警戒区间；降至 10 点及以下时，读数与刻度将转为红色，提示即将失败。',
      bodyEn:
        'The base dial and the number in the bottom-left switch across four alert colors based on current value. At 12, the reading is yellow; at 10 or below, it turns red to warn of imminent collapse.',
      tipZh: '蓝 51–100 · 绿 31–50 · 黄 11–30 · 红 0–10',
      tipEn: 'Blue 51–100 · Green 31–50 · Yellow 11–30 · Red 0–10',
    },
    {
      focusTarget: 'tabletop_ongoing',
      titleZh: '回合末冲击预告',
      titleEn: 'End-of-Turn Impact Forecast',
      bodyZh:
        '牌桌中央为对局区域。本回合结束时，敌方牌「通胀螺旋」将扣减 10 点 CT，随后危机冲击再扣减 10 点 CT，合计扣减 20 点。仅靠初始 12 点 CT 无法承受。',
      bodyEn:
        'The center map is the active table. At turn end, the enemy card Price Spiral deducts 10 CT, followed by another 10 CT from the crisis—20 CT total. Your starting 12 CT cannot survive this alone.',
      tipZh: '左下角指标旁显示的红色负数为本回合末预计净扣减，出牌前请先核对。',
      tipEn: 'Check the red forecast beside your indicator in the bottom-left before playing cards.',
    },
    {
      focusTarget: 'hand_hq',
      titleZh: '手牌与指标费用',
      titleEn: 'Hand Cards & Stat Costs',
      bodyZh:
        '屏幕底部的手牌为本回合可打出的政策。将鼠标悬停在卡牌上可查看放大详情。卡牌左侧八角印章标明打出费用：例如「短期补贴」标注 -4 CT，打出时会直接扣除 4 点 CT。',
      bodyEn:
        'The cards along the bottom are available policies. Hover any card to enlarge its details. The left octagonal seal shows its stat cost: Price Relief costs 4 CT, deducted directly from your CT indicator.',
      tipZh: '左侧印章为打出费用，下方文字为该牌带来的增益或护盾效果。',
      tipEn: 'Read the left seal for cost and the text below for effects.',
    },
    {
      focusTarget: 'statues',
      titleZh: '计算收益与护盾',
      titleEn: 'Calculating Gains & Shields',
      bodyZh:
        '「稳价指引」无指标费用，可直接为 CT +6（升至 18）。「短期补贴」消耗 4 点 CT（降至 14），但能抵挡 8 点 CT 冲击，使回合末总扣减由 20 降至 12。',
      bodyEn:
        'Price Guidance has no stat cost and adds +6 CT (to 18). Price Relief costs 4 CT (to 14) but blocks 8 CT of incoming damage, reducing total turn-end loss from 20 to 12.',
      tipZh: '两张牌均打出后，14 点 CT 扣除 12 点冲击，最终剩余 2 点即可过关。',
      tipEn: 'Playing both leaves 14 CT against a 12-point hit, finishing with 2 CT.',
    },
    {
      focusTarget: 'hand_hq',
      titleZh: '回合行动次数',
      titleEn: 'Turn Action Limits',
      bodyZh:
        '右侧闸刀旁的灯显示本回合剩余行动次数：琥珀灯为政策行动，每打出 1 张政策牌熄灭 1 盏（每回合初始 3 盏）。正式对局中，每清除 1 张敌方牌可恢复 1 次政策行动，上限 3 次。',
      bodyEn:
        'The lamps beside the switch on the right count your remaining actions. Each policy card puts out one amber lamp (3 Policy Actions per turn). In campaigns, clearing an enemy card restores 1 Policy Action, up to 3.',
      tipZh: '「稳价指引」虽无指标费用，仍会消耗 1 次政策行动。',
      tipEn: 'Price Guidance has no stat cost, but still consumes 1 Policy Action.',
    },
    {
      focusTarget: 'tabletop_ongoing',
      titleZh: '出牌与结束回合',
      titleEn: 'Play Cards & End Turn',
      bodyZh:
        '讲解结束后，请依次点击底部两张手牌「稳价指引」与「短期补贴」使其生效，再拉下右侧的结算闸刀（或按 E 键），查看本回合冲击结算结果。',
      bodyEn:
        'When this guide closes, click Price Guidance and Price Relief to enact them, then throw the switch on the right (or press E) to resolve the end-of-turn impact.',
      tipZh: '点击「开始推演」，开始第 1 局操作。',
      tipEn: 'Click Start Playing to begin Game 1.',
    },
  ],
  2: [
    {
      focusTarget: 'statues',
      titleZh: '新增实体产出（RO）',
      titleEn: 'Real Output (RO)',
      bodyZh:
        '第 2 局新增第二项指标：砖砌工厂仪表代表「实体产出（RO）」，反映生产与就业水平。本局通胀控制（CT）与实体产出（RO）初始均为 10，任一项降至 0 均判失败。',
      bodyEn:
        'Game 2 adds a second indicator: the brick factory tracks Real Output (RO), measuring production and jobs. Both CT and RO start at 10; if either drops to 0, you lose.',
      tipZh: '多项指标并存时，需兼顾每张政策牌的费用消耗与收益。',
      tipEn: 'Keep both CT and RO strictly above 0 through turn end.',
    },
    {
      focusTarget: 'hand_hq',
      titleZh: '费用不足无法打出',
      titleEn: 'Cost Floor Rule',
      bodyZh:
        '观察手牌「小幅加息」：它可提供 CT +8，但左侧费用为 -10 RO。由于当前 RO 仅为 10，支付费用后 RO 将降至 0，因此该牌当前被锁定无法打出。',
      bodyEn:
        'Inspect Rate Increase: it grants +8 CT, but costs 10 RO. Because RO is currently 10, paying that cost would reduce RO to 0, so the card is currently locked.',
      tipZh: '规则：普通牌的指标费用不可使任一指标降至 0 或以下。',
      tipEn: 'Rule: An ordinary card cannot be played if its cost would take any indicator to 0 or below.',
    },
    {
      focusTarget: 'statues',
      titleZh: '先补充费用对应指标',
      titleEn: 'Build the Required Stat First',
      bodyZh:
        '手牌中的「定向信贷」消耗 3 点 CT，可为企业补充周转资金并使 RO +6。先打出该牌后，CT 从 10 降至 7，RO 从 10 升至 16，从而满足加息所需费用。',
      bodyEn:
        'Targeted Credit spends 3 CT to grant +6 RO. Playing it first moves CT from 10 to 7 and raises RO from 10 to 16, providing enough RO to afford Rate Increase.',
      tipZh: 'RO 升至 16 后，再支付 10 点加息费用仍可保留 6 点 RO。',
      tipEn: 'With 16 RO, paying 10 RO for Rate Increase leaves 6 RO intact.',
    },
    {
      focusTarget: 'hand_hq',
      titleZh: '出牌顺序决定可行性',
      titleEn: 'Card Play Order',
      bodyZh:
        '按顺序先打出「定向信贷」，再打出「小幅加息」：CT 先由 10 降至 7，随后加息 +8 升至 15；RO 由 10 升至 16，再减 10 剩 6。',
      bodyEn:
        'Play Targeted Credit first, then Rate Increase: CT moves 10 → 7 → 15, while RO moves 10 → 16 → 6.',
      tipZh: '前一张牌产生的指标增益，可直接用于支付后续卡牌的费用。',
      tipEn: 'Stat gains from an earlier card can immediately pay for a later card.',
    },
    {
      focusTarget: 'tabletop_ongoing',
      titleZh: '核对回合末总扣减',
      titleEn: 'Verify Turn-End Losses',
      bodyZh:
        '本回合结束时，「通胀螺旋」扣减 10 点 CT，危机冲击再扣减 4 点 CT，合计扣减 14 点。留有 15 点 CT 即可过关；手牌中另有「短期补贴」，可自行判断是否追加使用。',
      bodyEn:
        'At turn end, Price Spiral deducts 10 CT and the crisis deducts 4 CT (14 total). Finishing with 15 CT is sufficient; you may also decide whether to add Price Relief.',
      tipZh: '点击「开始推演」，按顺序打出「定向信贷」与「小幅加息」完成第 2 局。',
      tipEn: 'Click Start Playing and execute Targeted Credit followed by Rate Increase.',
    },
  ],
  3: [
    {
      focusTarget: 'statues',
      titleZh: '新增金融稳定（FS）',
      titleEn: 'Financial Stability (FS)',
      bodyZh:
        '第 3 局三项指标全部启用。铁笼金库仪表代表「金融稳定（FS）」，反映银行储备与应对提现的能力。本局 CT 为 8、RO 为 16、FS 仅为 12，任一项降至 0 即判失败。',
      bodyEn:
        'All three indicators are active in Game 3. The vault tracks Financial Stability (FS), measuring bank liquidity and reserves. You start with 8 CT, 16 RO, and 12 FS; if any drops to 0, you lose.',
      tipZh: '本局面临银行集中提现，首要目标是守住金融稳定（FS）。',
      tipEn: 'Depositors are withdrawing cash; protecting Financial Stability (FS) is your priority.',
    },
    {
      focusTarget: 'enemy',
      side: 'left',
      titleZh: '危机压力与回合末冲击',
      titleEn: 'Crisis Pressure & Opponent Forecast',
      bodyZh:
        '对桌的旧铁翻牌钟显示当前「危机压力（P）」，本局初始为 15。回合末敌方牌「银行挤兑」先扣减 13 点 FS 并使压力 +3（升至 18），随后每 1 点危机压力将再扣减 1 点 FS。',
      bodyEn:
        'The iron flip clock across the table shows Crisis Pressure (P), starting at 15. At turn end, Bank Run deducts 13 FS and adds +3 P (to 18), after which every point of P deducts 1 FS.',
      tipZh: '出牌前先确认敌方攻击的目标指标及当前危机压力数值。',
      tipEn: 'Always check which indicator the crisis targets and the current Pressure level.',
    },
    {
      focusTarget: 'hand_hq',
      titleZh: '滞留负面牌',
      titleEn: 'Hold-Penalty Cards',
      bodyZh:
        '手牌中的黑色卡牌「资本外逃」属于滞留负面牌。若回合结束时仍留在手牌中，将优先于所有敌方攻击生效，直接扣减 10 点 FS 并使危机压力 +6，且完全无视我方护盾。',
      bodyEn:
        'The dark card Capital Flight is a hold-penalty card. If left in hand at turn end, it triggers before enemy attacks—deducting 10 FS and adding +6 P while bypassing all shields.',
      tipZh: '滞留负面牌的扣减先于护盾结算，不清除将直接导致 FS 归零。',
      tipEn: 'Hold-penalty damage bypasses shields; leaving it in hand will collapse FS.',
    },
    {
      focusTarget: 'statues',
      titleZh: '打出负面牌将其清除',
      titleEn: 'Play to Remove Penalty Cards',
      bodyZh:
        '直接打出「资本外逃」即可将其移出本局，避免回合末的滞留扣减。清除该牌需消耗 6 点 CT 与 1 次政策行动（CT 由 8 降至 2），但可保住金库免受绕过护盾的 10 点损失。',
      bodyEn:
        'Playing Capital Flight removes it immediately, preventing its end-of-turn penalty. This spends 6 CT and 1 Policy Action (CT 8 → 2), saving FS from an unblockable 10-point loss.',
      tipZh: '清除负面牌后，仍需部署护盾来抵挡「银行挤兑」与危机压力的常规冲击。',
      tipEn: 'Removing the penalty card alone is not enough—you still need a shield for the bank run.',
    },
    {
      focusTarget: 'hand_hq',
      titleZh: '机构牌与独立机构行动',
      titleEn: 'Unit Cards & Unit Actions',
      bodyZh:
        '「应急准备金」属于机构牌，消耗闸刀旁蓝灯代表的「机构行动」（每回合 1 次），不占用政策行动。打出后消耗 8 点 RO，为金融稳定（FS）部署 20 点护盾，优先吸收回合末 FS 扣减。',
      bodyEn:
        'Reserve Buffer is a Unit card: it uses the separate Unit Action, the blue lamp beside the switch (1 per turn), rather than a Policy Action. It spends 8 RO to deploy a 20 HP shield absorbing FS damage first.',
      tipZh: '每回合开始时有 1 次机构行动和 3 次政策行动。',
      tipEn: 'You start each turn with 1 Unit Action and 3 Policy Actions.',
    },
    {
      focusTarget: 'enemy',
      side: 'left',
      titleZh: '化解阈值与失控红线',
      titleEn: 'Containment & Collapse Thresholds',
      bodyZh:
        '除守住三项指标大于 0 外，回合末的危机压力也决定胜负：本局压力超过 18 即判失败；13 至 18 为险胜通过；压至 12 及以下则达成「危机化解」。',
      bodyEn:
        'Keeping all three indicators above 0 is not enough—final Crisis Pressure also decides the outcome: above 18 is defeat, 13–18 is a narrow victory, and 12 or below achieves Crisis Contained.',
      tipZh: '若想将压力降至 12 及以下，可先依次打出「定向信贷」与「小幅加息」（提供 P -6）。',
      tipEn: 'To cut P to 12 or below, open with Targeted Credit followed by Rate Increase (-6 P).',
    },
    {
      focusTarget: 'tabletop_ongoing',
      side: 'left',
      titleZh: '体制牌与敌方预告',
      titleEn: 'Regime Slots & Next-Turn Forecast',
      bodyZh:
        '正式对局每阶段 3 至 4 回合，一回合对应一个历史节点。牌桌右侧用于放置每回合持续生效的「体制牌」（上限 3 项）；对手侧方会提前预告下一回合入场的敌方牌，便于提前布局。',
      bodyEn:
        'Each campaign stage lasts 3 or 4 turns, one for each turning point of its history. Right-side slots hold ongoing Regime cards (up to 3), while the card hovering beside the opponent previews next turn’s incoming enemy card.',
      tipZh: '点击翻牌钟、仪表或桌沿可以凑近查看，按右键返回全局；点击加法机或按 C 查看经济图表，按 D 或点下方「弃牌」可丢弃多余手牌。',
      tipEn: 'Click the clock, a gauge or the edge of the table to lean in; right click to sit back. Click the adding machine or press C for charts, and press D or click Discard to drop extra cards.',
    },
    {
      focusTarget: 'hand_hq',
      titleZh: '完成第 3 局训练',
      titleEn: 'Complete Game 3',
      bodyZh:
        '回到本局操作：请务必打出「资本外逃」清除滞留扣减，并部署「应急准备金」保护金融稳定。若希望进一步压低危机压力达成危机化解，可先使用「定向信贷」与「小幅加息」。',
      bodyEn:
        'Back to Game 3: play Capital Flight to remove the hold penalty and deploy Reserve Buffer to protect FS. For full Crisis Contained, open with Targeted Credit and Rate Increase first.',
      tipZh: '以上简化牌仅用于训练场。点击「开始推演」完成最终练习。',
      tipEn: 'These simplified cards are training-only. Click Start Playing to complete the final exercise.',
    },
  ],
};
