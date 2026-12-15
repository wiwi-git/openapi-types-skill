#!/usr/bin/env node
// OpenAPI (JSON) → TypeScript 타입 생성기의 진입점.
//
// - npm 의존성 없음. Node 내장 모듈만 사용합니다.
// - 결정적: 같은 입력 바이트 → 바이트 단위로 같은 출력. 시간·난수·경로·로캘에 의존하지 않습니다.
// - 필드 순서는 입력 JSON에 적힌 순서를 그대로 따릅니다(자체 JSON 파서로 키 순서를 보존).
//
// 구조:
//   gen.mjs                 진입점: 파싱 → 버전 어댑터 선택 → normalize → 출력. CLI.
//   lib/json.mjs            키 순서 보존 JSON 파서, orderedObject
//   lib/versions/           버전별 어댑터와 레지스트리(새 버전은 여기에 추가)
//   lib/emit.mjs            버전에 의존하지 않는 타입 출력기(내부 모델 → TypeScript)
//
// 사용법:
//   node gen.mjs <input.json>                 # 표준 출력으로
//   node gen.mjs <input.json> -o <out.ts>     # 파일로 저장
//   node gen.mjs <input.json> -o <out.ts> --check
//                                             # 다시 생성해 기존 파일과 바이트 비교(다르면 종료 코드 1)

import { readFileSync, writeFileSync, existsSync, realpathSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { GenError } from './lib/errors.mjs';
import { parseJson } from './lib/json.mjs';
import { ADAPTERS, UNSUPPORTED, detectAdapter } from './lib/versions/index.mjs';
import { emitTypes } from './lib/emit.mjs';

export { GenError } from './lib/errors.mjs';
export { parseJson, keysOf, orderedObject, setKey } from './lib/json.mjs';
export { propKey, docLines } from './lib/emit.mjs';
export { ADAPTERS, UNSUPPORTED, detectAdapter } from './lib/versions/index.mjs';

/** 출력 형식 버전. 생성 결과가 한 바이트라도 바뀌는 수정을 하면 올립니다(내부 리팩터링만 했다면 그대로). */
export const VERSION = '2.1.0';

/**
 * @param {string} text OpenAPI 문서(JSON 텍스트)
 * @param {{ adapters?: import('./lib/versions/index.mjs').VersionAdapter[], unsupported?: typeof UNSUPPORTED }} [opts]
 *   adapters/unsupported: 레지스트리를 바꿔 끼울 때(테스트용). 생략하면 lib/versions/index.mjs의 기본값.
 * @returns {{ output: string, warnings: string[], adapter: string }}
 */
export function generate(text, { adapters = ADAPTERS, unsupported = UNSUPPORTED } = {}) {
  if (typeof text !== 'string') throw new TypeError('text must be a string');
  const head = text.replace(/^\uFEFF/, '').trimStart();
  if (!head.startsWith('{')) {
    throw new GenError('입력이 JSON 객체가 아닙니다. 이 스크립트는 JSON만 지원합니다. YAML이면 먼저 JSON으로 변환하세요.');
  }
  const doc = parseJson(text);
  const adapter = detectAdapter(doc, { adapters, unsupported });

  const warnings = [];
  const model = adapter.normalize(doc, { warn: (at, msg) => warnings.push(`${at}: ${msg}`) });

  const versionLine = adapter.headerLine(doc);
  if (/[\r\n\u2028\u2029]/.test(versionLine)) throw new Error(`어댑터 ${adapter.id}의 headerLine에 줄바꿈이 있습니다`);
  const header = [
    '// 이 파일은 openapi-types 스킬의 gen.mjs가 생성했습니다. 직접 수정하지 마세요.',
    `// generator: gen.mjs ${VERSION}`,
    `// source-sha256: ${createHash('sha256').update(text, 'utf8').digest('hex')}`,
    `// ${versionLine}`,
  ];
  const result = emitTypes(model, { header });
  return { output: result.output, warnings: [...warnings, ...result.warnings], adapter: adapter.id };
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

// 직접 실행됐을 때만 CLI를 돌립니다. 스킬 폴더가 심볼릭 링크(예: ~/.agents/skills → ~/.claude/skills)로 연결돼 있으면
// argv[1]은 링크 경로, import.meta.url은 실제 경로라서 실제 경로끼리 비교해야 합니다.
function isMain() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMain()) {
  process.exitCode = main(process.argv.slice(2));
}
