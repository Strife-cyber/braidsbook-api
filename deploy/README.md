# Running the API on a VPS

`compose.yml` runs one environment: PostGIS, Redis and the API, the API on `127.0.0.1:$API_PORT` only.
Put nginx (TLS) in front of it, or reach it through an SSH tunnel. Every command runs from this folder.

## First time

```sh
cp env.example .env   # then fill it in; keep it out of git
docker compose build
docker compose up -d db redis
docker compose run --rm tools pnpm db:migrate
docker compose up -d api
curl -fsS http://127.0.0.1:$API_PORT/api/v2/health
```

The first super admin: `docker compose run --rm tools pnpm admin:create <email> <first> <last> [country] [language]`.

## Continuous deployment

Every push to `main` whose checks pass is deployed to staging by the `deploy-staging` job of
`.github/workflows/ci.yml`. It connects over SSH and runs `deploy.sh` with the commit id:
build, database backup (the last 10 kept in `/var/backups/<folder>`), migrations, start, health check,
and the previous version put back if the new one is not healthy. Migrations are not undone: restore
the backup with `pg_restore` if one broke something.

### Settings

The app's settings live in the GitHub environment `staging` (only `main` can use it): secrets for keys and
passwords, variables for addresses and names. Variables show in the public logs. Each deployment writes them
into `deploy/.env`, replacing only those keys; an empty or deleted one leaves the server's line as it is.
The secret `FIREBASE_SERVICE_ACCOUNT` holds the whole service-account file; it is written to
`deploy/secrets/`, which the API reads. To apply a change without a new commit, re-run the last `deploy-staging` job.

`COMPOSE_PROJECT_NAME`, `API_PORT`, `POSTGRES_PASSWORD`, `DATABASE_URL`, `NODE_ENV` and `TRUST_PROXY_HOPS`
are set on the server only. A new setting is added to `ci.yml` and to `ALLOWED` in `deploy.sh`.

The repository is public, so the key can do nothing else:

- On the server, a `deploy-api` user without a shell or Docker access. Its key in
  `~deploy-api/.ssh/authorized_keys` is forced to one command:
  `restrict,command="sudo /usr/local/sbin/braidsbook-api-deploy \"$SSH_ORIGINAL_COMMAND\"" ssh-ed25519 AAAA...`
- `/etc/sudoers.d/braidsbook-api-deploy`: `deploy-api ALL=(root) NOPASSWD: /usr/local/sbin/braidsbook-api-deploy *`
- `/usr/local/sbin/braidsbook-api-deploy` is a copy of `deploy.sh` owned by root. After changing
  `deploy.sh`, install it again by hand (`install -o root -g root -m 755 deploy.sh /usr/local/sbin/braidsbook-api-deploy`).
  It needs `jq` on the server.
- Repository secrets: `STAGING_SSH_KEY` (the private key), `STAGING_SSH_HOST`, `STAGING_SSH_KNOWN_HOSTS`
  (`ssh-keyscan` of the host). Without them the job only prints a notice.

By hand, as root on the server: `braidsbook-api-deploy <full commit sha>`.

## Import the old data (empties the database first)

```sh
docker compose --profile import up -d --wait import-source
mysqldump ... braidsbook_staging | docker compose exec -T import-source mysql -uroot -pimport braidsbook_staging
docker compose run --rm tools pnpm import:staging --dry-run   # report only
docker compose run --rm tools pnpm import:staging
docker compose --profile import down import-source            # the copy lives in memory only
```
