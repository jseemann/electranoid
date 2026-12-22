# Electranoid

A browser port of **Electranoid v1.11s** (Pixel Painters Corporation, 1994-95), the DOS brick-breaker with enemies, lasers and missiles.

The original release only shipped compiled code (`ENOID.EXE`) and a resource archive (`ENOID.RES`), so this port was rebuilt from them:

- Graphics, levels, music and text are read straight from the original `ENOID.RES` at runtime. Nothing was redrawn.
- Game logic was disassembled from `ENOID.EXE` and translated routine by routine. Comments in the source give the original segment:offset of each routine (for example `0451:2D8E` is the per-frame game tick).
- Fonts, FM instrument data and lookup tables were extracted from the EXE into `data/exe.json` by `tools/extract_exe.py`.

## Play

Online: https://jseemann.github.io/electranoid/ (GitHub Pages, served from the `main` branch).


To run a copy locally instead, serve the folder with any static web server and open `index.html`:

```
python3 -m http.server 8000
# then open http://localhost:8000
```

ES modules and the AudioWorklet need a real HTTP origin; opening the file directly from disk won't work.

### Controls

| Action | Input |
| --- | --- |
| Move the paddle | Mouse |
| Launch the ball, fire laser or missile | Left button |
| Pause menu (Play / Quit) | Right button or Esc |
| Help on a menu button | Hold the right button over it |
| Speed up animations | Hold Shift |
| Menu hotkeys | The red letter on each button |

On a phone or tablet: in menus, tap a button. During play, drag on the game or in the strip below it to move the paddle (it moves by however far you drag) and tap quickly to launch, so a finger resting on the screen won't let go of a caught ball. Lasers and missiles fire by themselves on touch screens; with a mouse they fire on click. Tap with two fingers to pause. On the name entry screen, tap to bring up the keyboard.

## Seemann Christmas Challenge

The levels keep their original block layouts, recolored for Christmas: a tree on level 1, red and green mistletoe on level 2, JOY spelled across level 3, a wreath on level 9, and red, green and gold ribbons on the rest. Only plain blocks change color (they all score the same), so play is unchanged; bronze, silver and gold blocks keep their look, except on level 3, where they became plain blocks to make room for JOY (so level 3 is a little easier than the original). The Top 10 screen is titled "Seemann Christmas Challenge". Set `THEME = ''` in `src/xmas.js` to go back to the original colors and title.

## Players and bests

After each game you pick who played from six buttons: Katie, Ellie, Jason, Ann, David and Debra. The Top 8 shows each score's level reached and device (C for a computer, M for a phone or tablet), and under it each player's best score. The table keeps the top 8 (`TOP` in `src/config.js`, `SIZE` in the worker). The worker only accepts those six names; change `PLAYERS` in both `src/config.js` and `worker/worker.js` to edit the list.

## Shared top 10

The shared table is served by the Cloudflare Worker in `worker/`, deployed at `https://electranoid-scores.jseemann.workers.dev` and set in `src/config.js`. If `SCORE_SERVER` is empty or the Worker can't be reached, each browser keeps its own top 10. To deploy it again or to another account (free plan is enough):

```
cd worker
npx wrangler login
npx wrangler kv namespace create SCORES      # copy the id it prints into wrangler.toml
npx wrangler deploy                          # prints the Worker's URL
```

Then put that URL in `src/config.js`, for example `export const SCORE_SERVER = 'https://electranoid-scores.yourname.workers.dev';`, and push. `ALLOWED_ORIGINS` in `wrangler.toml` lists the sites allowed to use it (set to the GitHub Pages address). `node worker/test.mjs` runs the Worker's tests.

The top 10 shows after the intro and after each game. The game runs in the browser, so a determined player could post a fake score; the Worker only rejects malformed entries.

## What matches the original

- 320x200 indexed-color rendering with the original page system, palette shadows (indices 128-255 are half-bright copies), fades, dissolves and wipes.
- Ball physics: per-axis step timers, the 10 angle table, paddle edge slicing, speed levels, metal and gold blocks, and pixel-based collision against a block-ID page.
- All 11 pellets with the original drop odds, both menacer and destroyer enemies, enemy balls that recolor blocks, lasers, missiles, power ball, catch paddle, ball splitting, and the exit door.
- 70 Hz frame timing tied to the VGA retrace, as in the original.
- Menus, instructions (18 pages), top 10 with name entry, setup, help popups, the demo mode, and the ordering-information screens shown on quit.
- Music and effects through a small YM3812 (OPL2) synthesizer that replays the original `.FMF` tunes and the FM instrument data. The PC speaker option is also emulated.
- Settings are saved in `localStorage` in place of `ENOID.DAT`, and so are high scores unless the shared top 10 is set up.

Screens were compared against the original running in DOSBox; menus and instruction pages are pixel-identical apart from the randomly bouncing menu balls.

## Known differences

- The OPL2 synthesizer is an approximation of the Yamaha chip, so instrument timbres are close to the original rather than bit-exact. Note pitches and timing follow the original driver.
- The browser mouse is absolute: the paddle follows the pointer's position. The original read relative mouse movement through the DOS mouse driver, so the Mouse Sens setting is kept and saved but doesn't change paddle speed.
- The top 10 also appears right after the intro, which the original didn't do.
- Between lives and levels (explosion, paddle drop, READY and LEVEL windows) the game runs 4 times faster than the original so you get back to playing sooner. Play itself is at the original speed. Change `betweenLivesSpeed` in `src/app.js` to adjust, or set it to 1 for the original pacing.
- The GAME OVER window shows for 1.5 seconds while its tune keeps playing; the original held it until the tune ended.
- When you lose a paddle, the game moves on as soon as the explosion has played. The original waited until every enemy and missile had left the screen.
- The first click or key press is needed before audio can start (browser autoplay rules), so the DOS start-up text doubles as a "press any key" screen.

## Layout

```
index.html          page and start screen
src/gfx.js          VGA page graphics, sprite modes, fonts      (EXE segment 0C52)
src/res.js          ENOID.RES reader and image decompressor
src/sys.js          clock, timers, input, display               (segments 1045, 0C3A, 0C4B)
src/ui.js           buttons, dialogs, help popups, cursor        (segment 0973)
src/game.js         gameplay                                     (segment 0451)
src/shell.js        intro, menus, top 10, setup, order screens   (segment 0000)
src/sound.js        sound front end                              (segments 0928, 0E89)
src/opl-worklet.js  OPL2 synth, FM driver, music sequencer       (segments 0F08, 0E89)
src/config.js       address of the shared top 10 Worker
worker/             Cloudflare Worker that stores the shared top 10
data/ENOID.RES      original resources (unchanged)
data/exe.json       fonts, instruments and tables from ENOID.EXE
data/sprites.json   sprite rectangles cut by the game's setup routine
data/order.json     text of the ordering-information pages
original/           the original release files
tools/              extraction script
```
