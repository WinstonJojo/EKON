import React, { Fragment, useState } from 'react';
import type { LanguageMode } from '../engine/types';
import type { AudioMode } from '../audio/AudioDirector';
import { getQualityConfig, type FpsCap, type GraphicsQuality, type GraphicsSettings } from '../settings/graphicsSettings';
import { Cut, Held, place, Print, PushButton } from './Held';

export interface SettingsModalProps {
  open: boolean;
  lang: LanguageMode;
  audioMode: AudioMode;
  reducedMotion: boolean;
  graphicsSettings: GraphicsSettings;
  onClose: () => void;
  onChangeQuality: (quality: GraphicsQuality) => void;
  onChangeFpsCap: (fpsCap: FpsCap) => void;
  onChangeAudioMode: (mode: AudioMode) => void;
  onChangeLang: (lang: LanguageMode) => void;
  onChangeReducedMotion: (reduced: boolean) => void;
}

interface Key {
  testId: string;
  label: string;
  note: string;
  down: boolean;
  press: () => void;
}

/** The middle of each row of keys, and the bank that they lie in; the same numbers as in scripts/build_held_things.py */
const ROWS = [-26.6, -15.2, -3.8, 7.6, 19.0];
const BANK = [-19.0, 47.5] as const;
const GAP = 0.9;
const HIGH = 8.0;

/** An iron panel with a bank of keys for each setting: one key of a bank is always down, and it is lit */
export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  lang,
  audioMode,
  reducedMotion,
  graphicsSettings,
  onClose,
  onChangeQuality,
  onChangeFpsCap,
  onChangeAudioMode,
  onChangeLang,
  onChangeReducedMotion,
}) => {
  const [asked, setAsked] = useState<string | null>(null);
  const en = lang === 'en';
  const say = (zh: string, english: string) => (en ? english : zh);

  const quality = (
    [
      ['low', '低'],
      ['medium', '中'],
      ['high', '高'],
    ] as const
  ).map(([tier, zh]): Key => {
    const cfg = getQualityConfig(tier);
    return {
      testId: `settings-quality-${tier}`,
      label: say(zh, cfg.labelEn),
      note: en ? cfg.summaryEn : cfg.summaryZh,
      down: graphicsSettings.quality === tier,
      press: () => onChangeQuality(tier),
    };
  });
  const frames = (['unlimited', 60, 30] as const).map(
    (cap): Key => ({
      testId: `settings-fps-${cap}`,
      label: cap === 'unlimited' ? say('不限', 'No limit') : String(cap),
      note:
        cap === 'unlimited'
          ? say('跟随屏幕的刷新率。切到其他标签页时，画面和声音会自动暂停。', 'As fast as your screen. Picture and sound pause by themselves in the background.')
          : say(`每秒最多 ${cap} 帧，更省电。切到其他标签页时，画面和声音会自动暂停。`, `At most ${cap} frames a second, to save power. Picture and sound pause by themselves in the background.`),
      down: graphicsSettings.fpsCap === cap,
      press: () => onChangeFpsCap(cap),
    }),
  );
  const sound = (
    [
      ['FULL', '全部', 'All', '配乐、环境声和桌面音效都播放。', 'Music, the room and everything on the table.'],
      ['TABLETOP', '仅桌面', 'Table only', '只留桌面和按键的声音，不放配乐。', 'Only what happens on the table, without music.'],
      ['MUTE', '关闭', 'Off', '没有任何声音。', 'No sound at all.'],
    ] as const
  ).map(
    ([mode, zh, english, noteZh, noteEn]): Key => ({
      testId: `settings-audio-${mode}`,
      label: say(zh, english),
      note: say(noteZh, noteEn),
      down: audioMode === mode,
      press: () => onChangeAudioMode(mode),
    }),
  );
  const language = (
    [
      ['bilingual', '中文'],
      ['en', 'English'],
    ] as const
  ).map(
    ([id, label]): Key => ({
      testId: `settings-lang-${id}`,
      label,
      note: say('界面、卡牌和说明一起切换。', 'The interface, the cards and the help all change together.'),
      down: id === 'en' ? en : !en,
      press: () => onChangeLang(id),
    }),
  );
  const motion = [false, true].map(
    (calm): Key => ({
      testId: `settings-motion-${calm ? 'less' : 'full'}`,
      label: calm ? say('减弱', 'Reduced') : say('完整', 'Full'),
      note: calm
        ? say('减少镜头晃动、卡牌倾斜和页面过渡，适合容易头晕的人。', 'Less camera sway, card tilt and page movement, for anyone who gets dizzy.')
        : say('镜头、卡牌和页面过渡全部照常。', 'Camera, cards and pages move as usual.'),
      down: reducedMotion === calm,
      press: () => onChangeReducedMotion(calm),
    }),
  );
  const banks = [
    { name: say('画面品质', 'Graphics'), keys: quality },
    { name: say('帧率上限', 'Frame rate'), keys: frames },
    { name: say('声音', 'Sound'), keys: sound },
    { name: say('语言', 'Language'), keys: language },
    { name: say('动态效果', 'Motion'), keys: motion },
  ];
  const note = banks.flatMap((b) => b.keys).find((k) => k.testId === asked) ?? quality.find((k) => k.down);

  return (
    <Held open={open} label={say('系统设置', 'System Settings')} picture="panel" testId="settings-modal" className="held-over" onClose={onClose}>
      <Print on="title" ink="flat" className="panel-title">
        <h2>{say('系统设置', 'Settings')}</h2>
        {!en && <small>Settings</small>}
      </Print>
      <Print on="face" ink="flat" className="panel-face">
        {banks.map(({ name }, row) => (
          <span key={row} className="held-place panel-label" style={place(-46.3, ROWS[row] - 3.3, 24.6, 6.6)}>
            {name}
          </span>
        ))}
      </Print>
      {banks.map(({ name, keys }, row) => {
        const wide = (BANK[1] - BANK[0] - GAP * (keys.length + 1)) / keys.length;
        return (
          <div key={row} role="radiogroup" aria-label={name}>
            {keys.map((k, i) => (
              <Fragment key={k.testId}>
                {k.down && <Cut state="keys" shape={`${row}${i}`} />}
                <Print on={k.down ? 'down' : 'up'} ink="flat" box={[BANK[0] + GAP + i * (wide + GAP), ROWS[row] - HIGH / 2, wide, HIGH]} className="panel-cap">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={k.down}
                    className="panel-key"
                    data-testid={k.testId}
                    data-first={(row === 0 && k.down) || undefined}
                    lang={k.testId === 'settings-lang-en' ? 'en' : undefined}
                    onPointerEnter={() => setAsked(k.testId)}
                    onPointerLeave={() => setAsked(null)}
                    onFocus={() => setAsked(k.testId)}
                    onClick={k.press}
                  >
                    <span>{k.label}</span>
                  </button>
                </Print>
              </Fragment>
            ))}
          </div>
        );
      })}
      <Print on="note" className="panel-note" aria-live="polite">
        <p>{note?.note}</p>
      </Print>
      <PushButton onPush={onClose} testId="settings-done-btn">
        {say('完成', 'Done')}
      </PushButton>
    </Held>
  );
};

export default SettingsModal;
