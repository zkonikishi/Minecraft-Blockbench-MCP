import { z } from './schema.js';

export type Content = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string };
export type ToolResult = { content: Content[]; isError?: boolean; structuredContent?: unknown };
export type ToolDefinition = {
  name: string; description: string; inputSchema: Record<string, unknown>;
  annotations?: Record<string, unknown>;
  execute: (args: Record<string, unknown>) => unknown | Promise<unknown>;
  validate?: (args: unknown) => Record<string, unknown>;
  projectChange?: boolean;
};
export const textResult = (value: unknown): ToolResult => ({content:[{type:'text',text:typeof value === 'string' ? value : JSON.stringify(value)}]});
export const errorResult = (error: unknown): ToolResult => ({...textResult(error instanceof Error ? error.message : String(error)),isError:true});
export function normalizeResult(value: unknown): ToolResult {
  if (value && typeof value === 'object' && 'content' in value && Array.isArray(value.content)) return value as ToolResult;
  return textResult(value ?? null);
}
export function zodTool(name: string, description: string, schema: z.ZodTypeAny, execute: ToolDefinition['execute'], extras: Partial<ToolDefinition> = {}): ToolDefinition {
  return {name,description,inputSchema:z.toJSONSchema(schema,{target:'draft-7',io:'input',unrepresentable:'any'}) as Record<string,unknown>,
    validate:args=>schema.parse(args) as Record<string,unknown>,execute,...extras};
}

type CallOptions = { signal?: AbortSignal; deadlineAt?: number };
const expired = (options: CallOptions) => options.deadlineAt !== undefined && Date.now() >= options.deadlineAt;
const expiredResult = () => errorResult('MCP request expired before execution.');
type Task = CallOptions & {
  tool: ToolDefinition;
  args: Record<string, unknown>;
  project: unknown;
  kind: 'read' | 'write';
  resolve: (result: ToolResult) => void;
  started: boolean;
  onAbort?: () => void;
};

// Upstream tools that are explicitly annotated are trusted first. The name
// fallback covers the remaining provider read tools while keeping unknown
// tools (and every mutating tool) on the exclusive writer lane.
const SAFE_READ_NAME = /^(studio_(?:get|list|find|filter)_|craft_(?:get|list|measure|check|audit|analyze)_|anim_(?:get|list|measure|check|analyze|compare|audit|plan|preview)_|mc_(?:status|context|inspect_nodes|animation_diagnose|review_batch|quality_pass|audit_model|workflow_capabilities|visual_capabilities|engine_profile|modelengine_features|craftengine_profile|get_workflow|animation_codec|preview_animation|visual_animation|visual_capture|visual_compare|visual_detail|visual_motion_review|visual_texture))/;
export function isReadOnlyTool(tool: ToolDefinition): boolean {
  if (tool.annotations?.readOnlyHint === true) return true;
  if (tool.annotations?.readOnlyHint === false) return false;
  return SAFE_READ_NAME.test(tool.name);
}

/**
 * Reader/writer lane for editor tools. Read-only calls may run concurrently
 * when no write is active or waiting ahead of them; all mutating calls use one
 * exclusive lane so cross-provider Undo operations never overlap. Unknown
 * tools are treated as writes. A client-side cancellation only removes a call
 * that is still queued; an already-running synchronous handler is not
 * interruptible and its eventual result is preserved.
 */
export class ToolRegistry {
  readonly definitions = new Map<string, ToolDefinition>();
  private queue: Task[] = [];
  private activeReads = 0;
  private activeWrite = false;
  private pending = 0;
  private closed = false;
  private idleWaiters: Array<() => void> = [];
  constructor(private readonly getProject: () => unknown = () => (globalThis as any).Project) {}
  add(tool: ToolDefinition): void {
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(tool.name)) throw new Error(`Invalid tool name: ${tool.name}`);
    if (this.definitions.has(tool.name)) throw new Error(`Duplicate tool: ${tool.name}`);
    this.definitions.set(tool.name,tool);
  }
  list() { return [...this.definitions.values()].map(({execute,validate,projectChange,...spec})=>spec); }
  stop(): void {
    this.closed = true;
    for (const task of this.queue.splice(0)) {
      if (task.onAbort) task.signal?.removeEventListener('abort', task.onAbort);
      task.resolve(errorResult('MCP stopped; queued call cancelled.'));
      this.pending--;
    }
    this.notifyIdle();
  }
  drain(): Promise<void> {
    if (this.pending === 0) return Promise.resolve();
    return new Promise(resolve => this.idleWaiters.push(resolve));
  }
  private notifyIdle(): void {
    if (this.pending !== 0) return;
    for (const resolve of this.idleWaiters.splice(0)) resolve();
  }
  private complete(): void {
    this.pending--;
    this.notifyIdle();
    this.pump();
  }
  private start(task: Task): void {
    task.started = true;
    if (task.onAbort) { task.signal?.removeEventListener('abort', task.onAbort); task.onAbort = undefined; }
    if (task.kind === 'write') this.activeWrite = true; else this.activeReads++;
    const run = async (): Promise<ToolResult> => {
      try {
        // Recheck at dispatch, including the case where a preceding write
        // released the lane before the browser processed a cancel frame.
        if (expired(task)) return expiredResult();
        const value = normalizeResult(await task.tool.execute(task.args));
        if (!task.tool.projectChange && task.project !== this.getProject())
          return errorResult('Active project changed during execution; inspect both projects before retrying.');
        return value;
      } catch (error) { return errorResult(error); }
    };
    void run().then(task.resolve).finally(() => {
      if (task.kind === 'write') this.activeWrite = false; else this.activeReads--;
      this.complete();
    });
  }
  private pump(): void {
    while (!this.closed && this.queue.length) {
      const task = this.queue[0];
      if (task.signal?.aborted) {
        this.queue.shift();
        if (task.onAbort) task.signal?.removeEventListener('abort', task.onAbort);
        task.resolve(errorResult('MCP call cancelled before execution.'));
        this.complete();
        continue;
      }
      if (task.project !== this.getProject()) {
        this.queue.shift();
        if (task.onAbort) task.signal?.removeEventListener('abort', task.onAbort);
        task.resolve(errorResult('Active project changed while queued; inspect it and retry.'));
        this.complete();
        continue;
      }
      if (task.kind === 'write') {
        if (this.activeWrite || this.activeReads > 0) break;
        this.queue.shift();
        this.start(task);
        break;
      }
      if (this.activeWrite) break;
      this.queue.shift();
      this.start(task);
      // Continue so any further queued reads can run concurrently, but stop as
      // soon as a write reaches the head of the queue.
    }
  }
  call(name: string, raw: unknown = {}, options: CallOptions = {}): Promise<ToolResult> {
    if (this.closed) return Promise.resolve(errorResult('MCP stopped; queued calls were cancelled.'));
    if (expired(options)) return Promise.resolve(expiredResult());
    const tool = this.definitions.get(name);
    if (!tool) return Promise.resolve(errorResult(`Unknown tool: ${name}`));
    if (this.pending >= 64) return Promise.resolve(errorResult('MCP queue full; wait for outstanding calls.'));
    let args: Record<string,unknown>;
    try {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Arguments must be an object');
      args = tool.validate ? tool.validate(raw) : raw as Record<string,unknown>;
    } catch (e) { return Promise.resolve(errorResult(e)); }
    const project = this.getProject();
    if (options.signal?.aborted) return Promise.resolve(errorResult('MCP call cancelled before execution.'));
    this.pending++;
    return new Promise<ToolResult>(resolve => {
      const task: Task = {tool, args, project, kind: isReadOnlyTool(tool) ? 'read' : 'write', signal: options.signal, deadlineAt: options.deadlineAt, resolve, started: false};
      if (options.signal) {
        const onAbort = () => {
          if (task.started) return;
          const index = this.queue.indexOf(task);
          if (index < 0) return;
          this.queue.splice(index, 1);
          options.signal?.removeEventListener('abort', onAbort);
          resolve(errorResult('MCP call cancelled before execution.'));
          this.complete();
        };
        task.onAbort = onAbort;
        options.signal.addEventListener('abort', onAbort, {once: true});
      }
      this.queue.push(task);
      this.pump();
    });
  }
}
