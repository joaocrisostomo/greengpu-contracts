import { expect } from "chai";
import { ethers } from "hardhat";
import { EnergyLedger } from "../typechain-types";
import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";

describe("EnergyLedger", () => {
  let ledger: EnergyLedger;
  let admin: HardhatEthersSigner;
  let oracle: HardhatEthersSigner;
  let stranger: HardhatEthersSigner;

  const ORACLE_ROLE = ethers.keccak256(ethers.toUtf8Bytes("ORACLE_ROLE"));

  const now = Math.floor(Date.now() / 1000);
  const period = {
    start: now,
    end:   now + 900,            // 15 minutes
    productionWh:  142_700n,     // 142.7 kWh (in Wh units × 1000 for precision)
    consumptionWh:  90_000n,
    greenRatioBps:  10_000,      // 100 %
    dataHash: ethers.keccak256(ethers.toUtf8Bytes("telemetry-blob-1")),
  } as const;

  beforeEach(async () => {
    [admin, oracle, stranger] = await ethers.getSigners();
    const Factory = await ethers.getContractFactory("EnergyLedger");
    ledger = (await Factory.deploy(admin.address)) as EnergyLedger;
    await ledger.connect(admin).grantRole(ORACLE_ROLE, oracle.address);
  });

  // ── Access control ─────────────────────────────────────────────────────────

  it("reverts when a non-oracle calls recordEnergy", async () => {
    await expect(
      ledger.connect(stranger).recordEnergy(
        period.start, period.end,
        period.productionWh, period.consumptionWh,
        period.greenRatioBps, period.dataHash,
      )
    ).to.be.revertedWithCustomError(ledger, "AccessControlUnauthorizedAccount");
  });

  it("allows the oracle to record energy", async () => {
    await expect(
      ledger.connect(oracle).recordEnergy(
        period.start, period.end,
        period.productionWh, period.consumptionWh,
        period.greenRatioBps, period.dataHash,
      )
    ).to.emit(ledger, "EnergyRecorded")
      .withArgs(
        0n, period.start, period.end,
        period.productionWh, period.consumptionWh,
        period.greenRatioBps, period.dataHash,
      );
  });

  // ── State reads ────────────────────────────────────────────────────────────

  it("stores the record and returns it via getRecord", async () => {
    await ledger.connect(oracle).recordEnergy(
      period.start, period.end,
      period.productionWh, period.consumptionWh,
      period.greenRatioBps, period.dataHash,
    );

    const rec = await ledger.getRecord(0);
    expect(rec.periodStart).to.equal(period.start);
    expect(rec.periodEnd).to.equal(period.end);
    expect(rec.productionWh).to.equal(period.productionWh);
    expect(rec.consumptionWh).to.equal(period.consumptionWh);
    expect(rec.greenRatioBps).to.equal(period.greenRatioBps);
    expect(rec.dataHash).to.equal(period.dataHash);
  });

  it("increments recordCount after each write", async () => {
    expect(await ledger.recordCount()).to.equal(0n);

    await ledger.connect(oracle).recordEnergy(
      period.start, period.end,
      period.productionWh, period.consumptionWh,
      period.greenRatioBps, period.dataHash,
    );
    expect(await ledger.recordCount()).to.equal(1n);

    await ledger.connect(oracle).recordEnergy(
      period.end, period.end + 900,
      period.productionWh, period.consumptionWh,
      period.greenRatioBps, period.dataHash,
    );
    expect(await ledger.recordCount()).to.equal(2n);
  });

  it("reverts getRecord on out-of-range index", async () => {
    await expect(ledger.getRecord(0))
      .to.be.revertedWith("EnergyLedger: out of range");
  });

  // ── Input validation ───────────────────────────────────────────────────────

  it("reverts if periodEnd <= periodStart", async () => {
    await expect(
      ledger.connect(oracle).recordEnergy(
        period.start, period.start,   // end == start → invalid
        period.productionWh, period.consumptionWh,
        period.greenRatioBps, period.dataHash,
      )
    ).to.be.revertedWith("EnergyLedger: invalid period");
  });

  it("reverts if greenRatioBps > 10 000", async () => {
    await expect(
      ledger.connect(oracle).recordEnergy(
        period.start, period.end,
        period.productionWh, period.consumptionWh,
        10_001,   // > 100 %
        period.dataHash,
      )
    ).to.be.revertedWith("EnergyLedger: ratio > 100%");
  });

  it("accepts greenRatioBps == 0 (fully grid-powered)", async () => {
    await expect(
      ledger.connect(oracle).recordEnergy(
        period.start, period.end,
        0n, period.consumptionWh,
        0,
        period.dataHash,
      )
    ).to.emit(ledger, "EnergyRecorded");
  });
});
