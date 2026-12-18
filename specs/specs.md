# Specifications

Marks: [X] implemented, [ ] planned, [P] postponed, [~] partial.

## access

- [X] [access/access.md](access/access.md) — Local username and password authentication, signed sessions, role-based access, and admin account provisioning.
  Keywords: authentication, sessions, cookies, authorization, roles, login, logout, accounts, provisioning, passwords

## dashboard

- [X] [dashboard/editor.md](dashboard/editor.md) — Homepage viewer and editor modes, modal drafts, section and tile editing, drag and resize interactions, and save-on-exit.
  Keywords: dashboard, homepage, editor, tiles, sections, modals, dragging, resizing, drafts, editing
- [X] [dashboard/grid-placement.md](dashboard/grid-placement.md) — Direct tile placement on section grids, bounded temporary extension during drags, and mobile editing restrictions.
  Keywords: homepage, dashboard, grid, tiles, placement, sections, dragging, overlap, extension, mobile
- [X] [dashboard/model.md](dashboard/model.md) — Dashboard sections and tiles, normalization and inheritance, size presets, URL navigation, and icon presentation.
  Keywords: dashboard, tiles, sections, grid, normalization, inheritance, icons, url, themes, layout
- [X] [dashboard/search.md](dashboard/search.md) — Fixed search engine catalog, persisted search settings and defaults, safe query URL construction, and search bar accessibility.
  Keywords: dashboard, search, engines, settings, defaults, queries, navigation, accessibility, toggle, selector

## deployment

- [X] [deployment/production-validation.md](deployment/production-validation.md) — Production build, native NAS and Docker deployment contracts, persistent data boundary, and repository validation commands.
  Keywords: deployment, production, docker, nas, systemd, build, validation, releases, rollback, artifacts

## favicon

- [X] [favicon/external-boundary.md](favicon/external-boundary.md) — Server-side favicon resolution from external sites and authenticated favicon API contract, fallbacks, and failure semantics.
  Keywords: favicon, external, resolver, candidates, redirects, html, icons, fallback, authentication, cache

## persistence

- [X] [persistence/config.md](persistence/config.md) — File-backed users and per-user dashboards, seeding and legacy migration, normalization, atomic writes, and authenticated config API.
  Keywords: persistence, storage, files, users, dashboards, config, seeding, migration, normalization, api
