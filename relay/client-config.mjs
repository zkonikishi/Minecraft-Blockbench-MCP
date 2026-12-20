import {readFileSync} from 'node:fs';
import {isAbsolute, join} from 'node:path';
import {spawnSync} from 'node:child_process';

// Optional Windows CurrentUser DPAPI (ConvertFrom-SecureString without -Key).
// Pass the ciphertext through stdin; neither the arguments nor errors contain client data.
function readProtected(file) {
  if (process.platform !== 'win32' || !isAbsolute(file)) throw Error();
  const encrypted = readFileSync(file, 'utf8').replace(/^\uFEFF/, '').trim();
  if (!/^[0-9a-f]+$/i.test(encrypted) || encrypted.length > 512 * 1024) throw Error();
  const ps = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const command = [
    "$ErrorActionPreference='Stop'",
    '$s=ConvertTo-SecureString -String ([Console]::In.ReadToEnd())',
    '$ptr=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)',
    'try { [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); [Console]::Write([Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr); $s.Dispose() }',
  ].join(';');
  const child = spawnSync(ps, ['-NoProfile','-NonInteractive','-Command',command], {
    input: encrypted, encoding:'utf8', windowsHide:true, timeout:10000, maxBuffer:512 * 1024,
    env:{SystemRoot:process.env.SystemRoot, USERPROFILE:process.env.USERPROFILE, TEMP:process.env.TEMP, TMP:process.env.TMP},
  });
  if (child.status !== 0 || child.error) throw Error();
  return child.stdout;
}

export function configuredClients(env = process.env, unprotect = readProtected) {
  const text = env.MINECRAFT_BLOCKBENCH_CLIENTS?.trim();
  const file = env.MINECRAFT_BLOCKBENCH_CLIENTS_DPAPI?.trim();
  if (!file && !text) return undefined;
  try {
    // An accidental shared all-access key must not bypass a protected list.
    if (file && (text || env.MINECRAFT_BLOCKBENCH_TOKEN !== undefined)) throw Error();
    const json = file ? unprotect(file) : text.startsWith('@') ? readFileSync(text.slice(1), 'utf8') : text;
    const parsed = JSON.parse(json.replace(/^\uFEFF/, ''));
    const clients = parsed?.clients ?? parsed;
    if (!clients || typeof clients !== 'object' || !Object.keys(clients).length) throw Error();
    return clients;
  } catch {
    throw Object.assign(new Error(file
      ? 'Set only MINECRAFT_BLOCKBENCH_CLIENTS_DPAPI (absolute Windows path, same user, no shared token).'
      : 'MINECRAFT_BLOCKBENCH_CLIENTS must be a JSON client array/object or @path-to-json'), {code:'INVALID_CLIENT_CONFIG'});
  }
}
