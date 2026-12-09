import type { AgentLifecycleState, AgentRole } from '../../types/swarm';

/**
 * Browser-adapted Ruflo Agent domain entity using Web Crypto UUIDs.
 */

export interface RufloAgentConfig {
  id?: string;
  role: AgentRole;
  name: string;
  capabilities: string[];
  systemPrompt: string;
}

function generateId(): string {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `agent-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export class RufloAgent {
  public readonly id: string;
  public readonly role: AgentRole;
  public readonly name: string;
  public readonly capabilities: readonly string[];
  public readonly systemPrompt: string;
  private _state: AgentLifecycleState = 'idle';
  private _currentTaskId: string | null = null;
  private _completedTasks = 0;

  constructor(config: RufloAgentConfig) {
    this.id = config.id ?? generateId();
    this.role = config.role;
    this.name = config.name;
    this.capabilities = Object.freeze([...config.capabilities]);
    this.systemPrompt = config.systemPrompt;
  }

  get state(): AgentLifecycleState {
    return this._state;
  }

  get currentTaskId(): string | null {
    return this._currentTaskId;
  }

  get completedTasks(): number {
    return this._completedTasks;
  }

  canAcceptTask(): boolean {
    return this._state === 'idle' || this._state === 'completed';
  }

  capabilityScore(requiredCapabilities: readonly string[]): number {
    if (requiredCapabilities.length === 0) return 1;
    let matches = 0;
    for (const req of requiredCapabilities) {
      if (this.capabilities.includes(req)) {
        matches += 1;
      }
    }
    return matches / requiredCapabilities.length;
  }

  assignTask(taskId: string): void {
    if (!this.canAcceptTask()) {
      throw new Error(`Agent ${this.name} cannot accept task while in state "${this._state}".`);
    }
    this._state = 'busy';
    this._currentTaskId = taskId;
  }

  completeTask(): void {
    this._state = 'completed';
    this._currentTaskId = null;
    this._completedTasks += 1;
  }

  failTask(): void {
    this._state = 'failed';
    this._currentTaskId = null;
  }

  reset(): void {
    this._state = 'idle';
    this._currentTaskId = null;
  }
}
