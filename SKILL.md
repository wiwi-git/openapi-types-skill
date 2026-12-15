---
name: openapi-types
description: OpenAPI 3.0/3.1 (스웨거) JSON 스키마를 TypeScript 타입 파일로 변환한다. 같은 입력이면 항상 같은 출력이 나오는 결정적 스크립트(gen.mjs, npm 의존성 없음)를 실행하고 tsc로 검증한다. "스웨거로 타입 만들어 줘", "openapi.json에서 API 타입 생성", "openapi-typescript 대신" 같은 요청에 쓴다.
---

# openapi-types

OpenAPI 스키마를 TypeScript 타입으로 바꾸는 일은 **이 디렉터리의 `gen.mjs`가 한다.** Claude는 스크립트를 실행하고, 결과를 검증하고, 스크립트가 처리하지 못하는 패턴이 나오면 스크립트를 고친다.

## 원칙

- 타입 파일을 직접 쓰거나 생성된 파일을 손으로 고치지 않는다. 같은 소스에서 매번 같은 결과가 나와야 하는데, 손으로 쓴 결과는 그 보장을 깬다. 출력이 틀렸으면 `gen.mjs`를 고친다.
- npm 패키지를 설치하지 않는다. `gen.mjs`는 Node 내장 모듈만 쓴다(Node 20 이상).
- 아래에서 `<SKILL_DIR>`은 이 `SKILL.md`가 있는 디렉터리다(스킬을 불러올 때 표시되는 base directory).

## 입력 조건

- OpenAPI **3.0.x / 3.1.x, JSON**만 받는다.
- YAML이면 사용자에게 JSON으로 내보내 달라고 하거나, 이미 신뢰하는 도구로 변환한다. 이 스킬 때문에 YAML 파서 패키지를 새로 설치하지 않는다.
- Swagger 2.0이면 스크립트가 오류를 낸다. 3.x로 변환된 스펙을 받아야 한다.
- 외부 파일·URL `$ref`가 있으면 스크립트가 오류를 낸다. 하나의 파일로 번들된 스펙을 받아야 한다.

## 실행 절차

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
4. `gen.mjs`를 고친다. 지켜야 할 것:
   - 결정성. `Date`, 난수, 파일 경로, 환경 변수, 로캘 정렬, 객체 키 재정렬을 쓰지 않는다. 순서는 항상 입력 JSON 순서를 따른다.
   - 보안. 주석에는 `docLines()`, 속성 이름에는 `propKey()`, 문자열 리터럴에는 `JSON.stringify`만 쓴다. 입력 문자열을 출력에 그대로 붙이지 않는다. 외부 `$ref`를 따라가지 않는다.
   - 의존성 0개. `import`는 `node:` 내장 모듈만.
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
7. 출력 형식이 바뀌면 `gen.mjs`의 `VERSION`을 올리고 `PROCESS.md` 진행 기록에 한 줄 남긴다. 커밋은 사용자가 요청할 때만 한다.

## 출력 형태

```ts
export interface paths {
    "/pets/{petId}": {
        get: {
            parameters: { path: { petId: string } };
            requestBody?: { content: { "application/json": ... } };
            responses: { "200": { content: { "application/json": components["schemas"]["Pet"] } } };
        };
    };
}
export interface components {
    schemas: { Pet: { ... } };
    responses: ...; parameters: ...; requestBodies: ...; headers: ...;
}
```

사용 예: `components["schemas"]["Pet"]`, `paths["/pets"]["get"]["responses"]["200"]["content"]["application/json"]`.

지원 범위와 한계는 `PROCESS.md`의 "한계" 절에 있다.
