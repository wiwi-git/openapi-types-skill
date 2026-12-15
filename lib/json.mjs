// 키 순서를 보존하는 JSON 파서와 순서 있는 객체 도우미.
import { GenError } from './errors.mjs';

const MAX_DEPTH = 512;

export const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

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

/**
 * 키 순서가 보존되는 새 객체를 만듭니다. 버전 어댑터가 문서를 변환해 새 객체를 만들 때 쓰세요.
 * 일반 객체 리터럴은 "200" 같은 정수형 키를 앞으로 재배치하므로 결정적 순서가 깨집니다.
 * @param {Iterable<[string, unknown]>} [entries]
 */
export function orderedObject(entries = []) {
  const out = Object.create(null);
  Object.defineProperty(out, KEYS, { value: [] });
  for (const [k, v] of entries) setKey(out, k, v);
  return out;
}

/** orderedObject에 키를 추가하거나(맨 뒤) 기존 키의 값을 바꿉니다(위치 유지). */
export function setKey(obj, k, v) {
  if (!Object.hasOwn(obj, k)) obj[KEYS].push(k);
  Object.defineProperty(obj, k, { value: v, enumerable: true, writable: true, configurable: true });
  return obj;
}
