import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const PARTIAL_KEY = Buffer.from('{"private_key": "x"}').toString('base64');
const KEY = '{"project_id": "p", "client_email": "e", "private_key": "k"}';
const encoded = (text: string) => Buffer.from(text).toString('base64');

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
    ['a truncated Firebase key file', `FIREBASE_SERVICE_ACCOUNT_B64=${encoded(KEY.slice(0, -1))}`],
  ])('refuses %s', (_, settings) => {
    const result = run(`${settings}\n`);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('Refused');
  });

  it.each(['a\\b', 'p$x#y&=', ''])('accepts the value %j', (value) => {
    expect(run(`SMTP_PASSWORD=${value}\n`).stderr).not.toContain('Refused');
  });
});

// The whole script, on a temporary folder, with the server's commands replaced by stubs.
describe('deploy.sh rollback', () => {
  let root: string;
  const path = (name: string) => join(root, name);
  const stub = (name: string, body: string) => {
    writeFileSync(path(`bin/${name}`), `#!/bin/sh\n${body}\n`);
    chmodSync(path(`bin/${name}`), 0o755);
  };

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'deploy-'));
    mkdirSync(path('bin'));
    mkdirSync(path('app/deploy/secrets'), { recursive: true });
    writeFileSync(path('app/deploy/.env'), 'API_PORT=1\nJWT_SECRET=old\n');
    for (const name of ['git', 'flock', 'curl', 'chown', 'docker']) stub(name, 'exit 0');
    const script = readFileSync('deploy/deploy.sh', 'utf8')
      .replace('/var/lib/', `${root}/lib/`)
      .replace('/var/backups/', `${root}/backups/`);
    writeFileSync(path('deploy.sh'), script);
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  const deploy = () =>
    spawnSync('bash', [path('deploy.sh'), 'a'.repeat(40)], {
      input: `JWT_SECRET=new\nFIREBASE_SERVICE_ACCOUNT_B64=${encoded(KEY)}\n`,
      encoding: 'utf8',
      env: { PATH: `${path('bin')}:${process.env.PATH}`, DEPLOY_DIR: path('app') },
    });
  const read = (name: string) => readFileSync(path(`app/deploy/${name}`), 'utf8');

  it('keeps a first Firebase key when the image cleanup fails after a healthy start', () => {
    stub('docker', 'case "$1" in images) echo braidsbook-api:older ;; rmi) exit 1 ;; esac');
    expect(deploy().status).not.toBe(0);
    expect(existsSync(path('app/deploy/secrets/service-account.json'))).toBe(true);
  });

  it.each(['secrets/service-account.json', '.env'])(
    'keeps %s whole when its backup copy fails half way',
    (file) => {
      writeFileSync(path('app/deploy/secrets/service-account.json'), 'previous key');
      const before = read(file);
      const name = file.split('/').pop();
      // Stands for a full disk: part of the copy is written, then cp fails.
      stub(
        'cp',
        `for last; do :; done
case "$*" in *${name}\\ *) printf part >"$last"; exit 1 ;; esac
exec /bin/cp "$@"`,
      );
      expect(deploy().status).not.toBe(0);
      expect(read(file)).toBe(before);
    },
  );
});
