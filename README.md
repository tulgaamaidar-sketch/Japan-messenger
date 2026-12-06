# 은하수 여행사 일본 상담 메신저

Cloudflare Workers에서 관리자 인박스(`/`)와 일본어 메신저(`/customer`)를 제공합니다. D1은 대화·원문·번역·추천 답변을 보관하고, 비공개 R2 버킷은 고객이 보낸 JPEG·PNG 이미지를 보관합니다. 이미지는 고객 세션 또는 관리자 인증을 거쳐 읽습니다. OpenAI에는 해당 상담의 텍스트와 직전 대화 최대 12개를 전달합니다.

## 로컬 미리보기

Node.js 24로 검증했습니다. 작업 폴더에서 실행합니다.

```sh
npm ci
npm run db:local
npx wrangler dev --ip 0.0.0.0 --port 3000 --var PREVIEW_MODE:1
```

`PREVIEW_MODE:1`은 소유자만 접근하는 로컬 미리보기에서 관리자 비밀번호 없이 샘플 상담을 볼 때 사용합니다. 로컬 OpenAI 실호출은 git에서 제외된 `.dev.vars` 파일의 `OPENAI_API_KEY`를 읽습니다. 이전 Python 미리보기의 데이터는 원본 SQLite에 그대로 두고, 현재 미리보기용 D1에 복사했습니다.

## Cloudflare 운영 배포

여행사 Cloudflare 계정에서 R2를 활성화한 뒤 **Workers & Pages → Create application → GitHub**에서 `tulgaamaidar-sketch/Japan-messenger`를 선택합니다. 프로젝트 이름은 `milkyway-japan-desk`, 운영 브랜치는 `main`, 루트는 저장소 최상위, 배포 명령은 `npm run deploy`입니다. 빌드 명령은 비워도 됩니다. Workers Builds의 배포 토큰에는 대상 계정의 Workers Scripts, D1 및 Workers R2 Storage 편집 권한이 필요합니다.

배포 명령은 `milkyway-inbox` D1 데이터베이스를 조회해 필요한 경우 생성하고 스키마를 적용합니다. Worker 배포 시 `FILES`에 연결할 비공개 R2 버킷 `milkyway-chat-files`를 확인해 없으면 생성합니다. 인증된 로컬 Wrangler에서도 같은 배포 명령을 실행할 수 있습니다.

Worker의 **Settings → Variables and Secrets**에 `ADMIN_PASSWORD`와 `OPENAI_API_KEY`를 Secret으로 등록합니다. 관리자 계정명은 `admin`입니다. `PUBLIC_BASE_URL`에는 배포된 고객 사이트의 실제 HTTPS origin을 설정합니다. 일본 플랫폼의 동일 출처에서 위젯을 제공하려면 페이지 본문 끝에 `<script src="/widget.js"></script>`를 추가합니다. LINE 연동 항목은 아래에 있습니다.

### GitHub에서 배포

이 프로젝트를 별도 저장소의 루트에 연결할 경우 GitHub Actions의 `Deploy messenger` 워크플로를 사용할 수 있습니다. 저장소의 **Settings → Secrets and variables → Actions**에서 Variables에 `CLOUDFLARE_ACCOUNT_ID`를, Secrets에 여행사 계정의 배포용 `CLOUDFLARE_API_TOKEN`을 등록합니다. 계정 ID가 설정된 상태에서 main의 배포 파일을 변경하거나 관리자가 수동 실행하면, 테스트를 거쳐 같은 배포 명령을 실행합니다. OpenAI·LINE 키와 관리자 비밀번호는 Cloudflare Worker Secrets에 저장합니다. 대시보드에서 등록한 일반 변수는 재배포 시 유지됩니다.

## 번역과 추천

모든 AI 요청은 `src/ai.js`에서 `gpt-6.2-sol`로 고정합니다. 기존 Worker 모델 변수는 사용하지 않습니다. OpenAI Responses API에 `store: false`를 지정합니다. 일본어 문의는 한국어로 번역하고, 관리자가 대화를 열면 가장 최근 고객 문의에 대한 한국어 답변을 제안합니다. 생성한 추천은 문의별로 저장해 다시 열 때 재사용합니다. 답변 검토를 열면 한국어 교정, 일본어 번역, 독립적인 한국어 역번역을 순서대로 요청합니다. 각 단계는 별도 API 사용량이 발생합니다. 수정 후에는 다음 단계의 결과를 갱신해야 전송할 수 있습니다. 숫자 경고는 단순 비교이므로 날짜, 통화, 인원, 확정 표현을 직접 확인하세요. 고객에게는 최종 일본어만 보이며 상담 기록에는 교정한 한국어와 최종 일본어가 저장됩니다.

OpenAI 호출이 실패해도 고객의 일본어 원문과 첨부 이미지는 접수합니다. 관리자는 해당 메시지에서 번역을 다시 시도할 수 있습니다. 여행 상품명, 날짜와 요금, 환불 조건, 일본어 경어의 품질은 실제 모델로 검수할 대상입니다.

## 무료 사용량 산정

열린 관리자 인박스는 5초마다, 고객 메신저는 15초마다 변경 여부를 확인합니다. 숨겨진 탭, 닫힌 위젯, 첫 문의를 보내기 전의 고객 창은 주기 조회를 멈춥니다. 관리자 화면은 변경 번호를 확인하고 바뀐 상담의 요약만 내려받습니다. 대화를 선택하면 최근 50개 메시지를 읽고 이전 이력은 요청할 때 불러옵니다. 고객 화면은 마지막으로 받은 메시지 이후의 기록을 조회합니다.

Workers 무료 한도는 하루 100,000 동적 요청입니다. 고객당 10분, 관리자 1명 하루 8시간 기준이면 변경 확인은 하루 **상담 건수 × 40 + 5,760회**입니다. 실제 요청 수에는 초기 접속, 작성, 전송, 추천, 답변 검토, 첨부 조회가 더해집니다. D1 행 읽기·쓰기와 R2 월평균 저장량은 별도 지표입니다. D1 단일 DB가 무료 저장 한도 500MB에 도달하기 전에 보관 기간 또는 유료 전환을 결정하세요.

공식 기준은 [Workers](https://developers.cloudflare.com/workers/platform/limits/), [D1 가격](https://developers.cloudflare.com/d1/platform/pricing/), [D1 한도](https://developers.cloudflare.com/d1/platform/limits/), [R2 가격](https://developers.cloudflare.com/r2/pricing/), [OpenAI 모델 가격](https://developers.openai.com/api/docs/models/gpt-6.2-sol)에서 확인할 수 있습니다.

## 검증

`npm test`는 격리된 Workers 런타임에서 D1과 R2를 사용합니다. OpenAI 응답을 모의 처리해 양방향 번역, 대화 맥락 전달, 추천 재사용, API 장애 후 복구, 고객별 이미지 접근을 확인합니다. `npx wrangler deploy --dry-run`으로 Worker 패키징을 확인할 수 있습니다.

## 상품 자료와 상담원 검토

관리자 메뉴의 상품 자료에서 공식 출처, 상품명, 사용 기한과 내용을 관리합니다. 최초 자료는 2026년 12월 6일 공식 사이트의 9개 상품을 요약한 것입니다. 자동 동기화되지 않습니다. 2027년 1월 5일은 내부 재검토일입니다. 변경 시 즉시 수정하고 자료를 확인한 후 기한을 갱신하세요. 출처 칸의 URL은 참고용입니다. 본문에 실제 조건을 입력하세요.

일반 추천은 대화만 참고합니다. 상품 자료로 작성을 누르고 해당 일정을 고르면 선택한 상품과 최근 대화가 OpenAI로 전달됩니다. 상담원이 근거와 번역을 검토한 뒤 전송합니다. 가격이 상충하는 상품은 견적을 확인해 주세요. 실시간 재고나 예약 확정 기능은 없습니다.

## Gmail 발송 전용 알림

고객은 LINE과 이메일 중 하나를 선택합니다. SMS 발송은 중지됩니다. 기존 SMS 이용자는 채널을 다시 선택해야 합니다. 이메일은 동의와 6자리 코드 확인 후 사용합니다. 60초 동안 읽지 않은 답변을 분 단위로 확인해 일본어 답변과 7일짜리 일회용 복귀 링크를 보냅니다. 발송 결과가 불명확하면 중복을 막기 위해 자동 재전송하지 않습니다.

1. Google Cloud에서 Gmail API를 켜고 OAuth 클라이언트를 준비합니다. 여행사 발신 계정에서 https://www.googleapis.com/auth/gmail.send 범위만 오프라인으로 승인합니다. Google의 [OAuth 안내](https://developers.google.com/identity/protocols/oauth2/web-server#offline)를 참고하세요. 외부 테스트 모드에서는 갱신 토큰이 단기간에 만료될 수 있습니다.
2. Worker 운영 변수 GMAIL_FROM에 승인된 발신 주소, GMAIL_CLIENT_ID에 클라이언트 ID를 등록합니다. GMAIL_CLIENT_SECRET과 GMAIL_REFRESH_TOKEN은 Secret으로만 등록합니다. PUBLIC_BASE_URL은 고객창을 제공하는 HTTPS 원점입니다.
3. 운영팀 테스트 주소에서 인증, 미확인 알림, 읽음 취소와 복귀 링크를 확인합니다. Gmail 받은편지함은 읽지 않습니다.

## 여행사 공식 LINE 계정 연결

고객 화면의 **チャットをはじめる**에서 웹 상담을 시작합니다. 첫 메시지를 보낼 때만 이름 또는 닉네임을 입력합니다. 홈의 LINE 버튼은 공식 계정에서 직접 상담하는 경로입니다. 공식 계정이나 본사 전화번호가 바뀌면 `public/customer.html`의 바로가기도 갱신하세요.

기존 웹 상담을 LINE과 연결하려면 첫 문의 후 채팅 상단 **返信通知** 또는 홈 하단 **設定 → 登録する**에서 LINE을 선택합니다. **公式LINEを開く**를 눌러 여행사를 친구로 추가하고 미리 입력된 연동 메시지를 전송합니다. LINE으로 회신된 6자리 코드를 원래 상담 화면에 입력하면 연결됩니다. PC에서는 표시된 공식 계정 ID와 연동 문구를 휴대전화 LINE에서 사용할 수 있습니다. 연동 문구는 발급 후 10분 동안 유효합니다.

1. 여행사 소유의 LINE Official Account Manager에서 **Messaging API**를 활성화하고 연결된 채널을 LINE Developers Console에서 확인합니다.
2. Cloudflare Worker 변수에 공식 계정 ID `LINE_OFFICIAL_ID`(@ 포함)와 고객 사이트의 HTTPS 주소 `PUBLIC_BASE_URL`을 설정합니다. Worker Secrets에는 같은 Messaging API 채널의 `LINE_CHANNEL_SECRET`, `LINE_CHANNEL_ACCESS_TOKEN`을 등록합니다. 로컬 테스트에서는 git에서 제외된 `.dev.vars`를 사용할 수 있습니다.
3. 운영 D1에 `npx wrangler d1 migrations apply DB --remote`를 적용하고 Worker를 배포합니다.
4. LINE Developers Console에서 Webhook URL을 **고객 사이트 origin + `/api/line/webhook`**으로 지정하고 **Verify**로 연결을 확인한 뒤 **Use webhook** 및 웹훅 재전송을 활성화합니다. 이후 새 이벤트는 이 상담 플랫폼이 직접 받습니다. 이전 서비스의 대화 기록은 자동으로 이전되지 않습니다.
5. 운영팀 계정으로 공식 LINE에 일본어 테스트 문의를 보냅니다. 관리자 인박스에서 원문과 한국어 번역을 확인한 후 한국어로 답변을 작성하고 일본어 미리보기에서 **LINE으로 전송**을 누릅니다. LINE 1:1 토크에서 답변을 확인하고 다시 답장해 같은 상담에 도착하는지 검증합니다.

### LINE 양방향 상담

고객이 공식 LINE으로 먼저 보내면 서명 검증 후 해당 고객의 상담방을 자동으로 만들고, 다음 메시지도 같은 방으로 전달합니다. 웹 상담에서 LINE 연결을 완료했다면 해당 웹 상담방을 사용합니다. 이미 다른 방에 연결했던 LINE 계정을 다시 인증하면 이후 메시지는 새로 인증한 상담방으로 전달됩니다. 이전 상담 기록은 원래 방에 보관합니다.

인박스에서 LINE으로 수신된 텍스트의 일본어 원문과 OpenAI 한국어 번역을 함께 볼 수 있습니다. 원문을 먼저 D1에 기록하므로 번역이 지연되거나 실패해도 읽거나 번역을 다시 시도할 수 있습니다. LINE이 같은 메시지를 재전송해도 메시지 ID를 기준으로 한 번만 기록합니다. LINE이 제공하는 5MB 이하 JPEG·PNG 이미지는 비공개 R2에 보관합니다. 그 외 첨부 형식은 수신 종류를 표시합니다.

관리자가 일본어 답변을 확인하고 전송하면 웹 읽음 여부와 관계없이 즉시 LINE Push API를 호출합니다. 같은 LINE 토크에서 고객이 직접 답장할 수 있고, 웹 상담 기록을 열 수 있는 링크도 제공합니다. 인박스에 LINE 접수·재시도 대기·실패 상태를 표시합니다. LINE 접수 완료는 LINE API가 요청을 수락한 상태입니다. 일시적인 발송 장애는 D1 발송 대기열에 보관하고 같은 재시도 키로 처리합니다. 차단 시에는 해당 LINE 발송 경로와 대기 중인 알림, 웹 상담 복귀 링크를 해지합니다.

관리자가 LINE으로 전송한 답변은 계정의 푸시 메시지 통수를 사용합니다. [LINE 요금 안내](https://developers.line.biz/en/docs/messaging-api/pricing/) · [LINE 메신저 URL](https://developers.line.biz/en/docs/messaging-api/using-line-url-scheme/) · [Webhook 서명 검증](https://developers.line.biz/en/docs/messaging-api/verify-webhook-signature/)

### 무료 플랜 제한

LINE 공식 계정 관리 화면에서 추가 발송이 없는 Communication 플랜의 무료 한도를 확인하고 Worker 변수 `LINE_FREE_LIMIT`에 지정하세요. 월 500건 계정은 `500`, 200건 계정은 `200`을 사용합니다. 미설정 시 기본값은 200입니다. 각 Push 직전에 LINE이 반환하는 한도와 사용량을 확인합니다. 한도가 설정과 다르거나 소진됐거나 확인할 수 없으면 발송을 중단합니다. 실패 표시가 나오면 공식 채팅에서 직접 응대하세요. 연결 코드는 Reply API를 사용합니다.
