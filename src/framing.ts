export type Frame = 'upper' | 'full'
type Point = { x: number; y: number; visibility: number }

export function poseFrame(pose: { id: string }): Frame {
  return pose.id.startsWith('upper80v2_') ? 'upper' : 'full'
}

// Stable partition keeps the curated order within each group, including search results.
export function prioritize<T extends { id: string }>(poses: T[], frame?: Frame): T[] {
  if (!frame) return poses
  const first: T[] = [], rest: T[] = []
  for (const pose of poses) (poseFrame(pose) === frame ? first : rest).push(pose)
  return first.concat(rest)
}

// MediaPipe extrapolates hidden joints, including ones outside a crop. Require
// a visible upper body and evidence of the lower leg on at least one side.
// One leg may hide the other when turning sideways or crossing the legs.
export function classifyFrame(points: Point[] = []): Frame | undefined {
  const visible = (i: number) => {
    const p = points[i]
    return p && p.visibility >= .5 && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1
  }
  if (![0, 11, 12].some(visible)) return
  for (const side of [0, 1]) {
    const knee = visible(25 + side)
    const foot = [27, 29, 31].filter(i => visible(i + side)).length
    if (foot >= 2 || (knee && foot)) return 'full'
  }
  return 'upper'
}
