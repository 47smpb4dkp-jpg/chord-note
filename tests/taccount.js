// 同じ端末でアカウントを切り替えたとき、前の人の曲が次の人に混ざらないか。
// クラウドの代わりを localStorage の __cloud_<uid> に、人ごとに分けて置く。
// 今ログインしている人は __uid（空ならログアウト中）。window.__login(uid) で開いたまま切り替える
const {chromium}=require('playwright');
(async()=>{
  const b=await chromium.launch();
  const page=require('fs').readFileSync(process.env.APP_HTML || __dirname+'/../index.html');
  const srv=require('http').createServer((q,r)=>{ if(/index\.html/.test(q.url)){r.setHeader('content-type','text/html; charset=utf-8');r.end(page);} else {r.statusCode=404;r.end();} });
  await new Promise(r=>srv.listen(0,'127.0.0.1',r));
  const url='http://127.0.0.1:'+srv.address().port+'/index.html';
  let ng=0;
  const check=(n,ok,d)=>{ if(!ok) ng++; console.log((ok?'OK  ':'NG  ')+n+(ok?'':'  … '+d)); };
  const S=(id,t,ex)=>Object.assign({id,title:t,text:'[Aメロ]\nC G Am F\nあいうえ',bpm:100,key:'C',capo:0,folder:'A',artist:'',transpose:0,v:2,sv:2},ex||{});
  const boot=()=>{
    const get=(k,d)=>JSON.parse(localStorage.getItem(k)||d), put=(k,v)=>localStorage.setItem(k,JSON.stringify(v));
    if (localStorage.getItem('__offline')==='1') return;
    let me=localStorage.getItem('__uid')||'', authCb=null;
    const user=()=>me?{uid:me,email:me+'@example.com'}:null;
    const songCbs={}, metaCbs={};
    const songDocs=u=>Object.entries(get('__cloud_'+u,'{}')).map(([id,o])=>({id,data:()=>JSON.parse(JSON.stringify(o)),metadata:{hasPendingWrites:false}}));
    const fire=u=>songCbs[u]&&songCbs[u]({docs:songDocs(u),metadata:{hasPendingWrites:false,fromCache:false}});
    const songsOf=u=>({onSnapshot:a=>{songCbs[u]=a;setTimeout(()=>songCbs[u]===a&&fire(u),50);return ()=>{if(songCbs[u]===a)delete songCbs[u];};},
      doc:id=>({u,id}),get:async()=>({docs:songDocs(u),size:songDocs(u).length})});
    const metaOf=u=>({doc:()=>({onSnapshot:a=>{metaCbs[u]=a;setTimeout(()=>metaCbs[u]===a&&a({metadata:{hasPendingWrites:false},data:()=>get('__meta_'+u,'null')||undefined}),50);return ()=>{delete metaCbs[u];};},
      set:async v=>put('__meta_'+u,v)})});
    const other={doc:()=>({set:async()=>{},delete:async()=>{}}),get:async()=>({docs:[]}),onSnapshot:()=>()=>{}};
    const store={collection:()=>({doc:u=>({collection:m=>m==='songs'?songsOf(u):m==='meta'?metaOf(u):other,set:async()=>{}})}),
      batch:()=>{const ops=[];return{set:(d,v)=>ops.push([d,v]),delete:d=>ops.push([d,null]),update(){},
        commit:async()=>{ await new Promise(r=>setTimeout(r,window.__slow||0));
          ops.forEach(([d,v])=>{const o=get('__cloud_'+d.u,'{}'); if(v)o[d.id]=JSON.parse(JSON.stringify(v)); else delete o[d.id]; put('__cloud_'+d.u,o);});
          new Set(ops.map(x=>x[0].u)).forEach(u=>setTimeout(()=>fire(u),5)); }};},
      enablePersistence:async()=>{},terminate:async()=>{},clearPersistence:async()=>{}};
    window.__login=uid=>{me=uid;localStorage.setItem('__uid',uid);authCb&&authCb(user());};
    const auth={onAuthStateChanged(f){authCb=f;setTimeout(()=>f(user()),20);},getRedirectResult:async()=>({}),
      signOut:async()=>window.__login(''),
      // 本物と同じく、ドライブにつなぐときに別の人を選ぶと、アプリのログインもその人に変わる
      signInWithPopup:async()=>{const u=window.__popup||me; if(u!==me){me=u;localStorage.setItem('__uid',u);setTimeout(()=>authCb(user()),window.__authLate||0);}
        return {user:{uid:u},credential:{accessToken:'tok-'+u}};}};
    window.firebase={initializeApp(){},auth:()=>auth,firestore:()=>store};
    window.firebase.auth.GoogleAuthProvider=function(){this.addScope=()=>{};};
    window.firebase.firestore.FieldValue={serverTimestamp:()=>0};
    // ドライブへの通信。どの鍵で何を送ったかだけ覚える
    window.__drive=[];
    const f0=window.fetch;
    window.fetch=async(u,o)=>{ if(!/googleapis\.com/.test(String(u))) return f0(u,o);
      const body=String((o&&o.body)||''); window.__drive.push([((o&&o.headers&&o.headers.Authorization)||'').replace('Bearer ',''),(o&&o.method)||'GET',body]);
      await new Promise(r=>setTimeout(r,20));
      return new Response(JSON.stringify((o&&o.method&&o.method!=='GET')?{id:'f1'}:{files:[]}),{status:200,headers:{'content-type':'application/json'}}); };
  };
  const errs=[];
  async function scene(clouds, fn){
    const ctx=await b.newContext();
    await ctx.route(u=>/gstatic|googleapis|cdnjs/.test(u.host), r=>r.abort());
    await ctx.addInitScript(boot);
    const p=await ctx.newPage(); p.on('pageerror',e=>errs.push(e.message));
    const names=l=>l.map(x=>x.title).sort().join(',');
    const T={p,ctx,
      ev:(f,a)=>p.evaluate(f,a), wait:ms=>p.waitForTimeout(ms),
      set:(k,v)=>p.evaluate(([k,v])=>localStorage.setItem(k,v),[k,v]),
      open:async off=>{await T.set('__offline',off?'1':'0');await p.goto(url);await T.wait(1300);},
      login:async uid=>{await p.evaluate(u=>window.__login(u),uid);await T.wait(1300);},
      edit:(id,ti)=>p.evaluate(([id,ti])=>{songs.find(x=>x.id===id).title=ti;persist();},[id,ti]),
      add:(id,ti)=>p.evaluate(s=>{songs.push(s);persist();},S(id,ti)),
      local:async()=>names(await p.evaluate(()=>songs)),
      shown:()=>p.evaluate(()=>[...document.querySelectorAll('.songrow .nm')].map(e=>e.firstChild.textContent.trim()).sort().join(',')),
      cloud:async u=>names(await p.evaluate(u=>Object.values(JSON.parse(localStorage.getItem('__cloud_'+u)||'{}')),u))};
    await p.goto(url);
    for (const u in clouds){ const o={}; clouds[u].forEach(s=>{const {id,...r}=s;o[id]=r;}); await T.set('__cloud_'+u,JSON.stringify(o)); }
    await T.set('__uid','A'); await T.open(false);
    await fn(T); await ctx.close();
  }
  const two={A:[S('a1','Aの曲1'),S('a2','Aの曲2')],B:[S('b1','Bの曲')]};

  await scene(two, async T=>{
    await T.login(''); await T.login('B');
    check('次の人の一覧に、前の人の曲が出ない', await T.local()==='Bの曲' && await T.shown()==='Bの曲', await T.local()+' / '+await T.shown());
    check('次の人のクラウドに、前の人の曲が上がらない', await T.cloud('B')==='Bの曲', await T.cloud('B'));
    await T.edit('b1','Bが直した曲'); await T.wait(1300); await T.login(''); await T.login('A');
    check('元の人に戻すと、元の曲だけが出る', await T.local()==='Aの曲1,Aの曲2' && await T.cloud('A')==='Aの曲1,Aの曲2', await T.local()+' / '+await T.cloud('A'));
    check('次の人の直しは、次の人のクラウドにだけある', await T.cloud('B')==='Bが直した曲', await T.cloud('B'));
  });
  await scene({A:two.A}, async T=>{
    await T.login('B');
    check('はじめて使う人は、空の一覧から始まる', await T.local()==='' && await T.cloud('B')==='', await T.local()+' / '+await T.cloud('B'));
    await T.open(false);
    check('開き直しても空のまま', await T.local()==='' && await T.cloud('B')==='', await T.local()+' / '+await T.cloud('B'));
  });
  await scene(two, async T=>{
    await T.login(''); await T.edit('a1','ログアウト中に直したA'); await T.add('a3','ログアウト中に作ったA'); await T.login('B');
    check('ログアウト中に直した分も、次の人に混ざらない', await T.local()==='Bの曲' && await T.cloud('B')==='Bの曲', await T.local()+' / '+await T.cloud('B'));
    await T.login('A');
    const want=['Aの曲2','ログアウト中に作ったA','ログアウト中に直したA'].sort().join(',');
    check('まだ上げていなかった直しと新しい曲は、元の人に戻したとき残っていて上がる', await T.local()===want && await T.cloud('A')===want, await T.local()+' / '+await T.cloud('A'));
  });
  await scene(two, async T=>{
    await T.edit('a1','切り替える直前に直したA'); await T.login('B');
    check('直してすぐ切り替えても、次の人に混ざらない', await T.cloud('B')==='Bの曲', await T.cloud('B'));
    await T.login('A');
    check('直してすぐ切り替えた分も、元の人に残る', await T.cloud('A')==='Aの曲2,切り替える直前に直したA', await T.cloud('A'));
  });
  await scene({A:two.A,B:two.B}, async T=>{
    // 60曲を送っている最中（50曲ずつの1回目）に切り替わる
    await T.ev(()=>{window.__slow=400;for(let i=0;i<60;i++)songs.push({...songs[0],id:'n'+i,title:'N'+i});persist();});
    await T.wait(1100); await T.login('B'); await T.wait(800);
    check('送っている途中で切り替わっても、残りが次の人に行かない', await T.cloud('B')==='Bの曲', (await T.cloud('B')).slice(0,60));
    await T.ev(()=>{window.__slow=0;}); await T.login('A');
    check('送りきれなかった残りは、元の人に戻したとき上がる', (await T.cloud('A')).split(',').length===62, (await T.cloud('A')).split(',').length);
  });
  await scene(two, async T=>{
    await T.ev(()=>{playlists=[{id:'p1',name:'Aのリスト',songs:['a1']}];myChords=[{name:'Aのコード'}];persistMeta();savePlay('a1',5,1);});
    await T.wait(1200); await T.login('B');
    const o=await T.ev(()=>({p:playlists.length,c:myChords.length,m:localStorage.getItem('__meta_B')||'',n:Object.keys(loadPlays()).join()}));
    check('セットリスト・マイコード・開いた回数も混ざらない', !o.p && !o.c && !/Aの/.test(o.m) && o.n==='', JSON.stringify(o));
    await T.login('A');
    const q=await T.ev(()=>[playlists.map(x=>x.name).join(),myChords.map(x=>x.name).join(),songs.find(x=>x.id==='a1').plays].join('/'));
    check('元の人に戻すと、セットリスト・マイコード・開いた回数も戻る', q==='Aのリスト/Aのコード/5', q);
  });
  await scene(two, async T=>{
    // 前の版（曲の持ち主を覚えていない）から上がってきた端末
    await T.ev(()=>localStorage.removeItem('cn_owner'));
    await T.set('__uid','B'); await T.open(false);
    check('前の版から上げた直後に別の人で開いても混ざらない', await T.cloud('B')==='Bの曲' && await T.local()==='Bの曲', await T.cloud('B')+' / '+await T.local());
  });
  await scene({}, async T=>{
    await T.login(''); await T.ev(()=>{localStorage.clear();}); await T.set('__uid',''); await T.open(false);
    await T.add('x1','ログイン前に作った曲'); await T.login('B');
    check('一度もログインしていない端末の曲は、最初にログインした人のものになる', await T.cloud('B')==='ログイン前に作った曲' && await T.local()==='ログイン前に作った曲', await T.cloud('B'));
  });
  await scene(two, async T=>{
    // 前の人の曲をしまう場所が無い
    await T.ev(()=>{const o=Storage.prototype.setItem;window.__full=true;
      Storage.prototype.setItem=function(k,v){if(window.__full&&/^cn_box_/.test(k))throw new DOMException('full','QuotaExceededError');return o.call(this,k,v);};});
    await T.edit('a1','上げる前のA'); await T.login('B');
    const l=await T.local(), c=await T.cloud('B'), saved=await T.ev(()=>JSON.parse(localStorage.getItem('cn_songs')).map(x=>x.title).sort().join(','));
    check('空きが無くてしまえないときは切り替えず、前の人の曲を消さない', l==='Aの曲2,上げる前のA' && saved===l && c==='Bの曲', l+' / '+saved+' / '+c);
    check('そのことを画面に出す', await T.ev(()=>/容量/.test(document.getElementById('syncBar').textContent)), '');
  });
  await scene(two, async T=>{
    // 2つのタブで開いていて、両方に切り替えが届く
    const q=await T.ctx.newPage(); await q.goto(url); await q.waitForTimeout(1300);
    await T.login('B'); await q.evaluate(()=>window.__login('B')); await q.waitForTimeout(1300);
    const l2=await q.evaluate(()=>songs.map(x=>x.title).sort().join(','));
    check('2つのタブで開いていても混ざらない', l2==='Bの曲' && await T.local()==='Bの曲' && await T.cloud('B')==='Bの曲', l2+' / '+await T.cloud('B'));
    await T.login('A');
    check('2つのタブで切り替えたあとも、元の人の曲が残っている', await T.local()==='Aの曲1,Aの曲2', await T.local());
  });
  for (const late of [0,300]) await scene(two, async T=>{
    // ドライブにつなぐときに、別の人の Google アカウントを選んだ
    await T.ev(l=>{window.__popup='B';window.__authLate=l;return connectDrive();},late);
    await T.wait(1500); await T.ev(()=>runDriveBackup(false)); await T.wait(300);
    const d=await T.ev(()=>window.__drive.filter(x=>x[0]==='tok-B').map(x=>x[2]).join());
    check('ドライブで別の人を選んだとき、前の人の曲をその人のドライブに置かない'+(late?'（知らせが遅れて届く）':''), !/Aの曲/.test(d) && /Bの曲/.test(d) && await T.cloud('B')==='Bの曲' && await T.cloud('A')==='Aの曲1,Aの曲2', d.slice(0,80)+' / '+await T.cloud('B')+' / '+await T.cloud('A'));
  });
  await scene(two, async T=>{
    await T.ev(()=>connectDrive()); await T.wait(300); await T.login('B');
    await T.ev(()=>{window.__drive.length=0;return runDriveBackup(false);}); await T.wait(200);
    const n=await T.ev(()=>window.__drive.length+'/'+driveState);
    check('切り替えたあと、前の人のドライブへ次の人の曲を送らない', n==='0/off', n);
  });
  await scene(two, async T=>{
    // 音源の後始末で、しまってある人の曲の音源を「いらない」と数えない
    await T.ev(()=>new Promise(async res=>{const db=await audioStore();const t=db.transaction('audio','readwrite');t.objectStore('audio').put(new Blob(['x']),'a1');t.objectStore('audio').put(new Blob(['x']),'zz');t.oncomplete=res;}));
    await T.login('B'); await T.ev(()=>dropAudioAll(true));
    const k=await T.ev(async()=>(await audioList()).map(x=>x.id).join());
    check('「いらない音源だけ外す」で、別の人の曲の音源を消さない', k==='a1', k);
  });
  await scene(two, async T=>{
    await T.login(''); await T.open(false);
    check('ログアウトしただけなら、これまで通り譜面を見られる', await T.local()==='Aの曲1,Aの曲2', await T.local());
    await T.open(true);
    check('圏外で開いても見られる', await T.local()==='Aの曲1,Aの曲2', await T.local());
  });
  console.log('ページ内の例外:', errs.length?errs.join(' / '):'なし');
  await b.close(); srv.close();
  process.exit(ng||errs.length?1:0);
})();
