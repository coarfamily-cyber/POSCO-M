#!/bin/sh
# JS 테스트를 한 파일씩 실행하고 결과를 /workspace/tmp/js_results.txt 에 덧붙인다(이어서 실행 가능).
# usage: js_suite.sh <start_index> <count>
export PATH=/workspace/tmp/node-v20.18.1-linux-x64/bin:$PATH
cd /workspace/repos/POSCO-M || exit 1
OUT=/workspace/tmp/js_results.txt
i=0
for f in $(ls tests/*.test.js | sort); do
  i=$((i + 1))
  if [ "$i" -lt "$1" ]; then continue; fi
  if [ "$i" -ge "$(( $1 + $2 ))" ]; then break; fi
  out=$(node --test --test-force-exit "$f" 2>&1)
  pass=$(printf '%s' "$out" | grep -E '^# pass ' | tail -1 | awk '{print $3}')
  fail=$(printf '%s' "$out" | grep -E '^# fail ' | tail -1 | awk '{print $3}')
  if [ -z "$fail" ]; then
    echo "CRASH|$f" >> "$OUT"
  elif [ "$fail" = "0" ]; then
    echo "PASS|$f|$pass" >> "$OUT"
  else
    echo "FAIL|$f|pass=$pass fail=$fail" >> "$OUT"
  fi
done
echo "recorded: $(wc -l < "$OUT") files / FAIL: $(grep -c '^FAIL' "$OUT")"
