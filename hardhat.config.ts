import { HardhatUserConfig } from "hardhat/config";
import "@nomicfoundation/hardhat-toolbox";

const config: HardhatUserConfig = {
  solidity: {
    version: "0.8.24",
    settings: {
      optimizer: { enabled: true, runs: 200 },
      evmVersion: "cancun",
    },
  },
  networks: {
    hardhat: {},
    "base-sepolia": {
      url: process.env.BASE_SEPOLIA_RPC ?? "https://sepolia.base.org",
      accounts: process.env.DEPLOYER_PRIVATE_KEY
        ? [process.env.DEPLOYER_PRIVATE_KEY]
        : [],
      chainId: 84532,
    },
    "nova-cidade": {
      url: process.env.NOVA_RPC_URL ?? "https://wattswap.novaims.unl.pt",
      // Funded oracle account from Phase 0 (.oracle-keypair, gitignored).
      // The Makefile target `deploy-nova-cidade` exports this from .env
      // before invoking hardhat.
      accounts: process.env.NOVA_ORACLE_PRIVATE_KEY
        ? [process.env.NOVA_ORACLE_PRIVATE_KEY]
        : [],
      chainId: Number(process.env.NOVA_CHAIN_ID ?? 93735000855),
      // Nova Cidade is gas-free for now but Hardhat's internal estimator can
      // misbehave on Orbit chains; cap the gas price to keep tx costs deterministic.
      gasPrice: 100_000, // 0.0001 gwei — matches the live eth_gasPrice we measured
    },
  },
  paths: {
    sources: "./contracts",
    tests: "./test",
    cache: "./cache",
    artifacts: "./artifacts",
  },
};

export default config;
