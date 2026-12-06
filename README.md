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

기본 모델은 `gpt-4.1`이며, Worker 변수 `OPENAI_MODEL`로 변경할 수 있습니다. OpenAI Responses API에 `store: false`를 지정합니다. 일본어 문의는 한국어로 번역하고, 관리자가 대화를 열면 가장 최근 고객 문의에 대한 한국어 답변을 제안합니다. 생성한 추천은 문의별로 저장해 다시 열 때 재사용합니다. 관리자가 추천을 선택하거나 직접 작성한 한국어는 일본 여행사 상담 경어로 번역하고, 전송하기 전에 수정할 수 있습니다.

OpenAI 호출이 실패해도 고객의 일본어 원문과 첨부 이미지는 접수합니다. 관리자는 해당 메시지에서 번역을 다시 시도할 수 있습니다. 여행 상품명, 날짜와 요금, 환불 조건, 일본어 경어의 품질은 실제 모델로 검수할 대상입니다.

## 무료 사용량 산정

열린 관리자 인박스는 5초마다, 고객 메신저는 15초마다 변경 여부를 확인합니다. 숨겨진 탭, 닫힌 위젯, 첫 문의를 보내기 전의 고객 창은 주기 조회를 멈춥니다. 관리자 화면은 변경 번호를 확인하고 바뀐 상담의 요약만 내려받습니다. 대화를 선택하면 최근 50개 메시지를 읽고 이전 이력은 요청할 때 불러옵니다. 고객 화면은 마지막으로 받은 메시지 이후의 기록을 조회합니다.

Workers 무료 한도는 하루 100,000 동적 요청입니다. 고객당 10분, 관리자 1명 하루 8시간 기준이면 변경 확인은 하루 **상담 건수 × 40 + 5,760회**입니다. 실제 요청 수에는 초기 접속, 작성, 전송, 추천, 답변 검토, 첨부 조회가 더해집니다. D1 행 읽기·쓰기와 R2 월평균 저장량은 별도 지표입니다. D1 단일 DB가 무료 저장 한도 500MB에 도달하기 전에 보관 기간 또는 유료 전환을 결정하세요.

공식 기준은 [Workers](https://developers.cloudflare.com/workers/platform/limits/), [D1 가격](https://developers.cloudflare.com/d1/platform/pricing/), [D1 한도](https://developers.cloudflare.com/d1/platform/limits/), [R2 가격](https://developers.cloudflare.com/r2/pricing/), [OpenAI 모델 가격](https://developers.openai.com/api/docs/models/gpt-4.1)에서 확인할 수 있습니다.

## 검증

`npm test`는 격리된 Workers 런타임에서 D1과 R2를 사용합니다. OpenAI 응답을 모의 처리해 양방향 번역, 대화 맥락 전달, 추천 재사용, API 장애 후 복구, 고객별 이미지 접근을 확인합니다. `npx wrangler deploy --dry-run`으로 Worker 패키징을 확인할 수 있습니다.

## 고객이 사이트를 떠난 뒤 받는 답변

첫 문의 후 고객은 일본어 상담창의 **返信通知を受け取る**에서 LINE, 이메일 또는 SMS 중 하나를 선택합니다. 이용 목적에 동의하고 선택한 채널에서 받은 6자리 코드를 확인하면 알림이 활성화됩니다. 일본 국내 휴대전화 번호는 국제 형식으로 변환합니다. 고객은 같은 설정에서 연락처를 바꾸거나 삭제할 수 있습니다. 연락처는 번역용 대화 문맥에 포함하지 않습니다.

관리자가 확정한 일본어 답변을 저장하는 트랜잭션에서 D1 트리거가 발송 대기도 함께 기록합니다. 확인된 연락처가 있는 답변만 대상입니다. LINE은 관리자가 전송을 누르면 즉시 발송을 요청합니다. 이메일·SMS는 고객 화면에 답변 끝부분이 보이면 읽음으로 처리하고 대기 중 발송을 취소합니다. 사이트 종료 이벤트에 의존하지 않으므로 브라우저를 강제로 닫아도 작동합니다. 이메일·SMS는 60초 유예 후 분 단위 Cron에서 발송합니다. 적체가 없으면 보통 1~2분 뒤 발송사에 접수됩니다. 이메일에는 일본어 전문과 대화 링크를, SMS에는 60자까지의 일본어 답변과 링크를 담습니다. 7일간 유효한 일회용 링크로 다른 기기에서도 해당 상담을 이어갈 수 있습니다.

운영 환경에서 기존 마이그레이션을 포함해 `npx wrangler d1 migrations apply DB --remote`를 적용하고 Worker를 배포합니다. Wrangler의 Workers 변수와 Secrets에는 사용할 채널에 맞춰 다음 값을 등록합니다.

| 항목 | 용도 |
| --- | --- |
| `PUBLIC_BASE_URL` | 고객 메신저 `/customer`를 제공하는 실제 HTTPS 사이트의 origin |
| `EMAIL_FROM` | Resend에서 인증한 도메인의 발신 이메일 |
| `RESEND_API_KEY` | Resend 발신 API 키. Worker Secret으로 설정 |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` | Twilio 계정 정보. 인증 토큰은 Worker Secret으로 설정 |
| `TWILIO_FROM` | 일본 수신 번호로 SMS를 보낼 수 있는 Twilio 발신 번호 |

필수 발신 설정이 없으면 연락처는 미인증으로 저장하고 고객에게 준비 중 상태를 안내합니다. 설정 후 고객이 인증 코드를 요청해야 활성화됩니다. 이메일 및 SMS 사용료는 각 발송사 정책을 따릅니다. 실제 고객 발송 전 운영팀 소유의 이메일과 일본 휴대전화로 수신을 확인하세요.

관리자 인박스에서 **고객 정보**를 열면 알림 연락처, 인증 상태, 최근 답변의 발송 상태를 확인할 수 있습니다. 발송사 접수는 해당 업체가 요청을 수락했다는 뜻입니다. 공급자 일시 제한은 재시도하며, SMS 접수 여부가 불분명한 네트워크 오류는 중복 발송을 막기 위해 확인 필요 상태로 기록합니다.

## 여행사 공식 LINE 계정 연결

고객이 첫 문의를 보낸 뒤 일본어 화면에서 **返信通知の設定 → LINE**을 선택합니다. **公式LINEを開く**를 눌러 여행사를 친구로 추가하고 미리 입력된 연동 메시지를 전송합니다. LINE으로 회신된 6자리 코드를 원래 상담 화면에 입력하면 연결됩니다. PC에서는 표시된 공식 계정 ID와 연동 문구를 휴대전화 LINE에서 사용할 수 있습니다. 연동 문구는 발급 후 10분 동안 유효합니다.

1. 여행사 소유의 LINE Official Account Manager에서 **Messaging API**를 활성화하고 연결된 채널을 LINE Developers Console에서 확인합니다.
2. Cloudflare Worker 변수에 공식 계정 ID `LINE_OFFICIAL_ID`(@ 포함)와 고객 사이트의 HTTPS 주소 `PUBLIC_BASE_URL`을 설정합니다. Worker Secrets에는 같은 Messaging API 채널의 `LINE_CHANNEL_SECRET`, `LINE_CHANNEL_ACCESS_TOKEN`을 등록합니다. 로컬 테스트에서는 git에서 제외된 `.dev.vars`를 사용할 수 있습니다.
3. 운영 D1에 `npx wrangler d1 migrations apply DB --remote`를 적용하고 Worker를 배포합니다.
4. LINE Developers Console에서 Webhook URL을 **고객 사이트 origin + `/api/line/webhook`**으로 지정하고 **Verify**로 연결을 확인하고 **Use webhook** 및 웹훅 재전송을 활성화합니다. 기존 챗봇이 이미 수신 중이라면 기존 수신기를 유지하고, 서명이 붙은 원본 요청을 이 경로로 함께 전달하도록 연결합니다.
5. 운영팀 계정으로 공식 LINE에 일본어 테스트 문의를 보냅니다. 관리자 인박스에서 원문과 한국어 번역을 확인한 후 한국어로 답변을 작성하고 일본어 미리보기에서 **LINE으로 전송**을 누릅니다. LINE 1:1 토크에서 답변을 확인하고 다시 답장해 같은 상담에 도착하는지 검증합니다.

### LINE 양방향 상담

고객이 공식 LINE으로 먼저 보내면 서명 검증 후 해당 고객의 상담방을 자동으로 만들고, 다음 메시지도 같은 방으로 전달합니다. 웹 상담에서 LINE 연결을 완료했다면 해당 웹 상담방을 사용합니다. 이미 다른 방에 연결했던 LINE 계정을 다시 인증하면 이후 메시지는 새로 인증한 상담방으로 전달됩니다. 이전 상담 기록은 원래 방에 보관합니다.

인박스에서 LINE으로 수신된 텍스트의 일본어 원문과 OpenAI 한국어 번역을 함께 볼 수 있습니다. 원문을 먼저 D1에 기록하므로 번역이 지연되거나 실패해도 읽거나 번역을 다시 시도할 수 있습니다. LINE이 같은 메시지를 재전송해도 메시지 ID를 기준으로 한 번만 기록합니다. LINE이 제공하는 5MB 이하 JPEG·PNG 이미지는 비공개 R2에 보관합니다. 그 외 첨부 형식은 수신 종류를 표시합니다.

관리자가 일본어 답변을 확인하고 전송하면 웹 읽음 여부와 관계없이 즉시 LINE Push API를 호출합니다. 같은 LINE 토크에서 고객이 직접 답장할 수 있고, 웹 상담 기록을 열 수 있는 링크도 제공합니다. 인박스에 LINE 접수·재시도 대기·실패 상태를 표시합니다. LINE 접수 완료는 LINE API가 요청을 수락한 상태입니다. 일시적인 발송 장애는 D1 발송 대기열에 보관하고 같은 재시도 키로 처리합니다. 차단 시에는 해당 LINE 발송 경로와 대기 중인 알림, 웹 상담 복귀 링크를 해지합니다.

일본 공식 계정의 무료 통수는 계정 요금제 기준이며, 관리자가 LINE으로 전송한 답변은 푸시 메시지 통수를 사용합니다. [LINE 공식 요금표](https://www.lycbiz.com/jp/service/line-official-account/plan/) · [LINE 메신저 URL](https://developers.line.biz/en/docs/messaging-api/using-line-url-scheme/) · [Webhook 서명 검증](https://developers.line.biz/en/docs/messaging-api/verify-webhook-signature/)
