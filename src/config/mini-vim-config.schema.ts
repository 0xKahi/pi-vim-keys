import type { z } from 'zod';
import { PartialPiVimKeysConfigSchema } from '../schemas/config.schema';

// Defaults are applied by the resolver, not by individual layers.
export const MiniVimConfigSchema = PartialPiVimKeysConfigSchema.pick({ colors: true, normalModeRemap: true, mouse: true });

export type MiniVimConfig = z.infer<typeof MiniVimConfigSchema>;
