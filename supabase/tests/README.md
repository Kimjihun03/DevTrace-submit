# DB 권한 테스트

환경별 실행 결과는 [테스트 보고서](../../docs/TEST_REPORT.md)를 참고한다. 아래 단계별 설명에는 각 단계 당시의 실행 범위가 포함되어 있다.

## Unity 이벤트 수집 API

승인된 테스트 DB에 `202612050004_unity_ingestion.sql` 적용 후 `unity_ingestion.sql` 전체를 `postgres`로 실행한다. 결과 `PASS: Unity batch permissions, deduplication, rollback, and limits; rolling back fixtures`와 마지막 `ROLLBACK`을 확인한다. 합성 행은 다른 테스트 계정/데이터를 편집하지 않는다. 두 세션에서 동시 요청 및 폐기 경합은 별도 실환경 검증으로 남는다.

## Unity 연동 토큰 관리

테스트 프로젝트 SQL Editor에서 `202612050003_unity_connections.sql` 전체를 적용한 후, 별도 쿼리에서 `unity_connections.sql`을 `postgres` 역할로 `BEGIN`부터 `ROLLBACK`까지 한 번에 실행한다. 오류 없이 `PASS: Unity connection permissions and lifecycle; rolling back fixtures`가 표시되어야 한다. 합성 사용자는 고정 UUID가 충돌하면 생성에 실패하고, 검증 데이터는 트랜잭션에서 롤백된다. 브라우저 E2E의 Supabase 응답은 시뮬레이션이므로 이 SQL 결과를 대신하지 않는다.

## 실행 가능한 SQL

`security.sql`은 pgTAP 등 추가 확장 없이 실행한다. **승인된 일회용 테스트 Supabase에서만**, migration `202612050001_initial.sql`과 `202612050002_project_creation.sql`을 순서대로 적용한 뒤 postgres 권한으로 실행한다. 승인 전에는 migration이나 이 테스트를 원격에 실행하지 않는다.

psql이 설치되어 있고 사용자가 환경변수/접속 정보를 별도 설정한 경우:

```powershell
psql -X -v ON_ERROR_STOP=1 -f supabase/tests/security.sql
```

PGHOST/PGPORT/PGDATABASE/PGUSER와 비밀번호는 사용자 로컬 설정으로 제공하며 명령/문서/Git에 실제 값을 넣지 않는다. 또는 승인된 프로젝트 SQL Editor에서 파일 전체를 한 번에 실행한다. 테스트는 합성 사용자 세 명, 프로젝트/연결/원본/일지 fixture와 임시 함수를 만들고 마지막에 ROLLBACK한다. 고정 dummy UUID가 이미 있으면 실패하며 기존 행을 덮어쓰지 않는다. 실패 시 해당 트랜잭션을 ROLLBACK한 후 원인을 확인한다.

검증 내용: 6개 테이블 RLS 활성화, 테이블/컬럼 GRANT, anon/A/B 격리, 공개 프로젝트의 비공개·미래 일지/원본 비노출, owner_id 및 request_id 변경 거절, 직접 INSERT 한도 우회 차단, 프로필 타인 수정 거절, 원본 변경·삭제 거절, 중복 이벤트/FK 거절, RPC 입력 검증·중복 재시도·변경 입력 충돌·분당 5개·총 100개 한도·인증 식별자 누락 거절. 끝의 PASS 문구가 나오고 ROLLBACK까지 완료되어야 이 테스트가 통과한 것이다.

현재 psql/Supabase CLI/Docker 실행 파일을 PATH에서 발견하지 못했다. 따라서 SQL 작성·정적 확인만 수행했으며 PostgreSQL 테스트가 통과했다고 기록하지 않는다. 이 테스트는 DB 역할과 JWT claim을 SQL로 설정하므로 실제 Auth 서명 검증, PostgREST, 동시성, 쿠키 세션까지 검증하지 않는다.

## 실제 JWT 및 동시성 후속 검증

승인받은 테스트 Supabase에 migration을 적용한 후 테스트 사용자 A/B를 생성한다. 실제 JWT와 anon key로 Data API를 호출하고, 별도의 service_role 호출을 비교한다. 각 호출 후 관리자 조회로 최종 행 수를 확인한다. 테스트 데이터/토큰을 저장소나 로그에 남기지 않는다.

1. A의 private/public 프로젝트를 만들고 B/anon은 public만 읽는지 확인.
2. A가 owner_id=B로 INSERT/UPDATE할 수 없는지 확인. 직접 INSERT는 본인 소유여도 거부되어야 하며 생성은 create_project RPC만 사용한다.
3. A 공개 프로젝트에 private devlog, public 미래 발행, public 과거 발행을 서버로 생성. B/anon은 마지막 하나만 읽어야 함.
4. private 프로젝트의 public devlog는 소유자만 조회 가능.
5. A/B의 연결/원본 이벤트 생성 후 A는 자신의 것만 조회. anon은 원본 SELECT 자체 불가.
6. A/B 모두 events INSERT/UPDATE/DELETE와 연결 변경·일지 직접 작성 거절.
7. private.connection_secrets는 anon/authenticated 스키마 접근 거절. service_role 경로만 허용.
8. 동일 connection/event UUID 재삽입은 unique 위반, 다른 project+connection 조합은 FK 위반.
9. service_role도 이벤트 UPDATE/DELETE GRANT가 없는지 확인. 관리자 변경은 보안 보증 범위 밖.
10. profiles는 공개용 필드만 포함; 다른 사용자 profile 편집과 created_at 변조 거절.
11. 세션 만료/로그아웃 후 보호 조회 거절. Realtime publication 추가 후 B/anon에 A 이벤트가 전달되지 않음 확인.
12. 빈 테스트 계정으로 동일 request_id/동일 입력 RPC 10개를 동시에 호출하면 모두 같은 프로젝트 ID이고 최종 1행이어야 한다. 동일 request_id/다른 입력은 409이며 기존 데이터가 바뀌지 않아야 한다.
13. 별도 빈 계정으로 서로 다른 request_id 10개를 동시에 보내면 5개만 생성되고 나머지는 429여야 한다. 응답 유실 후 같은 ID 재시도는 한도에 걸리지 않아야 한다. 각 계정의 DB 최종 행 수를 확인한다. 이 동시 테스트는 아직 자동 실행하지 않았다.

정적 Node 검사는 SQL 텍스트의 위험한 변경을 경고할 뿐 위 시나리오를 실행하거나 RLS 안전성을 증명하지 않는다.

## 005 Development timeline

004 이후 테스트 Supabase에 202612050005_development_timeline.sql을 적용한 다음, SQL Editor에서 postgres 역할로 development_timeline.sql 전체를 실행한다. 예상 메시지는 아래와 같다.

    PASS: timeline publication, privileges, owner isolation and daily activity; rolling back fixtures

SQL은 임시 계정 두 개와 공개 테스트 프로젝트를 트랜잭션 안에서 사용하고 마지막에 롤백한다. 실제 구독 확인은 별도로 진행한다. 소유자, 다른 사용자, 비로그인 브라우저에서 프로젝트를 연 뒤 테스트 이벤트를 전송하고 소유자에게만 새 이벤트가 표시되는지 확인한다. 소유자 브라우저를 오프라인으로 전환해 이벤트를 여러 건 전송한 후 다시 연결하고 표시 건수를 원본과 대조한다.

## 006 공개 개발 현황

005 이후 승인된 테스트 Supabase에 202612050006_public_development_overview.sql을 적용한다. SQL Editor의 postgres 역할로 public_development_overview.sql 전체를 실행하면 아래 결과가 한 행으로 반환된다.

    PASS: consent, public overview, activity dates and owner isolation; fixtures rolled back

기존 공개 프로젝트의 공개 상태는 유지된다. 소유자가 동의한 뒤부터 기본 현황이 공개된다. 검증 SQL의 계정·프로젝트·이벤트·동의 데이터는 롤백한다.

## 007 검증

006 이후 승인된 테스트 DB에 202612050007_script_state_observation.sql을 적용하고 SQL Editor에서 postgres 역할로 script_state_observation.sql 전체를 실행한다. 아래 결과가 한 행으로 반환된다.

    PASS: script state identity, pair retry and activity counts; fixtures rolled back

## 008 반복 활동 분석 검증

007 이후 승인된 테스트 Supabase에 202612050008_development_patterns.sql을 적용하고 postgres 역할로 development_patterns.sql 전체를 실행한다. 아래 결과가 한 행으로 반환된다.

    PASS: pattern boundaries, privacy, clock handling and settings; fixtures rolled back

실제 공개 동의가 있는 테스트 프로젝트의 개발 현황에서 분석 기간·식별률·규칙 상태를 확인한다. 비공개 전환 후 공개 집계가 404인지 확인한다.

## 009 검증

009 이후 selected_devlogs.sql을 실행하면 PASS: selected draft, owner approval and withdrawal; fixtures rolled back 결과를 반환한다.

## 017 프로젝트 게시판 검증

017 적용 뒤 승인된 테스트 DB에서 `project_board.sql`을 전체 실행한다. 이 스크립트는 소유자·댓글 작성자·일반 사용자·비로그인 방문자, 페이지 경계, 종료 후 댓글, 프로젝트의 공개 철회와 기존 커뮤니티와 공유하는 쓰기 한도를 확인한 뒤 롤백한다. `community.sql`과 `selected_devlogs.sql`로 기존 기능도 확인한다.

## 018 대표 이미지 검증

018 적용 뒤 승인된 테스트 DB에서 `project_covers.sql`을 전체 실행한다. 비공개 버킷 설정, 직접 쓰기 차단, 소유권·이전 버전 검증, 실패한 연결의 기존 경로 및 프로젝트 삭제의 정리 대기열을 확인한다. SQL 테스트는 실제 Storage 객체를 쓰지 않으며 마지막에 롤백한다. 실제 다운로드·서명 URL·파일 삭제는 Storage API에서 별도로 확인한다.
## 019 공개 프로젝트 갤러리 검증

019 적용 후 승인된 테스트 DB에서 `public_project_explore.sql`을 실행한다. 익명과 소유자 역할의 공개 범위, 기존 공개 프로젝트의 활동 동의, 이름·장르·도구·데모 필터, 세 가지 정렬, 전체 건수, 다음 페이지, 커버 경로와 팔로워 집계를 확인한다. 테스트 데이터는 롤백한다.
## 020 내 프로젝트 요약 검증

020 적용 후 승인된 테스트 DB에서 `my_project_summaries.sql`을 실행한다. 소유자와 타인 응답, 역할별 실행 권한, 요청 크기 제한, 일지·팔로워 수, 실제·시뮬레이션 활동, 토큰 상태와 최근 수신의 독립성을 확인하고 롤백한다.
## 021 홈 공개 게시글 검증

021 적용 뒤 승인된 테스트 DB에서 `home_board_posts.sql`을 실행한다. 익명·소유자 역할에서 비공개 및 동의 철회 프로젝트, 공지 제외, 최신 3개 정렬, DEMO와 전체 댓글 수를 확인하고 롤백한다.

## 출시 전 안정화 SQL 검증

022–025를 적용한 격리 DB에서 `devlog_pagination.sql`, `project_covers.sql`, `public_project_explore.sql`, `home_board_posts.sql`을 포함한 모든 SQL 픽스처를 실행한다. 일지 상태별 페이지네이션, 철회 후 댓글 접근, 이미지 예약 및 정리 임대, 탐색 커서 소실, 홈 피드 단언의 실패 대조군을 확인한다.

로컬에 압축 해제한 PGlite 0.6.1이 있으면 저장소 루트에서 실행할 수 있다. 이 실행은 인메모리 PostgreSQL 엔진과 최소 Auth·Storage 스키마를 사용한다.

```powershell
$env:DEVTRACE_PGLITE_ENTRY = 'C:/path/to/pglite/package/dist/index.js'
node scripts/test-isolated-sql.mjs
```
