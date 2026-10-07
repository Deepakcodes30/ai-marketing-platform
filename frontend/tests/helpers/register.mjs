// The app's source uses extensionless ESM imports (a bundler resolves them). This lets plain Node load that source for tests.
import { register } from 'node:module';
register('./resolve-hooks.mjs', import.meta.url);
