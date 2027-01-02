// ===== 規則どうしの干渉チェック =====
// 「この操作は、これを変える／これは変えない」を1か所にまとめて検証する。
// 機能を足したり変えたりしたら、まずこれを走らせる。
const {chromium}=require('playwright');

const T_PLAIN = 'C       G       Am      F\nあさのひかりのなかで\n\nF       G       C\nきみがわらう';
const T_CAPO  = 'D       G       A       D\nあさのひかり\nBm      G       A       D\nきみがわらう';
const T_SLASH = 'ConG    D7onF#  F／   G/B    Am\nあさのひかりのなかできみが';
const T_TIGHT = 'C／G／Am／F\nあさのひかり';

let ok=0, ng=0; const fails=[];
function check(group, name, pass, detail){
  if (pass) ok++; else { ng++; fails.push(`${group} / ${name}${detail?'\n      '+detail:''}`); }
  console.log(`  ${pass?'OK  ':'★NG '} ${name}${pass||!detail?'':'  … '+detail}`);
}

(async()=>{
  const b=await chromium.launch();
  const p=await b.newPage({viewport:{width:1280,height:1000}});
  const errs=[]; p.on('pageerror',e=>errs.push(e.message));
  await p.goto('file://'+__dirname+'/../index.html');
  await p.waitForTimeout(900);

  // 1曲を編集中の状態にして、関数を直接呼べるようにする
  const setup = (text, extra)=>p.evaluate(([t,ex])=>{
    const s=parseSheet(t);
    Object.assign(s,{id:'a',title:'テスト',artist:'A',text:t,bpm:100,key:'C',capo:0,
      folder:'フォーク',transpose:0,v:2,sv:2,capoBase:'play'}, ex||{});
    songs=[s]; playlists=[]; tab='list'; openSong=null; render(); editSong('a');
    return true;
  },[text,extra]);

  // 曲の状態をまとめて取る
  const snap = ()=>p.evaluate(()=>{
    const s=curEdit()||songs[0];
    const ta=curEditText();
    return {key:s.key, capo:s.capo||0, textCapo:s.textCapo||0, base:capoBaseOf(s),
            transpose:s.transpose||0, acc:s.acc||'', bpm:s.bpm,
            text: ta?ta.value:s.text,
            sound: soundKeyOf(s), shown: shownKeyOf(s), shift: shiftOf(s)};
  });
  // コードの開始桁を並べる（桁が動いていないかを見る）
  const cols = ()=>p.evaluate(()=>{
    const ta=curEditText(); if(!ta) return '';
    return ta.value.split('\n').map(L=>{
      if (lineKind(L)!=='chord') return '';
      const r=[]; L.replace(/\S+/g,(m,o)=>{ r.push(dispWidth(L.slice(0,o))); return m; });
      return r.join(',');
    }).join(' | ');
  });
  const lyrics = ()=>p.evaluate(()=>{
    const ta=curEditText(); if(!ta) return [];
    return ta.value.split('\n').filter(L=>L.trim() && lineKind(L)==='lyric');
  });

  console.log('\n【A】鳴る音は、カポをどう動かしても変わらない');
  await setup(T_CAPO,{key:'F',capo:3});
  const a0=await snap();
  for (const n of [0,2,5,7,12,3]){
    await p.evaluate(n=>setEditCapo(n), n);
    const a=await snap();
    check('A','カポ'+n+' にしても鳴る音は '+a0.sound, a.sound===a0.sound, '→ '+a.sound);
  }
  const a1=await snap();
  check('A','カポを一周して戻すと譜面も元に戻る', a1.text===a0.text,
        JSON.stringify(a1.text.split('\n')[0])+' vs '+JSON.stringify(a0.text.split('\n')[0]));

  console.log('\n【B】自分用キー ＋ カポ ＝ 鳴るキー（2027-01-02 改。アプリは譜面を読んでカポを決めない）');
  const st4 = ()=>p.evaluate(()=>{ const s=curEdit()||songs[0], ta=curEditText(); return {own:ownKeyOf(s), capo:s.capo||0, ring:ringKeyOf(s), orig:origKeyOf(s), diff:origDiffText(s),
    text:(ta?ta.value:s.text), head:(ta?ta.value:s.text).split('\n')[0].replace(/\s+/g,' ').trim(), view:(()=>{ const t=document.createElement('div'); t.appendChild(renderSheet({...s, text:ta?ta.value:s.text})); return [...t.querySelectorAll('.sc.c')].map(e=>e.textContent.trim()).join(' '); })()}; });
  const run4 = async a=>{ for (const x of a) await p.evaluate(x=>{ (0,eval)(x); }, x); return st4(); };
  const line4 = x=>[x.own,x.capo,x.ring,x.orig||'-',x.head].join('/');
  const KERO='A       Bm7     D       A\nあさのひかり';          // けろっぐ：コードが3種類だけで、前は D の曲と読み違えていた
  const GS4='G       Am7     C       G\nあさのひかり';
  const four = async (name, t, ex, acts, want)=>{ await setup(t,ex); const r=await run4(acts); check('B',name, line4(r)===want, line4(r)); return r; };
  await four('A で鳴る譜面をカポ2・鳴る音はそのまま → G の形', KERO,{key:'A'},['setEditCapo(2)'],'G/2/A/A/G Am7 C G');
  await four('A の譜面をカポ2・コードはそのまま → B で鳴る', KERO,{key:'A'},['setEditCapoKeepShape(2)'],'A/2/B/A/A Bm7 D A');
  await four('自分用キーを G・鳴る音はそのまま → カポ2に決まる', KERO,{key:'A'},["setOwnKeyBySound('G')"],'G/2/A/A/G Am7 C G');
  await four('自分用キーを G・カポはそのまま → 低く歌う', KERO,{key:'A'},["setOwnKeyByPitch('G')"],'G/0/G/A/G Am7 C G');
  await four('自分用キーの名前だけ直す → コードもカポも動かない', KERO,{key:'D'},["setOwnKeyName('A')"],'A/0/A/D/A Bm7 D A');
  await four('G の譜面をカポ2・コードはそのまま → コードは変わらない', GS4,{key:'G'},['setEditCapoKeepShape(2)'],'G/2/A/G/G Am7 C G');
  const b9=await four('未設定から 自分用 G・カポ2・原曲 C', GS4,{key:''},["pickOwnKey('G')",'setEditCapoKeepShape(2)',"setOrigKey('C')"],'G/2/A/C/G Am7 C G');
  check('B','原曲との差は「1音半低い」', b9.diff==='原曲より1音半低い', b9.diff);
  const b10=await run4(["setOrigKey('E♭')"]);
  check('B','原曲キーを変えても、コードもカポも鳴るキーも動かない', b10.text===b9.text && b10.capo===2 && b10.ring==='A' && b10.orig==='E♭', line4(b10));
  await four('平行調（G → Em）は聞かずに名前だけ変わる', GS4,{key:'G'},["pickOwnKey('Em')"],'Em/0/Em/G/G Am7 C G');
  await four('前からの曲は、書いてあるキーを原曲キーとしても見せる', KERO,{key:'A',capo:0},[],'A/0/A/A/A Bm7 D A');
  await setup(KERO,{key:'A'});
  const cw=await p.evaluate(()=>{ pickEditCapo(2); const r=[...document.querySelectorAll('.keyask')].map(x=>x.innerText.replace(/\s+/g,' ')); closePop(); return {r, capo:curEdit().capo}; });
  check('B','カポを選ぶと2択が出て、選ぶまでは何も変わらない', cw.r.length===2 && /G Am7 C/.test(cw.r[0]) && /A Bm7 D/.test(cw.r[1]) && cw.capo===0, JSON.stringify(cw));
  // 鳴る音で見せている譜面・♭ の曲・何度も動かしたとき
  await four('鳴る音で見せた譜面でコードはそのまま → 文字は音と一緒に動く', KERO,{key:'A',capo:2,capoBase:'sound'},['setEditCapoKeepShape(3)'],'G/3/B♭/A/Bb Cm7 Eb Bb');
  await setup(GS4,{key:'G'}); const g0=await st4();
  const g1=await run4(['setEditCapoKeepShape(5)','setEditCapo(0)','setEditCapoKeepShape(7)','setEditCapo(12)','setEditCapoKeepShape(0)',"setOwnKeyByPitch('G')"]);
  check('B','何度動かしても、自分用キー＋カポ＝鳴るキー・画面のコードが合う', g1.own==='G' && g1.ring==='G' && g1.text===g0.text && g1.view===g0.view, line4(g1));
  // 曲の画面
  const sv=await p.evaluate(t=>{ cancelEdit(); const o=[]; for (const ex of [{key:'G',capo:0},{key:'A',capo:2,textCapo:2},{key:'A',capo:5,textCapo:2},{key:'G',capo:2,capoBase:'sound'},{key:'G',capo:0,transpose:2}]) for (const n of [0,1,4,12]){
      const s=Object.assign({id:'v',title:'v',artist:'',text:t,bpm:100,folder:'A',transpose:0,v:2,sv:2,capoBase:'play'},ex); songs=[s]; editing=null; openSong='v'; render();
      const h=()=>document.getElementById('sheet').innerText, a=h(), j0=JSON.stringify(s), c0=s.capo;
      const ps=()=>[...document.querySelectorAll('#sheet .sc.c')].map(x=>pc(/^[A-G][#b♯♭]?/.exec(x.textContent.trim())[0].replace('♯','#').replace('♭','b'))), b0=ps(); setCapo(n);
      const moved=ps().every((x,i)=>(x+n-b0[i]-c0+48)%12===0), fix=JSON.stringify(s)===j0; openKeyPick(); closePop(); setCapo(c0);
      const ok=moved && fix && a===h() && JSON.stringify(s)===j0 && !capoSeen.v;
      // 書き出して読み戻しても、同じコードが出る
      const q=parseSheet(songToMd(s)); songs=[{id:'v',title:'v',text:q.body,key:q.infoKey,capo:q.infoCapo,origKey:q.origKey,transpose:s.transpose,capoBase:q.capoBase,...(q.textCapo!=null?{textCapo:q.textCapo}:{}),bpm:100,v:2,sv:2}]; render();
      if (!ok || a!==h()) o.push(JSON.stringify(ex)+'→'+n); } openSong=null; return o; }, GS4);
  check('B','曲の画面でカポを動かすと、鳴る音は同じでコードだけ変わる。曲のデータは変わらず、決めた位置に戻すと元のコード（20通り）', !sv.length, sv.join(' '));

  console.log('\n【C】譜面の音は「どちらで見せるか」の切り替え。押さえる形 ⇄ 鳴る音 で文字を書き換える（2026-12-04 改）');
  // 以前は「文字を動かさない指定」だった。三好さんの指示で ①原曲キー → ②カポ → ③譜面の音 の順に決める形にした
  await setup(T_CAPO,{key:'F',capo:3});
  const c0=await snap();
  await p.evaluate(()=>toggleCapoBase());
  const c1=await snap();
  check('C','鳴る音に切り替えると、譜面が原曲キー（F）になる', c1.base==='sound' && /^F\s+Bb\s+C\s+F/.test(c1.text), c1.text.split('\n')[0]);
  check('C','切り替えで鳴る音不変', c1.sound===c0.sound, c0.sound+' → '+c1.sound);
  check('C','切り替えで原曲キー・カポ不変', c1.key===c0.key && c1.capo===c0.capo);
  check('C','鳴る音で見せているときは、そのまま見せる（ずらさない）', c1.shift===0, 'shift='+c1.shift);
  await p.evaluate(()=>toggleCapoBase());
  const c2=await snap();
  check('C','戻すと元どおり（D G A D）', c2.text===c0.text && c2.shift===c0.shift && c2.base===c0.base);

  console.log('\n【D】自分用キーが未設定のあいだは、カポも「譜面の音」も動かない');
  await setup(T_CAPO,{key:'',capo:0});
  const d0=await snap();
  await p.evaluate(()=>{ setEditCapo(3); pickEditCapo(5); setEditCapoKeepShape(2); toggleCapoBase(); setCapoBase('sound'); });
  const d1=await snap();
  check('D','編集でカポ・譜面の音を押しても、譜面もカポも変わらない', JSON.stringify(d1)===JSON.stringify(d0), JSON.stringify(d1));
  await p.evaluate(()=>openEditCapoPick());
  check('D','カポの窓は、自分用キーを選ぶ案内だけを出す', await p.evaluate(()=>
    !document.querySelector('#popGrid .pk') && /自分用キーを選ぶ/.test(document.getElementById('popGrid').innerText)));
  await p.evaluate(()=>closePop());
  const d2=await p.evaluate(()=>{ cancelEdit(); openSong='a'; render(); const s=songs[0], h=()=>document.getElementById('sheet').innerText;
    const a=h(); setCapo(4); capo(1); openCapo(); const n1=document.querySelectorAll('#popGrid .capor').length; closePop();
    openKeyPick(); const n2=document.querySelectorAll('#popGrid .pk').length; closePop();
    return {same:a===h(), capo:s.capo, n1, n2}; });
  check('D','曲の画面でも、カポを押して何も変わらない', d2.same && d2.capo===0 && d2.n1===0 && d2.n2===0, JSON.stringify(d2));
  await setup(T_CAPO,{key:'F',capo:3});
  await p.evaluate(()=>pickOwnKey(''));
  const d5=await snap();
  check('D','未設定に戻すと、カポも0に戻る。譜面は動かない', d5.key==='' && d5.capo===0 && d5.text===T_CAPO && d5.shift===0, JSON.stringify(d5));
  const nd=await p.evaluate(()=>{ cancelEdit&&cancelEdit(); editing=null; songs=[];
    const blank=()=>({text:'',title:'',artist:'',key:'',capo:0,folder:'',capoBase:'play',transpose:0,keyEdited:false,keyGuessed:false});
    draft={...blank(),text:'A  Bm7  D  A\nあさ',title:'新'}; go('new'); pickOwnKey('A'); const k0=draft.key, c0=draft.capo; setEditCapo(2); setOrigKey('C'); saveDraft(); const s=songs[0];
    const r={k0, c0, key:s.key, capo:s.capo, orig:s.origKey, text:s.text.split('\n')[0]}; draft=blank(); go('list'); return r; });
  check('D','新規登録でも同じ：自分用キーを選んでもカポは0のまま。カポ2・原曲キーが保存される', nd.k0==='A' && nd.c0===0 && nd.key==='A' && nd.capo===2 && nd.orig==='C' && /^G\s+Am7\s+C\s+G/.test(nd.text), JSON.stringify(nd));
  const T_HARU='Bm      G       A       D\nあさのひかり\nBm      G       A       F#m\nよるのひかり\nG       A       Bm      Bm\nきみがわらう';
  await setup(T_HARU,{key:'E♭',capo:1});
  const ez=await p.evaluate(()=>{ openEditCapoPick(); const r=[...document.querySelectorAll('#popGrid .pk')].map((x,i)=>x.classList.contains('easy')?+/pickEditCapo\((-?\d+)/.exec(x.getAttribute('onclick'))[1]:-9).filter(i=>i>-9); closePop(); return r; });
  check('D','押さえやすい印は曲のコードで決まる（Em の形になるカポ8 に付き、カポ0＝E♭ には付かない）', ez.includes(8) && !ez.includes(0), ez.join(','));

  console.log('\n【D2】読み込んだ曲は、原曲キー未設定・カポ0（2026-12-19 追加）');
  const im=await p.evaluate(()=>{
    const o={}, body='D  G  A  D\nあさのひかり\nBm  G  A  D\nきみがわらう';
    const reg=t=>{ songs=[]; playlists=[]; openSong=null; editing=null; go('new'); applyParsedToDraft(t,'x.txt'); previewDraft();
      const lab=document.getElementById('keyBtn')?document.getElementById('keyBtn').innerText:''; saveDraft(); const s=songs[0];
      return {key:s.key, capo:s.capo, text:s.text, title:s.title, lab, shift:viewShiftOf(s), textCapo:textCapoOf(s)}; };
    o.plain=reg('あさのうた\n'+body);
    o.memo =reg('あさのうた\nKey: F  Capo 3\n'+body);
    const bat=(t,old)=>{ songs=old||[]; const q=parseSheet(t);
      batch=[{name:'x',ok:true,pick:true,text:q.body,folder:'A',title:q.title,artist:'',capoBase:q.capoBase,key:q.infoKey,capo:q.infoCapo,textCapo:q.textCapo,bpm:100}];
      if (old) Object.assign(batch[0],{dup:{matchId:old[0].id,group:old[0].id},dupMode:'overwrite'});
      importBatch(); const s=songs[0]; return {key:s.key, capo:s.capo, text:s.text, base:capoBaseOf(s), textCapo:textCapoOf(s), shift:viewShiftOf(s)}; };
    o.batch=bat('あさのうた\nKey: F  Capo 3\n'+body);
    const song={id:'z',title:'あさのうた',artist:'A',text:body,bpm:100,key:'F',capo:5,textCapo:3,capoBase:'play',folder:'A',transpose:0,v:2,sv:2};
    o.back=bat(songToMd(song));                                  // 控えは、書き出したときのまま戻る
    o.v01=bat('---\ntitle: t\nkey: F\ncapo: 5\nsheetcapo: 3\ncapobase: sound\n---\n\n'+body);
    o.over=bat('あさのうた\nC  F  G  C\nあさのひかり\nAm  F  G  C\nきみがわらう',[{...song}]);   // 上書きでも原曲キーは残る
    o.same=sameKey('Key: F  Capo 3\n'+body)===sameKey(body);
    songs=[]; batch=[]; go('list');
    return o;
  });
  check('D2','登録：推測で入れない（未設定・カポ0）', im.plain.key==='' && im.plain.capo===0 && im.plain.shift===0 && /未設定/.test(im.plain.lab), JSON.stringify(im.plain));
  check('D2','登録：「Key: F Capo 3」と書いてあっても入れず、その行を譜面に残す', im.memo.key==='' && im.memo.capo===0 && /Key: F {2}Capo 3/.test(im.memo.text) && im.memo.title==='あさのうた', JSON.stringify(im.memo));
  check('D2','まとめて取り込み：同じ', im.batch.key==='' && im.batch.capo===0 && /Key: F/.test(im.batch.text));
  check('D2','このアプリの書き出しを読むと、キー・カポ・何カポ用かが元どおり', im.back.key==='F' && im.back.capo===5 && im.back.textCapo===3, JSON.stringify(im.back));
  check('D2','V261219-01 の書き出し（sheetcapo）も正しく読む', im.v01.capo===5 && im.v01.textCapo===3 && im.v01.base==='play', JSON.stringify(im.v01));
  check('D2','上書きしたときは原曲キーを残し、新しい譜面（C の形）にカポ5で合わせる', im.over.key==='F' && im.over.capo===5 && im.over.shift===0 && /^C/.test(im.over.text), JSON.stringify(im.over));
  check('D2','前に取り込んだ曲（キーの行なし）と同じ中身なら、同じ曲とみなす', im.same);

  console.log('\n【E】自動で直す … 歌詞の行は触らない／桁は動かさない');
  // 「歌詞の行」は読み取り方で増減しうるので、
  // 日本語を含む行そのものが1文字も変わらないことを見る
  const jp = ()=>p.evaluate(()=>{
    const ta=curEditText(); if(!ta) return [];
    return ta.value.split('\n').filter(L=>/[ぁ-んァ-ヶ一-龠]/.test(L));
  });
  for (const [name,t] of [['ふつう',T_PLAIN],['分数',T_SLASH],['密',T_TIGHT]]){
    await setup(t);
    const before=await jp();
    for (const k of ['squeeze','loosen','slash','on']){
      await p.evaluate(k=>tidySheet(k), k);
    }
    const after=await jp();
    check('E',name+' … 歌詞の行が1文字も変わらない', JSON.stringify(before)===JSON.stringify(after),
          JSON.stringify(before)+' → '+JSON.stringify(after));
  }
  await setup(T_SLASH);
  const e0=await cols();
  await p.evaluate(()=>tidySheet('slash'));
  const e1=await cols();
  await p.evaluate(()=>tidySheet('on'));
  const e2=await cols();
  check('E','分数コードの書き換えで桁が動かない', e0===e1 && e1===e2, e0+' → '+e1+' → '+e2);

  console.log('\n【F】♯／♭ の切り替えは、音を変えない');
  await setup('A#      D#      G#      C#\nあさのひかり',{key:'A#'});
  const f0=await p.evaluate(()=>{
    const ta=curEditText();
    return ta.value.split('\n')[0].match(/\S+/g).map(x=>pc(normTok(x.replace(/m$/,''))));
  });
  await p.evaluate(()=>setKeySpell('flat'));
  const f1=await p.evaluate(()=>{
    const ta=curEditText();
    return ta.value.split('\n')[0].match(/\S+/g).map(x=>pc(normTok(x.replace(/m$/,''))));
  });
  check('F','♭に直しても音の高さは同じ', JSON.stringify(f0)===JSON.stringify(f1),
        JSON.stringify(f0)+' vs '+JSON.stringify(f1));
  const fw=await p.evaluate(()=>cols=>0||(()=>{const ta=curEditText();
    return ta.value.split('\n')[0];})());
  check('F','桁も動かない', (await cols()).split(' | ')[0]==='0,8,16,24', (await cols()));

  console.log('\n【G】「整理し直す」は外した・V261219-01 で保存した曲も正しく読む（2026-12-19）');
  const gg=await p.evaluate(()=>{
    const o={gone: typeof openTidy==='undefined' && typeof tidyPlan==='undefined', exp: typeof driveExportAll==='function'};
    const T='D       G       A       D\nあさ';
    const mk=(ex)=>Object.assign(parseSheet(T),{id:'g',title:'t',text:T,bpm:100,folder:'A',key:'F',transpose:0,v:2,sv:2},ex);
    const first=()=>document.querySelector('#sheet .sc.c').textContent;
    const open=(s)=>{ songs=[s]; playlists=[]; openSong=null; tab='list'; render(); openSongView('g','list'); return first(); };
    o.play  = open(mk({capo:3,textCapo:3,sheetCapo:3,capoBase:'play'}));
    o.sound = open(mk({capo:3,textCapo:3,sheetCapo:3,capoBase:'sound'}));
    o.moved = open(mk({capo:5,textCapo:3,sheetCapo:3,capoBase:'sound'}));
    editSong('g'); toggleCapoBase();
    o.toSound = document.getElementById('eText').value.trim().split(/\s+/)[0]; o.base1 = capoBaseOf(curEdit());
    toggleCapoBase();
    o.back = document.getElementById('eText').value.trim().split(/\s+/)[0]; o.base2 = capoBaseOf(curEdit());
    cancelEdit(); go('list');
    return o;
  });
  check('G','整理し直すの機能がない。ドライブへの全部書き出しは別に残っている', gg.gone && gg.exp, JSON.stringify(gg));
  check('G','V261219-01 で保存した曲：カポ3なら書いてある D、カポ5なら C で出る（見せ方が「鳴る音」でも）', gg.play==='D' && gg.sound==='D' && gg.moved==='C', JSON.stringify(gg));
  check('G','その曲も編集で 鳴る音（F）⇄ 押さえる形（カポ5の C）に入れ替えて書ける', gg.toSound==='F' && gg.base1==='sound' && gg.back==='C' && gg.base2==='play', JSON.stringify(gg));
  console.log('\n【H】スクロールの速さと BPM は別もの');
  await p.evaluate(()=>{
    const t='C G\nあ'; const s=parseSheet(t);
    Object.assign(s,{id:'a',title:'x',text:t,bpm:100,key:'C',capo:0,folder:'A',transpose:0,v:2,sv:2});
    songs=[s]; openSongView('a','list');
  });
  await p.waitForTimeout(300);
  const h=await p.evaluate(()=>{
    const s=songs[0];
    setScrollPct(60); const px1=scrollPxPerSec(s), sec1=secPerLineOf(s);
    setBpm(200);      const px2=scrollPxPerSec(s), sec2=secPerLineOf(s);
    setScrollPct(30); const px3=scrollPxPerSec(s);
    return {同じ:Math.abs(px1-px2)<0.001, 倍率:+(px1/px3).toFixed(2), sec1:+sec1.toFixed(2), bpm:s.bpm};
  });
  check('H','BPM を変えてもスクロール速度は変わらない', h.同じ);
  check('H','% を半分にすると倍の時間がかかる', Math.abs(h.倍率-2)<0.3, '倍率='+h.倍率);

  console.log('\n【I】クラウドに送る形に undefined が混ざらない');
  const i1=await p.evaluate(()=>{
    const bad=[];
    const walk=(o,path,label)=>{ for(const k in o){ if(o[k]===undefined) bad.push(label+' '+path+k);
      else if(o[k]&&typeof o[k]==='object') walk(o[k],path+k+'.',label); } };
    songs.forEach((s,i)=>walk(forCloud(s),'','曲'+i));
    // ひととおり触ってから、もう一度
    const s=songs[0]; openSong=s.id; editing=s.id;
    setKeySpell('sharp'); setKeySpell('flat'); toggleCapoBase(); toggleCapoBase();
    toggleAlign(); autoSize(); bumpSize(1); setScrollPct(55); setBpm(120); setBeatTop(3);
    songs.forEach((s,i)=>walk(forCloud(s),'','操作後の曲'+i));
    return bad;
  });
  check('I','送信データに undefined なし', i1.length===0, i1.join(', '));

  console.log('\n【J】ドライブは、変わった曲だけ送る');
  const j=await p.evaluate(()=>{
    const s=songs[0];
    const a=driveSnap(s);
    s.plays=(s.plays||0)+1; s.lastOpen=Date.now();
    const b=driveSnap(s);
    s.folder='ロック';
    const c=driveSnap(s);
    return {開いただけでは不変:a===b, ジャンルを変えたら変わる:b!==c};
  });
  check('J','曲を開いただけでは書き出し対象にならない', j.開いただけでは不変);
  check('J','ジャンルを変えると書き出し対象になる', j.ジャンルを変えたら変わる);

  console.log('\n【K】曲画面の移調は、保存されている譜面を書き換えない');
  await p.evaluate(()=>{
    const t='C  G  Am  F\nあ'; const s=parseSheet(t);
    Object.assign(s,{id:'a',title:'x',text:t,bpm:100,key:'C',capo:0,folder:'A',transpose:0,v:2,sv:2});
    songs=[s]; editing=null; openSongView('a','list');
  });
  await p.waitForTimeout(300);
  const k=await p.evaluate(()=>{
    const before=songs[0].text;
    tr(2); const t1=songs[0].text, sh1=shiftOf(songs[0]);
    tr(-2); const t2=songs[0].text;
    return {移調しても本文不変:before===t1 && before===t2, ずれ:sh1};
  });
  check('K','移調しても譜面の文字は変わらない', k.移調しても本文不変);
  check('K','移調ぶんは表示のずれとして持つ', k.ずれ===2, 'shift='+k.ずれ);

  console.log('\n【L】開いた回数（よく使う）は端末だけに持ち、同期で消えない');
  const l = await p.evaluate(()=>{
    const mk=(id,ex)=>Object.assign({id,title:id,text:'C G\nあ',bpm:100,key:'C',capo:0,
      folder:'A',transpose:0,v:2,sv:2}, ex||{});
    const out={};
    savePlays({});
    songs=[mk('a'),mk('b')]; pushed=new Map(); playlists=[];
    bumpPlays(songs[0]); bumpPlays(songs[0]); bumpPlays(songs[1]);
    out.置き場に入る = JSON.stringify(Object.keys(loadPlays()).sort())==='["a","b"]';
    out.クラウドに出さない = !/plays|lastOpen/.test(JSON.stringify(forCloud(songs[0])));
    // クラウドの中身（回数なし）で一覧が入れ替わった状態を作る
    songs=[mk('a'),mk('b')];
    applyPlays();
    out.入れ替わっても戻る = songs[0].plays===2 && songs[1].plays===1;
    // 1曲ぶんだけ足す。ほかの曲の記録を消さない
    savePlays({a:[2,1],b:[1,1],z:[9,1]});
    savePlay('a',3,2);
    const o=loadPlays();
    out.ほかの曲を消さない = o.b && o.b[0]===1 && o.z && o.z[0]===9 && o.a[0]===3;
    // 別バージョンぶんを合わせて数える
    songs=[mk('v1',{vgroup:'g',plays:3}), mk('v2',{vgroup:'g',plays:4})];
    out.版をまとめて数える = playsOf(songs[0])===7 && playsOf(songs[1])===7;
    // 消した曲の記録は外れる
    savePlays({a:[1,1],b:[2,2]}); forgetPlays(['a']);
    out.消した曲は外れる = JSON.stringify(Object.keys(loadPlays()))==='["b"]';
    savePlays({});
    return out;
  });
  check('L','回数は端末の置き場に入る', l.置き場に入る);
  check('L','回数はクラウドに送らない', l.クラウドに出さない);
  check('L','同期で一覧が入れ替わっても回数が戻る', l.入れ替わっても戻る);
  check('L','1曲足してもほかの曲の記録を消さない', l.ほかの曲を消さない);
  check('L','別バージョンぶんを合わせて数える', l.版をまとめて数える);
  check('L','消した曲の記録は置き場から外れる', l.消した曲は外れる);

  console.log('\n【M】自動スクロール中に画面を触っても止まらない（止めるのは停止ボタンだけ）');
  await p.evaluate(()=>{
    let t=''; for(let i=0;i<120;i++) t+='C       G\nあさのひかりのなかで'+i+'\n';
    const s=parseSheet(t);
    Object.assign(s,{id:'a',title:'x',text:t,bpm:100,key:'C',capo:0,folder:'A',transpose:0,v:2,sv:2,scrollPct:100});
    songs=[s]; openSongView('a','list'); document.getElementById('main').scrollTop=0;
  });
  await p.waitForTimeout(300);
  const fire = (type)=>p.evaluate((ty)=>{
    const m=document.getElementById('main');
    const tc=new Touch({identifier:1,target:m,clientX:200,clientY:300});
    m.dispatchEvent(new TouchEvent(ty,{bubbles:true,touches:ty==='touchstart'?[tc]:[],changedTouches:[tc]}));
  }, type);
  const top = ()=>p.evaluate(()=>document.getElementById('main').scrollTop);
  await p.evaluate(()=>{ songs[0].introSec=0; startScroll(); });
  await p.waitForTimeout(600);
  await fire('touchstart');
  const m1 = await p.evaluate(()=>({scrolling, hold:scrollHold}));
  const y1 = await top(); await p.waitForTimeout(500); const y2 = await top();
  // 指で動かしたぶんはそのまま残す
  await p.evaluate(()=>{ document.getElementById('main').scrollTop += 300; });
  const y3 = await top();
  await fire('touchend');
  await p.waitForTimeout(900);
  const y4 = await top();
  const m2 = await p.evaluate(()=>({scrolling, hold:scrollHold}));
  await p.evaluate(()=>stopScroll());
  const m3 = await p.evaluate(()=>({scrolling, hold:scrollHold}));
  check('M','触れても自動スクロールは止まらない', m1.scrolling && m1.hold);
  check('M','指が触れている間は送らない', y2===y1, `${y1}→${y2}`);
  check('M','離すと、指で動かした位置から続きを送る', m2.scrolling && !m2.hold && y4>y3, `${y3}→${y4}`);
  check('M','停止ボタンでは止まる', !m3.scrolling && !m3.hold);

  console.log('\n【N】小節線の整理と、コードのうしろの余白（2026-11-24 追加）');
  const nn = await p.evaluate(()=>{
    const o={};
    // 半角 / を小節線に。離れている / だけを全角にし、分数コードには触らない
    o.半角を小節線に = barsToFull('C / G / Am / F\n') === 'C ／ G ／ Am ／ F\n';
    o.分数は触らない = barsToFull('C/G / D/A\n') === 'C/G ／ D/A\n';
    // 小節線4つごとに改行する
    const w = wrapBars('C／ G／ Am／ F／ D／ A／ Bm／ G／ C／ F／\n').trim().split('\n');
    o.小節4つで折り返す = w.length === 3 && w[0] === 'C／ G／ Am／ F／';
    o.折り返しの単位は4 = w[1] === 'D／ A／ Bm／ G／';
    // 歌詞が下に付いている行は、位置関係が崩れるので折り返さない
    const keep = 'C／ G／ Am／ F／ D／ A／\nあさのひかり\n';
    o.歌詞つきは折り返さない = wrapBars(keep) === keep;
    return o;
  });
  check('N','離れた半角 / を小節線（全角）に直す', nn.半角を小節線に);
  check('N','分数コードの / は小節線にしない', nn.分数は触らない);
  check('N','小節線4つごとに改行する', nn.小節4つで折り返す);
  check('N','折り返しの単位は4小節', nn.折り返しの単位は4);
  check('N','歌詞が下にある行は折り返さない', nn.歌詞つきは折り返さない);

  // 歌詞が短くてもコードどうしがくっつかない（コードのうしろに全角1つぶんの余白）
  const gap = await p.evaluate(()=>{
    const t = 'C   G   Am  F\nあ\n';
    const s2 = parseSheet(t);
    Object.assign(s2,{id:'g',title:'g',text:t,bpm:100,key:'C',capo:0,folder:'A',transpose:0,v:2,sv:2});
    songs=[s2]; openSongView('g','list');
    const sc = [...document.querySelectorAll('#sheet .seg .sc')];
    if (sc.length < 2) return {n:sc.length};
    const pad = parseFloat(getComputedStyle(sc[0]).paddingRight) || 0;
    // 隣り合うコードの字のあいだに、すきまがあること
    const a1 = sc[0].getBoundingClientRect(), a2 = sc[1].getBoundingClientRect();
    return {n:sc.length, pad, すきま: Math.round(a2.left - a1.right + pad)};
  });
  check('N','コードのうしろに余白がある（歌詞が短くてもくっつかない）',
        gap.n >= 2 && gap.pad > 4, `段 ${gap.n} / 余白 ${gap.pad}px`);

  console.log('\n【O】「歌詞のみ」は見え方だけ。本文・同期・送りの速さを変えない（2026-11-24 追加）');
  await p.evaluate(()=>{
    let t='Aメロ\nC       G       Am      F\nあさのひかりのなかで\nC       G\n\n';
    for(let i=0;i<60;i++) t+='F       G       C\nきみがわらう'+i+'\n';
    const s=parseSheet(t);
    Object.assign(s,{id:'a',title:'x',text:t,bpm:100,key:'C',capo:0,folder:'A',transpose:0,v:2,sv:2,scrollPct:60});
    songs=[s]; editing=null; if (lyricsOnly) toggleLyricsOnly(); openSongView('a','list');
    document.getElementById('main').scrollTop=0;
  });
  await p.waitForTimeout(300);
  const look = ()=>p.evaluate(()=>{
    const sh=document.getElementById('sheet');
    const txt=sh.innerText;
    // 歌詞はコードの位置で細切れになっているので、かたまりごとにつなげて数える
    const lyrText=[...sh.querySelectorAll('.blk')].map(bk=>
      [...bk.querySelectorAll('.sl, .lrow:not(.lsec)')].map(e=>e.textContent).join('').replace(/\s+/g,'')).join('\n');
    return {sc:sh.querySelectorAll('.seg .sc').length, txt,
      lyr:(lyrText.match(/きみがわらう\d+/g)||[]).length, first:/あさのひかりのなかで/.test(lyrText),
      sec:/Aメロ/.test(txt), chordName:/\bAm\b/.test(txt),
      perRow: scrollPxPerSec(songs[0]) / sheetRowH(), btn:document.getElementById('lyrBtn').classList.contains('on')};
  });
  const o0 = await look();
  const before = await p.evaluate(()=>songs[0].text);
  await p.evaluate(()=>{ startScroll(); toggleLyricsOnly(); });
  await p.waitForTimeout(200);
  const o1 = await look();
  const o1x = await p.evaluate(()=>({scrolling, stored:localStorage.getItem('cn_lyricsOnly'),
    cloud:/lyricsOnly/.test(JSON.stringify(forCloud(songs[0]))), text:songs[0].text}));
  await p.evaluate(()=>{ toggleLyricsOnly(); stopScroll(); });
  await p.waitForTimeout(200);
  const o2 = await look();
  const o2x = await p.evaluate(()=>({stored:localStorage.getItem('cn_lyricsOnly'), text:songs[0].text}));
  check('O','押すとコード行が消える', o0.sc>0 && o1.sc===0 && !o1.chordName && o1.btn, `${o0.sc}→${o1.sc}`);
  check('O','歌詞は1行も欠けない', o1.first && o1.lyr===60 && o0.lyr===60, `${o0.lyr}→${o1.lyr}`);
  check('O','区切りの見出し（Aメロなど）は残る', o0.sec && o1.sec);
  check('O','もう一度押すと元どおりに出る', o2.sc===o0.sc && !o2.btn && o2.txt===o0.txt);
  check('O','譜面の本文（text）は書き換えない', o1x.text===before && o2x.text===before);
  check('O','端末の設定に持ち、曲のデータ（クラウド）には入れない', o1x.stored==='1' && o2x.stored===null && !o1x.cloud);
  check('O','切り替えても自動スクロールは止まらない', o1x.scrolling);
  check('O','送りの速さは「1行あたりの秒数」のまま', Math.abs(o1.perRow-o0.perRow)<1e-9 && Math.abs(o2.perRow-o0.perRow)<1e-9);

  console.log('\n【P】編集の途中で画面が組み直されても、入力中の直しは消えない（2026-12-04 追加）');
  // 三好さんの報告：編集中に「表示の確認」のそろえを切り替えたら、直す前に戻った。
  // そろえの保存 → 同期で曲が届く → 画面の組み直し、で入力欄が保存済みの譜面に戻っていた
  const pp = await p.evaluate(()=>{
    const t='C       G\nあさのひかり\n';
    const mk=id=>{ const s=parseSheet(t); return Object.assign(s,{id,title:'元の曲名',artist:'A',text:t,bpm:100,key:'C',capo:0,
      folder:'A',transpose:0,v:2,sv:2}); };
    songs=[mk('a'),mk('b')]; playlists=[]; openSong=null; editing=null; render(); editSong('a');
    const ta=document.getElementById('eText');
    const typed='C       G       Am\nあさのひかりのなかで\nF\nきみがわらう\n';
    ta.value=typed; ta.dispatchEvent(new Event('input'));
    document.getElementById('eTitle').value='直した曲名';
    const o={};
    togglePrevAlign();
    // 同期で曲が届いたときと同じ：一覧がクラウドの中身（保存前の譜面）で入れ替わり、画面を組み直す
    songs=songs.map(x=>JSON.parse(JSON.stringify(x))); render();
    o.そろえ後も本文が残る = document.getElementById('eText').value===typed;
    o.曲名も残る = document.getElementById('eTitle').value==='直した曲名';
    o.確認の表示も入力どおり = /きみがわらう/.test(document.getElementById('editPrev').innerText);
    o.保存前は本体を書き換えない = songs[0].text===t;
    togglePrevAlign(); render();
    o.もう一度切り替えても残る = document.getElementById('eText').value===typed;
    saveEdit();
    o.保存すると直しが入る = songs.find(x=>x.id==='a').text===typed;
    // 別の曲の編集に移ったら、前の曲の入力は持ち越さない
    editSong('b');
    o.別の曲には持ち越さない = document.getElementById('eText').value===t;
    // 同じ曲でも、編集を開き直したら保存済みの譜面から始める
    document.getElementById('eText').value='もちこさない'; editSong('b');
    o.開き直しは保存済みから = document.getElementById('eText').value===t;
    // 「戻る」で取り消したら、次に開いたときは保存済みの譜面
    document.getElementById('eText').value='けしてほしい'; cancelEdit(); editSong('b');
    o.取り消しは元どおり = document.getElementById('eText').value===t;
    cancelEdit();
    return o;
  });
  check('P','そろえを切り替えて画面が組み直されても、入力中の譜面が残る', pp.そろえ後も本文が残る);
  check('P','曲名など、ほかの入力欄も残る', pp.曲名も残る);
  check('P','確認の表示も入力中の譜面で出る', pp.確認の表示も入力どおり);
  check('P','保存するまで曲の本体は書き換えない', pp.保存前は本体を書き換えない);
  check('P','何度切り替えても残る', pp.もう一度切り替えても残る);
  check('P','上書き保存すると直しが入る', pp.保存すると直しが入る);
  check('P','別の曲の編集には持ち越さない', pp.別の曲には持ち越さない);
  check('P','編集を開き直したら、保存済みの譜面から始まる', pp.開き直しは保存済みから);
  check('P','「戻る」で取り消せば元の譜面に戻る', pp.取り消しは元どおり);

  console.log('\n【Q】「コードを入れる」の候補は、原曲キーの ♯／♭ の指定に従う（2026-12-04 追加）');
  // 三好さんの報告：原曲キーで「♭ で表示」にしても、コードを入れる欄が ♭ で出てこなかった。
  // 候補を作る paletteFor が指定を見ておらず、E♭ の全角 ♭ も読めずに E のキーで出していた
  const qq = await p.evaluate(()=>{
    const t='D#      G#\nあさのひかり\n';
    const s=parseSheet(t); Object.assign(s,{id:'q',title:'Q',artist:'A',text:t,bpm:100,key:'D♯',capo:0,
      folder:'A',transpose:0,v:2,sv:2,acc:'sharp'});
    songs=[s]; playlists=[]; openSong=null; editing=null; render(); editSong('q');
    const pal=()=>[...document.querySelectorAll('#palette button.pk')].map(b=>b.textContent);
    const o={};
    o.sharp=pal();
    setKeySpell('flat');
    o.flat=pal(); o.keyFlat=songs[0].key; o.textFlat=document.getElementById('eText').value;
    setKeySpell('sharp');
    o.back=pal(); o.keyBack=songs[0].key;
    closePop(); cancelEdit();
    o.fullFlat = paletteFor('E♭', true).main;          // 全角の ♭ を読む
    o.fullSharpKeyFlatPref = paletteFor('D♯', true).main;
    o.fSharp = paletteFor('F', false).main;            // ♯ を選んだら F でも A# で出す
    o.fAuto  = paletteFor('F').main;                   // 指定なしは今までどおりキーで決める
    o.gAuto  = paletteFor('G').main;
    return o;
  });
  const noSharp = a => a.length && a.every(x=>!/[#♯]/.test(x));
  const noFlat  = a => a.length && a.every(x=>!/^[A-G][b♭]/.test(x));
  check('Q','「♭ で表示」にすると、コードを入れる候補が ♭ で出る', noSharp(qq.flat) && qq.flat.includes('Eb') && qq.flat.includes('Ab'));
  check('Q','「♯ で表示」なら ♯ で出る', noFlat(qq.sharp) && qq.sharp.includes('D#') && noFlat(qq.back));
  check('Q','原曲キーの書き方も一緒にそろう（D♯ ⇄ E♭）', qq.keyFlat==='E♭' && qq.keyBack==='D♯');
  check('Q','譜面のコードも ♭ に書き換わる（従来どおり）', /^Eb\s+Ab/.test(qq.textFlat));
  check('Q','E♭ のような全角の ♭ のキーを、E と読み違えない', qq.fullFlat[0]==='Eb' && qq.fullSharpKeyFlatPref[0]==='Eb');
  check('Q','♯ を選んだ曲は、F のキーでも A# で出す', qq.fSharp.includes('A#') && !qq.fSharp.includes('Bb'));
  check('Q','指定なしの曲は今までどおり（F は Bb・G は F#dim）', qq.fAuto.includes('Bb') && qq.gAuto.includes('F#dim'));

  console.log('\n【R】曲の画面で譜面をタップすると自動スクロールの開始・停止（2026-12-04 追加）');
  // 三好さんの要望：「楽曲の画面をタップしたら開始、もう一度タップしたらストップ」。
  // なぞって動かしても止めない（【M】）・コード名のタップは押さえ方を出す、は崩さない
  await p.evaluate(()=>{
    let t=''; for(let i=0;i<120;i++) t+='C       G\nあさのひかりのなかで'+i+'\n';
    const s=parseSheet(t);
    Object.assign(s,{id:'r',title:'x',text:t,bpm:100,key:'C',capo:0,folder:'A',transpose:0,v:2,sv:2,scrollPct:100,introSec:0});
    songs=[s]; openSongView('r','list'); document.getElementById('main').scrollTop=0; stopScroll();
  });
  await p.waitForTimeout(200);
  const lyr = p.locator('#sheet .sl').first();
  await lyr.click();                                  // 本物のクリック（タップ）
  await p.waitForTimeout(400);                        // ダブルタップと見分けるため、1回タップは少し待ってから切り替わる（2026-12-14）
  const r1 = await p.evaluate(()=>({scrolling, btn:(document.getElementById('scrollBtn')||{}).textContent}));
  await p.waitForTimeout(600);
  const ry1 = await p.evaluate(()=>document.getElementById('main').scrollTop);
  // なぞって画面を動かす（指を置いて離すだけ。click は出ない）→ 止まらない
  await p.evaluate(()=>{
    const m=document.getElementById('main');
    const tc=new Touch({identifier:2,target:m,clientX:200,clientY:300});
    m.dispatchEvent(new TouchEvent('touchstart',{bubbles:true,touches:[tc],changedTouches:[tc]}));
    m.scrollTop += 200;
    m.dispatchEvent(new TouchEvent('touchend',{bubbles:true,touches:[],changedTouches:[tc]}));
  });
  const r2 = await p.evaluate(()=>scrolling);
  // コード名のタップは押さえ方を出すだけで、送りは切り替えない
  const r3 = await p.evaluate(()=>{
    document.querySelector('#sheet .sc.c').click();
    const o={scrolling, pop:!document.getElementById('pop').hidden};
    closePop(); return o;
  });
  // 文字を選んでいるときは切り替えない
  const r4 = await p.evaluate(()=>{
    const el=document.querySelector('#sheet .sl'); const rg=document.createRange(); rg.selectNodeContents(el);
    const sel=window.getSelection(); sel.removeAllRanges(); sel.addRange(rg);
    el.click(); const o=scrolling; sel.removeAllRanges(); return o;
  });
  await p.locator('#sheet .sl').nth(3).click();       // もう一度タップ → 止まる
  await p.waitForTimeout(400);
  const r5 = await p.evaluate(()=>({scrolling, btn:(document.getElementById('scrollBtn')||{}).textContent}));
  // 停止ボタン・開始ボタンは今までどおり
  const r6 = await p.evaluate(()=>{ toggleScroll(); const a=scrolling; toggleScroll(); return a && !scrolling; });
  // 編集画面の「表示の確認」をタップしても送りは始まらない
  const r7 = await p.evaluate(()=>{
    editSong('r'); const box=document.getElementById('editPrev');
    const l=box && box.querySelector('.sl'); if (l) l.click();
    const o=scrolling; cancelEdit(); stopScroll(); return o;
  });
  check('R','譜面をタップすると自動スクロールが始まる', r1.scrolling && r1.btn==='停止' && ry1>0);
  check('R','なぞって画面を動かしても止まらない（【M】のまま）', r2);
  check('R','コード名のタップは押さえ方を出すだけで、送りは止めない', r3.scrolling && r3.pop);
  check('R','文字を選んでいるときのタップでは切り替えない', r4);
  check('R','もう一度タップすると止まる', !r5.scrolling && r5.btn==='自動スクロール');
  check('R','ボタンでの開始・停止は今までどおり', r6);
  check('R','編集画面の確認表示をタップしても送りは始まらない', r7===false);

  console.log('\n【S】キーの名前の出し方と、説明の行（2027-01-02 改。「食い違っています」は出さない）');
  const ss = await p.evaluate(()=>{
    const AB='Ab      Db      Eb      Ab\nあさのひかり\nFm      Db      Eb      Ab\nきみがわらう\n';
    const run=(ex)=>{ const s=parseSheet(AB);
      Object.assign(s,{id:'s',title:'t',artist:'A',text:AB,bpm:100,key:'A♭',capo:0,folder:'A',transpose:0,v:2,sv:2,capoBase:'play'}, ex||{});
      songs=[s]; playlists=[]; tab='list'; openSong=null; render(); editSong('s');
      const r={own:ownKeyOf(s), ring:ringKeyOf(s), note:document.getElementById('keyNote').innerText}; cancelEdit(); return r; };
    return {flat:run(), sharp:run({acc:'sharp'}), sheet:run({key:'G♯'}), sound:run({capo:1,capoBase:'sound'}), moved:run({capo:3,textCapo:0}), cap:run({key:'C',capo:2}), fs:run({key:'F#m'})};
  });
  check('S','A♭ の曲は A♭ と出る（G♯ と出さない）', ss.flat.own==='A♭' && ss.flat.ring==='A♭', JSON.stringify(ss.flat));
  check('S','♯ で表示を選んだ曲は G♯ と出る', ss.sharp.own==='G♯', JSON.stringify(ss.sharp));
  check('S','C をカポ2で弾く形は B♭、F♯m は F♯m と出る', ss.cap.own==='B♭' && ss.fs.own==='F♯m', ss.cap.own+' '+ss.fs.own);
  check('S','文字が押さえる形と同じなら、書いてあるキーは出さない', !/書いてあります/.test(ss.flat.note), ss.flat.note);
  check('S','鳴る音で見せている・曲の画面でカポを動かした曲では、文字のキーを知らせる', /A♭ で書いてあります/.test(ss.sound.note) && /A♭ で書いてあります/.test(ss.moved.note), ss.sound.note+' / '+ss.moved.note);
  check('S','「食い違っています」はどこにも出ない', !/食い違/.test(JSON.stringify(ss)));

  console.log('\n【T】カポ → 譜面の音 → コードを入れる、の順につながる（2026-12-04 追加）');
  // 三好さんの指示：「優先順位は 原曲キー、カポ、譜面の音、それからコードを入れる」。
  // それぞれを並列の設定として扱っていたので、どこかを変えると別の所が取り残されていた
  const tt = await p.evaluate(()=>{
    const AB='Ab      Db      Eb      Ab\nあさのひかり\nFm      Db      Eb      Ab\nきみがわらう\n';
    const s0=parseSheet(AB); Object.assign(s0,{id:'t',title:'t',artist:'A',text:AB,bpm:100,key:'A♭',capo:0,folder:'A',transpose:0,v:2,sv:2,capoBase:'play'});
    songs=[s0]; playlists=[]; tab='list'; openSong=null; render(); editSong('t');
    const st=(tag)=>{ const s=curEdit();
      const prev=document.getElementById('editPrev');
      return {tag, key:s.key, sound:soundKeyOf(s), capo:s.capo, base:capoBaseOf(s),
        text:document.getElementById('eText').value.split('\n')[0].trim().split(/\s+/)[0],
        pal:[...document.querySelectorAll('#palette button.pk')][0].textContent,
        off:/食い違って/.test(document.getElementById('keyNote').innerText),
        view:(()=>{ const t=document.createElement('div'); t.appendChild(renderSheet({...s, text:document.getElementById('eText').value}));
          return t.querySelector('.sc.c').textContent; })()};
    };
    const r=[];
    r.push(st('はじめ'));
    setEditCapo(1);        r.push(st('カポ1（押さえる形）'));
    toggleCapoBase();      r.push(st('鳴る音に切替'));
    setEditCapo(2);        r.push(st('鳴る音のままカポ2'));
    toggleCapoBase();      r.push(st('押さえる形に戻す'));
    saveEdit();
    // 曲の画面でカポだけ動かす（文字は書き換えず、見せ方だけずらす）→ 編集を開く
    openSong='t'; render(); capo(1);
    const songView=document.querySelector('#sheet .sc.c').textContent;
    editSong('t');          r.push(st('曲の画面でカポ3にしてから編集'));
    setEditCapo(0);        r.push(st('編集でカポなしに'));
    cancelEdit();
    return {r, songView};
  });
  const T = tt.r, same=(a,b)=>p.evaluate(([a,b])=>sameKeyName(a,b),[a,b]);
  check('T','どの操作でも原曲キー・鳴る音は A♭ のまま', T.every(x=>x.key==='A♭' && x.sound==='A♭'), T.map(x=>x.key+'/'+x.sound).join(' '));
  check('T','どの操作でも食い違いは出ない', T.every(x=>!x.off), T.filter(x=>x.off).map(x=>x.tag).join('、'));
  check('T','カポ1の押さえる形では、譜面・表示・コードを入れるが G', T[1].text==='G' && T[1].view==='G' && T[1].pal==='G', JSON.stringify(T[1]));
  // 2026-12-14 から「譜面の音」は編集画面で見比べるためだけ。曲の画面（view）はいつもカポの押さえる形
  check('T','鳴る音に切り替えると、譜面・コードを入れるが Ab（原曲キー）。曲の画面はカポ1の形 G', T[2].text==='Ab' && T[2].view==='G' && T[2].pal==='Ab', JSON.stringify(T[2]));
  check('T','鳴る音のままカポを変えても、譜面・コードを入れるは Ab のまま。曲の画面はカポ2の形 G♭', T[3].text==='Ab' && await same(T[3].view,'Gb') && T[3].pal==='Ab', JSON.stringify(T[3]));
  let ok4 = await same(T[4].text,'Gb') && await same(T[4].view,'Gb') && await same(T[4].pal,'Gb');
  check('T','押さえる形に戻すと、カポ2の形（G♭）で譜面・表示・コードを入れるがそろう', ok4 && T[4].capo===2, JSON.stringify(T[4]));
  check('T','曲の画面でカポ3にすると、表示は F（A♭ の3つ下）', await same(tt.songView,'F'), tt.songView);
  check('T','そのあと編集を開くと、カポは編集で決めた2のまま。譜面・コードを入れるも G♭ のまま', T[5].capo===2 && T[5].text===T[4].text && await same(T[5].pal, T[5].text), JSON.stringify(T[5]));
  check('T','編集でカポなしにすると、譜面が Ab に戻る（書いたときのカポ2から移す）', T[6].text==='Ab' && T[6].pal==='Ab', JSON.stringify(T[6]));
  console.log('\n【U】押さえ方からコード名を推測・11th/13th・マイコードを変換候補に（2026-12-04 追加）');
  const uu = await p.evaluate(()=>{
    const o={};
    const g=f=>(guessChordNames(f)[0]||{}).name;
    o.guess = {
      C:g([-1,3,2,0,1,0]), Em:g([0,2,2,0,0,0]), Am7:g([-1,0,2,0,1,0]), G7:g([3,2,0,0,0,1]),
      Cadd9:g([-1,3,2,0,3,0]), D:g([-1,-1,0,2,3,2]), F:g([1,3,3,2,1,1]), Bm7b5:g([-1,2,3,2,3,-1]),
      E13:g([0,2,0,1,2,0]), A11:g([-1,0,0,0,2,0]), Am11:g([-1,0,0,0,1,0]), E7sus4:g([0,2,0,2,0,0]),
      CoverG:g([3,3,2,0,1,0]), one:g([-1,-1,-1,-1,-1,0])};
    o.alt = guessChordNames([3,2,0,0,0,0]).map(x=>x.name);   // G6 と Em7/G
    o.split = ['C11','C13','Cm11','Am9','C7sus4'].map(n=>{ const s=splitChord(n); return s.root+'|'+s.qual; });
    o.shapes = ['11','13','m11','7sus4','m9'].map(q=>[q, buildShapes('C',q).length, buildShapes('A',q).length]);
    o.quals = QUALITIES.map(x=>x.q);
    // 押さえ方を入れる画面：推測が出て、押すとコード名に入る。弦を動かしても打った名前は消えない
    openFretEditor();
    document.getElementById('fcName').value='かり'; fretDraft.name='かり';
    fretDraft.frets=[-1,0,2,2,1,0]; drawFretEditor();
    o.editorGuess = document.getElementById('fretGuess').innerText;
    document.getElementById('fcName').value='かり2'; fretDraft.name='かり2';
    bumpFret(5, 1);                     // 1弦を 0→1
    o.nameKept = document.getElementById('fcName').value;
    o.guessAfterBump = document.getElementById('fretGuess').innerText;
    useFretGuess('Am'); o.picked = document.getElementById('fcName').value;
    closePop();
    // 「?」で仮登録したものに推測が出て、その名前に変えられる
    myChords=[{name:'?', frets:[-1,0,2,2,1,0]}, {name:'Cadd9', frets:[-1,3,2,0,3,0]}, {name:'C#m7-5'}];
    openSong=null; editing=null; tab='ch'; render(); drawMyChords();
    const list = document.getElementById('myChordList');
    o.myList = list ? list.innerText : '(なし)';
    renameMyChord(0, 'Am'); o.renamed = myChords[0].name;
    // 編集画面で打ちかけたら、マイコードが候補に出る
    const t='C\nあさのひかり\n';
    const s=parseSheet(t); Object.assign(s,{id:'u',title:'u',artist:'A',text:t,bpm:100,key:'C',capo:0,folder:'A',transpose:0,v:2,sv:2});
    songs=[s]; playlists=[]; tab='list'; openSong=null; render(); editSong('u');
    const ta=document.getElementById('eText');
    ta.selectionStart=ta.selectionEnd=1; chordSuggest();
    const box=document.getElementById('chordSuggest');
    o.sugShown = !box.hidden; o.sug=[...box.querySelectorAll('button')].map(b=>b.textContent);
    applyChordSuggest('Cadd9'); o.applied = ta.value.split('\n')[0];
    o.afterHidden = box.hidden;
    // 歌詞の行では出さない
    ta.selectionStart=ta.selectionEnd=ta.value.indexOf('ひかり'); chordSuggest(); o.lyricHidden = box.hidden;
    // 行のとちゅうでも、空白のあとの打ちかけを見る
    ta.value='G  C#\nあさのひかり\n'; ta.selectionStart=ta.selectionEnd=5; chordSuggest();
    o.midSug=[...box.querySelectorAll('button')].map(b=>b.textContent);
    cancelEdit(); myChords=[];
    return o;
  });
  const G = uu.guess;
  check('U','よく使う形を正しく推測する（C Em Am7 G7 Cadd9 D F）',
    G.C==='C' && G.Em==='Em' && G.Am7==='Am7' && G.G7==='G7' && G.Cadd9==='Cadd9' && G.D==='D' && G.F==='F', JSON.stringify(G));
  check('U','11th・13th・7sus4・m7-5 も推測する', G.E13==='E13' && G.A11==='A11' && G.Am11==='Am11' && G.E7sus4==='E7sus4' && G.Bm7b5==='Bm7-5', JSON.stringify(G));
  check('U','低い弦が根音でなければ分数で出す（C/G）', G.CoverG==='C/G', G.CoverG);
  check('U','ほかの読み方も出す（G6 と Em7/G）', uu.alt[0]==='G6' && uu.alt.includes('Em7/G'), uu.alt.join(' '));
  check('U','押さえる弦が1本だけなら推測しない', G.one===undefined);
  check('U','C11・C13・Cm11・Am9・C7sus4 を、それぞれの種類として読む', uu.split.join(',')==='C|11,C|13,C|m11,A|m9,C|7sus4', uu.split.join(','));
  check('U','コード表に 11th・13th などの押さえ方が出る', uu.shapes.every(x=>x[1]>0 && x[2]>0), JSON.stringify(uu.shapes));
  check('U','コード表の種類に 11・13・m11・m9・7sus4 が入っている', ['11','13','m11','m9','7sus4'].every(q=>uu.quals.includes(q)));
  check('U','押さえ方を入れる画面に、推測したコード名が出る', /Am/.test(uu.editorGuess), uu.editorGuess);
  check('U','弦を動かしても、打っていたコード名は消えない／推測は出し直す', uu.nameKept==='かり2' && /FM7\/A/.test(uu.guessAfterBump), uu.nameKept+' / '+uu.guessAfterBump);
  check('U','推測の候補を押すとコード名の欄に入る', uu.picked==='Am');
  check('U','「?」で入れた押さえ方に推測が出て、その名前に変えられる', /推測: Am/.test(uu.myList) && uu.renamed==='Am', uu.myList.replace(/\s+/g,' '));
  check('U','編集画面で C と打つと、マイコードの Cadd9・C#m7-5 が候補に出る', uu.sugShown && uu.sug.includes('Cadd9') && uu.sug.includes('C#m7-5'), uu.sug.join(' '));
  check('U','候補を押すと、打ちかけの文字がそのコード名になる', uu.applied==='Cadd9' && uu.afterHidden, uu.applied);
  check('U','歌詞の行では候補を出さない', uu.lyricHidden);
  check('U','行のとちゅうの打ちかけ（C#）にも候補を出す', uu.midSug.join(' ')==='C#m7-5', uu.midSug.join(' '));

  console.log('\n【V】響きのきれいなローコードの進行（2026-12-04 追加・2026-12-31 自作に入れ替え）');
  const vv = await p.evaluate(async ()=>{
    const o={bad:[]};
    const OPEN=[4,9,2,7,11,4];
    o.count = PRETTY_FLOWS.length; o.keys = new Set(PRETTY_FLOWS.map(g=>g.key)).size;
    // コード名どおりの音だけが鳴り（省いてよいのは5度だけ）、名前の低い音がいちばん低く、4フレットまで・指4本まで
    PRETTY_FLOWS.forEach(g=>g.list.forEach(([n,f])=>{
      const sp=splitChord(n), t=GUESS_TYPES.find(x=>x.q===(sp.qual==='dim'?'dim7':sp.qual)), r=pc(sp.root), bs=slashBass(n);
      const on=f.map((x,i)=>x<0?null:(OPEN[i]+x)%12).filter(x=>x!=null), iv=on.map(x=>(x-r+12)%12);
      const low=bs==null?r:bs;
      if (f.length!==6 || !isChordName(normTok(n)) || !t || on[0]!==low || !t.need.every(x=>iv.includes(x))
        || !iv.every((x,i)=>i===0 || [...t.need,...t.opt].includes(x)) || Math.max(...f)>4 || fingersNeeded(f)>4) o.bad.push(g.id+' '+n);
    }));
    const pk=[progId,progRoot,progStyle,progPlay]; progStyle='A';
    myChords=[]; openSong=null; editing=null; tab='ch'; render();
    o.chGone = !document.getElementById('flowPick') && !/響きのきれいなローコードの進行/.test(document.getElementById('view').textContent);
    tab='prog'; render();
    o.old = /渡部|watanabe/.test(document.documentElement.innerHTML);
    o.btns = document.querySelectorAll('#flowPick .pk').length;
    const names=()=>[...document.querySelectorAll('#progOut .dn')].map(e=>e.textContent).join(' ');
    setProg('c-top'); o.first = names(); setProg('am-line'); o.second = names();
    o.on = [...document.querySelectorAll('#flowPick .pk.on')].map(e=>e.textContent).join();
    o.head = progKeyName()+' '+document.getElementById('progDegrees').textContent;
    // ループ再生 → もう一度押すと止まる → ほかの画面へ移っても止まる
    const wait=ms=>new Promise(r=>setTimeout(r,ms)), btn=()=>document.getElementById('progPlayBtn').textContent;
    toggleProg(); await wait(200); o.play = progOn && gtLive.length>0 && /止める/.test(btn());
    toggleProg(); o.stop = !progOn && gtLive.length===0 && /ループ/.test(btn());
    toggleProg(); await wait(150); go('list'); o.stopTab = !progOn && gtLive.length===0; go('prog');
    // 元のキーでは選んだ押さえ方のまま、キーを変えると名前も形も付いてくる。どのキー・型でも形が出て、名前どおりの音だけ
    setProg('c-top'); o.own = progList.every((c,i)=>c.v.frets.join()===PRETTY_FLOWS[0].list[i][1].join());
    setProgRoot(2); o.up = names(); o.back = !!document.getElementById('flowHome'); setProgRoot(0); o.back2 = !document.getElementById('flowHome');
    o.none=[]; FLOW_PROGS.forEach(x=>{ for (let k=0;k<12;k++) ['A','B','C'].forEach(st=>{ progStyle=st; flowChords(x,k).forEach(c=>{
      const v=progVoicing(c), on=v&&v.frets.map((f,i)=>f<0?null:(OPEN[i]+f)%12).filter(z=>z!=null);
      if (!v || on[0]!==(c.bass==null?c.rootPc:c.bass) || !isChordName(normTok(c.name))) o.none.push(x.id+' '+k+st+' '+c.name); }); }); }); progStyle='A';
    setProg('c-top'); keepProgChord(0); keepProgChord(0);
    o.mine = JSON.stringify(myChords.map(m=>[m.name,m.frets]));
    showChord('Cadd9'); o.popFirst=(document.querySelector('#popGrid .dl')||{}).textContent; closePop();
    myChords=[];
    showChord('G/B'); o.slash=(document.querySelector('#popGrid .dl')||{}).textContent; closePop();
    o.tension = ['Bm7(9,11)','Bb(9,#11)','Gm7(11,13)'].map(n=>isChordName(n));
    o.tensionLine = lineKind('Bm7(9,11)   Gm7(11,13)');
    [progId,progRoot,progStyle,progPlay]=pk; go('list');
    return o;
  });
  check('V','進行の押さえ方は、どれもコード名どおりの音が鳴り、4フレットまで・指4本まで', vv.count>=12 && vv.keys>=9 && vv.bad.length===0, vv.count+' '+vv.keys+' '+vv.bad.join('、'));
  check('V','記事から写した一覧と出典の表示は残っていない', !vv.old);
  check('V','進行のボタンが並び、選ぶと中身とボタンの印が変わる', vv.btns===vv.count && /^Cadd9 G\/B/.test(vv.first) && /^Am AmM7/.test(vv.second) && /^影が伸びるように/.test(vv.on) && /^Am Ⅰm → ⅠmM7/.test(vv.head), JSON.stringify([vv.btns,vv.first,vv.second,vv.on,vv.head]));
  check('V','この進行は「進行」のタブの中だけにある（コードのタブからは移した）', vv.chGone);
  check('V','元のキーでは選んだ押さえ方のまま。キーを変えると名前も形も付いてきて、元のキーに戻せる', vv.own && /^Dadd9 A\/C# Bm7 Gadd9/.test(vv.up) && vv.back && vv.back2 && vv.none.length===0, JSON.stringify([vv.own,vv.up,vv.back,vv.back2,vv.none.slice(0,8)]));
  check('V','ループ再生で鳴り、もう一度押すか画面を移ると止まる', vv.play && vv.stop && vv.stopTab, JSON.stringify([vv.play,vv.stop,vv.stopTab]));
  check('V','「マイコードに入れる」で押さえ方ごと入る・二重には入らない', vv.mine==='[["Cadd9",[-1,3,2,0,3,3]]]', vv.mine);
  check('V','譜面でコード名を押すと、自分の押さえ方が先。G/B はきれいな形が先に出る', vv.popFirst==='自分の押さえ方' && vv.slash==='響きのきれいな形', vv.popFirst+' / '+vv.slash);
  check('V','Bm7(9,11) のようにテンションを並べた書き方もコードとして読む', vv.tension.every(Boolean) && vv.tensionLine==='chord', JSON.stringify(vv.tension)+' '+vv.tensionLine);

  console.log('\n【W】コードの音を鳴らす・進行のタブ（2026-12-04 追加）');
  const ww = await p.evaluate(async ()=>{
    const o={};
    const nm = (id, root)=>progChords(PROGRESSIONS.find(x=>x.id===id), root).map(c=>c.name).join(' ');
    o.count = PROGRESSIONS.length;
    o.allParse = PROGRESSIONS.every(p=>p.steps.split(/\s+/).every(t=>parseStep(t)));
    o.royalC = nm('royal', 0);
    o.twoFiveG = nm('251', 7);
    o.andaA = nm('andalusia', 9);
    o.royalBb = nm('royal', 10);            // ♭のキーは ♭ で書く
    o.parse = JSON.stringify(parseStep('bVIM7/2'));
    o.deg = degLabel('bVIIM7');
    // 押さえ方 A / B / C：どのキー・どの進行でも形が出る。B は開放弦2本以上か「きれいな形」、C はセーハ
    o.missing=[]; o.bBad=[]; o.cOpen=[];
    const OPEN=[4,9,2,7,11,4];
    for (let r=0;r<12;r++) PROGRESSIONS.forEach(p=>progChords(p,r).forEach(c=>{
      ['A','B','C'].forEach(st=>{ const v=voicingFor(c,st); if(!v||!v.frets||v.frets.length!==6) o.missing.push(st+' '+c.name); });
      const b=voicingFor(c,'B');
      if (b && b.how==='開放弦を鳴らす形'){
        const low=b.frets.findIndex(x=>x>=0);
        if (b.frets.filter(x=>x===0).length<2 || (OPEN[low]+b.frets[low])%12!==c.rootPc) o.bBad.push(c.name+' '+b.frets.join(''));
      }
      const cc=voicingFor(c,'C');
      if (cc && !/開放弦/.test(cc.how) && cc.frets.some(x=>x===0)) o.cOpen.push(c.name+' '+cc.frets.join(','));
    }));
    o.bC = voicingFor(progChords({mode:'major',steps:'I'},0)[0],'B').frets.join(',');
    // 弦ごとの鳴り方：同じ C3 でも 5弦3フレットと 6弦8フレットで明るさが違う。細い弦ほど明るい
    const oc = new OfflineAudioContext(1, 1, 44100);
    // はじきの元はランダムな雑音で1回ごとに揺れるので、作り直して16回の平均で比べる
    // （まろやかな音にして弦ごとの差が小さくなり、1回だけだとたまに逆転した。2026-12-06）
    const bright = (m, s, f)=>{ let sum = 0;
      for (let k=0;k<16;k++){ delete gtCache[m+'|'+s+'|'+f];
        const y = pluckBuffer(oc, m, s, f).getChannelData(0); let d=0, e=0;
        for (let i=1;i<13000;i++){ d += (y[i]-y[i-1])**2; e += y[i]**2; } sum += d/e; }
      return sum/16; };
    o.c5 = bright(48,1,3); o.c6 = bright(48,0,8);
    o.e1 = bright(64,5,0); o.e2 = bright(64,4,5); o.e4 = bright(64,2,14>12?12:14);
    // アルペジオ：同じ音を続けて弾かない。弦が多ければ間を飛ばす
    o.arp = [arpOrder(6,8), arpOrder(5,8), arpOrder(4,8), arpOrder(6,4), arpOrder(5,4)].map(a=>a.join('')).join(' ');
    // タブの画面
    openSong=null; editing=null; tab='prog'; render();
    o.tabs = [...document.querySelectorAll('nav button, .tabs button, #tabs button')].map(e=>e.textContent.trim()).filter(t=>/進行/.test(t)).length;
    o.keys = document.querySelectorAll('#progKeys .pk').length;
    o.chips = [...document.querySelectorAll('.picker .pk')].filter(e=>PROGRESSIONS.some(x=>e.textContent.trim()===x.name)).length;
    o.cards = [...document.querySelectorAll('#progOut .dn')].map(e=>e.textContent).join(' ');
    o.dia = [...document.querySelectorAll('#progDiatonic .dn')].map(e=>e.textContent).join(' ');
    o.diaFn = document.querySelectorAll('#progDiatonic .dcard').length && /トニック/.test(document.getElementById('progDiatonic').textContent);
    o.snd = document.querySelectorAll('#progOut button').length;
    setProgRoot(7); setProg('251');
    o.g251 = [...document.querySelectorAll('#progOut .dn')].map(e=>e.textContent).join(' ');
    setProgStyle('C');
    o.cOn = [...document.querySelectorAll('.pk.on')].some(e=>/セーハ/.test(e.textContent));
    // 音：鳴らしても止めても例外にならない
    try { playChordSound([-1,3,2,0,1,0]); o.played = gtLive.length; gtStop(); } catch(e){ o.playErr = e.message; }
    try { startProg(); await new Promise(r=>setTimeout(r,400)); o.loopOn = progOn && gtLive.length>0;
          o.btnTxt = document.getElementById('progPlayBtn').textContent;
          go('list'); o.stoppedByTab = !progOn; } catch(e){ o.loopErr = e.message; }
    // コード表のカードにも「♪ 鳴らす」
    tab='ch'; render(); drawMyChords();
    o.chSnd = document.querySelectorAll('#shapeOut button').length>0 &&
      [...document.querySelectorAll('#shapeOut button')].some(b=>/鳴らす/.test(b.textContent));
    showChord('Am'); o.popSnd = [...document.querySelectorAll('#popGrid button')].some(b=>/鳴らす/.test(b.textContent)); closePop();
    progRoot=0; progId='royal'; progStyle='A'; tab='list'; render();
    return o;
  });
  check('W','進行は20種類以上、どれも度数として読める', ww.count>=20 && ww.allParse, ww.count+'種');
  check('W','王道進行 Key C → FM7 G7 Em7 Am', ww.royalC==='FM7 G7 Em7 Am', ww.royalC);
  check('W','ツーファイブワン Key G → Am7 D7 GM7 GM7', ww.twoFiveG==='Am7 D7 GM7 GM7', ww.twoFiveG);
  check('W','アンダルシア進行 Key Am → Am G F E7', ww.andaA==='Am G F E7', ww.andaA);
  check('W','♭のキー（B♭）では ♭ で書く', ww.royalBb==='EbM7 F7 Dm7 Gm', ww.royalBb);
  check('W','「bVIM7/2」を度数・拍数として読む・Ⅶ のように見せる', ww.parse==='{"deg":"bVIM7","semi":8,"q":"maj7","beats":2}' && ww.deg==='♭ⅦM7', ww.parse+' '+ww.deg);
  check('W','12キー×全進行で、A/B/C どれも押さえ方が出る', ww.missing.length===0, ww.missing.slice(0,8).join('、'));
  check('W','B（開放弦を鳴らす形）は開放弦2本以上・根音が一番低い', ww.bBad.length===0, ww.bBad.slice(0,8).join('、'));
  check('W','C（セーハ）は開放弦を使わない', ww.cOpen.length===0, ww.cOpen.slice(0,8).join('、'));
  check('W','タブに「進行」・キー12個・進行のボタンが全部出る', ww.tabs>=1 && ww.keys===12 && ww.chips===ww.count, `tabs${ww.tabs} keys${ww.keys} chips${ww.chips}`);
  check('W','王道進行のカードとダイアトニックコード（働き付き）が出る', ww.cards==='FM7 G7 Em7 Am' && ww.dia==='CM7 Dm7 Em7 FM7 G7 Am7 Bm7-5' && ww.diaFn, ww.cards+' / '+ww.dia);
  check('W','キー G・ツーファイブに切り替えると中身が変わる・C を選ぶと印が付く', ww.g251==='Am7 D7 GM7 GM7' && ww.cOn, ww.g251);
  check('W','コードを鳴らせる（例外なし）', !ww.playErr && ww.played>0, ww.playErr||('音'+ww.played));
  check('W','ループ再生が始まり、タブを移ると止まる', !ww.loopErr && ww.loopOn && /止める/.test(ww.btnTxt) && ww.stoppedByTab, ww.loopErr||ww.btnTxt);
  check('W','コード表・押さえ方の画面にも「♪ 鳴らす」がある', ww.chSnd && ww.popSnd);
  check('W','同じ C3 でも 5弦3フレットの方が 6弦8フレットより明るい（弦ごとの鳴り方）', ww.c5 > ww.c6 * 1.15, `5弦 ${ww.c5.toFixed(4)} / 6弦 ${ww.c6.toFixed(4)}`);
  check('W','同じ E4 は 1弦開放 → 2弦5フレット → 4弦 の順にこもる', ww.e1 > ww.e2 && ww.e2 > ww.e4, `${ww.e1.toFixed(4)} > ${ww.e2.toFixed(4)} > ${ww.e4.toFixed(4)}`);
  check('W','アルペジオは同じ音を続けず、弦が多い時は間を飛ばす', ww.arp==='012345 01234 0123 0235 0134', ww.arp);

  console.log('\n【X】進行のスケール（指板・色・おすすめ・ループ中の太枠）（2026-12-05 追加）');
  const xx = await p.evaluate(()=>{
    const o={};
    o.count = SCALES.length;
    o.recOk = PROGRESSIONS.every(p=>SCALES.some(s=>s.id===PROG_SCALE[p.id]));
    openSong=null; editing=null; tab='prog'; progRoot=0; progId='royal'; progScale=null; render();
    o.recRoyal = curScale().id;
    o.chips = document.querySelectorAll('.card .picker .pk').length;
    o.star = [...document.querySelectorAll('.pk')].filter(e=>/^★/.test(e.textContent.trim())).map(e=>e.textContent.trim());
    o.notesC = document.getElementById('scaleNotes').textContent;
    // 色：C メジャーで、主音 C は赤、F は黄、G はオレンジ、E はグレーで「3」
    const fillOf = (pc)=>{ const g=document.querySelector(`#scaleBoard .sd[data-pc="${pc}"]`); return g ? g.querySelector('circle').getAttribute('fill')+'/'+g.textContent.trim() : '-'; };
    o.colors = [0,5,7,4].map(fillOf).join(' ');
    o.noBlack = !document.querySelector('#scaleBoard .sd[data-pc="1"]');
    o.dotsC = document.querySelectorAll('#scaleBoard .sd').length;       // 6弦×0〜15フレットのうち7音
    o.wide = document.querySelector('#scaleBoard svg').getAttribute('width') > 700 && getComputedStyle(document.getElementById('scaleBoard')).overflowX === 'auto';
    // スケールを選ぶ・進行を変えるとおすすめに戻る
    setProgScale('lydian'); o.lyd = document.getElementById('scaleNotes').textContent;
    setProg('andalusia'); setProgRoot(9); o.anda = curScale().id + ' ' + document.getElementById('scaleNotes').textContent;
    setProg('blues'); o.bluesA = document.getElementById('scaleNotes').textContent;
    setProgScale('ryukyu'); o.ryukyu = document.getElementById('scaleNotes').textContent;
    // ループ中：鳴っているコード（A ブルースの E7）の構成音が太枠
    setProgScale(null); progRedraw();
    progShown = 8; progOn = true; progMarkAt(8);
    o.ct = [...new Set([...document.querySelectorAll('#scaleBoard .sd.ct')].map(e=>+e.dataset.pc))].sort((a,b)=>a-b).join(',');
    o.now = document.getElementById('scaleNow').textContent;
    progOn = false; progMarkAt(-1);
    o.ctOff = document.querySelectorAll('#scaleBoard .sd.ct').length;
    // 鳴らしても例外にならない・音の並び
    try { scaleTap(document.querySelector('#scaleBoard .sd')); playScale(); o.played = gtLive.length; gtStop(); } catch(e){ o.err = e.message; }
    o.up = scaleNotesUp().map(n=>n.m).join(',');
    progRoot=0; progId='royal'; progScale=null; tab='list'; render();
    return o;
  });
  check('X','スケールは20種類、どの進行にもおすすめがある', xx.count===20 && xx.recOk, xx.count+'種');
  check('X','王道進行のおすすめはメジャー、★が1つ付く', xx.recRoyal==='major' && xx.star.length===1 && /メジャー（/.test(xx.star[0]), xx.star.join());
  check('X','C メジャーの音と度数が並ぶ', xx.notesC==='C(1)　D(2)　E(3)　F(4)　G(5)　A(6)　B(7)', xx.notesC);
  check('X','主音＝赤・4度＝黄・5度＝オレンジ・ほかはグレーに度数', xx.colors==='#d64545/1 #e8b923/4 #ef8a24/5 #d9d4cc/3' && xx.noBlack, xx.colors);
  check('X','指板は0〜15フレット（C メジャーの音は 6弦×16か所のうち59個）で、はみ出す分は横にスライド', xx.dotsC===59 && xx.wide, 'dots '+xx.dotsC);
  check('X','リディアンは ♯4（F♯）', xx.lyd==='C(1)　D(2)　E(3)　F♯(♯4)　G(5)　A(6)　B(7)', xx.lyd);
  check('X','アンダルシア Key Am はスパニッシュ（A B♭ C♯ D E F G）', xx.anda==='spanish A(1)　B♭(♭2)　C♯(3)　D(4)　E(5)　F(♭6)　G(♭7)', xx.anda);
  check('X','ブルース Key A はブルーススケール（♭5 は E♭）', xx.bluesA==='A(1)　C(♭3)　D(4)　E♭(♭5)　E(5)　G(♭7)', xx.bluesA);
  check('X','琉球音階 Key A は A C♯ D E G♯', xx.ryukyu==='A(1)　C♯(3)　D(4)　E(5)　G♯(7)', xx.ryukyu);
  check('X','ループ中は鳴っているコード（E7）の音（E G♯ B D）のうちスケールにある音が太枠、止めると消える', xx.ct==='2,4' && /E7/.test(xx.now) && xx.ctOff===0, xx.ct+' / '+xx.now);
  check('X','丸を押す・スケールを鳴らすが例外なく動き、主音から1オクターブ上がる（A ブルース：A2 C D E♭ E G A3）', !xx.err && xx.played>0 && xx.up==='45,48,50,51,52,55,57', xx.err||xx.up);

  console.log('\n【Y】曲の登録で歌詞の1行目を消さない（2026-12-06 追加）');
  const yy = await p.evaluate(()=>{
    const o={}, n0 = songs.length;
    const reg = (title, text)=>{
      draft = {text, title, artist:'', key:'', capo:0, folder:'', capoBase:'play', transpose:0, keyEdited:false, keyGuessed:false};
      saveDraft();
      const s = songs[songs.length-1];
      return s.title + '|' + s.text;
    };
    // 曲名を欄に入れ、譜面は歌詞から始まる → 1行目は残る
    o.lyric = reg('登録テストY1', 'あの日見た空\nC  G  Am\nかきくけこ');
    // 1行目が欄の曲名と同じ → 曲名の行として外す
    o.same  = reg('登録テストY2', '登録テストY2\nC  G\nさしすせそ');
    // 欄が空 → これまでどおり1行目を曲名にする
    o.empty = reg('', '登録テストY3\nC  G\nたちつてと');
    songs.splice(n0); persist(); tab='list'; render();
    return o;
  });
  check('Y','曲名を入れて歌詞から始まる譜面を登録しても、1行目の歌詞が残る', yy.lyric==='登録テストY1|あの日見た空\nC  G  Am\nかきくけこ', yy.lyric);
  check('Y','1行目が曲名の欄と同じなら、曲名の行として本文から外す', yy.same==='登録テストY2|C  G\nさしすせそ', yy.same);
  check('Y','曲名の欄が空なら、これまでどおり1行目を曲名にする', yy.empty==='登録テストY3|C  G\nたちつてと', yy.empty);

  console.log('\n【Z】自動スクロールの速さ・浮かぶ速さの窓・曲の画面のカポ（2026-12-14 追加）');
  const zz = await p.evaluate(async (TP)=>{
    const o={}, n0 = songs.length, wait = ms=>new Promise(r=>setTimeout(r, ms));
    const long = Array(40).fill(TP).join('\n\n');
    const s = {id:'zz1', title:'zz1', artist:'', folder:'t', key:'C', capo:0, bpm:100, barsPerLine:8,
      transpose:0, plays:0, v:2, sv:2, text:long, scrollPct:75};
    songs.push(s);
    // 速さ：100% までは今までどおり、上は 140% まで（100% の何倍か）
    o.sec = [75,100,120,140].map(n=>{ s.scrollPct = n; return secPerLineOf(s).toFixed(2); }).join(' ');
    s.scrollPct = 999; o.cap = scrollPctOf(s); s.scrollPct = 75;
    editing = null; openSong = s.id; speedOpen = false; render();
    o.max = (()=>{ toggleSpeedCard('scroll'); const r = document.getElementById('spdRange'); const m = r && r.max; toggleSpeedCard(false); return m; })();
    // 窓の開け閉め・拍子の変更で譜面が頭に戻らない
    const main = document.getElementById('main');
    main.scrollTop = 900; const top0 = main.scrollTop;
    toggleSpeedCard(true);
    const card = document.getElementById('speedCard');
    o.fixed = card && getComputedStyle(card).position === 'fixed';
    o.scrollOnly = !!document.getElementById('spdRange') && !document.getElementById('bpmRow');
    o.chipOn = document.getElementById('bpmChip').classList.contains('on');
    o.keepOpen = main.scrollTop === top0;
    toggleSpeedCard(false);
    metroOn = true; toggleSpeedCard();
    o.metroOnly = !!document.getElementById('bpmRow') && !!document.getElementById('spdRange') && !document.querySelector('#speedCard #bpmRange');
    setBeatTop(3);
    o.beat = s.beat === 3 && [...document.querySelectorAll('#speedCard .pk.on')].map(b=>b.textContent).join() === '3拍子';
    o.keepBeat = main.scrollTop === top0;
    metroOn = false;
    // 窓の外を触ると閉じ、そのタップでは自動スクロールが切り替わらない
    const sheet = document.getElementById('sheet');
    sheet.dispatchEvent(new PointerEvent('pointerdown', {bubbles:true}));
    o.closed = !speedOpen && !document.getElementById('speedCard');
    tapScroll({target: sheet}); await wait(350);
    o.noToggle = !scrolling;
    // 1回タップ：少し待ってから自動スクロール開始。ダブルタップ：窓が出て、スクロールは切り替わらない
    await wait(300);
    tapScroll({target: sheet}); o.notYet = !scrolling; await wait(350);
    o.started = scrolling; stopScroll();
    tapScroll({target: sheet}); await wait(60); tapScroll({target: sheet}); await wait(350);
    o.dbl = speedOpen === 'scroll' && !scrolling;
    toggleSpeedCard(false);
    // 曲の画面のカポ：「譜面の音」に関係なく押さえる形で出る。編集画面の確認窓は書いたまま
    const chords = ()=>[...document.querySelectorAll('#sheet .sc.c')].slice(0,4).map(e=>e.textContent.trim()).join(' ');
    const T = 'A       D       E       A\nあさのひかり';
    for (const base of ['play','sound']){
      const t = {id:'zzc_'+base, title:'zzc_'+base, artist:'', folder:'t', key:'A', capo:0, bpm:100, barsPerLine:8,
        transpose:0, plays:0, v:2, sv:2, text:T, capoBase:base};
      songs.push(t); openSong = t.id; render(); setCapo(2);
      o['view_'+base] = chords();
    }
    openSong = null; editSong('zzc_sound'); livePreview();
    o.editPrev = [...document.querySelectorAll('#editPrev .at-c')].slice(0,4).map(e=>e.textContent.trim()).join(' ');
    o.share = shareablePayload([{id:'x', text:'', capo:2}])[0].capoBase;
    cancelEdit();
    songs.splice(n0); openSong = null; editing = null; speedOpen = false; tab = 'list'; persist(); render();
    return o;
  }, T_PLAIN);
  check('Z','自動スクロールは 75%=8秒・100%=4秒は今までどおり、120%・140% は 100% の1.2倍・1.4倍', zz.sec==='8.00 4.00 3.33 2.86', zz.sec);
  check('Z','速さの上限は 140%（ゲージの右端も 140）', zz.cap===140 && zz.max==='140', zz.cap+' / '+zz.max);
  check('Z','速さの窓は譜面の上に浮かび、開いても譜面の位置が頭に戻らない', zz.fixed && zz.keepOpen && zz.chipOn, JSON.stringify([zz.fixed, zz.keepOpen, zz.chipOn]));
  check('Z','ダブルタップはスクロールの速さだけ、上の「%/BPM」はスクロール・BPM（−/＋）・拍子をまとめた窓', zz.scrollOnly && zz.metroOnly, JSON.stringify([zz.scrollOnly, zz.metroOnly]));
  check('Z','拍子を変えても譜面が頭に戻らない', zz.beat && zz.keepBeat, JSON.stringify([zz.beat, zz.keepBeat]));
  check('Z','窓の外を触ると閉じ、そのタップでは自動スクロールが切り替わらない', zz.closed && zz.noToggle, JSON.stringify([zz.closed, zz.noToggle]));
  check('Z','譜面を1回タップすると少し待って開始、ダブルタップは速さの窓（スクロールは切り替わらない）', zz.notYet && zz.started && zz.dbl, JSON.stringify([zz.notYet, zz.started, zz.dbl]));
  check('Z','曲の画面はカポ2で押さえる形（A→G）。「譜面の音」が鳴る音の曲も同じ', zz.view_play==='G C D G' && zz.view_sound==='G C D G', zz.view_play+' / '+zz.view_sound);
  check('Z','編集画面の確認窓は、鳴る音にしていれば原曲キーのまま', zz.editPrev==='A D E A', zz.editPrev);
  check('Z','共有リンクで「譜面の音」が無い曲は押さえる形として渡す', zz.share==='play', zz.share);
  const zm = await p.evaluate(async ()=>{
    const s = {id:'zm1', title:'zm1', artist:'', folder:'t', key:'C', capo:0, bpm:120, barsPerLine:8, transpose:0, plays:0, v:2, sv:2, text:'C\nあ'};
    songs.push(s); openSong = s.id; render();
    startMetro(); const same = !!metroCtx && metroCtx === gtCtx && metroOn && !!metroTimer; stopMetro();
    songs.splice(songs.indexOf(s), 1); openSong = null; render();
    return same;
  });
  check('Z','メトロノームはコードの音と同じ出口で鳴らす（iPhone で鳴らないことがあった）', zm===true, zm);
  console.log('\n【Z】TAP ランプ（2026-12-17 追加）');
  const zt = await p.evaluate(async ()=>{
    const o = {}, wait = ms=>new Promise(r=>setTimeout(r, ms));
    const tap = ()=>document.getElementById('tapLamp').dispatchEvent(new PointerEvent('pointerdown', {bubbles:true, cancelable:true}));
    const long = Array(40).fill('C       G\nあさのひかり').join('\n\n');
    const s = {id:'zt1', title:'zt1', artist:'', folder:'t', key:'C', capo:0, bpm:90, beat:4, barsPerLine:8, transpose:0, plays:0, v:2, sv:2, text:long, scrollPct:75};
    songs.push(s);
    tab = 'list'; openSong = null; editing = null; render();
    const L = ()=>document.getElementById('tapLamp');
    o.listOff = !!L() && L().disabled;
    o.cols = document.getElementById('tabs').children.length === document.getElementById('tabs').style.gridTemplateColumns.match(/repeat\((\d+)/)[1] * 1;
    openSong = s.id; render();
    o.songOn = !L().disabled && document.getElementById('tapBpm').textContent === '90';
    // 2回だけ叩いても変わらない
    tapTimes = []; tap(); await wait(500); tap(); o.two = s.bpm === 90;
    // 4回そろえて叩くと 120 前後
    await wait(500); tap(); await wait(500); tap();
    o.four = s.bpm >= 114 && s.bpm <= 126 && document.getElementById('tapBpm').textContent === String(s.bpm)
      && document.getElementById('bpmChip').textContent.includes(s.bpm + ' BPM');
    const b4 = s.bpm;
    // リズムが崩れた1回では変わらない（そろっている分だけで数え直す）
    await wait(1300); tap(); o.uneven = s.bpm === b4;
    // 2秒あくと数え直し
    await wait(2100); tap(); await wait(300); tap(); o.reset = s.bpm === b4;
    // 叩いたあとは点滅が続く
    let lit = 0; const mo = new MutationObserver(()=>{ if (L() && L().classList.contains('lit')) lit++; });
    const watch = ()=>{ lit = 0; mo.observe(document.getElementById('tabs'), {attributes:true, subtree:true, attributeFilter:['class']}); };
    tapTimes = []; s.bpm = 120;
    watch(); tap(); await wait(500); tap(); await wait(500); tap(); await wait(900); mo.disconnect();
    o.glow = lit >= 4;
    await wait(4500);
    // 自動スクロール中はその BPM で点滅し、ランプを叩いても止まらない
    watch(); startScroll(); await wait(1300); mo.disconnect();
    o.scrollBlink = lit >= 2;
    tap(); await wait(100); o.keepScroll = scrolling; stopScroll();
    await wait(300); watch(); await wait(800); mo.disconnect(); o.offAfter = lit === 0 && !L().classList.contains('lit');
    // メトロノーム中は鳴る音に合わせて点滅
    watch(); startMetro(); await wait(1300); mo.disconnect(); stopMetro();
    o.metroBlink = lit >= 2;
    // 編集画面では押せない
    editing = s.id; render(); o.editOff = L().disabled; editing = null;
    // 進行の画面：進行の BPM を変える（50〜160 に収める）
    openSong = null; go('prog');
    o.progOn = !L().disabled && document.getElementById('tapBpm').textContent === String(progBpm);
    const pb = progBpm, sb = s.bpm; tapTimes = [];
    tap(); await wait(400); tap(); await wait(400); tap(); await wait(400); tap();
    o.prog = progBpm >= 142 && progBpm <= 158 && +document.getElementById('progBpmRange').value === progBpm && s.bpm === sb;
    tapTimes = []; tap(); await wait(150); tap(); await wait(150); tap();
    o.progCap = progBpm === 160;
    setProgBpm(pb);
    // 共有リンク（閲覧モード）：メトロノームも TAP も出さない
    isViewer = true; tab = 'list'; openSong = s.id; render();
    o.viewer = !L() && !document.getElementById('metroBtn') && !document.getElementById('bpmChip').textContent.includes('BPM');
    toggleSpeedCard(); o.viewerWin = !!document.getElementById('spdRange') && !document.getElementById('bpmRow'); toggleSpeedCard(false);
    isViewer = false;
    songs.splice(songs.indexOf(s), 1); openSong = null; tab = 'list'; render();
    return o;
  });
  check('Z','TAP は楽曲リストでは押せず、フッターの列の数も合っている', zt.listOff && zt.cols, JSON.stringify([zt.listOff, zt.cols]));
  check('Z','曲の画面では押せて、その曲の BPM を出す', zt.songOn, zt.songOn);
  check('Z','2回叩いただけでは BPM は変わらない', zt.two, zt.two);
  check('Z','0.5秒おきに4回叩くと約120 BPM（ランプ・上の表示も同じ数）', zt.four, zt.four);
  check('Z','リズムの崩れた1回・2秒あけた叩き直しの2回では変わらない', zt.uneven && zt.reset, JSON.stringify([zt.uneven, zt.reset]));
  check('Z','叩いたあとも点滅が続く', zt.glow, zt.glow);
  check('Z','自動スクロール中は点滅し、TAP を叩いてもスクロールは止まらない。止めたら消える', zt.scrollBlink && zt.keepScroll && zt.offAfter, JSON.stringify([zt.scrollBlink, zt.keepScroll, zt.offAfter]));
  check('Z','メトロノーム中は鳴る音に合わせて点滅', zt.metroBlink, zt.metroBlink);
  check('Z','編集画面では押せない', zt.editOff, zt.editOff);
  check('Z','進行の画面では進行の BPM を変え（曲の BPM は変えない）、160 で止まる', zt.progOn && zt.prog && zt.progCap, JSON.stringify([zt.progOn, zt.prog, zt.progCap]));
  check('Z','共有リンクではメトロノーム・TAP・BPM を出さない', zt.viewer && zt.viewerWin, JSON.stringify([zt.viewer, zt.viewerWin]));
  console.log('\n【Z】チューナー（2026-12-17 追加）');
  const zu = await p.evaluate(async ()=>{
    const o = {}, wait = ms=>new Promise(r=>setTimeout(r, ms)), sr = 48000, N = 2048;
    const gen = (f, harm)=>{ const a = new Float32Array(N);
      for (let i=0;i<N;i++){ let v=0; harm.forEach((h,k)=>{ v += h*Math.sin(2*Math.PI*f*(k+1)*i/sr + k); }); a[i] = v*0.3; } return a; };
    // 6本の開放弦と A4＋10セント。基音だけ・倍音つき・2倍音が強い音のどれでも 1 セント以内
    const fs = [82.41,110,146.83,196,246.94,329.63,440*Math.pow(2,10/1200)];
    let worst = 0;
    for (const f of fs) for (const h of [[1],[1,0.7,0.5,0.35,0.2],[0.4,1,0.6,0.3]]){
      const g = detectPitch(gen(f, h), sr); worst = Math.max(worst, g ? Math.abs(1200*Math.log2(g/f)) : 999);
    }
    o.acc = worst < 1;
    o.quiet = detectPitch(new Float32Array(N), sr) === null;
    o.names = [82.41,110,146.83,196,246.94,329.63].map(f=>{ const p = pitchToNote(f); return tunerNoteName(p.note)+(Math.floor(p.note/12)-1)+tunerStringOf(p.note); }).join(' ');
    // コードの画面：ルート音の上に横幅いっぱい
    go('ch');
    const card = document.getElementById('tunerCard'), root = document.getElementById('rootPick');
    o.place = !!card && !!(card.compareDocumentPosition(root) & Node.DOCUMENT_POSITION_FOLLOWING)
      && Math.abs(card.getBoundingClientRect().width - root.getBoundingClientRect().width) < 2;
    // ボタンは押すと何が起きるかを書く：止まっているときは「ON」（点いていない）、音名のすぐ右
    const tb = document.getElementById('tunerBtn');
    o.btnOff = tb.textContent === 'ON' && !tb.classList.contains('on') && tb.previousElementSibling && tb.previousElementSibling.id === 'tunName'
      && document.getElementById('tunName').textContent === '';   // 止まっているときは音名の場所に何も出さない（「—」はマイナスに見える）
    // 音を流すと音名とずれが出る。組み直しても続く。ぴったりなら緑
    const ctx = gtContext(), osc = ctx.createOscillator();
    osc.frequency.value = 110 * Math.pow(2, -15/1200); osc.start(); tunerAttach(osc);
    await wait(1000);
    o.flat = document.getElementById('tunName').textContent === 'A2' && /^♭ -1\d 低い$/.test(document.getElementById('tunCents').textContent)
      && document.getElementById('tunStr').textContent === '5弦' && parseFloat(document.getElementById('tunNeedle').style.left) < 45;
    setRoot('D'); osc.frequency.value = 110; await wait(900);
    o.ok = document.getElementById('tunerCard').classList.contains('ok') && document.getElementById('tunerBtn').textContent === 'OFF' && document.getElementById('tunerBtn').classList.contains('on');
    // 基準の高さ：ボタンを押すと上に +5〜+1、まん中 ±0、下に −1〜−5。442 にすると 442Hz の音が「A ぴったり」、440Hz は低く出る
    openTunerCal();
    o.calRows = [...document.querySelectorAll('#tunCalPop button')].map(b=>b.textContent.replace(/\s+/g,'')).join(',');
    o.calCur = (document.querySelector('#tunCalPop button.cur') || {}).textContent;
    setTunerA4(442); o.calClosed = !document.getElementById('tunCalPop') && /442/.test(document.getElementById('tunCalBtn').textContent) && tunerA4() === 442;
    osc.frequency.value = 442; await wait(900);
    o.cal442 = document.getElementById('tunerCard').classList.contains('ok') && document.getElementById('tunName').textContent === 'A4';
    osc.frequency.value = 440; await wait(900);
    o.cal440 = /^♭ -/.test(document.getElementById('tunCents').textContent);
    // 音叉：基準の高さの A を鳴らし、もう一度押すと止まる
    toggleFork(); o.fork = !!forkOsc && forkOsc.o.frequency.value === 442 && forkOsc.o2.frequency.value === 884 && FORK_SEC >= 20 && document.getElementById('tunFork').classList.contains('on');
    toggleFork(); o.forkOff = !forkOsc && !document.getElementById('tunFork').classList.contains('on');
    setTunerA4(440); o.calBack = tunerA4() === 440 && localStorage.getItem('tunerA4') === null;
    osc.stop(); await wait(1500);
    o.silent = !document.getElementById('tunerCard').classList.contains('live');
    // ほかの画面に移ると止まる
    startFork(); go('list'); o.stop = !tunerOn && !tunerAn && !forkOsc;
    setRoot('C'); go('list');
    return o;
  });
  // 作曲者・バンドの並び：かな（五十音）→ 漢字 → A〜Z → 数字・記号 →「不明」
  const za = await p.evaluate(()=>{
    const names = ['Bump of Chicken','不明','米津玄師','スピッツ','10-FEET','aiko','いきものがかり','あいみょん','ＡＫＢ４８','サザンオールスターズ','中島みゆき'];
    const sorted = names.slice().sort(compareArtist).join(',');
    // 画面のタブと見出しもこの順
    const keep = {songs: songs, groupMode, folderFilter};
    songs = ['Bump of Chicken','スピッツ','aiko','あいみょん'].map((a, i)=>({id:'za'+i, title:'曲'+i, artist:a, body:''}));
    groupMode = 'artist'; folderFilter = null; go('list');
    const heads = [...document.querySelectorAll('.secthead')].map(h=>h.firstChild.textContent.trim()).filter(t=>t && t!=='共有中のリンク').join(',');
    songs = keep.songs; groupMode = keep.groupMode; folderFilter = keep.folderFilter; go('list');
    return {sorted, heads};
  });
  check('Z','作曲者・バンドの並びは かな（あいうえお順）→ 漢字 → ABC 順 → 数字 →「不明」。見出しもこの順',
    za.sorted === 'あいみょん,いきものがかり,サザンオールスターズ,スピッツ,中島みゆき,米津玄師,aiko,ＡＫＢ４８,Bump of Chicken,10-FEET,不明' && za.heads === 'あいみょん,スピッツ,aiko,Bump of Chicken',
    JSON.stringify(za));
  // ジャンル・作曲者の中の曲も、曲名のあいうえお順（2026-12-20）
  const zsort = await p.evaluate(()=>{
    const keep = {songs: songs, groupMode, folderFilter}, o = {};
    const T = ['夢を信じて','Zoo','とんぼ','ハルジオン','「あの歌」','カントリーロード','1984','愛をこめて','apple','がらがら','かもめ'];
    songs = T.map((t, i)=>({id:'zt'+i, title:t, artist:i%2?'甲':'乙', folder:'ロック', text:'', key:'', capo:0}));
    const names = ()=>[...document.querySelectorAll('.songrow .nm')].map(b=>b.firstChild.textContent.trim()).join(',');
    groupMode = 'folder'; folderFilter = null; go('list'); o.genre = names(); o.nav = listOrder.map(i=>songs.find(s=>s.id===i).title).join(',');
    folderFilter = 'ロック'; render(); o.one = names();
    groupMode = 'artist'; folderFilter = '甲'; render(); o.artist = names();
    o.data = songs.map(s=>s.title).join() === T.join();
    songs = keep.songs; groupMode = keep.groupMode; folderFilter = keep.folderFilter; go('list');
    return o;
  });
  const ZT = '「あの歌」,かもめ,がらがら,カントリーロード,とんぼ,ハルジオン,愛をこめて,夢を信じて,apple,Zoo,1984';
  check('Z','ジャンルの中の曲は曲名の かな → 漢字 → ABC 順 → 数字。1つに絞っても同じ', zsort.genre === ZT && zsort.one === ZT, JSON.stringify(zsort));
  check('Z','作曲者・バンドの中の曲も同じ順。前後の曲へ移る順もそろう。保存データの順は変えない',
    zsort.artist === 'がらがら,カントリーロード,ハルジオン,愛をこめて,Zoo' && zsort.nav === ZT && zsort.data, JSON.stringify(zsort));
  // 音を鳴らしていないときは出口を閉じる（iPhone のロック画面に再生欄が残らないように）
  const zi = await p.evaluate(async ()=>{
    const o = {};
    const c1 = gtContext(); o.release = gtRelease() === true && gtCtx === null && c1.state === 'closed';
    const c2 = gtContext(); o.reopen = !!c2 && c2 !== c1 && c2.state !== 'closed';
    metroOn = true; o.busy = gtRelease() === false && gtCtx === c2; metroOn = false;
    gtUsed = performance.now() - GT_IDLE_MS - 1; clearTimeout(gtIdleTimer); gtIdleCheck(); o.idle = gtCtx === null;
    return o;
  });
  check('Z','鳴らし終えて15秒たつと音の出口を閉じ、次に鳴らすときに作り直す。メトロノームなどが動いている間は閉じない', zi.release && zi.reopen && zi.busy && zi.idle, JSON.stringify(zi));
  check('Z','音の高さは開放弦6本と A4+10セントで 1 セント以内（倍音つき・2倍音が強い音でも）。無音は測らない', zu.acc && zu.quiet, JSON.stringify([zu.acc, zu.quiet]));
  check('Z','開放弦は E2 A2 D3 G3 B3 E4 と弦の番号', zu.names==='E26弦 A25弦 D34弦 G33弦 B32弦 E41弦', zu.names);
  check('Z','チューナーはコードの画面のルート音の上、横幅いっぱい', zu.place, zu.place);
  check('Z','ON/OFF ボタンは音名の右。止まっているときは「ON」、動いている間は緑に点いて「OFF」', zu.btnOff && zu.ok, JSON.stringify([zu.btnOff, zu.ok]));
  check('Z','低い音は「♭ −○ 低い」で針が左、ぴったりなら緑。ルート音を変えて組み直しても止まらない', zu.flat && zu.ok, JSON.stringify([zu.flat, zu.ok]));
  check('Z','音が止まれば針は戻り、ほかの画面に移るとマイクと音叉を止める', zu.silent && zu.stop, JSON.stringify([zu.silent, zu.stop]));
  check('Z','基準の高さの一覧は 445〜435Hz（上が＋、下が−）で、今の値に色が付く', zu.calRows==='445Hz+5,444Hz+4,443Hz+3,442Hz+2,441Hz+1,440Hz±0,439Hz-1,438Hz-2,437Hz-3,436Hz-4,435Hz-5' && /440/.test(zu.calCur), zu.calRows+' / '+zu.calCur);   check('Z','基準を 442Hz にすると 442Hz が A ぴったり・440Hz は低いと出る。440 に戻すと端末の記憶も消える', zu.calClosed && zu.cal442 && zu.cal440 && zu.calBack, JSON.stringify([zu.calClosed, zu.cal442, zu.cal440, zu.calBack]));   check('Z','音叉は基準の高さの A を約22秒鳴らし（1オクターブ上を少し混ぜる）、もう一度押すと止まる', zu.fork && zu.forkOff, JSON.stringify([zu.fork, zu.forkOff]));

  console.log('\n【Z】ローコードの押さえ方を増やす（2026-12-31 追加）');
  const lo = await p.evaluate(()=>{
    const o={bad:[], few:[], dup:[]};
    const OPEN=[4,9,2,7,11,4];
    const T={'':[0,4,7],m:[0,3,7],'7':[0,4,7,10],m7:[0,3,7,10],maj7:[0,4,7,11],'6':[0,4,7,9],m6:[0,3,7,9],sus4:[0,5,7],sus2:[0,2,7],
      add9:[0,2,4,7],'9':[0,2,4,7,10],m9:[0,2,3,7,10],'7sus4':[0,5,7,10],'11':[0,2,5,7,10],m11:[0,2,3,5,7,10],'13':[0,2,4,7,9,10],
      m7b5:[0,3,6,10],mM7:[0,3,7,11],dim:[0,3,6,9],aug:[0,4,8],
      maj9:[0,2,4,7,11],maj13:[0,2,4,7,9,11],'maj7#11':[0,4,6,7,11],'69':[0,2,4,7,9],madd9:[0,2,3,7],m69:[0,2,3,7,9],
      '7b9':[0,1,4,7,10],'7#9':[0,3,4,7,10],'7b5':[0,4,6,10],'7#5':[0,4,8,10],'5':[0,7]};
    const any=['dim','m7b5','aug'], str=f=>f.map(x=>x<0?'x':x).join('');
    ROOTS.forEach(r=>QUALITIES.forEach(({q})=>{
      const list=lowShapes(r,q);
      list.forEach(s=>{
        const iv=s.frets.map((f,i)=>f<0?null:(OPEN[i]+f-pc(r)+24)%12).filter(x=>x!=null);
        const must=T[q].filter(x=>any.includes(q) || (x!==7 && !(['11','m11','13','maj13'].includes(q) && [2].includes(x))) || ['sus4','sus2','5'].includes(q));
        const held=s.frets.filter(f=>f>0);
        if (iv.length<4 || !iv.every(x=>T[q].includes(x)) || !must.every(x=>iv.includes(x)) || Math.max(...s.frets)>4
          || (held.length && Math.max(...held)-Math.min(...held)>2) || (iv[0]!==0 && !(any.includes(q) && s.label.startsWith('低い音が'))))
          o.bad.push(r+q+' '+str(s.frets));
      });
      if (['dim','m7b5'].includes(q) && list.length<3) o.few.push(r+q);
      const all=allShapes(r,q).map(s=>str(s.frets)); if (new Set(all).size!==all.length || !all.length) o.dup.push(r+q);
    }));
    const has=(r,q,f)=>allShapes(r,q).some(s=>str(s.frets)===f);
    o.known=[['B','m7b5','x2323x'],['B','m7b5','x20201'],['F#','m7b5','2x2210'],['E','m7b5','0100xx'],['A','m7b5','x01213'],['D','m7b5','xx0111'],
      ['C','dim','x3424x'],['F','dim','1x010x'],['F#','dim','2x121x'],['D','dim','xx0101'],['G#','dim','4x343x'],['B','dim','x20101'],['C','aug','x32110']]
      .filter(a=>!has(...a)).map(a=>a.join(' '));
    // コード表に出て、選んだ押さえ方ごとマイコードに入る。二重には入らない
    const keep=myChords; myChords=[]; openSong=null; editing=null; tab='ch'; pickRoot='B'; pickQual='m7b5'; render();
    o.cards=document.querySelectorAll('#shapeOut .dcard').length;
    const card=[...document.querySelectorAll('#shapeOut .dcard')].find(c=>c.querySelector('.dl').textContent==='ローコード');
    const btn=[...card.querySelectorAll('button')].find(b=>/マイコード/.test(b.textContent)); btn.click(); btn.click();
    o.mine=JSON.stringify(myChords.map(m=>[m.name,m.frets])); o.first=JSON.stringify([['Bm7-5',lowShapes('B','m7b5')[0].frets]]);
    myChords=keep; pickRoot='C'; pickQual='';
    showChord('Bm7-5'); o.pop=document.querySelectorAll('#popGrid .dcard').length; closePop();
    o.prog=voicingFor(progChords({mode:'major',steps:'VIIm7-5'},0)[0],'A');
    o.progC=voicingFor(progChords({mode:'major',steps:'VIIm7-5'},0)[0],'C').how;
    go('list');
    return o;
  });
  const mo = await p.evaluate(()=>{
    const o={bad:[], few:[]}, OPEN=[4,9,2,7,11,4], str=f=>f.map(x=>x<0?'x':x).join('');
    ROOTS.forEach(r=>{ Object.keys(MORE_FORMS).forEach(q=>moreShapes(r,q).forEach(s=>{
        const t=GUESS_TYPES.find(x=>x.q===q), iv=s.frets.map((f,i)=>f<0?null:(OPEN[i]+f-pc(r)+24)%12).filter(x=>x!=null);
        if (!t.need.every(x=>iv.includes(x)) || !iv.every(x=>[...t.need,...t.opt].includes(x)) || !playableShape(s.frets) || (!s.label.startsWith('高い') && iv[0]!==0)) o.bad.push(r+q+' '+str(s.frets)); }));
      [['',7],['m',5],['7',7],['m7',6],['maj7',5]].forEach(([q,n])=>{ const c=allShapes(r,q).length; if (c<n) o.few.push(r+q+':'+c); }); });
    const has=(r,q,f)=>allShapes(r,q).some(s=>str(s.frets)===f);
    o.known=[['G','','320033'],['D','','x54232'],['A','','54222x'],['C','','xxx553'],['A','7','x02223'],['G','7','3x343x'],['D','7','x5453x'],['E','7','022130'],['G','maj7','3x443x'],['D','maj7','x54222'],
      ['A','m7','x02213'],['G','m7','3x333x'],['B','m7','x20202'],['D','add9','x5425x'],['C','9','x32333'],['F','maj7','102210']].filter(a=>!has(...a)).map(a=>a.join(' '));
    openSong=null; editing=null; tab='ch'; pickRoot='G'; pickQual='7'; render();
    o.heads=[...document.querySelectorAll('#shapeOut .hint')].length; o.cards=document.querySelectorAll('#shapeOut .dcard').length===allShapes('G','7').length;
    const keep=myChords; myChords=[]; const cs=[...document.querySelectorAll('#shapeOut .dcard')], c=cs.find(x=>/隣の弦を飛ばす/.test(x.textContent));
    [...c.querySelectorAll('button')].find(b=>/マイコード/.test(b.textContent)).click(); o.mine=JSON.stringify(myChords.map(m=>[m.name,m.frets]));
    myChords=keep; pickRoot='C'; pickQual=''; go('list'); return o;
  });
  check('Z','よく使うコードの別の押さえ方は、どのルートでも名前どおりの音で、指4本までで押さえられる', mo.bad.length===0 && mo.few.length===0, JSON.stringify([mo.bad.slice(0,8), mo.few]));
  check('Z','定番の形（G の 320033、A7 の x02223、GM7 の 3x443x など）が出る', mo.known.length===0, mo.known.join('、'));
  check('Z','コード表は3つに分けて並び、選んだ形のままマイコードに入る', mo.heads===3 && mo.cards && mo.mine==='[["G7",[3,-1,3,4,3,-1]]]', JSON.stringify([mo.heads,mo.cards,mo.mine]));
  const lk = await p.evaluate(()=>{
    const o={trip:[], few:[], noSlash:[], badSlash:[]}, OPEN=[4,9,2,7,11,4];
    const keep=myChords; myChords=[];
    ROOTS.forEach(r=>QUALITIES.forEach(({q})=>{
      const n=r+qualLabel(q), z=splitChord(n);
      if (!isChordName(n) || !z || z.root!==r || z.qual!==q || !shapesForName(n).length) o.trip.push(n);
      if (!allShapes(r,q).length) o.few.push(n);
      const t=GUESS_TYPES.find(x=>x.q===(q==='dim'?'dim7':q)), ok=[...t.need,...(q==='11'?[2,7]:t.opt)];
      ROOTS.forEach((b,bi)=>{ if (b===r || !['','m','7','m7','maj7'].includes(q)) return;
        const list=allShapes(r,q,bi); if (!list.length) o.noSlash.push(n+'/'+b);
        list.forEach(s=>{ const on=s.frets.map((f,i)=>f<0?null:(OPEN[i]+f)%12).filter(x=>x!=null), iv=on.map(x=>(x-pc(r)+12)%12);
          if (on[0]!==bi || !iv.slice(1).every(x=>ok.includes(x)) || !t.need.every(x=>iv.includes(x)) || Math.max(...s.frets)>13) o.badSlash.push(n+'/'+b+' '+s.frets.join()); }); });
    }));
    o.read=['CM9','C6/9','C7(9)','CM7(9)','C7+5','CM','C7♭9','F#7(♭9)','C7-5','Cadd2'].map(n=>splitChord(n).qual||'(メジャー)').join(' ');
    o.bass=['C/G','ConG','C(onG)','C','C6/9'].map(n=>String(slashBass(n))).join(' ');
    // 画面：低い音を選ぶと名前と形が変わり、押さえ方ごと入る
    openSong=null; editing=null; tab='ch'; pickRoot='C'; pickQual=''; render(); setBass(7);
    o.names=[...new Set([...document.querySelectorAll('#shapeOut .dn')].map(e=>e.textContent))].join();
    [...document.querySelectorAll('#shapeOut .dcard button')].find(b=>/マイコード/.test(b.textContent)).click();
    o.kept=myChords.length===1 && myChords[0].name==='C/G' && Array.isArray(myChords[0].frets);
    setBass(null); o.back=document.querySelector('#shapeOut .dn').textContent;
    showChord('C/G'); o.pop=[...document.querySelectorAll('#popGrid .dl')].map(e=>e.textContent); closePop();
    myChords=keep; go('list');
    return o;
  });
  check('Z','コード表の31種類は、出した名前をそのまま読み直せて、どのルートでも形が出る', lk.trip.length===0 && lk.few.length===0, JSON.stringify([lk.trip, lk.few]));
  check('Z','分数コード（C/G など）は、書いてある低い音がいちばん低く、ほかはそのコードの音だけ。どの組み合わせでも形が出る', lk.noSlash.length===0 && lk.badSlash.length===0, JSON.stringify([lk.noSlash.slice(0,9), lk.badSlash.slice(0,9)]));
  check('Z','CM9・C6/9・C7(9)・C7♭9 などの書き方を、それぞれの種類として読む', lk.read==='maj9 69 9 maj9 7#5 (メジャー) 7b9 7b9 7b5 add9' && lk.bass==='7 7 7 null null', lk.read+' / '+lk.bass);
  check('Z','コード表でいちばん低い音を選ぶと C/G の形が出て、押さえ方ごとマイコードに入る。「なし」で戻る', lk.names==='C/G' && lk.kept && lk.back==='C', JSON.stringify([lk.names, lk.kept, lk.back]));
  check('Z','譜面で C/G を押すと、低い音がソの形が先、分母なしの形は後ろ', lk.pop[0]==='自分の押さえ方' && lk.pop[1]==='ローコード' && /^分母なし/.test(lk.pop[lk.pop.length-1]), lk.pop.join('、'));
  check('Z','増やしたローコードは、12のルート×全種類で、鳴る音がそのコードの音だけ・4フレットまで・4本以上・指の幅は3フレットまで', lo.bad.length===0, lo.bad.join('、'));
  check('Z','dim と m7-5 は、どのルートでもローコードが3つ以上。同じ形は二重に出ない', lo.few.length===0 && lo.dup.length===0, JSON.stringify([lo.few, lo.dup]));
  check('Z','よく使う形（Bm7-5 の x2323x、Fdim の 1x010x など13個）が入っている', lo.known.length===0, lo.known.join('、'));
  check('Z','コード表のローコードは、選んだ押さえ方ごとマイコードに入る（二重には入らない）', lo.cards>=6 && lo.mine===lo.first, lo.cards+' '+lo.mine);
  check('Z','譜面で Bm7-5 を押しても同じだけ出る', lo.pop===lo.cards, lo.pop+' / '+lo.cards);
  check('Z','進行のタブの A は m7-5 をローコードで、C はこれまで通りセーハで出す', lo.prog.how==='ローコード' && /5弦ルート/.test(lo.progC), JSON.stringify([lo.prog, lo.progC]));

  console.log('\n【Z】鳴らす音を自然なギターに近づける（2026-12-31 追加）');
  const sd = await p.evaluate(async ()=>{
    const o={off:[], bad:[]}, sr=44100, oc=new OfflineAudioContext(1,1,sr);
    const mag=(y,f,a,n)=>{ let c=0,d=0; for(let i=0;i<n;i++){ const x=y[a+i]*(.5-.5*Math.cos(2*Math.PI*i/n)), q=2*Math.PI*f*i/sr; c+=x*Math.cos(q); d+=x*Math.sin(q); } return Math.hypot(c,d); };
    const fresh=()=>Object.keys(gtCache).forEach(k=>delete gtCache[k]);
    o.kept=[...new Set(Object.values(gtCache).map(b=>b.sampleRate))];
    fresh();   // 再生で作った音は、機械によって1秒の細かさ（48000 など）が違うので、測る前に作り直す
    for (const [m,s,f] of [[40,0,0],[48,0,8],[48,1,3],[50,2,0],[55,3,0],[60,4,1],[64,5,0],[76,5,12],[79,5,15]]){
      const y=pluckBuffer(oc,m,s,f).getChannelData(0), f0=440*Math.pow(2,(m-69)/12);
      let best=0, at=0; for(let c=-20;c<=20;c++){ const v=mag(y,f0*Math.pow(2,c/1200),3000,22050); if(v>best){best=v;at=c;} }
      if (Math.abs(at)>2) o.off.push(m+':'+at);
      const lv=a=>{ let q=0; for(let i=0;i<4000;i++) q+=y[a+i]**2; return q; };
      if (!y.every(Number.isFinite) || !(lv(1000)>lv(20000) && lv(20000)>lv(60000)) || Math.abs(y[y.length-1])>.001) o.bad.push(m);
    }
    // 同じ弦を弾き直すと前の音が止まる。鳴らさない弦の音も、次のストロークで止まる
    gtStop(); const c=gtContext(), t=c.currentTime+.05;
    gtStrum(c,[0,2,2,1,0,0],t,.2); o.six=gtRing.filter(Boolean).length;
    const old=gtRing[1]; gtStrum(c,[-1,-1,0,2,3,2],t+.2,.2);
    o.four=gtRing.filter(Boolean).length; o.muted=!gtRing[0] && !gtRing[1] && !!old;
    // まだ鳴り始めていない音は、止めたあとに鳴らない（音量の予約が消えて一瞬大きく鳴らないように）
    let cut=0; gtLive.forEach(x=>{ if (x.gtAt>c.currentTime){ const f=x.stop.bind(x); x.stop=(...a)=>{ if(!a.length) cut++; return f(...a); }; } });
    const wait=gtLive.filter(x=>x.gtAt>c.currentTime).length;
    gtStop(); o.empty=gtLive.length===0 && gtRing.length===0 && wait>0 && cut===wait;
    // 余韻がうねらない：高い倍音は、いちど下がったら戻らない
    fresh(); o.wob=0; for (const [m,s,f] of [[40,0,0],[48,1,3],[55,3,0],[64,5,0]]){
      const y=pluckBuffer(oc,m,s,f).getChannelData(0), k=Math.round(2200/(440*Math.pow(2,(m-69)/12))), f0=440*Math.pow(2,(m-69)/12);
      let lo=1e9; for (let a=1500;a<44100;a+=2205){ const v=20*Math.log10(mag(y,k*f0,a,4096)+1e-9); lo=Math.min(lo,v); o.wob=Math.max(o.wob,v-lo); }
    }
    o.wob=+o.wob.toFixed(2);
    return o;
  });
  check('Z','鳴らす音の高さは2セント以内（6弦開放〜1弦15フレット）。だんだん小さくなり、最後は切れずに消える', sd.off.length===0 && sd.bad.length===0, JSON.stringify([sd.off, sd.bad]));
  check('Z','余韻がうねらない（ビヨヨヨンとならない）', sd.wob<1, String(sd.wob));
  check('Z','次のコードを弾くと、使わない弦の前の音は止まる。止めると全部消える', sd.six===6 && sd.four===4 && sd.muted && sd.empty, JSON.stringify(sd));

  console.log('\n【Z】「表示の確認」で歌詞の行をつなぐ・分ける（2027-01-02 追加）');
  await setup('| Am     | F\nあさのひかり\n\n        | G\nのなかで  きみが\n\nサビ\n| C\nわらう');
  const rw = await p.evaluate(()=>{
    const ta=()=>document.getElementById('eText').value, o={}, t0=ta();
    // コードが、歌詞の何文字目に付いているか
    const sig=t=>{ const L=t.split('\n'); let n=0; const c=[]; L.forEach((l,i)=>{ const k=rowKind(l);
      if (k==='chord') rowChunks(l).list.forEach(x=>{ let w=0,m=0; for (const y of (rowKind(L[i+1])==='lyric'?L[i+1]:'')){ if(w>=x.col) break; if(y.trim()) m++; w+=charWidth(y); } c.push(x.x+(isBarChunk(x.x)?'':'@'+(n+m))); });
      else if (k==='lyric') n+=l.replace(/\s/g,'').length; }); return c.join(' '); };
    const s0=sig(t0), L=t0.split('\n'); o.bad=[]; o.n=0;
    const i=L.findIndex(l=>l.startsWith('のなかで')), j=joinRows(t0,i);
    o.join=j.text; o.same=sig(j.text)===s0;
    L.forEach((l,i)=>{ if(rowKind(l)!=='lyric') return; for(let k=1;k<l.length;k++){ const r=splitRow(t0,i,k); if(r.err) continue; o.n++; if(sig(r.text)!==s0) o.bad.push(l.slice(0,k)); } });
    o.over=joinRows(t0, L.findIndex(l=>l==='わらう')).err; o.first=joinRows(t0,1).err;
    o.edit=[...document.querySelectorAll('#editPrev .arow')].every(r=>(r.querySelector('.atx').contentEditable==='true')===(r.dataset.kind==='lyric'));
    return o;
  });
  const rowTap = async (t,key)=>{ await p.locator('#editPrev .arow',{hasText:t}).first().locator('.atx').click(); await p.keyboard.press(key); await p.waitForTimeout(60); };
  const row0=(await snap()).text;
  await rowTap('のなかで','Home'); await p.keyboard.press('Backspace'); const row1=(await snap()).text;
  await p.keyboard.press('Enter'); const row2=(await snap()).text;
  await p.evaluate(()=>{ rowDoUndo(); rowDoUndo(); }); const row3=(await snap()).text;
  await rowTap('のなかで','End'); await p.keyboard.type('abc'); await p.keyboard.press('Backspace'); const row4=(await snap()).text;
  check('Z','つなぐと、間にスペースが1個入って1行になり、コードは付いていた文字から離れない', rw.same && rw.join.includes('あさのひかり\u3000のなかで'), JSON.stringify(rw.join));
  check('Z','どこで分けても、コードは付いていた文字から離れない', rw.n>10 && rw.bad.length===0, rw.n+' か所 '+JSON.stringify(rw.bad));
  check('Z','見出しをまたいだり、最初の行より前とはつながない', /見出し/.test(rw.over) && /ありません/.test(rw.first), rw.over+' / '+rw.first);
  check('Z','確認の窓で選べるのは歌詞の行だけ', rw.edit);
  check('Z','行の頭のバックスペースでつながり、エンターで分かれ、戻すで元に戻る', row1===rw.join && row2!==row1 && row3===row0, JSON.stringify([row1,row2,row3===row0]));
  check('Z','確認の窓では、歌詞の文字は打っても消しても変わらない', row4===row0, JSON.stringify(row4));

  console.log('\n【Z】読み込みの「中身を見る」も、ほかの編集画面と同じ欄（2027-01-02 追加）');
  const pk = await p.evaluate(()=>{
    const o={}, body='C  G  Am  F\nあさのひかり\n\nG  C\nのなかで', $=i=>document.getElementById(i), ta=()=>$('bText').value;
    const look=()=>({own:ownKeyOf(batchDraft), ring:ringKeyOf(batchDraft), capo:batchDraft.capo||0, text:ta()});
    songs=[]; go('new'); batch=[{name:'x',ok:true,pick:true,text:body,folder:'A',title:'もと',artist:'',key:'',capo:0,bpm:100}];
    peekBatch(0);
    o.cols=['keyBtn','capoBtn','soundBox','origBtn','genreBtn','baseBtn','palette'].every(i=>$(i)) && !$('bKey') && !$('bCapo');
    pickOwnKey('C'); o.a=look();
    pickEditCapo(2); o.ask=document.querySelectorAll('button.keyask').length; closePop();
    setEditCapo(2); o.b=look(); setEditCapo(0); setEditCapoKeepShape(3); o.c=look();
    const w0=ta(), same=()=>[...document.querySelectorAll('#bPrev .arow')].map(r=>r.querySelector('.atx').textContent.replace(/\u00a0/g,'')).join('\n')===ta();
    $('bText').setSelectionRange(0,0); insertChord('Em '); o.put=ta()==='Em '+w0 && same();
    toggleLineAt(1); o.mark=ta().split('\n')[1]!==w0.split('\n')[1]; toggleLineAt(1);
    setOrigKey('D'); setEditGenre('B'); batchDraft.title='あと';
    o.kept=batch[0].text===body && batch[0].title==='もと' && !batch[0].key;
    closeBatchEdit(false); o.no=batch[0].text===body && batch[0].title==='もと' && !batch[0].edited;
    peekBatch(0); pickOwnKey('C'); setEditCapo(2); setOrigKey('D'); setEditGenre('B'); $('bTitle').value='あと'; $('bTitle').dispatchEvent(new Event('input'));
    const f=look(); closeBatchEdit(true); importBatch(); const s=songs[0];
    o.in=s.title==='あと' && s.folder==='B' && s.origKey==='D' && s.capo===2 && s.text===f.text && ownKeyOf(s)===f.own && ringKeyOf(s)===f.ring;
    songs=[]; batch=[]; go('list'); return o;
  });
  check('Z','自分用キー＋カポ＝鳴るキー・原曲キー・ジャンル・コードを入れるの欄が出る', pk.cols);
  check('Z','カポは2択で聞く。音はそのまま → コードが変わる、コードはそのまま → 鳴るキーが動く', pk.ask===2 && pk.b.ring===pk.a.ring && pk.b.text!==pk.a.text && pk.c.text===pk.a.text && pk.c.ring!==pk.a.ring, JSON.stringify(pk));
  check('Z','コードを入れるボタンと、行の左の切り替えボタンも効く', pk.put && pk.mark, JSON.stringify([pk.put,pk.mark]));
  check('Z','「直して一覧に戻る」を押すまで一覧の曲は変わらず、「直さずに戻る」で元のまま', pk.kept && pk.no);
  check('Z','直した曲名・キー・カポ・原曲キー・ジャンルが、取り込んだ曲に入る', pk.in);

  console.log('\n【Z】歌う高さを選ぶ・カポ −1／−2（2027-01-02 追加）');
  const hi = await p.evaluate(()=>{
    const o={}, $=i=>document.getElementById(i), T='G  C  D  G\nあさのひかり\nEm  C  D  G\nのなかで';
    const mk=x=>{ songs=[Object.assign({id:'a',title:'t',artist:'',folder:'A',bpm:100,barsPerLine:8,transpose:0,plays:0,v:2,sv:2,capoBase:'play',text:T},x)]; openSong=null; editing=null; openSongView('a'); editSong('a'); return songs[0]; };
    const chords=()=>$('eText').value.split('\n').filter(l=>lineKind(l)==='chord').join(' ').split(/\s+/).join(' ');
    const steps=()=>[...document.querySelectorAll('.stepb')].map(x=>x.querySelector('b').textContent+x.dataset.capo);
    let s=mk({key:'B♭',capo:3,origKey:'B♭'}); openPitchPick(); o.steps=steps(); const c0=chords();
    document.querySelector('.stepb[data-capo="0"]').click(); o.low=[ringKeyOf(s),s.capo,ownKeyOf(s),origDiffText(s),chords()===c0].join();
    s=mk({key:'A♭',capo:1,origKey:'F'}); openPitchPick(); o.neg=steps().filter(x=>/同じ/.test(x)).join();
    s=mk({key:'G',capo:0,origKey:''}); openPitchPick(); o.none=steps().filter(x=>/同じ/.test(x)).join(); closePop();
    s=mk({key:'G',capo:0,origKey:'F♯'}); const c1=chords(); openEditCapoPick(); o.list=[...document.querySelectorAll('#popGrid .kprow .pk')].slice(0,4).map(x=>x.firstChild.textContent).join(); pickEditCapo(-1);
    o.m1=[ringKeyOf(s),s.capo,chords()===c1,$('popName').textContent].join();
    openNoTune(); o.cards=[...document.querySelectorAll('.keyask b')].map(x=>x.textContent).join(); o.sub=[...document.querySelectorAll('.asksub')].map(x=>x.textContent).join(); o.last=[...document.querySelectorAll('.keyask i')].pop().textContent;
    document.querySelector('.keyask').click(); o.same=[ringKeyOf(s),s.capo,ownKeyOf(s),chords().split(' ').slice(0,3).join(' ')].join();
    s=mk({key:'G',capo:0}); pickEditCapo(-2); closePop(); saveEdit(); s=songs[0]; const q=parseSheet(songToMd(s));
    o.ed=[s.capo,ringKeyOf(s),s.text.split('\n')[0],q.infoCapo,q.infoKey].join();
    o.range=[clampCapo(-5),clampCapo(20),clampCapo('-1'),clampCapo('')].join();
    closePop(); songs=[]; openSong=null; editing=null; go('list'); return o;
  });
  check('Z','原曲 B♭・G の形：高い順に並び、「原曲と同じ」はカポ3', hi.steps.includes('原曲と同じ高さ3') && hi.steps.includes('半音 低く2') && hi.steps.includes('1音半 低く0') && hi.steps.includes('半音 高く4') && hi.steps.indexOf('半音 高く4')<hi.steps.indexOf('半音 低く2'), hi.steps.join());
  check('Z','段を選ぶとカポが決まり、コードは同じで鳴るキーが動く', hi.low==='G,0,G,原曲より1音半低い,true', hi.low);
  check('Z','原曲がカポなしより低いときは、−2 の段が「原曲と同じ」。原曲キーが空なら今とくらべる', hi.neg==='原曲と同じ高さ-2' && hi.none==='今と同じ高さ0', hi.neg+' / '+hi.none);
  check('Z','カポの一覧に −2・−1 があり、選ぶとコードはそのままで鳴るキーが下がる', hi.list==='−2,−1,なし,1' && hi.m1==='F♯,-1,true,カポ −1にしました', hi.list+' / '+hi.m1);
  check('Z','チューニングを変えずに弾く：カポ2で E・カポ4で D・カポなしで G', /カポ 2 で E の形/.test(hi.cards) && /カポ 4 で D の形/.test(hi.cards) && /カポなしで G の形$/.test(hi.cards) && /^原曲と同じ高さで弾く/.test(hi.sub) && hi.last==='鳴るのは G。原曲より半音高い', hi.cards+' / '+hi.sub+' / '+hi.last);
  check('Z','選ぶと鳴るキーは同じで、コードがその形になる', hi.same==='F♯,2,E,E A B', hi.same);
  check('Z','編集でも −2 を選べて、保存・書き出し・読み直しで残る。範囲は −2〜12', hi.ed==='-2,F,G  C  D  G,-2,F' && hi.range==='-2,12,-1,0', hi.ed+' / '+hi.range);

  console.log('\n【Z】ジャンルの名前を変える（2027-01-02 追加）');
  const gr = await p.evaluate(()=>{
    const o={}, $=i=>document.getElementById(i), mk=(id,f,g)=>({id,title:id,artist:'甲',folder:f,bpm:100,key:'C',capo:0,transpose:0,plays:0,v:2,sv:2,text:'C  G\nあ',...(g?{vgroup:g}:{})});
    const at=()=>songs.map(x=>x.id+':'+x.folder).join(), btn=()=>[...document.querySelectorAll('[data-g]')].map(x=>x.dataset.g);
    localStorage.removeItem('cn_genreHide');
    songs=[mk('a','アニソング'),mk('b','アニソング','a'),mk('c','ロック'),mk('d',"R'n\"B"),mk('e','')]; batch=[]; selectMode=false; groupMode='folder'; go('list'); folderFilter='アニソング'; render();
    o.one=btn().join(); document.querySelector('[data-g]').click(); o.was=$('genreNew').value; o.desc=$('popDesc').textContent;
    $('genreNew').value='  アニソン '; tryGenreRename(); o.ren=at(); o.filter=folderFilter; o.closed=$('pop').hidden; o.opts=genreOptions().includes('アニソング')+','+genreOptions().includes('アニソン');
    o.saved=JSON.parse(localStorage.getItem('cn_genreHide')||'[]').join();
    openGenreRename('アニソン'); $('genreNew').value='ロック'; tryGenreRename(); o.ask=$('popName').textContent+'/'+$('popDesc').textContent; o.before=at();
    $('genreRetry').click(); o.retry=$('genreNew').value; tryGenreRename(); $('genreMerge').click(); o.merged=at();
    openGenreRename('ロック'); $('genreNew').value=' '; tryGenreRename(); o.empty=at()===o.merged && !$('pop').hidden; $('genreNew').value='ロック'; tryGenreRename(); o.same=at()===o.merged && $('pop').hidden;
    folderFilter=null; render(); document.querySelectorAll('[data-g]')[btn().indexOf("R'n\"B")].click(); $('genreNew').value='<b>R&B</b>'; tryGenreRename(); o.q=songs[3].folder+'/'+btn().includes('<b>R&B</b>');
    openGenreRename('未分類'); o.un=$('genreNew').value; $('genreNew').value='弾き語り'; tryGenreRename(); o.none=songs[4].folder;
    openGenreRename('ロック'); $('genreNew').value='アニソング'; tryGenreRename(); o.back=genreOptions().includes('アニソング')+','+localStorage.getItem('cn_genreHide');
    setGroupMode('artist'); o.art=btn().length; setGroupMode('folder'); songs=[]; go('list'); localStorage.removeItem('cn_genreHide'); return o;
  });
  check('Z','「名前を変更」で、別バージョンも含めて中の曲が全部変わる。ほかのジャンルは変わらない', gr.one==='アニソング' && gr.was==='アニソング' && /1 曲/.test(gr.desc) && gr.ren==="a:アニソン,b:アニソン,c:ロック,d:R'n\"B,e:" && gr.closed, JSON.stringify(gr));
  check('Z','絞り込んで見ていたら、新しい名前で見たまま。前の名前は候補から消え、また使えば出る', gr.filter==='アニソン' && gr.opts==='false,true' && gr.saved==='アニソング' && gr.back.startsWith('true,') && !/アニソング/.test(gr.back), gr.opts+' / '+gr.back);
  check('Z','もうある名前なら、まとめるか聞いてから', /「ロック」はもうあります/.test(gr.ask) && gr.before===gr.ren && gr.retry==='ロック' && /^a:ロック,b:ロック,c:ロック/.test(gr.merged), gr.ask+' / '+gr.merged);
  check('Z','空や同じ名前では何も変えない。記号の入った名前や未分類も変えられる', gr.empty && gr.same && gr.q==='<b>R&B</b>/true' && gr.un==='' && gr.none==='弾き語り', JSON.stringify([gr.empty,gr.same,gr.q,gr.none]));
  check('Z','作曲者・バンドで並べているときは出さない', gr.art===0);

  console.log('\n【Z】曲の画面では、キーとカポを編集しない（2027-01-02 追加）');
  const vw = await p.evaluate(()=>{
    const o={}, chip=()=>[...document.querySelectorAll('.chipbtn')].slice(0,2).map(x=>x.innerText.replace(/\s+/g,' ').trim()).join(' | '), pop=()=>document.getElementById('pop').innerText.replace(/\s+/g,' ');
    songs=[{id:'w',title:'w',artist:'',folder:'A',bpm:100,key:'A',capo:2,textCapo:2,origKey:'C',transpose:0,plays:0,v:2,sv:2,capoBase:'play',text:'G  C  D\nあさ'}]; openSong=null; editing=null; capoSeen={}; openSongView('w');
    const s=songs[0], j=JSON.stringify(s), ch=()=>[...document.querySelectorAll('#sheet .sc.c')].map(x=>x.textContent.trim()).join(' ');
    o.c0=chip(); openKeyPick(); o.key=document.querySelectorAll('#popGrid .pk, #popGrid .keyask, #popGrid input').length; o.keyTxt=pop(); closePop();
    openCapo(); o.ask=document.querySelectorAll('.stepb, .keyask').length; o.mark=document.querySelector('.capor[data-capo="2"]').innerText.includes('編集で決めた位置');
    document.querySelector('.capor[data-capo="5"]').click(); o.noask=document.getElementById('pop').hidden; o.c5=chip(); o.ch5=ch(); o.same=JSON.stringify(s)===j;
    o.kept=JSON.parse(localStorage.getItem('cn_capoSeen')).w.n; o.md=songToMd(s).includes('capo: 2');
    editSong('w'); o.ed=[curEdit().capo, ownKeyOf(curEdit()), document.getElementById('eText').value.split('\n')[0]].join(); cancelEdit(); openSongView('w'); o.again=ch();
    openCapo(); document.querySelector('#popGrid .act').click(); o.back=ch()+' '+chip()+' '+localStorage.getItem('cn_capoSeen');
    setCapo(5); editSong('w'); setEditCapo(0); saveEdit(); o.saved=ch()+' '+chip();
    s.capo=0; setCapo(3); songs[0].capo=1; render(); o.other=chip();                     // ほかの端末で編集のカポが変わって届いたとき
    songs=[]; capoSeen={}; localStorage.removeItem('cn_capoSeen'); openSong=null; editing=null; go('list'); return o;
  });
  check('Z','キーを押しても見るだけ。選ぶものは出ない', vw.key===0 && /見るだけ/.test(vw.keyTxt) && /自分用キー G ＋ カポ 2/.test(vw.keyTxt) && /原曲キー C/.test(vw.keyTxt), vw.keyTxt);
  check('Z','カポは2択を聞かずにコードだけ変わり、曲のデータ・書き出しは編集で決めた値のまま', vw.ask===0 && vw.mark && vw.noask && vw.ch5==='E A B' && vw.same && vw.md && vw.kept===5, JSON.stringify(vw));
  check('Z','上の帯に、見ているカポと決めた位置が出る。鳴るキーは同じ', vw.c0==='Key A | Capo 2 G' && /^Key A \| Capo 5 ?E ?（決めた位置 2）$/.test(vw.c5), vw.c0+' / '+vw.c5);
  check('Z','編集を開くと決めた値のまま。曲に戻っても見ているカポは残り、「決めた位置に戻す」で戻る', vw.ed==='2,G,G  C  D' && vw.again==='E A B' && vw.back==='G C D Key A | Capo 2 G null', vw.ed+' / '+vw.again+' / '+vw.back);
  check('Z','編集で保存したときや、決めたカポが変わったときは、決めた値から見る', vw.saved==='A D E Key A | Capo 0' && /Capo 1/.test(vw.other) && !/決めた位置/.test(vw.other), vw.saved+' / '+vw.other);

  console.log('\n【Z】小節に合わせた自動スクロール・はじめに待つ（2027-01-02 追加）');
  const bp = await p.evaluate(()=>{
    const f=t=>{ const q=barPlan(t); return (q.ok?'':'×')+q.rows.map(r=>+r.bars.toFixed(2)).join(' '); };
    return {
      plain:f('Aメロ\n| C | G | Am | F\nあ\n| C\nい\n| F  G | C\nう'),
      held:f('| A  |   | Bm\nあ\n| D | A |\nい\n| D | A\nう'),
      close:f('| C | G | Am | F |\nあ\n| C | G |\nい\n| F | C |\nう'),
      cont:f('| C | Am\nあ\n  D7 | F\nい\n| G\nう'),
      nohead:f('C | G | Am | F\nあ\nC | G\nい\nF | G | C\nう'),
      rep:f('| C | G  ×2\nあ\n| F | C\nい\n| F | C\nう'),
      none:f('C   G\nあ\nAm  F\nい'), sym:f('｜ C ｜ G\nあ\n|| F | C\nい\n| F | C\nう'),
    }; });
  check('Z','小節の数：1行に4・1・2小節。空の小節は前のコードのまま、閉じる線は数えない', bp.plain==='4 1 2' && bp.held==='3 3 2' && bp.close==='4 2 2', JSON.stringify(bp));
  check('Z','小節の途中で行が変わる曲は、1小節をコードの数で分ける。頭の線を書かない譜面・×2・二重線・全角の線も数える', bp.cont==='1.5 1.5 1' && bp.nohead==='4 2 3' && bp.rep==='4 2 2' && bp.sym==='2 2 2', JSON.stringify(bp));
  check('Z','小節線のない曲は、今までどおり', bp.none.startsWith('×'), bp.none);
  const bs = await p.evaluate(async ()=>{
    const o={}, $=i=>document.getElementById(i), wait=ms=>new Promise(r=>setTimeout(r,ms)), main=$('main');
    const T=Array.from({length:40},(_,i)=>(i%2?'| C\nみじかい':'| C | G | Am | F\nながいぎょう')+i).join('\n');
    songs=[{id:'q',title:'q',artist:'',folder:'A',key:'C',capo:0,bpm:120,transpose:0,plays:0,v:2,sv:2,text:T},{id:'n',title:'n',artist:'',folder:'A',key:'C',capo:0,bpm:120,transpose:0,plays:0,v:2,sv:2,scrollPct:100,text:T.replace(/\| ?/g,'')}]; editing=null; openSong=null;
    openSongView('q'); const s=songs[0]; stopScroll(); main.scrollTop=0;
    const m=barMap(s); o.total=m.total; o.sec=+(1/barsPerSecOf(s)).toFixed(2); o.inv=[5,20,60].every(x=>Math.abs(barAt(m,barY(m,x))-x)<0.01);
    const h=(a,b)=>barY0(m,b)-barY0(m,a); o.slow=Math.round(h(0,4)/4*100)/100 < h(4,5)/2;       // 4小節の行は、1小節あたりの動きが小さい
    s.introSec=2; startScroll(); await wait(300); o.n1=$('countIn').innerText.replace(/\s+/g,' '); o.y1=main.scrollTop; o.stop=$('scrollBtn').textContent;
    const c=$('countIn').getBoundingClientRect(), tabs=$('tabs').getBoundingClientRect(); o.place=c.right>innerWidth-30 && c.bottom<=tabs.top && c.bottom>tabs.top-30 && getComputedStyle($('countIn')).pointerEvents==='none';
    await wait(1000); o.n2=$('countIn').innerText.replace(/\s+/g,' '); await wait(1000); o.gone=!$('countIn') && scrolling; o.pos=barPos>0 && barPos<0.6;
    barPos=40; await wait(120); o.follow=Math.abs(main.scrollTop+m.line-barY(m,barPos))<12;
    holdScroll(); main.scrollTop-=200; const y=main.scrollTop; await wait(60); scrollHold=false; await wait(120); o.move=Math.abs(main.scrollTop-y)<14 && barPos<39;
    const b0=barPos; toggleLyricsOnly(); await wait(120); o.lyr=scrolling && !$('countIn') && Math.abs(barPos-b0)<0.5 && Math.abs(main.scrollTop+barMap(s).line-barY(barMap(s),barPos))<12; toggleLyricsOnly();
    stopScroll(); startScroll(); await wait(60); o.mid=!$('countIn') && barPos>10; stopScroll();
    main.scrollTop=0; startScroll(); await wait(100); stopScroll(); o.off=!$('countIn');
    // 速さの窓
    toggleSpeedCard('scroll'); bumpScrollPct(10); bumpIntroSec(3); o.adj=[s.scrollAdj,s.introSec,s.scrollPct===undefined,$('spdOut').textContent,$('introOut').textContent,$('bpmChip').innerText.replace(/\s+/g,' ')].join('/'); o.faster=+(1/barsPerSecOf(s)).toFixed(2); o.note=$('speedNote').innerText;
    setBarScroll(false); o.same=[barModeOf(s),$('spdRange').max].join(); setBarScroll(true); o.again=[barModeOf(s),$('spdRange').max].join(); toggleSpeedCard(false); bumpIntroSec(99); o.max=s.introSec; bumpIntroSec(-99); o.min=s.introSec;
    s.introSec=0; startScroll(); barPos=m.total-0.05; await wait(250); o.end=!scrolling;
    openSongView('n'); toggleSpeedCard('scroll'); o.plain=[$('spdRange').max,$('speedCard').innerText.includes('進み方'),$('speedCard').innerText.includes('はじめに待つ')].join(); toggleSpeedCard(false);
    songs[1].introSec=1; startScroll(); await wait(500); o.w0=main.scrollTop; await wait(1300); o.w1=main.scrollTop; stopScroll();
    songs=[]; openSong=null; go('list'); return o; });
  check('Z','4小節の行はゆっくり、1小節の行は早く進む。時間はテンポと拍子から', bs.total===100 && bs.sec===2 && bs.slow && bs.inv && bs.follow, JSON.stringify(bs));
  check('Z','はじめに待つ：決めた秒数だけ、右下の TAP の上に数字が出て、0 になったら始まる。止めると消える', bs.n1==='2 弾き始めまで' && bs.n2==='1 弾き始めまで' && bs.y1===0 && bs.stop==='停止' && bs.place && bs.gone && bs.pos && bs.off, JSON.stringify([bs.n1,bs.n2,bs.place]));
  check('Z','指で動かした所から続く。途中から始めるときは待たない。「歌詞のみ」にしても同じ所を進む', bs.move && bs.mid && bs.lyr, JSON.stringify([bs.move,bs.mid,bs.lyr]));
  check('Z','速さ（小節 ○%）と待つ秒数を曲ごとに変えられる。「同じ速さ」にも戻せる', bs.adj==='110/5/true/110 %/5 秒/小節 110 % / 120 BPM' && bs.faster===1.82 && bs.same==='false,140' && bs.again==='true,150' && bs.max===20 && bs.min===0, bs.adj+' / '+bs.note);
  check('Z','小節線のない曲も、待ってから今までの速さで進む。曲の終わりで止まる', bs.plain==='140,false,true' && bs.w0===0 && bs.w1>3 && bs.end, JSON.stringify([bs.plain,bs.w0,bs.w1,bs.end]));

  console.log('\n【Z】小節線のボタン・この曲でよく使うコード（2027-01-02 追加）');
  const sc = await p.evaluate(()=>{
    const o={}, $=i=>document.getElementById(i), mk=(x)=>Object.assign({id:'s',title:'s',artist:'',folder:'A',key:'C',capo:0,bpm:100,transpose:0,plays:0,v:2,sv:2,capoBase:'play',text:''},x);
    const bar=(txt,at)=>{ const ta=curEditText(); ta.value=txt; ta.setSelectionRange(at,at); document.querySelector('.barbtn').click(); return ta.value.replace(/\n/g,'/')+'@'+ta.selectionStart; };
    const slots=()=>[...document.querySelectorAll('#songChords .pk')].map(x=>x.textContent).join(' ');
    songs=[mk({myChord:'Cadd9',text:'C   Cadd9   Fmaj7   G\nあ'})]; openSong=null; openSongView('s'); editSong('s'); const s=songs[0];
    o.mid=bar('C   G   Am\nあいう',1); o.end=bar('C\nあ',1); o.empty=bar('',0); o.head=bar('C   G\nあいう',0); o.tight=bar('C G   Am\nあ',2); o.lyr=bar('C   G\nあいう',7);
    const ta=$('eText'); ta.value='C'; ta.setSelectionRange(1,1); insertBar(); insertChord('G'); insertBar(); insertChord('Am'); o.chain=ta.value;
    o.bars=barPlan('| C | G\nあ\n'+ta.value+'\nい').rows.map(x=>x.bars).join();
    ta.value='C   Cadd9   Fmaj7   B7sus4\nあ\n\nG\nい';
    o.s0=slots(); openSongChord(1); o.cand=[...document.querySelectorAll('#popGrid .pk')].map(x=>x.textContent).join(); [...document.querySelectorAll('#popGrid .pk')].find(x=>x.textContent==='B7sus4').click(); o.s1=slots();
    openSongChord(2); setSongChord(2,'あいう'); o.bad=!$('pop').hidden && /読めません/.test($('songChordMsg').textContent); setSongChord(2,'Cadd9'); o.dup=/もう置いて/.test($('songChordMsg').textContent); setSongChord(2,'Am7/G'); setSongChord(3,'F#m7-5'); o.s2=slots();
    ta.setSelectionRange(1,1); document.querySelectorAll('#songChords .pk')[1].click(); o.ins=ta.value.split('\n')[0];
    document.querySelector('#songChords .mini').click(); document.querySelectorAll('#songChords .pk')[3].click(); o.ed=$('songChordNew').value; setSongChord(3,''); document.querySelector('#songChords .mini').click(); o.s3=slots();
    setEditCapo(2); o.capo=slots()+' '+$('eText').value.split('\n')[0].split(/\s+/)[0]; setEditCapo(0); o.capo0=slots();
    setEditCapoKeepShape(3); o.keep=slots(); saveEdit(); editSong('s'); o.saved=slots()+' '+JSON.stringify(s.songChords)+(s.myChord===undefined); setSongChord(0,'C7'); cancelEdit(); o.cancel=songs[0].songChords[0];
    o.cloud=JSON.stringify(forCloud(songs[0]).songChords);
    // 新規登録・中身を見る
    songs=[]; openSong=null; go('new'); draft={text:'C  G\nあ',title:'新しい曲',artist:'',key:'C',capo:0,folder:'',capoBase:'play',transpose:0}; render(); setSongChord(0,'Gsus4'); o.newBar=!!document.querySelector('.barbtn'); saveDraft(); o.neu=JSON.stringify((songs[0]||{}).songChords);
    draft.songChords=undefined; songs=[]; batch=[{title:'b',artist:'',text:'C  G\nあ',key:'C',capo:0,folder:'',pick:true,bpm:100}]; tab='new'; batchEdit=0; batchDraft=null; openSong=null; editing=null; render(); setSongChord(0,'Dm9'); o.bat=slots()+JSON.stringify(batch[0].songChords||null);
    batch=[]; batchEdit=null; batchDraft=null; songs=[]; go('list'); return o; });
  check('Z','小節線：空いている所に入れると、コードの位置は動かない。行の頭に足すと、下の歌詞も一緒に送る', sc.mid==='C | G   Am/あいう@3' && sc.end==='C | /あ@4' && sc.empty==='| @2' && sc.head==='| C   G/　あいう@2' && sc.tight==='C | G Am/あ@4', JSON.stringify(sc));
  check('Z','小節線とコードを続けて押すと、小節として数えられる。歌詞の行には入らない', sc.chain==='C | G | Am' && sc.lyr.startsWith('C   G/あいう@'), sc.chain+' / '+sc.lyr+' / '+sc.bars);
  check('Z','よく使うコードは曲ごとに4つ。前の「好きなコード」を引き継ぎ、この曲に出てくるコードを候補に出す', sc.s0==='Cadd9 ＋ ＋ ＋' && /B7sus4/.test(sc.cand) && sc.s1==='Cadd9 B7sus4 ＋ ＋' && sc.s2==='Cadd9 B7sus4 Am7/G F#m7-5', sc.s0+' / '+sc.cand+' / '+sc.s2);
  check('Z','押すと入る。「変える」で直す・空ける。読めない名前と同じ名前は置かない', sc.ins.startsWith('C B7sus4') && sc.ed==='F#m7-5' && sc.s3==='Cadd9 B7sus4 Am7/G ＋' && sc.bad && sc.dup, JSON.stringify([sc.ins,sc.ed,sc.s3,sc.bad,sc.dup]));
  check('Z','カポを変えて譜面が書き直されると、枠のコードも一緒に変わる。「コードはそのまま」なら変わらない', /^(A#|Bb)add9 A7sus4 Gm7\/F ＋ \1$/.test(sc.capo) && sc.capo0==='Cadd9 B7sus4 Am7/G ＋' && sc.keep===sc.capo0, sc.capo+' / '+sc.capo0+' / '+sc.keep);
  check('Z','保存すると残り、やめると戻る。新規登録・「中身を見る」でも使える', /\["Cadd9","B7sus4","Am7\/G"\]true$/.test(sc.saved) && sc.cancel==='Cadd9' && sc.cloud==='["Cadd9","B7sus4","Am7/G"]' && sc.newBar && sc.neu==='["Gsus4"]' && sc.bat==='Dm9 ＋ ＋ ＋null', JSON.stringify([sc.saved,sc.cancel,sc.neu,sc.bat]));

  console.log('\n' + '='.repeat(60));
  console.log(`結果: OK ${ok} 件 / NG ${ng} 件`);
  if (fails.length){ console.log('\n■ 干渉しているもの:'); fails.forEach(f=>console.log('  - '+f)); }
  if (errs.length) console.log('\n■ ページ例外: '+errs.join(' / '));
  await b.close();
  process.exit(ng || errs.length ? 1 : 0);
})();
