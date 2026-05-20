/**
 * Export the compiled ABIs of every contract we ship, into ./exports/abis/.
 *
 * Why this exists separately from `deploy-and-export.ts`:
 *   - That script requires a funded signer + a live RPC because it actually
 *     deploys. Address generation is per-deployment and must stay manual.
 *   - This script is offline: compile + read artifacts + write JSON. CI runs
 *     it on every tag to publish a stable, versioned ABI bundle that
 *     downstream consumers (greengpu-backend) can pin.
 */
import * as fs from "fs";
import * as path from "path";
import { artifacts } from "hardhat";

const CONTRACTS = [
  "EnergyLedger",
  "ComputeRegistry",
  "GreenComputeCertificate",
] as const;

const OUT = path.resolve(__dirname, "..", "exports", "abis");

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  for (const name of CONTRACTS) {
    const art = await artifacts.readArtifact(name);
    fs.writeFileSync(
      path.join(OUT, `${name}.json`),
      JSON.stringify(art.abi, null, 2),
    );
    console.log(`  exported ${name}.json`);
  }
  console.log(`\n✓ ${CONTRACTS.length} ABI(s) written to ${OUT}/`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
