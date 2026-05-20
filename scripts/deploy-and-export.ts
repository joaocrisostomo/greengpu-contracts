/**
 * Deploy contracts and export everything the API needs (addresses + ABIs)
 * to a target directory. The target depends on which network we're deploying to:
 *
 *   --network localhost / hardhat   → /shared (Docker named volume,
 *                                     read-only mount in the API container)
 *   --network nova-cidade           → ./packages/contracts/exports
 *                                     (bind-mounted into the API container
 *                                      at /chain-exports:ro by docker-compose)
 *
 * Both layouts are identical inside the directory:
 *   <out>/addresses.json     { network, chainId, deployer, contracts: {...} }
 *   <out>/abis/<Name>.json
 *   <out>/READY              sentinel — API waits on this in local mode
 */
import * as fs from "fs";
import * as path from "path";
import { ethers, network, artifacts } from "hardhat";

function resolveOutDir(): string {
  // Explicit override always wins (used by the hardhat-node container,
  // which sets SHARED_DIR=/shared).
  if (process.env.SHARED_DIR) return process.env.SHARED_DIR;

  // Otherwise pick a sensible default per network.
  if (network.name === "nova-cidade") {
    // packages/contracts/scripts/ → packages/contracts/exports
    return path.resolve(__dirname, "..", "exports");
  }

  // Default — the local hardhat container uses this when SHARED_DIR isn't set.
  return "/shared";
}

const OUT = resolveOutDir();

async function exportAbi(name: string) {
  const art = await artifacts.readArtifact(name);
  const abiDir = path.join(OUT, "abis");
  fs.mkdirSync(abiDir, { recursive: true });
  fs.writeFileSync(
    path.join(abiDir, `${name}.json`),
    JSON.stringify(art.abi, null, 2),
  );
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });

  const [deployer] = await ethers.getSigners();
  if (!deployer) {
    throw new Error(
      `No signer configured for network "${network.name}". Set the network's ` +
      `"accounts" array (e.g. NOVA_ORACLE_PRIVATE_KEY for nova-cidade).`,
    );
  }
  console.log(`Network  : ${network.name}`);
  console.log(`ChainID  : ${network.config.chainId ?? "unknown"}`);
  console.log(`Deployer : ${deployer.address}`);
  console.log(`Out dir  : ${OUT}`);

  // On a real testnet, refuse to deploy if the deployer can't pay for gas.
  // (Hardhat's local accounts come pre-funded; this guard is for nova-cidade.)
  const balance = await ethers.provider.getBalance(deployer.address);
  if (network.name !== "hardhat" && network.name !== "localhost" && balance === 0n) {
    throw new Error(
      `Deployer ${deployer.address} has zero balance on ${network.name}. ` +
      `Fund it via the faucet first.`,
    );
  }
  console.log(`Balance  : ${ethers.formatEther(balance)} ETH`);

  const EnergyLedger = await ethers.getContractFactory("EnergyLedger");
  const ledger = await EnergyLedger.deploy(deployer.address);
  await ledger.waitForDeployment();
  const ledgerAddr = await ledger.getAddress();
  console.log(`EnergyLedger            : ${ledgerAddr}`);

  const ComputeRegistry = await ethers.getContractFactory("ComputeRegistry");
  const registry = await ComputeRegistry.deploy(deployer.address);
  await registry.waitForDeployment();
  const registryAddr = await registry.getAddress();
  console.log(`ComputeRegistry         : ${registryAddr}`);

  const GCC = await ethers.getContractFactory("GreenComputeCertificate");
  const gcc = await GCC.deploy(deployer.address);
  await gcc.waitForDeployment();
  const gccAddr = await gcc.getAddress();
  console.log(`GreenComputeCertificate : ${gccAddr}`);

  // Grant ORACLE_ROLE / MINTER_ROLE to deployer so the API (which uses the
  // deployer key in dev) can call the privileged functions.
  const ORACLE_ROLE = ethers.keccak256(ethers.toUtf8Bytes("ORACLE_ROLE"));
  const MINTER_ROLE = ethers.keccak256(ethers.toUtf8Bytes("MINTER_ROLE"));
  await ledger.grantRole(ORACLE_ROLE, deployer.address);
  await registry.grantRole(ORACLE_ROLE, deployer.address);
  await gcc.grantRole(MINTER_ROLE, deployer.address);
  console.log("Roles granted to deployer.");

  // ── Export ABIs ─────────────────────────────────────────────────────────
  await exportAbi("EnergyLedger");
  await exportAbi("ComputeRegistry");
  await exportAbi("GreenComputeCertificate");

  // ── Export addresses ────────────────────────────────────────────────────
  const addresses = {
    network:    network.name,
    chainId:    Number(network.config.chainId ?? 31337),
    deployer:   deployer.address,
    contracts: {
      EnergyLedger:            ledgerAddr,
      ComputeRegistry:         registryAddr,
      GreenComputeCertificate: gccAddr,
    },
  };
  fs.writeFileSync(
    path.join(OUT, "addresses.json"),
    JSON.stringify(addresses, null, 2),
  );

  // READY sentinel — the API container waits on this in local mode.
  // (In nova-cidade mode the API doesn't wait on a sentinel; it boots
  // straight into the chain-id sanity check.)
  fs.writeFileSync(path.join(OUT, "READY"), new Date().toISOString());

  console.log(`\nExported to ${OUT}/`);
  if (network.name === "nova-cidade") {
    console.log("");
    console.log("Block-explorer URLs:");
    console.log(`  EnergyLedger            : https://testnet.explorer.novaims.unl.pt/address/${ledgerAddr}`);
    console.log(`  ComputeRegistry         : https://testnet.explorer.novaims.unl.pt/address/${registryAddr}`);
    console.log(`  GreenComputeCertificate : https://testnet.explorer.novaims.unl.pt/address/${gccAddr}`);
  }
  console.log("Done.");
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
