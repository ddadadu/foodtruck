# foodtruck — 푸드트럭 통합 운영 서비스 (MVP)

현장 POS 주문과 손님 모바일 웹 주문을 하나의 통합 주문번호로 관리하고, 실시간 품절 처리·조리 상태 안내·영업 종료 후 일일 마감 내역까지 지원하는 푸드트럭 통합 운영 웹 서비스입니다.

---

## 1. 배포 접속 URL (산출물)

- **손님 화면 (메뉴 · 웹 주문 · 실시간 현황판 · 닉네임 기반 상태 조회 · 접수중 취소)**: http://3.25.132.60/
- **운영자 화면 (ID/PW 로그인 · 통합 주문 대기열 · 대기 경과 시간 · 현장 POS · 메뉴 CRUD/품절 · 마감 내역)**: http://3.25.132.60/admin
- **API 헬스체크 / Swagger 문서**: http://3.25.132.60/api/health, http://3.25.132.60/api/docs

> 배포 환경: **AWS EC2 (`t3.micro`, `ap-southeast-2` 시드니, Ubuntu 26.04.1 LTS, 1GB Swap)**  
> 로컬 Docker 환경에서 80번 포트로 실행한 경우 `http://localhost/`, `http://localhost/admin` 으로 접속합니다.

---

## 2. 구현된 필수 기능

| 요구사항 | 구현 내용 |
|---|---|
| **1) 메뉴 표시와 품절·메뉴 관리** | 기본 메뉴 5종 제공. 운영자가 `/admin`에서 메뉴 추가·수정·삭제(기존 주문 이력 보존) 및 품절 전환 가능. 품절 시 손님 화면 비활성화 및 백엔드 `409 Conflict` 차단 |
| **2) 두 경로의 주문 접수** | 손님 웹(`WEB`)과 운영자 현장 POS(`ONSITE`) 모두 당일(KST) 기준 통합 순번(`#1, #2, #3...`) 부여. 결제 위젯 연동 없이 결제수단(카드/계좌이체/현장결제) 흐름만 제공 |
| **3) 운영자 주문 관리** | 웹/현장 주문을 단일 대기열에서 **현장 우선 + 10분 이상 대기 웹 주문 자동 승격 / 접수순(FIFO) 전환**, **대기 경과 시간**, **웹 주문 수동 일시중지 스위치 및 동시 미완료 상한(WIP) 설정**으로 제어하고 `접수 → 조리중 → 완료` 전환 |
| **4) 손님 상태 조회 및 취소** | 상단 **실시간 현황판(대기 팀·예상 대기시간·조리중·완료 번호)** 제공 및 폭주/일시중지 시 웹 주문 제한 안내. **주문번호 + 닉네임** 일치 시에만 상세 상태 조회(타인 조회 방지), `접수` 상태에서는 손님 직접 취소 가능(`조리중` 이후 취소 불가) |
| **5) 영업 종료 후 내역 조회** | 날짜별 총 주문 건수, 경로별/결제수단별/최종상태별 건수, 총 매출액(취소 제외) 및 전체 주문 내역 조회·CSV 다운로드 |
| **6) 데이터 영속성 (SQLite 미사용)** | **PostgreSQL 16** 컨테이너 + Docker Named Volume(`pgdata`) 저장으로 컨테이너/서버 재시작 시에도 메뉴 품절 상태와 주문 데이터 유지 |

---

## 3. 시스템 구성도 & 기술 스택

자세한 Mermaid 다이어그램, ER 다이어그램 및 확장 근거는 [docs/architecture.md](./docs/architecture.md)에서 한눈에 확인할 수 있습니다.

- **요청 경로**: `브라우저 → AWS EC2 (:80) → frontend (Nginx + React SPA) → /api/* → backend (FastAPI :8000) → db (PostgreSQL 16 :5432) → pgdata (EBS)`
- **Frontend**: React 18, TypeScript, Vite, Tailwind CSS, Nginx 1.27
- **Backend**: Python 3.12, FastAPI, SQLAlchemy 2.0, `psycopg[binary]`, Uvicorn
- **Database**: PostgreSQL 16 (`postgres:16-alpine`) — SQLite 미사용
- **Infra**: Docker Compose (3 컨테이너: `frontend`, `backend`, `db`), AWS EC2 (`t3.micro`, `ap-southeast-2`, Ubuntu 26.04.1 LTS)

---

## 4. 로컬 실행 방법

### 사전 준비
- Docker & Docker Compose v2

### 실행 명령어
```bash
cd foodtruck
cp .env.example .env
docker compose up -d --build
```

- 로컬 80번 포트가 이미 사용 중이면 `.env` 파일에서 `APP_PORT=8080` 으로 변경한 뒤 `docker compose up -d --build` 를 실행하세요 (`http://localhost:8080/`).
- **기본 운영자 계정** (`.env`에서 변경 가능):
  - 아이디: `admin`
  - 비밀번호: `foodtruck1234`

### 동작 확인
```bash
docker compose ps
curl http://localhost/api/health
```

---

## 5. AWS EC2 배포 가이드 (Ubuntu 24.04 LTS)

### 1) EC2 인스턴스 및 보안 그룹 설정
- **AMI**: Ubuntu Server 24.04 LTS
- **인스턴스 유형**: `t3.small` 권장 (`t2.micro` / `t3.micro` 1GB RAM 환경에서는 아래 스왑 설정 권장)
- **AWS Security Group 인바운드 규칙**:
  - `HTTP (TCP 80)`: `0.0.0.0/0` (손님/운영자 웹 접속)
  - `SSH (TCP 22)`: `내 IP` (서버 관리용)
  - DB(`5432`)와 Backend(`8000`) 포트는 외부에 열지 않습니다.

### 2) EC2 서버 Docker 설치 (Ubuntu 24.04)
```bash
sudo apt-get update
sudo apt-get install -y ca-certificates curl git
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc

echo \
  "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu \
  $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | \
  sudo tee /etc/apt/sources.list.d/docker.list > /dev/null

sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo usermod -aG docker $USER
newgrp docker
```

### 3) (1GB RAM 프리티어 인스턴스용 선택) 2GB 스왑 파일 생성
```bash
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

### 4) 프로젝트 배포 및 실행
```bash
git clone https://github.com/ddadadu/foodtruck.git
cd foodtruck
cp .env.example .env
# 운영 비밀번호/시크릿 변경 권장
nano .env
```
`.env`에서 운영용 값을 설정합니다:
```env
APP_PORT=80
POSTGRES_DB=foodtruck
POSTGRES_USER=foodtruck
POSTGRES_PASSWORD=강력한_DB_비밀번호
ADMIN_USERNAME=admin
ADMIN_PASSWORD=운영자_비밀번호
AUTH_SECRET=충분히_긴_무작위_시크릿키
TOKEN_EXPIRE_HOURS=24
```
컨테이너 빌드 및 실행:
```bash
docker compose up -d --build
docker compose ps
```

### 5) 배포 후 점검 체크리스트 (실서버 `3.25.132.60` 검증 완료)
1. `http://3.25.132.60/` 접속 → 메뉴 5종, 실시간 현황판 및 주문·상태 조회 확인
2. `http://3.25.132.60/admin` 접속 → 운영자 로그인, 메뉴 추가/수정/삭제/품절 및 대기 경과 시간 확인
3. 품절 처리 후 손님 화면에서 주문 불가(`409`) 확인
4. 손님 웹 주문 + 운영자 현장 주문 접수 후 통합 주문번호 순차 발급, 닉네임 타인 조회 차단(`404`), 접수 상태 취소(`200`) 및 조리중 취소 차단(`409`) 확인
5. EC2에서 `docker compose down && docker compose up -d` 재시작 후 주문/품절 데이터 유지 확인
