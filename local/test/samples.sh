#!/bin/sh
# Launch Services assigns the speech request to this test bundle on macOS.
set -eu
dir=$(mktemp -d)
bundle="$dir/ECHO Speech Test.app"
mkdir -p "$bundle/Contents/MacOS"
cp helper-info.plist "$bundle/Contents/Info.plist"
plutil -replace CFBundleIdentifier -string local.echo.samples "$bundle/Contents/Info.plist"
plutil -insert CFBundleExecutable -string samples "$bundle/Contents/Info.plist"
plutil -insert CFBundlePackageType -string APPL "$bundle/Contents/Info.plist"
swiftc -D ECHO_SAMPLES -parse-as-library -module-cache-path /tmp/echo-swift meeting.swift test/samples.swift -o "$bundle/Contents/MacOS/samples"
codesign --force --sign - "$bundle"
say --data-format=BEI16@16000 -v Samantha -o "$dir/en.aiff" 'What is the capital of France?'
say --data-format=BEI16@16000 -v Milena -o "$dir/ru.aiff" 'Какая столица Франции?'
open -n -W --stdout "$dir/results" "$bundle" --args "$dir/en.aiff" "$dir/ru.aiff"
cat "$dir/results"
grep '"line"' "$dir/results" | grep -qi 'capital'
grep '"line"' "$dir/results" | grep -qi 'столиц'
