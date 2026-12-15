#!/usr/bin/env node
// OpenAPI 3.0/3.1 (JSON) → TypeScript 타입 생성기.
//
// - npm 의존성 없음. Node 내장 모듈만 사용합니다.
// - 결정적: 같은 입력 바이트 → 바이트 단위로 같은 출력. 시간·난수·경로·로캘에 의존하지 않습니다.
// - 필드 순서는 입력 JSON에 적힌 순서를 그대로 따릅니다(자체 JSON 파서로 키 순서를 보존).
//
// 사용법:
//   node gen.mjs <input.json>                 # 표준 출력으로
//   node gen.mjs <input.json> -o <out.ts>     # 파일로 저장
//   node gen.mjs <input.json> -o <out.ts> --check
//                                             # 다시 생성해 기존 파일과 바이트 비교(다르면 종료 코드 1)

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { resolve as resolvePath } from 'node:path';

export const VERSION = '1.0.0';

const IND = '    ';
const METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'];
const SECTIONS = ['schemas', 'responses', 'parameters', 'requestBodies', 'headers'];
const PARAM_LOCATIONS = ['query', 'header', 'path', 'cookie'];
// 타입에 반영하지 않는 스키마 키워드. 나오면 경고만 냅니다.
const IGNORED_SCHEMA_KEYS = [
  'not', 'prefixItems', 'patternProperties', 'if', 'then', 'else', 'dependentSchemas',
  'unevaluatedProperties', 'unevaluatedItems', 'contains', '$dynamicRef', 'propertyNames',
];
const MAX_DEPTH = 512;

export class GenError extends Error {
  constructor(message, at) {
    super(at ? `${at}: ${message}` : message);
    this.name = 'GenError';
  }
}

// ───────────────────────── JSON 파서 (키 순서 보존) ─────────────────────────
// JSON.parse는 "200", "1" 같은 정수형 키를 앞으로 재배치하므로 스키마 순서를 지키려고 직접 파싱합니다.
// 객체는 프로토타입이 없는 객체로 만들고, 키 순서는 KEYS 심볼에 보관합니다. 중복 키는 오류입니다.

const KEYS = Symbol('keys');

export function keysOf(o) {
  return o[KEYS] ?? Object.keys(o);
}

export function parseJson(text) {
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  const n = text.length;

  function fail(msg) {
    const before = text.slice(0, i);
    const line = before.split('\n').length;
    const col = i - before.lastIndexOf('\n');
    throw new GenError(`JSON 파싱 오류 (${line}행 ${col}열): ${msg}`);
  }
  function ws() {
    while (i < n) {
      const c = text.charCodeAt(i);
      if (c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0d) i++;
      else break;
    }
  }
  function value(depth) {
    if (depth > MAX_DEPTH) fail(`중첩이 ${MAX_DEPTH}단계를 넘습니다`);
    ws();
    const c = text[i];
    if (c === '{') return object(depth);
    if (c === '[') return array(depth);
    if (c === '"') return string();
    if (c === 't') return word('true', true);
    if (c === 'f') return word('false', false);
    if (c === 'n') return word('null', null);
    if (c === '-' || (c >= '0' && c <= '9')) return number();
    return fail(c === undefined ? '입력이 예상보다 일찍 끝났습니다' : `예상치 못한 문자 ${JSON.stringify(c)}`);
  }
  function word(w, v) {
    if (!text.startsWith(w, i)) fail('잘못된 리터럴');
    i += w.length;
    return v;
  }
  function number() {
    const re = /-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/y;
    re.lastIndex = i;
    const m = re.exec(text);
    if (!m) fail('잘못된 숫자');
    i += m[0].length;
    return Number(m[0]);
  }
  function string() {
    const start = i;
    i++;
    while (i < n) {
      const c = text.charCodeAt(i);
      if (c === 0x22) break;
      if (c < 0x20) fail('문자열 안에 제어 문자가 있습니다');
      i += c === 0x5c ? 2 : 1;
    }
    if (i >= n) fail('닫히지 않은 문자열');
    i++;
    try {
      return JSON.parse(text.slice(start, i));
    } catch {
      i = start;
      return fail('잘못된 이스케이프 시퀀스');
    }
  }
  function array(depth) {
    i++;
    const out = [];
    ws();
    if (text[i] === ']') { i++; return out; }
    for (;;) {
      out.push(value(depth + 1));
      ws();
      if (text[i] === ',') { i++; continue; }
      if (text[i] === ']') { i++; return out; }
      fail("',' 또는 ']'가 필요합니다");
    }
  }
  function object(depth) {
    i++;
    const out = Object.create(null);
    const keys = [];
    Object.defineProperty(out, KEYS, { value: keys });
    ws();
    if (text[i] === '}') { i++; return out; }
    for (;;) {
      ws();
      if (text[i] !== '"') fail('속성 이름(문자열)이 필요합니다');
      const k = string();
      if (Object.hasOwn(out, k)) fail(`중복된 키 ${JSON.stringify(k)}`);
      ws();
      if (text[i] !== ':') fail("':'가 필요합니다");
      i++;
      const v = value(depth + 1);
      Object.defineProperty(out, k, { value: v, enumerable: true, writable: true, configurable: true });
      keys.push(k);
      ws();
      if (text[i] === ',') { i++; continue; }
      if (text[i] === '}') { i++; return out; }
      fail("',' 또는 '}'가 필요합니다");
    }
  }

  const v = value(0);
  ws();
  if (i < n) fail('값 뒤에 불필요한 내용이 있습니다');
  return v;
}

// ───────────────────────── 출력 도우미 ─────────────────────────

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const pad = (n) => IND.repeat(n);
const ptr = (base, key) => `${base}/${String(key).replace(/~/g, '~0').replace(/\//g, '~1')}`;
const q = (s) => JSON.stringify(s);

/** 식별자로 쓸 수 있으면 그대로, 아니면 JSON 문자열 리터럴(따옴표 + 이스케이프)로 감쌉니다. */
export function propKey(name) {
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name) ? name : q(name);
}

/** JSDoc 주석 줄들. `*\/`를 이스케이프해 주석이 중간에 닫히지 않게 합니다. */
export function docLines(texts, ind) {
  const ls = [];
  for (const t of texts) {
    if (typeof t !== 'string') continue;
    for (const l of t.replace(/\r\n?|[\u2028\u2029]/g, '\n').split('\n')) {
      ls.push(l.replace(/\*\//g, '*\\/').replace(/\s+$/, ''));
    }
  }
  while (ls.length && ls[0] === '') ls.shift();
  while (ls.length && ls[ls.length - 1] === '') ls.pop();
  if (!ls.length) return [];
  const p = pad(ind);
  if (ls.length === 1) return [`${p}/** ${ls[0]} */`];
  return [`${p}/**`, ...ls.map((l) => (l ? `${p} * ${l}` : `${p} *`)), `${p} */`];
}

function docsOf(o) {
  if (!isObj(o)) return [];
  return [o.description, o.deprecated === true ? '@deprecated' : null];
}

function member(out, ind, docs, key, optional, type) {
  out.push(...docLines(docs, ind));
  out.push(`${pad(ind)}${key}${optional ? '?' : ''}: ${type};`);
}

function block(lines, ind) {
  return `{\n${lines.join('\n')}\n${pad(ind)}}`;
}

// 타입 표현식은 { s: 문자열, k: 우선순위 } 로 다룹니다. k: 0 = 원자, 1 = 교차(&), 2 = 합집합(|)
const atom = (s) => ({ s, k: 0 });

function union(list) {
  const seen = new Set();
  const parts = [];
  for (const t of list) {
    if (!seen.has(t.s)) { seen.add(t.s); parts.push(t); }
  }
  if (parts.length === 1) return parts[0];
  return { s: parts.map((t) => t.s).join(' | '), k: 2 };
}

function intersection(list) {
  if (list.length === 1) return list[0];
  return { s: list.map((t) => (t.k === 2 ? `(${t.s})` : t.s)).join(' & '), k: 1 };
}

function literal(v, at, warn) {
  if (typeof v === 'string') return atom(q(v));
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) { warn(at, `표현할 수 없는 숫자 리터럴이라 number로 둡니다`); return atom('number'); }
    return atom(String(v));
  }
  if (typeof v === 'boolean') return atom(String(v));
  if (v === null) return atom('null');
  warn(at, '객체/배열 리터럴은 타입으로 표현하지 않고 unknown으로 둡니다');
  return atom('unknown');
}

// ───────────────────────── 생성기 ─────────────────────────

/**
 * @param {string} text OpenAPI 문서(JSON 텍스트)
 * @returns {{ output: string, warnings: string[] }}
 */
export function generate(text) {
  if (typeof text !== 'string') throw new TypeError('text must be a string');
  const head = text.replace(/^\uFEFF/, '').trimStart();
  if (!head.startsWith('{')) {
    throw new GenError('입력이 JSON 객체가 아닙니다. 이 스크립트는 JSON만 지원합니다. YAML이면 먼저 JSON으로 변환하세요.');
  }
  const doc = parseJson(text);

  if ('swagger' in doc) {
    throw new GenError(
      `Swagger ${String(doc.swagger)} 문서입니다. 이 스크립트는 OpenAPI 3.0/3.1만 지원합니다. ` +
        'Swagger 2.0 스펙은 먼저 OpenAPI 3.x로 변환하세요(예: 서버 프레임워크에서 3.x 스펙을 내보내기).',
    );
  }
  if (typeof doc.openapi !== 'string' || !/^3\.[01](\.[0-9]+)?$/.test(doc.openapi)) {
    throw new GenError(
      `지원하지 않는 openapi 버전입니다: ${q(doc.openapi ?? null)}. OpenAPI 3.0.x / 3.1.x만 지원합니다.`,
    );
  }

  const warnings = [];
  const warn = (at, msg) => warnings.push(`${at}: ${msg}`);

  const comps = isObj(doc.components) ? doc.components : Object.create(null);
  const section = (name) => (isObj(comps[name]) ? comps[name] : null);

  // ── $ref ──
  function refInfo(ref, at, expected) {
    if (typeof ref !== 'string') throw new GenError('$ref는 문자열이어야 합니다', at);
    if (!ref.startsWith('#')) {
      throw new GenError(`외부 $ref(URL/파일)는 따라가지 않습니다: ${q(ref)}. 하나의 파일로 번들한 뒤 다시 실행하세요.`, at);
    }
    let decoded;
    try {
      decoded = decodeURIComponent(ref.slice(1));
    } catch {
      throw new GenError(`$ref의 퍼센트 인코딩이 잘못되었습니다: ${q(ref)}`, at);
    }
    const parts = decoded.split('/').map((p) => p.replace(/~1/g, '/').replace(/~0/g, '~'));
    if (parts.length !== 4 || parts[0] !== '' || parts[1] !== 'components' || !SECTIONS.includes(parts[2])) {
      throw new GenError(
        `지원하지 않는 $ref 위치입니다: ${q(ref)}. #/components/{${SECTIONS.join('|')}}/<이름> 형식만 지원합니다.`,
        at,
      );
    }
    if (parts[2] !== expected) {
      throw new GenError(`이 자리에는 #/components/${expected}/... 를 가리키는 $ref가 와야 합니다: ${q(ref)}`, at);
    }
    const sec = section(parts[2]);
    if (!sec || !Object.hasOwn(sec, parts[3])) throw new GenError(`$ref 대상이 없습니다: ${q(ref)}`, at);
    return {
      name: parts[3],
      target: sec[parts[3]],
      at: ptr(`#/components/${parts[2]}`, parts[3]),
      ts: `components[${q(parts[2])}][${q(parts[3])}]`,
    };
  }

  /** $ref 사슬을 끝까지 따라가 실제 객체를 돌려줍니다. 순환이면 멈추지 않고 오류를 냅니다. */
  function resolve(obj, at, expected) {
    const seen = [];
    let cur = obj;
    let curAt = at;
    while (isObj(cur) && '$ref' in cur) {
      const r = refInfo(cur.$ref, ptr(curAt, '$ref'), expected);
      if (seen.includes(r.name)) {
        throw new GenError(`순환 $ref입니다: ${[...seen, r.name].join(' -> ')}`, at);
      }
      seen.push(r.name);
      cur = r.target;
      curAt = r.at;
    }
    return cur;
  }

  // 순환 $ref 처리.
  // 객체 리터럴의 속성/additionalProperties 안에서 자기 자신을 가리키는 재귀(트리, 연결 리스트)는
  // TS가 지연 평가하므로 그대로 둡니다. 반면 $ref 별칭, allOf/oneOf/anyOf, 배열 items를 통해
  // "바로" 자기 자신에게 돌아오는 순환(A -> B -> A)은 TS2502 오류가 되므로, 그 순환에 속한
  // 스키마는 unknown으로 두고 경고합니다. 생성 과정 자체는 어떤 순환에서도 멈추지 않습니다
  // (스키마를 펼치지 않고 components["schemas"]["X"] 참조로만 출력하기 때문).
  const eagerCycle = new Set();
  const schemas = section('schemas');
  if (schemas) {
    const edges = new Map();
    const collect = (s, at, acc) => {
      if (!isObj(s)) return;
      if ('$ref' in s) { acc.push(refInfo(s.$ref, ptr(at, '$ref'), 'schemas').name); return; }
      for (const kw of ['allOf', 'oneOf', 'anyOf']) {
        if (Array.isArray(s[kw])) s[kw].forEach((m, i) => collect(m, ptr(ptr(at, kw), i), acc));
      }
      if (isObj(s.items)) collect(s.items, ptr(at, 'items'), acc);
    };
    for (const name of keysOf(schemas)) {
      const acc = [];
      collect(schemas[name], ptr('#/components/schemas', name), acc);
      edges.set(name, acc);
    }
    for (const name of keysOf(schemas)) {
      const seen = new Set();
      const stack = [...edges.get(name)];
      while (stack.length) {
        const cur = stack.pop();
        if (cur === name) { eagerCycle.add(name); break; }
        if (seen.has(cur)) continue;
        seen.add(cur);
        stack.push(...edges.get(cur));
      }
    }
  }

  // ── 스키마 → 타입 ──
  function schemaType(s, at, ind) {
    if (s === true) return atom('unknown');
    if (s === false) return atom('never');
    if (!isObj(s)) throw new GenError('스키마는 객체(또는 true/false)여야 합니다', at);

    if ('$ref' in s) return atom(refInfo(s.$ref, ptr(at, '$ref'), 'schemas').ts);

    for (const k of IGNORED_SCHEMA_KEYS) {
      if (k in s) warn(at, `'${k}' 키워드는 타입에 반영되지 않습니다`);
    }

    const parts = [];
    if ('const' in s) {
      parts.push(literal(s.const, ptr(at, 'const'), warn));
    } else if ('enum' in s) {
      if (!Array.isArray(s.enum)) throw new GenError('enum은 배열이어야 합니다', ptr(at, 'enum'));
      parts.push(s.enum.length ? union(s.enum.map((v, i) => literal(v, ptr(ptr(at, 'enum'), i), warn))) : atom('never'));
    } else {
      const base = baseType(s, at, ind);
      if (base) parts.push(base);
    }

    for (const kw of ['allOf', 'oneOf', 'anyOf']) {
      if (!(kw in s)) continue;
      const list = s[kw];
      if (!Array.isArray(list) || list.length === 0) throw new GenError(`${kw}는 비어 있지 않은 배열이어야 합니다`, ptr(at, kw));
      const members = list.map((m, i) => schemaType(m, ptr(ptr(at, kw), i), ind));
      if (kw === 'allOf') parts.push(...members);
      else parts.push(union(members));
    }

    if (parts.length === 0) return atom('unknown');
    let t = intersection(parts);
    if (s.nullable === true) t = union([t, atom('null')]);
    return t;
  }

  function baseType(s, at, ind) {
    let types;
    if (Array.isArray(s.type)) types = s.type;
    else if (typeof s.type === 'string') types = [s.type];
    else if ('type' in s) throw new GenError('type은 문자열 또는 문자열 배열이어야 합니다', ptr(at, 'type'));
    else if ('properties' in s || 'additionalProperties' in s) types = ['object'];
    else if ('items' in s) types = ['array'];
    else return null;
    if (types.length === 0) return null;

    return union(
      types.map((ty) => {
        switch (ty) {
          case 'string': return atom('string');
          case 'number':
          case 'integer': return atom('number');
          case 'boolean': return atom('boolean');
          case 'null': return atom('null');
          case 'array': return arrayType(s, at, ind);
          case 'object': return objectType(s, at, ind);
          default: throw new GenError(`알 수 없는 type입니다: ${q(ty)}`, ptr(at, 'type'));
        }
      }),
    );
  }

  function arrayType(s, at, ind) {
    if (!('items' in s)) return atom('unknown[]');
    if (Array.isArray(s.items)) throw new GenError('items는 배열이 아니라 스키마 하나여야 합니다', ptr(at, 'items'));
    const el = schemaType(s.items, ptr(at, 'items'), ind);
    return atom(el.k > 0 ? `(${el.s})[]` : `${el.s}[]`);
  }

  function objectType(s, at, ind) {
    const props = isObj(s.properties) ? s.properties : null;
    const propNames = props ? keysOf(props) : [];
    const required = new Set(Array.isArray(s.required) ? s.required.filter((r) => typeof r === 'string') : []);

    const lines = [];
    const propTypes = [];
    for (const name of propNames) {
      const ps = props[name];
      const t = schemaType(ps, ptr(ptr(at, 'properties'), name), ind + 1);
      const optional = !required.has(name);
      member(lines, ind + 1, docsOf(ps), propKey(name), optional, t.s);
      propTypes.push(t);
      if (optional) propTypes.push(atom('undefined'));
    }

    const ap = s.additionalProperties;
    let index = null;
    if (ap === true || (isObj(ap) && keysOf(ap).length === 0)) index = 'unknown';
    // TS는 선언된 속성마다 인덱스 시그니처에 할당 가능해야 하므로, 속성 타입들을 인덱스 타입에 합집합으로 더합니다.
    // (교차 타입 `{...} & { [key: string]: T }`는 선언은 되지만 객체 리터럴을 대입할 수 없어 쓰지 않습니다.)
    else if (isObj(ap)) index = union([schemaType(ap, ptr(at, 'additionalProperties'), ind + 1), ...propTypes]).s;
    else if (ap === undefined && propNames.length === 0) index = 'unknown';
    else if (ap !== undefined && ap !== false) throw new GenError('additionalProperties는 boolean 또는 스키마여야 합니다', ptr(at, 'additionalProperties'));

    if (propNames.length === 0) {
      return atom(index === null ? 'Record<string, never>' : block([`${pad(ind + 1)}[key: string]: ${index};`], ind));
    }
    if (index !== null) lines.push(`${pad(ind + 1)}[key: string]: ${index};`);
    return atom(block(lines, ind));
  }

  // ── 파라미터·헤더·본문·응답 ──
  function paramSchemaType(p, at, ind) {
    if ('schema' in p) return schemaType(p.schema, ptr(at, 'schema'), ind);
    if (isObj(p.content)) {
      const mts = keysOf(p.content);
      if (mts.length && isObj(p.content[mts[0]]) && 'schema' in p.content[mts[0]]) {
        return schemaType(p.content[mts[0]].schema, ptr(ptr(ptr(at, 'content'), mts[0]), 'schema'), ind);
      }
    }
    return atom('unknown');
  }

  function contentType(content, at, ind) {
    if (!isObj(content) || keysOf(content).length === 0) return null;
    const lines = [];
    for (const mt of keysOf(content)) {
      const m = content[mt];
      const mAt = ptr(at, mt);
      const t = isObj(m) && 'schema' in m ? schemaType(m.schema, ptr(mAt, 'schema'), ind + 1) : atom('unknown');
      member(lines, ind + 1, [], propKey(mt), false, t.s);
    }
    return block(lines, ind);
  }

  function headerType(h, at, ind) {
    if (isObj(h) && '$ref' in h) return refInfo(h.$ref, ptr(at, '$ref'), 'headers').ts;
    if (!isObj(h)) throw new GenError('헤더 정의는 객체여야 합니다', at);
    return paramSchemaType(h, at, ind).s;
  }

  function responseType(r, at, ind) {
    if (isObj(r) && '$ref' in r) return refInfo(r.$ref, ptr(at, '$ref'), 'responses').ts;
    if (!isObj(r)) throw new GenError('응답 정의는 객체여야 합니다', at);
    const lines = [];
    if (isObj(r.headers) && keysOf(r.headers).length) {
      const hl = [];
      for (const name of keysOf(r.headers)) {
        const hAt = ptr(ptr(at, 'headers'), name);
        const h = r.headers[name];
        const res = resolve(h, hAt, 'headers');
        member(hl, ind + 2, docsOf(res), propKey(name), !(isObj(res) && res.required === true), headerType(h, hAt, ind + 2));
      }
      lines.push(`${pad(ind + 1)}headers: ${block(hl, ind + 1)};`);
    }
    const c = contentType(r.content, ptr(at, 'content'), ind + 1);
    lines.push(c ? `${pad(ind + 1)}content: ${c};` : `${pad(ind + 1)}content?: never;`);
    return block(lines, ind);
  }

  function requestBodyType(rb, at, ind) {
    if (isObj(rb) && '$ref' in rb) return refInfo(rb.$ref, ptr(at, '$ref'), 'requestBodies').ts;
    if (!isObj(rb)) throw new GenError('requestBody는 객체여야 합니다', at);
    const c = contentType(rb.content, ptr(at, 'content'), ind + 1);
    return block([c ? `${pad(ind + 1)}content: ${c};` : `${pad(ind + 1)}content?: never;`], ind);
  }

  function parameterType(p, at, ind) {
    if (isObj(p) && '$ref' in p) return refInfo(p.$ref, ptr(at, '$ref'), 'parameters').ts;
    if (!isObj(p)) throw new GenError('파라미터 정의는 객체여야 합니다', at);
    return paramSchemaType(p, at, ind).s;
  }

  // ── 연산(operation) ──
  function operationLines(out, method, op, pathItem, pathAt, opAt, ind) {
    if (!isObj(op)) throw new GenError('operation은 객체여야 합니다', opAt);
    const body = [];

    // 경로 수준 파라미터 + 연산 수준 파라미터. 같은 (in, name)이면 연산 수준이 덮어씁니다(위치는 유지).
    const merged = new Map();
    for (const [list, base] of [[pathItem.parameters, ptr(pathAt, 'parameters')], [op.parameters, ptr(opAt, 'parameters')]]) {
      if (list === undefined) continue;
      if (!Array.isArray(list)) throw new GenError('parameters는 배열이어야 합니다', base);
      list.forEach((p, i) => {
        const pAt = ptr(base, i);
        const res = resolve(p, pAt, 'parameters');
        if (!isObj(res) || typeof res.name !== 'string' || !PARAM_LOCATIONS.includes(res.in)) {
          throw new GenError(`파라미터에는 name과 in(${PARAM_LOCATIONS.join('|')})이 필요합니다`, pAt);
        }
        merged.set(`${res.in}\u0000${res.name}`, { p, res, pAt });
      });
    }
    const pl = [];
    for (const loc of PARAM_LOCATIONS) {
      const entries = [...merged.values()].filter((e) => e.res.in === loc);
      if (!entries.length) continue;
      const ll = [];
      let anyRequired = false;
      for (const e of entries) {
        const req = loc === 'path' || e.res.required === true;
        anyRequired ||= req;
        member(ll, ind + 3, docsOf(e.res), propKey(e.res.name), !req, parameterType(e.p, e.pAt, ind + 3));
      }
      pl.push(`${pad(ind + 2)}${loc}${anyRequired ? '' : '?'}: ${block(ll, ind + 2)};`);
    }
    if (pl.length) body.push(`${pad(ind + 1)}parameters: ${block(pl, ind + 1)};`);

    if ('requestBody' in op) {
      const rbAt = ptr(opAt, 'requestBody');
      const res = resolve(op.requestBody, rbAt, 'requestBodies');
      const req = isObj(res) && res.required === true;
      member(body, ind + 1, docsOf(res), 'requestBody', !req, requestBodyType(op.requestBody, rbAt, ind + 1));
    }

    const rl = [];
    if (isObj(op.responses)) {
      for (const code of keysOf(op.responses)) {
        const rAt = ptr(ptr(opAt, 'responses'), code);
        const r = op.responses[code];
        member(rl, ind + 2, docsOf(resolve(r, rAt, 'responses')), propKey(code), false, responseType(r, rAt, ind + 2));
      }
    }
    body.push(rl.length ? `${pad(ind + 1)}responses: ${block(rl, ind + 1)};` : `${pad(ind + 1)}responses: Record<string, never>;`);

    const docs = [op.summary, op.description, op.operationId ? `operationId: ${op.operationId}` : null, op.deprecated === true ? '@deprecated' : null];
    member(out, ind, docs, method, false, block(body, ind));
  }

  // ── 조립 ──
  const out = [
    '// 이 파일은 openapi-types 스킬의 gen.mjs가 생성했습니다. 직접 수정하지 마세요.',
    `// generator: gen.mjs ${VERSION}`,
    `// source-sha256: ${createHash('sha256').update(text, 'utf8').digest('hex')}`,
    `// openapi: ${doc.openapi}`,
    '',
  ];

  // paths
  const paths = isObj(doc.paths) ? doc.paths : null;
  const pathKeys = paths ? keysOf(paths) : [];
  if (!pathKeys.length) {
    out.push('export type paths = Record<string, never>;');
  } else {
    out.push('export interface paths {');
    for (const path of pathKeys) {
      const pathAt = ptr('#/paths', path);
      const pi = paths[path];
      if (!isObj(pi)) throw new GenError('path item은 객체여야 합니다', pathAt);
      if ('$ref' in pi) throw new GenError('path item의 $ref는 지원하지 않습니다', pathAt);
      const ops = [];
      for (const k of keysOf(pi)) {
        if (METHODS.includes(k)) operationLines(ops, k, pi[k], pi, pathAt, ptr(pathAt, k), 2);
      }
      member(out, 1, [pi.summary, pi.description], propKey(path), false, ops.length ? block(ops, 1) : 'Record<string, never>');
    }
    out.push('}');
  }
  out.push('');

  if (isObj(doc.webhooks) && keysOf(doc.webhooks).length) warn('#/webhooks', 'webhooks는 타입으로 생성하지 않습니다');

  // components
  out.push('export interface components {');
  for (const secName of SECTIONS) {
    const sec = section(secName);
    const names = sec ? keysOf(sec) : [];
    if (!names.length) {
      out.push(`${pad(1)}${secName}: never;`);
      continue;
    }
    const sl = [];
    for (const name of names) {
      const at = ptr(`#/components/${secName}`, name);
      const v = sec[name];
      let t;
      let docSrc = v;
      if (secName === 'schemas') {
        if (eagerCycle.has(name)) {
          warn(at, '$ref 별칭/allOf/oneOf/anyOf/items로 자기 자신에게 바로 돌아오는 순환이라 unknown으로 둡니다');
          t = 'unknown';
        } else {
          t = schemaType(v, at, 2).s;
        }
      } else {
        docSrc = resolve(v, at, secName); // 순환 검사 겸 설명 가져오기
        if (secName === 'responses') t = responseType(v, at, 2);
        else if (secName === 'parameters') t = parameterType(v, at, 2);
        else if (secName === 'requestBodies') t = requestBodyType(v, at, 2);
        else t = headerType(v, at, 2);
      }
      member(sl, 2, docsOf(docSrc), propKey(name), false, t);
    }
    out.push(`${pad(1)}${secName}: ${block(sl, 1)};`);
  }
  out.push('}');
  out.push('');

  return { output: out.join('\n'), warnings };
}

// ───────────────────────── CLI ─────────────────────────

function main(argv) {
  let input = null;
  let outFile = null;
  let check = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-o' || a === '--out') outFile = argv[++i] ?? null;
    else if (a === '--check') check = true;
    else if (a === '-h' || a === '--help') { process.stdout.write(USAGE); return 0; }
    else if (a === '--version') { process.stdout.write(`${VERSION}\n`); return 0; }
    else if (a.startsWith('-')) { process.stderr.write(`알 수 없는 옵션: ${a}\n${USAGE}`); return 2; }
    else if (input === null) input = a;
    else { process.stderr.write(`입력 파일은 하나만 지정하세요\n${USAGE}`); return 2; }
  }
  if (input === null || (check && !outFile)) { process.stderr.write(USAGE); return 2; }

  let result;
  try {
    result = generate(readFileSync(input, 'utf8'));
  } catch (e) {
    if (e instanceof GenError) { process.stderr.write(`오류: ${e.message}\n`); return 1; }
    throw e;
  }
  for (const w of result.warnings) process.stderr.write(`경고: ${w}\n`);

  if (check) {
    const current = existsSync(outFile) ? readFileSync(outFile, 'utf8') : null;
    if (current === result.output) { process.stdout.write(`일치: ${outFile}\n`); return 0; }
    if (current === null) { process.stderr.write(`불일치: ${outFile} 파일이 없습니다\n`); return 1; }
    const a = current.split('\n');
    const b = result.output.split('\n');
    let line = 0;
    while (line < a.length && line < b.length && a[line] === b[line]) line++;
    process.stderr.write(`불일치: ${outFile} ${line + 1}행부터 다릅니다\n`);
    return 1;
  }
  if (outFile) writeFileSync(outFile, result.output);
  else process.stdout.write(result.output);
  return 0;
}

const USAGE = `사용법:
  node gen.mjs <input.json>                    표준 출력으로 타입 출력
  node gen.mjs <input.json> -o <out.ts>        파일로 저장
  node gen.mjs <input.json> -o <out.ts> --check
                                               다시 생성해 기존 파일과 바이트 비교(다르면 종료 코드 1)
`;

if (process.argv[1] && resolvePath(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
