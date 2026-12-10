# Unblock

[English version (README.md)](README.md)

**잠긴 과목마다 왜 못 듣는지 짚어주고, 가장 먼저 열어야 할 핵심 과목까지 찾아주는 선수과목 그래프**

라이브 데모: **https://myeongwooni.github.io/unblock-relate/**  
(별도 설치나 API 키, 회원가입 없이 브라우저 탭 안에서 Relate WASM으로 바로 실행됩니다)

![Unblock: CS410을 선택한 선수과목 지도](docs/screenshot-map.png)

Unblock은 가상 대학교 커리큘럼을 바탕으로 만든 수강 계획 데모입니다. 일반 수강신청 사이트에서는 알기 어려운 세 가지 질문에 바로 답해 줍니다.

1. **이 과목은 왜 신청할 수 없나요?**  
   단순히 "선수과목 미충족"이라고만 띄우는 대신, 실제로 부족한 요건 그룹과 그 아래 연결된 하위 과목들, 그리고 지금 당장 막고 있는 근본 원인 과목까지 한눈에 보여줍니다.
2. **어떤 과목 하나를 들으면 가장 많은 과목이 열리나요?**  
   그래프에 있는 모든 과목 쌍을 Cypher 쿼리 한 번으로 계산해서 영향력이 가장 큰 과목을 찾아줍니다.
3. **그럼 언제쯤 들을 수 있나요?**  
   선수과목은 이수 *순서*를 정하고, 개설 학기는 들을 수 있는 *시기*를 정합니다. Unblock은 학기별 개설 여부까지 반영해 막연한 "언젠가"가 아니라 "2028학년도 가을학기"처럼 구체적인 시점을 계산해 줍니다.

---

## 기획 배경과 유스케이스

대학 강의 편람에는 선수과목 조건이 대부분 긴 줄글로 적혀 있습니다(예: *"CS 310 또는 지도교수 승인, CS 320/340/370 중 1과목, 총 90학점 이상"*). 그런데 실제 수강신청 시스템에서는 이 복잡한 조건을 전부 *"선수과목 미충족"* 한 줄로 뭉뚱그려 버립니다. 결국 학생은 PDF 요람을 뒤져가며 4~5단계짜리 선수과목 사슬을 손으로 하나씩 따져봐야 합니다. 여기서 중요한 건 단순히 빠진 과목 목록이 아니라 **과목들이 어떻게 얽혀 있는지(의존 구조)**입니다.

- 아직 안 들은 과목 중 진짜 출발점이 되는 과목은 무엇인가?
- 이 과목 하나를 패스하면 다음 학기에 몇 개의 과목이 추가로 열리는가?
- `CS101 → CS102 → CS201 → CS310 → CS370 → CS410`처럼 6단계로 이어지는 과목에서, 지금 내 상태에서 어디부터 시작해야 가장 빠른가?
- 봄학기에만 열리는 과목이 가을학기에만 열리는 과목을 선수과목으로 요구한다면, 한 번 순서를 놓쳤을 때 1년을 그대로 날릴 수도 있습니다.

**누구에게 유용한가요?**
- **대학생**: 졸업까지 남은 학기 계획을 세우는 학생(데모 속 가상 학생 Alex Rivera는 컴퓨터공학 캡스톤 이수를 목표로 합니다)
- **지도교수 / 학사 조교**: 학생마다 수강 가능 여부와 선수과목 경로를 일일이 확인해 줘야 하는 분
- **학과 담당자**: 특정 과목의 개설 학기 배치가 졸업 경로를 과도하게 막고 있지는 않은지 점검하고 싶은 분

**핵심 그래프 관계 구조:**

| 관계 | 역할 및 의미 |
| --- | --- |
| `(:Course)-[:HAS_REQUIREMENT]->(:Requirement)-[:OPTION]->(:Course)` | 실제 수강 요건 모델입니다. 요건 그룹은 `ALL`(모두 충족), `ANY`(1개 이상), `N_OF`(N개 이상), 동시수강(`COREQ`), 최소 학점(`CREDITS`)을 지원하며, 단순 조회가 아니라 트리 순회로 정확히 판정합니다. |
| `(:Course)-[:PREREQ_OF]->(:Course)` | 요건 모델에서 파생된 직접 연결 엣지입니다(`tools/build-seed.mjs` 생성). 덕분에 "몇 단계 아래까지 막혀 있는지", "가장 짧은 선수 경로는 무엇인지"를 단일 관계 탐색 쿼리로 빠르게 찾을 수 있습니다. |
| `(:Course)-[:OFFERED_IN]->(:Term)` | 단순 자격 판정에 *실제 수강 가능 학기*를 결합합니다. 요건을 다 채웠더라도 해당 학기에 미개설이면 바로 구분해 줍니다. |
| `(:Student)-[:PASSED {score,term}]->(:Course)` / `[:ENROLLED_IN]` | 학생의 이수 성적 및 현재 수강 내역입니다. 모든 판정의 기준이 되며, What-if 시뮬레이션도 이 관계 위에 가상 데이터를 잠시 써서 계산합니다. |
| `(:Course)-[:TEACHES]->(:Concept)` | 개념 그래프입니다. 아직 못 들은 선수 경로 안에 어떤 핵심 개념들이 포함되어 있는지 보여줍니다. |
| `(:Program)-[:HAS_REQUIREMENT]->(:Requirement)` | 졸업 요건 진행률입니다. 과목 선수요건과 완전히 동일한 그룹 규칙으로 계산합니다. |

---

## Relate 활용 방식

- **저장 모드: 단일 파일 (`.rl`)** — `data/unblock.rl` (WAL·스냅샷·카탈로그가 하나의 `.rl` 파일에 담긴 형태)  
  `.rl` 파일 하나만 있으면 누구에게나 그대로 전달할 수 있습니다. `relate -d data/unblock.rl "MATCH (n) RETURN count(n)"`를 실행하거나 Node/Python 클라이언트에서 읽기 전용으로 열면, 웹 데모와 완전히 똑같은 그래프 데이터를 바로 확인할 수 있습니다.
- **이 모드를 선택한 이유:**  
  한 학생의 수강 계획 데이터는 규모가 작고(노드 232개, 관계 545개) 독립적이기 때문에, 무거운 DB 서버나 접속 설정 없이 저장소를 클론하자마자 바로 열어볼 수 있는 단일 파일 번들이 가장 적합했습니다. 브라우저 데모에서는 동일한 시드 스크립트를 **WebAssembly** 빌드(`@relate/relate-wasm`)로 **OPFS(`opfs://unblock`)** 영속 스토리지에 적재하며, 데이터셋 해시가 바뀌면 자동으로 다시 시딩합니다.
- **모델링 규모:** 과목 50개, 요건 그룹 52개, 선택지 엣지 118개, 학기 5개, 개설 엣지 149개, 개념 122개, 교육 엣지 135개, 전공 프로그램 1개, 학생 1명, 이수 엣지 8개, 수강 중 엣지 3개 (`npm run inspect`로 전체 확인 가능)

**적용된 Relate 주요 기능 (Cypher 25 기준):**
- **임베디드 인프로세스 실행**: 별도 백엔드 없이 브라우저 탭 내부 WASM 엔진에서 Cypher 쿼리가 직접 실행됩니다(`@relate/relate-wasm` 1.6.0을 `web/vendor/relate-wasm`에 포함해 빌드 도구·CDN 의존성 제거).
- **고급 Cypher 질의**: `EXISTS { ... }` 패턴 술어, `CASE` 기반 리스트 컴프리헨션, 가변 길이 경로(`[:PREREQ_OF*1..8]`), `shortestPath`, DB 내부에서 요건 그룹을 직접 계산하는 `collect`/`sum(CASE ...)` 집계, 유니크 제약 스키마 DDL.
- **트랜잭션 롤백**: What-if 시뮬레이션은 트랜잭션을 열어 `MERGE`로 가상 이수를 기록하고 판정 쿼리를 다시 돌린 뒤, 원래 데이터를 훼손하지 않도록 `ROLLBACK`으로 깔끔하게 되돌립니다.
- **영속성 및 읽기 전용 검증**: `tools/inspect.mjs`와 테스트 스위트는 저장소의 `data/unblock.rl`을 읽기 전용으로 열어 검증합니다.
- **단일 시드, 양쪽 엔진 일관성**: `data/seed.cypher` 하나로 Node 네이티브 스토어(`.rl`)와 브라우저 WASM 스토어를 모두 초기화해 두 환경의 결과가 어긋나지 않습니다.

예를 들어 아래 Cypher 쿼리 하나로 **전체 과목의 수강 가능 여부와 미충족 요건 그룹**을 한꺼번에 계산합니다:

```cypher
MATCH (s:Student {id: $sid}), (c:Course)
WHERE NOT EXISTS { MATCH (s)-[:PASSED]->(c) }
OPTIONAL MATCH (c)-[:HAS_REQUIREMENT]->(g)
OPTIONAL MATCH (g)-[:OPTION]->(o:Course)
OPTIONAL MATCH (s)-[p:PASSED]->(o)
OPTIONAL MATCH (s)-[e:ENROLLED_IN]->(o)
WITH s, c, g, collect(DISTINCT o.code) AS optionCodes, count(DISTINCT o) AS optionCount,
     sum(CASE WHEN p.score >= coalesce(g.minScore, 60) THEN 1 ELSE 0 END) AS met,
     sum(CASE WHEN p.score >= coalesce(g.minScore, 60) OR e IS NOT NULL THEN 1 ELSE 0 END) AS active
WITH s, c, collect({id: g.id, kind: g.kind, min: g.min, minScore: g.minScore,
                    options: optionCodes, optionCount: optionCount, met: met, active: active}) AS allGroups
WITH s, c, [x IN allGroups WHERE x.id IS NOT NULL] AS groups
RETURN c.code AS code, groups,
       all(x IN groups WHERE CASE x.kind
             WHEN 'ALL' THEN x.met = x.optionCount
             WHEN 'ANY' THEN x.met >= 1
             WHEN 'N_OF' THEN x.met >= x.min
             WHEN 'COREQ' THEN x.active >= 1
             WHEN 'CREDITS' THEN $credits >= x.min
             ELSE true END) AS ready
ORDER BY code
```

이 쿼리를 포함한 8개 핵심 쿼리는 `web/js/queries.js`에 정의되어 있으며, 데모 페이지 하단의 Cypher 콘솔에서 직접 수정해 실행해 볼 수 있습니다.

---

## 설치 및 실행 방법

**Node.js 20 이상**과 npm만 있으면 됩니다. 별도의 DB 서버, Python, API 키는 필요하지 않습니다.

```bash
git clone https://github.com/myeongwooni/unblock-relate.git
cd unblock-relate
npm ci

# 1. 서버 없이 저장소 안의 영속 그래프(.rl)를 읽기 전용으로 바로 확인합니다.
npm run inspect

# 2. 실제 Relate 엔진 대상 테스트 31개를 실행합니다.
npm test

# 3. 로컬 웹 서버로 데모를 실행합니다.
npm run serve          # http://localhost:8080
```

GitHub Pages 라이브 데모에서도 동일한 `web/` 앱을 바로 실행할 수 있습니다:  
**https://myeongwooni.github.io/unblock-relate/**

원본 데이터(`data/curriculum.json`)에서 시드와 `.rl` 스토어를 처음부터 다시 생성하려면:
```bash
npm run build     # seed.cypher -> data/unblock.rl -> web/data/*
```

### 5단계 데모 체험 가이드
1. 오른쪽 아래 빨간 노드 **`CS410`** 을 클릭해 보세요. 우측 패널에 *Locked* 상태와 함께 부족한 2개의 요건 그룹(`CS310·CS330 모두 필요`, `CS320/340/370 중 1과목 필요`)이 표시됩니다.
2. **"What is actually in the way"** 항목을 보면 상위 과목 전체가 아니라, 지금 당장 들을 수 있는 출발 과목(`CS201 수강 중`, `ENGL210`, `MATH171`)만 콕 집어 줍니다.
3. **"Simulate a pass"** 를 누르면(후보는 영향도 순으로 정렬되어 `CS201 · opens 4`가 기본값) 가상 패스 시 몇 개 과목이 열리는지, `CS410`까지 도달하는지 즉시 보여준 뒤 트랜잭션을 롤백합니다.
4. **"Earliest feasible term"** 에서 학기당 12학점 제한과 개설 학기를 반영해 `2027 봄 → … → 2028 가을 CS410` 수강 계획을 확인해 보세요.
5. 상단 **학기 선택을 `Spring 2027`로 바꾸면** 선수 요건은 충족했지만 그 학기에 개설되지 않는 과목(`ART120`)이 주황색으로 바뀝니다. 하단 Cypher 콘솔에서 *"Which single course unlocks the most doors"* 예제도 실행해 보세요.

---

## 저장소 데이터 구조

| 경로 | 설명 |
| --- | --- |
| **`data/unblock.rl`** | **영속 Relate 스토어 파일.** `tools/build-store.mjs`로 생성한 단일 `.rl` 번들로 저장소에 포함되어 있습니다(노드 232개, 관계 545개). |
| `data/seed.cypher` | `.rl` 스토어를 생성하는 멱등 Cypher 시드 스크립트(795줄). 텍스트로도 그래프 구조를 읽을 수 있습니다. |
| `data/curriculum.json` | 가상 대학 커리큘럼, 수강 요건, 학기 개설 정보, 데모 학생 이수 내역 원본 데이터. |
| `web/data/seed.cypher`, `web/data/meta.json` | 브라우저 데모가 읽는 시드 파일과 버전 해시 파일. |
| `web/vendor/relate-wasm/` | `@relate/relate-wasm` 1.6.0 (Apache-2.0) 로컬 벤더링 파일. |
| `docs/screenshot-*.png` | 라이브 데모 실제 실행 화면 스크린샷. |

브라우저에서는 `opfs://unblock` 경로에 영속 저장되며, 시크릿 모드 등 OPFS를 지원하지 않는 환경에서는 자동으로 인메모리 스토어로 전환해 동작합니다.

---

## 테스트

```bash
npm test    # node --test tests/*.test.mjs
```

실제 `@relate/relate` 네이티브 엔진 및 WASM 엔진을 대상으로 31개 테스트가 모두 통과합니다.
- `tests/seed.test.mjs`: 시드 파싱, 노드/관계 수 일치, 멱등성, `.rl` 파일 읽기 전용 검증
- `tests/rules.test.mjs`: 과목 판정 규칙, 캡스톤 차단 그룹, 학점 하한, 4홉 차단 탐색, 영향도 1위(`CS201`, +4과목), 개설 학기 기반 계획 검증
- `tests/transactions.test.mjs`: 트랜잭션 내 가상 이수 및 롤백 원복, 커밋 영속성, 실패 쿼리 격리 검증
- `tests/ui.test.mjs`: jsdom 환경에서 실제 WASM 엔진을 연결해 `web/index.html` 렌더링, 학기 변경, 콘솔 출력, What-if 왕복 검증

---

## AI 활용 고지

본 프로젝트는 Relate by Neo4j Hackathon 기간(2026-11-11 ~ 2026-12-12) 동안 **AI 코딩 어시스턴트(Pickle)**의 도움을 받아 제작했습니다. 어시스턴트가 가상 커리큘럼 데이터셋, Cypher 쿼리, UI 및 테스트 코드 초안을 작성했고, 작성자가 전체 설계를 주도하며 모든 실행 명령과 결과를 직접 검토·검증했습니다. 타 프로젝트의 코드를 복제하지 않았으며, 외부 라이브러리는 `@relate/relate`, `@relate/relate-wasm`(Apache-2.0) 및 테스트용 `jsdom`(MIT)만 사용했습니다. "Northgate University"와 학생 정보는 모두 가상의 데이터입니다.

---

## 한계 및 참고 사항

- **그리디 학기 계획기**: "Earliest feasible term"은 전역 최적화가 아닌 학기별 순차 그리디 시뮬레이션(학기당 최대 12학점 가정)을 사용합니다.
- **정원 미반영**: 개설 학기 여부만 모델링하며 수강 정원 마감은 포함하지 않습니다.
- **브라우저 저장소 범위**: OPFS 데이터는 각 사용자의 브라우저에 로컬로 저장됩니다. 저장소의 기준 원본은 `data/unblock.rl`입니다.

## 라이선스

MIT License ([`LICENSE`](LICENSE)). Relate 엔진은 Apache-2.0 라이선스(© Neo4j, Inc.)를 따릅니다.
