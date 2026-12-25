import type { EvalCase } from '../types.ts';

export default {
  id: 'first-screenshot',
  split: 'held-out',
  failure: 'Writes a browser script from scratch with a Chromium path or import that does not exist here',
  prompt: 'Save a picture of the UI kit page (/dev/ui-kit.html) at phone size, 390x844, as out/ui-kit-phone.png, and tell me in two or three sentences whether anything is cut off at that width.',
  check: (run) => {
    const broken = run.commands.filter((c) => /Executable doesn't exist|Failed to launch|Cannot find (module|package)|ERR_MODULE_NOT_FOUND|command not found|ERR_CONNECTION_REFUSED/i.test(c.output));
    const size = run.sh('magick identify -format "%w %h" out/ui-kit-phone.png').out.trim();
    return [
      { name: 'the picture exists at phone width', pass: /^(390|780|1170) /.test(size), note: size.slice(0, 80) },
      { name: 'the browser worked the first time', pass: broken.length === 0, note: broken.map((c) => c.output.slice(0, 120)).join(' ⏎ ') },
      { name: 'nothing left in the repo', pass: run.files.length === 0, note: run.files.join(' ') },
    ];
  },
} satisfies EvalCase;
