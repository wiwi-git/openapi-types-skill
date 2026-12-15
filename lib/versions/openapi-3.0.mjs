// OpenAPI 3.0.x 어댑터.
// 3.0 문서는 내부 모델과 구조가 같으므로 변환 없이 그대로 넘깁니다.
// (스키마의 `nullable: true`는 출력기가 `| null`로 처리합니다.)

/** @type {import('./index.mjs').VersionAdapter} */
export default {
  id: 'openapi-3.0',
  label: 'OpenAPI 3.0.x',
  detect: (doc) => typeof doc.openapi === 'string' && /^3\.0(\.[0-9]+)?$/.test(doc.openapi),
  headerLine: (doc) => `openapi: ${doc.openapi}`,
  normalize: (doc) => doc,
};
