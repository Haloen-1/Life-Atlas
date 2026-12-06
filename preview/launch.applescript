use framework "Foundation"
use scripting additions

on run
    set pagePath to POSIX path of (path to resource "index.html" in directory "atlas")
    set pageURL to (current application's NSURL's fileURLWithPath:pagePath)'s absoluteString() as text
    set profile to (POSIX path of (path to application support from user domain)) & "Life Atlas Preview/Chrome"
    -- Always launch with separate browser storage, including when regular Chrome is open.
    do shell script "/usr/bin/open -na 'Google Chrome' --args --no-first-run --no-default-browser-check --disable-sync --user-data-dir=" & quoted form of profile & " --app=" & quoted form of pageURL
end run
