// 영상 편집기 진입점(영상 기획안 §2). 시작 화면에서 처음 들어올 때 불러온다(지연 로딩).
// 화면: 영상 작품 목록 ↔ 영상 편집기. 새로고침하면 기억한 작품으로 돌아온다.
// 내장 밈·소리 목록(builtins.ts)을 먼저 읽는다. 문서 검사가 그 목록으로 밈·음악 ID를 확인하기 때문이다.
import { useCallback, useEffect, useRef, useState } from 'react';
import { remember } from '../app/currentProject';
import { copyTitle } from '../domain/project';
import { VIDEO_LIMITS } from '../domain/videoLimits';
import { createVideoProject, EMPTY_CATALOG } from '../domain/videoProject';
import type { BuiltinCatalog, Orientation, VideoProject } from '../domain/videoTypes';
import { createVideoStore } from '../state/videoStore';
import { acquireSession, VIDEO_LOCKS } from '../storage/locks';
import { loadBuiltins, type Builtins } from './builtins';
import { storeUserMeme, storeVerifiedMedia } from './mediaStore';
import { storeVerifiedSound } from './soundStore';
import { openVideoProject, saveVideoProject } from './videoDatabase';
import { downloadOriginal, VideoEditor, type VideoSession } from './VideoEditor';
import { deserializeVideoProject } from './videoFile';
import { VideoHome } from './VideoHome';
import { NewVideoDialog } from './NewVideoDialog';
import { readLengthLimit } from './lengthSetting';

const newId = () => crypto.randomUUID();
const now = () => new Date().toISOString();

type Screen = { kind: 'loading' } | { kind: 'home'; note?: string; key: number } | { kind: 'editor'; session: VideoSession; note?: string; saved: boolean; key: number };

export function VideoApp({ resumeId, onStart }: { resumeId: string | null; onStart: () => void }) {
  const [screen, setScreen] = useState<Screen>({ kind: 'loading' });
  // undefined: 읽는 중, null: 읽지 못함(밈·음악 없이 편집은 된다).
  const [builtins, setBuiltins] = useState<Builtins | null | undefined>(undefined);
  // 새 작품: 작품 목록의 새 작품과 편집기의 파일 → 새 작품 모두 방향(가로 영상·쇼츠)을 먼저 고른다. 취소하면 지금 화면 그대로다.
  const [choosing, setChoosing] = useState(false);
  const key = useRef(0);
  const current = useRef<VideoSession | null>(null);
  const closeCurrent = useCallback(() => { current.current?.lock.release(); current.current = null; }, []);
  useEffect(() => closeCurrent, [closeCurrent]);
  useEffect(() => { void loadBuiltins().then(setBuiltins, () => setBuiltins(null)); }, []);
  const catalog: BuiltinCatalog = builtins?.catalog ?? EMPTY_CATALOG;

  const show = useCallback(async (project: VideoProject, note: string | undefined, saved: boolean) => {
    closeCurrent();
    const lock = await acquireSession(project.id, VIDEO_LOCKS);
    const session = { store: createVideoStore(project, { newId, now, readOnly: lock.readOnly, catalog, lengthLimit: readLengthLimit }), lock };
    current.current = session;
    remember({ kind: 'video', id: project.id });
    setScreen({ kind: 'editor', session, note, saved, key: ++key.current });
  }, [closeCurrent, catalog]);
  const showHome = useCallback((note?: string) => { closeCurrent(); remember(null); setScreen({ kind: 'home', note, key: ++key.current }); }, [closeCurrent]);
  const showNew = useCallback(() => setChoosing(true), []);
  const createNew = useCallback((orientation: Orientation) => { setChoosing(false); void show(createVideoProject(newId, now, undefined, orientation), undefined, true); }, [show]);
  const chooser = choosing && <NewVideoDialog onChoose={createNew} onClose={() => setChoosing(false)} />;
  const openSaved = useCallback(async (projectId: string, note: string) => {
    const opened = await openVideoProject(projectId, catalog);
    if (opened.ok) await show(opened.project, note, true);
    else showHome(opened.message);
  }, [show, showHome, catalog]);
  // 원본 파일: 검사를 모두 통과한 뒤 영상 바이트를 저장소에 넣고 새 작품으로 연다. 실패하면 지금 화면은 그대로다.
  const openFile = useCallback(async (file: File): Promise<string | null> => {
    const result = await deserializeVideoProject(file, newId, catalog);
    if (!result.ok) return result.message;
    for (const [id, blob] of result.media) {
      const stored = await storeVerifiedMedia(id, blob);
      if (!stored.ok) return stored.message;
    }
    // 사용자 밈 바이트도 이 컴퓨터에 둔다. 내 밈 보관함에는 넣지 않는다(이 작품 안에서만 쓰인다).
    for (const [id, blob] of result.memes) {
      const stored = await storeUserMeme(id, blob);
      if (!stored.ok) return stored.message;
    }
    // 사용자 소리도 저장소에 넣는다. 이 컴퓨터의 "내 효과음"에는 저절로 넣지 않는다(작품 안에서만 쓴다).
    for (const [id, blob] of result.sounds) {
      const stored = await storeVerifiedSound(id, blob);
      if (!stored.ok) return stored.message;
    }
    await show(result.project, '작품 파일을 새 작품으로 열었어요.', false);
    return null;
  }, [show, catalog]);
  const downloadSaved = useCallback(async (projectId: string) => {
    const opened = await openVideoProject(projectId, catalog);
    return opened.ok ? downloadOriginal(opened.project) : opened.message;
  }, [catalog]);
  // 작품 복제(2026-12-05): 문서만 새 번호·"사본" 이름으로 저장한다. 영상·밈·소리 바이트는 두 작품이 함께 쓴다
  // (작품을 지우면 어느 작품도 쓰지 않는 바이트만 지운다, videoDatabase.ts removeOrphanMedia). 만든 이름이나 실패 안내를 돌려준다.
  const duplicateSaved = useCallback(async (projectId: string, thumbnail: Blob | null): Promise<{ ok: true; title: string } | { ok: false; message: string }> => {
    const opened = await openVideoProject(projectId, catalog);
    if (!opened.ok) return opened;
    const time = now();
    const copy: VideoProject = { ...opened.project, id: newId(), revision: 0, title: copyTitle(opened.project.title, VIDEO_LIMITS.titleCodePoints), createdAt: time, updatedAt: time };
    const saved = await saveVideoProject(copy, { thumbnail: thumbnail ? { blob: thumbnail, revision: 0 } : undefined });
    return saved.ok ? { ok: true, title: copy.title } : saved;
  }, [catalog]);

  const started = useRef(false);
  useEffect(() => {
    if (builtins === undefined || started.current) return;
    started.current = true;
    if (resumeId) void openSaved(resumeId, '저장된 작품을 열었어요.');
    else showHome(builtins === null ? '밈·음악 목록을 불러오지 못했어요. 영상과 자막은 쓸 수 있어요.' : undefined);
  }, [builtins, resumeId, openSaved, showHome]);

  if (screen.kind === 'loading') return <p className="status" role="status">작품을 준비하고 있어요…</p>;
  if (screen.kind === 'home') return <><VideoHome key={screen.key} note={screen.note} onStart={() => { closeCurrent(); remember(null); onStart(); }} onNew={showNew}
    onOpen={id => void openSaved(id, '저장된 작품을 열었어요.')} onFile={file => void openFile(file).then(problem => { if (problem) showHome(problem); })} onDownload={downloadSaved} onDuplicate={duplicateSaved} />{chooser}</>;
  return <><VideoEditor key={screen.key} value={screen.session} builtins={builtins ?? null} initialNote={screen.note} initiallySaved={screen.saved}
    onHome={() => showHome()} onNew={showNew} onOpenFile={openFile} />{chooser}</>;
}
