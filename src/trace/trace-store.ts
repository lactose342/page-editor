import { RUNTIME_CONFIG } from '../config';
import type { TraceCallNode, TraceEvent } from '../types';

export class TraceStore {
  public readonly maxEvents: number;
  public events: TraceEvent[] = [];
  public paused = false;
  public throttledTotal = 0;

  constructor(maxEvents: number = RUNTIME_CONFIG.traceMaxEvents) {
    this.maxEvents = maxEvents;
  }

  public ingest(incoming: TraceEvent[], throttledCount = 0): void {
    if (this.paused) return;
    this.throttledTotal += throttledCount;
    if (incoming.length === 0) return;

    for (const ev of incoming) {
      this.events.push(ev);
    }
    if (this.events.length > this.maxEvents) {
      this.events.splice(0, this.events.length - this.maxEvents);
    }
  }

  public clear(): void {
    this.events = [];
    this.throttledTotal = 0;
  }

  /**
   * Builds a nested call tree from captured enter/exit/error events.
   */
  public buildCallTree(): TraceCallNode[] {
    const byId = new Map<string, TraceCallNode>();
    const roots: TraceCallNode[] = [];

    for (const ev of this.events) {
      const key = `${ev.frameId}:${ev.callId ?? 0}`;
      if (ev.kind === 'enter' && ev.callId != null) {
        const node: TraceCallNode = {
          callId: ev.callId,
          parentCallId: ev.parentCallId ?? 0,
          frameId: ev.frameId,
          name: ev.name || 'anonymous',
          file: ev.file || 'script.js',
          fileId: ev.fileId,
          line: ev.line ?? 1,
          depth: ev.depth,
          args: ev.args || [],
          ts: ev.ts,
          children: [],
        };
        byId.set(key, node);
        const parentKey = `${ev.frameId}:${node.parentCallId}`;
        const parent = node.parentCallId ? byId.get(parentKey) : undefined;
        if (parent) {
          parent.children.push(node);
        } else {
          roots.push(node);
        }
      } else if (ev.kind === 'exit' && ev.callId != null) {
        const existing = byId.get(key);
        if (existing) {
          existing.ret = ev.ret;
          existing.durationMs = ev.durationMs;
        }
      } else if (ev.kind === 'error' && ev.callId != null) {
        const existing = byId.get(key);
        if (existing) {
          existing.error = ev.error;
        }
      }
    }

    return roots;
  }

  public getWriteEvents(): TraceEvent[] {
    return this.events.filter((e) => e.kind === 'write');
  }

  public getTimelineEvents(): TraceEvent[] {
    return this.events.filter((e) => e.kind !== 'exit');
  }
}
