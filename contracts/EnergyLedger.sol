// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/AccessControl.sol";

/// @title EnergyLedger
/// @notice Records aggregated solar-production vs GPU-consumption every 15 minutes.
///         An off-chain oracle (ORACLE_ROLE) calls recordEnergy(); anyone can read.
contract EnergyLedger is AccessControl {
    bytes32 public constant ORACLE_ROLE = keccak256("ORACLE_ROLE");

    struct EnergyRecord {
        uint64  periodStart;    // unix timestamp (seconds)
        uint64  periodEnd;
        uint128 productionWh;   // solar energy produced (Wh)
        uint128 consumptionWh;  // GPU cluster consumed  (Wh)
        uint16  greenRatioBps;  // 10 000 = 100 %
        bytes32 dataHash;       // keccak256 of off-chain telemetry JSON blob
    }

    EnergyRecord[] private _records;

    event EnergyRecorded(
        uint256 indexed periodId,
        uint64  periodStart,
        uint64  periodEnd,
        uint128 productionWh,
        uint128 consumptionWh,
        uint16  greenRatioBps,
        bytes32 dataHash
    );

    constructor(address admin) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    /// @notice Record one 15-minute energy window.
    /// @return periodId  Index of the new record (0-based).
    function recordEnergy(
        uint64  periodStart,
        uint64  periodEnd,
        uint128 productionWh,
        uint128 consumptionWh,
        uint16  greenRatioBps,
        bytes32 dataHash
    ) external onlyRole(ORACLE_ROLE) returns (uint256 periodId) {
        require(periodEnd > periodStart, "EnergyLedger: invalid period");
        require(greenRatioBps <= 10_000, "EnergyLedger: ratio > 100%");

        periodId = _records.length;
        _records.push(EnergyRecord({
            periodStart:   periodStart,
            periodEnd:     periodEnd,
            productionWh:  productionWh,
            consumptionWh: consumptionWh,
            greenRatioBps: greenRatioBps,
            dataHash:      dataHash
        }));

        emit EnergyRecorded(
            periodId,
            periodStart,
            periodEnd,
            productionWh,
            consumptionWh,
            greenRatioBps,
            dataHash
        );
    }

    /// @notice Fetch a single record by index.
    function getRecord(uint256 periodId)
        external view returns (EnergyRecord memory)
    {
        require(periodId < _records.length, "EnergyLedger: out of range");
        return _records[periodId];
    }

    /// @notice Total number of recorded periods.
    function recordCount() external view returns (uint256) {
        return _records.length;
    }
}
