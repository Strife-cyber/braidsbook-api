import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const PARTIAL_KEY = Buffer.from('{"private_key": "x"}').toString('base64');

// Only the settings check of deploy.sh: the script is stopped at its first write (mkdir).
describe('deploy.sh settings', () => {
  let bin: string;

  beforeAll(() => {
    bin = mkdtempSync(join(tmpdir(), 'deploy-'));
    writeFileSync(join(bin, 'mkdir'), '#!/bin/sh\nexit 1\n');
    chmodSync(join(bin, 'mkdir'), 0o755);
  });
  afterAll(() => rmSync(bin, { recursive: true, force: true }));

  const run = (settings: string) =>
    spawnSync('bash', ['deploy/deploy.sh', 'a'.repeat(40)], {
      input: settings,
      encoding: 'utf8',
      env: { PATH: `${bin}:${process.env.PATH}` },
    });

  it.each([
    ['a final backslash, which compose reads as an escaped quote', 'SMTP_PASSWORD=abc\\'],
    ['a value that is one backslash', 'SMTP_PASSWORD=\\'],
    ['a quote', "SMTP_PASSWORD=a'b"],
    ['a key the server decides', 'DATABASE_URL=x'],
    ['a Firebase value that is not a key file', 'FIREBASE_SERVICE_ACCOUNT_B64=aGVsbG8='],
    ['a Firebase key file with fields missing', `FIREBASE_SERVICE_ACCOUNT_B64=${PARTIAL_KEY}`],
  ])('refuses %s', (_, settings) => {
    const result = run(`${settings}\n`);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('Refused');
  });

  it.each(['a\\b', 'p$x#y&=', ''])('accepts the value %j', (value) => {
    expect(run(`SMTP_PASSWORD=${value}\n`).stderr).not.toContain('Refused');
  });
});
