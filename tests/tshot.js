const {chromium}=require('playwright');
(async()=>{
  const b=await chromium.launch(); const p=await b.newPage({viewport:{width:980,height:1100}});
  const errs=[]; p.on('pageerror',e=>errs.push('PAGEERROR '+e.message));
  await p.addInitScript(()=>{ try{ localStorage.setItem('visionKey','OLDKEY'); }catch(e){} });   // 前に鍵を入れていた人
  const sent=[]; p.on('request',r=>{ if (/vision\.googleapis/.test(r.url())) sent.push(1); });
  await p.goto('file://'+__dirname+'/../index.html'); await p.waitForTimeout(800);
  await p.evaluate(()=>{ songs=[]; playlists=[]; go('new'); });
  await p.waitForTimeout(400);
  console.log('新規登録の見出し:', (await p.locator('#view h2').allInnerTexts()).join(' / '));
  // 偽の写真を2枚入れる
  await p.evaluate(()=>{
    const mk=(txt)=>{const c=document.createElement('canvas');c.width=600;c.height=200;
      const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,600,200);
      x.fillStyle='#000';x.font='28px monospace';x.fillText(txt,20,60);
      return new Promise(r=>c.toBlob(bl=>r(new File([bl],txt+'.png',{type:'image/png'})),'image/png'));};
    return Promise.all([mk('C  G  Am  F'),mk('page2')]).then(fs=>takeShots(fs));
  });
  await p.waitForTimeout(500);
  console.log('ページ数:', await p.locator('.shot').count(), '/ 番号:', (await p.locator('.shot .pno').allInnerTexts()).join(','));
  await p.screenshot({path:'shot1.png', fullPage:false, clip:{x:0,y:0,width:980,height:900}});
  // 並べ替え
  await p.locator('.shot').nth(0).locator('.mini', {hasText:'→'}).click(); await p.waitForTimeout(300);
  console.log('入れ替え後の名前順:', await p.evaluate(()=>shots.map(s=>s.name).join(',')));
  // 1枚外す
  await p.locator('.shot').nth(0).locator('.mini', {hasText:'×'}).click(); await p.waitForTimeout(300);
  console.log('外したあと:', await p.locator('.shot').count(), await p.evaluate(()=>shots.map(s=>s.name).join(',')));
  // Google の鍵を使う読み取りはやめた（2027-01-02）。鍵の欄はなく、前の鍵も消え、写真は外へ送らない
  await p.evaluate(()=>{ go('list'); toggleSettings(); }); await p.waitForTimeout(900);
  console.log('鍵の欄:', await p.locator('#vkey').count(), '/ 前に入れた鍵:', await p.evaluate(()=>localStorage.getItem('visionKey')));
  await p.evaluate(()=>go('new')); await p.waitForTimeout(400);
  console.log('文言:', (await p.locator('#view .sub').allInnerTexts()).find(t=>t.includes('手書き')).replace(/\s+/g,' '));
  await p.evaluate(async ()=>{ window.loadLib = async ()=>{}; window.Tesseract = {recognize: async ()=>({data:{text:'C  G'}})};
    const c=document.createElement('canvas'); c.width=60; c.height=40; const bl=await new Promise(r=>c.toBlob(r,'image/png'));
    try{ await readImage(new File([bl],'x.png',{type:'image/png'})); }catch(e){} });
  console.log('Google へ送った回数:', sent.length);
  console.log('errs', errs.filter(e=>e.startsWith('PAGEERROR')));
  await b.close();
})();
