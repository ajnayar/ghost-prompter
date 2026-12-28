/**
 * Pure window geometry utilities for GhostPrompter.
 * Handles 8-direction resizing, 4-edge iOS-style hiding/docking,
 * edge sliding, multi-display clamping, and webcam-aligned placement.
 */

const MIN_WIDTH = 280;
const MIN_HEIGHT = 170;
const TAB_THICKNESS = 13;
const TAB_LENGTH = 144;
const EDGE_MARGIN = 12;

function clamp(value, min, max) {
  if (max < min) return min;
  return Math.max(min, Math.min(max, value));
}

/**
 * Compute new integer window bounds when dragging any of the 8 edges/corners.
 * Anchors opposite edges cleanly so resizing from top or left never drifts.
 */
function computeResizedBounds(startBounds, direction, dx, dy, limits = {}) {
  const minW = limits.minWidth ?? MIN_WIDTH;
  const minH = limits.minHeight ?? MIN_HEIGHT;
  const maxW = limits.maxWidth ?? Number.POSITIVE_INFINITY;
  const maxH = limits.maxHeight ?? Number.POSITIVE_INFINITY;

  let { x, y, width, height } = startBounds;
  const right = startBounds.x + startBounds.width;
  const bottom = startBounds.y + startBounds.height;

  if (direction.includes('e')) {
    width = clamp(startBounds.width + dx, minW, maxW);
  }
  if (direction.includes('s')) {
    height = clamp(startBounds.height + dy, minH, maxH);
  }
  if (direction.includes('w')) {
    const targetW = clamp(startBounds.width - dx, minW, maxW);
    x = right - targetW;
    width = targetW;
  }
  if (direction.includes('n')) {
    const targetH = clamp(startBounds.height - dy, minH, maxH);
    y = bottom - targetH;
    height = targetH;
  }

  return {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height),
  };
}

/**
 * Detect whether a dragged window (or cursor) should dock/hide behind an edge
 * of the active display's workArea.
 *
 * Returns 'left' | 'right' | 'top' | 'bottom' | null.
 */
function detectDockEdge(bounds, workArea, cursorPoint = null, options = {}) {
  const cursorEdgeThreshold = options.cursorEdgeThreshold ?? 10;
  const overhangThreshold = options.overhangThreshold ?? 48;

  const waLeft = workArea.x;
  const waTop = workArea.y;
  const waRight = workArea.x + workArea.width;
  const waBottom = workArea.y + workArea.height;

  const candidates = [];

  // Check overhang past each workArea edge
  const leftOverhang = waLeft - bounds.x;
  const rightOverhang = bounds.x + bounds.width - waRight;
  const topOverhang = waTop - bounds.y;
  const bottomOverhang = bounds.y + bounds.height - waBottom;

  if (leftOverhang >= overhangThreshold) candidates.push({ edge: 'left', score: leftOverhang });
  if (rightOverhang >= overhangThreshold) candidates.push({ edge: 'right', score: rightOverhang });
  if (topOverhang >= overhangThreshold) candidates.push({ edge: 'top', score: topOverhang });
  if (bottomOverhang >= overhangThreshold) candidates.push({ edge: 'bottom', score: bottomOverhang });

  // Also check if cursor is pushed right up against a display boundary
  if (cursorPoint) {
    const distLeft = cursorPoint.x - waLeft;
    const distRight = waRight - cursorPoint.x;
    const distTop = cursorPoint.y - waTop;
    const distBottom = waBottom - cursorPoint.y;

    if (distLeft <= cursorEdgeThreshold) candidates.push({ edge: 'left', score: 1000 - distLeft });
    if (distRight <= cursorEdgeThreshold) candidates.push({ edge: 'right', score: 1000 - distRight });
    if (distTop <= cursorEdgeThreshold) candidates.push({ edge: 'top', score: 1000 - distTop });
    if (distBottom <= cursorEdgeThreshold) candidates.push({ edge: 'bottom', score: 1000 - distBottom });
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0].edge;
}

/**
 * Find whichever edge of workArea is closest to the center of the window.
 * Used for keyboard shortcut "hide to nearest edge".
 */
function findNearestEdge(bounds, workArea) {
  const cx = bounds.x + bounds.width / 2;
  const cy = bounds.y + bounds.height / 2;

  const distances = [
    { edge: 'left', dist: Math.abs(cx - workArea.x) },
    { edge: 'right', dist: Math.abs(workArea.x + workArea.width - cx) },
    { edge: 'top', dist: Math.abs(cy - workArea.y) },
    { edge: 'bottom', dist: Math.abs(workArea.y + workArea.height - cy) },
  ];
  distances.sort((a, b) => a.dist - b.dist);
  return distances[0].edge;
}

/**
 * Compute the slim chevron-tab window bounds flush against the given edge.
 */
function computeDockedBounds(bounds, edge, workArea, tabThickness = TAB_THICKNESS, tabLength = TAB_LENGTH) {
  const cx = bounds.x + bounds.width / 2;
  const cy = bounds.y + bounds.height / 2;

  if (edge === 'left') {
    const y = clamp(
      Math.round(cy - tabLength / 2),
      workArea.y + EDGE_MARGIN,
      workArea.y + workArea.height - tabLength - EDGE_MARGIN
    );
    return { x: workArea.x, y, width: tabThickness, height: tabLength };
  }
  if (edge === 'right') {
    const y = clamp(
      Math.round(cy - tabLength / 2),
      workArea.y + EDGE_MARGIN,
      workArea.y + workArea.height - tabLength - EDGE_MARGIN
    );
    return {
      x: workArea.x + workArea.width - tabThickness,
      y,
      width: tabThickness,
      height: tabLength,
    };
  }
  if (edge === 'top') {
    const x = clamp(
      Math.round(cx - tabLength / 2),
      workArea.x + EDGE_MARGIN,
      workArea.x + workArea.width - tabLength - EDGE_MARGIN
    );
    return { x, y: workArea.y, width: tabLength, height: tabThickness };
  }
  // bottom
  const x = clamp(
    Math.round(cx - tabLength / 2),
    workArea.x + EDGE_MARGIN,
    workArea.x + workArea.width - tabLength - EDGE_MARGIN
  );
  return {
    x,
    y: workArea.y + workArea.height - tabThickness,
    width: tabLength,
    height: tabThickness,
  };
}

/**
 * Slide the collapsed chevron tab along its docked edge (just like iOS PiP tab).
 */
function computeDockedSlideBounds(startDockedBounds, edge, dx, dy, workArea) {
  if (edge === 'left' || edge === 'right') {
    const y = clamp(
      Math.round(startDockedBounds.y + dy),
      workArea.y + EDGE_MARGIN,
      workArea.y + workArea.height - startDockedBounds.height - EDGE_MARGIN
    );
    return { ...startDockedBounds, y };
  }
  const x = clamp(
    Math.round(startDockedBounds.x + dx),
    workArea.x + EDGE_MARGIN,
    workArea.x + workArea.width - startDockedBounds.width - EDGE_MARGIN
  );
  return { ...startDockedBounds, x };
}

/**
 * Compute restored window bounds when popping back out from a hidden edge.
 * Honors any repositioning of the chevron tab along the edge while keeping the
 * restored window fully inside the display's workArea.
 */
function computeRestoredBounds(savedBounds, dockedBounds, edge, workArea) {
  const width = clamp(savedBounds.width, MIN_WIDTH, workArea.width - EDGE_MARGIN * 2);
  const height = clamp(savedBounds.height, MIN_HEIGHT, workArea.height - EDGE_MARGIN * 2);

  let x = savedBounds.x;
  let y = savedBounds.y;

  if (dockedBounds && (edge === 'left' || edge === 'right')) {
    const tabCenterY = dockedBounds.y + dockedBounds.height / 2;
    y = Math.round(tabCenterY - height / 2);
    x = edge === 'left'
      ? workArea.x + EDGE_MARGIN
      : workArea.x + workArea.width - width - EDGE_MARGIN;
  } else if (dockedBounds && (edge === 'top' || edge === 'bottom')) {
    const tabCenterX = dockedBounds.x + dockedBounds.width / 2;
    x = Math.round(tabCenterX - width / 2);
    y = edge === 'top'
      ? workArea.y + EDGE_MARGIN
      : workArea.y + workArea.height - height - EDGE_MARGIN;
  }

  return clampBoundsToWorkArea({ x, y, width, height }, workArea);
}

/**
 * Clamp window bounds so it fits comfortably within workArea.
 */
function clampBoundsToWorkArea(bounds, workArea, margin = EDGE_MARGIN) {
  const width = clamp(Math.round(bounds.width), MIN_WIDTH, Math.max(MIN_WIDTH, workArea.width - margin * 2));
  const height = clamp(Math.round(bounds.height), MIN_HEIGHT, Math.max(MIN_HEIGHT, workArea.height - margin * 2));
  const x = clamp(Math.round(bounds.x), workArea.x + margin, workArea.x + workArea.width - width - margin);
  const y = clamp(Math.round(bounds.y), workArea.y + margin, workArea.y + workArea.height - height - margin);
  return { x, y, width, height };
}

/**
 * Position the teleprompter top-center on the chosen display (directly under webcam).
 */
function computeWebcamSnapBounds(currentBounds, workArea) {
  const width = clamp(currentBounds.width, MIN_WIDTH, Math.min(760, workArea.width - EDGE_MARGIN * 2));
  const height = clamp(currentBounds.height, MIN_HEIGHT, workArea.height - EDGE_MARGIN * 2);
  const x = Math.round(workArea.x + (workArea.width - width) / 2);
  const y = Math.round(workArea.y + 8);
  return { x, y, width, height };
}

/**
 * Compute expanded window bounds when unhiding from an edge while keeping
 * the chevron toggle tab anchored at the EXACT same screen coordinates.
 * Returns { bounds, shellBounds, tabOffset }.
 */
function computeAnchoredExpandedBounds(
  savedShellBounds,
  dockedBounds,
  edge,
  workArea,
  tabThickness = TAB_THICKNESS
) {
  if (edge === 'left' || edge === 'right') {
    const shellW = clamp(
      Math.round(savedShellBounds.width),
      MIN_WIDTH,
      Math.max(MIN_WIDTH, workArea.width - tabThickness - EDGE_MARGIN)
    );
    const shellH = clamp(
      Math.round(savedShellBounds.height),
      MIN_HEIGHT,
      Math.max(MIN_HEIGHT, workArea.height - EDGE_MARGIN * 2)
    );
    const totalW = shellW + tabThickness;
    const tabCenterY = dockedBounds.y + dockedBounds.height / 2;
    const y = clamp(
      Math.round(tabCenterY - shellH / 2),
      workArea.y + EDGE_MARGIN,
      workArea.y + workArea.height - shellH - EDGE_MARGIN
    );
    const x = edge === 'left'
      ? workArea.x
      : workArea.x + workArea.width - totalW;
    const tabOffset = clamp(
      Math.round(dockedBounds.y - y),
      0,
      Math.max(0, shellH - dockedBounds.height)
    );
    return {
      bounds: { x, y, width: totalW, height: shellH },
      shellSize: { width: shellW, height: shellH },
      tabOffset,
    };
  }

  // top or bottom
  const shellW = clamp(
    Math.round(savedShellBounds.width),
    MIN_WIDTH,
    Math.max(MIN_WIDTH, workArea.width - EDGE_MARGIN * 2)
  );
  const shellH = clamp(
    Math.round(savedShellBounds.height),
    MIN_HEIGHT,
    Math.max(MIN_HEIGHT, workArea.height - tabThickness - EDGE_MARGIN)
  );
  const totalH = shellH + tabThickness;
  const tabCenterX = dockedBounds.x + dockedBounds.width / 2;
  const x = clamp(
    Math.round(tabCenterX - shellW / 2),
    workArea.x + EDGE_MARGIN,
    workArea.x + workArea.width - shellW - EDGE_MARGIN
  );
  const y = edge === 'top'
    ? workArea.y
    : workArea.y + workArea.height - totalH;
  const tabOffset = clamp(
    Math.round(dockedBounds.x - x),
    0,
    Math.max(0, shellW - dockedBounds.width)
  );
  return {
    bounds: { x, y, width: shellW, height: totalH },
    shellSize: { width: shellW, height: shellH },
    tabOffset,
  };
}

/**
 * Compute collapsed chevron-tab bounds directly from an expanded anchored window
 * so clicking the arrow to re-hide keeps the chevron in the exact same position.
 */
function computeDockedBoundsFromAnchored(
  expandedBounds,
  tabOffset,
  edge,
  workArea,
  tabThickness = TAB_THICKNESS,
  tabLength = TAB_LENGTH
) {
  if (edge === 'left') {
    const y = clamp(
      Math.round(expandedBounds.y + tabOffset),
      workArea.y + EDGE_MARGIN,
      workArea.y + workArea.height - tabLength - EDGE_MARGIN
    );
    return { x: workArea.x, y, width: tabThickness, height: tabLength };
  }
  if (edge === 'right') {
    const y = clamp(
      Math.round(expandedBounds.y + tabOffset),
      workArea.y + EDGE_MARGIN,
      workArea.y + workArea.height - tabLength - EDGE_MARGIN
    );
    return {
      x: workArea.x + workArea.width - tabThickness,
      y,
      width: tabThickness,
      height: tabLength,
    };
  }
  if (edge === 'top') {
    const x = clamp(
      Math.round(expandedBounds.x + tabOffset),
      workArea.x + EDGE_MARGIN,
      workArea.x + workArea.width - tabLength - EDGE_MARGIN
    );
    return { x, y: workArea.y, width: tabLength, height: tabThickness };
  }
  const x = clamp(
    Math.round(expandedBounds.x + tabOffset),
    workArea.x + EDGE_MARGIN,
    workArea.x + workArea.width - tabLength - EDGE_MARGIN
  );
  return {
    x,
    y: workArea.y + workArea.height - tabThickness,
    width: tabLength,
    height: tabThickness,
  };
}

module.exports = {
  MIN_WIDTH,
  MIN_HEIGHT,
  TAB_THICKNESS,
  TAB_LENGTH,
  EDGE_MARGIN,
  clamp,
  computeResizedBounds,
  detectDockEdge,
  findNearestEdge,
  computeDockedBounds,
  computeDockedSlideBounds,
  computeRestoredBounds,
  computeAnchoredExpandedBounds,
  computeDockedBoundsFromAnchored,
  clampBoundsToWorkArea,
  computeWebcamSnapBounds,
};
