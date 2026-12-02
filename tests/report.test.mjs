import {test} from 'node:test';
import assert from 'node:assert/strict';
import {stopEdits,timetable,renderReport} from '../scripts/render-update-report.mjs';
test('stop changes preserve repeated visits and boarding eligibility',()=>{
 assert.deepEqual(stopEdits([['a',1],['b',1],['a',1]],[['a',1],['x',1],['b',1],['a',1]]),{removed:[],added:[1]});
 assert.deepEqual(stopEdits([['a',1]],[['a',0]]),{removed:[0],added:[0]});
});
test('timetable handles next-day times and calendar IDs without inventing differences',()=>{
 const net={calendar:{a:['20260101','20991231',1,0,0,0,0,0,0],b:['20260101','20991231',1,0,0,0,0,0,0]},exceptions:{}};
 assert.deepEqual(timetable({schedule:[['a',20100,87000]]},net),timetable({schedule:[['b',20100,87000]]},net));
 assert.match(timetable({schedule:[['a',20100,87000]]},net)[0],/翌日 00:10/);
});
test('new geometry is described as available mapping, not a confirmed diversion',async()=>{
 const r={id:'a',number:'1',company:'KMB',origin:'甲',destination:'乙'};
 const net={routes:[r],locations:{}};
 const text=await renderReport({report:{created:'2026-11-30T00:00:00Z',added:[],removed:[],changed:[{id:'a',fields:['geometry']}],stopChanges:[],calendarChanged:false},old:net,next:net,readOld:async()=>({coords:[]}),readNext:async()=>({coords:[[1,2],[3,4]]})});
 assert.match(text,/補上可顯示的走線/);assert.match(text,/不能據此判定改道/);
});
