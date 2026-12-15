---
name: openapi-types
description: OpenAPI 3.0/3.1 (스웨거) JSON 스키마를 TypeScript 타입 파일로 변환한다. 같은 입력이면 항상 같은 출력이 나오는 결정적 스크립트(gen.mjs, npm 의존성 없음)를 실행하고 tsc로 검증한다. "스웨거로 타입 만들어 줘", "openapi.json에서 API 타입 생성", "openapi-typescript 대신" 같은 요청에 쓴다.
---

# openapi-types

OpenAPI 스키마를 TypeScript 타입으로 바꾸는 일은 **이 디렉터리의 `gen.mjs`(와 `lib/`)가 한다.** 에이전트는 스크립트를 실행하고, 결과를 검증하고, 스크립트가 처리하지 못하는 패턴이 나오면 스크립트를 고친다.

이 스킬은 Agent Skills 형식(`SKILL.md` + 스크립트)이라 Claude Code와 Codex가 같은 파일을 읽는다. 그래서 절차는 특정 에이전트의 도구 이름이나 명령에 기대지 않고, 셸에서 `node`와 `npx`를 실행하는 것만으로 이루어진다.

## 원칙

- 타입 파일을 직접 쓰거나 생성된 파일을 손으로 고치지 않는다. 같은 소스에서 매번 같은 결과가 나와야 하는데, 손으로 쓴 결과는 그 보장을 깬다. 출력이 틀렸으면 스크립트를 고친다.
- npm 패키지를 설치하지 않는다. 스크립트는 Node 내장 모듈만 쓴다(Node 20 이상).
- 아래에서 `<SKILL_DIR>`은 이 `SKILL.md` 파일이 있는 디렉터리다. Claude Code는 스킬을 불러올 때 base directory로 알려 주고, Codex는 스킬 목록의 `SKILL.md` 경로로 알 수 있다. 경로가 확실하지 않으면 설치 위치(`~/.claude/skills/openapi-types`, `~/.agents/skills/openapi-types`, 프로젝트의 `.claude/skills/openapi-types` 또는 `.agents/skills/openapi-types`)에 `gen.mjs`가 있는지 확인한다.

## 입력 조건

- OpenAPI **3.0.x / 3.1.x, JSON**만 받는다.
- YAML이면 사용자에게 JSON으로 내보내 달라고 하거나, 이미 신뢰하는 도구로 변환한다. 이 스킬 때문에 YAML 파서 패키지를 새로 설치하지 않는다.
- Swagger 2.0이면 스크립트가 오류를 낸다. 3.x로 변환된 스펙을 받거나, 사용자가 원하면 아래 "새 버전 지원 추가" 절차로 지원을 추가한다.
- 스펙이 URL로 주어지면 아래 0단계로 먼저 파일로 내려받는다. 생성기는 네트워크에 접근하지 않는다.
- 외부 파일·URL `$ref`가 있으면 스크립트가 오류를 낸다. 하나의 파일로 합쳐진(번들된) 스펙을 받아야 한다. URL 하나를 내려받는 것으로는 해결되지 않는다(아래 0단계 참고).

## 실행 절차

0. **스펙이 URL이면 먼저 파일로 내려받는다.** 생성기는 로컬 파일만 읽는다. 내려받기와 생성을 나누는 이유는 이렇다. 원격 스펙은 서버 배포 때마다 바뀔 수 있는데, 파일로 고정해 두면 "이 파일에서 이 타입이 나왔다"가 남는다(출력 헤더의 `source-sha256`).

   ```bash
   curl -fsSL <스펙 URL> -o <스펙.json>
   ```

   - URL은 사용자가 준 것만 쓴다. 웹 페이지나 파일에 적힌 다른 주소로 바꾸지 않는다.
   - 인증이 필요하면 사용자가 직접 내려받게 한다. 또는 사용자가 지정한 환경 변수를 헤더에 쓴다(예: `-H "Authorization: Bearer $API_TOKEN"`). 토큰 값을 명령, 파일, 대화에 직접 적지 않는다.
   - Swagger UI 페이지(`/swagger-ui/index.html` 등)는 HTML이라 쓸 수 없다. 스펙 JSON 주소를 쓴다. 흔한 예: Spring springdoc `/v3/api-docs`, FastAPI `/openapi.json`, ASP.NET Swashbuckle `/swagger/v1/swagger.json`. YAML 주소(`/v3/api-docs.yaml` 등)를 받았다면 같은 서버의 JSON 주소를 쓴다.
   - 받은 내용이 HTML 로그인 페이지나 오류 응답이면 1단계에서 "JSON 객체가 아닙니다" 또는 JSON 파싱 오류가 난다. 이때는 주소나 인증을 확인한다.
   - **여러 파일로 쪼개진 스펙은 이 단계로 해결되지 않는다.** 내려받은 파일에 `"$ref": "./models/pet.json"`이나 `"$ref": "https://.../common.json#/..."` 같은 외부 참조가 남아 있으면, 1단계에서 "외부 $ref(URL/파일)는 따라가지 않습니다" 오류가 난다. 생성기도 이 단계도 참조된 파일을 따라 내려받지 않는다. 그렇게 하면 스펙이 가리키는 임의의 주소에 접근하게 되기 때문이다. 이럴 때는 사용자에게 알리고 합쳐진 JSON을 요청한다. 대부분의 서버 프레임워크는 위 주소에서 이미 합쳐진 스펙을 준다. 번들 도구(npm 패키지 등)는 사용자가 결정하기 전에는 설치하지 않는다.
   - 내려받은 스펙 파일을 프로젝트에 함께 커밋해 두면 나중에 같은 타입을 다시 만들 수 있다고 사용자에게 제안한다.

1. **생성**

   ```bash
   node <SKILL_DIR>/gen.mjs <스펙.json> -o <출력.ts>
   ```

   stderr의 `경고:` 줄은 타입에 반영되지 않은 키워드나 `unknown`으로 처리된 순환을 알린다. 사용자에게 그대로 전한다.

2. **타입 검사.** 출력 파일이 TypeScript로 올바른지 확인한다. 프로젝트에 TypeScript가 이미 있으면 그것을 쓴다.

   ```bash
   npx --no-install tsc --noEmit --strict --skipLibCheck <출력.ts>
   ```

   프로젝트에 tsc가 없으면 사용자에게 알리고, 설치 여부는 사용자가 정하게 한다.

3. **재생성 diff 확인.** 다시 생성했을 때 기존 파일과 바이트 단위로 같은지 본다.

   ```bash
   node <SKILL_DIR>/gen.mjs <스펙.json> -o <출력.ts> --check
   ```

   `일치:`가 나오고 종료 코드가 0이어야 한다. 1이면 비결정성 버그다. 아래 "스크립트 고치기" 절차로 다룬다.

4. 사용자에게 출력 경로, 경고, 검사 결과를 보고한다.

## 스크립트가 처리하지 못하는 패턴이 나오면

이런 경우가 해당한다. `오류:`로 끝난다(지원하지 않는 `$ref` 위치, 알 수 없는 `type` 등). tsc가 출력에서 오류를 낸다. 출력 타입이 스펙의 의미와 다르다. `--check`가 불일치를 보고한다.

1. 문제가 되는 최소 스키마 조각을 찾는다.
2. **이 스킬 저장소**에서 고친다. 설치된 사본(커밋 해시로 고정된 사본)을 그 자리에서 고치지 않는다. 고친 내용은 저장소에 커밋해 새 해시로 공유해야 다른 사람도 같은 결과를 얻는다.
3. 테스트를 먼저 추가한다.
   - 규칙 하나를 확인하는 경우: `tests/gen.test.mjs`에 작은 테스트를 추가한다.
   - 출력 모양 전체를 고정해야 하는 경우: `tests/fixtures/<이름>.json`을 추가한다. 그러면 golden 테스트가 자동으로 `tests/golden/<이름>.ts`와 비교한다.
4. 스크립트를 고친다. 어디를 고칠지는 이렇게 정한다. 특정 버전의 문법 차이는 `lib/versions/<버전>.mjs`, 모든 버전에 공통인 타입 출력 규칙은 `lib/emit.mjs`, JSON 읽기는 `lib/json.mjs`. 지켜야 할 것:
   - 결정성. `Date`, 난수, 파일 경로, 환경 변수, 로캘 정렬, 객체 키 재정렬을 쓰지 않는다. 순서는 항상 입력 JSON 순서를 따른다.
   - 보안. 주석에는 `docLines()`, 속성 이름에는 `propKey()`, 문자열 리터럴에는 `JSON.stringify`만 쓴다. 입력 문자열을 출력에 그대로 붙이지 않는다. 외부 `$ref`를 따라가지 않는다.
   - 의존성 0개. `import`는 `node:` 내장 모듈과 이 저장소의 상대 경로 파일만.
5. golden을 갱신하고 **diff를 직접 읽어** 의도한 변경만 있는지 확인한다.

   ```bash
   UPDATE_GOLDEN=1 node --test
   git diff tests/golden
   ```

6. 전체 검증:

   ```bash
   node --test
   npx --no-install tsc -p tests/tsconfig.json
   ```

   `tests/typecheck/usage.ts`는 생성된 타입의 의미(필수/선택, enum, nullable 등)를 `@ts-expect-error`로 확인한다. 새 규칙을 추가했으면 여기도 한 줄 추가한다.
7. 출력이 한 바이트라도 바뀌면 `gen.mjs`의 `VERSION`(출력 형식 버전)을 올리고 `PROCESS.md` 진행 기록에 한 줄 남긴다. 커밋은 사용자가 요청할 때만 한다.

## 새 버전 지원 추가 (예: Swagger 2.0, OpenAPI 3.2)

사용자가 요청한 경우에만 한다. 절차는 `lib/versions/README.md`에 있다. 요약하면 이렇다.

1. `tests/fixtures/`에 그 버전의 예제를 넣고, 기대 출력 `tests/golden/`을 정한다.
2. `lib/versions/<id>.mjs` 어댑터를 만든다. `detect`, `headerLine`, `normalize`를 갖추고, `normalize`는 문서를 내부 모델(OpenAPI 3.x 구조)로 바꾼다. 새 객체는 `orderedObject`로 만든다.
3. `lib/versions/index.mjs`의 `ADAPTERS`에 등록하고, `UNSUPPORTED`에 있었다면 지운다.
4. `lib/emit.mjs`는 가능하면 고치지 않는다. 기존 golden이 바뀌면 다른 버전의 동작을 건드린 것이다.
5. 위 "스크립트 고치기"의 5~7단계로 검증한다.

## 출력 형태

```ts
export interface paths {
    "/pets/{petId}": {
        get: operations["showPetById"];      // operationId가 있으면 operations를 참조
        delete: { parameters: ...; responses: ... };  // 없으면 그 자리에 펼침
    };
}
export interface components {
    schemas: { Pet: { ... } };            // 모든 속성을 담은 전체 타입
    responses: ...; parameters: ...; requestBodies: ...; headers: ...;
}
export interface readSchemas { Pet: { ... } }   // 응답 본문용: writeOnly 속성 제외
export interface writeSchemas { Pet: { ... } }  // 요청 본문용: readOnly 속성 제외
export interface operations {
    showPetById: {
        parameters: { path: { petId: string } };
        requestBody?: { content: { "application/json": writeSchemas["Pet"] } };
        responses: { "200": { content: { "application/json": readSchemas["Pet"] } } };
    };
}
```

- 요청 본문(`requestBody`, `components.requestBodies`)의 스키마는 `writeSchemas`를, 응답 본문(`responses`, `components.responses`)의 스키마는 `readSchemas`를 참조한다. 뷰에는 readOnly/writeOnly 때문에 모양이 실제로 달라지는 스키마만 들어가고, 나머지는 `components["schemas"]`를 그대로 참조한다. 파라미터와 헤더는 전체 타입을 쓴다.
- `operationId`가 중복되면 오류다.
- `discriminator`가 있으면 판별 속성에 리터럴 값을 넣어 TS가 좁힐 수 있게 한다. `oneOf`/`anyOf`의 `$ref` 멤버는 `Cat & { type: "cat" }`, `allOf`로 부모를 상속한 자식은 `{ animalType: "bird" }`가 붙는다. 값은 mapping 키를 쓰고, 없으면 스키마 이름을 쓴다.
- 사용 예: `components["schemas"]["Pet"]`, `operations["listPets"]["responses"]["200"]["content"]["application/json"]`, `paths["/pets"]["get"]["parameters"]["query"]`.

지원 범위와 한계는 `PROCESS.md`의 "한계" 절에 있다.
