# StudyCBT

Markdown으로 정리한 4지선다 문제 파일을 올려서 바로 풀어보고, 오답만 따로 다시 풀 수 있는 정적 웹앱입니다. 별도 빌드나 DB 없이 브라우저 `localStorage`만 사용합니다.

## 접속 및 실행

- **GitHub Pages**: https://vvjiwan.github.io/StudyCBT/

로컬에서 띄울 때는 ES Modules와 `fetch` 때문에 간단한 HTTP 서버가 필요합니다.

```bash
python3 -m http.server 8000
```

- 앱: `http://localhost:8000/`
- 파서 테스트: `http://localhost:8000/tests/parser.test.html`

업로드한 `.md` 파일과 풀이·오답 기록은 외부 서버로 전송되지 않고 현재 기기의 브라우저(`localStorage`)에만 저장됩니다. 기기 간 자동 동기화는 되지 않습니다.

## 기능

- `.md` 파일 드래그 앤 드롭 / 선택 업로드, 기본 샘플(`samples/sample.md`) 불러오기
- 제한 시간 타이머(선택), 합격 기준 점수 설정(기본 60점), 문항 순서 섞기
- 문항 이동 네비게이터, 검토 표시, 미응답 확인 후 제출
- 채점 결과(점수/합격 여부), 전체·오답 필터, 해설 보기
- 오답노트 및 응시 기록 `localStorage` 저장 (오답 재풀이에서 맞히면 자동 해소, JSON 백업·복원 지원)
- 다른 AI(ChatGPT·Gemini·Claude)에 바로 붙여넣을 수 있는 문제 생성 프롬프트 복사

## 단축키

- `1` ~ `4`: 선지 선택
- `←` / `→`: 이전 / 다음 문항 이동

## 지원하는 Markdown 형식

요약 메모가 같이 들어 있어도 번호 뒤에 선지가 2개 이상 붙은 블록만 문항으로 추출합니다. (코드 블록 안의 번호 목록이나 `### 1.1` 같은 절 번호는 무시)

### Frontmatter (선택)

```markdown
---
title: "정보처리기사 필기"
passScore: 60
timeLimit: 30
---
```

### 선지 표기

한 줄 나열, 줄바꿈 나열 모두 동작합니다.

- `① ② ③ ④`
- `1) 2) 3) 4)`
- `A. B. C. D.` / `A) B) C) D)`

### 정답·해설 표기

**1) 문서 하단 정답표**

```markdown
| 번호 | 정답 | 해설 |
| :---: | :---: | :--- |
| 1 | ② | 해설 내용 |
```

**2) 문항 바로 아래 인라인 작성**

```markdown
**1. 문제 내용**
① 보기1  ② 보기2  ③ 보기3  ④ 보기4
정답: ③
해설: 해설 내용
```

## 구조

```text
index.html
styles/main.css
src/
  app.js          # 화면 전환, 키보드 단축키
  parser.js       # Markdown 파서, 인라인 렌더러
  state.js        # 시험 상태, 타이머, 채점
  storage.js      # localStorage 저장/캐시
  ui/             # 홈, 풀이, 결과, 오답노트 뷰
samples/
  sample.md       # 기본 샘플 (5문항)
tests/
  parser.test.html
```
