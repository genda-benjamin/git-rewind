# A deterministic demo GIF, recorded with charmbracelet/vhs:
#   https://github.com/charmbracelet/vhs
#   vhs demo/demo.tape
#
# Produces demo/demo.gif. Keep the result under 10 MB; GitHub's inline
# renderer gives up beyond that. If it is too big, raise Sleep values and
# trim the middle section instead of shrinking the font.

Output demo/demo.gif

Set Shell "bash"
Set FontSize 18
Set FontFamily "JetBrains Mono"
Set Width 1100
Set Height 560
Set Padding 24
Set Margin 0
Set Theme "Catppuccin Mocha"
Set TypingSpeed 55ms
Set BorderRadius 8

# --- setup: make a repo with a few commits so HEAD~3 is meaningful
Hide
Type "cd $(mktemp -d) && git init -q demo && cd demo"
Enter
Type "git config user.email demo@example.com && git config user.name Demo"
Enter
Type "for i in 1 2 3 4; do echo \"feature $i\" >> app.js; git add app.js; git commit -qm \"commit $i\"; done"
Enter
Type "rewind init --print >/dev/null && rewind snapshot -m baseline >/dev/null"
Enter
Type "clear"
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
