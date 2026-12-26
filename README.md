# GLOBAL WIRE — 실시간 국제 · 경제 뉴스

GitHub Pages에서 바로 확인할 수 있는 간결한 **국제 · 경제 실시간 뉴스 브리핑** 웹페이지입니다.

- **라이브 웹페이지**: https://jaycepronim.github.io/simpletestproject/

## 주요 기능

- **실시간 뉴스 집계**: Google 뉴스(한국어 국제·경제), BBC World, CNBC Economy 공개 RSS 피드를 수집합니다.
- **이중 갱신 구조**:
  - GitHub Actions([`update-news.yml`](.github/workflows/update-news.yml))가 **30분마다** [`data/news.json`](data/news.json)을 자동 갱신해 초기 로딩 속도와 안정성을 보장합니다.
  - 상단 **`실시간 갱신`** 버튼 또는 **자동 갱신(5분/10분)** 설정으로 브라우저에서 즉시 최신 RSS 피드를 받아옵니다.
- **필터 및 검색**: 카테고리(`전체` / `국제` / `경제`), 언어(`전체` / `한국어` / `EN`), 키워드 검색 지원

## 구성 파일

- `index.html` — 페이지 구조 및 시맨틱 마크업
- `styles.css` — 에디토리얼 레이아웃 및 반응형 스타일
- `app.js` — 뉴스 피드 조회, 중복 제거, 필터·검색 렌더링 로직
- `scripts/fetch_news.py` — 표준 라이브러리 기반 RSS 수집 스크립트
- `.github/workflows/update-news.yml` — 주기적 뉴스 스냅샷 자동 업데이트 워크플로우

> 각 기사의 저작권은 원 언론사에 있습니다.
