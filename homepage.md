# 멍득템 (mung-deuktem.shop) 쇼핑몰 구축 계획서

- **서비스명**: 멍득템 (반려견의 건강한 하루를 위한 큐레이션 스토어)
- **운영 도메인**: `https://mung-deuktem.shop`
- **문서 목적**: 쇼핑몰 전체 아키텍처, 화면·기능 명세, 결제·주문·환불 정책, 관리자 기능, SEO·보안 전략 및 향후 실결제 전환·고도화 로드맵을 정리한 기준 문서
- **작성일**: 2026-12-24

---

## 1. 프로젝트 개요

### 1.1 브랜드 콘셉트 및 목표
- **콘셉트**: 사료, 간식, 위생, 놀이, 의류 5개 카테고리의 반려견 필수품을 엄선해 소개하는 미니멀·에디토리얼 톤의 큐레이션 커머스
- **디자인 톤**: 따뜻한 아이보리(`#FAF9F6`), 차콜(`#1C1B19`), 테라코타 포인트(`#9A4329`) 중심의 정제된 UI, 불필요한 장식을 줄인 가독성 중심 레이아웃
- **핵심 목표**:
  1. 비회원 탐색부터 회원가입·로그인·장바구니·결제·주문 조회·취소/반품 요청까지 끊김 없는 구매 경험 제공
  2. Supabase(DB·인증·스토리지·Edge Functions) + 토스페이먼츠(결제위젯 v2) 기반의 안전한 서버 검증 결제 구조 확보
  3. 관리자 페이지 한곳에서 주문·배송·결제·상품·회원·적립금·고객센터를 통합 운영
  4. 검색엔진(네이버·구글) 노출과 정적 리소스 최적화로 초기 오가닉 유입 기반 마련

### 1.2 핵심 멤버십 정책
- **신규 가입 혜택**: 가입 즉시 **3,000P** 지급, 첫 결제 **5%** 추가 적립
- **포인트 사용 규칙**: **1P = 1원** 기준으로 주문 시 즉시 할인 적용(전액 포인트 결제 0원 주문 지원)
- **등급 체계**: 누적 결제 금액 기반 자동 산정
  - `pooch_club` (기본 등급)
  - `gold_dog` (20만 원 이상)
  - `vip` (50만 원 이상)

---

## 2. 기술 스택 및 인프라 아키텍처

| 영역 | 사용 기술 | 비고 |
| --- | --- | --- |
| 프론트엔드 | React 19, TypeScript, Vite 8, Tailwind CSS v4 | SPA 구조, 반응형(모바일·데스크톱) |
| 아이콘 / UI | `lucide-react`, 커스텀 모달·드로어 | 브라우저 기본 `alert`/`confirm` 미사용 |
| 백엔드 / BaaS | Supabase (PostgreSQL, Auth, Storage, Edge Functions) | RLS 및 `security definer` RPC 중심 |
| 결제 연동 | 토스페이먼츠 결제위젯 SDK v2 (`@tosspayments/tosspayments-sdk`) | Edge Functions(`toss-confirm`, `toss-cancel`)로 승인·취소 검증 |
| 인증 | 이메일·아이디 로그인, Google GIS 간편 로그인, 네이버 OAuth | 탭 단위 `sessionStorage` 세션 유지 |
| 호스팅 / 배포 | Cloudflare 정적 자산 + Pages Functions(`functions/`) | `_headers`, `_routes.json`으로 응답 헤더·라우팅 제어 |
| SEO 자동화 | `scripts/generate-seo-files.mjs` | 빌드 시 `sitemap.xml`, `rss.xml` 자동 생성 |
| 개발 서버 | Express (`server.ts`, `tsx`) | 로컬 개발 및 풀스택 테스트 환경 |

### 전체 요청 흐름
```text
[브라우저: https://mung-deuktem.shop]
   ├── 정적 리소스 / SPA 페이지 ──▶ Cloudflare (dist/, public/)
   ├── 회원·상품·주문·게시판 조회 ──▶ Supabase PostgREST / RPC (RLS 적용)
   ├── 상품 대표/상세 이미지 업로드 ──▶ Supabase Storage (product-images)
   ├── 결제창 호출(위젯) ──▶ 토스페이먼츠 결제위젯 SDK v2
   ├── 결제 승인 / 취소 요청 ──▶ Supabase Edge Functions (toss-confirm, toss-cancel)
   │                                └──▶ 토스페이먼츠 REST API (/v1/payments/...)
   └── 네이버 OAuth 콜백 ──▶ Supabase Edge Function (naver-auth)
```

---

## 3. 프로젝트 디렉터리 구조

```text
/
├── public/                     # 정적 에셋 및 SEO 기본 파일
│   ├── images/                 # 사이트·상품 이미지 (WebP 최적화)
│   ├── _headers                # Cloudflare 응답 헤더 (XML/RSS Content-Type 등)
│   ├── _routes.json            # Cloudflare 라우팅 규칙
│   ├── robots.txt              # 크롤링 허용/차단 규칙 (/payment/ 제외)
│   ├── sitemap.xml             # 빌드 시 자동 갱신
│   └── rss.xml                 # 빌드 시 자동 갱신
├── scripts/
│   ├── generate-seo-files.mjs  # 빌드 후 sitemap.xml / rss.xml 생성 스크립트
│   └── sync-checklist.mjs      # 구현 상태 자동 점검 및 체크리스트/문서 동기화 스크립트
├── .githooks/                  # Git pre-commit / post-commit 체크리스트 자동 동기화 훅
├── functions/                  # Cloudflare Pages Functions (SEO/라우트/인증 보조)
│   ├── sitemap.xml.ts
│   ├── rss.xml.ts
│   ├── shop.ts / benefit.ts / guide.ts / support.ts / terms.ts / privacy.ts / refund.ts
│   ├── product/ / auth/ / api/
├── src/
│   ├── App.tsx                 # 전체 라우팅, 장바구니·회원·주문 상태 통합
│   ├── types.ts                # 도메인 TypeScript 타입 정의
│   ├── data/catalog.ts         # 기본 카탈로그, 등급 메타, 케어 가이드
│   ├── components/
│   │   ├── AuthView.tsx        # 로그인·회원가입·비밀번호 재설정 화면 (일반/구글/네이버)
│   │   ├── Age14GateModal.tsx  # 소셜 로그인·미확인 계정 만 14세 이상 확인 차단 모달
│   │   ├── ProductDetail.tsx   # 상품 상세 페이지 (옵션·후기·찜·바로주문)
│   │   ├── ShopModals.tsx      # 혜택/마이페이지/장바구니/2단 주문·결제(우편번호 검색)/정책/검색 모달
│   │   ├── TossPaymentWidget.tsx # 토스 결제위젯 v2 마운트 및 결제 요청 래퍼
│   │   ├── PaymentResultPage.tsx # /payment/success, /payment/fail 결과 및 오류 코드별 안내 처리
│   │   ├── SupportPage.tsx     # 고객센터 (공지사항 · Q&A)
│   │   ├── AdminPage.tsx       # 관리자 콘솔 (통합 탭 + 환불 대기함 + 강제 환불 확인 모달)
│   │   └── ErrorBoundary.tsx   # 예외 방어 경계
│   └── lib/
│       ├── supabase.ts         # Supabase 클라이언트 초기화
│       ├── ageUtils.ts         # 만 14세 이상 만 나이 검증 (생년월일 미저장)
│       ├── memberService.ts    # 회원·포인트·주문·찜·탈퇴 조회/변경
│       ├── adminService.ts     # 관리자 CRUD, 이미지 업로드·정제, 만료 주문 정리
│       ├── paymentService.ts   # 주문 생성 RPC, 승인·취소 함수 호출, 취소/반품 요청
│       ├── refundPolicy.ts     # 주문 상태 표기, 3영업일 기한 계산, 부분 환불 안분, 결제 오류 안내
│       ├── postcodeService.ts  # 카카오 우편번호 검색 SDK 로더 (t1.kakaocdn.net)
│       ├── reviewService.ts    # 상품 후기 조회·작성
│       ├── seo.ts              # 라우트별 title/meta/canonical 동적 적용
│       ├── authUtils.ts / googleAuth.ts / oauthOrigin.ts
│       ├── badgeUtils.ts / imageUtils.ts
└── supabase/
    ├── schema.sql              # 기본 전체 스키마
    ├── migrations/
    │   ├── 20261224_toss_payments.sql                # 토스 결제 컬럼 및 승인/대기 주문 RPC
    │   ├── 20261224_order_lifecycle_refunds.sql      # 상품준비중/취소요청/반품신청 및 부분 환불 RPC
    │   ├── 20261225_account_security_withdrawal.sql  # 회원 탈퇴(익명화/5년 보관/90일 제한) 마이그레이션
    │   ├── 20261226_payment_policy_refund_queue.sql  # requested_at, 24시간 만료 expires_at 및 정리 RPC
    │   └── 20261227_age_14_plus_policy.sql           # 만 14세 이상 확인 시각(생년월일 미저장) RPC
    └── functions/
        ├── _shared/cors.ts     # 허용 Origin 기반 CORS 헬퍼
        ├── toss-confirm/       # 토스 결제 승인 + 서버 금액 검증 + 주문 확정
        └── toss-cancel/        # 전액 취소 및 관리자 전용 부분 환불 처리
```

---

## 4. 화면 구성 및 라우트 설계

### 4.1 고객용 페이지
| 경로 | 화면명 | 주요 기능 |
| --- | --- | --- |
| `/` | 홈 | 히어로 배너, 추천 상품(`추천` 배지 기반), 카테고리 탐색, 멤버십 안내, 케어 가이드 미리보기 |
| `/shop` | 스토어 | 카테고리 탭(`전체/사료/간식/위생/놀이/의류`), 검색어(`?q=`) 필터링, 바로 주문/담기 |
| `/product/:id` | 상품 상세 | 대표·상세 이미지, 핵심 성분/스펙/급여 가이드, 찜하기, 후기, 수량 선택, 바로 주문/장바구니 |
| `/benefit` | 멤버십 혜택 | 신규 3,000P 및 등급별 적립·혜택 안내 |
| `/guide` | 케어 가이드 | 반려견 케어 콘텐츠 아티클 탐색 및 상세 읽기 |
| `/support` | 고객센터 | 고정 공지사항 열람, Q&A 목록 및 신규 문의 등록 |
| `/login`, `/signup`, `/reset-password` | 로그인 / 회원가입 / 비밀번호 재설정 | 아이디·이메일 가입(아이디 중복 확인), 비밀번호 재설정, Google/네이버 간편 로그인 |
| `/auth/callback` | 네이버 OAuth 콜백 | 인가 코드 검증, Supabase 세션 발급, 연락처 자동 동기화 |
| `/payment/success` | 결제 성공 처리 | `toss-confirm` 호출로 승인 검증, 장바구니 비우기, 영수증 표시 |
| `/payment/fail` | 결제 실패 처리 | 토스 오류 코드별 상세 원인·해결 안내 및 24시간 만료 안내 |
| `/admin` | 관리자 페이지 | `role = 'admin'` 계정만 접근 가능 (일반 회원은 안내 화면 차단) |

### 4.2 주요 모달 · 드로어
- **주문 및 결제 모달(`ShippingModal`)**: 데스크톱 기준 **2단 독립 스크롤** 레이아웃
  - 좌측 패널: 주문 상품·수량 조절, 포인트 사용, 배송지·연락처·요청사항 입력
  - 우측 패널: 결제 금액 요약(상단 고정) + 토스 결제위젯 영역(독립 스크롤) + 취소/결제하기 버튼(하단 고정)
- **마이페이지 모달(`MemberModal`)**: `적립금 내역` / `주문 내역`(5건씩 더 보기) / `회원 정보`(이름·휴대폰 수정)
- **장바구니 드로어(`CartDrawer`)**: 수량 변경, 삭제, 포인트 할인 예상액 계산
- **정책 모달(`PolicyModal`)**: 이용약관, 개인정보처리방침, 교환/환불 정책

---

## 5. 데이터베이스 및 주문 상태 설계

### 5.1 핵심 테이블
- `member_profiles`: 회원명, 아이디(`username`), 등급(`tier`), 포인트, 누적 결제액(`total_spent`), 권한(`role`)
- `member_contacts`: 이메일, 휴대폰 번호, 기본 배송지 정보
- `points_history`: 적립/사용/환불/관리자 조정 이력 (`signup_bonus`, `order_redeem`, `order_earn`, `admin_adjust`, `order_refund`)
- `products`: 카테고리, 상품명, 옵션, 판매가/정상가, 배지, 설명, 대표/상세 이미지, 상세 섹션 JSON, 노출 여부(`is_active`)
- `orders`: 주문번호, 요약, 수량, 금액, 사용/적립 포인트, 상태(`status`), 환불 누적액(`refunded_amount`), 요청 사유(`request_reason`), 결제 정보(`payment_provider`, `payment_key`, `payment_method`, `paid_at`, `cancelled_at`, `cancel_reason`), 배송 정보 및 송장번호
- `order_items`: 주문별 개별 상품 스냅샷
- `wishlist_items`: 회원 찜 목록
- `support_notices` / `support_qna`: 공지사항 및 Q&A 문의/답변

### 5.2 주문 상태(`status`) 라이프사이클
| 상태 값 | 고객 표시명 | 관리자 표시명 | 설명 |
| --- | --- | --- | --- |
| `pending_payment` | (목록 제외) | 결제 대기 | 결제창 호출 전 생성된 임시 주문 |
| `payment_failed` | (목록 제외) | 결제 실패 | 승인 실패 또는 금액 불일치로 실패한 주문 |
| `confirmed` | 결제완료 | 결제완료 | 결제 승인 완료, 상품 준비 전(고객 즉시 취소 가능) |
| `preparing` | 상품준비중 | 상품준비중 | 물류 포장 단계(고객 취소 요청만 가능) |
| `cancel_requested` | 취소 요청중 | 취소 요청중 | 고객 취소 요청 접수 → 관리자 검토 후 승인/반려 |
| `shipped` | 배송중 | 배송중 | 송장 발송 완료(고객 교환/반품 신청 가능) |
| `delivered` | 배송 완료 | 배송 완료 | 배송 완료(고객 교환/반품 신청 가능) |
| `return_requested` | 교환/반품 신청됨 | 교환/반품 신청 | 회수·검수 대기 → 관리자 확인 후 환불 처리 |
| `cancelled` | 주문 취소됨 | 주문 취소 | 전액 취소·환불 완료(포인트·누적액 복구) |

### 5.3 주요 RPC 및 서버 함수
- `ensure_member_account` / `check_username_available` / `update_member_display_name`
- `create_pending_order`: 클라이언트 가격을 무시하고 DB 상품 가격 기준으로 금액·포인트·주문번호를 서버에서 재계산
- `confirm_paid_order` (`service_role` 전용): 토스 승인 금액 일치 확인 후 포인트 차감·적립 및 주문 확정
- `request_order_action`: 로그인한 주문자 본인만 `preparing → cancel_requested`, `shipped/delivered → return_requested` 전환
- `admin_update_order_status`: 관리자 전용 상태·송장번호 변경
- `cancel_paid_order_atomic` (`service_role` 전용): 전액 취소 시 상태 변경 및 포인트 환불/회수·누적 결제액·등급 재계산
- `partial_refund_order_atomic` (`service_role` 전용): 부분 환불 시 누적 환불액 검증, 적립 포인트 비례 회수, 누적액·등급 재계산

---

## 6. 인증 · 결제 · 취소/환불 프로세스

### 6.1 인증 흐름
1. **아이디/이메일 회원가입**: 아이디 중복 검사 → 가입 즉시 `member_profiles` 및 3,000P 지급
2. **Google 간편 로그인**: GIS 기반 로그인 → `member_profiles` 자동 생성
3. **네이버 간편 로그인**: OAuth 인가 코드 → `naver-auth` Edge Function → OTP 매직링크 세션 발급 → 이름·이메일·휴대폰 자동 연동

### 6.2 결제 흐름 (토스페이먼츠 v2)
1. 주문 모달에서 `결제하기` 클릭 → `create_pending_order` 호출로 서버 재계산된 `orderNumber`, `amount` 확보
2. 결제 금액이 **0원(전액 포인트 결제)**인 경우 즉시 `confirmed` 처리 후 영수증 표시
3. 결제 금액이 **1원 이상**인 경우 토스 결제위젯 `requestPayment` 호출
4. 결제 완료 후 `/payment/success` 리다이렉트 → `toss-confirm` Edge Function 호출
5. `toss-confirm`에서 사용자 인증·주문 소유권·금액 일치 여부를 확인한 뒤 토스 승인 API 호출(`Idempotency-Key` 적용) → DB 확정

### 6.3 취소 · 반품 · 환불 정책
- **고객 화면(마이페이지 > 주문 내역)**
  - `결제완료`: **[주문 취소]** → 즉시 `toss-cancel` 호출로 전액 환불
  - `상품준비중`: **[취소 요청]** → 사유 입력 후 `cancel_requested`로 접수(즉시 환불 차단)
  - `배송중` / `배송 완료`: **[교환/반품 신청]** → 사유 입력 후 `return_requested`로 접수(회수·검수 전 카드 취소 방지)
- **관리자 화면(주문/배송 · 결제 탭)**
  - **[결제 취소(강제 환불)]** 버튼 클릭 시 반드시 **"정말 결제를 취소하시겠습니까?"** 확인 모달 노출
  - 원 결제 금액, 기 환불 금액, **잔여 환불 가능 금액** 확인 후 **취소 금액(전액/부분)** 및 **취소 사유(필수)** 입력 시 `toss-cancel` 호출

### 6.4 회원 계정 필수 보안 · 법적 준수 요건 (확정 정책 반영)
기본 회원가입·로그인(비밀번호 해시 암호화)만으로는 법적 처벌 위험이나 운영 장애를 막을 수 없으므로, 아래 5가지 필수 요소와 소셜 로그인 적용 기준을 반드시 함께 구현·유지합니다.

| 필수 항목 | 구현 기준 및 확정 정책 | 비고 |
| --- | --- | --- |
| **1. 비밀번호 재설정** | • 재설정 이메일 링크 **유효시간: 30분**<br>• **1회성 사용 규칙** 적용(사용 또는 재발급 시 이전 토큰 무효화)<br>• 이메일 기반 자동 재설정으로 수동 문의 폭주 및 계정 도용 방지 | Supabase Auth OTP/링크 만료시간(1800초) 설정 및 재설정 전용 화면 구현 필요 |
| **2. 회원 정보 수정** | • 이름·연락처 외에 **이메일/비밀번호 변경** 기능 제공<br>• 민감 정보(이메일·비밀번호) 변경 시 **현재 비밀번호 재입력**을 통한 본인 확인 절차 적용<br>• 이메일 변경 시 새 이메일 소유 확인 인증 포함 | 소셜 로그인 계정은 비밀번호가 없으므로 재인증(간편 로그인 재확인)으로 대체 |
| **3. 회원 탈퇴 및 데이터 처리** | • 개인정보보호법상 정보 삭제 권리 보장<br>• **진행 중인 주문·취소·반품 건이 있는 경우 탈퇴 차단**, 처리 완료 후 탈퇴 가능하도록 안내<br>• **세법·전자상거래법상 거래·결제 기록 보존 의무**: 완전 삭제 대신 **개인정보 익명화 + 소프트 딜리트(Soft Delete)** 적용 후 **5년 분리 보관 뒤 파기**<br>• **재가입 제한**: 탈퇴 후 동일 이메일 또는 소셜 계정으로 **90일간 재가입 제한** | `member_profiles` 탈퇴 플래그/시각·재가입 제한 해시 보관(원문 미보관) 및 탈퇴 RPC 설계 필요 |
| **4. 개인정보 처리방침 게시** | • 이메일 등 개인정보 수집 시 반드시 작성·상시 공개(하단 푸터 및 회원가입 화면 링크)<br>• 누락 시 **1,000만 원 이하 과태료** 대상<br>• 탈퇴 시 5년 분리 보관·파기 기준, 수집 항목, 보유 기간, 처리 위탁(Supabase/토스페이먼츠/Cloudflare) 명시 | 기존 `/privacy`·모달 문서를 확정 정책 및 실제 사업자 정보에 맞게 최종 검수 |
| **5. 이용약관 작성** | • 서비스 이용 계약서이자 **어뷰징·불법 이용 계정 정지의 법적 근거**로 활용<br>• **제재 기준**: 어뷰징·부정 이용 확인 시 **즉시 임시 정지 + 이메일 소명 절차** 운영<br>• 포인트 소멸·재가입 제한(90일)·취소/환불 기준 명시 | 기존 `/terms`·모달 문서에 즉시 임시 정지·소명 절차 및 90일 제한 조항 반영 |
| **6. 만 14세 이상 가입 제한** | • 개인정보 보호법 제22조의2 준수(법정대리인 본인인증 미운영 → **만 14세 이상만 가입 가능**)<br>• 일반 가입 시 필수 체크박스 + 생년월일 만 나이 검증(DB 미저장, 확인 시각만 기록)<br>• 소셜 로그인·미확인 계정도 확인 모달로 검증(미만 시 즉시 로그아웃) | `ageUtils.ts`, `Age14GateModal.tsx`, `20261227_age_14_plus_policy.sql` 반영 |

> **소셜 로그인(Google · 네이버) 사용 시 주의사항**
> - 소셜 로그인을 연동하더라도 **회원 탈퇴(연동 해제 포함), 이용약관, 개인정보 처리방침** 문서는 일반 회원과 동일하게 반드시 제공·공개해야 합니다.
> - 소셜 계정은 비밀번호 재설정 대신 **탈퇴 시 재가입 90일 제한**과 **진행 중 주문 탈퇴 차단** 규칙을 동일하게 적용합니다.

### 6.5 서버 금액 검증 · 7가지 필수 운영 정책 및 관리자 환불 대기함

#### 서버 금액 검증 (필수 원칙)
- 브라우저에서 결제 금액이 조작(예: 10만 원 상품을 1원으로 변조)될 수 있으므로, 주문 생성 시점(`create_pending_order`)에 DB 상품 가격 기준으로 금액을 재계산하고 **토스페이먼츠(PG) 승인 후에도 서버(`toss-confirm`)에서 실제 주문 금액과 일치하는지 반드시 재검증**합니다.
- 금액 불일치 시 주문 상태를 `payment_failed`로 기록하고 승인을 확정하지 않습니다.

#### 7가지 필수 결제 · 환불 운영 정책 (확정 기준 반영)
| 항목 | 운영 정책 및 확정 기준 | 비고 |
| --- | --- | --- |
| **1. 주문 상태 세분화** | • `결제 대기` / `결제 완료(결제완료)` / `상품준비중` / `취소 요청중(환불 진행 중)` / `배송중` / `배송 완료` / `교환·반품 신청(환불 진행 중)` / `주문 취소(환불 완료)` / `결제 실패` 단계로 세분화<br>• 유령 주문 방지 및 명확한 CS 응대 기준 마련 | 기존 `orders.status`와 매핑, 필요 시 `refund_pending` / `refunded` 표시 통일 |
| **2. 전자상거래법상 환불 기한** | • 소비자는 수령 후 **7일 이내 청약철회** 가능<br>• 청약철회(또는 상품 회수 확인) 후 **3영업일 이내 환불** 의무<br>• 3영업일 미이행 시 **연 15% 지연이자** 발생<br>• 디지털 콘텐츠 등 청약철회 예외 품목은 **결제 전 사전 고지 필수** | `/refund` 및 주문/결제 화면에 기한·예외 조항 명시 |
| **3. 부분 환불 · 쿠폰/포인트 계산 규칙** | • **배송비 부담**: 단순 변심으로 일부 상품 환불 시 **무료배송 조건 미달이면 초도 배송비 + 반품 배송비 모두 고객 부담** (파손·오배송 등 판매자 귀책 시 판매자 부담)<br>• **기본 배송비 및 무료배송 기준 금액**: **추후 확정 (미정)**<br>• **쿠폰·포인트 안분 계산**: 묶음 상품 중 일부 환불 시 **상품 판매가 비율 비례 안분 (원 단위 절사)** 적용<br>• 예: A(30,000원)+B(20,000원), 할인 5,000원일 때 A 환불 시 할인 안분액 `5,000 × (30,000 / 50,000) = 3,000원` 차감 후 환불 | 기본 배송비·무료배송 임계금액 결정 후 정책·계산 로직 최종 반영 |
| **4. 이중 결제 방지** | • 중복 클릭·새로고침으로 인한 중복 결제를 막기 위해 **1개 주문당 1건의 결제만 성립**하도록 잠금 처리<br>• DB `for update` 행 잠금, `payment_key`·`order_number` 유니크 인덱스, PG API `Idempotency-Key`, 버튼 비활성화(`submitting`) 동시 적용 | 현재 `toss-confirm`, `toss-cancel`, `orders`에 기본 적용 완료 |
| **5. 결제 실패 안내** | • 단순 오류 문구 대신 **카드 한도 초과 / 잔액 부족 / 유효기간·인증 실패** 등 토스 오류 코드별 원인 및 해결 방법 안내<br>• **미결제(`결제 대기`) 및 결제 실패 주문 유지 시간: 24시간 유지 후 자동 만료** (화면 명시) | `/payment/fail` 오류 코드 매핑 고도화 및 24시간 만료 배치/안내 추가 |
| **6. 결제/환불 내역 페이지** | • 고객이 마이페이지에서 직접 결제 수단·금액·부분 환불 내역·요청 사유를 확인하고 **셀프 취소/취소요청/교환·반품 신청** 가능<br>• 전화·채팅 CS 문의 대폭 감축 | 기존 `MemberModal` 주문 내역 기반 확장(영수증/환불 상세 보강) |
| **7. 환불 규정 고지 및 다크패턴 방지** | • 결제 직전(`ShippingModal` 결제 버튼 부근)에 청약철회(7일)·배송비·환불 기한(3영업일) 규정을 명확히 고지<br>• 해지·취소·탈퇴·반품 버튼을 숨기거나 과도한 단계로 방해하지 않음(과태료·제재 방지) | 결제 모달 내 규정 안내 문구 및 체크/고지 영역 추가 |

#### 운영자 관리 화면: 3영업일 환불 대기함 및 기한 경고 기준
- **환불 대기함**: `cancel_requested`(취소 요청중) 및 `return_requested`(교환/반품 신청) 주문을 모아 보는 전용 필터/대기함 제공
- **접수 건별 기한 경고 표시 (확정 기준, 영업일 기준 계산)**
  - **잔여 2영업일**: `주의` 배지 표시
  - **잔여 1영업일**: `긴급` 배지 표시
  - **3영업일 초과**: `지연` 경고(연 15% 지연이자 위험 안내) 최상단 노출
- 대기함에서 고객 사유 확인 후 **[결제 취소(강제 환불)]** 안전 확인 모달로 즉시 전액·부분 환불 처리 가능

---

## 7. 관리자 페이지 구성 (6개 탭)

| 탭 | 현재 기능 | 향후 고도화 항목 |
| --- | --- | --- |
| **대시보드** | 순매출(취소·부분환불 차감), 출고 대기/배송중 건수, 취소·반품 요청/미답변 문의 건수, 최근 주문(주문자·아이디 강조) | 기간별 매출 추이 그래프, 인기 상품 TOP 5 |
| **주문/배송** | 상태별 필터(8종), 검색, 송장번호 등록, 상태 변경, 고객 요청 사유 노출, 강제 환불 확인 모달 | 송장 일괄 등록(CSV), 택배사 선택 및 배송 조회 링크 |
| **결제** | 결제 완료/취소/대기/실패 KPI, 필터·검색, `paymentKey` 복사, 부분 환불 배지, 강제 환불 확인 모달 | **결제방식별 통계(계좌이체·카드·간편결제·포인트) 및 카드사/은행/간편결제사별 상세 통계** |
| **상품** | 등록/수정/삭제, 노출 여부, 멀티 배지(`추천`, `BEST`, `SALE` 등), 대표·상세 이미지 Storage 업로드, 상세 섹션 편집 | 재고 수량 관리, 품절 자동 전환, 옵션별 가격 |
| **회원/적립금** | 회원 검색, 등급 변경, 적립금 수동 지급/차감(사유 필수) | 회원별 주문 이력 상세 드로어, 쿠폰 발급 |
| **고객센터** | 공지사항(고정/분류/CRUD), Q&A 미답변 필터·답변 작성·삭제 | 1:1 비밀글 문의, 이메일/알림톡 답변 알림 |

### 결제방식 · 카드사별 통계 확장 계획 (추후 진행 시)
1. **1단계(UI)**: 현재 `orders.payment_method` 기준 대분류(카드/계좌이체/간편결제/포인트) 건수·순결제 금액·비중(%) 집계 및 기간 필터 추가
2. **2단계(상세)**: `orders` 테이블에 집계 전용 컬럼(`payment_issuer`, `payment_easy_pay` 등) 추가 → `toss-confirm`에서 토스 응답의 카드사 코드(`card.issuerCode`), 이체 은행 코드(`transfer.bankCode`), 간편결제사(`easyPay.provider`)를 한글명으로 변환 저장 (카드번호·계좌번호 원문 미저장)

---

## 8. SEO · 검색 노출 및 성능 최적화

- **빌드 타임 정적 생성**: `npm run build` 실행 시 `vite build && node scripts/generate-seo-files.mjs`가 수행되어 `sitemap.xml` 및 `rss.xml`을 자동 갱신
- **크롤링 제어**: `public/robots.txt`에서 `/payment/` 등 민감/일회성 경로를 제외하고 `Sitemap` 경로 명시
- **HTTP 응답 헤더**: `public/_headers`를 통해 `/sitemap.xml`은 `application/xml; charset=utf-8`, `/rss.xml`은 `application/rss+xml; charset=utf-8`로 제공
- **동적 메타 태그**: `src/lib/seo.ts`에서 라우트·카테고리·상품별 `<title>`, `<meta name="description">`, OpenGraph, canonical 동기화
- **이미지 최적화**: 주요 정적 이미지 WebP 적용, 지연 로딩(`loading="lazy"`), 업로드 시 `imageUtils.ts`를 통한 리사이징·압축
- **검색엔진 등록**: 네이버 서치어드바이저 및 구글 서치콘솔 사이트맵·RSS 제출 및 색인 모니터링

---

## 9. 보안 및 운영 안전장치

1. **비밀값 분리 원칙**: `TOSS_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `NAVER_CLIENT_SECRET` 등 민감한 키는 서버(Supabase Secrets / 서버 환경 변수)에만 저장하고 클라이언트 번들·문서에 절대 노출하지 않음
2. **서버 측 검증 강제**: 주문 금액 재계산(`create_pending_order`), 결제 승인 금액 대조(`toss-confirm`), 취소 권한 및 잔여 환불액 검증(`toss-cancel`)을 모두 서버에서 수행
3. **권한 분리(RLS + RBAC)**: 관리자 기능은 DB RLS와 `public.is_admin()` 검증을 거치며, 정산·환불 핵심 RPC는 `service_role`에게만 실행 권한 부여
4. **중복 결제·취소 방지**: 토스 승인/취소 API 호출 시 `Idempotency-Key`를 적용하고 DB `payment_key`·`order_number` 유니크 인덱스 및 행 잠금(`for update`) 사용
5. **안전한 UI 처리**: Raw HTML 삽입을 배제하고 이미지 URL 검증(`sanitizeImageUrl`), 관리자 환불 시 확인 모달 및 사유 필수 입력 적용
6. **CORS 제한**: Edge Functions(`_shared/cors.ts`)에서 허용된 운영/개발 Origin에만 응답 헤더 허용

### 9.1 보안 · 안정성 점검 결과 및 보완 과제 (2026-12-25 기록)
*(실사이트 대시보드 설정은 직접 확인이 불가하므로 현재 저장소 코드 기준 점검 결과입니다.)*

| 영역 | 점수 | 핵심 요약 |
| --- | --- | --- |
| **보안** | **78 / 100** | 결제 금액 재검증·비밀값 분리·권한 제어·URL 검증 양호, 보안 헤더·콜백 `state` 필수 검증·CORS 축소 필요 |
| **안정성** | **72 / 100** | 중복 결제 방지·오류 경계·안전 폴백 양호, DB 마이그레이션 운영 반영·보상 취소 안전망·웹훅 연동 필요 |
| **종합** | **75 / 100** | 테스트 운영 양호 / 실결제 전환 전 아래 과제 보완 권장 |

- [x] (`SEC-01`) **보안 응답 헤더 추가 (`public/_headers`)**: `X-Content-Type-Options`, `Referrer-Policy`, `Strict-Transport-Security`, `Permissions-Policy`, `Content-Security-Policy-Report-Only`
- [x] (`SEC-02`) **네이버 OAuth 콜백 `state` 필수 검증 강화 (`src/App.tsx`)**: `!savedState || savedState !== state` 시 즉시 차단
- [x] (`SEC-03`) **Edge Function CORS 허용 범위 축소 (`supabase/functions/_shared/cors.ts`)**: 임의의 `https://*.run.app` 허용 제거, 운영·지정 개발 출처만 허용
- [x] (`SEC-04`) **승인 성공 후 DB 확정 실패 시 보상 취소 안전망 (`toss-confirm`)**: 금액 불일치 또는 `confirm_paid_order` 실패 시 자동 보상 취소/오류 기록
- [ ] (`SEC-05`) **의존성 잠금 파일(`package-lock.json`) 유지 및 취약점 점검 (`npm audit`)**
- [ ] (`PAY-05` / `PAY-06`) **DB 마이그레이션(`20261224`~`20261227`) 실행 및 `toss-confirm`/`toss-cancel` 재배포** (운영 강제 적용)

---

## 10. 환경 변수 목록 (값 제외)

| 변수명 | 구분 | 용도 |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | 클라이언트 | Supabase 프로젝트 URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | 클라이언트 | Supabase 공개(Anon/Publishable) 키 |
| `VITE_GOOGLE_CLIENT_ID` | 클라이언트 | Google GIS 로그인 클라이언트 ID |
| `VITE_TOSS_CLIENT_KEY` | 클라이언트 | 토스페이먼츠 결제위젯 클라이언트 키 (테스트 `test_gck_...` / 운영 `live_gck_...`) |
| `SUPABASE_SERVICE_ROLE_KEY` | 서버 전용 | Supabase 관리자 서비스 키 |
| `TOSS_SECRET_KEY` | 서버 전용 | 토스페이먼츠 시크릿 키 (테스트 `test_gsk_...` / 운영 `live_gsk_...`) |
| `NAVER_CLIENT_ID` / `NAVER_CLIENT_SECRET` | 서버 전용 | 네이버 OAuth 연동 |
| `APP_URL` | 서버/환경 | 서비스 기본 URL |
| `GEMINI_API_KEY` | 서버 전용 | 선택 기능용 API 키 |

---

## 11. 구축 · 배포 로드맵 및 체크리스트

### Phase 1. 기반 구축 및 테스트 결제 검증 (완료)
- [x] 반응형 스토어 UI (홈, 스토어, 상품 상세, 혜택, 케어 가이드, 고객센터)
- [x] Supabase DB 스키마, RLS, Storage(`product-images`) 연동
- [x] 이메일/아이디 · Google · 네이버 로그인 및 3,000P 신규 가입 혜택
- [x] 관리자 페이지 6개 탭(`대시보드`, `주문/배송`, `결제`, `상품`, `회원/적립금`, `고객센터`)
- [x] 토스페이먼츠 결제위젯 v2 연동 및 2단 독립 스크롤 주문·결제 모달
- [x] 카카오 우편번호 검색 연동 (`t1.kakaocdn.net` 전환 및 `window.kakao.Postcode` 우선 적용)
- [x] 헤더(데스크톱·모바일 메뉴) `회원가입` 버튼 추가 및 회원가입 2단 균등 높이 폼(좌측 약관 동의·소셜 로그인·비회원 둘러보기 / 우측 회원 정보 입력) 적용
- [x] SEO 정적 파일 자동 생성(`sitemap.xml`, `rss.xml`, `robots.txt`, `_headers`)
- [x] 상태별 고객 취소/취소요청/교환·반품 신청 및 관리자 강제 환불(부분 취소 포함) 확인 모달 구현
- [x] 테스트 결제(퀵계좌이체) 승인 검증 완료

### Phase 2. DB 마이그레이션 · 배포 반영 (진행/점검 필요)
- [ ] Supabase Dashboard → SQL Editor에서 `20261224_order_lifecycle_refunds.sql`, `20261225_account_security_withdrawal.sql`, `20261226_payment_policy_refund_queue.sql`, `20261227_age_14_plus_policy.sql` 실행
- [ ] Supabase Auth 설정: 이메일 OTP/복구 링크 유효시간 `1800초`(30분), Redirect URL `https://mung-deuktem.shop/reset-password` 등록
- [ ] `npx supabase functions deploy toss-cancel` 배포 실행
- [ ] 프론트엔드 최신 코드 빌드 및 Cloudflare 재배포
- [ ] 실사이트에서 `결제완료 → 즉시 취소`, `상품준비중 → 취소 요청 → 관리자 승인`, `배송중 → 교환/반품 신청`, `관리자 부분 환불` 시나리오 검증

### Phase 3. 실결제(라이브) 전환 및 법적·계정 필수 요건
- [x] **만 14세 이상 회원가입 제한** (개인정보 보호법 제22조의2: 필수 체크 + 만 나이 검증 · 생년월일 미저장 + 소셜 로그인 확인 모달)
- [x] 비밀번호 재설정 화면 구현 (`/reset-password`, 유효시간 30분 / 1회성 안내 포함)
- [x] 회원 정보 수정에 **이메일·비밀번호 변경 + 현재 비밀번호 재입력 본인 확인** 추가
- [x] 회원 탈퇴 기능 구현 (진행 중 주문·취소·반품 시 **탈퇴 차단**, **익명화 + 소프트 딜리트**, 거래 기록 **5년 분리 보관 후 파기**, **90일 재가입 제한**, 소셜 계정 안내 포함)
- [x] **개인정보 처리방침** 갱신 및 상시 노출 반영 (수집 항목, 위탁사, 5년 분리 보관, 탈퇴 파기 절차)
- [x] **이용약관** 갱신 및 상시 노출 반영 (어뷰징 **즉시 임시 정지 + 이메일 소명 절차**, 90일 재가입 제한, 포인트 정책)
- [x] 부분 환불 계산식(판매가 비례 안분·원 단위 절사, 무료배송 미달 시 초도+반품비 고객 부담) 구현
- [ ] **기본 배송비 / 무료배송 조건 금액** 확정 (현재 미정)
- [x] 결제 직전(`ShippingModal`) **청약철회 7일 · 3영업일 환불 규정 고지** 추가 및 필수 확인 체크박스 적용
- [x] `/payment/fail` **오류 코드별 상세 원인 안내**(한도 초과/잔액 부족 등) 및 **24시간 주문 유지·자동 만료** 안내/정리 로직 추가
- [x] 고객 마이페이지 결제/환불 상세 내역 보강 (부분 환불액·잔여 결제액·3영업일 기한 표시)
- [x] 관리자 페이지 내 **3영업일 환불 대기함** 및 **잔여 2영업일 `주의` / 잔여 1영업일 `긴급` / 초과 `지연`** 경고 배지 구현
- [ ] 토스페이먼츠 가맹점 심사 및 계약 완료(사업자 정보·하단 푸터·이용약관/환불정책 실정보 검수)
- [ ] 테스트 키(`test_gck_...` / `test_gsk_...`) → 운영 키(`live_gck_...` / `live_gsk_...`) 교체 및 Edge Functions 재배포
- [ ] 소액 실결제(카드/계좌이체) 승인·취소·부분 환불 최종 테스트
- [ ] PG 웹훅(가상계좌 입금 통보, 취소 동기화) 추가 검토

### Phase 4. 운영 고도화 (선택)
- [ ] 결제 탭 내 **결제방식별 · 카드사/은행/간편결제사별 통계** 추가 (`toss-confirm` 상세 필드 저장)
- [ ] 주문 확인/배송 시작/취소 완료 알림(이메일 또는 카카오 알림톡) 연동
- [ ] 상품 재고 관리 및 옵션별 SKU/추가금 지원
- [ ] 대시보드 기간별 매출·전환율 차트 및 주문 내역 CSV 내보내기
- [ ] 쿠폰 발급/적용 및 정기구독(사료 주기 배송) 기능 검토
- [ ] 구글/네이버 서치콘솔 색인 현황 및 Core Web Vitals 주기 점검

---

## 12. 배포 및 점검 명령어 요약

```bash
# 타입 검사 및 프로덕션 빌드 (+ sitemap.xml / rss.xml 자동 생성)
npm run lint
npm run build

# Supabase Edge Functions 배포
npx supabase functions deploy toss-confirm
npx supabase functions deploy toss-cancel
```

---

<!-- CHECKLIST_STATUS_START -->
## 13. 구현 진행 현황 (자동 동기화)

- **마지막 동기화**: 2026-12-25
- **진행률**: **37 / 51건 완료 (72.5%)**
- **세부 집계**: 완료 37 · 구현/반영 필요 7 · 추후 고도화 6 · 추후 확정 1

| ID | 상태 | 항목 | 완료일 |
| --- | --- | --- | --- |
| `UI-01` | [x] 완료 | 홈 · 스토어 · 카테고리 · 검색 화면 | 2026-12-25 |
| `UI-02` | [x] 완료 | 상품 상세 페이지 | 2026-12-25 |
| `UI-03` | [x] 완료 | 멤버십 혜택 · 케어 가이드 · 고객센터 화면 | 2026-12-25 |
| `UI-04` | [x] 완료 | 장바구니 드로어 및 2단 독립 스크롤 주문·결제 모달 | 2026-12-25 |
| `UI-05` | [x] 완료 | 마이페이지 모달(적립금/주문 내역/회원 정보) | 2026-12-25 |
| `UI-06` | [x] 완료 | 카카오 우편번호 검색 연동 (t1.kakaocdn.net) | 2026-12-25 |
| `UI-07` | [x] 완료 | 헤더 회원가입 버튼 및 회원가입 2단 균등 높이 폼 | 2026-12-25 |
| `AUTH-01` | [x] 완료 | 이메일/아이디 회원가입·로그인 및 신규 3,000P 지급 | 2026-12-25 |
| `AUTH-02` | [x] 완료 | 소셜 간편 로그인(Google GIS · 네이버 OAuth) | 2026-12-25 |
| `AUTH-03` | [x] 완료 | 비밀번호 재설정 화면 및 링크 만료·1회성 규칙 적용 | 2026-12-25 |
| `AUTH-04` | [x] 완료 | 회원 정보 수정(이메일·비밀번호 변경 + 본인 확인) | 2026-12-25 |
| `AUTH-05` | [x] 완료 | 회원 탈퇴 및 익명화·소프트 딜리트 처리 | 2026-12-25 |
| `AUTH-06` | [x] 완료 | 진행 중 주문·취소·반품 시 탈퇴 차단 안내 | 2026-12-25 |
| `AUTH-07` | [x] 완료 | 탈퇴 후 90일 재가입 제한 | 2026-12-25 |
| `AUTH-08` | [x] 완료 | 만 14세 이상 회원가입 제한 (개인정보 보호법 제22조의2) | 2026-12-25 |
| `LEGAL-01` | [x] 완료 | 이용약관 · 개인정보 처리방침 · 교환/환불 정책 화면 골격 | 2026-12-25 |
| `LEGAL-02` | [x] 완료 | 개인정보 처리방침 확정 정책 및 실사업자 정보 반영 | 2026-12-25 |
| `LEGAL-03` | [x] 완료 | 이용약관 어뷰징 제재·90일 제한·포인트 정책 반영 | 2026-12-25 |
| `PAY-01` | [x] 완료 | 서버 기준 주문 금액 재계산 및 승인 금액 재검증 | 2026-12-25 |
| `PAY-02` | [x] 완료 | 이중 결제·중복 취소 방지 잠금 처리 | 2026-12-25 |
| `PAY-03` | [x] 완료 | 토스페이먼츠 결제위젯 v2 및 전액 포인트(0원) 주문 연동 | 2026-12-25 |
| `PAY-04` | [x] 완료 | 주문 상태 세분화 및 고객 상태별 셀프 취소/요청 UI | 2026-12-25 |
| `PAY-05` | [ ] 구현/반영 필요 | 주문 상태 확장 및 부분 환불 DB 마이그레이션 실행 | - |
| `PAY-06` | [ ] 구현/반영 필요 | toss-cancel Edge Function 재배포 및 시나리오 검증 | - |
| `PAY-07` | [?] 추후 확정 | 기본 배송비 및 무료배송 기준 금액 확정 | - |
| `PAY-08` | [x] 완료 | 부분 환불 배송비 및 쿠폰·포인트 안분 계산식 구현 | 2026-12-25 |
| `PAY-09` | [x] 완료 | 결제 실패 오류 코드별 상세 안내 및 24시간 자동 만료 | 2026-12-25 |
| `PAY-10` | [x] 완료 | 결제 직전 환불 규정 고지 및 다크패턴 방지 점검 | 2026-12-25 |
| `PAY-11` | [x] 완료 | 고객 결제/환불 상세 내역 보강 | 2026-12-25 |
| `PAY-12` | [ ] 구현/반영 필요 | PG 웹훅 연동 검토(가상계좌·취소 동기화) | - |
| `ADM-01` | [x] 완료 | 관리자 6개 탭 통합 콘솔 | 2026-12-25 |
| `ADM-02` | [x] 완료 | 관리자 결제 취소(강제 환불) 확인 모달 및 부분 환불 | 2026-12-25 |
| `ADM-03` | [x] 완료 | 관리자 3영업일 환불 대기함 및 기한 경고 배지 | 2026-12-25 |
| `ADM-04` | [ ] 추후 고도화 | 결제방식별 통계(1단계: 대분류) | - |
| `ADM-05` | [ ] 추후 고도화 | 카드사·은행·간편결제사별 상세 통계(2단계) | - |
| `SEO-01` | [x] 완료 | sitemap.xml · rss.xml 빌드 자동 생성 및 헤더 설정 | 2026-12-25 |
| `SEO-02` | [x] 완료 | 라우트별 동적 메타 태그 및 이미지 최적화 | 2026-12-25 |
| `SEO-03` | [ ] 추후 고도화 | 서치콘솔/서치어드바이저 색인 및 성능 모니터링 | - |
| `OPS-01` | [x] 완료 | CORS 제한 및 비밀값 서버 분리 구성 | 2026-12-25 |
| `OPS-02` | [x] 완료 | 토스 테스트 결제(퀵계좌이체) 종단 검증 | 2026-12-25 |
| `OPS-03` | [ ] 구현/반영 필요 | 최신 프론트엔드 빌드 및 Cloudflare 재배포 | - |
| `OPS-04` | [ ] 구현/반영 필요 | 토스페이먼츠 가맹점 심사 및 사업자 정보 최종 검수 | - |
| `OPS-05` | [ ] 구현/반영 필요 | 실결제 라이브 키 전환 및 소액 승인/환불 검증 | - |
| `ENH-01` | [ ] 추후 고도화 | 주문·배송·취소 알림 연동(이메일/카카오 알림톡) | - |
| `ENH-02` | [ ] 추후 고도화 | 상품 재고 관리 · 옵션별 SKU · 추가금 지원 | - |
| `ENH-03` | [ ] 추후 고도화 | 매출 차트 · CSV 내보내기 · 쿠폰/정기구독 | - |
| `SEC-01` | [x] 완료 | 보안 응답 헤더 추가 (public/_headers) | 2026-12-25 |
| `SEC-02` | [x] 완료 | 네이버 OAuth 콜백 state 필수 검증 강화 | 2026-12-25 |
| `SEC-03` | [x] 완료 | Edge Function CORS 허용 범위 축소 | 2026-12-25 |
| `SEC-04` | [x] 완료 | toss-confirm 승인 후 DB 확정 실패 시 보상 취소 안전망 | 2026-12-25 |
| `SEC-05` | [ ] 구현/반영 필요 | 의존성 잠금 파일(package-lock.json) 유지 및 취약점 점검 | - |

> 이 영역은 `scripts/sync-checklist.mjs` 및 Git 훅에 의해 자동 갱신됩니다.
<!-- CHECKLIST_STATUS_END -->

---

<!-- AUTO_INVENTORY_START -->
## 14. 프로젝트 파일 현황 (자동 스캔)

- **스캔 기준일**: 2026-12-25
- **추적 파일 수**: 총 47개

| 영역 | 파일 수 | 파일 목록 |
| --- | --- | --- |
| 컴포넌트 (`src/components`) | 9 | `AdminPage.tsx`, `Age14GateModal.tsx`, `AuthView.tsx`, `ErrorBoundary.tsx`, `PaymentResultPage.tsx`, `ProductDetail.tsx`, `ShopModals.tsx`, `SupportPage.tsx`, `TossPaymentWidget.tsx` |
| 유틸·서비스 (`src/lib`) | 14 | `adminService.ts`, `ageUtils.ts`, `authUtils.ts`, `badgeUtils.ts`, `googleAuth.ts`, `imageUtils.ts`, `memberService.ts`, `oauthOrigin.ts`, `paymentService.ts`, `postcodeService.ts`, `refundPolicy.ts`, `reviewService.ts`, `seo.ts`, `supabase.ts` |
| 데이터 (`src/data`) | 1 | `catalog.ts` |
| DB 마이그레이션 (`supabase/migrations`) | 5 | `20261224_order_lifecycle_refunds.sql`, `20261224_toss_payments.sql`, `20261225_account_security_withdrawal.sql`, `20261226_payment_policy_refund_queue.sql`, `20261227_age_14_plus_policy.sql` |
| Edge Functions (`supabase/functions`) | 2 | `toss-cancel`, `toss-confirm` |
| 스크립트 (`scripts`) | 2 | `generate-seo-files.mjs`, `sync-checklist.mjs` |
| Pages Functions (`functions`) | 14 | `api/auth/naver/exchange.ts`, `api/auth/naver/status.ts`, `api/auth/naver/url.ts`, `auth/callback.ts`, `benefit.ts`, `guide.ts`, `privacy.ts`, `product/[id].ts`, `refund.ts`, `rss.xml.ts`, `shop.ts`, `sitemap.xml.ts`, `support.ts`, `terms.ts` |

> 이 영역은 `scripts/sync-checklist.mjs`(빌드·Git 훅 연동)에 의해 자동 갱신됩니다.
<!-- AUTO_INVENTORY_END -->
