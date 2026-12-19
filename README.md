# Big Butt Burglers

Open index.html in a modern desktop browser with Web Workers and OffscreenCanvas. All game assets are included.

Press Enter or click on the title screen to start.
Read the goal and controls, then choose Play. Enter or Space also advances each screen.
Escape pauses the game. Review the controls, restart, switch sound on or off, or enter fullscreen.

## Playing through the game

1. The Narrow Gate — Turn sideways, slip through the 24-pixel gate and take the scroll.
2. The Bell Gate — Lift the hanging bell before turning, slipping through and stealing the scroll.
3. The Watched Gate — Distract Bo, lift the bell and sneak through to steal the final scroll.

Choose Next stage after each win. Retry keeps you on the current stage. Choose Play again after the last result to start a new game.

Goal — Order the ninja moves to sneak your big butt through three gates and steal every scroll.
First move — You guide Pip, the green ninja. Press Right to select TURN, then Space to try it.
Controls — Left/Right → choose a picture • Space → try that move

## Display

This release targets PC and uses the NES visual style. The saved frame measures 256 × 240 pixels.
The main view uses g.ctx, g.w and g.h at 256 × 240 pixels. Its pointer uses coordinates local to that view.
The renderer maps pixels to the saved palette of #111122, #263884, #6341ad, #b5308c, #bc2942, #9b4321, #8c6213, #336c24, #09704e, #066379, #656973, #577cd9, #8765e7, #dc65cc, #ed5050, #ef912f, #f5cd47, #87d641, #2cbf66, #4bccdb, #bebcc9, #a6bcff, #f7a9da, #ffd8ae, #a6f4bd, #fff9ea.
Each aligned 8 × 8 cell retains up to 4 colors.
The display profile sets pixel and color constraints. It does not emulate console hardware, run ROMs or model the original hardware’s memory and timing. The game runs locally in a browser.

## Game engine

Format — 2D. Camera — auto.
The game provides g.sprite and g.size for variable-size pixel art, g.scene2d for tile maps, character movement and collisions, and g.sound for local game sounds.

## Build
Edit game.js (the game factory body) or assets.json, then run `node build.cjs` with Node 22 or newer. No package installation or account is required. The output is index.html.

## Credits

- Chris · Founder
The studio’s included pixel motifs, original low-poly props and synthesized sound presets are released under CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/). Custom project content is separate. Review any generated assets before sharing.