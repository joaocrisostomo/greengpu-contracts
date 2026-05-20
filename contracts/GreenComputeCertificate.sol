// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC721/extensions/ERC721URIStorage.sol";
import "@openzeppelin/contracts/access/AccessControl.sol";
import "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";

/// @title GreenComputeCertificate
/// @notice ERC-721 NFT minted once per 15-minute compute batch.
///         Each token carries on-chain certificate data and a Merkle root
///         that commits to every individual job in the batch.
contract GreenComputeCertificate is ERC721URIStorage, AccessControl {
    bytes32 public constant MINTER_ROLE = keccak256("MINTER_ROLE");

    struct CertificateData {
        uint128 totalEnergyWh;      // total GPU energy consumed (Wh)
        uint128 greenEnergyWh;      // portion matched to solar (Wh)
        uint128 carbonSavedGrams;   // CO₂ avoided vs Portugal grid (g)
        uint64  periodStart;        // unix seconds
        uint64  periodEnd;
        uint32  jobCount;
        uint32  totalTokens;        // LLM tokens served in batch
        bytes32 merkleRoot;         // root of per-job leaf tree
        string  modelLabel;         // e.g. "mistralai/Mistral-7B-Instruct-v0.3"
    }

    mapping(uint256 => CertificateData) public certData;
    uint256 public nextTokenId = 1;

    event CertificateMinted(
        uint256 indexed tokenId,
        address indexed recipient,
        uint128 totalEnergyWh,
        uint128 greenEnergyWh,
        uint128 carbonSavedGrams
    );

    constructor(address admin)
        ERC721("GreenGPU Compute Certificate", "GGCC")
    {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    /// @notice Mint a new certificate NFT.
    /// @param to         Recipient wallet address.
    /// @param data       On-chain certificate payload.
    /// @param tokenURI_  IPFS/HTTPS URI for the off-chain JSON metadata.
    /// @return tokenId   The minted token ID.
    function mintCertificate(
        address to,
        CertificateData calldata data,
        string calldata tokenURI_
    ) external onlyRole(MINTER_ROLE) returns (uint256 tokenId) {
        require(to != address(0), "GCC: zero address");
        require(data.periodEnd > data.periodStart, "GCC: invalid period");
        require(data.greenEnergyWh <= data.totalEnergyWh, "GCC: green > total");

        tokenId = nextTokenId++;
        _safeMint(to, tokenId);
        _setTokenURI(tokenId, tokenURI_);
        certData[tokenId] = data;

        emit CertificateMinted(
            tokenId,
            to,
            data.totalEnergyWh,
            data.greenEnergyWh,
            data.carbonSavedGrams
        );
    }

    /// @notice Verify a single job leaf against the certificate Merkle root.
    /// @param tokenId  Certificate token to verify against.
    /// @param leaf     keccak256(jobId || energyWh || greenRatioBps || tokensTotal)
    /// @param proof    Merkle siblings from leaf to root.
    function verifyJob(
        uint256 tokenId,
        bytes32 leaf,
        bytes32[] calldata proof
    ) external view returns (bool) {
        require(_ownerOf(tokenId) != address(0), "GCC: nonexistent token");
        return MerkleProof.verify(proof, certData[tokenId].merkleRoot, leaf);
    }

    // ── ERC-165 ──────────────────────────────────────────────────────────────

    function supportsInterface(bytes4 interfaceId)
        public view override(ERC721URIStorage, AccessControl)
        returns (bool)
    {
        return super.supportsInterface(interfaceId);
    }
}
