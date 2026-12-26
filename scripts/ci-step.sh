#!/usr/bin/env bash
# The shell of the steps in .github/workflows/ci.yml. Runs the commands of a step, which GitHub
# puts in a file, and if they fail, says how to repeat them on your machine.
bash -euo pipefail "$1" || {
  status=$?
  echo "::error::This step failed. Repeat it with: $(tr '\n' ' ' <"$1")"
  exit "$status"
}
