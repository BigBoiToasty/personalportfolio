# personalweb

My personal portfolio site, live at [christopherle.org](https://christopherle.org).

![The homepage: koi, lily pads and ink-wash rocks around my name](public/og-image.png)

It's built like a small desktop: a dock opens windows for About, Experience, Projects, and Homelab, all sitting on a koi pond.

The look is inspired by the GMK CYL Mizu keycap set and its koi deskmat.

## The pond

Koi swim across the page and inside the windows. Moving the cursor sends out ripples that scare the fish away. If you hold the cursor still, a fish comes over to nibble at it like bait, and clicking at the right moment catches it, similar to fishing in Animal Crossing.

Ink-wash rocks and reeds paint themselves into two corners, different on every visit. Ripples wash the ink away and push the lily pads around, and both drift back afterwards.

If a visitor has "reduce motion" turned on in their operating system (`prefers-reduced-motion`), the pond is turned off and they see still water.

The simulation lives in `src/pond/`:

- `simulation.ts`: the per-frame update (steering, fleeing, bait, catching)
- `kinematics.ts`: movement math, kept free of React so I can test it on its own
- `walls.ts`: a distance field built from the rendered text, so fish swim around the words
- `koi.ts`: the koi's shape and its canvas renderer
- `constants.ts`: every tunable number (fish count, ripple sizes, scare radius, and so on)
- `PondContext.tsx` / `FishLayer.tsx`: the React side, which tracks the ponds and renders the fish and ripples

The rocks, reeds, waves and lily pads are drawn on canvas in `src/components/` (`PondFloor.tsx`, `PondSurface.tsx`), with a shared brush in `ink.ts`.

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

The link-preview image is a capture of the real homepage. To retake it (needs Chrome; set `CHROME` to its path if it isn't in the default Windows location):

```sh
npm run dev -- --port 8768
node scripts/og-image.mjs    # in a second terminal
```
