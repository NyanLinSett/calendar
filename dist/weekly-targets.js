import {validDate,monday,addDays,formatDate} from './core.js?v=8';
export function readTargets(value=[]){
  if(!Array.isArray(value)||value.length>20000)throw new Error('Invalid weekly targets.');
  const ids=new Set();return value.map(t=>{
    if(!t||typeof t.id!=='string'||!t.id||t.id.length>200||ids.has(t.id)||typeof t.title!=='string'||!t.title.trim()||t.title.length>500||!validDate(t.week)||monday(t.week)!==t.week||typeof t.completed!=='boolean')throw new Error('Invalid weekly target.');
    ids.add(t.id);return {id:t.id,title:t.title.trim(),week:t.week,completed:t.completed,order:Number.isFinite(t.order)?t.order:0,createdAt:typeof t.createdAt==='string'?t.createdAt:'',updatedAt:typeof t.updatedAt==='string'?t.updatedAt:''};
  });
}
export function targetsForWeek(targets,day){return targets.filter(t=>t.week===monday(day)).slice().sort((a,b)=>a.order-b.order||a.id.localeCompare(b.id));}
export function mountTargets({getWeek,onChange,onToggle,icon,esc}){
  const $=s=>document.querySelector(s),list=$('#targets-list'),dialog=$('#target-dialog');let current=[];
  $('#targets-toggle').onclick=onToggle;
  $('#target-add').onsubmit=e=>{
    e.preventDefault();const input=$('#target-new-title'),title=input.value.trim();if(!title)return;
    const now=new Date().toISOString(),target={id:crypto.randomUUID(),title,week:getWeek(),completed:false,order:Date.now(),createdAt:now,updatedAt:now};
    onChange(items=>[...items,target]);input.value='';input.focus();
  };
  list.onchange=e=>{const id=e.target.dataset.targetCheck;if(!id)return;const checked=e.target.checked;onChange(items=>items.map(t=>t.id===id?{...t,completed:checked,updatedAt:new Date().toISOString()}:t));};
  list.onclick=e=>{
    const id=e.target.closest('[data-target-edit]')?.dataset.targetEdit;if(!id)return;const target=current.find(t=>t.id===id);if(!target)return;
    dialog.innerHTML=`<form id="target-edit"><div class="dialog-header"><div><span class="dialog-eyebrow">WEEKLY TARGET</span><h2>Edit target</h2></div><button type="button" class="icon-button" data-target-close aria-label="Close target editor">${icon('x')}</button></div><div class="dialog-body"><label class="field-label" for="target-edit-title">Target</label><textarea id="target-edit-title" class="target-edit-title" maxlength="500" required>${esc(target.title)}</textarea><button type="button" id="target-delete" class="target-delete">${icon('trash')} Delete target</button></div><div class="dialog-footer"><button type="button" class="secondary-button" data-target-close>Cancel</button><button type="submit" class="primary-button">Save target</button></div></form>`;
    dialog.querySelectorAll('[data-target-close]').forEach(b=>b.onclick=()=>dialog.close());
    $('#target-delete').onclick=()=>{onChange(items=>items.filter(t=>t.id!==id));dialog.close();};
    $('#target-edit').onsubmit=event=>{event.preventDefault();const title=$('#target-edit-title').value.trim();if(!title)return;onChange(items=>items.map(t=>t.id===id?{...t,title,updatedAt:new Date().toISOString()}:t));dialog.close();};
    dialog.showModal();$('#target-edit-title').focus();
  };
  return {render(targets,week,collapsed){
    current=targets;const done=targets.filter(t=>t.completed).length;
    $('#targets-week').textContent=`${formatDate(week,{day:'numeric',month:'short'})} – ${formatDate(addDays(week,6),{day:'numeric',month:'short'})}`;
    $('#targets-count').textContent=`${done}/${targets.length}`;$('#targets-count').setAttribute('aria-label',`${done} of ${targets.length} weekly targets completed`);
    $('#targets-toggle').setAttribute('aria-expanded',String(!collapsed));$('#targets-body').hidden=collapsed;
    const focused=document.activeElement?.dataset.targetCheck||document.activeElement?.dataset.targetEdit;
    list.innerHTML=targets.map(t=>`<li class="target-row ${t.completed?'is-complete':''}"><input type="checkbox" class="target-check" data-target-check="${esc(t.id)}" ${t.completed?'checked':''} aria-label="Mark target ${esc(t.title)} ${t.completed?'incomplete':'complete'}"><button type="button" class="target-title" data-target-edit="${esc(t.id)}">${esc(t.title)}</button><button class="target-more icon-button" data-target-edit="${esc(t.id)}" aria-label="Edit target ${esc(t.title)}">${icon('more')}</button></li>`).join('');
    if(focused)list.querySelector(`[data-target-check="${CSS.escape(focused)}"]`)?.focus({preventScroll:true});
  }};
}
