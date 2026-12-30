# 전 과목 표준 문항집 관리

일반적인 문항 추가와 수정은 [관리자 문항 편집기](BANK_EDITOR.md)를 사용한다. Windows에서는 [편집기 실행 파일](../SCH-Bank-Editor.cmd)을 더블클릭하면 된다. 아래에는 같은 등록표를 사용하는 명령줄 절차를 정리했다.

명령줄에서 문항을 추가하거나 수정할 때는 JSON 양식이나 시험지 등록표를 사용한다. 학생 화면, 관리자 화면, 미니PC 검토기는 모두 같은 `question-bank.js`를 사용한다. 문항 하나를 수정할 때 자바스크립트에 문항 번호를 추가할 필요가 없다.

| 할 일 | 시작할 곳 |
|---|---|
| 기존 문항의 지문·보기·정답·해설·단원·출처·연도·이미지 범위 수정 | `python tools/prepare_bank.py --draft "pm~78"` |
| 기존 시험지에서 누락된 문항 한 개 추가 | `python tools/prepare_bank.py --new "pm~extra-79" --from "pm~78"` |
| 새 시험지 한 회 추가 | 로컬 편집기 → [시험지 PDF 등록](PDF_INTAKE.md) |
| 저장된 자료로 전체 문항집 다시 만들기 | `python tools/prepare_bank.py --write` |
| 변경 없이 전체 검사 | `python tools/prepare_bank.py` |

저장소 루트에서 Python 3.10 이상과 Node.js 22 이상을 사용한다. 검증 환경은 Python 3.12와 Node.js 24다. 전체 테스트는 `npm ci` 후 실행한다. 시험지 추출에는 `python -m pip install -r requirements.txt`도 필요하다. 현재 문항집을 재생성할 때 원본 PDF는 필요 없다.

## 문항 찾기

[과목 목록](../bank/README.md)에서 과목 ID와 문항 수를 확인한다. `bank/pm.json`처럼 과목마다 파일 하나가 있으며 한 줄에 한 문항이 들어 있다. `sid`와 `no`를 물결표로 연결한 값이 저장 ID다. `pm~78`, `ob~461`, `pm~928-1`이 예다. 표시 번호나 출제 번호가 같은 경우 반드시 출처와 지문도 대조한다. 병리학과 진단검사의학 등 화면에서 묶인 과목은 원래 과목 ID를 쓴다.

## 기존 문항 수정

1. 다음 명령으로 편집용 JSON을 만든다. 같은 이름의 임시 파일이 이미 있으면 덮어쓰지 않는다.

   ```sh
   python tools/prepare_bank.py --draft "pm~78"
   ```

2. 출력된 파일을 연다. 첫 수정이라면 `work/pm~78.0001.json`이다. `reason`에 수정 근거를 쓰고 `set` 안의 변경할 값만 고친다. 다른 필드는 그대로 두어도 된다. `id`와 `baseSha256`은 그대로 둔다.
3. 지문·보기·정답 중 하나라도 고쳤으면 원문 답안을 대조한다. `answer`는 1부터 시작하는 보기 번호 배열이다. 복수 정답은 `[1, 3]`으로 쓴다. 불확실하거나 자동 채점할 수 없으면 `[]`로 둔다. 확인 후 최상위 `gradingReviewed`를 `true`로 바꾼다. 해설만 수정하면 이 값은 `false`로 유지한다.
4. 실제로 출력된 파일명으로 반영하고 미리본다.

   ```sh
   python tools/prepare_bank.py --apply "work/pm~78.0001.json"
   python tools/dev.py
   ```

   [로컬 예시 문항](http://127.0.0.1:8783/dapchigi/?subject=pm&question=78&view=single)에서 문제를 먼저 보고 풀이 후 정답·해설·원문을 확인한다. 일반 미리보기에서는 Firebase가 꺼져 있다.

완료되면 `content/revisions/pm~78/0001.json`에 실제 변경분과 검토 근거가 남는다. 다음 수정은 다시 양식을 발급받는다. 이미 적용된 양식이나 예전 문항으로 만든 양식은 거절된다. 기존 기록을 고치거나 삭제하지 않고 다음 순번으로 정정한다. 지문·보기·정답이 바뀔 때에만 새 채점 버전이 부여된다. 원래 정정 기준값은 유지되므로 운영 전에는 같은 ID의 활성 정정도 대조한다.

- `year`를 바꾸면 `examTags`에 출제 정보를 함께 기재한다. 예를 들어 `[{"year":2025,"grade":"3","number":"7"}]`이다. 가장 최근의 연도가 `year`와 일치해야 한다. 미상인 연도·학년은 `null`이다.
- 별도 표시 교정은 `content/proofreading.json`에 있다. 해당 구절의 원문이 변경되어 검사에 실패하면 같은 ID의 교정 내역도 검토한다. 이미 본문에 반영된 교정은 중복 적용하지 않는다.
- 그림이 보기 번호에 연결된 문항, O/X, 주관식의 보기 재배치는 일반 양식에서 차단된다. 기존 보기 표지가 있으면 개수와 순서를 확인한다. 문항 분할이나 새로운 유형의 채점은 별도 검토가 필요하다.
- 묶음은 공통 사례, 회차별 발문, 선지 순서, 정답표를 각각 대조한다. 유사 문항의 선지를 가져오지 않는다. 빈 번호는 `(원문 공란)`으로 두고 답으로 지정하지 않는다. 원문에 번호 없이 선지가 나열되면 기재 순서대로만 옮기고, 원문에 적힌 답과 하나씩 대조한다. 해설에 이견이 있거나 정답에 해당하는 선지가 없으면 수동 확인을 유지한다.
- 그림만 있는 선지를 복원할 때는 선택지가 비었던 수동 문항의 `choices`와 `choiceMedia`를 함께 작성한다. 번호별 원문 영역은 `sourcePages`와 같은 형식이다. 빈 번호를 뺀 모든 선지에 서로 다른 그림이 있어야 한다. 발문 및 해설 영역도 새로 지정하고 확대 화면에서 정답 노출과 그림 잘림을 확인한다. 기존 자동 추출 그림이 전부 중복일 때만 `retireCrops`에 해당 필드명(`images`, `images_a`)을 넣는다.

## 기존 시험지의 누락 문항 추가

예시의 ID와 참조 문항을 실제 자료에 맞춰 바꾼다. `--from`에는 **같은 과목, 같은 시험지**의 기존 문항을 지정한다. 새 번호는 영문 소문자로 시작하는 식별자와 번호를 붙여 만든다. 이 예시의 `79`는 양식에 넣을 인쇄 번호의 초기값이다.

```sh
python tools/prepare_bank.py --new "pm~extra-79" --from "pm~78"
```

`work/pm~extra-79.add.json`을 연다. 참고 문항에서 출처 문서, 단원, 연도와 페이지 정보를 가져온다. 문제와 정답, 이미지 범위는 직접 확인해야 한다.

| 입력 항목 | 확인할 내용 |
|---|---|
| `sourceDocument`, `source`, `printedNumber` | 등록된 문서 이름, 시험명과 번호를 포함한 출처, 실제 인쇄 번호 |
| `section`, `year` | 단원명과 출제 연도. 연도 미상은 `null` |
| `stem`, `choices` | 지문 및 순서대로 옮긴 보기 문자열 배열. 주관식은 빈 배열 |
| `answer`, `gradingReviewed` | 검토한 보기 번호와 `true`. 채점 보류 시 `[]`와 `false` |
| `explanation` | 원문 해설. 없는 경우 빈 문자열 |
| `sourcePages`, `sourceAnswerPages` | 문제 영역과 정답·해설 영역을 따로 지정. 정답 또는 해설이 있으면 답안 영역 필수 |

각 영역은 아래 형식이다. 예시는 좌표 단위만 설명한다. 실제 문항의 범위를 대조해 넣는다.

```json
{
  "src": "assets/sources/pm/p0042.webp",
  "page": 42,
  "size": [594.75, 842.25],
  "rect": [0, 66.85, 594.75, 190]
}
```

`page`는 1부터 세며 `src`는 [출처 목록](../bank/sources.json)의 해당 페이지와 일치해야 한다. `size`는 원문 기준 폭과 높이, `rect`는 왼쪽 위에서 잰 왼쪽·위·오른쪽·아래 좌표다. 페이지가 다르면 경로·번호·크기를 모두 확인한다. 여러 영역은 읽는 순서로 배열에 넣는다. 정답이 문제에 표시되어 있거나 공통 그림과 답안이 섞인 경우에는 [PDF 검토 절차](PDF_INTAKE.md)를 따른다.

```sh
python tools/prepare_bank.py --add "work/pm~extra-79.add.json"
```

성공하면 `content/additions/pm~extra-79.json`에 등록된다. 이후 수정은 같은 ID로 `--draft`를 사용한다. 동일 과목의 중복 ID나 같은 지문·보기 조합은 등록할 수 없다. 별도 시험의 재출제는 PDF 등록표에 근거를 남긴다.

## 어떤 파일을 관리하는가

- 첫 기준은 `bank/restored-v2.5.4.full.json.gz`에 보관한 복원 완료 문항과 `bank/baseline-v2.5.4.json`의 검증값이다. 원래 9,662개 ID와 순서는 고정된다. `bank/legacy-media.json`은 기존 오프라인 이미지 호환 목록이다.
- 새 시험지는 `content/intake/`와 `assets/sources/`, 누락 문항은 `content/additions/`, 수정 이력은 `content/revisions/`에서 읽는다. 원본 PDF, 임시 검수 폴더, 개인 기록은 저장소에 넣지 않는다.
- `bank/<과목>.json`, `bank/sources.json`, `bank/manifest.json`, `question-bank.js`, `bank-anchors.js`, `proofreading.js`, `offline-data.js`, `version.json`과 `firestore.rules`의 문항 ID 목록은 자동 생성된다. 생성 파일을 직접 수정하면 재생성 때 사라진다. 변경된 원본 데이터와 생성 결과를 함께 검토하고 저장한다.
- `data.js`와 이전 복원 코드는 과거 버전 대조용이다. 일반 문항 변경에는 `build.py`를 실행하지 않는다. 문항집은 `sourceDocument`를 문서 키로 사용한다. 구형 문항에 `pdfFile`이 없으면 이 키를, `pdfPage`가 없으면 첫 문제 영역의 페이지를 참조한다.

## 검증과 배포

```sh
python tools/prepare_bank.py
python -m unittest discover -s tests -p "test_standard_bank.py"
npm test
node tools/audit-review-inputs.cjs --strict
git diff --stat
```

마지막 비교 명령에는 Chrome과 Playwright가 필요하다. 실제 PDF 등록부터 임시 빌드까지는 전체 Git 체크아웃에서 `python tests/pdf-intake-release.py`로 검사한다. 빌드 검사는 문항의 구조와 연결 관계를 검증한다. 원문 인식, 해설과 정답의 의학적 타당성은 사람이 확인한다.

이 명령으로는 운영 환경이 바뀌지 않는다. 공개 반영 시 [개발 인수인계](HANDOFF.md)에 따라 앱과 미니PC 검토기를 같은 버전으로 맞추고, 새 ID가 있으면 Firestore 규칙 반영 여부도 확인한다. 데이터 변경은 해당 문항의 다음 정정으로 복구하고, 배포 장애는 직전 정상 버전으로 앱과 검토기를 함께 복구한다.
