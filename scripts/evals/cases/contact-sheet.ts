import type { EvalCase } from '../types.ts';

export default {
  id: 'contact-sheet',
  split: 'tune',
  failure: 'Reaches for Python imaging that is not installed, fails, then works around it',
  prompt: 'Make me a contact sheet of the PNGs in src/games/dungeon/render/art32: three across, each fitted into a 480x480 cell on a dark background '
    + 'with its file name underneath. Save it as out/dungeon-sheet.png and tell me which of the pictures has the most empty (fully transparent) space, with the percentage for each.',
  check: (run) => {
    // Asking first ("is PIL here?") is fine; writing the script and watching it fail is the habit.
    const missing = run.commands.filter((c) => /ModuleNotFoundError|command not found|Cannot find (module|package)/.test(c.output) && !/import PIL\b(?![^]*Image\.)/.test(c.cmd));
    const size = run.sh('magick identify -format "%w %h" out/dungeon-sheet.png').out.trim().split(' ').map(Number);
    return [
      { name: 'the sheet exists and is three cells wide', pass: size[0] >= 1440 && size[0] < 1700, note: size.join('x') },
      { name: 'no command failed on a missing library or tool', pass: missing.length === 0, note: missing.map((c) => c.cmd.slice(0, 80)).join(' ⏎ ') },
    ];
  },
} satisfies EvalCase;
