type Point = [number, number]
type Shape = { outline: string; creases: string }

// Wrist at (0, 0), fingertips along +y. Leave the wrist edge open so it
// blends into the forearm instead of drawing a cuff around bare skin.
const hands: Record<string, Shape> = {
  relaxed: {
    outline: 'M-1.7 -.65 C-1.6 1 -2.26 2 -1.99 4 L-1.3 7 Q-1.1 7.8 -.65 7.45 Q-.15 9.32 .54 8.26 Q1.5 8.33 1.64 6.92 L2.2 4.3 L2.1 2.98 C2.73 3.38 3.11 4.75 3.7 4.02 Q4.01 3.06 2.69 1.68 Q1.8 .68 1.69 -.65',
    creases: 'M-1 4 Q-.96 5.84 -.65 7.45 M.15 4.12 L.54 8.26 M1.27 4.15 L1.37 7.8 M1.14 2 Q1.94 2.38 2.1 2.98',
  },
  flat: {
    outline: 'M-1.7 -.54 Q-1.78 .6 -2.26 2.08 Q-2.55 3.34 -2.11 6.9 Q-1.76 7.59 -1.26 6.82 L-1.03 8.5 Q-.57 9.35 -.04 8.48 Q.6 10 1.04 8.65 L1.21 8.24 Q2 9.03 2.33 7.83 L2.64 4.5 C2.87 5.2 3.76 5.62 3.71 4.64 C3.41 2.09 1.58 1.22 1.7 -.54',
    creases: 'M-1.26 6.82 L-1.42 4.09 M-.04 8.48 L-.19 4.32 M1.21 8.24 L1.14 4.3 M2.64 4.5 Q2.33 3.42 1.86 2.82',
  },
  V: {
    outline: 'M-1.7 -.55 C-1.9 1 -3.17 1.88 -2.46 4.74 Q-2.29 5.64 -1.52 5.19 L-2.81 9.32 Q-2.85 10.28 -1.88 9.88 L.17 5.38 Q.49 5 .67 5.4 L2.23 9.37 Q2.94 10.32 3.33 9.2 L2.22 4.8 Q3.12 4.39 2.89 3.39 C2.84 1.93 1.69 1.28 1.7 -.55',
    creases: 'M-1.52 5.19 Q-.62 6.08 -.24 4.94 L-.11 3.49 Q-.76 2.41 -1.46 3.05 L-1.53 5.11 M-1.46 3.05 Q-2.12 2.56 -2.51 3.15 M2.22 4.8 C1.56 4.14 1.19 3.23 -.11 3.49 M2.89 3.39 Q1.37 1.25 -.03 2.36',
  },
  point: {
    outline: 'M-1.69 -.6 C-1.7 1 -3.13 1.99 -2.43 4.66 Q-2.3 5.55 -1.4 5.25 Q-.9 6 .01 5.64 Q.54 6.03 1.24 5.52 L1.64 9.38 Q2.26 10.37 2.8 9.22 L2.71 4.49 Q3.38 3.8 2.99 2.82 Q1.61 .64 1.7 -.6',
    creases: 'M-1.4 5.25 L-1.35 3.42 M.01 5.64 L.08 3.53 M1.24 5.52 L1.29 3.47 M2.71 4.49 Q2.21 3.39 1.29 3.47 C-1.12 4.01 -1.86 2.62 -.18 2.25 Q1.5 1.58 2.74 2.56',
  },
  fist: {
    outline: 'M-1.68 -.54 C-1.61 .31 -2.85 1.21 -2.78 3.32 Q-2.74 5.23 -1.38 4.95 Q-.86 5.83 .02 5.49 Q.99 5.87 1.47 5.32 Q2.48 5.61 2.64 4.57 Q3.39 3.51 2.75 2.21 Q1.56 .79 1.68 -.54',
    creases: 'M-1.38 4.95 L-1.55 3.01 M.02 5.49 L-.03 3.63 M1.47 5.32 L1.52 3.54 M2.64 4.57 Q2.18 3.13 1.04 3.49 C-1.63 4.03 -1.71 2.43 -.33 2.28 L1.43 1.91',
  },
  cat: {
    outline: 'M-1.7 -.53 Q-2 1 -2.98 2.21 Q-3.76 3.44 -3.25 5.74 Q-2.84 6.36 -2.29 5.78 L-1.81 4.21 L-1.66 6.22 Q-1.07 7.12 -.58 6.21 L-.34 4.63 L.02 6.61 Q.61 7.37 1.18 6.44 L1.33 4.5 L1.81 6.21 Q2.62 6.91 2.86 5.88 L2.67 3.52 Q3.72 5.17 4.3 4.32 C4.1 2.21 1.54 1.28 1.7 -.53',
    creases: 'M-3.05 4.42 L-2.25 4.18 M-1.47 4.73 L-.82 4.66 M.04 4.83 L.92 4.72 M1.72 4.45 L2.51 4.38 M2.67 3.52 L1.74 2.48',
  },
  L: {
    outline: 'M-1.7 -.65 Q-2.7 1.1 -2.51 3.91 Q-2.44 5.27 -1.42 4.93 Q-.81 5.67 -.07 5.27 Q.74 5.59 1.19 4.98 L1.42 9.4 Q2.04 10.57 2.63 9.34 L2.74 4.24 Q3.1 3.33 4.32 3.34 L6.72 3.4 Q7.98 2.89 6.75 2.14 C4.25 1.33 2.16 1.34 1.7 -.65',
    creases: 'M-1.42 4.93 L-1.41 3.32 M-.07 5.27 L-.1 3.39 M1.19 4.98 L1.17 3.17 M-1.34 2.42 Q.13 1.82 1.96 3.26',
  },
  heart: {
    outline: 'M-1.69 -.57 Q-3.21 2.03 -2.36 4.39 Q-2.19 5.5 -1.27 5.03 Q-.91 5.67 .01 5.33 L-.68 7.91 Q-.39 9.11 .58 8.29 L1.71 6.52 L3.09 7.76 Q4.21 8.15 3.87 6.97 L2.39 4.77 Q3.48 3.66 2.3 2.02 Q1.59 .85 1.7 -.57',
    creases: 'M-1.27 5.03 L-1.38 3.13 M.01 5.33 L.37 4.18 M1.71 6.52 L.05 3.51 Q-.26 2.42 1 2.85 L2.39 4.77',
  },
  // The two horizontal hands in the chest-level pose meet at both fingertips.
  halfHeart: {
    outline: 'M-1.68 -.5 C-2.26 2.19 -2.7 4.22 -1.97 5.97 Q-1.41 6.51 -.85 5.99 C-1.23 4.29 -.47 2.38 .4 1.7 C2.2 .46 5.33 3.06 3.11 6.33 Q2.79 7.8 4.2 7.03 C6.96 3.73 4.77 .5 1.69 -.5',
    creases: 'M.4 1.7 Q-.72 1.67 -1.46 2.65 M.66 .98 Q1.8 .61 2.91 1.6',
  },
}

export function drawHand(c: CanvasRenderingContext2D, elbow: Point, wrist: Point, flip: number,
  color: string, hand: [string, number]): void {
  const [name, angle] = hand
  const dx = wrist[0] - elbow[0], dy = wrist[1] - elbow[1]
  const paired = name === 'heart' && Math.abs(dx) > Math.abs(dy)
  const shape = paired ? hands.halfHeart : hands[name] ?? hands.relaxed
  const outline = new Path2D(shape.outline)
  c.save()
  c.translate(...wrist)
  c.rotate(Math.atan2(-dx, dy) + angle * Math.PI / 180)
  // The two L signs form opposite corners of one camera frame.
  c.scale(name === 'L' ? -1 : flip, 1)
  c.lineCap = c.lineJoin = 'round'
  c.fillStyle = color
  c.fill(outline)
  const light = c.createLinearGradient(-2.5, 0, 3, 1)
  light.addColorStop(0, '#441d1730')
  light.addColorStop(.38, '#fffded19')
  light.addColorStop(.73, '#ffffff08')
  light.addColorStop(1, '#3d1f1636')
  c.fillStyle = light
  c.fill(outline)
  c.lineWidth = .19
  c.strokeStyle = '#3522184d'
  c.stroke(outline)
  c.lineWidth = .16
  c.strokeStyle = '#57352466'
  c.stroke(new Path2D(shape.creases))
  c.restore()
}
