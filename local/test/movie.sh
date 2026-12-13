#!/bin/sh
# Launch Services assigns the speech request to this test bundle on macOS.
set -eu
dir=$(mktemp -d)
bundle="$dir/ECHO Movie Test.app"
trap 'rm -f "$dir/test.mp4" "$dir/results"' EXIT
mkdir -p "$bundle/Contents/MacOS"
cp helper-info.plist "$bundle/Contents/Info.plist"
plutil -replace CFBundleIdentifier -string local.echo.movie "$bundle/Contents/Info.plist"
plutil -insert CFBundleExecutable -string samples "$bundle/Contents/Info.plist"
plutil -insert CFBundlePackageType -string APPL "$bundle/Contents/Info.plist"
swiftc -D ECHO_MOVIE -parse-as-library -module-cache-path /tmp/echo-swift meeting.swift test/movie.swift -o "$bundle/Contents/MacOS/samples"
codesign --force --sign - "$bundle"
say -v Samantha -o "$dir/en.aiff" 'What is the capital of France?'

open -n -W --stdout "$dir/results" "$bundle" --args "$dir" "$@"
grep -vE '"(line|partial)"' "$dir/results"
if [ "${1:-}" = '--devices' ]; then
    python3 - "$dir/results" <<'PYTHON'
import json,sys
for e in map(json.loads,open(sys.argv[1])):
 if e['type']=='line':
  print(e['source'],len(e['text']),[token for token in ['what','is','the','capital','of','france'] if token in e['text'].lower()])
PYTHON
    grep '"signal"'  "$dir/results" | grep -q '"mic"'
    grep '"line"' "$dir/results" | grep '"system"' | grep -qi 'capital'
fi
grep '"movie"' "$dir/results" | grep -q '"video":1'
grep '"movie"' "$dir/results" | grep -q '"audio":1'
grep '"screen"' "$dir/results" | grep -qi France
grep '"screen"' "$dir/results" | grep -qi Italy
