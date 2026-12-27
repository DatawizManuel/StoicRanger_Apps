#!/usr/bin/env bash
# SR Daily Thoughts: JVM test of the passcode lock (LockCore: PBKDF2 / recovery key / 3 attempts / "00" wipe). Needs a JDK.
set -euo pipefail
cd "$(dirname "$0")/.."
OUT="$(mktemp -d)"; trap 'rm -rf "$OUT"' EXIT
javac -nowarn -d "$OUT" app/src/main/java/at/stoicranger/dailythoughts/LockCore.java tools/jvm/LockCoreTest.java
java -cp "$OUT" at.stoicranger.dailythoughts.LockCoreTest
