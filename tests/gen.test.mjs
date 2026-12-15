// 실행: 저장소 루트에서 `node --test`
// golden 갱신(출력이 바뀌는 수정을 한 뒤, diff를 직접 검토할 것): `UPDATE_GOLDEN=1 node --test`
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, readdirSync, mkdtempSync, symlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join, basename } from 'node:path';
import * as nodeModule from 'node:module';
import { generate, GenError, ADAPTERS, UNSUPPORTED, detectAdapter, parseJson, keysOf, orderedObject, setKey } from '../gen.mjs';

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
  // 주석 밖에 export 문이 생기지 않았는지: 생성되는 export는 paths, components, readSchemas, writeSchemas, operations 다섯 개뿐
  const stripped = output.replace(/\/\*\*[\s\S]*?\*\//g, '');
  assert.deepEqual(stripped.match(/^export \w+ \w+/gm), [
    'export type paths', 'export interface components', 'export type readSchemas', 'export type writeSchemas', 'export type operations',
  ]);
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
  rejects(JSON.stringify({ swagger: '2.0', info: {}, paths: {} }), /Swagger 2\.0 문서입니다.*OpenAPI 3\.0\.x \/ OpenAPI 3\.1\.x만 지원/);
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

// ── 버전 어댑터 ──
test('어댑터 계약: 필수 필드가 있고 id가 겹치지 않는다', () => {
  const ids = new Set();
  for (const a of ADAPTERS) {
    assert.equal(typeof a.id, 'string');
    assert.equal(typeof a.label, 'string');
    for (const fn of ['detect', 'headerLine', 'normalize']) assert.equal(typeof a[fn], 'function', `${a.id}.${fn}`);
    assert.ok(!ids.has(a.id), `중복 id ${a.id}`);
    ids.add(a.id);
  }
});

test('어댑터 판별: 예제마다 정확히 하나의 어댑터가 고른다', () => {
  const expected = { 'petstore-3.0.json': 'openapi-3.0', 'features-3.1.json': 'openapi-3.1' };
  for (const f of fixtures) {
    const d = parseJson(readFileSync(join(here, 'fixtures', f), 'utf8'));
    assert.equal(ADAPTERS.filter((a) => a.detect(d)).length, 1, f);
    if (expected[f]) assert.equal(detectAdapter(d).id, expected[f]);
  }
  for (const v of ['3.0', '3.0.0', '3.0.4', '3.1', '3.1.1']) assert.equal(ADAPTERS.filter((a) => a.detect({ openapi: v })).length, 1, v);
  for (const v of ['3.2.0', '3.10.0', '2.0', '3.0.0-rc', 3.0]) assert.equal(ADAPTERS.filter((a) => a.detect({ openapi: v })).length, 0, String(v));
});

test('어댑터 판별: 두 어댑터가 동시에 고르면 오류', () => {
  const greedy = { id: 'greedy', label: 'Greedy', detect: () => true, headerLine: () => 'x', normalize: (d) => d };
  assert.throws(() => generate(schemasDoc({}), { adapters: [...ADAPTERS, greedy] }), /여러 버전 어댑터.*openapi-3\.1, greedy/);
});

// 새 버전을 추가하는 방법의 예시이자 확장성 테스트.
// 장난감 "Swagger 2.0(definitions만)" 어댑터를 끼워 넣어, 출력기를 고치지 않고 새 버전을 지원할 수 있는지 본다.
test('확장성: 레지스트리에 어댑터를 추가하면 출력기 수정 없이 새 버전을 처리한다', () => {
  const rewriteRefs = (v) => {
    if (Array.isArray(v)) return v.map(rewriteRefs);
    if (v === null || typeof v !== 'object') return v;
    return orderedObject(keysOf(v).map((k) => [k, k === '$ref' && typeof v[k] === 'string'
      ? v[k].replace(/^#\/definitions\//, '#/components/schemas/') : rewriteRefs(v[k])]));
  };
  const toySwagger2 = {
    id: 'toy-swagger-2.0',
    label: 'Swagger 2.0 (definitions만)',
    detect: (d) => d.swagger === '2.0',
    headerLine: (d) => `swagger: ${d.swagger}`,
    normalize: (d, { warn }) => {
      if ('paths' in d) warn('#/paths', '장난감 어댑터라 paths는 버립니다');
      const m = orderedObject([['openapi', '3.0.3']]);
      setKey(m, 'components', orderedObject([['schemas', rewriteRefs(d.definitions)]]));
      return m;
    },
  };
  const text = JSON.stringify({
    swagger: '2.0', paths: {},
    definitions: { Pet: { type: 'object', required: ['id'], properties: { id: { type: 'integer' }, owner: { $ref: '#/definitions/User' } } }, User: { type: 'string', enum: ['a', 'b'] } },
  });
  // 기본 레지스트리에서는 Swagger 2.0을 거부
  assert.throws(() => generate(text), /Swagger 2\.0 문서입니다/);
  // 어댑터를 추가하고 UNSUPPORTED에서 빼면 처리된다
  const opts = { adapters: [...ADAPTERS, toySwagger2], unsupported: UNSUPPORTED.filter((u) => !u.detect({ swagger: '2.0' })) };
  const r = generate(text, opts);
  assert.equal(r.adapter, 'toy-swagger-2.0');
  assert.ok(r.output.includes('// swagger: 2.0\n'));
  assert.ok(r.output.includes('            owner?: components["schemas"]["User"];'));
  assert.ok(r.output.includes('        User: "a" | "b";'));
  assert.deepEqual(r.warnings, ['#/paths: 장난감 어댑터라 paths는 버립니다']);
  assert.equal(generate(text, opts).output, r.output);
  assertParsesAsTs(r.output);
});

test('orderedObject: 정수형 키도 넣은 순서를 지키고, setKey는 기존 키 위치를 유지한다', () => {
  const o = orderedObject([['b', 1], ['200', 2], ['a', 3], ['10', 4]]);
  setKey(o, '200', 'x');
  setKey(o, 'z', 5);
  assert.deepEqual(keysOf(o), ['b', '200', 'a', '10', 'z']);
  assert.equal(o['200'], 'x');
});

// ── operations ──
const op = (operationId, extra = {}) => ({ ...(operationId === undefined ? {} : { operationId }), responses: { '200': { description: 'ok' } }, ...extra });

test('operations: operationId가 있으면 operations로 옮기고 paths에서 참조한다', () => {
  const { output } = generate(doc({ paths: {
    '/a': { get: op('getA', { summary: 'Get A' }), post: op(undefined) },
    '/b': { delete: op('delete-b') },
  } }));
  assert.ok(output.includes('        /** Get A */\n        get: operations["getA"];'));
  assert.match(output, /\n {8}post: \{\n {12}responses: \{/);
  assert.ok(output.includes('        delete: operations["delete-b"];'));
  assert.match(output, /export interface operations \{\n {4}\/\*\* Get A \*\/\n {4}getA: \{\n {8}responses: \{/);
  assert.ok(output.includes('\n    "delete-b": {\n'));
  assertParsesAsTs(output);
});

test('operations: operationId 중복과 잘못된 값은 오류', () => {
  rejects(doc({ paths: { '/a': { get: op('same') }, '/b': { get: op('same') } } }), /operationId "same"가 중복됩니다\(먼저 나온 곳: #\/paths\/~1a\/get\)/);
  rejects(doc({ paths: { '/a': { get: op('') } } }), /operationId는 비어 있지 않은 문자열/);
  rejects(doc({ paths: { '/a': { get: op(42) } } }), /operationId는 비어 있지 않은 문자열/);
});

// ── readOnly / writeOnly ──
const rwDoc = (schemas, paths = {}) => doc({ paths, components: { schemas } });
const body = (schema) => ({ requestBody: { content: { 'application/json': { schema } } }, responses: { '200': { description: 'ok', content: { 'application/json': { schema } } } } });

test('readOnly/writeOnly: 요청에는 readOnly를, 응답에는 writeOnly를 뺀 뷰를 쓴다(required여도)', () => {
  const { output } = generate(rwDoc({
    User: { type: 'object', required: ['id', 'password', 'name'], properties: {
      id: { type: 'string', readOnly: true }, password: { type: 'string', writeOnly: true }, name: { type: 'string' } } },
  }, { '/u': { post: body({ $ref: '#/components/schemas/User' }) } }));
  // 전체 타입은 그대로
  assert.match(output, /User: \{\n {12}id: string;\n {12}password: string;\n {12}name: string;\n {8}\};/);
  assert.match(output, /export interface readSchemas \{\n {4}User: \{\n {8}id: string;\n {8}name: string;\n {4}\};\n\}/);
  assert.match(output, /export interface writeSchemas \{\n {4}User: \{\n {8}password: string;\n {8}name: string;\n {4}\};\n\}/);
  assert.match(output, /requestBody\?: \{\n {16}content: \{\n {20}"application\/json": writeSchemas\["User"\];/);
  assert.ok(output.includes('"application/json": readSchemas["User"];'));
  assertParsesAsTs(output);
});

test('readOnly/writeOnly: 참조를 따라 영향이 전파되고, 영향 없는 스키마는 components를 그대로 참조한다', () => {
  const { output } = generate(rwDoc({
    Secret: { type: 'object', properties: { pw: { type: 'string', writeOnly: true }, hint: { type: 'string' } } },
    Holder: { type: 'object', properties: { s: { $ref: '#/components/schemas/Secret' }, list: { type: 'array', items: { $ref: '#/components/schemas/Plain' } } } },
    Wrapper: { allOf: [{ $ref: '#/components/schemas/Holder' }] },
    Plain: { type: 'object', properties: { x: { type: 'string' } } },
  }));
  assert.match(output, /export interface readSchemas \{\n {4}Secret: [\s\S]*\n {4}Holder: \{\n {8}s\?: readSchemas\["Secret"\];\n {8}list\?: components\["schemas"\]\["Plain"\]\[\];\n {4}\};\n {4}Wrapper: readSchemas\["Holder"\];\n\}/);
  assert.ok(!/readSchemas \{[\s\S]*Plain:/.test(output));
  assert.ok(output.includes('export type writeSchemas = Record<string, never>;'));
  assertParsesAsTs(output);
});

test('readOnly/writeOnly: 3.1의 $ref 옆 readOnly, 인라인 요청 스키마, additionalProperties 인덱스', () => {
  const { output } = generate(rwDoc({
    Id: { type: 'string' },
    M: { type: 'object', properties: { id: { $ref: '#/components/schemas/Id', readOnly: true }, n: { type: 'number' } }, additionalProperties: { type: 'boolean' } },
  }, { '/m': { post: body({ type: 'object', required: ['at'], properties: { at: { type: 'string', readOnly: true }, v: { type: 'integer' } } }) } }));
  assert.match(output, /export interface writeSchemas \{\n {4}M: \{\n {8}n\?: number;\n {8}\[key: string\]: boolean \| number \| undefined;\n {4}\};\n\}/);
  // 인라인 요청 스키마에서도 readOnly 속성 at이 빠지고, 응답 쪽에는 남는다
  assert.match(output, /requestBody\?: \{\n {16}content: \{\n {20}"application\/json": \{\n {24}v\?: number;\n {20}\};/);
  assert.match(output, /"application\/json": \{\n {28}at: string;\n {28}v\?: number;/);
  assertParsesAsTs(output);
});

test('readOnly/writeOnly: 모든 속성이 빠지면 보낼 속성이 없는 Record<string, never>가 된다', () => {
  const { output } = generate(rwDoc({ R: { type: 'object', properties: { id: { type: 'string', readOnly: true } } } }));
  assert.match(output, /export interface writeSchemas \{\n {4}R: Record<string, never>;\n\}/);
});

// ── discriminator ──
test('discriminator: oneOf $ref 멤버에 mapping 키(없으면 스키마 이름)를 판별 값으로 붙인다', () => {
  const { output, warnings } = generate(rwDoc({
    A: { type: 'object', properties: { kind: { type: 'string' } } },
    B: { type: 'object', properties: { kind: { type: 'string' } } },
    C: { type: 'object', properties: { kind: { type: 'string' } } },
    U: {
      oneOf: [{ $ref: '#/components/schemas/A' }, { $ref: '#/components/schemas/B' }, { $ref: '#/components/schemas/C' }, { type: 'string' }],
      discriminator: { propertyName: 'kind', mapping: { a1: 'A', a2: '#/components/schemas/A', b: 'B' } },
    },
  }));
  assert.ok(output.includes('U: components["schemas"]["A"] & {\n            kind: "a1" | "a2";\n        } | components["schemas"]["B"] & {\n            kind: "b";\n        } | components["schemas"]["C"] & {\n            kind: "C";\n        } | string;'));
  assert.deepEqual(warnings, ['#/components/schemas/U/oneOf/3: discriminator가 있지만 $ref가 아닌 멤버라 판별 값을 넣지 않습니다']);
  assertParsesAsTs(output);
});

test('discriminator: allOf로 부모를 상속한 자식에 판별 값을 넣고, 상위 oneOf와 값이 충돌하지 않는다', () => {
  const { output } = generate(rwDoc({
    Base: { type: 'object', properties: { t: { type: 'string' } }, discriminator: { propertyName: 't', mapping: { x: 'X' } } },
    X: { allOf: [{ $ref: '#/components/schemas/Base' }] },
    Y: { allOf: [{ $ref: '#/components/schemas/Base' }] },
    Any: { oneOf: [{ $ref: '#/components/schemas/X' }, { $ref: '#/components/schemas/Y' }], discriminator: { propertyName: 't' } },
  }));
  assert.ok(output.includes('X: components["schemas"]["Base"] & {\n            t: "x";\n        };'));
  assert.ok(output.includes('Y: components["schemas"]["Base"] & {\n            t: "Y";\n        };'));
  assert.ok(output.includes('Any: components["schemas"]["X"] & {\n            t: "x";\n        } | components["schemas"]["Y"] & {\n            t: "Y";\n        };'));
  assertParsesAsTs(output);
});

test('discriminator: 잘못된 정의와 외부·없는 mapping 대상은 오류', () => {
  const u = (discriminator) => rwDoc({ A: { type: 'object' }, U: { oneOf: [{ $ref: '#/components/schemas/A' }], discriminator } });
  rejects(u({ mapping: {} }), /propertyName이 필요/);
  rejects(u({ propertyName: 'k', mapping: { a: 'Missing' } }), /mapping 대상 스키마가 없습니다/);
  rejects(u({ propertyName: 'k', mapping: { a: 'other.json#/A' } }), /외부 \$ref/);
  rejects(u({ propertyName: 'k', mapping: { a: 'https://x.test/s.json' } }), /외부 \$ref/);
  rejects(u({ propertyName: 'k', mapping: { a: 1 } }), /mapping의 값은 문자열/);
});

// ── 스킬 형식(Claude Code와 Codex 공통) ──
// Agent Skills 형식: name은 소문자·숫자·하이픈 1~64자(앞뒤·연속 하이픈 불가)이고 설치 폴더 이름과 같아야 하며,
// description은 1~1024자. 두 에이전트 모두 frontmatter를 YAML로 읽으므로 따옴표 없는 값이 YAML로 깨지지 않는지도 본다.
test('SKILL.md frontmatter가 Claude Code·Codex 공통 형식에 맞는다', () => {
  const md = readFileSync(join(root, 'SKILL.md'), 'utf8');
  const m = /^---\n([\s\S]*?)\n---\n/.exec(md);
  assert.ok(m, 'frontmatter가 파일 맨 앞에 있어야 함');
  const fields = Object.fromEntries(m[1].split('\n').map((line) => {
    const i = line.indexOf(':');
    assert.ok(i > 0, `한 줄짜리 "키: 값" 형식이어야 함: ${line}`);
    return [line.slice(0, i), line.slice(i + 1).trim()];
  }));
  assert.deepEqual(Object.keys(fields), ['name', 'description']);
  assert.match(fields.name, /^[a-z0-9]+(-[a-z0-9]+)*$/);
  assert.ok(fields.name.length <= 64);
  assert.equal(fields.name, 'openapi-types', 'README의 설치 폴더 이름과 같아야 함');
  assert.ok(fields.description.length >= 1 && fields.description.length <= 1024);
  // 따옴표 없는 YAML 값에서 문제가 되는 패턴
  assert.ok(!/: | #/.test(fields.description), 'description에 ": " 또는 " #"가 있으면 YAML이 깨짐');
  assert.ok(!/^["'&*!|>%@`{[]/.test(fields.description), 'description이 YAML 특수 문자로 시작하면 안 됨');
});

test('CLI: 스킬 폴더가 심볼릭 링크로 연결돼 있어도 실행된다(Codex ~/.agents/skills 링크 설치)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'openapi-types-link-'));
  try {
    const link = join(dir, 'openapi-types');
    symlinkSync(root, link, 'dir');
    const r = spawnSync(process.execPath, [join(link, 'gen.mjs'), join(here, 'fixtures', 'petstore-3.0.json')], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, readFileSync(join(here, 'golden', 'petstore-3.0.ts'), 'utf8'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
