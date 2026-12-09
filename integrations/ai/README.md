# AI 개발 도구 연동

DevTrace 프로젝트의 AI 개발 도구 영역에서 Codex 또는 Claude Code 토큰을 발급한다. 도구가 실행되는 로컬 프로세스에 DEVTRACE_URL과 DEVTRACE_AI_TOKEN을 주입한다. 토큰은 서로 따로 발급하며 환경 설정에 저장할 때 저장소 밖에 둔다.

DevTrace 저장소 루트의 `.codex/hooks.json`에는 Codex용 command Stop 훅이 한 개 등록되어 있다. Claude Code에서 연동하려면 기존 `.claude/settings.local.json`의 Stop 목록에 아래와 같은 핸들러를 추가한다. 도구는 저장소 루트에서 시작한다. 다른 작업 폴더에서는 로컬 스크립트 경로를 지정한다.

파일 추가 후 기존 Codex 세션에서 목록이 갱신되지 않으면 저장소 루트에서 새 로컬 세션을 연다. `/hooks`의 `Stop`에서 프로젝트의 **DevTrace activity** 항목과 실행 명령을 검토해 신뢰한다. 데스크톱 앱에서는 작성창의 **Review hooks** 또는 **Settings → Hooks**를 사용한다. Claude Code의 일반 대화형 모드에서는 테스트 작업 폴더를 신뢰한 후 실행한다. 테스트 응답을 한 번 완료하면 공개에 동의한 프로젝트의 기본 현황에서 해당 도구 건수가 한 건 증가해야 한다.

```json
{
  "hooks": {
    "Stop": [
      {
        "hooks": [
          { "type": "command", "command": "node integrations/ai/record-turn.mjs" }
        ]
      }
    ]
  }
}
```

스크립트는 hook의 표준 입력을 파싱하거나 보관하지 않고 버린다. 네트워크 본문에는 생성한 이벤트 UUID만 들어간다. 서버는 토큰에서 도구·프로젝트를 정하며 프롬프트, 응답, 도구 입력, 작업 경로, 파일 및 소스는 수집하지 않는다. 네트워크 오류에는 같은 UUID로 한 번 재시도한다. 사용자가 도구 설정을 바꾸거나 네트워크가 끊기면 기록이 누락될 수 있으며 활동 횟수는 개발 성과나 진위를 인증하지 않는다. 생성형 AI 초안과 도구 활동 수집은 별도 기능이다.

- [Codex 공식 Hook 문서](https://learn.chatgpt.com/docs/hooks)
- [Claude Code 공식 Hook 문서](https://code.claude.com/docs/en/hooks)
