# DevTrace 현재 작업과 후속 검증

## 현재 작업 상태

- 제품 배포 후보는 GitHub `master`의 `e676685`다. 사용자가 Vercel Production 배포를 완료했다. DevTrace Supabase에는 마이그레이션 001–026이 적용되어 있다.
- Production에서 로그인과 세션, 프로젝트·일지·이미지 권한, Realtime과 수집 API를 확인했다. 테스트 데이터 정리와 기존 데이터 보존을 확인했다. 제출 판정은 **CONDITIONAL GO**다. [검증 결과](TEST_REPORT.md#production-검증)

## 미해결 문제

- Production 데모 생성 404, Gemini 504, 세션 쿠키의 `Secure` 누락.
- 실제 메일 수신과 PKCE 코드 교환, Vercel 배포 레코드의 소스 SHA 독립 대조, Production 이미지 변환 미검증.
- 최종 후보의 실제 Unity Editor 및 Claude 실모델 미검증. 사용자가 Unity 라이선스 활성 상태를 확인했으며 배치 실행에서 이를 인식하지 못한 원인은 미확인이다.
- 정기 이미지 정리·경보와 관리형 서비스 복구는 운영 단계에 남아 있다. [운영 절차](operations/COVER_CLEANUP_RUNBOOK.md)

## 남은 작업

시연에서 데모·Gemini·이메일 가입 흐름을 필수로 사용할지 결정한다. 필요한 경우 별도 승인으로 배포 설정과 운영 로그를 확인하고 승인된 테스트 데이터만 사용해 재검증한다. 제품 코드·원격 설정 변경, Push와 배포는 해당 범위가 승인된 후 진행한다.
