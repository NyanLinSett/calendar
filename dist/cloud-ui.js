import {createClient} from './vendor/supabase.js';
import {CalendarSync} from './cloud-sync.js';
export function startCloud({config,getSnapshot,getTargets,getSeries,applySnapshot,applyTargets,applySeries,onReady,notify}){
  const $=s=>document.querySelector(s),client=createClient(config.url,config.publishableKey),gate=$('#auth-gate'),form=$('#auth-form');
  let engine=null,targetEngine=null,seriesEngine=null,seriesStatus='connecting',calendarStatus='connecting',targetStatus='connecting',userId=null,creating=false,booting=false,status='signed-out',userEmail='';
  $('#auth-email').value=config.ownerEmail||'';
  function message(text){$('#auth-message').textContent=text;$('#auth-message').hidden=!text;}
  function showGate(show){gate.hidden=!show;$('.app').inert=show;}
  function showStatus(next,detail){status=next;const labels={synced:'Synced across devices',saving:'Saving…',offline:'Offline · saved on this device',conflict:'Edits need review',error:detail||'Sync needs attention','signed-out':'Sign in to sync',connecting:'Connecting…'};$('#save-status').textContent=labels[next]||next;$('#save-status').dataset.sync=next;}
  function updateStatus(source,next,detail){if(source==='calendar')calendarStatus=next;else if(source==='targets')targetStatus=next;else seriesStatus=next;const priority=['conflict','error','offline','connecting','saving','synced'];showStatus(priority.find(s=>[calendarStatus,targetStatus,seriesStatus].includes(s))||next,detail);}
  function stopEngines(){engine?.stop();targetEngine?.stop();seriesEngine?.stop();engine=null;targetEngine=null;seriesEngine=null;}
  function showConflict(items,activeEngine=engine){
    const dialog=$('#sync-dialog');dialog.replaceChildren();const h=document.createElement('h2');h.textContent=activeEngine===targetEngine?'This target changed on another device':activeEngine===seriesEngine?'This recurring task changed on another device':'This task changed on another device';const body=document.createElement('p');body.textContent=[...new Set(items.map(x=>x.desired.title))].join(', ');const note=document.createElement('p');note.textContent='Choose the edit to keep.';
    const actions=document.createElement('div');actions.className='sync-actions';
    for(const [text,local] of [["Keep this device’s edit",true],['Use synced edit',false]]){const button=document.createElement('button');button.className=local?'primary-button':'secondary-button';button.textContent=text;button.onclick=async()=>{button.disabled=true;try{await activeEngine.resolve(local);dialog.close();}catch(e){notify('Could not resolve yet. Reconnect and try again.');button.disabled=false;}};actions.append(button);}
    dialog.append(h,body,note,actions);if(!dialog.open)dialog.showModal();
  }
  async function handleSession(session){
    const user=session?.user;
    if(!user){stopEngines();userId=null;showGate(true);showStatus('signed-out');return;}
    if(config.ownerEmail&&user.email?.toLowerCase()!==config.ownerEmail.toLowerCase()){showGate(true);message('This account does not have access to this calendar.');await client.auth.signOut();return;}
    if(userId===user.id&&engine)return;
    if(booting)return;booting=true;showStatus('connecting');message('Connecting your calendar…');
    try{
      stopEngines();calendarStatus=targetStatus=seriesStatus='connecting';
      engine=new CalendarSync(client,user,{onApply:applySnapshot,onStatus:(s,d)=>updateStatus('calendar',s,d),onConflict:items=>showConflict(items,engine)});
      targetEngine=new CalendarSync(client,user,{table:'calendar_weekly_targets',rpc:'calendar_apply_target_changes',onApply:applyTargets,onStatus:(s,d)=>updateStatus('targets',s,d),onConflict:items=>showConflict(items,targetEngine)});
      seriesEngine=new CalendarSync(client,user,{table:'calendar_recurring_tasks',rpc:'calendar_apply_series_changes',onApply:applySeries,onStatus:(s,d)=>updateStatus('series',s,d),onConflict:items=>showConflict(items,seriesEngine)});
      await Promise.all([engine.start(getSnapshot()),targetEngine.start(getTargets()),seriesEngine.start(getSeries())]);userId=user.id;userEmail=user.email||'';showGate(false);message('');onReady?.();
    }catch(e){stopEngines();userId=null;showGate(true);message(e.message||'Could not connect. Please try again.');showStatus('error','Not connected');}
    finally{booting=false;}
  }
  form.onsubmit=async e=>{
    e.preventDefault();const button=$('#auth-submit');button.disabled=true;message('');
    try{
      const password=$('#auth-password').value,email=$('#auth-email').value.trim();
      const result=creating?await client.auth.signUp({email,password,options:{emailRedirectTo:location.origin+'/'}}):await client.auth.signInWithPassword({email,password});
      if(result.error)throw result.error;
      $('#auth-password').value='';
      if(result.data.session)await handleSession(result.data.session);
      else message('Check your email to confirm your calendar account, then return here to sign in.');
    }catch(e){message(e.message||'Sign-in failed. Please try again.');}finally{button.disabled=false;}
  };
  $('#auth-mode').onclick=()=>{creating=!creating;$('#auth-submit').textContent=creating?'Create calendar account':'Sign in';$('#auth-mode').textContent=creating?'Already have a calendar account? Sign in':'Create calendar account';$('#auth-password').autocomplete=creating?'new-password':'current-password';message('');};
  $('#cloud-account').onclick=()=>{
    const dialog=$('#sync-dialog');dialog.replaceChildren();const h=document.createElement('h2');h.textContent='Account & sync';const p=document.createElement('p');p.textContent=userEmail;const state=document.createElement('p');state.textContent=$('#save-status').textContent;const actions=document.createElement('div');actions.className='sync-actions';
    const retry=document.createElement('button');retry.className='secondary-button';retry.textContent='Sync now';retry.onclick=async()=>{await Promise.all([engine?.online(),targetEngine?.online(),seriesEngine?.online()]);state.textContent=$('#save-status').textContent;};
    const signOut=document.createElement('button');signOut.className='secondary-button';signOut.textContent='Sign out';signOut.onclick=async()=>{if(engine?.pending.size||targetEngine?.pending.size||seriesEngine?.pending.size){state.textContent='Changes are still waiting to sync. Keep this device signed in until they are saved.';return;}dialog.close();await client.auth.signOut();};
    const close=document.createElement('button');close.className='primary-button';close.textContent='Done';close.onclick=()=>dialog.close();actions.append(retry,signOut,close);dialog.append(h,p,state,actions);dialog.showModal();
  };
  showGate(true);showStatus('connecting');
  client.auth.onAuthStateChange((_event,session)=>{setTimeout(()=>handleSession(session),0);});
  client.auth.getSession().then(({data,error})=>{if(error){message(error.message);showStatus('error','Sign-in needs attention');}else handleSession(data.session);});
  return {capture:snapshot=>engine?.capture(snapshot),captureTargets:snapshot=>targetEngine?.capture(snapshot),captureSeries:snapshot=>seriesEngine?.capture(snapshot),deletedTaskIds:()=>new Set([...engine?.base.values()||[]].filter(r=>r.deleted&&r.kind==='task').map(r=>r.data.id)),get status(){return status;}};
}
