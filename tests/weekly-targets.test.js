import test from 'node:test';
import assert from 'node:assert/strict';
import {readTargets,targetsForWeek} from '../dist/weekly-targets.js';
import {recordsFromState,stateFromRecords,overlayRecords,captureChanges} from '../dist/sync-core.js';
const target={id:'goal',title:'Finish the first draft',week:'2026-12-28',completed:false,order:1,createdAt:'2026-12-04T00:00:00Z',updatedAt:'2026-12-04T00:00:00Z'};
test('weekly targets follow the Monday week across year boundaries and remain in past weeks',()=>{
  const targets=[target,{...target,id:'next',week:'2027-01-04'}];
  assert.deepEqual(targetsForWeek(targets,'2027-01-03'),[target]);
  assert.equal(targetsForWeek(targets,'2027-01-04')[0].id,'next');
  assert.equal(targetsForWeek(targets,'2026-12-21').length,0);
  assert.equal(targets.length,2);
});
test('target backups validate duplicate IDs, title limits, completion and Monday dates',()=>{
  assert.deepEqual(readTargets(),[]);assert.deepEqual(readTargets([target]),[target]);
  for(const bad of [[target,target],[{...target,week:'2026-12-29'}],[{...target,completed:1}],[{...target,title:' '}],[{...target,title:'x'.repeat(501)}]])assert.throws(()=>readTargets(bad));
});
test('weekly targets remain independent of calendar tasks and scheduling history',()=>{
  const records=recordsFromState({targets:[target]});
  assert.deepEqual([...records.keys()],['target:goal']);
  const snapshot=stateFromRecords(records);assert.equal(snapshot.tasks.length,0);assert.equal(snapshot.history.length,0);assert.deepEqual(readTargets(snapshot.targets),[target]);
  const base=new Map([...records].map(([key,r])=>[key,{...r,version:1}]));
  const next=recordsFromState({targets:[{...target,completed:true}]});
  const pending=captureChanges(base,new Map(),records,next,()=> 'mutation');
  assert.deepEqual(pending.get('target:goal').patch,{completed:true});
  assert.equal(stateFromRecords(overlayRecords(base,pending)).targets[0].completed,true);
});
