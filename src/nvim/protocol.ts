import { z } from 'zod';

const message = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('hello'), version: z.literal(3), role: z.literal('nvim'), block: z.string().regex(/^block:[\w-]+$/) }),
  z.strictObject({ type: z.literal('append'), generation: z.int().positive(), id: z.int().positive(), text: z.string() }),
]);

export function decoder(receive: (value: z.infer<typeof message>) => void) {
  let partial: Buffer = Buffer.alloc(0);
  const utf8 = new TextDecoder('utf-8', { fatal: true });
  return (chunk: Buffer) => {
    const data = Buffer.concat([partial, chunk]);
    let start = 0;
    for (;;) {
      const end = data.indexOf(10, start);
      if ((end < 0 ? data.length : end) - start > 256 * 1024) throw new Error('Frame too large');
      if (end < 0) {
        partial = data.subarray(start);
        return;
      }
      receive(message.parse(JSON.parse(utf8.decode(data.subarray(start, end)))));
      start = end + 1;
    }
  };
}
