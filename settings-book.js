// 설정집 내려받기: 현재 작품의 모든 설정을 txt 한 파일로 만든다 (저장 데이터는 바꾸지 않음)
(function(){
  const el=id=>document.getElementById(id);
  const LABELS=[
    ['logline','로그라인'],['work_intro','작품 소개'],['idea','아이디어'],['differentiation','차별점'],
    ['target_platform','목표 플랫폼'],['debut_goal','도전 방식'],['project_status','작품 상태'],
    ['genre','주 장르'],['secondary_genres','보조 장르'],['pov','시점'],['mood','분위기'],['pace','전개 속도'],['length','회차 분량'],
    ['characters','등장인물'],['world','세계관'],['summary','줄거리'],['long_term_plot','장기 연재 방향'],['early_episode_plan','초반 회차 계획'],
    ['story_notes','연재 노트'],['speech_guide','말투 기준'],['style_guide','문체·표기 기준'],['extra','추가 요청']
  ];
  // AI 결과·분석 자료는 설정이 아니므로 뺀다
  const SKIP=new Set(['ai_concept_suggestion','platform_analysis','platform_comparison','ai_revision_suggestion','latest_chapter_review','debut_package','prelaunch_check','latest_result_proofread']);
  const SHORT=new Set(['target_platform','debut_goal','project_status','genre','secondary_genres','pov','mood','pace','length']);
  function show(key,v){
    if(v==null)return '';
    if(typeof v==='string'){
      const s=el(key);
      if(s&&s.tagName==='SELECT'){const o=[...s.options].find(x=>(x.value||x.text)===v);if(o)return o.text;}
      return v.trim();
    }
    if(Array.isArray(v)&&v.every(x=>typeof x!=='object'))return v.join(', ');
    return JSON.stringify(v,null,2);
  }
  function build(n,chs){
    const d=n.data||{};const out=[];const line='='.repeat(40);
    const today=new Date().toLocaleString('ko-KR',{timeZone:'Asia/Seoul'});
    out.push(`설정집 · ${n.title||'제목 미정'}`,`내려받은 때: ${today} · 저장 버전 ${n.version??''}`,line);
    const basics=[];
    for(const [k,label] of LABELS){if(SHORT.has(k)){const t=show(k,d[k]);if(t)basics.push(`- ${label}: ${t}`);}}
    if(basics.length)out.push('','■ 기본 정보',...basics);
    const used=new Set(LABELS.map(x=>x[0]));
    for(const [k,label] of LABELS){if(SHORT.has(k))continue;const t=show(k,d[k]);if(t)out.push('',line,`■ ${label}`,line,t);}
    // 앞으로 새로 생기는 설정 칸도 빠짐없이
    for(const k of Object.keys(d).sort()){if(used.has(k)||SKIP.has(k))continue;const t=show(k,d[k]);if(t)out.push('',line,`■ 기타 설정 · ${k}`,line,t);}
    const rows=chs.filter(c=>c.title||c.goal||c.summary);
    if(rows.length){
      out.push('',line,'■ 회차별 제목·목표·요약',line);
      for(const c of rows){out.push('',`[${c.number}화]${c.title?' '+c.title:''}`);if(c.goal?.trim())out.push(`목표: ${c.goal.trim()}`);if(c.summary?.trim())out.push(`요약: ${c.summary.trim()}`);}
    }
    return out.join('\n')+'\n';
  }
  function safe(s){return String(s||'작품').replace(/[\\/:*?"<>|\n\r]+/g,' ').replace(/\s+/g,' ').trim().slice(0,60)||'작품';}
  window.addEventListener('DOMContentLoaded',()=>{
    const bar=document.querySelector('.editor-actions');
    if(!bar||el('downloadSettingsBook'))return;
    const b=document.createElement('button');b.type='button';b.id='downloadSettingsBook';b.textContent='설정집 받기';
    bar.insertBefore(b,el('refresh')||null);
    b.addEventListener('click',()=>run(async()=>{
      if(!novel?.id)return say('먼저 작품을 열어 주세요.');
      await flush();
      const r=await api('novels.get',{id:novel.id});
      const n=r.novel||r;const list=(r.chapters||[]).slice().sort((a,b)=>a.number-b.number);
      const chs=[];for(const it of list){try{chs.push(await api('chapters.get',{id:it.id}));}catch{chs.push(it);}}
      const text=build(n,chs);
      const ymd=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Seoul'}).replace(/-/g,'');
      download('﻿'+text,`설정집-${safe(n.title)}-${ymd}.txt`,'text/plain;charset=utf-8');
      say(`설정집을 파일로 저장했습니다 (${Array.from(text).length.toLocaleString()}자, 회차 ${chs.length}개).`);
    }));
  });
  window.DjectSettingsBook={build};
})();
