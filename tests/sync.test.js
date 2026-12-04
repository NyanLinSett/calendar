import test from 'node:test';
import assert from 'node:assert/strict';
import {diffFields,recordsFromState,overlayRecords,stateFromRecords,captureChanges,acknowledge} from '../dist/sync-core.js';
let seq=0;const id=()=>`mutation-${++seq}`;
const task={id:'a',title:'Original',category:'academic',completed:false,date:null,block:null,updatedAt:'old'};
const row=(data=task,version=1)=>({entity_key:'task:a',kind:'task',data,version,deleted:false});
const base=new Map([['task:a',row()]]);
const snapshot=data=>recordsFromState({tasks:[data],history:[]});
test('sync patches send changed fields rather than the full calendar',()=>{
  assert.deepEqual(diffFields(task,{...task,completed:true,updatedAt:'new'}),{completed:true});
  const pending=captureChanges(base,new Map(),snapshot(task),snapshot({...task,completed:true}),id);
  assert.deepEqual(pending.get('task:a').patch,{completed:true});assert.equal(pending.get('task:a').base_version,1);
});
test('remote edits to another field are preserved while local work is queued',()=>{
  const pending=captureChanges(base,new Map(),snapshot(task),snapshot({...task,completed:true}),id);
  const remote=new Map([['task:a',row({...task,title:'Remote title'},2)]]);
  const state=stateFromRecords(overlayRecords(remote,pending));assert.equal(state.tasks[0].title,'Remote title');assert.equal(state.tasks[0].completed,true);
});
test('editing again during a save queues only the edits made since that save',()=>{
  const first=captureChanges(base,new Map(),snapshot(task),snapshot({...task,completed:true}),id),sent=[...first.values()];
  const second=captureChanges(base,first,snapshot({...task,completed:true}),snapshot({...task,completed:true,title:'New title'}),id);
  const ack=row({...task,completed:true,category:'studying'},2);
  const result=acknowledge(base,second,sent,[ack],id);
  assert.deepEqual(result.pending.get('task:a').patch,{title:'New title'});
  assert.equal(stateFromRecords(overlayRecords(result.base,result.pending)).tasks[0].category,'studying');
});
test('acknowledging a save clears exactly the acknowledged mutation',()=>{
  const pending=captureChanges(base,new Map(),snapshot(task),snapshot({...task,completed:true}),id);
  const result=acknowledge(base,pending,[...pending.values()],[row({...task,completed:true},2)],id);assert.equal(result.pending.size,0);
});
test('unsaved creates can be cancelled; in-flight creates are deleted after their acknowledgement',()=>{
  const empty=new Map(),created=captureChanges(empty,empty,empty,snapshot(task),id);
  assert.equal(captureChanges(empty,created,snapshot(task),empty,id).size,0);
  const removed=captureChanges(empty,created,snapshot(task),empty,id,new Set(['task:a']));
  const result=acknowledge(empty,removed,[...created.values()],[row()],id);
  assert.equal(result.pending.get('task:a').deleted,true);assert.equal(result.pending.get('task:a').base_version,1);
  assert.equal(stateFromRecords(overlayRecords(result.base,result.pending)).tasks.length,0);
});
test('task deletions do not delete weekly history records',()=>{
  const history={id:'a:2026-11-30',taskId:'a',week:'2026-11-30',date:'2026-12-04',block:'morning',title:'Original',category:'academic',completed:false};
  const prev=recordsFromState({tasks:[task],history:[history]}),b=new Map([...prev].map(([k,v])=>[k,{...v,version:1}]));
  const pending=captureChanges(b,new Map(),prev,recordsFromState({tasks:[],history:[history]}),id);
  assert.deepEqual([...pending.keys()],['task:a']);assert.equal(pending.get('task:a').deleted,true);
});

test('new DUMP records preserve explicit null calendar positions through server acknowledgement',()=>{
  const empty=new Map(),pending=captureChanges(empty,empty,empty,snapshot(task),id);
  assert.equal(pending.get('task:a').patch.date,null);
  assert.equal(pending.get('task:a').patch.block,null);
});

test('existing DUMP records without position fields can still be read',()=>{
  const {date,block,...legacy}=task;
  const state=stateFromRecords(new Map([['task:a',row(legacy)]]));
  assert.equal(state.tasks[0].date,null);assert.equal(state.tasks[0].block,null);
});
