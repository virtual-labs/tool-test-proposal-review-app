import {picSummaryTables} from './pic-summary-fixture.js';
// Test-only server. The mailbox exists only here, never in the deployed API.
import {TestDatabase,MemoryCoordination,fixtureTables,settings as base} from './fixtures.js';
import {Auth} from '../src/auth.js';
import {Portal} from '../src/service.js';
import {createHandler} from '../src/http.js';
import {createPortalServer} from '../src/app-server.js';
const settings={...base,origin:'http://127.0.0.1:3001'},data=new TestDatabase(),coordination=new MemoryCoordination(),outbox=[];
const auth=new Auth(settings,coordination,async(_settings,message)=>outbox.push(message)),portal=new Portal(settings,data,auth);
const handler=createHandler({settings,data,coordination,auth,portal});
const server=await createPortalServer(handler,{beforeRequest:async(req,res)=>{
  const url=new URL(req.url,settings.origin);
  if(url.pathname==='/__test/mailbox'){
    const mail=outbox.filter(message=>message.to===url.searchParams.get('email')).at(-1);
    res.setHeader('Content-Type','application/json');res.end(JSON.stringify({code:mail?.body.match(/code is (\d{6})/)?.[1]}));return true;
  }
  if(url.pathname==='/__test/reset'&&req.method==='POST'){
    coordination.data.clear();coordination.limits.clear();outbox.length=0;
    // Each reset loads a fresh test database with the data set the test asks for.
    const option=name=>url.searchParams.get(name)==='true';
    let tables=fixtureTables();
    const proposals=tables.Proposals,col=name=>proposals[0].indexOf(name);
    if(option('sets')){
      proposals[2][col('Proposal ID')]='B_P2';
      if(option('own'))proposals[2][col('Assigned LDC')]='Reviewer';
    }
    if(option('domains')){
      // Both proposals reviewed, the second in another domain.
      proposals[2][col('Domain')]='ECE';
      const reviews=tables['Completed Reviews'],rh=reviews[0];
      for(const [id,email,name] of [['A_P1','ldc@example.com','Reviewer'],['A_P2','other@example.com','Other']]){
        const review={'Review ID':'review-'+id,'Proposal ID':id,'Reviewer Email':email,Reviewer:name};
        reviews.push(rh.map(h=>review[h]??''));
      }
    }
    if(option('many'))for(let i=3;i<=40;i++){const row=[...proposals[1]];row[col('Proposal ID')]='A_P'+i;proposals.push(row);}
    if(option('picSummary'))tables=picSummaryTables();
    await data.load(tables);
    // Development Tracking: A_P1 selected with three experiments, the module switched on,
    // the IIT PIC working in both modules and the assistant a Lab Developer.
    if(option('development'))await data.sql(`
      update core.modules set is_enabled = true where module_code = 'development';
      insert into core.user_roles (user_id, role_code, module_code)
        select user_id, 'pic', 'development' from core.users where email = 'ldc@example.com';
      insert into core.user_roles (user_id, role_code, module_code)
        select user_id, 'lab_developer', 'development' from core.users where email = 'assistant@example.com';
      insert into core.experiments (proposal_id, title, display_order) values
        ('A_P1', 'Ohm law', 1), ('A_P1', 'Kirchhoff laws', 2), ('A_P1', 'Thevenin theorem', 3), ('A_P2', 'Diodes', 1);
      insert into review.selections (proposal_id, decision) values ('A_P1', 'selected');`);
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
