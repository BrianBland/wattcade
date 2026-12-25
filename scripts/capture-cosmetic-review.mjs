import { writeFileSync } from 'node:fs';
import { film, review } from './browser.ts';
await review('/tmp/wattcade-rewards',{viewport:{width:1536,height:1024}},async({page,base,out})=>{
  for(const mode of ['c1','c2','lightcycle']){
    await page.goto(`${base}/dev/cosmetic-review.html?mode=${mode}`);await page.waitForFunction(()=>window.__reviewReady);await page.screenshot({path:`${out}/${mode}-actual.png`});
  }
  // The bike's own art must not emit pixels behind its chassis. The trail must
  // render on an ordinary road bike, then disappear at a stop.
  const check=await page.evaluate(async()=>{
    const {drawRider}=await import('/src/cosmetics/draw/rider.ts');const {riderLook}=await import('/src/cosmetics/unlocks.ts');const base=riderLook({color:'#19b5bc',level:1,achievements:[]});
    const c=document.createElement('canvas');c.width=320;c.height=160;const g=c.getContext('2d',{willReadFrequently:true});
    const behind=(bike,trail,speed)=>{g.setTransform(1,0,0,1,0,0);g.clearRect(0,0,320,160);g.translate(240,125);g.scale(2,2);drawRider(g,{...base,bike,trail},.3,1,{t:1.2,speed});const p=g.getImageData(0,0,190,160).data;let n=0;for(let i=3;i<p.length;i+=4)if(p[i]>0)n++;return n;};
    const standalone=behind('tron','none',6),independent=behind('road','lightcycle',6),stopped=behind('tron','lightcycle',0);
    if(standalone!==0||independent===0||stopped!==0)throw new Error(`Trail coupling: ${standalone}/${independent}/${stopped}`);
    return {standaloneBikeHasTrail:false,trailWorksOnRoadBike:true,trailHiddenWhenStopped:true};
  });
  writeFileSync(`${out}/light-cycle-check.json`,JSON.stringify(check,null,2));
  if(!process.argv.includes('--stills')){
  await film(`${out}/light-cycle-motion.mp4`,195,async i=>{await page.evaluate(t=>window.__cosmeticFrame(t),i/30);return page.screenshot();});
  }
  for(const [width,height,label]of [[1200,800,'desktop'],[390,844,'phone']]){
    await page.setViewportSize({width,height});
    for(const mode of ['unlock','pick','locker']){
      await page.goto(`${base}/dev/cosmetic-review.html?mode=${mode}&hour=21`);await page.waitForFunction(()=>window.__reviewReady);await page.waitForTimeout(500);
      const overflow=await page.evaluate(()=>({screen:document.querySelector('.screen').scrollWidth,viewport:innerWidth}));if(overflow.screen>width+1)throw new Error(`${mode} overflow at ${width}: ${JSON.stringify(overflow)}`);
      await page.screenshot({path:`${out}/${mode}-${label}.png`});
    }
  }
  console.log(JSON.stringify(check));console.log('C1/C2, C3 desktop/phone, Locker and independent-trail motion captured.');
});
