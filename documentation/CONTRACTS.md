# Smart Contracts — How Everything Works

This document explains the `packages/contracts` package: what each file does,
why it exists, and how to run it locally without any GPU or internet connection.

---

## The Big Picture

You are building a system where solar energy production and GPU compute usage
get **recorded permanently on a blockchain**. The smart contracts are the
tamper-proof core of that system.

Before deploying them to a real network, you test them locally — no internet,
no real money, no GPU needed.

```
┌─────────────────────────────────────────────────────────────────┐
│  Off-chain (your server)        │  On-chain (blockchain)        │
│                                 │                               │
│  Solar oracle  ──────────────────▶  EnergyLedger.sol            │
│  Batch processor ───────────────▶  ComputeRegistry.sol          │
│  Batch processor ───────────────▶  GreenComputeCertificate.sol  │
│                                 │      (ERC-721 NFT)            │
└─────────────────────────────────────────────────────────────────┘
```

---

## Step 1 — `mkdir -p packages/contracts`

Creates the folder that holds all blockchain code.

The `-p` flag means "create parent folders too if they don't exist". This is
one package inside a **monorepo** — a single repository with multiple packages:
`contracts`, `api`, `frontend`, and so on, each with their own dependencies.

---

## Step 2 — Installing the Toolchain

```bash
npm install --save-dev hardhat @nomicfoundation/hardhat-toolbox typescript ts-node
npm install @openzeppelin/contracts @openzeppelin/merkle-tree
```

| Package | What it does |
|---|---|
| `hardhat` | A local Ethereum development environment — runs a fake blockchain on your laptop |
| `@nomicfoundation/hardhat-toolbox` | A bundle: test runner (Mocha + Chai), gas reporter, TypeScript types, and `ethers.js` for talking to contracts |
| `typescript` | Lets you write config and tests in TypeScript instead of plain JavaScript |
| `ts-node` | Lets Node.js run `.ts` files directly without a separate compile step |
| `@openzeppelin/contracts` | Battle-tested, audited Solidity building blocks (ERC-721, AccessControl, MerkleProof) |
| `@openzeppelin/merkle-tree` | JavaScript library for building and verifying Merkle trees in tests |

---

## Step 3 — `hardhat.config.ts`

This is the **project's brain**. It tells Hardhat:

- Which Solidity compiler version to use (`0.8.24`) — must match the
  `pragma solidity` declaration at the top of every `.sol` file.
- To turn on the **optimizer** (makes deployed bytecode smaller and cheaper
  to execute on-chain).
- What networks exist:
  - `hardhat` — the built-in in-memory blockchain, spun up fresh for every
    test run, completely destroyed afterward.
  - `base-sepolia` — the real testnet you will deploy to later; reads the
    RPC URL and your private key from environment variables (never hard-coded).

```
hardhat.config.ts
  └─ solidity version   0.8.24
  └─ optimizer          enabled (200 runs)
  └─ networks
       ├─ hardhat        in-memory, used for tests
       └─ base-sepolia   real testnet, keys via .env
```

---

## Step 4 — The Three Contracts

Each contract is a **Solidity source file** (`.sol`). Think of a contract like
a class that lives permanently on the blockchain — its state (variables)
persists between calls, and its functions run on every node in the network
simultaneously.

---

### `EnergyLedger.sol`

**Purpose:** Records one row every 15 minutes — how much solar energy was
produced, how much the GPU cluster consumed, the green ratio, and a `dataHash`.

The `dataHash` is a `keccak256` fingerprint of the full off-chain telemetry
JSON blob. Anyone can verify the off-chain data was not tampered with by
hashing it themselves and comparing it to what is stored on-chain.

Uses **AccessControl** from OpenZeppelin:
- Only an address with `ORACLE_ROLE` can write data (the backend service that
  runs every 15 minutes).
- Anyone can read.

```
struct EnergyRecord {
  uint64  periodStart     // unix timestamp (seconds)
  uint64  periodEnd
  uint128 productionWh    // solar energy produced (Wh)
  uint128 consumptionWh   // GPU cluster consumed  (Wh)
  uint16  greenRatioBps   // 10 000 = 100 %
  bytes32 dataHash        // keccak256 of off-chain telemetry JSON
}
```

Key functions:

| Function | Who can call | What it does |
|---|---|---|
| `recordEnergy(...)` | ORACLE_ROLE only | Appends a new energy record |
| `getRecord(periodId)` | Anyone | Returns one record by index |
| `recordCount()` | Anyone | Returns total number of records |

---

### `GreenComputeCertificate.sol`

**Purpose:** An **ERC-721 NFT** — each token is a Green Compute Certificate, a
unique, ownable, tradeable proof that a specific batch of GPU jobs was powered
by solar energy.

The certificate stores on-chain:
- Total energy used, green energy matched, CO₂ saved.
- A **Merkle root** — a single 32-byte hash that cryptographically commits to
  every individual job in the batch.

The `verifyJob()` function lets anyone prove a single job was included in a
certificate without revealing all the others. This is called a **Merkle proof**:
you provide the leaf (the job's hash) and a path of sibling hashes up to the
root. If the path reconstructs the stored root, the job is proven.

```
struct CertificateData {
  uint128 totalEnergyWh      // total GPU energy consumed (Wh)
  uint128 greenEnergyWh      // portion matched to solar (Wh)
  uint128 carbonSavedGrams   // CO₂ avoided vs Portugal grid (g)
  uint64  periodStart
  uint64  periodEnd
  uint32  jobCount
  uint32  totalTokens        // LLM tokens served in this batch
  bytes32 merkleRoot         // root of per-job leaf tree
  string  modelLabel         // e.g. "mistralai/Mistral-7B-Instruct-v0.3"
}
```

Key functions:

| Function | Who can call | What it does |
|---|---|---|
| `mintCertificate(to, data, tokenURI)` | MINTER_ROLE only | Mints a new NFT with on-chain certificate data and an IPFS metadata URI |
| `verifyJob(tokenId, leaf, proof)` | Anyone | Returns `true` if the leaf + proof reconstruct the certificate's Merkle root |
| `certData(tokenId)` | Anyone | Returns the full `CertificateData` struct for a given token |

---

### `ComputeRegistry.sol`

**Purpose:** A simpler anchor contract. Every 15-minute batch gets its Merkle
root stored here. Think of it as the public **audit log** of all compute
batches — the certificate NFT is the user-facing artifact, the registry is the
machine-readable on-chain index.

```
struct BatchSummary {
  uint64  periodStart
  uint64  periodEnd
  uint32  jobCount
  uint128 totalEnergyWh
  uint128 greenEnergyWh
  uint128 carbonSavedGrams
  bytes32 merkleRoot
}
```

Key functions:

| Function | Who can call | What it does |
|---|---|---|
| `recordBatch(summary)` | ORACLE_ROLE only | Appends a batch summary |
| `getBatch(batchId)` | Anyone | Returns one summary by index |
| `batchCount()` | Anyone | Returns total number of recorded batches |

---

## Step 5 — Tests (`test/*.test.ts`)

Each test file uses **Hardhat + Ethers.js + Chai**.

### How a test file is structured

```typescript
beforeEach(async () => {
  // Deploy a FRESH copy of the contract before every single test.
  // The in-memory chain resets completely — tests never pollute each other.
  ledger = await EnergyLedger.deploy(admin.address);

  // Grant the oracle role to the oracle signer.
  await ledger.grantRole(ORACLE_ROLE, oracle.address);
});
```

### What the test helpers mean

| Helper | What it checks |
|---|---|
| `ethers.getSigners()` | Returns fake wallets pre-loaded with test ETH. You use different signers to simulate admin, oracle, user, and stranger roles. |
| `expect(...).to.emit(...)` | Asserts that a specific **event** was emitted with specific arguments — the main way to verify on-chain state changes. |
| `revertedWith(...)` | Asserts that a transaction was **rejected** with the right error message, confirming your guard rails work. |
| `revertedWithCustomError(...)` | Same but for typed OpenZeppelin custom errors (e.g. `AccessControlUnauthorizedAccount`). |

### What is tested

**EnergyLedger:**
- Non-oracle cannot write (access control)
- Oracle can write and the `EnergyRecorded` event fires
- Record is stored and readable
- `recordCount` increments
- Invalid period (`end <= start`) is rejected
- Green ratio above 100% is rejected
- Zero ratio (fully grid-powered) is accepted

**GreenComputeCertificate:**
- Non-minter cannot mint
- Token ID starts at 1 and increments
- Certificate data is stored on-chain
- `greenEnergyWh > totalEnergyWh` is rejected
- Zero address recipient is rejected
- Valid Merkle proof returns `true`
- Tampered leaf returns `false`
- ERC-165 interface detection (ERC-721, ERC-721Metadata, AccessControl)

**ComputeRegistry:**
- Non-oracle cannot write
- Oracle can write and `BatchRecorded` fires
- Batch data is stored and readable
- `batchCount` increments
- Invalid period rejected
- Empty batch (`jobCount == 0`) rejected
- `greenEnergyWh > totalEnergyWh` rejected
- Four consecutive 15-min batches anchored correctly

---

## Step 6 — `npx hardhat compile`

This command:

1. Reads `hardhat.config.ts` to know compiler settings.
2. Finds all `.sol` files under `contracts/`.
3. Downloads the correct version of `solc` (the Solidity compiler) if not
   already cached — that is why it takes a moment the first time.
4. Compiles each contract into two outputs stored in `artifacts/`:
   - **ABI** (Application Binary Interface) — a JSON description of every
     function and event. Your TypeScript code uses this to call the contract.
   - **Bytecode** — the compiled machine code that gets deployed to the
     blockchain.
5. Generates **TypeChain type bindings** — TypeScript interfaces for every
   contract so your test files get full autocomplete and type safety.

---

## Running Everything Locally

```bash
cd packages/contracts

# Compile contracts → generates artifacts/ and typechain-types/
npx hardhat compile

# Run all tests against an in-memory Hardhat node
npx hardhat test

# Run tests with a gas usage report
REPORT_GAS=true npx hardhat test

# Start a persistent local node (useful for manual testing with MetaMask)
npx hardhat node

# Deploy to the local node
npx hardhat run scripts/deploy.ts --network hardhat
```

All of the above run entirely **offline** — no internet, no GPU, no server.

---

## File Structure

```
packages/contracts/
├─ contracts/
│   ├─ EnergyLedger.sol               records solar vs GPU energy every 15 min
│   ├─ GreenComputeCertificate.sol    ERC-721 green certificate NFT
│   └─ ComputeRegistry.sol            per-batch Merkle root anchor
├─ test/
│   ├─ EnergyLedger.test.ts
│   ├─ GreenComputeCertificate.test.ts
│   └─ ComputeRegistry.test.ts
├─ scripts/
│   └─ deploy.ts                      deploys all three contracts
├─ documentation/
│   └─ CONTRACTS.md                   ← you are here
├─ artifacts/                         generated by compile (git-ignored)
├─ typechain-types/                   generated TypeScript types (git-ignored)
├─ hardhat.config.ts
├─ tsconfig.json
└─ package.json
```

---

## What Happens When You Deploy to Base Sepolia (Later)

1. Set environment variables in `.env`:
   ```
   BASE_SEPOLIA_RPC=https://sepolia.base.org
   DEPLOYER_PRIVATE_KEY=0x...
   ```
2. Run:
   ```bash
   npx hardhat run scripts/deploy.ts --network base-sepolia
   ```
3. The deploy script prints the address of each contract. Save these in
   `packages/api/.env` so the backend oracle can call them.
4. Verify on [https://sepolia.basescan.org](https://sepolia.basescan.org) by
   pasting the contract addresses.
