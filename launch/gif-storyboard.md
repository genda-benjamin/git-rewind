# Demo GIF storyboard

The GIF is the entire marketing budget. It has one job: make a developer feel the panic, then the relief, in under 15 seconds.

## Specs

| Property | Value | Why |
| --- | --- | --- |
| Length | 12–16 s | longer loses people; shorter can't tell a story |
| Size | < 10 MB | GitHub stops rendering inline beyond that |
| Resolution | 1100×560 @ 1x | readable on a laptop and in the README at 880px |
| Font | JetBrains Mono 18px | ligatures off; `--` must look like flags |
| Theme | Catppuccin Mocha / GitHub Dark | matches the README SVG |
| Frame rate | 30 fps | VHS default; higher just bloats the file |

## The three beats

**Beat 1 — establish the stakes (0–4s).**
Show `git log --oneline` with 4–5 commits. Pause. Then type `git reset --hard HEAD~3`. Pause on the output so the viewer reads `HEAD is now at …`. Run `git log --oneline` again so they *see* the commits disappear. Do not narrate; the silence is the joke.

**Beat 2 — the relief (4–8s).**
Type `rewind undo`. Let the result sit for 2 full seconds. The key lines:

```
↩ snapshot #42 (12s ago, before git reset --hard)
  6 files · staging area restored
  branch main ← 3d9e0f1
  safety   your pre-restore state is snapshot #43
```

The `safety` line is a feature people notice in a GIF. Leave it in.

**Beat 3 — proof and depth (8–14s).**
`git log --oneline` (commits are back), then `rewind list` (a real history of snapshots). End on the list, not on the shell prompt.

## Optional 4th beat (only if under 10 MB)

The untracked-file case is the most surprising and least understood:

```
rm -rf src/generated      # not tracked by git at all
rewind undo
```

If you use this, make it a **second** GIF in the README, not part of the first one.

## Recording

```bash
brew install vhs          # or: go install github.com/charmbracelet/vhs@latest
vhs demo/demo.tape        # writes demo/demo.gif
```

The tape in `demo/demo.tape` is deterministic and checked in, so anyone can regenerate the GIF. Edit the `Set` block for size/theme, not the commands.

If the GIF exceeds 10 MB:

1. Raise `Sleep` before/after the key moments and cut the setup section.
2. Drop to `Set Width 900`.
3. Convert to MP4 and link it, keeping a smaller GIF for the README.

## What not to do

- **Don't type at human speed.** 50–60 ms per keystroke; faster reads as fake, slower is boring.
- **Don't show your real repo.** Paths, branch names and file contents leak. Use the throwaway repo in the tape.
- **Don't start on a blank prompt.** The viewer needs to see commits exist before they vanish.
- **Don't add captions.** Terminal recordings with overlays look like ads. The output tells the story.
- **Don't show `rewind init` output in the GIF.** Installation belongs in the README text, not the demo.
- **Don't loop it.** A looping GIF hides the punchline. One pass, then hold on the final frame.

## Still image, for social previews

Take a screenshot of the frame right after `rewind undo`, crop to the terminal window, export 1280×640 PNG. Use it as the GitHub social preview and the X card. Text should be legible at 50% size.
