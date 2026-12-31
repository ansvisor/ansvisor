/**
 * Why a run on the workspace's own key can't go on (reader.js): `own_key`, the
 * provider turned the key down or the model isn't there for it, or
 * `spending_limit`, the month's limit is reached. The run stops: it never goes
 * on with another key or model.
 */
export class ReaderStop extends Error {
  /** @param {'own_key' | 'spending_limit'} code */
  constructor(code, failure = null) {
    super(code);
    this.name = 'ReaderStop';
    this.code = code;
    this.failure = failure;
  }
}
