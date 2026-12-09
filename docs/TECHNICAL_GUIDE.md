# DevTrace 기술 가이드

## 아키텍처와 데이터 흐름

`apps/web`에 Next.js App Router 웹과 Route Handlers가 있습니다. npm workspace는 웹에만 사용합니다. `packages/unity`는 C# UPM Editor 패키지, `integrations/ai`는 Node Stop Hook입니다. Supabase의 PostgreSQL·Auth·Realtime·Storage를 사용합니다.

```mermaid
flowchart LR
  U[Unity Editor] --> Q[연결별 로컬 큐]
  Q --> A[Next.js 수집 API]
  H[Codex와 Claude Code Stop Hook] --> A
  A --> D[Supabase DB]
  D --> O[소유자 Realtime 타임라인]
  D --> V[공개 집계와 발행 일지]
```

일반 웹은 공개 키와 사용자 JWT를 사용하며 RLS·GRANT로 접근을 검사합니다. 서버만 수집·정리용 서비스 키에 접근합니다. Realtime은 소유자 인증으로 구독하고 최초 조회와 재접속 후 조회에서 기록을 ID로 합칩니다.

## 실행과 환경 변수

Node 24.x로 루트에서 `npm.cmd ci`, `npm.cmd run dev`를 실행합니다. 변수명은 [.env.example](../.env.example)을 따릅니다.

| 변수 | 범위 |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | 필수. 동일 Supabase 프로젝트의 주소와 공개 키 |
| `SUPABASE_SECRET_KEY` | 필수 서버 전용. 연결·수집·데모·이미지 처리 |
| `APP_ORIGIN` | 배포 시 실제 HTTPS origin. 끝 슬래시와 경로 생략 |
| `DEVTRACE_DEMO_ENABLED` | 선택. 값이 `true`일 때 데모 생성 허용 |
| `GEMINI_API_KEY`, `DEVTRACE_GEMINI_FREE_TIER` | 선택. 기존 무료 프로젝트를 확인하고 서버 키와 플래그 `true` 등록 |

## API 계약

| 경로 | 동작 |
| --- | --- |
| `POST /api/auth/{signup,login,logout}`, `GET /auth/confirm` | 계정과 세션, 이메일 확인 콜백 |
| `GET/POST /api/v1/projects`, `GET/PATCH /api/v1/projects/:id` | 공개·내 프로젝트 목록, 요청 UUID로 멱등 등록, 접근 제어 및 공개 범위 변경 |
| `GET/POST /api/v1/projects/:id/connections` | Unity 연결 목록·발급. 하위 연결 경로에서 폐기·회전 |
| `POST/DELETE /api/v1/projects/:id/ai-connections` | Codex·Claude 도구 토큰 발급·폐기 |
| `POST /api/v1/events/batch`, `POST /api/v1/ai-events` | 도구별 Bearer 인증과 이벤트 수집 |
| `GET/POST /api/v1/projects/:id/devlogs` | 공개·초안·예약 조회 및 수동 초안 |
| `POST/DELETE /api/v1/devlogs/:id/publish`, `PATCH …/review` | 일지 발행·철회 및 검토 |
| `POST /api/v1/projects/:id/devlogs/ai`, `POST /api/v1/demo` | 비공개 AI 초안 및 데모 생성·시뮬레이션 |
| `GET/POST /api/v1/projects/:id/{community,board}` | 댓글, 팔로우, 비공개 피드백, 게시판 |
| `GET/PUT/DELETE /api/v1/projects/:id/cover` | WebP 조회, 소유자 교체·제거 |
| `GET …/development-overview`, `PATCH …/play-link` | 공개 동의 기반 현황 및 소유자 외부 링크 |

웹 세션 변경 요청은 Origin과 입력 형식을 검증합니다. 인증 만료는 401, 서비스·연결 실패는 503으로 구분합니다. Unity 배치는 `schema_version: 1`, 1–50개 및 64 KiB 한도입니다. 연결별 분당 60요청·1,000이벤트, UTC 시각 기준 미래 5분·과거 7일을 허용합니다. 필드는 `event_id`, `kind`, `occurred_at`, 선택적 무작위 `asset_ref`이며 내용 재관측에는 `asset_ref`가 필수입니다. 성공 응답은 `accepted`, `duplicates` UUID 배열입니다. 내용이 다른 동일 ID는 배치 전체가 409입니다. AI 이벤트는 UUID 하나만 보냅니다.

## DB와 보안 경계

- `development-overview-v1` 동의에 따라 공개 집계를 제공합니다. `development_events`는 소유자만 원본을 조회합니다. `demo_events`는 시뮬레이션으로 분리하고 실제 통계에서 제외합니다. AI 도구의 응답 종료 이벤트는 별도 비공개 저장소에 둡니다. 서버가 출처를 결정합니다.
- 연결 토큰은 비공개 스키마의 해시로 관리하며 발급·회전·만료·폐기를 지원합니다. 코드, 파일 경로, Unity 원본 GUID, 토큰·세션은 전송 및 제출 자료에서 제외합니다.
- 대표 이미지 원본은 4 MiB, 저장 WebP는 비공개 5 MiB 버킷을 사용합니다. 사용자별 10분 10회·활성 2건을 변환 전에 예약합니다. Sharp 제한 15초입니다. 경쟁과 만료에서 기존 경로를 보존하고 실패·교체 객체를 대기열로 처리합니다.
- 원격 001–026이 적용됐습니다. 022 일지 페이지네이션, 023 이미지 예약과 한도, 024 예약 일지 댓글 차단, 025 탐색 커서 소실, 026 잠금 후 만료 검사입니다. 커서는 타임스탬프와 UUID를 사용하며 부적절한 날짜·오프셋은 400입니다. 021에서 전환 시 업로드 유입과 활성 예약을 소진합니다. [원격 적용](operations/REMOTE_MIGRATION_REPORT.md) · [백업과 복원](operations/BACKUP_RESTORE_REPORT.md) · [이미지 정리](operations/COVER_CLEANUP_RUNBOOK.md)

## Unity와 AI 연동

1. Unity Package Manager에서 `packages/unity/package.json`을 설치합니다. 웹에서 발급한 토큰과 HTTPS origin을 **Tools → DevTrace**에 넣고 기록을 시작합니다. 개발 루프백에서는 HTTP를 지원합니다. 스크립트 변경과 Play Mode 진입·종료가 소유자 화면에 올라오는지 확인합니다.
2. Windows 토큰은 자격 증명 관리자에 저장하며 큐는 `Library/DevTrace`에 있습니다. 같은 이벤트 UUID로 재전송하고 토큰·서버가 바뀌면 기존 큐를 격리합니다. 401은 재연결이 필요합니다. [Unity 패키지 절차](../packages/unity/README.md)
3. Codex·Claude Code 각 토큰을 발급해 로컬 CLI의 `DEVTRACE_URL`, `DEVTRACE_AI_TOKEN`에 설정합니다. 승인한 Stop Hook이 응답 종료 이벤트 UUID만 전송합니다. [Hook 설치 절차](../integrations/ai/README.md)

## Vercel과 Auth

Framework Next.js, Root Directory `apps/web`, Node 24.x, 루트 npm workspace와 `package-lock.json`, 기본 Install·Build·Output을 사용합니다. `APP_ORIGIN`과 Supabase Site URL을 같은 HTTPS origin으로, 허용 Redirect URL을 정확한 `/auth/confirm`으로 지정합니다. 기본 이메일 링크의 PKCE 경로와 일회용 `token_hash` 콜백이 있으며 검증 범위는 [Production 결과](TEST_REPORT.md#production-검증)를 참고합니다. [Supabase SDK 안내](../apps/web/src/lib/supabase/README.md) · [SQL 검증](../supabase/tests/README.md)
