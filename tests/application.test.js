import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { Auth } from '../src/auth.js';

import { Portal } from '../src/service.js';
import { createDomain } from '../src/domain.js';
import { createHandler } from '../src/http.js';
import { SheetSnapshot } from '../src/sheets.js';
import { fixtureTables,payload,TestDatabase,MemoryCoordination,settings } from './fixtures.js';

const session={email:'ldc@example.com',activeRole:'LDC',expiresAt:Date.now()+7200000};
async function setup(){
  const data=new TestDatabase(),coordination=new MemoryCoordination(),outbox=[];
  const auth=new Auth(settings,coordination,async(_settings,message)=>{outbox.push(message);});
  const portal=new Portal(settings,data,auth);
  return {settings,data,coordination,auth,portal,outbox};
}
const codeFrom=x=>x.outbox.at(-1).body.match(/code is (\d{6})/)[1];
const answers={proposalId:'A_P1',draftVersion:'',clarity:5,academicRelevance:5,pedagogicalNeed:5,quality:5,experimentDesign:5,jobRelevance:5,userExperience:5,overallRating:6,reviewerComments:'=IMPORTXML("bad")'};

test('all roles, private drafts, assistant handoff, stale versions, final review and retry',async()=>{
  const x=await setup();
  for(const [email,role] of [['ldc@example.com','LDC'],['admin@example.com','Admin'],['assistant@example.com','Assistant Reviewer'],['ldc@example.com','PIC']]) {
    const data=await x.portal.execute('getInitialData',['cookie'],{...session,email,activeRole:role});assert.equal(data.user.role,role);
  }
  await assert.rejects(x.portal.execute('getAdminUsers',['cookie',{}],session),/Admin|administrator|ADMIN_REQUIRED/);
  await assert.rejects(x.portal.execute('getProposal',['cookie','A_P2'],session),/not assigned/);
  const assistant={...session,email:'assistant@example.com',activeRole:'Assistant Reviewer'};
  const handoff=await x.portal.execute('submitToLdc',['cookie',answers],assistant);assert.equal(handoff.success,true);
  const proposal=await x.portal.execute('getProposal',['cookie','A_P1'],session);assert.ok(proposal.draft.version);
  await assert.rejects(x.portal.execute('saveDraft',['cookie',{...answers,draftVersion:'stale'}],session),/changed|version|newer|updated|another/i);
  const saved=await x.portal.execute('saveDraft',['cookie',{...answers,draftVersion:proposal.draft.version}],session);assert.equal(saved.success,true);
  const final=await x.portal.execute('submitReview',['cookie',{...answers,draftVersion:saved.version}],session);assert.equal(final.success,true);assert.equal(final.emailSent,false);
  const retry=await x.portal.execute('submitReview',['cookie',{...answers,draftVersion:saved.version}],session);assert.equal(retry.alreadySaved,true);assert.equal(retry.reviewId,final.reviewId);
  // Text that a spreadsheet would run as a formula is stored exactly as typed.
  assert.deepEqual(await x.data.sql('select comments from review.reviews'),[{comments:'=IMPORTXML("bad")'}]);
  await assert.rejects(x.portal.execute('getReview',['cookie','A_P1'],{...session,email:'other@example.com'}),/not available/);
  const pdf=await x.portal.execute('downloadReview',['cookie','A_P1'],session);assert.equal(Buffer.from(pdf.base64,'base64').subarray(0,4).toString(),'%PDF');
  await assert.rejects(x.portal.execute('downloadReview',['cookie','A_P1'],assistant),/view-only/);
  const rank=await x.portal.execute('getRankingData',['cookie'],session);assert.equal(rank.proposals.length,1);
  const auto=await x.portal.execute('autoRankProposals',['cookie'],session);assert.equal(auto.success,true);
  const ranked=await x.portal.execute('getRankingData',['cookie'],session);
  const rankData={version:ranked.version,proposalSetVersion:ranked.proposalSetVersion,baseRankings:ranked.saved,rankings:[],justifications:[{id:'A_P1',justification:'=a literal justification'}]};
  const cleared=await x.portal.execute('saveRankings',['cookie',rankData],session);assert.equal(cleared.success,true);assert.equal(cleared.saved.length,0);
  await assert.rejects(x.portal.execute('saveRankings',['cookie',rankData],session),/another tab/);
  const latest=await x.portal.execute('getRankingData',['cookie'],session);
  await assert.rejects(x.portal.execute('saveRankings',['cookie',{...rankData,version:latest.version,baseRankings:[],rankings:[{id:'A_P2',rank:1}]}],session),/personally reviewed/);
  const justified=await x.portal.execute('saveRankJustification',['cookie',{proposalId:'A_P1',justification:'Reason',version:latest.version}],session);assert.equal(justified.success,true);
});
test('a failed save saves nothing, and saves made at the same moment both keep their rules',async()=>{
  const x=await setup();
  await x.data.sql(`create function review.refuse() returns trigger language plpgsql as $$ begin raise exception 'refused'; end $$;
    create trigger refuse before insert on review.drafts for each row execute function review.refuse();`);
  await assert.rejects(x.portal.execute('saveDraft',['cookie',answers],session),/Could not save the change/);
  assert.deepEqual(await x.data.sql('select count(*)::int as n from review.drafts'),[{n:0}]);
  await x.data.sql('drop trigger refuse on review.drafts');
  // Two first saves of the same new draft: one wins, the other is told the draft changed.
  const results=await Promise.allSettled([x.portal.execute('saveDraft',['cookie',answers],session),x.portal.execute('saveDraft',['cookie',answers],session)]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  assert.match(results.find(r=>r.status==='rejected').reason.message,/changed in another tab/);
  assert.deepEqual(await x.data.sql('select count(*)::int as n from review.drafts'),[{n:1}]);
});
test('HTTP OTP boundary: origin, secure cookies, role switching, old password endpoints and logout',async t=>{
  const x=await setup(),server=createServer(createHandler(x));await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
  const url=`http://127.0.0.1:${server.address().port}`;let cookie='';
  const post=async(action,args=[],origin=settings.origin)=>{
    const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json',Origin:origin,Cookie:cookie},body:JSON.stringify({action,args})});
    if(response.headers.get('set-cookie'))cookie=response.headers.get('set-cookie').split(';')[0];
    return {response,body:await response.json()};
  };
  assert.equal((await post('requestOtp',['ldc@example.com'],'https://attacker.example')).response.status,403);
  assert.equal((await post('getInitialData',['forged-token'])).response.status,401);
  const request=await post('requestOtp',['ldc@example.com']);assert.equal(request.response.status,200);assert.equal(request.body.result.code,undefined);
  const login=await post('verifyOtp',['ldc@example.com',request.body.result.challengeId,codeFrom(x)]);assert.equal(login.response.status,200);assert.equal(login.body.result.token,undefined);assert.match(login.response.headers.get('set-cookie'),/HttpOnly; SameSite=Strict/);
  assert.equal((await post('getInitialData',['cookie'])).body.result.user.role,'LDC');
  assert.equal((await post('login',['ldc@example.com','obsolete'])).response.status,400);
  assert.equal((await post('changePassword',['cookie','old','new'])).response.status,400);
  assert.equal((await post('switchRole',['cookie','Admin'])).response.status,403);
  const originalCookie=cookie;assert.equal((await post('switchRole',['cookie','PIC'])).response.status,200);
  assert.equal((await post('getInitialData',['cookie'])).body.result.user.role,'PIC');
  const currentCookie=cookie;cookie=originalCookie;assert.equal((await post('getInitialData',['cookie'])).response.status,401);cookie=currentCookie;
  assert.equal((await post('logout',['cookie'])).response.status,200);assert.equal((await post('getInitialData',['cookie'])).response.status,401);
});
test('domain denies disabled accounts and removed active roles on every call',async()=>{
  const x=await setup(),db=await x.data.snapshot(['Users'],session);
  assert.throws(()=>createDomain(db,{...session,email:'disabled@example.com'}).currentUser(),/no longer/);
  assert.throws(()=>createDomain(db,{...session,activeRole:'Admin'}).currentUser(),/no longer/);
});


test('submission confirmations use the relay; mail failure preserves saved review and retry sends no duplicate',async()=>{
  for(const fail of [false,true]){
    const x=await setup();let calls=0;
    x.portal.settings={...settings,mailRelayUrl:'https://script.google.com/macros/s/test/exec',mailRelaySecret:'test-only-relay-secret-with-at-least-32-chars'};
    x.portal.mailer=async(_settings,message,key)=>{calls++;assert.equal(message.to,'ldc@example.com');assert.match(key,/^review-/);if(fail)throw Error('mail unavailable');};
    const result=await x.portal.execute('submitReview',['cookie',answers],session);
    assert.equal(result.success,true);assert.equal(result.emailSent,!fail);assert.equal(calls,1);
    const retry=await x.portal.execute('submitReview',['cookie',answers],session);
    assert.equal(retry.alreadySaved,true);assert.equal(calls,1);
    assert.deepEqual(await x.data.sql('select count(*)::int as n from review.reviews'),[{n:1}]);
  }
});

test('Admin reviewer progress excludes administrators/assistants; PIC pending includes private drafts',async()=>{
 const x=await setup();await x.portal.execute('saveDraft',['cookie',{proposalId:'A_P1',draftVersion:'',clarity:4}],session);
 const admin=await x.portal.execute('getAdminData',['cookie',{}],{...session,email:'admin@example.com',activeRole:'Admin'});
 assert.ok(admin.reviewers.every(r=>!['Admin','Assistant Reviewer'].includes(r.role)));assert.equal(admin.all.draft.length,0);assert.ok(admin.all.pending.some(r=>r.id==='A_P1'));
 const pic=await x.portal.execute('getAdminData',['cookie',{status:'pending'}],{...session,activeRole:'PIC'});
 assert.equal(pic.all.total,1);assert.equal(pic.all.pending[0].id,'A_P1');assert.equal(pic.all.draft.length,0);assert.equal(pic.all.pending[0].answers,undefined);
});

 test('Admin and PIC reviewer progress excludes non-reviewer roles and retains LDC reviewers',()=>{
 const tables=fixtureTables(),headers=tables.Users[0];
 tables.Users.push(headers.map(h=>({Email:'pic@example.com',Name:'PIC Only',Status:'Active',Role:'PIC','Institute Name':'IIT',Domain:'CSE'})[h]||''));
 const adminRow=tables.Users.find(r=>r[headers.indexOf('Role')]==='Admin');adminRow[headers.indexOf('Institute Name')]='IIT';
 const db=new SheetSnapshot(payload(tables));
 const result=createDomain(db,{email:'admin@example.com',activeRole:'Admin'}).getAdminData('cookie',{});
 assert.ok(result.reviewers.every(r=>!['Admin','Assistant Reviewer','PIC'].includes(r.role)));
 assert.ok(result.reviewers.some(r=>r.name==='Reviewer'));
 const pic=createDomain(db,{email:'pic@example.com',activeRole:'PIC'}).getAdminData('cookie',{});
 assert.ok(pic.reviewers.every(r=>!['Admin','Assistant Reviewer','PIC'].includes(r.role)));assert.ok(pic.reviewers.some(r=>r.name==='Reviewer'));assert.ok(!pic.reviewers.some(r=>r.name==='Other'));
 });

 test('PIC progress includes outside-institute LDCs only for its own filtered proposals',()=>{
  const tables=fixtureTables(),ph=tables.Proposals[0],rh=tables['Completed Reviews'][0];
  const put=(row,head,key,value)=>{row[head.indexOf(key)]=value;};
  put(tables.Proposals[1],ph,'Proposal ID','A_P1');
  put(tables.Proposals[1],ph,'Assigned LDC','Other');
  put(tables.Proposals[2],ph,'Proposal ID','B_P2');
  const pic=()=>createDomain(new SheetSnapshot(payload(tables)),{email:'ldc@example.com',activeRole:'PIC'});
  let result=pic().getAdminData('cookie',{});
  assert.deepEqual(result.all.pending.map(r=>r.id),['A_P1']);
  assert.deepEqual(result.reviewers.map(r=>[r.name,r.assigned,r.open,r.reviewed]),[['Other',1,1,0]]);
  assert.equal(result.domains[0].total,1);
  assert.deepEqual(pic().getAdminData('cookie',{set:'B'}).reviewers,[]);
  assert.deepEqual(pic().getAdminData('cookie',{domain:'ECE'}).reviewers,[]);
  const review={'Proposal ID':'A_P1','Reviewer Email':'other@example.com',Reviewer:'Other',Domain:'CSE','Institute Name':'Other Institute','Submitted At':'2026-11-01T10:00:00.000Z'};
  tables['Completed Reviews'].push(rh.map(h=>review[h]||''));
  put(tables.Proposals[1],ph,'Assigned LDC','Reviewer');
  result=pic().getAdminData('cookie',{status:'reviewed',set:'A'});
  assert.equal(result.all.reviewed.length,1);
  assert.equal(result.reviewers.find(r=>r.name==='Other').reviewed,1);
  assert.equal(result.reviewers.find(r=>r.name==='Other').assigned,0);
  assert.ok(!result.all.reviewed.some(r=>r.id==='B_P2'));
  assert.deepEqual(pic().getAdminData('cookie',{status:'pending'}).reviewers,[]);
 });
