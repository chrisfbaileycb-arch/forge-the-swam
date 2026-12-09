import type { AgentRole, TaskStatus } from '../../types/swarm';

/**
 * Browser-adapted Ruflo Task domain entity with dependency tracking and bounded retries.
 */

export interface RufloTaskConfig {
  id?: string;
  role: AgentRole;
  title: string;
  requiredCapabilities: string[];
  dependencies: AgentRole[];
  maxRetries?: number;
}

function generateId(): string {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `task-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export class RufloTask {
  public readonly id: string;
  public readonly role: AgentRole;
  public readonly title: string;
  public readonly requiredCapabilities: readonly string[];
  public readonly dependencies: readonly AgentRole[];
  public readonly maxRetries: number;

  private _status: TaskStatus = 'pending';
  private _retries = 0;
  private _output = '';
  private _error?: string;
  private _startedAt?: number;
  private _completedAt?: number;

  constructor(config: RufloTaskConfig) {
    this.id = config.id ?? generateId();
    this.role = config.role;
    this.title = config.title;
    this.requiredCapabilities = Object.freeze([...config.requiredCapabilities]);
    this.dependencies = Object.freeze([...config.dependencies]);
    this.maxRetries = config.maxRetries ?? 1;
  }

  get status(): TaskStatus {
    return this._status;
  }

  get retries(): number {
    return this._retries;
  }

  get output(): string {
    return this._output;
  }

  get error(): string | undefined {
    return this._error;
  }

  get startedAt(): number | undefined {
    return this._startedAt;
  }

  get completedAt(): number | undefined {
    return this._completedAt;
  }

  dependenciesSatisfied(completedRoles: ReadonlySet<AgentRole>): boolean {
    return this.dependencies.every((dep) => completedRoles.has(dep));
  }

  markReady(): void {
    if (this._status === 'pending') {
      this._status = 'ready';
    }
  }

  start(): void {
    if (this._status !== 'ready' && this._status !== 'retrying' && this._status !== 'pending') {
      throw new Error(`Cannot start task "${this.title}" from status "${this._status}".`);
    }
    this._status = 'running';
    this._startedAt = this._startedAt ?? Date.now();
    this._error = undefined;
  }

  appendOutput(delta: string): void {
    this._output += delta;
  }

  complete(finalOutput?: string): void {
    if (typeof finalOutput === 'string') {
      this._output = finalOutput;
    }
    this._status = 'completed';
    this._completedAt = Date.now();
    this._error = undefined;
  }

  canRetry(): boolean {
    return this._retries < this.maxRetries;
  }

  prepareRetry(reason: string): boolean {
    if (!this.canRetry()) {
      this.fail(reason);
      return false;
    }
    this._retries += 1;
    this._status = 'retrying';
    this._error = reason;
    this._output = '';
    return true;
  }

  fail(reason: string): void {
    this._status = 'failed';
    this._error = reason;
    this._completedAt = Date.now();
  }

  cancel(): void {
    if (this._status === 'completed' || this._status === 'failed') return;
    this._status = 'cancelled';
    this._completedAt = Date.now();
  }
}
