import { type Editor, type TuiMouseEvent, type TuiMouseEventResult, visibleWidth } from '@earendil-works/pi-tui';
import type { VimEngine } from '../engine/vim-engine';
import type { EditorCoordinate } from './editor-compass-controller';
import { segmentGraphemes } from './editor-helpers';

export function cellOffset(editor: Editor, text: string, x: number, allowEnd: boolean): number {
  let last = 0;
  for (const { index, segment } of segmentGraphemes(editor, text)) {
    last = index;
    x -= visibleWidth(segment);
    if (x < 0) return index;
  }
  return allowEnd ? text.length : last;
}

export type HitTest = (x: number, y: number, captured: boolean) => EditorCoordinate | undefined;

export class MouseController {
  private press?: EditorCoordinate;
  hitTest?: HitTest;

  constructor(
    private readonly engine: Pick<VimEngine, 'mousePlace' | 'mouseWord' | 'mouseLine' | 'mouseSelect'>,
    private readonly suppressBaseClick: (y: number) => boolean,
  ) {}

  reset(): void {
    this.press = undefined;
    this.hitTest = undefined;
  }

  handle(event: TuiMouseEvent): TuiMouseEventResult | undefined {
    if (event.button !== 'left') return;
    const { type, x, y } = event;
    if (type === 'release' && this.press) {
      // Pi sends a separate click for a stationary release.
      this.press = undefined;
      return { handled: true };
    }
    if (type === 'drag' && this.press) {
      const end = this.hitTest?.(x, y, true);
      if (end) this.engine.mouseSelect(this.press, end);
      return { handled: true, render: true };
    }
    if (type !== 'press' && type !== 'click') return;
    const hit = this.hitTest?.(x, y, false);
    if (type === 'press') this.press = hit;
    if (!hit) {
      if (type === 'click' && this.suppressBaseClick(y)) {
        return { handled: true, render: false };
      }
      return;
    }
    if (type === 'press') return { handled: true, capture: true, focus: true };
    if (event.clickCount === 3) this.engine.mouseLine(hit);
    else if (event.clickCount === 2) this.engine.mouseWord(hit);
    else this.engine.mousePlace(hit);
    return { handled: true, focus: true, render: true };
  }
}
