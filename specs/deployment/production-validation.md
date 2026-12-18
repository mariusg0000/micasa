# Production deployment and validation

## Scope

Production build artifact, Docker and Compose deployment contract as coded in repository files, production prestart environment validation, and start and validation scripts defined in `package.json`. Native NAS deployment is not a code-derived requirement in this spec; dated NAS run evidence is recorded separately in External evidence appendix and must be re-derived from NAS before relying on it.

## Requirements

### [X] Multi-stage Docker build on Node 22
Description: `Dockerfile` defines three stages, all from `node:22-alpine`: `deps` copies `package.json` and `package-lock.json` and runs `npm ci`; `builder` reuses `deps` dependencies, copies project files, and runs `npm run build`; `runner` installs production-only dependencies with `npm ci --omit=dev`.
Acceptance: Image build produces Next.js production build in `builder` stage on Node 22.
Sources: Dockerfile (deps, builder, runner)

### [X] Runtime image environment, contents, and start command
Description: `runner` stage sets `NODE_ENV=production` and `PORT=3000`, copies `package.json` and `package-lock.json`, copies `.next`, `src`, `next.config.ts`, `tsconfig.json`, `postcss.config.mjs`, and `tailwind.config.ts` from `builder`, exposes port 3000, and starts with `npm run start`.
Acceptance: Runtime image listens on port 3000 and start command is `npm run start`, which runs prestart validation before `next start`.
Sources: Dockerfile (runner); package.json (scripts)

### [X] Compose single-service contract
Description: Compose defines one service `micasa`, built from repository root with `Dockerfile`, container name `micasa`. It publishes host port 3000 to container port 3000, sets `NODE_ENV=production` and `PORT=3000`, mounts named volume `micasa-data` at `/app/.micasa-data`, and uses `restart: unless-stopped`. Named volume `micasa-data` is declared at top level. No reverse proxy or auxiliary service is part of Compose contract.
Acceptance: `docker compose config` model contains exactly service `micasa` with stated port, environment, volume, and restart policy. Container replacement preserves file-backed data through named volume mount.
Sources: docker-compose.yml (services.micasa, volumes.micasa-data)

### [X] SESSION_SECRET required in production Compose
Description: Compose environment requires `SESSION_SECRET` from host environment using fail-if-unset substitution. Production Compose deployment without `SESSION_SECRET` set fails at Compose interpolation.
Acceptance: Compose config or startup with unset or empty host `SESSION_SECRET` is rejected with message stating `SESSION_SECRET` must be set. Spec does not record any secret value.
Sources: docker-compose.yml (services.micasa.environment)

### [X] Prestart production environment validation
Description: `package.json` defines `prestart` as `node scripts/validate-production-env.mjs`, and `start` as `next start`, so `npm run start` runs prestart validation first. Validation script applies only when `NODE_ENV` is `production`: it exits 1 when `SESSION_SECRET` is missing or blank, and exits 1 when `SESSION_COOKIE_SECURE` is set to non-empty value other than `true` or `false` after trimming and lower-casing.
Acceptance: Production start with missing or blank `SESSION_SECRET` fails prestart before server starts. Production start with invalid `SESSION_COOKIE_SECURE` value fails prestart. Non-production start skips these checks.
Sources: package.json (scripts.prestart, scripts.start); scripts/validate-production-env.mjs

### [X] Build and validation script surface
Description: `package.json` defines `build` as `next build`, `dev` as `next dev`, `lint` as `eslint .`, `typecheck` as `tsc --noEmit`, and `test` as Node built-in test runner over `src` test files. No healthcheck is defined in `Dockerfile` or `docker-compose.yml`; no deployment health endpoint is defined in these files.
Acceptance: Repository validation commands are exactly scripts defined in `package.json`. Compose model contains no healthcheck block.
Sources: package.json (scripts); Dockerfile; docker-compose.yml

## Constraints

- File-backed dashboard data boundary for Docker deployment is `/app/.micasa-data`, supplied by named volume `micasa-data`.
- Runtime start requires successful production build produced by `builder` stage or equivalent `npm run build`.
- Routine native NAS deployment command is `./deploy.sh` from the repository root; no `deploy.nas` script exists.
- Routine native NAS deployment handles normal build, artifact transfer, atomic release switch, service restart, health check, and automatic rollback on failed health checks. Dated NAS run evidence remains only in External evidence appendix above.

## Open Questions

- Publish decision pending for operator script `deploy.sh` present in repository root: this spec references only its existence as operator tooling and does not document personal defaults.

## External evidence (NAS, 20260922)

Evidence captured on NAS on 20260922, NOT code-derived. Re-derive from NAS before relying on any value in this appendix. Counts and unit values below are dated run results, not current code-derived facts.

- Native deployment without Docker was in use on NAS at that date, with timestamped releases under a root directory, atomic `current` symlink, shared persistent data directory linked into each release as `.micasa-data`, and prior releases retained for rollback including intentionally failed release `20260922T052449Z`. Current release at evidence date was `20260922T052350Z`.
- Runtime at evidence date used existing NVM Node `v22.21.0` on NAS, rootless `systemd --user` unit enabled across reboot via linger, production mode, explicit bind `<nas-address>:3000`, no reverse proxy or TLS at that date. Unit values at evidence date: `Restart=on-failure`, `NoNewPrivileges`, `PrivateTmp`, `LimitNOFILE=4096`, pinned `PATH` and `ExecStart`.
- Protected environment file at evidence date was mode `0600` and held freshly generated `SESSION_SECRET`. `SESSION_COOKIE_SECURE=false` was set at evidence date because transport was LAN HTTP; recorded tradeoff was to remove override or set `true` when TLS introduced.
- Acceptance run at evidence date passed: active and enabled service state, exact listener, Node path, unit hardening, browser-compliant cookie login over HTTP, authenticated home and API access showing migrated `sections=4`, `tiles=41`, title `MiCasa`; unauthenticated access redirected or returned `401`. Data hashes unchanged across service restart. Env file mode and current/prior release layout confirmed. Typecheck, lint, and build passed at that date.
- Operator deploy script run at evidence date: syntax, help, and dry-run passed with no writes. Real deployment created active release `20260922T052350Z`; service restarted active and enabled with listener `<nas-address>:3000`; login and authenticated dashboard and API passed. Protected env, systemd unit, and three data hashes unchanged; prior releases retained. Forced unreachable health-check deploy `20260922T052449Z` exited nonzero and restored `current` to `20260922T052350Z`; failed release retained, staging cleaned.
- Known limits recorded at evidence date: no full automated suite existed, real-browser UI not exercised (curl cookie-policy emulation used), no concurrency test run, rollback test with deliberately invalid health URL reported rollback verification failure against same invalid URL while actual login was independently healthy, Linux-x64 was tested platform-arch pair and libc variant remained low residual assumption.
