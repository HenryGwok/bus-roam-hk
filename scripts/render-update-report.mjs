import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const esc=s=>String(s??'').replaceAll('|','／').replaceAll('\n',' ');
const companies={KMB:'九巴',CTB:'城巴',NLB:'新大嶼山巴士',GMB:'綠色小巴'};
const regions={HKI:'港島',KLN:'九龍',NT:'新界'};
const clock=s=>(s>=86400?'翌日 ':'')+String(Math.floor(s/3600)%24).padStart(2,'0')+':'+String(Math.floor(s/60)%60).padStart(2,'0');
export function timetable(route,net,detail=false){
 if(!route.schedule?.length)return ['未提供時段'];
 return [...new Set(route.schedule.map(([id,a,b])=>{
  const c=net.calendar[id];const days=c?['一','二','三','四','五','六','日'].filter((_,i)=>c[i+2]).map(d=>'週'+d).join('、'):'按指定日期';
  const exceptions=Object.entries(net.exceptions?.[id]||{}).sort().map(([d,v])=>d+(v===1?'加開':'停開')).join('、');
  return days+' '+clock(a)+(a===b?'（單一開出時間）':'–'+clock(b))+(detail&&c?'；適用 '+c[0]+' 至 '+c[1]:'')+(exceptions?(detail?'；例外：'+exceptions:'（另有指定日期例外）'):'');
 }))].sort();
}
// Match occurrences in sequence, so repeated visits to a stop remain distinct.
export function stopEdits(a,b){
 const dp=Array.from({length:a.length+1},()=>new Uint32Array(b.length+1));
 for(let i=a.length-1;i>=0;i--)for(let j=b.length-1;j>=0;j--)dp[i][j]=same(a[i],b[j])?dp[i+1][j+1]+1:Math.max(dp[i+1][j],dp[i][j+1]);
 const removed=[],added=[];let i=0,j=0;
 while(i<a.length||j<b.length){if(i<a.length&&j<b.length&&same(a[i],b[j])){i++;j++;}else if(i<a.length&&(j===b.length||dp[i+1][j]>=dp[i][j+1]))removed.push(i++);else added.push(j++);}
 return {removed,added};
}
export async function renderReport({report,old,next,readOld,readNext}){
 const title=r=>esc((companies[r.company]||r.company)+(r.region?'・'+(regions[r.region]||r.region):'')+' '+r.number+'｜'+r.origin+' → '+r.destination+(r.special?'（特別班次）':''));
 const name=(n,id)=>esc(n.locations[id]?.[0]||id);
 const lines=['# 巴士及小巴資料更新報告','',new Date(report.created).toLocaleString('zh-HK',{timeZone:'Asia/Hong_Kong',hour12:false})+'（香港時間）','',
  `新增 ${report.added.length} 筆、移除 ${report.removed.length} 筆、修改 ${report.changed.length} 筆路線記錄；站點資料變動 ${report.stopChanges.length} 筆。方向及特別班次分開計算。`,'',
  '這是兩次資料快照的比較，日期為檢查時間，並非各項調整的生效日期。走線座標更新不等於巴士實際改道；時段指起點站開出時間，並非沿途站的到站時間。',''];
 const oldMap=new Map(old.routes.map(r=>[r.id,r])),newMap=new Map(next.routes.map(r=>[r.id,r]));
 for(const [heading,items,map]of [['新增路線記錄',report.added,newMap],['移除路線記錄',report.removed,oldMap]])if(items.length){lines.push('## '+heading,'');for(const r of items)lines.push('- '+title(map.get(r.id)));lines.push('');}
 const geometryOnly=[];
 for(const change of report.changed){
  const a=oldMap.get(change.id),b=newMap.get(change.id);
  const before=await readOld(change.id),after=await readNext(change.id);
  if(change.fields.length===1&&change.fields[0]==='geometry'){geometryOnly.push([title(b),before.coords.length,after.coords.length]);continue;}
  lines.push('## '+title(b),'');
  if(change.fields.includes('destination'))lines.push('- 終點名稱：'+esc(a.destination)+' → **'+esc(b.destination)+'**。這項欄位變更本身不能確認終點站是否搬遷。');
  if(change.fields.includes('stops')){
   const edits=stopEdits(before.stops.map(s=>[s.id,s.pick]),after.stops.map(s=>[s.id,s.pick]));
   lines.push('- 站序／上車資格資料有變更（舊 '+before.stops.length+' 站 → 新 '+after.stops.length+' 站）。');
   for(const i of edits.removed)lines.push('  - 舊序列移除：第 '+(i+1)+' 站「'+name(old,before.stops[i].id)+'」'+(before.stops[i].pick?'':'（不可上車）')+'。');
   for(const i of edits.added)lines.push('  - 新序列加入：第 '+(i+1)+' 站「'+name(next,after.stops[i].id)+'」'+(after.stops[i].pick?'':'（不可上車）')+'；位於「'+(i?name(next,after.stops[i-1].id):'起點')+'」與「'+(i+1<after.stops.length?name(next,after.stops[i+1].id):'終點')+'」之間。');
   lines.push('  - 同一站若同時列為移除及加入，可能是站序或上車資格改變，不能單憑此判定撤站。');
  }
  if(change.fields.includes('schedule')){
   const ta=timetable(a,old),tb=timetable(b,next);
   if(same(timetable(a,old,true),timetable(b,next,true)))lines.push('- 時段記錄有變更，但轉成服務日期及時間後相同，未見可辨識的營運時段調整。');
   else{lines.push('','| 更新前：服務日及起點站開出時段 | 更新後：服務日及起點站開出時段 |','|---|---|');for(let i=0;i<Math.max(ta.length,tb.length);i++)lines.push('| '+esc(ta[i]||'—')+' | '+esc(tb[i]||'—')+' |');lines.push('','時段按各版本的服務日分組列出；分組拆分／合併不一定代表營運時間改變。','','<details><summary>展開適用日期及例外日原始對照</summary>','','更新前：','',...timetable(a,old,true).map(x=>'- '+esc(x)),'','更新後：','',...timetable(b,next,true).map(x=>'- '+esc(x)),'','</details>','');}
  }
  if(change.fields.includes('geometry'))lines.push('- 地圖走線座標亦有更新；資料沒有提供可直接確認的改道路名。');
  if(b.source)lines.push('','[營辦商／運輸署路線資料]('+b.source+')');
  lines.push('');
 }
 if(geometryOnly.length){lines.push('## 只有地圖走線座標更新的路線','','以下路線的站序、時段及終點名稱未被本次報告標記為變更。座標點數可反映道路圖形資料變化，但不能據此判定改道，亦無法可靠還原「由哪條路改走哪條路」。','','| 路線及方向 | 這次更新 | 舊座標點數 | 新座標點數 |','|---|---|---:|---:|');for(const r of geometryOnly)lines.push('| '+[r[0],r[1]<2&&r[2]>=2?'補上可顯示的走線':r[2]<2?'走線暫不可顯示':'更新道路圖形資料',r[1],r[2]].join(' | ')+' |');lines.push('');}
 if(report.stopChanges.length){lines.push('## 站點資料變更','');for(const s of report.stopChanges){lines.push('- '+(!s.before?'新增站點資料':!s.after?'移除站點資料':'站名／座標更新')+'：'+esc((s.after||s.before)[0])+'。');if(s.before&&s.after)lines.push('  - 原資料：'+esc(s.before.join('，'))+'；新資料：'+esc(s.after.join('，'))+'。');}lines.push('');}
 lines.push('## 服務日曆','',report.calendarChanged?'服務日期／例外日資料有變更，請連同個別路線時段及來源公告核對。':'本次服務日曆沒有變更。','');
 return lines.join('\n');
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const [oldDir,newDir,reportPath,out]=process.argv.slice(2);
 if(!out)throw Error('Usage: render-update-report.mjs <old-data> <new-data> <report-json> <output-md>');
 const read=async f=>JSON.parse(await fs.readFile(f,'utf8'));
 const markdown=await renderReport({report:await read(reportPath),old:await read(oldDir+'/network.json'),next:await read(newDir+'/network.json'),readOld:id=>read(oldDir+'/routes/'+id+'.json'),readNext:id=>read(newDir+'/routes/'+id+'.json')});
 await fs.writeFile(out,markdown);
}
