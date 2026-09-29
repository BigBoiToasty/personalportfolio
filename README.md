# personalweb

My personal portfolio site. It's built like a small desktop: a dock opens windows for About, Experience, Projects, Homelab, and Tags, all sitting on a koi pond.

The look is inspired by the GMK CYL Mizu keycap set and its koi deskmat.

## The pond

Koi swim across the page and inside the windows. Moving the cursor sends out ripples that scare the fish away. If you hold the cursor still, a fish comes over to nibble at it like bait, and clicking at the right moment catches it, similar to fishing in Animal Crossing. If a visitor has "reduce motion" turned on in their operating system (`prefers-reduced-motion`), the pond is turned off and they see still water.

The simulation lives in `src/pond/`:

- `simulation.ts`: the per-frame update (steering, fleeing, bait, catching)
- `kinematics.ts`: movement math, kept free of React so I can test it on its own
- `constants.ts`: every tunable number (fish count, ripple sizes, scare radius, and so on)
- `PondContext.tsx` / `FishLayer.tsx`: the React side, which tracks the ponds and renders the fish and ripples

## Stack

React 19, TypeScript, Vite, Tailwind CSS v4, Vitest, and Oxlint.

## Running it

```sh
npm install
npm run dev      # dev server
npm test         # unit tests
npm run lint     # lint
npm run build    # typecheck + production build
```
