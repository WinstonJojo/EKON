import React, { useEffect } from 'react';
import { audioDirector } from '../audio/AudioDirector';
import type { LanguageMode } from '../engine/types';
import './battleHud.css';
import './site.css';

/** The room in the dark (SiteBackdrop). One click anywhere, and somebody throws the switch. */
export function EntryScreen({ onEnter }: { onEnter: () => void }) {
  useEffect(() => audioDirector.fetchHouseLights(), []);
  return (
    <main className="site" data-testid="entry-screen">
      <h1 className="hud-sr">EKON 国家经济动力学 Economic Kinetics of Nations</h1>
      <button autoFocus type="button" onClick={onEnter} data-testid="enter-game" data-sound="off" className="cover-enter">
        <span>
          <b>点击进入</b>
          <em>Enter</em>
        </span>
      </button>
    </main>
  );
}

export class SceneBoundary extends React.Component<React.PropsWithChildren<{ lang: LanguageMode }>> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    const en = this.props.lang === 'en';
    return (
      <div className="ekon-cover fixed inset-0 flex flex-col items-center justify-center" role="alert">
        <p>{en ? 'Failed to load the table. Check whether the local game server is running.' : '页面加载失败，请检查本地游戏服务是否正在运行。'}</p>
        <button className="ekon-btn ekon-access" onClick={() => window.location.reload()}>
          {en ? 'Reload game' : '重新加载游戏'}
        </button>
      </div>
    );
  }
}
