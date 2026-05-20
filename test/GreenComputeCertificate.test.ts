import { expect } from "chai";
import { ethers } from "hardhat";
import { GreenComputeCertificate } from "../typechain-types";
import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { StandardMerkleTree } from "@openzeppelin/merkle-tree";

describe("GreenComputeCertificate", () => {
  let gcc: GreenComputeCertificate;
  let admin: HardhatEthersSigner;
  let minter: HardhatEthersSigner;
  let user: HardhatEthersSigner;
  let stranger: HardhatEthersSigner;

  const MINTER_ROLE = ethers.keccak256(ethers.toUtf8Bytes("MINTER_ROLE"));

  const now = Math.floor(Date.now() / 1000);

  // ── Merkle tree helpers ────────────────────────────────────────────────────

  /**
   * Build a tiny Merkle tree over three fake jobs.
   * Leaf format: keccak256(abi.encode(jobId, energyWh, greenRatioBps, tokens))
   */
  function buildMerkleTree() {
    const jobs = [
      ["job-1", 640n,  10_000n, 1200n],
      ["job-2", 580n,  10_000n, 980n],
      ["job-3", 490n,   8_500n, 800n],
    ] as const;

    const leaves = jobs.map(([id, e, r, t]) =>
      ethers.keccak256(
        ethers.AbiCoder.defaultAbiCoder().encode(
          ["string", "uint128", "uint16", "uint32"],
          [id, e, r, t],
        ),
      ),
    );

    // Simple manual Merkle root (two-leaf hash of sorted pairs)
    const sortedPair = (a: string, b: string): string =>
      ethers.keccak256(
        a < b ? ethers.concat([a, b]) : ethers.concat([b, a]),
      );

    const level1 = [
      sortedPair(leaves[0], leaves[1]),
      leaves[2],
    ];
    const root = sortedPair(level1[0], level1[1]);

    // Proof for leaf[0]: [leaves[1], level1[1]]
    const proof0 = [leaves[1], level1[1]];

    return { leaves, root, proof0 };
  }

  function makeCertData(merkleRoot: string) {
    return {
      totalEnergyWh:    6_420n,
      greenEnergyWh:    6_420n,
      carbonSavedGrams: 1_284n,
      periodStart:      now,
      periodEnd:        now + 900,
      jobCount:         3,
      totalTokens:      2_980,
      merkleRoot,
      modelLabel:       "mistralai/Mistral-7B-Instruct-v0.3",
    };
  }

  beforeEach(async () => {
    [admin, minter, user, stranger] = await ethers.getSigners();
    const Factory = await ethers.getContractFactory("GreenComputeCertificate");
    gcc = (await Factory.deploy(admin.address)) as GreenComputeCertificate;
    await gcc.connect(admin).grantRole(MINTER_ROLE, minter.address);
  });

  // ── Minting ────────────────────────────────────────────────────────────────

  it("reverts when a non-minter tries to mint", async () => {
    const { root } = buildMerkleTree();
    await expect(
      gcc.connect(stranger).mintCertificate(
        user.address,
        makeCertData(root),
        "ipfs://QmTest",
      )
    ).to.be.revertedWithCustomError(gcc, "AccessControlUnauthorizedAccount");
  });

  it("mints a certificate with tokenId starting at 1", async () => {
    const { root } = buildMerkleTree();
    const certData = makeCertData(root);

    const tx = await gcc.connect(minter).mintCertificate(
      user.address, certData, "ipfs://QmTest",
    );

    await expect(tx)
      .to.emit(gcc, "CertificateMinted")
      .withArgs(
        1n,
        user.address,
        certData.totalEnergyWh,
        certData.greenEnergyWh,
        certData.carbonSavedGrams,
      );

    expect(await gcc.ownerOf(1n)).to.equal(user.address);
    expect(await gcc.tokenURI(1n)).to.equal("ipfs://QmTest");
    expect(await gcc.nextTokenId()).to.equal(2n);
  });

  it("increments tokenId monotonically across mints", async () => {
    const { root } = buildMerkleTree();
    await gcc.connect(minter).mintCertificate(user.address, makeCertData(root), "ipfs://A");
    await gcc.connect(minter).mintCertificate(user.address, makeCertData(root), "ipfs://B");
    expect(await gcc.nextTokenId()).to.equal(3n);
  });

  it("stores the certificate data on-chain", async () => {
    const { root } = buildMerkleTree();
    const certData = makeCertData(root);
    await gcc.connect(minter).mintCertificate(user.address, certData, "ipfs://X");

    const stored = await gcc.certData(1n);
    expect(stored.totalEnergyWh).to.equal(certData.totalEnergyWh);
    expect(stored.greenEnergyWh).to.equal(certData.greenEnergyWh);
    expect(stored.merkleRoot).to.equal(root);
    expect(stored.jobCount).to.equal(certData.jobCount);
    expect(stored.modelLabel).to.equal(certData.modelLabel);
  });

  // ── Input validation ───────────────────────────────────────────────────────

  it("reverts when greenEnergyWh > totalEnergyWh", async () => {
    const { root } = buildMerkleTree();
    const bad = { ...makeCertData(root), greenEnergyWh: 99_999n }; // > totalEnergyWh
    await expect(
      gcc.connect(minter).mintCertificate(user.address, bad, "ipfs://bad")
    ).to.be.revertedWith("GCC: green > total");
  });

  it("reverts for zero address recipient", async () => {
    const { root } = buildMerkleTree();
    await expect(
      gcc.connect(minter).mintCertificate(
        ethers.ZeroAddress, makeCertData(root), "ipfs://bad",
      )
    ).to.be.revertedWith("GCC: zero address");
  });

  // ── Merkle proof verification ──────────────────────────────────────────────

  it("verifyJob returns true for a valid proof", async () => {
    const { leaves, root, proof0 } = buildMerkleTree();
    await gcc.connect(minter).mintCertificate(
      user.address, makeCertData(root), "ipfs://merkle-test",
    );
    expect(await gcc.verifyJob(1n, leaves[0], proof0)).to.be.true;
  });

  it("verifyJob returns false for a tampered leaf", async () => {
    const { leaves, root, proof0 } = buildMerkleTree();
    await gcc.connect(minter).mintCertificate(
      user.address, makeCertData(root), "ipfs://merkle-test",
    );
    const fakeLeaf = ethers.keccak256(ethers.toUtf8Bytes("fake-job"));
    expect(await gcc.verifyJob(1n, fakeLeaf, proof0)).to.be.false;
  });

  // ── ERC-165 ────────────────────────────────────────────────────────────────

  it("supportsInterface: ERC-721", async () => {
    expect(await gcc.supportsInterface("0x80ac58cd")).to.be.true;
  });

  it("supportsInterface: ERC-721Metadata", async () => {
    expect(await gcc.supportsInterface("0x5b5e139f")).to.be.true;
  });

  it("supportsInterface: AccessControl", async () => {
    expect(await gcc.supportsInterface("0x7965db0b")).to.be.true;
  });
});
