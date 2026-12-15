# 버전 어댑터

생성기는 세 단계로 나뉩니다.

```
JSON 텍스트 ─parseJson─▶ 문서 ─detectAdapter─▶ 어댑터 ─normalize─▶ 내부 모델 ─emitTypes─▶ TypeScript
               lib/json.mjs        lib/versions/index.mjs    lib/versions/*.mjs        lib/emit.mjs
```

버전마다 다른 부분은 **어댑터**가 맡고, 출력기(`lib/emit.mjs`)는 버전을 모릅니다. 새 버전을 지원할 때는 어댑터만 추가하는 것이 원칙입니다.

## 내부 모델

출력기가 읽는 문서 구조입니다. OpenAPI 3.0/3.1 문서는 이미 이 구조라서 3.0/3.1 어댑터의 `normalize`는 문서를 그대로 돌려줍니다.

| 위치 | 출력기가 읽는 내용 |
| --- | --- |
| `paths["/경로"]` | `parameters`, `summary`, `description`, 메서드(`get` `put` `post` `delete` `options` `head` `patch` `trace`) |
| operation | `parameters`, `requestBody`, `responses`, `summary`, `description`, `operationId`(있으면 `operations`로 옮김, 중복은 오류), `deprecated` |
| parameter | `name`, `in`(`query` `header` `path` `cookie`), `required`, `schema` 또는 `content`, `description`, `deprecated` |
| requestBody | `content["미디어타입"].schema`, `required`, `description` |
| response | `content["미디어타입"].schema`, `headers`, `description` |
| `components` | `schemas`, `responses`, `parameters`, `requestBodies`, `headers` |
| 스키마 | `$ref`, `type`(문자열 또는 배열), `nullable`, `enum`, `const`, `properties`, `required`, `additionalProperties`, `items`, `allOf`/`oneOf`/`anyOf`, `description`, `deprecated`, true/false 스키마. 속성 스키마의 `readOnly`/`writeOnly`(요청·응답 뷰를 나눌 때 씀), `discriminator`(`propertyName`, `mapping`) |
| `$ref` | `#/components/{schemas,responses,parameters,requestBodies,headers}/<이름>` 형식만 |
| `webhooks` | 있으면 경고만 냄 |

## 새 버전 추가 절차

예: Swagger 2.0, OpenAPI 3.2.

1. **예제와 기대 출력을 먼저 만듭니다.** `tests/fixtures/<버전>.json`에 그 버전의 대표 문법을 넣습니다. 기대하는 TypeScript를 `tests/golden/<버전>.ts`에 직접 써 두면 목표가 분명해집니다.
2. **어댑터 파일을 만듭니다.** `lib/versions/<id>.mjs`:

   ```js
   import { orderedObject, setKey, keysOf } from '../json.mjs';

   /** @type {import('./index.mjs').VersionAdapter} */
   export default {
     id: 'swagger-2.0',
     label: 'Swagger 2.0',
     detect: (doc) => doc.swagger === '2.0',
     headerLine: (doc) => `swagger: ${doc.swagger}`,
     normalize: (doc, { warn }) => {
       // 예: definitions → components.schemas, '#/definitions/X' → '#/components/schemas/X',
       //     in: body 파라미터 → requestBody, produces/consumes + responses.schema → content, ...
       return model;
     },
   };
   ```

3. **레지스트리에 등록합니다.** `lib/versions/index.mjs`의 `ADAPTERS`에 추가합니다. 그 버전이 `UNSUPPORTED`에 있으면 그 항목을 지웁니다.
4. **검증합니다.** `node --test`와 `tsc -p tests/tsconfig.json`을 실행합니다. 기존 golden이 바뀌면 안 됩니다. 바뀌었다면 다른 버전의 동작을 건드린 것입니다.

`tests/gen.test.mjs`의 "확장성" 테스트에 Swagger 2.0 장난감 어댑터 예시가 있습니다. 레지스트리에 끼워 넣는 것만으로 동작하는 것을 확인합니다.

## 어댑터가 지켜야 할 것

- **결정적일 것.** 시간, 난수, 환경 변수, 파일 경로를 쓰지 않습니다. 같은 문서면 같은 모델을 돌려줘야 합니다.
- **키 순서를 지킬 것.** 새 객체는 반드시 `orderedObject()`/`setKey()`로 만듭니다. 일반 객체 리터럴(`{}`)은 `"200"` 같은 정수형 키를 앞으로 옮겨 출력 순서를 바꿉니다. 기존 객체의 키는 `keysOf()`로 순회합니다.
- **`detect`는 배타적일 것.** 한 문서를 두 어댑터가 동시에 고르면 `detectAdapter`가 오류를 냅니다. 버전 문자열은 정규식으로 정확히 비교합니다(`3.1`이 `3.10`에 걸리지 않게).
- **입력을 고치지 말고 새 모델을 만들 것.** 다른 어댑터나 오류 메시지가 원본 문서를 참조할 수 있습니다. 변환할 것이 없으면 원본을 그대로 돌려줘도 됩니다.
- **버릴 것은 경고할 것.** 내부 모델로 옮기지 못하는 기능은 `warn(위치, 메시지)`로 알립니다. 표현할 방법이 아예 없어 결과가 틀려지면 `GenError`를 던집니다.
- **외부 `$ref`를 해석하지 말 것.** 출력기가 거부하도록 그대로 둡니다.
- **오류 위치 표기.** 출력기의 오류 위치(`#/components/...`)는 내부 모델 기준입니다. 변환 어댑터는 원본 위치와 다를 수 있으므로, 원본 기준 위치가 중요한 검사는 `normalize` 안에서 먼저 합니다.
