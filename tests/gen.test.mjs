// 실행: 저장소 루트에서 `node --test`
// golden 갱신(출력이 바뀌는 수정을 한 뒤, diff를 직접 검토할 것): `UPDATE_GOLDEN=1 node --test`
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join, basename } from 'node:path';
import * as nodeModule from 'node:module';
import { generate, GenError } from '../gen.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = dirname(here);
const genPath = join(root, 'gen.mjs');
const fixtures = readdirSync(join(here, 'fixtures')).filter((f) => f.endsWith('.json')).sort();

const doc = (extra) => JSON.stringify({ openapi: '3.1.0', info: { title: 't', version: '1' }, paths: {}, ...extra });
const schemasDoc = (schemas) => doc({ components: { schemas } });

/** Node 내장 타입 스트리퍼로 TS 문법 오류가 없는지 확인합니다(타입 검사는 tsc 몫). */
function assertParsesAsTs(src) {
  if (typeof nodeModule.stripTypeScriptTypes !== 'function') return;
  assert.doesNotThrow(() => nodeModule.stripTypeScriptTypes(src));
}

// ── golden ──
for (const f of fixtures) {
  test(`golden: ${f}`, () => {
    const name = basename(f, '.json');
    const { output } = generate(readFileSync(join(here, 'fixtures', f), 'utf8'));
    const goldenPath = join(here, 'golden', `${name}.ts`);
    if (process.env.UPDATE_GOLDEN === '1') writeFileSync(goldenPath, output);
    assert.equal(output, readFileSync(goldenPath, 'utf8'));
    assertParsesAsTs(output);
  });
}

// ── 결정성 ──
test('결정성: 같은 입력을 두 번 생성하면 바이트 단위로 같다', () => {
  for (const f of fixtures) {
    const text = readFileSync(join(here, 'fixtures', f), 'utf8');
    const a = generate(text);
    const b = generate(text);
    assert.equal(a.output, b.output);
    assert.deepEqual(a.warnings, b.warnings);
  }
});

test('결정성: CLI를 별도 프로세스로 두 번 실행해도 stdout 바이트가 같다', () => {
  for (const f of fixtures) {
    const run = () => spawnSync(process.execPath, [genPath, join(here, 'fixtures', f)], { encoding: 'buffer' });
    const a = run();
    const b = run();
    assert.equal(a.status, 0, a.stderr.toString());
    assert.ok(Buffer.compare(a.stdout, b.stdout) === 0);
    assert.ok(Buffer.compare(a.stderr, b.stderr) === 0);
  }
});

test('CLI --check: 같으면 0, 다르면 1', () => {
  const fixture = join(here, 'fixtures', 'petstore-3.0.json');
  const ok = spawnSync(process.execPath, [genPath, fixture, '-o', join(here, 'golden', 'petstore-3.0.ts'), '--check']);
  assert.equal(ok.status, 0, ok.stderr.toString());
  const ng = spawnSync(process.execPath, [genPath, fixture, '-o', join(here, 'golden', 'features-3.1.ts'), '--check']);
  assert.equal(ng.status, 1);
});

test('키 순서: 정수처럼 보이는 키도 스키마에 적힌 순서를 유지한다', () => {
  const text = '{"openapi":"3.1.0","info":{"title":"t","version":"1"},"paths":{},"components":{"schemas":{"X":{"type":"object","properties":{"b":{"type":"string"},"404":{"type":"string"},"a":{"type":"string"},"200":{"type":"string"}}}}}}';
  const { output } = generate(text);
  const order = [...output.matchAll(/^ {12}("?[\w]+"?)\?:/gm)].map((m) => m[1]);
  assert.deepEqual(order, ['b', '"404"', 'a', '"200"']);
});

// ── 이스케이프 ──
test('이스케이프: description의 */ 는 주석을 닫지 못한다', () => {
  const { output } = generate(schemasDoc({
    X: { description: 'evil */ export const pwned = 1; /*', type: 'object', properties: { a: { type: 'string', description: 'x*/y' } } },
  }));
  assert.ok(!output.includes('evil */'));
  assert.ok(output.includes('evil *\\/ export const pwned = 1; /*'));
  assert.ok(output.includes('x*\\/y'));
  // 주석 밖에 export 문이 생기지 않았는지: 생성되는 export는 paths, components 두 개뿐이어야 함
  const stripped = output.replace(/\/\*\*[\s\S]*?\*\//g, '');
  assert.equal((stripped.match(/export /g) || []).length, 2);
  assertParsesAsTs(output);
});

test('이스케이프: 여러 줄 description, CRLF, U+2028도 각 줄이 주석 안에 머문다', () => {
  const { output } = generate(schemasDoc({ X: { type: 'string', description: 'a\r\nb c */ d\n\n' } }));
  assert.match(output, /\/\*\*\n {9}\* a\n {9}\* b\n {9}\* c \*\\\/ d\n {9}\*\/\n {8}X: string;/);
  assertParsesAsTs(output);
});

test('이스케이프: 식별자가 아닌 속성 이름은 따옴표로 감싼다', () => {
  const names = ['ok_name', '$dollar', 'kebab-case', 'has space', '1lead', 'q"uote', 'back\\slash', 'new\nline', '', '한글', '__proto__'];
  const { output } = generate(schemasDoc({
    X: { type: 'object', required: names, properties: Object.fromEntries(names.map((n) => [n, { type: 'string' }])) },
  }));
  assert.ok(output.includes('        ok_name: string;'));
  assert.ok(output.includes('        $dollar: string;'));
  assert.ok(output.includes('        "kebab-case": string;'));
  assert.ok(output.includes('        "has space": string;'));
  assert.ok(output.includes('        "1lead": string;'));
  assert.ok(output.includes('        "q\\"uote": string;'));
  assert.ok(output.includes('        "back\\\\slash": string;'));
  assert.ok(output.includes('        "new\\nline": string;'));
  assert.ok(output.includes('        "": string;'));
  assert.ok(output.includes('        "한글": string;'));
  assert.ok(output.includes('        __proto__: string;'));
  assertParsesAsTs(output);
});

test('이스케이프: enum 문자열과 컴포넌트·경로 이름도 문자열 리터럴로 안전하게 나온다', () => {
  const { output } = generate(doc({
    paths: { '/a"b/{x}': { get: { responses: { '200': { description: 'ok' } } } } },
    components: { schemas: { 'Bad"Name': { enum: ['*/', '"', '\\', ' '] } } },
  }));
  assert.ok(output.includes('"/a\\"b/{x}": {'));
  assert.ok(output.includes('"Bad\\"Name": "*/" | "\\"" | "\\\\" | " ";'));
  assertParsesAsTs(output);
});

// ── 오류 ──
const rejects = (text, re) => assert.throws(() => generate(text), (e) => e instanceof GenError && re.test(e.message));

test('오류: Swagger 2.0 입력은 명확한 메시지로 거부한다', () => {
  rejects(JSON.stringify({ swagger: '2.0', info: {}, paths: {} }), /Swagger 2\.0 문서입니다.*OpenAPI 3\.0\/3\.1만 지원/);
});

test('오류: 지원하지 않는 openapi 버전', () => {
  rejects(JSON.stringify({ openapi: '4.0.0' }), /지원하지 않는 openapi 버전/);
  rejects(JSON.stringify({ info: {} }), /지원하지 않는 openapi 버전/);
});

test('오류: YAML(또는 JSON 객체가 아닌 입력)은 거부한다', () => {
  rejects('openapi: 3.0.0\ninfo:\n  title: x\n', /JSON만 지원/);
});

test('오류: 외부 URL·파일 $ref는 따라가지 않는다', () => {
  rejects(schemasDoc({ X: { $ref: 'https://example.com/schema.json#/X' } }), /외부 \$ref.*따라가지 않습니다/);
  rejects(schemasDoc({ X: { $ref: './other.json#/components/schemas/Y' } }), /외부 \$ref/);
  rejects(schemasDoc({ X: { type: 'object', properties: { a: { $ref: 'file:///etc/passwd' } } } }), /외부 \$ref/);
});

test('오류: 없는 대상, 지원하지 않는 로컬 위치, 잘못된 섹션을 가리키는 $ref', () => {
  rejects(schemasDoc({ X: { $ref: '#/components/schemas/Missing' } }), /\$ref 대상이 없습니다/);
  rejects(schemasDoc({ X: { $ref: '#/paths/~1a' } }), /지원하지 않는 \$ref 위치/);
  rejects(schemasDoc({ X: { $ref: '#/components/schemas/Y/properties/a' }, Y: { type: 'object' } }), /지원하지 않는 \$ref 위치/);
  rejects(doc({ components: { schemas: { X: { $ref: '#/components/responses/R' } }, responses: { R: { description: 'r' } } } }), /#\/components\/schemas\/\.\.\. 를 가리키는/);
});

test('오류: 중복 키, 잘못된 JSON', () => {
  rejects('{"openapi":"3.0.0","openapi":"3.1.0"}', /중복된 키/);
  rejects('{"openapi": "3.0.0",}', /JSON 파싱 오류/);
});

test('오류: 너무 깊은 중첩은 스택 오버플로 대신 GenError', () => {
  rejects('{"a":' + '['.repeat(2000) + ']'.repeat(2000) + '}', /중첩이/);
});

// ── 순환 ──
test('순환: 파라미터/응답 $ref 순환은 멈추지 않고 오류로 끝난다', () => {
  rejects(doc({ components: { parameters: { A: { $ref: '#/components/parameters/B' }, B: { $ref: '#/components/parameters/A' } } } }), /순환 \$ref/);
  rejects(doc({ components: { responses: { A: { $ref: '#/components/responses/A' } } } }), /순환 \$ref/);
});

test('순환: 스키마 재귀는 참조로 표현되고, 바로 돌아오는 순환은 unknown + 경고', () => {
  const { output, warnings } = generate(schemasDoc({
    Node: { type: 'object', properties: { next: { $ref: '#/components/schemas/Node' } } },
    A: { $ref: '#/components/schemas/B' },
    B: { oneOf: [{ $ref: '#/components/schemas/A' }, { type: 'string' }] },
    L: { type: 'array', items: { $ref: '#/components/schemas/L' } },
  }));
  assert.ok(output.includes('next?: components["schemas"]["Node"];'));
  assert.ok(output.includes('        A: unknown;'));
  assert.ok(output.includes('        B: unknown;'));
  assert.ok(output.includes('        L: unknown;'));
  assert.equal(warnings.length, 3);
});

// ── 변환 규칙 몇 가지 ──
test('nullable(3.0)과 type 배열의 null(3.1)', () => {
  const { output } = generate(JSON.stringify({
    openapi: '3.0.3', info: { title: 't', version: '1' }, paths: {},
    components: { schemas: { A: { type: 'string', nullable: true }, B: { allOf: [{ $ref: '#/components/schemas/A' }], nullable: true } } },
  }));
  assert.ok(output.includes('A: string | null;'));
  assert.ok(output.includes('B: components["schemas"]["A"] | null;'));
  const v31 = generate(schemasDoc({ C: { type: ['integer', 'null'] } })).output;
  assert.ok(v31.includes('C: number | null;'));
});

test('교차 타입 안의 합집합은 괄호로 감싼다', () => {
  const { output } = generate(schemasDoc({
    X: { type: 'object', properties: { a: { type: 'string' } }, oneOf: [{ type: 'object' }, { type: 'string' }] },
  }));
  assert.match(output, /X: \{\n {12}a\?: string;\n {8}\} & \(\{\n {12}\[key: string\]: unknown;\n {8}\} \| string\);/);
});
