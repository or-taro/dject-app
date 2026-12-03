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
  const FIELDS=[['target_platform','목표 플랫폼'],['debut_goal','도전 방식'],['genre','주 장르'],['secondary_genres','보조 장르'],['project_status','작품 상태'],['idea','아이디어'],['logline','한 줄 로그라인'],['work_intro','작품 소개'],['differentiation','핵심 차별점'],['characters','등장인물'],['speech_guide','인물별 말투·호칭'],['world','세계관·배경'],['summary','전체 시놉시스·현재 줄거리'],['long_term_plot','장기 연재 방향'],['early_episode_plan','초반 회차 구성'],['mood','분위기'],['pov','시점'],['pace','전개 속도'],['length','한 화 분량'],['style_guide','문체·표기 기준'],['extra','추가 요청']];
  const VALUE_LABEL={kakao:'카카오페이지',naver:'네이버',undecided:'미정',debut:'정식 데뷔',serial:'자유연재',contest:'공모전',planning:'기획 중',writing:'집필 중',preparing:'연재·투고 준비'};
  function materialText(){
    const d=novel?.data||{};const out=[`작품 제목: ${novel.title}`];
    for(const [k,label] of FIELDS){const v=String(d[k]??'').trim();if(v)out.push(`${label}: ${VALUE_LABEL[v]||v}`);}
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
    let key='';
    try{key=(await rawCall('keys.issue',issue)).key||'';}catch{}
    const platform=novel.data?.target_platform||'undecided';
    const head='이 요청에는 필요한 자료가 모두 들어 있다. 디젝트·Supabase 같은 저장 도구나 외부 연결을 찾지 말고, 연결이 없다는 이유로 멈추지 말고 바로 작업한다. 저장은 작가가 결과를 복사해 디젝트에 직접 붙여 넣는다.';

    if(kind==='write'){
      let prev='';
      const p=(chapters||[]).find(c=>c.number===chapter.number-1);
      if(p){try{const pc=await rawCall('chapters.get',{id:p.id});if(pc.body)prev=pc.body.slice(-4000);}catch{}}
      const summaries=(chapters||[]).filter(c=>c.number<chapter.number).map(c=>`${c.number}화 ${c.title||''}`).join(', ');
      return `디젝트 웹소설 ${chapter.number}화 집필 요청

${head}

${window.DjectLaunch?.commonRules||''}

${window.DjectLaunch?.strategyFor?.(platform)||''}

[작품 자료]
${materialText()}

[이번 회차]
${chapter.number}화 ${chapter.title||'(제목 미정)'}
이번 회차 목표: ${chapter.goal||'(따로 없음: 작품 자료와 앞 회차 흐름에 맞춰 다음 사건을 진행)'}
${summaries?`앞선 회차: ${summaries}`:'첫 회차입니다.'}

[앞 회차 끝부분]
${prev||'(없음)'}

작업 순서:
1) 작품 자료와 앞 회차 흐름을 확인한다.
2) 이번 회차를 한 화 분량에 맞춰 끝까지 쓴다.
3) 오타·맞춤법·띄어쓰기, 문체·표기 기준, 인물별 말투·호칭, 시점을 한 번 더 교정한다.
4) 아래 형식 그대로 출력한다. 형식 앞뒤 설명은 한 줄 이내로 한다.

===DJECT 제목===
(회차 제목)
===DJECT 본문===
(본문 전체)
===DJECT 끝===${key?NOTE_KEY(key):''}`;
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
  function setupShare(){
    const head=document.querySelector('.dashboard-heading');
    if(head&&!el('openShare')){const b=document.createElement('button');b.type='button';b.id='openShare';b.className='primary-outline';b.textContent='같이 쓰기';head.append(b);}
    el('openShare')?.addEventListener('click',async()=>{
      if(!novel)return;el('shareLink').value='';el('shareLinkRow').hidden=true;el('shareDialog').showModal();
      try{await renderMembers();}catch(e){el('shareMembers').textContent=e.message;}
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
  const TARGET_LABEL={write:'이번 회차 새 글',ai_concept_suggestion:'콘셉트 정리',platform_analysis:'플랫폼 적합성 분석',platform_comparison:'플랫폼 비교 분석',ai_revision_suggestion:'추천 수정안',latest_chapter_review:'이번 화 점검',debut_package:'데뷔 준비 자료',prelaunch_check:'연재 시작 전 점검',latest_result_proofread:'새 글 오타·말투 점검'};
  function parseWrite(text){
    const t=text.replace(/\r/g,'');
    const m=/===\s*DJECT 제목\s*===\s*\n([\s\S]*?)\n\s*===\s*DJECT 본문\s*===\s*\n([\s\S]*?)(?:\n\s*===\s*DJECT 끝\s*===|$)/.exec(t);
    if(m)return {title:m[1].trim(),body:m[2].trim()};
    const b=/===\s*DJECT 본문\s*===\s*\n([\s\S]*?)(?:\n\s*===\s*DJECT 끝\s*===|$)/.exec(t);
    return {title:'',body:(b?b[1]:t).trim()};
  }
  function parseJson(text){
    const m=/```(?:json)?\s*([\s\S]*?)```/.exec(text);const raw=(m?m[1]:text).trim();
    const start=raw.indexOf('{'),end=raw.lastIndexOf('}');if(start<0||end<start)throw Error('JSON 결과를 찾지 못했습니다. ChatGPT가 출력한 ```json 블록 전체를 붙여 넣어 주세요.');
    const v=JSON.parse(raw.slice(start,end+1));if(!v||typeof v!=='object'||Array.isArray(v))throw Error('JSON 객체({ … })가 아닙니다.');return v;
  }
  function setupPaste(){
    const row=document.querySelector('#gptSection .action-row');
    if(row&&!el('openPaste')){const b=document.createElement('button');b.type='button';b.id='openPaste';b.textContent='결과 붙여넣기';row.append(b);}
    const prow=document.querySelector('#platformSection .action-row');
    if(prow&&!el('openPaste2')){const b=document.createElement('button');b.type='button';b.id='openPaste2';b.textContent='분석 결과 붙여넣기';prow.append(b);}
    const sel=el('pasteTarget');if(sel&&!sel.options.length)for(const [k,v] of Object.entries(TARGET_LABEL)){const o=document.createElement('option');o.value=k;o.textContent=v;sel.append(o);}
    const open=target=>{if(!novel)return;sel.value=target||lastTarget;el('pasteText').value='';el('pasteError').textContent='';el('pasteDialog').showModal();el('pasteText').focus();};
    el('openPaste')?.addEventListener('click',()=>open('write'));
    el('openPaste2')?.addEventListener('click',()=>open(lastTarget==='write'?'platform_analysis':lastTarget));
    el('closePaste')?.addEventListener('click',()=>el('pasteDialog').close());
    el('savePaste')?.addEventListener('click',async()=>{
      const text=el('pasteText').value;const target=sel.value;el('pasteError').textContent='';
      if(!text.trim()){el('pasteError').textContent='붙여 넣은 내용이 없습니다.';return;}
      try{
        if(target==='write'){
          const cur=await rawCall('jobs.current',{chapter_id:chapter.id,novel_id:novel.id});
          if(!cur?.job||cur.job.status!=='pending')throw Error('이 회차에 기다리는 집필 요청이 없습니다. 먼저 \'본문 작성\'을 눌러 요청을 만든 뒤 붙여 넣어 주세요.');
          if(cur.response)throw Error('이 요청에는 이미 새 글이 저장돼 있습니다. \'새 글 확인\'에서 확인해 주세요.');
          const w=parseWrite(text);if(!w.body)throw Error('본문을 찾지 못했습니다.');
          await rawCall('results.save',{id:cur.job.id,title:w.title||chapter.title||`${chapter.number}화`,body:w.body});
          el('pasteDialog').close();note('새 글을 저장했습니다. 읽어 보고 승인하면 본문에 반영됩니다.');
          if(typeof checkJob==='function')await checkJob(true).catch(()=>{});
          el('showLatestResult')?.click();
        }else{
          const value=parseJson(text);
          if(typeof flush==='function')await flush();
          const saved=await rawCall('data.set',{novel_id:novel.id,data_key:target,value});
          novel=saved;el('pasteDialog').close();note(`${TARGET_LABEL[target]} 결과를 저장했습니다.`);
          el('refreshAiResults')?.click();
        }
      }catch(e){el('pasteError').textContent=e.message;}
    });
  }
  window.addEventListener('DOMContentLoaded',()=>setupPaste());

  window.DjectAuth={ready,call:async(op,data)=>{await ready;return rawCall(op,data);},withTaskKey,me:()=>me,actionSchema:ACTION_SCHEMA,gptInstructions:GPT_INSTRUCTIONS,jobUrl:JOB_URL};
})();
