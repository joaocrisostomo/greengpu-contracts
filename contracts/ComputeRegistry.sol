// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/AccessControl.sol";

/// @title ComputeRegistry
/// @notice Anchors per-batch Merkle roots on-chain.
///         Mirrors the off-chain `batches` Postgres table with a tamper-proof
///         on-chain summary that anyone can verify without contacting the API.
contract ComputeRegistry is AccessControl {
    bytes32 public constant ORACLE_ROLE = keccak256("ORACLE_ROLE");

    struct BatchSummary {
        uint64  periodStart;        // unix seconds
        uint64  periodEnd;
        uint32  jobCount;
        uint128 totalEnergyWh;      // Wh consumed by cluster
        uint128 greenEnergyWh;      // Wh matched to solar
        uint128 carbonSavedGrams;   // CO₂ avoided (g)
        bytes32 merkleRoot;         // keccak256 tree over per-job leaves
    }

    BatchSummary[] private _batches;

    event BatchRecorded(
        uint256 indexed batchId,
        uint64  periodStart,
        uint64  periodEnd,
        uint32  jobCount,
        bytes32 merkleRoot
    );

    constructor(address admin) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    /// @notice Record a completed 15-minute compute batch.
    /// @return batchId  0-based index of the new record.
    function recordBatch(BatchSummary calldata summary)
        external onlyRole(ORACLE_ROLE) returns (uint256 batchId)
    {
        require(summary.periodEnd > summary.periodStart, "CR: invalid period");
        require(summary.jobCount > 0,                   "CR: empty batch");
        require(
            summary.greenEnergyWh <= summary.totalEnergyWh,
            "CR: green > total"
        );

        batchId = _batches.length;
        _batches.push(summary);

        emit BatchRecorded(
            batchId,
            summary.periodStart,
            summary.periodEnd,
            summary.jobCount,
            summary.merkleRoot
        );
    }

    /// @notice Fetch a batch summary by index.
    function getBatch(uint256 batchId)
        external view returns (BatchSummary memory)
    {
        require(batchId < _batches.length, "CR: out of range");
        return _batches[batchId];
    }

    /// @notice Total number of recorded batches.
    function batchCount() external view returns (uint256) {
        return _batches.length;
    }
}
