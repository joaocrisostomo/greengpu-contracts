#!/usr/bin/env bash
# Boot the Hardhat node, deploy contracts, export addresses + ABIs, then
# keep the node running in the foreground.
set -euo pipefail

SHARED_DIR="${SHARED_DIR:-/shared}"
mkdir -p "$SHARED_DIR"

# Remove a stale READY sentinel — the API watches for this file.
rm -f "$SHARED_DIR/READY"

echo "[hardhat] starting node on 0.0.0.0:8545…"
npx hardhat node --hostname 0.0.0.0 --port 8545 &
NODE_PID=$!

# Wait for JSON-RPC to respond. BusyBox's nc lacks -z, so we use a TCP probe
# via /dev/tcp (bash builtin) and fall back to a JSON-RPC eth_chainId call.
echo "[hardhat] waiting for JSON-RPC to become reachable…"
for i in $(seq 1 60); do
  if (echo > /dev/tcp/127.0.0.1/8545) >/dev/null 2>&1; then
    # Port is open — give Hardhat a moment to register the RPC handlers
    if curl -sf -X POST -H "Content-Type: application/json" \
        --data '{"jsonrpc":"2.0","method":"eth_chainId","params":[],"id":1}' \
        http://127.0.0.1:8545 >/dev/null; then
      echo "[hardhat] node is responsive."
      break
    fi
  fi
  sleep 0.5
done

if ! curl -sf -X POST -H "Content-Type: application/json" \
    --data '{"jsonrpc":"2.0","method":"eth_chainId","params":[],"id":1}' \
    http://127.0.0.1:8545 >/dev/null; then
  echo "[hardhat] ERROR: node did not start within 30s"
  kill "$NODE_PID" || true
  exit 1
fi

echo "[hardhat] deploying contracts and exporting to $SHARED_DIR…"
npx hardhat run scripts/deploy-and-export.ts --network localhost

echo "[hardhat] ready. Tailing node logs…"
wait "$NODE_PID"
