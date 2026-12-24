import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CARD_CATALOG, CORRALITO_GATE_TOKEN, getEnemyRoleShortLabel, isMinionPlayCard } from '../src/engine/cards';
import { getAvailableStages, getStageConfig } from '../src/engine/argentinaCampaign';
import { TRAINING_CARDS, TRAINING_LESSONS, trainingCard } from '../src/data/training';
import type { BilingualText, Stats } from '../src/engine/types';

const output = fileURLToPath(new URL('../../游戏性设计/现有牌库与训练牌核对.md', import.meta.url));
const publicDir = new URL('../public/', import.meta.url);
const catalog = Object.values(CARD_CATALOG);
const ids = new Set<string>();
const artFiles = new Set<string>();

function readWebpSize(bytes: Buffer): { width: number; height: number } {
  const chunk = bytes.toString('ascii', 12, 16);
  if (chunk === 'VP8X' && bytes.length >= 30) {
    const width = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16));
    const height = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16));
    return { width, height };
  }
  if (chunk === 'VP8 ' && bytes.length >= 30) {
    const width = bytes.readUInt16LE(26) & 0x3fff;
    const height = bytes.readUInt16LE(28) & 0x3fff;
    return { width, height };
  }
  if (chunk === 'VP8L' && bytes.length >= 25) {
    const bits = bytes.readUInt32LE(21);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >> 14) & 0x3fff) + 1;
    return { width, height };
  }
  throw new Error(`Unsupported WebP chunk "${chunk}"`);
}

function artLink(path: string, label = '查看油画插画') {
  const url = new URL(path, publicDir);
  if (!url.href.startsWith(publicDir.href + 'assets/art/')) throw new Error('Unexpected artwork path: ' + path);
  const bytes = readFileSync(url);
  if (bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WEBP' ||
      bytes.length < 20 || bytes.readUInt32LE(4) + 8 !== bytes.length) {
    throw new Error('Invalid or truncated WebP: ' + path);
  }
  const { width, height } = readWebpSize(bytes);
  if (Math.abs(width / height - 4 / 3) >= 0.02 || width !== 512 || height !== 384) {
    throw new Error(`Card art ${path} violates 4:3 (512x384) gate: got ${width}x${height}`);
  }
  artFiles.add(path);
  const link = relative(dirname(output), fileURLToPath(url)).split(sep).map(encodeURIComponent).join('/');
  return '[' + label + '](' + link + ')';
}

function costText(cost: Partial<Stats>, unit: boolean) {
  const points = Object.entries(cost).map(([stat, n]) => stat + ' ' + n).join('、');
  return (points || '无费用') + '<br>' + (unit ? '机构' : '政策') + ' × 1';
}

function row(id: string, name: BilingualText, type: string, cost: string, effect: string, art: string) {
  if (ids.has(id)) throw new Error('Duplicate card ID: ' + id);
  ids.add(id);
  const cells = ['**' + name.zh + '**<br>' + name.en, '`' + id + '`', type, cost, effect, art];
  return '| ' + cells.map(cell => cell.replaceAll('|', '&#124;').replace(/\r?\n/g, '<br>')).join(' | ') + ' |';
}

const lines = [
  '# EKON 现有牌库与训练牌核对表',
  '',
  `正式牌库共 ${catalog.length} 张，其中玩家牌 ${catalog.filter(c => c.origin !== 'enemy' && c.origin !== 'curse').length} 张、敌方牌 ${catalog.filter(c => c.origin === 'enemy').length} 张、滞留负面牌 ${catalog.filter(c => c.origin === 'curse').length} 张。另有 1 张场上衍生物和 ${TRAINING_CARDS.length} 张训练专用牌。`,
  '',
  '按 ID 核对同名牌。消耗栏列出打出时扣除的指标和行动次数，效果栏沿用中文牌面全文。滞留负面牌的清除消耗在两栏中均有显示，只扣一次。',
  '',
  'CT 表示通胀控制，RO 表示实体产出，FS 表示金融稳定，P 表示危机压力。卡牌按来源分组，具体国家与回合可用的牌取决于场景配置。',
  '',
  '请在[正式牌定义](../game/src/engine/cards.ts)或[训练牌定义](../game/src/data/training.ts)中修改内容，再到 `game` 目录运行 `npm run catalog` 更新本表。直接编辑本表的内容会在下次导出时被替换。',
];

function section(title: string, rows: string[]) {
  lines.push('', `## ${title}（${rows.length} 张）`, '',
    '| 中英文卡名 | ID | 类型 | 消耗 | 完整效果 | 牌面插画 |',
    '| --- | --- | --- | --- | --- | --- |', ...rows);
}

const groups = new Map<string, string[]>();
for (const card of catalog) {
  const group = card.origin.startsWith('intl_') ? '国际对照' : ({
    global: '通用牌', argentina_s1: '阿根廷第一阶段', argentina_s2: '阿根廷第二阶段',
    enemy: '敌方牌', curse: '滞留负面牌',
  } as Record<string, string>)[card.origin] ?? card.originLabel.zh;
  if (!groups.has(group)) groups.set(group, []);
  const cost = card.origin === 'enemy' ? (card.isToken ? '敌方衍生' : '敌方部署') : costText(card.cost, isMinionPlayCard(card));
  const typeText = card.origin === 'enemy'
    ? card.isToken
      ? card.typeLabel.zh
      : `${card.typeLabel.zh}<br>${getEnemyRoleShortLabel(card.enemyRole, card.minionSpec?.tauntBoss).zh}`
    : card.typeLabel.zh;
  groups.get(group)!.push(row(card.id, card.name, typeText, cost, card.effectSummary.zh, artLink(card.artPath)));
}
for (const [title, rows] of groups) section(title, rows);

const gate = CORRALITO_GATE_TOKEN;
section('场上衍生物', [row(gate.cardId, gate.name, gate.typeLabel.zh,
  '存款冻结令生成，无额外消耗', gate.effectSummary.zh, artLink(gate.artPath))]);

section('训练专用牌', TRAINING_CARDS.map(card => {
  const source = catalog.find(c => c.artPath === card.artPath);
  if (!source) throw new Error('Missing original art for ' + card.id);
  const type = { policy: '政策', unit: '机构', curse: '负面' }[card.kind];
  return row(card.id, card.name, type + '<br>第 ' + card.lesson + ' 局解锁',
    costText(card.cost, card.kind === 'unit'), card.effect.zh, artLink(card.artPath, '复用「' + source.name.zh + '」'));
}));

lines.push('', '## 三国用牌与对应牌面', '',
  '点击牌名查看游戏内使用的油画。史实表按剧本配置列出手牌和敌方部署。实战中还可能加入滞留负面牌、生成衍生物或执行禁牌规则。随机模式列出基础牌池，发牌时另有关键牌安排。');
const face = (id: keyof typeof CARD_CATALOG) => artLink(CARD_CATALOG[id].artPath, CARD_CATALOG[id].name.zh);
for (const [id, country] of [['argentina','阿根廷'],['germany','德国'],['zimbabwe','津巴布韦']] as const) {
  lines.push('', '### ' + country, '', '| 阶段与回合 | 时段 | 史实手牌 | 敌方部署 |', '|---|---|---|---|');
  const stages = getAvailableStages(id);
  for (const phase of stages) {
    const stage = getStageConfig(phase, id);
    stage.subturns.forEach((turn, i) => {
      const branch = turn.historicalHandRouteB ? '<br>路线 B　' + turn.historicalHandRouteB.map(face).join('、') : '';
      const waveIds = turn.spawnEnemyIds?.length ? turn.spawnEnemyIds : [turn.spawnEnemyId];
      const regimeIds = turn.spawnEnemyRegimeIds ?? [];
      const enemyAll = [...waveIds, ...regimeIds].map(face).join('、');
      lines.push(`| ${phase} · ${i+1} | ${turn.yearLabel} | ${turn.historicalHand.map(face).join('、')}${branch} | ${enemyAll} |`);
    });
  }
  for (const phase of stages) {
    const pool = getStageConfig(phase, id).freeDeckBase;
    lines.push('', '第 ' + phase + ' 阶段随机基础牌池　' + [...new Set(pool)].map(face).join('、'));
  }
}
lines.push('', '### 训练场', '');
for (const game of [1,2,3] as const) {
  const exercise = TRAINING_LESSONS[game];
  lines.push('- 第 ' + game + ' 局　' + exercise.title.zh + '　' +
    exercise.hand.map(trainingCard).map(c => artLink(c.artPath, c.name.zh)).join('、'));
}
writeFileSync(output, lines.join('\n') + '\n', 'utf8');
console.log(`Exported ${ids.size} cards and checked ${artFiles.size} WebP files. ${output}`);
