export const CATEGORIES = [
  {id:'academic',name:'IGAI Academic',color:'blue'},
  {id:'development',name:'IGAI UI / Development',color:'purple'},
  {id:'marketing',name:'IGAI Marketing',color:'peach'},
  {id:'deep',name:'Say Deep Work',color:'green'},
  {id:'light',name:'Say Light Work',color:'yellow'},
  {id:'studying',name:'Studying',color:'pink'},
  {id:'time',name:'Time',color:'red'},
];
export const BLOCKS = [
  {id:'morning',name:'Morning',time:'10:00 – 12:00',full:'10:00 AM–12:00 PM',icon:'sunrise',start:600,end:720},
  {id:'afternoon',name:'Afternoon',time:'13:30 – 15:00',full:'1:30–3:00 PM',icon:'sun',start:810,end:900},
  {id:'evening',name:'Evening',time:'15:30 – 17:00',full:'3:30–5:00 PM',icon:'sunset',start:930,end:1020},
  {id:'night',name:'Night',time:'19:00 – 20:30',full:'7:00–8:30 PM',icon:'moon',start:1140,end:1230},
];
export const KEY = 'fourfold.v1';
export function singaporeDate(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Singapore',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
}
export function dateObject(day) { return new Date(day+'T12:00:00Z'); }
export function addDays(day,n) { const d=dateObject(day); d.setUTCDate(d.getUTCDate()+n); return d.toISOString().slice(0,10); }
export function monday(day) { return addDays(day,-((dateObject(day).getUTCDay()+6)%7)); }
export function formatDate(day,options) { return new Intl.DateTimeFormat('en-GB',{...options,timeZone:'UTC'}).format(dateObject(day)); }
export function validDate(day) { return typeof day==='string' && /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(dateObject(day).getTime()) && dateObject(day).toISOString().slice(0,10)===day; }
export function parseTimeInput(value) {
  if(typeof value!=='string')return null;
  const text=value.trim();let hour,minute;
  if(/^\d{1,2}$/.test(text)){hour=Number(text);minute=0;}
  else if(/^\d{1,2}:\d{1,2}$/.test(text)){[hour,minute]=text.split(':').map(Number);}
  else if(/^\d{3,4}$/.test(text)){hour=Number(text.slice(0,-2));minute=Number(text.slice(-2));}
  else return null;
  if(hour>23||minute>59)return null;
  return `${String(hour).padStart(2,'0')}:${String(minute).padStart(2,'0')}`;
}
export function validTime(value) { return typeof value==='string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value); }
export function timeMinutes(value) { const [h,m]=value.split(':').map(Number);return h*60+m; }
export function validTimeWindow(start,end) { return validTime(start)&&validTime(end)&&start!==end; }
export function bestBlock(startTime,endTime) {
  if(!validTimeWindow(startTime,endTime))return null;
  const start=timeMinutes(startTime),end=timeMinutes(endTime)+(endTime<startTime?1440:0);
  let best=null,overlap=0;
  for(const block of BLOCKS){const shared=Math.max(0,Math.min(end,block.end)-Math.max(start,block.start));if(shared>overlap){best=block;overlap=shared;}}
  return (best||BLOCKS.find(b=>b.start>=start)||BLOCKS.at(-1)).id;
}
// Blocks are display buckets: a gap belongs to the upcoming block.
// Project one task across the buckets from its start through its final minute.
export function spannedBlocks(startTime,endTime) {
  if(!validTimeWindow(startTime,endTime))return [];
  const start=timeMinutes(startTime),end=timeMinutes(endTime)+(endTime<startTime?1440:0)-1;
  const bucket=minute=>{const i=BLOCKS.findIndex(b=>minute<b.end);return i<0?BLOCKS.length-1:i;};
  return BLOCKS.slice(bucket(start),bucket(end)+1).map(b=>b.id);
}
export function timeLabel(task) { return `${task.startTime}–${task.endTime}${task.endTime<task.startTime?' (+1 day)':''}`; }
export function matchesTypes(task,selected) { return !selected.length||selected.includes(task.category); }
export function rollover(tasks,today) {
  let count=0;
  const items=tasks.map(t=>{
    if(t.date && t.date<today && !t.completed && t.category!=='time'){count++;return {...t,date:null,block:null,rolledFrom:t.date,updatedAt:new Date().toISOString(),order:Date.now()+count};}
    return t;
  });
  return {tasks:items,count};
}
export function validateBackup(data) {
  if(!data || ![1,2].includes(data.version) || !Array.isArray(data.tasks) || data.tasks.length>20000) throw new Error('Choose a valid calendar backup.');
  const ids=new Set();
  return data.tasks.map((t,index)=>{
    if(!t || typeof t.id!=='string' || !t.id || t.id.length>200 || ids.has(t.id)) throw new Error('The backup contains invalid or duplicate task IDs.');
    ids.add(t.id);
    if(typeof t.title!=='string' || !t.title.trim() || t.title.length>10000 || !CATEGORIES.some(c=>c.id===t.category) || typeof t.completed!=='boolean') throw new Error('The backup contains an invalid task.');
    if((t.date!==null && !validDate(t.date)) || (t.date===null && t.block!==null) || (t.date!==null && !BLOCKS.some(b=>b.id===t.block))) throw new Error('The backup contains an invalid calendar position.');
    if(t.category==='time'&&!validTimeWindow(t.startTime,t.endTime))throw new Error('A Time task has an invalid time window.');
    const timed=t.category==='time';
    return {id:t.id,title:t.title.trim(),category:t.category,completed:t.completed,date:t.date,block:timed&&t.date?bestBlock(t.startTime,t.endTime):t.block,order:Number.isFinite(t.order)?t.order:index,createdAt:typeof t.createdAt==='string'?t.createdAt:'',updatedAt:typeof t.updatedAt==='string'?t.updatedAt:'',rolledFrom:validDate(t.rolledFrom)?t.rolledFrom:null,...(timed?{startTime:t.startTime,endTime:t.endTime}:{}),...(typeof t.seriesId==='string'&&t.seriesId.length<=100&&validDate(t.occurrenceDate)?{seriesId:t.seriesId,occurrenceDate:t.occurrenceDate}:{})};
  });
}
export function readBackup(data) {
  const tasks=validateBackup(data);
  if(data.history!==undefined&&(!Array.isArray(data.history)||data.history.length>200000))throw new Error('The backup contains invalid scheduling history.');
  const seen=new Set();
  const history=(data.history||[]).map(r=>{
    if(!r||typeof r.taskId!=='string'||!r.taskId||r.taskId.length>200||!validDate(r.week)||monday(r.week)!==r.week||!validDate(r.date)||monday(r.date)!==r.week||(r.block!==null&&!BLOCKS.some(b=>b.id===r.block))||typeof r.title!=='string'||!r.title.trim()||r.title.length>10000||!CATEGORIES.some(c=>c.id===r.category)||typeof r.completed!=='boolean')throw new Error('The backup contains invalid scheduling history.');
    const id=`${r.taskId}:${r.week}`;if(seen.has(id))throw new Error('The backup contains duplicate scheduling history.');seen.add(id);
    if(r.category==='time'&&!validTimeWindow(r.startTime,r.endTime))throw new Error('A Time history entry has an invalid time window.');
    return {id,taskId:r.taskId,week:r.week,date:r.date,block:r.block,title:r.title.trim(),category:r.category,completed:r.completed,updatedAt:typeof r.updatedAt==='string'?r.updatedAt:'',...(r.category==='time'?{startTime:r.startTime,endTime:r.endTime}:{})};
  });
  return {tasks,history};
}
export function mergeTasks(current,incoming) {
  const map=new Map(current.map(t=>[t.id,t]));
  for(const task of incoming){const old=map.get(task.id);if(!old || (task.updatedAt||'')>(old.updatedAt||'')) map.set(task.id,task);}
  return [...map.values()];
}
// One planned task per week, regardless of how often it is rearranged that week.
// Records survive returns to DUMP and deletion; closed weeks retain their outcomes.
export function updateHistory(history,tasks,today,{seedRolled=false}={}) {
  const week=monday(today),now=new Date().toISOString(),byTask=new Map(tasks.map(t=>[t.id,t]));
  const map=new Map(history.map(r=>{
    const t=byTask.get(r.taskId);
    if(!t||r.week<week)return [r.id,r];
    return [r.id,{...r,title:t.title,category:t.category,completed:t.completed,...(t.category==='time'?{startTime:t.startTime,endTime:t.endTime}:{startTime:undefined,endTime:undefined}),updatedAt:t.updatedAt||now}];
  }));
  for(const t of tasks){
    const date=t.date||(seedRolled?t.rolledFrom:null);if(!date)continue;
    const scheduledWeek=monday(date),id=`${t.id}:${scheduledWeek}`,old=map.get(id);
    if(old&&(scheduledWeek<week||!t.date))continue;
    map.set(id,{id,taskId:t.id,week:scheduledWeek,date,block:t.date?t.block:(old?.block||null),title:t.title,category:t.category,completed:t.date?t.completed:false,updatedAt:t.updatedAt||now,...(t.category==='time'?{startTime:t.startTime,endTime:t.endTime}:{})});
  }
  return [...map.values()];
}
export function weeklyReport(history,week) {
  return CATEGORIES.map(c=>{const tasks=history.filter(r=>r.week===week&&r.category===c.id).sort((a,b)=>a.date.localeCompare(b.date)||(a.startTime||'').localeCompare(b.startTime||'')||a.title.localeCompare(b.title));return {...c,scheduled:tasks.length,completed:tasks.filter(t=>t.completed).length,tasks};});
}
export function moveTask(tasks,id,date,block,beforeId=null) {
  const task=tasks.find(t=>t.id===id);
  if(!task || id===beforeId) return tasks;
  if(task.category==='time'&&date)block=bestBlock(task.startTime,task.endTime);
  const peers=tasks.filter(t=>t.id!==id && t.date===date && t.block===block).sort((a,b)=>a.order-b.order);
  const i=beforeId?peers.findIndex(t=>t.id===beforeId):-1;
  peers.splice(i<0?peers.length:i,0,task);
  const orders=new Map(peers.map((t,j)=>[t.id,j]));
  return tasks.map(t=>orders.has(t.id)?{...t,date,block,order:orders.get(t.id),rolledFrom:null,updatedAt:new Date().toISOString()}:t);
}
