# greengpu-contracts

Solidity contracts that anchor the GreenGPU pipeline on-chain. Three contracts,
deployed once per network, consumed by [`greengpu-backend`](https://github.com/joaocrisostomo/greengpu-backend).

| Contract | Standard | Role |
|---|---|---|
| `EnergyLedger.sol`            | `AccessControl` (ORACLE_ROLE)     | Records aggregated solar production vs GPU consumption every 15 min. Off-chain oracle calls `recordEnergy()`. |
| `ComputeRegistry.sol`         | `AccessControl` (ORACLE_ROLE)     | Anchors batches of completed jobs as Merkle roots so each individual job can be proved later without storing it on-chain. |
| `GreenComputeCertificate.sol` | ERC-721 + `AccessControl` (MINTER_ROLE) | Mints a non-transferable NFT certificate per anchored batch — the proof a customer points at to claim "this compute was run on green energy". |

Toolchain: Hardhat 2 + OpenZeppelin Contracts 5 + Solidity 0.8.24 (cancun EVM).

---

## Quick start

```bash
git clone git@github.com:joaocrisostomo/greengpu-contracts.git
cd greengpu-contracts
npm install
npx hardhat compile
npx hardhat test
```

`hardhat test` runs the full suite (`test/EnergyLedger.test.ts`,
`ComputeRegistry.test.ts`, `GreenComputeCertificate.test.ts`) against an
in-process hardhat-network — no internet required.

---

## Deploying

Three networks are configured in `hardhat.config.ts`:

| Network | When to use | Account source |
|---|---|---|
| `hardhat`     | Unit tests, local dev. Auto-spun, pre-funded.                         | Built-in dev accounts |
| `nova-cidade` | The NOVA IMS academic L3 testnet (chain ID 93735000855).               | `NOVA_ORACLE_PRIVATE_KEY` env |
| `base-sepolia`| Public Ethereum L2 testnet, useful for "does this work outside NOVA". | `DEPLOYER_PRIVATE_KEY` env    |

Set up your `.env` from the template:

```bash
cp .env.example .env
# fill in NOVA_ORACLE_PRIVATE_KEY from greengpu-backend/.oracle-keypair
```

Deploy + export ABIs + export addresses, in one command:

```bash
# Nova Cidade testnet
npx hardhat run scripts/deploy-and-export.ts --network nova-cidade

# Or for a public testnet
npx hardhat run scripts/deploy-and-export.ts --network base-sepolia
```

This writes:

```
exports/
├── addresses.json     # { network, chainId, deployer, contracts: {...} }
├── abis/
│   ├── EnergyLedger.json
│   ├── ComputeRegistry.json
│   └── GreenComputeCertificate.json
└── READY              # sentinel file (only used by the local hardhat-node mode)
```

…all gitignored. They're a per-deployment side effect, not source.

---

## How the backend consumes the artefacts

The backend doesn't import this repo directly — it pulls a **versioned release
asset** from GitHub. On every git tag (`v0.3.0`, `v0.4.0`, ...), CI runs the
`Release ABIs` workflow which:

1. Compiles the contracts
2. Runs the full test suite (release is gated on green tests)
3. Exports the ABIs (offline, no deploy)
4. Uploads `abis-v0.3.0.tar.gz` plus the individual `*.json` files as a GitHub
   Release asset

The backend's `Makefile` then has:

```make
CONTRACTS_VERSION ?= v0.3.0
pull-contracts:
	@gh release download $(CONTRACTS_VERSION) \
		--repo joaocrisostomo/greengpu-contracts \
		--pattern '*.json' \
		--dir packages/contracts/exports/abis/ --clobber
```

Deployment addresses are NOT in the release artefact — they're per-environment
and the operator commits them to the backend's `.env` (`NOVA_CONTRACT_*`) after
running `deploy-and-export.ts` from a workstation. Automating deploy from CI
would require putting a funded private key in GitHub Secrets, which is the kind
of thing that gets you on the front page of Hacker News for the wrong reasons.

---

## Releasing a new version

```bash
# 1. Make your contract changes, write tests, get them green
npx hardhat test

# 2. Bump version in package.json (manually, semver)
#    Patch (0.3.0 → 0.3.1) — bug fix, ABI unchanged
#    Minor (0.3.0 → 0.4.0) — new function, ABI grew (backwards-compatible)
#    Major (0.3.0 → 1.0.0) — ABI break, downstream must update

# 3. Tag and push
git tag v0.4.0
git push origin v0.4.0

# 4. CI takes over: compiles, tests, exports ABIs, publishes the GitHub Release.
# Watch progress with: gh run watch
```

If a release fails, fix the bug, **delete the tag locally and remotely**, then
re-tag:

```bash
git tag -d v0.4.0
git push --delete origin v0.4.0
# fix, commit, re-tag, push
```

---

## Network config — Nova Cidade L3 quick reference

| Field | Value |
|---|---|
| RPC URL          | `https://testnet.novaims.unl.pt` (public IP `193.136.119.39`, internal `10.10.2.57`) |
| Chain ID         | `93735000855` |
| Explorer         | `https://testnet.explorer.novaims.unl.pt` |
| Faucet           | `https://testnet.explorer.novaims.unl.pt/faucet` |
| Gas price (set)  | `100_000` wei (0.0001 gwei) — Nova Cidade is effectively gas-free but Hardhat's estimator misbehaves on Orbit chains |
| Gating          | Internal to NOVA IMS — public IP is hairpin-blocked from inside the campus network. See `greengpu-backend` README for the dual-IP routing trick. |

---

## What's in here

```
.
├── contracts/                    # Solidity sources (3 .sol files)
├── scripts/
│   ├── deploy-and-export.ts      # Deploy → write addresses.json + abis/
│   ├── deploy.ts                 # Bare deploy (no exports), for one-off testing
│   └── export-abis.ts            # Compile + ABI export only (used by CI)
├── test/                         # Hardhat tests (Chai + Ethers v6)
├── documentation/
│   └── CONTRACTS.md              # Long-form explanation of each contract
├── exports/                      # gitignored — per-deployment outputs
├── .github/workflows/release.yml # Auto-publishes ABI bundle on tag
├── Dockerfile                    # Runs hardhat-node — used by greengpu-backend's local mode
├── entrypoint.sh                 # Boots hardhat-node + auto-runs deploy-and-export
├── hardhat.config.ts
├── package.json
└── tsconfig.json
```

The `Dockerfile` + `entrypoint.sh` are here (not in `greengpu-backend`) because
the local `hardhat-node` profile depends on the contracts source itself. The
backend's docker-compose builds this image from a sibling clone:

```yaml
# in greengpu-backend/docker-compose.yml
hardhat-node:
  build:
    context: ../greengpu-contracts
```

So both repos should live in the same parent directory on disk.
