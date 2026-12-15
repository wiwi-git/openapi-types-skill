// 버전에 의존하지 않는 TypeScript 타입 출력기.
// 입력은 버전 어댑터가 만든 "내부 모델"입니다(lib/versions/README.md 참고).
import { GenError } from './errors.mjs';
import { isObj, keysOf } from './json.mjs';

const IND = '    ';
const METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'];
const SECTIONS = ['schemas', 'responses', 'parameters', 'requestBodies', 'headers'];
const PARAM_LOCATIONS = ['query', 'header', 'path', 'cookie'];
// readOnly/writeOnly 뷰: 모드별로 빼는 속성 표시와 뷰 인터페이스 이름
const OMIT_FLAG = { read: 'writeOnly', write: 'readOnly' };
const VIEW_NAME = { read: 'readSchemas', write: 'writeSchemas' };
const VIEW_DOC = {
  read: '응답 본문용 스키마: writeOnly 속성을 뺀 모양. readOnly/writeOnly 때문에 모양이 달라지는 스키마만 있습니다.',
  write: '요청 본문용 스키마: readOnly 속성을 뺀 모양. readOnly/writeOnly 때문에 모양이 달라지는 스키마만 있습니다.',
};
// 타입에 반영하지 않는 스키마 키워드. 나오면 경고만 냅니다.
const IGNORED_SCHEMA_KEYS = [
  'not', 'prefixItems', 'patternProperties', 'if', 'then', 'else', 'dependentSchemas',
  'unevaluatedProperties', 'unevaluatedItems', 'contains', '$dynamicRef', 'propertyNames',
];

// ───────────────────────── 출력 도우미 ─────────────────────────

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

/**
 * 내부 모델 → TypeScript 소스.
 * @param {object} doc 버전 어댑터가 normalize한 문서(내부 모델)
 * @param {{ header: string[] }} opts header: 파일 맨 위에 넣을 주석 줄들(각 줄은 `//`로 시작)
 * @returns {{ output: string, warnings: string[] }}
 */
export function emitTypes(doc, { header }) {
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

  // readOnly/writeOnly 영향 분석.
  // affected.read  = writeOnly 속성을 빼면 모양이 달라지는 스키마(응답용 readSchemas에 들어감)
  // affected.write = readOnly 속성을 빼면 모양이 달라지는 스키마(요청용 writeSchemas에 들어감)
  // 스스로 그런 속성을 가졌거나, 그런 스키마를 (어디서든) 참조하는 스키마가 해당합니다. 고정점까지 반복합니다.
  const affected = { read: new Set(), write: new Set() };
  if (schemas) {
    const refsOf = new Map();
    const direct = { read: new Set(), write: new Set() };
    const walk = (s, at, name) => {
      if (!isObj(s)) return;
      if ('$ref' in s) { refsOf.get(name).push(refInfo(s.$ref, ptr(at, '$ref'), 'schemas').name); return; }
      if (isObj(s.properties)) {
        for (const k of keysOf(s.properties)) {
          const ps = s.properties[k];
          for (const mode of ['read', 'write']) {
            if (isObj(ps) && ps[OMIT_FLAG[mode]] === true) direct[mode].add(name);
          }
          walk(ps, ptr(ptr(at, 'properties'), k), name);
        }
      }
      if (isObj(s.items)) walk(s.items, ptr(at, 'items'), name);
      if (isObj(s.additionalProperties)) walk(s.additionalProperties, ptr(at, 'additionalProperties'), name);
      for (const kw of ['allOf', 'oneOf', 'anyOf']) {
        if (Array.isArray(s[kw])) s[kw].forEach((m, i) => walk(m, ptr(ptr(at, kw), i), name));
      }
    };
    for (const name of keysOf(schemas)) {
      refsOf.set(name, []);
      walk(schemas[name], ptr('#/components/schemas', name), name);
    }
    for (const mode of ['read', 'write']) {
      const set = affected[mode];
      for (const name of keysOf(schemas)) if (direct[mode].has(name)) set.add(name);
      for (let changed = true; changed;) {
        changed = false;
        for (const name of keysOf(schemas)) {
          if (!set.has(name) && refsOf.get(name).some((r) => set.has(r))) { set.add(name); changed = true; }
        }
      }
    }
  }

  // ── discriminator ──
  // { propertyName, mapping } → { prop, explicit(name) }.
  // explicit(name): mapping에서 스키마 name을 가리키는 키 목록(mapping 순서). 없으면 null.
  function parseDiscriminator(s, at) {
    if (!('discriminator' in s)) return null;
    const d = s.discriminator;
    const dAt = ptr(at, 'discriminator');
    if (!isObj(d) || typeof d.propertyName !== 'string' || d.propertyName === '') {
      throw new GenError('discriminator에는 비어 있지 않은 문자열 propertyName이 필요합니다', dAt);
    }
    const byTarget = new Map();
    if ('mapping' in d) {
      if (!isObj(d.mapping)) throw new GenError('discriminator.mapping은 객체여야 합니다', ptr(dAt, 'mapping'));
      for (const key of keysOf(d.mapping)) {
        const v = d.mapping[key];
        const mAt = ptr(ptr(dAt, 'mapping'), key);
        if (typeof v !== 'string') throw new GenError('discriminator.mapping의 값은 문자열이어야 합니다', mAt);
        let target;
        if (schemas && /^[A-Za-z0-9._-]+$/.test(v) && Object.hasOwn(schemas, v)) target = v; // 스키마 이름
        else if (v.startsWith('#')) target = refInfo(v, mAt, 'schemas').name;
        else if (/^[A-Za-z0-9_-]+$/.test(v)) throw new GenError(`discriminator.mapping 대상 스키마가 없습니다: ${q(v)}`, mAt);
        else target = refInfo(v, mAt, 'schemas').name; // 외부 참조 → refInfo가 오류를 냄
        if (!byTarget.has(target)) byTarget.set(target, []);
        byTarget.get(target).push(key);
      }
    }
    return { prop: d.propertyName, explicit: (name) => byTarget.get(name) ?? null };
  }

  /** `{ prop: "v1" | "v2" }` 모양의 판별 값 객체 */
  function tagType(prop, values, ind) {
    return atom(block([`${pad(ind + 1)}${propKey(prop)}: ${union(values.map((v) => atom(q(v)))).s};`], ind));
  }

  /**
   * allOf 상속 패턴: 스키마 name이 allOf로 판별자(discriminator)를 가진 부모를 직접 참조하면,
   * 부모의 판별 속성과 name에 해당하는 값을 돌려줍니다. 값은 부모 mapping에 있으면 그 키들, 없으면 name.
   * 예: Bird가 allOf로 Animal(discriminator animalType)을 참조 → [{ prop: 'animalType', values: ['bird'] }]
   */
  function inheritedDiscs(name) {
    const s = schemas ? schemas[name] : undefined;
    if (!isObj(s) || !Array.isArray(s.allOf)) return [];
    const out = [];
    s.allOf.forEach((m, i) => {
      if (!isObj(m) || !('$ref' in m)) return;
      const base = refInfo(m.$ref, ptr(ptr(ptr('#/components/schemas', name), 'allOf'), i), 'schemas');
      if (!isObj(base.target) || '$ref' in base.target) return;
      const disc = parseDiscriminator(base.target, base.at);
      if (disc) out.push({ prop: disc.prop, values: disc.explicit(name) ?? [name] });
    });
    return out;
  }

  const inheritedTags = (name, ind) => inheritedDiscs(name).map((d) => tagType(d.prop, d.values, ind));

  /**
   * oneOf/anyOf 멤버 스키마 name의 판별 값. 우선순위:
   * 1) 이 discriminator의 mapping에 있는 키  2) name이 allOf 상속으로 이미 받은 같은 속성의 값  3) name 자체.
   * 2)를 3)보다 앞에 두는 이유: 부모 mapping으로 "bird"를 받은 Bird에 암묵 값 "Bird"를 또 교차하면 never가 되기 때문입니다.
   */
  function memberDiscValues(disc, name) {
    return disc.explicit(name) ?? inheritedDiscs(name).find((d) => d.prop === disc.prop)?.values ?? [name];
  }

  // ── 스키마 → 타입 ──
  // mode: 'full'(모든 속성) | 'read'(응답: writeOnly 제외) | 'write'(요청: readOnly 제외)
  function schemaType(s, at, ind, mode = 'full') {
    if (s === true) return atom('unknown');
    if (s === false) return atom('never');
    if (!isObj(s)) throw new GenError('스키마는 객체(또는 true/false)여야 합니다', at);

    if ('$ref' in s) {
      const r = refInfo(s.$ref, ptr(at, '$ref'), 'schemas');
      if (mode !== 'full' && affected[mode].has(r.name)) return atom(`${VIEW_NAME[mode]}[${q(r.name)}]`);
      return atom(r.ts);
    }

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
      const base = baseType(s, at, ind, mode);
      if (base) parts.push(base);
    }

    // oneOf/anyOf + discriminator: $ref 멤버마다 판별 값을 교차 타입으로 붙여 TS가 좁힐 수 있게 합니다.
    // 예: Cat | Dog → (Cat & { type: "cat" }) | (Dog & { type: "dog" })
    const disc = parseDiscriminator(s, at);
    for (const kw of ['allOf', 'oneOf', 'anyOf']) {
      if (!(kw in s)) continue;
      const list = s[kw];
      if (!Array.isArray(list) || list.length === 0) throw new GenError(`${kw}는 비어 있지 않은 배열이어야 합니다`, ptr(at, kw));
      const members = list.map((m, i) => {
        const mAt = ptr(ptr(at, kw), i);
        const t = schemaType(m, mAt, ind, mode);
        if (!disc || kw === 'allOf') return t;
        if (!isObj(m) || !('$ref' in m)) {
          warn(mAt, 'discriminator가 있지만 $ref가 아닌 멤버라 판별 값을 넣지 않습니다');
          return t;
        }
        return intersection([t, tagType(disc.prop, memberDiscValues(disc, refInfo(m.$ref, ptr(mAt, '$ref'), 'schemas').name), ind)]);
      });
      if (kw === 'allOf') parts.push(...members);
      else parts.push(union(members));
    }

    if (parts.length === 0) return atom('unknown');
    let t = intersection(parts);
    if (s.nullable === true) t = union([t, atom('null')]);
    return t;
  }

  function baseType(s, at, ind, mode) {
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
          case 'array': return arrayType(s, at, ind, mode);
          case 'object': return objectType(s, at, ind, mode);
          default: throw new GenError(`알 수 없는 type입니다: ${q(ty)}`, ptr(at, 'type'));
        }
      }),
    );
  }

  function arrayType(s, at, ind, mode) {
    if (!('items' in s)) return atom('unknown[]');
    if (Array.isArray(s.items)) throw new GenError('items는 배열이 아니라 스키마 하나여야 합니다', ptr(at, 'items'));
    const el = schemaType(s.items, ptr(at, 'items'), ind, mode);
    return atom(el.k > 0 ? `(${el.s})[]` : `${el.s}[]`);
  }

  function objectType(s, at, ind, mode) {
    const props = isObj(s.properties) ? s.properties : null;
    const propNames = props ? keysOf(props) : [];
    const required = new Set(Array.isArray(s.required) ? s.required.filter((r) => typeof r === 'string') : []);

    const lines = [];
    const propTypes = [];
    for (const name of propNames) {
      const ps = props[name];
      // 응답(read)에서는 writeOnly, 요청(write)에서는 readOnly 속성을 뺍니다. required에 있어도 뺍니다.
      if (mode !== 'full' && isObj(ps) && ps[OMIT_FLAG[mode]] === true) continue;
      const t = schemaType(ps, ptr(ptr(at, 'properties'), name), ind + 1, mode);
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
    else if (isObj(ap)) index = union([schemaType(ap, ptr(at, 'additionalProperties'), ind + 1, mode), ...propTypes]).s;
    else if (ap === undefined && propNames.length === 0) index = 'unknown';
    else if (ap !== undefined && ap !== false) throw new GenError('additionalProperties는 boolean 또는 스키마여야 합니다', ptr(at, 'additionalProperties'));

    if (lines.length === 0) {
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

  function contentType(content, at, ind, mode) {
    if (!isObj(content) || keysOf(content).length === 0) return null;
    const lines = [];
    for (const mt of keysOf(content)) {
      const m = content[mt];
      const mAt = ptr(at, mt);
      const t = isObj(m) && 'schema' in m ? schemaType(m.schema, ptr(mAt, 'schema'), ind + 1, mode) : atom('unknown');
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
    const c = contentType(r.content, ptr(at, 'content'), ind + 1, 'read');
    lines.push(c ? `${pad(ind + 1)}content: ${c};` : `${pad(ind + 1)}content?: never;`);
    return block(lines, ind);
  }

  function requestBodyType(rb, at, ind) {
    if (isObj(rb) && '$ref' in rb) return refInfo(rb.$ref, ptr(at, '$ref'), 'requestBodies').ts;
    if (!isObj(rb)) throw new GenError('requestBody는 객체여야 합니다', at);
    const c = contentType(rb.content, ptr(at, 'content'), ind + 1, 'write');
    return block([c ? `${pad(ind + 1)}content: ${c};` : `${pad(ind + 1)}content?: never;`], ind);
  }

  function parameterType(p, at, ind) {
    if (isObj(p) && '$ref' in p) return refInfo(p.$ref, ptr(at, '$ref'), 'parameters').ts;
    if (!isObj(p)) throw new GenError('파라미터 정의는 객체여야 합니다', at);
    return paramSchemaType(p, at, ind).s;
  }

  // ── 연산(operation) ──
  function operationBody(op, pathItem, pathAt, opAt, ind) {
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

    return block(body, ind);
  }

  // operationId가 있는 연산은 operations 인터페이스에 본문을 두고, paths에서는 operations["id"]로 참조합니다.
  // operationId가 없는 연산은 paths 안에 그대로 펼칩니다.
  const operations = [];
  const operationIdAt = new Map();
  function operationLines(out, method, op, pathItem, pathAt, opAt, ind) {
    if (!isObj(op)) throw new GenError('operation은 객체여야 합니다', opAt);
    const docs = [op.summary, op.description, op.deprecated === true ? '@deprecated' : null];
    if (!('operationId' in op)) {
      member(out, ind, docs, method, false, operationBody(op, pathItem, pathAt, opAt, ind));
      return;
    }
    const id = op.operationId;
    if (typeof id !== 'string' || id === '') throw new GenError('operationId는 비어 있지 않은 문자열이어야 합니다', ptr(opAt, 'operationId'));
    if (operationIdAt.has(id)) {
      throw new GenError(`operationId ${q(id)}가 중복됩니다(먼저 나온 곳: ${operationIdAt.get(id)})`, ptr(opAt, 'operationId'));
    }
    operationIdAt.set(id, opAt);
    member(operations, 1, docs, propKey(id), false, operationBody(op, pathItem, pathAt, opAt, 1));
    member(out, ind, docs, method, false, `operations[${q(id)}]`);
  }

  // ── 조립 ──
  const out = [...header, ''];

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
          t = intersection([schemaType(v, at, 2), ...inheritedTags(name, 2)]).s;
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

  // readOnly/writeOnly 뷰. components["schemas"]는 모든 속성을 담은 전체 타입이고,
  // 응답 본문은 readSchemas(writeOnly 속성 제외), 요청 본문은 writeSchemas(readOnly 속성 제외)를 씁니다.
  // 뷰에는 readOnly/writeOnly 때문에 실제로 모양이 달라지는 스키마만 들어갑니다.
  for (const mode of ['read', 'write']) {
    const viewName = VIEW_NAME[mode];
    const names = schemas ? keysOf(schemas).filter((n) => affected[mode].has(n)) : [];
    out.push(`/** ${VIEW_DOC[mode]} */`);
    if (!names.length) {
      out.push(`export type ${viewName} = Record<string, never>;`);
    } else {
      const vl = [];
      for (const name of names) {
        const at = ptr('#/components/schemas', name);
        const t = eagerCycle.has(name) ? 'unknown' : intersection([schemaType(schemas[name], at, 1, mode), ...inheritedTags(name, 1)]).s;
        member(vl, 1, docsOf(schemas[name]), propKey(name), false, t);
      }
      out.push(`export interface ${viewName} {`, ...vl, '}');
    }
    out.push('');
  }

  // operations
  if (!operations.length) out.push('export type operations = Record<string, never>;');
  else out.push('export interface operations {', ...operations, '}');
  out.push('');

  // 뷰를 만들며 같은 스키마를 다시 훑으므로 같은 경고가 반복될 수 있어, 처음 나온 순서대로 중복을 없앱니다.
  return { output: out.join('\n'), warnings: [...new Set(warnings)] };
}
