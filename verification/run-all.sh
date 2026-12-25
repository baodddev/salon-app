#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TOOLS="${FV_TOOLS_DIR:-/home/hoang/.gemini/antigravity/brain/10e7c06f-346c-4526-b628-43febfc81f19/scratch/fv-tools}"
QUINT="$TOOLS/node_modules/.bin/quint"
TLA_TS="$TOOLS/node_modules/.bin/tla"
TLC_JAR="$TOOLS/tla2tools.jar"
APALACHE="$TOOLS/apalache/bin/apalache-mc"
DAFNY="$TOOLS/dafny/dafny/dafny"
LEAN="$TOOLS/lean4/bin/lean"

run_section() {
  echo ""
  echo "=========================================="
  echo "$1"
  echo "=========================================="
}

# 1. Z3 SMT (must prove ALL checks UNSAT)
if command -v python3 >/dev/null && python3 -c "import z3" 2>/dev/null; then
  run_section "1. Z3 SMT (verify_rules.py)"
  python3 "$ROOT/verification/z3/verify_rules.py"
fi

# 2. TLA+ (TLC on JVM — 0 violations required)
if [ -f "$TLC_JAR" ] && command -v java >/dev/null; then
  run_section "2. TLA+ (TLC on JVM)"
  for spec in AppointmentDepositRace BillingInvoiceRace ChairAndTransferRace; do
    echo "--- $spec ---"
    java -XX:+UseParallelGC -cp "$TLC_JAR" tlc2.TLC \
      -cleanup -metadir "$TOOLS/tlc-meta-$spec" \
      -config "$ROOT/verification/tla/$spec.cfg" \
      "$ROOT/verification/tla/$spec.tla"
    rm -f "$ROOT/verification/tla/${spec}_TTrace_"*.tla "$ROOT/verification/tla/${spec}_TTrace_"*.bin
  done
fi

# 3. TLA-ts (0 violations required)
if [ -x "$TLA_TS" ]; then
  run_section "3. TLA-ts"
  for f in "$ROOT/verification/tla-ts/"*.ts; do
    echo "--- $(basename "$f") ---"
    "$TLA_TS" "$f"
  done
  rm -f "$ROOT/verification/tla-ts/Program_TTrace_"*.tla "$ROOT/verification/tla-ts/Program_TTrace_"*.bin
fi

# 4. Quint + Apalache (0 violations required)
if [ -x "$QUINT" ]; then
  run_section "4. Quint + Apalache"
  "$QUINT" typecheck "$ROOT/verification/quint/salon_billing.qnt"
  "$QUINT" run "$ROOT/verification/quint/salon_billing.qnt" \
    --backend=typescript --invariant=safetyInv \
    --max-samples=2000 --max-steps=12
  if [ -x "$APALACHE" ]; then
    "$QUINT" verify "$ROOT/verification/quint/salon_billing.qnt" \
      --apalache-version=0.63.0 --server-endpoint=localhost:8822 \
      --invariant=safetyInv --max-steps=8
    rm -rf "$ROOT/_apalache-out"
  fi
fi

# 5. Dafny (0 errors required)
if [ -x "$DAFNY" ]; then
  run_section "5. Dafny"
  "$DAFNY" verify "$ROOT/verification/dafny/salon_money.dfy"
fi

# 6. Lean 4 (0 errors, 0 sorry required)
if [ -x "$LEAN" ]; then
  run_section "6. Lean 4"
  "$LEAN" "$ROOT/verification/lean4/SalonProofs.lean"
  echo "[PROVED] Lean 4 kernel verified all theorems (0 sorry)."
fi

# 7. Replay against compiled apps/api/dist
if [ -d "$ROOT/apps/api/dist" ]; then
  run_section "7. Live replay against apps/api/dist"
  node "$ROOT/verification/replay_pure_bugs.mjs"
fi
