import { EDITOR_CONFIG } from '../editor.config';

export const HOST_ID = '_le';
export const HOST_TAG = 'x-live-editor';
export const LOADED_FLAG = '__LE_LOADED__';
export const MESSAGE_CHANNEL = '_le_msg_v1';
export const FRAME_ID_ATTR = 'data-le-fid';
export const STYLE_ID_ATTR = 'data-le-sid';

export const RUNTIME_CONFIG = {
  maxFetchBytes: EDITOR_CONFIG.maxFetchBytes,
  debounceHtmlMs: EDITOR_CONFIG.debounceHtmlMs,
  debounceJsMs: EDITOR_CONFIG.debounceJsMs,
  traceMaxEvents: EDITOR_CONFIG.traceMaxEvents,
  traceThrottleWindowMs: EDITOR_CONFIG.traceThrottleWindowMs,
  traceMaxEventsPerWindow: EDITOR_CONFIG.traceMaxEventsPerWindow,
  traceFlushIntervalMs: EDITOR_CONFIG.traceFlushIntervalMs,
  mobileBreakpointPx: 720,
} as const;
