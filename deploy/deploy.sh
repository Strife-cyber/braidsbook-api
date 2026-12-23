#!/usr/bin/env bash
# Deploys one commit of main to this environment: build, back up, migrate, start, check health,
# and put the previous version back if the new one is not healthy.
#
# The server runs a root-owned copy, never this file: a commit cannot change what CI may run there.
#   install -o root -g root -m 755 deploy/deploy.sh /usr/local/sbin/braidsbook-api-deploy
# CI reaches it through an SSH key that can run nothing else (see README.md).
set -euo pipefail

SHA="${1:-}"
[[ "$SHA" =~ ^[0-9a-f]{40}$ ]] || { echo "usage: braidsbook-api-deploy <full commit sha>" >&2; exit 2; }

DIR="${DEPLOY_DIR:-/var/www/braidsbook-api-staging}"
BRANCH="${DEPLOY_BRANCH:-main}"
STATE="/var/lib/$(basename "$DIR")"
BACKUPS="/var/backups/$(basename "$DIR")"
mkdir -p "$STATE" "$BACKUPS"

exec 9>"$STATE/lock"
flock -n 9 || { echo "Another deployment is running" >&2; exit 1; }

cd "$DIR"
git fetch -q origin "$BRANCH"
git merge-base --is-ancestor "$SHA" "origin/$BRANCH" || { echo "$SHA is not on $BRANCH" >&2; exit 1; }

PREV="$(cat "$STATE/deployed" 2>/dev/null || echo local)"
PREV_IMAGE="braidsbook-api:$PREV"
PORT="$(sed -n 's/^API_PORT=//p' deploy/.env)"
echo "Deploying $SHA (running: $PREV)"

git checkout -q --detach "$SHA"
cd deploy
export API_IMAGE="braidsbook-api:$SHA" TOOLS_IMAGE="braidsbook-api-tools:$SHA"
docker compose build -q api tools

BACKUP="$BACKUPS/$(date -u +%Y%m%dT%H%M%SZ)-before-${SHA:0:7}.dump"
docker compose exec -T db pg_dump -U postgres -Fc braidsbook >"$BACKUP"
ls -1t "$BACKUPS"/*.dump | tail -n +11 | xargs -r rm --
echo "Backup: $BACKUP"

docker compose run --rm -T tools pnpm db:migrate

if docker compose up -d --wait --wait-timeout 120 api && curl -fsS "http://127.0.0.1:$PORT/api/v2/health"; then
  echo "$SHA" >"$STATE/deployed"
  echo
  # Keep the images of this version and the previous one, for the next rollback.
  docker images --format '{{.Repository}}:{{.Tag}}' | grep -E '^braidsbook-api(-tools)?:' |
    { grep -vE ":($SHA|$PREV)$" || true; } | xargs -r docker rmi -f >/dev/null
  docker image prune -f >/dev/null
  echo "Deployed $SHA"
else
  echo "Not healthy: putting $PREV back. Migrations stay applied; the backup is $BACKUP" >&2
  docker compose logs --tail=80 api >&2 || true
  [ "$PREV" = local ] || git -C "$DIR" checkout -q --detach "$PREV"
  API_IMAGE="$PREV_IMAGE" docker compose up -d --wait --wait-timeout 120 api
  exit 1
fi
