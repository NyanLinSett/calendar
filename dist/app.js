import cloudConfig from './cloud-config.js';
import {WEEKDAYS,readSeries,materializeRecurring,updateSeriesOccurrences,occurrenceId,recurrenceOf} from './recurrence.js';
import {readTargets,targetsForWeek,mountTargets} from './weekly-targets.js';
import {CATEGORIES,BLOCKS,KEY,singaporeDate,dateObject,addDays,monday,formatDate,validDate,rollover,readBackup,mergeTasks,moveTask,validTimeWindow,parseTimeInput,bestBlock,spannedBlocks,timeLabel,timeMinutes,matchesTypes,updateHistory,weeklyReport} from './core.js?v=8';

const $=(s,r=document)=>r.querySelector(s);
const $$=(s,r=document)=>[...r.querySelectorAll(s)];
const paths={
  'panel-left':'M3 4h18v16H3V4ZM9 4v16',
  clock:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2',filter:'M4 6h16M7 12h10M10 18h4',report:'M5 20V10m7 10V4m7 16v-7',
  plus:'M12 5v14M5 12h14',x:'m6 6 12 12M18 6 6 18',check:'m5 12 4 4L19 6',
  'chevron-left':'m14 6-6 6 6 6','chevron-right':'m10 6 6 6-6 6',
  menu:'M4 6h16M4 12h16M4 18h16',inbox:'M4 4h16l2 11v5H2v-5L4 4ZM2 14h6l2 3h4l2-3h6',
  search:'M20 20l-5-5M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0',
  globe:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM3 12h18M12 3c5 5 5 13 0 18-5-5-5-13 0-18Z',
  database:'M20 6c0 2-16 2-16 0s16-2 16 0ZM4 6v12c0 3 16 3 16 0V6M4 12c0 3 16 3 16 0',
  keyboard:'M3 5h18v14H3V5ZM6 9h1m3 0h1m3 0h1m3 0h.01M6 12h1m3 0h1m3 0h1m3 0h.01M7 16h10',
  sunrise:'M3 17h18M5 21h14M7 17a5 5 0 0 1 10 0M12 3v4M4 9l2 2m14-2-2 2M1 13h2m18 0h2',
  sun:'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  sunset:'M3 17h18M5 21h14M7 17a5 5 0 0 1 10 0M12 3v5m-3-3 3 3 3-3M4 9l2 2m14-2-2 2M1 13h2m18 0h2',
  moon:'M20.8 13A9 9 0 0 1 11 3.2 9 9 0 1 0 20.8 13Z',
  grip:'M9 5h.01M9 12h.01M9 19h.01M15 5h.01M15 12h.01M15 19h.01',
  more:'M5 12h.01M12 12h.01M19 12h.01',rotate:'M3 10a9 9 0 1 1 1.8 8M3 4v6h6',
  copy:'M9 9h12v12H9V9ZM15 9V3H3v12h6',trash:'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
  download:'M12 3v12m-4-4 4 4 4-4M4 16v5h16v-5',upload:'M12 16V4m-4 4 4-4 4 4M4 16v5h16v-5',
  calendar:'M4 5h16v16H4V5ZM8 3v4m8-4v4M4 10h16',info:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 11v6m0-10v.01',
};
const icon=name=>`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name]||paths.info}"/></svg>`;
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function hydrate(root=document){$$('[data-icon]',root).forEach(el=>el.innerHTML=icon(el.dataset.icon));}
hydrate();

let cloud=null,applyingCloud=false,recurringReady=!cloudConfig.enabled;
let today=singaporeDate();
let state={version:2,tasks:[],history:[],targets:[],series:[],targetsCollapsed:false,sidebarHidden:false,view:window.matchMedia('(max-width:720px)').matches?'day':'week'};
let anchor=today,miniMonth=today.slice(0,7)+'-01',filters={calendar:[],dump:[]},filterScope='calendar',reportWeek=null,search='',undoStack=[],toastTimer,pendingImport=null,storageError=false,corruptStorage=false;
let raw;
try{raw=localStorage.getItem(KEY);if(raw){const loaded=JSON.parse(raw),data=readBackup(loaded);state={...state,...data,targets:readTargets(loaded.targets),series:readSeries(loaded.series),targetsCollapsed:loaded.targetsCollapsed===true,sidebarHidden:loaded.sidebarHidden===true,view:['day','week'].includes(loaded.view)?loaded.view:state.view};}}
catch(e){storageError=true;corruptStorage=!!raw;}

function storageWarning(){
  $('#storage-warning').hidden=!storageError;
  $('#storage-warning').textContent=corruptStorage?'Your existing calendar data could not be read. It has been preserved. Export that data in Data & backup before starting a new calendar.':'This browser could not save your changes. Keep this page open and export a backup from Data & backup.';
  if(storageError||!cloud)$('#save-status').innerHTML=icon(storageError?'info':'check')+(storageError?'Changes are not saved':'Saved on this browser');
}
function persist(){
  if(corruptStorage){storageError=true;storageWarning();return;}
  try{localStorage.setItem(KEY,JSON.stringify(state));storageError=false;}catch{storageError=true;}
  storageWarning();
  if(cloud&&!applyingCloud){cloud.capture({tasks:state.tasks,history:state.history});cloud.captureTargets({targets:state.targets});cloud.captureSeries({series:state.series});}
}
function notify(message,undo=false){
  clearTimeout(toastTimer);const t=$('#toast');t.innerHTML=`<span>${esc(message)}</span>${undo?'<button data-action="undo">Undo</button>':''}<button class="dismiss-toast" data-action="dismiss" aria-label="Dismiss notification">${icon('x')}</button>`;t.hidden=false;
  toastTimer=setTimeout(()=>t.hidden=true,undo?10000:6500);
}
$('#toast').addEventListener('click',e=>{if(e.target.closest('[data-action="undo"]'))undo();else if(e.target.closest('[data-action="dismiss"]'))$('#toast').hidden=true;});
function commit(tasks,message,history=state.history,targets=state.targets,series=state.series){
  undoStack.push(structuredClone({tasks:state.tasks,history:state.history,targets:state.targets,series:state.series}));if(undoStack.length>30)undoStack.shift();
  state.targets=targets;state.series=series;state.history=updateHistory(history,tasks,today);state.tasks=rollover(tasks,today).tasks;persist();render();if(message)notify(message,true);
}
function undo(){if(!undoStack.length)return;const previous=undoStack.pop();state.tasks=rollover(previous.tasks,today).tasks;state.history=previous.history;state.targets=previous.targets||state.targets;state.series=previous.series||state.series;persist();render();notify('Change undone.');}
function syncDay(){
  const next=singaporeDate();const changed=next!==today;const wasToday=anchor===today;today=next;
  const result=rollover(state.tasks,today);
  if(result.count){state.tasks=result.tasks;undoStack=[];persist();render();notify(`${result.count} unfinished ${result.count===1?'task returned':'tasks returned'} to DUMP.`);}
  if(changed){if(wasToday){anchor=today;miniMonth=today.slice(0,7)+'-01';}render();}
}
const priorHistory=JSON.stringify(state.history);state.history=updateHistory(state.history,state.tasks,today,{seedRolled:true});
const initialRollover=rollover(state.tasks,today);state.tasks=initialRollover.tasks;
if(initialRollover.count||priorHistory!==JSON.stringify(state.history))persist();storageWarning();

function visibleDays(){return state.view==='week'?Array.from({length:7},(_,i)=>addDays(monday(anchor),i)):[anchor];}
function ordered(tasks){return tasks.slice().sort((a,b)=>(a.category==='time'&&b.category==='time'?timeMinutes(a.startTime)-timeMinutes(b.startTime):a.category==='time'?-1:b.category==='time'?1:0)||a.order-b.order||a.createdAt.localeCompare(b.createdAt));}
function matching(t,scope){return matchesTypes(t,filters[scope]);}
function filterLabel(scope){const selected=filters[scope];return selected.length?`Types · ${selected.length}`:'All types';}
function ensureRecurrences(){
  if(!recurringReady)return;
  const generated=materializeRecurring(state.series,state.tasks,state.history,addDays(monday(anchor),6),today,cloud?.deletedTaskIds());
  if(generated.length===state.tasks.length)return;
  state.history=updateHistory(state.history,generated,today);state.tasks=rollover(generated,today).tasks;persist();
}
function render(){
  state.tasks=state.tasks.map(t=>({...t,...recurrenceOf(t,state.series)}));
  ensureRecurrences();
  const days=visibleDays(),start=days[0],end=days.at(-1);
  let heading=formatDate(anchor,{month:'long',year:'numeric'});
  if(state.view==='week'&&start.slice(0,7)!==end.slice(0,7)) heading=start.slice(0,4)===end.slice(0,4)?`${formatDate(start,{month:'short'})} – ${formatDate(end,{month:'long',year:'numeric'})}`:`${formatDate(start,{month:'short',year:'numeric'})} – ${formatDate(end,{month:'short',year:'numeric'})}`;
  $('#month-title').textContent=heading;
  $('#date-range').textContent=state.view==='week'?`${formatDate(start,{day:'numeric',month:'short'})} – ${formatDate(end,{day:'numeric',month:'short'})}`:formatDate(anchor,{weekday:'short',day:'numeric',month:'short'});
  $('#previous').ariaLabel=`Previous ${state.view==='week'?'week':'day'}`;$('#next').ariaLabel=`Next ${state.view==='week'?'week':'day'}`;
  $$('[data-view]').forEach(b=>{b.classList.toggle('active',b.dataset.view===state.view);b.setAttribute('aria-pressed',b.dataset.view===state.view);});
  renderMini();renderCategories();renderGrid(days);renderDump();renderTargets();
  $('#filter-banner').hidden=!filters.calendar.length;
  if(filters.calendar.length){$('#filter-banner').innerHTML=`${CATEGORIES.filter(c=>filters.calendar.includes(c.id)).map(c=>`<span class="filter-tag ${c.color}"><span class="category-dot"></span>${esc(c.name)}</span>`).join('')}<button id="clear-filter">Show all</button>`;$('#clear-filter').onclick=()=>{filters.calendar=[];render();};}
  for(const scope of ['calendar','dump']){const button=$(`#${scope}-filter`);button.innerHTML=icon('filter')+filterLabel(scope);button.classList.toggle('has-filter',!!filters[scope].length);}
  if($('#filter-dialog').open)renderFilterOptions();
  if($('#report-dialog').open)renderReport();
}
function renderTargets(){targetsUI.render(targetsForWeek(state.targets,anchor),monday(anchor),state.targetsCollapsed);}
const targetsUI=mountTargets({
  getWeek:()=>monday(anchor),
  onChange:change=>{const next=change(state.targets);commit(state.tasks,'Weekly targets updated.',state.history,next);},
  onToggle:()=>{state.targetsCollapsed=!state.targetsCollapsed;persist();renderTargets();},
  icon,esc
});
function renderMini(){
  const first=monday(miniMonth);const selected=visibleDays();
  $('#mini-calendar').innerHTML=`<div class="mini-header"><span>${formatDate(miniMonth,{month:'long',year:'numeric'})}</span><div class="mini-arrows"><button class="icon-button" data-month="-1" aria-label="Previous month">${icon('chevron-left')}</button><button class="icon-button" data-month="1" aria-label="Next month">${icon('chevron-right')}</button></div></div><div class="mini-grid">${['M','T','W','T','F','S','S'].map(n=>`<span class="weekday">${n}</span>`).join('')}${Array.from({length:42},(_,i)=>{
    const d=addDays(first,i);return `<button class="mini-date ${d.slice(0,7)!==miniMonth.slice(0,7)?'other-month':''} ${selected.includes(d)?'in-week':''} ${anchor===d?'selected':''} ${d===today?'today':''}" data-date="${d}" aria-label="${formatDate(d,{weekday:'long',day:'numeric',month:'long',year:'numeric'})}" ${d===today?'aria-current="date"':''}>${dateObject(d).getUTCDate()}</button>`;
  }).join('')}</div>`;
}
function renderCategories(){
  const selected=filters[filterScope];
  $('#category-list').innerHTML=CATEGORIES.map(c=>`<button class="category-item ${c.color} ${selected.includes(c.id)?'active':''}" data-category="${c.id}" aria-pressed="${selected.includes(c.id)}"><span class="category-dot"></span><span>${esc(c.name)}</span><span class="category-count">${state.tasks.filter(t=>t.category===c.id&&!t.completed).length}</span>${selected.includes(c.id)?icon('check'):''}</button>`).join('');
  $('#reset-filter').hidden=!selected.length;
  $$('[data-filter-scope]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.filterScope===filterScope));
}
function toggleType(scope,id){const selected=filters[scope];filters[scope]=selected.includes(id)?selected.filter(x=>x!==id):[...selected,id];render();}
function renderFilterOptions(){
  const focusedType=document.activeElement?.dataset.filterType;
  const scope=$('#filter-dialog').dataset.scope,selected=filters[scope];
  $('#filter-dialog').innerHTML=`<div class="dialog-header"><h2>${scope==='dump'?'DUMP':'Calendar'} · Task types</h2><button class="icon-button" data-filter-close aria-label="Close task filters">${icon('x')}</button></div><div class="filter-options">${CATEGORIES.map(c=>`<label class="filter-option ${c.color}"><input type="checkbox" data-filter-type="${c.id}" ${selected.includes(c.id)?'checked':''}><span class="category-dot"></span>${esc(c.name)}</label>`).join('')}</div><div class="dialog-footer"><button class="secondary-button" data-filter-all>Show all</button><button class="primary-button" data-filter-close>Done</button></div>`;
  $$('[data-filter-close]',$('#filter-dialog')).forEach(b=>b.onclick=()=>$('#filter-dialog').close());
  $('[data-filter-all]',$('#filter-dialog')).onclick=()=>{filters[scope]=[];render();};
  $$('[data-filter-type]',$('#filter-dialog')).forEach(input=>input.onchange=()=>toggleType(scope,input.dataset.filterType));
  if(focusedType)$(`[data-filter-type="${focusedType}"]`,$('#filter-dialog'))?.focus();
}
function openFilters(scope){filterScope=scope;const d=$('#filter-dialog');d.dataset.scope=scope;renderFilterOptions();renderCategories();d.showModal();}

function taskCard(t,isDump=false,blockId=null){
  const c=CATEGORIES.find(c=>c.id===t.category),spans=t.category==='time'&&blockId?spannedBlocks(t.startTime,t.endTime):[],part=spans.indexOf(blockId);
  return `<article class="task-card ${c.color} ${t.completed?'completed':''} ${spans.length>1?'span-part':''}" draggable="false" data-task="${esc(t.id)}" aria-label="${esc(t.title)}${t.completed?', completed':''}"><div class="task-top"><input class="task-check" type="checkbox" ${t.completed?'checked':''} data-check="${esc(t.id)}" aria-label="Mark ${esc(t.title)} ${t.completed?'incomplete':'complete'}"><button class="task-title" data-edit="${esc(t.id)}">${esc(t.title)}</button></div>${t.category==='time'?`<div class="time-window">${icon('clock')}<span>${esc(timeLabel(t))}</span></div>`:''}<div class="task-meta">${esc(c.name)}${t.seriesId?`<span class="repeat-badge" title="Recurring task">${icon('rotate')} Repeats</span>`:''}${spans.length>1?` · ${part+1}/${spans.length} · ${BLOCKS.find(b=>b.id===blockId).name}`:''}</div>${isDump&&t.rolledFrom?`<div class="task-meta">From ${formatDate(t.rolledFrom,{weekday:'short',day:'numeric',month:'short'})}</div>`:''}<div class="task-bottom"><span class="task-grip" data-handle="${esc(t.id)}" aria-hidden="true">${icon('grip')}</span><button class="task-menu" data-edit="${esc(t.id)}" aria-label="Edit or move ${esc(t.title)}">${icon('more')}</button></div></article>`;
}
function renderGrid(days){
  const grid=$('#calendar');grid.classList.toggle('day-view',state.view==='day');
  grid.innerHTML=`<div class="grid-corner">GMT+8</div>${days.map(d=>`<button class="day-header ${d===today?'is-today':''} ${[0,6].includes(dateObject(d).getUTCDay())?'weekend':''}" data-open-day="${d}" aria-label="Open ${formatDate(d,{weekday:'long',day:'numeric',month:'long'})}" ${d===today?'aria-current="date"':''}><span class="day-name">${formatDate(d,{weekday:'short'})}</span><span class="day-number">${dateObject(d).getUTCDate()}</span></button>`).join('')}${BLOCKS.map(b=>`<div class="block-label">${icon(b.icon)}<span class="block-name">${b.name}</span><span class="block-time">${b.time}</span></div>${days.map(d=>{
    const tasks=ordered(state.tasks.filter(t=>t.date===d&&(t.category==='time'?spannedBlocks(t.startTime,t.endTime).includes(b.id):t.block===b.id)&&matching(t,'calendar')));const past=d<today;
    return `<div class="block-cell ${d===today?'today-column':''} ${past?'past':''}" data-drop="block" data-date="${d}" data-block="${b.id}" tabindex="${past?'-1':'0'}" role="group" aria-label="${formatDate(d,{weekday:'long',day:'numeric',month:'long'})}, ${b.name}, ${b.full}${past?', past day':''}">${tasks.map(t=>taskCard(t,false,b.id)).join('')}${past?(!tasks.length?'<span class="past-note">—</span>':''):`${!tasks.length?'<span class="empty-drop">Drop a task here</span>':''}<button class="cell-add" data-add-date="${d}" data-add-block="${b.id}" aria-label="Add task to ${b.name}, ${formatDate(d,{weekday:'long',day:'numeric',month:'long'})}">${icon('plus')}<span>${state.view==='day'?'Add a task':''}</span></button>`}</div>`;
  }).join('')}`).join('')}`;
}
function renderDump(){
  const all=state.tasks.filter(t=>!t.date);const tasks=ordered(all.filter(t=>matching(t,'dump')&&t.title.toLowerCase().includes(search.toLowerCase())));
  $('#dump-count').textContent=filters.dump.length||search?`${tasks.length}/${all.length}`:all.length;$('#dump-badge').textContent=all.length;
  $('#dump-list').innerHTML=tasks.length?tasks.map(t=>taskCard(t,true)).join(''):`<div class="dump-empty"><div class="empty-art">${icon(all.length?'search':'inbox')}</div><h3>${all.length?'No matching tasks':'A little less on your mind.'}</h3><p>${all.length?'Try another search or task type.':'Capture something here.<br>Give it a time when you’re ready.'}</p>${all.length?'<button data-reset-search>Clear filters</button>':'<button data-capture>Add your first task</button>'}</div>`;
}
function goTo(day){anchor=day;miniMonth=day.slice(0,7)+'-01';render();closePanels();}
function navigate(direction){goTo(addDays(anchor,direction*(state.view==='week'?7:1)));}
function setView(view){state.view=view;persist();render();}
$('#previous').onclick=()=>navigate(-1);$('#next').onclick=()=>navigate(1);$('#today-button').onclick=()=>goTo(today);
$$('[data-view]').forEach(b=>b.onclick=()=>setView(b.dataset.view));
$('#mini-calendar').onclick=e=>{const d=e.target.closest('[data-date]'),m=e.target.closest('[data-month]');if(d)goTo(d.dataset.date);if(m){const v=dateObject(miniMonth);v.setUTCMonth(v.getUTCMonth()+Number(m.dataset.month));miniMonth=v.toISOString().slice(0,10);renderMini();}};
$('#category-list').onclick=e=>{const c=e.target.closest('[data-category]');if(c)toggleType(filterScope,c.dataset.category);};
$('#reset-filter').onclick=()=>{filters[filterScope]=[];render();};
$$('[data-filter-scope]').forEach(b=>b.onclick=()=>{filterScope=b.dataset.filterScope;renderCategories();});
$('#calendar-filter').onclick=()=>openFilters('calendar');$('#dump-filter').onclick=()=>openFilters('dump');
$('#search').oninput=e=>{search=e.target.value;renderDump();};
$('#new-task').onclick=()=>openTask();$('#capture-task').onclick=()=>openTask();

function openTask(id=null,position=null){
  syncDay();const existing=state.tasks.find(t=>t.id===id),scope=position?'calendar':'dump';
  const task=existing||{title:'',category:filters[scope].length===1?filters[scope][0]:'',date:position?.date||null,block:position?.block||null,completed:false};
  const dialog=$('#task-dialog'),series=state.series.find(s=>s.id===task.seriesId),defaultDay=dateObject(task.date||anchor).getUTCDay();
  dialog.innerHTML=`<form id="task-form"><div class="dialog-header"><h2>${existing?'Edit task':task.date?'Add to your day':'Capture a task'}</h2><button type="button" class="icon-button" data-close aria-label="Close">${icon('x')}</button></div><div class="dialog-body"><label class="sr-only" for="task-title-input">Task title</label><textarea id="task-title-input" class="title-input" name="title" placeholder="What’s on your mind?" required maxlength="10000" rows="2">${esc(task.title)}</textarea><label class="field-label" for="task-category">Task type</label><div class="select-wrap"><select id="task-category" name="category" required><option value="" disabled ${!task.category?'selected':''}>Choose a task type</option>${CATEGORIES.map(c=>`<option value="${c.id}" ${task.category===c.id?'selected':''}>${esc(c.name)}</option>`).join('')}</select></div><div id="time-fields" hidden><div class="schedule-fields"><div><label class="field-label" for="task-start">Start · 24-hour</label><input id="task-start" type="text" class="time-input" inputmode="numeric" autocomplete="off" placeholder="09:00" name="startTime" value="${task.startTime||''}"></div><div><label class="field-label" for="task-end">End · 24-hour</label><input id="task-end" type="text" class="time-input" inputmode="numeric" autocomplete="off" placeholder="21:00" name="endTime" value="${task.endTime||''}"></div></div><div class="time-note" id="time-note"></div></div><label class="field-label" for="task-location">Place it in</label><div class="select-wrap"><select id="task-location" name="location"><option value="dump" ${!task.date?'selected':''}>DUMP · decide later</option><option value="calendar" ${task.date?'selected':''}>Calendar block</option></select></div><div class="schedule-fields" id="schedule-fields" ${!task.date?'hidden':''}><div><label class="field-label" for="task-date">Date · Singapore time</label><input id="task-date" type="date" name="date" value="${task.date|| (anchor<today?today:anchor)}" max="9999-12-31"></div><div><label class="field-label" for="task-block" id="task-block-label">Block</label><div class="select-wrap" id="manual-block"><select id="task-block" name="block">${BLOCKS.map(b=>`<option value="${b.id}" ${task.block===b.id?'selected':''}>${b.name} · ${b.time}</option>`).join('')}</select></div><div class="assigned-block" id="assigned-block" hidden></div></div></div><div id="recurrence-fields" ${!task.date?'hidden':''}>${series?`<label class="field-label" for="repeat-scope">Apply changes to</label><div class="select-wrap"><select id="repeat-scope"><option value="one">This occurrence only</option><option value="future">This and future occurrences</option></select></div>`:''}<div id="repeat-settings"><label class="field-label" for="task-repeat">Repeat</label><div class="select-wrap"><select id="task-repeat"><option value="none" ${!series?'selected':''}>Does not repeat</option><option value="daily" ${series?.active&&series.weekdays.length===7?'selected':''}>Every day</option><option value="weekly" ${series?.active&&series.weekdays.length!==7?'selected':''}>On selected weekdays</option></select></div><fieldset class="repeat-weekdays" id="repeat-weekdays"><legend>Repeat on</legend>${WEEKDAYS.map(({day,label})=>`<label><input type="checkbox" name="repeatDay" value="${day}" ${(series?series.weekdays.includes(day):day===defaultDay)?'checked':''}><span>${label.slice(0,3)}</span></label>`).join('')}</fieldset><p class="repeat-note">Same title and block or exact time. Each occurrence has its own checkbox.</p></div></div><div class="field-error" id="task-error" role="alert" hidden></div>${existing?`<div class="task-extra-actions"><button type="button" id="duplicate-task">${icon('copy')} Duplicate</button>${series?.active?`<button type="button" id="stop-repeat">${icon('rotate')} Stop repeating</button>`:''}${task.date?`<button type="button" id="return-task">${icon('inbox')} To DUMP</button>`:''}<button type="button" id="delete-task" class="danger-button">${icon('trash')} Delete</button></div>`:''}</div><div class="dialog-footer"><button type="button" class="secondary-button" data-close>Cancel</button><button class="primary-button" type="submit">${existing?'Save changes':task.date?'Add task':'Capture task'}</button></div></form>`;
  let repeatDaysEdited=false;
  $$('[name=repeatDay]',dialog).forEach(input=>input.addEventListener('change',()=>{repeatDaysEdited=true;}));
  $('#task-date').addEventListener('input',()=>{if(!series&&!repeatDaysEdited&&validDate($('#task-date').value)){const day=dateObject($('#task-date').value).getUTCDay();$$('[name=repeatDay]',dialog).forEach(input=>input.checked=Number(input.value)===day);}});
  function updateTaskFields(){
    const timed=$('#task-category').value==='time',scheduled=$('#task-location').value==='calendar';
    $('#time-fields').hidden=!timed;$('#task-start').required=timed;$('#task-end').required=timed;
    $('#schedule-fields').hidden=!scheduled;$('#task-date').required=scheduled;
    $('#recurrence-fields').hidden=!scheduled;$('#repeat-settings').hidden=!!series&&$('#repeat-scope').value==='one';$('#repeat-weekdays').hidden=$('#task-repeat').value!=='weekly';
    $('#manual-block').hidden=timed;$('#task-block').disabled=timed;$('#assigned-block').hidden=!timed;
    $('#task-block-label').textContent=timed?'Blocks':'Block';
    if(task.completed||timed)$('#task-date').removeAttribute('min');else $('#task-date').min=today;
    const start=parseTimeInput($('#task-start').value),end=parseTimeInput($('#task-end').value);
    const block=BLOCKS.find(b=>b.id===bestBlock(start,end));
    const spans=spannedBlocks(start,end),names=spans.map(id=>BLOCKS.find(b=>b.id===id).name);
    $('#assigned-block').textContent=block?names.join(' / '):'Choose a time window';
    $('#time-note').textContent=block?`${names.join(' / ')}${spans.length>1?' blocks':' block'}${end<start?' · ends the next day':''}`:'Singapore time · enter 9, 21, 21:30, or 2130.';
  }
  for(const id of ['task-category','task-location','task-start','task-end','task-repeat',...(series?['repeat-scope']:[])])$(`#${id}`).addEventListener('input',updateTaskFields);
  for(const id of ['task-start','task-end'])$(`#${id}`).addEventListener('blur',()=>{const input=$(`#${id}`),value=parseTimeInput(input.value);if(value)input.value=value;updateTaskFields();});
  updateTaskFields();
  const fail=message=>{const el=$('#task-error');el.textContent=message;el.hidden=false;};
  $('#task-form').onsubmit=e=>{
    e.preventDefault();const form=new FormData(e.target),title=form.get('title').trim(),category=form.get('category'),scheduled=form.get('location')==='calendar',timed=category==='time';
    const startTime=parseTimeInput(form.get('startTime')),endTime=parseTimeInput(form.get('endTime')),date=scheduled?form.get('date'):null,block=scheduled?(timed?bestBlock(startTime,endTime):form.get('block')):null;
    if(!title)return fail('Give this task a title.');if(!CATEGORIES.some(c=>c.id===category))return fail('Choose a task type.');
    if(timed&&!validTimeWindow(startTime,endTime))return fail('Enter different start and end times using hours 0–23, for example 9 or 21:30.');
    if(scheduled&&(!validDate(date)||(!timed&&!task.completed&&date<singaporeDate())))return fail('Choose today or a future date for an unfinished task.');
    const now=new Date().toISOString(),peers=state.tasks.filter(t=>t.date===date&&t.block===block),same=existing&&existing.date===date&&existing.block===block;
    const repeating=scheduled&&(!series||$('#repeat-scope').value==='future')&&$('#task-repeat').value!=='none';
    const weekdays=$('#task-repeat').value==='daily'?[0,1,2,3,4,5,6]:[...e.target.querySelectorAll('[name=repeatDay]:checked')].map(i=>Number(i.value));
    if(repeating&&!weekdays.length)return fail('Choose at least one weekday.');
    const seriesId=repeating?(series?.id||crypto.randomUUID()):task.seriesId;
    const seedDate=repeating&&!series&&!weekdays.includes(dateObject(date).getUTCDay())?Array.from({length:7},(_,i)=>addDays(date,i)).find(d=>weekdays.includes(dateObject(d).getUTCDay())):date;
    const next={id:existing?.id||(repeating?occurrenceId(seriesId,seedDate):crypto.randomUUID()),title,category,date:seedDate,block,completed:task.completed,createdAt:existing?.createdAt||now,updatedAt:now,order:same?existing.order:Math.max(-1,...peers.map(t=>t.order))+1,rolledFrom:same?existing.rolledFrom:null,...(timed?{startTime,endTime}:{}),...(seriesId?{seriesId,occurrenceDate:existing?.seriesId?existing.occurrenceDate:seedDate}:{})};
    let tasks=existing?state.tasks.map(t=>t.id===existing.id?next:t):[...state.tasks,next],rules=state.series;
    if(repeating){
      const rule={id:seriesId,title,category,startDate:date,weekdays,block,active:true,completed:false,order:next.order,createdAt:series?.createdAt||now,updatedAt:now,firstTaskId:series?.firstTaskId||next.id,firstDate:series?.firstDate||seedDate,...(timed?{startTime,endTime}:{})};
      rules=series?rules.map(s=>s.id===series.id?rule:s):[...rules,rule];
      if(series)tasks=updateSeriesOccurrences(tasks,rule,date).map(t=>t.id===next.id?next:t);
    }else if(series&&scheduled&&$('#repeat-scope').value==='future'){
      const stopped={...series,active:false,updatedAt:now};rules=rules.map(s=>s.id===series.id?stopped:s);tasks=updateSeriesOccurrences(tasks,stopped,date).filter(t=>t.id!==next.id);tasks.push(next);
    }
    commit(tasks,existing?'Task updated.':scheduled?'Task added to your calendar.':'Task captured.',state.history,state.targets,rules);dialog.close();
  };
  if(existing){
    $('#duplicate-task').onclick=()=>{const date=existing.date&&existing.date<today?null:existing.date;const next={...existing,id:crypto.randomUUID(),completed:false,seriesId:null,occurrenceDate:null,date,block:date?existing.block:null,order:Date.now(),rolledFrom:null,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};commit([...state.tasks,next],'Task duplicated.');dialog.close();};
    const stop=$('#stop-repeat');if(stop)stop.onclick=()=>{const stopped={...series,active:false,updatedAt:new Date().toISOString()},from=existing.date&&existing.date>today?existing.date:today;commit(updateSeriesOccurrences(state.tasks,stopped,from),'Repeating task stopped.',state.history,state.targets,state.series.map(s=>s.id===series.id?stopped:s));dialog.close();};
    const back=$('#return-task');if(back)back.onclick=()=>{commit(moveTask(state.tasks,id,null,null),'Task returned to DUMP.');dialog.close();};
    $('#delete-task').onclick=()=>{commit(state.tasks.filter(t=>t.id!==id),'Task deleted.');dialog.close();};
  }
  $$('[data-close]',dialog).forEach(b=>b.onclick=()=>dialog.close());
  dialog.showModal();requestAnimationFrame(()=>{const input=$('#task-title-input');input.focus();input.setSelectionRange(input.value.length,input.value.length);});
}
document.addEventListener('click',e=>{
  if(e.target.closest('[data-check]'))return;
  const edit=e.target.closest('[data-edit]');if(edit){openTask(edit.dataset.edit);return;}
  const card=e.target.closest('.task-card[data-task]');if(card){openTask(card.dataset.task);return;}
  const open=e.target.closest('[data-open-day]');if(open){anchor=open.dataset.openDay;miniMonth=anchor.slice(0,7)+'-01';setView('day');return;}
  const add=e.target.closest('[data-add-date]');if(add){openTask(null,{date:add.dataset.addDate,block:add.dataset.addBlock});return;}
  if(e.target.closest('[data-capture]')){openTask();return;}
  if(e.target.closest('[data-reset-search]')){filters.dump=[];search='';$('#search').value='';render();return;}
  const cell=e.target.closest('.block-cell');if(cell&&!e.target.closest('.task-card')&&cell.dataset.date>=today)openTask(null,{date:cell.dataset.date,block:cell.dataset.block});
});
document.addEventListener('change',e=>{
  if(e.target.matches('[data-check]')){const id=e.target.dataset.check;const t=state.tasks.find(t=>t.id===id);commit(state.tasks.map(t=>t.id===id?{...t,completed:!t.completed,updatedAt:new Date().toISOString()}:t),t.completed?'Task marked incomplete.':'A little progress. Task completed.');}
});
document.addEventListener('keydown',e=>{
  if(cloudConfig.enabled&&!$('#auth-gate').hidden)return;
  if(e.target.closest('dialog')||e.target.matches('input,textarea,select,[contenteditable=true]'))return;
  if(e.key==='Escape'){closePanels();return;}
  if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='z'&&!e.shiftKey){e.preventDefault();undo();return;}
  if(e.metaKey||e.ctrlKey||e.altKey)return;
  if(e.key==='ArrowLeft'){e.preventDefault();navigate(-1);}else if(e.key==='ArrowRight'){e.preventDefault();navigate(1);}else if(e.key==='1'){setView('day');}else if(e.key==='7'){setView('week');}else if(e.key.toLowerCase()==='t'){goTo(today);}else if(e.key.toLowerCase()==='n'){e.preventDefault();openTask();}else if(e.key==='?'){openHelp();}else if(e.key.toLowerCase()==='d'){toggleDump();}else if(e.key==='Enter'&&e.target.matches('.block-cell')){e.preventDefault();if(e.target.dataset.date>=today)openTask(null,{date:e.target.dataset.date,block:e.target.dataset.block});}
});

function closePanels(){document.body.classList.remove('sidebar-open','dump-open');$('#scrim').hidden=true;syncSidebar();}
function toggleDump(){
  if(window.matchMedia('(max-width:1050px)').matches){const open=!document.body.classList.contains('dump-open');closePanels();document.body.classList.toggle('dump-open',open);$('#scrim').hidden=!open;if(open)$('#dump-close').focus();}
  else{document.body.classList.toggle('dump-hidden');}
  $('#dump-toggle').setAttribute('aria-expanded',window.matchMedia('(max-width:1050px)').matches?document.body.classList.contains('dump-open'):!document.body.classList.contains('dump-hidden'));
}
$('#dump-toggle').onclick=toggleDump;$('#dump-close').onclick=()=>{closePanels();$('#dump-toggle').focus();};
function syncSidebar(){
  const mobile=matchMedia('(max-width:720px)').matches;
  const open=mobile?document.body.classList.contains('sidebar-open'):!state.sidebarHidden;
  document.body.classList.toggle('sidebar-hidden',!mobile&&state.sidebarHidden);
  $('#sidebar').inert=!open;$('#sidebar').setAttribute('aria-hidden',String(!open));
  $('#menu-button').setAttribute('aria-expanded',String(open));
  $('#menu-button').setAttribute('aria-label',open?'Hide sidebar':'Show sidebar');
  $('#menu-button').title=open?'Hide sidebar':'Show sidebar';
}
function toggleSidebar(){
  if(matchMedia('(max-width:720px)').matches){
    const open=!document.body.classList.contains('sidebar-open');closePanels();
    document.body.classList.toggle('sidebar-open',open);$('#scrim').hidden=!open;syncSidebar();
    (open?$('#sidebar-close'):$('#menu-button')).focus();
  }else{
    state.sidebarHidden=!state.sidebarHidden;syncSidebar();persist();
    if(state.sidebarHidden)$('#menu-button').focus();
  }
}
$('#menu-button').onclick=toggleSidebar;
$('#sidebar-close').onclick=()=>{
  if(matchMedia('(max-width:720px)').matches)closePanels();else{state.sidebarHidden=true;syncSidebar();persist();}
  $('#menu-button').focus();
};
matchMedia('(max-width:720px)').addEventListener('change',()=>{closePanels();syncSidebar();});
$('#scrim').onclick=closePanels;
window.matchMedia('(max-width:1050px)').addEventListener('change',()=>{closePanels();document.body.classList.remove('dump-hidden');});

function clearDrop(){ $$('.drop-hover,.drop-before').forEach(el=>el.classList.remove('drop-hover','drop-before')); }
function dropTarget(el){let cell=el?.closest('[data-drop]');if(!cell)return null;if(cell.dataset.drop==='block'&&cell.dataset.date<today)return null;const task=state.tasks.find(t=>t.id===pointerDrag?.id);if(cell.dataset.drop==='block'&&task?.category==='time'){cell=$(`.block-cell[data-date="${cell.dataset.date}"][data-block="${bestBlock(task.startTime,task.endTime)}"]`);}return cell;}
function applyDrop(id,target,beforeId){
  const date=target.dataset.drop==='dump'?null:target.dataset.date;
  const task=state.tasks.find(t=>t.id===id);if(!task)return;const block=date?(task.category==='time'?bestBlock(task.startTime,task.endTime):target.dataset.block):null;
  if(id===beforeId)return;
  commit(moveTask(state.tasks,id,date,block,beforeId),date?`Scheduled for ${formatDate(date,{weekday:'short',day:'numeric',month:'short'})}, ${BLOCKS.find(b=>b.id===block).name.toLowerCase()}.`:'Task returned to DUMP.');
}
// Use the same pointer interaction for mouse, trackpad, pen, and touch.
// A native HTML drag cannot reach the grid through the narrow-screen drawer.
let pointerDrag=null,suppressedDragClick=null;
document.addEventListener('dragstart',e=>{if(e.target.closest('[data-task]'))e.preventDefault();});
document.addEventListener('click',e=>{
  const drop=suppressedDragClick;
  if(drop&&e.detail!==0&&performance.now()<drop.until&&Math.abs(e.clientX-drop.x)<3&&Math.abs(e.clientY-drop.y)<3){suppressedDragClick=null;e.preventDefault();e.stopImmediatePropagation();}
},true);
document.addEventListener('pointerdown',e=>{
  const card=e.target.closest('[data-task]');
  if(!card||pointerDrag||!e.isPrimary||e.button!==0||e.target.closest('input,.task-menu'))return;
  // Touch users can scroll over the title and drag with the visible grip.
  if(e.pointerType==='touch'&&!e.target.closest('[data-handle]'))return;
  e.preventDefault();const captureTarget=e.target.closest('.task-title,[data-handle]')||card;captureTarget.setPointerCapture(e.pointerId);
  pointerDrag={captureTarget,id:card.dataset.task,pointerId:e.pointerId,startX:e.clientX,startY:e.clientY,x:e.clientX,y:e.clientY,card,ghost:null,frame:null};
});
function updateDragTarget(d){
  const hit=document.elementFromPoint(d.x,d.y),target=dropTarget(hit);clearDrop();
  if(target){target.classList.add('drop-hover');const task=state.tasks.find(t=>t.id===d.id);if(target.dataset.drop==='block'&&task?.category==='time'){for(const block of spannedBlocks(task.startTime,task.endTime))$(`.block-cell[data-date="${target.dataset.date}"][data-block="${block}"]`)?.classList.add('drop-hover');}const before=hit.closest('[data-task]');if(before&&before.dataset.task!==d.id)before.classList.add('drop-before');}
  d.target=target;d.beforeId=hit?.closest('[data-task]')?.dataset.task;
  return hit;
}
function scrollDuringDrag(){
  const d=pointerDrag;if(!d?.ghost)return;
  const hit=updateDragTarget(d);
  if(d.y<55)window.scrollBy(0,-10);else if(d.y>innerHeight-55)window.scrollBy(0,10);
  const scroll=hit?.closest('.calendar-scroll,.dump-panel');
  if(scroll){const r=scroll.getBoundingClientRect();if(d.x>r.right-28)scroll.scrollLeft+=9;if(d.x<r.left+28)scroll.scrollLeft-=9;if(d.y<r.top+25)scroll.scrollTop-=9;if(d.y>r.bottom-25)scroll.scrollTop+=9;}
  d.frame=requestAnimationFrame(scrollDuringDrag);
}
document.addEventListener('pointermove',e=>{
  const d=pointerDrag;if(!d||d.pointerId!==e.pointerId)return;e.preventDefault();d.x=e.clientX;d.y=e.clientY;
  if(!d.ghost&&Math.hypot(d.x-d.startX,d.y-d.startY)>6){
    d.ghost=d.card.cloneNode(true);d.ghost.classList.add('touch-ghost');d.ghost.removeAttribute('data-task');d.ghost.setAttribute('aria-hidden','true');d.ghost.inert=true;
    document.body.append(d.ghost);d.card.classList.add('dragging');document.body.classList.add('task-drag-active');
    if(d.card.closest('#dump-panel')&&matchMedia('(max-width:1050px)').matches)document.body.classList.add('reveal-drop-targets');
    d.frame=requestAnimationFrame(scrollDuringDrag);
  }
  if(!d.ghost)return;
  d.ghost.style.left=Math.max(8,Math.min(innerWidth-208,d.x-100))+'px';
  d.ghost.style.top=Math.max(8,Math.min(innerHeight-80,d.y+16))+'px';
  updateDragTarget(d);
},{passive:false});
function finishPointerDrag(e,cancel=false){
  const d=pointerDrag;if(!d||(e&&e.pointerId!==undefined&&e.pointerId!==d.pointerId))return;
  if(e&&Number.isFinite(e.clientX)){d.x=e.clientX;d.y=e.clientY;}
  if(d.ghost)updateDragTarget(d);
  pointerDrag=null;cancelAnimationFrame(d.frame);
  if(d.captureTarget.hasPointerCapture(d.pointerId))d.captureTarget.releasePointerCapture(d.pointerId);
  d.ghost?.remove();d.card.classList.remove('dragging');document.body.classList.remove('task-drag-active','reveal-drop-targets');clearDrop();
  if(d.ghost)suppressedDragClick={x:d.x,y:d.y,until:performance.now()+350};
  if(!cancel&&d.ghost&&d.target){applyDrop(d.id,d.target,d.beforeId);if(d.target.dataset.drop==='block')closePanels();}
}
document.addEventListener('pointerup',e=>finishPointerDrag(e));
document.addEventListener('pointercancel',e=>finishPointerDrag(e,true));
document.addEventListener('lostpointercapture',e=>finishPointerDrag(e,true));
window.addEventListener('blur',()=>finishPointerDrag(null,true));
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&pointerDrag){finishPointerDrag(null,true);e.preventDefault();e.stopImmediatePropagation();}},true);

function utility(title,body,footer=''){
  const d=$('#utility-dialog');d.innerHTML=`<div class="dialog-header"><h2>${title}</h2><button class="icon-button" data-close aria-label="Close">${icon('x')}</button></div><div class="dialog-body">${body}</div>${footer?`<div class="dialog-footer">${footer}</div>`:''}`;$$('[data-close]',d).forEach(b=>b.onclick=()=>d.close());if(!d.open)d.showModal();return d;
}
function download(data,name){
  const blob=new Blob([typeof data==='string'?data:JSON.stringify(data,null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
}
function reportRange(week){return `${formatDate(week,{day:'numeric',month:'short'})} – ${formatDate(addDays(week,6),{day:'numeric',month:'short',year:'numeric'})}`;}
function renderReport(){
  const dialog=$('#report-dialog'),rows=weeklyReport(state.history,reportWeek),currentWeek=monday(today);
  dialog.innerHTML=`<div class="dialog-header"><h2>Weekly progress</h2><button class="icon-button" data-report-close aria-label="Close weekly progress">${icon('x')}</button></div><div class="report-navigation"><button class="icon-button" data-report-step="-1" aria-label="Previous report week">${icon('chevron-left')}</button><span>${reportRange(reportWeek)}</span><button class="icon-button" data-report-step="1" aria-label="Next report week" ${reportWeek>=currentWeek?'disabled':''}>${icon('chevron-right')}</button></div><div class="report-columns"><span>Task type</span><span>Completed / Scheduled</span></div><div class="report-rows">${rows.map(c=>`<details class="report-category ${c.color}"><summary><span class="category-dot"></span><span>${esc(c.name)}</span><strong>${c.completed}/${c.scheduled}</strong>${icon('chevron-right')}</summary><div class="report-task-list">${c.tasks.length?c.tasks.map(t=>`<div class="report-task"><span class="report-status ${t.completed?'done':''}" aria-label="${t.completed?'Completed':'Not completed'}" title="${t.completed?'Completed':'Not completed'}">${t.completed?icon('check'):'—'}</span><span class="report-task-name">${esc(t.title)}<span class="report-task-date">${formatDate(t.date,{weekday:'short',day:'numeric',month:'short'})}${t.category==='time'?` · ${esc(timeLabel(t))}`:''}</span></span></div>`).join(''):'<div class="report-zero">0</div>'}</div></details>`).join('')}</div>`;
  $('[data-report-close]',dialog).onclick=()=>dialog.close();
  $$('[data-report-step]',dialog).forEach(b=>b.onclick=()=>{reportWeek=addDays(reportWeek,Number(b.dataset.reportStep)*7);renderReport();});
}
function openReport(week=monday(today)){
  reportWeek=week;renderReport();const dialog=$('#report-dialog');if(!dialog.open)dialog.showModal();
}
$('#report-button').onclick=()=>openReport();$('#sidebar-report').onclick=()=>{closePanels();openReport();};
function openData(){
  utility('Data & backup',`<p>Your calendar is saved in this browser. Each device has its own calendar for now.</p><p>Export a backup to keep a copy or move your tasks to another device. Import it there to continue.</p><div class="backup-actions"><button class="secondary-button" id="export-data">${icon('download')} Export backup</button><button class="secondary-button" id="import-data">${icon('upload')} Import backup</button></div><input type="file" id="import-file" accept=".json,application/json" hidden><p class="small-note">${state.tasks.length} ${state.tasks.length===1?'task':'tasks'} in this browser · Singapore time<br>Clearing browser data also clears this calendar.</p>${corruptStorage?'<h3>Your existing data is preserved</h3><p>Download the original data before resetting storage.</p><button class="secondary-button" id="export-original">Download original data</button><button class="secondary-button danger-button" id="reset-corrupt">Start a new calendar</button>':''}`);
  $('#export-data').onclick=()=>{download({version:2,exportedAt:new Date().toISOString(),timezone:'Asia/Singapore',tasks:state.tasks,history:state.history,targets:state.targets,series:state.series},`calendar-backup-${today}.json`);notify('Backup exported.');};
  $('#import-data').onclick=()=>$('#import-file').click();
  $('#import-file').onchange=async e=>{
    const file=e.target.files[0];if(!file)return;
    try{if(file.size>10*1024*1024)throw new Error('This backup is too large. The limit is 10 MB.');const parsed=JSON.parse(await file.text());pendingImport={...readBackup(parsed),targets:readTargets(parsed.targets),series:readSeries(parsed.series)};openImport();}catch(err){notify(err instanceof SyntaxError?'This file is not valid JSON. Choose a calendar backup.':err.message);}
  };
  if(corruptStorage){$('#export-original').onclick=()=>download(raw,`calendar-original-${today}.json`);$('#reset-corrupt').onclick=()=>{
    utility('Start a new calendar?',`<p>This replaces the unreadable data in this browser. Download the original data first if you want to keep it.</p>`,`<button class="secondary-button" data-close>Cancel</button><button class="primary-button" id="confirm-reset">Start new calendar</button>`);
    $('#confirm-reset').onclick=()=>{corruptStorage=false;state.tasks=[];state.history=[];undoStack=[];persist();render();$('#utility-dialog').close();};
  };}
}
function openImport(){
  const count=pendingImport.tasks.length;
  utility('Import backup',`<p>This backup contains ${count} ${count===1?'task':'tasks'}. How would you like to bring them in?</p><label class="import-choice"><input type="radio" name="import-mode" value="merge" checked><span>Merge with this calendar<small>Keep your current tasks. Matching tasks use the most recently edited version.</small></span></label><label class="import-choice"><input type="radio" name="import-mode" value="replace"><span>Replace this calendar<small>Replace all ${state.tasks.length} current tasks with this backup. You can undo this.</small></span></label><p class="small-note" style="margin-top:16px">Unfinished tasks from past dates return to DUMP. Time events keep their dates.</p>`,`<button class="secondary-button" data-close>Cancel</button><button class="primary-button" id="confirm-import">Import tasks</button>`);
  $('#confirm-import').onclick=()=>{const mode=$('input[name="import-mode"]:checked').value;commit(mode==='replace'?pendingImport.tasks:mergeTasks(state.tasks,pendingImport.tasks),'Backup imported.',mode==='replace'?pendingImport.history:mergeTasks(state.history,pendingImport.history),mode==='replace'?pendingImport.targets:mergeTasks(state.targets,pendingImport.targets),mode==='replace'?pendingImport.series:mergeTasks(state.series,pendingImport.series));pendingImport=null;$('#utility-dialog').close();};
}
function openHelp(){
  const shortcuts=[['Previous / next day or week',['←','→']],['Go to today',['T']],['Day / week view',['1','7']],['Capture a task',['N']],['Toggle DUMP',['D']],['Undo',['⌘ / Ctrl','Z']],['Show this help',['?']]];
  utility('A little help',`<p>Capture a task, choose its type, then drag it from DUMP into a block. Drag tasks between blocks to rearrange your day.</p><p>On touchscreens, drag with the small grip at the bottom of a task. You can also tap a task and choose its date and block.</p>${shortcuts.map(([label,keys])=>`<div class="shortcut-row"><span>${label}</span><span class="shortcut-keys">${keys.map(k=>`<kbd>${k}</kbd>`).join('')}</span></div>`).join('')}<h3>A fresh start each day</h3><p>At midnight in Singapore, unfinished tasks return to DUMP. Completed tasks and Time events stay on their original dates. When the app is closed, this happens the next time you open it.</p><p class="small-note">Task type counts show unfinished tasks. Select multiple types; Calendar and DUMP have separate filters. Time events keep their exact Singapore-time window and span their calendar blocks automatically. Weekly progress counts each task once per scheduled week, including tasks returned to DUMP.</p>`);
}
$('#data-button').onclick=openData;$('#help-button').onclick=openHelp;
$$('dialog').forEach(d=>d.addEventListener('click',e=>{if(e.target===d){const r=d.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)d.close();}}));
window.addEventListener('storage',e=>{if(cloudConfig.enabled||e.key!==KEY)return;try{if(!e.newValue)return;const loaded=JSON.parse(e.newValue),data=readBackup(loaded);state.targets=readTargets(loaded.targets);state.series=readSeries(loaded.series);state.sidebarHidden=loaded.sidebarHidden===true;syncSidebar();state.history=updateHistory(data.history,data.tasks,singaporeDate(),{seedRolled:true});state.tasks=rollover(data.tasks,singaporeDate()).tasks;undoStack=[];render();notify('Calendar updated from another tab.');}catch{notify('Could not read changes from another tab.');}});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)syncDay();});window.addEventListener('focus',syncDay);setInterval(syncDay,15000);
syncSidebar();render();
if(initialRollover.count)notify(`${initialRollover.count} unfinished ${initialRollover.count===1?'task returned':'tasks returned'} to DUMP.`);

if(cloudConfig.enabled){
  $('#auth-gate').hidden=false;$('.app').inert=true;$('#cloud-account').hidden=false;
  import('./cloud-ui.js').then(({startCloud})=>{
    cloud=startCloud({config:cloudConfig,getSnapshot:()=>({tasks:state.tasks,history:state.history}),getTargets:()=>({targets:state.targets}),getSeries:()=>({series:state.series}),onReady:()=>{recurringReady=true;render();},notify,
      applySeries:(snapshot,origin)=>{try{state.series=readSeries(snapshot.series);if(origin==='remote'||origin==='initial')undoStack=[];applyingCloud=true;persist();applyingCloud=false;render();}catch{applyingCloud=false;notify('Could not read recurring tasks. Your local copy is preserved.');}},
      applyTargets:(snapshot,origin)=>{try{const targets=readTargets(snapshot.targets);if(origin==='remote'||origin==='initial')undoStack=[];applyingCloud=true;state.targets=targets;persist();applyingCloud=false;renderTargets();}catch{applyingCloud=false;notify('Could not read weekly targets. Your local copy is preserved.');}},
      applySnapshot:(snapshot,origin)=>{
        try{
          const data=readBackup(snapshot);applyingCloud=true;
          state.history=updateHistory(data.history,data.tasks,today,{seedRolled:true});state.tasks=rollover(data.tasks,today).tasks;
          if(origin==='remote'||origin==='initial')undoStack=[];
          persist();render();applyingCloud=false;
          queueMicrotask(()=>cloud?.capture({tasks:state.tasks,history:state.history}));
        }catch(e){applyingCloud=false;notify('Could not read synced calendar data. Your local copy is preserved.');}
      }});
  }).catch(()=>{ $('#auth-message').hidden=false;$('#auth-message').textContent='Could not load sign-in. Reconnect and refresh the page.'; });
}
