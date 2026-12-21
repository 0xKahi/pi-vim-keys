import type { TuiMouseEvent } from '@earendil-works/pi-tui';

export function mouse(type: TuiMouseEvent['type'], x: number, y: number, clickCount?: number): TuiMouseEvent {
  return { type, x, y, screenX: x, screenY: y, width: 30, height: 5, button: 'left', shift: false, alt: false, ctrl: false, clickCount };
}
