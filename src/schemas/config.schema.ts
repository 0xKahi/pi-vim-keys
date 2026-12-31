import z from 'zod';
import { COLOR_HEX_REGEX } from '../constants';
import { BaseKeyBindSchema, KeybindWithModifierSchema, VimKeybindSchema } from './key.schema';
import { CombinedKeybindSchema } from './keybind.schema';

const HtmlColorInputSchema = z.string().regex(COLOR_HEX_REGEX, { message: 'Invalid color format. Must be a 7-character hex code (e.g., #RRGGBB).' });

export const DEFAULT_MODE_COLORS = {
  normal: '#55BBF9',
  insert: '#72F6B2',
  visual: '#D498F8',
  visualLine: '#D498F8',
  replace: '#FDF980',
  altScreen: '#ED7892',
};

export const PartialModeColorConfigSchema = z.object({
  normal: HtmlColorInputSchema.optional(),
  insert: HtmlColorInputSchema.optional(),
  visual: HtmlColorInputSchema.optional(),
  visualLine: HtmlColorInputSchema.optional(),
  replace: HtmlColorInputSchema.optional(),
  altScreen: HtmlColorInputSchema.optional(),
});

const ModeColorConfigSchema = z.object({
  normal: HtmlColorInputSchema.optional().default(DEFAULT_MODE_COLORS.normal),
  insert: HtmlColorInputSchema.optional().default(DEFAULT_MODE_COLORS.insert),
  visual: HtmlColorInputSchema.optional().default(DEFAULT_MODE_COLORS.visual),
  visualLine: HtmlColorInputSchema.optional().default(DEFAULT_MODE_COLORS.visualLine),
  replace: HtmlColorInputSchema.optional().default(DEFAULT_MODE_COLORS.replace),
  altScreen: HtmlColorInputSchema.optional().default(DEFAULT_MODE_COLORS.altScreen),
});

const NormalModeSingleKeySchema = z.object({
  type: z.literal('single').describe('A single key to go into normal mode e.g. "escape"'),
  key: z.union([BaseKeyBindSchema, KeybindWithModifierSchema]),
});

const NormalModeSequenceSchema = z.object({
  type: z.literal('sequence').describe('A sequence of two keys to go into normal mode e.g. "kj"'),
  firstKey: BaseKeyBindSchema,
  secondKey: BaseKeyBindSchema,
});

const NormalModeConfigSchema = z.union([NormalModeSingleKeySchema, NormalModeSequenceSchema]);

const NeovimPaneSchema = z.enum(['left', 'right']).describe('Side of Pi where Rex opens Neovim.');

const KeybindConfigSchema = z.partialRecord(VimKeybindSchema, CombinedKeybindSchema);

export const PiVimKeysConfigSchema = z.object({
  $schema: z.string().optional(),
  colors: ModeColorConfigSchema.default(DEFAULT_MODE_COLORS),
  normalModeRemap: NormalModeConfigSchema.default({
    type: 'single',
    key: 'escape',
  }),
  keybinds: KeybindConfigSchema.default({}),
  rexMode: z.object({ alwaysShowStatus: z.boolean().optional().default(false) }).default({ alwaysShowStatus: false }),
  neovim: z.object({ pane: NeovimPaneSchema.default('right') }).default({ pane: 'right' }),
  mouse: z.boolean().default(true).describe('Enable Vim mouse gestures in fullscreen editors. Set to false to keep native mouse handling.'),
});
export type PiVimKeysConfig = z.infer<typeof PiVimKeysConfigSchema>;

export const PartialPiVimKeysConfigSchema = z.object({
  $schema: z.string().optional(),
  colors: PartialModeColorConfigSchema.optional(),
  normalModeRemap: NormalModeConfigSchema.optional(),
  keybinds: KeybindConfigSchema.optional(),
  rexMode: z.object({ alwaysShowStatus: z.boolean().optional() }).optional(),
  neovim: z.object({ pane: NeovimPaneSchema.optional() }).optional(),
  mouse: z.boolean().optional(),
});
export type PartialPiVimKeysConfig = z.infer<typeof PartialPiVimKeysConfigSchema>;
