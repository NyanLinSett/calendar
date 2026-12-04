import test from 'node:test';
import assert from 'node:assert/strict';
import {CalendarSync} from '../dist/cloud-sync.js';
import {readBackup} from '../dist/core.js';
class Storage{data=new Map();getItem(k){return this.data.get(k)||null;}setItem(k,v){this.data.set(k,v);}}
globalThis.window={addEventListener(){},removeEventListener(){}};
globalThis.document={hidden:false,addEventListener(){},removeEventListener(){}};
Object.defineProperty(globalThis,'navigator',{value:{onLine:true},configurable:true});
const task={id:'a',title:'Calendar task',category:'academic',completed:false,date:null,block:null,order:0,createdAt:'2026-12-04T00:00:00Z',updatedAt:'2026-12-04T00:00:00Z',rolledFrom:null};
const snapshot=tasks=>({tasks,history:[]});
class Backend{
 rows=new Map();channels=[];writes=[];fullReads=0;
 client(){const backend=this;return {supabaseUrl:'https://test.invalid',channel(){const channel={callback:null,on(_e,_f,callback){this.callback=callback;return this;},subscribe(callback){callback('SUBSCRIBED');return this;}};backend.channels.push(channel);return channel;},removeChannel(c){backend.channels=backend.channels.filter(x=>x!==c);},from(){return{select(columns){return{eq(){return{order(){return{async range(){return{data:[...backend.rows.values()].map(({entity_key,version})=>({entity_key,version})),error:null};}};},async in(_name,keys){backend.fullReads++;return{data:keys.map(k=>backend.rows.get(k)),error:null};}};}};}};},async rpc(name,args){if(name==='calendar_access')return{data:true,error:null};backend.writes.push(args.changes);const written=[];for(const change of args.changes){const old=backend.rows.get(change.entity_key);const row={owner_id:'owner',entity_key:change.entity_key,kind:change.kind,data:{...(old?.data||{}),...change.patch},deleted:change.deleted,version:(old?.version||0)+1,last_mutation:change.mutation_id};backend.rows.set(row.entity_key,row);written.push(row);}for(const c of backend.channels)for(const row of written)queueMicrotask(()=>c.callback({new:row}));return{data:written,error:null};}};}
}
async function settle(...engines){for(let i=0;i<30;i++){await new Promise(resolve=>setImmediate(resolve));if(engines.every(e=>!e.busy&&!e.pending.size))return;}throw new Error('Sync did not settle');}
test('two devices import once and receive additions and completion through Realtime',async()=>{
  const b=new Backend();let firstState,secondState;
  const first=new CalendarSync(b.client(),{id:'owner'},{storage:new Storage(),onApply:s=>firstState=readBackup(s),onStatus(){},onConflict(){assert.fail('Unexpected conflict');}});
  const second=new CalendarSync(b.client(),{id:'owner'},{storage:new Storage(),onApply:s=>secondState=readBackup(s),onStatus(){},onConflict(){assert.fail('Unexpected conflict');}});
  try{
    await first.start(snapshot([task]));await settle(first);await second.start(snapshot([]));await settle(first,second);
    assert.equal(secondState.tasks.length,1);assert.equal(b.rows.size,1);
    first.capture(snapshot([{...firstState.tasks[0],completed:true}]));await first.flush();await settle(first,second);
    assert.equal(secondState.tasks[0].completed,true);assert.deepEqual(b.writes.at(-1)[0].patch,{completed:true});
    const added={...task,id:'b',title:'From the second device'};second.capture(snapshot([...secondState.tasks,added]));await second.flush();await settle(first,second);
    assert.equal(firstState.tasks.length,2);assert.equal(b.rows.size,2);
  }finally{first.stop();second.stop();}
});
test('offline changes persist in the queue and sync after reconnecting',async()=>{
  const b=new Backend(),storage=new Storage();let state;
  const e=new CalendarSync(b.client(),{id:'owner'},{storage,onApply:s=>state=readBackup(s),onStatus(){},onConflict(){}});
  try{await e.start(snapshot([task]));await settle(e);navigator.onLine=false;e.capture(snapshot([{...state.tasks[0],title:'Edited while offline'}]));await e.flush();assert.equal(e.pending.size,1);assert.equal(JSON.parse(storage.getItem(e.cacheKey)).pending.length,1);navigator.onLine=true;await e.online();await settle(e);assert.equal(b.rows.get('task:a').data.title,'Edited while offline');}finally{navigator.onLine=true;e.stop();}
});
test('weekly target stores sync, persist offline edits and never use the calendar RPC or cache',async()=>{
  const b=new Backend(),storage=new Storage(),c=b.client(),names=[],tables=[];
  const rpc=c.rpc,from=c.from;c.rpc=(name,args)=>{names.push(name);return rpc(name,args);};c.from=name=>{tables.push(name);return from(name);};
  const target={id:'goal',title:'Weekly outcome',week:'2026-11-30',completed:false,order:1,createdAt:'',updatedAt:''};let state;
  const options={table:'calendar_weekly_targets',rpc:'calendar_apply_target_changes',storage,onApply:s=>state=s,onStatus(){},onConflict(){assert.fail('Unexpected conflict');}};
  const e=new CalendarSync(c,{id:'owner'},options);
  try{
    await e.start({targets:[target]});await settle(e);
    navigator.onLine=false;e.capture({targets:[{...target,completed:true}]});await e.flush();assert.equal(e.pending.size,1);
    navigator.onLine=true;await e.online();await settle(e);
    assert.equal(b.rows.get('target:goal').data.completed,true);
    assert.equal(state.tasks.length,0);assert.equal(state.history.length,0);
    assert.ok(names.includes('calendar_apply_target_changes'));assert.ok(!names.includes('calendar_apply_changes'));
    assert.ok(tables.every(t=>t==='calendar_weekly_targets'));assert.match(e.cacheKey,/calendar.targets.v1/);
    e.stop();const fresh=new CalendarSync(b.client(),{id:'owner'},{...options,storage:new Storage()});
    try{await fresh.start({targets:[]});await settle(fresh);assert.equal(state.targets[0].completed,true);}finally{fresh.stop();}
  }finally{navigator.onLine=true;e.stop();}
});
