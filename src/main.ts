import { HOST_ID, LOADED_FLAG } from './config';
import type { HostElement } from './types';
import { mountEditorHost } from './ui/host';
import { LiveEditorApp } from './ui/layout';

function bootstrap(): void {
  (window as unknown as Record<string, unknown>)[LOADED_FLAG] = true;

  const existing = document.getElementById(HOST_ID) as HostElement | null;
  if (existing && typeof existing._t === 'function') {
    existing._t();
    return;
  }

  const { host, shadow, cleanup } = mountEditorHost();
  new LiveEditorApp(host, shadow, cleanup);
}

bootstrap();
