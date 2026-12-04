// FatherCraft: 아빠용 도구 모음. easyCraft 시작 화면과 같은 모양(제목 + 큰 카드)이고, 아이 화면과는 상단 바 링크로만 오간다.
// 문서·저장소를 쓰지 않는다. 도구 목록은 tools.ts에 있다.
import { Suspense, useState, type CSSProperties } from 'react';
import { Icon } from '../components/Icon';
import { FATHER_TOOLS } from './tools';

export function FatherCraft({ onEasyCraft }: { onEasyCraft: () => void }) {
  const [toolId, setToolId] = useState<string | null>(null);
  const tool = FATHER_TOOLS.find(item => item.id === toolId);

  return <div className="home start father">
    <header className="topbar">
      <strong className="brand">FatherCraft</strong>
      <span className="spacer" />
      <button className="craft-link on-gradient" onClick={onEasyCraft}>easyCraft</button>
    </header>
    <main className="home-body">
      {tool ? <section className="father-tool" aria-label={tool.label}>
        <button className="father-back" onClick={() => setToolId(null)}><Icon name="back" />도구 목록</button>
        <h1 className="start-title">{tool.label}</h1>
        <Suspense fallback={<p className="home-status" role="status">도구를 준비하고 있어요…</p>}><tool.Screen /></Suspense>
      </section> : <>
        <h1 className="start-title">무엇이 필요해요?</h1>
        <div className="start-tiles">
          {FATHER_TOOLS.map(item => <button key={item.id} className="start-tile father-tile" style={{ '--tile-from': item.colors[0], '--tile-to': item.colors[1] } as CSSProperties} onClick={() => setToolId(item.id)}>
            <Icon name={item.icon} size={56} /><span>{item.label}</span>
          </button>)}
        </div>
      </>}
    </main>
  </div>;
}
