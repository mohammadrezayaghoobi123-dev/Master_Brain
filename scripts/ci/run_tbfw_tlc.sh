#!/usr/bin/env bash
set -euo pipefail
if [[ $# -ne 2 ]]; then
  echo "usage: TLA2TOOLS_JAR=/path/to/tla2tools.jar $0 <spec.tla> <config.cfg>" >&2
  exit 64
fi
: "${TLA2TOOLS_JAR:?TLA2TOOLS_JAR must point to the pinned tla2tools.jar}"
SPEC_PATH="$1"
CONFIG_PATH="$2"
EXPECTED_SHA256="936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88"
EXPECTED_SHA1="bee4a54f3ee3d4afc347c3240ec2d9e93b075104"
test -f "$TLA2TOOLS_JAR"
test -f "$SPEC_PATH"
test -f "$CONFIG_PATH"
printf '%s  %s\n' "$EXPECTED_SHA256" "$TLA2TOOLS_JAR" | sha256sum --check --status
printf '%s  %s\n' "$EXPECTED_SHA1" "$TLA2TOOLS_JAR" | sha1sum --check --status
java -version
java -Xmx2g -XX:+UseParallelGC -jar "$TLA2TOOLS_JAR" -workers 1 -config "$CONFIG_PATH" "$SPEC_PATH"
