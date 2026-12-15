# Foodtruck 시스템 구성도 (System Architecture)

푸드트럭 사업자를 위한 통합 운영 서비스(`foodtruck`)의 클라우드 배포 구조, 컨테이너 네트워크, 데이터베이스 설계 및 확장 전략을 정리한 문서입니다.

---

## 1. 한눈에 보는 시스템 구성도 (Mermaid)

```mermaid
flowchart TB
    subgraph Users["사용자 접점 (모바일 / 태블릿 / PC)"]
        Customer["손님 스마트폰\nhttp://3.25.132.60/"]
        Operator["운영자 태블릿·PC\nhttp://3.25.132.60/admin"]
    end

    subgraph AWS["AWS Cloud (ap-southeast-2 / VPC / Public Subnet)"]
        SG["AWS Security Group\nInbound: 80(HTTP) 전체 허용 / 22(SSH) 허용"]
        subgraph EC2["AWS EC2 Instance (t3.micro · Ubuntu 26.04.1 LTS · 1GB Swap)"]
            subgraph Compose["Docker Compose (foodtruck-net bridge 네트워크)"]
                Frontend["frontend 컨테이너\nNginx 1.27 + React(Vite/TS)\n포트 :80 노출"]
                Backend["backend 컨테이너\nFastAPI + SQLAlchemy + Uvicorn\n내부 포트 :8000 (외부 미노출)"]
                DB["db 컨테이너\nPostgreSQL 16 Alpine\n내부 포트 :5432 (외부 미노출)"]
            end
            Volume["Docker Named Volume (pgdata)\nAWS EBS 볼륨 영구 저장\n(컨테이너/서버 재시작 시 데이터 유지)"]
        end
    end

    Customer -- "HTTP :80 (메뉴/웹주문/상태조회)" --> SG
    Operator -- "HTTP :80 (로그인/POS/주문관리/품절/마감)" --> SG
    SG --> Frontend
    Frontend -- "정적 SPA 서빙 (/, /admin)" --> Frontend
    Frontend -- "Reverse Proxy (/api/*)" --> Backend
    Backend -- "SQLAlchemy + psycopg (TCP :5432)" --> DB
    DB <--> Volume
```

---

## 2. ASCII 시스템 구성도

```text
  [손님 스마트폰 (QR/URL)]              [운영자 태블릿/PC]
  http://3.25.132.60/                  http://3.25.132.60/admin
          │                                    │
          └──────────────┬─────────────────────┘
                         ▼  HTTP :80
┌──────────────────────────────────────────────────────────────────────┐
│ AWS Cloud (ap-southeast-2 / VPC / Public Subnet)                     │
│ ┌──────────────────────────────────────────────────────────────────┐ │
│ │ AWS Security Group (Inbound: 80/HTTP 허용, 22/SSH 허용)          │ │
│ │ ┌──────────────────────────────────────────────────────────────┐ │ │
│ │ │ AWS EC2 Instance (t3.micro / Ubuntu 26.04.1 LTS / 1GB Swap)  │ │ │
│ │ │                                                              │ │ │
│ │ │  ── Docker Compose (foodtruck-net bridge 네트워크) ────────  │ │ │
│ │ │                                                              │ │ │
│ │ │  ┌────────────────────────────────────────────────────────┐  │ │ │
│ │ │  │ 1. frontend (nginx:1.27-alpine + React SPA) :80        │  │ │ │
│ │ │  │   - /        → 손님 웹 UI (메뉴/주문/주문번호 조회)    │  │ │ │
│ │ │  │   - /admin   → 운영자 콘솔 (로그인/POS/품절/마감)      │  │ │ │
│ │ │  │   - /api/*   → backend:8000 으로 Reverse Proxy         │  │ │ │
│ │ │  └──────────────────────────┬─────────────────────────────┘  │ │ │
│ │ │                             │ Docker 내부 통신 (:8000)       │ │ │
│ │ │                             ▼                                │ │ │
│ │ │  ┌────────────────────────────────────────────────────────┐  │ │ │
│ │ │  │ 2. backend (python:3.12-slim / FastAPI) :8000          │  │ │ │
│ │ │  │   - ID/PW 로그인 & HMAC-SHA256 Bearer 토큰 인증        │  │ │ │
│ │ │  │   - 품절 메뉴 서버단 주문 차단 (409 Conflict)          │  │ │ │
│ │ │  │   - 웹/현장 통합 당일 순번 채번 (pg_advisory_xact_lock)│  │ │ │
│ │ │  │   - 상태 전환 검증 (접수→조리중→완료 / 취소)           │  │ │ │
│ │ │  └──────────────────────────┬─────────────────────────────┘  │ │ │
│ │ │                             │ Docker 내부 통신 (:5432)       │ │ │
│ │ │                             ▼                                │ │ │
│ │ │  ┌────────────────────────────────────────────────────────┐  │ │ │
│ │ │  │ 3. db (postgres:16-alpine) :5432                       │  │ │ │
│ │ │  │   - menus / orders / order_items                       │  │ │ │
│ │ │  └──────────────────────────┬─────────────────────────────┘  │ │ │
│ │ │                             ▼                                │ │ │
│ │ │               [Docker Named Volume: pgdata]                  │ │ │
│ │ │               (AWS EBS 영구 볼륨에 저장 → 재시작 시 유지)    │ │ │
│ │ └──────────────────────────────────────────────────────────────┘ │ │
│ └──────────────────────────────────────────────────────────────────┘ │
└──────────────────────────────────────────────────────────────────────┘
```

---

## 3. 데이터베이스 ER 다이어그램 (PostgreSQL 16)

```mermaid
erDiagram
    menus ||--o{ order_items : "referenced by"
    orders ||--|{ order_items : "contains"

    menus {
        int id PK
        varchar name UK
        int price
        varchar description
        varchar emoji
        bool is_sold_out
        int sort_order
        timestamptz created_at
        timestamptz updated_at
    }

    orders {
        int id PK
        date business_date "KST 기준 영업일"
        int order_number "당일 통합 순번 (UNIQUE with business_date)"
        varchar customer_nickname "주문자 닉네임 (타인 조회 방지)"
        varchar channel "WEB | ONSITE"
        varchar payment_method "CARD | TRANSFER | PAY_AT_COUNTER"
        varchar status "RECEIVED | COOKING | COMPLETED | CANCELED"
        int total_amount
        varchar memo
        timestamptz created_at
        timestamptz updated_at
    }

    order_items {
        int id PK
        int order_id FK
        int menu_id FK
        varchar menu_name_snapshot "주문 시점 메뉴명 스냅샷"
        int unit_price_snapshot "주문 시점 단가 스냅샷"
        int quantity
    }

    truck_settings {
        int id PK "싱글톤 설정 (id=1)"
        bool is_web_order_paused "운영자 웹 주문 수동 일시중지"
        int max_active_orders "동시 미완료(접수+조리중) 상한 (0=무제한)"
        int avg_prep_minutes "건당 평균 조리시간(분)"
        timestamptz updated_at
    }
```

---

## 4. 요청 흐름 및 핵심 설계 결정

1. **단일 진입점 (Nginx Reverse Proxy)**:
   - 브라우저는 `http://3.25.132.60/` 또는 `http://3.25.132.60/admin` 으로 접속하고, API는 동일 오리진 `/api/*` 로 요청합니다.
   - CORS 설정 문제 없이 동작하며, 백엔드(`8000`)와 DB(`5432`) 포트를 AWS Security Group에 노출하지 않아 보안이 강화됩니다.
2. **웹/현장 통합 주문번호 채번 및 폭주 제어 (`Asia/Seoul` 기준)**:
   - 손님 웹 주문(`WEB`)과 운영자 현장 POS 주문(`ONSITE`) 모두 PostgreSQL 트랜잭션 내에서 `pg_advisory_xact_lock`으로 동시성 충돌을 막고 당일 순번(`#1`, `#2`, `#3`…)을 부여합니다.
   - `WEB` 주문은 같은 락 안에서 `truck_settings`의 수동 일시중지(`503`) 및 동시 미완료 주문 상한(`429`)을 원자적으로 검사해 주문 폭주 시에도 정확히 상한까지만 허용합니다.
3. **데이터 영속성 (SQLite 미사용)**:
   - `postgres:16-alpine` 컨테이너와 Named Volume(`pgdata`)을 연결해 컨테이너 재시작(`docker compose down && docker compose up -d`) 후에도 메뉴 품절 상태와 당일 주문 내역이 그대로 유지됩니다.
4. **ELB · Auto Scaling · RDS 미적용 근거 (MVP 범위)**:
   - 단일 푸드트럭(메뉴 3~5종, 점심/저녁 피크 기준 수십~백여 건 주문) 운영 규모에서는 단일 EC2 + Docker Compose 구성이 비용(프리티어/최소 사양)과 구축 속도 면에서 가장 적합합니다.
   - 향후 대형 축제·다점포 프랜차이즈로 확장할 경우, **ALB(HTTPS) + EC2 Auto Scaling + Amazon RDS(PostgreSQL Multi-AZ)** 구조로 무중단 확장할 수 있습니다.
