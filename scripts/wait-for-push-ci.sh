#!/usr/bin/env bash
set -euo pipefail

action=$1
while true; do
  # https://cli.github.com/manual/gh_run_list
  result=$(gh run list --repo "$GITHUB_REPOSITORY" --workflow ci.yml --branch main --commit "$GITHUB_SHA" --event push --limit 1 --json conclusion --jq '.[0].conclusion // ""')
  case "$result" in
    success) exit 0 ;;
    '')
      if [ "$GITHUB_EVENT_NAME" = push ] || [ "${2:-}" = wait-on-dispatch ]; then
        sleep 15
        continue
      fi
      echo "::error::No successful CI run for a push of $GITHUB_SHA; not $action."
      exit 1 ;;
    *) echo "::error::Push CI for $GITHUB_SHA concluded: $result. Not $action."; exit 1 ;;
  esac
done
