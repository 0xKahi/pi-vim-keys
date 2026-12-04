import { DEFAULT_KEY_TIMEOUT, DEFAULT_LEADER_KEY } from '../constants';
import type { TimeBasedSequenceOpts } from '../key-sequencer/strategies/time-based-sequence';
import { KeybindWithLeaderKeySchema, VimBaseKeySequenceSchema, type VimKeybind, VimKeybindSchema } from '../schemas/key.schema';

export type PartitionedVimKeybinds<T> = {
  leaderMap: Map<string, T>;
  directMap: Map<string, T>;
  leaderSequences?: TimeBasedSequenceOpts;
};

export function partitionVimKeybinds<T>(record: Partial<Record<VimKeybind, T>>, opts?: { validate?: boolean }): PartitionedVimKeybinds<T> {
  const leaderMap = new Map<string, T>();
  const directMap = new Map<string, T>();

  for (const [vimKeybind, value] of Object.entries(record)) {
    if (value === undefined) continue;
    if (opts?.validate) VimKeybindSchema.parse(vimKeybind);

    if (KeybindWithLeaderKeySchema.safeParse(vimKeybind).success) {
      const key = vimKeybind.slice('<leader>'.length);
      const res = VimBaseKeySequenceSchema.safeParse(key);
      if (res.success) {
        leaderMap.set(res.data, value as T);
      }
    } else {
      directMap.set(vimKeybind, value as T);
    }
  }

  const result: PartitionedVimKeybinds<T> = { leaderMap, directMap };
  if (leaderMap.size > 0) {
    result.leaderSequences = {
      leader: DEFAULT_LEADER_KEY,
      sequences: [...leaderMap.keys()],
      timeout: DEFAULT_KEY_TIMEOUT,
    };
  }
  return result;
}
