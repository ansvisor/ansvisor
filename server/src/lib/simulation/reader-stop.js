/**
 * Why a run can't go on. `busy`: its model calls waited too long for their turn
 * (turns.js). On the workspace's own key (reader.js): `own_key`, the
 * provider turned the key down or the model isn't there for it, or
 * `spending_limit`, the month's limit is reached. The run stops: it never goes
 * on with another key or model.
 */
export class ReaderStop extends Error {
  /** @param {'busy' | 'own_key' | 'spending_limit'} code */
  constructor(code, failure = null) {
    super(code);
    this.name = 'ReaderStop';
    this.code = code;
    this.failure = failure;
  }
}
