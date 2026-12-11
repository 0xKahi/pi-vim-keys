import { describe, expect, it, spyOn } from 'bun:test';
import { KeySequencer } from '../src/key-sequencer';
import { MultiCharKeySequence } from '../src/key-sequencer/strategies/multi-char-sequence';
import { PrintableCharKeySequence } from '../src/key-sequencer/strategies/printable-char-sequence';
import { SchemaBasedKeySequence } from '../src/key-sequencer/strategies/schema-based-sequence';
import { TimeBasedKeySequence } from '../src/key-sequencer/strategies/time-based-sequence';
import { CharOnlyKeySchema } from '../src/schemas/key.schema';

describe('KeySequencer', () => {
  it('clears a timed-out sequence payload when a fresh leader starts', () => {
    const now = spyOn(Date, 'now').mockReturnValue(1000);
    try {
      const sequencer = new KeySequencer();
      sequencer.register(new TimeBasedKeySequence({ leader: 'space', sequences: ['ab'], timeout: 100 }));
      sequencer.match(' ');
      sequencer.match('a');
      expect(sequencer.pendingKey).toEqual({ leader: 'space', seqKey: 'a' });
      now.mockReturnValue(1101);
      expect(sequencer.pendingKey).toBeNull();
      expect(sequencer.match(' ').result).toBe('pending');
      expect(sequencer.pendingKey).toEqual({ leader: 'space', seqKey: undefined });
      sequencer.match('a');
      expect(sequencer.match('b').result).toBe('completed');
    } finally {
      now.mockRestore();
    }
  });

  it('accepts a pre-parsed key without parsing raw data', () => {
    const sequencer = new KeySequencer();
    sequencer.register(new MultiCharKeySequence({ leader: 'g', sequences: ['g'] }));
    expect(sequencer.match('unparseable', 'g').result).toBe('pending');
    expect(sequencer.match('unparseable', 'g').result).toBe('completed');
    expect(sequencer.match('g', undefined).result).toBe('none');
  });

  it.each([
    new MultiCharKeySequence({ leader: 'g', sequences: ['ab'] }),
    new PrintableCharKeySequence({ leader: 'r' }),
    new SchemaBasedKeySequence({ leader: 'f', schema: CharOnlyKeySchema }),
    new TimeBasedKeySequence({ leader: 'space', sequences: ['ab'], timeout: 100 }),
  ])('resets pending strategy state without replacing registrations', strategy => {
    const sequencer = new KeySequencer();
    sequencer.register(strategy);
    strategy.match(strategy.leader);
    sequencer.reset();
    sequencer.reset();
    expect(strategy.pendingSequence).toBe(false);
    expect(sequencer.pendingKey).toBeNull();
    expect(sequencer.registry.get(strategy.leader)).toBe(strategy);
    expect(sequencer.match('raw', strategy.leader).result).toBe('pending');
  });
});
