# Arcade chrome directions

Pocket Arcade is now the production default; Sunset Sprint and Coin-Op remain review-only variants. These original comparison captures use the same rider selector, ride summary and arcade menu. Layout, content, touch sizes and the higher carousel placement are shared. Current production captures are in [Pocket Arcade](../pocket-arcade/README.md).

The experiment changes four common treatments: token palette, display typography, primary-button edges, and selected/progress accents. Pocket Arcade now lives in the canonical tokens and shared DOM/Canvas primitives. The other two are still one dev stylesheet (`dev/chrome-variants.css`) activated by a query parameter; there are no new runtime dependencies. They do not yet include complete Canvas equivalents or theme persistence, so they are not settings choices.

| Variant | Changes | Tradeoff |
| --- | --- | --- |
| A · Pocket Arcade | Current mint plus warm cream/gold, heavier display type, a small pixel-star accent, tactile button edge, segmented progress | Closest to the existing direction; adds personality with the smallest visual jump |
| B · Sunset Sprint | Coral primary, italic display type, small racing stripes, tinted selection and striped progress | Sportier, with a warmer palette |
| C · Coin-Op | Lemon keys on purple ink, monospace titles/numerals, harder button edges, chunky progress ticks | Most overtly retro; the boldest departure |

## Review

| Variant | Rider selector | Ride summary | Arcade selector |
| --- | --- | --- | --- |
| A | [Full capture](https://raw.githubusercontent.com/BrianBland/wattcade/111c699e/docs/visual-polish/arcade-variants/pocket-phone-riders.png) | [Full capture](https://raw.githubusercontent.com/BrianBland/wattcade/111c699e/docs/visual-polish/arcade-variants/pocket-desktop-summary.png) | [Full capture](https://raw.githubusercontent.com/BrianBland/wattcade/111c699e/docs/visual-polish/arcade-variants/pocket-desktop-arcade.png) |
| B | [Full capture](https://raw.githubusercontent.com/BrianBland/wattcade/111c699e/docs/visual-polish/arcade-variants/sprint-phone-riders.png) | [Full capture](https://raw.githubusercontent.com/BrianBland/wattcade/111c699e/docs/visual-polish/arcade-variants/sprint-desktop-summary.png) | [Full capture](https://raw.githubusercontent.com/BrianBland/wattcade/111c699e/docs/visual-polish/arcade-variants/sprint-desktop-arcade.png) |
| C | [Full capture](https://raw.githubusercontent.com/BrianBland/wattcade/111c699e/docs/visual-polish/arcade-variants/coinop-phone-riders.png) | [Full capture](https://raw.githubusercontent.com/BrianBland/wattcade/111c699e/docs/visual-polish/arcade-variants/coinop-desktop-summary.png) | [Full capture](https://raw.githubusercontent.com/BrianBland/wattcade/111c699e/docs/visual-polish/arcade-variants/coinop-desktop-arcade.png) |


- [Three phone rider selectors](https://raw.githubusercontent.com/BrianBland/wattcade/111c699e/docs/visual-polish/arcade-variants/phone-riders-comparison.png)
- [Including the current theme](https://raw.githubusercontent.com/BrianBland/wattcade/111c699e/docs/visual-polish/arcade-variants/phone-riders-baseline.png)
- [Three desktop ride summaries](https://raw.githubusercontent.com/BrianBland/wattcade/111c699e/docs/visual-polish/arcade-variants/desktop-summary-comparison.png)
- [Three desktop selectors](https://raw.githubusercontent.com/BrianBland/wattcade/111c699e/docs/visual-polish/arcade-variants/desktop-arcade-comparison.png)

The captures use production components over the actual renderer, with identical synthetic rider/session data and a fixed clock. The rider XP fixture is set to 62% so the progress treatments are visible. Controller/effort colors are left semantic; the variants do not add persistent HUD strips, big touch controls or decorative animations.

To reproduce, run Vite and open `/dev/chrome-review.html?game=warmup&manual=1&fake=0&legend=0&proof=1&view=riders&variant=pocket`. Use `sprint` or `coinop`, and `summary` or `arcade` for the other screens. Omitting `variant` (or using `pocket`) uses the Pocket Arcade default. `review.html` assembles the captures; it accepts `view=summary`, `view=arcade`, `desktop` and `baseline` flags.

Validation: typecheck passes. Twelve browser checks (baseline plus three skins at 320×568, 390×844 and 1180×820) confirm no horizontal overflow, 44px buttons and working rider selection. The capture pass also exercised the summary and selector on phone and desktop without runtime errors. These results describe the original comparison captures. Current Pocket Arcade production validation is documented in its linked review.
