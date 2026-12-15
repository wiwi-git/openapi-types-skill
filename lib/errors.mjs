// 생성기 전체가 쓰는 오류 타입. CLI는 GenError만 "오류:" 메시지로 보여 주고, 그 밖의 예외는 버그로 취급합니다.
export class GenError extends Error {
  constructor(message, at) {
    super(at ? `${at}: ${message}` : message);
    this.name = 'GenError';
  }
}
