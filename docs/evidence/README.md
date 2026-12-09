# DevTrace 검증 근거

## 선별한 화면 증거

| 캡처 | 출처와 범위 |
| --- | --- |
| [개발 타임라인](timeline-mock-desktop.png) | 로컬 Next.js와 모의 Supabase의 타임라인·필터 |
| [선택 기록과 비공개 초안](draft-mock-desktop.png) | 로컬 Next.js와 모의 Supabase의 기록 선택·초안 |
| [태블릿 공개 게시판](board-public-tablet.png) | 게시판 UI 근거. 개별 캡처의 백엔드 환경은 미확인 |
| [공개 대표 이미지](cover-remote-local-web.png) | 실제 개발 Supabase Storage와 로컬 Chromium에서 확인한 공개 이미지 |

기존 링크가 가리키던 로컬 증거 파일 21개 중 네 개를 선별했습니다. 화면의 합성 예시를 확인하고 메타데이터를 제거한 뒤 픽셀 일치를 검증했습니다. 나머지 원본은 로컬 `artifacts/ui-review/`에 유지했습니다. 캡처는 해당 개발 단계의 근거이며 최신 Production 검증은 [테스트 보고서](../TEST_REPORT.md)를 따릅니다.

## 디자인 시안

[메인](../design/devtrace-home.html) · [탐색](../design/devtrace-explore.html) · [내 프로젝트](../design/devtrace-my-projects.html) · [소유자 대시보드](../design/devtrace-owner-dashboard.html) · [공개 상세](../design/devtrace-public-project.html) · [인증과 프로젝트 등록](../design/devtrace-auth-registration.html) · [공통 상태](../design/devtrace-ui-states.html)

## 검토 원본 복구

기존 Git 문서는 통합 전 커밋 `e67668585d27a2824ac5a38e53cba3fa080864d7`로 복구할 수 있습니다. 예를 들어 `git show e676685:docs/FINAL_RELEASE_REVIEW.md`로 원본을 읽습니다. Markdown 원본 36개와 SHA-256 매니페스트는 Git 밖의 사용자 전용 문서 백업에 보존했습니다. 미커밋 Production 보고서와 개발 계획·테스트·출시 준비의 로컬 변경은 이 백업에서 복구합니다.

| 기존 기록 | 원래의 문서 |
| --- | --- |
| 독립 검토·수정 | `FINAL_REVIEW.md`, `FINAL_RELEASE_REVIEW.md`, `FINAL_RELEASE_FIX_REPORT.md`, `FINAL_RELEASE_REVALIDATION.md`, `FINAL_RELEASE_R2_FIX_REPORT.md`, `FINAL_RELEASE_R2_REVALIDATION.md` |
| 출시·통합·UI | `RELEASE_READINESS_REPORT.md`, `REMOTE_INTEGRATION_REPORT.md`, `EXTERNAL_TOOLS_VERIFICATION_REPORT.md`, `UI_CONSISTENCY_REVIEW.md`, `VERCEL_PRODUCTION_VERIFICATION_REPORT.md` |
| 기획·계약·협업 | `PROJECT_SPEC.md`, `DECISIONS.md`, `API.md`, `ARCHITECTURE.md`, `DATABASE.md`, `UNITY_INTEGRATION.md`, 통합 전 `AI_LOG.md`·`TEST_REPORT.md`·`DEVELOPMENT_PLAN.md` |
| 이전 계획 | `SUPABASE_STAGE1_PLAN.md`, `superpowers/plans/`의 소유자·공개 상세·출시 안정화 계획 4개 |
