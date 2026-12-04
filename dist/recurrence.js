import {validDate,validTimeWindow,BLOCKS,CATEGORIES,addDays,dateObject,bestBlock} from './core.js?v=8';
export const WEEKDAYS=[{day:1,label:'Monday'},{day:2,label:'Tuesday'},{day:3,label:'Wednesday'},{day:4,label:'Thursday'},{day:5,label:'Friday'},{day:6,label:'Saturday'},{day:0,label:'Sunday'}];
export function readSeries(value=[]){
  if(!Array.isArray(value)||value.length>20000)throw new Error('Invalid recurring tasks.');
  const ids=new Set();return value.map(s=>{
    if(!s||typeof s.id!=='string'||!s.id||s.id.length>100||ids.has(s.id)||typeof s.title!=='string'||!s.title.trim()||s.title.length>10000||!CATEGORIES.some(c=>c.id===s.category)||!validDate(s.startDate)||!Array.isArray(s.weekdays)||!s.weekdays.length||s.weekdays.some(d=>!Number.isInteger(d)||d<0||d>6)||new Set(s.weekdays).size!==s.weekdays.length||!BLOCKS.some(b=>b.id===s.block)||typeof s.active!=='boolean'||(s.firstTaskId!==undefined&&(typeof s.firstTaskId!=='string'||!s.firstTaskId||!validDate(s.firstDate)))||(s.category==='time'&&!validTimeWindow(s.startTime,s.endTime)))throw new Error('Invalid recurring task.');
    ids.add(s.id);return {...s,title:s.title.trim(),completed:false};
  });
}
export function recurrenceOf(task,series=[]){
  const match=/^recurring:([^:]+):(\d{4}-\d{2}-\d{2})$/.exec(task.id);
  if(match&&validDate(match[2]))return {seriesId:match[1],occurrenceDate:match[2]};
  const rule=series.find(s=>s.firstTaskId===task.id);return rule?{seriesId:rule.id,occurrenceDate:rule.firstDate}:{};
}
export function occurrenceId(seriesId,date){return `recurring:${seriesId}:${date}`;}
export function matchesSeries(s,date){return s.active&&date>=s.startDate&&s.weekdays.includes(dateObject(date).getUTCDay());}
export function materializeRecurring(series,tasks,history,through,today,deletedIds=new Set()){
  const known=new Set([...tasks.map(t=>t.id),...history.map(r=>r.taskId),...deletedIds]);
  const slots=new Set(tasks.filter(t=>t.seriesId&&t.occurrenceDate).map(t=>`${t.seriesId}:${t.occurrenceDate}`));
  const result=[...tasks],now=new Date().toISOString();
  for(const s of series){
    if(!s.active)continue;
    // Recover missed occurrences through today. Future browsing generates just that week's dates.
    const dates=new Set();let date=s.startDate;
    for(let n=0;date<=today&&n<20000;n++,date=addDays(date,1))dates.add(date);
    for(let n=0;n<7;n++){const d=addDays(through,-n);if(d>=s.startDate)dates.add(d);}
    for(const d of [...dates].sort()){
      const id=s.firstDate===d&&s.firstTaskId?s.firstTaskId:occurrenceId(s.id,d);if(!matchesSeries(s,d)||known.has(id)||slots.has(`${s.id}:${d}`))continue;
      result.push({id,title:s.title,category:s.category,date:d,block:s.category==='time'?bestBlock(s.startTime,s.endTime):s.block,completed:false,order:s.order||0,createdAt:now,updatedAt:now,rolledFrom:null,seriesId:s.id,occurrenceDate:d,...(s.category==='time'?{startTime:s.startTime,endTime:s.endTime}:{})});known.add(id);
    }
  }
  return result;
}
export function updateSeriesOccurrences(tasks,series,fromDate){
  return tasks.flatMap(t=>{
    if(t.seriesId!==series.id||t.completed||!t.date||t.occurrenceDate<fromDate)return [t];
    if(!matchesSeries(series,t.occurrenceDate))return [];
    const {startTime,endTime,...rest}=t;
    return [{...rest,title:series.title,category:series.category,block:series.block,updatedAt:new Date().toISOString(),...(series.category==='time'?{startTime:series.startTime,endTime:series.endTime}:{})}];
  });
}
