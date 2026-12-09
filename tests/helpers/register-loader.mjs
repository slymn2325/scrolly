import { register } from 'node:module';

const LOADER_FLAG = '__scrollyTsEsmLoaderRegistered';

if (!globalThis[LOADER_FLAG]) {
  register('./ts-esm-loader.mjs', import.meta.url);
  globalThis[LOADER_FLAG] = true;
}
