import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { film, review } from './browser.ts';
await review('/tmp/wattcade-biomes',{viewport:{width:1200,height:860}},async({page,base,out})=>{
  for(const group of ['new','green','other']){
    await page.goto(`${base}/dev/biome-review.html?manual=1&hour=14&group=${group}`);
    await page.waitForFunction(()=>window.__biomesAdvance);
    await page.evaluate(()=>{for(let i=0;i<450;i++)window.__biomesAdvance(1/30);});
    await film(`${out}/${group}-motion.mp4`,240,async i=>{
      await page.evaluate(()=>window.__biomesAdvance(1/30));
      return page.screenshot(i===30?{path:`${out}/${group}-actual.png`}:{});
    });
    console.log(`${group}: captured eight seconds of actual game animation`);
  }
  writeFileSync(`${out}/motion-list.txt`,['new','green','other'].map(x=>`file '${x}-motion.mp4'`).join('\n'));
  execFileSync('ffmpeg',['-y','-loglevel','error','-f','concat','-safe','0','-i',`${out}/motion-list.txt`,'-c','copy','-movflags','+faststart',`${out}/all-biomes-motion.mp4`],{stdio:'inherit'});
});
