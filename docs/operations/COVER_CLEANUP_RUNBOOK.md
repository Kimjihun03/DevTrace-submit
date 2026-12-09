# 대표 이미지 정리 운영 절차

정리 CLI는 연결에 실패한 업로드 객체와 교체·제거·프로젝트 삭제 때 생성된 작업을 처리한다. DB에서 최대 25건을 선점하고, Storage 삭제가 성공하면 완료를 기록한다. 실패나 프로세스 종료로 완료하지 못한 선점은 5분 뒤 재시도할 수 있다. 연결 실패 업로드는 예약 이후 15분부터 정리 대상이다.

저장소 루트에서 Node 24로 실행한다. 승인된 Supabase 대상의 URL과 서버 전용 `SUPABASE_SECRET_KEY`를 작업 프로세스의 보호된 환경이나 `apps/web/.env.local`에 제공한다. 실행 전에 URL 대상과 해당 버킷 및 정리 RPC가 존재하는지 확인한다. 큐 조회 SQL에는 대기열을 읽을 수 있는 제한된 DB 운영 연결을 사용한다. CLI에는 별도 사용자 로그인 대신 서버 키가 필요하다.

| 상황 | 실행 방법 |
| --- | --- |
| 시연 전·후 수동 처리 | `npm.cmd run cleanup:project-covers`를 실행해 반환된 완료 건수와 종료 코드를 확인한다. 한 번 실행으로 현재 처리 가능한 배치를 소진한다. |
| 정기 실행 | 승인된 실행 호스트에서 같은 명령을 1분 간격으로 예약하거나 `npm.cmd run cleanup:project-covers -- --watch`를 관리되는 프로세스로 실행한다. |
| 실패 후 재시도 | DB와 Storage 연결 및 서비스 키를 확인한다. 선점 작업은 5분의 재시도 간격이 지난 뒤 같은 명령으로 처리한다. |
| 대기 중인 업로드 | 15분의 유예가 지난 뒤 명령을 다시 실행한다. 선점 SQL은 프로젝트가 현재 참조 중인 객체를 제외한다. |

대기열 확인에는 경로를 제외한 집계만 기록한다. `ready_at`은 다음 처리 가능 시각이며 선점할 때 앞당겨지지 않고 5분 뒤로 이동한다. 따라서 가장 오래된 최초 등록 시각을 추정하는 지표로 사용할 수 없다.

```sql
select count(*) as unreferenced_jobs,
       count(*) filter (where q.ready_at <= now()) as available_jobs,
       min(q.ready_at) as next_ready_at
from private.project_cover_cleanup q
where not exists (select 1 from public.projects p where p.cover_path = q.path);
```

초기 운영 경보 기준으로 예약 실행 3회 연속 실패, 10분 동안 성공 실행 누락, 처리 가능 작업이 25건 이상인 상태가 15분간 지속되는 경우를 제안한다. 이번 작업에서는 정기 실행 구성과 운영 경보 검증이 남아 있다.
