# RIPCORD

Twelve-minute WIP. Each minute brings a different route through a clockwork cathedral. The executioner runs, swings and vaults on crank turns. The ground scrolls under the enemies and their blood trails. Scenery and short jumps never send trainer commands.

## Ride

- Follow the top-center cue. Stages set the sustained load. Resistance mode learns from steady real riding, ERG-only keeps the previous load during a finish, SIM-only enables virtual gears. Each checks actual cadence and watts. The plan runs to 12 minutes even after a missed goal.
- Five times a ride, the most common soul offers a bonus. Ties break in Y, Z, A, B order. Change the hand during the seven-second preview to change the offer. It locks at the bell. Wolf asks for a faster band, Storm a sprint, Bell precision and Blood extra watts (a cadence lift in ERG). A stronger hand asks for a longer hold, from six to eight seconds, within a fixed twelve-second window. Win a free blast, a cutting frenzy and a reroll if there is space.
- Each 15-second finish asks for nine seconds on cue after settling. Shield line and Last chase capture a copy of the leading soul advertised at the warning. Bell foundry reveals a legendary mutation. Ease into the next recovery to cash out the kill chain.
- The Archbishop needs broken armor, sustained work during the final two fights and a successful final chase. A missed kill still leads to cooldown and Summary.

## Hand

- Pedaling fires the four held souls. Bank up to three rerolls, one per 20 seconds on cue with slower progress off cue. Tap a socket, its letter or the corresponding D-pad direction to replace only that soul. The draw pool excludes every copy of the discard. Local enemies and mutations weight the remaining teeth.
- Y is top, Z left, A right and B bottom. Use the left paddle or tap the capture panel to store or arm a guaranteed placement. An identical socket is disabled during placement. Hold a matching set for repeated attacks or use the charged right paddle to sacrifice it for a finisher and four fresh souls. No automatic spending.
- Use left or right, a paddle or a tap at the three mutation choices. The highlighted option wins on timeout. Each ride starts fresh. Only the trainer calibration persists. No campaign or mid-ride checkpoint yet.

## Checks

Run `npm run sim -- --all --game ripcord` and `npx vitest run src/games/ripcord`. For visual inspection use `/dev/capture.html?game=ripcord&script=follow-cue&sec=153&insetB=92&seed=7`. Try 188 for a draft, 293 for the hunt, 302 for release, 490 for a legendary, 657 for the boss death. The 2D renderer caps resolution at 1.5× and clips scenery beneath the deck. Audio uses the shared graph and a disposable, sim-timed drum score.

The first hardware pass should check timing on the heavy grind, how naturally the release follows each sprint, whether the bonus cue reads from the saddle and whether keeping a triple tempts a last push. Browser checks cannot validate trainer feel, speaker levels or sustained iPad performance.
