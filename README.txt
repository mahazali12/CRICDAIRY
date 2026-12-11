CRICDAIRY - Reference-inspired front-navigation build

WHAT CHANGED
- Reworked the app shell to match the supplied CRICDAIRY showcase direction.
- Main navigation is now a fixed bottom bar: Home, Matches, Teams, Profile.
- The hamburger/drawer menu has been removed. All key sections are accessible through the Home tiles and bottom navigation.
- Home dashboard has tiles for Live Matches, Tournaments, Points Table, Match Results, Recent Matches, Start Match and Team & Player History.
- Team & Player History is available from Home or Teams & Players. Select a team to see its match-by-match scores and results, or a player to see career totals and batting/bowling figures for every recorded match.
- The Profile tab and profile pictures open the current user's profile. The CRICDAIRY brand picture is fixed to assets/app-display.jpg.
- First launch shows a welcome screen with Local Login, Create Account, Forgot Password and Continue as Guest.
- Local profiles use salted PBKDF2 password and recovery-answer hashes stored in IndexedDB. No plain-text password is stored.
- Guest data and local profile data are stored separately on the device.
- Local profiles and Guest mode are fully offline. Supabase/cloud controls are no longer part of the local app workflow.
- Settings now includes appearance, default format, scoring layout, commentary language/effects, screen lock, local storage information and full backup/restore. Settings and local profiles are saved only on this device.
- Dark navy / electric cyan / emerald visual theme.
- Existing local scoring, player/team management, match history, tournament starter, profile and scorecard export features are retained.
- Advanced scorer keeps striker star + green border and the Change Strike control swaps striker/non-striker selection.
- Wicket scoring uses a dismissal dialog and incoming-batter selection; Run Out also lets you identify the dismissed batter.
- Wide and No Ball automatically add one penalty run and let you select additional runs. On a No Ball, choose whether the completed runs came off the bat, as Byes, or as Leg Byes. Bye/Leg Bye runs are recorded as extras (not batter runs or balls faced), and the bowler is charged only the No Ball penalty; the delivery does not count as a legal over ball. For bat-hit No Balls, completed runs and a ball faced are credited to the batter. Overthrows also offer Off the bat, Bye, or Leg Bye attribution; bat runs go to the batter and bowler, while byes/leg byes are extras. Bye, Leg Bye and Overthrow have run choices from 0 to 6, including 5 for Overthrow. Commentary has been removed.
- After a match ends, choose Player of the Match manually or auto-select by match impact score (runs + 20 points per wicket). You can update the award later from the scorecard.
- Starting a match now prompts for the opening striker, non-striker and bowler. Tap a batter or bowler card during a live match to change that player; the separate Players & Match Controls panel has been removed.
- Player selectors are restricted to the relevant team and can be filtered by typing a name. Playing-XI lists also have a search field; Player History lets you choose a team before searching its players.
- Match setup saves both playing XIs locally first, then asks for the toss winner and bat/bowl decision before starting. The saved setup draft is restored if the app closes before the toss is confirmed.
- Add a missing player from the live scorer or opening-player dialog. The new player is saved to the team's roster and added to the current match squad.
- Ending the first innings saves the score and pauses at an innings-break screen; start the second innings when ready. Live matches reopen at the saved score after restarting the app.
- The main live scoreboard no longer shows fall-of-wickets. Scorecard dismissals identify the bowler, and caught/run-out/stumped dismissals can optionally record a fielder.
- After a wicket, the scorer prompts for a replacement batter; after a completed over, it prompts for a different bowler. The selection lists are restricted to the appropriate match team's squad.
- T10 bowlers are limited to 2 overs, T20 bowlers to 4, and ODI bowlers to 10 (adjusted down for shorter scheduled innings). Bowlers who reach their cap are removed from selection; other match formats retain their existing behavior.
- The scorer shows the current over against the match's scheduled overs (for example, 6.2 / 20 overs), and match cards include the scheduled overs when the format label does not already state them.
- The live scorer shows projected score only in the first innings, required run rate only during the chase, partnership runs with balls, and legal balls since the last boundary. The first-innings card can be opened during the second innings. Over-by-over details are shown only after the match and are excluded from exports.
- The live match announces batter half-centuries and centuries, five-wicket hauls, hat-tricks and match wins in separate animated celebrations. Celebrations queue one at a time and wait until selection dialogs close.
- Team & Player History provides team results and batting/bowling totals, a per-team player performance table, and detailed player career profiles with match-by-match batting, bowling and fielding records. Team and player career shortcuts are available from Teams & Players.
- Share scorecard opens image and PDF choices. The PNG includes every innings in one full-length scorecard; the PDF puts each innings on its own page and repeats the match summary. Both include the batting and bowling cards, dismissal details, overs, run rate, extras, toss and result. Image/PDF sharing uses the device share sheet when supported; otherwise save or download the file and share it from your device.
- Scorecard sharing is available only after a match is complete. Completed-match cards in Recent Matches, Match Results, history and team/player history include a Share shortcut.
- The installed app icon uses the CRICDAIRY display artwork in square 192x192 and 512x512 images. To replace it, replace assets/app-display.jpg, export square PNGs as assets/app-icon-192.png and assets/app-icon-512.png, increment the CACHE version in sw.js, redeploy, then remove and reinstall the installed app if the old icon remains cached. The square icon uses a centered crop so the player stays prominent; keep the important subject near the center.
- In the second innings, reaching the target automatically completes and saves the match, then opens the Player of the Match choice.
- Matches and ball-by-ball updates are saved locally on this device, so Match History remains available offline. If local saving fails, the app displays an error.
- Share a completed match scorecard as a PNG or PDF from its Share shortcut in match history.

RUN
1. Extract this ZIP.
2. Open the CRICDAIRY folder in VS Code.
3. Start a local server from this folder, for example:
   python -m http.server 8000
4. Open http://localhost:8000 in your browser.

LOCAL ACCOUNT SETUP
No account backend is required. Create a local profile from the welcome screen, enter a recovery answer, and use it only on this device.
Profiles, sessions and match data remain local. WebCrypto/PBKDF2 password hashing requires a secure context such as HTTPS or localhost.

INSTALL & USE OFFLINE
This is an offline-first installable Progressive Web App. Serve it from
localhost for development or from an HTTPS host for installation. Open the
site once while online so Chrome can cache the app shell, styles, scripts,
images and install icons. In Chrome, use the Install App button when offered,
or the browser menu > Cast, save and share > Install page as app. Scoring,
teams and history remain usable offline. No internet login or cloud sync is
used. Guest records remain separate from local profile records. Export a full
backup before reinstalling or clearing browser data. The app requests persistent
browser storage where supported, but browser cleanup or uninstall can still
remove local data.

IMPORTANT
Internet and cloud synchronization are not used for local app access. Guest and
local account use work offline. Biometric/passkey sign-in is not implemented;
it needs separate WebAuthn setup. Scorecard images are
generated locally and PDFs use the browser's print dialog. Printed scorecards
contain a text-only CRICDAIRY heading and no profile/logo pictures.
This starter does not implement complete tournament automation or every
advanced cricket rules/statistics module.
