import test from 'node:test';
import assert from 'node:assert/strict';
import {singaporeDate,addDays,monday,validDate,rollover,validateBackup,mergeTasks,moveTask,CATEGORIES,bestBlock,validTimeWindow,readBackup,updateHistory,weeklyReport,matchesTypes,parseTimeInput,spannedBlocks} from '../dist/core.js';

const task=(id,extra={})=>({id,title:'A task',category:'academic',completed:false,date:null,block:null,order:0,createdAt:'2026-12-01T00:00:00Z',updatedAt:'2026-12-01T00:00:00Z',...extra});
test('Singapore date changes at 16:00 UTC, independent of device timezone',()=>{
  assert.equal(singaporeDate(new Date('2026-12-03T15:59:59Z')),'2026-12-03');
  assert.equal(singaporeDate(new Date('2026-12-03T16:00:00Z')),'2026-12-04');
});
test('Monday weeks cross month and year boundaries correctly',()=>{
  assert.equal(monday('2027-01-03'),'2026-12-28');
  assert.equal(monday('2026-12-07'),'2026-12-07');
  assert.equal(addDays('2028-02-28',1),'2028-02-29');
  assert.equal(addDays('2026-12-31',1),'2027-01-01');
  assert.equal(validDate('2026-02-30'),false);
});
test('rollover recovers all missed days but preserves completed and future work',()=>{
  const items=[task('past',{date:'2026-11-29',block:'morning'}),task('done',{date:'2026-12-02',block:'night',completed:true}),task('today',{date:'2026-12-03',block:'morning'}),task('future',{date:'2026-12-04',block:'afternoon'}),task('dump')];
  const result=rollover(items,'2026-12-03');
  assert.equal(result.count,1);assert.equal(result.tasks[0].date,null);assert.equal(result.tasks[0].block,null);assert.equal(result.tasks[0].rolledFrom,'2026-11-29');
  assert.deepEqual(result.tasks.slice(1),items.slice(1));
  assert.equal(items[0].date,'2026-11-29');
  assert.equal(rollover(result.tasks,'2026-12-03').count,0);
});
test('moves remove a task from DUMP and support exact order within a block',()=>{
  let tasks=[task('a'),task('b',{date:'2026-12-03',block:'morning',order:0}),task('c',{date:'2026-12-03',block:'morning',order:1})];
  tasks=moveTask(tasks,'a','2026-12-03','morning','c');
  assert.deepEqual(tasks.filter(t=>t.date).sort((a,b)=>a.order-b.order).map(t=>t.id),['b','a','c']);
  tasks=moveTask(tasks,'b','2026-12-03','morning');
  assert.deepEqual(tasks.filter(t=>t.date).sort((a,b)=>a.order-b.order).map(t=>t.id),['a','c','b']);
  tasks=moveTask(tasks,'a',null,null);assert.equal(tasks.find(t=>t.id==='a').block,null);
});
test('backup validation rejects corrupt categories, dates, duplicate IDs, and positions',()=>{
  const good={version:1,tasks:[task('a',{title:'A very long task\nwith multiple lines'})]};
  assert.equal(validateBackup(good)[0].title,good.tasks[0].title);
  for(const invalid of [{category:'unknown'},{date:'2026-02-30',block:'morning'},{date:null,block:'morning'},{title:'  '},{completed:'yes'}])assert.throws(()=>validateBackup({version:1,tasks:[task('a',invalid)]}));
  assert.throws(()=>validateBackup({version:1,tasks:[task('a'),task('a')]}));
  assert.throws(()=>validateBackup({version:3,tasks:[]}));
});
test('merging preserves local edits newer than a backup and adds missing tasks',()=>{
  const current=[task('a',{title:'Newer local title',updatedAt:'2026-12-03T12:00:00Z'}),task('b')];
  let merged=mergeTasks(current,[task('a'),task('c')]);
  assert.equal(merged.length,3);assert.equal(merged.find(t=>t.id==='a').title,'Newer local title');
  merged=mergeTasks(merged,[task('b',{title:'Newer backup title',updatedAt:'2026-12-04T00:00:00Z'})]);
  assert.equal(merged.find(t=>t.id==='b').title,'Newer backup title');
});

test('each task type has a unique color, including red for Time',()=>{
  assert.equal(new Set(CATEGORIES.map(c=>c.color)).size,CATEGORIES.length);
  assert.equal(CATEGORIES.find(c=>c.id==='time').color,'red');
});
test('time windows map to greatest overlap, or the next block in a gap',()=>{
  for(const [start,end,expected] of [['10:15','11:00','morning'],['12:30','13:30','afternoon'],['15:00','15:20','evening'],['17:30','18:00','night'],['08:00','09:00','morning'],['21:00','22:00','night'],['10:00','16:00','morning'],['13:00','16:00','afternoon'],['23:00','01:00','night']])assert.equal(bestBlock(start,end),expected,`${start}–${end}`);
  assert.equal(validTimeWindow('24:00','25:00'),false);
  assert.equal(validTimeWindow('12:30','12:30'),false);
  assert.equal(validTimeWindow('23:30','00:30'),true);
});
test('Time drag assigns the correct block without changing the exact times',()=>{
  const t=task('meeting',{category:'time',startTime:'12:30',endTime:'13:30'});
  const moved=moveTask([t],'meeting','2026-12-04','morning')[0];
  assert.equal(moved.block,'afternoon');assert.equal(moved.date,'2026-12-04');assert.equal(moved.startTime,'12:30');assert.equal(moved.endTime,'13:30');
  const returned=moveTask([moved],'meeting',null,null)[0];assert.equal(returned.block,null);assert.equal(returned.startTime,'12:30');
});
test('past Time events remain on the calendar even without a checkmark',()=>{
  const meeting=task('meeting',{category:'time',date:'2026-12-02',block:'afternoon',startTime:'12:30',endTime:'13:30'});
  const result=rollover([meeting,task('work',{date:'2026-12-02',block:'morning'})],'2026-12-04');
  assert.equal(result.count,1);assert.equal(result.tasks[0].date,'2026-12-02');assert.equal(result.tasks[1].date,null);
});
test('multiple type selections match any selected type, with no selection meaning all',()=>{
  assert.equal(matchesTypes(task('a'),['academic','time']),true);
  assert.equal(matchesTypes(task('t',{category:'time'}),['academic','time']),true);
  assert.equal(matchesTypes(task('d',{category:'deep'}),['academic','time']),false);
  assert.equal(matchesTypes(task('d',{category:'deep'}),[]),true);
});
test('weekly progress gives 4/5 and keeps task titles for inspection',()=>{
  const tasks=Array.from({length:5},(_,i)=>task(`a${i}`,{title:`Task ${i}`,date:'2026-12-04',block:'morning',completed:i<4}));
  const report=weeklyReport(updateHistory([],tasks,'2026-12-04'),'2026-11-30');
  const academic=report.find(c=>c.id==='academic');assert.equal(academic.completed,4);assert.equal(academic.scheduled,5);assert.equal(academic.tasks.length,5);
  assert.equal(report.find(c=>c.id==='time').scheduled,0);
});
test('rearranging the same task within a week counts once; DUMP and deletion preserve the plan',()=>{
  let tasks=[task('a',{date:'2026-12-03',block:'morning'})],history=updateHistory([],tasks,'2026-12-03');
  tasks=moveTask(tasks,'a','2026-12-04','night');history=updateHistory(history,tasks,'2026-12-04');
  assert.equal(history.length,1);assert.equal(history[0].date,'2026-12-04');
  tasks=moveTask(tasks,'a',null,null);history=updateHistory(history,tasks,'2026-12-04');assert.equal(history.length,1);
  history=updateHistory(history,[],'2026-12-04');assert.equal(history.length,1);assert.equal(history[0].completed,false);
});
test('ticking an unscheduled task that was planned this week updates weekly progress',()=>{
  let tasks=[task('a',{date:'2026-12-03',block:'morning'})],history=updateHistory([],tasks,'2026-12-03');
  tasks=rollover(tasks,'2026-12-04').tasks;tasks[0]={...tasks[0],completed:true};
  history=updateHistory(history,tasks,'2026-12-04',{seedRolled:true});assert.equal(history[0].completed,true);
});
test('midnight rollover keeps the weekly denominator while closed weeks retain outcomes',()=>{
  let tasks=[task('a',{date:'2026-12-06',block:'morning'})],history=updateHistory([],tasks,'2026-12-06');
  tasks=rollover(tasks,'2026-12-07').tasks;tasks=moveTask(tasks,'a','2026-12-07','afternoon');
  history=updateHistory(history,tasks,'2026-12-07');assert.equal(history.length,2);
  tasks[0]={...tasks[0],completed:true};history=updateHistory(history,tasks,'2026-12-07');
  assert.equal(weeklyReport(history,'2026-11-30')[0].completed,0);assert.equal(weeklyReport(history,'2026-12-07')[0].completed,1);
});
test('V1 backups migrate; V2 backups round-trip times and report history',()=>{
  const legacy=readBackup({version:1,tasks:[task('legacy',{date:'2026-12-04',block:'morning'})]});assert.equal(legacy.tasks.length,1);assert.equal(legacy.history.length,0);
  const tasks=[task('m',{category:'time',startTime:'12:30',endTime:'13:30',date:'2026-12-04',block:'afternoon'})];
  const history=updateHistory([],tasks,'2026-12-04');
  const restored=readBackup(JSON.parse(JSON.stringify({version:2,tasks,history})));assert.deepEqual(restored.history,history);assert.equal(restored.tasks[0].startTime,'12:30');
  assert.throws(()=>readBackup({version:2,tasks:[task('bad',{category:'time'})]}));
  assert.throws(()=>readBackup({version:2,tasks,history:[history[0],history[0]]}));
});
test('legacy rolled-over tasks can seed known history without inventing a block',()=>{
  const tasks=[task('a',{rolledFrom:'2026-12-03'})];const history=updateHistory([],tasks,'2026-12-04',{seedRolled:true});
  assert.equal(history[0].date,'2026-12-03');assert.equal(history[0].block,null);
  assert.equal(readBackup({version:2,tasks,history}).history[0].block,null);
});

test('24-hour entry accepts hour-only, colon, and compact times without AM/PM',()=>{
  for(const [input,expected] of [['9','09:00'],['21','21:00'],['0','00:00'],['23','23:00'],['9:17','09:17'],['21:30','21:30'],['2130','21:30'],['930','09:30']])assert.equal(parseTimeInput(input),expected);
  for(const input of ['24','25:00','21:60','9pm','9 am','','-1','12:30:00'])assert.equal(parseTimeInput(input),null);
});

test('long Time tasks span linked blocks, including the requested four-block class',()=>{
  assert.deepEqual(spannedBlocks('10:30','18:30'),['morning','afternoon','evening','night']);
  assert.deepEqual(spannedBlocks('10:30','16:30'),['morning','afternoon','evening']);
  assert.deepEqual(spannedBlocks('13:30','16:30'),['afternoon','evening']);
  assert.deepEqual(spannedBlocks('12:30','13:30'),['afternoon']);
  assert.deepEqual(spannedBlocks('13:30','15:00'),['afternoon']);
  assert.deepEqual(spannedBlocks('23:00','01:00'),['night']);
});
test('multi-block Time task remains one scheduled task in weekly progress',()=>{
  const t=task('class',{category:'time',startTime:'10:30',endTime:'18:30',date:'2026-12-04',block:'morning'});
  let history=updateHistory([],[t],'2026-12-04');
  assert.equal(weeklyReport(history,'2026-11-30').find(c=>c.id==='time').scheduled,1);
  history=updateHistory(history,[{...t,completed:true}],'2026-12-04');
  const report=weeklyReport(history,'2026-11-30').find(c=>c.id==='time');assert.equal(report.completed,1);assert.equal(report.scheduled,1);
});
