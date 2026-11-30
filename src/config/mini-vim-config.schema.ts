import { z } from 'zod';
import { PartialPiVimKeysConfigSchema } from '../schemas/config.schema';

const vimSettings = PartialPiVimKeysConfigSchema.pick({ colors: true, normalModeRemap: true });
const colors = vimSettings.shape.colors.unwrap().shape;

// Defaults are applied by the resolver, not by individual layers. Keep colors
// sparse even when a caller parses overrides before passing them to us.
export const MiniVimConfigSchema = vimSettings.extend({
  colors: z
    .object({
      normal: colors.normal.unwrap(),
      insert: colors.insert.unwrap(),
      visual: colors.visual.unwrap(),
      visualLine: colors.visualLine.unwrap(),
      replace: colors.replace.unwrap(),
      altScreen: colors.altScreen.unwrap(),
    })
    .optional(),
});

export type MiniVimConfig = z.infer<typeof MiniVimConfigSchema>;
