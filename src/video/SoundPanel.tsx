// 소리 패널(영상 기획안 §3): 효과음(2026-12-04, 누르면 재생 막대 위치에 넣기·들어 보기), 내 효과음(효과음 2단계: 파일에서 가져오기·넣기·지우기,
// 3단계: 인터넷에서 찾기 — 검색 사이트를 새 탭으로 연다),
// 원본 소리 크기 3단계, 배경음악 고르기(없음 + 목록, 들어 보기), 음악 크기 3단계. 숫자 입력은 없다.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import type { AudioSettings, Volume } from '../domain/videoTypes';
import { builtinUrl, type SoundItem } from './builtins';
import { formatDuration } from './format';
import type { LibrarySound } from './soundLibrary';
import { SOUND_SEARCH_MAX } from './soundSearch';
import { readSound } from './soundStore';

const LEVELS: { value: Volume; label: string }[] = [{ value: 0, label: '끄기' }, { value: 0.5, label: '작게' }, { value: 1, label: '크게' }];

// 소리 하나를 들어 본다. 같은 것을 다시 누르면 멈춘다. 화면을 떠나면 멈춘다.
// 내장 소리는 앱 파일 주소로, 사용자 소리는 저장소 파일의 blob: 주소로 재생한다(들은 뒤 주소를 버린다).
export function useListen() {
  const [listening, setListening] = useState<string | null>(null);
  const player = useRef<{ element: HTMLAudioElement; key: string; revoke?: string } | null>(null);
  const stop = useCallback(() => {
    const current = player.current; player.current = null;
    if (!current) return;
    current.element.pause();
    if (current.revoke) URL.revokeObjectURL(current.revoke);
  }, []);
  useEffect(() => stop, [stop]);
  const play = useCallback(async (key: string, source: () => Promise<{ url: string; revoke: boolean } | null>) => {
    const same = player.current?.key === key;
    stop();
    if (same) { setListening(null); return; }
    setListening(key);
    const found = await source();
    if (!found) { setListening(null); return; }
    const element = new Audio(found.url);
    player.current = { element, key, revoke: found.revoke ? found.url : undefined };
    element.addEventListener('ended', () => { if (player.current?.element === element) { stop(); setListening(null); } });
    void element.play().catch(() => setListening(null));
  }, [stop]);
  const listen = useCallback((item: SoundItem) => play(item.id, async () => ({ url: builtinUrl('sounds', item.file), revoke: false })), [play]);
  const listenUser = useCallback((id: string) => play(id, async () => { const file = await readSound(id); return file ? { url: URL.createObjectURL(file), revoke: true } : null; }), [play]);
  return { listening, listen, listenUser };
}

type Props = {
  audio: AudioSettings; music: readonly SoundItem[] | null; sfx: readonly SoundItem[] | null; library: readonly LibrarySound[] | null; disabled: boolean;
  onChange: (patch: Partial<AudioSettings>) => void; onAddSound: (item: SoundItem) => void;
  onImport: () => void; onAddLibrary: (item: LibrarySound) => void; onRemoveLibrary: (item: LibrarySound) => void;
  // 인터넷에서 찾기. 누르기 처리 안에서 불러야 새 탭이 막히지 않는다.
  onSearch: (query: string) => void;
  // 목소리 녹음(2026-12-05). recording: 녹음 중이면 지난 초, 아니면 null.
  recording: number | null; onRecord: () => void; onStopRecord: () => void;
};

export function SoundPanel({ audio, music, sfx, library, disabled, onChange, onAddSound, onImport, onAddLibrary, onRemoveLibrary, onSearch, recording, onRecord, onStopRecord }: Props) {
  const { listening, listen, listenUser } = useListen();
  const [query, setQuery] = useState('');
  const levels = (label: string, value: Volume, key: 'originalVolume' | 'musicVolume') => <div className="level-group" role="group" aria-label={label}>
    {LEVELS.map(level => <button key={level.value} className="chip" disabled={disabled} aria-pressed={value === level.value} onClick={() => onChange({ [key]: level.value })}>{level.label}</button>)}
  </div>;
  const listenButton = (label: string, id: string, onClick: () => void) => <button className="icon-only" aria-label={`${label} 들어 보기`} title="들어 보기" onClick={onClick}><Icon name={listening === id ? 'pause' : 'play'} size={16} /></button>;
  return <div className="panel-body">
    <h3>효과음</h3>
    <p className="panel-note">재생 막대가 있는 곳에 들어가요. 영상을 소리 낼 장면에서 멈춘 다음 눌러 보세요.</p>
    {sfx === null ? <p className="panel-note">효과음 목록을 불러오지 못했어요.</p> : <ul className="sfx-grid" aria-label="효과음">
      {sfx.filter(item => !item.hidden).map(item => <li key={item.id}>
        <button className="sfx-card" disabled={disabled} aria-label={`${item.label} 넣기`} title={`${item.label} 넣기`} onClick={() => onAddSound(item)}>{item.label}</button>
        {listenButton(item.label, item.id, () => void listen(item))}
      </li>)}
    </ul>}
    <h3>내 효과음</h3>
    {recording === null
      ? <button className="outline" disabled={disabled} onClick={onRecord}><Icon name="mic" size={18} />목소리 녹음</button>
      : <button className="primary recording-button" onClick={onStopRecord}><Icon name="stop" size={18} />녹음 멈추기 ({recording}초 / 15초)</button>}
    <p className="panel-note">재생 막대 자리부터 영상이 소리 없이 흐르는 동안 말해요. 멈추면 말한 자리에 들어가요.</p>
    <button className="outline" disabled={disabled || recording !== null} onClick={onImport}><Icon name="upload" size={18} />파일에서 가져오기</button>
    <p className="panel-note">MP3·WAV 같은 소리 파일(15초까지)을 넣어요. 파일을 화면에 끌어다 놓아도 돼요. 넣은 소리는 이 컴퓨터에 남아 다른 작품에서도 쓸 수 있어요.</p>
    <div className="sfx-search" role="search" aria-label="인터넷에서 효과음 찾기">
      <input className="panel-search" type="search" aria-label="찾을 효과음" placeholder="예: 폭발, 점프, 동전" maxLength={SOUND_SEARCH_MAX * 2} value={query}
        onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); onSearch(query); } }} />
      <button className="outline" onClick={() => onSearch(query)}><Icon name="share" size={16} />인터넷에서 찾기</button>
    </div>
    {library && library.length > 0 && <ul className="sfx-grid my-sounds" aria-label="내 효과음">
      {library.map(item => <li key={item.id}>
        <button className="sfx-card" disabled={disabled} aria-label={`${item.name} 넣기`} title={`${item.name} 넣기 (${formatDuration(item.durationMs)})`} onClick={() => onAddLibrary(item)}>{item.name}</button>
        {listenButton(item.name, item.id, () => void listenUser(item.id))}
        <button className="icon-only" disabled={disabled} aria-label={`${item.name} 지우기`} title="내 효과음에서 지우기(이미 넣은 작품의 소리는 남아요)" onClick={() => onRemoveLibrary(item)}><Icon name="trash" size={14} /></button>
      </li>)}
    </ul>}
    <h3>영상 원래 소리</h3>
    {levels('영상 원래 소리 크기', audio.originalVolume, 'originalVolume')}
    <p className="panel-note">조각마다 소리를 끄려면 타임라인에서 조각을 골라 '소리 끄기'를 누르세요.</p>
    <h3>배경음악</h3>
    {music === null ? <p className="panel-note">음악 목록을 불러오지 못했어요.</p> : <ul className="music-list" aria-label="배경음악">
      <li><button className="music-card" disabled={disabled} aria-pressed={audio.musicId === null} onClick={() => onChange({ musicId: null })}>음악 없음</button></li>
      {music.filter(item => !item.hidden).map(item => <li key={item.id}>
        <button className="music-card" disabled={disabled} aria-pressed={audio.musicId === item.id} onClick={() => onChange({ musicId: item.id })}>{item.label}</button>
        {listenButton(item.label, item.id, () => void listen(item))}
      </li>)}
    </ul>}
    <h3>음악 크기</h3>
    {levels('배경음악 크기', audio.musicVolume, 'musicVolume')}
    <p className="panel-note">음악이 영상보다 짧으면 반복하고, 영상이 끝나면 함께 끝나요.</p>
  </div>;
}
