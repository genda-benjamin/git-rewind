# Launch plan — getting from 0 to 1,000+ stars

Stars are a distribution problem, not a code problem. The code is done. This plan is about getting the right 500 people to see it in the right 48 hours, and then not wasting them.

**Positioning (use this everywhere):**

> Git has no undo. Now it does.
> `rewind` snapshots your whole working tree — edits, staged changes, untracked files, the branch pointer — before every command. One command puts it back.

The reason this can travel: every developer has personally lost work to `git reset --hard`. It is a shared trauma, and the demo is a 15-second resolution of it.

---

## Phase 0 — before anyone sees it (T-7 to T-1)

- [x] Repository URLs point at `genda-benjamin/git-rewind` (README, package.json, LICENSE, CONTRIBUTING and launch drafts).
- [ ] Create the GitHub repo `git-rewind`, push `main`, confirm CI passes on all three OSes.
- [ ] **Publish to npm**: `npm publish --access public`. Confirm `npx git-rewind-cli --version` works on a clean machine.
- [x] Record `demo/demo.gif` with VHS from `demo/demo.tape` (15 s, 214 KB, well under 10 MB).
- [ ] Put the GIF at the top of the README, above the tagline. The first 3 seconds decide the star.
- [ ] Cut a `v0.1.0` GitHub release with the GIF embedded and install instructions.
- [ ] **Dogfood it for 5 straight days.** Use it, break things, fix the paper cuts. Any rough edge a stranger hits in the first 60 seconds is a lost star.
- [ ] Run the 60-second test on 3 developers who have never seen it:
      1. Can they install it without asking a question?
      2. Does `rewind undo` do what they expect on the first try?
      3. Do they say "oh, that's nice" out loud? If not, fix the demo, not the code.
- [ ] Seed 5–8 issues labelled `good first issue` (completions, Scoop/Homebrew, TUI, docs). An empty issue tracker looks abandoned.
- [ ] Add repo topics: `git`, `cli`, `undo`, `snapshot`, `developer-tools`, `nodejs`, `productivity`.
- [x] Social preview generated at `docs/social-preview.png` (1280×640) — upload it in Settings → Social preview.
- [ ] Add a `FUNDING.yml` or a "sponsor" line only if you actually want it.

## Phase 1 — launch day (pick Tue–Thu)

Best window: **08:00–10:00 US Eastern** (HN front page lives on US mornings). Reddit 2 hours later, X in the evening.

Order matters. HN first, because a front-page run creates the "as seen on HN" credibility that makes subreddits tolerant of self-promotion.

- [ ] **08:30 ET** — Show HN (draft in `launch/hn.md`).
- [ ] **08:35 ET** — X thread (draft in `launch/x-thread.md`), pinned.
- [ ] **10:30 ET** — r/git post (draft in `launch/reddit.md`).
- [ ] **11:30 ET** — r/commandline post. Different framing, same tool.
- [ ] **12:00 ET** — Lobsters submission.
- [ ] **13:00 ET** — dev.to article: "What `git reset --hard` actually deletes (and how to get it back)".
- [ ] **Reply to every single comment for 6 hours.** Every reply is another upvote's worth of visibility. Be technical, be humble, never defensive.
- [ ] **Ship fixes the same day** for anything real that comes up. Reply with the commit link. "Fixed in 0.1.1" is the most persuasive comment on the thread.

## Phase 2 — the first 72 hours

- [ ] Triage every issue within 24h. Label, reproduce, fix the small ones.
- [ ] If HN goes well, post a follow-up comment with a genuine insight from the thread ("the most requested thing was X; here it is").
- [ ] Submit to newsletters: JavaScript Weekly, Node Weekly, Changelog Nightly, TLDR, Bytes.
- [ ] Open PRs adding `rewind` to relevant awesome-lists (`awesome-git`, `awesome-cli-apps`, `awesome-nodejs`). Follow each list's contribution rules; a rejected PR is fine, a spammy one is not.
- [ ] Post the GIF as a standalone X post tagging no one; let it circulate.
- [ ] Email 5 developer-tooling newsletters/blogs with a one-paragraph pitch. Personalize the first line or don't send it.

## Phase 3 — the compounding loop (weeks 2–6)

Stars decay fast after launch. The repos that keep growing ship visibly.

| Week | Ship | Why it converts |
| --- | --- | --- |
| 2 | `rewind log` TUI prototype | Screenshot-able; gives people a reason to re-post |
| 3 | Shell completions + Homebrew/Scoop | Removes the biggest install objection |
| 4 | "Anatomy of `git reset --hard`" deep-dive post | Ranks for a query people actually search |
| 5 | Editor integration (VS Code command) | New audience, new subreddit |
| 6 | v1.0 with retention policies | A milestone worth an HN repost |

Content that reliably pulls stars, in order of effort-to-reward:

1. **The 15-second GIF.** Highest ROI by far.
2. **A blog post that ranks**: "git reset --hard deleted my work — how to recover it".
3. **A comparison table** people can link to: reflog vs stash vs rewind.
4. **A "how it works" deep dive** for the HN crowd that upvotes internals.

## Targets and honest signals

| Signal | Weak | Fine | Great |
| --- | --- | --- | --- |
| HN position after 2h | off front page | front page | top 5 |
| Stars in 24h | < 50 | 150–400 | 800+ |
| Stars in 7 days | < 150 | 500–900 | 2,000+ |
| Install → first snapshot | < 30% | 50% | 70%+ |
| Issues from strangers | 0 | 3–10 | 15+ (good problem) |

If you get 300 stars and 20 real issues in week one, you have a project. Keep shipping. If you get 30 stars and no issues, the positioning is wrong, not the code — rewrite the first screen of the README and try again in two weeks with a new angle.

## What not to do

- **Don't buy or trade stars.** It poisons the ranking and is visible to anyone who looks at the stargazer graph.
- **Don't post the same text to five subreddits in ten minutes.** Mods notice; you get banned from the ones that matter.
- **Don't over-promise safety.** This tool touches people's uncommitted work. One lost-file report in the comments kills the launch. Be precise about what it does and does not guarantee.
- **Don't argue with "just commit more often".** Agree, then show the GIF.
- **Don't launch on a Friday.**

## The replies you will need (memorize the shape, not the words)

**"Just commit more often."**
> Totally fair — and you should. But `git reset --hard` shouldn't be able to delete an afternoon either. rewind is the seatbelt, not the brakes.

**"Doesn't reflog do this?"**
> Reflog tracks where refs pointed, i.e. commits. `reset --hard` overwrites the working tree, and those bytes were never in a commit. rewind writes them to git's object store *before* the command runs.

**"This will slow down my shell."**
> A no-op tick is one `git status`; read-only git commands are skipped entirely. There's a fingerprint gate so nothing writes unless something actually changed. If you can feel it, that's a bug — please open an issue with your repo size.

**"Storing snapshots in `.git` is scary."**
> It's the same trust boundary as your repo, it's local-only, and it survives `gc` because of refs. `rewind prune` removes it. No network code exists in the project.

**"Why Node?"**
> Zero dependencies, one file, installs with the package manager most developers already have. Rust is a reasonable future port; the plumbing is all `git` subprocesses either way.
