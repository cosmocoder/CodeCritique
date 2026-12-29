import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

describe('loadFastEmbed', () => {
  it.each([
    ['before', `const fastembed = await loadFastEmbed(); await import('@huggingface/transformers');`],
    ['after', `await import('@huggingface/transformers'); const fastembed = await loadFastEmbed();`],
  ])('shares one native ONNX runtime when loaded %s transformers', async (_order, imports) => {
    const script = `
      import { createRequire } from 'node:module';
      import { loadFastEmbed } from ${JSON.stringify(new URL('./fastembed-loader.js', import.meta.url).href)};
      ${imports}
      const { cache } = createRequire(import.meta.url);
      const runtimes = Object.keys(cache).filter((file) => /onnxruntime-node[\\\\/]dist[\\\\/]index\\.js$/.test(file));
      console.log(JSON.stringify({ runtimes: runtimes.length, hasModel: typeof fastembed.FlagEmbedding.init }));
    `;

    const { stdout } = await execFileAsync(process.execPath, ['--input-type=module', '--eval', script]);

    expect(JSON.parse(stdout)).toEqual({ runtimes: 1, hasModel: 'function' });
  });
});
