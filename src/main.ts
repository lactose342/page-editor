import { HOST_ID, LOADED_FLAG } from './config';
import { instrumentJavaScript } from './trace/instrumenter';
import { buildTraceRuntimeScript } from './trace/runtime-script';
import type { HostElement } from './types';
import { mountEditorHost } from './ui/host';
import { LiveEditorApp } from './ui/layout';
import { TracePanelView } from './ui/trace-panel';

function bootstrap(): void {
  (window as unknown as Record<string, unknown>)[LOADED_FLAG] = true;

  const existing = document.getElementById(HOST_ID) as HostElement | null;
  if (existing && typeof existing._t === 'function') {
    existing._t();
    return;
  }

  const { host, shadow, cleanup } = mountEditorHost();

  let app: LiveEditorApp | null = null;
  const tracePanel = new TracePanelView({
    onToggleCapture: (enabled) => {
      app?.setTraceCaptureEnabled(enabled);
    },
    onToggleTraceWrites: (traceWrites) => {
      app?.setTraceWritesEnabled(traceWrites);
    },
  });

  app = new LiveEditorApp(host, shadow, cleanup, {
    panelElement: tracePanel.element,
    buildRuntimeScript: buildTraceRuntimeScript,
    instrumentScript: instrumentJavaScript,
    ingestEvents: (events, throttled, capped) => tracePanel.ingest(events, throttled, capped),
    clearEvents: () => tracePanel.clear(),
    setActiveTraceEnabled: (enabled) => tracePanel.setCaptureEnabled(enabled),
    setVisible: (visible) => tracePanel.setVisible(visible),
    onJumpToLocation: (cb) => tracePanel.setOnJumpToLocation(cb),
  });
}

bootstrap();
