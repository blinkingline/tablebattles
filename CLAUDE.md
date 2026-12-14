# Table Battles 2E

React/TypeScript/Vite client plus a Node WebSocket server (`server/`, port 8793, service `tablebattles`) for invite-link games at tablebattles.geeb.us.

- `src/engine/gameReducer.ts` is the whole rules engine (pure reducer; dice are rolled inside it, so online games run it on the server only).
- `src/engine/online.ts`: who may act (`actorOf`), input validation (`cleanGameAction`), `applyOnline` (the server's gatekeeper: turn, phase, one roll per roll phase, listed reactions only).
- `src/online/useOnline.ts` + `components/OnlineBar.tsx`: client side of an invite-link game; `GameBoard`'s `viewer` prop puts your side at the bottom without flipping anyone's board.
- Pass-and-play (one device) still works from the menu. `src/engine/ai.ts` is the computer opponent: it lists legal moves, plays each on a copy through the real reducer, folds in the opponent's worst reply, and keeps the best (`npm test` plays all 10 scenarios computer-vs-computer and against a random mover). In the browser you command the first side; the computer plays seat 1 (`LocalGame` in `App.tsx`). Online games have no computer seat.
- `src/vendor/geebkit/` is copied by `../geebkit/sync.sh`; don't edit it here. Hub reporting game id: `tablebattles`.
- Deploy: `git push`, then `./deploy.sh tablebattles` from `~/Development` (resets the VPS clone to origin/master, builds, restarts the service).
