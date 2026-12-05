# Security

`rewind` runs locally, makes no network requests, and stores data only inside the repository's `.git` directory.

## Design properties

- **No network code.** There is no HTTP client, telemetry, account or update check.
- **No shell execution of user input.** Commands are spawned as argument arrays (`spawnSync`), never through a shell string.
- **No `eval`.** The only generated code is shell glue, printed for inspection with `rewind init --print`.
- **Snapshots are local and readable by anyone who can read `.git`.** They can contain secrets that were in your working tree (for example, an uncommitted `.env`). This is the same trust boundary as the repository itself.

## Reporting

If you find a vulnerability, open a private security advisory on GitHub rather than a public issue. Please include a minimal reproduction and the output of `rewind doctor`.

## Things to know

- Snapshots survive `git gc` and are **not** removed by `git reset` or `git clean`. If you are removing a repository for compliance reasons, delete the whole directory, not just tracked files.
- `.git/rewind/indexes/` contains copies of your index. Treat them like `.git` itself.
- `--include-ignored` can snapshot files matched by `.gitignore` (build output, local env files). Use deliberately.
