const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export function diffFields(before={},after={}){
  const patch={};for(const key of new Set([...Object.keys(before),...Object.keys(after)])){
    if(key==='updatedAt')continue;
    if(!equal(before[key],after[key]))patch[key]=after[key]??null;
  }return patch;
}
export function recordsFromState(state){
  const result=new Map();
  for(const [kind,items] of [['task',state.tasks],['history',state.history],['target',state.targets],['series',state.series]])for(const data of items||[]){const key=`${kind}:${data.id}`;const {seriesId,occurrenceDate,...plain}=data;result.set(key,{entity_key:key,kind,data:kind==='task'?plain:data,deleted:false});}
  return result;
}
export function overlayRecords(base,pending){
  const result=new Map(base);
  for(const [key,intent] of pending){const row=base.get(key);result.set(key,{...row,entity_key:key,kind:intent.kind,data:{...(row?.data||{}),...intent.patch},deleted:intent.deleted});}
  return new Map([...result].filter(([,row])=>!row.deleted));
}
export function stateFromRecords(records){
  const tasks=[],history=[],targets=[],series=[];for(const row of records.values())if(!row.deleted)(row.kind==='task'?tasks:row.kind==='target'?targets:row.kind==='series'?series:history).push(row.kind==='task'?{date:null,block:null,...row.data}:row.data);
  return {version:2,tasks,history,targets,series};
}
export function captureChanges(base,pending,previous,next,id,inFlight=new Set()){
  const result=new Map(pending);
  for(const key of new Set([...previous.keys(),...next.keys()])){
    const before=previous.get(key),after=next.get(key),old=result.get(key),remote=base.get(key);
    if(!before&&!after)continue;
    const patch=diffFields(before?.data,after?.data);
    if(before&&after&&!Object.keys(patch).length)continue;
    if(!before&&!after)continue;
    const deleted=!after;
    if(deleted&&!remote&&!inFlight.has(key)){result.delete(key);continue;}
    const combined={...(old?.patch||{}),...(after?patch:{})};
    const baseData=old?.base_data||remote?.data||{};
    for(const field of Object.keys(combined))if(equal(combined[field],baseData[field]))delete combined[field];
    if(!deleted&&!Object.keys(combined).length&&remote&&!remote.deleted){result.delete(key);continue;}
    result.set(key,{entity_key:key,kind:after?.kind||before.kind,base_version:old?.base_version??remote?.version??0,base_data:baseData,patch:combined,deleted,mutation_id:id(),desired:after?.data||before.data});
  }
  return result;
}
export function acknowledge(base,pending,sent,rows,id){
  const nextBase=new Map(base),nextPending=new Map(pending),sentByKey=new Map(sent.map(s=>[s.entity_key,s]));
  for(const row of rows){
    const old=nextBase.get(row.entity_key);if(!old||row.version>=old.version)nextBase.set(row.entity_key,row);
    const current=nextPending.get(row.entity_key),original=sentByKey.get(row.entity_key);
    if(!current||!original)continue;
    if(current.mutation_id===original.mutation_id){nextPending.delete(row.entity_key);continue;}
    const patch=diffFields(original.desired,current.desired);
    if(!Object.keys(patch).length&&current.deleted===row.deleted){nextPending.delete(row.entity_key);continue;}
    nextPending.set(row.entity_key,{...current,base_version:row.version,base_data:row.data,patch,mutation_id:id(),desired:{...row.data,...patch}});
  }
  return {base:nextBase,pending:nextPending};
}
