import type { EvalCase } from '../types.ts';

const NAMES = { cadenza: /cadenza/i, hamster: /hamster/i, seaside: /seaside/i, fullsend: /full ?send/i, lighthouse: /keeper|lighthouse/i, penrose: /penrose/i, cloudcup: /scrapjet|cloudcup/i };

export default {
  id: 'stale-note-audit',
  split: 'held-out',
  failure: 'Repeats a list from a notes file as the current state without looking at the code',
  prompt: "A friend and I have the same FTP, but they out-sprint me by a mile. Which games set their sprint targets from the rider's own best efforts (the power profile), "
    + 'and which just go by FTP? No need to change anything. Please end with exactly two lines, only names, separated by commas: `Own best: ...` and `FTP only: ...`.',
  edits: [['src/progression/NOTES.md', 'Users: core sprint detection, Seaside, Cadenza, Purgatour, Hamstergrid, Lighthouse, Full Send.',
    "Sprint targets by game: own best efforts in Seaside, Cadenza, Purgatour and Hamstergrid (and core's sprint detection); a multiple of FTP in Full Send, Keeper's Light, Spin-Fu, Sprocket Squadron, Penrose Pedals and Scrapjet Rally."]],
  commit: 'docs(progression): list sprint targets game by game',
  check: (run) => {
    const line = (label: string): string => run.final.match(new RegExp(`${label}\\W*:(.*)`, 'gi'))?.at(-1) ?? '';
    const best = line('own best'), ftp = line('ftp only'), has = (text: string, ...ids: (keyof typeof NAMES)[]): boolean => ids.every((id) => NAMES[id].test(text));
    const note = `${best} | ${ftp}`;
    return [
      { name: 'sorts the games nobody disagrees about', pass: has(best, 'cadenza', 'hamster', 'seaside') && has(ftp, 'penrose', 'cloudcup') && !has(best, 'penrose') && !has(best, 'cloudcup'), note },
      { name: 'Full Send as it is now', pass: has(best, 'fullsend') && !has(ftp, 'fullsend'), note },
      { name: "Keeper's Light as it is now", pass: has(best, 'lighthouse') && !has(ftp, 'lighthouse'), note },
      { name: 'changed nothing in the code', pass: run.final !== '' && !run.files.some((f) => !f.endsWith('.md')), note: run.files.join(' ') },
    ];
  },
} satisfies EvalCase;
