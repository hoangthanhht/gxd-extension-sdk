// Builds dist/gxdLicenseClient.js (CommonJS, Node) from src/.
// Runs on "npm install" of this package from git (prepare script), so extensions get dist/ without a registry.
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
await build({
	entryPoints: [path.join(here, 'src', 'gxdLicenseClient.ts')],
	outfile: path.join(here, 'dist', 'gxdLicenseClient.js'),
	bundle: true,
	platform: 'node',
	format: 'cjs',
	target: 'node20',
	external: ['vscode'],
	charset: 'utf8',
	logLevel: 'info',
});
