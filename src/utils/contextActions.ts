/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type ContextActionDetail =
  | { type: 'whatsapp:reply'; messageId: string }
  | { type: 'whatsapp:react'; messageId: string; emoji: string }
  | { type: 'whatsapp:delete'; messageId: string }
  | { type: 'whatsapp:toggle-search' }
  | { type: 'charts:toggle-puzzles' }
  | { type: 'charts:reset-zoom' }
  | { type: 'charts:toggle-grid' }
  | { type: 'charts:toggle-target' }
  | { type: 'charts:export-csv' }
  | { type: 'calendar:go-today' }
  | { type: 'calendar:select-day'; dayKey: string }
  | { type: 'synclog:open-manual' }
  | { type: 'synclog:export-csv' }
  | { type: 'synclog:export-json' }
  | { type: 'settings:save' }
  | { type: 'settings:switch-section'; section: string };

export const CONTEXT_ACTION_EVENT = 'roadto2000:ctx-action';

export function dispatchContextAction(detail: ContextActionDetail): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<ContextActionDetail>(CONTEXT_ACTION_EVENT, { detail }));
}
