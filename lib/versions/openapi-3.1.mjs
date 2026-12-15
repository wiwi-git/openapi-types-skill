// OpenAPI 3.1.x 어댑터.
// 3.1 문서는 내부 모델과 구조가 같으므로 변환 없이 그대로 넘깁니다.
// (`type: [..., "null"]`, `const`, true/false 스키마는 출력기가 직접 처리합니다.)

/** @type {import('./index.mjs').VersionAdapter} */
export default {
  id: 'openapi-3.1',
  label: 'OpenAPI 3.1.x',
  detect: (doc) => typeof doc.openapi === 'string' && /^3\.1(\.[0-9]+)?$/.test(doc.openapi),
  headerLine: (doc) => `openapi: ${doc.openapi}`,
  normalize: (doc) => doc,
};
