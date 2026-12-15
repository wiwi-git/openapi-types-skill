// 버전 어댑터 레지스트리.
//
// 새 버전을 지원하려면:
//   1. 이 폴더에 어댑터 파일을 만들고(VersionAdapter 계약은 아래와 README.md 참고)
//   2. ADAPTERS 배열에 추가하고
//   3. 그 버전이 UNSUPPORTED에 있었다면 거기서 지웁니다.
// 출력기(lib/emit.mjs)는 고치지 않는 것이 원칙입니다. 버전 차이는 어댑터의 normalize에서 흡수합니다.

import { GenError } from '../errors.mjs';
import openapi30 from './openapi-3.0.mjs';
import openapi31 from './openapi-3.1.mjs';

/**
 * @typedef {object} VersionAdapter
 * @property {string} id            고유 ID (예: 'openapi-3.0'). 오류·테스트 메시지에 쓰입니다.
 * @property {string} label         사람이 읽는 이름 (예: 'OpenAPI 3.0.x'). "지원 버전" 안내에 쓰입니다.
 * @property {(doc: object) => boolean} detect
 *   파싱된 문서가 이 버전인지 판별합니다. 어떤 문서도 두 어댑터에 동시에 걸리면 안 됩니다.
 * @property {(doc: object) => string} headerLine
 *   출력 파일 헤더에 들어갈 한 줄(앞의 `// `는 붙이지 않음). 줄바꿈을 포함하면 안 됩니다.
 * @property {(doc: object, ctx: { warn: (at: string, msg: string) => void }) => object} normalize
 *   문서를 내부 모델(OpenAPI 3.x 구조)로 바꿉니다. 결정적이어야 하고, 새 객체는 orderedObject로 만듭니다.
 */

/** 지원하는 버전. 순서대로 detect를 시도합니다. */
export const ADAPTERS = [openapi30, openapi31];

/**
 * 알아보지만 지원하지 않는 버전. 조용히 틀린 타입을 내지 않도록 명확한 메시지로 거부합니다.
 * 이 버전을 지원하게 되면 여기서 지우고 ADAPTERS에 어댑터를 추가하세요.
 */
export const UNSUPPORTED = [
  {
    detect: (doc) => 'swagger' in doc,
    message: (doc) =>
      `Swagger ${String(doc.swagger)} 문서입니다. 이 스크립트는 ${supportedLabels(ADAPTERS)}만 지원합니다. ` +
      'Swagger 2.0 스펙은 먼저 OpenAPI 3.x로 변환하세요(예: 서버 프레임워크에서 3.x 스펙을 내보내기).',
  },
];

function supportedLabels(adapters) {
  return adapters.map((a) => a.label).join(' / ');
}

/**
 * 문서에 맞는 어댑터를 고릅니다. 없으면 GenError.
 * @param {object} doc
 * @param {{ adapters?: VersionAdapter[], unsupported?: typeof UNSUPPORTED }} [opts] 테스트에서 레지스트리를 바꿔 끼울 때 사용
 * @returns {VersionAdapter}
 */
export function detectAdapter(doc, { adapters = ADAPTERS, unsupported = UNSUPPORTED } = {}) {
  const matched = adapters.filter((a) => a.detect(doc));
  if (matched.length === 1) return matched[0];
  if (matched.length > 1) {
    throw new GenError(`여러 버전 어댑터가 이 문서를 자기 것이라고 판별했습니다: ${matched.map((a) => a.id).join(', ')}. detect 조건을 고치세요.`);
  }
  for (const u of unsupported) {
    if (u.detect(doc)) throw new GenError(u.message(doc));
  }
  const found = doc.openapi ?? doc.swagger ?? null;
  throw new GenError(`지원하지 않는 openapi 버전입니다: ${JSON.stringify(found)}. ${supportedLabels(adapters)}만 지원합니다.`);
}
