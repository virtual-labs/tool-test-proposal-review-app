import {picSummaryTables} from './pic-summary-fixture.js';
import {payload} from './fixtures.js';
// Test-only server. The mailbox exists only here, never in the deployed API.
import {MemorySheets,MemoryCoordination,settings as base} from './fixtures.js';
import {Auth} from '../src/auth.js';
import {Portal} from '../src/service.js';
import {createHandler} from '../src/http.js';
import {createPortalServer} from '../src/app-server.js';
const settings={...base,origin:'http://127.0.0.1:3001'},sheets=new MemorySheets(),coordination=new MemoryCoordination(),outbox=[];
const auth=new Auth(settings,sheets,coordination,async(_settings,message)=>outbox.push(message)),portal=new Portal(settings,sheets,coordination,auth);
const handler=createHandler({settings,sheets,coordination,auth,portal});
const server=await createPortalServer(handler,{beforeRequest:async(req,res)=>{
  const url=new URL(req.url,settings.origin);
  if(url.pathname==='/__test/mailbox'){
    const mail=outbox.filter(message=>message.to===url.searchParams.get('email')).at(-1);
    res.setHeader('Content-Type','application/json');res.end(JSON.stringify({code:mail?.body.match(/code is (\d{6})/)?.[1]}));return true;
  }
  if(url.pathname==='/__test/reset'&&req.method==='POST'){
    coordination.data.clear();coordination.limits.clear();outbox.length=0;
    const fresh=new MemorySheets();sheets.data=fresh.data;
    if(url.searchParams.get('sets')==='true'){
      const rows=sheets.data.sheets.find(s=>s.properties.title==='Proposals').data[0].rowData;
      rows[1].values[0]={effectiveValue:{stringValue:'A_P1'}};
      rows[2].values[0]={effectiveValue:{stringValue:'B_P2'}};
      if(url.searchParams.get('own')==='true'){
        const index=rows[0].values.findIndex(v=>v.effectiveValue.stringValue==='Assigned LDC');
        rows[2].values[index]={effectiveValue:{stringValue:'Reviewer'}};
      }
    }
    if(url.searchParams.get('domains')==='true'){
      const rows=sheets.data.sheets.find(s=>s.properties.title==='Proposals').data[0].rowData;
      const col=name=>rows[0].values.findIndex(v=>v.effectiveValue.stringValue===name);
      rows[2].values[col('Domain')]={effectiveValue:{stringValue:'ECE'}};
      for(const row of rows.slice(1))row.values[col('Status')]={effectiveValue:{stringValue:'Reviewed'}};
    }
    if(url.searchParams.get('many')==='true'){
      const rows=sheets.data.sheets.find(s=>s.properties.title==='Proposals').data[0].rowData;
      for(let i=3;i<=40;i++){const row=structuredClone(rows[1]);row.values[0]={effectiveValue:{stringValue:'A_P'+i}};rows.push(row);}
    }
    if(url.searchParams.get('picSummary')==='true')sheets.data=payload(picSummaryTables());
    res.end('reset');return true;
  }
  if(url.pathname==='/__test/clear-limits'&&req.method==='POST'){
    for(const key of coordination.data.keys())if(key.startsWith('otp-cooldown:'))coordination.data.delete(key);coordination.limits.clear();res.end('cleared');return true;
  }
  if(url.pathname==='/__test/expire'&&req.method==='POST'){
    for(const key of coordination.data.keys())if(key.startsWith('session:'))coordination.data.delete(key);
    res.end('expired');return true;
  }
  return false;
}});
server.listen(3001,'127.0.0.1');
