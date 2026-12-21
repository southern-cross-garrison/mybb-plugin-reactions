#!/usr/bin/env bash
# Shared configuration for the dev-environment scripts.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

# .env fills in what the environment does not already say, so `PHP_VERSION=8.5
# ./scripts/bootstrap.sh` wins over a PHP_VERSION in .env - the same precedence docker
# compose gives the two.
if [ -f "$REPO_ROOT/.env" ]; then
    _reactions_env_before="$(export -p)"
    # shellcheck disable=SC1091
    set -a && . "$REPO_ROOT/.env" && set +a
    eval "$_reactions_env_before"
    unset _reactions_env_before
fi

# Kept in step with the MyBB the custom theme is exported from, so the theme imports
# without MyBB's version check having to be waived.
MYBB_VERSION="${MYBB_VERSION:-1841}"
MYBB_SHA256="${MYBB_SHA256:-48cc76e9e1146ea052756575991f43f51a634f125eea06d05ce9041b03eedeaa}"
MYBB_URL="https://resources.mybb.com/downloads/mybb_${MYBB_VERSION}.zip"

WEB_PORT="${WEB_PORT:-8090}"
DB_PORT="${DB_PORT:-3317}"
BASE_URL="${BASE_URL:-http://localhost:${WEB_PORT}}"

# The forum's custom theme, imported by scripts/install-theme.sh. Pinned to a commit so
# the provisioned database snapshot is reproducible; override in .env to track a branch.
THEME_REPO="${THEME_REPO:-https://github.com/southern-cross-garrison/mybb-custom-theme.git}"
THEME_REF="${THEME_REF:-1d1b562188e81a9d094ae58da3b8799df38f1751}"
THEME_XML="${THEME_XML:-SCG-Responsive.xml}"

# Smart Thread Link, the companion plugin the custom theme's thread listings need. The
# theme links threads with {$thread['smartlink']}, which is this plugin's variable and not
# one MyBB sets, so a board with the theme but not the plugin renders every thread subject
# on forumdisplay as href="" and nothing in a forum is clickable. Pinned like the theme so
# the provisioned snapshot stays reproducible.
SMARTLINK_REPO="${SMARTLINK_REPO:-https://github.com/southern-cross-garrison/mybb-plugin-smartlink.git}"
SMARTLINK_REF="${SMARTLINK_REF:-734b21eca0b617ea982feec0d994700f3ab48aad}"

FORUM_DIR="$REPO_ROOT/test-forum"
DEVENV_DIR="$REPO_ROOT/.devenv"
CACHE_DIR="$DEVENV_DIR/cache"
THEME_DIR="$CACHE_DIR/theme"
SMARTLINK_DIR="$CACHE_DIR/smartlink"
SNAPSHOT_FILE="$DEVENV_DIR/snapshot.sql"

DB_NAME="mybb"
DB_USER="mybb"
DB_PASS="mybbpassword"
DB_ROOT_PASS="rootpassword"
TABLE_PREFIX="mybb_"

# Fixture credentials used by both provisioning and the e2e suite.
ADMIN_USER="admin"
ADMIN_PASS="adminpass123"
ADMIN_EMAIL="admin@example.test"

dc() { docker compose "$@"; }

log() { printf '\033[1;34m==>\033[0m %s\n' "$*"; }
die() { printf '\033[1;31mERROR:\033[0m %s\n' "$*" >&2; exit 1; }
