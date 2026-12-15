// 생성된 타입이 "의도한 의미"를 갖는지 tsc로 확인하는 파일입니다. 실행되지 않고 타입 검사만 합니다.
// 검사: tsc -p tests/tsconfig.json
import type { components as P, paths as PP, operations as PO, readSchemas as PR, writeSchemas as PW } from '../golden/petstore-3.0.ts';
import type { components as F, paths as FP } from '../golden/features-3.1.ts';

type Pet = P['schemas']['Pet'];

// required / optional / nullable / oneOf
const pet: Pet = { id: 1, name: 'Rex', kind: { type: 'dog', barkVolume: 2 }, tag: null, owner: null };
// @ts-expect-error name은 required
const noName: Pet = { id: 1, kind: { type: 'cat' } };
// @ts-expect-error enum 밖의 값
const badStatus: Pet['status'] = 'lost';
// @ts-expect-error barkVolume은 1 | 2 | 3
const badBark: P['schemas']['Dog'] = { type: 'dog', barkVolume: 4 };

// allOf
const emp: P['schemas']['Employee'] = { name: 'Kim', employeeId: 'E1' };
// @ts-expect-error allOf의 두 번째 조각에 있는 employeeId가 required
const empMissing: P['schemas']['Employee'] = { name: 'Kim' };

// additionalProperties
const labels: P['schemas']['Labels'] = { primary: 'a', extra: 3 };
// @ts-expect-error additionalProperties: false
const closed: P['schemas']['Closed'] = { a: 1 };

// paths: 파라미터, 요청 본문, 응답
type ListPets = PP['/pets']['get'];
const q: ListPets['parameters']['query'] = { limit: 10, status: 'sold' };
type ListOk = ListPets['responses']['200']['content']['application/json'];
const list: ListOk = [pet];
const rate: ListPets['responses']['200']['headers']['X-Rate-Limit'] = 5;
type CreateBody = NonNullable<PP['/pets']['post']['requestBody']>['content']['application/json'];
const body: CreateBody = { name: 'Tom' };
const petId: PP['/pets/{petId}']['get']['parameters']['path']['petId'] = 'p1';
const delHeader: PP['/pets/{petId}']['delete']['parameters']['header'] = { 'X-Request-Id': 'u' };
const err: P['responses']['Error']['content']['application/json'] = { code: 1, message: 'x' };

// 3.1: type 배열의 null, const, 재귀
const tree: F['schemas']['TreeNode'] = { value: null, children: [{ value: 1 }], parent: null };
const lit: F['schemas']['Literals'] = { kind: 'literal', nullableEnum: null, mixed: true, negative: -1 };
// @ts-expect-error const 값과 다름
const badLit: F['schemas']['Literals'] = { kind: 'other' };
const sort: FP['/trees/{id}']['get']['parameters']['query']['sort'] = 'asc';
const shapes: F['schemas']['ShapeList'] = ['a', 1];
const linked: F['schemas']['Linked'] = { value: 'a', next: { value: 'b' } };

// operations: paths와 같은 타입
type SameOp = PP['/pets']['get'] extends PO['listPets'] ? (PO['listPets'] extends PP['/pets']['get'] ? true : false) : false;
const sameOp: SameOp = true;
const listQuery: PO['listPets']['parameters']['query'] = { limit: 1 };

// readOnly/writeOnly: 응답에는 writeOnly(password)가 없고, 요청에는 readOnly(createdAt)가 없다
type ReplaceBody = PO['replacePet']['requestBody']['content']['application/json'];
type ReplaceOk = PO['replacePet']['responses']['200']['content']['application/json'];
const reqBody: ReplaceBody = { id: 1, name: 'Rex', kind: { type: 'cat' }, owner: { name: 'Kim', password: 'pw' } };
// @ts-expect-error readOnly 속성은 요청 본문에 넣을 수 없음
const reqReadOnly: ReplaceBody = { id: 1, name: 'Rex', kind: { type: 'cat' }, createdAt: '2026-01-01' };
const resBody: ReplaceOk = { id: 1, name: 'Rex', kind: { type: 'cat' }, createdAt: '2026-01-01', owner: { name: 'Kim' } };
// @ts-expect-error writeOnly 속성은 응답 본문에 없음
const resWriteOnly: ReplaceOk = { id: 1, name: 'Rex', kind: { type: 'cat' }, owner: { name: 'Kim', password: 'pw' } };
const viewRead: PR['Person'] = { name: 'Kim' };
const viewWrite: PW['Pet'] = reqBody;
// 전체 타입(components)은 두 속성을 모두 가진다
const full: P['schemas']['Pet'] = { id: 1, name: 'Rex', kind: { type: 'cat' }, createdAt: 'x', owner: { name: 'Kim', password: 'pw' } };

// discriminator: 판별 속성으로 좁혀진다
function bark(k: Pet['kind']): number | undefined {
  if (k.type === 'dog') return k.barkVolume;
  // @ts-expect-error cat에는 barkVolume이 없음
  return k.barkVolume;
}
const bird: F['schemas']['Bird'] = { animalType: 'avian', wings: 2 };
// @ts-expect-error Bird의 판별 값은 'bird' | 'avian'
const badBird: F['schemas']['Bird'] = { animalType: 'Fish', wings: 2 };
function residentFins(r: NonNullable<F['schemas']['Pond']['resident']>): number | undefined {
  return r.animalType === 'Fish' ? r.fins : undefined;
}

export { bark, bird, badBird, residentFins };
export { sameOp, listQuery, reqBody, reqReadOnly, resBody, resWriteOnly, viewRead, viewWrite, full };
export { pet, noName, badStatus, badBark, emp, empMissing, labels, closed, q, list, rate, body, petId, delHeader, err, tree, lit, badLit, sort, shapes, linked };
