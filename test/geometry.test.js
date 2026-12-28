const test = require('node:test');
const assert = require('node:assert/strict');
const {
  MIN_WIDTH,
  MIN_HEIGHT,
  TAB_THICKNESS,
  TAB_LENGTH,
  computeResizedBounds,
  detectDockEdge,
  findNearestEdge,
  computeDockedBounds,
  computeDockedSlideBounds,
  computeRestoredBounds,
  computeAnchoredExpandedBounds,
  computeDockedBoundsFromAnchored,
  computeWebcamSnapBounds,
} = require('../lib/geometry');

const WORK_AREA = { x: 0, y: 25, width: 1440, height: 875 };

test('8-way resize grows and shrinks from every edge while anchoring opposite edges', () => {
  const start = { x: 400, y: 200, width: 500, height: 300 };

  // East & South
  assert.deepEqual(computeResizedBounds(start, 'e', 80, 0), { x: 400, y: 200, width: 580, height: 300 });
  assert.deepEqual(computeResizedBounds(start, 's', 0, 50), { x: 400, y: 200, width: 500, height: 350 });

  // West anchors right edge at 900
  const west = computeResizedBounds(start, 'w', 100, 0);
  assert.deepEqual(west, { x: 500, y: 200, width: 400, height: 300 });
  assert.equal(west.x + west.width, start.x + start.width);

  // North anchors bottom edge at 500
  const north = computeResizedBounds(start, 'n', 0, -60);
  assert.deepEqual(north, { x: 400, y: 140, width: 500, height: 360 });
  assert.equal(north.y + north.height, start.y + start.height);

  // All 4 corners
  assert.deepEqual(computeResizedBounds(start, 'nw', -40, -30), { x: 360, y: 170, width: 540, height: 330 });
  assert.deepEqual(computeResizedBounds(start, 'ne', 40, -30), { x: 400, y: 170, width: 540, height: 330 });
  assert.deepEqual(computeResizedBounds(start, 'sw', -40, 30), { x: 360, y: 200, width: 540, height: 330 });
  assert.deepEqual(computeResizedBounds(start, 'se', 40, 30), { x: 400, y: 200, width: 540, height: 330 });
});

test('West and North resizing clamps to minimum size without shifting opposite edge', () => {
  const start = { x: 400, y: 200, width: 320, height: 200 };
  const clampedW = computeResizedBounds(start, 'w', 500, 0);
  assert.equal(clampedW.width, MIN_WIDTH);
  assert.equal(clampedW.x + clampedW.width, start.x + start.width);

  const clampedN = computeResizedBounds(start, 'n', 0, 500);
  assert.equal(clampedN.height, MIN_HEIGHT);
  assert.equal(clampedN.y + clampedN.height, start.y + start.height);
});

test('detectDockEdge detects all 4 edges via window overhang or cursor proximity', () => {
  const base = { x: 400, y: 300, width: 500, height: 260 };
  assert.equal(detectDockEdge(base, WORK_AREA, { x: 650, y: 315 }), null);

  assert.equal(detectDockEdge({ ...base, x: -70 }, WORK_AREA), 'left');
  assert.equal(detectDockEdge({ ...base, x: 1020 }, WORK_AREA), 'right');
  assert.equal(detectDockEdge({ ...base, y: -40 }, WORK_AREA), 'top');
  assert.equal(detectDockEdge({ ...base, y: 720 }, WORK_AREA), 'bottom');

  // Cursor touching right edge triggers right dock even if window hasn't overhung yet
  assert.equal(detectDockEdge(base, WORK_AREA, { x: 1435, y: 320 }), 'right');
  assert.equal(detectDockEdge(base, WORK_AREA, { x: 4, y: 320 }), 'left');
  assert.equal(detectDockEdge(base, WORK_AREA, { x: 700, y: 28 }), 'top');
  assert.equal(detectDockEdge(base, WORK_AREA, { x: 700, y: 897 }), 'bottom');
});

test('computeDockedBounds places chevron tab flush against each of the 4 edges', () => {
  const win = { x: 420, y: 260, width: 600, height: 300 };

  const left = computeDockedBounds(win, 'left', WORK_AREA);
  assert.equal(left.x, WORK_AREA.x);
  assert.equal(left.width, TAB_THICKNESS);
  assert.equal(left.height, TAB_LENGTH);

  const right = computeDockedBounds(win, 'right', WORK_AREA);
  assert.equal(right.x + right.width, WORK_AREA.x + WORK_AREA.width);
  assert.equal(right.width, TAB_THICKNESS);
  assert.equal(right.height, TAB_LENGTH);

  const top = computeDockedBounds(win, 'top', WORK_AREA);
  assert.equal(top.y, WORK_AREA.y);
  assert.equal(top.width, TAB_LENGTH);
  assert.equal(top.height, TAB_THICKNESS);

  const bottom = computeDockedBounds(win, 'bottom', WORK_AREA);
  assert.equal(bottom.y + bottom.height, WORK_AREA.y + WORK_AREA.height);
  assert.equal(bottom.width, TAB_LENGTH);
  assert.equal(bottom.height, TAB_THICKNESS);
});

test('sliding docked tab along edge and restoring honors new position within workArea', () => {
  const saved = { x: 400, y: 200, width: 560, height: 280 };
  const docked = computeDockedBounds(saved, 'right', WORK_AREA);
  const slid = computeDockedSlideBounds(docked, 'right', 0, 220, WORK_AREA);
  assert.equal(slid.x, docked.x);
  assert.ok(slid.y > docked.y);

  const restored = computeRestoredBounds(saved, slid, 'right', WORK_AREA);
  assert.equal(restored.width, saved.width);
  assert.equal(restored.height, saved.height);
  assert.ok(restored.x >= WORK_AREA.x);
  assert.ok(restored.x + restored.width <= WORK_AREA.x + WORK_AREA.width);
  assert.ok(restored.y >= WORK_AREA.y);
  assert.ok(restored.y + restored.height <= WORK_AREA.y + WORK_AREA.height);
});

test('findNearestEdge and computeWebcamSnapBounds work accurately', () => {
  assert.equal(findNearestEdge({ x: 30, y: 300, width: 400, height: 200 }, WORK_AREA), 'left');
  assert.equal(findNearestEdge({ x: 1000, y: 300, width: 400, height: 200 }, WORK_AREA), 'right');
  assert.equal(findNearestEdge({ x: 500, y: 35, width: 400, height: 200 }, WORK_AREA), 'top');
  assert.equal(findNearestEdge({ x: 500, y: 680, width: 400, height: 200 }, WORK_AREA), 'bottom');

  const snapped = computeWebcamSnapBounds({ x: 10, y: 400, width: 600, height: 260 }, WORK_AREA);
  assert.equal(snapped.x, 420);
  assert.equal(snapped.y, WORK_AREA.y + 8);
});

test('anchored edge chevron keeps exact coordinates across hide -> unhide -> re-hide on all 4 edges', () => {
  const savedShell = { x: 400, y: 260, width: 540, height: 260 };

  for (const edge of ['left', 'right', 'top', 'bottom']) {
    const docked = computeDockedBounds(savedShell, edge, WORK_AREA);
    const expanded = computeAnchoredExpandedBounds(savedShell, docked, edge, WORK_AREA);
    const reDocked = computeDockedBoundsFromAnchored(
      expanded.bounds,
      expanded.tabOffset,
      edge,
      WORK_AREA
    );

    assert.deepEqual(reDocked, docked, `Expected 0px drift on ${edge} edge`);
    if (edge === 'left' || edge === 'right') {
      assert.equal(expanded.bounds.width, savedShell.width + TAB_THICKNESS);
      assert.equal(expanded.bounds.y + expanded.tabOffset, docked.y);
    } else {
      assert.equal(expanded.bounds.height, savedShell.height + TAB_THICKNESS);
      assert.equal(expanded.bounds.x + expanded.tabOffset, docked.x);
    }
  }
});
