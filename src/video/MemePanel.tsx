// 밈 패널(영상 기획안 §3): 위쪽은 "내 밈"(2026-12-04, docs/VIDEO_USER_MEME_REVIEW.md), 아래쪽은 앱에 들어 있는 밈이다.
// 내 밈: 그림 가져오기·붙여넣기 단추, 인터넷 검색(검색 사이트를 새 탭으로 연다), 이 컴퓨터에 넣어 둔 그림 카드(누르면 넣기, × 지우기).
// 앱 밈: 찾기, 분류 칩(고양이·강아지·리액션·효과), 카드. 누르면 화면 가운데에, 끌어다 놓으면 놓은 곳에 넣는다.
// 스티커 카드는 움직이는 WebP가 그대로 움직이고, 밈 영상 카드는 마우스를 올리거나 누르면 소리 없이 움직임을 보여 준다.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import type { UserMeme } from '../domain/videoTypes';
import { builtinUrl, type MemeCategory, type MemeItem } from './builtins';
import { readUserMeme } from './mediaStore';
import type { LibraryMeme } from './memeLibrary';

export const MEME_DRAG_TYPE = 'application/x-canvacraft-meme';
export const SEARCH_MAX = 50;
const CATEGORIES: { id: MemeCategory | 'all'; label: string }[] = [
  { id: 'all', label: '전체' }, { id: 'cat', label: '고양이' }, { id: 'dog', label: '강아지' }, { id: 'reaction', label: '리액션' }, { id: 'effect', label: '효과' },
];

// 내 밈 카드 그림. 저장소의 파일을 Blob 주소로 보여 준다.
function MineThumb({ id }: { id: string }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    let active = true, made: string | undefined;
    void readUserMeme(id).then(file => { if (active && file) { made = URL.createObjectURL(file); setUrl(made); } });
    return () => { active = false; if (made) URL.revokeObjectURL(made); };
  }, [id]);
  return url ? <img src={url} alt="" draggable={false} /> : <span className="meme-thumb-empty" />;
}

export type MinePanel = {
  memes: readonly LibraryMeme[] | null; busy: boolean;
  onAdd: (meme: UserMeme) => void; onRemove: (id: string) => void; onChooseFile: () => void; onPaste: () => void; onSearch: (query: string) => void;
};
type Props = { memes: readonly MemeItem[] | null; disabled: boolean; onAdd: (item: MemeItem) => void; mine: MinePanel };

export function MemePanel({ memes, disabled, onAdd, mine }: Props) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<MemeCategory | 'all'>('all');
  const [words, setWords] = useState('');
  const [empty, setEmpty] = useState(false);
  const searchBox = useRef<HTMLInputElement>(null);
  const shown = useMemo(() => {
    const words = query.normalize('NFKC').toLowerCase().split(/\s+/).filter(Boolean);
    return (memes ?? []).filter(item => !item.hidden && (category === 'all' || item.category === category) && words.every(word => [item.label, ...item.tags].join(' ').toLowerCase().includes(word)));
  }, [memes, query, category]);
  return <div className="panel-body">
    <h3>내 밈</h3>
    <div className="mine-actions">
      <button className="primary" disabled={disabled || mine.busy} onClick={mine.onChooseFile}><Icon name="upload" size={18} />그림 가져오기</button>
      <button className="outline" disabled={disabled || mine.busy} onClick={mine.onPaste}>붙여넣기</button>
    </div>
    {/* 찾을 말 없이 누르면 새 탭을 열지 않고 검색 칸으로 데려간다(칸을 빨갛게, 바로 아래에 안내). 2026-12-04 사용자 보고: 아무 반응이 없는 줄 알았다. */}
    <form className="mine-search" role="search" onSubmit={event => {
      event.preventDefault();
      if (!words.trim()) { setEmpty(true); searchBox.current?.focus(); return; }
      mine.onSearch(words);
    }}>
      <input ref={searchBox} className={empty ? 'panel-search needs-words' : 'panel-search'} type="search" aria-label="인터넷 검색어" placeholder="예: 웃긴 고양이" maxLength={SEARCH_MAX}
        aria-invalid={empty} aria-describedby={empty ? 'mine-search-hint' : undefined} value={words} onChange={event => { setWords(event.target.value); if (event.target.value.trim()) setEmpty(false); }} />
      {empty && <p id="mine-search-hint" className="mine-search-hint">찾을 말을 먼저 써 주세요.</p>}
      <button className="outline" type="submit">인터넷에서 찾기</button>
    </form>
    <p className="panel-note">찾은 그림을 크게 연 다음 오른쪽 단추로 '이미지 복사'를 누르고, 여기로 돌아와 Ctrl+V를 누르면 내 밈에 들어가요.</p>
    {mine.memes === null ? <p className="panel-note">내 밈을 불러오지 못했어요.</p>
      : mine.memes.length > 0 && <ul className="meme-grid" aria-label="내 밈 목록">
        {mine.memes.map((row, index) => <li key={row.id} className="mine-item">
          <button className="meme-card" disabled={disabled} aria-label={`내 밈 ${index + 1} 넣기`} draggable={!disabled}
            onDragStart={event => { event.dataTransfer.setData(MEME_DRAG_TYPE, row.id); event.dataTransfer.effectAllowed = 'copy'; }}
            onClick={() => mine.onAdd(row.meme)}>
            <MineThumb id={row.id} />
            <span>내 밈 {index + 1}</span>
          </button>
          <button className="mine-remove icon-only" disabled={mine.busy} aria-label={`내 밈 ${index + 1} 지우기`} title="내 밈에서 지우기" onClick={() => mine.onRemove(row.id)}>×</button>
        </li>)}
      </ul>}
    <h3>앱에 들어 있는 밈</h3>
    {memes === null ? <p className="panel-note">밈 목록을 불러오지 못했어요. 새로고침해 보세요.</p> : <>
      <input className="panel-search" type="search" aria-label="밈 찾기" placeholder="밈 찾기" value={query} onChange={event => setQuery(event.target.value)} />
      <div className="chips" role="group" aria-label="밈 분류">
        {CATEGORIES.map(item => <button key={item.id} className="chip" aria-pressed={category === item.id} onClick={() => setCategory(item.id)}>{item.label}</button>)}
      </div>
      <p className="panel-note">지금은 연습용으로 만든 밈이에요.</p>
      <ul className="meme-grid" aria-label="밈 목록">
        {shown.map(item => <li key={item.id}>
          <button className="meme-card" disabled={disabled} aria-label={`${item.kind === 'clip' ? '밈 영상' : '스티커'} ${item.label} 넣기`} draggable={!disabled}
            onDragStart={event => { event.dataTransfer.setData(MEME_DRAG_TYPE, item.id); event.dataTransfer.effectAllowed = 'copy'; }}
            onClick={() => onAdd(item)}>
            {item.kind === 'sticker'
              ? <img src={builtinUrl('memes', item.file)} alt="" draggable={false} />
              : <video src={builtinUrl('memes', item.file)} muted loop playsInline preload="metadata" onMouseEnter={event => void event.currentTarget.play().catch(() => undefined)} onMouseLeave={event => event.currentTarget.pause()} onPointerDown={event => void event.currentTarget.play().catch(() => undefined)} />}
            <span>{item.label}{item.kind === 'clip' ? ' 🔊' : ''}</span>
          </button>
        </li>)}
        {!shown.length && <li className="panel-note">찾는 밈이 없어요.</li>}
      </ul>
    </>}
  </div>;
}
