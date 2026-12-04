import {recordsFromState,overlayRecords,stateFromRecords,captureChanges,acknowledge,diffFields} from './sync-core.js';
export class CalendarSync {
  constructor(client,user,{onApply,onStatus,onConflict,storage=localStorage,table='calendar_entries',rpc='calendar_apply_changes'}){
    Object.assign(this,{client,user,onApply,onStatus,onConflict,storage,table,rpc});this.base=new Map();this.pending=new Map();this.visible=new Map();this.sent=new Set();this.inFlight=new Set();this.stopped=false;this.ready=false;this.busy=false;this.blocked=false;this.retry=1000;
    this.cacheKey=`${table==='calendar_entries'?'calendar.sync.v1':table==='calendar_weekly_targets'?'calendar.targets.v1':'calendar.series.v1'}:${client.supabaseUrl}:${user.id}`;
    try{const saved=JSON.parse(storage.getItem(this.cacheKey)||'null');if(saved){this.base=new Map(saved.base);this.pending=new Map(saved.pending);this.visible=overlayRecords(this.base,this.pending);}}catch{onStatus('error','Could not read the sync cache. Export a backup before clearing browser data.');}
    this.online=()=>this.pull().then(()=>this.flush()).catch(e=>this.failed(e));window.addEventListener('online',this.online);
    this.focus=()=>{if(!document.hidden)this.online();};document.addEventListener('visibilitychange',this.focus);
  }
  save(){try{this.storage.setItem(this.cacheKey,JSON.stringify({base:[...this.base],pending:[...this.pending]}));}catch{this.onStatus('error','Sync changes could not be saved on this device. Keep the app open and export a backup.');}}
  emit(origin){this.visible=overlayRecords(this.base,this.pending);this.save();this.onApply(stateFromRecords(this.visible),origin);}
  async start(local){
    const {data:allowed,error}=await this.client.rpc('calendar_access');if(error)throw error;if(!allowed)throw new Error('This account does not have access to this calendar.');
    this.channel=this.client.channel(`${this.table}:${this.user.id}`).on('postgres_changes',{event:'*',schema:'public',table:this.table,filter:`owner_id=eq.${this.user.id}`},payload=>{
      const row=payload.new;if(!row?.entity_key)return;const old=this.base.get(row.entity_key);if(old&&old.version>=row.version)return;
      this.base.set(row.entity_key,row);if(this.ready)this.emit(this.sent.has(row.last_mutation)?'ack':'remote');
    }).subscribe(status=>{if(status==='SUBSCRIBED'&&this.ready)this.online();});
    await this.pull(false);
    // Cloud records win matching IDs. Previously local-only records are imported once.
    const combined=overlayRecords(this.base,this.pending),initial=recordsFromState(local);
    for(const [key,row] of initial)if(!this.base.has(key)&&!combined.has(key))combined.set(key,row);
    this.pending=captureChanges(this.base,this.pending,overlayRecords(this.base,this.pending),combined,()=>crypto.randomUUID());
    this.ready=true;this.emit('initial');this.flush();
  }
  capture(state){if(!this.ready||this.stopped)return;const next=recordsFromState(state);this.pending=captureChanges(this.base,this.pending,this.visible,next,()=>crypto.randomUUID(),this.inFlight);this.visible=overlayRecords(this.base,this.pending);this.save();clearTimeout(this.timer);this.onStatus(this.pending.size?'saving':'synced');this.timer=setTimeout(()=>this.flush(),150);}
  async pull(emit=true){
    if(this.stopped)return;const headers=[];
    for(let offset=0;;offset+=1000){const {data,error}=await this.client.from(this.table).select('entity_key,version').eq('owner_id',this.user.id).order('entity_key').range(offset,offset+999);if(error)throw error;headers.push(...data);if(data.length<1000)break;}
    const changed=headers.filter(r=>!this.base.has(r.entity_key)||this.base.get(r.entity_key).version!==r.version).map(r=>r.entity_key);
    for(let i=0;i<changed.length;i+=100){const {data,error}=await this.client.from(this.table).select('*').eq('owner_id',this.user.id).in('entity_key',changed.slice(i,i+100));if(error)throw error;for(const row of data){const old=this.base.get(row.entity_key);if(!old||row.version>=old.version)this.base.set(row.entity_key,row);}}
    if(this.ready&&emit&&changed.length)this.emit('remote');
  }
  async flush(){
    if(!this.ready||this.stopped||this.busy||this.blocked)return;
    if(!navigator.onLine){this.onStatus('offline');return;}
    if(!this.pending.size){this.onStatus('synced');return;}
    this.busy=true;this.onStatus('saving');
    const batch=[...this.pending.values()].slice(0,100);for(const x of batch){this.sent.add(x.mutation_id);this.inFlight.add(x.entity_key);}
    try{
      const {data,error}=await this.client.rpc(this.rpc,{changes:batch.map(({desired,...x})=>x)});
      if(error){if(error.message?.includes('CALENDAR_CONFLICT')){this.blocked=true;this.conflictKey=error.details;await this.pull();this.onStatus('conflict');this.onConflict(this.affectedChanges());return;}throw error;}
      const result=acknowledge(this.base,this.pending,batch,data,()=>crypto.randomUUID());this.base=result.base;this.pending=result.pending;this.retry=1000;this.emit('ack');
    }catch(e){this.failed(e);}finally{this.busy=false;this.inFlight.clear();}
    if(!this.blocked&&this.pending.size&&!this.retryTimer)setTimeout(()=>this.flush(),0);else if(!this.pending.size)this.onStatus('synced');
  }
  failed(error){if(this.stopped)return;this.onStatus('offline',error.message);if(!this.retryTimer)this.retryTimer=setTimeout(()=>{this.retryTimer=null;this.retry=Math.min(this.retry*2,30000);this.online();},this.retry);}
  affectedChanges(){
    const conflict=this.pending.get(this.conflictKey);if(!conflict)return [...this.pending.values()];
    const taskId=conflict.kind==='history'?conflict.desired.taskId:conflict.desired.id;
    return [...this.pending.values()].filter(x=>(x.kind==='history'?x.desired.taskId:x.desired.id)===taskId);
  }
  async resolve(useLocal){
    await this.pull(false);this.storage.setItem(`${this.cacheKey}:conflict-backup`,JSON.stringify([...this.pending]));
    for(const intent of this.affectedChanges()){const key=intent.entity_key;if(useLocal){const remote=this.base.get(key);this.pending.set(key,{...intent,base_version:remote?.version||0,base_data:remote?.data||{},mutation_id:crypto.randomUUID()});}else this.pending.delete(key);}
    this.blocked=false;this.emit('ack');this.flush();
  }
  stop(){this.stopped=true;clearTimeout(this.timer);clearTimeout(this.retryTimer);window.removeEventListener('online',this.online);document.removeEventListener('visibilitychange',this.focus);if(this.channel)this.client.removeChannel(this.channel);this.save();}
}
