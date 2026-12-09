# DevTrace Editor

Unity Package Manager의 **Install package from disk**에서 이 폴더의 package.json을 선택한다. Tools → DevTrace에서 서버 원점과 Unity 토큰을 입력하고 Start collecting을 누른다. HTTPS를 사용하며 로컬 개발은 loopback HTTP를 지원한다. 첫 배치 확인 후 Connected가 표시된다.

Windows에서는 사용자 자격 증명 관리자에 토큰을 보관한다. 다른 플랫폼에서는 메모리에만 보관한다. 중지는 즉시 요청을 취소하고 recording.stopped를 로컬에 기록한다. 중지 이벤트는 전송하지 않는다. 확인되지 않은 큐는 보관한다. 이미 서버에 도착한 이벤트는 남을 수 있다. Windows에 저장된 자격 증명은 자격 증명 관리자의 DevTrace 항목에서 제거할 수 있다.

Library/DevTrace에는 연결별 큐, 스크립트 내용 비교용 로컬 해시, 로컬 활동이 있다. 전송 필드는 이벤트 UUID, 종류, UTC 시각 및 스크립트 이벤트의 무작위 asset_ref다. 내용 왕복은 007을 적용한 서버에서 관측한다. 재임포트 시 이전 내용과 같으면 건너뛴다. 시작 시 기존 스크립트는 기준값으로 등록한다. 변경된 토큰이나 서버를 입력하면 이전 큐는 격리한다. 401은 수동 재연결이 필요하다. 일반 에셋 및 빌드 활동은 최근 100건을 로컬에 보관한다.
