# A deterministic demo GIF, recorded with charmbracelet/vhs:
#   https://github.com/charmbracelet/vhs
#
#   vhs demo/demo.tape            # writes demo/demo.gif (macOS / Linux)
#
# Windows: VHS runs a bare `bash`, and Windows resolves that to the WSL stub
# in System32 before PATH. Run VHS from Git Bash's own directory so it picks
# up the real shell, and pass an absolute output path:
#
#   cd "C:\Program Files\Git\bin"
#   vhs -o "C:\path\to\git-rewind\demo\demo.gif" "C:\path\to\git-rewind\demo\demo.tape"
#
# Keep the result under 10 MB; GitHub's inline renderer gives up beyond that.
# If it is too big, raise Sleep values and trim the middle section instead of
# shrinking the font.

Output demo/demo.gif

Set Shell "bash"
Set FontSize 18
# Consolas ships with Windows; JetBrains Mono covers macOS/Linux where the
# user has it installed. xterm.js uses the first font that resolves.
Set FontFamily "Consolas, JetBrains Mono, monospace"
Set Width 1100
Set Height 560
Set Padding 24
Set Margin 0
Set Theme "Catppuccin Mocha"
Set TypingSpeed 55ms
Set BorderRadius 8

# --- setup: a repo with a few commits and a baseline snapshot.
# Everything here is hidden; the viewer only sees the mistakes.
# No semicolons: the tape parser treats them as command separators.
# The Sleep gives ttyd time to attach, otherwise the first keystrokes are lost.
Hide
Sleep 2s
Type "rm -rf /tmp/rewind-demo && git init -q -b main /tmp/rewind-demo && cd /tmp/rewind-demo"
Enter
Type "git config user.email demo@example.com && git config user.name Demo"
Enter
Type "echo feature-1 >> app.js && git add app.js && git commit -qm commit-1"
Enter
Type "echo feature-2 >> app.js && git add app.js && git commit -qm commit-2"
Enter
Type "echo feature-3 >> app.js && git add app.js && git commit -qm commit-3"
Enter
Type "echo feature-4 >> app.js && git add app.js && git commit -qm commit-4"
Enter
Type "rewind snapshot -m baseline"
Enter
# `clear` needs TERM; ttyd does not always export one, so set it first.
Type "export TERM=xterm-256color && clear"
Enter
Show

# --- the mistake
Type "git log --oneline"
Enter
Sleep 1.2s
Type "git reset --hard HEAD~3"
Enter
Sleep 1.5s
Type "git log --oneline"
Enter
Sleep 1.8s

# --- the save
Type "rewind undo"
Enter
Sleep 2.2s
Type "git log --oneline"
Enter
Sleep 1.5s
Type "rewind list"
Enter
Sleep 2.5s
