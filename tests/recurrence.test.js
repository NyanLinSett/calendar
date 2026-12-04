import test from 'node:test';
import assert from 'node:assert/strict';
import {readSeries,materializeRecurring,updateSeriesOccurrences,occurrenceId,recurrenceOf} from '../dist/recurrence.js';
import {rollover,updateHistory,weeklyReport,readBackup} from '../dist/core.js';
import {recordsFromState} from '../dist/sync-core.js';
const rule={id:'series-a',title:'Daily writing',category:'deep',startDate:'2026-12-04',weekdays:[0,1,2,3,4,5,6],block:'morning',active:true,completed:false};
const expand=(r=rule,tasks=[],history=[],through='2026-12-06',today='2026-12-04',deleted=new Set())=>materializeRecurring([r],tasks,history,through,today,deleted);
test('daily tasks use stable independent occurrences with the same title and block',()=>{
 const tasks=expand();assert.deepEqual(tasks.map(t=>t.date),['2026-12-04','2026-12-05','2026-12-06']);assert.ok(tasks.every(t=>t.title===rule.title&&t.block==='morning'));
 tasks[0].completed=true;assert.equal(tasks[1].completed,false);assert.equal(expand(rule,tasks).length,3);
 const next=expand(rule,tasks,[],'2026-12-13');assert.equal(next.length,10);assert.equal(new Set(next.map(t=>t.id)).size,10);
});
test('selected weekdays repeat across year boundaries and preserve exact multi-block times',()=>{
 const r={...rule,startDate:'2026-12-28',weekdays:[1,3],category:'time',startTime:'10:37',endTime:'18:42'};
 const tasks=expand(r,[],[],'2027-01-03','2026-12-28');assert.deepEqual(tasks.map(t=>t.date),['2026-12-28','2026-12-30']);assert.ok(tasks.every(t=>t.startTime==='10:37'&&t.endTime==='18:42'));
});
test('missed unfinished occurrences return to DUMP while completed dates stay put',()=>{
 const tasks=expand();tasks[0].completed=true;const generated=expand(rule,tasks,[],'2026-12-13','2026-12-07');
 const history=updateHistory([],generated,'2026-12-07'),rolled=rollover(generated,'2026-12-07').tasks;
 assert.equal(rolled[0].date,'2026-12-04');assert.equal(rolled.find(t=>t.occurrenceDate==='2026-12-05').date,null);
 assert.equal(expand(rule,rolled,history,'2026-12-13','2026-12-07').length,generated.length);
});
test('deleted and moved occurrences are not regenerated and weekly reports count each occurrence once',()=>{
 const tasks=expand();const history=updateHistory([],tasks,'2026-12-04');const removed=tasks.slice(1);removed[0]={...removed[0],date:null,block:null};
 assert.equal(expand(rule,removed,history).length,2);
 assert.equal(expand(rule,[],[],undefined,undefined,new Set([occurrenceId(rule.id,'2026-12-04')])).length,2);
 const report=weeklyReport(history,'2026-11-30').find(c=>c.id==='deep');assert.equal(report.scheduled,3);
});
test('editing future occurrences preserves completed tasks, earlier dates and individual exceptions',()=>{
 const tasks=expand();tasks[0].completed=true;const r={...rule,title:'New title',block:'night'};
 const updated=updateSeriesOccurrences(tasks,r,'2026-12-05');assert.equal(updated[0].title,rule.title);assert.ok(updated.slice(1).every(t=>t.title==='New title'&&t.block==='night'));
 const stopped=updateSeriesOccurrences(updated,{...r,active:false},'2026-12-05');assert.equal(stopped.length,1);assert.equal(expand({...r,active:false},stopped).length,1);
});
test('converting an existing task retains its ID and recurrence identity survives older clients',()=>{
 const r={...rule,firstTaskId:'existing-task',firstDate:'2026-12-04'};const tasks=expand(r);assert.equal(tasks[0].id,'existing-task');
 assert.deepEqual(recurrenceOf({id:'existing-task'},[r]),{seriesId:r.id,occurrenceDate:r.firstDate});
 const records=recordsFromState({tasks});assert.equal(records.get('task:existing-task').data.seriesId,undefined);
 const plain=readBackup({version:2,tasks:[...records.values()].map(r=>r.data)}).tasks;
 assert.equal(recurrenceOf(plain[1]).seriesId,rule.id);assert.equal(recurrenceOf(plain[1]).occurrenceDate,'2026-12-05');
});
test('invalid repeat rules are rejected before they enter local state or backups',()=>{
 assert.deepEqual(readSeries(),[]);assert.equal(readSeries([rule])[0].title,rule.title);
 for(const bad of [{...rule,weekdays:[]},{...rule,weekdays:[7]},{...rule,weekdays:[1,1]},{...rule,startDate:'invalid'},{...rule,block:'invalid'},{...rule,category:'time',startTime:'25:00',endTime:'10:00'}])assert.throws(()=>readSeries([bad]));
});
