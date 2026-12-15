# 제작 과정

이 문서는 `openapi-types` 스킬을 왜, 어떻게 만들었는지 기록합니다.

## 1. 왜 만들었나

### openapi-typescript가 유지보수 모드에 들어감

지금까지 OpenAPI 스키마를 TypeScript 타입으로 바꿀 때는 `openapi-typescript`(openapi-ts.dev)를 많이 썼습니다. 마지막 릴리스는 7.13.0(2026-02)입니다. 2026-09-19 메인테이너가 이슈 #2874에서 유지보수 모드를 공지했습니다. 보안 패치를 포함해 더 이상 업데이트하지 않는다는 뜻입니다. 앞으로 발견되는 버그나 취약점이 고쳐지지 않는다는 전제로 써야 합니다.

### npm 공급망 공격

npm 패키지는 설치 시점에 의존성 트리 전체를 받아 오고, `postinstall` 같은 설치 스크립트를 실행할 수 있습니다. shai-hulud류 공격은 이 경로로 개발자 PC와 CI의 토큰을 훔치고 다른 패키지로 퍼졌습니다. 타입 생성기처럼 개발 도구로만 쓰는 패키지도 설치하는 순간 같은 위험을 집니다. 업데이트가 멈춘 패키지라면 문제가 생겨도 대응이 없습니다.

### Claude가 매번 직접 생성하면 결과가 달라짐

대안으로 "Claude에게 스키마를 주고 타입을 써 달라"고 할 수 있습니다. 하지만 LLM 출력은 실행할 때마다 조금씩 다릅니다. 필드 순서, 주석, `null` 처리, 유니온 표기가 달라질 수 있습니다. 같은 스펙인데 생성할 때마다 diff가 생기면 코드 리뷰와 CI 검사를 믿을 수 없습니다. 큰 스펙에서는 빠뜨리거나 잘못 옮겨도 알아채기 어렵습니다.

### 그래서 택한 방식

- **변환은 스크립트가 한다.** 같은 입력이면 바이트 단위로 같은 출력이 나옵니다.
- **Claude는 실행, 검증, 스크립트 보수만 한다.** 새 패턴이 나오면 Claude가 스크립트를 고치고 테스트를 추가합니다. 변환 결과는 여전히 스크립트가 만듭니다.
- **npm 대신 git 저장소 + 커밋 해시로 공유한다.** 의존성도 설치 스크립트도 없고, 실행되는 코드는 읽을 수 있는 파일 하나입니다.

## 2. 설계 결정

| 결정 | 이유 |
| --- | --- |
| npm 의존성 0개, `node:` 내장 모듈만 사용 | 공급망 공격면을 없앤다. 리뷰할 코드가 `gen.mjs` 한 파일이다. |
| JSON만 지원, YAML은 지원하지 않음 | Node에는 YAML 파서가 내장되어 있지 않다. YAML은 앵커, 태그, 여러 스칼라 스타일 등 명세가 커서 직접 구현하면 버그와 보안 위험이 커진다. YAML 스펙은 사용자 쪽에서 JSON으로 내보낸다. |
| JSON 파서를 직접 구현 | `JSON.parse`는 `"200"`, `"404"` 같은 정수형 키를 객체 앞쪽으로 재배치한다(JS 객체 키 순서 규칙). 응답 코드와 속성 순서를 스키마 순서 그대로 지키려고 키 순서를 보존하는 작은 파서를 넣었다. 덤으로 중복 키를 오류로 잡고, 중첩 깊이를 512로 제한해 스택 오버플로 대신 명확한 오류를 낸다. 객체는 프로토타입이 없는 객체로 만들어 `__proto__` 키 문제도 피한다. |
| 정렬하지 않음 | 출력 순서는 항상 입력 순서다. 로캘에 따라 달라질 수 있는 정렬을 아예 쓰지 않는다. |
| 출력에 시각, 경로를 넣지 않음 | 헤더에는 생성기 버전, 입력의 SHA-256, `openapi` 버전만 넣는다. 다른 PC나 다른 경로에서 실행해도 같은 결과가 나온다. |
| `$ref`는 펼치지 않고 `components["schemas"]["X"]`로 참조 | 출력이 작고 읽기 쉽다. 순환 참조가 있어도 생성 과정이 무한히 돌지 않는다. |
| 순환 처리 두 갈래 | 객체 속성 안의 재귀(트리, 연결 리스트)는 TS가 지연 평가하므로 그대로 둔다. `$ref` 별칭, `allOf/oneOf/anyOf`, 배열 `items`로 바로 자기에게 돌아오는 순환은 tsc가 TS2502 오류를 내므로 해당 스키마를 `unknown`으로 두고 경고한다. 파라미터, 응답 같은 비스키마 `$ref`의 순환은 의미가 없으므로 오류로 멈춘다. |
| 외부 `$ref`는 오류 | URL이나 파일을 따라가면 네트워크 접근, 로컬 파일 읽기, 입력에 따라 결과가 달라지는 문제가 생긴다. `#/components/{schemas,responses,parameters,requestBodies,headers}/<이름>`만 허용한다. |
| 주석 이스케이프 | `description`은 JSDoc으로 넣되 `*/`를 `*\/`로 바꾼다. CR, CRLF, U+2028/2029도 줄바꿈으로 정규화해 각 줄을 ` * `로 시작하게 한다. 스펙의 설명문으로 주석을 닫고 코드를 끼워 넣을 수 없다. |
| 이름은 항상 안전한 리터럴로 | 속성 이름은 `/^[A-Za-z_$][A-Za-z0-9_$]*$/`에 맞을 때만 그대로 쓰고, 나머지는 `JSON.stringify`로 따옴표를 씌운다. enum 문자열, 경로, 미디어 타입, 컴포넌트 이름도 `JSON.stringify`를 거친다. 입력 문자열이 출력 코드에 날것으로 들어가는 경로가 없다. |
| 타입 우선순위를 구조로 관리 | 생성기 내부에서 타입을 `{문자열, 우선순위}`로 다룬다. `(A \| B)[]`, `X & (A \| B)`처럼 필요한 곳에만 괄호를 친다. 문자열 스캔으로 판단하지 않으므로 주석이나 문자열 안의 `\|`에 속지 않는다. |
| `additionalProperties`와 속성이 함께 있을 때 | 처음에는 `{...} & { [key: string]: T }` 교차 타입을 썼다. 그런데 tsc 검사에서 이 타입에는 객체 리터럴을 대입할 수 없다는 것이 드러났다. 그래서 인덱스 시그니처 타입을 `T \| 속성 타입들 \| undefined`로 넓힌 단일 객체 타입으로 바꿨다. |
| Swagger 2.0은 감지해 거부 | 2.0과 3.x는 구조가 달라서 "대충 동작"하면 조용히 틀린 타입이 나온다. `swagger` 키가 보이면 바로 명확한 오류를 낸다. |
| 무시하는 키워드는 경고 | `not`, `prefixItems`, `patternProperties`, `if/then/else` 등은 타입에 반영하지 않고 stderr에 경고한다. 조용히 넘어가지 않으므로 Claude가 스크립트를 고칠지 판단할 수 있다. |
| readOnly/writeOnly 뷰 | `components["schemas"]`는 모든 속성을 담은 전체 타입으로 그대로 둔다(기존 코드 호환). 그 위에 `readSchemas`(응답용, writeOnly 제외)와 `writeSchemas`(요청용, readOnly 제외)를 따로 만든다. 요청·응답 본문은 각 뷰를 참조한다. 뷰에는 모양이 실제로 달라지는 스키마만 넣는다. 그런 속성을 직접 가졌거나 그런 스키마를 참조하는 스키마를 고정점 반복으로 찾는다. 그래서 readOnly/writeOnly가 없는 스펙에서는 뷰가 비고 참조도 그대로다. openapi-typescript의 `$Read<T>`/`$Write<T>` 표시 방식은 openapi-fetch 같은 별도 헬퍼가 있어야 벗겨 쓸 수 있어서 택하지 않았다. |
| operations 인터페이스 | `operationId`가 있는 연산의 본문은 `operations["id"]`에 두고, `paths`에서는 그것을 참조한다. 없는 연산은 전처럼 `paths`에 펼친다. 같은 `operationId`가 두 번 나오면 어느 쪽을 쓸지 모호하므로 오류다. JSDoc에 적던 `operationId:` 줄은 참조로 드러나므로 뺐다. |
| discriminator | 두 패턴을 지원한다. (1) `oneOf`/`anyOf` + discriminator: `$ref` 멤버마다 `X & { prop: "값" }`을 붙여 TS가 판별 속성으로 좁힐 수 있게 한다. (2) `allOf` 상속: 부모에 discriminator가 있으면, 부모를 `allOf`로 직접 참조하는 자식 스키마에 자기 값을 교차 타입으로 넣는다. 값은 mapping의 키(mapping 순서, 여럿이면 유니온)를 쓰고, 없으면 스키마 이름(OpenAPI의 암묵적 매핑)을 쓴다. (1)에서 mapping이 없는 멤버는 이름보다 상속으로 이미 받은 값을 먼저 쓴다. 그러지 않으면 `"bird" & "Bird"`가 `never`가 된다. openapi-typescript처럼 `Omit<부모, prop>`을 쓰지 않고 교차 타입만 쓴다. 부모의 `string`과 교차해도 리터럴로 좁혀지기 때문이다. mapping 값은 스키마 이름이나 로컬 `$ref`만 받는다. 없는 대상과 외부 참조는 오류다. |
| 버전 어댑터 구조 | 버전마다 다른 부분은 `lib/versions/`의 어댑터(`detect`, `headerLine`, `normalize`)가 맡고, 출력기 `lib/emit.mjs`는 버전을 모른다. 어댑터는 문서를 "내부 모델"(OpenAPI 3.x 구조)로 바꾼다. 새 버전은 어댑터 파일 하나와 레지스트리 한 줄로 추가한다. 지원하지 않는 버전(Swagger 2.0)은 `UNSUPPORTED` 목록에서 명확한 메시지로 거부한다. |
| `--check` 모드 | 재생성 결과와 기존 파일을 바이트 비교한다. 결정성 확인과 CI의 "스펙과 타입 동기화" 검사에 함께 쓴다. |

## 3. 진행 기록

1. **저장소 준비.** 빈 폴더에서 `git init`. 커밋은 사용자가 요청할 때만 하기로 함.
2. **검증용 TypeScript 준비.** 이 PC에는 tsc가 없었다. 검증에만 쓰려고 `typescript@5.9.3`을 저장소 밖 임시 폴더에 `--ignore-scripts`로 설치했다. 이 패키지는 의존성이 없다. 저장소에는 아무 패키지도 추가하지 않았다.
3. **`gen.mjs` 1차 작성.** 키 순서를 보존하는 JSON 파서, `$ref` 해석, 스키마→타입 변환, paths/components 출력, CLI(`-o`, `--check`)를 작성했다.
4. **도구가 문자를 바꾼 문제.** 정규식에 적은 `\u2028` 이스케이프가 파일 작성 중 실제 U+2028 문자로 바뀌어 저장됐다. U+2028은 JS에서 줄바꿈이라 정규식 리터럴이 깨졌다. 바이트를 확인한 뒤 이스케이프 표기로 되돌렸다. 교훈: 소스에 비ASCII 제어 문자를 날것으로 두지 않는다.
5. **예제 스키마 2개 작성.** `petstore-3.0.json`은 3.0 기능 전반(nullable, allOf/oneOf/anyOf, enum, additionalProperties, 컴포넌트 `$ref`, 헤더, 경로 수준 파라미터, 응답 코드 순서 404→200)을 다룬다. `features-3.1.json`은 3.1 type 배열, const, 재귀, 주석 주입 시도, 특수 속성 이름, 별칭 순환을 다룬다.
6. **순환 참조 실험.** 별칭 순환(A→B→A)만 `unknown`으로 처리했더니, tsc 실험에서 `allOf: [자기 자신]`, `oneOf`를 통한 상호 참조, `items: 자기 자신`도 TS2502를 낸다는 것을 확인했다. 반면 객체 속성과 `additionalProperties` 안의 재귀는 문제없었다. 이 결과에 맞춰 "바로 돌아오는 참조" 그래프를 만들고, 그 그래프의 순환에 속한 스키마만 `unknown`으로 두도록 바꿨다.
7. **의미 검사 추가.** `tests/typecheck/usage.ts`에 실제 값을 대입하고, 틀린 값에는 `@ts-expect-error`를 달아 생성된 타입의 의미를 tsc로 확인했다. 이 과정에서 `additionalProperties` 교차 타입 문제(설계 결정 표 참고)를 발견해 고쳤다.
8. **테스트 작성.** `node --test` 21개. golden 비교, 결정성(같은 프로세스 2회, 별도 프로세스 2회의 stdout/stderr 바이트 비교), `--check`, 키 순서, 이스케이프(주석, 속성 이름, enum, 경로), 오류(Swagger 2.0, 버전, YAML, 외부 `$ref`, 없는 대상, 중복 키, 깊은 중첩), 순환, nullable 규칙, 괄호 우선순위를 확인한다. golden 출력은 Node 내장 `module.stripTypeScriptTypes`로 문법도 확인한다(Node 22.13 이상에서만, 없으면 건너뜀).
9. **최종 검증.** `node --test` 21/21 통과. `tsc -p tests/tsconfig.json`(strict) 통과. `--check` 일치 확인. 커밋 후 GitHub 공개 저장소(wiwi-git/openapi-types-skill)에 푸시.
10. **버전 확장을 위한 리팩터링.** 한 파일이던 `gen.mjs`를 `lib/json.mjs`(파서), `lib/versions/`(버전 어댑터와 레지스트리), `lib/emit.mjs`(출력기), `lib/errors.mjs`로 나눴다. `gen.mjs`는 진입점과 CLI만 남았다. 기존 golden 파일은 한 바이트도 바뀌지 않았고, 그래서 출력 형식 `VERSION`(1.0.0)도 그대로 뒀다. 바뀐 것은 Swagger 2.0과 미지원 버전 오류 메시지 하나뿐이다. 지원 버전 목록을 레지스트리에서 만들게 되면서 문구가 달라졌다. 테스트를 5개 추가해 26개가 됐다. 추가한 것은 어댑터 계약 검사, 예제마다 어댑터가 정확히 하나 고르는지, 두 어댑터가 겹칠 때의 오류, `orderedObject` 순서 보존, 확장성이다. 확장성 테스트는 장난감 Swagger 2.0 어댑터를 레지스트리에 끼우는 것만으로 출력기 수정 없이 동작하는지 본다. 추가 절차는 `lib/versions/README.md`에 정리했다.
11. **operations 인터페이스와 readOnly/writeOnly 뷰 추가.** openapi-typescript와 비교해 실무에서 아쉬운 두 가지를 넣었다(설계 결정 표 참고). 출력이 바뀌었으므로 출력 형식 `VERSION`을 2.0.0으로 올리고 golden을 갱신했다. 바뀐 점은 세 가지다. `paths`의 연산이 `operations` 참조로 바뀌었고, `readSchemas`/`writeSchemas`/`operations` 선언이 늘었고, 요청·응답 본문이 뷰를 참조한다. petstore 예제에는 writeOnly `password`와 Pet 전체를 받는 PUT을 추가했다. `usage.ts`에서는 요청에 readOnly 속성을 넣거나 응답에 writeOnly 속성을 넣으면 tsc 오류가 나는지 확인한다. 테스트는 6개 늘어 32개다. 모든 속성이 빠진 경우는 `Record<string, never>`가 된다. 전체 타입이 선언 안 된 속성을 받지 않는 규칙과 맞춘 것이다.
12. **discriminator 추가.** 위 두 패턴을 구현했다. 처음에는 멤버 값을 "mapping 키, 없으면 이름"으로만 정했다. 그런데 예제에서 상속으로 `"bird" | "avian"`을 받은 `Bird`가, mapping 없는 `anyOf`에서 `"Bird"`와 교차되어 `never`가 되는 것을 출력으로 확인했다. 그래서 상속받은 값을 이름보다 우선하도록 고쳤다. `usage.ts`에서는 `k.type === 'dog'`로 좁힌 뒤에만 `barkVolume`에 접근할 수 있는지 tsc로 확인한다. 출력이 바뀌어 `VERSION`을 2.1.0으로 올렸다. 테스트는 35개다.
13. **Codex 지원.** OpenAI 공식 문서(Codex "Build skills")를 확인했다. Codex는 Claude Code와 같은 Agent Skills 형식(`SKILL.md`의 `name`, `description` + 스크립트)을 `.agents/skills`(저장소)와 `~/.agents/skills`(사용자)에서 읽고, 심볼릭 링크로 된 스킬 폴더도 따라간다. 그래서 파일을 나누지 않고 그대로 쓰도록 했다. 변경은 네 가지다. (1) `SKILL.md`에서 "Claude는" 같은 에이전트 고유 표현을 없애고, `<SKILL_DIR>`을 찾는 방법을 두 에이전트 기준으로 적었다. (2) Codex 전용 선택 파일 `agents/openai.yaml`(표시 이름, 자동 호출 허용)을 추가했다. Claude Code는 이 파일을 읽지 않는다. (3) README에 Codex 설치 경로와, 사본 하나를 심볼릭 링크로 두 에이전트가 함께 쓰는 방법을 적었다. (4) frontmatter가 두 에이전트 공통 규칙(name 형식·길이, description 길이, YAML로 깨지지 않을 것)에 맞는지 검사하는 테스트를 추가했다. 심볼릭 링크 설치를 직접 시험하다가 버그를 찾았다. `gen.mjs`가 "직접 실행됐는지"를 `argv[1]`과 모듈 경로로 비교하는데, 링크 경로로 실행하면 두 경로가 달라서 아무것도 출력하지 않고 종료 코드 0으로 끝났다. 실제 경로(`realpathSync`)끼리 비교하도록 고치고 링크 경로 실행 테스트를 추가했다. 생성 결과는 바뀌지 않아 `VERSION`은 2.1.0 그대로다. 테스트는 37개다. Codex에서 실제로 읽히는지도 확인했다. 임시 git 저장소의 `.agents/skills/openapi-types`에 이 저장소를 심볼릭 링크로 연결하고, 모델을 호출하지 않는 `codex debug prompt-input`(codex-cli 0.176.0-alpha.10)을 실행했다. 모델에 보이는 스킬 목록에 `openapi-types`가 description, `SKILL.md` 경로와 함께 나왔다. 모델을 호출하는 실제 실행(`codex exec`)은 하지 않았다.
14. **URL 내려받기 단계 추가.** `SKILL.md` 실행 절차에 0단계를 넣었다. 스펙이 URL이면 `curl`로 파일로 받은 뒤 생성한다. 생성기에는 네트워크 기능을 넣지 않았다. 결정성(원격 스펙은 바뀔 수 있음)과 공격면(생성기가 외부에 접근하지 않음)을 지키기 위해서다. 여러 파일로 쪼개진 스펙(외부 `$ref`)은 이 단계로 해결되지 않는다는 점을 명시했다. 참조된 파일을 따라 내려받으면 스펙이 가리키는 임의의 주소에 접근하게 되므로, 합쳐진 JSON을 사용자에게 요청하도록 했다. 문서만 바뀌었고 생성 결과와 `VERSION`(2.1.0)은 그대로다.
15. **TypeScript 버전 호환 확인.** 4.0.8, 4.9.5, 6.0.3, 7.0.2(Go 네이티브)를 저장소 밖 임시 폴더에 `--ignore-scripts`로 받아 검사했다. 기존 5.9.3과 함께 다섯 버전 모두에서 golden 두 파일의 `--strict` 검사와 `usage.ts` 의미 검사가 오류 0개로 통과했다. `@ts-expect-error`가 기대한 오류를 못 찾으면 그 자체가 오류가 되므로, 의미도 같다는 뜻이다. 4.x는 `.ts` 확장자 import와 `moduleResolution: Bundler`를 몰라서, import 경로만 바꾼 임시 사본과 `moduleResolution: node` 설정으로 검사했다. 검사 대상이 조용히 빠지지 않았는지 보려고, 일부러 틀린 대입을 한 줄 넣어 네 버전 모두 TS2322를 내는 것도 확인했다. 저장소에는 아무 패키지도 추가하지 않았다.

## 4. 한계

- **입력 형식.** JSON만 지원한다. 지원 버전은 OpenAPI 3.0.x, 3.1.x다. Swagger 2.0이나 3.2 지원은 어댑터 구조로 추가할 수 있지만 아직 구현하지 않았다. YAML, Swagger 2.0, 여러 파일로 나뉜 스펙(외부 `$ref`)은 지원하지 않는다. 미리 3.x 단일 JSON으로 만들어야 한다.
- **`$ref` 위치.** `#/components/{schemas,responses,parameters,requestBodies,headers}/<이름>`만 지원한다. 스키마 내부 경로(`.../Pet/properties/name`), `#/paths/...`, `$defs`, `$id`/`$anchor`, `$dynamicRef`, path item `$ref`는 오류를 내거나 무시한다.
- **반영하지 않는 키워드.** `not`, `prefixItems`(튜플), `patternProperties`, `if/then/else`, `dependentSchemas`, `unevaluated*`, `contains`, `propertyNames`는 경고만 낸다. `discriminator`의 한계도 있다. `$ref`가 아닌 인라인 멤버에는 판별 값을 넣지 않고 경고만 낸다. 부모 스키마 자체를 자식들의 유니온으로 바꾸지 않는다. 부모가 `oneOf`로 자식을 나열하고 자식이 `allOf`로 부모를 참조하는 구조는 바로 돌아오는 순환이라 `unknown`이 된다.
- **readOnly/writeOnly.** 요청·응답 본문에서만 나눈다. 파라미터, 헤더, `components["schemas"]`는 전체 타입이다. 속성 스키마에 붙은 표시만 본다. 스키마 자체(`components.schemas.X`)에 붙은 `readOnly`나 `items` 안의 표시는 보지 않는다. 빠진 속성 대신 `readonly` 수식어를 붙이지도 않는다.
- **format.** `date-time`, `binary` 등의 format은 모두 기본 타입(`string`, `number`)으로 나온다. `Date`나 `Blob`으로 바꾸지 않는다.
- **오브젝트/배열 리터럴의 enum, const.** `unknown`으로 둔다.
- **바로 돌아오는 순환 스키마.** `unknown`이 되어 그 스키마의 타입 정보가 사라진다(경고가 나온다).
- **`additionalProperties`와 속성이 함께 있는 객체.** 인덱스 시그니처가 속성 타입까지 포함하도록 넓어지므로, 임의 키의 값 타입이 실제보다 느슨하다.
- **생성하지 않는 것.** `webhooks`(경고), `callbacks`, `links`, `securitySchemes`, 런타임 코드(fetch 클라이언트).
- **헤더 이름 대소문자.** HTTP 헤더는 대소문자를 구분하지 않지만 타입에서는 스펙에 적힌 그대로 구분한다.
- **런타임.** Node 20 이상. Node가 바뀌어도 출력이 같도록 설계했지만, `JSON.stringify`, `Number` → 문자열 변환처럼 표준이 정한 동작에 기대고 있다.
