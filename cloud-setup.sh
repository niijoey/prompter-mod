#!/bin/bash
# Installs Prompter in a Claude Code cloud session. A cloud environment's
# setup script runs it with:
#   curl -fsSL https://raw.githubusercontent.com/niijoey/prompter-mod/main/cloud-setup.sh | bash || true
# It never fails the session: whatever happens is written to the log.

REPO=niijoey/prompter-mod
LOG=/tmp/prompter-setup.log
exec >>"$LOG" 2>&1
echo "== $(date -u) Prompter cloud setup"

if ! command -v claude >/dev/null; then
  echo "claude is not on PATH; nothing installed"
  exit 0
fi

# The usual way: add this repo as a marketplace and install from it.
if claude plugin marketplace add "$REPO" && claude plugin install prompter@prompter; then
  echo "installed from GitHub"
  exit 0
fi

# The GitHub proxy can refuse a clone of a repo the session isn't attached to,
# but raw files from public repos still arrive, so fetch them and install locally.
echo "GitHub install failed; fetching the files instead"
DIR=/opt/prompter-mod
BASE="https://raw.githubusercontent.com/$REPO/main"
for f in \
  .claude-plugin/marketplace.json \
  plugins/prompter/.claude-plugin/plugin.json \
  plugins/prompter/hooks/hooks.json \
  plugins/prompter/hooks/register.tsx \
  plugins/prompter/hooks/format.ts \
  plugins/prompter/hooks/parse.ts \
  plugins/prompter/hooks/prompts.ts \
  plugins/prompter/types/index.d.ts
do
  curl -fsSL --create-dirs -o "$DIR/$f" "$BASE/$f" || { echo "could not fetch $f"; exit 0; }
done
claude plugin marketplace add "$DIR" && claude plugin install prompter@prompter && echo "installed from fetched files"
exit 0
