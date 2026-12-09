# Supabase 연결 경계

## 회원가입 이메일 확인 설정

- Supabase **Authentication → URL Configuration**에서 Site URL을 사용하는 앱 주소로 설정한다. **Redirect URLs**에는 앱이 `emailRedirectTo`로 보내는 정확한 콜백을 추가한다. 예를 들어 로컬 앱 주소가 `http://localhost:3000`이면 `http://localhost:3000/auth/confirm`을 등록한다. `127.0.0.1`로 접속한다면 해당 주소의 콜백을 별도로 등록한다. 배포 시에는 HTTPS 앱 주소를 사용하고 `APP_ORIGIN`을 같은 주소로 맞춘다.
- **Authentication → Emails → Confirm signup**의 기본 `{{ .ConfirmationURL }}`을 사용하면 PKCE 링크를 가입했던 브라우저에서 열어야 한다. Supabase가 확인 후 `/auth/confirm?code=…`로 돌려보내고, 서버가 브라우저 쿠키의 verifier를 사용해 세션으로 교환한다.
- 다른 브라우저나 기기에서 가입 확인을 지원하려면 해당 템플릿의 링크를 `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=email`로 지정한다. 앱이 전달하는 `.RedirectTo` 자체에 `/auth/confirm`이 포함된다. 이 경로에서는 Supabase `verifyOtp`가 일회용 해시를 검증한다. 콜백은 두 방식 모두 앱 내부의 고정 경로로 이동하며, 임의의 `next` 주소는 사용하지 않는다.
- 이메일 확인을 유지하고 설정을 바꿨다면 새 테스트 계정으로 새 링크를 받아 확인한다. 이미 소비된 링크는 다시 사용할 수 없다.

웹의 Supabase 인증·세션과 API 권한은 배포 후보에 구현되어 있다. [기술 가이드](../../../../../docs/TECHNICAL_GUIDE.md)와 [실제 검증 결과](../../../../../docs/TEST_REPORT.md)를 함께 참고한다.

- `client.ts`: createBrowserClient, publishable key만 사용.
- `server.ts`: 요청마다 createServerClient 생성, cookies 연동. 인증은 검증된 사용자 정보로 판단.
- `src/proxy.ts`: 공식 SSR 문서에 맞춘 토큰 갱신. 개인화 응답 캐싱 금지.
- 서버 전용 ingestion 코드는 일반 사용자 SSR 클라이언트와 분리. secret key를 클라이언트 모듈에서 import하지 않는다.
- 키가 없어도 현재 안내 페이지는 렌더링 가능해야 한다.
- DB 적용 후 생성한 타입을 사용하며 손으로 DB 타입을 중복 관리하지 않는다.
