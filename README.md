# 3D Tic Tac Toe

A static 3×3×3 Tic Tac Toe game built with vanilla HTML, CSS, and JavaScript (ready for GitHub Pages).

## Rules

- Play across three stacked 3×3 layers (`Top`, `Mid`, `Bot` — 27 cells total).
- There are **49 possible 3-in-a-row lines** (horizontal rows/columns, vertical pillars, planar diagonals, and 4 main space diagonals).
- The game continues until all 27 cells are filled. **The player with the most 3-in-a-rows wins.**

## Features

- **2 Players or vs Computer**: Toggle `Play Computer` and pick `Easy`, `Medium`, or `Hard` (2-ply / endgame 3-ply alpha-beta lookahead).
- **Strategy Hint**: Click `Hint` on your turn to highlight the Hard engine's recommended move along with a quick breakdown of why it's strong (lines scored, threats blocked, or live lines).
- **First-Player Control**: Choose `Alternate` (swaps starter each game to balance the 14-vs-13 move advantage), `X`, or `O`.
- **3D Visual Aids**:
  - Distinct colors for **X** and **O** plus a ring on the latest move.
  - **3D path hover guide** highlights every cell sharing a 3-in-a-row winning path with the hovered cell.
  - **Score line highlighter**: hover or click Player X's or Player O's score card to highlight all of their completed 3-in-a-rows across the 3 layers.
- **Session Storage**:
  - Automatically saves your in-progress board across accidental page refreshes.
  - Tracks up to 15 completed games in **This Session** (including hint counts) along with a live `X / O / Draws / Hints` tally.
