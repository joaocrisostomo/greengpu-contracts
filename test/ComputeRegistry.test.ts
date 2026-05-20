import { expect } from "chai";
import { ethers } from "hardhat";
import { ComputeRegistry } from "../typechain-types";
import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";

describe("ComputeRegistry", () => {
  let registry: ComputeRegistry;
  let admin: HardhatEthersSigner;
  let oracle: HardhatEthersSigner;
  let stranger: HardhatEthersSigner;

  const ORACLE_ROLE = ethers.keccak256(ethers.toUtf8Bytes("ORACLE_ROLE"));

  const now = Math.floor(Date.now() / 1000);

  function makeBatch(overrides: Partial<{
    periodStart:      number;
    periodEnd:        number;
    jobCount:         number;
    totalEnergyWh:    bigint;
    greenEnergyWh:    bigint;
    carbonSavedGrams: bigint;
    merkleRoot:       string;
  }> = {}) {
    return {
      periodStart:      now,
      periodEnd:        now + 900,
      jobCount:         17,
      totalEnergyWh:    6_420n,
      greenEnergyWh:    6_420n,
      carbonSavedGrams: 1_284n,
      merkleRoot:       ethers.keccak256(ethers.toUtf8Bytes("batch-merkle-root")),
      ...overrides,
    };
  }

  beforeEach(async () => {
    [admin, oracle, stranger] = await ethers.getSigners();
    const Factory = await ethers.getContractFactory("ComputeRegistry");
    registry = (await Factory.deploy(admin.address)) as ComputeRegistry;
    await registry.connect(admin).grantRole(ORACLE_ROLE, oracle.address);
  });

  // ── Access control ─────────────────────────────────────────────────────────

  it("reverts when a non-oracle calls recordBatch", async () => {
    await expect(
      registry.connect(stranger).recordBatch(makeBatch())
    ).to.be.revertedWithCustomError(registry, "AccessControlUnauthorizedAccount");
  });

  it("allows the oracle to record a batch", async () => {
    const batch = makeBatch();
    await expect(registry.connect(oracle).recordBatch(batch))
      .to.emit(registry, "BatchRecorded")
      .withArgs(
        0n,
        batch.periodStart,
        batch.periodEnd,
        batch.jobCount,
        batch.merkleRoot,
      );
  });

  // ── State reads ────────────────────────────────────────────────────────────

  it("stores the batch and returns it via getBatch", async () => {
    const batch = makeBatch();
    await registry.connect(oracle).recordBatch(batch);

    const stored = await registry.getBatch(0n);
    expect(stored.periodStart).to.equal(batch.periodStart);
    expect(stored.periodEnd).to.equal(batch.periodEnd);
    expect(stored.jobCount).to.equal(batch.jobCount);
    expect(stored.totalEnergyWh).to.equal(batch.totalEnergyWh);
    expect(stored.greenEnergyWh).to.equal(batch.greenEnergyWh);
    expect(stored.carbonSavedGrams).to.equal(batch.carbonSavedGrams);
    expect(stored.merkleRoot).to.equal(batch.merkleRoot);
  });

  it("increments batchCount after each write", async () => {
    expect(await registry.batchCount()).to.equal(0n);

    await registry.connect(oracle).recordBatch(makeBatch());
    expect(await registry.batchCount()).to.equal(1n);

    await registry.connect(oracle).recordBatch(
      makeBatch({ periodStart: now + 900, periodEnd: now + 1800 })
    );
    expect(await registry.batchCount()).to.equal(2n);
  });

  it("reverts getBatch on out-of-range index", async () => {
    await expect(registry.getBatch(0n)).to.be.revertedWith("CR: out of range");
  });

  // ── Input validation ───────────────────────────────────────────────────────

  it("reverts if periodEnd <= periodStart", async () => {
    await expect(
      registry.connect(oracle).recordBatch(
        makeBatch({ periodEnd: now })   // end == start
      )
    ).to.be.revertedWith("CR: invalid period");
  });

  it("reverts if jobCount == 0", async () => {
    await expect(
      registry.connect(oracle).recordBatch(makeBatch({ jobCount: 0 }))
    ).to.be.revertedWith("CR: empty batch");
  });

  it("reverts if greenEnergyWh > totalEnergyWh", async () => {
    await expect(
      registry.connect(oracle).recordBatch(
        makeBatch({ greenEnergyWh: 99_999n })   // exceeds total
      )
    ).to.be.revertedWith("CR: green > total");
  });

  it("accepts a batch with 0 carbon saved (night-time grid power)", async () => {
    await expect(
      registry.connect(oracle).recordBatch(
        makeBatch({ greenEnergyWh: 0n, carbonSavedGrams: 0n })
      )
    ).to.emit(registry, "BatchRecorded");
  });

  // ── Sequential anchoring (simulate 1-hour of batches) ─────────────────────

  it("correctly anchors four consecutive 15-min batches", async () => {
    for (let i = 0; i < 4; i++) {
      const start = now + i * 900;
      const root  = ethers.keccak256(ethers.toUtf8Bytes(`root-${i}`));
      await registry.connect(oracle).recordBatch(
        makeBatch({ periodStart: start, periodEnd: start + 900, merkleRoot: root })
      );
    }

    expect(await registry.batchCount()).to.equal(4n);
    for (let i = 0; i < 4; i++) {
      const b = await registry.getBatch(BigInt(i));
      expect(b.merkleRoot).to.equal(
        ethers.keccak256(ethers.toUtf8Bytes(`root-${i}`))
      );
    }
  });
});
