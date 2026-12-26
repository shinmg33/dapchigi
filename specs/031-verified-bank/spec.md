# 문항 기준본과 예방의학 전환 검증

## 보존 대상

기준은 공개된 v2.5.4 커밋 `cedbdc690bcc5295bc282d7e610e3c77fea4cdcf`다. 전 과목 9,662개의 복원 결과를 `bank/restored-v2.5.4.full.json.gz`에 고정한다. `bank/baseline-v2.5.4.json`은 과목·문항 ID, 필드 전체의 해시, 게시된 정정의 기준값(basis), 채점 버전, 과목별 표시 순서와 출처 목록을 검증한다. 두 파일 모두 개발 자료이며 배포 패키지에 넣지 않는다.

학생의 브라우저 저장소나 비공개 Firestore 문서는 기준본 입력에 포함하지 않는다. 기존 `dapchigi.*` 키와 과목·문항 번호로 저장된 진도, 메모, 오답과 형광펜을 계속 읽는다. 실시간 게시본은 기존 기준값으로 확인한 뒤 기준 문항 위에 적용한다.

## 예방의학 검증

1. `npm run bank:check`로 전체 문항 ID·내용·채점·편집 허용 목록·오프라인 과목 수를 검사한다.
2. `npm run bank:pm`으로 검증된 입력에서 `bank/pm.json`을 생성한다. 초기 대상은 1,043문항이다.
3. `python tools/dev.py --port 8783`와 `python tools/dev.py --port 8784 --compiled-pm bank/pm.json`으로 기존 화면과 새 문항집 화면을 각각 연다. `node tests/browser-bank-pilot.cjs`가 Chrome에서 두 경로를 비교한다. 운영 앱과 상시 검토기의 기본 진입점은 기존 복원 경로다.
4. `node --test tests/bank-archive.test.cjs tests/bank-build.test.cjs tests/bank-pilot.test.cjs`로 압축본의 내용, 전 과목 기준본 재현, 검토기가 읽은 예방의학을 검증한다. 이전 검토기에서는 54문항이 '치료순응도'로 표시됐다. 새 문항집은 학습자가 이미 보는 단원명을 사용한다.

고정 시점의 코드를 별도 체크아웃한 경우 `node tools/bank-build.cjs freeze --source <v2.5.4경로> --output <대상경로>`, `export`로 두 기준 파일과 당시 예방의학 문항집을 재생성할 수 있다. 현재 문항집은 `compile`로 재생성한다. 역사적 출제 오류에 대한 즉시 정정과 원문 대조 이력은 기존 제보·게시 경로를 사용한다. 향후 기준 콘텐츠 자체를 개정할 때는 기존 ID와 채점 기록의 호환성을 검토하고 명시적인 개정 기록을 추가한다.

## 새 시험 등록

[PDF 등록 절차](../../docs/PDF_INTAKE.md)에 따라 확인된 문항을 등록하고 `python tools/prepare_bank.py --write`로 학습 데이터·규칙·오프라인 파일을 함께 생성한다. 검증 실패 시 생성 전 파일로 복구한다. `python tools/prepare_bank.py`는 작업물을 수정하지 않고 등록표와 실제 배포 파일을 대조한다. 새 문항은 등록된 ID만 허용하고 기존 문항과 과목 순서를 대조한다.

GitHub의 문항 검증 작업은 별도 시험 PDF를 임시로 만들어 등록·빌드 과정을 확인한다. 운영 배포 작업도 패키징 전에 데이터, 편집 허용 ID, 이미지, 오프라인 파일과 버전을 검사한다. 실제 Firestore 규칙 게시 및 미니PC 전환은 해당 배포 단계에서 별도로 확인한다.
