import { ethers, network } from "hardhat";

async function main() {
  const [deployer] = await ethers.getSigners();
  console.log(`Network  : ${network.name}`);
  console.log(`Deployer : ${deployer.address}`);

  // ── EnergyLedger ──────────────────────────────────────────────────────────
  const EnergyLedger = await ethers.getContractFactory("EnergyLedger");
  const ledger = await EnergyLedger.deploy(deployer.address);
  await ledger.waitForDeployment();
  console.log(`EnergyLedger            : ${await ledger.getAddress()}`);

  // ── ComputeRegistry ───────────────────────────────────────────────────────
  const ComputeRegistry = await ethers.getContractFactory("ComputeRegistry");
  const registry = await ComputeRegistry.deploy(deployer.address);
  await registry.waitForDeployment();
  console.log(`ComputeRegistry         : ${await registry.getAddress()}`);

  // ── GreenComputeCertificate ───────────────────────────────────────────────
  const GCC = await ethers.getContractFactory("GreenComputeCertificate");
  const gcc = await GCC.deploy(deployer.address);
  await gcc.waitForDeployment();
  console.log(`GreenComputeCertificate : ${await gcc.getAddress()}`);

  // Grant ORACLE_ROLE / MINTER_ROLE to deployer for smoke-testing
  if (network.name === "hardhat" || network.name === "localhost") {
    const ORACLE_ROLE = ethers.keccak256(ethers.toUtf8Bytes("ORACLE_ROLE"));
    const MINTER_ROLE = ethers.keccak256(ethers.toUtf8Bytes("MINTER_ROLE"));
    await ledger.grantRole(ORACLE_ROLE, deployer.address);
    await registry.grantRole(ORACLE_ROLE, deployer.address);
    await gcc.grantRole(MINTER_ROLE, deployer.address);
    console.log("\nDev roles granted to deployer (local network only).");
  }

  console.log("\nDone.");
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
