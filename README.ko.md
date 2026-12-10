# Unblock

[English version (README.md)](README.md)

**잠긴 과목마다 그 이유를 설명하고, 그 문을 여는 단 한 과목을 찾아주는 선수과목 그래프.**

라이브 데모: **https://myeongwooni.github.io/unblock-relate/** (설치·API 키·계정 불필요 — Relate가 WebAssembly로 브라우저 탭 안에서 실행됩니다)

<!-- 제출 전: 저장소에 커밋한 스크린샷으로 교체 -->
![Unblock: CS410을 선택한 선수과목 지도](docs/screenshot-map.png)

Unblock은 가상의 대학을 대상으로 만든 학사 계획 데모입니다. 과목 안내문이 답하지 못하는 세 가지 질문에 답합니다.

1. **이 과목은 왜 잠겨 있나?** "선수과목 미충족"이 아니라, 실제로 충족되지 않은 요구조건 그룹, 그 아래에 깔린 과목들, 그리고 진짜 원인이 되는 가장 깊은 과목까지 보여줍니다.
2. **어떤 과목 하나를 들으면 가장 많은 문이 열리나?** 그래프의 모든 (과목, 과목) 쌍을 대상으로 Cypher 한 문장으로 계산합니다.
3. **그럼 언제 들을 수 있나?** 선수과목은 *순서*를 정하고, 개설 학기는 *시점*을 정합니다. Unblock은 학기 단위로 계획해 "언젠가"가 아니라 "2028학년도 가을"이라고 답합니다.

---

## 유스케이스

대학 과목 안내문은 선수과목을 산문으로 적습니다("CS 310 또는 지도교수 승인, CS 320/340/370 중 1과목, 90학점"). 수강신청 시스템은 그 모든 조건을 *선수과목 미충족* 한 줄로 뭉갭니다. 그러면 학생은 다섯 단계짜리 사슬을 PDF를 보며 손으로 재구성해야 합니다. 중요한 것은 빠진 과목의 목록이 아니라 **의존 관계의 모양**입니다.

- 빠진 과목 중 *진짜* 원인은 무엇이고, 어디까지가 그 결과일까?
- 이 과목 하나를 패스하면 문이 몇 개나 열릴까?
- `CS101 → CS102 → CS201 → CS310 → CS370 → CS410` 사슬은 여섯 단계입니다. 어디서 시작하고, 각 고리는 어느 학기에 열릴까?
- 봄 학기에만 개설되는 과목이 가을 학기에만 개설되는 과목을 요구한다면, 학생은 아무 안내 없이 1년을 잃습니다.

**누가 좋아지나:** 학기를 계획하는 학생(데모의 인물 알렉스 리베라는 CS 캡스톤을 목표로 합니다), 이런 질문을 학생마다 손으로 답해 주는 지도교수, 그리고 어떤 개설 학기 조합이 프로그램을 사실상 도달 불가능하게 만드는지 보고 싶은 학과 시간표 담당자.

**답을 만드는 관계들:**

| 관계 | 왜 중요한가 |
| --- | --- |
| `(:Course)-[:HAS_REQUIREMENT]->(:Requirement)-[:OPTION]->(:Course)` | 규정 그 자체. 요구조건 그룹은 `ALL`, `ANY`, `N_OF`, 동시수강, 학점 하한으로 이루어집니다. 정확한 판정은 평면 조회가 아니라 이 트리의 순회입니다. |
| `(:Course)-[:PREREQ_OF]->(:Course)` | 규정에서 파생한 투영(projection)으로, `tools/build-seed.mjs`가 만듭니다. "이 문이 얼마나 깊은가", "가장 짧은 사슬은 무엇인가"가 단일 관계 타입 경로 질의가 됩니다. |
| `(:Course)-[:OFFERED_IN]->(:Term)` | 수강 자격 답변을 *날짜*로 바꿉니다. 자격이 완벽해도 이번 학기에 개설되지 않을 수 있습니다. |
| `(:Student)-[:PASSED {score,term}]->(:Course)` / `[:ENROLLED_IN]` | 성적표. 모든 판정이 이 관계를 기준으로 계산되고, what-if 패널은 가정을 같은 관계에 씁니다. |
| `(:Course)-[:TEACHES]->(:Concept)` | 두 번째 그래프: 아직 채우지 못한 경로 위에 어떤 개념이 있고, 어떤 과목이 그것을 가르치는지. |
| `(:Program)-[:HAS_REQUIREMENT]->(:Requirement)` | 학위 진척도. 과목 선수과목과 완전히 같은 그룹 의미론을 씁니다. |

## Relate를 어떻게 쓰는가

- **모드: 단일 파일** — `data/unblock.rl` (WAL·스냅샷·카탈로그가 한 파일에 들어 있는 `.rl` 번들). `.rl` 파일은 누군가에게 건넬 수 있는 물건입니다. `relate -d data/unblock.rl "MATCH (n) RETURN count(n)"` 하거나 Node/Python 클라이언트로 읽기 전용으로 열면, 데모가 보여주는 바로 그 그래프를 보게 됩니다.
- **왜 이 모드인가:** 이 그래프는 *하나의* 애플리케이션(한 학생의 계획)에 속하고, 작고(노드 232개, 관계 545개), 버릴 수 있고 옮길 수 있어야 합니다. 저장소를 클론하면 데이터가 거기 있고, 서버도 가입도 접속 문자열도 필요 없습니다. 브라우저에서는 같은 시드가 공개된 **WebAssembly** 빌드로 **OPFS** 영속 스토어(`opfs://unblock`)에 들어가고, 데이터셋 버전 해시가 바뀌면 스스로 다시 시딩합니다.
- **그래프가 모델링하는 것:** 과목 50개, 요구조건 그룹 52개, 선택지 엣지 118개, 학기 5개, 개설 엣지 149개, 개념 122개, 교육 엣지 135개, 프로그램 1개, 학생 1명, 이수 엣지 8개, 수강 중 엣지 3개. `npm run inspect`가 전부 출력합니다.

사용한 Relate 기능(모두 현재 Cypher 25 방언):

- **임베디드, 프로세스 내 실행**: 규정 질의가 페이지 안, WASM 빌드에서 돕니다 — `@relate/relate-wasm` 1.6.0을 `web/vendor/relate-wasm`에 벤더링해 빌드 단계도 CDN 의존도 없습니다.
- **Cypher**: 패턴 술어(`EXISTS { … }`), `CASE`가 들어간 리스트 컴프리헨션, 수량화 경로(`[:PREREQ_OF*1..8]`), `shortestPath`, 요구조건 그룹을 **데이터베이스 안에서** 평가하는 `collect`/`sum(CASE …)` 집계, `MERGE`, 그리고 스키마 DDL(`Course.code`, `Requirement.id`, `Term.id`, `Concept.name`, `Program.code` 유니크 제약).
- **트랜잭션**: what-if 패널은 트랜잭션을 열고, `MERGE`로 가정 이수를 쓰고, 같은 준비도 문장을 다시 실행한 뒤 롤백합니다 — 원하면 커밋도 합니다.
- **영속성과 읽기 전용 열기**: `data/unblock.rl`은 `tools/inspect.mjs`와 테스트가 읽기 전용으로 엽니다. 테스트는 커밋한 쓰기가 닫고 다시 열어도 남는지 증명합니다.
- **하나의 그래프, 두 개의 엔진**: 같은 `data/seed.cypher`가 `.rl` 스토어(Node 클라이언트)와 브라우저 스토어(WASM)를 모두 시딩하므로 데모와 저장소가 어긋날 수 없습니다 — 어긋나면 `tests/seed.test.mjs`가 실패합니다.

규정 전체를 JavaScript로 다시 구현하지 않고 Cypher로 평가합니다. 대표 문장은 **모든** 과목의 판정을 한 번에 돌려줍니다.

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

`web/js/queries.js`에 이 문장과 나머지 일곱 문장이 있고, 페이지 하단의 Cypher 콘솔은 같은 텍스트를 편집해 실행합니다.

## 설치와 실행

필요한 것: **Node.js 20 이상**과 npm. 그게 전부입니다 — 데이터베이스 서버도, Python도, API 키도 없습니다.

```bash
git clone https://github.com/myeongwooni/unblock-relate.git
cd unblock-relate
npm ci

# 1. 심사위원이 보는 방식 그대로 그래프를 봅니다: 읽기 전용, 서버 없음.
npm run inspect
#    store       data/unblock.rl (read-only)
#    nodes       Course=50 Concept=122 Requirement=52 Term=5 ...
#    student     Alex Rivera · BSc Computer Science · 27/120 credits
#    open now    CS201 CS230 ENGL210 MATH171 MATH251 PHYS102 STAT210 ...
#    CS410       21 prerequisite paths, deepest 4 hops

# 2. 테스트를 돌립니다 (실제 엔진 대상 30개).
npm test

# 3. 데모를 로컬에서 엽니다.
npm run serve          # http://localhost:8080
```

호스팅 데모는 GitHub Pages가 게시하는 같은 `web/` 디렉터리입니다:
**https://myeongwooni.github.io/unblock-relate/**

작성한 데이터셋(`data/curriculum.json`)에서 전부 다시 만듭니다.

```bash
npm run build     # seed.cypher -> data/unblock.rl -> web/data/*
```

**다섯 번의 클릭으로 보는 데모:**

1. **`CS410`을 클릭합니다**(오른쪽 아래 빨간 노드). 오른쪽 패널이 *Locked*라고 말하고, 충족되지 않은 요구조건 그룹 두 개를 보여줍니다 — `All 2 of CS310, CS330`, `One of CS320/CS340/CS370`.
2. **"What is actually in the way"** 는 그 위의 미충족 과목 열 개가 아니라, 지금 실제로 시작할 수 있는 과목(CS201 수강 중, ENGL210, MATH171)을 보여줍니다.
3. `CS330`에 **"Simulate a pass"** 를 누릅니다. 문이 몇 개 열리는지, 그러면 CS410이 뚫리는지 답하고, 트랜잭션을 롤백했다고 알려줍니다.
4. **"Earliest feasible term"** 이 학기를 계획합니다: 2027 봄 CS310/CS210/CS220 → … → 2028 가을 CS410.
5. **학기 선택을 Spring 2027로 바꾸면** 자격은 되지만 개설되지 않는 과목(`ART120`)이 호박색이 됩니다. 그다음 하단 Cypher 콘솔에서 *"Which single course unlocks the most doors"* 를 실행해 보세요.

## 데이터가 있는 곳

| 경로 | 무엇인가 |
| --- | --- |
| **`data/unblock.rl`** | **영속 Relate 스토어.** `tools/build-store.mjs`가 만든 단일 파일 `.rl` 번들로 저장소에 커밋되어 있습니다. 노드 232개, 관계 545개. 읽기 전용으로 열기: `npm run inspect`, 또는 `relate -d data/unblock.rl "MATCH (p:Course)-[:PREREQ_OF*1..3]->() RETURN count(p)"`. |
| `data/seed.cypher` | 스토어를 만드는, 생성된 멱등 시드 스크립트(795개 문장). 그래프를 텍스트로 읽을 수 있도록 커밋했습니다. |
| `data/curriculum.json` | 작성한 데이터셋: 가상 대학의 과목 목록, 요구조건 규정, 학기, 한 학생의 성적표. |
| `web/data/seed.cypher`, `web/data/meta.json` | 브라우저가 읽는 것. `meta.json`은 데이터셋 버전 해시를 담고, 오래된 해시를 가진 브라우저 스토어는 스스로 다시 시딩합니다. |
| `web/vendor/relate-wasm/` | `@relate/relate-wasm` 1.6.0 벤더링(Apache-2.0). 번들러도 CDN도 필요 없습니다. |
| `docs/screenshot-*.png` | 실제로 동작하는 데모의 스크린샷. |

브라우저 자체의 스토어는 `opfs://unblock`(OPFS, 브라우저별 영속)입니다. 헤더의 스토어 칩을 누르면 다시 시딩합니다. OPFS를 쓸 수 없는 환경(일부 시크릿 창)에서는 `web/data/seed.cypher`로 시딩한 인메모리 스토어로 떨어지고, 헤더가 그 사실을 알려줍니다.

## 동작 방식

| 문장 | 답하는 질문 | 기법 |
| --- | --- | --- |
| `READINESS` | 이 과목을 들을 수 있나, 어느 그룹이 실패하나? | 그룹별 `sum(CASE …)`, 판정은 `all(CASE …)` |
| `BLOCKER_PATHS` | 이 잠긴 과목 아래에 무엇이 있나? | `[:PREREQ_OF*1..8]` + 성적표에 대한 패턴 술어 |
| `SHORTEST_CHAINS` | 이미 이수한 과목에서 오는 가장 짧은 사슬은? | 파생 엣지 위의 `shortestPath()` |
| `IMPACT` | 어떤 과목 하나가 가장 많은 문을 여나? | 모든 `(x, y)` 쌍에 대해, x가 있을 때와 없을 때의 그룹 산술 |
| `CONCEPT_PATH` | 이 경로에서 내가 배운 적 없는 개념은? | `(:Course)<-[:PREREQ_OF*0..8]-(:Course)-[:TEACHES]->(:Concept)` |
| `DEGREE` | 프로그램을 그룹별로 얼마나 채웠나? | `(:Program)-[:HAS_REQUIREMENT]->(:Requirement)` 집계 |
| `SIM_PASS` | 이 과목을 패스하면? | 명시적 트랜잭션 안에서 `MERGE` 후 `ROLLBACK` |
| `CATALOGUE`, `EDGES`, `TERMS`, … | 지도 자체 | 과목·학기·엣지 데이터 투영 |

UI는 평범한 ES 모듈입니다 — 프레임워크도 빌드 단계도 없습니다: `web/js/app.js`(패널), `graph.js`(과목 단계별 열 + 바리센터 정렬의 결정론적 계층 레이아웃), `queries.js`(문장 + 규정 산술), `engine.js`/`db.worker.js`(Relate 워커).

**정직하게 밝히는 두 가지 설계 메모.**

1. *학기 계획은 휴리스틱입니다.* "Earliest feasible term"은 앞으로 나아가는 그리디 시뮬레이션으로, 매 학기 경로 위의 들을 수 있는 과목을 12학점까지 담고 모두 패스한다고 가정합니다. 최적화기가 아니며, UI에도 "greedy"라고 적혀 있습니다.
2. *브라우저가 `data/unblock.rl`을 여는 대신 Cypher로 시딩하는 이유.* 공개된 `@relate/relate-wasm` 1.6.0에는 번들 바이트 진입점(`RelateDb.openBundle`)이 없습니다. 그래서 페이지는 커밋된 시드를 OPFS 스토어에 재생합니다. 번들 자체는 실제이고, `npm run inspect`와 테스트가 여는 대상입니다. 어느 쪽이든 그래프는 동일하며, `tests/seed.test.mjs`가 둘을 비교합니다.

## 테스트

```bash
npm test    # node --test tests/*.test.mjs
```

30개 테스트, 모두 실제 엔진 대상(`@relate/relate` 네이티브 모듈, 페이지는 WASM 빌드):

- `tests/seed.test.mjs` — 시드가 파싱되고, 노드 232개·관계 545개를 만들고, 멱등이며, **커밋된 `.rl` 스토어와 일치**합니다. 스토어는 읽기 전용으로 열리고 쓰기를 거부합니다.
- `tests/rules.test.mjs` — 판정: 모든 그룹이 충족되고 그 학기에 개설될 때만 `open`; 캡스톤은 정확히 두 그룹에서 막힘; 학점 하한 과목은 학점에서 막힘; 가정 이수는 해당 그룹만 충족; 차단 탐색은 네 단계 깊이까지 도달; 영향도 1위는 CS201(+4과목); 계획은 2028 가을에 CS410에 도달하고 봄/가을 개설 제약을 지킴.
- `tests/transactions.test.mjs` — 가정 이수는 트랜잭션 안에서만 답을 바꾸고 롤백하면 사라짐; 커밋한 이수는 닫고 다시 열어도 남음; 실패한 문장은 스토어를 건드리지 않음; 콘솔 예제가 모두 실행됨.
- `tests/ui.test.mjs` — jsdom에서 `web/index.html`을 실제 WASM 엔진을 물린 워커 심으로 렌더링: 노드 50개·엣지 78개, 판정 패널 채워짐, 학기 선택에 따라 판정 변화, 콘솔 42행 출력, what-if 왕복.

`tools/wasm-check.mjs`(`node tools/wasm-check.mjs`)는 브라우저 엔진 경로를 Node에서 실행합니다 — 같은 시드를 한 트랜잭션으로 넣고 문장 14개를 모두 돌립니다. Node 클라이언트와 브라우저 빌드의 차이가 페이지보다 먼저 드러납니다.

CI: `.github/workflows/ci.yml`은 이 저장소의 `docs/github-workflows/ci.yml`에 있습니다. push에 쓰인 GitHub 연결이 워크플로 파일을 만들 수 없었기 때문입니다. 켜려면 `.github/workflows/ci.yml`로 복사하세요(Ubuntu·Node 22에서 `npm ci`, 전체 재빌드, `npm run inspect`, `npm test`를 실행합니다). 같은 명령을 위 순서대로 로컬에서 실행할 수 있습니다.

## AI 사용 고지

이 프로젝트는 Relate by Neo4j 해커톤 기간(2026-11-11 ~ 2026-12-12)에 **AI 코딩 어시스턴트**(Pickle, Claude 구동)와 함께 만들었습니다. 어시스턴트가 커리큘럼 데이터셋, Cypher 문장, UI, 테스트 스위트 초안을 작성하고, 작성자가 설계를 정하고 모든 명령을 직접 실행하며 결과를 검토했습니다. 다른 프로젝트의 코드를 복사하지 않았습니다. 서드파티 코드는 `@relate/relate`·`@relate/relate-wasm`(Apache-2.0, 벤더링)과 `jsdom`(MIT, 테스트 전용)뿐입니다. 데이터셋은 가상입니다: "Northgate University"와 그 과목 목록은 실재하지 않으며 실제 학생 데이터를 쓰지 않습니다. 모든 코드는 MIT 라이선스(`LICENSE`)입니다.

## 한계

- 가상의 과목 목록과 데모 학생 한 명. 규칙 엔진은 일반적이지만 데이터는 그렇지 않습니다.
- 학기 계획기는 그리디하며(위 참고), 스토어에 있는 다섯 학기만 압니다.
- 정원은 모델링하지 않습니다. 개설된 과목은 자리가 있다고 가정합니다.
- 브라우저 스토어는 브라우저별입니다. 공유되지 않고, 사이트 데이터를 지우면 사라집니다 — 저장소의 `data/unblock.rl`이 원본입니다.

## 라이선스

MIT — [`LICENSE`](LICENSE) 참고. Relate 자체는 Apache-2.0, © Neo4j, Inc.
