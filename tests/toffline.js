// 圏外で直した曲が、開き直したあとクラウドの古い内容で上書きされないか。
// クラウドの代わりを localStorage の __cloud に置き、ページを本当に開き直して確かめる。
// __offline が 1 のときは同期の部品（firebase）が無い状態＝圏外で開いたとき
const {chromium}=require('playwright');
(async()=>{
  const b=await chromium.launch();
  // file:// だと、開き直しの直前に書いた localStorage が消えることがある。このテストだけの小さなサーバーで開く
  const page=require('fs').readFileSync(process.env.APP_HTML || __dirname+'/../index.html');
  const srv=require('http').createServer((q,r)=>{ if(/index\.html/.test(q.url)){r.setHeader('content-type','text/html; charset=utf-8');r.end(page);} else {r.statusCode=404;r.end();} });
  await new Promise(r=>srv.listen(0,'127.0.0.1',r));
  const url='http://127.0.0.1:'+srv.address().port+'/index.html';
  let ng=0;
  const check=(n,ok,d)=>{ if(!ok) ng++; console.log((ok?'OK  ':'NG  ')+n+(ok?'':'  … '+d)); };
  const S=(id,t,ex)=>Object.assign({id,title:t,text:'[Aメロ]\nC G Am F\nあいうえ',bpm:100,key:'C',capo:0,folder:'A',artist:'',transpose:0,v:2,sv:2},ex||{});
  const boot=()=>{
    const cloud=()=>JSON.parse(localStorage.getItem('__cloud')||'{}');
    const save=o=>localStorage.setItem('__cloud',JSON.stringify(o));
    window.__writes=[];
    if (localStorage.getItem('__offline')!=='0') return;
    const uid=localStorage.getItem('__uid')||'u1';
    let cb=null;
    // 本物と同じく、項目は名前の順に並んで返ってくる
    const docs=()=>Object.entries(cloud()).map(([id,o])=>({id,data:()=>{const r={};Object.keys(o).sort().forEach(k=>r[k]=o[k]);return r;},metadata:{hasPendingWrites:false}}));
    const fire=window.__fire=(m)=>cb&&cb({docs:docs(),metadata:Object.assign({hasPendingWrites:false,fromCache:false},m||{})});
    window.__fireDocs=(list,m)=>cb&&cb({docs:list,metadata:Object.assign({hasPendingWrites:false,fromCache:false},m||{})});
    const col={onSnapshot:(a,c)=>{cb=typeof a==='function'?a:c; if(localStorage.getItem('__hold')!=='1')setTimeout(fire,50); return ()=>{cb=null;};},
      doc:id=>({id}), get:async()=>({docs:docs(),size:docs().length})};
    const meta={onSnapshot:()=>()=>{},set:async()=>{}};
    const user={uid,email:'test@example.com'};
    const auth={onAuthStateChanged(f){setTimeout(()=>f(user),20);},getRedirectResult:async()=>({}),signOut:async()=>{},currentUser:user};
    const store={collection:()=>({doc:()=>({collection:m=>m==='songs'?col:{doc:()=>meta,onSnapshot:()=>()=>{}},set:async()=>{},onSnapshot:()=>()=>{}})}),
      batch:()=>{const ops=[];return{set:(d,v)=>ops.push([d.id,v]),delete:d=>ops.push([d.id,null]),
        commit:async()=>{ if(localStorage.getItem('__fail')==='1') throw Object.assign(new Error('x'),{code:'unavailable'});
          const o=cloud(); ops.forEach(([i,v])=>{window.__writes.push(i); if(v)o[i]=JSON.parse(JSON.stringify(v)); else delete o[i];}); save(o); setTimeout(fire,5);} };},
      enablePersistence:async()=>{},terminate:async()=>{},clearPersistence:async()=>{}};
    window.firebase={initializeApp(){},auth:()=>auth,firestore:()=>store};
    window.firebase.auth.GoogleAuthProvider=function(){};
    window.firebase.firestore.FieldValue={serverTimestamp:()=>0};
  };
  const errs=[];
  // 1つの筋書きごとに新しい端末から始める
  async function scene(cloudSongs, fn){
    const ctx=await b.newContext();
    await ctx.route(u=>/gstatic|googleapis|cdnjs/.test(u.host), r=>r.abort());
    await ctx.addInitScript(boot);
    const p=await ctx.newPage(); p.on('pageerror',e=>errs.push(e.message));
    const T={p,
      set:(k,v)=>p.evaluate(([k,v])=>localStorage.setItem(k,v),[k,v]),
      cloud:async list=>{const o={};list.forEach(s=>{const {id,...r}=s;o[id]=r;});await T.set('__cloud',JSON.stringify(o));},
      open:async off=>{await T.set('__offline',off?'1':'0');await p.goto(url);await p.waitForTimeout(off?250:500);},
      edit:(id,ti)=>p.evaluate(([id,ti])=>{songs.find(x=>x.id===id).title=ti;persist();},[id,ti]),
      wait:ms=>p.waitForTimeout(ms),
      local:()=>p.evaluate(()=>songs.map(x=>x.title+(x.vname?'('+x.vname+')':'')).sort().join(',')),
      remote:()=>p.evaluate(()=>Object.values(JSON.parse(localStorage.getItem('__cloud'))).map(x=>x.title+(x.vname?'('+x.vname+')':'')).sort().join(',')),
      writes:()=>p.evaluate(()=>window.__writes.join(','))};
    await p.goto(url); await T.cloud(cloudSongs); await T.open(false); await T.wait(1000);
    await fn(T); await ctx.close();
  }

  await scene([S('a','曲A'),S('b','曲B')], async T=>{
    await T.open(true); await T.edit('a','圏外で直したA'); await T.wait(100);
    await T.open(false); await T.wait(1300);
    const l=await T.local(), r=await T.remote(), w=await T.writes();
    check('圏外で直した曲が、つないだあとも残る', l==='圏外で直したA,曲B', l);
    check('圏外の直しがクラウドにも上がる', r==='圏外で直したA,曲B', r);
    check('直していない曲は送らない', w==='a', w);
    await T.open(false); await T.wait(1300);
    check('もう一度開いても同じ。送り直しもしない', await T.local()==='圏外で直したA,曲B' && await T.writes()==='', await T.local()+' / '+await T.writes());
  });
  await scene([S('a','曲A'),S('b','曲B')], async T=>{
    await T.open(true); await T.edit('a','圏外で直したA'); await T.open(true); await T.open(true);
    await T.cloud([S('a','曲A'),S('b','別端末で直したB')]);
    await T.open(false); await T.wait(1300);
    check('圏外で何度開き直しても残り、ほかの端末の直しも届く', await T.local()==='別端末で直したB,圏外で直したA'.split(',').sort().join(',') , await T.local());
  });
  await scene([S('a','曲A')], async T=>{
    await T.open(true); await T.edit('a','圏外で直したA');
    await T.cloud([S('a','別端末で直したA')]);
    await T.open(false); await T.wait(1300);
    const l=await T.local(), r=await T.remote();
    const want=['圏外で直したA','別端末で直したA(ほかの端末の内容)'].sort().join(',');
    check('両方で直した曲は、どちらも残る（別バージョンになる）', l===want && r===want, l+' / '+r);
    check('同じ曲のバージョンとしてまとまる', await T.p.evaluate(()=>groupReps().length)===1, '');
    await T.open(false); await T.wait(1300); await T.open(false); await T.wait(1300);
    check('開き直しても増えない', await T.local()===want, await T.local());
  });
  await scene([S('a','曲A')], async T=>{
    await T.open(true); await T.edit('a','両方で同じ直し');
    await T.cloud([S('a','両方で同じ直し')]);
    await T.open(false); await T.wait(1300);
    check('両方で同じ内容に直したときは増えない', await T.local()==='両方で同じ直し' && await T.writes()==='', await T.local());
  });
  await scene([S('a','曲A')], async T=>{
    await T.open(true); await T.wait(100);
    await T.cloud([S('a','別端末で直したA')]);
    await T.open(false); await T.wait(1300);
    check('手元で直していなければ、ほかの端末の直しを受け取る', await T.local()==='別端末で直したA' && await T.remote()==='別端末で直したA', await T.local()+' / '+await T.remote());
  });
  await scene([S('a','曲A')], async T=>{
    await T.open(true); await T.p.evaluate(()=>{songs.push({...songs[0],id:'n1',vgroup:'n1',title:'圏外で作った曲'});persist();});
    await T.open(false); await T.wait(1300);
    check('圏外で作った曲も、つなぐとクラウドに上がる', await T.remote()===['圏外で作った曲','曲A'].sort().join(','), await T.remote());
  });
  await scene([S('a','曲A')], async T=>{
    // 送る前（0.9秒以内）に別端末の知らせが届いても、直しを「送信済み」に数えない
    await T.edit('a','直したA');
    await T.p.evaluate(()=>window.__fire()); await T.wait(1300);
    check('送る直前に知らせが届いても、直しがクラウドに上がる', await T.remote()==='直したA' && await T.local()==='直したA', await T.remote());
  });
  await scene([S('a','曲A')], async T=>{
    await T.edit('a','直してすぐ閉じたA'); await T.open(false); await T.wait(1300);
    check('直してすぐ閉じても残り、次に開いたとき上がる', await T.local()==='直してすぐ閉じたA' && await T.remote()==='直してすぐ閉じたA', await T.local()+' / '+await T.remote());
  });
  await scene([S('a','曲A'),S('b','曲B')], async T=>{
    // つながりかけ（一覧が届く前）に1曲直す。ほかの古い曲まで送ってはいけない
    await T.set('__hold','1');
    await T.cloud([S('a','曲A'),S('b','別端末で直したB')]);
    await T.open(false); await T.edit('a','直したA'); await T.wait(1300);
    const w=await T.writes(), r=await T.remote();
    check('一覧が届く前に直しても、直した曲だけを送る', w==='a' && r==='別端末で直したB,直したA'.split(',').sort().join(','), w+' / '+r);
  });
  await scene([S('a','曲A')], async T=>{
    // 前回送りかけの分が端末の控えに残っていて、開いてから続きを直した
    await T.set('__hold','1'); await T.open(false);
    await T.p.evaluate(()=>{
      const d=(t,pend)=>{const {id,...r}=JSON.parse(JSON.stringify(songs[0]));r.title=t;return [{id:'a',data:()=>({...r}),metadata:{hasPendingWrites:pend}}];};
      songs[0].title='送りかけのA'; window.__fireDocs(d('送りかけのA',true),{fromCache:true});
      songs[0].title='さらに直したA'; persist(); window.__fireDocs(d('送りかけのA',false));
    });
    await T.wait(1300);
    check('自分の送りかけを、ほかの端末の直しと取り違えない', await T.local()==='さらに直したA' && await T.remote()==='さらに直したA', await T.local());
  });
  await scene([S('a','曲A')], async T=>{
    await T.open(true); await T.edit('a','圏外で直したA');
    await T.set('__fail','1'); await T.open(false); await T.wait(1300);
    const l=await T.local(); await T.set('__fail','0'); await T.open(false); await T.wait(1300);
    check('送るのに失敗しても直しは残り、次に開いたとき上がる', l==='圏外で直したA' && await T.remote()==='圏外で直したA', l+' / '+await T.remote());
  });
  await scene([S('a','曲A')], async T=>{
    await T.open(true); await T.edit('a','前の人の直し');
    await T.set('__uid','u2'); await T.cloud([S('a','次の人のA')]); await T.open(false); await T.wait(1300);
    check('別のアカウントでは、前の人の直しで上書きしない', await T.remote()==='次の人のA', await T.remote());
  });
  await scene([S('a','曲A')], async T=>{
    // 端末に書けなくなったら、覚え書きも捨てる（古い手元で新しいクラウドを消さない）
    const gone=await T.p.evaluate(async()=>{const o=Storage.prototype.setItem;
      Storage.prototype.setItem=function(k,v){if(k==='cn_songs')throw new Error('QuotaExceeded');return o.call(this,k,v);};
      songs[0].title='容量切れのときの直し'; persist(); await new Promise(r=>setTimeout(r,1300)); Storage.prototype.setItem=o; return localStorage.getItem('cn_synced')===null;});
    await T.open(false); await T.wait(1300);
    check('端末に保存できなかったときは、クラウドの新しい内容を採る', gone && await T.remote()==='容量切れのときの直し' && await T.local()==='容量切れのときの直し', gone+' / '+await T.remote());
  });
  await scene([S('a','曲A')], async T=>{
    // 圏外で端末の控えが空：クラウドが空なのではない
    await T.set('__hold','1'); await T.cloud([S('a','別端末で直したA')]); await T.open(false);
    await T.p.evaluate(()=>window.__fireDocs([],{fromCache:true})); await T.wait(1300);
    check('端末の控えが空でも、古い手元をクラウドに送らない', await T.writes()==='' && await T.local()==='曲A', await T.writes());
  });
  console.log('ページ内の例外:', errs.length?errs.join(' / '):'なし');
  await b.close(); srv.close();
  process.exit(ng||errs.length?1:0);
})();
