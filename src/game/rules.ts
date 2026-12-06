import { getBallGroup } from './physics';
import type { AIDifficulty, Ball, GameMode, MatchState, PlayerState, ShotRecord } from './types';

export function createInitialMatchState(
  mode: GameMode,
  difficulty: AIDifficulty
): MatchState {
  const p1: PlayerState = {
    id: 0,
    name: mode === 'solo' ? 'Practice' : 'Player 1',
    isAI: false,
    group: null,
    shotsTaken: 0,
    ballsPocketed: 0,
    fouls: 0,
    currentStreak: 0,
    bestStreak: 0,
    hintsRemaining: 2,
  };

  const p2: PlayerState = {
    id: 1,
    name:
      mode === 'ai'
        ? difficulty === 'novice'
          ? 'Ulric AI · Novice'
          : difficulty === 'club'
            ? 'Ulric AI · Club'
            : 'Ulric AI · Master'
        : mode === 'local'
          ? 'Player 2'
          : 'Solo Rack',
    isAI: mode === 'ai',
    group: null,
    shotsTaken: 0,
    ballsPocketed: 0,
    fouls: 0,
    currentStreak: 0,
    bestStreak: 0,
    hintsRemaining: 2,
  };

  return {
    mode,
    difficulty,
    players: [p1, p2],
    activePlayer: 0,
    isBreakShot: true,
    phase: 'aiming',
    ballInHandBehindLine: true,
    calledEightPocketId: null,
    hintActiveForShot: false,
    winner: null,
    winReason: null,
    lastCallout: mode === 'solo' ? 'Break the rack to begin' : 'Player 1 to break',
    turnCount: 1,
  };
}

export function countRemainingInGroup(balls: Ball[], group: 'solid' | 'stripe'): number {
  return balls.filter((b) => !b.pocketed && b.group === group).length;
}

export function getRemainingBallIds(balls: Ball[], group: 'solid' | 'stripe'): number[] {
  return balls
    .filter((b) => !b.pocketed && b.group === group)
    .map((b) => b.id)
    .sort((a, b) => a - b);
}

export function isPlayerOnEightBall(balls: Ball[], playerGroup: 'solid' | 'stripe' | null): boolean {
  if (!playerGroup) return false;
  return countRemainingInGroup(balls, playerGroup) === 0;
}

/** True when the active competitive player is legally shooting at the 8-ball and must call a pocket */
export function isActivePlayerOnEightBall(balls: Ball[], match: MatchState): boolean {
  if (match.mode === 'solo' || match.isBreakShot) return false;
  const active = match.players[match.activePlayer];
  return isPlayerOnEightBall(balls, active.group);
}

export function getPocketShortLabel(pocketId: string, isPortrait: boolean): string {
  if (isPortrait) {
    switch (pocketId) {
      case 'tr': return 'Top-Left Corner';
      case 'br': return 'Top-Right Corner';
      case 'tm': return 'Left Side';
      case 'bm': return 'Right Side';
      case 'tl': return 'Bottom-Left Corner';
      case 'bl': return 'Bottom-Right Corner';
      default: return 'Called Pocket';
    }
  }
  switch (pocketId) {
    case 'tl': return 'Top-Left Corner';
    case 'tm': return 'Top Side';
    case 'tr': return 'Top-Right Corner';
    case 'bl': return 'Bottom-Left Corner';
    case 'bm': return 'Bottom Side';
    case 'br': return 'Bottom-Right Corner';
    default: return 'Called Pocket';
  }
}

/** Determine whether hitting `ballId` first is legal for the active player */
export function isLegalFirstHit(
  balls: Ball[],
  match: MatchState,
  ballId: number
): boolean {
  if (match.mode === 'solo') return ballId !== 0;
  if (match.isBreakShot) return ballId !== 0;

  const active = match.players[match.activePlayer];
  const group = getBallGroup(ballId);
  if (group === 'cue') return false;

  if (active.group === null) {
    // Open table: any solid or stripe is legal; 8-ball is NOT a legal first hit on open table
    return group === 'solid' || group === 'stripe';
  }

  const onEight = isPlayerOnEightBall(balls, active.group);
  if (onEight) {
    return group === 'eight';
  }

  return group === active.group;
}

export function getLegalTargetIds(balls: Ball[], match: MatchState): number[] {
  return balls
    .filter((b) => !b.pocketed && b.id !== 0 && isLegalFirstHit(balls, match, b.id))
    .map((b) => b.id);
}

/**
 * Evaluate a completed shot under regulation 8-ball rules.
 * Returns updated MatchState (immutable) and whether cue ball must be respotted.
 */
export function evaluateShot(
  prevMatch: MatchState,
  ballsAfterShot: Ball[],
  record: ShotRecord
): { nextMatch: MatchState; respotCueBall: boolean } {
  const players: [PlayerState, PlayerState] = [
    { ...prevMatch.players[0] },
    { ...prevMatch.players[1] },
  ];

  const shooterIdx = prevMatch.activePlayer;
  const oppIdx: 0 | 1 = shooterIdx === 0 ? 1 : 0;
  const shooter = players[shooterIdx];
  const opp = players[oppIdx];

  shooter.shotsTaken += 1;

  const pocketedSolids = record.pocketedBallIds.filter((id) => getBallGroup(id) === 'solid');
  const pocketedStripes = record.pocketedBallIds.filter((id) => getBallGroup(id) === 'stripe');
  const pocketedEight = record.pocketedBallIds.includes(8);
  const totalObjectPocketed = record.pocketedBallIds.length;

  // --- SOLO PRACTICE MODE ---
  if (prevMatch.mode === 'solo') {
    const remainingObjects = ballsAfterShot.filter((b) => !b.pocketed && b.id !== 0).length;
    if (record.cueScratched) {
      shooter.fouls += 1;
      shooter.currentStreak = 0;
    } else if (totalObjectPocketed > 0) {
      shooter.ballsPocketed += totalObjectPocketed;
      shooter.currentStreak += totalObjectPocketed;
      shooter.bestStreak = Math.max(shooter.bestStreak, shooter.currentStreak);
    } else {
      shooter.currentStreak = 0;
    }

    if (remainingObjects === 0) {
      return {
        nextMatch: {
          ...prevMatch,
          players,
          isBreakShot: false,
          hintActiveForShot: false,
          phase: 'game_over',
          winner: 0,
          winReason: `Table cleared in ${shooter.shotsTaken} shots`,
          lastCallout: 'Rack cleared!',
          turnCount: prevMatch.turnCount + 1,
        },
        respotCueBall: record.cueScratched,
      };
    }

    return {
      nextMatch: {
        ...prevMatch,
        players,
        isBreakShot: false,
        hintActiveForShot: false,
        phase: record.cueScratched ? 'ball_in_hand' : 'aiming',
        ballInHandBehindLine: false,
        lastCallout: record.cueScratched
          ? 'Scratch — place cue ball anywhere'
          : totalObjectPocketed > 0
            ? `Pocketed ${totalObjectPocketed} · ${remainingObjects} left`
            : `${remainingObjects} balls remaining`,
        turnCount: prevMatch.turnCount + 1,
      },
      respotCueBall: record.cueScratched,
    };
  }

  // --- COMPETITIVE 8-BALL RULES (AI & LOCAL 2P) ---
  // Note: Check whether shooter was legally on the 8-ball BEFORE this shot's pocketing
  const shooterRemainingBeforeEight =
    shooter.group !== null
      ? countRemainingInGroup(ballsAfterShot, shooter.group) +
        (shooter.group === 'solid' ? pocketedSolids.length : pocketedStripes.length)
      : 7;
  const wasOnEightBeforeShot = shooter.group !== null && shooterRemainingBeforeEight === 0;

  // Determine fouls
  let foulReason: string | null = null;
  if (record.cueScratched) {
    foulReason = 'Scratch (cue ball pocketed)';
  } else if (record.firstContactBallId === null) {
    foulReason = 'No ball struck';
  } else if (!prevMatch.isBreakShot) {
    const firstGroup = getBallGroup(record.firstContactBallId);
    if (shooter.group === null) {
      if (firstGroup === 'eight') {
        foulReason = 'Hit 8-ball on an open table';
      }
    } else if (wasOnEightBeforeShot) {
      if (firstGroup !== 'eight') {
        foulReason = 'Must strike the 8-ball first';
      }
    } else if (firstGroup !== shooter.group) {
      foulReason = `Wrong group struck (need ${shooter.group === 'solid' ? 'Solids' : 'Stripes'})`;
    }
  }

  // No rail after contact foul (unless a ball was pocketed)
  if (!foulReason && totalObjectPocketed === 0) {
    if (prevMatch.isBreakShot) {
      if (record.totalRailContacts < 4) {
        foulReason = 'Weak break (fewer than 4 rails)';
      }
    } else if (record.railContactsAfterFirstHit === 0) {
      foulReason = 'No cushion contact after hit';
    }
  }

  // Handle 8-ball pocketed
  if (pocketedEight) {
    if (prevMatch.isBreakShot) {
      // 8-ball on the break: win if no scratch, loss if scratch!
      const winnerIdx = record.cueScratched ? oppIdx : shooterIdx;
      return {
        nextMatch: {
          ...prevMatch,
          players,
          isBreakShot: false,
          hintActiveForShot: false,
          phase: 'game_over',
          winner: winnerIdx,
          winReason: record.cueScratched
            ? `${shooter.name} scratched while pocketing the 8-ball on the break`
            : `${shooter.name} pocketed the 8-ball on the break!`,
          lastCallout: record.cueScratched ? 'Scratch on 8-ball break' : '8-ball on the break!',
          turnCount: prevMatch.turnCount + 1,
        },
        respotCueBall: record.cueScratched,
      };
    }

    if (wasOnEightBeforeShot && !foulReason) {
      const eightDrop = record.pocketedDetails.find((d) => d.ballId === 8);
      const calledPocket = prevMatch.calledEightPocketId;
      const pocketMatched =
        calledPocket === null || !eightDrop || eightDrop.pocketId === calledPocket;

      if (pocketMatched) {
        shooter.ballsPocketed += 1;
        shooter.currentStreak += 1;
        shooter.bestStreak = Math.max(shooter.bestStreak, shooter.currentStreak);
        return {
          nextMatch: {
            ...prevMatch,
            players,
            isBreakShot: false,
          hintActiveForShot: false,
            calledEightPocketId: null,
            phase: 'game_over',
            winner: shooterIdx,
            winReason: calledPocket
              ? `${shooter.name} sank the 8-ball in the called pocket`
              : `${shooter.name} legally pocketed the 8-ball`,
            lastCallout: `${shooter.name} wins!`,
            turnCount: prevMatch.turnCount + 1,
          },
          respotCueBall: false,
        };
      }

      // 8-ball dropped into an uncalled pocket => immediate loss!
      shooter.fouls += 1;
      shooter.currentStreak = 0;
      return {
        nextMatch: {
          ...prevMatch,
          players,
          isBreakShot: false,
          hintActiveForShot: false,
          calledEightPocketId: null,
          phase: 'game_over',
          winner: oppIdx,
          winReason: `${shooter.name} sank the 8-ball in the wrong pocket`,
          lastCallout: `${opp.name} wins · Wrong 8-ball pocket`,
          turnCount: prevMatch.turnCount + 1,
        },
        respotCueBall: false,
      };
    } else {
      // Early 8-ball or scratch/foul while pocketing 8-ball => immediate loss
      shooter.fouls += 1;
      shooter.currentStreak = 0;
      const reason = !wasOnEightBeforeShot
        ? `${shooter.name} pocketed the 8-ball early`
        : record.cueScratched
          ? `${shooter.name} scratched while pocketing the 8-ball`
          : `${shooter.name} committed a foul (${foulReason}) on the 8-ball`;
      return {
        nextMatch: {
          ...prevMatch,
          players,
          isBreakShot: false,
          hintActiveForShot: false,
          calledEightPocketId: null,
          phase: 'game_over',
          winner: oppIdx,
          winReason: reason,
          lastCallout: `${opp.name} wins by 8-ball foul`,
          turnCount: prevMatch.turnCount + 1,
        },
        respotCueBall: record.cueScratched,
      };
    }
  }

  // Handle standard foul (no 8-ball pocketed — including scratch while shooting at 8-ball!)
  if (foulReason) {
    shooter.fouls += 1;
    shooter.currentStreak = 0;
    const behindLine = prevMatch.isBreakShot && record.cueScratched;
    const scratchTag = record.cueScratched
      ? prevMatch.isBreakShot
        ? 'Scratch on break'
        : wasOnEightBeforeShot
          ? 'Scratch on 8-ball'
          : 'Scratch'
      : `Foul: ${foulReason}`;
    return {
      nextMatch: {
        ...prevMatch,
        players,
        activePlayer: oppIdx,
        isBreakShot: false,
        hintActiveForShot: false,
        calledEightPocketId: null,
        phase: opp.isAI ? 'ai_thinking' : 'ball_in_hand',
        ballInHandBehindLine: behindLine,
        lastCallout: behindLine
          ? `${scratchTag} · ${opp.name} behind kitchen`
          : `${scratchTag} · ${opp.name} ball in hand`,
        turnCount: prevMatch.turnCount + 1,
      },
      respotCueBall: record.cueScratched,
    };
  }

  // Legal shot! Handle group assignment if table is currently open (and not break shot)
  let assignedGroupMsg: string | null = null;
  let pocketedOwnGroup = false;

  if (prevMatch.isBreakShot) {
    // Table stays open after break; any pocketed ball lets breaker continue
    if (totalObjectPocketed > 0) {
      pocketedOwnGroup = true;
      shooter.ballsPocketed += totalObjectPocketed;
      shooter.currentStreak += totalObjectPocketed;
      shooter.bestStreak = Math.max(shooter.bestStreak, shooter.currentStreak);
    }
  } else if (shooter.group === null) {
    // Open table after break
    if (pocketedSolids.length > 0 && pocketedStripes.length === 0) {
      shooter.group = 'solid';
      opp.group = 'stripe';
      pocketedOwnGroup = true;
      assignedGroupMsg = `${shooter.name} takes Solids (1–7)`;
    } else if (pocketedStripes.length > 0 && pocketedSolids.length === 0) {
      shooter.group = 'stripe';
      opp.group = 'solid';
      pocketedOwnGroup = true;
      assignedGroupMsg = `${shooter.name} takes Stripes (9–15)`;
    } else if (pocketedSolids.length > 0 && pocketedStripes.length > 0) {
      // Pocketed both on open table: assign whichever had more (or solid on tie)
      const chosen = pocketedSolids.length >= pocketedStripes.length ? 'solid' : 'stripe';
      shooter.group = chosen;
      opp.group = chosen === 'solid' ? 'stripe' : 'solid';
      pocketedOwnGroup = true;
      assignedGroupMsg = `${shooter.name} takes ${chosen === 'solid' ? 'Solids (1–7)' : 'Stripes (9–15)'}`;
    }

    if (pocketedOwnGroup) {
      shooter.ballsPocketed += totalObjectPocketed;
      shooter.currentStreak += totalObjectPocketed;
      shooter.bestStreak = Math.max(shooter.bestStreak, shooter.currentStreak);
    }
  } else {
    // Groups already assigned
    const ownCount = shooter.group === 'solid' ? pocketedSolids.length : pocketedStripes.length;
    if (ownCount > 0) {
      pocketedOwnGroup = true;
      shooter.ballsPocketed += ownCount;
      shooter.currentStreak += ownCount;
      shooter.bestStreak = Math.max(shooter.bestStreak, shooter.currentStreak);
    }
  }

  if (pocketedOwnGroup) {
    const onEightNow = isPlayerOnEightBall(ballsAfterShot, shooter.group);
    return {
      nextMatch: {
        ...prevMatch,
        players,
        activePlayer: shooterIdx,
        isBreakShot: false,
        hintActiveForShot: false,
        calledEightPocketId: null,
        phase: shooter.isAI ? 'ai_thinking' : 'aiming',
        ballInHandBehindLine: false,
        lastCallout:
          assignedGroupMsg ??
          (onEightNow
            ? `${shooter.name} on 8-ball · Call a pocket`
            : `${shooter.name} continues (${shooter.currentStreak} run)`),
        turnCount: prevMatch.turnCount + 1,
      },
      respotCueBall: false,
    };
  }

  // Turn passes cleanly to opponent
  shooter.currentStreak = 0;
  const oppOnEight = isPlayerOnEightBall(ballsAfterShot, opp.group);
  return {
    nextMatch: {
      ...prevMatch,
      players,
      activePlayer: oppIdx,
      isBreakShot: false,
      hintActiveForShot: false,
      calledEightPocketId: null,
      phase: opp.isAI ? 'ai_thinking' : 'aiming',
      ballInHandBehindLine: false,
      lastCallout: oppOnEight
        ? `${opp.name} on 8-ball · Call a pocket`
        : `${opp.name}'s turn`,
      turnCount: prevMatch.turnCount + 1,
    },
    respotCueBall: false,
  };
}
