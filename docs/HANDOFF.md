# SCH library 개발 인수인계

[GitHub 기준 브랜치](https://github.com/shinmg33/dapchigi/tree/main) · [사용 중인 앱](https://shinmg33.github.io/dapchigi/) · [설치용 배포본](https://github.com/shinmg33/dapchigi/releases/latest) · [배포 내역](https://github.com/shinmg33/dapchigi/actions)

**현재 코드 기준은 v2.3.0입니다.** [기존 데이터](https://github.com/shinmg33/dapchigi/commit/5383ffc05d2f1d8aff44a868515f4ec3212f96a6) 기준 고유 문항 9,497개, 원본 과목 ID 23개, 화면상 19과목, 학습용 이미지 12,651개, 국시 이론 20과목 711단원입니다. 최신 코드를 볼 때는 현재 브랜치의 `package.json`, `version.json`, Git 이력을 우선합니다.

## 관리자 직접 검수와 수동 풀이 완료 · v2.3.0

기준은 main의 `05f75e7`입니다. [변경 사양](../specs/023-report-automation/spec.md)에 따라 제보자 응답을 기다리는 수정안까지 관리자가 직접 검수해 게시할 수 있습니다. 관리자 화면과 Firestore 규칙 운영 반영을 승인받았습니다. 기존 제보를 일괄 승인하거나 운영 문항에 시험 내용을 쓰지 않습니다.

- 문항 찾기에서 직접 편집을 열면 현재 게시본과 수정본을 비교합니다. 지문·보기·해설을 한 칸에서 수정한 후에도 정답과 사유를 별도로 확인합니다. 그림과 번호가 연결된 보기에는 기존 제한이 적용됩니다. 문제풀이 탭은 재사용합니다.
- 제보에 연결된 게시에서는 제보 상태와 현재 판을 대조한 뒤 수정 전후, 관리자 검수 표시, 문항과 이력을 함께 저장합니다. 제보자 승인과 자동 검토는 그대로 지원합니다. 원문 ID와 개인 저장 키는 유지합니다.
- 수동 채점은 오답노트에 포함하거나 제외하면 1회 풀이로 기록합니다. 판단만 바꾸면 시도 횟수가 유지됩니다. 다음 이동·새로고침 시 안 푼 문제에서 빠집니다. 다시 풀면 새 시도로 집계합니다.
- 원문 대조 세부 유형 11개는 중복 선택되며 기존 분류와 메시지 접두사를 유지합니다. 제보 성공 후 학습으로 돌아가고, 실시간 수신된 결과는 앱 내 알림과 내 제보에 표시됩니다. 브라우저가 닫힌 상태로 전달되는 기기 푸시는 추가하지 않았습니다.
- 제보자는 수신한 수정안을 고쳐 반영하거나 관리자에게 맡길 수 있습니다. 판단 대기 중에는 제보자가 최신판을 직접 고쳐 승인할 수 있습니다. 같은 제보에서 먼저 완료한 작업만 반영합니다. 끝에 보기를 추가하면 이전 정답을 유지합니다. 이전에 게시된 수정안과 연결된 이력, 익명 제보 보호, 그림 보기 잠금은 유지합니다.


검증은 로컬 Node 검사 57건과 GitHub의 단위 검사 87건, Firestore 에뮬레이터, Chrome 관리자·제보자·모바일 흐름에서 수행합니다. 제보자 응답 전 관리자 게시, 기존 동의 경로, 원문 대조 복수 선택, AI 결과 직접 수정 및 위임, 보기 추가 후 미리보기, 산과 206번 자료로 해설 끝 ⑤ 복원 및 정답 ③ 유지, 탭 재사용과 수동 문항 완료를 확인했습니다. 모바일 목록은 화면 밖 카드 렌더링이 지연되므로 검사할 버튼까지 이동한 뒤 내용을 확인합니다. 실제 사이트에서는 승인된 산과 206번만 처리 대상입니다. 전체 회귀 검사와 기기별 설치형 앱의 캐시 갱신은 별도 확인이 필요합니다.

## 문항 직접 수정과 제보자 승인 · v2.2.0

작업 기준은 main의 `c68887c`입니다. 앱과 Firestore 규칙을 함께 배포하고, 기존 제보 중 근거가 확인되는 건은 수정안을 보내 제보자가 승인한 뒤 반영하는 범위까지 승인받았습니다. [처리 사양](../specs/023-report-automation/spec.md)과 [작업자 설정](REPORT_WORKER.md)을 참고하세요.

- 세 제보 유형 아래에 ‘그냥 내가 수정할게요’를 추가했습니다. 등록 닉네임으로 발문·보기·정답·해설을 미리 확인하고 즉시 게시합니다. 문항 ID와 진도 키는 유지합니다. 현재 판과 원자료가 다르면 덮어쓰지 않습니다. 해설만 바꿀 때 기존 채점은 유지합니다.
- 관리자가 제보 카드에서 보낸 수정안은 본인만 승인할 수 있습니다. 동의 시 문항, 변경 이력, 처리 상태를 함께 저장하고 내 제보에서 수정 전후를 다시 표시합니다. 예전 익명 제보에 닉네임을 붙이지 않습니다. 발문 미복원·정답 불명은 채점을 보류합니다. 예방의학 498~558번의 누락된 다섯 단원은 화면 분류 단계에서 복구합니다.
- 운영 환경에 테스트용 문항이나 계정을 쓰지 않습니다. 운영 사용자 동의와 실제 알림 수신은 별도입니다. 미니PC 예약 작업과 구독 인증을 바꾸지 않았습니다. 작업자 업데이트 시 설치 문서를 따르고 이미 보낸 수정안은 재처리하지 마세요.
- [배포 전 검증](https://github.com/shinmg33/dapchigi/actions/runs/50320968150)에서 Node 84개, Firestore 에뮬레이터의 제보·알림·재제보 122개와 문항 게시 권한 검사를 통과했습니다. Chrome에서 직접 편집, 닉네임, 다른 기기 채점, 제보자 즉시 승인과 전후 비교, 익명 제보, 거절, 이전 승인 대기를 검증했습니다. 앱 버전 키는 `c10fb5acdea024bd`이며 문항 데이터 해시는 동일합니다.

## 제보 닉네임 · v2.1.4

기준 커밋은 `7480343`입니다. 신규 제보와 재제보는 기존 커뮤니티 아이디를 닉네임으로 사용합니다. 등록 화면에서 반영 시 공개됨을 안내합니다. 제보 문서의 reporterName을 서버 규칙에서 talkProfiles와 대조하고, 작업자가 승인 처리 직전 다시 확인합니다. 공개 정정에는 닉네임만 함께 기록합니다. 공개 안내 이전 제보에 프로필을 소급 연결하지 않습니다. 별도의 관리자 직접 정정으로 교체하면 이전 제보자 이름을 이월하지 않습니다.

앱과 운영 규칙을 함께 업데이트하세요. 이전 앱은 닉네임을 전송하지 못하므로 최신판을 열어야 제보할 수 있습니다. Node 63개, Firestore 에뮬레이터 122개, Python 68개 통과 및 1개 생략입니다. Chrome에서 최초 등록 뒤 작성 내용 유지, 기존 프로필 재사용, 재제보, 승인 후 이름 표시, 이름 없는 정정의 숨김을 확인했습니다. 별도의 Firebase Auth 에뮬레이터 의존 테스트는 관련 구간만 확인했습니다. 미니PC는 이 버전 이상으로 설치합니다.

## 제보 접수와 승인 · v2.1.3

2026-12-18 작업은 `main`의 `801d2de`에서 시작했습니다. 사용자가 테스트 후 앱·Firestore 규칙 공개 배포와 24시간 미니PC의 신규 제보 자동 처리를 승인했습니다. [처리 사양](../specs/023-report-automation/spec.md)과 [미니PC 설치와 검증](REPORT_WORKER.md)을 확인하세요.

- 원문 대조와 원문 자체 문제는 글 없이 접수하며 기타만 서술합니다. 제보 상태와 수정안은 본인과 관리자만 확인합니다. AI와 제보를 통해 작성한 관리자 수정안 모두 제보자가 등록을 선택해야 정정이 게시됩니다. 불명확한 건과 보류 요청은 관리자 판단 목록으로 이동합니다. 관리자가 독립적으로 문항을 검색해 정정하는 기존 기능은 유지됩니다.
- 이 PC는 미니PC가 아닙니다. 설치 시 최신 main의 version.json과 운영 사이트를 대조하고, 새 기기에서 구독 로그인·가상 교정·Firestore 연결을 확인한 다음 활성화하세요. 설치 전 제보는 소급 처리하지 않습니다. 브라우저 알림은 기기에서 직접 구독해야 합니다. 닷 수신 주소 설정은 선택 사항입니다. 계정 파일을 옮기거나 커밋하지 마세요.
- 검증은 Node 60개와 Python 68개 통과, 별도 이론 저장소 검사 1개 생략입니다. Firestore 에뮬레이터에서 권한·재제보 등 107개 검사와 Chrome 가상 계정의 세 가지 유형 저장, 승인·보류를 확인했습니다. 관리자 판단과 수정안, 상단바, 미리보기, 오프라인 앱 전환, 정적 파일 4,860개의 PDF·작업자 제외도 점검했습니다. 기존 Firebase Auth 의존 스위트 전체, 미니PC의 실구독 자동 호출, 예약 작업, 푸시·닷 수신 및 실제 사용자 제보 처리는 미검증입니다. 이 PC의 제한된 셸은 CLI 로그인 확인 후 로컬 상태 저장소 접근 오류로 실행을 중단했습니다.

## 업데이트 구분과 초기 가상 제보 실험

- 앱 화면이나 기능이 바뀌면 **새 버전 있음**, 앱과 문항이 함께 바뀌거나 이전 빌드의 구분 정보가 빠진 경우에도 같은 표시를 사용합니다. 문항·해설·문항 이미지·문항별 이론 연결만 바뀌면 **문항 업데이트 있음**으로 표시합니다. 실제 적용 후 **일부 문항 업데이트됨** 안내가 사라집니다. 실시간 정정은 캐시 복원, 최초 동기화, 비활성 정정, 시각만 바뀐 반복 수신을 제외합니다.
- `tools/build_offline.py`는 앱 파일과 문항 데이터에 각각 해시를 부여합니다. 앱 배포 전에 반드시 다시 실행합니다. 패치 번호만으로 내용 변경을 추정하지 않습니다. 새 문항 파일 종류는 빌드 분류와 `tests/test_release_parts.py`를 함께 갱신합니다.
- [가상 제보 실험](../specs/022-report-pilot/spec.md)은 `python tools/report_pilot.py`로 실행합니다. 출력된 주소의 산과 115번 사본을 사용합니다. 기본값은 예시 재생입니다. `--codex`를 쓰면 전송 버튼을 누를 때 ChatGPT로 로그인된 Codex CLI를 한 번 호출합니다. 이 PC의 격리 환경에서는 CLI 인증 확인 후 응답 수신에 실패했습니다. 실패를 성공으로 표시하지 않습니다.
- `--cloud-handoff`는 작업자가 직접 전달하는 실험입니다. 개인용 Codex Cloud 환경 `dapchigi`에 앱 저장소만 연결해 새 작업에서 원격 `801d2de`의 산과 115번을 대조했습니다. 시험용 사본에 빠진 t를 찾아 `late deceleration`으로 복구한 초안을 받았습니다. 검토와 작성은 같은 Cloud 대화에서 두 번에 나누어 요청했습니다. 각 단계와 응답을 수동으로 전달해 로컬 상단바의 네 단계와 검토 대기 문구를 확인했습니다. 기본 재생도 이 응답을 사용합니다.
- 별도의 OpenAI API, 운영 Firebase, 실제 사용자 제보, 정답과 채점 변경, 자동 게시를 사용하지 않습니다. 이 실험의 상태 표시와 검증 도구는 배포본에서 제외됩니다. 로컬 서버를 종료하면 진행 상태도 종료됩니다.
- 검증은 Node 38개 통과, Python 68개 통과 및 별도 이론 저장소 검사 1개 생략입니다. Chrome에서 `tests/browser-report-pilot.cjs`와 `tests/browser-update.cjs`(기준 커밋 `801d2de`), 기존 미리보기 세 종류를 확인했습니다. 오프라인 전환, 통신 오류 복구, 기록 보존, 320~1500px 상단바, 키보드와 다크 모드를 포함합니다. 정적 배포본 4,860개 파일에 실험 도구와 PDF가 없는 것도 확인했습니다.

## 새 컴퓨터에서 시작하기

**로컬 PC**에서 처음 받을 때는 Git과 Python 3.10 이상을 준비합니다. 경로에 공백이 있으면 따옴표로 감싸세요. 이미 프로젝트를 받은 PC는 아래의 기기 전환 절차를 사용합니다.

```sh
git clone https://github.com/shinmg33/dapchigi.git SCH-library
cd SCH-library
python tools/dev.py
```

**브라우저**에서는 [GitHub Codespaces로 열기](https://codespaces.new/shinmg33/dapchigi)에서 작업할 브랜치를 확인하고 터미널에서 `python3 tools/dev.py`를 실행합니다. 포트 탭에서 8783을 비공개로 열면 앱으로 연결됩니다. [GitHub의 포함 사용량과 요금](https://docs.github.com/en/billing/concepts/product-billing/github-codespaces)을 확인하고 작업 후 환경을 중지하세요. 로컬 개발에는 Codespaces가 필요 없습니다.

- PC에서 [문제풀이](http://127.0.0.1:8783/dapchigi/) · [보기형 예제](http://127.0.0.1:8783/dapchigi/?subject=ob&question=115) · [이론정리](http://127.0.0.1:8783/dapchigi/theory.html)를 엽니다. 정적 웹앱이라 별도 프런트엔드 빌드가 필요 없습니다. macOS와 Linux에서는 환경에 따라 `python3`를 씁니다.
- 개발 서버는 실행에 필요한 파일만 제공합니다. Firebase 연결을 끄고 앱 파일을 캐시하지 않아 새로고침으로 수정 내용을 확인할 수 있습니다. 학습 기록은 해당 브라우저에 남습니다. 실제 계정 로그인, 관리자 전송, 기기 간 동기화는 이 화면에서 검증할 수 없습니다.
- 오프라인 동작은 `python tools/dev.py --pwa --port 8784`로 분리해 검사합니다. 다른 탭의 기존 캐시와 섞이지 않도록 별도 포트를 씁니다. 서버 종료는 Ctrl+C입니다.
- Codex 등으로 이어갈 때는 저장소 루트를 열고 아래 요청으로 시작할 수 있습니다.

> 이 폴더의 AGENTS.md, docs/HANDOFF.md와 관련 specs 문서를 읽고 Git 상태와 최신 변경을 확인해 줘. 기존 학습 기록과 설치 주소를 보존하고, 수정 후 관련 자동 테스트와 PC·모바일 화면을 확인해 줘. 이번 요청은 다음과 같아.

## PC를 바꿀 때

작업 중인 코드는 GitHub에 올린 브랜치로 이어갑니다. 대화와 설치용 ZIP에는 아직 푸시하지 않은 변경이 포함되지 않습니다. 아래 이름은 예시입니다.

1. 처음 시작할 때 `git status -sb`로 로컬 수정이 없는지 보고 `git switch main`, `git pull --ff-only`, `git switch -c feature/study-menu` 순으로 실행합니다.
2. 자리를 옮기기 전 `git diff`로 검토합니다. `git add` 뒤에는 변경한 파일명만 지정하고 `git diff --cached --check`, `git diff --cached --stat`을 확인합니다. `git commit -m "학습 메뉴 개선"` 후 `git push -u origin feature/study-menu`로 올립니다.
3. 다음 PC에서 `git fetch origin`, `git switch feature/study-menu`, `git pull --ff-only`로 이어갑니다. 작업 중인 변경이나 충돌이 있으면 먼저 해당 변경을 보존하고 차이를 검토합니다. 강제 푸시로 덮어쓰지 않습니다.
4. 돌아올 때도 같은 브랜치에 커밋하고 푸시합니다. 검토와 배포 승인이 끝난 변경만 `main`에 반영합니다. **main에 푸시하면 실서비스에 자동 반영됩니다.**

## 자료와 저장소

| 역할 | 저장소와 로컬 위치 | 언제 필요한가 |
|---|---|---|
| 앱과 문항 | [dapchigi](https://github.com/shinmg33/dapchigi) · 현재 폴더 | 일상적인 개발은 여기에 모두 있습니다. 앱 이름과 기존 URL이 다릅니다. |
| 학습용 그림 | [dapchigi-media](https://github.com/shinmg33/dapchigi-media) · `../dapchigi-media` | 앱 저장소에도 원본 배포 이미지가 있습니다. 새 이미지나 경로를 운영 서버에 반영할 때 필요합니다. |
| 국시 이론 본문 | [dapchigi-kmle](https://github.com/shinmg33/dapchigi-kmle) · `../dapchigi-kmle` | 미리보기는 옆 폴더가 없으면 공개 이론을 온라인으로 읽습니다. 오프라인 확인, 이론 전체 검사와 통합 ZIP 제작에는 옆 폴더가 필요합니다. |

아래 명령은 앱 저장소 루트에서 필요한 항목만 실행합니다. 같은 이름의 체크아웃이 있으면 그 폴더에서 변경 사항을 확인하고 최신화합니다.

```sh
git clone https://github.com/shinmg33/dapchigi-kmle.git ../dapchigi-kmle
git clone https://github.com/shinmg33/dapchigi-media.git ../dapchigi-media
```

**공개 범위**는 기출 문항·해설·사진 및 허락받은 이론 자료입니다. 원본 PDF, 변환 전 이미지 폴더 `img/`, 비공개 이론 원천 자료, 국시 기출문제, 실사용자 데이터, 로컬 인증 파일은 포함하지 않습니다. 공개 저장소만으로 기존 문제를 수정하고 다시 빌드할 수 있습니다. 새 PDF의 OCR·영역 추출을 다시 할 때만 적법하게 확보한 원문과 해당 도구가 요구하는 원본 이미지가 필요합니다. 원본은 개발 PC의 별도 보관 공간에서 관리하세요.

## 작업별 안내

| 바꿀 부분 | 먼저 볼 파일 | 주의점 |
|---|---|---|
| 문제 화면·채점·소거 | `app.js`, `study-core.js`, `study-tools.js`, `floating-answers.js`, `style.css`, `ui.js` | 단답·복수정답·이미지·플로팅·키보드를 함께 검사합니다. 소거는 현재 시도에만 적용합니다. ㄱ·ㄴ·ㄷ 지문은 읽기 전용입니다. |
| 과목·학년·시험·진도 | `subject-groups.js`, `filters.js`, `preferences.js`, `tools/exam_tags.py` | 화면 표시 번호와 저장 ID는 다릅니다. 동일 문항의 여러 출제 연도를 유지하고 어느 연도에서 풀어도 한 번만 집계합니다. |
| 원문·정답·해설 | `build.py`, `content/`, `tools/exam_variants.py`, [검토 기준](../tools/WORKER_GUIDE.md) | 원문 범위, 정답과 선지 순서, 공통 자료와 다음 쪽을 대조합니다. 원문과 AI 보충 설명을 구분합니다. |
| 이론 링크 | `theory.js`, `theory-index.js`, `tools/link_kmle_theory.py`, [이론 문서](kmle-theory.md) | 직접 연관된 단원을 연결합니다. 변경 후 `kmle-links.js`와 `content/kmle-link-review.json`을 함께 봅니다. |
| 메모·형광펜·손필기 | `app.js`, `handwriting.js`, `ink-store.js` | 원래 텍스트 위치, 필기 좌표, 기존 브라우저 저장소를 보존합니다. 기록 내보내기 JSON만으로 손필기를 복구할 수 없습니다. |
| 계정·진도 동기화 | `cloud-sync.js`, `sync-core.js`, `sync-pages.js`, [동기화 설계](../specs/021-scale/spec.md) | 문항별 records가 원장입니다. studyCache는 초기 읽기용이며 손상 시 원장을 읽습니다. 미전송 기록, 삭제 표시와 계정 분리를 보존합니다. |
| 댓글·이모티콘·제보 | `discussion.js`, `activity.js`, `report-ui.js`, `admin.js`, `content-client.js`, `firestore.rules` | 로그인 권한과 익명성, 중복 크레딧 지급 방지를 검사합니다. 관리자 답변 전송은 실제 제보자에게 보입니다. |
| 설치·업데이트 | `pwa.js`, `sw.js`, `study-assets.js`, `tools/build_offline.py`, `tools/package_app.py` | 웹, 설치형 앱, ZIP의 리소스 경로가 다릅니다. 새 실행 파일은 캐시와 배포 목록에도 포함하세요. |

### 데이터 변경 순서

- 문항은 `sid`와 원래 `no`가 저장 키입니다. `lm2/lm3/lm4`와 `path/path_cheonan1/path_cheonan2`는 화면에서만 통합합니다. 시험 대비 학기는 과목 기준입니다. 신경과는 3학년 1학기, 신경외과는 2학기입니다.
- 먼저 과목별 `content/<sid>/`와 해당 문항의 변경 내역을 찾습니다. `build.py`에서 적용 순서를 확인하세요. 원문 보정은 `source-repairs.json`, 보기·정답은 `question-revisions.json`, `answer-resolutions.json`, 해설은 `explanation-revisions.json`, 보충 설명은 `ai-explanations.json` 등을 확인합니다. 마지막 단계의 `exam-repairs.json`, `exam-tags.json`, `exam-variants.json`이 앞선 자료에 영향을 줄 수 있습니다.
- 지문이 같아도 선지·채점 기준이 다르면 각각 분리합니다. 예를 들어 [산과 4학년](https://shinmg33.github.io/dapchigi/?subject=ob&question=83-1)과 [2학년](https://shinmg33.github.io/dapchigi/?subject=ob&question=83)은 서로 다른 문제입니다. 기존 기록이 남아야 하는 쪽의 키를 유지합니다. 같은 문제의 재출제는 태그로 처리합니다. 원문이 불완전한 경우 임의로 답을 만들지 않습니다.
- `data.js`는 빌드 결과입니다. 수정 원본과 생성 결과를 함께 커밋합니다. 이미지·표·손표시 및 공유 지문은 [문항 검토](question-review.md), [표](source-tables.md), [묶음 문항](grouped-review.md)을 참조하세요. 신규 PDF 준비는 [README 개발 절차](../README.md#개발)를 따릅니다.

## 테스트와 재생성

개발 도구 설치는 처음 한 번만 합니다. Python 가상 환경을 활성화한 후 진행하세요. Node.js 22 이상을 권장합니다. Windows에서 npm 실행이 막히면 `npm.cmd`를 사용합니다.

```sh
python -m pip install -r requirements.txt
npm ci
npx playwright install chromium
```

| 변경 종류 | 확인할 명령 |
|---|---|
| 빠른 기본 검사 | `npm test` 및 `python -m unittest discover -s tests -v` |
| 브라우저 | `python tools/dev.py`를 켠 채 다른 터미널에서 `npm run test:preview` |
| 문제·해설 | `python build.py`를 먼저 실행하고 최종 문항과 정답을 확인합니다. 이론 연결 변경 시 `python tools/link_kmle_theory.py`도 실행합니다. |
| 앱·데이터 배포 전 | `python tools/build_offline.py` 후 `git diff --stat` 및 `python tools/package_app.py --dist _site` |
| Firestore 권한 | Java와 로컬 도구 설치 후 `npx firebase emulators:exec --only firestore --project demo-dapchigi "npm run test:rules"` |

로컬 v2.1.3의 기본 검사는 Node 38개, Python 69개입니다. 옆에 이론 저장소가 없으면 로컬 이론 해시 검사 1개가 건너뛰어집니다. 화면 검사는 선지가 분리된 문항, 작은 화면의 보기 상자·기존 형광펜, 소거·복원·단축키·플로팅·그림 확대를 확인합니다. 예전 개별 브라우저 테스트 일부는 Windows Chrome 경로 또는 별도 에뮬레이터를 전제로 합니다. [과거 검증 기록](validation.md)의 버전별 결과와 이번 변경에서 실행한 검사를 구별하세요.

## 배포와 복구

1. 개인 기록, 인증 코드, 토큰, 서비스 계정 키, 로그, 백업 파일, PDF가 변경 목록에 없는지 확인합니다. 테스트로 실제 제보를 보내거나 운영 데이터를 초기화하지 않습니다. Firebase는 무료 플랜을 유지합니다. 권한 규칙과 색인은 Pages가 배포하지 않습니다.
2. 앱 릴리스라면 버전을 올리고 `package.json`과 `package-lock.json`을 함께 갱신한 후 최종 빌드와 테스트를 실행합니다. 개발 문서만 바꿀 때는 앱 버전을 유지합니다. 줄바꿈 차이는 업데이트로 취급하지 않습니다.
3. 이미지가 바뀌면 `python tools/package_media.py`가 옆 저장소에 만든 변경을 검토해 먼저 배포하고 실제 이미지 주소를 확인합니다. 이론 변경도 해당 저장소부터 배포합니다. 기존 버전에서 참조하는 파일은 보존합니다.
4. 승인된 변경을 `main`에 반영한 뒤 [Pages 작업](https://github.com/shinmg33/dapchigi/actions/workflows/pages.yml)과 [운영 버전](https://shinmg33.github.io/dapchigi/version.json)을 확인합니다. 설치 앱을 재설치하지 않고 기존 진도, 오답, 메모, 손필기와 오프라인 이미지를 검사합니다.
5. 전체 ZIP은 옆 폴더에 이론 저장소를 준비한 뒤 `python tools/package_app.py --zip ../SCH-library.zip --theory-library ../dapchigi-kmle`로 만듭니다. 원본 PDF 제외와 파일 무결성을 확인하고 해당 버전의 GitHub Release에 첨부합니다.
6. 문제가 생기면 마지막 정상 커밋과 차이를 확인하고 해당 변경만 되돌리는 커밋을 검토합니다. 이미 새 버전이 설치된 경우 복구 빌드의 버전을 올려 다시 검증합니다. 기록 삭제나 저장소 이력 강제 변경은 피합니다.

## 최근 작업과 남은 확인

- 2.1.0에서 동기화 초기 읽기 비용, 제보 답변 목록, 이미지 분리 배포를 정리했습니다. 2.1.1에서 시험별 선지를 분리했고 2.1.2에서 소거와 보기 정렬을 추가했습니다.
- 개발 환경 이전 시 GitHub 단독 복제본에서 원본 PDF 없이 문항과 오프라인 목록을 재생성했습니다. 2.1.2 공개 파일과 같은 결과를 확인했습니다. PC별 줄바꿈 차이에 대한 회귀 검사와 개발 전용 서버를 추가했습니다.
- 이 과정에서 운영 Firebase 설정과 사용자의 학습 기록, 문항 정답은 변경하지 않았습니다. 새 자료 추출, 실제 사용자 간 동기화, 별도 기기에서의 필기 동작은 해당 기능 변경 시 따로 확인하세요.
- 다음 인수인계에는 작업 브랜치와 커밋, 바뀐 화면·데이터, 실제 통과한 검사, 재현 가능한 미해결 항목을 남기세요.
