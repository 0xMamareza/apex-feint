// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity 0.8.27;

import {FHE, euint8, euint16, ebool, externalEuint8} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @notice Six confidential calls, locked in three two-sector windows. Handles are not plaintext.
contract ApexFeint is ZamaEthereumConfig {
    enum Phase { Lobby, Active, AwaitingReveal, Finished, Aborted }
    struct Race {
        address host;
        address opponent;
        Phase phase;
        uint8 sector; // Historical field name; zero-based decision window 0..2.
        uint8 submitted;
        uint64 deadline;
        uint8 leader;
        uint8 gapBucket;
        bytes32 resultHandle;
    }
    struct Seat { euint8 tire; euint8 energy; euint16 total; euint8 order; euint8 secondOrder; }
    mapping(uint256 => Race) private races;
    mapping(uint256 => mapping(uint8 => Seat)) private seats;
    uint256 public raceCount;
    mapping(uint256 => euint8[6]) private rivalPlans;
    uint64 public constant TURN_TIMEOUT = 30 minutes;
    uint8 public constant CALL_COUNT = 6;
    uint8 public constant WINDOW_COUNT = 3;

    error InvalidOpponent();
    error UnknownRace();
    error WrongPhase();
    error NotOpponent();
    error NotPlayer();
    error DeadlinePassed();
    error StaleSector();
    error AlreadySubmitted();
    error MissingOrders();
    error InvalidResult();
    error NotExpired();

    event RaceAborted(uint256 indexed raceId, uint8 indexed sector, uint8 submitted);

    event SectorResolved(uint256 indexed raceId, uint8 indexed sector, bytes32 resultHandle);
    event SectorPublished(uint256 indexed raceId, uint8 indexed sector, uint8 leader, uint8 gapBucket, bool finished);

    event OrderSubmitted(uint256 indexed raceId, uint8 indexed sector, uint8 seat);

    event RaceCreated(uint256 indexed raceId, address indexed host, address indexed opponent);
    event RaceJoined(uint256 indexed raceId);

    function createRace(address opponent) external returns (uint256 raceId) {
        if (opponent == address(0) || opponent == msg.sender) revert InvalidOpponent();
        raceId = ++raceCount;
        Race storage r = races[raceId];
        r.host = msg.sender;
        r.opponent = opponent;
        r.deadline = uint64(block.timestamp) + TURN_TIMEOUT;
        emit RaceCreated(raceId, msg.sender, opponent);
    }

    /// @notice Locks an encrypted six-sector rival before the host submits any calls.
    function createSoloRace() external returns (uint256 raceId) {
        raceId = ++raceCount;
        Race storage r = races[raceId];
        r.host = msg.sender;
        r.phase = Phase.Active;
        r.deadline = uint64(block.timestamp) + TURN_TIMEOUT;
        _initSeats(raceId, r);
        // Correlated service schedules: style, variation, and final feint are sealed together.
        ebool[3][3] memory choices;
        for (uint8 i; i < 3; ++i) {
            euint8 draw = FHE.randEuint8(4);
            choices[i] = [FHE.eq(draw, 0), FHE.eq(draw, 1), FHE.eq(draw, 2)];
        }
        euint8[6] memory plan;
        // Shared openings leave multiple sealed styles plausible without coarsening feedback.
        plan[0] = FHE.select(choices[0][1], FHE.asEuint8(2), FHE.asEuint8(1));
        plan[1] = FHE.select(choices[0][1], FHE.asEuint8(0), FHE.asEuint8(2));
        plan[2] = _correlated(choices[0], choices[1], [
            [uint8(3), 1, 0, 0], [uint8(3), 4, 1, 3], [uint8(4), 4, 4, 2], [uint8(0), 1, 3, 0]]);
        plan[3] = _correlated(choices[0], choices[1], [
            [uint8(2), 2, 1, 0], [uint8(1), 1, 1, 2], [uint8(2), 0, 0, 0], [uint8(1), 0, 0, 2]]);
        plan[4] = _correlated(choices[0], choices[1], [
            [uint8(0), 0, 2, 1], [uint8(2), 2, 2, 1], [uint8(0), 0, 2, 1], [uint8(0), 2, 0, 1]]);
        plan[5] = _choose(choices[2], [uint8(0), 1, 3, 4]);
        for (uint8 i; i < CALL_COUNT; ++i) {
            rivalPlans[raceId][i] = plan[i];
            FHE.allowThis(plan[i]);
        }
        emit RaceCreated(raceId, msg.sender, address(0));
    }

    function _correlated(ebool[3] memory style, ebool[3] memory variation, uint8[4][4] memory values) private returns (euint8) {
        return FHE.select(style[0], _choose(variation, values[0]),
            FHE.select(style[1], _choose(variation, values[1]),
                FHE.select(style[2], _choose(variation, values[2]), _choose(variation, values[3]))));
    }

    function _choose(ebool[3] memory choice, uint8[4] memory values) private returns (euint8) {
        return FHE.select(choice[0], FHE.asEuint8(values[0]),
            FHE.select(choice[1], FHE.asEuint8(values[1]),
                FHE.select(choice[2], FHE.asEuint8(values[2]), FHE.asEuint8(values[3]))));
    }

    function joinRace(uint256 raceId) external {
        Race storage r = _race(raceId);
        if (r.phase != Phase.Lobby) revert WrongPhase();
        if (msg.sender != r.opponent) revert NotOpponent();
        if (block.timestamp >= r.deadline) revert DeadlinePassed();
        r.phase = Phase.Active;
        r.deadline = uint64(block.timestamp) + TURN_TIMEOUT;
        _initSeats(raceId, r);
        emit RaceJoined(raceId);
    }

    function _initSeats(uint256 raceId, Race storage r) private {
        for (uint8 i; i < 2; ++i) {
            Seat storage s = seats[raceId][i];
            s.tire = FHE.asEuint8(68);
            s.energy = FHE.asEuint8(66);
            s.total = FHE.asEuint16(0);
            _allowResources(s, i == 0 ? r.host : r.opponent);
            FHE.allowThis(s.total);
        }
    }

    /// @dev Both independent imports use one contract-and-sender-bound pair proof.
    /// No intermediate resource is wallet-decryptable and no intermediate result is public.
    function submitPlan(
        uint256 raceId, uint8 expectedWindow, externalEuint8 first, externalEuint8 second, bytes calldata inputProof
    ) external {
        Race storage r = _race(raceId);
        uint8 seat = _seat(r);
        if (r.phase != Phase.Active) revert WrongPhase();
        if (r.sector != expectedWindow) revert StaleSector();
        if (block.timestamp >= r.deadline) revert DeadlinePassed();
        uint8 bit = uint8(1 << seat);
        if (r.submitted & bit != 0) revert AlreadySubmitted();
        Seat storage s = seats[raceId][seat];
        s.order = FHE.fromExternal(first, inputProof);
        s.secondOrder = FHE.fromExternal(second, inputProof);
        FHE.allowThis(s.order);
        FHE.allowThis(s.secondOrder);
        r.submitted |= bit;
        emit OrderSubmitted(raceId, r.sector, seat);
        if (r.opponent == address(0)) {
            Seat storage rival = seats[raceId][1];
            rival.order = rivalPlans[raceId][r.sector * 2];
            rival.secondOrder = rivalPlans[raceId][r.sector * 2 + 1];
            r.submitted = 3;
        }
        if (r.submitted == 3) _resolveWindow(raceId, r);
    }

    function _resolveWindow(uint256 raceId, Race storage r) private {
        for (uint8 step; step < 2; ++step) {
            uint8 sector = r.sector * 2 + step;
            ebool hostCover;
            ebool opponentCover;
            if (sector % 3 == 2) {
                // Snapshot both predicates before either seat's reserves or order change.
                hostCover = _validCover(seats[raceId][0]);
                opponentCover = _validCover(seats[raceId][1]);
            }
            _apply(seats[raceId][0], sector, hostCover, opponentCover);
            _apply(seats[raceId][1], sector, opponentCover, hostCover);
            for (uint8 seat; seat < 2; ++seat) {
                Seat storage s = seats[raceId][seat];
                s.order = s.secondOrder;
                s.secondOrder = euint8.wrap(bytes32(0));
            }
        }
        // Grant wallets access only to the end-of-window reserves, never the intermediate step.
        _allowResources(seats[raceId][0], r.host);
        _allowResources(seats[raceId][1], r.opponent);
        FHE.allowThis(seats[raceId][0].total);
        FHE.allowThis(seats[raceId][1].total);
        euint16 a = seats[raceId][0].total;
        euint16 b = seats[raceId][1].total;
        ebool hostAhead = FHE.lt(a, b);
        euint8 leader = FHE.select(FHE.eq(a, b), FHE.asEuint8(0),
            FHE.select(hostAhead, FHE.asEuint8(1), FHE.asEuint8(2)));
        euint16 gap = FHE.select(hostAhead, FHE.sub(b, a), FHE.sub(a, b));
        euint8 bucket = FHE.select(FHE.ge(gap, 90), FHE.asEuint8(3),
            FHE.select(FHE.ge(gap, 40), FHE.asEuint8(2),
                FHE.select(FHE.gt(gap, 0), FHE.asEuint8(1), FHE.asEuint8(0))));
        euint8 result = FHE.add(leader, FHE.mul(bucket, 4));
        FHE.allowThis(result);
        FHE.makePubliclyDecryptable(result);
        r.resultHandle = FHE.toBytes32(result);
        r.phase = Phase.AwaitingReveal;
        // Once the result is publicly decryptable, anyone can relay its proof; no abort can erase it.
        r.deadline = 0;
        emit SectorResolved(raceId, r.sector, r.resultHandle);
    }

    /// @notice Relays a KMS proof; a caller-supplied score cannot become an official result.
    function publishResult(uint256 raceId, uint8 expectedWindow, uint8 result, bytes calldata decryptionProof) external {
        Race storage r = _race(raceId);
        if (r.phase != Phase.AwaitingReveal) revert WrongPhase();
        if (r.sector != expectedWindow) revert StaleSector();
        bytes32[] memory handles = new bytes32[](1);
        handles[0] = r.resultHandle;
        FHE.checkSignatures(handles, abi.encode(result), decryptionProof);
        uint8 leader = result % 4;
        uint8 bucket = result / 4;
        if (leader > 2 || bucket > 3 || ((leader == 0) != (bucket == 0))) revert InvalidResult();
        r.leader = leader;
        r.gapBucket = bucket;
        bool finished = r.sector == WINDOW_COUNT - 1;
        emit SectorPublished(raceId, r.sector, leader, bucket, finished);
        if (finished) {
            r.phase = Phase.Finished;
            r.deadline = 0;
        } else {
            ++r.sector;
            r.submitted = 0;
            r.resultHandle = bytes32(0);
            r.phase = Phase.Active;
            r.deadline = uint64(block.timestamp) + TURN_TIMEOUT;
        }
    }

    /// @notice Expired missing-input races terminate without a winner or plan decryption.
    function abortRace(uint256 raceId) external {
        Race storage r = _race(raceId);
        if (r.phase != Phase.Lobby && (r.phase != Phase.Active || r.submitted == 3)) revert WrongPhase();
        if (block.timestamp < r.deadline) revert NotExpired();
        r.phase = Phase.Aborted;
        r.deadline = 0;
        r.leader = 0;
        r.gapBucket = 0;
        r.resultHandle = bytes32(0);
        seats[raceId][0].order = euint8.wrap(bytes32(0));
        seats[raceId][1].order = euint8.wrap(bytes32(0));
        seats[raceId][0].secondOrder = euint8.wrap(bytes32(0));
        seats[raceId][1].secondOrder = euint8.wrap(bytes32(0));
        emit RaceAborted(raceId, r.sector, r.submitted);
    }

    function _validCover(Seat storage s) private returns (ebool) {
        return FHE.and(FHE.eq(s.order, 4), FHE.ge(s.energy, 18));
    }

    function _apply(Seat storage s, uint8 sector, ebool cover, ebool opponentCover) private {
        ebool pit = FHE.eq(s.order, 2);
        ebool push = FHE.and(FHE.eq(s.order, 1), FHE.ge(s.energy, 34));
        euint8 wear = FHE.select(push, FHE.asEuint8(29), FHE.asEuint8(8));
        euint8 nextTire = FHE.sub(s.tire, FHE.min(s.tire, wear));
        uint8 leg = sector % 3;
        uint8 recharge = leg == 0 ? 18 : (leg == 1 ? 32 : 24);
        euint8 nextEnergy = FHE.select(push, FHE.sub(s.energy, 34), FHE.min(FHE.add(s.energy, recharge), 100));
        // Tick arithmetic is 16-bit: a sector can exceed 255. Six sectors stay below 2400.
        euint16 penalty = FHE.add(FHE.asEuint16(FHE.sub(100, s.tire)),
            FHE.select(FHE.lt(s.tire, 35), FHE.asEuint16(36), FHE.asEuint16(0)));
        uint16 base = leg == 0 ? 210 : (leg == 1 ? 235 : 220);
        uint16 saving = leg == 0 ? 45 : (leg == 1 ? 30 : (sector == CALL_COUNT - 1 ? 54 : 40));
        euint16 normal = FHE.add(FHE.asEuint16(base), penalty);
        euint16 attackBase = normal;
        normal = FHE.select(push, FHE.sub(normal, saving), FHE.add(normal, 18));
        if (leg == 2) {
            ebool attack = FHE.and(FHE.eq(s.order, 3), FHE.ge(s.energy, 38));
            euint16 attackTicks = FHE.select(opponentCover, FHE.add(attackBase, 8),
                FHE.sub(attackBase, sector == CALL_COUNT - 1 ? 76 : 62));
            normal = FHE.select(attack, attackTicks, FHE.select(cover, FHE.add(attackBase, 10), normal));
            euint8 roleWear = FHE.select(attack, FHE.asEuint8(29), FHE.asEuint8(15));
            euint8 roleCost = FHE.select(attack, FHE.asEuint8(38), FHE.asEuint8(18));
            ebool role = FHE.or(attack, cover);
            nextTire = FHE.select(role, FHE.sub(s.tire, FHE.min(s.tire, roleWear)), nextTire);
            nextEnergy = FHE.select(role, FHE.sub(s.energy, roleCost), nextEnergy);
        }
        euint16 ticks = FHE.select(pit, FHE.asEuint16(base + 76), normal);
        s.total = FHE.add(s.total, ticks);
        s.tire = FHE.select(pit, FHE.asEuint8(100), nextTire);
        s.energy = FHE.select(pit, FHE.min(FHE.add(s.energy, 12), 100), nextEnergy);
        s.order = euint8.wrap(bytes32(0));
    }

    function getRace(uint256 raceId) external view returns (Race memory) { return _race(raceId); }

    function getOwnResources(uint256 raceId) external view returns (euint8 tire, euint8 energy) {
        Race storage r = _race(raceId);
        Seat storage s = seats[raceId][_seat(r)];
        return (s.tire, s.energy);
    }

    function _race(uint256 id) private view returns (Race storage r) {
        r = races[id];
        if (r.host == address(0)) revert UnknownRace();
    }

    function _seat(Race storage r) private view returns (uint8) {
        if (msg.sender == r.host) return 0;
        if (r.opponent != address(0) && msg.sender == r.opponent) return 1;
        revert NotPlayer();
    }

    function _allowResources(Seat storage s, address owner) private {
        FHE.allowThis(s.tire);
        FHE.allowThis(s.energy);
        if (owner != address(0)) {
            FHE.allow(s.tire, owner);
            FHE.allow(s.energy, owner);
        }
    }
}
