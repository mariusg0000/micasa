#!/usr/bin/env bash
#
# WHAT: Deploy this MiCasa checkout to the existing native NAS systemd service
#       without overwriting server configuration or persistent data.
# HOW:  Build a runtime-only bundle locally inside a temporary staging directory,
#       copy it into a timestamped remote release through a `.staging-<id>`
#       directory, atomically switch the remote `current` symlink under a remote
#       flock, restart the existing user service, verify health, and roll back
#       atomically to the previous release if the new one does not become healthy.
#       The remote unit, environment file, and `data` directory are never written.
#
# Usage:
#   ./deploy.sh [--dry-run] [--help]
#
# Options:
#   --dry-run   Report the actions that would be taken without any remote write,
#               release switch, or service restart. Read-only preflight still runs.
#   -h, --help  Show this help and exit.
#
# Configuration (environment variables, with defaults):
#   MICASA_DEPLOY_HOST     user@nas.example.com
#   MICASA_DEPLOY_PATH     /opt/micasa
#   MICASA_SERVICE         micasa
#   MICASA_HEALTH_URL      http://localhost:3000/login
#   MICASA_ENV_FILE        /opt/micasa/.env
#   DEPLOY_NODE_MAJOR      22
#   DEPLOY_HEALTH_TIMEOUT  30
#
# Safety contract:
#   - Never transfers source, Next/TS/Tailwind/PostCSS/ESLint/Docker configs,
#     docs, local `.micasa-data`, env files, systemd units, or data.
#   - Never reads or prints the contents of the remote environment file.
#   - Preserves every existing remote release and never deletes persistent data.
#   - Concurrent finalization is serialized by a remote `flock`; a local `flock`
#     also prevents two runs from this machine. The rollback marker is global to
#     the deploy root and tagged with the release id, so a concurrent deploy from
#     another host can only make rollback refuse (fail closed), never restore the
#     wrong release.

set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$SCRIPT_DIR"

MICASA_DEPLOY_HOST="${MICASA_DEPLOY_HOST:-user@nas.example.com}"
MICASA_DEPLOY_PATH="${MICASA_DEPLOY_PATH:-/opt/micasa}"
MICASA_SERVICE="${MICASA_SERVICE:-micasa}"
MICASA_HEALTH_URL="${MICASA_HEALTH_URL:-http://localhost:3000/login}"
MICASA_ENV_FILE="${MICASA_ENV_FILE:-/opt/micasa/.env}"
DEPLOY_NODE_MAJOR="${DEPLOY_NODE_MAJOR:-22}"
DEPLOY_HEALTH_TIMEOUT="${DEPLOY_HEALTH_TIMEOUT:-30}"

SSH_BASE_OPTS=(-o BatchMode=yes -o ConnectTimeout=10 -o ServerAliveInterval=15 -o ServerAliveCountMax=4)

DRY_RUN=0
STAGING_DIR=""
BUNDLE_DIR=""
BUILD_DIR=""
ID=""
REMOTE_STAGING=""
REMOTE_STAGING_CREATED=0
REMOTE_STAGING_CONSUMED=0
NODE_DIR=""

log() { printf 'deploy: %s\n' "$*"; }
die() { printf 'deploy: error: %s\n' "$*" >&2; exit 1; }

usage() {
  cat <<'USAGE'
Usage: ./deploy.sh [--dry-run] [--help]

Options:
  --dry-run   Report the actions that would be taken without any remote write,
              release switch, or service restart. Read-only preflight still runs.
  -h, --help  Show this help and exit.

Configuration (environment variables, with defaults):
  MICASA_DEPLOY_HOST     user@nas.example.com
  MICASA_DEPLOY_PATH     /opt/micasa
  MICASA_SERVICE         micasa
  MICASA_HEALTH_URL      http://localhost:3000/login
  MICASA_ENV_FILE        /opt/micasa/.env
  DEPLOY_NODE_MAJOR      22
  DEPLOY_HEALTH_TIMEOUT  30

The remote unit, environment file, and persistent data are never modified or
removed, and existing releases are preserved.
USAGE
}

# WHAT: Run a generated bash script on the remote host over a noninteractive SSH
#       session, exporting the given NAME=value assignments as shell variables.
# HOW:  Values are shell-escaped with printf %q, so no eval or raw interpolation
#       of untrusted input is used. The script is passed on stdin to `bash -s`.
remote_exec() {
  local script="$1"; shift
  local preamble="" arg
  for arg in "$@"; do
    preamble+="$(printf '%s=%q\n' "${arg%%=*}" "${arg#*=}")"$'\n'
  done
  printf '%s%s\n' "$preamble" "$script" | ssh "${SSH_BASE_OPTS[@]}" "$MICASA_DEPLOY_HOST" 'bash -s'
}

# WHAT: Resolve a Node.js binary whose major version matches DEPLOY_NODE_MAJOR.
# HOW:  Prefer the current PATH, otherwise the first matching NVM installation.
#       Its bin directory is prepended to PATH so `npm` resolves to the same Node.
resolve_node() {
  local candidate
  if command -v node >/dev/null 2>&1 && [[ "$(node -v)" == "v${DEPLOY_NODE_MAJOR}."* ]]; then
    NODE_DIR="$(cd -- "$(dirname -- "$(command -v node)")" && pwd)"
    return 0
  fi
  for candidate in "${NVM_DIR:-$HOME/.nvm}/versions/node/v${DEPLOY_NODE_MAJOR}"*/bin/node; do
    if [[ -x "$candidate" ]]; then
      NODE_DIR="$(cd -- "$(dirname -- "$candidate")" && pwd)"
      return 0
    fi
  done
  return 1
}

# WHAT: Report whether a path exists on the remote host. Read-only.
remote_exists() {
  local path="$1"
  remote_exec 'set -euo pipefail
if [[ -e "$P" || -L "$P" ]]; then exit 0; else exit 1; fi' P="$path"
}

# WHAT: Print the resolved target of the remote `current` symlink. Read-only.
remote_current_target() {
  remote_exec 'set -euo pipefail
readlink -f "$ROOT/current" 2>/dev/null || true' ROOT="$MICASA_DEPLOY_PATH"
}

# WHAT: Print the canonical (symlink-resolved) form of a remote path. Read-only.
remote_canonical_path() {
  remote_exec 'set -euo pipefail
readlink -f -- "$P" 2>/dev/null || true' P="$1"
}

# WHAT: Report whether the deployed user service is currently active. Read-only.
remote_service_active() {
  remote_exec 'set -euo pipefail
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
systemctl --user is-active --quiet "$SERVICE"' SERVICE="$MICASA_SERVICE" >/dev/null 2>&1
}

# WHAT: Report whether the health endpoint completes an HTTP exchange with a
#       non-error status.
# HOW:  The curl exit status must be zero and the reported code must be a real
#       100-399 response. A transport failure (timeout, refusal, DNS) or curl's
#       code 000 for "no response" is unhealthy, never a success.
health_url_ok() {
  local code
  code="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 5 "$MICASA_HEALTH_URL" 2>/dev/null)" || return 1
  [[ "$code" =~ ^[1-3][0-9]{2}$ ]]
}

# WHAT: Poll the service state and health endpoint until both are healthy or the
#       timeout elapses.
wait_for_health() {
  local label="$1"
  local deadline=$(( SECONDS + DEPLOY_HEALTH_TIMEOUT ))
  while (( SECONDS < deadline )); do
    if remote_service_active && health_url_ok; then
      log "${label}: service active and ${MICASA_HEALTH_URL} responding"
      return 0
    fi
    sleep 2
  done
  return 1
}

REMOTE_PREFLIGHT=$(cat <<'REMOTE'
set -euo pipefail
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
fail() { printf 'remote preflight: %s\n' "$*" >&2; exit 1; }

for tool in bash systemctl flock rsync readlink sed grep head id mkdir mv rm ln; do
  command -v "$tool" >/dev/null 2>&1 || fail "missing remote tool: $tool"
done

[[ -d "$ROOT" ]] || fail "deploy root not found: $ROOT"
[[ -d "$ROOT/data" ]] || fail "persistent data directory not found: $ROOT/data"
[[ -L "$ROOT/current" ]] || fail "current symlink not found: $ROOT/current"
[[ -d "$ROOT/current" ]] || fail "current symlink does not resolve to a directory"
[[ -f "$ENV_FILE" ]] || fail "expected environment file not found: $ENV_FILE"
systemctl --user cat "$SERVICE" >/dev/null 2>&1 || fail "user service not found: $SERVICE"

exec_start="$(systemctl --user show -p ExecStart --value "$SERVICE" 2>/dev/null || true)"
bin_path="$(printf '%s' "$exec_start" | grep -oE '/([^ ;]*/)?bin/(node|npm)' | head -n1 || true)"
node_path=""
case "$bin_path" in
  */npm)  node_path="${bin_path%/npm}/node" ;;
  */node) node_path="$bin_path" ;;
esac
[[ -n "$node_path" && -x "$node_path" ]] || fail "could not resolve the Node.js runtime pinned by $SERVICE ExecStart; refusing to fall back to a PATH Node"
version="$("$node_path" --version 2>/dev/null || true)"
[[ "$version" == "v${NODE_MAJOR}."* ]] || fail "service Node is '${version:-unknown}' but major ${NODE_MAJOR} is expected (path: $node_path)"
platform="$("$node_path" -p 'process.platform + "-" + process.arch' 2>/dev/null || true)"
[[ -n "$platform" ]] || fail "could not determine the remote Node platform/arch (path: $node_path)"
[[ "$platform" == "$LOCAL_PLATFORM" ]] || fail "local Node platform/arch '$LOCAL_PLATFORM' differs from remote '$platform'; locally built node_modules cannot be shared (path: $node_path)"
printf 'preflight ok: service=%s node=%s platform=%s current=%s\n' "$SERVICE" "$version" "$platform" "$(readlink -f "$ROOT/current")"
REMOTE
)

REMOTE_STAGE_PREP=$(cat <<'REMOTE'
set -euo pipefail
root="$ROOT"; id="$ID"
releases="$root/releases"; staging="$root/.staging-$id"
[[ ! -e "$staging" && ! -L "$staging" ]] || { echo "remote staging already exists: $staging" >&2; exit 1; }
mkdir -p "$releases"
mkdir -p "$staging"
REMOTE
)

REMOTE_CLEANUP_STAGING=$(cat <<'REMOTE'
set -euo pipefail
rm -rf -- "$STAGING"
REMOTE
)

REMOTE_REMOVE_RELEASE=$(cat <<'REMOTE'
set -euo pipefail
root="$ROOT"; id="$ID"
fail() { echo "remove-release: $*" >&2; exit 1; }
root_canon="$(readlink -f -- "$root" 2>/dev/null || true)"
[[ -n "$root_canon" && -d "$root_canon" ]] || fail "cannot canonicalize deploy root: $root"
releases_canon="$(readlink -f -- "$root/releases" 2>/dev/null || true)"
[[ -n "$releases_canon" && -d "$releases_canon" ]] || fail "cannot canonicalize releases directory: $root/releases"
target="$releases_canon/$id"
current="$(readlink -f -- "$root/current" 2>/dev/null || true)"
[[ -n "$current" ]] || fail "cannot canonicalize current release; refusing to remove anything"
if [[ -d "$target" && "$current" != "$target" ]]; then
  case "$target" in
    "$releases_canon"/*) rm -rf -- "$target" ;;
    *) fail "refusing to remove unexpected path: $target" ;;
  esac
fi
REMOTE
)

REMOTE_FINALIZE=$(cat <<'REMOTE'
set -euo pipefail
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
root="$ROOT"; id="$ID"; service="$SERVICE"
fail() { echo "finalize: $*" >&2; exit 1; }

root_canon="$(readlink -f -- "$root" 2>/dev/null || true)"
[[ -n "$root_canon" && -d "$root_canon" ]] || fail "cannot canonicalize deploy root: $root"
releases_canon="$(readlink -f -- "$root/releases" 2>/dev/null || true)"
[[ -n "$releases_canon" && -d "$releases_canon" ]] || fail "cannot canonicalize releases directory: $root/releases"

staging="$root_canon/.staging-$id"; target="$releases_canon/$id"
data="$root_canon/data"; current="$root/current"; lock="$root_canon/.deploy.lock"

exec 9>>"$lock"
flock -w 120 9 || fail "could not acquire remote deploy lock"

[[ -d "$staging" ]] || fail "remote staging missing: $staging"
[[ ! -e "$target" ]] || fail "release already exists: $target"
mv "$staging" "$target"
ln -sfn "$data" "$target/.micasa-data"

prev="$(readlink -f -- "$current" 2>/dev/null || true)"
[[ -n "$prev" && -d "$prev" ]] || fail "previous release is not resolvable"
case "$prev" in
  "$releases_canon"/*) ;;
  *) fail "previous release is outside releases: $prev" ;;
esac
printf '%s\n%s\n' "$id" "$prev" > "$root/.deploy-prev"

ln -sfn "$target" "$root_canon/.current.tmp"
if ! mv -Tf "$root_canon/.current.tmp" "$current" 2>/dev/null; then
  ln -sfn "$target" "$current"
  rm -f "$root_canon/.current.tmp"
fi
systemctl --user restart "$service"
printf 'finalized release=%s previous=%s\n' "$target" "$prev"
REMOTE
)

REMOTE_ROLLBACK=$(cat <<'REMOTE'
set -euo pipefail
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
root="$ROOT"; service="$SERVICE"
fail() { echo "rollback: $*" >&2; exit 1; }

root_canon="$(readlink -f -- "$root" 2>/dev/null || true)"
[[ -n "$root_canon" && -d "$root_canon" ]] || fail "cannot canonicalize deploy root: $root"
releases_canon="$(readlink -f -- "$root/releases" 2>/dev/null || true)"
[[ -n "$releases_canon" && -d "$releases_canon" ]] || fail "cannot canonicalize releases directory: $root/releases"

current="$root/current"; lock="$root_canon/.deploy.lock"; marker="$root/.deploy-prev"

exec 9>>"$lock"
flock -w 120 9 || fail "could not acquire remote deploy lock"

[[ -f "$marker" ]] || fail "no recorded previous release; cannot roll back"
marker_id="$(sed -n '1p' "$marker")"
prev_raw="$(sed -n '2p' "$marker")"
[[ "$marker_id" == "$ID" ]] || fail "recorded previous release does not match this deployment"
prev="$(readlink -f -- "$prev_raw" 2>/dev/null || true)"
[[ -n "$prev" && -d "$prev" ]] || fail "previous release is not resolvable: $prev_raw"
case "$prev" in
  "$releases_canon"/*) ;;
  *) fail "recorded previous release is outside releases: $prev" ;;
esac

ln -sfn "$prev" "$root_canon/.current.tmp"
if ! mv -Tf "$root_canon/.current.tmp" "$current" 2>/dev/null; then
  ln -sfn "$prev" "$current"
  rm -f "$root_canon/.current.tmp"
fi
systemctl --user restart "$service"
printf 'rolled back to %s\n' "$prev"
REMOTE
)

# WHAT: Build the local runtime bundle in a temporary directory and remove
#       everything the production service does not need at runtime.
build_and_stage() {
  STAGING_DIR="$(mktemp -d "${TMPDIR:-/tmp}/micasa-deploy.XXXXXX")"
  BUILD_DIR="$STAGING_DIR/build"
  BUNDLE_DIR="$STAGING_DIR/bundle"
  mkdir -p "$BUILD_DIR" "$BUNDLE_DIR"

  log "copying build inputs to $BUILD_DIR"
  rsync -a \
    --exclude 'node_modules' --exclude '.next' --exclude '.git' \
    --exclude '.micasa-data' --exclude '.env*' --exclude '*.tsbuildinfo' \
    "$REPO_ROOT/" "$BUILD_DIR/"

  log "installing dependencies (npm ci) with $(node -v)"
  ( cd "$BUILD_DIR" && npm ci )
  log "building production output (npm run build)"
  ( cd "$BUILD_DIR" && npm run build )
  log "installing production-only dependencies (npm ci --omit=dev)"
  ( cd "$BUILD_DIR" && npm ci --omit=dev )

  # Assemble a bundle containing only runtime necessities.
  mv "$BUILD_DIR/.next" "$BUNDLE_DIR/.next"
  rm -rf "$BUNDLE_DIR/.next/cache"
  mv "$BUILD_DIR/node_modules" "$BUNDLE_DIR/node_modules"
  mv "$BUILD_DIR/package.json" "$BUNDLE_DIR/package.json"
  mkdir -p "$BUNDLE_DIR/scripts"
  mv "$BUILD_DIR/scripts/validate-production-env.mjs" "$BUNDLE_DIR/scripts/validate-production-env.mjs"
  if [[ -d "$BUILD_DIR/public" ]]; then
    mv "$BUILD_DIR/public" "$BUNDLE_DIR/public"
  fi
  rm -rf "$BUILD_DIR"

  # Contract checks: the runtime bundle must actually be startable.
  [[ -f "$BUNDLE_DIR/.next/BUILD_ID" ]] || die "build did not produce .next/BUILD_ID"
  [[ -d "$BUNDLE_DIR/node_modules/next" ]] || die "production 'next' dependency is missing from the bundle"
  [[ -x "$BUNDLE_DIR/node_modules/.bin/next" ]] || die "next binary is missing from the production bundle"
  [[ -f "$BUNDLE_DIR/scripts/validate-production-env.mjs" ]] || die "prestart validator is missing from the bundle"
  log "verifying package scripts in the runtime bundle"
  ( cd "$BUNDLE_DIR" && NODE_ENV=production SESSION_SECRET=deploy-sanity npm run --silent prestart )
  ( cd "$BUNDLE_DIR" && NODE_ENV=production SESSION_SECRET=deploy-sanity npm run --silent start -- --help >/dev/null )
  log "runtime bundle ready"
}

# WHAT: Restart verification and recovery path. Roll back atomically, restart the
#       previous release, and confirm health; exit nonzero either way.
attempt_rollback() {
  if ! remote_rollback; then
    die "rollback command failed; manual intervention required (new release: ${MICASA_DEPLOY_PATH}/releases/${ID})"
  fi
  if wait_for_health "rollback"; then
    die "deployment failed; rolled back to the previous release"
  fi
  die "deployment failed and rolled-back release is unhealthy; manual intervention required (new release: ${MICASA_DEPLOY_PATH}/releases/${ID})"
}

remote_finalize() {
  remote_exec "$REMOTE_FINALIZE" ROOT="$MICASA_DEPLOY_PATH" ID="$ID" SERVICE="$MICASA_SERVICE"
}

remote_rollback() {
  remote_exec "$REMOTE_ROLLBACK" ROOT="$MICASA_DEPLOY_PATH" ID="$ID" SERVICE="$MICASA_SERVICE"
}

remote_cleanup_staging() {
  [[ -n "$REMOTE_STAGING" ]] || return 0
  remote_exec "$REMOTE_CLEANUP_STAGING" STAGING="$REMOTE_STAGING"
}

remote_remove_release() {
  remote_exec "$REMOTE_REMOVE_RELEASE" ROOT="$MICASA_DEPLOY_PATH" ID="$ID"
}

cleanup() {
  local rc=$?
  if [[ -n "$STAGING_DIR" ]]; then
    rm -rf -- "$STAGING_DIR" 2>/dev/null || true
  fi
  if (( rc != 0 )) && (( ! DRY_RUN )) \
     && [[ "$REMOTE_STAGING_CREATED" == "1" ]] \
     && [[ "$REMOTE_STAGING_CONSUMED" != "1" ]]; then
    remote_cleanup_staging >/dev/null 2>&1 || true
  fi
  exit "$rc"
}

main() {
  local arg
  while (( $# )); do
    case "$1" in
      --dry-run) DRY_RUN=1 ;;
      -h|--help) usage; exit 0 ;;
      --) shift; break ;;
      *) die "unknown argument: $1 (use --help)" ;;
    esac
    shift
  done

  [[ -f "$REPO_ROOT/package.json" ]] || die "package.json not found in $REPO_ROOT"
  if [[ "$MICASA_DEPLOY_HOST" == -* ]]; then
    die "MICASA_DEPLOY_HOST must not start with '-': $MICASA_DEPLOY_HOST"
  fi
  [[ "$MICASA_DEPLOY_HOST" =~ ^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+$ ]] \
    || die "MICASA_DEPLOY_HOST must be user@host: $MICASA_DEPLOY_HOST"
  [[ "$MICASA_DEPLOY_PATH" == /* ]] || die "MICASA_DEPLOY_PATH must be an absolute path: $MICASA_DEPLOY_PATH"
  [[ "$MICASA_ENV_FILE" == /* ]] || die "MICASA_ENV_FILE must be an absolute path: $MICASA_ENV_FILE"
  [[ "$MICASA_SERVICE" =~ ^[A-Za-z0-9._@-]+$ ]] || die "invalid MICASA_SERVICE: $MICASA_SERVICE"
  [[ "$MICASA_HEALTH_URL" =~ ^https?:// ]] || die "MICASA_HEALTH_URL must be http(s): $MICASA_HEALTH_URL"
  [[ "$DEPLOY_NODE_MAJOR" =~ ^[0-9]+$ ]] || die "DEPLOY_NODE_MAJOR must be numeric: $DEPLOY_NODE_MAJOR"
  [[ "$DEPLOY_HEALTH_TIMEOUT" =~ ^[0-9]+$ ]] || die "DEPLOY_HEALTH_TIMEOUT must be numeric: $DEPLOY_HEALTH_TIMEOUT"

  for tool in ssh rsync flock curl mktemp date; do
    command -v "$tool" >/dev/null 2>&1 || die "required local tool not found: $tool"
  done
  if ! resolve_node; then
    die "Node.js major ${DEPLOY_NODE_MAJOR} is required to build (found: $(node -v 2>/dev/null || echo none)); select it, for example: nvm use ${DEPLOY_NODE_MAJOR}"
  fi
  export PATH="$NODE_DIR:$PATH"
  LOCAL_PLATFORM="$(node -p 'process.platform + "-" + process.arch')"
  command -v npm >/dev/null 2>&1 || die "npm not found alongside $(node -v)"
  for req in package.json package-lock.json next.config.ts tsconfig.json src scripts/validate-production-env.mjs; do
    [[ -e "$REPO_ROOT/$req" ]] || die "required build input missing: $req"
  done

  if (( ! DRY_RUN )); then
    local local_lock="${TMPDIR:-/tmp}/micasa-deploy.lock"
    exec 8>>"$local_lock"
    flock -n 8 || die "another deployment is already running (local lock: $local_lock)"
  fi

  log "checking noninteractive SSH to $MICASA_DEPLOY_HOST"
  ssh "${SSH_BASE_OPTS[@]}" "$MICASA_DEPLOY_HOST" true \
    || die "noninteractive SSH to $MICASA_DEPLOY_HOST failed (key-based auth and BatchMode are required)"

  log "running remote preflight"
  remote_exec "$REMOTE_PREFLIGHT" \
    ROOT="$MICASA_DEPLOY_PATH" SERVICE="$MICASA_SERVICE" \
    ENV_FILE="$MICASA_ENV_FILE" NODE_MAJOR="$DEPLOY_NODE_MAJOR" \
    LOCAL_PLATFORM="$LOCAL_PLATFORM"

  local id_base
  id_base="$(date -u +%Y%m%dT%H%M%SZ)"
  ID="$id_base"
  local n=0
  while remote_exists "$MICASA_DEPLOY_PATH/releases/$ID" || remote_exists "$MICASA_DEPLOY_PATH/.staging-$ID"; do
    n=$((n + 1))
    (( n < 100 )) || die "could not allocate a unique release id"
    ID="${id_base}-${n}"
  done
  REMOTE_STAGING="$MICASA_DEPLOY_PATH/.staging-$ID"
  log "planned release id: $ID"

  if (( DRY_RUN )); then
    log "[dry-run] would build a runtime bundle from $REPO_ROOT with $(node -v)"
    log "[dry-run] would transfer .next (excluding cache), production node_modules, package.json, scripts/validate-production-env.mjs, and public/ if present"
    log "[dry-run] would transfer to $MICASA_DEPLOY_HOST:$REMOTE_STAGING"
    log "[dry-run] would finalize $MICASA_DEPLOY_PATH/releases/$ID, link .micasa-data -> $MICASA_DEPLOY_PATH/data, and atomically switch current"
    log "[dry-run] would restart $MICASA_SERVICE and poll $MICASA_HEALTH_URL for ${DEPLOY_HEALTH_TIMEOUT}s"
    log "[dry-run] would atomically roll back to the previous release if health fails"
    log "[dry-run] no remote writes, release switch, or service restart performed"
    exit 0
  fi

  trap cleanup EXIT

  build_and_stage

  log "preparing remote staging $REMOTE_STAGING"
  remote_exec "$REMOTE_STAGE_PREP" ROOT="$MICASA_DEPLOY_PATH" ID="$ID"
  REMOTE_STAGING_CREATED=1

  log "transferring runtime bundle to $MICASA_DEPLOY_HOST:$REMOTE_STAGING"
  rsync -rlptz -e "ssh -o BatchMode=yes -o ConnectTimeout=10" \
    --exclude '.next/cache/' "$BUNDLE_DIR/" "$MICASA_DEPLOY_HOST:$REMOTE_STAGING/"

  log "finalizing release under remote lock"
  if remote_finalize; then
    REMOTE_STAGING_CONSUMED=1
    if wait_for_health "deploy"; then
      log "deployment complete: $MICASA_DEPLOY_PATH/releases/$ID"
      exit 0
    fi
    log "health check failed after the current switch; rolling back"
    attempt_rollback
  fi

  local expected_target actual_current
  expected_target="$(remote_canonical_path "$MICASA_DEPLOY_PATH/releases/$ID" || true)"
  actual_current="$(remote_current_target || true)"
  if [[ -n "$expected_target" && "$actual_current" == "$expected_target" ]]; then
    REMOTE_STAGING_CONSUMED=1
    log "finalization failed after the current switch; rolling back"
    attempt_rollback
  fi
  remote_remove_release >/dev/null 2>&1 || true
  die "deployment failed before the current switch"
}

main "$@"
