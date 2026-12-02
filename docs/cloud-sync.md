# Google 계정 진도 동기화

일반 사용자는 실행 주소에서 Google로 로그인하면 된다. 별도 개발 설정은 필요 없다.

## 운영 구성

- Firebase 프로젝트: `dapchigi-shinmg33`, 웹 앱 `Dapchigi`.
- Google 로그인만 사용하며 GitHub Pages 호스트 `shinmg33.github.io`를 허용한다.
- Firestore Standard 기본 데이터베이스, 무료 할당량(`freeTier: true`). 배포 도구가 생성한 기본 위치는 `nam5`다. 결제 계정을 연결하지 않았다.
- 데이터는 `users/{uid}/records/{kind}~{subject}~{question}`에 저장된다. 보안 규칙은 로그인한 본인에게만 읽기·쓰기를 허용한다.
- 문제·해설·사진은 공개 정적 파일이고 개인 풀이 기록과 메모는 계정별 데이터다. 원본 PDF는 업로드하지 않는다.

## 충돌과 오프라인 처리

문항의 풀이(시도·오답 횟수와 오답 제외 상태 포함), 메모, AI 메모, 형광펜, 수동 보관 표시를 각각 독립된 레코드로 동기화한다. 시각과 고유 작업 ID로 변경 순서를 정하고, Firestore 트랜잭션으로 오래된 변경이 최신 변경을 덮어쓰지 않게 한다. 같은 문항의 같은 필드를 동시에 수정하면 기기의 편집 시각이 나중인 변경을 사용한다. 기기 시계가 크게 어긋나면 자동 날짜·시간 설정을 확인해야 한다.

삭제는 `null` 값을 가진 레코드로 남겨 다른 기기의 오래된 값이 되살아나지 않게 한다. 보낼 변경은 로컬 저장소에 먼저 기록하고 연결 후 재시도한다. 로그인 이전의 기존 기록은 첫 계정에 합치되 같은 문항에 서버 기록이 있으면 서버를 우선한다. 다른 계정으로 바꾸면 별도의 로컬 저널과 서버 기록을 사용한다.

보관함의 자동 포함 여부는 동기화된 메모·AI 메모에서 계산합니다. 수동 보관 해제는 메모를 삭제하지 않습니다. 누적 오답 횟수도 같은 문항의 풀이 레코드에 저장되므로, 두 기기에서 같은 문항을 동시 편집하면 나중 편집을 사용하는 기존 충돌 규칙을 따릅니다.

암기 캔버스·화면 설정·Gemini API 키와 채팅 설정은 동기화하지 않는다. 서비스워커는 Firebase 인증/API 응답을 캐시하지 않는다. 로그아웃은 기기 기록을 삭제하지 않는다.

## 개발 및 배포

`cloud-config.js`는 공개 웹 앱 설정이며 관리자 자격 증명이 아니다. 사용자 데이터 접근 권한은 `firestore.rules`에서 제어한다. Firebase CLI 로그인 토큰이나 서비스 계정 키를 저장소에 넣지 않는다.

```powershell
firebase deploy --only auth,firestore:rules,firestore:indexes --project dapchigi-shinmg33
```

브라우저 SDK는 Firebase JS 13.4.0을 사용한다. SDK를 갱신할 때 `tools/firebase-entry.js`를 esbuild로 브라우저용 bundle/minify하여 `vendor/firebase.js`를 만들고 `tools/build_offline.py`를 다시 실행한다. 재현용 의존성과 명령은 package.json에 기록되어 있다.

보안 규칙과 두 기기 동기화 검증에는 Firebase Auth/Firestore 에뮬레이터를 사용한다. 운영 Google 로그인과 실제 모바일 설치 검증 여부는 validation 문서를 확인한다.
