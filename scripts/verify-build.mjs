import {resolve} from 'node:path';
import {readFileSync} from 'node:fs';
import {verifyBuild} from './build-info.mjs';
import {root} from './bundle-options.mjs';

const directory = resolve(process.argv[2] || process.env.BLOCKBENCH_BUILD_DIR || resolve(root, 'dist'));
const version = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')).version;
try {
  const result = await verifyBuild(directory, {expectedVersion: version,pairRoot:root});
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
