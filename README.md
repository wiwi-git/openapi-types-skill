# openapi-types (Claude Code · Codex 스킬)

OpenAPI 3.0/3.1 JSON 스키마를 TypeScript 타입으로 변환하는 에이전트 스킬입니다. Agent Skills 형식(`SKILL.md` + 스크립트)이라 **Claude Code와 OpenAI Codex가 같은 파일을 그대로** 씁니다.

- 변환은 `gen.mjs`와 `lib/`의 스크립트가 합니다. **npm 의존성이 0개**이고 Node 내장 모듈만 씁니다(Node 20 이상).
- 같은 입력이면 바이트 단위로 같은 출력이 나옵니다. 에이전트는 스크립트를 실행하고 `tsc`로 검증하고, 필요하면 스크립트를 고치는 역할만 합니다.
- 왜 만들었는지, 어떻게 설계했는지는 [PROCESS.md](PROCESS.md)에 있습니다.

## 입력 조건

- **OpenAPI 3.0.x / 3.1.x, JSON 파일 하나**만 받습니다. YAML, Swagger 2.0은 받지 않습니다.
- 스펙이 URL에 있으면 먼저 파일로 내려받은 뒤 생성합니다. 생성기는 네트워크에 접근하지 않습니다.

  ```bash
  curl -fsSL https://api.example.com/v3/api-docs -o openapi.json
  ```

- **여러 파일로 쪼개진 스펙은 지원하지 않습니다.** 스펙 안에 다른 파일이나 URL을 가리키는 `$ref`가 있으면 생성기가 오류를 내고 멈춥니다. 예: `"$ref": "./models/pet.json"`, `"$ref": "https://example.com/common.json#/Error"`. URL 하나를 내려받는 것으로도 해결되지 않습니다. 생성기가 참조된 파일을 따라가지 않기 때문입니다. 스펙에 적힌 임의의 주소나 파일에 접근하지 않으려고 일부러 그렇게 만들었습니다.
  - 해결 방법: **하나로 합쳐진(번들된) JSON**을 받으세요. 서버 프레임워크가 제공하는 스펙 주소(Spring springdoc `/v3/api-docs`, FastAPI `/openapi.json`, ASP.NET Swashbuckle `/swagger/v1/swagger.json` 등)는 보통 이미 합쳐진 JSON을 줍니다. 스펙 파일을 직접 나눠 관리한다면, 그 팀에 합쳐진 파일을 요청하거나 이미 신뢰하는 도구로 합친 뒤 사용하세요.
  - 같은 문서 안의 참조(`#/components/schemas/Pet` 형식)는 정상적으로 처리됩니다.

## TypeScript 버전 호환

생성기 자체는 TypeScript가 필요 없습니다(Node만 있으면 됩니다). 생성된 타입 파일은 아래 버전에서 `--strict`로 검사했습니다(생성기 2.1.0 기준).

| TypeScript | 생성된 파일 검사 | 의미 검사(`tests/typecheck/usage.ts`) |
| --- | --- | --- |
| 4.0.8 | 통과 | 통과 |
| 4.9.5 | 통과 | 통과 |
| 5.9.3 | 통과 | 통과 |
| 6.0.3 | 통과 | 통과 |
| 7.0.2 (Go 네이티브) | 통과 | 통과 |

생성된 파일은 `interface`, 유니온·교차 타입, 리터럴 타입, 인덱스 접근 타입, `Record`, `unknown`만 씁니다. 이 중 `unknown`이 가장 늦게(3.0) 생긴 기능이라 이론상 TypeScript 3.0 이상에서 동작합니다. 3.x에서 실제로 돌려 보지는 않았습니다. 저장소 자체의 검증 설정(`tests/tsconfig.json`)은 `.ts` 확장자 import 때문에 TypeScript 5.0 이상이 필요합니다.

## 구성

```
SKILL.md                 스킬 정의(Claude Code와 Codex가 읽는 실행 절차)
agents/openai.yaml       Codex 전용 선택 메타데이터(표시 이름, 호출 정책). Claude Code는 무시
gen.mjs                  진입점(CLI). 파싱 → 버전 어댑터 선택 → 타입 출력
lib/json.mjs             키 순서를 보존하는 JSON 파서
lib/versions/            버전별 어댑터(OpenAPI 3.0, 3.1)와 레지스트리. 새 버전은 여기에 추가
lib/emit.mjs             버전에 의존하지 않는 타입 출력기
lib/errors.mjs           오류 타입
tests/gen.test.mjs       node --test 테스트
tests/fixtures/*.json    예제 스키마
tests/golden/*.ts        기대 출력(golden file)
tests/typecheck/usage.ts 생성된 타입의 의미를 tsc로 확인
tests/tsconfig.json
```

## 공유와 설치

npm 레지스트리를 거치지 않고 **git 저장소 주소로 공유하고, 커밋 해시로 고정**합니다. `package.json`도, `postinstall` 같은 설치 스크립트도 없습니다. 설치는 파일을 복사하는 것으로 끝나고, 실행되는 코드는 직접 읽을 수 있는 `gen.mjs`와 `lib/*.mjs`뿐입니다.

### 공유하는 쪽

1. 이 저장소를 사내 git 서버나 GitHub에 올립니다.
2. 검증한 커밋의 해시를 확인합니다.

   ```bash
   git rev-parse HEAD
   ```

3. 저장소 주소와 **전체 커밋 해시(40자)**를 함께 전달합니다. 브랜치나 태그 이름만 전달하지 마세요. 브랜치와 태그는 나중에 다른 커밋을 가리키도록 바뀔 수 있습니다.

### 받는 쪽: 개인 스킬로 설치 (`~/.claude/skills/`)

모든 프로젝트에서 쓸 수 있습니다.

```bash
git clone <저장소 주소> ~/.claude/skills/openapi-types
```

```bash
git -C ~/.claude/skills/openapi-types checkout --detach <커밋 해시>
```

```bash
git -C ~/.claude/skills/openapi-types rev-parse HEAD
```

마지막 명령의 출력이 전달받은 해시와 같은지 확인합니다.

### 받는 쪽: 프로젝트 스킬로 설치 (`<프로젝트>/.claude/skills/`)

팀이 같은 버전을 쓰도록 프로젝트 저장소에 함께 넣는 방법입니다. 둘 중 하나를 고릅니다.

**A. 파일을 복사해 커밋하기 (가장 단순함)**

```bash
git clone <저장소 주소> /tmp/openapi-types
```

```bash
git -C /tmp/openapi-types checkout --detach <커밋 해시>
```

```bash
mkdir -p .claude/skills/openapi-types && cp -R /tmp/openapi-types/{SKILL.md,gen.mjs,lib,agents,README.md,PROCESS.md} .claude/skills/openapi-types/
```

커밋 메시지에 출처 저장소와 해시를 적어 두면 나중에 어느 버전인지 추적할 수 있습니다. 테스트까지 함께 두려면 `tests/`도 복사합니다.

**B. git submodule (해시가 상위 저장소에 기록됨)**

```bash
git submodule add <저장소 주소> .claude/skills/openapi-types
```

```bash
git -C .claude/skills/openapi-types checkout --detach <커밋 해시>
```

```bash
git add .claude/skills/openapi-types && git commit -m "Pin openapi-types skill to <커밋 해시>"
```

### 받는 쪽: Codex

Codex는 같은 `SKILL.md`를 읽습니다. 설치 위치만 다릅니다.

| 범위 | Claude Code | Codex |
| --- | --- | --- |
| 개인(모든 프로젝트) | `~/.claude/skills/openapi-types` | `~/.agents/skills/openapi-types` |
| 프로젝트 | `<프로젝트>/.claude/skills/openapi-types` | `<프로젝트>/.agents/skills/openapi-types` |

폴더 이름은 `SKILL.md`의 `name`과 같은 `openapi-types`로 둡니다.

**Codex 개인 스킬로 설치**

```bash
git clone <저장소 주소> ~/.agents/skills/openapi-types
```

```bash
git -C ~/.agents/skills/openapi-types checkout --detach <커밋 해시>
```

**Codex 프로젝트 스킬로 설치.** 위의 A(복사) 또는 B(submodule) 방법에서 경로만 `.agents/skills/openapi-types`로 바꿉니다.

```bash
git submodule add <저장소 주소> .agents/skills/openapi-types
```

**Claude Code와 Codex를 함께 쓰는 경우.** 사본을 하나만 두고 Codex 쪽은 심볼릭 링크로 연결하면, 두 에이전트가 항상 같은 커밋을 씁니다. Codex는 심볼릭 링크로 된 스킬 폴더를 따라가서 읽습니다.

```bash
mkdir -p ~/.agents/skills && ln -s ~/.claude/skills/openapi-types ~/.agents/skills/openapi-types
```

프로젝트 스킬이라면 이렇게 연결합니다. 상대 경로 링크라서 저장소를 다른 곳에 클론해도 유지됩니다.

```bash
mkdir -p .agents/skills && ln -s ../../.claude/skills/openapi-types .agents/skills/openapi-types
```

Codex에서는 `/skills` 목록에서 고르거나 `$openapi-types`로 직접 부를 수 있습니다. 요청이 스킬 이름과 맞으면 Codex가 알아서 고르기도 합니다. Codex CLI 버전이나 설정(`omit_skill_descriptions`)에 따라 처음 보여 주는 스킬 목록에서 description이 빠질 수 있습니다. 자동 선택이 잘 안 되면 `$openapi-types`로 부르세요. 설치가 제대로 됐는지는 모델을 호출하지 않는 `codex debug prompt-input`의 출력에 `openapi-types`가 있는지로 확인할 수 있습니다.

### 설치 후 확인

```bash
cd ~/.claude/skills/openapi-types && node --test
```

모든 테스트가 통과해야 합니다. Claude Code는 다시 시작하면 스킬 목록에 `openapi-types`가 보입니다. Codex는 변경을 자동으로 감지하고, 안 보이면 다시 시작합니다. Codex 경로에 설치했다면 `cd ~/.agents/skills/openapi-types && node --test`로 확인합니다.

### 업데이트

새 해시를 전달받았으면 그 해시를 checkout합니다. 업데이트 전에 변경 내용을 확인하세요.

```bash
git -C ~/.claude/skills/openapi-types fetch
```

```bash
git -C ~/.claude/skills/openapi-types diff HEAD <새 커밋 해시> -- gen.mjs lib
```

```bash
git -C ~/.claude/skills/openapi-types checkout --detach <새 커밋 해시>
```

## 무료로 쓰기 (Claude Code 없이 직접 실행)

Claude Code는 유료 구독(Pro/Max/Team/Enterprise)이나 API 키가 있어야 쓸 수 있습니다. 하지만 변환 자체는 `gen.mjs`가 하므로 **Node(20 이상)만 있으면 무료로 같은 결과**를 얻습니다. Claude Code에서 스킬로 실행한 결과와 바이트 단위로 같습니다.

1. 저장소를 받고 공유받은 커밋 해시로 고정합니다(위 "공유와 설치"와 같음). 위치는 어디든 됩니다.

   ```bash
   git clone https://github.com/wiwi-git/openapi-types-skill.git ~/tools/openapi-types
   ```

   ```bash
   git -C ~/tools/openapi-types checkout --detach <커밋 해시>
   ```

2. 아래 "직접 실행"의 명령으로 타입을 생성하고 확인합니다.

Claude가 대신 해 주던 일은 직접 합니다.

- 타입 검사: 프로젝트에 TypeScript가 있으면 `npx --no-install tsc --noEmit --strict --skipLibCheck src/api/schema.ts`
- 경고 확인: stderr의 `경고:` 줄을 읽고, 반영되지 않은 키워드가 문제가 되는지 판단합니다.
- 스크립트가 처리하지 못하는 스펙: 이슈로 남기거나 [SKILL.md](SKILL.md)의 "스크립트가 처리하지 못하는 패턴이 나오면" 절차대로 직접 고칩니다.

## 직접 실행

```bash
node gen.mjs openapi.json -o src/api/schema.ts
```

```bash
node gen.mjs openapi.json -o src/api/schema.ts --check
```

`--check`는 다시 생성한 결과가 기존 파일과 바이트 단위로 같은지 확인합니다. CI에서 "생성된 타입이 스펙과 어긋나지 않았는지" 검사하는 데 쓸 수 있습니다. 다르면 종료 코드가 1입니다.

## 개발

```bash
node --test
```

```bash
npx --no-install tsc -p tests/tsconfig.json
```

새 OpenAPI/Swagger 버전을 지원하려면 [lib/versions/README.md](lib/versions/README.md)의 절차를 따르세요. 어댑터 파일 하나를 추가하고 레지스트리에 등록하면 됩니다.

golden 파일을 갱신할 때는 `UPDATE_GOLDEN=1 node --test`를 실행한 뒤 `git diff tests/golden`을 직접 검토하세요.
