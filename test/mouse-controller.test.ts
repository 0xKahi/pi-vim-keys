import { expect, it, mock } from 'bun:test';
import { MouseController } from '../src/editor/mouse-controller';
import { mouse } from './helpers/mouse';

function setup() {
  const engine = { mousePlace: mock(() => true), mouseWord: mock(() => true), mouseLine: mock(() => true), mouseSelect: mock(() => true) };
  const controller = new MouseController(engine, y => y > 0 && y <= 2);
  controller.hitTest = (col, line) => ({ col, line });
  return { engine, controller };
}

it('ignores wheel events and non-left buttons', () => {
  const { controller, engine } = setup();
  expect(controller.handle(mouse('wheel', 1, 1))).toBeUndefined();
  for (const button of ['right', 'middle'] as const) {
    expect(controller.handle({ ...mouse('press', 1, 1), button })).toBeUndefined();
    expect(controller.handle({ ...mouse('click', 1, 1), button })).toBeUndefined();
  }
  expect(engine.mousePlace).not.toHaveBeenCalled();
});

it('suppresses rejected clicks only on rows where the base editor would move the cursor', () => {
  const { controller, engine } = setup();
  controller.hitTest = () => undefined;
  for (const y of [1, 2]) {
    expect(controller.handle(mouse('press', 0, y))).toBeUndefined();
    expect(controller.handle(mouse('click', 0, y))).toEqual({ handled: true, render: false });
  }
  for (const y of [-1, 0, 3]) expect(controller.handle(mouse('click', 0, y))).toBeUndefined();
  expect(engine.mousePlace).not.toHaveBeenCalled();
});

it('keeps capture without changing the selection when a drag has no target', () => {
  const { controller, engine } = setup();
  controller.handle(mouse('press', 1, 0));
  controller.hitTest = () => undefined;
  expect(controller.handle(mouse('drag', 3, 0))?.handled).toBe(true);
  expect(engine.mouseSelect).not.toHaveBeenCalled();
  expect(controller.handle(mouse('release', 3, 0))?.handled).toBe(true);
});

it('waits for the synthesized click and uses each count immediately', () => {
  const { engine, controller } = setup();
  for (const count of [undefined, 2, 3]) {
    expect(controller.handle(mouse('press', 2, 0))).toMatchObject({ capture: true, focus: true });
    controller.handle(mouse('release', 2, 0));
    expect(engine.mouseSelect).not.toHaveBeenCalled();
    if (!count) expect(engine.mousePlace).not.toHaveBeenCalled();
    controller.handle(mouse('click', 2, 0, count));
    const action = count === 3 ? engine.mouseLine : count === 2 ? engine.mouseWord : engine.mousePlace;
    expect(action).toHaveBeenCalledTimes(1);
    expect(action).toHaveBeenCalledWith({ line: 0, col: 2 });
  }
});

it('keeps the original press through reverse drags and drops only capture on release/reset', () => {
  const { engine, controller } = setup();
  controller.handle(mouse('press', 5, 1));
  controller.handle(mouse('drag', 4, 1));
  controller.handle(mouse('drag', 0, 0));
  expect(engine.mouseSelect).toHaveBeenLastCalledWith({ col: 5, line: 1 }, { col: 0, line: 0 });
  expect(controller.handle(mouse('release', -1, -1))?.handled).toBe(true);
  expect(controller.handle(mouse('drag', 3, 0))).toBeUndefined();
  controller.handle(mouse('press', 5, 1));
  controller.reset();
  expect(controller.handle(mouse('drag', 3, 0))).toBeUndefined();
  expect(engine.mouseSelect).toHaveBeenCalledTimes(2);
});
