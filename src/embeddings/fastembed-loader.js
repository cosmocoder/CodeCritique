/**
 * FastEmbed Loader Module
 *
 * fastembed and @huggingface/transformers depend on different onnxruntime-node versions,
 * and Node.js crashes when both native runtimes run in one process.
 */

import { registerHooks } from 'node:module';

/**
 * Import fastembed so that it uses the onnxruntime-node of @huggingface/transformers.
 * Always load fastembed through this function. A static import would load its own runtime.
 *
 * @returns {Promise<typeof import('fastembed')>} The fastembed module
 */
export async function loadFastEmbed() {
  const parentURL = import.meta.resolve('@huggingface/transformers');
  const hooks = registerHooks({
    resolve: (specifier, context, nextResolve) =>
      nextResolve(specifier, specifier === 'onnxruntime-node' ? { ...context, parentURL } : context),
  });

  try {
    // eslint-disable-next-line no-restricted-syntax -- a static import would resolve before the hook exists
    return await import('fastembed');
  }
  finally {
    hooks.deregister();
  }
}
