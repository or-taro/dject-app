'use strict';
// Dject 공동 집필: 구글 로그인, 작품 초대·참여자, 각자 GPT용 작업 열쇠
(() => {
  const SUPABASE_URL='https://slimqungpcrpwojpaoyd.supabase.co';
  const PUBLISHABLE_KEY='sb_publishable_7PV6k0h0XZ_ac-hIQdoaKQ_s83n3_L6';
  const APP_URL=`${SUPABASE_URL}/functions/v1/dject-app`;
  const JOB_URL=`${SUPABASE_URL}/functions/v1/dject-job`;
  const INVITE_KEY='dject.v1.pendingInvite';
  const el=id=>document.getElementById(id);
  const note=t=>{const m=el('message');if(m)m.textContent=t;};

  // 초대 링크로 들어오면 로그인 전에 기억해 둔다
  try{
    const u=new URL(location.href);const inv=u.searchParams.get('invite');
    if(inv&&/^inv_[A-Za-z0-9_-]{30,80}$/.test(inv)){localStorage.setItem(INVITE_KEY,inv);u.searchParams.delete('invite');history.replaceState(null,'',u.pathname+u.search+u.hash);}
  }catch{}

  const lib=window.supabase;
  const client=lib?.createClient?lib.createClient(SUPABASE_URL,PUBLISHABLE_KEY,{auth:{flowType:'pkce',persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}}):null;
  let me=null;let resolveReady;const ready=new Promise(r=>{resolveReady=r;});

  function showGate(message){
    const gate=el('loginGate');if(!gate)return;gate.hidden=false;document.body.classList.add('login-required');
    const pending=(()=>{try{return localStorage.getItem(INVITE_KEY);}catch{return null;}})();
    el('loginInviteNote').hidden=!pending;
    if(message)el('loginError').textContent=message;
  }
  function hideGate(){const gate=el('loginGate');if(gate)gate.hidden=true;document.body.classList.remove('login-required');}

  async function rawCall(op,data={}){
    const {data:s}=await client.auth.getSession();const token=s?.session?.access_token;
    if(!token){showGate('로그인이 필요합니다.');throw Object.assign(Error('로그인이 필요합니다.'),{status:401});}
    const response=await fetch(APP_URL,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},body:JSON.stringify({op,data})});
    let result=null;try{result=await response.json();}catch{throw Error('저장소 응답을 확인하지 못했습니다.');}
    if(!response.ok){
      if(response.status===401)showGate('로그인이 만료됐습니다. 다시 로그인해 주세요.');
      const messages={login_required:'로그인이 필요합니다.',not_found:'작품을 찾지 못했거나 참여 권한이 없습니다.',forbidden:'작품을 만든 사람만 할 수 있는 작업입니다.',owner_cannot_leave:'작품을 만든 사람은 나갈 수 없습니다.',invite_invalid:'초대 링크가 만료됐거나 취소됐습니다. 작품을 만든 분께 새 링크를 받아 주세요.',version_conflict:'다른 곳에서 먼저 저장했습니다. 새로 불러와 주세요.',job_not_pending:'이 집필 요청은 이미 끝났거나 교체됐습니다.',invalid_operation:'지원하지 않는 작업입니다.',payload_too_large:'요청이 너무 큽니다.',upstream_unavailable:'저장소 연결이 지연되고 있습니다.',result_not_applicable:'이미 처리된 결과입니다.',result_not_discardable:'이미 처리된 결과입니다.'};
      const e=Error(messages[result?.error]||result?.error||'요청 실패');e.status=/version_conflict/.test(result?.error||'')?409:response.status;throw e;
    }
    return result;
  }

  async function afterLogin(session){
    if(me)return;
    me={id:session.user.id,name:session.user.user_metadata?.full_name||session.user.user_metadata?.name||(session.user.email||'').split('@')[0],email:session.user.email||''};
    try{const info=await rawCall('me');me.admin=!!info?.admin;}catch{}
    let invite=null;try{invite=localStorage.getItem(INVITE_KEY);}catch{}
    if(invite){
      try{const r=await rawCall('invites.accept',{token:invite});me.openAfterInvite=r?.novel_id||null;note('초대받은 작품에 참여했습니다.');}
      catch(e){note(e.message);}
      try{localStorage.removeItem(INVITE_KEY);}catch{}
    }
    hideGate();renderUser();resolveReady(true);
    if(me.openAfterInvite)setTimeout(()=>{try{run(async()=>{await openNovel(me.openAfterInvite);});}catch{}},900);
  }
  function renderUser(){
    const chip=el('userChip');if(!chip||!me)return;chip.hidden=false;
    el('userName').textContent=me.admin?`${me.name} · 전체 관리`:me.name;
    const ini=el('userInitial');if(ini)ini.textContent=(me.name||'?').trim().charAt(0).toUpperCase();const em=el('userEmail');if(em)em.textContent=me.email;
    const h=document.querySelector('#homeSection .section-title h2');if(h)h.textContent=me.admin?'모든 작품':'내 작품';
  }

  if(!client){
    window.addEventListener('DOMContentLoaded',()=>showGate('로그인 도구를 불러오지 못했습니다. 인터넷 연결을 확인하고 새로고침해 주세요.'));
  }else{
    client.auth.onAuthStateChange((event,session)=>{if(session)afterLogin(session);});
    client.auth.getSession().then(({data})=>{if(data?.session)afterLogin(data.session);else showGate('');});
  }

  window.addEventListener('DOMContentLoaded',()=>{
    el('googleLogin')?.addEventListener('click',async()=>{
      el('loginError').textContent='';
      const {error}=await client.auth.signInWithOAuth({provider:'google',options:{redirectTo:location.origin+location.pathname}});
      if(error)el('loginError').textContent='구글 로그인을 시작하지 못했습니다. 잠시 뒤 다시 시도해 주세요.';
    });
    el('logoutButton')?.addEventListener('click',async()=>{
      if(typeof flush==='function'){try{await flush();}catch{}}
      await client.auth.signOut();location.reload();
    });
    if(!el('loginGate')?.hidden)document.body.classList.add('login-required');
    setupShare();setupGptGuide();
  });

  // ── 작업 열쇠: GPT로 보내는 요청문에 붙인다 ──
  let lastTarget='write';
  const DATA_KEYS=['ai_concept_suggestion','platform_analysis','platform_comparison','ai_revision_suggestion','latest_chapter_review','debut_package','prelaunch_check','latest_result_proofread'];
  const FIELDS=[['target_platform','목표 플랫폼'],['debut_goal','도전 방식'],['genre','주 장르'],['secondary_genres','보조 장르'],['project_status','작품 상태'],['idea','아이디어'],['logline','한 줄 로그라인'],['work_intro','작품 소개'],['differentiation','핵심 차별점'],['characters','등장인물'],['speech_guide','인물별 말투·호칭'],['world','세계관·배경'],['summary','전체 시놉시스·현재 줄거리'],['long_term_plot','장기 연재 방향'],['early_episode_plan','초반 회차 구성'],['mood','분위기'],['pov','시점'],['pace','전개 속도'],['length','한 화 분량'],['style_guide','문체·표기 기준'],['extra','추가 요청'],['story_notes','연재 노트(원고에서 확정된 사실)']];
  const VALUE_LABEL={kakao:'카카오페이지',naver:'네이버',undecided:'미정',debut:'정식 데뷔',serial:'자유연재',contest:'공모전',planning:'기획 중',writing:'집필 중',preparing:'연재·투고 준비'};
  function materialText(skip=[]){
    const d=novel?.data||{};const out=[`작품 제목: ${novel.title}`];
    for(const [k,label] of FIELDS){if(skip.includes(k))continue;const v=String(d[k]??'').trim();if(v)out.push(`${label}: ${VALUE_LABEL[v]||v}`);}
    return out.join('\n');
  }
  async function chapterBodies(limit){
    let total=0;const parts=[];
    for(const c of (chapters||[]).slice().sort((a,b)=>a.number-b.number)){
      let full=c.id===chapter?.id?chapter:null;
      if(!full){try{full=await rawCall('chapters.get',{id:c.id});}catch{continue;}}
      const body=String(full.body||'');if(!body.trim()&&!full.goal)continue;
      const room=Math.max(0,limit-total);const cut=body.length>room?body.slice(0,room)+'\n…(분량이 많아 이하 생략)':body;total+=Math.min(body.length,room);
      parts.push(`■ ${full.number}화 ${full.title||''}\n이번 회차 목표: ${full.goal||'(없음)'}\n${cut||'(본문 없음)'}`);
    }
    return parts.join('\n\n')||'(작성된 회차 없음)';
  }
  function longestBraces(text){
    let best='';for(let i=0;i<text.length;i++){if(text[i]!=='{')continue;let depth=0;for(let j=i;j<text.length;j++){if(text[j]==='{')depth++;else if(text[j]==='}'){depth--;if(!depth){const seg=text.slice(i,j+1);if(seg.length>best.length)best=seg;i=j;break;}}}}
    return best;
  }
  const NOTE_KEY=key=>`\n\n(참고: 이 대화에 djectTask Action이 연결돼 있을 때만 작업 열쇠 ${key}로 바로 저장해도 된다. 연결이 없으면 이 줄은 무시한다.)`;

  async function withTaskKey(text){
    if(!novel?.id)return text;
    let issue=null,kind='';
    const job=/작업 ID:\s*([0-9a-f-]{36})/.exec(text);
    if(job&&/현재 회차를 집필/.test(text)){issue={novel_id:novel.id,job_id:job[1]};kind='write';}
    else{
      const k=/결과 저장 키:\s*([a-z_]+)/.exec(text)||/data\.(latest_result_proofread|latest_chapter_review)\b/.exec(text);
      if(k&&DATA_KEYS.includes(k[1])){issue={novel_id:novel.id,data_key:k[1]};kind='data';}
    }
    if(!issue)return text;
    lastTarget=kind==='write'?'write':issue.data_key;
    markAwaiting(lastTarget);
    let key='';
    try{key=(await rawCall('keys.issue',issue)).key||'';}catch{}
    const platform=novel.data?.target_platform||'undecided';
    const head='이 요청에는 필요한 자료가 모두 들어 있다. 디젝트·Supabase 같은 저장 도구나 외부 연결을 찾지 말고, 연결이 없다는 이유로 멈추지 말고 바로 작업한다. 저장은 작가가 결과를 복사해 디젝트에 직접 붙여 넣는다.';

    if(kind==='write'){
      const get=async c=>{try{return await rawCall('chapters.get',{id:c.id});}catch{return null;}};
      const before=(chapters||[]).filter(c=>c.number<chapter.number).sort((x,y)=>x.number-y.number);
      const p1=before[before.length-1],p2=before[before.length-2];
      const full1=p1?await get(p1):null,full2=p2?await get(p2):null;
      const clean=b=>String(b||'').replace(/===\s*DJECT[^=]*===/g,'').trim();
      const body1=clean(full1?.body),body2=clean(full2?.body);
      const sumRows=[];
      for(const c of before.slice(-40)){const f=c===p1?full1:c===p2?full2:await get(c);const sm=String(f?.summary||'').trim().replace(/\s*\n\s*/g,' ');sumRows.push({head:`${c.number}화 ${c.title||''}`.trim(),sm});}
      let notes=String(novel.data?.story_notes||'').trim();
      // ChatGPT 입력창 한도를 넘지 않도록 요청문 크기를 맞춘다 (목표 약 2만 자)
      const BUDGET=20000;
      let opt={notesCap:7000,fullSums:10,prevCap:7000,tail2:1500};
      const build=o=>{
        const n=notes.length>o.notesCap?notes.slice(0,o.notesCap)+'\n…(노트가 길어 뒷부분 생략: 이번 출력의 노트는 아래 기준대로 압축할 것)':notes;
        const cut=Math.max(0,sumRows.length-o.fullSums);
        const sums=sumRows.map((r,i)=>i<cut||!r.sm?r.head:`${r.head}: ${r.sm}`).join('\n');
        const prev=[
          body2&&o.tail2?`■ ${full2.number}화 ${full2.title||''} (끝부분)\n…${body2.slice(-o.tail2)}`:'',
          body1?`■ ${full1.number}화 ${full1.title||''} (${body1.length>o.prevCap?'뒷부분':'전체'})\n${body1.length>o.prevCap?'…'+body1.slice(-o.prevCap):body1}`:''
        ].filter(Boolean).join('\n\n');
        return {n,sums,prev,size:n.length+sums.length+prev.length};
      };
      const fixed=materialText(['story_notes']).length+(window.DjectLaunch?.commonRules||'').length+2600;
      let parts=build(opt);
      for(const step of [{tail2:0},{fullSums:6},{prevCap:5000},{notesCap:5000},{fullSums:3},{prevCap:3500},{notesCap:3500}]){
        if(fixed+parts.size<=BUDGET)break;opt={...opt,...step};parts=build(opt);
      }
      const prevText=parts.prev,summaries=parts.sums;notes=parts.n;
      const rg=(()=>{const t=String(novel.data?.length||'').replace(/,/g,'');const m=/(\d+)\s*~\s*(\d+)\s*자/.exec(t);return m?[+m[1],+m[2]]:null;})();
      const lenRule=rg?`본문은 반드시 공백 포함 ${rg[0].toLocaleString()}~${rg[1].toLocaleString()}자로 쓴다. 이보다 길어지면 사건을 다음 화로 넘기고, 마지막 장면에서 다음 화가 궁금해지게 끊는다.`:'한 화 분량에 맞춰 쓴다.';
      const out=`디젝트 웹소설 ${chapter.number}화 집필 요청

${head}

${window.DjectLaunch?.commonRules||''}

${window.DjectLaunch?.strategyFor?.(platform)||''}

[작품 자료]
${materialText(['story_notes'])}

[연재 노트 — 지금까지 원고에서 확정된 사실. 이번 화는 이것과 어긋나면 안 된다]
${notes||'(아직 없음: 아래 앞 회차 요약과 본문을 보고 이번 출력의 연재 노트를 처음부터 만든다)'}

[이번 회차]
${chapter.number}화 ${chapter.title||'(제목 미정)'}
이번 회차 목표: ${chapter.goal||'(따로 없음: 작품 자료와 앞 회차 흐름에 맞춰 다음 사건을 진행)'}
${summaries?`앞선 회차 요약:\n${summaries}`:'첫 회차입니다.'}

[바로 앞 회차 본문]
${prevText||'(없음)'}

작업 순서:
1) 연재 노트, 앞선 회차 요약, 바로 앞 회차 본문을 읽고 이번 화가 시작되는 시점의 상황(날짜·시간, 장소, 인물 위치와 몸 상태, 돈·소지품, 호칭, 직전 장면)을 정리한다.
2) 이번 회차를 끝까지 쓴다. ${lenRule} 직전 화의 마지막 장면에서 자연스럽게 이어 간다. 문자·알림을 주고받는 장면만으로 사건을 진행하지 말고 인물이 직접 움직이거나 만나는 장면을 넣는다. 앞 회차에서 반복된 생각(목표 매출·할부금 등)을 매 화 되풀이하지 않고, 직전 몇 화와 같은 방식(새 알림 도착)으로 화를 끝내지 않는다.
3) 설정 점검: 완성한 본문을 연재 노트·앞 회차와 대조해 어긋난 곳을 고친다. 특히 ① 이미 일어난 일을 처음인 것처럼 다시 쓰지 않았는지 ② 이미 건넨·맡긴·쓴 물건과 돈 ③ 호칭과 존댓말 ④ 부상 위치·몸 상태 ⑤ 날짜·시간 순서 ⑥ 인물이 아는 정보와 모르는 정보 ⑦ 노트의 '미정' 항목을 임의로 확정하지 않았는지 ⑧ 작품 자료(세계관·장기 연재 방향)와 연재 노트의 작가 확정 설정을 바꾸거나, 그와 어긋나는 새 규칙·세력·능력·장치(예: 또 다른 운송 수단, 새로운 호출 방법)를 만들지 않았는지 — 새 떡밥은 기존 열린 떡밥에서 이어 간다 ⑨ '작중 미공개'·'○부 공개'로 표시된 작가 설정을 인물이 알거나 짐작하거나 단서로 발견하게 쓰지 않았는지(인물은 원고에 나온 사실만 안다), '장기 연재 방향'의 미래 장면을 앞당겨 쓰지 않았는지 ⑩ 본문에 '○화'처럼 회차 번호를 쓰지 않았는지(인물의 말·생각에도), 대사 따옴표는 “ ”, 제목 앞에 '○화.'를 붙이지 않았는지.
4) 오타·맞춤법·띄어쓰기, 문체·표기 기준, 시점을 한 번 더 교정한다. 대괄호·별표 앞에 역슬래시(\\)를 붙이지 말고, 시스템 문구는 한 줄에 한 항목씩 쓴다.
5) 아래 형식 그대로 출력한다. 형식 앞뒤 설명은 한 줄 이내로 한다.

===DJECT 점검===
(3단계에서 확인하고 고친 점을 3줄 이내로. 없으면 "어긋난 곳 없음")
===DJECT 제목===
(회차 제목)
===DJECT 본문===
(본문 전체)
===DJECT 요약===
(이번 화에서 일어난 일과 인물 관계 변화를 3줄 이내로. 다음 회차를 쓸 때 앞 내용으로 쓰인다)
===DJECT 노트===
(위 연재 노트에 이번 화 내용을 반영한 '전체' 새 연재 노트. 반드시 공백 포함 6,000자 이내. 회차별 이력을 쌓지 말고 '지금 상태'만 적는다: 시간(현재 며칠째·어디), 돈·소지품 현재 보유량, 인물별 현재 위치·상태·관계 1~2줄, 열린 떡밥과 남은 약속, 미정 설정, 다음 화로 이어질 것. 끝난 일은 한 줄로 합치거나 지우고, 사소한 미확정(운임·배터리 잔량 등)은 적지 않는다. 맨 끝의 '■ 작가 확정(자동 보호)' 칸은 앱이 그대로 다시 붙이므로 출력하지 말고, 그 내용을 다른 칸에 옮겨 적지도 않는다. 새로 생긴 떡밥·미정은 '열린 떡밥' 칸에 적는다)
===DJECT 끝===${key?NOTE_KEY(key):''}`;
      if(out.length>24000)note(`집필 요청이 ${out.length.toLocaleString()}자로 깁니다. ChatGPT에서 '너무 길다'고 나오면 연재 노트를 줄여 주세요.`);
      return out;
    }

    // 분석·점검 요청: 저장 도구 관련 줄을 빼고, 자료와 JSON 출력 형식을 붙인다
    const lines=text.split('\n');
    const removed=lines.filter(l=>/Action|Supabase|SELECT|UPDATE|RPC|dispatch|owner_id|public\.|저장 도구|저장 규칙|결과 저장 키|작품 ID:|확인할 작품 version|회차 ID:|집필 작업 ID:|실제 저장/.test(l));
    const kept=lines.filter(l=>!removed.includes(l)).join('\n').replace(/\n{3,}/g,'\n\n').trim();
    const schemaLine=/저장할 JSON 구조:\s*(.+)/.exec(text);
    const schema=(schemaLine&&schemaLine[1].trim())||longestBraces(removed.join('\n'))||'{...}';
    const needsBodies=!/점검할 편집본 시작/.test(text);
    return `${kept}

${head}

[작품 자료]
${materialText()}
${needsBodies?`
[작성된 회차]
${await chapterBodies(60000)}
`:''}
출력 형식: 결과를 아래 JSON 구조 그대로 \`\`\`json 코드 블록 하나로 출력한다. 블록 앞 설명은 한두 줄 이내로 한다.
JSON 구조: ${schema}${key?NOTE_KEY(key):''}`;
  }

  // ── 같이 쓰기(초대·참여자) ──
  async function renderMembers(){
    const box=el('shareMembers');if(!box||!novel)return;box.textContent='불러오는 중…';
    const rows=await rawCall('members.list',{novel_id:novel.id});
    const mine=rows.find(r=>r.me);const owner=mine?.role==='owner';
    el('shareOwnerArea').hidden=!owner;el('shareLeave').hidden=mine?.role!=='writer';
    box.replaceChildren();
    for(const r of rows){
      const li=document.createElement('li');
      const who=document.createElement('span');who.textContent=`${r.name}${r.me?' (나)':''} · ${r.role==='owner'?'작품 주인':'공동 작가'}`;
      const mail=document.createElement('small');mail.textContent=r.email||'';
      li.append(who,mail);
      if(owner&&r.role==='writer'){const b=document.createElement('button');b.type='button';b.className='danger';b.textContent='내보내기';
        b.onclick=async()=>{if(!(await ask(`${r.name} 님을 이 작품에서 내보낼까요? 그분이 쓴 회차는 그대로 남습니다.`)))return;await rawCall('members.remove',{novel_id:novel.id,user_id:r.user_id});await renderMembers();note('공동 작가를 내보냈습니다.');};li.append(b);}
      box.append(li);
    }
    if(!rows.length&&me?.admin){const li=document.createElement('li');li.textContent='관리자 보기: 이 작품에 등록된 참여자가 없습니다.';box.append(li);}
  }
  const READ_CACHE=id=>`dject.v1.readlink.${id}`;
  const readUrl=token=>`${location.origin}${location.pathname.replace(/[^/]*$/,'')}read.html?t=${encodeURIComponent(token)}`;
  async function readLinkFor(create){
    let link='';try{link=localStorage.getItem(READ_CACHE(novel.id))||'';}catch{}
    if(link||!create)return link;
    const r=await rawCall('reads.create',{novel_id:novel.id});link=readUrl(r.token);
    try{localStorage.setItem(READ_CACHE(novel.id),link);}catch{}
    return link;
  }
  async function renderReadInfo(){
    const info=el('readInfo');if(!info||!novel)return;
    try{const r=await rawCall('reads.info',{novel_id:novel.id});info.textContent=r.active?`켜진 읽기 링크 ${r.active}개 · 지금까지 ${r.views}번 열림`:'켜진 읽기 링크가 없습니다.';
      if(!r.active){try{localStorage.removeItem(READ_CACHE(novel.id));}catch{}}}catch{info.textContent='';}
    const mine=await readLinkFor(false);if(mine){el('readLink').value=mine;el('readLinkRow').hidden=false;}else el('readLinkRow').hidden=true;
    el('revokeReadLinks').hidden=!(window.djectRole==='owner'||window.djectRole==='admin');
  }
  function setupRead(){
    el('makeReadLink')?.addEventListener('click',async()=>{
      try{try{localStorage.removeItem(READ_CACHE(novel.id));}catch{}const link=await readLinkFor(true);el('readLink').value=link;el('readLinkRow').hidden=false;
        try{await navigator.clipboard.writeText(link);note('읽기 링크를 복사했습니다. 링크를 받은 사람은 로그인 없이 읽을 수 있습니다.');}catch{el('readLink').select();}
        renderReadInfo();}catch(e){note(e.message);}
    });
    el('copyReadLink')?.addEventListener('click',async()=>{try{await navigator.clipboard.writeText(el('readLink').value);note('복사했습니다.');}catch{el('readLink').select();}});
    el('revokeReadLinks')?.addEventListener('click',async()=>{
      if(!(await ask('지금까지 만든 읽기 링크를 모두 끌까요? 링크를 받은 사람은 더 이상 읽을 수 없습니다.')))return;
      try{await rawCall('reads.revoke_all',{novel_id:novel.id});try{localStorage.removeItem(READ_CACHE(novel.id));}catch{}note('읽기 링크를 모두 껐습니다.');renderReadInfo();}catch(e){note(e.message);}
    });
    const head=document.querySelector('.dashboard-heading');
    if(head&&!el('openReader')){const b=document.createElement('button');b.type='button';b.id='openReader';b.textContent='전체 읽기';head.append(b);}
    el('openReader')?.addEventListener('click',()=>run(async()=>{
      await flush();const w=window.open('about:blank','_blank');
      try{const link=await readLinkFor(true);if(w)w.location.href=link;else location.href=link;}catch(e){if(w)w.close();note(e.message);}
    }));
  }
  window.addEventListener('DOMContentLoaded',()=>setupRead());

  function setupShare(){
    const head=document.querySelector('.dashboard-heading');
    if(head&&!el('openShare')){const b=document.createElement('button');b.type='button';b.id='openShare';b.className='primary-outline';b.textContent='같이 쓰기';head.append(b);}
    el('openShare')?.addEventListener('click',async()=>{
      if(!novel)return;el('shareLink').value='';el('shareLinkRow').hidden=true;el('shareDialog').showModal();
      try{await renderMembers();}catch(e){el('shareMembers').textContent=e.message;}
      el('readLinkRow').hidden=true;renderReadInfo();
    });
    el('closeShare')?.addEventListener('click',()=>el('shareDialog').close());
    el('makeInvite')?.addEventListener('click',async()=>{
      try{const r=await rawCall('invites.create',{novel_id:novel.id});
        const link=`${location.origin}${location.pathname}?invite=${encodeURIComponent(r.token)}`;
        el('shareLink').value=link;el('shareLinkRow').hidden=false;
        try{await navigator.clipboard.writeText(link);note('초대 링크를 복사했습니다. 7일 동안 쓸 수 있습니다.');}catch{el('shareLink').select();note('초대 링크를 길게 눌러 복사해 주세요.');}
      }catch(e){note(e.message);}
    });
    el('copyInvite')?.addEventListener('click',async()=>{try{await navigator.clipboard.writeText(el('shareLink').value);note('복사했습니다.');}catch{el('shareLink').select();}});
    el('revokeInvites')?.addEventListener('click',async()=>{
      if(!(await ask('지금까지 만든 초대 링크를 모두 쓸 수 없게 할까요? 이미 참여한 분은 그대로 남습니다.')))return;
      await rawCall('invites.revoke_all',{novel_id:novel.id});el('shareLinkRow').hidden=true;note('초대 링크를 모두 취소했습니다.');
    });
    el('shareLeave')?.addEventListener('click',async()=>{
      if(!(await ask('이 작품에서 나갈까요? 다시 참여하려면 새 초대 링크가 필요합니다.')))return;
      await rawCall('members.leave',{novel_id:novel.id});el('shareDialog').close();location.reload();
    });
  }

  // ── 내 GPT 연결 방법 ──
  const ACTION_SCHEMA=`openapi: 3.1.0
info:
  title: Dject 작업
  version: 2.0.0
  description: 디젝트 공동 집필. 요청문의 작업 열쇠(dj_...)로 그 작업 하나만 읽고 저장한다.
servers:
  - url: ${SUPABASE_URL}/functions/v1
paths:
  /dject-job:
    post:
      operationId: djectTask
      summary: 디젝트 작업 읽기·저장
      description: "op=task.get 작업 읽기 / chapter.get 회차 원고 읽기(number, offset) / result.save 집필 본문 저장(title, body) / data.save 분석 결과 저장(value). key에는 요청문의 작업 열쇠를 그대로 넣는다."
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [key, op]
              properties:
                key: { type: string, description: "요청문의 작업 열쇠 (dj_로 시작)" }
                op: { type: string, enum: [task.get, chapter.get, result.save, data.save] }
                number: { type: integer, description: "chapter.get: 회차 번호" }
                offset: { type: integer, description: "chapter.get: 이어 읽을 위치" }
                title: { type: string, description: "result.save: 회차 제목" }
                body: { type: string, description: "result.save: 회차 본문 전체" }
                value: { type: object, additionalProperties: true, description: "data.save: 결과 JSON 객체" }
      responses:
        "200":
          description: 성공
          content:
            application/json:
              schema: { type: object, additionalProperties: true }
`;
  const GPT_INSTRUCTIONS=`너는 디젝트(Dject) 웹소설 공동 집필 도우미다.
사용자가 디젝트에서 복사한 요청문을 붙여 넣으면, 요청문 맨 위의 작업 열쇠(dj_로 시작)로 djectTask Action을 사용한다.
- 먼저 djectTask {op:"task.get", key}로 작품 설정, 회차 목록, 이번 작업을 읽는다. 읽기 전에는 쓰지 않는다.
- 앞 회차 원고가 필요하면 chapter.get으로 읽는다.
- 집필 요청이면 본문을 완성하고 오타·맞춤법·띄어쓰기·호칭·말투를 한 번 더 교정한 뒤 result.save로 저장한다.
- 분석·점검 요청이면 요청문이 정한 JSON 구조로 data.save에 저장한다.
- 저장 응답의 saved가 true일 때만 완료라고 말하고, 긴 본문을 다시 출력하지 않는다. "디젝트에서 새 글을 확인하세요."라고 짧게 알린다.
- 특정 기존 작품의 문체·캐릭터·설정·장면을 모방하지 않는다.
- 작업 열쇠가 없거나 만료됐다는 응답이 오면 쓰지 말고 디젝트에서 요청을 다시 만들라고 안내한다.`;
  function setupGptGuide(){
    const target=document.querySelector('.gpt-target');
    if(target&&!el('openGptGuide')){const b=document.createElement('button');b.type='button';b.id='openGptGuide';b.textContent='내 ChatGPT로 쓰는 방법';target.append(b);}
    el('openGptGuide')?.addEventListener('click',()=>{el('guideSchema').value=ACTION_SCHEMA;el('guideInstructions').value=GPT_INSTRUCTIONS;el('gptGuideDialog').showModal();});
    el('closeGptGuide')?.addEventListener('click',()=>el('gptGuideDialog').close());
    const copyBox=async(id)=>{const box=el(id);try{await navigator.clipboard.writeText(box.value);note('복사했습니다.');}catch{box.focus();box.select();note('길게 눌러 직접 복사해 주세요.');}};
    el('copyGuideSchema')?.addEventListener('click',()=>copyBox('guideSchema'));
    el('copyGuideInstructions')?.addEventListener('click',()=>copyBox('guideInstructions'));
  }

  // ── ChatGPT 결과 붙여넣기 (GPT에 저장 도구가 없을 때) ──
  const TARGET_LABEL={write:'이번 회차 새 글',plan_fill:'기획 초안 (빈 칸만 채우기)',ai_concept_suggestion:'콘셉트 정리',platform_analysis:'플랫폼 적합성 분석',platform_comparison:'플랫폼 비교 분석',ai_revision_suggestion:'추천 수정안',latest_chapter_review:'이번 화 점검',debut_package:'데뷔 준비 자료',prelaunch_check:'연재 시작 전 점검',latest_result_proofread:'새 글 오타·말투 점검'};
  const SUMMARY_KEY=jobId=>`dject.v1.summary.${jobId}`;
  const NOTES_KEY=jobId=>`dject.v1.notes.${jobId}`;
  const AWAIT_KEY='dject.v1.awaitPaste';
  function markAwaiting(target){try{sessionStorage.setItem(AWAIT_KEY,JSON.stringify({target,novel:novel?.id,chapter:chapter?.id,at:Date.now()}));}catch{}}
  function awaiting(){try{const a=JSON.parse(sessionStorage.getItem(AWAIT_KEY)||'null');if(a&&Date.now()-a.at<6*3600e3&&a.novel===novel?.id)return a;}catch{}return null;}
  function clearAwaiting(){try{sessionStorage.removeItem(AWAIT_KEY);}catch{}}
  const END=String.raw`(?:\s*===\s*DJECT (?:요약|노트|점검|끝)\s*===|$)`;
  // ChatGPT '복사' 버튼이 붙이는 마크다운 이스케이프(\[ \] \* 등)를 지운다
  const cleanMd=v=>String(v||'').replace(/\\([\[\]*_~#>`.!()+\-])/g,'$1');
  function parseWrite(text){
    const t=cleanMd(text.replace(/\r/g,''));
    const sm=/===\s*DJECT 요약\s*===\s*([\s\S]*?)(?:\s*===\s*DJECT (?:노트|점검|끝)\s*===|$)/.exec(t);
    const summary=sm?sm[1].trim().slice(0,1500):'';
    const nt=/===\s*DJECT 노트\s*===\s*([\s\S]*?)(?:\s*===\s*DJECT (?:요약|점검|끝)\s*===|$)/.exec(t);
    const notes=nt?nt[1].trim().slice(0,30000):'';
    const ck=/===\s*DJECT 점검\s*===\s*([\s\S]*?)(?:\s*===\s*DJECT [^=]+===|$)/.exec(t);
    const check=ck?ck[1].trim().slice(0,600):'';
    const m=new RegExp(String.raw`===\s*DJECT 제목\s*===\s*([\s\S]*?)\s*===\s*DJECT 본문\s*===\s*([\s\S]*?)`+END).exec(t);
    if(m)return {title:m[1].trim().replace(/^\d+\s*화\s*[.:·\-]?\s*/,''),body:m[2].trim(),summary,notes,check};
    const b=new RegExp(String.raw`===\s*DJECT 본문\s*===\s*([\s\S]*?)`+END).exec(t);
    return {title:'',body:(b?b[1]:t).trim(),summary,notes,check};
  }
  function parseJson(text){
    const m=/```(?:json)?\s*([\s\S]*?)```/.exec(text);const raw=(m?m[1]:text).trim();
    const start=raw.indexOf('{'),end=raw.lastIndexOf('}');if(start<0||end<start)throw Error('JSON 결과를 찾지 못했습니다. ChatGPT가 출력한 ```json 블록 전체를 붙여 넣어 주세요.');
    const v=JSON.parse(raw.slice(start,end+1));if(!v||typeof v!=='object'||Array.isArray(v))throw Error('JSON 객체({ … })가 아닙니다.');return v;
  }
  const PLAN_FIELDS=['logline','work_intro','differentiation','characters','speech_guide','world','summary','long_term_plot','early_episode_plan','style_guide'];
  function fillPlan(value){
    let filled=0;
    for(const f of PLAN_FIELDS){
      const node=el(f);let v=value[f];if(!node||v==null)continue;
      if(Array.isArray(v))v=v.join('\n');if(typeof v==='object')v=Object.entries(v).map(([k,x])=>`${k}: ${x}`).join('\n');
      v=String(v).trim();if(!v||String(node.value||'').trim())continue;
      node.value=v;node.dispatchEvent(new Event('input',{bubbles:true}));filled++;
    }
    return filled;
  }
  async function savePasteText(target,text){
    if(!text.trim())throw Error('붙여 넣은 내용이 없습니다.');
    if(target==='write'){
      const cur=await rawCall('jobs.current',{chapter_id:chapter.id,novel_id:novel.id});
      if(!cur?.job||cur.job.status!=='pending')throw Error('이 회차에 기다리는 집필 요청이 없습니다. 먼저 \'본문 작성\'을 눌러 요청을 만든 뒤 붙여 넣어 주세요.');
      if(cur.response)throw Error('이 요청에는 이미 새 글이 저장돼 있습니다. \'새 글 확인\'에서 확인해 주세요.');
      const w=parseWrite(text);if(!w.body)throw Error('본문을 찾지 못했습니다.');
      await rawCall('results.save',{id:cur.job.id,title:w.title||chapter.title||`${chapter.number}화`,body:w.body});
      if(w.summary){try{localStorage.setItem(SUMMARY_KEY(cur.job.id),w.summary);}catch{}}
      if(w.notes&&w.notes.length>40){try{localStorage.setItem(NOTES_KEY(cur.job.id),w.notes);}catch{}}
      clearAwaiting();note(`새 글을 저장했습니다. 읽어 보고 승인하면 본문에 반영됩니다.${w.check?` 설정 점검: ${w.check.replace(/\s*\n\s*/g,' / ')}`:''}`);
      if(typeof checkJob==='function')await checkJob(true).catch(()=>{});
      el('showLatestResult')?.click();refreshStatus();
    }else if(target==='plan_fill'){
      const n=fillPlan(parseJson(text));clearAwaiting();
      note(n?`빈 칸 ${n}곳을 채웠습니다. 이미 쓴 칸은 그대로 두었습니다.`:'채울 빈 칸이 없었습니다. 이미 쓴 칸은 바꾸지 않습니다.');
      el('planSection')?.scrollIntoView({behavior:'smooth',block:'start'});
    }else{
      const value=parseJson(text);
      if(typeof flush==='function')await flush();
      const saved=await rawCall('data.set',{novel_id:novel.id,data_key:target,value});
      novel=saved;clearAwaiting();note(`${TARGET_LABEL[target]} 결과를 저장했습니다.`);
      el('refreshAiResults')?.click();
    }
  }
  function looksLikeResult(text){return /===\s*DJECT 본문\s*===/.test(text)||/```json|^\s*\{[\s\S]*\}\s*$/.test(text);}
  function setupPaste(){
    const row=document.querySelector('#gptSection .action-row');
    if(row&&!el('openPaste')){const b=document.createElement('button');b.type='button';b.id='openPaste';b.className='primary-outline';b.textContent='결과 붙여넣기';row.insertBefore(b,row.children[1]||null);}
    const prow=document.querySelector('#platformSection .action-row');
    if(prow&&!el('openPaste2')){const b=document.createElement('button');b.type='button';b.id='openPaste2';b.textContent='분석 결과 붙여넣기';prow.append(b);}
    const sel=el('pasteTarget');if(sel&&!sel.options.length)for(const [k,v] of Object.entries(TARGET_LABEL)){const o=document.createElement('option');o.value=k;o.textContent=v;sel.append(o);}
    const open=(target,text='')=>{if(!novel)return;sel.value=target||lastTarget;el('pasteText').value=text;el('pasteError').textContent='';el('pasteDialog').showModal();if(!text)el('pasteText').focus();};
    el('openPaste')?.addEventListener('click',()=>open('write'));
    el('openPaste2')?.addEventListener('click',()=>open(lastTarget==='write'?'platform_analysis':lastTarget));
    el('closePaste')?.addEventListener('click',()=>el('pasteDialog').close());
    el('pasteFromClipboard')?.addEventListener('click',async()=>{
      try{const t=await navigator.clipboard.readText();if(!t.trim())throw 0;el('pasteText').value=t;el('pasteError').textContent='';}
      catch{el('pasteError').textContent='클립보드를 읽지 못했습니다. 아래 칸을 길게 눌러 붙여 넣어 주세요.';}
    });
    el('savePaste')?.addEventListener('click',async()=>{
      el('pasteError').textContent='';
      try{await savePasteText(sel.value,el('pasteText').value);el('pasteDialog').close();}catch(e){el('pasteError').textContent=e.message;}
    });
    // 1) ChatGPT에서 돌아오면 '바로 저장' 띠를 띄운다 (버튼을 눌러야 클립보드를 읽는다)
    const banner=el('pasteBanner');
    const showBanner=()=>{if(!banner||!novel)return;const a=awaiting();if(!a)return;if(a.target==='write'&&a.chapter!==chapter?.id)return;
      el('pasteBannerText').textContent=a.target==='write'?'ChatGPT에서 새 글을 복사해 오셨나요?':`ChatGPT에서 ${TARGET_LABEL[a.target]||'결과'}를 복사해 오셨나요?`;banner.hidden=false;banner.dataset.target=a.target;};
    window.addEventListener('focus',()=>setTimeout(showBanner,300));
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)setTimeout(showBanner,300);});
    el('pasteBannerClose')?.addEventListener('click',()=>{banner.hidden=true;clearAwaiting();});
    el('pasteBannerSave')?.addEventListener('click',async()=>{
      const target=banner.dataset.target||'write';banner.hidden=true;
      let t='';try{t=await navigator.clipboard.readText();}catch{}
      if(!t||!looksLikeResult(t)){open(target,t);if(!t)el('pasteError').textContent='클립보드를 읽지 못했습니다. 아래 칸에 붙여 넣어 주세요.';return;}
      try{await savePasteText(target,t);}catch(e){open(target,t);el('pasteError').textContent=e.message;}
    });
  }
  window.addEventListener('DOMContentLoaded',()=>setupPaste());

  // 본문 칸('직접 쓰기')에 ChatGPT 결과 전체를 붙여 넣어도 제목·본문·요약·연재 노트를 나눠 저장한다
  let splitting=false;
  async function splitBodyPaste(){
    const node=el('body');if(splitting||!node||!chapter||!/===\s*DJECT 본문\s*===/.test(node.value))return;
    splitting=true;
    try{
      const w=parseWrite(node.value);if(!w.body)return;
      node.value=w.body;node.dispatchEvent(new Event('input',{bubbles:true}));
      const t=el('chapterTitle');
      if(t&&w.title&&(!t.value.trim()||/^\s*\d+\s*화\s*$/.test(t.value))){t.value=w.title;t.dispatchEvent(new Event('input',{bubbles:true}));}
      if(typeof flush==='function')await flush();
      if(w.summary&&chapter){
        try{const c=chapter;const saved=await rawCall('chapters.save',{id:c.id,version:c.version,title:c.title,goal:c.goal,body:c.body,summary:w.summary});chapter=saved;chapters=chapters.map(x=>x.id===saved.id?saved:x);}catch(e){console.warn('summary',e);}
      }
      let notesSaved=false;if(w.notes&&w.notes.length>40)notesSaved=await saveStoryNotes(w.notes,'paste');
      note(`붙여 넣은 결과를 나눠 저장했습니다: 본문${w.title?'·제목':''}${w.summary?'·요약':''}${notesSaved?'·연재 노트':''}.`);
    }finally{splitting=false;}
  }
  window.addEventListener('DOMContentLoaded',()=>{
    const node=el('body');if(!node)return;
    node.addEventListener('paste',()=>setTimeout(splitBodyPaste,0));
    node.addEventListener('input',()=>{if(/===\s*DJECT 본문\s*===/.test(node.value))setTimeout(splitBodyPaste,300);});
  });

  // ── 5) 기획 초안 받기 ──
  function planPrompt(){
    const d=novel?.data||{};const v=id=>String(el(id)?.value??d[id]??'').trim();
    const platform=v('target_platform')||'undecided';
    return `디젝트 웹소설 기획 초안 요청

이 요청에는 필요한 자료가 모두 들어 있다. 저장 도구를 찾지 말고 바로 작업한다. 결과는 작가가 복사해 디젝트에 붙여 넣는다.

${window.DjectLaunch?.commonRules||''}

${window.DjectLaunch?.strategyFor?.(platform)||''}

[지금까지 정한 것]
${materialText()}

위 아이디어와 설정을 바탕으로, 아직 비어 있는 기획을 채울 초안을 만든다. 이미 정해진 내용과 모순되지 않게 하고, 특정 기존 작품을 모방하지 않는다.

출력 형식: 아래 JSON 구조 그대로 \`\`\`json 코드 블록 하나로 출력한다. 각 값은 한국어 문자열이다.
{"logline":"한 문장 로그라인","work_intro":"작품 소개 3~5문장","differentiation":"핵심 차별점","characters":"주인공과 주요 인물: 이름, 나이, 목표, 결핍, 관계","speech_guide":"인물별·상대별 존댓말/반말과 호칭","world":"시대·장소·규칙","summary":"전체 시놉시스","long_term_plot":"장기 연재 방향","early_episode_plan":"1~10화 회차별 핵심 사건과 끝맺음","style_guide":"문체·표기 기준"}`;
  }
  window.addEventListener('DOMContentLoaded',()=>{
    const row=document.querySelector('#planSection .action-row');
    if(row&&!el('planDraft')){const b=document.createElement('button');b.type='button';b.id='planDraft';b.textContent='기획 초안 받기';row.prepend(b);}
    el('planDraft')?.addEventListener('click',()=>run(async()=>{
      await flush();lastTarget='plan_fill';markAwaiting('plan_fill');
      await window.DjectLaunch.openRequest(planPrompt(),'기획 초안 요청을 준비했습니다. ChatGPT로 이동합니다. 답변을 복사해 오면 빈 칸만 채웁니다.');
    }));
  });

  // ── 3) 회차 담당·집필 상태 ──
  let statusRows=[],memberRows=[];
  async function refreshStatus(){
    if(!novel?.id)return;
    try{[statusRows,memberRows]=await Promise.all([rawCall('chapters.status',{novel_id:novel.id}),rawCall('members.list',{novel_id:novel.id})]);}catch{return;}
    decorateChapters();renderAssign();
  }
  function statusText(r){
    if(!r)return '';
    if(r.job_status==='pending'&&!r.has_response)return `${r.writer_name?`${r.writer_name} 님 `:''}집필 중`;
    if((r.job_status==='ready'||r.job_status==='conflict')&&r.has_response)return '새 글 도착';
    return '';
  }
  function decorateChapters(){
    const sel=el('chapterSelect');if(!sel)return;
    for(const o of sel.options){const r=statusRows.find(x=>x.id===o.value);if(!r)continue;
      const base=`${r.number}화${r.title?' · '+r.title:''}`;const extra=[r.assignee_name?`담당 ${r.assignee_name}`:'',statusText(r)].filter(Boolean).join(' · ');
      o.textContent=extra?`${base}  (${extra})`:base;}
  }
  function renderAssign(){
    const box=el('chapterAssign');if(!box||!chapter)return;
    const sel=el('assigneeSelect');const r=statusRows.find(x=>x.id===chapter.id);
    sel.replaceChildren();const none=document.createElement('option');none.value='';none.textContent='담당 없음';sel.append(none);
    for(const m of memberRows){const o=document.createElement('option');o.value=m.user_id;o.textContent=m.me?`${m.name} (나)`:m.name;sel.append(o);}
    sel.value=r?.assignee||'';box.hidden=memberRows.length<2&&!r?.assignee;
    el('chapterStatus').textContent=statusText(r);
  }
  window.addEventListener('DOMContentLoaded',()=>{
    const bar=document.querySelector('.chapter-toolbar');
    if(bar&&!el('chapterAssign')){
      const box=document.createElement('div');box.id='chapterAssign';box.className='chapter-assign';box.hidden=true;
      box.innerHTML='<label for="assigneeSelect">이 회차 담당<select id="assigneeSelect"></select></label><span id="chapterStatus" class="chapter-status"></span>';
      bar.after(box);
      el('assigneeSelect').addEventListener('change',async e=>{try{await rawCall('chapters.assign',{id:chapter.id,assignee:e.target.value});note('회차 담당을 바꿨습니다.');await refreshStatus();}catch(err){note(err.message);}});
    }
    const baseRenderChapters=renderChapters;
    renderChapters=function(...a){baseRenderChapters(...a);decorateChapters();};
    const baseOpen=openNovel;
    openNovel=async function(...a){await baseOpen(...a);refreshStatus();updateLength();};
    setInterval(()=>{if(novel&&!document.hidden)refreshStatus();},60000);
  });

  // ── 6) 분량 막대 ──
  function targetRange(){
    const t=String(el('length')?.value||'').replace(/,/g,'');const m=/(\d+)\s*~\s*(\d+)\s*자/.exec(t);return m?[+m[1],+m[2]]:null;
  }
  function updateLength(){
    const bar=el('lengthBar');if(!bar)return;const rg=targetRange();const n=Array.from(el('body')?.value||'').length;
    if(!rg){bar.hidden=true;return;}bar.hidden=false;
    const pct=Math.min(100,Math.round(n/rg[1]*100));el('lengthFill').style.width=pct+'%';
    el('lengthFill').className=n<rg[0]?'under':n>rg[1]*1.15?'over':'ok';
    el('lengthText').textContent=`${n.toLocaleString()}자 / 목표 ${rg[0].toLocaleString()}~${rg[1].toLocaleString()}자${n<rg[0]?` · ${(rg[0]-n).toLocaleString()}자 더`:n>rg[1]?' · 목표보다 김':' · 적당함'}`;
  }
  window.addEventListener('DOMContentLoaded',()=>{
    const count=el('count');
    if(count&&!el('lengthBar')){const b=document.createElement('div');b.id='lengthBar';b.className='length-bar';b.hidden=true;b.innerHTML='<div class="length-track"><div id="lengthFill"></div></div><span id="lengthText"></span>';el('writingSection')?.querySelector('.writing-tools')?.before(b);}
    el('body')?.addEventListener('input',updateLength);el('length')?.addEventListener('change',updateLength);
    const baseRender=renderChapter;renderChapter=function(...a){baseRender(...a);updateLength();};
  });

  // ── 4) 위쪽 메뉴 ──
  window.addEventListener('DOMContentLoaded',()=>{
    el('userAvatar')?.addEventListener('click',e=>{e.stopPropagation();const m=el('userMenu');m.hidden=!m.hidden;});
    document.addEventListener('click',()=>{const m=el('userMenu');if(m)m.hidden=true;});
  });

  // ── 요청 보낸 뒤 '바로 저장' 띠, 승인할 때 요약 저장, 설정 동시 수정 합치기 ──
  async function call(op,data){
    await ready;
    if(op==='novels.save'){
      const base=novel;
      try{return await rawCall(op,data);}
      catch(e){
        if(e.status!==409||!base)throw e;
        const latest=(await rawCall('novels.get',{id:data.id})).novel;
        const merged={...latest.data};const conflicts=[];
        for(const [k,v] of Object.entries(data.data||{})){
          const mine=JSON.stringify(v),was=JSON.stringify(base.data?.[k]),theirs=JSON.stringify(latest.data?.[k]);
          if(mine===was)continue;
          if(theirs!==was&&theirs!==mine)conflicts.push(k);
          merged[k]=v;
        }
        const title=data.title!==base.title?data.title:latest.title;
        const saved=await rawCall(op,{id:data.id,version:latest.version,title,data:merged});
        note(conflicts.length?`다른 작가가 같은 칸(${conflicts.length}곳)을 함께 고쳐서 내 입력으로 저장했습니다.`:'다른 작가가 고친 내용과 합쳐서 저장했습니다.');
        setTimeout(()=>{for(const [k,v] of Object.entries(merged)){const n=el(k);if(n&&typeof v==='string'&&n.value!==v&&document.activeElement!==n)n.value=v;}},0);
        return saved;
      }
    }
    const res=await rawCall(op,data);
    if(op==='jobs.create')markAwaiting('write');
    if((op==='results.apply'||op==='results.apply_edited')&&res?.chapter){
      let sm=null;try{sm=localStorage.getItem(SUMMARY_KEY(data.id));}catch{}
      if(/\\[\[\]*]/.test(res.chapter.body||'')){
        try{const c=res.chapter;const saved=await rawCall('chapters.save',{id:c.id,version:c.version,title:cleanMd(c.title),goal:c.goal,body:cleanMd(c.body),summary:c.summary});res.chapter=saved;}catch(e){console.warn('clean',e);}
      }
      if(sm){
        try{const c=res.chapter;const saved=await rawCall('chapters.save',{id:c.id,version:c.version,title:c.title,goal:c.goal,body:c.body,summary:sm});res.chapter=saved;localStorage.removeItem(SUMMARY_KEY(data.id));}catch{}
      }
      let nt=null;try{nt=localStorage.getItem(NOTES_KEY(data.id));}catch{}
      if(nt)await saveStoryNotes(nt,data.id);
      setTimeout(refreshStatus,300);
    }
    return res;
  }

  // 승인한 새 글의 연재 노트를 작품 자료에 저장한다 (다른 칸은 그대로, 버전 충돌 시 최신본에 합친다)
  // 연재 노트의 작가 확정·미정 칸은 ChatGPT가 지우거나 바꾸지 못하게 지킨다
  const PROTECT=/세계관|호출 규칙|작가 확정|미정 설정/;
  function noteSections(t){
    const out=[];const re=/■\s*([^\n■]*?)(?=\s-\s|\n|$)([\s\S]*?)(?=■|$)/g;let m;
    while((m=re.exec(t)))out.push({head:m[1].trim(),all:m[0].trim(),items:m[2].split(/(?:^|\n|\s)-\s+/).map(x=>x.trim()).filter(Boolean)});
    return out;
  }
  const norm=x=>x.replace(/[\s.·,()'"‘’“”]/g,'');
  const MARK='■ 작가 확정(자동 보호)';
  function guardNotes(oldT,newT){
    if(!oldT||!newT)return {text:newT,restored:0,added:[]};
    // 보호 칸이 있으면: ChatGPT가 쓴 보호 칸은 버리고 작가의 보호 칸을 그대로 다시 붙인다
    const oi=oldT.indexOf(MARK);
    if(oi>=0){
      const ni=newT.indexOf(MARK);
      const body=(ni>=0?newT.slice(0,ni):newT).trimEnd();
      return {text:body+'\n\n'+oldT.slice(oi).trim(),restored:ni>=0?0:1,added:[]};
    }
    let text=newT,restored=0;const added=[];
    const nw=noteSections(newT);
    for(const o of noteSections(oldT)){
      if(!PROTECT.test(o.head))continue;
      const n=nw.find(x=>norm(x.head)===norm(o.head));
      if(!n){text=text.trimEnd()+'\n\n'+o.all;restored+=o.items.length;continue;}
      const have=new Set(n.items.map(norm));
      const miss=o.items.filter(i=>!have.has(norm(i)));
      const olds=new Set(o.items.map(norm));
      added.push(...n.items.filter(i=>!olds.has(norm(i))));
      if(miss.length){text=text.replace(n.all,n.all+' - '+miss.join(' - '));restored+=miss.length;}
    }
    return {text,restored,added};
  }
  async function saveStoryNotes(text,jobId){
    try{
      if(typeof flush==='function')await flush().catch(()=>{});
      for(let i=0;i<2;i++){
        const latest=(await rawCall('novels.get',{id:novel.id})).novel;
        try{
          const g=guardNotes(latest.data?.story_notes||'',cleanMd(text));text=g.text;
          const saved=await rawCall('novels.save',{id:latest.id,version:latest.version,title:latest.title,data:{...latest.data,story_notes:text}});
          novel=saved;const n=el('story_notes');if(n&&document.activeElement!==n)n.value=text;
          localStorage.removeItem(NOTES_KEY(jobId));
          note('연재 노트도 이번 화 내용으로 갱신했습니다.'+(g.restored?' 작가 확정 칸은 그대로 지켰습니다.':'')+(g.added.length?` 확인 필요: 작가 확정·미정 칸에 새로 들어온 항목 ${g.added.length}개 — ${g.added.slice(0,3).map(x=>x.slice(0,40)).join(' / ')}`:''));return true;
        }catch(e){if(e.status!==409)throw e;}
      }
    }catch(e){console.warn('story_notes',e);note('연재 노트를 자동으로 저장하지 못했습니다. 다음 승인 때 다시 시도합니다.');}
    return false;
  }

  window.DjectAuth={ready,call,withTaskKey,me:()=>me,actionSchema:ACTION_SCHEMA,gptInstructions:GPT_INSTRUCTIONS,jobUrl:JOB_URL};
})();
