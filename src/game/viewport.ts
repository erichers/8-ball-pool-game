import { TABLE_HEIGHT, TABLE_WIDTH } from './constants';
import type { Vec2 } from './types';

export const RAIL_THICKNESS = 62;
export const LOGICAL_WIDTH = TABLE_WIDTH + RAIL_THICKNESS * 2;
export const LOGICAL_HEIGHT = TABLE_HEIGHT + RAIL_THICKNESS * 2;

export interface TableTransform {
  isPortrait: boolean;
  scale: number;
  centerX: number;
  centerY: number;
  drawWidth: number;
  drawHeight: number;
}

/**
 * Compute optimal framing transform for the billiard table inside any canvas viewport.
 * Automatically switches to a -90deg vertical (portrait) layout when viewport height exceeds width,
 * so the table fills mobile phone screens edge-to-edge with the cue at the bottom and rack at the top.
 */
export function computeTableTransform(
  canvasWidth: number,
  canvasHeight: number
): TableTransform {
  const isPortrait = canvasHeight > canvasWidth * 1.05;
  const padX = isPortrait ? 6 : 16;
  const padY = isPortrait ? 6 : 12;

  const availW = Math.max(100, canvasWidth - padX * 2);
  const availH = Math.max(100, canvasHeight - padY * 2);

  const boundW = isPortrait ? LOGICAL_HEIGHT : LOGICAL_WIDTH;
  const boundH = isPortrait ? LOGICAL_WIDTH : LOGICAL_HEIGHT;

  const scale = Math.min(availW / boundW, availH / boundH);
  const drawWidth = boundW * scale;
  const drawHeight = boundH * scale;

  return {
    isPortrait,
    scale,
    centerX: canvasWidth * 0.5,
    centerY: canvasHeight * 0.5,
    drawWidth,
    drawHeight,
  };
}

/** Convert table playing-surface coordinates (0..1000, 0..500) to canvas CSS pixels */
export function tableToScreen(pt: Vec2, t: TableTransform): Vec2 {
  const lx = pt.x + RAIL_THICKNESS - LOGICAL_WIDTH * 0.5;
  const ly = pt.y + RAIL_THICKNESS - LOGICAL_HEIGHT * 0.5;

  if (t.isPortrait) {
    // -90 deg rotation: (x', y') = (y, -x)
    return {
      x: t.centerX + ly * t.scale,
      y: t.centerY - lx * t.scale,
    };
  }

  return {
    x: t.centerX + lx * t.scale,
    y: t.centerY + ly * t.scale,
  };
}

/** Convert canvas CSS pixel coordinates to table playing-surface coordinates (0..1000, 0..500) */
export function screenToTable(pt: Vec2, t: TableTransform): Vec2 {
  const dx = (pt.x - t.centerX) / t.scale;
  const dy = (pt.y - t.centerY) / t.scale;

  let lx: number;
  let ly: number;
  if (t.isPortrait) {
    // Inverse of -90 deg rotation (+90 deg): (x, y) = (-y', x')
    lx = -dy;
    ly = dx;
  } else {
    lx = dx;
    ly = dy;
  }

  return {
    x: lx + LOGICAL_WIDTH * 0.5 - RAIL_THICKNESS,
    y: ly + LOGICAL_HEIGHT * 0.5 - RAIL_THICKNESS,
  };
}
