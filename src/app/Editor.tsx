// 편집 화면. 배치 기준은 docs/UI_REFERENCE.md다. 자동 저장·작품 목록은 Phase 8, 발표는 Phase 9에서 연결한다.
// 화면 이동(시작 화면·작품 목록·영상·애니메이션·만화)은 App.tsx가 맡는다. 애니메이션·만화 편집기도 이 화면을 쓴다(애니메이션 계약 §9, 만화 계약 §9).
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ComponentType, type ReactNode } from 'react';
import { createAssetStore, type AssetStore } from '../assets/assetStore';
import { readPngText } from '../assets/imageHeader';
import { importAsset } from '../assets/importAsset';
import { loadBackgroundImage, loadBackgrounds, loadLibraryImage, loadTemplateFile, loadTemplates, placeInCenter, suggestedTextColor, type ColorVariant, type LibraryItem, type ProvidedBackground, type TemplateItem } from '../assets/library';
import type { Command } from '../commands/apply';
import { Icon } from '../components/Icon';
import { Menu, type MenuAnchor, type MenuItem } from '../components/Menu';
import { SlideList, type SlideActions } from '../components/SlideList';
import { DEFAULT_FONT_ID, DEFAULT_LINE_HEIGHT, LIMITS } from '../domain/limits';
import { fail, type Asset, type Failure, type Project, type Slide, type SlideElement, type TextElement } from '../domain/types';
import { checkElement } from '../domain/validate';
import { centeredAt, type Point } from '../editor/geometry';
import { DrawLayer, type NewStroke } from '../editor/DrawLayer';
import { menuItems, SelectionBar, type ElementActions, type StrokeStylePatch, type TextStylePatch } from '../editor/SelectionBar';
import { SelectionLayer } from '../editor/SelectionLayer';
import { SlideCanvas } from '../editor/SlideCanvas';
import { TextEditor, type TextEditorHandle } from '../editor/TextEditor';
import { caretOffsetAt, layoutText } from '../rendering/text/layoutText';
import type { ExportOptions, ExportResult } from '../export/exportPptx';
import { createStore, type DispatchResult, type ProjectStore } from '../state/store';
import { requestPersistence, saveProject, type SaveExtras, type SaveResult } from '../storage/database';
import { acquireSession, type SessionLock } from '../storage/locks';
import { createAutosave, type Autosave, type SaveState } from '../state/autosave';
import { renderSlide, type BlobResolver } from '../rendering/renderSlide';
import { downloadName } from '../storage/fileName';
import { deserializeProject, serializeProject, type AssetResolver, type ProjectCandidate } from '../storage/projectFile';
import { BackgroundPanel, DrawPanel, ElementsPanel, TemplatePanel, TextPanel, UploadPanel, type PenSettings, type TextPreset } from './panels';
import { ToolRail, TOOLS, type ToolId } from './ToolRail';
import { Presenter } from './Presenter';
import { TopBar, type ExportProgress } from './TopBar';

export type Session = { store: ProjectStore; assets: AssetStore; lock: SessionLock };
export const newId = () => crypto.randomUUID();
export const now = () => new Date().toISOString();
const ZOOM_MIN = 25, ZOOM_MAX = 200;
// 사진은 슬라이드의 60% 안에 들어가는 크기로 처음 넣는다.
const PHOTO_WIDTH = LIMITS.slideWidth * 0.6, PHOTO_HEIGHT = LIMITS.slideHeight * 0.6;
// 넓은 화면은 처음부터 패널을 연다. 태블릿 폭에서는 슬라이드 공간을 위해 닫아 둔다(UI_REFERENCE §6).
const PANEL_MIN_WINDOW = 1200;
const THUMBNAIL_SCALE = 0.25;
const MISSING_PHOTO = '이 사진의 자료를 찾을 수 없어요. 파일 업로드로 다시 넣어 주세요.';
const SAVE_LABEL: Record<SaveState, string> = { saved: '저장됨', dirty: '변경 있음', saving: '저장 중…', failed: '저장 실패' };
// 방향키로 고른 요소를 옮기는 거리(2026-12-05): 1칸, Shift와 함께 10칸(슬라이드 너비 1280칸 기준).
const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
const NUDGE = 1, NUDGE_SHIFT = 10;
// 요소를 복사하면 운영체제 클립보드에 이 표시 글자와 번호만 적는다. 요소 자체는 편집 화면이 기억한다.
const CLIP_PREFIX = 'easycraft-elements:';
// 발표·재생 화면, 확인 창, 메뉴가 열려 있으면 편집 단축키를 쓰지 않는다.
const overlayOpen = () => !!document.querySelector('[aria-modal="true"], [role="menu"]');

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob); const anchor = document.createElement('a');
  anchor.href = url; anchor.download = name; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const isUntouched = (project: Project) => project.revision === 0 && project.slides.length === 1 && !project.slides[0].elements.length && project.slides[0].background.kind === 'solid' && project.slides[0].background.color === '#FFFFFF';

export async function openSession(project: Project, assets?: Map<string, Blob>): Promise<Session> {
  const lock = await acquireSession(project.id);
  return { store: createStore(project, { newId, now, readOnly: lock.readOnly }), assets: createAssetStore(assets), lock };
}

// 입력 중에는 문서 단축키가 끼어들지 않는다. 한글 조합 중인 키도 제외한다.
function isTyping(event: KeyboardEvent) {
  const target = event.target as HTMLElement;
  return event.isComposing || event.keyCode === 229 || target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable;
}

// 입력 중인 글씨. 새 글씨는 내용을 확정할 때 문서에 추가한다(계약 §3).
type TextEdit = { slideId: string; elementId: string | null; draft: TextElement; initialText: string; caret: number | null; placeholder: string; session: number };
const DRAFT_ID = 'draft';

// ---- 다른 편집기가 이 화면을 쓸 때 바꿔 끼우는 지점(애니메이션 계약 §9). 주지 않으면 슬라이드 동작 그대로다. ----
// 문서를 바꾸는 일은 perform을 거친다: 입력 중인 글씨를 먼저 확정하고, 결과를 화면(지금 장·안내)에 반영한다.
// editText는 지금 장의 글씨 요소를 골라 입력 상태로 연다. selectAll이면 내용 전체를 고른다(만화의 말풍선: 바로 치면 처음 글씨가 바뀐다).
export type EditorApi = { perform: (action: () => DispatchResult) => void; readOnly: boolean; slide: Slide; setStatus: (message: string) => void; editText: (elementId: string, selectAll?: boolean) => void };
// 복사해 둔 요소 묶음. pairs는 묶음 안의 [그림, 글씨] 순번으로, 붙여 넣을 때 pasteElements 명령에 그대로 넘긴다(만화의 말풍선 짝).
export type ClipboardSet = { elements: SlideElement[]; pairs: [number, number][] };
export type VariantExportResult = { ok: true; blob: Blob; warnings: string[]; extension: string; done?: string } | Failure;
export type EditorVariant = {
  // 저장과 원본 파일. 넘어오는 스냅숏은 이 편집기의 저장소가 만든 문서다.
  save: (snapshot: Project, resolve: AssetResolver, extras: SaveExtras) => Promise<SaveResult>;
  serialize: (snapshot: Project, resolve: AssetResolver) => Promise<{ ok: true; blob: Blob } | Failure>;
  deserialize: (file: Blob, newId: () => string) => Promise<ProjectCandidate | Failure>;
  extension: string;
  // 여섯째 도구(슬라이드는 템플릿).
  tool?: { label: string; icon: string; panel: (api: EditorApi) => ReactNode };
  // + 타일. 슬라이드는 맨 뒤에 빈 장을 넣는다.
  addSlide?: 'copy-current';
  slideList?: { addLabel?: string; badge?: (slide: Slide) => string | undefined; extraItems?: (slide: Slide, api: EditorApi) => MenuItem[] };
  // 캔버스의 배경 위·요소 아래에 까는 그림(react-konva 요소를 그리는 컴포넌트).
  Underlay?: ComponentType<{ slide: Slide; slides: readonly Slide[]; resolve: BlobResolver }>;
  zoomExtra?: ReactNode;
  // 상단의 발표 단추 자리.
  present?: { label: string; render: (props: { project: Project; slideId: string; onClose: (slideId: string) => void }) => ReactNode };
  // 내려받기 창의 형식 목록 맨 위에 더하는 형식. context.slideId는 내려받기를 누른 때의 장이다.
  exports?: { id: string; label: string; note: string; run: (snapshot: Project, resolve: BlobResolver, options: ExportOptions, signal: AbortSignal, context: { slideId: string }) => Promise<VariantExportResult> }[];
  // 참이면 내려받기 창에 exports의 형식만 보인다(만화: PowerPoint·장별 PDF를 감춘다).
  ownExportsOnly?: boolean;
  // 끌거나 크기를 바꾸는 요소(preview)와 함께 임시 자리에 그릴 요소들(만화의 말풍선 짝 글씨). 문서는 바꾸지 않는다.
  companions?: (preview: SlideElement, slide: Slide) => SlideElement[];
  // 고른 요소를 복사·잘라낼 때 함께 가져갈 요소들(만화: 말풍선 그림과 짝 글씨). 첫 요소를 지우면 묶음 전체가 지워져야 한다. 주지 않으면 고른 요소 하나다.
  clipboardSet?: (element: SlideElement, slide: Slide) => ClipboardSet;
};

export function Editor({ value, onOpen, onHome, onNew, initialNote, initiallySaved, variant }: { value: Session; onOpen: (project: Project, assets: Map<string, Blob>, note: string) => void; onHome: () => void; onNew: () => void; initialNote?: string; initiallySaved?: boolean; variant?: EditorVariant }) {
  const { store, assets } = value;
  const files = { save: variant?.save ?? saveProject, serialize: variant?.serialize ?? serializeProject, deserialize: variant?.deserialize ?? deserializeProject, extension: variant?.extension ?? 'canvacraft' };
  // 자동 저장 효과는 처음 만든 함수를 계속 쥐므로 최신 값을 ref로 읽는다.
  const filesRef = useRef(files);
  filesRef.current = files;
  const readOnly = value.lock.readOnly;
  const project = useSyncExternalStore(store.subscribe, store.getProject);
  const [slideId, setSlideId] = useState(project.slides[0].id);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedRef = useRef(selectedId);
  selectedRef.current = selectedId;
  const [preview, setPreview] = useState<SlideElement | null>(null);
  const [elementMenu, setElementMenu] = useState<MenuAnchor | null>(null);
  const [tool, setTool] = useState<ToolId | null>(() => !value.lock.readOnly && window.innerWidth >= PANEL_MIN_WINDOW ? 'background' : null);
  const [photos, setPhotos] = useState<Asset[]>([]);
  const [drawMode, setDrawMode] = useState<'pen' | 'eraser'>('pen');
  const [pen, setPen] = useState<PenSettings>({ color: '#283B37', width: 8 });
  const [edit, setEdit] = useState<TextEdit | null>(null);
  const [provided, setProvided] = useState<ProvidedBackground[]>([]);
  const editRef = useRef<TextEdit | null>(null);
  editRef.current = edit;
  const editor = useRef<TextEditorHandle>(null);
  const afterComposition = useRef<(() => void) | null>(null);
  const editSession = useRef(0);
  const uploadTarget = useRef<'element' | 'background'>('element');
  const classified = useRef(new Set<string>());
  const [status, setStatus] = useState(initialNote ?? '');
  // 저장하지 않은 문서(열어 온 파일, 템플릿)는 첫 화면부터 저장됨으로 보이면 안 된다.
  const [saveState, setSaveState] = useState<SaveState>(() => initiallySaved || isUntouched(value.store.getProject()) ? 'saved' : 'dirty');
  const autosave = useRef<Autosave | null>(null);
  const [title, setTitle] = useState(project.title);
  const [exporting, setExporting] = useState<AbortController | null>(null);
  const [exportProgress, setExportProgress] = useState<ExportProgress | null>(null);
  const [exportNote, setExportNote] = useState('');
  const [presenting, setPresenting] = useState<{ project: Project; slideId: string } | null>(null);
  // 작품을 떠나면 만들던 파일도 멈춘다. 진행 표시가 사라진 채 나중에 파일이 내려오지 않게 한다.
  const exportingRef = useRef<AbortController | null>(null);
  exportingRef.current = exporting;
  useEffect(() => () => exportingRef.current?.abort(), []);
  const presentingRef = useRef(false);
  presentingRef.current = !!presenting;
  // 저장에 실패한 채 다른 작품으로 넘어가려 할 때 잠시 보관하는 다음 동작.
  const [pending, setPending] = useState<{ next: () => void } | null>(null);
  // 방향키로 옮기는 중인 요소. 누르는 동안은 미리보기로만 옮기고 손을 뗄 때 moveElement 한 번으로 기록한다(되돌리기 한 번).
  const nudged = useRef<SlideElement | null>(null);
  // 옮기는 동안 막힌 이유(슬라이드 밖). 손을 뗄 때 기록하면 안내가 지워지므로 기록한 뒤 다시 보여 준다.
  const nudgeNote = useRef('');
  // 복사해 둔 요소(같은 화면이 열려 있는 동안만 기억한다).
  const clip = useRef<{ token: string; set: ClipboardSet } | null>(null);
  const [hasClip, setHasClip] = useState(false);
  const [zoom, setZoom] = useState<number | 'fit'>('fit');
  const [fitScale, setFitScale] = useState(0.5);
  const openInput = useRef<HTMLInputElement>(null);
  const uploadInput = useRef<HTMLInputElement>(null);
  const work = useRef<HTMLDivElement>(null);

  const slide = project.slides.find(item => item.id === slideId) ?? project.slides[0];
  const elementIndex = slide.elements.findIndex(item => item.id === selectedId);
  // 되돌리기로 사라진 요소의 선택은 저절로 풀린다.
  const selected = elementIndex >= 0 ? slide.elements[elementIndex] : null;
  const scale = zoom === 'fit' ? fitScale : zoom;
  useEffect(() => { setTitle(project.title); }, [project.title]);

  const report = useCallback((result: DispatchResult) => {
    if (!result.ok) { setStatus(result.message); return; }
    if (result.slideId) setSlideId(result.slideId);
    if (result.changed) setStatus('');
  }, []);
  const run = useCallback((command: Command) => {
    const current = store.getProject(); const result = store.dispatch(current.id, current.revision, command);
    report(result);
    return result;
  }, [store, report]);

  useEffect(() => { void loadBackgrounds().then(setProvided).catch(() => undefined); }, []);

  // 입력을 문서에 확정한다. 내용이 비었으면 새 글씨는 아무 기록도 남기지 않고, 기존 글씨는 취소할 수 있는 삭제가 된다.
  const commitEdit = useCallback(() => {
    const current = editRef.current;
    if (!current || !editor.current) return;
    const text = editor.current.value();
    editRef.current = null; setEdit(null);
    const blank = text.trim().length === 0;
    const { draft } = current;
    if (current.elementId === null) {
      if (blank) return;
      const result = run({ type: 'addText', slideId: current.slideId, x: draft.x, y: draft.y, width: draft.width, text, fontId: draft.fontId, fontSize: draft.fontSize, bold: draft.bold, color: draft.color, align: draft.align, lineHeight: draft.lineHeight });
      if (result.ok) setSelectedId(store.getProject().slides.find(item => item.id === current.slideId)!.elements.at(-1)!.id);
    } else {
      const result = run({ type: 'updateText', slideId: current.slideId, elementId: current.elementId, text, width: draft.width, fontId: draft.fontId, fontSize: draft.fontSize, bold: draft.bold, color: draft.color, align: draft.align });
      if (result.ok && blank) setSelectedId(null);
    }
    if (!blank && draft.y + layoutText({ ...draft, text }).height > LIMITS.slideHeight) setStatus('글씨가 슬라이드 아래로 넘쳤어요. 크기를 줄이거나 상자를 넓혀 보세요.');
  }, [run, store]);

  // 입력 중이면 끝낸 뒤 다음 일을 한다. 한글 조합 중에는 강제로 끊지 않고 조합이 끝나기를 기다린다(계약 §4).
  const flushEdit = useCallback((then?: () => void) => {
    if (!editRef.current) { then?.(); return; }
    if (editor.current?.isComposing()) {
      afterComposition.current = () => { commitEdit(); then?.(); };
      // 초점을 빼면 입력기가 조합을 마치고 compositionend를 보낸다. 오지 않을 때를 대비해 시간 제한을 둔다.
      editor.current.blur();
      setTimeout(() => { const pendingAction = afterComposition.current; afterComposition.current = null; pendingAction?.(); }, 300);
      return;
    }
    commitEdit(); then?.();
  }, [commitEdit]);
  const onCompositionFinished = useCallback(() => { const pendingAction = afterComposition.current; afterComposition.current = null; pendingAction?.(); }, []);

  const selectSlide = useCallback((id: string) => { flushEdit(() => { setSlideId(id); setSelectedId(null); setPreview(null); }); }, [flushEdit]);

  // 도구를 바꿀 때 입력을 먼저 끝낸다. 그리기 모드에서는 선택을 풀어 요소가 우연히 움직이지 않게 한다.
  const changeTool = useCallback((next: ToolId | null) => {
    flushEdit(() => {
      setTool(next);
      if (next === 'draw') { setSelectedId(null); setPreview(null); setDrawMode('pen'); }
    });
  }, [flushEdit]);
  const applyStrokeStyle = useCallback((patch: StrokeStylePatch) => {
    if (selectedRef.current) run({ type: 'updateStrokeStyle', slideId: slide.id, elementId: selectedRef.current, ...patch });
  }, [run, slide.id]);
  function addStroke(stroke: NewStroke) {
    run({ type: 'addStroke', slideId: slide.id, x: stroke.x, y: stroke.y, points: stroke.points, color: pen.color, strokeWidth: pen.width });
  }
  const eraseStroke = (elementId: string) => { run({ type: 'deleteElement', slideId: slide.id, elementId }); };

  function startTextEdit(element: TextElement, point: Point | null) {
    if (readOnly) return;
    setSelectedId(element.id);
    setEdit({ slideId: slide.id, elementId: element.id, draft: element, initialText: element.text, caret: point ? caretOffsetAt(element, point.x, point.y) : null, placeholder: '', session: ++editSession.current });
  }
  // 다른 편집기의 패널이 지금 장의 글씨를 입력 상태로 연다(EditorApi.editText).
  const selectAllSession = useRef(0);
  function editTextById(elementId: string, selectAll = false) {
    if (readOnly) return;
    const target = store.getProject().slides.find(item => item.id === slide.id)?.elements.find(item => item.id === elementId);
    if (target?.type !== 'text') return;
    setSelectedId(target.id);
    const session = ++editSession.current;
    if (selectAll) selectAllSession.current = session;
    setEdit({ slideId: slide.id, elementId: target.id, draft: target, initialText: target.text, caret: null, placeholder: '', session });
  }
  // 입력 칸이 초점과 커서를 잡은 뒤(자식의 효과가 먼저 돈다)에 내용 전체를 고른다.
  useEffect(() => {
    if (!edit || selectAllSession.current !== edit.session) return;
    selectAllSession.current = 0;
    work.current?.querySelector<HTMLTextAreaElement>('textarea.text-editor')?.select();
  }, [edit]);
  // 새 글씨는 슬라이드 가운데에서 입력을 시작한다. 내용이 생기기 전에는 문서를 바꾸지 않는다.
  function addTextBox(preset: TextPreset) {
    flushEdit(() => {
      const lineHeight = DEFAULT_LINE_HEIGHT; const height = preset.fontSize * lineHeight;
      let x = (LIMITS.slideWidth - preset.width) / 2, y = (LIMITS.slideHeight - height) / 2;
      while (slide.elements.some(item => item.type === 'text' && item.x === x && item.y === y)) { x += 20; y += 40; }
      const draft: TextElement = { id: DRAFT_ID, type: 'text', x, y, width: preset.width, text: '', fontId: DEFAULT_FONT_ID, fontSize: preset.fontSize, bold: preset.bold, color: preset.color ?? suggestedTextColor(slide.background, provided), align: preset.align, lineHeight };
      setSelectedId(null);
      setEdit({ slideId: slide.id, elementId: null, draft, initialText: '', caret: 0, placeholder: preset.placeholder, session: ++editSession.current });
    });
  }
  // 입력 중에는 초안에만 적용해 확정할 때 취소 한 번으로 묶는다. 입력 중이 아니면 바로 명령을 보낸다.
  const applyStyle = useCallback((patch: TextStylePatch) => {
    const current = editRef.current;
    if (current) { const next = { ...current, draft: { ...current.draft, ...patch } }; editRef.current = next; setEdit(next); return; }
    if (selectedRef.current) run({ type: 'updateText', slideId: slide.id, elementId: selectedRef.current, ...patch });
  }, [run, slide.id]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isTyping(event) || (event.target as HTMLElement).tagName === 'SELECT') return;
      const key = event.key.toLowerCase();
      if (event.ctrlKey || event.metaKey) {
        if (key === 'z' && !event.shiftKey) { event.preventDefault(); report(store.undo()); }
        if (key === 'y' || (key === 'z' && event.shiftKey)) { event.preventDefault(); report(store.redo()); }
        return;
      }
      // 방향키: 고른 요소를 조금씩 옮긴다. 슬라이드 밖으로 다 나가는 자리면 더 가지 않고 알린다.
      const arrow = ARROWS[event.key];
      if (arrow && selected && !edit && tool !== 'draw' && !readOnly && !presentingRef.current && !overlayOpen()) {
        event.preventDefault();
        const base = nudged.current?.id === selected.id ? nudged.current : selected;
        const distance = event.shiftKey ? NUDGE_SHIFT : NUDGE;
        const moved = { ...base, x: base.x + arrow[0] * distance, y: base.y + arrow[1] * distance } as SlideElement;
        const problem = checkElement(moved, project.assetManifest);
        if (problem) { nudgeNote.current = problem.message; setStatus(problem.message); return; }
        nudged.current = moved; setPreview(moved);
        return;
      }
      if (event.key === 'Escape') {
        if (nudged.current) { nudged.current = null; setPreview(null); return; }
        if (editRef.current) flushEdit();
        else if (tool === 'draw') changeTool(null);
        else setSelectedId(null);
        return;
      }
      // 선택한 글씨에서 Enter를 누르면 바로 입력을 시작한다.
      if (event.key === 'Enter' && selectedId) {
        const target = slide.elements.find(item => item.id === selectedId);
        if (target?.type === 'text' && (event.target as HTMLElement).tagName !== 'BUTTON') { event.preventDefault(); startTextEdit(target, null); }
        return;
      }
      if ((event.key === 'Delete' || event.key === 'Backspace') && selectedId) {
        event.preventDefault();
        const result = run({ type: 'deleteElement', slideId: slide.id, elementId: selectedId });
        if (result.ok) setSelectedId(null);
      }
    };
    const onKeyUp = (event: KeyboardEvent) => { if (ARROWS[event.key]) commitNudge(); };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', commitNudge);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('keyup', onKeyUp); window.removeEventListener('blur', commitNudge); };
  });
  function commitNudge() {
    const moved = nudged.current, note = nudgeNote.current;
    nudgeNote.current = '';
    if (!moved) return;
    nudged.current = null; setPreview(null);
    const result = run({ type: 'moveElement', slideId: slide.id, elementId: moved.id, x: moved.x, y: moved.y });
    if (result.ok && note) setStatus(note);
  }

  // 요소 복사·잘라내기(같은 작품 안의 다른 장으로 옮기기, 2026-12-05). 기억한 번호를 돌려주며, 복사할 것이 없으면 null이다.
  // fromMenu: 요소 메뉴에서 눌렀다(메뉴가 열려 있어도 한다).
  function takeSelected(cut: boolean, fromMenu: boolean): string | null {
    if ((cut && readOnly) || editRef.current || presentingRef.current || (!fromMenu && overlayOpen())) return null;
    const current = store.getProject().slides.find(item => item.id === slide.id);
    const element = current?.elements.find(item => item.id === selectedRef.current);
    if (!current || !element) return null;
    const set = variant?.clipboardSet?.(element, current) ?? { elements: [element], pairs: [] };
    const token = crypto.randomUUID();
    clip.current = { token, set }; setHasClip(true);
    if (!cut) { setStatus('복사했어요. 붙여 넣을 장을 고르고 Ctrl+V를 눌러 주세요.'); return token; }
    const result = run({ type: 'deleteElement', slideId: current.id, elementId: set.elements[0].id });
    if (result.ok) { setSelectedId(null); setStatus('잘라냈어요. 붙여 넣을 장을 고르고 Ctrl+V를 눌러 주세요.'); }
    return token;
  }
  // 지금 장의 맨 앞에 붙여 넣는다. 같은 자리에 같은 요소가 있으면(같은 장에 다시 붙일 때) 겹쳐 가려지지 않게 조금씩 옮긴다.
  function pasteClip() {
    const saved = clip.current;
    if (!saved || readOnly) return;
    flushEdit(() => {
      const target = store.getProject().slides.find(item => item.id === slide.id);
      if (!target) return;
      const [first] = saved.set.elements;
      let dx = 0, dy = 0;
      const overlaps = (item: SlideElement) => item.type === first.type && item.x === first.x + dx && item.y === first.y + dy && (item.type !== 'image' || (first.type === 'image' && item.assetId === first.assetId));
      while (target.elements.some(overlaps)) { dx += 20; dy += 20; }
      const elements = saved.set.elements.map(item => ({ ...item, x: item.x + dx, y: item.y + dy }));
      const result = run({ type: 'pasteElements', slideId: target.id, elements, pairs: saved.set.pairs });
      if (!result.ok) return;
      const after = store.getProject().slides.find(item => item.id === target.id)!;
      setSelectedId(after.elements[after.elements.length - elements.length].id);
      setStatus('붙여 넣었어요.');
    });
  }
  const clipboardRef = useRef({ take: takeSelected, paste: pasteClip, token: () => clip.current?.token });
  clipboardRef.current = { take: takeSelected, paste: pasteClip, token: () => clip.current?.token };
  // Ctrl+C·Ctrl+X: 글씨 입력 칸 밖에서 요소를 골랐으면 그 요소를 기억하고 클립보드에는 표시 글자만 적는다.
  useEffect(() => {
    const onCopy = (event: ClipboardEvent) => {
      const target = event.target as HTMLElement;
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable || window.getSelection()?.toString()) return;
      const token = clipboardRef.current.take(event.type === 'cut', false);
      if (!token) return;
      event.preventDefault();
      event.clipboardData?.setData('text/plain', CLIP_PREFIX + token);
    };
    window.addEventListener('copy', onCopy); window.addEventListener('cut', onCopy);
    return () => { window.removeEventListener('copy', onCopy); window.removeEventListener('cut', onCopy); };
  }, []);
  // 요소 메뉴의 복사는 클립보드 쓰기를 시도한다. 실패해도 메뉴의 붙여넣기는 된다.
  function copyFromMenu(cut: boolean) {
    const token = takeSelected(cut, true);
    if (token) void navigator.clipboard?.writeText(CLIP_PREFIX + token).catch(() => undefined);
  }

  // 패널을 열고 닫아도 남은 영역에 슬라이드를 맞춘다.
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setFitScale(Math.max(0.1, Math.min(width / LIMITS.slideWidth, height / LIMITS.slideHeight)));
    });
    observer.observe(work.current!);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (import.meta.env.DEV) Object.assign(window, { __canvacraft: { store, assets, currentSlideId: () => slide.id, selectedId: () => selectedId } });
  }, [store, assets, slide.id, selectedId]);

  // 문서의 자료 중 사용자 사진만 '넣은 사진' 목록에 보여 준다. 되돌려도 목록에서 다시 고를 수 있게 지우지 않는다.
  useEffect(() => {
    let active = true;
    void (async () => {
      const fresh = project.assetManifest.filter(asset => !classified.current.has(asset.id));
      if (!fresh.length) return;
      fresh.forEach(asset => classified.current.add(asset.id));
      const found: Asset[] = [];
      // 템플릿의 틀 그림은 라이선스 정보가 없는 것도 있어 목록으로 구분한다.
      const templateAssets = new Set((await loadTemplates().catch(() => [] as TemplateItem[])).flatMap(item => item.assets.map(asset => asset.assetId)));
      for (const asset of fresh) {
        if (templateAssets.has(asset.id)) continue;
        // 내장 그림·배경 PNG에는 라이선스 정보가 들어 있고, 재인코딩한 사용자 사진에는 없다.
        const blob = await assets.resolve(asset.id);
        // 자료를 잃은 사진은 넣어도 빈 칸이 되므로 목록에 내놓지 않는다.
        if (!blob) continue;
        if (asset.mime === 'image/png' && readPngText(new Uint8Array(await blob.arrayBuffer()), 'License')) continue;
        found.push(asset);
      }
      if (active && found.length) setPhotos(current => [...current, ...found.filter(asset => !current.some(item => item.id === asset.id))]);
    })();
    return () => { active = false; };
  }, [project.assetManifest, assets]);

  // 새 요소는 현재 장의 맨 앞에 넣고 바로 선택한다. 기존 내용은 그대로다.
  function placeImage(asset: Asset, blob: Blob | null, box: { x: number; y: number; width: number; height: number }) {
    if (blob) assets.put(asset.id, blob);
    if (!assets.has(asset.id)) { setStatus(MISSING_PHOTO); return false; }
    // 같은 그림을 연달아 넣어도 겹쳐 가려지지 않게 조금씩 옮긴다.
    let { x, y } = box;
    while (slide.elements.some(item => item.type === 'image' && item.assetId === asset.id && item.x === x && item.y === y)) { x += 20; y += 20; }
    const result = run({ type: 'addImage', slideId: slide.id, assetId: asset.id, asset, x, y, width: box.width, height: box.height });
    if (result.ok) setSelectedId(store.getProject().slides.find(item => item.id === slide.id)!.elements.at(-1)!.id);
    return result.ok;
  }
  const photoBox = (asset: Asset) => placeInCenter(asset.pixelWidth, asset.pixelHeight, PHOTO_WIDTH, PHOTO_HEIGHT);
  const placePhoto = (asset: Asset, blob: Blob | null) => placeImage(asset, blob, photoBox(asset));

  // 끌어다 놓으면 놓은 곳에, 누르기만 하면 가운데에 넣는다.
  async function addLibraryItem(item: LibraryItem, variant?: ColorVariant, at?: Point) {
    const loaded = await loadLibraryImage(item, variant);
    if (!loaded.ok) { setStatus(loaded.message); return; }
    const box = placeInCenter(item.width, item.height, item.defaultWidth, item.defaultHeight);
    placeImage(loaded.asset, loaded.blob, at ? centeredAt(box, at) : box);
  }
  async function useProvidedBackground(background: ProvidedBackground) {
    const loaded = await loadBackgroundImage(background);
    if (!loaded.ok) { setStatus(loaded.message); return; }
    assets.put(loaded.asset.id, loaded.blob);
    run({ type: 'setBackground', slideId: slide.id, background: { kind: 'image', assetId: loaded.asset.id, fit: 'center-cover' }, asset: loaded.asset });
  }
  const usePhotoBackground = (asset: Asset) => { if (!assets.has(asset.id)) { setStatus(MISSING_PHOTO); return; } run({ type: 'setBackground', slideId: slide.id, background: { kind: 'image', assetId: asset.id, fit: 'center-cover' }, asset }); };
  const setSolid = useCallback((color: string) => { run({ type: 'setBackground', slideId: slide.id, background: { kind: 'solid', color } }); }, [run, slide.id]);

  // 파일 선택·끌어놓기·붙여넣기가 모두 이 경로를 쓴다. 실패한 파일은 작업 중인 문서를 건드리지 않는다.
  async function importFiles(files: readonly Blob[], target: 'element' | 'background' = 'element') {
    for (const file of files) {
      const imported = await importAsset(file);
      if (!imported.ok) { setStatus(imported.message); continue; }
      assets.put(imported.asset.id, imported.blob);
      if (target === 'background') { usePhotoBackground(imported.asset); setStatus('배경을 바꿨어요.'); }
      else if (placePhoto(imported.asset, null)) setStatus('사진을 넣었어요.');
    }
  }
  const importFilesRef = useRef(importFiles);
  importFilesRef.current = importFiles;
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      if (presentingRef.current || overlayOpen()) return;
      const target = event.target as HTMLElement;
      // 글씨 입력 중 Ctrl+V는 일반 글씨 붙여넣기다.
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable) return;
      const images = [...(event.clipboardData?.items ?? [])].filter(item => item.kind === 'file' && item.type.startsWith('image/')).map(item => item.getAsFile()).filter((file): file is File => !!file);
      if (images.length) { event.preventDefault(); void importFilesRef.current(images); return; }
      // 이 화면에서 복사한 요소: 클립보드의 표시 글자가 기억한 번호와 같을 때만 넣는다(그 뒤 다른 곳에서 복사한 것이 있으면 넣지 않는다).
      const text = event.clipboardData?.getData('text/plain') ?? '';
      const token = clipboardRef.current.token();
      if (token && text === CLIP_PREFIX + token) { event.preventDefault(); clipboardRef.current.paste(); }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);
  const openUpload = (target: 'element' | 'background') => { uploadTarget.current = target; uploadInput.current?.click(); };

  // 자동 저장. 첫 장이 바뀌었을 때만 작품 목록의 미리보기를 다시 만든다.
  useEffect(() => {
    if (readOnly) return;
    let thumbnailSlide: Slide | null = null;
    const known = new Set<string>();
    let persisted = false;
    const saver = createAutosave({
      getRevision: () => store.getProject().revision,
      initiallySaved: !!initiallySaved || isUntouched(store.getProject()),
      onState: (state, message) => { setSaveState(state); if (message) setStatus(message); },
      save: async () => {
        const snapshot = store.getProject();
        let thumbnail: { blob: Blob; revision: number } | undefined;
        if (snapshot.slides[0] !== thumbnailSlide) {
          const rendered = await renderSlide(snapshot.slides[0], assets.resolve, THUMBNAIL_SCALE).catch(() => null);
          if (rendered?.ok) {
            const blob = await new Promise<Blob | null>(resolve => rendered.canvas.toBlob(resolve, 'image/jpeg', 0.8));
            if (blob) { thumbnail = { blob, revision: snapshot.revision }; thumbnailSlide = snapshot.slides[0]; }
          }
        }
        const result = await filesRef.current.save(snapshot, assets.resolve, { thumbnail, knownAssets: known });
        if (result.ok && !persisted) { persisted = true; void requestPersistence(); }
        return result.ok ? result : { ok: false as const, message: result.message };
      },
    });
    autosave.current = saver;
    setSaveState(saver.getState());
    const stop = store.subscribe(() => saver.notifyChange());
    // 탭이 숨겨질 때도 저장을 시도한다. 탭 종료 이벤트에만 의존하지 않는다.
    const onHidden = () => { if (document.visibilityState === 'hidden') void saver.flush(); };
    const onLeave = (event: BeforeUnloadEvent) => { if (saver.getState() !== 'saved') event.preventDefault(); };
    document.addEventListener('visibilitychange', onHidden);
    window.addEventListener('beforeunload', onLeave);
    return () => { stop(); saver.dispose(); document.removeEventListener('visibilitychange', onHidden); window.removeEventListener('beforeunload', onLeave); };
  }, [store, assets, readOnly, initiallySaved]);

  // 저장을 마친 뒤 다음 화면으로 간다. 실패하면 내용을 잃지 않도록 먼저 묻는다.
  function afterSaved(next: () => void) {
    flushEdit(() => {
      void (async () => {
        const saved = readOnly || !autosave.current || isUntouched(store.getProject()) || await autosave.current.flush();
        if (saved) next(); else setPending({ next });
      })();
    });
  }
  function save() { flushEdit(() => { void autosave.current?.flush(); }); }
  function saveFile() { flushEdit(() => void saveFileNow()); }
  async function saveFileNow() {
    const result = await files.serialize(store.getProject(), assets.resolve);
    if (result.ok) download(result.blob, downloadName(store.getProject().title, files.extension));
    else setStatus(result.message);
  }
  async function openFile(file?: File) {
    if (!file) return;
    // 검사를 모두 통과한 뒤에만 현재 작품을 바꾼다. 실패하면 작업 중인 작품은 그대로다.
    const result = await files.deserialize(file, newId);
    if (!result.ok) { setStatus(result.message); return; }
    afterSaved(() => onOpen(result.project, result.assets, '작품 파일을 새 작품으로 열었어요.'));
  }
  async function openTemplate(template: TemplateItem) {
    try {
      const result = await deserializeProject(await loadTemplateFile(template), newId);
      if (!result.ok) { setStatus(result.message); return; }
      afterSaved(() => onOpen(result.project, result.assets, `${template.label} 템플릿을 새 작품으로 열었어요.`));
    } catch { setStatus('템플릿을 불러오지 못했어요. 다시 시도해 주세요.'); }
  }
  function present() { flushEdit(() => setPresenting({ project: store.getProject(), slideId: slide.id })); }
  function exportFile(kind: string) { flushEdit(() => void exportNow(kind)); }
  async function exportNow(kind: string) {
    const controller = new AbortController(); setExporting(controller); setStatus('파일을 만들고 있어요…');
    const snapshot = store.getProject();
    setExportNote(''); setExportProgress({ done: 0, total: snapshot.slides.length });
    const onProgress = (done: number, total: number) => { setExportProgress({ done, total }); setStatus(`파일을 만들고 있어요… ${done} / ${total}장`); };
    // 출력 라이브러리는 크므로 내려받을 때 불러온다. 앱을 연 뒤 새 버전이 배포되면 불러오지 못할 수 있다.
    const extra = variant?.exports?.find(item => item.id === kind);
    let result: ExportResult | VariantExportResult;
    try {
      result = extra ? await extra.run(snapshot, assets.resolve, { onProgress }, controller.signal, { slideId: slide.id }) : kind === 'pdf'
        ? await (await import('../export/exportPdf')).exportPdf(snapshot, assets.resolve, { onProgress }, controller.signal)
        : await (await import('../export/exportPptx')).exportPptx(snapshot, assets.resolve, kind === 'pptx' ? 'editable' : 'image', { onProgress }, controller.signal);
    } catch {
      result = fail('EXPORT_FAILED', '파일 만드는 도구를 불러오지 못했어요. 새로고침한 뒤 다시 시도해 주세요.');
    }
    setExporting(null); setExportProgress(null);
    if (!result.ok) { setStatus(result.message); setExportNote(result.message); return; }
    // 더한 형식(애니메이션의 영상)은 확장자와 완료 안내를 스스로 정한다.
    const made = result as { extension?: string; done?: string };
    download(result.blob, downloadName(snapshot.title, made.extension ?? (kind === 'pdf' ? 'pdf' : 'pptx')));
    // 내려받기 창이 상태 줄을 가리므로 창 안에도 같은 안내를 보여 준다.
    const done = [made.done ?? '파일을 내려받았어요.', ...result.warnings].join(' ');
    setStatus(done); setExportNote(done);
  }

  const actions: ElementActions | null = selected && {
    canForward: elementIndex < slide.elements.length - 1,
    canBackward: elementIndex > 0,
    duplicate() {
      flushEdit(() => {
        const result = run({ type: 'duplicateElement', slideId: slide.id, elementId: selected.id });
        // 복제본은 원본 바로 앞(배열의 다음 위치)에 놓인다.
        if (result.ok) setSelectedId(store.getProject().slides.find(item => item.id === slide.id)!.elements[elementIndex + 1].id);
      });
    },
    forward() { flushEdit(() => { run({ type: 'reorderElement', slideId: slide.id, elementId: selected.id, toIndex: elementIndex + 1 }); }); },
    backward() { flushEdit(() => { run({ type: 'reorderElement', slideId: slide.id, elementId: selected.id, toIndex: elementIndex - 1 }); }); },
    // 입력 중 삭제는 입력을 버리고 지운다. 빈 글씨 확정과 겹쳐 기록이 둘 생기지 않게 한다.
    remove() { editRef.current = null; setEdit(null); const result = run({ type: 'deleteElement', slideId: slide.id, elementId: selected.id }); if (result.ok) setSelectedId(null); },
    copy() { flushEdit(() => copyFromMenu(false)); },
    cut() { flushEdit(() => copyFromMenu(true)); },
    paste: pasteClip,
    canPaste: hasClip,
    // 그림만 좌우로 뒤집을 수 있다(2026-12-05).
    ...(selected.type === 'image' ? {
      flipped: selected.flipX === true,
      flip() { flushEdit(() => { run({ type: 'setImageFlip', slideId: slide.id, elementId: selected.id, flipX: selected.flipX !== true }); }); },
    } : {}),
  };

  const slideActions: SlideActions = {
    add() { flushEdit(() => { run(variant?.addSlide === 'copy-current' ? { type: 'duplicateSlide', slideId: slide.id } : { type: 'addSlide', afterSlideId: store.getProject().slides.at(-1)!.id }); setSelectedId(null); }); },
    duplicate(id) { flushEdit(() => { run({ type: 'duplicateSlide', slideId: id }); setSelectedId(null); }); },
    remove(id) { flushEdit(() => { run({ type: 'deleteSlide', slideId: id }); setSelectedId(null); }); },
    clear(id) { flushEdit(() => { run({ type: 'clearSlide', slideId: id }); setSelectedId(null); }); },
    move(id, toIndex) { flushEdit(() => { run({ type: 'reorderSlide', slideId: id, toIndex }); }); },
  };

  const onCanvasError = useCallback((message: string) => setStatus(message), []);

  const api: EditorApi = { perform: action => flushEdit(() => { report(action()); }), readOnly, slide, setStatus, editText: editTextById };
  const variantTool = variant?.tool;
  const tools = variantTool ? TOOLS.map(item => item.id === 'template' ? { ...item, label: variantTool.label, icon: variantTool.icon } : item) : undefined;
  const slideExtras = variant?.slideList?.extraItems;
  const Underlay = variant?.Underlay;
  const panel = tool === 'elements' ? <ElementsPanel onAdd={(item, variant, at) => void addLibraryItem(item, variant, at)} onError={onCanvasError} />
    : tool === 'template' ? (variantTool ? variantTool.panel(api) : <TemplatePanel onTemplate={template => void openTemplate(template)} onError={onCanvasError} />)
    : tool === 'upload' ? <UploadPanel photos={photos} resolve={assets.resolve} onUpload={() => openUpload('element')} onPick={asset => { placePhoto(asset, null); }} photoBox={photoBox} onDropPhoto={(asset, at) => { placeImage(asset, null, centeredAt(photoBox(asset), at)); }} />
    : tool === 'background' ? <BackgroundPanel current={slide.background} photos={photos} resolve={assets.resolve} onSolid={setSolid} onProvided={background => void useProvidedBackground(background)} onPhoto={usePhotoBackground} onUpload={() => openUpload('background')} onError={onCanvasError} />
    : tool === 'text' ? <TextPanel onAdd={addTextBox} />
    : <DrawPanel mode={drawMode} pen={pen} onMode={setDrawMode} onPen={setPen} onExit={() => changeTool(null)} />;

  return <div className="app" onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); const files = [...event.dataTransfer.files]; if (files.length) void importFiles(files); }}>
    <TopBar title={title} onTitle={setTitle} onTitleCommit={() => run({ type: 'renameProject', title })} saveState={readOnly ? '읽기 전용' : isUntouched(project) ? '새 작품' : SAVE_LABEL[saveState]}
      canUndo={store.canUndo() || !!edit} canRedo={store.canRedo()} onUndo={() => flushEdit(() => report(store.undo()))} onRedo={() => flushEdit(() => report(store.redo()))}
      onOpenFile={() => openInput.current?.click()} onSaveFile={saveFile} onSave={save} readOnly={readOnly} saveDisabled={readOnly || saveState === 'saved' || saveState === 'saving'} onHome={() => afterSaved(onHome)} onNew={() => afterSaved(onNew)}
      exporting={!!exporting} exportProgress={exportProgress} exportNote={exportNote} onOpenDownload={() => setExportNote('')} onExport={exportFile} onCancelExport={() => exporting?.abort()} onPresent={present} presentLabel={variant?.present?.label} extraFormats={variant?.exports} hideBuiltinFormats={variant?.ownExportsOnly} />
    <input ref={openInput} data-testid="open-file" type="file" accept={`.${files.extension}`} hidden onChange={event => { void openFile(event.target.files?.[0]); event.target.value = ''; }} />
    <input ref={uploadInput} data-testid="upload-file" type="file" accept="image/png,image/jpeg,image/webp" multiple hidden onChange={event => { void importFiles([...(event.target.files ?? [])], uploadTarget.current); event.target.value = ''; }} />
    <div className="workspace">
      <ToolRail tools={tools} active={tool} onChange={changeTool} panel={panel} disabled={readOnly} />
      <main className="stage-area">
        <div className="selection-row">
          {!readOnly && <SelectionBar actions={actions} textStyle={edit?.draft ?? (selected?.type === 'text' ? selected : null)} onStyle={applyStyle} strokeStyle={selected?.type === 'stroke' ? selected : null} onStrokeStyle={applyStrokeStyle} />}
          <p className="status" role="status">{readOnly ? (value.lock.reason === 'other-tab' ? '다른 탭에서 편집 중이라 읽기만 할 수 있어요.' : '이 브라우저에서는 편집할 수 없어요. Chrome이나 Edge를 써 주세요.') : status}</p>
        </div>
        <div ref={work} className="work" data-testid="work" onPointerDownCapture={event => { if ((event.target as HTMLElement).tagName !== 'TEXTAREA') flushEdit(); }} onPointerDown={event => { if (event.target === event.currentTarget) setSelectedId(null); }}>
          <div className="paper-wrap" style={{ width: LIMITS.slideWidth * scale, height: LIMITS.slideHeight * scale }}>
            <SlideCanvas slide={slide} preview={preview} hiddenId={edit?.elementId} scale={scale} assets={assets} onError={onCanvasError} companions={preview && variant?.companions ? variant.companions(preview, slide) : undefined} underlay={Underlay && <Underlay slide={slide} slides={project.slides} resolve={assets.resolve} />} />
            {tool === 'draw'
              ? <DrawLayer slide={slide} scale={scale} mode={drawMode} color={pen.color} strokeWidth={pen.width} onStroke={addStroke} onErase={eraseStroke} />
              : <SelectionLayer slide={slide} manifest={project.assetManifest} selected={edit ? edit.draft : selected} preview={preview} scale={scale} onSelect={setSelectedId} onPreview={setPreview} onCommit={run} editing={!!edit}
                onMenu={(x, y) => setElementMenu({ x, y })} onEditText={(element, point) => startTextEdit(element, point)} />}
            {edit && <TextEditor key={edit.session} ref={editor} draft={edit.draft} scale={scale} initialText={edit.initialText} caret={edit.caret} placeholder={edit.placeholder}
              onInput={text => { const current = editRef.current; if (current) { const next = { ...current, draft: { ...current.draft, text } }; editRef.current = next; setEdit(next); } }}
              onCommitRequest={() => flushEdit()} onCompositionFinished={onCompositionFinished} />}
          </div>
        </div>
        <div className="bottom">
          <SlideList slides={project.slides} currentId={slide.id} resolve={assets.resolve} onSelect={selectSlide} actions={slideActions} readOnly={readOnly}
            addLabel={variant?.slideList?.addLabel} badge={variant?.slideList?.badge} extraItems={slideExtras && (item => slideExtras(item, api))} />
          <div className="zoom" aria-label="화면 배율">
            <input type="range" aria-label="화면 배율" min={ZOOM_MIN} max={ZOOM_MAX} step={1} value={Math.round(scale * 100)} onChange={event => setZoom(Number(event.target.value) / 100)} />
            <span className="zoom-value" data-testid="zoom-value">{Math.round(scale * 100)}%</span>
            {variant?.zoomExtra}
            <button className="icon-only" aria-label="화면 맞춤" title="화면 맞춤" aria-pressed={zoom === 'fit'} onClick={() => setZoom('fit')}><Icon name="fit" size={18} /></button>
            <button className="icon-only" aria-label="전체 화면" title="전체 화면" onClick={() => { if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen(); }}><Icon name="full" size={18} /></button>
          </div>
        </div>
      </main>
    </div>
    {pending && <div className="dialog-backdrop"><div className="dialog" role="alertdialog" aria-modal="true" aria-label="저장 실패">
      <h2>지금 작품을 저장하지 못했어요</h2>
      <p>이대로 넘어가면 마지막 변경이 사라질 수 있어요. 원본 파일을 내려받아 두면 나중에 다시 열 수 있어요.</p>
      <div className="dialog-actions">
        <button className="primary" onClick={() => void saveFileNow().then(() => { pending.next(); setPending(null); })}>원본 내려받고 넘어가기</button>
        <button className="outline" onClick={() => { pending.next(); setPending(null); }}>저장하지 않고 넘어가기</button>
        <button className="outline" onClick={() => setPending(null)}>취소</button>
      </div>
    </div></div>}
    {presenting && (variant?.present
      ? variant.present.render({ project: presenting.project, slideId: presenting.slideId, onClose: slideId => { setPresenting(null); selectSlide(slideId); } })
      : <Presenter project={presenting.project} startSlideId={presenting.slideId} resolve={assets.resolve} onClose={slideId => { setPresenting(null); selectSlide(slideId); }} />)}
    {elementMenu && actions && <Menu anchor={elementMenu} label="요소 메뉴" onClose={() => setElementMenu(null)} items={menuItems(actions)} />}
  </div>;
}
