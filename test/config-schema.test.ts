import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { createConfigJsonSchema } from '../scripts/build-schema-document';
import { DEFAULT_MODE_COLORS, PartialPiVimKeysConfigSchema, PiVimKeysConfigSchema } from '../src/schemas/config.schema';

type JsonObject = Record<string, unknown>;

const generatedSchema = createConfigJsonSchema();

function asObject(value: unknown): JsonObject {
  if (typeof value !== 'object' || value === null) throw new Error('expected a JSON object');
  return value as JsonObject;
}

function requiredKeys(schema: JsonObject): string[] {
  return Array.isArray(schema.required) ? (schema.required as string[]) : [];
}

function colorsSchema(): JsonObject {
  return asObject(asObject(generatedSchema.properties).colors);
}

function replaceSchema(): JsonObject {
  return asObject(asObject(colorsSchema().properties).replace);
}

// The published schema is the input contract for user config files. `io: 'input'`
// keeps defaulted fields optional while `io: 'output'` would mark every field that
// has a default as required, rejecting legitimate partial configs.
const validator = z.fromJSONSchema(generatedSchema as Parameters<typeof z.fromJSONSchema>[0]);

describe('mode color defaults', () => {
  it('keeps partial config colors sparse', () => {
    expect(PartialPiVimKeysConfigSchema.parse({})).toEqual({});
    expect(PartialPiVimKeysConfigSchema.parse({ colors: {} })).toEqual({ colors: {} });
    expect(PartialPiVimKeysConfigSchema.parse({ colors: { normal: '#445566' } })).toEqual({ colors: { normal: '#445566' } });
  });

  it('fills full config colors from the shared defaults', () => {
    expect(PiVimKeysConfigSchema.parse({}).colors).toEqual(DEFAULT_MODE_COLORS);
    expect(PiVimKeysConfigSchema.parse({ colors: {} }).colors).toEqual(DEFAULT_MODE_COLORS);
    expect(PiVimKeysConfigSchema.parse({ colors: { normal: '#445566' } }).colors).toEqual({ ...DEFAULT_MODE_COLORS, normal: '#445566' });
  });
});

describe('alt-screen mode config', () => {
  it('defaults the alt-screen color in runtime and generated schemas', () => {
    expect(PiVimKeysConfigSchema.parse({}).colors.altScreen).toBe('#ED7892');
    expect(PiVimKeysConfigSchema.parse({ colors: {} }).colors.altScreen).toBe('#ED7892');
    const altScreen = asObject(asObject(colorsSchema().properties).altScreen);
    expect(altScreen.default).toBe('#ED7892');
    expect(asObject(colorsSchema().default).altScreen).toBe('#ED7892');
  });

  it('accepts an overridden alt-screen color and rejects invalid colors', () => {
    const config = { colors: { altScreen: '#123456' } };
    expect(PiVimKeysConfigSchema.parse(config).colors.altScreen).toBe('#123456');
    expect(PartialPiVimKeysConfigSchema.parse(config).colors?.altScreen).toBe('#123456');
    expect(validator.safeParse(config).success).toBe(true);
    for (const schema of [PiVimKeysConfigSchema, PartialPiVimKeysConfigSchema, validator]) {
      expect(schema.safeParse({ colors: { altScreen: 'invalid' } }).success).toBe(false);
    }
  });

  it('has no default binding', () => {
    expect(PiVimKeysConfigSchema.parse({}).keybinds).toEqual({});
    expect(asObject(asObject(generatedSchema.properties).keybinds).default).toEqual({});
  });

  it('accepts editor actions and external events as keybind values', () => {
    for (const key of ['ctrl+w', '<leader>s', '<leader>oe']) {
      for (const binding of [
        'pi.vimKeys.altScreenMode',
        'pi.vimKeys.toggleRexMode',
        'pi.vimKeys.rexPaste',
        'pi.vimKeys.nvimOpen',
        'pi.vimKeys.event:x',
      ]) {
        const config = { keybinds: { [key]: binding } };
        expect(PiVimKeysConfigSchema.safeParse(config).success).toBe(true);
        expect(PartialPiVimKeysConfigSchema.safeParse(config).success).toBe(true);
        expect(validator.safeParse(config).success).toBe(true);
      }
    }
  });

  it('rejects unknown editor actions', () => {
    const config = { keybinds: { 'ctrl+w': 'pi.vimKeys.unknown' } };
    expect(PiVimKeysConfigSchema.safeParse(config).success).toBe(false);
    expect(PartialPiVimKeysConfigSchema.safeParse(config).success).toBe(false);
    expect(validator.safeParse(config).success).toBe(false);
  });
});

describe('command keybind config', () => {
  it.each([
    ['pi.vimKeys.command:mcp', true],
    ['pi.vimKeys.command:mcp login', true],
    ['pi.vimKeys.command:', false],
    ['pi.vimKeys.command:   ', false],
    ['pi.vimKeys.command:/mcp', false],
    ['pi.vimKeys.unknown', false],
  ])('validates %s', (binding, success) => {
    const config = { keybinds: { '<leader>m': binding } };
    for (const schema of [PiVimKeysConfigSchema, PartialPiVimKeysConfigSchema, validator]) {
      expect(schema.safeParse(config).success).toBe(success);
    }
  });
});

describe('rex-mode config', () => {
  it('defaults the status option to false without adding a default to partial layers', () => {
    expect(PiVimKeysConfigSchema.parse({}).rexMode).toEqual({ alwaysShowStatus: false });
    expect(PiVimKeysConfigSchema.parse({ rexMode: {} }).rexMode).toEqual({ alwaysShowStatus: false });
    expect(PartialPiVimKeysConfigSchema.parse({}).rexMode).toBeUndefined();
    expect(PartialPiVimKeysConfigSchema.parse({ rexMode: {} }).rexMode).toEqual({});
    const rexMode = asObject(asObject(generatedSchema.properties).rexMode);
    expect(asObject(rexMode.default)).toEqual({ alwaysShowStatus: false });
    expect(asObject(asObject(rexMode.properties).alwaysShowStatus).default).toBe(false);
    expect(validator.safeParse({ rexMode: {} }).success).toBe(true);
  });

  it('accepts a boolean status option and rejects strings', () => {
    for (const schema of [PiVimKeysConfigSchema, PartialPiVimKeysConfigSchema, validator]) {
      expect(schema.safeParse({ rexMode: { alwaysShowStatus: true } }).success).toBe(true);
      expect(schema.safeParse({ rexMode: { alwaysShowStatus: 'yes' } }).success).toBe(false);
    }
  });
});

describe('mouse config', () => {
  it('defaults to true only in the full config', () => {
    expect(PiVimKeysConfigSchema.parse({}).mouse).toBe(true);
    expect(PartialPiVimKeysConfigSchema.parse({})).not.toHaveProperty('mouse');
    expect(asObject(asObject(generatedSchema.properties).mouse).default).toBe(true);
  });

  it('keeps explicit false and rejects non-booleans', () => {
    expect(PiVimKeysConfigSchema.parse({ mouse: false }).mouse).toBe(false);
    expect(PartialPiVimKeysConfigSchema.parse({ mouse: false }).mouse).toBe(false);
    for (const schema of [PiVimKeysConfigSchema, PartialPiVimKeysConfigSchema, validator]) {
      expect(schema.safeParse({ mouse: 'false' }).success).toBe(false);
      expect(schema.safeParse({ mouse: false }).success).toBe(true);
    }
  });
});

describe('documented config examples', () => {
  const publishedSchema = JSON.parse(readFileSync(new URL('../assets/config.schema.json', import.meta.url), 'utf8'));
  const publishedValidator = z.fromJSONSchema(publishedSchema);

  for (const path of ['../docs/configuration.md', '../README.md']) {
    it(`validates JSON examples in ${path} against runtime and published schemas`, () => {
      const docs = readFileSync(new URL(path, import.meta.url), 'utf8');
      const examples = [...docs.matchAll(/```json\n([\s\S]*?)\n```/g)];
      expect(examples.length).toBeGreaterThan(0);
      for (const example of examples) {
        const config = JSON.parse(example[1] ?? '');
        expect(PiVimKeysConfigSchema.safeParse(config).success).toBe(true);
        expect(publishedValidator.safeParse(config).success).toBe(true);
      }
    });
  }
});

describe('generated config JSON schema (issue 3 regression)', () => {
  it('does not require defaulted top-level fields', () => {
    expect(requiredKeys(generatedSchema)).not.toContain('colors');
    expect(requiredKeys(generatedSchema)).not.toContain('normalModeRemap');
    expect(requiredKeys(generatedSchema)).not.toContain('keybinds');
  });

  it('does not require defaulted mode colors, including replace', () => {
    const required = requiredKeys(colorsSchema());
    for (const mode of ['normal', 'insert', 'visual', 'visualLine', 'replace', 'altScreen']) {
      expect(required).not.toContain(mode);
    }
  });

  it('retains the replace property and its default', () => {
    const replace = replaceSchema();
    expect(replace.type).toBe('string');
    expect(replace.default).toBe('#FDF980');
    expect(asObject(colorsSchema().default).replace).toBe('#FDF980');
  });

  it('accepts an empty config relying entirely on defaults', () => {
    expect(validator.safeParse({}).success).toBe(true);
  });

  it('accepts legacy mode-color configs that omit replace', () => {
    const result = validator.safeParse({
      colors: {
        normal: '#111111',
        insert: '#222222',
        visual: '#333333',
        visualLine: '#444444',
      },
    });
    expect(result.success).toBe(true);
  });

  it('accepts partial/defaulted configs and keybinds-only configs', () => {
    expect(validator.safeParse({ colors: {} }).success).toBe(true);
    expect(validator.safeParse({ colors: { normal: '#ABCDEF' } }).success).toBe(true);
    expect(validator.safeParse({ keybinds: { 'ctrl+w': 'app.interrupt' } }).success).toBe(true);
    expect(validator.safeParse({ normalModeRemap: { type: 'single', key: 'escape' } }).success).toBe(true);
  });

  it('still rejects invalid values so the schema has not become vacuous', () => {
    expect(validator.safeParse({ colors: { replace: 'not-a-color' } }).success).toBe(false);
    expect(validator.safeParse({ keybinds: { 'ctrl+w': 'not-a-command' } }).success).toBe(false);
  });
});
