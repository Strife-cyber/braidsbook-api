#!/bin/sh
# Prepares the local storage of `pnpm db:up`. Safe to run again.
set -e
garage() { docker compose exec -T files /garage "$@"; }
garage bucket info braidsbook-private >/dev/null 2>&1 || garage bucket create braidsbook-private
garage bucket allow --read --write braidsbook-private --key GK000000000000000000000001 >/dev/null
# Only this bucket can be read without a key.
garage bucket website --allow braidsbook >/dev/null
