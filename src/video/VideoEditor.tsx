// 영상 편집 화면(영상 기획안 §3). 상단 바·왼쪽 도구·가운데 작업 공간·아래 띠는 슬라이드 편집기와 같은 모양이고, 아래 띠만 타임라인이다.
// 영상 가져오기(파일 선택·끌어놓기), 미리보기 재생, 타임라인(재생 막대·확대·다듬기), 자르기·지우기·순서·조각 소리(V4),
// 자막 추가·입력·서식·끌기·크기·보이는 시간(V5), 움직이는 밈·밈 영상·효과음·원본 소리·배경음악(V6), MP4/WebM 내보내기(V7),
// 효과음 따로 넣기(2026-12-04: 재생 막대 위치에 넣기, 타임라인 막대로 시작만 옮기기, 크기 2단계),
// 소리 파일 가져오기와 내 효과음(효과음 2단계: 끌어놓기·파일 선택이 영상과 소리를 앞부분 바이트로 구분한다).
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type MouseEvent } from 'react';
import { Icon } from '../components/Icon';
import { Menu, type MenuAnchor } from '../components/Menu';
import { ToolRail, type Tool } from '../app/ToolRail';
import { TextControls, type TextStylePatch } from '../editor/SelectionBar';
import { TextEditor, type TextEditorHandle } from '../editor/TextEditor';
import type { VideoCommand } from '../commands/videoApply';
import { clipLength, clipStarts, locate, stepFrame, totalMs } from '../domain/timeline';
import { CANVAS, CLIP_SPEEDS, tooLongForShorts, VIDEO_LIMITS } from '../domain/videoLimits';
import type { AudioSettings, Backdrop, CaptionOverlay, ClipSpeed, Media, MemeKind, MemeOverlay, Overlay, SoundVolume, UserMeme, VideoProject } from '../domain/videoTypes';
import { centeredAt, toLogical, type Point } from '../editor/geometry';
import { layoutText } from '../rendering/text/layoutText';
import { createAutosave, type Autosave, type SaveState } from '../state/autosave';
import type { VideoDispatchResult, VideoStore } from '../state/videoStore';
import { requestPersistence } from '../storage/database';
import { downloadName } from '../storage/fileName';
import type { SessionLock } from '../storage/locks';
import { formatBytes, formatDuration } from './format';
import { frameAt } from './frameAt';
import { importMedia } from './importMedia';
import { importSound } from './importSound';
import { sniffAudio, sniffContainer } from './sniff';
import { addLibrarySound, listLibrarySounds, removeLibrarySound, type LibrarySound } from './soundLibrary';
import { markSoundSearchNotice, openSoundSearch, soundSearchNoticeSeen } from './soundSearch';
import { freeBytes, readMedia, readUserMeme } from './mediaStore';
import { readSound } from './soundStore';
import { PreviewPlayer, type PlayerState } from './previewPlayer';
import { saveVideoProject } from './videoDatabase';
import { exportVideo } from './exportVideo';
import { expectedFileBytes, serializeVideoProject } from './videoFile';
import { builtinBlob, type Builtins, type SoundItem } from './builtins';
import { cachedCaption } from './captionImage';
import { MEME_DRAG_TYPE, MemePanel, SEARCH_MAX } from './MemePanel';
import { listLibrary, removeFromLibrary, type LibraryMeme } from './memeLibrary';
import { importUserMeme, USER_MEME_ACCEPT } from './userMemes';
import { MemePreview, memeSources } from './memePreview';
import { SoundPanel, useListen } from './SoundPanel';
import { drawOverlays, isVisible, sameShape, type ComposeAssets } from './compose';
import { OverlayLayer } from './OverlayLayer';
import { VideoTimeline } from './VideoTimeline';
import { readLengthLimit } from './lengthSetting';
import { clampZoom, stepOfZoom, zoomAtStep, zoomRange, ZOOM_STEPS } from './timelineScale';

export type VideoSession = { store: VideoStore; lock: SessionLock };
type VideoToolId = 'video' | 'caption' | 'meme' | 'sound';
const VIDEO_TOOLS: readonly Tool<VideoToolId>[] = [
  { id: 'video', label: '영상', icon: 'video' },
  { id: 'caption', label: '자막', icon: 'caption' },
  { id: 'meme', label: '밈', icon: 'meme' },
  { id: 'sound', label: '소리', icon: 'sound' },
];
const PANEL_MIN_WINDOW = 1200;
const ACCEPT = 'video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm';
const SOUND_ACCEPT = 'audio/*,.mp3,.wav,.ogg,.oga,.flac,.m4a,.aac,.webm';
const HEX_ID = /^[0-9a-f]{64}$/;
// 목소리 녹음의 최대 길이. 효과음 한도(15초)보다 조금 짧게 끊어 녹음기가 늦게 멈춰도 한도를 넘지 않게 한다.
const RECORD_MAX_MS = 14_500;
const SAVE_LABEL: Record<SaveState, string> = { saved: '저장됨', dirty: '변경 있음', saving: '저장 중…', failed: '저장 실패' };
export const isUntouchedVideo = (project: VideoProject) => project.revision === 0 && !project.clips.length && !project.overlays.length;

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob); const anchor = document.createElement('a');
  anchor.href = url; anchor.download = name; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const anchorOf = (event: MouseEvent): MenuAnchor => { const rect = event.currentTarget.getBoundingClientRect(); return { x: rect.left, y: rect.bottom + 6 }; };

// 입력 중에는 문서 단축키가 끼어들지 않는다. 한글 조합 중인 키도 제외한다.
function isTyping(event: KeyboardEvent) {
  const target = event.target as HTMLElement;
  return event.isComposing || event.keyCode === 229 || target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable;
}

// 스페이스가 재생·일시정지로 쓰이는 자리인지 정한다. 마우스로 누른 단추·고르기 상자·배율 막대에 초점이 남아 있어도 재생을 바꾼다.
// 글자를 넣는 칸, 창·메뉴 안, Tab으로 옮겨 간 단추(byKeyboard)에서는 그 자리의 원래 동작을 둔다.
const SPACE_KEEPS_NATIVE = new Set(['BUTTON', 'SELECT', 'INPUT', 'A', 'SUMMARY']);
const NOT_TEXT_INPUT = new Set(['range', 'checkbox', 'radio', 'button', 'color', 'file']);
function spaceTogglesPlay(event: KeyboardEvent, byKeyboard: boolean) {
  const target = event.target as HTMLElement;
  if (event.isComposing || event.keyCode === 229 || target.tagName === 'TEXTAREA' || target.isContentEditable) return false;
  if (target.tagName === 'INPUT' && !NOT_TEXT_INPUT.has((target as HTMLInputElement).type)) return false;
  if (target.closest('[role="dialog"], [role="alertdialog"], [role="menu"]')) return false;
  return !(byKeyboard && SPACE_KEEPS_NATIVE.has(target.tagName));
}

// 원본 파일로 만든다. 실패하면 안내 문구를 돌려준다.
export async function downloadOriginal(project: VideoProject): Promise<string | null> {
  const result = await serializeVideoProject(project, readMedia, { resolveMeme: readUserMeme, sounds: readSound });
  if (!result.ok) return result.message;
  download(result.blob, downloadName(project.title, 'canvavideo'));
  return null;
}

function MediaThumb({ media, blob }: { media: Media; blob?: Blob | null }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    let active = true, made: string | undefined;
    const show = (value: Blob | null) => { if (active && value) { made = URL.createObjectURL(value); setUrl(made); } };
    if (blob) show(blob); else void frameAt(media.id, 0, 96, 54).then(show);
    return () => { active = false; if (made) URL.revokeObjectURL(made); };
  }, [media.id, blob]);
  return url ? <img src={url} alt="" /> : <span className="media-thumb-empty"><Icon name="video" size={18} /></span>;
}

type Importing = { done: number; total: number; index: number; count: number; controller: AbortController };

// 자막 기본값과 스타일 예시 4개(영상 계약 §3). 세로 작품은 폭·위치가 다르다.
type CaptionPreset = { key: string; label: string; fontSize: number; backdrop: Backdrop; landscape: { width: number; x: number }; portrait: { width: number; x: number } };
// 조각 빠르기 선택 문구. 빠르기를 바꾸면 그 조각의 소리 높이도 함께 바뀐다.
const SPEED_LABEL: Record<ClipSpeed, string> = { 0.5: '느리게 0.5배', 1: '보통 빠르기', 1.5: '조금 빠르게 1.5배', 2: '빠르게 2배', 4: '아주 빠르게 4배' };

const CAPTION_PRESETS: CaptionPreset[] = [
  { key: 'normal', label: '보통 자막', fontSize: 48, backdrop: 'band', landscape: { width: 960, x: 160 }, portrait: { width: 600, x: 60 } },
  { key: 'large', label: '크게', fontSize: 72, backdrop: 'band', landscape: { width: 1120, x: 80 }, portrait: { width: 660, x: 30 } },
  { key: 'outline', label: '테두리 자막', fontSize: 48, backdrop: 'outline', landscape: { width: 960, x: 160 }, portrait: { width: 600, x: 60 } },
  { key: 'plain', label: '띠 없음', fontSize: 48, backdrop: 'none', landscape: { width: 960, x: 160 }, portrait: { width: 600, x: 60 } },
];
// 자막 도구의 예시 단추 모양: 띠는 어두운 바탕에 흰 글씨, 테두리는 흰 글씨에 검은 테두리, 띠 없음은 흰 바탕에 검은 글씨.
const OUTLINE_SHADOW = '-1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000, 1px 1px 0 #000';
const presetLook = (backdrop: Backdrop) => backdrop === 'band' ? { background: '#1f2430', color: '#fff' }
  : backdrop === 'outline' ? { background: '#9fb4d8', color: '#fff', textShadow: OUTLINE_SHADOW } : { background: '#fff', color: 'var(--ink)' };
const CAPTION_Y = { landscape: 540, portrait: 1000 } as const;
const DEFAULT_OVERLAY_MS = 3000;
const DRAFT_ID = 'draft';
// 입력 중인 자막. 새 자막은 내용을 확정할 때 문서에 추가한다(계약 §3 빈 글씨 규칙).
// note: 새 자막을 만들며 시간을 줄였을 때의 안내. 확정 뒤에 보여 준다(확정 명령이 상태 줄을 비우기 때문).
type CaptionEdit = { overlayId: string | null; draft: CaptionOverlay; initialText: string; session: number; note?: string };
const seconds = (ms: number) => `${Math.round(ms / 100) / 10}초`;
type Exporting = { done: number; total: number; controller: AbortController };
// userMemes: 내보낸 작품에 내 밈이 들어 있었는지. 결과 창에 저작권 안내를 한 줄 더한다.
// tooLongForShorts: 세로 작품이 3분을 넘었는지. YouTube에서 쇼츠가 아닌 보통 영상으로 올라간다고 알려 준다.
type Exported = { file: File; container: 'mp4' | 'webm'; bytes: number; durationMs: number; name: string; userMemes: boolean; tooLongForShorts: boolean };
// 넣을 밈. 앱 밈(MemeItem)은 그대로, 내 밈은 userMeme을 함께 넘겨 같은 명령에서 작품에 등록한다.
type MemeChoice = { id: string; kind: MemeKind; width: number; height: number; durationMs: number; userMeme?: UserMeme };

// 인터넷에서 찾기(docs/VIDEO_USER_MEME_REVIEW.md 조건 10). 주소는 고정하고 검색어만 붙인다. 안전 검색(safe=active)은 요청일 뿐
// 검색 페이지에서 끌 수 있다. 처음 한 번 안내를 봤는지는 이 브라우저에만 기억한다(못 읽으면 다시 안내한다).
export const memeSearchUrl = (words: string) => `https://www.google.com/search?tbm=isch&safe=active&q=${encodeURIComponent(words)}`;
const SEARCH_NOTICE_KEY = 'canvacraft-video-meme-search-noticed';
function searchNoticed() { try { return localStorage.getItem(SEARCH_NOTICE_KEY) === '1'; } catch { return false; } }
function rememberSearchNotice() { try { localStorage.setItem(SEARCH_NOTICE_KEY, '1'); } catch { /* 다음에 다시 안내한다 */ } }
// 붙여넣기를 편집기가 받지 않는 때: 글씨를 쓰는 칸, 창·메뉴가 떠 있을 때.
function pasteIsForText(event: ClipboardEvent) {
  const target = event.target as HTMLElement;
  return target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable || !!document.querySelector('[aria-modal="true"], [role="menu"]');
}

// onOpenFile은 실패하면 안내 문구를 돌려준다. 그때 지금 작품은 그대로다.
type Props = { value: VideoSession; builtins: Builtins | null; initialNote?: string; initiallySaved?: boolean; onHome: () => void; onNew: () => void; onOpenFile: (file: File) => Promise<string | null> };

export function VideoEditor({ value, builtins, initialNote, initiallySaved, onHome, onNew, onOpenFile }: Props) {
  const { store } = value;
  const readOnly = value.lock.readOnly;
  const project = useSyncExternalStore(store.subscribe, store.getProject);
  const [title, setTitle] = useState(project.title);
  const [status, setStatus] = useState(initialNote ?? '');
  const [saveState, setSaveState] = useState<SaveState>(() => initiallySaved || isUntouchedVideo(store.getProject()) ? 'saved' : 'dirty');
  const [tool, setTool] = useState<VideoToolId | null>(() => !readOnly && window.innerWidth >= PANEL_MIN_WINDOW ? 'video' : null);
  const [fileMenu, setFileMenu] = useState<MenuAnchor | null>(null);
  const [selectedClip, setSelectedClipState] = useState<string | null>(null);
  const [selectedOverlay, setSelectedOverlayState] = useState<string | null>(null);
  const [overlayPreview, setOverlayPreview] = useState<Overlay | null>(null);
  const [edit, setEdit] = useState<CaptionEdit | null>(null);
  const editRef = useRef<CaptionEdit | null>(null);
  editRef.current = edit;
  const editor = useRef<TextEditorHandle>(null);
  const editSession = useRef(0);
  const afterComposition = useRef<(() => void) | null>(null);
  const [stageScale, setStageScale] = useState(0.5);
  const stage = useRef<HTMLDivElement>(null);
  // 조각과 자막·밈은 하나만 고른다.
  const setSelectedClip = useCallback((id: string | null) => { setSelectedClipState(id); if (id) setSelectedOverlayState(null); }, []);
  const setSelectedOverlay = useCallback((id: string | null) => { setSelectedOverlayState(id); if (id) setSelectedClipState(null); }, []);
  const [pending, setPending] = useState<{ next: () => void } | null>(null);
  const [confirmSave, setConfirmSave] = useState<{ bytes: number } | null>(null);
  const [exporting, setExporting] = useState<Exporting | null>(null);
  const [exported, setExported] = useState<Exported | null>(null);
  const exportingRef = useRef<Exporting | null>(null);
  exportingRef.current = exporting;
  // 작품을 떠나면 만들던 파일도 멈춘다.
  useEffect(() => () => exportingRef.current?.controller.abort(), []);
  const [player, setPlayer] = useState<PlayerState>({ playing: false, timeMs: 0 });
  // 타임라인 배율(초당 픽셀). null이면 작품 전체가 띠에 들어가게 맞춘다(범위·눈금은 timelineScale.ts).
  const [zoom, setZoom] = useState<number | null>(null);
  const [timelineWidth, setTimelineWidth] = useState(800);
  const timelineBox = useRef<HTMLDivElement>(null);
  const [importing, setImporting] = useState<Importing | null>(null);
  const [free, setFree] = useState<number | null>(null);
  const [thumbs, setThumbs] = useState<Map<string, Blob | null>>(new Map());
  const autosave = useRef<Autosave | null>(null);
  const openInput = useRef<HTMLInputElement>(null);
  const importInput = useRef<HTMLInputElement>(null);
  const soundInput = useRef<HTMLInputElement>(null);
  // 이 컴퓨터의 "내 효과음" 보관함(soundLibrary.ts). null: 읽는 중이거나 읽지 못함.
  const [soundLibrary, setSoundLibrary] = useState<LibrarySound[] | null>(null);
  const reloadSoundLibrary = useCallback(() => listLibrarySounds().then(setSoundLibrary, () => setSoundLibrary([])), []);
  useEffect(() => { void reloadSoundLibrary(); }, [reloadSoundLibrary]);
  // 내 밈 보관함(이 컴퓨터, memeLibrary.ts). null이면 읽지 못했다. memeBusy: 그림을 받는 중에는 다음 그림을 받지 않는다.
  const [library, setLibrary] = useState<LibraryMeme[] | null>([]);
  const [memeBusyState, setMemeBusyState] = useState(false);
  const memeBusy = useRef(false);
  const memeInput = useRef<HTMLInputElement>(null);
  const importMemeFilesRef = useRef<(files: readonly Blob[]) => Promise<void>>(async () => undefined);
  const [searchNotice, setSearchNotice] = useState<string | null>(null);
  const refreshLibrary = useCallback(() => listLibrary().then(setLibrary, () => setLibrary(null)), []);
  useEffect(() => { void refreshLibrary(); }, [refreshLibrary]);
  // Ctrl+V로 그림을 붙여넣으면 내 밈에 넣는다. 글씨 칸·창·메뉴에서는 원래 붙여넣기를 둔다. 그림이 없으면 아무것도 막지 않는다.
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      if (pasteIsForText(event)) return;
      const images = [...(event.clipboardData?.items ?? [])].filter(item => item.kind === 'file' && item.type.startsWith('image/')).map(item => item.getAsFile()).filter((file): file is File => !!file);
      if (!images.length) return;
      event.preventDefault();
      void importMemeFilesRef.current(images);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);
  const canvas = useRef<HTMLCanvasElement>(null);
  const preview = useRef<PreviewPlayer | null>(null);
  useEffect(() => { setTitle(project.title); }, [project.title]);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setTimelineWidth(entry.contentRect.width));
    observer.observe(timelineBox.current!);
    return () => observer.disconnect();
  }, []);

  // 미리보기 재생기. 문서가 바뀌면 알려 준다(재생 중이면 멈춘다).
  useEffect(() => {
    const instance = new PreviewPlayer(canvas.current!, store.getProject(), setPlayer);
    preview.current = instance;
    if (import.meta.env.DEV) Object.assign(window, { __canvacraftVideo: { store, player: instance } });
    return () => { instance.destroy(); preview.current = null; };
  }, [store]);
  useEffect(() => { preview.current?.setProject(project); }, [project]);
  // 미리보기 배율: 화면에 보이는 크기 / 논리 크기.
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setStageScale(entry.contentRect.width / CANVAS[store.getProject().orientation].width));
    observer.observe(stage.current!);
    return () => observer.disconnect();
  }, [store, project.orientation]);
  // 자막·밈 그리기. 끄는 중인 요소는 preview 값으로, 입력 중인 자막은 입력 칸이 보여 주므로 그리지 않는다.
  const paintState = useRef<{ overlays: readonly Overlay[]; hidden: string | null; drawn?: { t: number; ids: string[] } }>({ overlays: [], hidden: null });
  paintState.current = { ...paintState.current, overlays: overlayPreview ? project.overlays.map(item => item.id === overlayPreview.id ? overlayPreview : item) : project.overlays, hidden: edit?.overlayId ?? null };
  // 밈 그림(스티커 프레임·밈 영상)과 효과음·배경음악(재생할 때 Web Audio로 같은 시계에 맞춘다).
  const memes = useRef<MemePreview | null>(null);
  const sounds = useRef(new Map<string, AudioBuffer | null>());
  useEffect(() => {
    const instance = new MemePreview(() => { if (!preview.current?.state.playing) preview.current?.redraw(); });
    memes.current = instance;
    return () => { instance.destroy(); memes.current = null; };
  }, []);
  // 내장 밈과 이 작품의 사용자 밈(memeManifest). 사용자 밈을 넣거나 지우면 목록이 바뀐다.
  useEffect(() => { memes.current?.setItems(memeSources(builtins?.memes ?? [], project.memeManifest ?? [])); preview.current?.redraw(); }, [builtins, project.memeManifest]);
  useEffect(() => { if (!player.playing) memes.current?.pauseAll(); }, [player.playing]);
  // 쓰는 소리만 풀어 둔다(배경음악 + 효과음 요소 + 소리 켠 밈의 효과음).
  useEffect(() => {
    if (!builtins) return;
    const wanted = new Set<string>();
    if (project.audio.musicId) wanted.add(project.audio.musicId);
    for (const overlay of project.overlays) {
      if (overlay.type === 'sound') wanted.add(overlay.soundId);
      if (overlay.type === 'meme' && overlay.soundOn) { const soundId = builtins.memes.find(item => item.id === overlay.memeId)?.soundId; if (soundId) wanted.add(soundId); }
    }
    for (const id of wanted) {
      if (sounds.current.has(id)) continue;
      // 사용자 소리(64자리 hex)는 저장소에서, 내장 소리는 앱 파일에서 받는다.
      const item = HEX_ID.test(id) ? null : [...builtins.sfx, ...builtins.music].find(sound => sound.id === id);
      if (!HEX_ID.test(id) && !item) continue;
      sounds.current.set(id, null);
      void (item ? builtinBlob('sounds', item) : readSound(id)).then(blob => blob && preview.current ? blob.arrayBuffer().then(bytes => preview.current!.decodeAudio(bytes)) : null)
        .then(buffer => { if (buffer) sounds.current.set(id, buffer); else sounds.current.delete(id); }, () => sounds.current.delete(id));
    }
  }, [builtins, project.audio.musicId, project.overlays]);
  useEffect(() => {
    preview.current?.setSoundPlan(() => {
      const current = store.getProject();
      const music = current.audio.musicId ? sounds.current.get(current.audio.musicId) : null;
      // 효과음 요소는 × volume, 소리 켠 밈의 효과음은 × 1(계약 §8 소리 섞기, 내보내기와 같은 규칙).
      const effects = current.overlays.flatMap(overlay => {
        const soundId = overlay.type === 'sound' ? overlay.soundId : overlay.type === 'meme' && overlay.soundOn ? builtins?.memes.find(item => item.id === overlay.memeId)?.soundId : null;
        const buffer = soundId ? sounds.current.get(soundId) : null;
        return buffer ? [{ atMs: overlay.startMs, buffer, volume: overlay.type === 'sound' ? overlay.volume : 1 }] : [];
      });
      return { music: music ? { buffer: music, volume: current.audio.musicVolume } : null, effects };
    });
  }, [store, builtins]);
  useEffect(() => {
    const assets: ComposeAssets = {
      caption: overlay => overlay.type === 'caption' ? cachedCaption(overlay, 1) : null,
      meme: (overlay, elapsed) => memes.current?.frame(overlay, elapsed, !!preview.current?.state.playing) ?? null,
    };
    preview.current?.setPainter((ctx, t) => {
      paintState.current.drawn = { t, ids: drawOverlays(ctx, paintState.current.overlays, t, assets, 1, paintState.current.hidden) };
      memes.current?.settle(new Set(paintState.current.overlays.filter(item => item.type === 'meme' && item.memeKind === 'clip' && isVisible(item, t)).map(item => item.id)));
    });
    if (import.meta.env.DEV) Object.assign(window, { __canvacraftVideo: { ...(window as unknown as { __canvacraftVideo: object }).__canvacraftVideo, drawn: () => paintState.current.drawn } });
  }, [store]);
  useEffect(() => { if (!player.playing) preview.current?.redraw(); }, [project.overlays, overlayPreview, edit?.overlayId, player.playing]);
  useEffect(() => { if (tool === 'video') void freeBytes().then(setFree); }, [tool, project.mediaManifest]);

  const seek = useCallback((ms: number) => { void preview.current?.seek(ms); }, []);
  // fromHistory: 되돌리기·다시 하기의 결과. 그때만 재생 막대를 focus 조각의 시작으로 옮긴다(계약 §4).
  // 자르기·다듬기 같은 일반 명령은 조각만 선택하고 재생 막대는 그대로 둔다.
  const report = useCallback((result: VideoDispatchResult, fromHistory = false) => {
    if (!result.ok) { setStatus(result.message); return; }
    if (!result.changed) return;
    const focus = result.focus;
    if (focus?.kind === 'clip') {
      setSelectedClip(focus.id);
      const current = store.getProject(); const index = current.clips.findIndex(clip => clip.id === focus.id);
      if (fromHistory && index >= 0) seek(clipStarts(current.clips)[index]);
    } else if (focus?.kind === 'overlay') {
      setSelectedOverlay(focus.id);
      const overlay = store.getProject().overlays.find(item => item.id === focus.id);
      if (fromHistory && overlay) seek(overlay.startMs);
    } else { setSelectedClipState(null); setSelectedOverlayState(null); }
    setStatus(result.adjustedOverlays ? `자막·밈 ${result.adjustedOverlays}개가 영상과 함께 바뀌었어요.` : '');
  }, [store, seek, setSelectedClip, setSelectedOverlay]);
  const run = useCallback((command: VideoCommand) => { const current = store.getProject(); const result = store.dispatch(current.id, current.revision, command); report(result); return result; }, [store, report]);
  const undo = useCallback(() => report(store.undo(), true), [store, report]);
  const redo = useCallback(() => report(store.redo(), true), [store, report]);
  // byKeyboard: 마지막으로 Tab으로 초점을 옮겼는지(마우스를 누르면 풀린다). spaceHandled: 스페이스를 재생에 썼으니 뗄 때의 기본 동작도 막는다.
  const byKeyboard = useRef(false), spaceHandled = useRef(false);
  const togglePlay = useCallback(() => { const instance = preview.current; if (!instance) return; if (instance.state.playing) instance.pause(); else void instance.play(); }, []);
  // 한 장면씩 옮기기(2026-12-05): 재생 중이면 멈추고, 지금 프레임에서 frames개만큼 옮긴다(1초는 fps개). 프레임 시각은 계약 §3의 식을 따른다.
  const stepBy = useCallback((frames: number) => {
    const instance = preview.current; if (!instance) return;
    const current = store.getProject(); const length = totalMs(current.clips);
    if (!length) return;
    if (instance.state.playing) instance.pause();
    void instance.seek(stepFrame(instance.state.timeMs, frames, current.fps, length));
  }, [store]);

  // 자막 입력을 문서에 확정한다. 새 자막은 내용이 있을 때만 addCaption, 기존 자막은 updateCaption(비우면 삭제, 계약 §3).
  const commitEdit = useCallback(() => {
    const current = editRef.current;
    if (!current || !editor.current) return;
    const text = editor.current.value();
    editRef.current = null; setEdit(null);
    const blank = text.trim().length === 0;
    const { draft } = current;
    if (current.overlayId === null) {
      if (blank) return;
      const result = run({ type: 'addCaption', text, x: draft.x, y: draft.y, width: draft.width, startMs: draft.startMs, durationMs: draft.durationMs, fontId: draft.fontId, fontSize: draft.fontSize, bold: draft.bold, color: draft.color, align: draft.align, lineHeight: draft.lineHeight, backdrop: draft.backdrop });
      if (result.ok) { setSelectedOverlay(store.getProject().overlays.at(-1)!.id); if (current.note) setStatus(current.note); }
    } else {
      run({ type: 'updateCaption', overlayId: current.overlayId, text, width: draft.width, fontId: draft.fontId, fontSize: draft.fontSize, bold: draft.bold, color: draft.color, align: draft.align, backdrop: draft.backdrop });
    }
    const size = CANVAS[store.getProject().orientation];
    if (!blank && draft.y + layoutText({ ...draft, text }).height > size.height) setStatus('자막이 화면 아래로 넘쳤어요. 크기를 줄이거나 상자를 넓혀 보세요.');
  }, [run, store, setSelectedOverlay]);
  // 입력 중이면 끝낸 뒤 다음 일을 한다. 한글 조합 중에는 조합이 끝나기를 기다린다(슬라이드 계약 §4).
  const flushEdit = useCallback((then?: () => void) => {
    if (!editRef.current) { then?.(); return; }
    if (editor.current?.isComposing()) {
      afterComposition.current = () => { commitEdit(); then?.(); };
      editor.current.blur();
      setTimeout(() => { const pendingAction = afterComposition.current; afterComposition.current = null; pendingAction?.(); }, 300);
      return;
    }
    commitEdit(); then?.();
  }, [commitEdit]);
  const onCompositionFinished = useCallback(() => { const pendingAction = afterComposition.current; afterComposition.current = null; pendingAction?.(); }, []);

  // 새 자막: 재생 막대 시각에서 3초 보이게 시작한다. 영상 끝을 넘으면 먼저 줄이고, 1초도 안 남으면 끝에서 1초 앞으로 옮긴다(계약 §3).
  function addCaptionDraft(preset: CaptionPreset) {
    flushEdit(() => {
      const current = store.getProject(); const length = totalMs(current.clips);
      if (!length) { setStatus('영상을 먼저 넣어 주세요.'); return; }
      if (length < VIDEO_LIMITS.overlayMinMs) { setStatus('영상이 1초보다 짧아서 자막을 넣을 수 없어요.'); return; }
      preview.current?.pause();
      let startMs = Math.floor(Math.min(preview.current?.state.timeMs ?? 0, length - 1));
      let note = '';
      if (length - startMs < VIDEO_LIMITS.overlayMinMs) { startMs = length - VIDEO_LIMITS.overlayMinMs; note = '영상 끝이라 조금 앞에서 시작하게 했어요.'; }
      const durationMs = Math.min(DEFAULT_OVERLAY_MS, length - startMs);
      if (durationMs < DEFAULT_OVERLAY_MS && !note) note = '영상 끝까지만 보이도록 줄였어요.';
      const place = preset[current.orientation];
      let y: number = CAPTION_Y[current.orientation];
      while (current.overlays.some(item => item.type === 'caption' && item.y === y && item.x === place.x && isVisible(item, startMs))) y -= 80;
      const draft: CaptionOverlay = { id: DRAFT_ID, type: 'caption', startMs, durationMs, x: place.x, y, width: place.width, text: '', fontId: 'sans-ko', fontSize: preset.fontSize, bold: true, color: '#FFFFFF', align: 'center', lineHeight: 1.3, backdrop: preset.backdrop };
      if (startMs !== Math.floor(preview.current?.state.timeMs ?? 0)) seek(startMs);
      setSelectedOverlayState(null); setSelectedClipState(null);
      setEdit({ overlayId: null, draft, initialText: '', session: ++editSession.current, note });
      setStatus(note);
    });
  }
  function startCaptionEdit(caption: CaptionOverlay) {
    if (readOnly) return;
    preview.current?.pause();
    setSelectedOverlay(caption.id);
    setEdit({ overlayId: caption.id, draft: caption, initialText: caption.text, session: ++editSession.current });
  }
  // 밈 넣기: 누르면 가운데, 끌어다 놓으면 놓은 곳(계약 §3 새 밈 기본값). 스티커는 폭 320(더 작으면 원래 크기), 밈 영상은 가로 480·세로 360.
  // 내 밈(사용자 밈)은 긴 변을 320으로 맞추고(작은 그림도 키운다) 소리가 없다. userMeme을 같은 명령으로 넘겨 작품에 등록한다.
  // 보이는 시간은 밈 길이를 1초 단위로 올린 값(최소 3초)이고, 영상 끝을 넘으면 먼저 줄인다.
  // 명령 결과를 돌려준다. 자막 입력의 한글 조합이 끝나기를 기다리느라 나중에 넣으면 undefined다.
  function addMeme(item: MemeChoice, at?: Point): VideoDispatchResult | undefined {
    let outcome: VideoDispatchResult | undefined;
    flushEdit(() => {
      const current = store.getProject(); const length = totalMs(current.clips);
      if (!length) { setStatus('영상을 먼저 넣어 주세요.'); return; }
      if (length < VIDEO_LIMITS.overlayMinMs) { setStatus('영상이 1초보다 짧아서 밈을 넣을 수 없어요.'); return; }
      const canvasSize = CANVAS[current.orientation];
      const width = item.userMeme ? Math.round((item.width >= item.height ? 320 : (320 * item.width) / item.height) * 100) / 100
        : item.kind === 'sticker' ? Math.min(320, item.width) : current.orientation === 'landscape' ? 480 : 360;
      const height = Math.round((width * item.height / item.width) * 100) / 100;
      const box = at ? centeredAt({ width, height }, at, canvasSize) : { x: Math.round((canvasSize.width - width) / 2), y: Math.round((canvasSize.height - height) / 2), width, height };
      // 같은 자리에 연달아 넣어도 겹쳐 가려지지 않게 조금씩 옮긴다(슬라이드 그림과 같은 규칙). 화면 밖으로는 밀지 않는다.
      while (!at && current.overlays.some(item => item.type === 'meme' && item.x === box.x && item.y === box.y) && box.x + width + 20 <= canvasSize.width && box.y + height + 20 <= canvasSize.height) { box.x += 20; box.y += 20; }
      let startMs = Math.floor(Math.min(preview.current?.state.timeMs ?? 0, length - 1)), note = '';
      if (length - startMs < VIDEO_LIMITS.overlayMinMs) { startMs = length - VIDEO_LIMITS.overlayMinMs; note = '영상 끝이라 조금 앞에서 시작하게 했어요.'; }
      const wanted = Math.max(DEFAULT_OVERLAY_MS, Math.ceil(item.durationMs / 1000) * 1000);
      const durationMs = Math.min(wanted, length - startMs, VIDEO_LIMITS.overlayMaxMs);
      if (durationMs < wanted && !note) note = '영상 끝까지만 보이도록 줄였어요.';
      const result = run({ type: 'addMeme', memeId: item.id, memeKind: item.kind, x: box.x, y: box.y, width, height, startMs, durationMs, soundOn: !item.userMeme, ...(item.userMeme ? { userMeme: item.userMeme } : {}) });
      if (result.ok) { setSelectedOverlay(store.getProject().overlays.at(-1)!.id); if (note) setStatus(note); }
      outcome = result;
    });
    return outcome;
  }
  function dropOnStage(event: React.DragEvent) {
    const id = event.dataTransfer.getData(MEME_DRAG_TYPE);
    const mine = library?.find(row => row.id === id)?.meme;
    const item: MemeChoice | undefined = builtins?.memes.find(meme => meme.id === id) ?? (mine && { ...mine, userMeme: mine });
    if (!item || !stage.current) return false;
    addMeme(item, toLogical(event.clientX, event.clientY, stage.current.getBoundingClientRect(), stageScale));
    return true;
  }

  // 내 밈 넣기(붙여넣기·그림 가져오기·끌어놓기가 같은 길, docs/VIDEO_USER_MEME_REVIEW.md 조건 09). 그림을 하나씩 검사·저장해 내 밈 보관함에 넣고,
  // 영상이 있으면 지금 재생 위치의 화면 가운데에도 놓는다. 읽기 전용이면 보관함에만 넣는다.
  async function importMemeFiles(files: readonly Blob[]) {
    if (memeBusy.current || !files.length) return;
    memeBusy.current = true; setMemeBusyState(true);
    let added = 0, placed = 0, note = '', problem = '', notPlaced = '';
    try {
      for (const [index, file] of files.entries()) {
        const result = await importUserMeme(file);
        if (!result.ok) { problem = files.length > 1 ? `${index + 1}번째 그림: ${result.message}` : result.message; continue; }
        added++; if (result.note) note = result.note;
        await refreshLibrary();
        if (!readOnly && totalMs(store.getProject().clips) >= VIDEO_LIMITS.overlayMinMs) {
          const outcome = addMeme({ ...result.meme, userMeme: result.meme });
          // 화면에 놓지 못하면(예: 같은 때 스티커 4개) 그 까닭을 알린다. 그림은 내 밈에 남는다.
          if (outcome && !outcome.ok) { notPlaced = outcome.message; continue; }
          placed++;
        }
      }
    } finally { memeBusy.current = false; setMemeBusyState(false); }
    if (notPlaced) { setStatus(`내 밈에 넣었지만 화면에 놓지 못했어요. ${notPlaced}`); return; }
    if (!added) setStatus(problem);
    else if (placed) setStatus([note, problem].filter(Boolean).join(' ') || (placed > 1 ? `내 밈 ${placed}개를 화면에 놓았어요.` : '내 밈을 화면에 놓았어요.'));
    else setStatus([readOnly ? '내 밈에 넣었어요.' : '내 밈에 넣었어요. 영상을 넣으면 화면에 놓을 수 있어요.', note, problem].filter(Boolean).join(' '));
  }
  importMemeFilesRef.current = importMemeFiles;
  // 붙여넣기 단추: 클립보드 읽기 권한을 브라우저가 한 번 묻는다. 기본 길은 권한을 묻지 않는 Ctrl+V다.
  async function pasteFromClipboard() {
    const blobs: Blob[] = [];
    try {
      for (const item of await navigator.clipboard.read()) { const type = item.types.find(value => value.startsWith('image/')); if (type) blobs.push(await item.getType(type)); }
    } catch { setStatus('붙여넣기를 할 수 없었어요. 키보드의 Ctrl+V를 눌러 보세요.'); return; }
    if (!blobs.length) { setStatus('복사한 그림이 없어요. 인터넷에서 찾은 그림을 오른쪽 단추로 눌러 \'이미지 복사\'를 해 주세요.'); return; }
    await importMemeFiles(blobs);
  }
  async function removeMine(id: string) {
    try { await removeFromLibrary(id); } catch { setStatus('내 밈에서 지우지 못했어요.'); return; }
    await refreshLibrary();
    setStatus(store.getProject().memeManifest?.some(meme => meme.id === id) ? '내 밈에서 지웠어요. 이 작품에 넣은 그림은 그대로 남아요.' : '내 밈에서 지웠어요.');
  }
  // 인터넷에서 찾기(조건 10·12): 정해진 검색 주소에 검색어만 붙여 새 탭으로 연다. 앱 페이지는 아무것도 보내지 않는다.
  // 처음 한 번은 안내 창을 보이고, 그 창의 단추를 누를 때 연다(누른 순간에 열어야 브라우저가 팝업으로 막지 않는다).
  function requestSearch(query: string) {
    const words = query.trim().replace(/\s+/g, ' ').slice(0, SEARCH_MAX);
    if (!words) { setStatus('찾을 말을 써 주세요.'); return; }
    if (!navigator.onLine) { setStatus('인터넷이 연결되어 있어야 찾을 수 있어요.'); return; }
    if (!searchNoticed()) { setSearchNotice(words); return; }
    openSearch(words);
  }
  function openSearch(words: string) {
    window.open(memeSearchUrl(words), '_blank', 'noopener,noreferrer');
    setStatus('검색 사이트를 새 탭으로 열었어요. 그림을 복사해 와서 Ctrl+V를 눌러요.');
  }
  const changeAudio = (patch: Partial<AudioSettings>) => run({ type: 'setAudio', ...patch });
  // 효과음 넣기: 재생 막대 위치에 소리 길이로 넣는다(계약 §3 효과음). 작품 끝을 넘으면 끝에서 잘려 난다.
  // 재생 막대는 그대로 두어 같은 자리에 이어서 넣거나 조금 옮겨 또 넣을 수 있다.
  function addSound(item: SoundItem) {
    flushEdit(() => {
      const length = totalMs(store.getProject().clips);
      if (!length) { setStatus('영상을 먼저 넣어 주세요.'); return; }
      preview.current?.pause();
      const startMs = Math.floor(Math.min(preview.current?.state.timeMs ?? 0, length - 1));
      run({ type: 'addSound', soundId: item.id, startMs, volume: 1 });
    });
  }
  const { listen, listenUser } = useListen();
  const soundItem = (soundId: string) => builtins?.sfx.find(item => item.id === soundId);
  // 효과음 이름: 내장 목록 → 내 효과음 보관함 → (다른 컴퓨터에서 연 작품의 소리처럼 보관함에 없으면) '내 소리'.
  const soundLabel = (soundId: string) => soundItem(soundId)?.label ?? soundLibrary?.find(item => item.id === soundId)?.name ?? (HEX_ID.test(soundId) ? '내 소리' : soundId);
  // 내 효과음을 재생 막대 위치에 넣는다. 소리 정보를 함께 넘겨 작품 문서에 등록한다(계약 §4 addSound).
  function addLibrarySoundToWork(item: LibrarySound) {
    flushEdit(() => {
      const length = totalMs(store.getProject().clips);
      if (!length) { setStatus('영상을 먼저 넣어 주세요.'); return; }
      preview.current?.pause();
      const startMs = Math.floor(Math.min(preview.current?.state.timeMs ?? 0, length - 1));
      run({ type: 'addSound', soundId: item.id, startMs, volume: 1, userSound: { id: item.id, byteLength: item.byteLength, durationMs: item.durationMs, channels: item.channels } });
    });
  }
  // 목소리 녹음(2026-12-05). 재생 막대 자리부터 영상을 소리 없이 재생하는 동안 마이크 소리를 녹음한다.
  // 멈추거나 재생이 멈추거나 14.5초가 되면 끝낸다(효과음 한도 15초). 녹음은 소리 가져오기(앞뒤 무음 자르기)를 거쳐 내 효과음이 되고,
  // 앞에서 잘라 낸 무음만큼 뒤, 곧 말을 시작한 자리에 넣는다. 녹음 파일은 이 컴퓨터에만 남는다.
  const recorder = useRef<{ media: MediaRecorder; stream: MediaStream; startMs: number; timer: number; chunks: Blob[] } | null>(null);
  const [recordingSec, setRecordingSec] = useState<number | null>(null);
  async function startRecording() {
    if (recorder.current || readOnly) return;
    const length = totalMs(store.getProject().clips);
    if (!length) { setStatus('영상을 먼저 넣어 주세요.'); return; }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') { setStatus('이 브라우저에서는 녹음할 수 없어요. Chrome이나 Edge를 써 주세요.'); return; }
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
    catch { setStatus('마이크를 쓸 수 없어요. 마이크가 연결돼 있는지, 주소창 옆에서 마이크를 허용했는지 확인해 주세요.'); return; }
    if (recorder.current) { stream.getTracks().forEach(track => track.stop()); return; }
    const player = preview.current;
    player?.pause();
    // 재생 막대가 끝에 있으면 재생이 처음부터 다시 시작하므로 녹음 자리도 처음으로 잡는다.
    const at = player?.state.timeMs ?? 0;
    const startMs = at >= length - 1 ? 0 : Math.floor(at);
    if (startMs === 0 && at > 0) await player?.seek(0);
    const media = new MediaRecorder(stream); const chunks: Blob[] = [];
    media.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
    media.start();
    player?.setSilent(true);
    void player?.play();
    const began = performance.now();
    const timer = window.setInterval(() => {
      const elapsed = performance.now() - began;
      setRecordingSec(Math.floor(elapsed / 1000));
      // 작품 끝까지 재생했거나 재생을 멈췄으면 녹음도 끝낸다(재생 시작을 기다리는 처음 0.5초는 빼고 본다).
      if (elapsed >= RECORD_MAX_MS || (elapsed > 500 && !preview.current?.state.playing)) stopRecordingRef.current(false);
    }, 200);
    recorder.current = { media, stream, startMs, timer, chunks };
    setRecordingSec(0);
    setStatus('녹음하고 있어요. 다 말했으면 녹음 멈추기를 눌러 주세요.');
  }
  // discard: 화면을 떠날 때처럼 녹음을 버린다.
  function stopRecording(discard: boolean) {
    const current = recorder.current;
    if (!current) return;
    recorder.current = null; window.clearInterval(current.timer); setRecordingSec(null);
    preview.current?.pause(); preview.current?.setSilent(false);
    current.media.onstop = discard ? null : () => void saveRecording(new Blob(current.chunks, { type: current.media.mimeType }), current.startMs);
    current.media.stop();
    current.stream.getTracks().forEach(track => track.stop());
  }
  const stopRecordingRef = useRef(stopRecording);
  stopRecordingRef.current = stopRecording;
  useEffect(() => () => stopRecordingRef.current(true), []);
  async function saveRecording(blob: Blob, startMs: number) {
    setStatus('녹음한 소리를 넣고 있어요…');
    const result = await importSound(blob);
    if (!result.ok) { setStatus(result.code === 'ASSET_INVALID' ? '목소리가 녹음되지 않았어요. 마이크를 확인하고 다시 녹음해 주세요.' : result.message); return; }
    const item = await addLibrarySound(result.sound).catch(() => null);
    await reloadSoundLibrary();
    if (!item) { setStatus('녹음한 소리를 넣지 못했어요.'); return; }
    const length = totalMs(store.getProject().clips);
    if (readOnly || !length) { setStatus('내 효과음에 넣었어요.'); return; }
    const at = Math.floor(Math.min(startMs + result.leadMs, length - 1));
    const done = run({ type: 'addSound', soundId: item.id, startMs: at, volume: 1, userSound: { id: item.id, byteLength: item.byteLength, durationMs: item.durationMs, channels: item.channels } });
    if (!done.ok) return;
    // 녹음을 시작한 자리로 돌아가 바로 들어 볼 수 있게 한다.
    seek(startMs);
    setStatus(`녹음한 소리를 넣었어요(${item.name}). 재생해서 들어 보세요.`);
  }
  // 소리 파일 하나를 가져와 보관함에 넣고, 편집할 수 있고 영상이 있으면 재생 막대 위치에 넣는다.
  async function importSoundFile(file: File, label: string): Promise<boolean> {
    const result = await importSound(file);
    if (!result.ok) { setStatus(label + result.message); return false; }
    const item = await addLibrarySound(result.sound).catch(() => null);
    await reloadSoundLibrary();
    const length = totalMs(store.getProject().clips);
    if (readOnly || !length || !item) { setStatus(item ? '내 효과음에 넣었어요. 영상을 넣은 뒤 카드를 눌러 넣어 주세요.' : '소리를 넣지 못했어요.'); return !!item; }
    addLibrarySoundToWork(item);
    return true;
  }
  // 인터넷에서 효과음 찾기(효과음 3단계). 인터넷이 없으면 알리고, 처음이면 안내 창을 먼저 띄운다(안내 창의 '열기'가 새 탭을 연다).
  // 새 탭은 누르기 처리 안에서 바로 연다(await 뒤에 열면 팝업으로 막힌다).
  const [searchAsk, setSearchAsk] = useState<string | null>(null);
  const SEARCH_HINT = "새 창에서 마음에 드는 소리를 내려받은 다음, 이 화면에 끌어다 놓거나 '파일에서 가져오기'로 넣어 주세요.";
  function searchSounds(query: string) {
    if (!navigator.onLine) { setStatus('인터넷이 연결되어 있어야 찾을 수 있어요.'); return; }
    if (!soundSearchNoticeSeen()) { setSearchAsk(query); return; }
    openSoundSearch(query);
    setStatus(SEARCH_HINT);
  }
  async function removeSoundFromLibrary(item: LibrarySound) {
    await removeLibrarySound(item.id).catch(() => undefined);
    await reloadSoundLibrary();
    setStatus(`${item.name}을(를) 내 효과음에서 뺐어요. 이미 넣은 작품의 소리는 그대로예요.`);
  }

  // 입력 중에는 초안에만 적용해 확정할 때 취소 한 번으로 묶는다. 입력 중이 아니면 바로 명령을 보낸다.
  const applyCaptionStyle = useCallback((patch: TextStylePatch & { backdrop?: Backdrop }) => {
    const current = editRef.current;
    if (current) { const next = { ...current, draft: { ...current.draft, ...patch } }; editRef.current = next; setEdit(next); return; }
    if (selectedOverlay) run({ type: 'updateCaption', overlayId: selectedOverlay, ...patch });
  }, [run, selectedOverlay]);

  // 파일 선택·끌어놓기가 모두 이 경로를 쓴다. 하나씩 넣고, 실패한 파일은 작품을 건드리지 않는다.
  // 앞부분 바이트로 나눈다: WAV·MP3·OGG·FLAC은 소리, MP4·MOV·WebM은 영상(영상 트랙 없이 소리만 들었으면 소리로 다시 넣는다), 그 밖은 안내만 한다.
  async function importFiles(files: readonly File[]) {
    if (readOnly || importing || !files.length) return;
    const controller = new AbortController();
    let added = 0, soundsAdded = 0, otherShape = false;
    for (const [index, file] of files.entries()) {
      if (controller.signal.aborted) break;
      const label = files.length > 1 ? `${index + 1}번째 파일: ` : '';
      setImporting({ done: 0, total: file.size, index, count: files.length, controller });
      const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
      if (sniffAudio(head)) { if (await importSoundFile(file, label)) soundsAdded++; continue; }
      if (!sniffContainer(head)) { setStatus(label + '영상이나 소리 파일이 아니에요.'); continue; }
      const result = await importMedia(file, { signal: controller.signal, lengthLimit: readLengthLimit(), onProgress: (done, total) => setImporting({ done, total, index, count: files.length, controller }) });
      if (!result.ok) {
        if ('audioOnly' in result && result.audioOnly) { if (await importSoundFile(file, label)) soundsAdded++; continue; }
        setStatus(label + result.message); continue;
      }
      setThumbs(current => new Map(current).set(result.media.id, result.thumbnail));
      const outcome = run({ type: 'addClip', media: result.media });
      if (outcome.ok) { added++; if (!sameShape(result.media, CANVAS[store.getProject().orientation])) otherShape = true; }
    }
    setImporting(null);
    // 작품과 모양이 다른 영상(쇼츠에 가로 영상 등)은 작게 보인다. 꽉 채우기를 알려 준다(자동으로 켜지는 않는다: 켜면 앞 버전에서 열리지 않는 작품이 된다).
    const shapeHint = otherShape ? " 영상이 작게 보이면 아래에서 조각을 누르고 '꽉 채우기'를 눌러 보세요." : '';
    if (added) { setStatus((added > 1 ? `영상 ${added}개를 넣었어요.` : '영상을 넣었어요.') + shapeHint); seek(totalMs(store.getProject().clips) - clipLength(store.getProject().clips.at(-1)!)); }
    else if (soundsAdded && totalMs(store.getProject().clips)) setStatus(soundsAdded > 1 ? `효과음 ${soundsAdded}개를 넣었어요.` : '효과음을 넣었어요.');
    void freeBytes().then(setFree);
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Tab') byKeyboard.current = true;
      if (event.key === ' ' && !event.ctrlKey && !event.metaKey && !event.altKey && spaceTogglesPlay(event, byKeyboard.current)) {
        // 기본 동작(초점이 있는 단추 누르기, 목록 열기, 화면 내리기)을 막는다. 단추는 키를 뗄 때 눌리는 브라우저가 있어 keyup도 막는다.
        event.preventDefault(); spaceHandled.current = true;
        if (!event.repeat) togglePlay();
        return;
      }
      if (isTyping(event)) return;
      const key = event.key.toLowerCase();
      if (event.ctrlKey || event.metaKey) {
        if (key === 'z' && !event.shiftKey) { event.preventDefault(); undo(); }
        if (key === 'y' || (key === 'z' && event.shiftKey)) { event.preventDefault(); redo(); }
        return;
      }
      // ←/→: 한 장면씩, Shift와 함께는 1초씩 옮긴다. 창·메뉴가 떠 있으면 그쪽의 방향키를 둔다.
      if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight') && !event.altKey && !document.querySelector('[aria-modal="true"], [role="menu"]')) {
        event.preventDefault();
        const direction = event.key === 'ArrowLeft' ? -1 : 1;
        stepBy(direction * (event.shiftKey ? store.getProject().fps : 1));
        return;
      }
      if ((event.key === 'Delete' || event.key === 'Backspace') && !readOnly) {
        if (selectedClip) { event.preventDefault(); run({ type: 'deleteClip', clipId: selectedClip }); }
        else if (selectedOverlay) { event.preventDefault(); run({ type: 'deleteOverlay', overlayId: selectedOverlay }); }
      }
      // 고른 자막에서 Enter를 누르면 바로 입력을 시작한다.
      if (event.key === 'Enter' && selectedOverlay && (event.target as HTMLElement).tagName !== 'BUTTON') {
        const target = store.getProject().overlays.find(item => item.id === selectedOverlay);
        if (target?.type === 'caption') { event.preventDefault(); startCaptionEdit(target); }
      }
      if (event.key === 'Escape') { setSelectedClipState(null); setSelectedOverlayState(null); }
    };
    const onKeyUp = (event: KeyboardEvent) => { if (event.key === ' ' && spaceHandled.current) { spaceHandled.current = false; event.preventDefault(); } };
    const onPointer = () => { byKeyboard.current = false; };
    window.addEventListener('keydown', onKey); window.addEventListener('keyup', onKeyUp); window.addEventListener('pointerdown', onPointer, true);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('keyup', onKeyUp); window.removeEventListener('pointerdown', onPointer, true); };
  });

  // 자동 저장(슬라이드와 같은 시점 규칙, 영상 계약 §6). 첫 조각의 시작 프레임이 바뀌었을 때만 작품 목록의 미리보기를 다시 만든다.
  useEffect(() => {
    if (readOnly) return;
    let persisted = false;
    let thumbnailKey: string | null = null;
    const saver = createAutosave({
      getRevision: () => store.getProject().revision,
      initiallySaved: !!initiallySaved || isUntouchedVideo(store.getProject()),
      onState: (state, message) => { setSaveState(state); if (message) setStatus(message); },
      save: async () => {
        const snapshot = store.getProject();
        const first = snapshot.clips[0];
        let thumbnail: { blob: Blob; revision: number } | undefined;
        // 작품 목록 그림은 첫 조각의 화면 맞춤(다 보이게·꽉 채우기)을 따른다.
        const fit = first?.fit ?? 'contain';
        const key = first ? `${first.mediaId}:${first.inMs}:${snapshot.orientation}:${fit}` : null;
        if (first && key !== thumbnailKey) {
          const [width, height] = snapshot.orientation === 'landscape' ? [320, 180] : [180, 320];
          const blob = await frameAt(first.mediaId, first.inMs, width, height, fit).catch(() => null);
          if (blob) { thumbnail = { blob, revision: snapshot.revision }; thumbnailKey = key; }
        }
        const result = await saveVideoProject(snapshot, { thumbnail });
        if (result.ok && !persisted) { persisted = true; void requestPersistence(); }
        return result.ok ? result : { ok: false as const, message: result.message };
      },
    });
    autosave.current = saver;
    setSaveState(saver.getState());
    const stop = store.subscribe(() => saver.notifyChange());
    const onHidden = () => { if (document.visibilityState === 'hidden') void saver.flush(); };
    const onLeave = (event: BeforeUnloadEvent) => { if (saver.getState() !== 'saved') event.preventDefault(); };
    document.addEventListener('visibilitychange', onHidden);
    window.addEventListener('beforeunload', onLeave);
    return () => { stop(); saver.dispose(); document.removeEventListener('visibilitychange', onHidden); window.removeEventListener('beforeunload', onLeave); };
  }, [store, readOnly, initiallySaved]);

  // 저장을 마친 뒤 다음 화면으로 간다. 실패하면 내용을 잃지 않도록 먼저 묻는다.
  async function afterSaved(next: () => void) {
    if (editRef.current) { flushEdit(() => void afterSaved(next)); return; }
    preview.current?.pause();
    importing?.controller.abort();
    const saved = readOnly || !autosave.current || isUntouchedVideo(store.getProject()) || await autosave.current.flush();
    if (saved) next(); else setPending({ next });
  }
  // 내보내기: 지금 문서를 스냅숏으로 넘긴다. 끝나면 파일을 내려받고 결과 창을 보여 준다(계약 §8 결과 창).
  function startExport() {
    flushEdit(() => void (async () => {
      preview.current?.pause();
      const snapshot = store.getProject();
      const controller = new AbortController();
      setExported(null); setExporting({ done: 0, total: 1, controller });
      const result = await exportVideo(snapshot, builtins, { signal: controller.signal, onProgress: (done, total) => setExporting({ done, total, controller }) });
      setExporting(null);
      if (!result.ok) { setStatus(result.message); return; }
      const name = downloadName(snapshot.title, result.container);
      download(result.file, name);
      setExported({ file: result.file, container: result.container, bytes: result.bytes, durationMs: result.durationMs, name, userMemes: !!snapshot.memeManifest?.length, tooLongForShorts: tooLongForShorts(snapshot.orientation, result.durationMs) });
      setStatus('영상 파일을 내려받았어요.');
    })());
  }

  async function saveFileNow() {
    setConfirmSave(null);
    setStatus('원본 파일을 만들고 있어요…');
    const problem = await downloadOriginal(store.getProject());
    setStatus(problem ?? '원본 파일을 내려받았어요.');
    return !problem;
  }

  const size = CANVAS[project.orientation];
  const total = totalMs(project.clips);
  // 긴 작품은 맞춤 배율이 아주 작아진다(1시간이면 초당 0.3px쯤). 직접 고른 배율은 지금 작품의 범위 안으로 맞춘다.
  const zoomLimits = zoomRange(timelineWidth, total);
  const pxPerSecond = zoom === null ? zoomLimits.fit : clampZoom(zoom, zoomLimits);
  const clipIndex = project.clips.findIndex(clip => clip.id === selectedClip);
  const clip = clipIndex >= 0 ? project.clips[clipIndex] : null;
  // 선택한 조각의 영상과 화면의 비율이 같으면 꽉 채워도 달라지는 것이 없어 단추를 끈다. Media의 width·height는 회전을 적용한 값이다.
  const clipMedia = clip ? project.mediaManifest.find(media => media.id === clip.mediaId) : undefined;
  const clipSameShape = !!clipMedia && sameShape(clipMedia, size);
  // 재생 막대가 선택한 조각 안에서 양 끝 0.1초보다 안쪽이면 자를 수 있다. 안 되면 단추를 끈다(아이에게 오류를 보이지 않는다).
  const at = locate(project.clips, Math.min(player.timeMs, Math.max(0, total - 1)));
  // 빠르기를 바꾼 조각의 원본 시각은 소수일 수 있어 정수 ms로 맞춘다.
  const atSource = at ? Math.round(at.sourceMs) : 0;
  const splitAt = clip && at?.clip.id === clip.id && atSource >= clip.inMs + VIDEO_LIMITS.splitMarginMs && atSource <= clip.outMs - VIDEO_LIMITS.splitMarginMs ? atSource : null;
  const memeHasSound = (meme: MemeOverlay) => { const item = builtins?.memes.find(entry => entry.id === meme.memeId); return !!item && (item.hasSound || !!item.soundId); };
  const overlayIndex = project.overlays.findIndex(item => item.id === selectedOverlay);
  const overlay = overlayIndex >= 0 ? project.overlays[overlayIndex] : null;
  const captionStyle = edit?.draft ?? (overlay?.type === 'caption' ? overlay : null);
  // 보이는 시간 −/+(1초 단위)와 '지금부터'. 영상 끝을 넘지 않게 먼저 줄이고 알려 준다(계약 §3).
  function changeDuration(delta: number) {
    if (!overlay) return;
    // 시작은 그대로 두고 길이만 바꾼다. 1초 단위로 맞추고, 영상 끝·1~60초 범위 안으로 줄인다.
    const wanted = Math.round((overlay.durationMs + delta) / 1000) * 1000;
    const room = total - overlay.startMs;
    const durationMs = Math.max(Math.min(VIDEO_LIMITS.overlayMinMs, room), Math.min(wanted, room, VIDEO_LIMITS.overlayMaxMs));
    // 명령 결과가 상태 줄을 비우므로 안내는 명령 뒤에 쓴다.
    if (durationMs !== overlay.durationMs) run({ type: 'setOverlayTime', overlayId: overlay.id, startMs: overlay.startMs, durationMs });
    if (durationMs < wanted) setStatus('영상 끝까지만 보일 수 있어요.');
  }
  function startFromHere() {
    if (!overlay) return;
    // 효과음은 시작만 옮기고 길이는 소리 길이 그대로다.
    if (overlay.type === 'sound') { run({ type: 'setOverlayTime', overlayId: overlay.id, startMs: Math.floor(Math.min(player.timeMs, total - 1)), durationMs: overlay.durationMs }); return; }
    let startMs = Math.floor(Math.min(player.timeMs, total - 1)), durationMs = overlay.durationMs, note = '';
    if (startMs + durationMs > total) { durationMs = total - startMs; note = '영상 끝까지만 보이도록 줄였어요.'; }
    if (durationMs < VIDEO_LIMITS.overlayMinMs) { startMs = Math.max(0, total - VIDEO_LIMITS.overlayMinMs); durationMs = Math.min(VIDEO_LIMITS.overlayMinMs, total); note = '영상 끝이라 조금 앞에서 시작하게 했어요.'; }
    run({ type: 'setOverlayTime', overlayId: overlay.id, startMs, durationMs });
    if (note) setStatus(note);
  }

  const panel = tool === 'video'
    ? <div className="panel-body">
      <button className="primary" disabled={readOnly || !!importing} onClick={() => importInput.current?.click()}><Icon name="upload" size={18} />영상 가져오기</button>
      <p className="panel-note">MP4·MOV·WebM 영상을 넣을 수 있어요. 영상 파일을 화면에 끌어다 놓아도 돼요.</p>
      {free !== null && <p className="panel-note" data-testid="free-space">이 컴퓨터에 영상을 더 넣을 자리: 약 {formatBytes(free)}</p>}
      {project.mediaManifest.length > 0 && <>
        <h3>가져온 영상</h3>
        <ul className="media-list" aria-label="가져온 영상">
          {project.mediaManifest.map((media, index) => <li key={media.id}>
            <MediaThumb media={media} blob={thumbs.get(media.id)} />
            <span>영상 {index + 1}<small>{formatDuration(media.durationMs)}</small></span>
            <button className="outline" disabled={readOnly} aria-label={`영상 ${index + 1} 다시 넣기`} onClick={() => run({ type: 'addClip', media })}>다시 넣기</button>
          </li>)}
        </ul>
      </>}
    </div>
    : tool === 'caption'
    ? <div className="panel-body">
      <div className="caption-presets">
        {CAPTION_PRESETS.map(preset => <button key={preset.key} className="text-preset" disabled={readOnly} onClick={() => addCaptionDraft(preset)}
          style={{ fontSize: preset.key === 'large' ? 20 : 16, fontWeight: 700, ...presetLook(preset.backdrop) }}>{preset.label} 추가</button>)}
      </div>
      <p className="panel-note">재생 막대가 있는 곳부터 3초 동안 보여요. 아래 타임라인의 보라색 막대를 끌어 보이는 시간을 바꿀 수 있어요.</p>
    </div>
    : tool === 'meme'
    ? <MemePanel memes={builtins?.memes ?? null} disabled={readOnly} onAdd={item => addMeme(item)}
      mine={{ memes: library, busy: memeBusyState, onAdd: meme => addMeme({ ...meme, userMeme: meme }), onRemove: id => void removeMine(id), onChooseFile: () => memeInput.current?.click(), onPaste: () => void pasteFromClipboard(), onSearch: requestSearch }} />
    : <SoundPanel audio={project.audio} music={builtins?.music ?? null} sfx={builtins?.sfx ?? null} library={soundLibrary} disabled={readOnly} onChange={changeAudio} onAddSound={addSound}
      onImport={() => soundInput.current?.click()} onAddLibrary={addLibrarySoundToWork} onRemoveLibrary={item => void removeSoundFromLibrary(item)} onSearch={searchSounds}
      recording={recordingSec} onRecord={() => void startRecording()} onStopRecord={() => stopRecording(false)} />;

  // 끌어다 놓은 파일: 그림은 내 밈으로, 나머지는 영상으로 넣는다.
  return <div className="app video-app" onDragOver={event => event.preventDefault()} onDrop={event => {
    event.preventDefault();
    if (event.dataTransfer.types.includes(MEME_DRAG_TYPE)) { dropOnStage(event); return; }
    const files = [...event.dataTransfer.files];
    const pictures = files.filter(file => file.type.startsWith('image/'));
    if (pictures.length && !readOnly) void importMemeFiles(pictures);
    const videos = files.filter(file => !file.type.startsWith('image/'));
    if (videos.length) void importFiles(videos);
  }}>
    <header className="topbar">
      <button className="on-gradient icon-only" aria-label="작품 목록" title="작품 목록" onClick={() => void afterSaved(onHome)}><Icon name="back" /></button>
      <button className="on-gradient" onClick={event => setFileMenu(anchorOf(event))}><Icon name="file" size={18} />파일<Icon name="chevron" size={14} /></button>
      <button className="on-gradient icon-only" aria-label="되돌리기" title="되돌리기 (Ctrl+Z)" disabled={!store.canUndo() && !edit} onClick={() => flushEdit(undo)}><Icon name="undo" /></button>
      <button className="on-gradient icon-only" aria-label="다시 하기" title="다시 하기 (Ctrl+Shift+Z)" disabled={!store.canRedo()} onClick={() => flushEdit(redo)}><Icon name="redo" /></button>
      <input className="title" aria-label="작품 이름" readOnly={readOnly} value={title} onChange={event => setTitle(event.target.value)} onBlur={() => run({ type: 'renameProject', title })} onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }} />
      <span className={saveState === 'failed' && !readOnly ? 'save-state failed' : 'save-state'} data-testid="save-state">{readOnly ? '읽기 전용' : isUntouchedVideo(project) ? '새 작품' : SAVE_LABEL[saveState]}</span>
      <span className="spacer" />
      <button className="share" disabled={!total || !!exporting} title={total ? 'MP4 영상 파일로 만들기' : '영상을 넣으면 내보낼 수 있어요'} onClick={startExport}><Icon name="download" size={18} />내보내기</button>
      {fileMenu && <Menu anchor={fileMenu} label="파일 메뉴" onClose={() => setFileMenu(null)} items={[
        { label: '새 작품', onSelect: () => void afterSaved(onNew) },
        { label: '원본 열기', onSelect: () => openInput.current?.click() },
        { label: '원본 저장', onSelect: () => setConfirmSave({ bytes: expectedFileBytes(store.getProject()) }) },
        { label: '이 컴퓨터에 저장', disabled: readOnly || saveState === 'saved' || saveState === 'saving', onSelect: () => void autosave.current?.flush() },
      ]} />}
    </header>
    <input ref={openInput} data-testid="open-video-file" type="file" accept=".canvavideo" hidden onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void afterSaved(() => void onOpenFile(file).then(problem => { if (problem) setStatus(problem); })); }} />
    <input ref={importInput} data-testid="import-video" type="file" accept={ACCEPT} multiple hidden onChange={event => { const files = [...(event.target.files ?? [])]; event.target.value = ''; void importFiles(files); }} />
    <input ref={memeInput} data-testid="import-meme" type="file" accept={USER_MEME_ACCEPT} multiple hidden onChange={event => { const files = [...(event.target.files ?? [])]; event.target.value = ''; void importMemeFiles(files); }} />
    <input ref={soundInput} data-testid="import-sound" type="file" accept={SOUND_ACCEPT} multiple hidden onChange={event => { const files = [...(event.target.files ?? [])]; event.target.value = ''; void importFiles(files); }} />
    <div className="workspace">
      <ToolRail tools={VIDEO_TOOLS} active={tool} onChange={next => flushEdit(() => setTool(next))} panel={panel} disabled={readOnly} />
      <main className="stage-area">
        <div className="selection-row">
          {(edit || overlay) && !readOnly ? <div className="selection-bar" role="toolbar" aria-label="선택한 자막·밈 설정">
            {captionStyle && <>
              <TextControls style={captionStyle} onStyle={applyCaptionStyle} />
              <button className="tight" aria-pressed={captionStyle.backdrop === 'band'} title="반투명 띠" onPointerDown={event => event.preventDefault()} onClick={() => applyCaptionStyle({ backdrop: captionStyle.backdrop === 'band' ? 'none' : 'band' })}>띠</button>
              <button className="tight" aria-pressed={captionStyle.backdrop === 'outline'} title="글씨 테두리(띠와 함께 쓰지 않아요)" onPointerDown={event => event.preventDefault()} onClick={() => applyCaptionStyle({ backdrop: captionStyle.backdrop === 'outline' ? 'none' : 'outline' })}>테두리</button>
              <span className="bar-divider" />
            </>}
            {overlay?.type === 'sound' && !edit && (() => {
              const item = soundItem(overlay.soundId);
              return <>
                <button onClick={() => { if (item) void listen(item); else void listenUser(overlay.soundId); }}><Icon name="play" size={18} />{soundLabel(overlay.soundId)} 들어 보기</button>
                <span className="level-group" role="group" aria-label="효과음 크기">
                  {([[0.5, '작게'], [1, '크게']] as [SoundVolume, string][]).map(([volume, label]) => <button key={volume} className="chip" aria-pressed={overlay.volume === volume} onClick={() => run({ type: 'setSoundVolume', overlayId: overlay.id, volume })}>{label}</button>)}
                </span>
                <button title="재생 막대 위치에서 나게" onClick={startFromHere}>지금부터</button>
                <span className="bar-divider" />
                <button aria-label="효과음 지우기" title="지우기" onClick={() => run({ type: 'deleteOverlay', overlayId: overlay.id })}><Icon name="trash" size={18} /></button>
              </>;
            })()}
            {overlay && overlay.type !== 'sound' && !edit && <>
              <span className="time-control" role="group" aria-label="보이는 시간">
                <button className="icon-only" aria-label="보이는 시간 줄이기" disabled={overlay.durationMs <= VIDEO_LIMITS.overlayMinMs} onClick={() => changeDuration(-1000)}>−</button>
                <span data-testid="overlay-duration">{seconds(overlay.durationMs)}</span>
                <button className="icon-only" aria-label="보이는 시간 늘리기" disabled={overlay.durationMs >= VIDEO_LIMITS.overlayMaxMs || overlay.startMs + overlay.durationMs >= total} onClick={() => changeDuration(1000)}>+</button>
              </span>
              <button title="재생 막대 위치부터 보이게" onClick={startFromHere}>지금부터</button>
              {overlay.type === 'meme' && memeHasSound(overlay) && <button aria-pressed={!overlay.soundOn} onClick={() => run({ type: 'setMemeSound', overlayId: overlay.id, soundOn: !overlay.soundOn })}><Icon name="sound" size={18} />{overlay.soundOn ? '밈 소리 끄기' : '밈 소리 켜기'}</button>}
              <span className="bar-divider" />
              <button aria-label="앞으로 가져오기" title="앞으로" disabled={overlayIndex === project.overlays.length - 1} onClick={() => run({ type: 'reorderOverlay', overlayId: overlay.id, toIndex: overlayIndex + 1 })}><Icon name="front" size={18} /></button>
              <button aria-label="뒤로 보내기" title="뒤로" disabled={overlayIndex === 0} onClick={() => run({ type: 'reorderOverlay', overlayId: overlay.id, toIndex: overlayIndex - 1 })}><Icon name="backward" size={18} /></button>
              <button aria-label="복제" title="복제" onClick={() => run({ type: 'duplicateOverlay', overlayId: overlay.id })}><Icon name="duplicate" size={18} /></button>
              <button aria-label="자막·밈 지우기" title="지우기" onClick={() => run({ type: 'deleteOverlay', overlayId: overlay.id })}><Icon name="trash" size={18} /></button>
            </>}
          </div> : clip && !readOnly ? <div className="selection-bar" role="toolbar" aria-label="선택한 조각 설정">
            <button disabled={splitAt === null} title={splitAt === null ? '재생 막대를 조각 안으로 옮기면 자를 수 있어요' : '재생 막대 위치에서 자르기'} onClick={() => { if (splitAt !== null) run({ type: 'splitClip', clipId: clip.id, atMs: splitAt }); }}><Icon name="cut" size={18} />여기서 자르기</button>
            <span className="bar-divider" />
            <button aria-label="앞으로 옮기기" title="앞으로 옮기기" disabled={clipIndex === 0} onClick={() => run({ type: 'reorderClip', clipId: clip.id, toIndex: clipIndex - 1 })}><Icon name="back" size={18} /></button>
            <button aria-label="뒤로 옮기기" title="뒤로 옮기기" disabled={clipIndex === project.clips.length - 1} onClick={() => run({ type: 'reorderClip', clipId: clip.id, toIndex: clipIndex + 1 })}><Icon name="forward" size={18} /></button>
            <button aria-pressed={clip.muted} onClick={() => run({ type: 'setClipMuted', clipId: clip.id, muted: !clip.muted })}><Icon name="sound" size={18} />{clip.muted ? '소리 켜기' : '소리 끄기'}</button>
            <select className="speed-select" aria-label="조각 빠르기" title="이 조각을 빠르게·느리게 재생해요" value={clip.speed ?? 1} onChange={event => run({ type: 'setClipSpeed', clipId: clip.id, speed: Number(event.target.value) as ClipSpeed })}>
              {CLIP_SPEEDS.map(speed => <option key={speed} value={speed}>{SPEED_LABEL[speed]}</option>)}
            </select>
            <button aria-pressed={clip.fit === 'cover'} disabled={clipSameShape && clip.fit !== 'cover'} title={clipSameShape && clip.fit !== 'cover' ? '이미 화면에 꽉 차 있어요' : clip.fit === 'cover' ? '영상이 다 보이게 되돌려요' : '화면을 가득 채워요. 넘치는 쪽은 잘려요'}
              onClick={() => run({ type: 'setClipFit', clipId: clip.id, fit: clip.fit === 'cover' ? 'contain' : 'cover' })}><Icon name="full" size={18} />꽉 채우기</button>
            <button aria-label="조각 복제" title="같은 조각을 바로 뒤에 하나 더 넣어요" onClick={() => run({ type: 'duplicateClip', clipId: clip.id })}><Icon name="duplicate" size={18} /></button>
            <span className="bar-divider" />
            <button aria-label="조각 지우기" title="조각 지우기" onClick={() => run({ type: 'deleteClip', clipId: clip.id })}><Icon name="trash" size={18} /></button>
          </div> : <span />}
          <p className="status" role="status">{readOnly ? (value.lock.reason === 'other-tab' ? '다른 탭에서 편집 중이라 읽기만 할 수 있어요.' : '이 브라우저에서는 편집할 수 없어요. Chrome이나 Edge를 써 주세요.') : status}</p>
        </div>
        <div className="work video-work" onPointerDownCapture={event => { if ((event.target as HTMLElement).tagName !== 'TEXTAREA') flushEdit(); }}>
          <div ref={stage} className={`video-stage ${project.orientation}`} data-testid="video-stage" style={{ aspectRatio: `${size.width} / ${size.height}` }}>
            <canvas ref={canvas} data-testid="preview" aria-label="미리보기" />
            {!project.clips.length && <span className="stage-empty">왼쪽 영상 도구에서 영상을 가져오세요</span>}
            {project.clips.length > 0 && <OverlayLayer overlays={paintState.current.overlays} timeMs={player.timeMs} canvas={size} scale={stageScale} selected={overlay} preview={overlayPreview} editingId={edit?.overlayId ?? (edit ? DRAFT_ID : null)} readOnly={readOnly}
              onSelect={id => { setSelectedOverlay(id); if (!id) setSelectedClipState(null); }} onPreview={setOverlayPreview} onCommit={run} onEditCaption={startCaptionEdit} />}
            {edit && <TextEditor key={edit.session} ref={editor} draft={edit.draft} scale={stageScale} initialText={edit.initialText} caret={null} placeholder="자막을 입력하세요" label="자막 글씨" maxLength={VIDEO_LIMITS.captionCodePoints}
              onInput={text => { const current = editRef.current; if (current) { const next = { ...current, draft: { ...current.draft, text } }; editRef.current = next; setEdit(next); } }}
              onCommitRequest={() => flushEdit()} onCompositionFinished={onCompositionFinished} />}
          </div>
        </div>
        <div className="player-bar">
          <button className="step-button icon-only" aria-label="한 장면 앞으로" title="한 장면 앞으로 (←, Shift+←는 1초)" disabled={!total} onClick={() => flushEdit(() => stepBy(-1))}><Icon name="step-back" size={18} /></button>
          <button className="play-button" aria-label={player.playing ? '일시정지' : '재생'} title={player.playing ? '일시정지 (스페이스)' : '재생 (스페이스)'} disabled={!total} onClick={() => flushEdit(togglePlay)}><Icon name={player.playing ? 'pause' : 'play'} size={22} /></button>
          <button className="step-button icon-only" aria-label="한 장면 뒤로" title="한 장면 뒤로 (→, Shift+→는 1초)" disabled={!total} onClick={() => flushEdit(() => stepBy(1))}><Icon name="step-forward" size={18} /></button>
          <span className="player-time" data-testid="player-time">{formatDuration(player.timeMs)} / {formatDuration(total)}</span>
          {tooLongForShorts(project.orientation, total) && <span className="shorts-notice" data-testid="shorts-notice" title="YouTube는 3분까지인 세로 영상만 쇼츠로 보여 줘요. 더 길면 보통 영상으로 올라가요.">쇼츠는 3분까지예요</span>}
          {importing && <span className="import-progress" role="progressbar" aria-label="영상 넣는 중" aria-valuenow={Math.round((importing.done / Math.max(1, importing.total)) * 100)}>
            영상을 넣고 있어요{importing.count > 1 ? ` (${importing.index + 1}/${importing.count})` : ''} {Math.round((importing.done / Math.max(1, importing.total)) * 100)}%
            <button className="outline" onClick={() => importing.controller.abort()}>멈추기</button>
          </span>}
        </div>
        <div className="bottom timeline">
          <div className="timeline-box" ref={timelineBox}>
            <VideoTimeline project={project} timeMs={player.timeMs} pxPerSecond={pxPerSecond} selectedClip={selectedClip} selectedOverlay={selectedOverlay} readOnly={readOnly}
              onSeek={ms => flushEdit(() => seek(ms))} onSelect={id => flushEdit(() => setSelectedClip(id))} onTrim={(clipId, inMs, outMs) => run({ type: 'trimClip', clipId, inMs, outMs })}
              memeLabel={id => builtins?.memes.find(item => item.id === id)?.label ?? (project.memeManifest?.some(meme => meme.id === id) ? '내 밈' : id)} soundLabel={soundLabel} onSelectOverlay={id => flushEdit(() => setSelectedOverlay(id))} onOverlayTime={(overlayId, startMs, durationMs) => run({ type: 'setOverlayTime', overlayId, startMs, durationMs })} />
          </div>
          <div className="zoom" aria-label="타임라인 배율">
            <input type="range" aria-label="타임라인 배율" min={0} max={ZOOM_STEPS} step={1} value={stepOfZoom(pxPerSecond, zoomLimits)} onChange={event => setZoom(zoomAtStep(Number(event.target.value), zoomLimits))} />
            <button className="icon-only" aria-label="타임라인 맞춤" title="전체가 보이게 맞춤" aria-pressed={zoom === null} onClick={() => setZoom(null)}><Icon name="fit" size={18} /></button>
            <span className="timeline-total" data-testid="timeline-total">{formatDuration(total)}</span>
          </div>
        </div>
      </main>
    </div>
    {confirmSave && <div className="dialog-backdrop"><div className="dialog" role="alertdialog" aria-modal="true" aria-label="원본 저장">
      <h2>원본 파일을 내려받을까요?</h2>
      <p>넣은 영상이 함께 들어가서 파일 크기가 약 {formatBytes(confirmSave.bytes)}예요. 다른 컴퓨터에서 이 파일로 작품을 다시 열 수 있어요.</p>
      <div className="dialog-actions">
        <button className="primary" onClick={() => void saveFileNow()}>내려받기</button>
        <button className="outline" onClick={() => setConfirmSave(null)}>취소</button>
      </div>
    </div></div>}
    {exporting && <div className="dialog-backdrop"><div className="dialog" role="dialog" aria-modal="true" aria-label="내보내기">
      <h2>영상 파일을 만들고 있어요</h2>
      <div className="export-progress">
        <progress aria-label="영상 파일 만드는 중" value={exporting.done} max={exporting.total} />
        <span>{Math.round((exporting.done / Math.max(1, exporting.total)) * 100)}%</span>
      </div>
      <p>다 만들면 저절로 내려받아요. 긴 영상은 몇 분 걸릴 수 있어요. 그동안 다른 창을 써도 되지만 이 탭은 닫지 마세요.</p>
      <div className="dialog-actions"><button className="outline" onClick={() => exporting.controller.abort()}>멈추기</button></div>
    </div></div>}
    {exported && <div className="dialog-backdrop"><div className="dialog" role="dialog" aria-modal="true" aria-label="내보내기 결과">
      <h2>영상 파일을 만들었어요</h2>
      <p data-testid="export-result">{exported.container === 'mp4' ? 'MP4' : 'WebM'} 파일 · 길이 {formatDuration(exported.durationMs)} · 크기 약 {formatBytes(exported.bytes)}{exported.container === 'webm' ? ' · 이 파일도 YouTube에 올릴 수 있어요.' : ''}</p>
      <p>YouTube에 올리려면 보호자 계정으로 올려 주세요. 보호자와 함께 YouTube 스튜디오에서 '만들기 → 동영상 업로드'를 누르고 이 파일을 고르면 돼요.</p>
      {exported.tooLongForShorts && <p data-testid="shorts-export-notice">3분이 넘어서 YouTube에서 쇼츠가 아니라 보통 영상으로 올라가요. 쇼츠로 올리려면 3분보다 짧게 줄여 주세요.</p>}
      {exported.userMemes && <p data-testid="user-meme-notice">내 밈(직접 넣은 그림)이 들어 있어요. 다른 사람이 만든 그림을 쓴 영상은 YouTube에서 저작권 경고를 받을 수 있어요.</p>}
      <p>앱에 든 효과음과 사용 조건을 확인한 소리만 쓰면 안전해요. 노래·영화·유명한 밈에서 딴 소리는 YouTube가 찾아내 소리를 끄거나 공개를 막을 수 있어요.</p>
      <div className="dialog-actions">
        <button className="outline" onClick={() => download(exported.file, exported.name)}>다시 받기</button>
        <button className="primary" onClick={() => setExported(null)}>닫기</button>
      </div>
    </div></div>}
    {searchNotice !== null && <div className="dialog-backdrop"><div className="dialog" role="dialog" aria-modal="true" aria-label="인터넷 검색 안내" onKeyDown={event => { event.stopPropagation(); if (event.key === 'Escape') setSearchNotice(null); }}>
      <h2>인터넷 검색 사이트가 새 탭으로 열려요</h2>
      <p>찾을 말 '{searchNotice}'이(가) 검색 사이트로 가요. 어른과 함께 찾아요. 마음에 드는 그림을 크게 연 다음 오른쪽 단추로 '이미지 복사'를 누르고, 이 화면으로 돌아와 Ctrl+V를 누르면 내 밈에 들어가요.</p>
      <p>다른 사람이 만든 그림은 이 컴퓨터에서 연습할 때만 쓰고, YouTube에 올릴 영상에는 넣지 않는 게 좋아요.</p>
      <div className="dialog-actions">
        <button className="primary" autoFocus onClick={() => { const words = searchNotice; setSearchNotice(null); rememberSearchNotice(); openSearch(words); }}>검색 사이트 열기</button>
        <button className="outline" onClick={() => setSearchNotice(null)}>취소</button>
      </div>
    </div></div>}
    {searchAsk !== null && <div className="dialog-backdrop"><div className="dialog" role="dialog" aria-modal="true" aria-label="인터넷에서 효과음 찾기">
      <h2>인터넷에서 효과음을 찾아요</h2>
      <p>효과음 사이트(Pixabay)가 새 창으로 열려요. 어른과 함께 찾아요.</p>
      <p>마음에 드는 소리를 내려받은 다음, 이 화면에 끌어다 놓거나 소리 도구의 '파일에서 가져오기'로 넣어요. 15초까지 넣을 수 있어요.</p>
      <p>노래·영화·유명한 밈에서 딴 소리는 YouTube에서 소리가 꺼지거나 공개가 막힐 수 있어요. 사용 조건을 확인한 소리를 골라요.</p>
      <div className="dialog-actions">
        <button className="primary" onClick={() => { const query = searchAsk; markSoundSearchNotice(); setSearchAsk(null); openSoundSearch(query); setStatus(SEARCH_HINT); }}>열기</button>
        <button className="outline" onClick={() => setSearchAsk(null)}>취소</button>
      </div>
    </div></div>}
    {pending && <div className="dialog-backdrop"><div className="dialog" role="alertdialog" aria-modal="true" aria-label="저장 실패">
      <h2>지금 작품을 저장하지 못했어요</h2>
      <p>이대로 넘어가면 마지막 변경이 사라질 수 있어요. 원본 파일을 내려받아 두면 나중에 다시 열 수 있어요.</p>
      <div className="dialog-actions">
        <button className="primary" onClick={() => void saveFileNow().then(() => { pending.next(); setPending(null); })}>원본 내려받고 넘어가기</button>
        <button className="outline" onClick={() => { pending.next(); setPending(null); }}>저장하지 않고 넘어가기</button>
        <button className="outline" onClick={() => setPending(null)}>취소</button>
      </div>
    </div></div>}
  </div>;
}
