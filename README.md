# MPFFL website

## Open it
Double-click **Start MPFFL** (`Start MPFFL.command`). A Terminal window opens and the site appears in your web browser. Keep that window open while using the site. Nothing is online.

## My Team, lineups and matchups
There is one bar, down the left side (`site/index.html`), following the owner's picture, with the MPFFL logo at its top (its width, spacing and text size come from the owner's picture of the bar alone, and shrink on short windows). Under the logo is the account (a person picture that opens the Account page, reading **Sign in**, **Account** or **Admin on**). Then it lists Home, My Team, Standings, Playoffs, Free Agency and Transactions; its **Future** group holds Auction and Draft, **Awards** holds Awards and Awards Voting, **Games** holds Game of the Week and Other Big Game, and **League** holds Matchups, Stats (the all teams table from a team's Stats tab, on its own page at full width, with the reader's team standing out), Division Stats, Analytics and Rules. Below those are the bell (**Notifications**) and the season menu. On narrow screens a strip with the logo and a three-lines button slides the bar in. The bell has nothing to show yet. Choosing a season on a page that has none of its own opens that season's Standings.

The site opens on **My Team**. Pick a different team with the "Your team" menu; the browser remembers it. To see any other team, click its row on **Standings**. Every team page opens on **Lineup** (its roster), with **Contracts** as the tab beside it.

Each team's **Lineup** tab shows its full roster from ESPN, and its **Matchup** tab shows this week's two lineups side by side (league 1865381540, which is set to viewable to the public, so no password is used). While the site is open through Start MPFFL it checks ESPN about once a minute. Each check also saves a copy in `site/espn.js`, which is shown when there is no connection. To refresh that copy by hand:

```bash
python3 -I tools/espn.py
```

This season's standings, schedules, records and champion also come from ESPN, so score changes in the sheet no longer show for the current season. Contracts, salaries, picks, awards and the 2025 results still come from the sheet.

In the playoffs, ESPN's winners' bracket is shown as Wild Card, Conference Championship and Super Bowl; other games show as Consolation. The schedules shorten the three playoff rounds to WC, CC and SB. That has been tried only with sample games, so check it after week 14.

ESPN does not officially support this connection, so a change on its side could stop it. Moving to CBS means replacing `tools/espn.py`. ESPN teams are matched to site teams at the top of that file.

To only look, you can also double-click `site/index.html`. Moves cannot be recorded that way, and lineups show the last saved copy.

## Kits
The last tab on a team's page shows its helmet, jersey and pants for Home, Away and Alternate (cleat pictures are kept but not shown), and pickers there choose the season and any other team. Arrows beside Home and Away swap a helmet, jersey or pants between the two to try any mix (the Alternate does not move, and nothing is saved). It opens on the current season and moves to the next one once the championship game is final. A team with a new look for 2027 (`REBRANDS` in `site/helmets.js`: Wyatt’s XO, Will’s Aiken Win and Zane x Charlie’s Elite and Robby’s RobDoggers) keeps its old one everywhere until its 2026 is over (a playoff loss, the championship game ending, or missing the playoffs), then the new one takes over by itself (`seasonOver` in `site/app.js`). 2025 reads N/A; which kit a team wore in a season is set in `WORE` in `site/helmets.js`. The pictures are listed in `site/helmets.js`: helmets in `art/helmets/`, jerseys in `art/uniforms/`, pants and cleats in `art/kits/`. A piece nobody has sent reads "No picture yet". Clicking a piece flips it to its other side: helmets and cleats use their own art turned around (your own other-side cleats are listed in `OTHER`), jerseys and pants listed in `BACKS` show their back picture, and the rest say "No back picture yet".

## Moving your players
On your own team's Lineup tab (the team picked in "Your team"), tap a position next to a player, then tap a highlighted position, as on ESPN. **These moves are not sent to ESPN.** They are a plan kept in that browser for the current week, with a list of what to change on ESPN. Players whose games have started are locked. The **Lineup** tab and the team header follow the owner's picture too (scenery in `site/art/team-mountains.jpg` and `side-forest.jpg`); it shows position, player, opponent, projection, score and the opponent's rank against that position, with the bench in its own card below (its sizes are at the end of `site/analytics.css`). The **Matchup** tab (laid out like the owner's picture) has a scoreboard with each side's projected score (the real score once games start) and ESPN's win probability, both starting lineups (including your unsent moves), the schedule with the coming game picked out, and a few figures (projected margin, win probability, average points over the last three games); **All matchups** shows every matchup that week. Each team's helmet is set in `site/helmets.js` (`COLORS`: team id to a picture in `site/art/helmets/`); it shows beside the team's name all over the site and big on the Matchup tab. Green (Wyatt) and white (Robby) were chosen; the other 14 were handed out at random and can be swapped there. `tools/helmets.py` paints the colored pictures from the green one. **Home and away helmets:** a team that has made an away helmet is listed in `AWAY` in `site/helmets.js` with a picture named `<color>-away.png`. The away helmet shows on the visiting side of a matchup (the second side in ESPN's matchup, which is the away team) on the Matchup tab, the League page and the Game of the Week tracker; everywhere else the home helmet shows. Wyatt's is `xoski.png` (home) and `xoski-away.png`; Robby's is `bukkak.png` (black, home) and `bukkak-away.png` (white). The helmet beside a team's name (and the big one in the team header) follows this week: a team that is visiting this week shows its away helmet. The alternate (black) helmet is not used on the site yet. Clicking a matchup opens it as a box score: scores, players still to play, minutes left, and both teams' starters and benches.

**Matchups** (under League, `site/lineup.js`) follows the owner's picture: the signed-in team's game and the Game of the Week are large green and gold cards, with the rest below. The arrows and week menu look at any week (past weeks show final scores, later ones only who plays whom). A finished game, here or on Playoffs > Games, opens with that week's lineups and points (`#matchup/<team>/<week>`), read when it is clicked by `past` in `site/espn-live.js` or `site/leagues/sleeper-live.js`. Earlier seasons do not open. **My Matchup** shows just your game with both lineups under it. The banner is `site/art/matchups-banner.jpg`.

## Auction (for next season)
The **Auction** page runs the auction from one screen. It needs Start MPFFL. For the online auction, where owners bid from their own devices, see **Online live auction** below.

1. **Auction Pool:** every free player by position (no contract for next season, not held over and not yet won), ranked by this season's ESPN fantasy points (refreshed about hourly). Click one to see the player profile. The page follows the commissioner's picture: a misty-woods banner (`art/auction-top.jpg`, cut from the picture) with the league's numbers and a tab bar, position cards with player counts, a green "Free QBs" banner with the search box, and a card for each player (rank, photo, team and position, points and average).

All the Auction pages share one banner (`art/auction-banner.jpg`, cut from the picture) with the tab bar at the top right. **Live Auction** follows the picture too: a green card with the clock and ring, the player on the block, the current bid, high bidder and your budget, a gold **Place Bid** button, and a **Recent Bids** bar (the last three bids) under the pool.
2. **Live Auction:** team budgets on the left, the player on the block in the middle, and your team and roster summary on the right. Press **Nominate** on a player, tap a team under **Team Budgets** to bid for it (it starts on "Your team"), then press **Place Bid**; **+ $1 / $5 / $10** raise the amount first, or type it. Press **Sold** when bidding ends. The page asks about toppers and opened players, stops bids a team cannot afford, and can undo. The tabs under the player show the Player Pool, the Nomination Queue (with timeouts), the Draft Board and My Bids. The bid clock only shows the time; nothing sells by itself. Est. $ is what the same place at the position sold for in the previous auction.
3. **Auction setup** (folded at the bottom of the live screen): choose the settings, including the bid clock, declare holdovers, including rookies (every other player coming off contract has a topper automatically; rookies get none), open contracted players to bidding, and randomize the nomination order.
4. **Results:** a card for each team with what it has spent, what is left (FAB) and its three dearest auction players. **View Full Roster** shows every player, including those already under contract, and is where you tick who gets a 3-year contract. **All Players** lists every auction result, dearest first; search finds a player or team, and **Download Results** saves a spreadsheet.

Everything is saved after each change in `records/auction.json`, with backups. **Clear the auction** (in Auction setup) erases it, so use it after practicing.

Money comes from the site's contracts and recorded moves. Results do not become team contracts yet. Before the auction, refresh the player list: download https://api.sleeper.app/v1/players/nfl to `League Data/sleeper/players.json`, then run:

```bash
python3 -I tools/players.py
```

**Planned:** every owner bidding from their own device. That needs the site online with a sign-in for each team.

**Planned:** a sign-in for each team. Until then the "only your own team" lock on toppers and holdovers follows the "Your team" menu, which anyone at this computer can switch, and the server does not check it. A sign-in should replace `signedIn` in `site/app.js` and be checked by the server.

## Trophy Case
The **Awards** page follows the user's design: a title banner (`site/art/awards-top.jpg`, the words are part of the picture), the season menu beside one bar holding the three views, the champion's box (`site/art/champion-box.jpg`, with the champion's team photo in the gold ring) and cards with a coloured stripe (`AWARD_TONES` in `site/app.js`). Both pictures were cut from the user's picture of the page. It opens on the newest season that has a champion. On a computer this page and Awards Voting scale to the window's height as well as its width, so each fits without scrolling (`--v` on `.awpage` and `.avpage` in `site/styles.css`); phones scroll. Any spare height goes to the cards, so both pages fill the window, and the site's foot note and Privacy link are hidden on these two pages on a computer. **Award Winners** shows one season: the champion's box over a card each for MVP, Coach of the Year, Super Bowl MVP, League Winner of the Year, Game of the Year and Comeback Team of the Year (two rows). The champion's box shows Record, Points For, Points Against and **Runner Up**, the team that lost the Super Bowl, from the scores. Awards without a winner read "Not yet awarded"; any other award in the sheet gets a card once someone wins it. The Runner Up and The 8/9 Classic (the winner of the Week 15 game between the two teams in neither bracket, first played in 2026; add the winner by hand) boxes and the "New Award" box were taken off this page (`NOT_BOXED` and `OPEN_AWARDS` in `site/app.js`), but both still appear in Award History. **Award History** lists every season side by side. **Records** is worked out from the weekly scores: thirty-six league marks, from the highest score to the most 50-point losses. A menu above them shows all of them or one kind: Scoring, Single Games, Wins & Streaks, or Defense & Margins (`RECORD_GROUPS` in `site/app.js`; a new record needs adding to a group). A second menu picks a team: every box then shows that team's own best (or worst) mark, and says "League record" where the team holds it. Single-game records and playoff points and the counts of 150-point games, games under 100, 50-point results and results by under 5 include the playoffs; season records, career wins and points, and streaks (counted within one season) are regular season only; weekly high and low scores count finished regular season weeks; best and worst records and point differentials, and both fewest-points marks, wait for a finished season. Career points for and against use the Legacy Tab totals plus later scores, as on the Stats tab.

**Scoring on player profiles:** the 2026 points, position rank and projection are the league's own, read live from ESPN. PPR and Half PPR (from Sleeper) are there to compare, and earlier seasons are standard PPR. The owner has decided that 2026 goes by ESPN's scoring and the Rule Book's scoring starts in 2027.

**Rookie prospects** have the same player popup as NFL players: on the Draft page, click a prospect's photo or name. It shows their college seasons, game log, next game and schedule, read live from ESPN's free college football data, with fantasy points worked out in standard scoring (there is no college ADP or projection). A prospect is matched to ESPN by the number in their photo's address in `site/prospect-art.js`.

Each team's **Trophy Case** shows a banner for every award the team or its players won. The menu at the top right of the tab starts on **All Time**, which stacks the awards newest first, or shows one season. Under the banners, everyone who made an All Pro team while on that team gets a small green **All Pro Player** box with a gold border, side by side (`allProBox` in `site/app.js`). Awards come from the sheet's Awards tab. An award banner shows the player's headshot, or an action photo that stands out of the top: put the cut-out (a see-through PNG) in `site/photos/awards/` and add it to `ACTION_PHOTOS` in `site/app.js`. A player can have several, which spread along the banner (a phone shows only the last one listed). An award won by an owner shows the team photo in a circle, or one cut-out listed in `OWNER_CUTOUTS`. Originals are kept in `Player Photos/`. To change a winner the sheet already has, add it to `AWARD_CHANGES` in `tools/import_sheet.py` so the next import keeps it.

## Cuts held
On each team's **Finances** tab, the right half of the draft pick card has a place for the conditional and unconditional cuts the team holds. It is blank for now; the counts are to be filled in after the 2026 season.

## Team names
Pages call a team by its owner's name unless the commissioner has given its team name (`TEAM_NAMES` in `site/app.js`; so far Pug, BUK and Buuls; `NEW_NAMES` holds 2027 names such as West District and Aiken Win, which arrive with the new look). Cities are never shown. **My Team** and the team pages (`#teams/<id>`) keep the owner's name in the title, with the team name under it (the division, for a team without a given one). ESPN's team names are not shown. `nameTeams` switches `name` before each page is drawn, and `owner` always holds the real name: use `owner` for anything that matches the league sheet.

## Standings
Laid out like the owner's picture, deep green in light and dark: mountains behind the title (`site/art/team-mountains.jpg`), then three tabs. **Division Standings** (`#home`) is a card per division with record, division record, points for and against, and each team's logo (its helmet until it has sent a logo); the league leader has a crown and last season's champion a gold name. **Full Standings** (`#home/full`) is all 16 teams with their division record, ordered by record, then the tiebreakers below, and it carries the clinch letters. **Playoff Picture** opens the poster. The season menu changes both. Full Standings also has its own **All Time** button, season menu and **Regular Season / Playoffs** menu. A signed-in owner's team is highlighted, and the crown marks the leader.

## Free Agency
**Free Agency** lists everyone nobody has in the ESPN league (free agents and players on waivers) by position, ordered by ESPN's projected points for this week, with each player's game, season points and injury status. It refreshes every few minutes while Start MPFFL is running. Players with no NFL team and no projection are left out. Claims are still made on ESPN.

## Transactions
**Transactions** lists this season's trades, signings (including waiver claims) and cuts (what ESPN calls drops) from ESPN, newest first and grouped by day. A pickup that also cuts a player shows as two rows. Tabs, search and the Team, Type and Date range filters narrow the list; the summary counts follow the Team and Date range filters. Signings are marked $0 for 2026, as the rules say a pickup without bidding costs nothing; bidding starts in 2027. **Contracts** shows the contract trades and cuts recorded on this site, which ESPN does not know about. The list refreshes every few minutes while Start MPFFL is running. To refresh the saved copy by hand, run `python3 -I "tools/transactions.py"`.

## Team names
Under each team's name on **My Team** and the other team pages is "Team" and the name that team uses on ESPN. A rename on ESPN shows up here the next time the site reads ESPN. Without any ESPN data the line shows the team's division.

## Division stats
**Division Stats** (in the League group) follows the user's picture: a banner, a summary box per division (record, win share, playoffs made), then four views, for all time or one season. **Division Breakdown** is a table per division; **Division Leaders** names who is best in each division; **Comparison** sets the four divisions side by side as bars; **Totals** is one table with every number the sheet's Divisonal tab has, and a league total. The picture showed only the first view; the other three were designed to go with it. The banner's woods and the four ridge strips (`site/art/divisions-top.jpg`, `division-*.jpg`) were cut from the picture; the title is live text. Wins and losses are regular season only, counted from the weekly scores (the tab's own records are not used, as they were left half filled in); the other 2025 numbers are the tab's. "All time" adds this season's ESPN results. Like the Stats tab, it reads the tab when you run the import, and `LEGACY_THROUGH` says which season the tab covers.

## Past auctions
On the **Auction** page, the season menu in the left bar shows earlier auctions. One with a list opens on **Results**, laid out like the coming auction's: a card for each team with what it spent and its dearest players, **All Players** by price, search, and a spreadsheet download. Its **Auction Pool** tab shows every player bought, by position, ranked by the season before's fantasy points, with the winning team and price. The 2025 list comes from the league's Fantrax draft results, and its 2024 points are worked out with the league's scoring from ESPN's general player pages. A team's **Lineup** tab has a year menu that shows the roster it bought at an earlier auction. The 2026 list was typed from the draft board screenshots into `League Data/auctions/2026.txt`. To correct it or add another year (`<year>.txt`, same layout), edit the file and run:

```bash
python3 -I "tools/past_auctions.py"
```

## All-Time Franchise Greatness (AFG)
The **Stats** page in the League group (`#stats`) opens on the all-time franchise ranking (`site/afg.js`): the league's 16 franchises ranked #1 to #16, with no ties and no visible points, scores or grades. The table shows rank, franchise, championships, all-time record, playoff record, win %, playoff appearances, MVP awards and greatest accomplishments. Click a franchise for its Career Legacy, a written "Why #N" (strengths, weaknesses, achievements and where it sits relative to its neighbours) and a season-by-season timeline with its all-time rank after each season. Other tabs: **Compare** (any two franchises; names the edge in each area, never numbers), **Records**, **Ranking History** (rank after each finished season, biggest climbers and fallers, seasons in the top five) and **League Table** (the older standings table with the admin's rank editing).

The method stays behind the scenes. It is worked out live in the browser from the same weekly scores, awards and All Pro teams the rest of the site uses, so it re-ranks itself whenever scores refresh or a season ends; past rankings are the same formula run as of the end of each finished season. Internally it weighs eight areas (championships, regular-season dominance, playoff success, consistency, peak seasons, awards, head-to-head history, longevity): rates are ranked against the other franchises, counts level off so age alone cannot win, and everything is measured against the season it happened in. Anything that cannot be worked out yet is left out rather than counted as zero. Franchises that come out level are separated by head-to-head record against each other, then titles, playoff wins, win % and points scored. The weights and settings are in `CONFIG` at the top of `afg.js`, including `rivalries` (pairs of team ids the commissioner names, for example `["wyatt", "will-t"]`; none are invented). The league has no official All-League award yet, so the All Pro teams from the Awards page stand in for it. The ranking is marked early until 5 seasons are finished.

## Stats
Each team's **Stats** tab follows the owner's picture (`site/stats.js`): **Career Overview** and **Honors** cards for all time or one season (picked at the top; Super Bowl MVP and Comeback Team of the Year are counted from the sheet's award lists), then **Legacy Ranking Table View**, a table of all teams for all time or one season, counting regular season or playoff games (W, L, Win %, PF and PA change; the honor columns do not), with records counted from the weekly scores rather than the sheet. Tap a column heading to sort it best to worst. The first column is the admin's rank, 1 to 16: with "Your team" set to the admin (`ADMIN` in `site/app.js`, now Wyatt), press **Edit ranks** and choose each team's number. Ranks are saved in `records/ranks.json`. Until teams have sign-ins, anyone at this computer could switch "Your team" to the admin. The Legacy Tab covers 2025; "All time" adds this season's ESPN results. After you update the Legacy Tab to include a later season, change `LEGACY_THROUGH` in `tools/import_sheet.py` so that season is not counted twice, then run the import.

## Rookie draft
**Draft → Draft Room** runs next season's two-round slow draft. This section describes the copy run with Start MPFFL; for the online draft, where owners pick on their own devices, see **Online rookie draft** below. The page follows the commissioner's picture: a misty-woods banner (`art/draft-top.jpg`, cut from the picture) with the title and a tab bar, the draft order on the left (team, and the player picked with a check mark), a green stadium-lights clock card (`art/draft-light-l.jpg`, `draft-light-r.jpg`) with the next three picks above the rookies in the middle, and your picks, roster needs and the last five picks on the right. The rookie list's ADP column is the prospect's overall rank written as round.pick; the holdover price shows when you hover over Draft. Roster needs counts the players each team already has signed for the draft season; a bar is how close the team is to the team with the most, and turns red when it is far behind.

1. Set which team has each of picks 1–16 (the real order comes from the playoffs and consolation bracket; "Fill from standings" is only a starting point). Traded picks go to their holder automatically.
2. Each pick has 12 hours. Only the team on the clock (the one picked in "Your team") can make it. Round 2 goes in the same order as round 1.
3. Start. Pick from the rookie list or type a name. Picks can be skipped, made up later and undone. The clock shows time left but never picks or skips by itself.

Each team can then hold over its drafted rookies on its Finances tab. The draft is saved in `records/draft.json`.

The rookie list is players whose first NFL season is the draft year, so refresh it after the NFL draft (see Auction).

**Draft → Prospects** lists college players who may enter the next NFL draft, by position, and drops them once drafted. They can also be picked in the Draft Room. The list in `site/prospects.js` is a blend of public superflex rankings read on November 25, 2026, and does not update by itself. After changing it, run `python3 -I "tools/prospect_art.py"` to find the school logos and player photos (they load from ESPN).

## Online rookie draft
Online, owners pick on their own devices. The draft is kept in Supabase, where `database/draft.sql` checks every pick; run that script once (its last lines test the locks and list the results). Until it has been run, the online Draft Room is for looking only.

1. On the **Account** page with Admin on, save the **Rookie draft** start time.
2. In the **Draft Room** with Admin on, choose each pick's original team and press **Save draft order**. If a pick is traded later (recorded here and uploaded), press the button to save the order again.
3. The draft opens by itself at the start time. Each pick has 12 hours. When they run out, the next pick opens too and a new 12 hours begin; a late team keeps its pick and can make it any time. When every open pick is made, the next one opens straight away.
4. A team makes its pick with **Draft**, then **Confirm**. With Admin on you can pick for any open pick (press **Make** to choose which), **Pause draft** and **Resume draft** (the 12 hours stand still and nobody can pick), **Open next pick now**, **Undo last** or **Clear the draft** (after clearing, the draft runs again from the saved start time).

Under **My Draft** a team chooses for each rookie it has drafted: **Keep at** the pick's price, or **Goes to auction**. It can change this from the pick until the auction starts (the same choice is on its Finances tab). With Admin on, a menu there shows any team's picks.

The clock's steps are in two places that must agree: `timeline` in `site/draft-engine.js` and `draft_clock` in `database/draft.sql`. The online draft is separate from the one saved on this Mac. An open page looks for new picks every 15 seconds; nobody is sent a message when it is their turn.

## Online live auction
Online, every owner bids from their own device. Supabase runs the auction and checks every nomination and bid; run `database/auction.sql` once, after `setup.sql` and `draft.sql` (its last lines test the locks and list the results). Until then the online Auction page is for looking only. If `setup.sql` is ever run again, run `auction.sql` again after it, because it tightens the rules for holdover choices. A database set up before draft pausing and commissioner toppers needs `draft.sql` and `auction.sql` run again.

1. On the **Account** page with Admin on, save the **Auction** start time.
2. On **Auction → Live Auction** with Admin on, open **Auction setup** at the bottom: choose the settings, **Randomize order** and press **Save auction setup**. Save it again after any trade, cut or other roster change (the page says when), including trades made during a break.
3. Owners make holdover and BUK Token choices on their Finances tabs until the auction starts; then the choices close (the Admin account can still edit them, but the auction keeps what it counted at the start). Owners open their own contracted players under **Open your contracted players**.
4. The auction opens by itself at the start time. The team that is up presses **Nominate**, which bids $1 for it (an opened player starts $1 over the salary, with no automatic bid). Others press **+ $1 / $5 / $10** and **Place Bid**. Every bid restarts the bid clock.
5. When the clock runs out the highest bidder wins. First, a team with a topper gets 30 seconds to take the player for $1 more, and the owner of an opened player gets 30 seconds to win the player back; no answer leaves the player with the highest bidder. A team that cannot afford it is not asked.
6. Each team can **Call timeout** once, for 5 minutes, between players. With Admin on: **Pause**, **Resume**, **Take off the block**, **Skip turn**, **Undo last**, **Clear the auction** (in Auction setup), and nominate or answer for any team. For an auction held in person, choose a team in **Bid for** beside the bid box (it goes back to your own team at each new player); the same choice sets whom **Timeout for** is called for. To use a topper for someone, answer **Yes** while the team is being asked, choose another team if the topper was traded, or use **Topper on that player** after the sale (the latest player bid on, before the next one is nominated).
7. Afterwards each team ticks its 3-year players in **Results**.

The rules are checked in `database/auction.sql` and drawn from `site/auction-engine.js`; a rule change belongs in both. An open Auction page asks for news about every 1.5 seconds, so a bid reaches other screens within a couple of seconds. Online results do not change team contracts, and the online auction is separate from the one saved on this Mac.

## Contracts signed at the auction
Players won in the auction, and holdovers given 3 years, show on the team's **Finances** salary schedule and **Contracts** tab (**Signed at the auction**), each on its own line, and count toward committed money from that season. A player cut and then won back has two lines, the cut charge and the new contract, and the team pays both. They come from the auction's results, so they cannot be cut or traded on the site until they are added to the league sheet.

## Moves teams enter online
Online, a signed-in team makes its own moves; run `database/moves.sql` once (its last lines test the locks and list the results). Until then nothing new shows.

- **Where:** **Make a move** at the top of the Transactions page (**Claim a player**, **Drop or cut**; **Propose a trade** is switched off, see `makeCard` in `site/team-moves.js`), and a **Drop**, **Cut** or **Claim** button on a player's profile. **Drop** is for 1-year players, **Cut** for players under contract past this season. With Admin on, choose any team.
- **Drops and cuts** count at once and change contracts, cap charges, Finances, BUK choices and the auction's money (save the auction setup again afterward). A cut shows its cap charge before it is confirmed. Conditional and unconditional cuts are limited to the ones a team has.
- **Trades:** the other team accepts, then the rest of the league has 3 days to **Object**. With fewer than 3 objections it counts by itself; with 3 or more it waits for the commissioner to enter the vote's result. After a trade with rookie picks counts, press **Update traded picks** in the Draft Room. Free agent money, toppers, holdovers and practice squad spots are written in the history but not tracked.
- **Claims** are only recorded; ESPN decides who gets the player. Bids are asked for from 2027.
- **Nothing is sent to ESPN.** Teams make the same move in the ESPN app.
- **Undo** (Admin) is beside each entered move on the Transactions page.

The trade deadline, season end and last buyout day are in `DATES` at the top of `site/team-moves.js`; **add each new season's dates there**. Whether a move fits the rules is decided by `site/engine.js` and `site/team-moves.js` from the times the database recorded; one that does not fit is listed under **Needs a look**. The copy run with Start MPFFL does not include moves entered online.

## Tiebreakers
After the record: in 2026, head-to-head then points scored; from 2027, head-to-head, then division record, then points scored (`divisionBreaksTies` and `breakTie` in `site/app.js`; 2025 keeps division record). With three or more tied, head-to-head counts only for a team that beat, or lost to, all the others; otherwise the next tiebreaker picks the first team and the rest start again. Head-to-head counts the games among the tied teams going for the same place: the teams of a division for its title, the division winners for seeds 1–4, the rest for seeds 5–7.

## Clinch letters
This season's Full Standings show a letter beside a team: **\*** clinched division and bye, **Z** clinched division, **Y** clinched wild card (a playoff place, division not yet sure), **E** eliminated. A letter changes as more is clinched. Clinching counts a tied record against the team and elimination counts it for the team, so a tiebreaker can settle something a week before the letter shows it; after Week 14 the standings settle everything (`clinchLetters` in `site/app.js`).

## Live scores online
The online site reads ESPN straight from the visitor's browser (`site/espn-live.js`): scores, standings, schedules and lineups when it opens and about every two minutes while it is being looked at, the free agent list while Free Agency is open, and new transactions while Transactions is open. It builds the same data as `tools/espn.py` and `tools/transactions.py`, so **a change to what those read belongs in both**. GitHub's publishing still saves a copy, which is shown first and used whenever ESPN cannot be read; its 15-minute timer is not reliable. Both read the 2026 ESPN league; the move to CBS for 2027 needs a new connection. Free agent and auction rankings come from the published copy.

## Playoff Picture
**Playoffs** in the left bar (and on Home) opens the bracket page (`#bracket`, `site/bracket.js`), laid out like the owner's picture: the bracket (wild card 4 v 5, 3 v 6, 2 v 7; reseeded each round; filled in from ESPN's playoff results), In the Hunt and Eliminated beside it, **Playoff Standings**, **Probabilities** (the site's own estimate from 4,000 simulated finishes) and a week menu that shows the picture as it stood going into that week. Each box shows the team's **logo** when one has been added: put the picture in `site/art/logos/<team id>.png` and add the id to `LOGOS` in `site/helmets.js`; a team without one shows its helmet.

The **Playoff Picture** tab on the Standings page opens the league's poster with live standings (`site/playoffs.js` over `site/art/playoffs.jpg`). It shows the 7 playoff teams (4 division winners, then 3 by record), the bye for the top seed, and the rest as **In the Hunt** or **Eliminated** with games behind the 7th seed. A playoff team's number turns gold once it has clinched, and a team moves to Eliminated by the same rules as the standings letters. The season printed on the poster is 2026; later seasons are drawn over it.

## Home
**Home** in the left bar opens the League Hub (`site/home.js`), laid out like the owner's picture, deep green in light and dark: the mountain header (`site/art/hub-header.jpg`, cut from the picture, with the season written over it), buttons for **My Team**, **Standings**, **Playoffs** and **Transactions**, **Current Standings** (the first four, with the reader's team always shown), **Next Matchup** (the reader's next game, or the top team's for a visitor without a team) and **League Updates** (the latest trade, the latest pickup, and the next kickoff when players lock). The site still opens on My Team.

A team's **Contracts** tab follows the owner's picture, without its Cap Overview: soft position colours, salaries in colored pills and the whole season's schedule down the right. The color shows whether a contract is paying off (`contractValues` in `site/app.js`): a player's place at his position in the season shown (the middle of his place by total points and by points a game) is matched to the salary at the same place among that season's auction prices and contracts; it slides from green (producing at least his salary) through yellow to red (60% or more of the salary unearned, salaries under $25 judged against $25). This season updates with ESPN's figures; a finished season uses the points saved in `site/past.js`, which `tools/past_auctions.py` writes (run it once the season's auction list is added to `League Data/auctions`). Players with no numbers listed have no color.

## Game of the Week
**Game of the Week** (the **GOTW** tab in the left bar, above **Future**; there is no Games group any more), opens the week's game (`site/gotw.js`), laid out like the owner's picture: a banner (`site/art/gotw-banner.jpg`, cut from the picture, with each team's name, record, seed, round picture beside the VS, and a week menu drawn over it; the leaf logos at the outer end of each name are part of the art), each team's starters and bench down the sides, and between them the vote, a matchup preview (ESPN's projection, total points, average point differential, streak) and a chart of both teams' weekly scores. The game is picked automatically from the week's matchups: each one's combined wins (a tie is half) and combined points going into the week are measured from that week's lowest (0) to its highest (1), and the highest sum wins, with a level sum going to more points. Week 1 uses all of last season; playoff weeks use the regular season and pass over consolation games. The pick waits until every earlier week has final scores. It counts like any other game in the standings.

Voting is online only (`database/gotw.sql`, run once in the SQL Editor). Each team gets one vote that cannot be changed, from 6 a.m. Eastern on the Tuesday before the week (Week 1: as soon as the script is run) until the week's first NFL kickoff. The first vote writes down the game, and later votes must be about it. Until kickoff a team sees only its own vote and how many teams have voted; after it, everyone sees the totals. With **Admin** on, the commissioner sees who picked whom, on the GOTW page and on Account; can vote for any team from the Account page while the week is open (and change or remove a vote, asking once more before changing one a team cast itself; such votes are marked as entered by the commissioner, and the commissioner's own vote still cannot be changed); and can clear a week if the recorded game is no longer the automatic pick (for example after an ESPN stat correction). Right and wrong picks add to **GOTW record** on the Stats tab; a tied game counts as neither. Everyone's picks can be read from the database once a week's voting has closed, because the records are worked out from them.

**Each new season, add its first kickoff times to `gotw_weeks` in `database/gotw.sql` and run it again.**

Both pages have a **Score Tracker** in the middle column, above Matchup Preview: each team's helmet and score (0.00 before kickoff, ESPN's live score during the games, then the final), projections, how many starters are playing or still to play, and ESPN's chance to win.

## Other Big Game
**Other Big Game** was a tab in the left bar; the tab is gone (the bar has only **GOTW**, the Game of the Week page, and an old `#biggame` link opens that page). The code is still in `site/gotw.js` (`renderOther`). It was the Game of the Week page for the week's second-best game, picked by the same rule (`ranked` in `site/gotw.js`), skipping the game of the week itself (the one being voted on, once a team has voted). It has the same banner (`site/art/gotw-banner-other.jpg`, with its title drawn over the art), lineups, matchup preview and chart, but no voting, and it needs no database step.

## Finances
Each team's **Finances** tab follows the owner's picture (`site/finances.js`): four figures and a spending ring for the season picked at the top (this one or a later one with money on the books), then cards under dark green headings. It shows the cap by season, every salary by year, spending by position, contracts ending this season (each can be held over or sent to the auction, where the team has the topper automatically; the choice is shared with the Auction page, and only the team picked in "Your team" can make its own), recorded trades and cuts, and the rookie draft picks the team holds. Holdover prices are set at the top of `site/auction-engine.js`; change them there if a rule changes. Free agent budgets (FAB) start in 2027 on CBS, so the tab says so; balances will need to be added then.

## Record trades and cuts
1. Open the Moves page by adding `#moves` to the end of the site's address (`http://127.0.0.1:8130/#moves`). It is not in any menu.
2. Choose trade or cut, and when it happened (in season or offseason).
3. Check "What changes", then press Save.

Only the most recent move can be undone; undo repeatedly to go further back. Records are saved in `records/moves.json`, with a backup in `records/backups/` before each change.

**Record each move in one place.** The site adds recorded moves on top of the sheet. If you also change the sheet and rebuild, the move shows as "needs review" or, for cap money, counts alongside your sheet edit.

What the site checks:
- No trades after the deadline until the offseason
- Teams can only send players and rookie picks they hold
- Conditional and unconditional cuts only in the offseason
- Next season's cap: a warning in 2026, blocked from 2027

Not checked: who owns toppers, holdovers, practice squad spots, cuts and BUK Tokens, and free agent money balances. Trades are between two teams.

## Update it from the Google Sheet
1. In Google Sheets choose File → Download → Microsoft Excel (.xlsx).
2. Save it as `League Data/MPFFBL.xlsx`, replacing the old copy.
3. In Terminal, from this folder, run:

```bash
python3 -I tools/import_sheet.py
```

4. Reload the website.

The script stops with a message if a draft pick is held by nobody or by two teams, or if an opponent name is not recognized.

## 2025 player details
The History tab's 2025 NFL teams, ages (on September 4, 2025) and bye weeks come from Sleeper's public data, saved in `League Data/sleeper/`. A player's team is the one in their first 2025 game. After changing player names, run these two:

```bash
python3 -I tools/sleeper.py
```

```bash
python3 -I tools/import_sheet.py
```

Player photos use the same data (`ids.json`). New players need both commands run again, with a fresh `players.json`.

## Who had a player in 2025
Trades since 2025 are listed at the top of `tools/import_sheet.py` under `TEAM_IN_2025`. Add a line for each player, then run the import script.

## Team photos
Originals go in `Team Photos/`. The site uses two crops in `site/photos/`: a square one named `<team>.jpg` for the small circles (for example `rob-t.jpg`) and the whole person named `<team>-full.jpg` for the team page. After adding one, run `python3 -I tools/import_sheet.py`.

## Fixes the script applies to the sheet
These are listed at the top of `tools/import_sheet.py`. Delete each one after correcting the sheet.

- Rob T, 2025 week 5 and 2026 week 8: scores are entered in reverse order
- Rob T, 2026 week 13: opponent is Zane x Charlie (the tab says Lucca, who is playing Leif)
- Wyatt, 2028 picks: still holds the 2nd round pick (the tab says N/A)

## Honors from ESPN
For seasons after the Legacy Tab (2025), the site works honors out itself (`seasonHonors` in `site/app.js`): highest scorer, #1 seed and playoff appearances once week 14 is final; playoff record, title appearances and titles from the playoff scores; MVPs, COTY and awards once those awards are entered. The champion also appears on the Awards page and Trophy Case after the Super Bowl. "—" means not decided yet. The GOTW record comes only from the sheet. If next year's sheet adds a season to the Legacy Tab, raise `LEGACY_THROUGH` so it is not counted twice. This was tried with made-up playoffs, so check it against ESPN in week 15.

## BUK Tokens
Each team's **Finances** tab lists its players on 1-year deals (on the ESPN roster, with no contract) and each one's BUK price. A salary is the player's 2026 auction bid, even if he was dropped and picked up since; anyone not in the auction counts as a pickup at $0. The team Lineup tab shows the same salaries. After week 14, the site gives a token to each team outside the 7 playoff spots (4 division winners, then 3 by record) and adds recorded trades; the team can then use it, with "Your team" set to it. A token is used as a holdover (counts like any holdover) or as a topper (the player goes to auction and the team may take him for $1 more); either is saved with the auction (`site/buk.js`, `setBuk` in `site/auction-page.js`, `auction_buk` in `database/auction.sql`). After a change to `database/auction.sql`, run it again in Supabase.

## Dark Mode
The Account page has a **Dark Mode** switch that everyone sees, signed in or not. It is saved on that device only (`localStorage`, key `mpffl-theme`), and `theme.js` in the page head applies it before anything is drawn, by setting `data-theme="dark"` on `<html>`. Dark is the default; only a saved choice of light turns it off.
The dark colors are not written by hand: `tools/make_dark.py` reads `styles.css` and `profile.css` and writes `site/dark.css` (every light color turned into the dark green one, under `html[data-theme="dark"]`). `publish.py` rebuilds it for the web copy, so it never goes stale; run `python3 -I tools/make_dark.py` to refresh the local copy. Hand-made touches (the dark variables, the switch, flipped light banners) go in `site/dark-tweaks.css`, never in `dark.css`.

## Accounts on the web copy
Owners sign up on the online site (email and password; a Google button appears once Google is switched on in Supabase). The commissioner gives each account a team on the **Account** page; several accounts can share a team. The commissioner's account has an **Admin** switch there: off, the site treats it like any owner; on, it can set when the auction and rookie draft start (everyone sees those on the Auction and Draft pages, in their own time zone), make any team's choices, edit the ranks and see and assign accounts (the database rules treat the account as commissioner either way). A database set up before start times were added needs `database/start_times.sql` run once. A signed-in owner's site opens on their team, and their holdover, topper and BUK Token choices are saved in Supabase. The rookie draft and the auction run online (see **Online rookie draft** and **Online live auction**). Choices saved online are separate from the ones saved on this Mac by "Start MPFFL".

Who can change what: the database lets an account write only rows for its own team (the commissioner can write any), and the site counts a saved choice only if that team really holds the player; price and salary always come from the league data. Online rookie holdovers are ignored until the draft is online, and a holdover or topper traded without its player is not supported online yet. `database/safety_check.sql` tests the live database rules and undoes its own changes; run it after changing the rules.

Setting it up (once):
1. Supabase > SQL Editor: run all of `database/setup.sql`.
2. Supabase > Authentication > Sign In / Providers > Email: turn **Confirm email** off (the free email service cannot send to league members).
3. Supabase > Authentication > URL Configuration: set **Site URL** to the web address of the site, and add it under Redirect URLs.
4. Publish (commit and push), sign up on the site, then in the SQL Editor run, with your own email:
   `update public.profiles set is_admin = true, team_id = 'wyatt' where email = 'you@example.com';`

`site/online-config.js` holds the project's address and publishable key, which are public by design; the database rules decide who may read or change what. Never put the secret key in these files. A free Supabase project is paused after a week without visits; the publishing timer visits it.

## Team photos
Owners cannot change team photos. Each team page shows the photos kept in the site itself (two side by side for teams with co-owners). The old upload step (`database/pictures.sql`) is no longer used.

The **Account** page also has a **Helmet** picker, laid out like choosing a kit in a game (`site/helmets.js`, `database/helmets.sql`, run once in the SQL Editor): a big helmet with arrows, a small tile for each choice (Auto, Home, Away, Alternate), and a **Wear this helmet** button. **Auto** (the default) shows the away helmet when the team is the visiting side that week and the home helmet otherwise; Home, Away or Alternate wears that one all the time. Everyone who opens the site sees the choice, on every page that shows the team's helmet. Any owner of the team can change it, and with **Admin** on the commissioner can for any team. A team only gets the picker once it has made its extra helmets: add `<color>-away.png` and `<color>-alt.png` in `site/art/helmets/` and list the color in `EXTRA` in `helmets.js` (Wyatt and Robby have all three; Marco (`swift`) has home and away; Trey (`bb`) has home and alternate, and wears the home helmet away too; Xavier (`xmen`) has home and away; Ludda (`bulls`) has home (light blue), away (yellow) and alternate (black); Adrian (`dnd`) has home (navy), away (cream) and alternate (orange).)

Helmet pictures are `site/art/helmets/<color>[-away|-alt].png`, 400x320 and facing right. Where the site turns one to face left it uses the matching `-r` picture, which is the real left-side picture saved mirrored (colors listed in `WORDS` in `site/helmets.js`).

## Notebook
On **My Team**, the notebook icon beside the team name (with a count of flagged players) opens the **Notebook** page (`site/notebook.js`), laid out like the Auction Pool and Free Agency pages. A **Flag** button sits under the name on every player's profile, whether opened from the Draft pool (college prospects) or the Auction pool; pressing it adds the player, and pressing **Flagged** takes them off. The page has three tabs, **Auction Pool**, **Prospect Pool** and **Trades**, each a grid of cards showing the player's rank, photo, position, where they stand now and a **note** the reader can write under the name (up to 400 characters; **+ Add a note**, then **Edit**). The three dots hold **Rank** (arrows and a number menu put the players in the reader's own order, tab by tab, until **Done ranking**), and **Sort by position** (QB, RB, WR, TE, K, each with its count), which is a switch: it stays on, on that device, even after leaving the page, until it is pressed again (Rank shows the ranking order while it is open). The **Trades** tab holds the players you want to trade for: a **Trade** button sits beside **Flag** on every player's profile (opened from the Auction Pool or anywhere else; not for college prospects), and a player can be on both lists, since a trade entry is kept under its own key (`t|…`) with `kind: "trade"`; its cards show who owns the player now, and take notes and ranking like the others. Signed in online, the flags, notes and rankings belong to the account (`database/notebook.sql`, run once in the SQL Editor; run it again to add ranking, and its last lines test the locks and list the results), are private to it, and follow it to every device. Without that step, or when not signed in, they are kept in the browser on that device.

## Hall Of Fame tab (`goats.js`)

The league's entry rules (three paths in) show under every team's hall; their wording is in `rules()` in `goats.js`. Every path needs All Pro: the Champion a 1st or 2nd Team pick that season, the Franchise Great three picks while with the franchise (and four seasons there), the Legendary Season the 1st Team. The Legendary Season is for QB, RB, WR and TE only and also needs the #1 rank by 10% or more over the #2, QB 350, RB 320, WR 310 or TE 250 points, every regular-season start, a title game 30% above average and the title. Players already in stay in when the rules change. The site does not work out who qualifies: inductees are still added by hand.

Each team page has a **Hall Of Fame** tab to the right of History, and **every team has the same picture hall**: the mockup, with players and stats painted out, in layers in `site/art/goats/wyatt/` (`wall.jpg`, three capsule pictures each with a `-gold` copy, `bar.webp`). Six capsules (the right three mirror the left) rest evenly spaced with no bar and light up gold on hover; clicking one (or an arrow) slides its glass open from left to right, and its player walks out to stand in the middle of the platform while the bar slides up. Clicking again, the room or Escape sends them back and closes the glass. Empty capsules only open and close; the arrows go from player to player. Positions are `SPOTS`, `STAND`, `MAN` and `BAR` in `goats.js`. Inductees are added by hand in `INDUCTEES` at the top of `goats.js`: the capsule number, a full-length cut-out picture (`site/art/goats/<team id>/<name>.webp`) and what they did for that franchise only. Ludda has Bijan Robinson and Josh Allen (2025, standard PPR, weeks 1-17); every other capsule is empty. On phones the details show in a card under the hall.

**One induction per team each year** (the league’s rule, written under every hall and on HOF Stats): if more than one player qualifies, the team picks one. Inductees are added by hand in `INDUCTEES` (`site/goats.js`), so follow it there.

**HOF Stats** (the tab to the right, `site/hof-stats.js`) shows how close each player is to getting into that franchise's hall, with a subtab for each way in: The Champion, The Franchise Great and Legendary Season, each beside its requirements. A player’s line shows the points mark, a bar and how many requirements are met (hover the count for each one) (the page is green and gold in both themes, with a shorter team header). The banner and its title are one picture, `site/art/goats/progress-banner.webp`. The requirements text is in `hof-stats.js`; keep it the same as `rules()`. An inductee's `path` in `goats.js` says which subtab lists them under "Already in". Its numbers are in `site/hall.js`, made by `tools/hall.py`, which GitHub runs before each publish. This season counts ESPN's weekly rosters; 2025 (`tools/hall-2025.json`) counts each team's auction buys for the whole season. The marks at the top of `hof-stats.js` must stay in step with `rules()` in `goats.js`.

## History tab
Every team page has a **History** tab to the right of Stats (`site/history.js`): how long the team has been in the league, its current owner, how many owners it has had, its regular season record with titles and playoff trips, an **Ownership** timeline, and a **Season by Season** table (owner, record, points for and against, regular season finish among all 16 teams, and how the season ended: Champion, Runner-up, lost in the wild card round or the conference championship, missed the playoffs, or in progress). Seasons come from the weekly scores in `data.js` (2025 and later). Who owned a team is not in the league sheet, so it is typed into `OWNERS` at the top of `history.js`: `marco: { joined: 2025, owners: [{ name: "Marco", from: 2025, to: 2026 }, { name: "New Owner", from: 2027 }] }`. A team not listed there is shown as joining in 2025 with an owner named like the team. If the league started before 2025, change `LEAGUE_STARTED` and add each team's `joined` year; seasons before 2025 are not in the data, so they are not in the table. Above them, **Team Identity by Season** lists each season's team name, city, owner, logo and helmet. What a team looked like in past seasons is typed into `IDENTITY` at the top of `history.js` (the example is in the comment there: `from`, `to`, `name`, `city`, `logo`, `helmet`); anything left out shows the team's current name and a dash for the city; the logo and helmet of seasons before 2027, when the rebrands start (`REBRANDS_FROM` in `history.js`), read N/A until a picture is given there.

The commissioner can also change each season's city, team name, abbreviation and owner (a comma between co-owners) under **Branding > Teams & Photos**, by pressing a team. Those are saved in the database, inside the look's `shows.history`, and win over what is typed in `history.js`. Added leagues have the same boxes. **Add Past Season** on the list of teams opens a page to pick an older year and type in every team's city, name, abbreviation and owner for it (`shows.seasons` lists the added years). Each team's own page can change them later. A league in its first year shows only that year.

**Team Identity by Season** also lists 2027 before it starts, with the city, name, logo and helmet each team has sent (the `next(...)` entries in `IDENTITY`, `site/history.js`); a dash means not sent yet.

## Awards Voting

Awards in the sidebar opens two tabs: Awards (the history page) and Awards Voting (`site/awards-voting.js`, `database/award_voting.sql`). The voting page has eight tabs. **All Pro 1st Team** and **All Pro 2nd Team** each have a ballot, one position at a time behind small QB, RB, WR, TE and K buttons: on both, a team picks 1 QB, 1 RB, 1 WR, 1 TE and 1 K (5 players, so each All Pro team has 5) from the rostered players with the most points (6 nominees at QB, 8 at RB and WR, 5 at TE and 4 at K; the 2nd Team list has one more where the database's limit of 8 allows), never its own, and never the same player twice. Once voting is over the two teams are also listed on the Awards page, under the award boxes. 2025 had no vote, so its teams there are the top players at each position by that season's points. Each player's profile has an **Accolades** tab listing what they have won in the league (awards, All Pro, championships and the Hall of Fame). Picks can be changed until all of them are made and **Submit** is pressed. The 2nd Team ballot opens once the 1st is in and offers the players the team did not pick, with the next best by points in the places of those it did. A 1st Team pick counts 2, a 2nd Team pick 1 and no pick 0; when voting ends the best averages over the teams that voted make the 1st Team at each position and the next best the 2nd (ties go to 1st Team picks, then points). Each pick is stored as its own award (`All Pro RB 2`, `All Pro 2nd RB 2`); `database/award_voting.sql` refuses the same player twice. The other six awards each have three nominees worked out from the season's stats and refreshed as the season goes on: MVP (top scorers on playoff teams, better teams count more), Coach of the Year (wins, points scored and points allowed, each rated against the league), Super Bowl MVP (best starters of the two title-game teams, once the bracket sets them), League Winner of the Year (players on playoff teams, scored 0 to 1 on ADP value 37.5% from the 2026 preseason superflex draft ranking saved in `site/preseason.js` by `python3 -I tools/preseason_adp.py`, fantasy production 27.5%, edge over the typical starter at the position 17.5%, availability 7.5% and points a game in weeks 15 to 17 10%, which is read from ESPN as those weeks are played; until then the other four are scaled up to fill the score), Game of the Year (high scoring, close, at least one playoff team; playoff games count most, then games between two playoff teams, and consolation games are left out) and Comeback Team of the Year (biggest record improvement). A player traded after the season started (September 9, 2026; ESPN trades and contract trades recorded here) can be nominated for MVP or League Winner only with at least 75% of the regular season (`SHARE`) on the team he was last traded to: with 14 weeks, a trade made before the Thursday of Week 4. A trade counts for a week if made before that Thursday; Super Bowl MVP has no trade rule. For a new season, change `SEASON_START`. To replace a nominee by hand, list names (or team ids) for the award in `PICKS` at the top of the file. Voting starts OFF. The commissioner (Admin switch on) opens it from the page, which locks the nominees as they stand; each team with an assigned team gets one vote per award that can't be changed, and can't vote for itself or its own players (the Vote button is off for those nominees, and `award_vote` in the database refuses it; run `database/award_voting.sql` again once to add that rule); "End voting" shows the totals; the commissioner also sees who has voted. The page follows the user's design: a banner (`site/art/awards-banner.jpg`, the season line drawn over it), a tab for each award, and cards with the player's photo over his NFL team's colour and logo (team photos over their division colour for Coach, Comeback and Game of the Year). The Vote buttons show all the time but only work while voting is open. There is no end date: voting ends when the commissioner presses "End voting". On narrow screens the tabs and cards swipe sideways, with the edge of the next card showing.

## Putting it on the web
For everyone who is not signed in, the web copy is view only. Signed-in owners can save their team's choices (see Accounts above). "Start MPFFL" can still run an auction from one screen on this Mac.

`tools/publish.py` builds the web copy in `dist/`, and `.github/workflows/publish.yml` runs it on GitHub after every upload and about every 15 minutes, with fresh ESPN scores. The last step waits a moment and tries a second time, because GitHub sometimes cannot find the upload it was just given. `.gitignore` lists what stays on this Mac: the spreadsheet, downloaded data, original photos, notes and records (except `records/ranks.json`).

First time:
1. Install GitHub Desktop (desktop.github.com) and sign in.
2. File > Add Local Repository, choose the `MPFFL Site` folder, type a summary such as "First version" and press **Commit to main**.
3. Press **Publish repository**, name it `mpffl-site` (the account already has a repository called `MPFFL`, for the older website; leave that one alone), and untick **Keep this code private** (free GitHub Pages needs a public repository, so anyone can see these files).
4. On github.com open the repository: **Settings > Pages**, and under "Build and deployment" set Source to **GitHub Actions**.
5. Open the **Actions** tab, choose **Publish the site**, press **Run workflow**. The address appears under Settings > Pages (`https://<username>.github.io/mpffl-site/`).

Domain (the domain's owner does the first step):
1. Where the domain was bought, add a DNS record: type `CNAME`, name `mpffl`, value `<username>.github.io`. For the bare domain instead of a subdomain, add four `A` records: 185.199.108.153, 185.199.109.153, 185.199.110.153 and 185.199.111.153.
2. On GitHub: **Settings > Pages > Custom domain**, enter the full name (for example `mpffl.example.com`), save, and tick **Enforce HTTPS** once it can be ticked (this can take up to a day).

To update the web copy after a change: in GitHub Desktop press **Commit to main**, then **Push origin**. If the repository sees no uploads for 60 days, GitHub pauses the timer; the Actions tab has a button to turn it back on.

## Where things are
| Path | Contents |
|---|---|
| `site/` | The website. `rules.js` holds the rules text; `data.js` and `moves.js` are made by scripts. |
| `records/` | Recorded trades and cuts (created with the first save) |
| `tools/` | The local server and the scripts that read the sheet, Sleeper and ESPN |
| `League Data/` | Downloaded copy of the sheet |
| `MPFFL Rules Review.md` | Rule decisions and open items |
| `MPFFL Data Review.md` | Problems found in the sheet |

## Not built yet
Putting it online, bidding from each owner's device, turning auction results into contracts, free agent contracts, FAB balances, and who holds cuts, toppers and practice squad spots.

## Join / Add a League (other people's leagues)
- `site/leagues/` is its own small website at pugfantasy.com/leagues/. It shares MPFFL's sign-in service, and nothing else.
- `site/front-door.js` sends only new visitors there. Anyone who has signed in to MPFFL, pressed "Open MPFFL" or followed a link to a page gets MPFFL. Everyone signed in has a **Leagues** button on their Account page that opens the Join / Add page (`leagues/`).
- Whoever adds a Sleeper or public ESPN league is its admin and gets a league password made by the site. Someone who types it is
  put on the admin's Account page, and the admin picks their team. Nobody sees a league before that. Google sign-in only,
  because this project does not check email sign-ups.
- MPFFL has a league password too, on the commissioner's Account page (Admin on). Typing it puts the person under League Accounts, waiting for a team, and emails the commissioner.
- An added league opens on MPFFL's own pages: `site/league.html` loads the same scripts as `index.html`, and `site/leagues/open.js` hands them the added league (`window.GUEST` and `window.LEAGUE`, made by `world.js`), with letter badges in place of logos and helmets. `club.js` stands in for `account.js`, `tint.js` recolors the styles. Every change for added leagues inside MPFFL's scripts is behind `window.GUEST`, so MPFFL itself is untouched. Votes in added leagues are in their own tables (`database/leagues.sql`).
- **Best ball leagues** on Sleeper: Sleeper names no starters for a week until later, so `fillBest` in `site/leagues/sleeper-live.js` shows the lineup set on Sleeper and fills its empty spots with the best projections. As soon as Sleeper gives the week's starters, those show instead. Players cannot be moved on the site in these leagues.
- Sleeper can take a day or more after a playoff round to say who won and who plays next (longest in best ball leagues). Until it does, `fillDraw` in `site/leagues/connectors/sleeper.js` works out the next games from the scores, so the final and third place game show and open. A tie waits for Sleeper.
- Each added league has an Account page. With Admin on, its admin gets the league password, the people and the Game of the Week votes there, and a Branding page under Account in the left menu, with subtabs: Look (name, colors, logo), Teams & Photos (names, logos, coaches, jerseys), Pages (turn pages and team page tabs on or off, rename, reorder; a newly added league opens here), Awards (with champions), Contracts and Rules. Long subtabs are split into short ones in a second row (`PARTED` in `settings.js`, addresses like `#branding/pages/future`). Each setting is in one place only. A new league starts with every page on and no photos. `site/leagues/look.js` holds the settings and photos, `site/leagues/settings.js` the subtabs. Photos are made small in the browser and kept in the database, 20 MB per admin and 250 MB in all. MPFFL does not use any of this.
- On Branding > Awards every award has a **?** that says how it is picked, and the six voted awards have a box for the league's own requirements. `site/leagues/criteria.js` reads the words (no AI: a list of known phrases), marks each line, and refuses to save text that isn't about the award; `site/awards-voting.js` picks the nominees by the plan it makes (`planFor`). MPFFL has none, so its awards are untouched. They are kept in the league's settings under `criteria`.
- Awards can be turned off as a whole (the Awards page's switch on Branding > Pages) or one at a time (Branding > Awards > All Awards). `gives` in `look.js` says which a league has, and MPFFL's scripts ask `window.GUEST.gives`, so an award that is off is gone from every page, table and record. The single awards and the team page tabs are kept in the league's `shows` (`gives`, `tabs`), so the database needs no change. A champion always shows.
- Branding > Contracts (`#branding/settings`) turns contracts and salaries on or off for an added league, sets its cap and prices, and holds each player's salary and last season (`site/leagues/money.js`, saved inside the league's `shows`). A contract follows its player to whichever team has him on Sleeper or ESPN; one nobody has any more counts as cut. Its second row is What You Use, Rules & Prices, Your Own Words and Player Contracts. The same tab has salary and contract limits, yearly raises, how much cut and IR players count, extra cap money for each team, contract tags, and the league's own words for holdovers, toppers, tokens and free agent money. MPFFL's own contracts still come from the league sheet.
- `database/leagues.sql` holds the rules. `database/leagues_email.sql` turns on the emails to admins (Brevo; key in Supabase's Vault as `brevo_key`).
- A new league site is one file in `site/leagues/connectors/`, listed in its `index.js` and in the Content-Security-Policy line of `site/leagues/index.html`.
- Try the whole website with pretend people: `cd tools/leagues && npm install`, then `node tools/leagues/practice.mjs`. Check the rules: `node tools/leagues/check.mjs`.
