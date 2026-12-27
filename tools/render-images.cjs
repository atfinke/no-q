// Rebuild the three link cards and Home Screen icons with Playwright.
// The wordmark uses the same tilted Q, spacing and colors as the toolbar.
const {chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM});
 try{
  const p=await browser.newPage({viewport:{width:1200,height:630}});
  const css=`*{box-sizing:border-box}
   body{margin:0;background:#122923;color:#f5f4e9;font-family:system-ui,sans-serif}
   main{display:grid;place-items:center;width:100vw;height:100vh;
    background:radial-gradient(#b5d9c730 2.35px,transparent 2.7px) center/44px 44px,
     radial-gradient(ellipse 640px 530px at 50% 42%,#305847,#1c3a31 62%,#122923)}
   header{display:grid;justify-items:center}
   h1{display:flex;align-items:center;gap:.185em;margin:0;font-size:147px;font-weight:820;
    letter-spacing:-.055em;line-height:1;text-shadow:0 5px 14px #071a164d}
   h1 b{display:grid;place-items:center;width:1.39em;height:1.39em;border-radius:26.67%;
    background:#d4f879;color:#10241c;font-weight:850;transform:rotate(-8deg);
    letter-spacing:normal;padding-bottom:.12em;text-shadow:none;box-shadow:inset 0 3px 2px #fff7,0 12px #8cae4a,0 24px 28px #081e1873}
   p{margin:40px 0 0;font-size:88px;font-weight:820;line-height:1.1;letter-spacing:-.035em;-webkit-text-stroke:1.5px}
   section{display:grid;place-items:center;background:#172a25;width:100vw;height:100vh}
   section b{display:grid;place-items:center;font-weight:820;line-height:1;color:#142c23;background:#d4f879;
    border-radius:22%;transform:rotate(-9deg);box-shadow:inset 0 -.12em #93b255,0 .08em .16em #04160d61;
    padding-bottom:.12em;width:68vw;height:68vw;font-size:46vw;letter-spacing:-1px}`;
  for(const [name,label] of Object.entries({home:'',challenge:'Challenge',together:'Together'})){
   await p.setContent(`<style>${css}</style><main><header><h1><b>Q</b><span>less</span></h1>${label?'<p>'+label+'</p>':''}</header></main>`);
   // Check the rotated tile as well as the lettering against a centered square crop.
   for(const part of await p.locator('header b,header span,header p').all()){
    const {x,y,width,height}=await part.boundingBox();
    if(x<315||x+width>885||y<30||y+height>600)throw Error(name+' exceeds the inset square');
   }
   await p.screenshot({path:'dist/images/'+name+'.png'});
  }
  for(const size of [180,192,512]){
   await p.setViewportSize({width:size,height:size});
   await p.setContent('<style>'+css+'</style><section><b>Q</b></section>');
   await p.screenshot({path:'dist/images/icon-'+size+'.png'});
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
