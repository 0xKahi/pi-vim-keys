import { expect, test } from 'bun:test';
import { decoder } from '../src/nvim/protocol';
import frames from './nvim/frames.json';

test('Pi accepts only bounded compatible frames', () => {
  for (const fixture of frames) {
    let count = 0;
    const read = decoder(() => {
      count++;
    });
    const run = () => {
      for (const chunk of fixture.piChunks ?? fixture.chunks ?? []) read(Buffer.from(chunk.replaceAll('ROLE', 'nvim').repeat(fixture.repeat ?? 1)));
    };
    if (fixture.count) run();
    else expect(run).toThrow();
    expect(count).toBe(fixture.count ?? 0);
  }
});
