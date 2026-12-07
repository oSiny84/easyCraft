# CanvaCraft 영상 편집기 V1 데이터·명령·저장·출력 계약

작성일: 2026-11-07. 갱신: 2026-11-09(V2 측정 결과 반영, [VIDEO_PHASE2_RESULTS.md](VIDEO_PHASE2_RESULTS.md)), 2026-12-04(효과음 따로 넣기 1단계, 검토서 [VIDEO_SOUND_EFFECTS_REVIEW.md](VIDEO_SOUND_EFFECTS_REVIEW.md))

상태: **V7까지 구현(2026-11-09).** 아래 §9 V3~V7 행에 구현 범위와 미룬 것을 적었다. 원래는 구현 전 계약으로, [VIDEO_EDITOR_PLAN.md](VIDEO_EDITOR_PLAN.md)(이하 기획안) §4~§7의 초안을 필드·명령·실패 조건·상한·저장·출력 규칙으로 확정한 문서다. V1 작성 때는 코드·측정 없이 썼고, 2026-11-09에 V2 측정(개발 PC 1대, 합성 영상)으로 "V2에서 결정" 8개를 채웠다. 그중 작품 길이 상한과 공식 지원 형식은 **잠정**이다. 같은 날 RAM 8GB 가상 PC(그래픽 가속 없음)에서 출력 시간은 목표 안이었지만 메모리가 목표를 넘었고 원인을 아직 찾지 않았다. 기획안 §4~§7과 이 문서가 다르면 이 문서가 우선하며, 달라진 점은 §10에 모았다.

슬라이드 편집기 계약은 [contracts.md](contracts.md)다. 두 편집기가 같은 규칙을 쓰는 곳은 "슬라이드 계약 §n과 같다"로만 적고 다시 쓰지 않는다. 이 문서에서 "슬라이드 계약"은 contracts.md를 뜻한다.

## 1. 적용 범위와 문서 관계

| 구분 | 내용 |
|---|---|
| 사용자 결정(2026-11-07, 기본값으로 확정) | 밈은 움직이는 스티커 또는 소리 든 짧은 밈 영상이다. 밈·효과음·음악은 자리 표시 자산으로 개발하고 V6 전까지 출처를 다시 묻는다. 가로·세로 작품 모두 지원하며 첫 영상의 방향으로 정한다(2026-11-22부터는 새 작품을 만들 때 가로 영상·쇼츠 중에서 고른다, §2 orientation). 작품 길이 상한 10분. 영상 바이트는 브라우저 저장소에 복사한다. 사진 조각은 넣지 않는다. WebM으로 낼 때 결과 창에 형식을 보여 준다. 시작 화면 최근 작품 6개. 전체 목록은 §10 |
| 이 문서 | 영상 작품의 데이터 필드, 모든 편집 명령과 취소 단위, 검사와 상한, 미디어 입력·저장·삭제, 미리보기·출력 규칙, 시작 화면이 두 편집기를 구분하는 방법 |
| 슬라이드 계약에서 그대로 쓰는 것 | 상태 소유자 원칙(§2), 글씨 줄 배치·글꼴 등록표·IME·빈 글씨 규칙(§3 텍스트), 취소 기록의 revision·메모리 규칙(§4), 색·ID 형식(§5), 자동 저장 시점과 잠금 순서(§6), 파일명 처리와 네트워크 금지(§8) |
| V2 결정(2026-11-09) | 스티커 애니메이션 WebP, 영상 바이트 OPFS, Mediabunny 1.62.1, 영상 8Mbps, 길이 상한 10분(잠정), `.canvavideo` 자체 STORE ZIP 스트리밍, MP4 우선 + WebM 대체(잠정), Worker가 소리를 직접 합산. §10 둘째 표 |

슬라이드 편집기의 코드·문서·시험은 이 계약으로 바뀌지 않는다. 바뀌어야 하는 곳(시작 화면 추가, `src/state/store.ts` 일반화, 캔버스 크기 인자화, CSP·실행 파일 MIME)은 §9의 V3·V8에 적고 각 단계에서 슬라이드 쪽 시험 전체가 통과하는 것을 조건으로 한다.

### 기능 ↔ 계약 대조표 (V1 완료 기준)

기획안 §1의 포함 기능이 모두 데이터·명령·화면 조작·출력 규칙에 연결되는지 확인하는 표다.

| 기능 | 저장 필드 | 명령 | 어린이의 조작 | 출력 규칙 |
|---|---|---|---|---|
| 영상 가져오기 | Media, Clip, VideoProject.orientation·fps | addClip | 파일 선택·끌어놓기 | §8 조각 → 출력 프레임 대응 |
| 자르기·다듬기·지우기·순서 | Clip.inMs·outMs, clips 순서 | splitClip, trimClip, deleteClip, reorderClip | 재생 막대에서 자르기, 조각 끝 끌기, 지우기, 메뉴로 순서 | §3 작품 시각 계산, §4 겹침 요소 따라가기 |
| 자막 | CaptionOverlay | addCaption, updateCaption, setOverlayTime, moveOverlay, resizeOverlay, reorderOverlay, duplicateOverlay, deleteOverlay | 글씨 입력, 끌기, 보이는 시간 −/+, 지금부터, 타임라인 막대 끌기 | §8 layoutText 1.5배 그리기, 반투명 띠 |
| 움직이는 스티커 | MemeOverlay(memeKind='sticker') | addMeme, setOverlayTime, moveOverlay, resizeOverlay, reorderOverlay, duplicateOverlay, deleteOverlay | 밈 카드 끌어놓기, 크기, 보이는 시간 | §3 반복 프레임 식, §8 프레임 합성 |
| 밈 영상 | MemeOverlay(memeKind='clip'), soundOn | 위와 같음 + setMemeSound | 소리 켜기/끄기 | §8 둘째 해독기, 소리 섞기 |
| 밈에 붙은 효과음 | Meme.soundId(내장 목록), MemeOverlay.soundOn | setMemeSound | 소리 켜기/끄기(밈 영상 소리와 함께) | §8 startMs에 1회 |
| 소리 파일 가져오기·내 효과음(2026-12-04 2단계) | VideoProject.soundManifest(UserSound), SoundOverlay.soundId(64자리 hex) | addSound(userSound) | 소리 도구 `파일에서 가져오기`, 끌어놓기, 내 효과음 카드(넣기·들어 보기·지우기) | §6 소리 가져오기, §8 startMs에 1회 × volume |
| 효과음 따로 넣기(2026-12-04 추가) | SoundOverlay(soundId, volume) | addSound, setSoundVolume, setOverlayTime(시작만), deleteOverlay | 소리 도구 효과음 칸 카드(재생 막대 위치에 넣기), 들어 보기, 타임라인 막대 끌기, 크기 2단계, 지금부터 | §3 효과음 시간 규칙, §8 startMs에 1회 × volume |
| 조각 빠르기(2026-11-10 추가) | Clip.speed | setClipSpeed | 조각 설정 줄의 빠르기 고르기(0.5·1·1.5·2·4배) | §3 작품 시각, §8 미리보기 재생 속도·출력 소리 다시 표본화 |
| 화면 꽉 채우기(2026-12-05 추가) | Clip.fit | setClipFit | 조각 설정 줄의 `꽉 채우기` 단추 | §3 영상 조각의 화면 맞춤, §8 미리보기와 출력이 같은 `frameRect` |
| 조각 복제(2026-12-05 추가) | (필드 없음) | duplicateClip | 조각 설정 줄의 복제 단추 | §4 겹침 요소 따라가기 |
| 자막 테두리(2026-12-05 추가) | CaptionOverlay.backdrop = 'outline' | addCaption, updateCaption | `테두리 자막 추가`, 설정 줄의 `테두리` 단추 | §3 자막 그림 |
| 한 장면씩 옮기기·쇼츠 길이 안내(2026-12-05 추가) | (문서 아님) | — | 재생 단추 양옆의 단추와 ←/→(Shift와 함께는 1초). 세로 작품이 3분을 넘으면 `쇼츠는 3분까지예요` | §3 프레임 시각 |
| 원본 소리·배경음악 | Clip.muted, AudioSettings | setClipMuted, setAudio | 조각 소리 켜기/끄기, 원본 크기 3단계, 음악 카드·크기 | §8 소리 섞기 |
| 미리보기 | (문서 아님) | — | 재생·일시정지·재생 막대 끌기 | §8 미리보기 허용 오차 |
| 작품 저장·다시 열기 | VideoProject 전체, VideoProjectSummary | — | 자동 저장, 작품 목록 | §6 |
| 원본 파일 | `.canvavideo` | — | 파일 메뉴 원본 저장·열기 | §6 |
| 내보내기 | (문서 아님) | — | 내보내기 버튼, 진행률·취소, 결과 창 | §8 |
| 되돌리기 | 기록 | undo, redo | Ctrl+Z, 버튼 | §4 |
| 시작 화면 | `canvacraft.current-project` 값 형식, 두 저장소의 요약 | — | 타일 2개, 최근 작품 6개 | §6 |

## 2. 상태의 소유자와 저장 객체

문서 변경은 dispatch·undo·redo만 수행한다(슬라이드 계약 §2와 같다). 재생 위치, 선택, 활성 도구, 타임라인 확대율, 해독기·`<video>` 요소, 미리보기 프레임, 되돌리기 기록은 문서 원본이 아니다. 영상·소리의 실제 바이트는 문서 밖에 해시로 참조한다.

| 객체 | 저장 필드와 의미 |
|---|---|
| VideoProject | schemaVersion=1, kind='video', id, title, revision, createdAt, updatedAt, orientation, fps, clips, overlays, audio, mediaManifest, memeManifest(선택, 2026-12-04) |
| orientation | 'landscape'(논리 1280×720, 출력 1920×1080) 또는 'portrait'(논리 720×1280, 출력 1080×1920). 새 작품을 만들 때 고른다(`새 작품` → 가로 영상 = 'landscape', 쇼츠 = 'portrait', `src/video/NewVideoDialog.tsx`). 그 뒤로 어떤 명령도 바꾸지 않는다. 방향이 다른 영상은 contain으로 맞추고 여백은 검은색이다(§3). 2026-11-22 사용자 요청(아이가 쇼츠로 편집하는 곳을 찾지 못함)으로 바꿨다. 그 전에는 새 작품이 'landscape'이고 clips가 비어 있을 때 addClip이 첫 영상의 표시 크기로 정했다. 필드와 값은 그대로라 schemaVersion 1을 유지하고 v0.0.5와 서로 열린다. 다만 v0.0.5는 이 판에서 만든 빈 작품에 첫 영상을 넣으면 옛 규칙대로 방향을 다시 정한다(v0.0.5 코드 기준, 실행해 보지 않음) |
| fps | 24·25·30 중 하나. 새 작품은 30. clips가 비어 있을 때 addClip이 첫 영상에서 정한다. 영상 프레임률 f가 40보다 크면 40 이하가 될 때까지 절반으로 줄이고(60→30, 50→25, 120→30), 24·25·30 중 가장 가까운 값으로 반올림한다(23.976→24, 29.97→30). 그 뒤 추가하는 조각은 바꾸지 않는다 |
| Clip | id, mediaId, inMs, outMs, muted, speed(선택), fit(선택). fit은 'cover'(화면 꽉 채우기) 하나뿐이고 **다 보이게(contain)는 저장하지 않는다**(필드가 없으면 contain, `fit: 'contain'`은 검사에서 거부). 2026-12-05 사용자 요청으로 추가했으며 schemaVersion은 1을 유지한다: fit이 없는 문서는 이전과 같고, fit을 쓴 문서는 v0.0.8 이하가 알 수 없는 값으로 거부한다. speed는 0.5·1.5·2·4 중 하나이고 **1배는 저장하지 않는다**(필드가 없으면 1배, `speed: 1`은 검사에서 거부). 2026-11-10 사용자 요청으로 추가했으며 schemaVersion은 1을 유지한다: speed가 없는 문서는 이전과 같고, speed를 쓴 문서는 v0.0.3 이하가 알 수 없는 값으로 거부한다. inMs·outMs는 원본 영상 안의 구간(정수 ms, 0 ≤ inMs < outMs ≤ Media.durationMs). muted 기본 false. clips 배열 순서가 재생 순서다. 조각의 작품 안 시작 시각은 앞 조각 길이의 합으로 계산하고 저장하지 않는다 |
| Overlay 공통 | id, type('caption'·'meme'·'sound'), startMs, durationMs. 자막·밈은 x, y, width를 더 갖는다. startMs·durationMs는 작품 시각의 정수 ms. overlays 배열 순서가 뒤→앞 그리기 순서다(자막·밈·효과음을 한 배열에 두고, 효과음은 그리지 않는다) |
| CaptionOverlay | 공통 + text, fontId, fontSize, bold, color, align, lineHeight, backdrop('none'·'band'·'outline'. 'outline'은 글씨 테두리로 2026-12-05에 추가했고, 쓴 문서는 v0.0.8 이하가 거부한다). 높이는 저장하지 않고 layoutText로 계산한다(슬라이드 TextElement와 같다) |
| MemeOverlay | 공통 + height, memeId, memeKind('sticker' 또는 'clip'), soundOn(기본 true). memeKind는 내장 목록(사용자 밈은 memeManifest 항목)의 kind를 복사한 값이며 검사에서 일치해야 한다. 밈 검사는 내장 목록을 먼저 보고, 없으면 그 작품의 memeManifest를 본다. 반복 여부는 저장하지 않는다(항상 반복, §3) |
| SoundOverlay(2026-12-04) | id, type='sound', startMs, durationMs, soundId(내장 효과음 ID 또는 사용자 소리 ID. 64자리 hex면 soundManifest에서, 아니면 내장 목록에서 찾는다), volume(0.5 또는 1). **좌표가 없다**(x·y·width 필드가 있으면 거부). durationMs는 그 소리의 길이와 같아야 한다. 화면에 그리지 않고 화면에서 고르지 않으며 타임라인 막대로만 고른다. 효과음 요소를 쓰지 않은 작품은 문서 모양이 전과 같다. 쓴 작품은 v0.0.8 이하에서 "알 수 없는 자막·밈 종류예요"로 열리지 않는다(schemaVersion 1 유지, RELEASE.md 되돌리기 절) |
| AudioSettings | originalVolume(0, 0.5, 1 중 하나. 기본 1), musicId(내장 음악 ID 또는 null. 기본 null), musicVolume(0, 0.5, 1 중 하나. 기본 0.5) |
| Media | id(원본 파일 바이트의 **조각 해시**, 64자리 hex. 8MiB 조각마다 SHA-256을 구해 순서대로 이어 붙인 바이트의 SHA-256. 마지막 조각은 남은 길이. `crypto.subtle.digest`가 입력 전체를 메모리에 받아 2GiB 파일을 한 번에 해시할 수 없기 때문이다. 슬라이드 사진 id(전체 SHA-256)와 계산법이 다르며 두 저장소는 id를 섞지 않는다), mime('video/mp4', 'video/quicktime', 'video/webm' 중 하나), byteLength, durationMs, width, height(회전을 적용한 표시 크기), rotation(0·90·180·270. 컨테이너가 알려 준 값), fps(원본 값, 소수 허용), hasAudio, videoCodec(예: 'avc1.64001f', 'hvc1.1.6.L93.B0', 'vp09.00.10.08'), audioCodec('mp4a.40.2', 'opus' 등, 없으면 null) |
| soundManifest(2026-12-04, 효과음 2단계) | 선택 필드. UserSound 배열: id(저장한 WAV 바이트의 SHA-256, 64자리 hex), byteLength(= 44 + 표본 수 × channels × 2), durationMs(100~15,000), channels(1·2). **효과음 요소가 쓰는 사용자 소리만** 둔다: 명령이 끝날 때 쓰지 않는 항목을 빼고, 다 빠지면 값이 undefined가 되어 저장·원본 파일에서 필드가 빠진다(앞 버전이 연다). 메모리의 작품에는 `soundManifest: undefined` 자리가 남을 수 있다(기록이 내용을 펼쳐 합치므로 자리를 둬야 지운 목록이 남지 않는다, `videoStore.ts videoContentOf`). 원본 파일명은 저장하지 않는다. 이 필드를 쓴 작품은 v0.0.8 이하에서 "알 수 없는 값"으로 열리지 않는다 |
| mediaManifest | Media 배열. 조각에서 지운 영상도 작품을 지울 때까지 남겨 다시 넣을 수 있게 한다(슬라이드의 assetManifest와 같은 규칙) |
| memeManifest | 사용자 밈(UserMeme) 배열. **선택 필드이며 사용자 밈이 없으면 저장하지 않는다**(2026-12-04, [VIDEO_USER_MEME_REVIEW.md](VIDEO_USER_MEME_REVIEW.md) 조건 01). 있으면 비어 있지 않고, 항목마다 자막·밈이 그 id를 써야 한다. 밈을 지우는 명령은 같은 명령 안에서 쓰지 않는 항목을 뺀다(`videoApply.ts` finish). 그래서 사용자 밈을 모두 지운 작품은 v0.0.8 이하에서도 열린다. 편집 중의 작품 값에는 키가 undefined로 남을 수 있고(공통 틀 history.ts가 내용을 작품 위에 펼치기 때문), 저장소·원본 파일에는 `storedVideoProject`가 키를 뺀다. schemaVersion은 1 그대로다 |
| UserMeme | id(저장한 바이트 전체의 SHA-256, 64자리 hex. 영상 Media의 조각 해시와 다르다), kind, mime, byteLength, width, height, durationMs. **1단계는 kind 'sticker', mime 'image/webp', durationMs 0(멈춘 그림)만 받는다.** 바이트는 문서 밖 OPFS `canvacraft-video/memes/<id>`에 있다(§6). 내장 밈 ID는 64자리 hex가 될 수 없어(§2 내장 목록 검사) 두 종류가 겹치지 않는다 |
| VideoProjectSummary | projectId, kind='video', title, updatedAt, revision, durationMs, thumbnailRevision, thumbnail(첫 조각 첫 프레임의 320×180 또는 180×320 JPEG). 미리보기는 삭제·재생성 가능한 파생 저장물이다 |

내장 자산 목록(밈·효과음·음악)은 문서가 아니라 앱 파일이다. 문서는 ID로만 참조한다.

| 내장 목록 | 위치와 필드 |
|---|---|
| 밈 | `public/memes/manifest.json`: schemaVersion, packId, version, assets[]. 각 항목은 id(`^[a-z0-9-]{1,64}$`), kind('sticker'·'clip'), label, category('cat'·'dog'·'reaction'·'effect'), tags[], file, durationMs, width, height, fps(스티커의 프레임률), hasSound, soundId(효과음 ID 또는 null), sha256, license, hidden(선택). `src/assets/library.ts`처럼 파일을 받은 뒤 형식·크기·해시를 확인하고 틀리면 그 밈을 쓸 수 없는 것으로 처리한다 |
| 효과음·음악 | `public/sounds/manifest.json`: sfx[]와 music[]. 항목은 id, label, file, durationMs, sha256, license. 모두 48kHz로 미리 변환한 파일만 넣는다. 효과음은 밈의 soundId와 효과음 요소(SoundOverlay.soundId)가 함께 쓴다. 문서 검사는 `BuiltinCatalog.sfx(id)`로 길이를 찾는다. 내장 ID는 64자리 hex를 쓰지 않는다(나중에 넣을 사용자 소리 ID와 겹치지 않게, `tests/contracts/videoBuiltins.spec.ts`) |
| 삭제 금지 | 한 번 배포한 밈·소리 ID는 목록에서 지우지 않는다. 패널에서 빼려면 hidden=true로 숨긴다. 저장된 작품이 ID로 참조하기 때문이다. 음악 목록은 애니메이션 편집기도 함께 쓰며([animation-contracts.md](animation-contracts.md) §2) 이 규칙이 애니메이션 작품에도 적용된다 |

되돌리기가 복원하는 내용(VideoProjectContent)은 title, orientation, fps, clips, overlays, audio, mediaManifest, memeManifest다. revision·updatedAt은 내용과 분리한다(슬라이드 계약 §4).

## 3. 시간·좌표·자막·밈 규칙

### 작품 시각과 출력 프레임

- 조각 길이 L_c = round((outMs − inMs) / speed)(speed 없으면 1배, 반올림은 0.5에서 올림). 작품 길이 total = Σ L_c. 조각이 없으면 0이다.
- 출력 프레임 k(0부터)의 시각은 마이크로초 정수 t_k = ⌊k × 1,000,000 / fps⌋이고, 겹침 요소 비교에는 ms 단위 ⌊t_k / 1000⌋을 쓴다. 출력 프레임 수는 ⌈total × fps / 1000⌉이다.
- 프레임 k가 보여 주는 조각은 start_c ≤ t_k/1000 < start_c + L_c인 조각 c이고, 원본 시각은 s = inMs + (t_k/1000 − start_c) × speed다(소수 ms일 수 있다. (L_c − 1) × speed < outMs − inMs이므로 조각 밖으로 나가지 않는다). 해독한 프레임 중 타임스탬프가 **s + 1ms 이하**인 가장 늦은 프레임을 쓴다(이전 프레임 유지). 조각의 프레임률이 작품 fps와 달라도 이 규칙 하나로 맞춘다. 1ms 허용은 V2에서 추가했다: 내림한 t_k는 원본의 정확한 시각 k/fps보다 최대 1µs 작고 WebM은 시각을 1ms 단위로 반올림해 적으므로, "s 이하"만 쓰면 출력 프레임의 일부가 한 장 앞 프레임이 된다(1분 출력 표본 24개 중 MP4 14개·WebM 5개, 고친 뒤 0개).
- 겹침 요소는 startMs ≤ t < startMs + durationMs인 프레임에 보인다(끝은 포함하지 않는다). §9의 "±1프레임"은 이 식으로 계산한 프레임과 실제 출력 파일의 프레임 차이를 뜻한다.
- 밈 프레임: 보이는 동안 밈 길이 L(ms)로 반복한다. 프레임 시각 t에서의 밈 안 시각은 m = (t − startMs) mod L이고, 밈 영상은 타임스탬프가 m + 1ms 이하인 가장 늦은 프레임을, 스티커는 타임스탬프가 m 이하인 가장 늦은 프레임을 쓴다. 스티커(애니메이션 WebP)의 프레임 시각은 `ImageDecoder`가 주는 정수 ms 값(지속 시간의 누적, 24fps면 0·42·84ms…)이라 반올림 오차가 없으므로 1ms 허용을 두지 않는다. 밈fps로 계산하지 않는다(V2 측정). 반복 경계에서 프레임을 건너뛰지 않는다는 뜻은 m이 L 직전 값에서 0으로 돌아갈 때 마지막 프레임 다음에 첫 프레임이 온다는 것이다.
- 겹침 요소의 startMs는 작품 시각으로 저장하지만, 조각을 바꾸는 명령은 그 시각이 가리키던 **원본 프레임**을 따라가도록 startMs를 다시 계산한다(§4 "겹침 요소 따라가기"). 아이가 앞부분을 잘라 내면 뒤의 자막이 같은 장면 위에 남아 있어야 하기 때문이다.

### 효과음 시간 규칙 (2026-12-04)

- durationMs는 소리 길이와 같다(`addSound`가 내장 목록에서 채운다). 아이가 길이를 바꾸는 조작은 없다. 1,000~60,000ms 규칙을 받지 않는다(내장 효과음 23개 중 다수가 1초보다 짧다).
- 시작은 0 ≤ startMs < total이면 된다. **startMs + durationMs가 total을 넘어도 된다.** 소리는 작품 끝에서 잘려 난다(미리보기는 `source.stop(작품 끝)`, 출력은 totalFrames까지만 섞는다).
- 효과음은 동시 밈 수 상한에 들지 않는다. 같은 시각에 여러 개를 겹칠 수 있다(해독기를 열지 않고 버퍼를 더하기만 한다).
- 타임라인 막대는 시작만 옮긴다(끈 거리를 10ms 단위로, 0 ~ total − 1). 손잡이가 없고, 작품 끝을 넘는 부분은 그릴 때만 자른다.

### 좌표

논리 좌표계는 orientation에 따라 1280×720 또는 720×1280이다. 화면 좌표 → 논리 좌표 변환, 손잡이에서 논리 크기를 직접 계산하는 규칙, 요소를 화면 밖으로 완전히 밀어낼 수 없다는 규칙은 슬라이드 계약 §3과 같다. 출력은 논리 좌표 × 1.5다. `geometry.ts`·`SelectionLayer`·`validate.ts`가 `LIMITS.slideWidth/Height`를 직접 읽는 부분은 캔버스 크기를 인자로 받게 바꾸고(V3에서는 영상 검사를 따로 `videoValidate.ts`에 두었고, 화면 쪽 `geometry.ts`·`SelectionLayer`는 쓰는 화면이 생기는 V5로 미뤘다. §9), 슬라이드 쪽은 지금 값으로 호출해 동작이 바뀌지 않아야 한다.

영상 조각은 좌표를 갖지 않는다. 조각 프레임은 비율을 유지한 채 논리 캔버스 안에 **들어가도록 맞춘다(contain)**. 캔버스보다 작으면 키우고 크면 줄이며 남는 곳은 검은색이다. 기획안 §7의 "원본이 더 작으면 늘리지 않는다"는 720p 영상이 1080p 출력 가운데에 작게 보이게 되어 바꿨다(§10). **조각의 fit이 'cover'면(2026-12-05)** 비율을 유지한 채 캔버스를 **가득 덮도록 맞추고**(배율 = max(가로 비, 세로 비)) 가운데를 기준으로 넘친 부분을 자른다. 1920×1080 영상을 세로 캔버스 720×1280에 넣으면 contain은 720×405(화면 높이의 32%), cover는 2275.6×1280으로 그려져 원본 가운데 32% 폭만 보인다. 계산은 `src/video/compose.ts`의 `frameRect` 하나이고 미리보기·출력·작품 목록 그림이 함께 쓴다. 타임라인 조각 그림과 영상 패널 그림은 넣은 영상 자체를 보여 주므로 항상 contain이다. 새 영상은 contain으로 들어간다(자동으로 꽉 채우지 않는다. 사용자가 고르지 않았는데 앞 버전에서 열리지 않는 작품이 되기 때문이다).

### 자막

줄 배치는 슬라이드 계약 §3의 layoutText를 캔버스 크기만 바꿔 그대로 쓴다. 글꼴 등록표·굵기 허용·폰트 로딩 후 배치·이모지 규칙도 같다. IME·빈 글씨 규칙은 슬라이드 계약 §3·§4와 같되, 빈 글씨로 끝난 새 자막은 명령을 만들지 않고 기존 자막을 비우고 확정하면 deleteOverlay로 처리한다.

| 항목 | 규칙 |
|---|---|
| 새 자막 기본값 | fontId 'sans-ko', fontSize 48, bold true, color '#FFFFFF', align 'center', lineHeight 1.3, backdrop 'band'. 가로 작품: width 960, x 160, y 540. 세로 작품: width 600, x 60, y 1000. startMs는 재생 막대 시각, durationMs 3000 |
| 스타일 예시 3개(자막 패널) | 보통(위 기본값), 크게(fontSize 72, width 1120·x 80 / 세로 660·x 30), 띠 없음(기본값에 backdrop 'none'). 기획안의 '말풍선'은 backdrop 종류를 늘려야 해서 첫 버전에서 뺐다(§10) |
| 반투명 띠(backdrop 'band') | 글씨 전체 영역(layoutText 높이 × width)에 논리 8px 여백을 더한 사각형, 모서리 반지름 8, 색 rgba(0,0,0,0.5). 띠는 자막 상자 좌표에 포함되지 않으며 여백만큼 캔버스 밖으로 나갈 수 있다 |
| 글씨 테두리(backdrop 'outline', 2026-12-05) | 띠 없이 글씨 둘레에 선을 그린다. 굵기는 글자 크기의 0.16배(최소 4, 논리 px), 모서리는 둥글게, 색은 글씨가 밝으면(0.299R + 0.587G + 0.114B ≥ 127.5) 검정, 어두우면 흰색. 모든 줄의 테두리를 먼저 그리고 글씨를 그 위에 채운다. 굵기의 절반이 글자 밖으로 나가므로 자막 그림의 여백은 max(8, ceil(굵기 ÷ 2) + 1)이다(`src/video/captionImage.ts` `captionPad`). 띠와 함께 쓰지 않는다 |
| 보이는 시간 | 1,000~60,000ms. UI의 −/+는 1,000ms 단위이고 끌기는 100ms 단위로 반올림한다. UI는 영상 끝을 넘지 않게 먼저 줄이고 안내하며, 명령은 넘는 값을 INVALID_VALUE로 거부한다 |
| 손잡이 | 좌우 손잡이는 width만, 모서리는 width와 fontSize를 같은 비율로(슬라이드와 같다) |

### 밈

| 항목 | 규칙 |
|---|---|
| 새 밈 기본값 | 캔버스 가운데에 놓는다. 스티커는 width 320(밈이 더 작으면 원래 크기), 밈 영상은 가로 작품 width 480·세로 작품 width 360. height는 밈 비율로 계산. startMs 재생 막대 시각, durationMs는 밈 길이를 1,000ms 단위로 올림한 값(최소 3,000ms), soundOn true |
| 크기 | 모서리 손잡이만 있고 비율을 유지한다. width·height는 내장 목록의 비율과 0.1% 이내로 일치해야 한다. width는 32~캔버스 너비 |
| 동시 개수 | 어느 시각에도 보이는 밈 영상은 2개, 스티커는 4개까지다. "같은 시각에 보인다"는 [startMs, startMs+durationMs) 구간이 겹친다는 뜻이다. 출력 때 동시에 여는 해독기 수를 묶기 위한 상한이며 §4의 명령과 §5의 검사가 같은 식을 쓴다 |
| 소리 | soundOn=false면 밈 영상의 소리와 붙은 효과음을 모두 끈다. 하나만 끄는 설정은 없다 |

## 4. 명령 계약과 취소

dispatch(projectId, expectedRevision, command)의 성공·실패 형태, revision 불일치·읽기 전용·부분 적용 금지, 변화 없는 명령의 처리는 슬라이드 계약 §4와 같다. 성공 결과의 "영향받은 장"은 영상에서 **focus**로 바꾼다: `{ kind: 'clip' | 'overlay', id } | null`. 되돌리기 뒤 UI는 focus의 요소를 선택하고 재생 막대를 그 요소의 시작 시각으로 옮긴다. 요소가 없어졌으면 선택을 해제하고 재생 막대는 그대로 둔다.

| 명령 | 입력 | 추가 실패 조건 | 취소 단위 |
|---|---|---|---|
| renameProject | title | 제목 한도 초과 | 이름 확정 1회 |
| addClip | media(Media 필드 전체), 새 영상이면 바이트가 이미 저장소에 있어야 함(§6) | 조각 수·미디어 수·합계 바이트·작품 길이 상한 초과, 미디어 필드 위반. clips가 비어 있으면 fps를 정한다(orientation은 바꾸지 않는다) | 영상 1개 추가(끝에 붙임) |
| splitClip | clipId, atMs(원본 시각) | inMs + 100 ≤ atMs ≤ outMs − 100이 아니면 INVALID_VALUE, 조각 수 상한 | 자르기 1회. 앞쪽이 원래 id를 유지하고 뒤쪽은 새 id로 바로 뒤에 들어간다 |
| trimClip | clipId, inMs, outMs | 0 ≤ inMs, outMs ≤ Media.durationMs, outMs − inMs ≥ 100, 작품 길이 상한 | 끌기 1회 |
| deleteClip | clipId | 대상 없음 | 1조각 삭제. 마지막 조각도 지울 수 있다(빈 작품 허용) |
| reorderClip | clipId, toIndex | 범위 밖 인덱스 | 이동 1회 |
| setClipMuted | clipId, muted | 대상 없음 | 켜기/끄기 1회 |
| setClipSpeed | clipId, speed(0.5·1·1.5·2·4) | 대상 없음, 단계 밖 값(INVALID_VALUE), 느리게 해 작품이 길이 한도(§5)를 넘어 길어지면 LIMIT_EXCEEDED. 1배로 바꾸면 speed 필드를 지운다 | 고르기 1회. 겹침 요소 따라가기를 적용한다 |
| setClipFit(2026-12-05) | clipId, fit('contain'·'cover') | 대상 없음, 정해진 값이 아님(INVALID_VALUE). 'contain'으로 바꾸면 fit 필드를 지운다 | 누르기 1회. 길이가 바뀌지 않으므로 겹침 요소 따라가기는 적용하지 않는다. splitClip의 뒤쪽 조각은 fit을 물려받는다 |
| duplicateClip(2026-12-05) | clipId | 대상 없음, 조각 수 상한, 작품 길이 한도(§5) 초과 LIMIT_EXCEEDED | 복제 1회. 같은 조각(구간·muted·speed·fit)을 새 id로 바로 뒤에 넣고 그 조각이 focus다. 겹침 요소 따라가기를 적용한다 |
| addCaption | 자막 필드 전체(startMs·durationMs 포함) | 빈 글씨, 글자·시간·좌표·글꼴 위반, 겹침 요소 수 상한, total=0 | 첫 입력 확정 1회 |
| updateCaption | overlayId, text / 서식 / width / backdrop | 자막 아님, 값 위반 | 편집 묶음 1회(슬라이드 updateText와 같은 묶음 규칙) |
| addMeme | memeId, memeKind, x, y, width, height, startMs, durationMs, soundOn | 내장 목록에 없는 ID, kind 불일치, 비율 위반, 동시 밈 수 초과(LIMIT_EXCEEDED), 겹침 요소 수 상한, total=0 | 밈 1개 추가 |
| setOverlayTime | overlayId, startMs, durationMs | 0 ≤ startMs < total, 1,000 ≤ durationMs ≤ 60,000, startMs + durationMs ≤ total이 아니면 INVALID_VALUE. 밈이면 동시 밈 수 초과 | 끌기 또는 −/+ 1회. UI의 '지금부터'는 startMs만 바꾼 setOverlayTime이다 |
| moveOverlay | overlayId, x, y | 좌표 위반 | 끌기 1회 |
| resizeOverlay | overlayId, x, y, width, (자막) fontSize / (밈) height | 자막은 width·fontSize 범위, 밈은 비율·크기 범위 | 끌기 1회 |
| reorderOverlay | overlayId, toIndex | 범위 밖 | 앞뒤 변경 1회 |
| duplicateOverlay | overlayId | 겹침 요소 수 상한, (밈) 동시 밈 수 초과 | 복제 1회. 원본 바로 앞(그리기 순서상 위)에 두고 x·y에 각각 20을 더한 뒤 화면 안으로 보정한다. 시간은 같다 |
| deleteOverlay | overlayId | 대상 없음 | 삭제 1회 |
| setMemeSound | overlayId, soundOn | 밈 아님 | 켜기/끄기 1회 |
| setAudio | originalVolume / musicId / musicVolume 중 바꿀 것 | 허용값 아님, 내장 목록에 없는 음악 ID | 설정 1회 |
| addSound(2026-12-04) | soundId, startMs, volume(0.5·1), userSound(사용자 소리일 때, 선택) | total=0, 내장 목록·soundManifest에 없는 ID(ASSET_MISSING), userSound의 id가 soundId와 다름·필드 위반, 사용자 소리 종류 30 초과(LIMIT_EXCEEDED), startMs가 0 ≤ startMs < total 밖, volume 허용값 아님, 겹침 요소 수 상한 | 효과음 1개 추가(배열 끝). durationMs는 그 소리의 길이. userSound가 목록에 없으면 같은 명령에서 soundManifest에 등록한다(되돌리면 등록도 돌아간다). 바이트는 이미 저장소에 있어야 한다 |
| setSoundVolume(2026-12-04) | overlayId, volume | 효과음 아님, 허용값 아님 | 크기 바꾸기 1회 |

효과음 요소에 `moveOverlay`·`resizeOverlay`·`duplicateOverlay`·`setMemeSound`·`updateCaption`을 보내면 INVALID_VALUE다(좌표가 없고, 같은 소리를 같은 시각에 겹칠 뿐이라 복제하지 않는다). `setOverlayTime`은 durationMs가 소리 길이와 같을 때만 통과하므로 시작만 바뀐다. `reorderOverlay`·`deleteOverlay`는 다른 겹침 요소와 같다.

새 영상의 등록은 addClip의 media로 같은 명령에서 처리하고, 되돌리면 mediaManifest 등록도 돌아간다. 바이트는 저장소에 남는다(§6). 같은 해시의 영상을 다시 넣으면 Media를 추가하지 않고 조각만 추가한다.

### 겹침 요소 따라가기 (splitClip·trimClip·deleteClip·reorderClip·setClipSpeed·duplicateClip 공통)

빠르기가 있으면 원본 시각 ↔ 작품 시각 변환에 §3의 × speed, ÷ speed(정수 ms로 반올림, 조각 끝 − 1ms를 넘지 않게)를 쓴다. 자르기의 뒤쪽 조각은 앞 조각의 speed를 그대로 가진다.

조각을 바꾸는 명령은 같은 원자적 작업 안에서 모든 겹침 요소를 다음 순서로 고친다. 결과는 명령 하나의 취소 기록에 들어가므로 되돌리면 자막·밈도 함께 돌아온다.

1. 명령 적용 전에 요소마다 startMs가 가리키는 (조각 id, 조각 안 원본 시각 s)를 구한다.
2. 명령을 적용한 뒤 그 (조각, s)가 남아 있으면 새 작품 시각을 startMs로 쓴다. splitClip으로 조각이 둘이 된 경우 s가 든 쪽을 따라간다.
3. 그 원본 구간이 없어졌으면(지운 조각 위, 다듬어 낸 구간 위) 요소를 지운다.
4. startMs + durationMs가 새 total을 넘으면 durationMs를 total − startMs로 줄이고, 그 결과가 1,000ms 미만이면 요소를 지운다. **효과음 요소는 이 단계를 건너뛴다**(길이가 소리 길이로 정해져 있고 끝 넘김을 허용한다). 1~3단계(원본 프레임 따라가기, 구간이 없어지면 지우기)는 같다.
5. 밈의 동시 개수가 상한을 넘게 되면 **늦게 시작하는 밈부터** 지워 상한에 맞춘다.
6. 요소가 지워지거나 줄어들었으면 결과에 `adjustedOverlays: number`를 넣어 UI가 "자막(밈) n개가 영상과 함께 없어졌어요"로 안내한다.

durationMs는 1~4단계에서 작품 시각 길이를 그대로 유지한다(원본 프레임 길이로 바꾸지 않는다). reorderClip은 요소가 따라가므로 자막이 조각과 함께 움직인다. addClip은 끝에 붙이므로 기존 요소가 움직이지 않는다. duplicateClip의 복제본은 새 id라서 원래 조각 위 요소는 제자리에 남고, 뒤쪽 조각 위 요소만 복제한 길이만큼 밀린다. 복제본에는 요소가 따라오지 않는다.

### 취소

undo/redo의 revision 발급, redo 비우기, 기록 상한(500개·추정 32MiB), 구조 공유를 중복 세지 않는 추정은 슬라이드 계약 §4와 같다. 추정식은 조각당 64바이트, 겹침 요소당 128바이트 + 글자 수 × 2, Media당 160바이트로 둔다. 영상·소리 바이트는 문서 밖이라 세지 않는다. 저장·출력·재생·선택·재생 막대 이동은 기록을 만들지 않는다.

`src/state/store.ts`는 `Project`·`Slide`에 묶여 있다(`nearestSlide`, `estimateBytes`, `touchedSlide`). V3에서 문서 내용 타입·명령 적용 함수·메모리 추정 함수·focus 계산 함수를 인자로 받는 공통 저장소로 일반화한다. 조건은 `tests/contracts`와 `tests/e2e/flow.spec.ts`가 수정 없이 통과하는 것이다. 일반화가 그 조건을 깨면 같은 규칙의 `src/state/videoStore.ts`를 따로 두고, AGENTS.md의 "문서를 바꾸는 곳은 src/state/store.ts의 dispatch·undo·redo뿐이다"에 videoStore를 추가한다.

## 5. 파일 검사와 초기 상한

원본 파일과 저장소 읽기는 같은 `validateVideoProject`를 통과하고 런타임 명령도 같은 필드 검증을 쓴다. 알 수 없는 필드와 지원하지 않는 schemaVersion의 처리는 슬라이드 계약 §5와 같다. 한도를 넘는 요소를 몰래 잘라 열지 않는다.

상한은 `src/domain/videoLimits.ts`(가칭)에 `VIDEO_LIMITS`로 따로 둔다. 슬라이드 `LIMITS`의 x·y 범위가 가로 캔버스 전용이고 자막 글자 수가 다르기 때문이다. 글꼴·글씨 크기·줄 간격·색 규칙은 `LIMITS`의 값을 참조한다.

| 대상 | 초기 상한·허용 규칙 |
|---|---|
| 제목·자막 | 제목 100 code point(슬라이드와 같다), 자막 200 code point |
| 영상 파일 | 길이·파일 크기는 아래 **길이 한도 설정**을 따른다(기본 10분·2GiB). 표시 크기 각 변 최대 3840. mime은 §2의 3종. 길이·크기 초과는 LIMIT_EXCEEDED |
| 작품 | 조각 50개, 겹침 요소(자막+밈) 300개, Media 20개. total과 Media 합계 바이트는 길이 한도 설정을 따른다(기본 10분·4GiB) |
| 조각 | 0 ≤ inMs < outMs ≤ durationMs, outMs − inMs ≥ 100ms |
| 겹침 요소 시간 | 0 ≤ startMs < total, 1,000 ≤ durationMs ≤ 60,000, startMs + durationMs ≤ total. 조각이 없으면 겹침 요소도 없어야 한다 |
| 좌표·크기 | 캔버스 W×H에 대해 x: −W~2W, y: −H~2H. 자막 width 16~W. 밈 width 32~W, height 32~H, 내장 목록 비율과 0.1% 이내. 계산한 요소 영역이 캔버스와 교차해야 한다 |
| 자막 스타일 | fontSize 12~240, lineHeight 1~2, align left/center/right, 등록 fontId, 굵기 허용 글꼴만 bold, 색 #RRGGBB, backdrop none/band |
| 밈 | memeId가 내장 목록 또는 그 작품의 memeManifest에 있고 memeKind가 일치. 어느 시각에도 밈 영상 2개·스티커 4개 이하(§3의 겹침 정의, 사용자 밈 스티커도 센다) |
| 사용자 밈(2026-12-04) | 작품당 50가지. 저장하는 그림은 긴 변 1280 이하 WebP, 8MiB 이하, 가로세로 비율 8:1 이내, durationMs 0. 받는 원본은 30MiB·각 변 8192·3,600만 화소 이하이고 PNG·JPEG·WebP·GIF만(헤더로 판단, 풀기 전에 검사. SVG·HEIC 거부). 움직이는 그림은 첫 장면만 쓴다. 항상 WebP로 다시 만들어 위치 정보 등 숨은 데이터를 남기지 않는다(`src/video/userMemes.ts`) |
| 내장 밈 파일 | 스티커 1,000~5,000ms, 512×512 이하, 투명 채널 있음. 밈 영상 1,000~10,000ms, 1280×720 이하. 효과음 3,000ms 이내, 음악 300,000ms 이내. 목록 검사는 빌드 시험(`tests/contracts`)에서 한다 |
| 소리 | originalVolume·musicVolume ∈ {0, 0.5, 1}, musicId는 null 또는 내장 목록 ID |
| 효과음 요소 | 필드 id·type·startMs·durationMs·soundId·volume만. soundId는 내장 효과음 목록이나 soundManifest에 있어야 하고(없으면 ASSET_MISSING) durationMs는 그 길이와 같다. 0 ≤ startMs < total(끝 넘김 허용). volume ∈ {0.5, 1}. 겹침 요소 300개 상한에 든다 |
| ID | 작품·조각·요소 UUID(슬라이드 validate.ts의 UUID와 같다), Media 64자리 hex, 작품 안 중복 거부 |
| 사용자 효과음(2026-12-04) | 가져올 파일 20MiB 이하, 원본 길이 100ms~15초(넘으면 풀지 않고 LIMIT_EXCEEDED "효과음은 15초까지 넣을 수 있어요"), 작품당 30종(soundManifest). 저장 형식 48kHz 16비트 PCM WAV, 채널 1·2. 내보내기는 쓰는 소리를 소리 길이만큼 한 번씩 풀어 두므로 최대 30 × 15초 × 48,000 × 2채널 × 4바이트 ≈ 173MB를 더 쓴다(8GB PC 미측정) |
| 원본 ZIP | §6 |

### 길이 한도 설정 (2026-11-10 사용자 요청)

작품 길이·영상 하나 길이·파일 크기 한도는 **문서 필드가 아니라 이 브라우저의 보호자 설정**이다(`localStorage` `canvacraft.video.lengthLimit` = `{ms}`, `src/video/lengthSetting.ts`). 영상 작품 목록 상단 `길이 한도` 단추에서 분·시간(정수, 1분 ~ 99시간) 또는 무제한을 고른다. 기본과 읽기 실패는 10분이다.

| 규칙 | 내용 |
|---|---|
| 적용 위치 | 작품을 늘리는 곳만: 가져오기(파일 크기 → importMedia, 길이 → Worker probe), addClip, trimClip, setClipSpeed. 명령은 store가 명령마다 설정을 읽어 `VideoApplyContext.lengthLimit`로 받는다(`src/domain/videoLength.ts`) |
| 열기·검사 | `validateVideoProject`는 길이·크기 한도를 보지 않는다. 한도를 줄이기 전에 만든 작품이나 다른 컴퓨터의 `.canvavideo`도 열린다 |
| 한도를 넘은 작품 | 결과 total이 한도보다 크고 **이전보다 길어질 때만** 거부한다. 줄이는 다듬기·빠르게·지우기는 된다 |
| 파일 크기 | 10분마다 파일 2GiB·합계 4GiB(⌈한도 / 10분⌉배, 10분보다 짧아도 2GiB·4GiB). 무제한이면 크기 한도가 없고 가져오기의 남은 공간 1.1배 확인만 남는다 |
| 안내 | "작품이 너무 길어져요. {한도}까지 만들 수 있어요." / "영상이 너무 길어요. {한도}까지 넣을 수 있어요." / "영상 파일이 너무 커요. {n}GB까지 넣을 수 있어요." 한도는 "10분", "1시간 30분" 꼴 |
| 바뀌지 않는 것 | `.canvavideo` 원본 저장 1GiB 임시 상한, 조각 50·Media 20·겹침 요소 300, 겹침 요소 1~60초 |
| 타임라인 | 맞춤 배율은 작품 전체가 띠에 들어가는 값이고 아래 한계가 없다(전에는 초당 5px에서 멈춰 4분쯤 넘는 작품이 화면을 넘쳤다). 배율 막대는 맞춤(짧은 작품은 초당 5px) ~ 초당 200px를 100칸 로그 눈금으로 움직인다. 띠 너비는 1,600만 px를 넘지 않게 해서 22시간쯤부터 가장 큰 배율이 낮아진다(99시간이면 초당 약 45px). 눈금 간격은 1초 ~ 24시간 13단계에서 고르고 화면에 보이는 구간만 그린다. 1시간 미만 작품의 간격 경계(초당 40px·15px)는 전과 같다(`src/video/timelineScale.ts`) |
| 확인하지 않은 것 | 1시간 넘는 작품의 내보내기 시간·메모리(시간은 길이에 비례할 것으로 본다. 8GB 가상 PC 10분이 약 17.5분), 4GiB 넘는 MP4(Mediabunny는 co64 상자를 쓰지만 시험하지 않음), 실제 긴 영상을 넣은 타임라인의 조작감(맞춤·배율·눈금은 길이만 긴 가짜 조각으로 확인했다. 조각 최소 너비가 12px라 몇 시간 작품의 아주 짧은 조각은 맞춤에서 옆 조각과 겹쳐 보인다) |

Media 필드는 저장소의 실제 바이트와 일치해야 한다. 열 때 byteLength를 비교하고, 해시 재계산은 하지 않는다(2GiB 해시는 가져올 때 한 번만 계산한다). mediaManifest에 있지만 바이트가 없는 영상은 조각이 쓰지 않으면 목록에서 빼고, 조각이 쓰면 ASSET_MISSING으로 열기 실패다(슬라이드 계약 §6의 사진 규칙과 같다).

## 6. 미디어 입력·저장·삭제

### 가져오기 (importMedia)

1. 파일 크기와 저장소 남은 공간을 비교한다. `navigator.storage.estimate()`의 (quota − usage)가 파일 크기 × 1.1보다 작으면 복사하지 않고 STORAGE_FULL이다.
2. 파일 앞부분으로 컨테이너 형식을 확인한다(MP4/MOV 'ftyp', WebM EBML). 아니면 ASSET_INVALID("영상 파일이 아니에요"). 편집기 화면은 2026-12-04부터 이 단계 전에 소리 파일도 가려내므로, 영상도 소리도 아닌 파일은 "영상이나 소리 파일이 아니에요"로 안내한다(아래 소리 가져오기).
3. 컨테이너를 읽어 트랙·길이·크기·회전·코덱 문자열을 얻는다. 영상 트랙이 없거나 읽을 수 없으면 ASSET_INVALID. 길이·크기 상한 초과는 LIMIT_EXCEEDED.
4. `VideoDecoder.isConfigSupported()`로 이 PC가 해독할 수 있는지 확인한다. 소리 트랙이 있으면 `AudioDecoder.isConfigSupported()`도 확인한다. 하나라도 안 되면 MEDIA_UNSUPPORTED("이 영상은 이 컴퓨터에서 읽을 수 없어요. 아이폰이라면 설정 → 카메라 → 포맷에서 '높은 호환성'을 고른 뒤 다시 찍어 주세요". V8에서 아이폰 설정 이름에 맞춰 고쳤다). HEVC는 지원을 약속하지 않는다.
5. 바이트를 OPFS에 복사하면서 §2의 조각 해시를 계산한다. Worker에서 한다. V2 측정 690~760MB/s(2GiB 약 3초, 개발 PC 메인 스레드에서 잼. Worker 속도는 V4에서 확인). 복사는 임시 이름으로 쓰고 해시가 정해지면 `media/<id>`로 옮긴다. 같은 id가 이미 있으면 임시 파일을 지운다. 파일을 메모리 Blob으로 읽어 넣지 않는다(V2: 메모리에서 만든 500MB Blob은 Chrome·Edge IndexedDB에서 InvalidBlob으로 실패).
6. 첫 프레임을 해독해 미리보기 그림을 만든다. 실패해도 가져오기는 성공이며 미리보기만 비운다.
7. 결과 Media를 돌려주고, UI가 addClip을 보낸다. 2~6 어느 단계가 실패해도 작품은 바뀌지 않는다.

원본 파일명·경로·EXIF·위치 정보 같은 메타데이터는 문서에 저장하지 않고 출력 파일에도 넣지 않는다. 화면에는 '영상 1'처럼 순번으로 표시한다. 바이트는 재인코딩하지 않고 그대로 복사한다(해시가 원본 바이트의 것이라 같은 파일을 다시 넣어도 하나로 모인다).

### 소리 가져오기 (importSound, 2026-12-04 효과음 2단계)

끌어놓기와 파일 선택(영상 도구의 `영상 가져오기`, 소리 도구의 `파일에서 가져오기`)은 파일마다 앞부분 바이트로 나눈다. WAV(RIFF…WAVE)·MP3(ID3 또는 MPEG 프레임 동기)·OGG·FLAC은 소리, MP4·MOV·WebM 머리는 영상 가져오기로 보낸다. 영상 가져오기가 영상 트랙 없이 소리 트랙만 찾으면 `audioOnly`로 돌려주고 화면이 소리 가져오기로 다시 보낸다. 그 밖은 "영상이나 소리 파일이 아니에요"다(`src/video/sniff.ts sniffAudio`, `VideoEditor.tsx importFiles`). 확장자는 믿지 않는다.

1. (메인) 파일 크기 20MiB 이하, 남은 자리 3MiB 이상(`importSound.ts`).
2. (Worker, `soundJob.ts`) 컨테이너를 열어 영상 트랙이 없고 소리 트랙이 있는지 본다. 길이를 **풀기 전에** 읽어 15초를 넘으면 LIMIT_EXCEEDED, 100ms보다 짧으면 ASSET_INVALID. `canDecode()`가 거짓이면 MEDIA_UNSUPPORTED.
3. `AudioReader`(`audioMix.ts`, 내보내기와 같은 선형 보간 다시 표본화)로 48kHz로 푼다.
4. 앞뒤 무음(−50dBFS 이하)을 자르고 앞뒤 5ms를 남긴다. 100ms보다 짧아지면 100ms를 남긴다. 소리가 없으면 ASSET_INVALID.
5. 봉우리를 0.9로 맞춘다(작은 소리는 키우고 찌그러질 만큼 큰 소리는 줄인다).
6. 48kHz 16비트 PCM WAV로 다시 만든다(원본이 모노면 모노). 원본의 태그·제목·그림·파일명은 남지 않는다.
7. WAV 바이트의 SHA-256이 id다. 임시 이름으로 쓴 뒤 OPFS `canvacraft-video/sounds/<id>`로 옮긴다. 같은 바이트가 있으면 그대로 둔다.
8. (메인) 보관함에 넣고(`soundLibrary.ts`), 영상이 있으면 재생 막대 위치에 `addSound`(userSound 포함)를 보낸다. 영상이 없으면 보관함에만 넣는다. 읽기 전용(둘째 탭)에서는 가져오지 않는다(단추도 꺼진다).

어느 단계가 실패해도 작품·보관함은 바뀌지 않고 sounds/에 파일을 남기지 않는다.

### 목소리 녹음 (2026-12-05)

`소리` 도구 `내 효과음` 칸의 `목소리 녹음`은 마이크(`getUserMedia`, 에코·잡음 줄이기 켬)를 `MediaRecorder`(Chrome은 WebM/Opus)로 녹음한다. 녹음하는 동안 재생 막대 자리부터 영상을 재생하되 `PreviewPlayer.setSilent(true)`로 원래 소리·배경음악·효과음을 모두 끈다(스피커 소리가 마이크로 다시 들어가지 않게). 문서의 소리 설정은 바꾸지 않는다. 재생 막대가 끝에 있으면 재생이 처음부터 시작하므로 녹음 자리도 0으로 잡는다.

녹음은 멈추기를 누르거나, 재생이 멈추거나(작품 끝), 14.5초가 되면 끝난다(효과음 한도 15초보다 짧게 끊는다). 녹음 파일은 위의 소리 가져오기를 그대로 거쳐 "내 효과음"(`내 소리 n`)이 된다. 가져오기가 앞뒤 무음을 자르므로, 결과에 앞에서 잘라 낸 길이 `leadMs`(Worker 응답 `soundDone`의 필드, UserSound에는 넣지 않는다)를 함께 돌려주고 효과음 요소는 `녹음 시작 자리 + leadMs`에 `addSound`로 넣는다. 넣은 뒤 재생 막대를 녹음 시작 자리로 돌린다. 마이크를 쓸 수 없으면 안내만 하고 문서는 그대로다. 녹음 바이트는 이 컴퓨터(OPFS `sounds/`)에만 남고 외부로 보내지 않는다.

### 저장소

| 항목 | 결정 |
|---|---|
| 데이터베이스 | 새 IndexedDB `canvacraft-video` 버전 1: projects, summaries, media(Media 메타데이터만. 바이트는 OPFS). 기존 `canvacraft` 데이터베이스의 구조·버전은 바꾸지 않는다(RELEASE.md: 버전을 올리면 앞 버전으로 되돌릴 수 없다) |
| 바이트 위치 | **OPFS** `canvacraft-video/media/<id>`(V2 결정). 500MB 쓰기 1.1초, 가운데 1MB 읽기 1.5ms, 지우면 사용량이 즉시 줄었다. IndexedDB Blob은 쓰기·읽기는 비슷했지만 지우고 DB까지 삭제해도 5초 뒤 사용량이 줄지 않았다 |
| 임시 파일 | 내보내기 결과를 흘려 쓰는 임시 파일(§8)과 `.canvavideo` 스트리밍 쓰기(아래)는 영상 바이트 위치와 무관하게 **OPFS**를 쓴다(Worker에서 `createSyncAccessHandle`). IndexedDB는 조각 단위로 이어 쓰기가 안 되기 때문이다. V2에서 10분 출력(최대 2GB)을 이 방식으로 흘려 썼다 |
| 저장 순서 | 바이트는 가져올 때 이미 저장돼 있다. 자동 저장은 projects와 summaries를 한 트랜잭션으로 갱신하며 이 성공이 저장 확정이다. 더 새로운 revision이 저장돼 있으면 REVISION_CONFLICT(슬라이드 계약 §6과 같다) |
| 자동 저장 시점 | 변경 1초 뒤, 연속 편집 중 최대 5초(슬라이드와 같다. `autosave.ts` 재사용) |
| 잠금 | Web Locks 이름은 `canvacraft-video-catalog`(공유)와 `canvacraft-video-project-<id>`(배타). 순서는 catalog → project. 슬라이드 잠금과 이름이 달라 같은 id의 작품이 있어도 충돌하지 않는다. 잠금이 없으면 읽기 전용(슬라이드 계약 §6 Phase 8 결정과 같다). 둘째 탭은 읽기 전용 |
| 사용자 밈 바이트(2026-12-04) | OPFS `canvacraft-video/memes/<id>`. 영상 폴더(media/)에 두지 않는다. v0.0.8 이하의 고아 정리는 media/와 tmp/만 지우므로 앞 버전을 켜도 밈 파일이 남는다. 자동 저장·열기는 memeManifest 항목의 바이트가 있고 크기가 같은지 본다(없으면 ASSET_MISSING으로 저장·열기를 하지 않는다) |
| 내 밈 보관함(2026-12-04) | 새 IndexedDB `canvacraft-video-memes` 버전 1, 저장 칸 memes(id, meme: UserMeme, addedAt). 기기별 상태라 작품 문서·되돌리기와 따로 둔다. `canvacraft-video`의 버전은 올리지 않는다 |
| 사용자 소리 바이트(2026-12-04) | OPFS `canvacraft-video/sounds/<id>`. v0.0.8 이하의 정리 코드는 media·tmp만 보므로 이 폴더를 지우지 않는다(`tests/e2e/videoUserSound.spec.ts`에서 앞 버전 정리를 흉내 내 확인) |
| 내 효과음 보관함(2026-12-04) | 새 IndexedDB `canvacraft-video-sounds` 버전 1, 저장 칸 `sounds`(id·크기·길이·채널·이름 "내 소리 n"·번호·넣은 시각). 내 밈 보관함(`canvacraft-video-memes`)과 따로 둔다. `canvacraft-video`의 버전은 올리지 않는다. 번호는 지운 뒤에도 다시 쓰지 않는다(localStorage `canvacraft.video.soundNumber`). 다른 컴퓨터에서 연 원본 파일의 소리는 보관함에 저절로 넣지 않는다 |
| 고아 정리 | 어느 영상 작품의 mediaManifest에도 없는 바이트를 지운다. 사용자 밈 바이트는 어느 작품의 memeManifest에도, 내 밈 보관함에도 없을 때만 지운다(보관함을 읽지 못하면 밈은 지우지 않는다). 사용자 소리도 같은 방식으로 모든 작품의 soundManifest와 내 효과음 보관함의 id를 남기고 나머지를 지운다(보관함을 읽지 못하면 지우지 않는다). 배타 `canvacraft-video-catalog` 잠금을 얻었을 때만, 즉 영상 편집 세션이 없을 때만 한다. 가져오기 뒤 addClip을 되돌린 바이트도 이때 지워진다. 슬라이드 저장소의 `removeOrphanAssets`와 트랜잭션·잠금을 섞지 않는다 |
| 작품 삭제 | 작품 목록의 '이 컴퓨터에서 지우기'는 문서·요약·미리보기를 지우고 고아 정리를 실행해 그 작품만 쓰던 바이트를 회수한다. 내려받은 파일은 지우지 않는다. undo 대상이 아니다 |
| 용량 표시 | 영상 패널에 "이 컴퓨터에 영상을 더 넣을 자리: 약 n GB"를 `estimate()`로 표시한다. 추정값이며 보장이 아니다 |
| 영구 보관 | `navigator.storage.persist()`를 요청하되 보장으로 설명하지 않는다(슬라이드와 같다) |

### 시작 화면과 두 저장소

- 시작 화면의 최근 작품은 슬라이드 `canvacraft`의 summaries와 영상 `canvacraft-video`의 summaries를 각각 읽어 kind를 붙인 뒤 updatedAt 순으로 6개를 보여 준다. 슬라이드 summaries에 kind 필드를 추가하지 않는다(버전을 올리지 않기 위해).
- `sessionStorage`의 `canvacraft.current-project` 값은 JSON `{"kind":"slide"|"video","id":"<uuid>"}`로 바꾼다. JSON이 아닌 문자열은 옛 형식이며 슬라이드 작품 id로 해석한다. 두 편집기 모두 새 형식으로 쓴다.
- 기억한 작품이 있으면 그 편집기로 바로 돌아가고, 없으면 항상 시작 화면이다(기획안 §2).

### 원본 파일 `.canvavideo`

| 항목 | 규칙 |
|---|---|
| 구조 | ZIP. manifest.json `{ format: 'canvavideo', schemaVersion: 1 }`, project.json(조각이 쓰는 Media만 든 mediaManifest), media/<sha256>.mp4 / .mov / .webm, memes/<sha256>.webp, sounds/<sha256>.wav(STORE, 압축 안 함). 내장 밈·효과음·음악은 ID로만 참조하므로 넣지 않는다. 사용자 밈과 사용자 소리(2026-12-04)는 다른 컴퓨터에서도 열리도록 바이트를 넣는다 |
| 형식 구분 | format이 'canvavideo'가 아니면 영상 편집기는 INVALID_VALUE("영상 작품 파일이 아니에요")로 거부한다. 슬라이드 편집기가 format 'canvacraft'가 아닌 파일을 거부하는 것은 코드에서 확인됨(`src/storage/projectFile.ts` 101행, "CanvaCraft 작품 파일이 아니에요"). 그래서 `.canvavideo`를 슬라이드 편집기에서 열어도 깨지지 않는다 |
| 열기 | 검증 후 새 projectId, revision 0으로 가져온다(슬라이드 계약 §6과 같다). media/ 항목은 해시를 다시 계산해 파일명과 비교하고 저장소에 복사한다 |
| 검사 | 허용 경로만, 중복·절대·상위 경로·암호화 항목 거부. media 항목은 STORE(압축 없음)만 허용하고, 중앙 디렉터리와 로컬 헤더의 크기·위치가 서로 맞고 파일 범위 안이어야 한다. manifest·project.json은 슬라이드 계약 §5처럼 실제 해제 바이트에 상한을 둔다. 항목 수 ≤ 102(manifest, project, media 20, 사용자 밈 50, 사용자 소리 30). memes 항목은 문서의 memeManifest와 정확히 같아야 하고, 크기·SHA-256·WebP 머리(멈춘 그림, 문서와 같은 width·height)가 맞아야 한다. 연 밈은 그 컴퓨터의 저장소에만 넣고 내 밈 보관함에는 넣지 않는다. sounds 항목도 문서의 soundManifest와 정확히 같아야 하고, 크기·SHA-256·WAV 머리(PCM 16비트 48kHz, 채널 수, 데이터 길이)를 확인한다 |
| 크기 | 저장 전에 예상 크기(media·사용자 밈·사용자 소리 byteLength 합 + 1MiB)를 보여 주고 확인을 받는다 |
| 대용량 | JSZip을 쓰지 않는다(ZIP 전체를 메모리에 올린다). **자체 STORE ZIP**(V2 결정): 쓰기는 헤더 바이트와 OPFS 파일 Blob을 `new Blob([...])`으로 이어 붙여 흘려 쓰고 CRC-32는 스트림으로 계산한다. 읽기는 끝 레코드와 중앙 디렉터리만 읽고 항목은 `Blob.slice`로 꺼낸다. 4GiB를 넘을 수 있으므로 ZIP64를 지원한다. V2에서 1GB를 쓰기 10초·목록 읽기 3ms·CRC 일치·JS 힙 변화 없이 확인했다(ZIP32 시험 코드). 임시 규칙(V3 구현 후에도 유지, §9): media 합계 1GiB 이하만 원본 저장을 허용하고, 넘으면 "영상이 커서 원본 파일로 저장할 수 없어요. 이 컴퓨터에는 자동 저장돼 있어요"로 안내한다. 구현과 ZIP64 시험이 끝나면 이 상한을 없앤다 |

## 7. 모듈 API와 오류

| API | 결과와 책임 |
|---|---|
| dispatch / undo / redo | 변경된 문서·revision·focus·adjustedOverlays 또는 오류 |
| validateVideoProject | 값·참조·개수·동시 밈 수 검사. 자동 복구 없음 |
| importMedia(file, signal) | Media 또는 오류. 바이트를 저장소에 쓴다 |
| loadMemes / loadSounds | 내장 목록을 받아 해시 검증. 항목별 실패는 그 항목만 사용 불가 |
| prepareVideoRender | 글꼴·밈 프레임·소리 버퍼 준비. 실패하면 중단 |
| composeFrame(frame, overlays, t, assets, scale) | 영상 프레임 위에 자막·밈을 그린 캔버스. 미리보기(scale 1)와 출력(scale 1.5)이 같은 함수를 쓴다 |
| saveVideoProject / openVideoProject | revision 확인·잠금·저장·검사 |
| serializeVideoProject / deserializeVideoProject | `.canvavideo` 생성 / 새 작품 후보 |
| exportVideo(snapshot, mediaResolver, options, signal) | `{ ok: true, file: Blob, container: 'mp4' \| 'webm', warnings }` 또는 오류. 진행률 콜백 포함 |

오류 code는 슬라이드의 `ErrorCode`에 둘을 더한다: **MEDIA_UNSUPPORTED**(이 PC가 해독할 수 없는 코덱·형식), **ENCODER_UNAVAILABLE**(H.264+AAC도 VP9+Opus도 쓸 수 없음). 손상·비영상 파일은 ASSET_INVALID, 저장된 바이트 없음은 ASSET_MISSING, 길이·크기·개수 초과는 LIMIT_EXCEEDED, 시간·좌표 위반은 INVALID_VALUE다. 예상 실패를 빈 문서·성공 Blob으로 위장하지 않고, 메시지·로그에 영상 내용·원본 파일명을 넣지 않는다(슬라이드 계약 §7과 같다).

메모리: 해독한 `VideoFrame`은 그린 직후 `close()`한다. 미리보기는 현재 조각과 다음 조각의 `<video>` 두 개, 보이는 밈 영상의 `<video>`(최대 2), 보이는 스티커의 프레임만 쥔다. 스티커 프레임은 보이는 동안만 메모리에 두고 안 보이면 해제한다. 출력 바이트는 저장소 임시 파일로 흘려 쓴다(§8).

## 8. 미리보기·출력·네트워크 계약

### 미리보기

조각 빠르기는 `<video>`의 `playbackRate`(= `defaultPlaybackRate`)로 내고 `preservesPitch = false`로 소리 높이도 함께 바뀌게 한다(출력과 같은 소리). 2026-11-10 사용자 결정: 빨라진(느려진) 조각의 원래 소리는 높이를 보정하지 않는다(빠르면 높은 목소리, 0.5배면 낮은 목소리).

재생 시계는 Web Audio `AudioContext.currentTime`이다. 영상 조각은 숨긴 `<video>`(저장소 Blob URL)를 시계에 맞춰 재생하고 프레임을 캔버스에 그린 뒤 composeFrame으로 자막·밈을 겹친다. 밈 영상은 보이는 것마다 숨긴 `<video>` 하나를 §3의 m 시각에 맞춘다. 스티커(애니메이션 WebP)는 `ImageDecoder`로 §3의 프레임만 그때그때 푼다(512² 프레임당 약 1.3ms). 모든 프레임을 미리 풀어 두지 않는다(512²×120프레임이면 126MB). 효과음·음악·밈 소리는 Web Audio로 같은 시계에 맞춘다. 재생 막대를 끌 때는 그 시각의 프레임을 seek해 그린다. 미리보기는 출력과 1프레임 차이를 허용하고 끊김도 허용하지만, 자막·밈이 **보이기 시작하는 시각과 끝나는 시각**은 §3의 식과 같아야 한다.

영상 조각의 `<video>`가 시계에서 벗어났는지는 `src/video/previewSync.ts`가 작품 시간(원본 시간을 빠르기로 나눈 값)으로 판단한다(2026-11-10). `<video>`는 재생을 시작하거나 위치를 옮긴 직후 잠깐 멈춰 있다가 움직이고(재생 장치 준비 시간. 소리가 늦게 나가는 블루투스 이어폰에서는 0.3초를 넘는다), 위치를 다시 맞춰도 같은 지연이 또 생긴다. 그래서 이 시작 지연은 어긋남으로 세지 않는다. 작품 시간으로 100ms만큼 나아갔을 때의 지연을 기준으로 삼고, 기준에서 150ms 넘게 벗어나거나 2초가 지나도록 움직이지 않을 때만 위치를 다시 맞춘다. 재생 중에 `<video>`가 잠깐 준비되지 않으면(위치를 옮기는 중 등) 검은 화면 대신 마지막으로 그린 영상 프레임을 그대로 두고, 자막·밈은 계속 시계대로 그린다. 멈춰 있을 때 준비되지 않은 조각은 전처럼 검게 그린다.

### 출력

| 항목 | 결정 |
|---|---|
| 처리 위치 | Worker. 메인 화면은 진행률·취소만 맡는다. 슬라이드 계약 §8의 "worker는 쓰지 않는다"는 영상 모드에 적용하지 않는다(개정). contracts.md §8 그 문장 뒤에 "영상 모드는 video-contracts.md §8을 따른다"를 V8에서 한 문장 추가한다(슬라이드 계약의 다른 내용은 바꾸지 않는다). 같은 origin 스크립트 Worker라 현재 CSP `script-src 'self'`로 허용된다(V2 배포 형식 빌드로 확인). Mediabunny는 WASM·eval을 쓰지 않아 `'wasm-unsafe-eval'`은 필요 없다 |
| 순서 | 입력 확정 → snapshot → 글꼴·밈 프레임·소리 준비 → 프레임 k = 0부터 §3의 식으로 조각 프레임 해독·composeFrame(scale 1.5)·`VideoEncoder` → 소리 섞기·`AudioEncoder` → 컨테이너 쓰기 → 다운로드. 출력 중 편집은 snapshot에 섞지 않는다 |
| 해상도 | 가로 1920×1080, 세로 1080×1920. 조각은 fit대로 맞춘다: 기본은 contain이고 여백은 검은색, 'cover'는 화면을 덮고 넘친 부분을 자른다(§3). 미리보기와 같은 `frameRect`를 쓴다. 시험: 세로 작품에서 꽉 채운 가로 영상의 출력 위아래·양옆 끝이 모두 영상 가운데 색이다(`tests/e2e/videoNextFeatures.spec.ts`) |
| 프레임률 | 작품 fps. 조각 프레임률이 달라도 §3의 "타임스탬프 s + 1ms 이하의 가장 늦은 프레임" 규칙으로 맞춘다 |
| 형식 선택 | **쌍으로 정한다.** H.264(High, 'avc1.640028')와 AAC-LC('mp4a.40.2')가 **둘 다** `isConfigSupported()`를 통과하면 MP4. 하나라도 안 되면 파일 전체를 WebM(VP9 'vp09.00.40.08' + Opus)으로 낸다. 둘 다 안 되면 ENCODER_UNAVAILABLE. V2: 개발 PC의 Chrome·Edge·번들 Chromium 모두 MP4 조합이 통과했다(8GB PC 미측정, 잠정) |
| MP4 배치 | Mediabunny `fastStart: 'reserve'`에 트랙별 최대 패킷 수(영상 = 프레임 수 + 2, AAC = ⌈길이 × 48000 / 1024⌉ + 64)를 준다. moov가 앞에 오고(`ftyp, moov, free, mdat`) 흘려 쓰기가 유지된다. 편집 목록은 쓰지 않는다. YouTube 권장값(moov 앞쪽, 편집 목록 없음)을 따르기 위해서다(V2) |
| 비트레이트 | 영상 8Mbps VBR(YouTube 1080p 24~30fps SDR 권장값, 2026-11-09 확인), 키 프레임 2초(YouTube 권장 GOP 0.5초와의 화질 비교는 V7). 소리 AAC 192kbps 또는 Opus 128kbps(YouTube 권장 384kbps는 미측정이라 유지). V2에서 10Mbps를 요청했을 때 소프트웨어 H.264는 약 26Mbps, VP9는 약 13Mbps를 냈다(합성 잡음 영상). V7에서 두 경로의 설정을 따로 정한다 |
| 조각 빠르기 | 프레임은 §3의 s = inMs + (t − start) × speed로 고른다. 원래 소리는 원본을 speed배 빠르기로 선형 보간해 다시 표본화한다(높이도 speed배). 시험: 2배 조각의 출력 프레임 색이 원본 2t 시각 프레임과 맞고, 440Hz 원본 소리가 약 886Hz로 나온다(`tests/e2e/videoSpeed.spec.ts`) |
| 소리 섞기 | 48kHz 스테레오로 섞는다. **Worker가 `AudioDecoder`의 Float32 출력을 직접 더해 섞는다**(V2 결정). Worker에는 `OfflineAudioContext`·`AudioContext`가 없다(만들면 ReferenceError, Chrome·Edge·Chromium). 영상 프레임보다 0.5초 앞서 조금씩 섞어 인코더에 넣으므로 소리 버퍼 전체를 메모리에 두지 않는다. 10분 작품의 섞기 계산은 2.0초였다. 섞는 규칙은 어느 위치든 같다: 조각 원본 소리(muted가 아닌 조각, × originalVolume) + 밈 영상 소리(soundOn인 밈, §3의 반복 포함, × 1) + 효과음(효과음 요소의 startMs에 1회 × volume, soundOn인 밈의 startMs에 1회 × 1. 반복마다 다시 내지 않음. 작품 끝에서 자름. 2026-12-04부터 소리 ID마다 그 소리 길이만큼 한 번 풀어 둔다. 전에는 3초 고정이었다) + 배경음악(musicId가 있으면 0초부터, 음악 길이가 작품보다 짧으면 반복, 작품 끝에서 자름, 페이드 없음, × musicVolume). 합은 −1~1로 자르고 압축기는 쓰지 않는다. 자주 잘리면 V7에서 음량 단계를 조정하고 이 표를 갱신한다. 소리가 전혀 없는 작품도 무음 소리 트랙을 넣는다 |
| 메모리 | 한 번에 쥐는 해독 프레임은 조각 1개분 + 밈 영상 2개분이며 그린 직후 close. 인코딩 결과는 OPFS 임시 파일(§6)로 흘려 쓰고 끝나면 File로 내려준다. 실패·취소 시 임시 파일을 지운다 |
| 진행·취소 | 진행률 = 인코딩한 프레임 / 전체 프레임. 취소는 CANCELLED이며 부분 파일을 내려주지 않는다. 취소 뒤 다시 내보낼 수 있다 |
| 결과 창 | 파일 형식(MP4 / WebM), 길이, 크기. WebM이면 "YouTube에 올릴 수 있어요"를 함께 쓴다. YouTube 안내는 "보호자 계정으로 올리기" 한 문단, 외부 링크 없음 |
| 파일명 | 제목 처리 규칙은 슬라이드 계약 §8과 같고 확장자 .mp4 / .webm은 앱이 붙인다 |
| 메타데이터 | 출력 파일에 원본 파일명·위치 정보·앱 외 메타데이터를 넣지 않는다 |

### 네트워크·CSP·실행 파일

영상·소리·밈·음악은 모두 같은 origin 파일 또는 저장소 Blob이다. 앱 페이지가 보내는 외부 요청은 0건이다(슬라이드 계약 §8과 같다). 2026-12-04부터 밈 패널의 `인터넷에서 찾기`는 고정한 검색 주소(`https://www.google.com/search?tbm=isch&safe=active&q=…`)를 사용자가 누른 순간 `noopener`로 새 탭에 열 뿐이다. 검색어는 그 탭이 검색 사이트로 보낸다. 사진과 작품은 밖으로 나가지 않는다. 처음 누를 때 안내 창을 한 번 보인다. 보안 정책(CSP)은 바꾸지 않았다(배포본 시험에서 위반 0건). 소리 도구의 `인터넷에서 찾기`(2026-12-04 효과음 3단계)는 코드에 고정한 주소 `https://pixabay.com/ko/sound-effects/search/<검색어>/`(검색어 없으면 `…/ko/sound-effects/`)를 누른 그 순간 `window.open(…, '_blank', 'noopener,noreferrer')`로 새 탭에 열 뿐이고, 검색어는 그 탭이 사이트로 보낸다(`src/video/soundSearch.ts`). 검색어는 빈칸을 정리하고 50자(code point)까지 `encodeURIComponent`로 경로 한 조각에만 붙는다. 양식은 쓰지 않는다(CSP `form-action 'none'`). 사이트 주소는 설정으로 바꿀 수 없다. 처음 누를 때 이 브라우저에서 한 번 안내 창(어른과 함께, 내려받아 끌어다 놓기, 소리 저작권)을 보이고 그 창의 `열기`가 새 탭을 연다(localStorage `canvacraft.video.soundSearchNotice`). `navigator.onLine`이 거짓이면 열지 않고 "인터넷이 연결되어 있어야 찾을 수 있어요"로 안내한다. 앱은 열린 사이트의 내용을 읽지 않는다. 내려받은 소리는 §6 소리 가져오기로 넣는다. 배포본 시험이 단추를 누른 뒤에도 앱 페이지의 외부 요청·CSP 위반 0건을 확인한다(`tests/release/release.spec.ts`). Pixabay 안전 검색 매개변수는 붙이지 않았다(효과음 검색에 쓰는 매개변수를 찾지 못했다). 바뀌어야 하는 곳:

| 파일 | 변경 | 시점 |
|---|---|---|
| `scripts/prune-dist.mjs` CSP | `media-src 'self' blob:`와 `worker-src 'self'` 추가. V2 확인: 지금 CSP에서는 `<video src="blob:…">`가 막혔고("media-src 미지정 → default-src"), 추가한 CSP에서는 출력·재생이 위반 0건으로 통과했다. WASM 없음 | **V4에서 반영**(미리보기가 blob: 영상을 재생하므로 V8에서 앞당겼다. 배포본 시험에서 가져오기·재생 위반 0건) |
| `launcher/CanvaCraftLauncher.cs` `TypeOf` | `.mp4`, `.webm`, `.mp3`, `.ogg`, `.wasm` MIME 추가(`nosniff`를 보내므로 없으면 거부된다) | **V6에서 반영**: `.webp`·`.webm`·`.mp4`·`.wav`(내장 밈·소리가 이 형식이다). `.mp3`·`.ogg`·`.wasm`은 쓰는 파일이 없어 넣지 않았다 |
| `scripts/serve-dist.mjs` | 같은 MIME 추가 | **V6에서 반영**(위와 같은 4종) |
| 내장 소리·밈 파일 받기 | `fetch()`로 통째로 받아 Blob URL로 쓴다. 실행 파일 서버가 Range를 지원하지 않기 때문이다. 사용자 영상은 저장소에서 읽어 서버를 거치지 않는다 | V6 |
| `tests/release`, `scripts/test-exe.mjs` | 시작 화면 타일 클릭 단계, 미리보기 재생, 내보내기 1회 추가 | V3·V8 |
| `docs/contracts.md` §8 | "worker는 쓰지 않는다" 뒤에 영상 모드 예외 한 문장 추가 | V8 |

## 9. 단계 반영과 완료 조건

| 단계 | 이 계약에서 쓰는 절 | 인계 근거 |
|---|---|---|
| V1 계약 | 전체 (이 문서) | 기능 대조표(§1)에 빈 칸 없음, §10 결정 표 |
| V2 기술 검증 | §6 저장소 선택, §8 형식 선택·비트레이트·CSP, §3 스티커 형식 | `docs/VIDEO_PHASE2_RESULTS.md`: 브라우저·라이브러리 버전, 두 PC 측정값, 출력 파일 재생 확인, 이 문서의 "V2에서 결정" 칸 채움 |
| V3 시작 화면·문서·명령·저장 틀 | §2, §4 전체, §5, §6 저장소·시작 화면·`.canvavideo` | 명령별 실행→취소→다시 실행 시험, 겹침 요소 따라가기 시험(앞 조각 삭제·다듬기·순서 변경·분할 뒤 자막 시각), 동시 밈 수 상한 시험, 공통 fixture(WebM 2개 + 문서) 왕복, 시작 화면 e2e, 슬라이드 쪽 시험 전체 통과. **2026-11-09 구현**: npm test 382개 통과(영상 계약 67개·영상 e2e 12개 포함), 배포본 시험 13개 통과(영상 1개 추가), `npm run test:exe`(실행 파일 47831 포트에서 같은 13개 + 서버 점검) 통과. 저장소는 일반화(`history.ts`)를 택했고 슬라이드 계약 시험 파일은 고치지 않았다. **V3에서 미룬 것**: ① §3의 `geometry.ts`·`SelectionLayer` 캔버스 크기 인자화는 쓰는 화면이 생기는 V5로 미뤘다(영상 검사 `videoValidate.ts`는 처음부터 캔버스 크기를 받는다). ② 요약 미리보기 그림(첫 조각 첫 프레임)은 해독이 들어오는 V4. ③ §6 가져오기의 바이트 복사·해시는 메인 스레드 `createWritable`로 넣었고 Worker 이전은 V4. ④ ZIP64는 작은 파일로 강제한 경로와 다른 ZIP 도구(JSZip) 읽기만 시험했고 4GiB 실제 크기는 시험하지 않아 1GiB 임시 상한을 유지한다. ⑤ 내장 밈·음악 목록은 V6 전까지 비어 있어 밈·음악을 참조한 문서는 ASSET_MISSING으로 열리지 않는다. ⑥ 원본 파일로 연 작품은 파일의 updatedAt을 이어 간다(슬라이드 원본과 같다). |
| V4 가져오기·타임라인·자르기 | §6 가져오기, §3 작품 시각, §8 미리보기 | 손상·미지원·초과 파일 시험, 조각 경계 재생, 자르기 취소. **2026-11-09 구현**: 가져오기는 Worker(`src/video/mediaWorker.ts`, V7에서 importWorker.ts를 이름 바꿈)가 앞부분 형식 확인 → 컨테이너 읽기 → `canDecode` → OPFS 동기 핸들로 복사하며 조각 해시 → `media/<id>` 이동 → 첫 프레임 해독 순으로 한다(V3 미룸 ③ 해결). Matroska(.mkv)는 MEDIA_UNSUPPORTED로 받지 않는다. 미리보기는 숨긴 `<video>` 2개를 AudioContext 시계로 번갈아 재생하고 시계와 150ms 넘게 어긋나면 다시 맞춘다(2026-11-10에 시작 지연을 빼고 재도록 고쳤다, §8 미리보기). 번들 Chromium(headless)에서 합성 WebM 2개를 이어 붙이고 첫 영상을 1초에서 자른 작품의 조각 경계 간격은 자른 자리 100~134ms, 다른 영상 사이 50~66ms(평소 34ms, 목표 0.2초 이내, 4회). 처음에는 다음 조각을 위치만 맞춰 두어 경계가 270~300ms였다. 원인은 처음 재생하는 `<video>`의 재생 장치 준비 시간이었고(준비 완료 기록은 경계 1초 전인데 첫 프레임이 늦음, 소리 없는 영상만 빨랐음), 다음 조각 슬롯을 소리를 끈 채 60ms 재생했다 멈춰 데워 두도록 고쳐 위 수치가 됐다. 기각한 가설: 준비가 늦게 끝남(기록상 1초 전 완료), 시계와 어긋나 다시 맞춤(보정 기록 0건). 요약 미리보기 그림은 첫 조각 시작 프레임으로 만든다(V3 미룸 ② 해결). 자르기 단추는 재생 막대가 선택 조각 양 끝 0.1초 안쪽일 때만 켠다. 순서 바꾸기는 끌기 대신 앞으로/뒤로 단추다. npm test 389·배포본 14·`test:exe` 통과(경계 수정 뒤 다시 실행). V7 끝에 다시 실행: npm test 405·배포본 15·`test:exe` 통과. **미룬 것·미확인**: ① 실제 휴대폰 영상(MOV·HEVC·회전·편집 목록·가변 프레임률)은 시험하지 않았다. 특히 첫 타임스탬프가 0이 아닌 MOV에서 `<video>.currentTime`과 문서 원본 시각이 어긋나는지 모른다. ② 큰 파일(수백 MB 이상)의 Worker 복사·해시 속도는 재지 않았다. ③ 미리보기 소리는 `<video>`가 직접 내며(원본 크기·조각 끄기 반영), 효과음·음악·밈 소리를 Web Audio로 맞추는 일은 V6. ④ 자막·밈 그리기는 V5·V6. ⑤ 실제 터치 기기에서 다듬기 손잡이 미확인. **2026-11-12 재측정**: 개발 PC에서 자른 자리 경계가 350~400ms로 늘어 `tests/e2e/videoImport.spec.ts`의 경계 시험이 실패했다(11회 모두). 같은 코드를 Chromium `--disable-audio-output`으로 돌리면 100~116ms로 통과했다(3회). 확정: 소리 출력 장치를 쓰는지가 경계 시간을 바꾼다. 추정: 그때 블루투스 헤드폰(QCY Crossky C50)이 연결돼 있었고 기본 출력 장치였을 수 있다(기본 장치는 확인하지 못했다). 그렇다면 블루투스 헤드폰을 쓰는 사용자도 자른 자리에서 0.3초쯤 멈춰 보일 수 있다. 고치지 않았다 |
| V5 자막 | §3 자막 | IME 시험 재사용, 자막 시작·끝 시각 일치, 영상 끝 넘김 처리. **2026-11-09 구현**: 자막 그림은 메인 스레드에서 layoutText로 그린 캔버스(`src/video/captionImage.ts`)이고, 미리보기는 `compose.ts drawOverlays`로 겹친다(V7 출력이 같은 함수를 1.5배로 쓴다). V3 미룸 ①: `geometry.ts`의 `moveWithin`·`resizeText`·`centeredAt`가 캔버스 크기를 받는다(기본값 슬라이드, `tests/contracts/geometry.spec.ts` 무수정 통과). 자막 조작 층은 슬라이드 `SelectionLayer`를 고치지 않고 `src/video/OverlayLayer.tsx`로 따로 두었다. `TextEditor`·`TextControls`는 그대로 함께 쓴다. 시험(`tests/e2e/videoCaption.spec.ts` 6개): 추가·빈 글씨·되돌리기, CDP 한글 조합 중 Enter·Esc·재생, 두 번 눌러 고치기·전부 지우면 삭제, 끌기·화면 밖 제한·모서리 비율, −/+·지금부터·끝 넘김 안내·타임라인 시작 손잡이 끌기(100ms 단위, 명령 1개), 미리보기가 startMs−1·startMs·끝−1·끝에서 그리는지, 세로 작품 기본값. 고친 화면 결함: 남은 글자 선택이 끌기를 취소시킴, 화면 가장자리 손잡이 잘림, 재생 막대가 고른 막대의 시작 손잡이를 덮음, 줄인 시간 안내가 확정 순간에 지워짐. 미확인: 실제 입력기(MS IME)·터치 기기 |
| V6 밈·소리 | §2 내장 목록, §3 밈, §8 미리보기 소리 | 밈 프레임·효과음 시각 ±1프레임, 반복 경계, 소리 끄기, 자산 라이선스 기록. **2026-11-09 구현**: 내장 목록 로더(`src/video/builtins.ts`)는 manifest 항목을 §5 상한으로 검사하고 파일은 통째로 받아 SHA-256을 확인한다. 숨긴 항목도 문서 검사에는 쓴다. 영상 편집기는 목록을 먼저 읽고 그 목록으로 문서를 검사한다(읽지 못하면 빈 목록, 영상·자막은 쓸 수 있음). 스티커 프레임 선택(`timeline.ts frameAtOrBefore`, 스티커는 m, 밈 영상은 m + 1ms)과 반복(`memeTime`)을 미리보기·출력이 함께 쓴다. ImageDecoder의 프레임 시각은 마이크로초라 ms로 바꿔 쓴다. 미리보기 밈 영상 소리는 `<video>`가 직접 내고(soundOn), 효과음(soundOn인 밈의 startMs에 1회)·배경음악(0초부터 반복, 작품 끝에서 자름)은 Web Audio로 재생 시계에 맞춘다. 자산은 자리 표시용(스티커 4·밈 영상 2·효과음 3·음악 2, `docs/asset-licenses.md`)이며 **실제 자산 출처는 사용자 결정 대기**. 시험: `tests/contracts/videoBuiltins.spec.ts` 4개, `tests/e2e/videoMeme.spec.ts` 4개(넣기 기본값·움직임·비율 크기·동시 상한 안내·밈 소리·끌어놓기·소리 패널·재생 때 음악+효과음 예약 수). **미확인**: 반복 경계·효과음 시각의 ±1프레임은 출력(V7)에서 해독해 확인한다. 최근 사용 목록은 넣지 않았다 |
| V7 내보내기 | §8 출력 | 출력 파일을 다시 해독해 §3의 식으로 계산한 프레임과 비교하는 자동 시험, 두 PC 측정, 플레이어 재생·YouTube 업로드(사람 확인). **2026-11-09 구현**: 가져오기 Worker를 `mediaWorker.ts`로 합쳐 내보내기도 한다(Mediabunny 청크 하나). 메인 쪽(`exportVideo.ts`)이 글꼴을 받고 자막을 1.5배 그림(ImageBitmap)으로 만들어 넘기고, 내장 밈·소리는 해시 확인한 Blob을 넘긴다. Worker 쪽(`exportJob.ts`)은 프레임 k마다 §3 식으로 조각 프레임(s + 1ms 이하)을 해독해 contain으로 그리고 `compose.ts drawOverlays`(미리보기와 같은 함수, scale 1.5)로 자막·밈을 겹친다. 스티커는 ImageDecoder 프레임 시각 ≤ m, 밈 영상은 m + 1ms 이하. 소리(`audioMix.ts`)는 판독기마다 48kHz 스테레오로 다시 표본화해 0.1초씩 더하고 −1~1로 자른다(원래 소리 × originalVolume·끈 조각 제외, 밈 영상 소리 반복, 효과음 startMs 1회, 음악 반복·작품 끝에서 자름 × musicVolume, 항상 소리 트랙). 형식은 H.264+AAC 둘 다 되면 MP4(`fastStart: 'reserve'`, moov 앞), 아니면 VP9+Opus WebM, 둘 다 안 되면 ENCODER_UNAVAILABLE. 8Mbps, 키 프레임 2초. OPFS 임시 파일로 흘려 쓰고 실패·취소 때 지운다. 시험 `tests/e2e/videoExport.spec.ts`(번들 Chromium, 소프트웨어 H.264): 3.5초 작품 → 105패킷(⌈3.5×30⌉)·3.52초·1920×1080·AAC·소리 RMS 0.26·moov가 mdat 앞, 자막 띠가 1000ms 프레임부터 2000ms 프레임 전까지·밈 영상이 2000~3000ms에만 보임(앞뒤 프레임 밝기 비교), 출력 중 이름 변경이 파일 이름에 섞이지 않음, 취소 뒤 임시 파일 없음·다시 내보내기. 1.5초·2.5초 프레임을 눈으로 확인(원본 프레임 번호 45·12, 자막 띠·하트·WOW 밈). 배포본 시험에서 자막·밈·음악 작품을 MP4로 만들 때 CSP 위반 0건. 묶음 크기: 첫 화면 761KB(변화 없음), 영상 편집기 84KB, 영상 작업 Worker 587KB. **미확인(사람·기기)**: Windows 미디어 플레이어 재생, YouTube 업로드 처리, 실제 휴대폰 영상, 10분 작품 출력 시간·메모리(V8 측정), 소리 시각 ±1프레임(효과음 위치를 표본 단위로 재지는 않았다), 하드웨어 H.264 경로(Chrome·Edge) |
| V8 통합 | §8 네트워크·CSP·실행 파일 | test:release·test:exe 통과, 기획안 §9 시나리오 7개. **2026-11-10 진행(완료 아님)**: ① `npm run test:exe` 통과(실행 파일 47831에서 배포본 시험 15개, 그중 영상 3개: 편집기 열기·저장·새로고침, 영상 2개 가져오기·끝까지 재생, 자막·밈·음악 작품 MP4 내보내기 CSP 위반 0건)와 서버 점검 15개. 이 실행 파일을 프리릴리스 `v0.0.3`으로 올렸다(RELEASE.md). ② 10분 작품 제품 화면 측정(`tests/video-v8`, `playwright.video-v8.config.ts`, 개발 PC Chrome, 배포본이 아닌 개발 서버(vite)에서): 합성 1080p30 H.264+AAC 599초 원본(603MB) 1개에 자막 10개·움직이는 스티커 10개·밈 영상 20개(60초씩, 같은 시각 밈 영상 2개+스티커 1개+자막 1개가 전 구간)와 배경음악을 넣은 작품을 상단 `내보내기`로 만들었다. 가져오기 1.9초, **내보내기 85.7초(영상 길이의 0.14배)**, 브라우저 전체 메모리 최대 **1,238MB**(렌더러 495MB·GPU 437MB, 2초 표본 38개), MP4 611MB(`avc1.640032`+AAC, 599.02초, 패킷 17,970 = 599×30). 9분 35.5초 프레임을 눈으로 확인했다(10번째 자막·하트·WOW·띠용 밈, 원본 프레임 번호 17,265 = 575.5×30). V2 같은 조건 측정(101초·1.05GB)과 비슷하다. RTX 3060 개발 PC 하드웨어 H.264 수치이며 8GB PC 기준 통과로 보지 않는다. ③ 슬라이드 계약 §8에 영상 모드 예외 한 문장을 넣었다. ④ 안내 문구: 읽을 수 없는 영상 안내를 아이폰 설정 이름('높은 호환성')에 맞추고, 내보내기 중 창에 "긴 영상은 몇 분 걸릴 수 있어요… 이 탭은 닫지 마세요"를 넣었다. USER_GUIDE에 영상 만들기 절과 영상 오류 안내 5개를 넣었다. v0.0.3 실행 파일에는 ③④가 들어 있지 않다(릴리스 뒤에 고쳤다). ⑤ Mediabunny MPL-2.0 고지는 릴리스 안내와 RELEASE.md에 적었고 앱 화면 안 고지는 없다. ⑥ 기획안 §9 시나리오 대응: 1(가져오기·자르기)·2(자막)·3(밈·소리 끄기·반복)·4(음악·원본 50%)·7(손상·용량 부족·취소·상한·둘째 탭)은 `tests/e2e/video*.spec.ts`에서 합성 WebM으로, 5(복원·`.canvavideo` 다른 프로필)는 `video.spec.ts`, 6(내보내기)은 `videoExport.spec.ts`와 배포본·실행 파일 시험에서 자동으로 확인한다. 휴대폰 MP4·MOV, 파일 재생(Windows 미디어 플레이어), YouTube 비공개 업로드는 사람 확인으로 남는다. ⑦ 사람 확인(2026-11-10): 사용자가 실제 PC에서 영상을 넣어 작품을 만들고 내보내기까지 되는 것을 봤다. **남은 것**: 8GB PC 측정(가상 PC 메모리 초과 원인 조사 보류), 사람 확인 3건(아이폰 MOV·HEVC는 영상이 없어 못 함, Windows 미디어 플레이어 재생, YouTube 비공개 업로드는 맨 마지막에), 어린이 관찰(미실시), 실제 밈 그림 |
| 효과음 1단계(2026-12-04) | §2 SoundOverlay, §3 효과음 시간 규칙, §4 addSound·setSoundVolume·따라가기 4단계, §5 효과음 요소, §8 소리 섞기 | **구현**: 검토서 [VIDEO_SOUND_EFFECTS_REVIEW.md](VIDEO_SOUND_EFFECTS_REVIEW.md) 조건 01~05·12·13. 효과음을 겹침 요소의 셋째 종류 `sound`로 두어(좌표 없음) 조각을 자르고 옮겨도 자막처럼 같은 장면을 따라간다. 소리 도구 맨 위 효과음 칸에서 카드를 누르면 재생 막대 위치에 소리 길이로 들어간다. 그리기(`compose.ts`)·화면 선택(`OverlayLayer.tsx`)은 효과음을 건너뛰고, 타임라인 막대는 손잡이 없이 시작만 옮긴다. 내보내기의 효과음 버퍼는 3초 고정에서 소리 ID별 소리 길이로 바꿨다(`exportJob.ts`). 내장 효과음을 게임 장면용 11개 더해 23개다(기존 12개·음악 파일 바이트 무변경). **시험**: 계약 `tests/contracts/videoSound.spec.ts` 14개(구현 전 실행에서 실패 확인, 1초보다 짧은 소리·끝 넘김·작품이 짧아져도 남음·좌표 명령 거부 포함), `videoCommands.spec.ts` 명령 21개 왕복, 내장 ID가 64자리 hex가 아님. e2e `tests/e2e/videoSound.spec.ts` 4개: 넣기·설정 줄·그리지 않음·화면 누름으로 안 골라짐, 250ms 소리 막대 끌기, 재생 예약(효과음 1 → 밈 효과음·음악 더해 3), 조각 소리를 끈 작품의 MP4를 다시 풀어 짝짝 구간 RMS 0.119·딩동 0.261·나머지 구간 0, 작게는 0.4~0.6배. 밈 효과음 예약 시험(`videoMeme.spec.ts`)은 고치지 않고 통과. 전체 npm test 747개 통과(이 폴더 서버를 5174에 띄워 돌렸더니 주소를 5173으로 고정한 시험 3개가 5174 요청을 외부로 세어 실패했고, 5173에서 그 셋만 다시 돌려 통과), 배포본 시험 17개, 실행 파일 시험 통과. 화면: 쇼츠 작품에 효과음 3개를 넣고 새로고침해도 다시 열렸다. **검토서와 다른 점**: 막대 끌기는 100ms가 아니라 끈 거리를 10ms 단위로 더한다(게임 순간에 맞추기 쉽게). 내보낼 때 소리 켠 밈의 효과음 파일을 받지 못하면 전에는 그 소리 없이 내보냈고, 지금은 효과음 요소와 같이 ASSET_MISSING("효과음을 불러오지 못했어요")으로 멈춘다(배경음악과 같은 규칙). 효과음 파일은 소리 켠 밈과 효과음 요소가 쓰는 것만 받는다. **미확인**: 새 효과음 11개의 음색(사람이 들어 보지 않음), 3초보다 긴 소리의 출력(내장 효과음은 모두 3초 이하라 2단계에서 시험), 효과음을 쓴 작품을 v0.0.8 이하로 열었을 때의 실제 화면 |
| 효과음 2단계(2026-12-04) | §2 soundManifest, §4 addSound userSound, §5 사용자 효과음, §6 소리 가져오기·저장소·원본 파일 | **구현**: 검토서 조건 05~10·15. 소리 파일(WAV·MP3·OGG·FLAC, 소리만 든 MP4·WebM)을 끌어놓기·파일 선택으로 가져와 Worker(`soundJob.ts`)에서 길이를 먼저 보고(15초) 48kHz WAV로 다시 만들고 앞뒤 무음을 자르고 봉우리를 0.9로 맞춰 OPFS `sounds/<sha256>`에 둔다. 작품 문서에 선택 필드 `soundManifest`, 기기에 "내 효과음" 보관함(`canvacraft-video-sounds` v1. 처음에는 밈과 함께 쓸 `canvacraft-video-library`로 만들었다가, main의 내 밈이 `canvacraft-video-memes`를 쓰고 있어 합칠 때 소리 전용으로 바꿨다)을 두고 `canvacraft-video` 버전은 올리지 않았다. 정리는 작품의 soundManifest와 보관함 id를 남긴다. `.canvavideo`에 `sounds/` 항목을 넣고 항목 상한을 올렸다(내 밈과 합쳐 102). **고친 기존 결함**: `AudioReader.addTo`가 첫 묶음을 읽기 전에 표본률 비율을 정해, 첫 호출을 48kHz로 읽었다. 44.1kHz 영상 소리는 내보낼 때 첫 0.1초가 빨리 읽혀 그 뒤가 약 8ms 어긋났고(계산값, 실제 44.1kHz 파일로 재지는 않음), 소리를 통째로 푸는 가져오기에서는 22,050Hz 소리의 0.3초 지점이 0.138초에 나왔다. 첫 묶음을 읽은 뒤 비율을 정하게 고쳤다(48kHz 소리의 출력은 고치기 전과 같은 값). **시험**: 계약 `tests/contracts/videoUserSound.spec.ts` 11개(등록·되돌리기, 다 지우면 필드가 빠짐, 64자리 ID 검사, 15초·바이트 수·중복·30종 상한, sniffAudio, 원본 파일 왕복·항목 누락·한 바이트 변경·44.1kHz 머리 거부, 영상 20개 + 소리 3개). e2e `tests/e2e/videoUserSound.spec.ts` 6개(가져오기·보관함·저장소·새로고침, 22,050Hz 모노 무음 자르기와 봉우리, 16초·소리 아닌 파일 거부, 끌어놓기에서 WAV·소리만 든 WebM·영상 구분, 정리와 앞 버전 정리, 3.4초 소리의 3.1~3.3초 구간 RMS 0.636과 원본 파일을 다른 브라우저에서 열기). 고친 기존 시험: 원본 항목 상한(103개에서 거부), 영상이 아닌 파일 안내 문구(영상이나 소리 파일이 아니에요), 1단계 문서 모양 시험(메모리의 빈 자리 대신 저장 JSON으로 비교). 전체 npm test 763개 통과(이 폴더 서버를 5174에 띄워 759개, 주소를 5173으로 고정한 시험 3개는 5173에서, 안내 문구 시험은 고친 뒤 다시), 배포본 시험 17개, 실행 파일 시험 통과. 배포본(CSP 적용)에서 소리 파일을 보관함에 넣고 들어 보기까지 CSP 위반 0건을 화면에서 확인했다. **미확인**: 실제 MP3·FLAC·M4A 파일(시험은 WAV와 페이지에서 만든 Opus WebM만), 탐색기에서 복사한 파일 붙여넣기, 사용자 소리 30종 × 15초 작품의 8GB PC 메모리, 효과음 3단계(새 탭으로 효과음 사이트 열기) |
| 효과음 3단계(2026-12-04) | §8 네트워크 | **구현**: 검토서 조건 11·14. 소리 도구 `내 효과음` 칸의 검색어 칸과 `인터넷에서 찾기`(Enter도 됨)가 고정 주소 `https://pixabay.com/ko/sound-effects/search/<검색어>/`를 noopener 새 탭으로 연다(`src/video/soundSearch.ts`). 처음 한 번 안내 창, 인터넷이 없으면 안내만, 내보내기 결과 창에 소리 저작권 한 줄. **사이트 확인(같은 날 브라우저로)**: 영어·한국어 검색 주소 형식이 맞고 한국어 검색어 `폭발`에 결과 1,868개가 한국어 화면으로 나왔다. 내려받기 단추는 주소 없이 스크립트로 동작해, 로그인 없이 받을 수 있는지는 단추를 누르지 않고는 알 수 없어 **확인하지 못했다**(파일을 내려받지 않았다). Pixabay 도움말은 사진·영상의 고해상도 내려받기에만 가입이 필요하다고 적고 소리는 언급하지 않는다. **시험**: 계약 `tests/contracts/videoSoundSearch.spec.ts` 3개(한글·`&`·`#`·`/`·`?` 인코딩, 주소가 늘 pixabay.com의 /ko/sound-effects/ 아래이고 질의·조각 없음, 빈 검색어, 50자·이모지), e2e `tests/e2e/videoSoundSearch.spec.ts` 4개(처음 안내 뒤 새 탭 주소·opener 없음·앱 페이지 외부 요청 0건, 둘째부터 바로 열기, 취소·Enter, 오프라인, 내보내기 결과 문구. 실제 사이트 접속은 가로챔), 배포본 시험 1개 추가(CSP·외부 요청 0건). 전체 npm test 770개(5173), 배포본 18개, 실행 파일 시험 통과. **미확인**: 로그인 필요 여부, 어린이에게 맞지 않는 결과가 나오는지(안전 검색 매개변수 없음), 실제 Edge·Chrome에서 팝업 차단 설정과의 관계 |

각 단계는 `npm test` 전체와 `tests/e2e/flow.spec.ts`가 계속 통과하는 것을 전제로 한다(AGENTS.md). 성능 목표(출력 시간 영상 길이의 2배 이내, 탭 메모리 1.5GB 이내, 밈 영상 2개 겹친 구간 20%인 작품의 출력 시간 1.5배 이내 등)는 기획안 §9에 있고 기준 기기는 RAM 8GB PC다. 개발 PC 수치만으로 통과 처리하지 않는다. 이 문서 작성만으로 V1 이후의 어떤 단계도 완료로 선언하지 않는다.

## 10. 결정 기록

### 사용자 결정 (2026-11-07 "기본값으로 진행")

| 결정 | 확정값 | 계약 위치 |
|---|---|---|
| 밈의 종류 | 움직이는 스티커(투명 애니메이션)와 소리 든 짧은 밈 영상 | §2 MemeOverlay, §3 밈 |
| 밈·효과음·음악 출처 | **2026-11-10 결정**: 밈 스티커·밈 영상은 가족이 그린 그림(`scripts/make-drawing-memes.mjs`), 효과음 12·음악 4는 코드 합성(`scripts/make-sounds.mjs`). 그림이 오기 전까지 자리 표시 밈을 둔다 | §2 내장 목록, §9 V6, `docs/asset-licenses.md` |
| 세로 영상 | 가로·세로 모두 지원. 새 작품을 만들 때 가로 영상·쇼츠 중에서 고르고(2026-11-22, 전에는 첫 영상의 방향), 섞이면 contain 여백 | §2 orientation, §3 좌표 |
| 작품 길이 상한 | 10분. V2 측정으로 줄일 수 있다 | §5 |
| 영상 저장 방식 | 브라우저 저장소에 복사 | §6 |
| 사진 조각 | 첫 버전에 넣지 않음 | §1 |
| WebM 안내 | 결과 창에 형식과 "YouTube에 올릴 수 있어요" 표시 | §8 결과 창 |
| 최근 작품 수 | 6개 | §6 시작 화면 |
| 영상 길이 한도(2026-11-10 추가 요청) | 보호자가 분·시간·무제한으로 정하는 브라우저 설정. 기본 10분. 열기에는 쓰지 않고 늘리는 편집만 막는다 | §5 길이 한도 설정 |
| 효과음 따로 넣기(2026-12-04 요청, 기본값으로 진행) | 1단계: 내장 효과음을 재생 막대 위치에 넣기, 크기 2단계, 게임 장면용 효과음 추가. 2단계(같은 날 구현): 소리 파일 가져오기와 내 효과음, 길이 상한 15초, 이름 "내 소리 n". 3단계(같은 날 구현): 새 탭으로 Pixabay 한국어 효과음 검색, 처음 한 번 안내 | §2 SoundOverlay·soundManifest, §3, §4, §5, §6 소리 가져오기, §9 |
| 조각 빠르기(2026-11-10 추가 요청) | 0.5·1·1.5·2·4배, 조각 단위(원하는 구간은 자르기로 떼어 낸다). 원래 소리는 높이도 함께 바뀐다 | §2 Clip.speed, §3, §4 setClipSpeed, §8 |
| 다음 기능 5가지(2026-12-05 추가 요청) | 화면 꽉 채우기(가운데 기준, 자동으로 켜지 않음), 조각 복제, 한 장면씩 옮기기, 쇼츠 길이 안내(3분, 막지 않음), 자막 테두리 글씨 | §2 Clip.fit·backdrop, §3, §4 setClipFit·duplicateClip, §8 |

### V2 측정 후 결정 (2026-11-09, 근거는 VIDEO_PHASE2_RESULTS.md)

| 항목 | 결정 | 근거(개발 PC) | 상태 |
|---|---|---|---|
| 스티커 파일 형식 | 애니메이션 WebP, `ImageDecoder`로 필요한 프레임만 | 512²×120프레임 674KB(APNG 2.0MB), 프레임당 1.3ms. 투명 WebM은 되지만 라이브러리가 `blob:` Worker를 더 띄운다 | 확정 |
| 영상 바이트 저장 위치 | OPFS | 삭제 즉시 용량 회수는 OPFS만 만족 | 확정 |
| 컨테이너 라이브러리 | Mediabunny 1.62.1(MPL-2.0) 정확한 버전 고정 | WASM 없음, 시험 Worker 묶음 589KB(gzip 147KB), MP4·WebM 쓰기·읽기, Fast Start. MOV·회전 정보는 실제 파일로 미확인 | 확정(MOV는 V4에서 확인) |
| 비트레이트 | 영상 8Mbps VBR | YouTube 권장값 | 확정 |
| 작품 길이 상한 | 10분 유지 | 개발 PC 10분 출력 최악 192초·메모리 1.2GB. RAM 8GB 가상 PC(그래픽 가속 없음) 최악 1,048초·**메모리 최대 5.6GB**(목표 1,200초·1.5GB) | **잠정**. 가속 없는 환경의 메모리 원인 조사는 보류(2026-11-09 사용자 결정). 실제 저사양 PC 확인이나 V7 출력 구현 때 확정 |
| `.canvavideo` 대용량 | 자체 STORE ZIP 스트리밍 + ZIP64 | 1GB 쓰기 10초, 목록 3ms, 힙 변화 없음 | 확정(구현 V3) |
| 공식 지원 형식 | MP4 우선 + WebM 대체 | H.264+AAC 인코딩이 3개 브라우저와 하드웨어 인코더 없는 8GB 가상 PC에서 통과. 가상 PC에서 MP4가 WebM보다 메모리를 덜 썼다 | **잠정**(메모리 원인 확인 후 확정) |
| Worker 안 소리 섞기 | Worker가 직접 합산 | Worker에 OfflineAudioContext 없음, 10분 섞기 2.0초 | 확정 |

V2에서 함께 바꾼 규칙: 원본 프레임 찾기에 1ms 허용(§3), Media id를 조각 해시로(§2·§6), 스티커 프레임 시각은 해독기 값(§3), MP4 Fast Start(§8).

### 사용자 밈 (2026-12-04 사용자 요청)

아이가 내장 밈이 낡았다고 해서 사용자가 직접 그림을 넣게 했다. 기술 검토와 구현 조건은 [VIDEO_USER_MEME_REVIEW.md](VIDEO_USER_MEME_REVIEW.md)에 있다. 사용자 결정: 붙여넣기(Ctrl+V)·그림 가져오기·검색 사이트를 새 탭으로 열기를 넣고, 앱 안 검색(검색 API)은 넣지 않는다. 검색 사이트는 정하지 않아 구글 이미지(안전 검색 요청)로 했다. 1단계는 멈춘 그림만이다(움직이는 그림은 첫 장면). 사용자 밈을 쓴 작품은 v0.0.8 이하에서 열리지 않는다(모르는 필드 거부). 쓰지 않은 작품은 그대로 열린다.

### 기획안과 달라진 점

| 기획안 | 이 계약 | 이유 |
|---|---|---|
| §7 "원본이 더 작으면 늘리지 않고 그대로" | contain으로 키우거나 줄인다(§3) | 720p 영상이 1080p 가운데에 작게 보이고 YouTube에서 검은 테두리가 생긴다 |
| §3 자막 스타일 예시 "크게·보통·말풍선" | 보통·크게·띠 없음(§3) | 말풍선은 backdrop 종류와 그리기 규칙을 늘려야 한다. 후속 범위 |
| §4 겹침 요소는 작품 시각 | 저장은 작품 시각이지만 조각 명령이 원본 프레임을 따라가도록 다시 계산한다(§4) | 앞을 자르면 자막이 다른 장면 위로 밀리는 문제를 막는다 |
| §3 "자막·밈이 영상 끝을 넘으면 줄이고 안내" | UI가 먼저 줄이고 명령은 거부한다. 조각 명령으로 넘게 되면 같은 명령 안에서 줄이거나 지우고 adjustedOverlays로 안내한다(§4) | 검사와 명령이 같은 규칙을 쓰기 위해 |
| §4 동시 밈 수는 상한만 | 추가·시간 변경·복제는 LIMIT_EXCEEDED로 거부하고, 조각 명령으로 넘게 되면 늦게 시작하는 밈부터 지운다(§4) | 조각 지우기가 밈 때문에 실패하면 아이가 이유를 알 수 없다 |
| §7 배경음악 길이 처리 없음 | 작품보다 짧으면 반복, 끝에서 자름, 페이드 없음(§8) | 음악 상한 5분·작품 10분이라 규칙이 필요하다 |
| §4 ErrorCode 2개 추가만 | 손상 파일 ASSET_INVALID, 바이트 없음 ASSET_MISSING, 초과 LIMIT_EXCEEDED로 기존 코드에 배정(§7) | 코드 수를 늘리지 않는다 |
| §2 기억 값 "형식 변경" | JSON `{kind,id}`, 옛 문자열은 슬라이드(§6) | 구체화 |

## 11. 다음 할 일

1. ~~V2 기술 검증~~ 2026-11-09 개발 PC와 RAM 8GB 가상 PC 측정(VIDEO_PHASE2_RESULTS.md §4·§4.1). 남은 V2 확인: 실제 휴대폰 영상 2~3개, Windows 미디어 플레이어 재생. 그래픽 가속 없는 환경의 출력 메모리 초과 원인 조사는 보류(개발 PC에서 재현 안 됨).
2. ~~V3 시작 화면·문서·명령·저장 틀~~ 2026-11-09 구현(§9 V3 행).
3. ~~V4 가져오기·미리보기·타임라인·자르기~~ 2026-11-09 구현(§9 V4 행).
4. ~~V5 자막, V6 밈·소리, V7 내보내기~~ 2026-11-09 구현(§9 각 행). 다음은 V8 통합(10분 출력 측정, 실행 파일 확인, 안내 문구, 슬라이드 계약 §8 한 문장)과 사람 확인(휴대폰 영상·플레이어·YouTube), 실제 밈 자산 결정. 다음은 V5 자막과 V3에서 미룬 ①(캔버스 크기 인자화).
5. V8 통합 2026-11-10 진행(§9 V8 행): 실행 파일 시험·10분 출력 측정(개발 PC)·안내 문구·슬라이드 계약 §8 한 문장을 마쳤다. 남은 것은 사람 확인(휴대폰 영상·플레이어·YouTube), 8GB PC, 어린이 관찰, 실제 밈 그림, 앱 안 MPL-2.0 고지.
6. 진행 상황은 PROGRESS.md에 남긴다.
