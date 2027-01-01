/**
 * Why a run of AI agents gives no result: the code is all that is kept and
 * shown. `search`: no search could be made. `provider`: the model didn't
 * answer. `stopped`: it was silent for too long.
 */
export class AgentStop extends Error {
  /** @param {'search' | 'provider' | 'stopped' | 'no_tasks'} code */
  constructor(code) {
    super(code);
    this.name = 'AgentStop';
    this.code = code;
  }
}
