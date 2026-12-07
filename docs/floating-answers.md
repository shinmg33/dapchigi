# 긴 문제의 플로팅 선택지

## 공개 UI 조사와 적용

2026-12-07에 공식 안내와 공개 화면을 확인했다. 유료 계정 내부를 직접 시험한 것은 아니며 아래 서비스들이 모두 같은 플로팅 번호 바를 제공한다는 의미도 아니다.

- [Khan Academy 하단 Check/Skip 안내](https://support.khanacademy.org/hc/en-us/community/posts/26244866687757--Navigate-Questions-at-Your-Own-Pace-with-Skip-Button): 공개 화면에서 본문 아래의 작업 영역과 하단 확인 버튼이 분리되어 있다. SCH library도 읽는 위치와 답안 제출 위치를 분리하고 번호 선택 뒤 명시적으로 제출한다. Skip 기능이나 채점 정책을 가져오지는 않는다.
- [AMBOSS Qbank 검토 화면](https://support.amboss.com/hc/en-us/articles/360035979311-Reviewing-a-Qbank-session), [모바일 안내](https://support.amboss.com/hc/en-us/articles/42617558991633-Creating-a-Qbank-Custom-Session-via-the-AMBOSS-app): 선택지의 개념 링크와 필요할 때 여는 설명, 모바일의 독립된 학습/설정 흐름을 참고했다. SCH library의 긴 선지 전체도 기본 바와 분리해 사용자가 펼칠 때만 보여준다.
- [UWorld 모바일 안내](https://medical.uworld.com/usmle/features/mobile-app/): 내용을 잘라내기보다 기기 화면에 맞추는 방향을 참고했다. 선지 본문을 요약하거나 바꾸지 않고 내부 스크롤로 모두 읽을 수 있게 한다.
- [Bluebook 접근성 안내](https://bluebook.collegeboard.org/students/accommodations-assistive-technology/accessing-bluebook-features-content): 키보드 선택, 확대 및 모션 설정을 고려한다. 스크롤 애니메이션을 강요하지 않으며 버튼 상태를 색과 aria-pressed로 함께 표시한다.

## 동작

기본값은 켜짐이다. **학습 메뉴 → 학습 도구 및 앱 설정 → 긴 문제에서 플로팅 선택지**에서 끌 수 있다. 설정은 계정의 다른 기기에도 동기화된다.

긴 지문/선지를 읽는 중에만 화면 아래에 현재 과목·문항과 번호 버튼이 나타난다. **선지 펼치기**는 현재 위치에서 전체 선지를 읽는 보조 영역이다. 번호 선택은 즉시 채점하지 않으며 **답안 제출**을 눌렀을 때만 풀이 기록을 남기고 결과로 이동한다. 복수정답은 지정된 개수를 선택해야 제출할 수 있다. 원문 답 확인 문항은 **해설 확인**으로 이동하고 직접 결과를 기록한다.

원래 선지가 화면 안에 모두 들어오거나 해설을 보는 중에는 바를 숨긴다. 메뉴·메모 입력·AI 튜터·확대 창과 겹치지 않는다. 여러 문제를 펼쳐 보는 경우에는 현재 읽는 문제를 기준으로 동작한다. 원래 선택지 클릭과 오답 복습 동작은 유지한다.

## 구현 참고

- 별도 observer로 화면에 보이는 카드만 위치를 측정한다. 본문의 선택/채점 함수를 사용하며 별도 오답 기록을 만들지 않는다.
- [VisualViewport](https://developer.mozilla.org/en-US/docs/Web/API/VisualViewport)로 화면 크기·확대 변화를 확인하고 safe-area 여백과 원문 버튼의 포커스를 보존한다.
- 공개 참고 화면은 조사용 작업 폴더에만 보관하며 배포 앱에 복제하지 않는다.
