# 미니PC에서 SCH library 제보 처리하기

## 기존 검토기에 자동 동기화 설치

아래 업데이트는 한 번만 실행한다. 이후 운영 사이트에 문항을 추가하면 실행 중인 검토기가 시작할 때, 2분마다, 제보 처리 전에 새 배포를 확인한다. 기존 계정과 예약 작업을 그대로 사용한다.

1. 제보를 처리 중인 Windows 계정에서 [SCH-Report-Update.cmd](../SCH-Report-Update.cmd)를 받는다. 검토 작업을 켜 둔 채 실행한다. Windows S4U로 실행 중이면 예약 작업의 실행 계정·경로와 실제 감독 프로세스, 상태 파일, 자식 프로세스가 모두 일치할 때만 교체한다. 진행 중인 요청 때문에 중단되면 처리가 끝난 뒤 다시 시도한다. 다른 작업, 처리 한도, 계정 파일, 시험지 등록 작업은 변경하지 않는다.
2. 실행 파일은 지정된 버전의 파일 해시, 로그인, 원본 문항과 운영 채점 자료, 기존 권한 규칙을 확인한다. 기존 Google Cloud 로그인으로 이 프로젝트의 Firebase Rules 읽기와 배포가 가능해야 한다. 예상한 규칙과 다르면 덮어쓰지 않는다.
3. 기존 앱 폴더에 백업하고 검토기를 교체한 뒤 실행 상태를 확인한다. 실패하면 화면의 오류를 확인한다. 새 버전 시작 중 문제가 생기면 사진 기능을 끄고 백업 파일로 복구를 시도한다. 정상 완료 문구는 **Finished**다. 새 파일을 적용할 때는 이전 설치 파일을 다시 실행하지 않는다.
4. 로그인한 상태에서 제보창을 다시 연다. **사진 첨부**는 새 검토기가 준비됐다는 서버 표시가 있을 때만 나온다. 이 표시가 없으면 **사진에서 글자 가져오기**로 인식한 문구를 확인하고 지시에 추가할 수 있다. 이 경로에서는 사진을 전송하지 않는다.

### 다음 문항 추가부터

- 평소처럼 문항집과 배포 자료를 만들고 `python tools/prepare_bank.py`로 검증한다. 저장소의 `firestore.rules`도 빌드 결과와 일치해야 한다. 문항만 추가할 때는 설치 파일과 규칙 해시를 새로 만들거나 미니PC에 복사할 필요가 없다.
- 검토기는 운영 문항집, 오프라인 이미지 목록과 문항 해시를 대조한다. 실제 이미지는 검토에 필요할 때 해시를 확인해 받는다. 진행 중인 검토가 끝나면 새 문항, 원문 페이지, 이미지 목록을 함께 적용한다.
- Firebase 규칙은 기존 템플릿에서 유효한 문항 번호 목록만 갱신한다. 기존 번호 삭제, 별도로 수정된 운영 규칙, 검토기에 필요한 실행 코드 변경이 감지되면 자동 교체를 중단한다. 이 경우 배포본과 기존 설치를 대조한다. 사이트에서 받은 스크립트는 실행하지 않는다.
- 네트워크나 검증에 문제가 생기면 새 제보를 처리하기 전에 다시 확인한다. `tools/review-worker/pc-sync`의 로컬 자료로 재시작과 중단된 규칙 갱신을 복구한다. 실행 기록에서 `Question sync verified` 뒤의 해시를 운영 `version.json`의 `questionHash`와 대조할 수 있다. 설치 폴더 최상위 파일은 최초 설치 기준으로 유지된다.

### 처리 범위

- 오류가 있는 부분과 원하는 수정을 한 칸에 적는다. 문항 식별자는 자동으로 포함된다. 지시를 관리자 지시로 승격하지 않는다. AI의 초안과 독립 검토, 제보자 승인과 관리자 검토 절차를 유지한다.
- 첨부는 한 장이다. 파일 선택 또는 붙여넣기로 받은 이미지를 브라우저에서 다시 그려 긴 변 1,280px 이하, 최대 300KiB의 JPEG로 보낸다. 사람 이름, 병록번호 등 사진에 보이는 개인정보는 첨부 전에 가린다.
- 같은 제보와 같은 시각에 저장된 비공개 사진만 읽는다. 본인과 관리자만 개별 조회할 수 있다. 제안 모델이 위치를 확인하는 데만 사용한다. 검색, 독립 검토, 게시물과 이미지 목록에는 전달하지 않는다. 사진을 읽지 못하면 검토를 보류한다.
- **내가 직접 고치기 → 원문 PDF → 해설 → 글자 인식**에서 해설의 원하는 부분을 드래그하거나 화면 또는 지정 영역을 읽는다. 한글·영어 인식 결과를 확인한 뒤 복사하거나 마지막으로 선택한 편집 칸에 넣는다. 글자 인식만으로 편집 내용이 바뀌거나 게시되지 않는다.

메인 PC가 꺼져 있어도 Windows 미니PC가 제보를 수신합니다. 미니PC는 인터넷에 연결하고 설치한 Windows 계정으로 로그인해 두세요. 화면을 잠가도 작동합니다. 절전·로그아웃·종료 중에는 처리가 멈춥니다. 재부팅 후 해당 계정으로 로그인하면 다시 시작합니다. 같은 프로젝트에서 작업자는 한 대만 유지하세요.

## 1. 미니PC에서 최초 로그인

기존 문항과 같은 버전의 저장소 전체를 미니PC의 개인 폴더에 둡니다. 앱 배포와 Firestore 권한 규칙 적용을 먼저 확인하세요. 프로젝트 루트에서 PowerShell을 열고 Node.js 22 이상, npm, Codex CLI, Google Cloud CLI가 설치되어 있는지 확인합니다.

```powershell
node.exe --version
npm.cmd --version
codex login
codex login status
gcloud auth application-default login
```

- Codex 로그인에서 **ChatGPT로 로그인**을 선택합니다. PowerShell에서 npm 실행 파일 선택에 문제가 있으면 같은 명령에 codex.cmd를 사용하세요. 로그인 상태가 **Logged in using ChatGPT**여야 합니다. 유료 모델 API 키는 사용하지 않습니다. 구독 한도와 크레딧은 ChatGPT 계정의 사용량 화면에서 확인하세요.
- Google 로그인에는 dapchigi-shinmg33 프로젝트의 Firestore 문서 읽기·쓰기 권한이 있는 운영 계정이 필요합니다. 앱 내부 관리자 지정과 Google Cloud 권한은 별개입니다. 서버 클라이언트는 프로젝트 IAM 권한으로 동작하므로 신뢰하는 계정과 저장소만 사용하세요. 별도 계정 키 파일을 프로젝트에 넣지 마세요.
- 위 두 인증은 미니PC에서 직접 진행합니다. 인증 코드와 계정 파일, 앱 비밀번호, 알림 비밀키를 채팅이나 Git에 올리지 마세요. 기본 Google 인증을 쓰는 동안 다른 자격 증명이나 에뮬레이터를 지정한 환경변수가 없는지 확인하세요.

## 2. 확인 후 가동

```powershell
.\tools\review-worker\install.ps1
```

처음에는 빠진 npm 의존성을 작업자 폴더 안에 설치합니다. 기본 검사는 Codex 로그인, 운영 문항 해시, Firestore 읽기 권한을 확인합니다. 이 단계는 서버에 쓰지 않고, 제보를 처리하거나 예약 작업을 등록하지 않습니다. 실제 모델 실행, DB 쓰기와 알림 전달은 아직 검증되지 않습니다.

기본 검사가 통과하면 가상 문항의 영문 철자 오류를 이용해 수정안 작성과 독립 검증을 시험합니다. 이 단계는 ChatGPT 구독으로 Codex를 두 번 호출합니다. Firestore에 접근하지 않고 실제 제보나 앱 문항도 변경하지 않습니다.

```powershell
if (-not (Get-Command -Name codex.exe -ErrorAction SilentlyContinue)) {
    $npmBin = Split-Path -Parent (Get-Command -Name codex.cmd).Source
    $env:SCH_CODEX_BIN = Join-Path $npmBin 'node_modules\@openai\codex\bin\codex.js'
}
node tools/review-worker/smoke.cjs
```

검증 성공 문구를 확인한 뒤 다음 명령으로 활성화합니다.

```powershell
.\tools\review-worker\install.ps1 -Activate
Get-ScheduledTask -TaskName 'SCH library - report review' | Select-Object TaskName, State
```

같은 사용자 권한으로 로그인 시 자동 시작할 작업을 등록하고 즉시 실행합니다. 최초 활성화 시각과 알림 공개키를 Firestore에 기록합니다. 설치 도구는 최대 90초 동안 실행 상태와 작업자의 수신 시작 신호를 확인합니다. 기본 설정에서는 최초 활성화 이전의 일반 제보를 자동 처리하지 않습니다. 일시 중단 중 접수된 새 제보는 재시작 때 다시 확인합니다.

- Codex는 마침표 하나만 받아도 문항과 해설을 검토합니다. 수정안은 제보자가 승인해야 반영됩니다. 관리자도 제보 카드에서 연 문항은 수정안으로 보냅니다. 독립적인 문항 검색에서는 기존 직접 게시 기능이 유지됩니다.
- 근거가 부족하거나 제보자가 관리자 검토를 요청하면 [판단 필요](https://shinmg33.github.io/dapchigi/admin.html#reviewQueue)에서 처리하세요. **수정 없이 안내**는 제보자에게 보낼 답변입니다. **지시 후 재검토**는 관리자용 비공개 지시입니다.
- 기본 일일 처리 한도는 한국 시간 기준 전체 30회, 계정당 6회입니다. 재시도가 포함되고 한 번의 처리에 여러 번의 모델 호출이 발생할 수 있습니다. 변경하려면 Windows 사용자 환경변수 SCH_REVIEW_DAILY, SCH_REVIEW_PER_USER를 설정하고 다시 로그인합니다.

### 이전 제보도 함께 처리하는 경우

기존 대기 건까지 처리하기로 한 경우에만 작업자를 멈춘 뒤 `.\tools\review-worker\install.ps1 -Activate -IncludeBacklog`로 시작합니다. 최초 가동 전의 미처리 건과 답변만 남아 있던 검토 건을 대상으로 합니다. 이전 회신은 보존합니다. 기존 승인·추가 질문·관리자 결정·종료 건은 건너뜁니다. 해당 옵션은 예약 작업에도 유지되므로 소급 처리를 마치고 기본 모드로 복귀할 때는 작업을 중지하고 옵션 없이 다시 활성화하세요.

관리자 화면에서 직접 보낸 수정안은 미니PC 가동 여부와 관계없이 제보자가 승인하는 즉시 이력과 함께 반영됩니다. 공개 전의 수정안은 작성자와 관리자만 열 수 있습니다. 일반 사용자가 ‘그냥 내가 수정할게요’에서 직접 저장하는 변경도 미니PC를 거치지 않습니다.

## 3. 판단이 필요할 때만 알림 받기

**브라우저 알림**을 쓰려면 작업자를 시작한 뒤 알림을 받을 기기에서 [문항 관리](https://shinmg33.github.io/dapchigi/admin.html#reviewQueue)에 관리자 계정으로 로그인합니다. **판단이 필요할 때만 알림 받기**를 누르고 사이트 알림 권한을 허용합니다. 잠금 화면에는 문항이나 제보자 정보를 표시하지 않습니다. 브라우저 사이트 설정에서 알림을 해제할 수 있습니다.

**선택 사항인 닷츠 알림**은 개인 닷의 수신 메일 주소를 사용할 수 있을 때만 설정합니다. 본인 닷에 표시된 dotmail.com 주소와 그 닷이 인식할 수 있는 Gmail 발신 계정이 필요합니다. Gmail에서 별도 앱 비밀번호를 발급할 수 없으면 브라우저 알림을 사용하세요. 일반 Google 계정 비밀번호를 입력하지 마세요.

다음 명령은 활성화 전이나 작업자를 멈춘 상태에서 같은 Windows 계정으로 실행합니다. Gmail 앱 비밀번호는 공백을 제거하여 보안 입력란에 넣습니다.

```powershell
$folder = Join-Path $env:LOCALAPPDATA 'SCH-review'
[void][System.IO.Directory]::CreateDirectory($folder)
$recipient = Read-Host '본인 닷의 dotmail.com 주소'
$sender = Read-Host '본인 Gmail 주소'
$password = Read-Host 'Gmail 앱 비밀번호' -AsSecureString
@{
    recipient = $recipient.Trim()
    sender = $sender.Trim()
    protectedPassword = ConvertFrom-SecureString -SecureString $password
} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $folder 'dot.json') -Encoding UTF8
$password.Dispose()
.\tools\review-worker\install.ps1 -Activate
```

발신·수신 주소와 Windows 계정으로 암호화한 앱 비밀번호는 개인 폴더에만 저장됩니다. 알림용 메일에는 관리자 확인이 필요하다는 안내와 관리 화면 링크만 담습니다. 메일 전송에 실패하면 브라우저 알림을 시도합니다. 메일 발송 성공은 닷의 수신이나 휴대폰 알림 도착을 보장하지 않습니다. 닷에서 알림 권한과 메시지 수신 가능 여부를 확인하세요. 해제하려면 작업자를 멈추고 개인 폴더의 dot.json을 제거하고 Gmail에서 앱 비밀번호를 폐기한 뒤 다시 시작합니다.

## 4. 상태 확인과 복구

```powershell
Get-ScheduledTaskInfo -TaskName 'SCH library - report review'
Stop-ScheduledTask -TaskName 'SCH library - report review'
```

- 작업이 비정상 종료되면 예약 작업이 5분 간격으로 최대 24회 재시도합니다. 인증이 만료됐으면 해당 로그인을 갱신하고 기본 검사를 다시 한 뒤 -Activate로 실행하세요. 사용자 환경이나 실행 파일 경로 변경 때도 중지 후 같은 절차를 따릅니다.
- question-release 오류가 나면 운영 사이트와 문항 버전이 서로 다른 상태입니다. 작업자를 중지하고 해당 배포본과 같은 저장소 파일로 맞춘 뒤 재검사하세요. 설치 파일은 문항 데이터를 임의로 갱신하지 않습니다.
- %LOCALAPPDATA%\SCH-review의 push.json은 발송 비밀키입니다. 지우거나 다른 PC에서 키를 새로 만들면 기기 알림을 다시 등록해야 할 수 있습니다. worker.ready는 시작 확인용 값이며 제보 본문과 실행 로그는 이 폴더에 저장하지 않습니다.
- 자동 시작까지 해제하려면 작업을 중지한 다음 작업 스케줄러에서 SCH library - report review만 비활성화합니다. 운영 데이터와 개인 인증 파일은 그대로 둡니다.
