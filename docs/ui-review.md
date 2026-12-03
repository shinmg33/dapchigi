# SCH library UI 검수 · 2026-12-03

## 적용 기준

UI UX Pro Max → Impeccable → Vercel Web Interface Guidelines 순서로 진행했다. 구체적인 선택과 자동 추천의 적용 한계는 [DESIGN.md](../DESIGN.md), 제품 맥락은 [PRODUCT.md](../PRODUCT.md)에 기록했다. 앱 코드는 기존 HTML/CSS/JavaScript를 유지한다. 원문 및 문항 내용은 이번 변경에서 수정하지 않았다.

## Vercel 검수 결과

- index.html:15 - SCH library 제목·설치명·번역 제외 브랜드, 주요 화면 링크와 건너뛰기 제공.
- index.html:37 - 필터를 실제 label/select/input으로 구성, 검색·입력 필드 이름과 안내 연결.
- app.js:32 - 확대 동작을 키보드로 사용할 수 있는 실제 버튼으로 변경.
- ui.js:24 - 12,822개 문제/원문 이미지와 1,577개 이론 그림의 크기를 미리 지정.
- style.css:22 - 테마별 본문·보조문자·강조·정답·오답 대비를 실제 계산해 4.5:1 이상 확인.
- style.css:689 - 가시적인 포커스, 44px 주요 터치 영역, 안전 영역, reduced motion 및 긴 목록 content-visibility 적용.
- theory.js:51 - 표 영역을 가로 스크롤할 수 있게 제공하고 그림 확대를 버튼으로 연결.
- app.js:125 - 학습 조건과 보던 문항을 URL/로컬 저장소에 반영, 필드별 계정 동기화.
- app.js:756 - 메모/AI 해설/채팅 삭제 확인; AI 해설 편집 초안 유지 및 브라우저 이동 시 미저장 경고.

사용자가 붙여넣는 캔버스는 이미지·텍스트를 안전한 형태로 삽입하는 기존 붙여넣기 핸들러를 유지한다. 이는 붙여넣기를 금지하는 처리가 아니다. 원문 이론의 표 색·의학 사진·서식은 자료의 의미 보존을 위해 유지한다.

## Impeccable 기계 검사

engine 0.1.35의 `detect --json --changed`를 1회 실행했다. 네 항목을 확인했다.

- style.css:163 - 이전 segmented control의 경계선 규칙을 제거해 현재 공통 토큰과 중복되지 않게 수정.
- index.html:181, theory.html:30 - 닫힌 확대 창의 img 템플릿이다. src를 설정한 다음에만 창을 열며, 기본 화면에는 빈 이미지가 없다. 실제 확대·닫기·포커스 복귀를 검증한 의도적 예외.
- tests/browser-legacy.cjs:18 - 테스트 코드의 `img.naturalWidth` 텍스트를 HTML img로 잘못 인식한 오탐.

## 실제 확인 범위

- Chrome 격리 브라우저: 밝은/어두운 테마, 320/390/768/1024/1440px, 한국어 글꼴, 선택지 터치 영역, 메뉴 접기, 키보드 확대·캔버스 포커스, 이론 표/그림/목차.
- 기존 문제와 학습 기능: 지문·보기·사진·해설·원문, 단일/복수 답, 오답 재풀이, 누적 오답, 메모 자동 보관, 형광펜 구역, 보관/제외, 백업·잘못된 파일 거부.
- Firebase Auth/Firestore 에뮬레이터: 데스크톱/모바일 두 프로필의 설정·기록 공유, 재실행, 오프라인에서 서로 다른 필드 편집, 조건 초기화, 문항 위치, 입력 중 메모 보존, 계정 전환, 타 계정/비로그인 접근 거부.
- 실제 service worker: v1.4.1 → v1.5.0 → 후속 버전, 새 버전 알림, 업데이트 적용, 기록 보존, 과목·이론 오프라인 저장, 네트워크 오류 후 복구.

자동 핵심 테스트: Node 19개, Python 32개 통과. 실제 폰/태블릿 하드웨어, VoiceOver/TalkBack, 실사용 Google 계정 간 로그인을 이번 검수에서 직접 실행했다고 주장하지 않는다. 모바일 크기의 브라우저와 인증 에뮬레이터 검증이다.

글꼴은 Pretendard의 SIL Open Font License로 포함하며 `assets/fonts/OFL.txt`에 라이선스를 보존했다. 앱 글꼴은 외부 CDN에 의존하지 않는다. URL, manifest ID, localStorage 키, 데이터 ID와 Firebase 프로젝트 ID는 호환성을 위해 그대로 둔다.
