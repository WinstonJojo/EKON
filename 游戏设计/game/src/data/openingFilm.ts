import type { BilingualText, CountryId, GameMode, StageNumber } from '../engine/types';
import { isRandomMode } from '../engine/argentinaCampaign';

/** Where the shots of public/assets/film/opening.* begin (scripts/cut_opening_film.py prints them), in seconds */
export const FILM = {
  vault: 5.4,
  press: 12.233,
  /** The telegram has torn loose and comes at the lens */
  paper: 17.2,
  /** Skipping goes to the moment just before it lands there */
  skip: 17.75,
  end: 18.9,
} as const;

/**
 * The way in, act by act. `card`: the date on black while the table is set. `playing`: the film. `holding`: its last
 * picture stands until the table has been drawn again. `telegram`: the sheet that hit the lens lies on the table, and you
 * draw back from it until it can be read. `table`: the lamp catches, and you look up.
 */
export type FilmAct = 'card' | 'playing' | 'holding' | 'telegram' | 'table';

/** The date on black, in seconds */
export const CARD = {
  /** Until the first key is struck */
  wait: 0.45,
  key: { zh: 0.085, en: 0.042 },
  /** Between the year and the place */
  pause: 0.4,
  /** From the last letter until the picture comes up */
  read: 1,
  /** It stays over the beginning of the film */
  linger: 1.5,
} as const;

/**
 * From the film to the table, in seconds. The score begins with the film's last picture, and each step waits for the next
 * of its beats: you draw back from the sheet and read it, the lamp catches as you look up, and only then the cards are dealt.
 */
export const ARRIVAL = {
  /** The film's last picture gives way to the photograph of the telegram, which lies in exactly the same place */
  fade: 0.2,
  /** Drawing back from it; less if the film has been skipped */
  back: 1.55,
  quick: 0.75,
  /** Once all of it can be read: time for the headline and what follows; it stays on the table to be read again */
  read: 2.8,
  /** Looking up: three beats */
  rise: 1.43,
  /** From there until the first card */
  breath: 0.3,
} as const;

/** For the postmark */
export const CAPITAL: Record<CountryId, string> = { argentina: 'Buenos Aires', germany: 'Berlin', zimbabwe: 'Harare' };
export const RANDOM_CAPITAL = 'Ekon Land';

export interface FilmScript {
  /** A second stage joins the film where the coin is about to become the vault wheel */
  from: number;
  year: BilingualText;
  place: BilingualText;
  lines: ReadonlyArray<{ at: number; text: BilingualText }>;
}

const line = (at: number, zh: string, en: string) => ({ at, text: { zh, en } });
const COIN_TURNS = 4.1;
const DOOR = FILM.vault + 0.4;
/** The door stands open and the gold comes into view */
const GOLD = FILM.vault + 3.7;
const PRESS = FILM.press + 0.4;

/** Every sentence restates the briefing of that turn (argentinaCampaign.ts, comparisonCampaigns.ts) */
const SCRIPTS: Record<CountryId, Partial<Record<StageNumber, FilmScript>>> = {
  argentina: {
    1: {
      from: 0,
      year: { zh: '1946 年', en: '1946' },
      place: { zh: '布宜诺斯艾利斯，阿根廷中央银行', en: 'Buenos Aires, Central Bank of Argentina' },
      lines: [
        line(DOOR, '政府把中央银行收归国有。', 'The state takes over the central bank.'),
        line(GOLD, '商业银行的存款，也一并收归国有。', 'Deposits in commercial banks are nationalized too.'),
        line(PRESS, '税收不够花，就让央行印钞。', 'When taxes fall short, the bank prints.'),
      ],
    },
    2: {
      from: COIN_TURNS,
      year: { zh: '1991 年', en: '1991' },
      place: { zh: '布宜诺斯艾利斯，阿根廷中央银行', en: 'Buenos Aires, Central Bank of Argentina' },
      lines: [
        line(FILM.vault + 0.7, '法律规定：一比索等于一美元。', 'By law, one peso equals one dollar.'),
        line(GOLD, '每一比索，都要有外汇储备作保。', 'Every peso must be backed by reserves.'),
        line(PRESS, '财政缺口，改用美元外债来填。', 'The deficit is now filled with dollar debt.'),
      ],
    },
    3: {
      from: COIN_TURNS,
      year: { zh: '2007 年', en: '2007' },
      place: { zh: '布宜诺斯艾利斯，阿根廷中央银行', en: 'Buenos Aires, Central Bank of Argentina' },
      lines: [
        line(FILM.vault + 0.7, '统计局改写物价数据，官价压住标牌。', 'Official CPI is rewritten while price caps hold the shelves.'),
        line(GOLD, '外汇管制收紧，黑市汇差越拉越大。', 'FX controls tighten and the parallel dollar spread widens.'),
        line(PRESS, '央行发高息票据回笼资金，利息本身又变成新钞。', 'High-yield central bank notes turn interest itself into new money.'),
      ],
    },
    4: {
      from: COIN_TURNS,
      year: { zh: '2023 年 12 月', en: 'December 2023' },
      place: { zh: '布宜诺斯艾利斯，阿根廷中央银行', en: 'Buenos Aires, Central Bank of Argentina' },
      lines: [
        line(FILM.vault + 0.7, '年通胀冲上百分之二百一十一，净外储跌入负值。', 'Inflation hits 211% while net foreign reserves turn negative.'),
        line(GOLD, '新政府立下零赤字硬线，停止向财政直接发钞。', 'A hard zero-deficit anchor halts direct fiscal money creation.'),
        line(PRESS, '清理央行付息负债，再放开汇率接受市场检验。', 'Unwind central-bank debt, then release the FX controls to the test.'),
      ],
    },
  },
  germany: {
    1: {
      from: 0,
      year: { zh: '1914 年', en: '1914' },
      place: { zh: '柏林，德意志帝国银行', en: 'Berlin, the Reichsbank' },
      lines: [
        line(DOOR, '纸币不能再兑换黄金。', 'Banknotes no longer buy gold.'),
        line(GOLD, '政府借债，支付军费。', 'The state borrows to pay for the war.'),
        line(PRESS, '央行也开足了印钞机。', 'And the Reichsbank runs its presses.'),
      ],
    },
    2: {
      from: COIN_TURNS,
      year: { zh: '1936 年', en: '1936' },
      place: { zh: '柏林，德意志帝国银行', en: 'Berlin, the Reichsbank' },
      lines: [
        line(FILM.vault + 0.7, '物价被冻结，商品靠配给。', 'Prices are frozen, goods are rationed.'),
        line(GOLD, '军费融资，让货币越积越多。', 'War finance keeps piling up money.'),
        line(PRESS, '钱有了，货却买不到。', 'There is money, and nothing to buy.'),
      ],
    },
  },
  zimbabwe: {
    1: {
      from: 0,
      year: { zh: '2000 年', en: '2000' },
      place: { zh: '哈拉雷，津巴布韦储备银行', en: 'Harare, Reserve Bank of Zimbabwe' },
      lines: [
        line(DOOR, '生产萎缩，税收跟着减少。', 'Output shrinks, and taxes with it.'),
        line(GOLD, '政府开支，靠印钞来撑。', 'The budget is held up by printing.'),
        line(PRESS, '钞票增加得比商品快，价格就涨。', 'Money outruns goods, and prices climb.'),
      ],
    },
    2: {
      from: COIN_TURNS,
      year: { zh: '2009 年', en: '2009' },
      place: { zh: '哈拉雷，津巴布韦储备银行', en: 'Harare, Reserve Bank of Zimbabwe' },
      lines: [
        line(FILM.vault + 0.7, '多种外币可以合法流通。', 'Foreign currencies become legal tender.'),
        line(GOLD, '物价稳住了。', 'Prices settle.'),
        line(PRESS, '可是储户要提美元，央行印不出来。', 'But savers want dollars, and the bank cannot print them.'),
      ],
    },
  },
};

const RANDOM_SCRIPTS: Partial<Record<StageNumber, FilmScript>> = {
  1: {
    from: 0,
    year: { zh: '第一阶段 · 随机推演', en: 'Stage I · Random' },
    place: { zh: 'Ekon Land，中央银行总署', en: 'Ekon Land, Central Bank' },
    lines: [
      line(DOOR, '财政赤字扩大，政策牌库重新洗牌。', 'Fiscal gaps widen as the policy deck is shuffled anew.'),
      line(GOLD, '货币供给、利率与银行准备金环环相扣。', 'Money supply, interest rates, and bank reserves move together.'),
      line(PRESS, '每一回合随机发牌，稳住通胀、金融与实体产出。', 'Every turn deals a fresh hand—hold prices, banks, and output.'),
    ],
  },
  2: {
    from: COIN_TURNS,
    year: { zh: '第二阶段 · 随机推演', en: 'Stage II · Random' },
    place: { zh: 'Ekon Land，中央银行总署', en: 'Ekon Land, Central Bank' },
    lines: [
      line(FILM.vault + 0.7, '外债滚续压力与跨境资金波动同时抬头。', 'Debt rollovers and cross-border outflows rise together.'),
      line(GOLD, '储户挤兑与市场传染逼近银行准备金防线。', 'Depositor runs and contagion press against bank reserves.'),
      line(PRESS, '组合全牌池随机手牌，化解系统性流动性危机。', 'Combine each shuffled hand to contain the liquidity crisis.'),
    ],
  },
};

export const getFilmScript = (
  country: CountryId,
  stage: StageNumber,
  mode?: GameMode,
): FilmScript =>
  isRandomMode(mode)
    ? (RANDOM_SCRIPTS[stage] ?? RANDOM_SCRIPTS[1]!)
    : (SCRIPTS[country][stage] ?? SCRIPTS[country][1]!);
