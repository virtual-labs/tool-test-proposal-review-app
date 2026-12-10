import test from 'node:test';
import assert from 'node:assert/strict';
import {TestDatabase,settings,fixtureTables} from './fixtures.js';
import {Portal} from '../src/service.js';
const owner={email:'ldc@example.com',activeRole:'LDC'},recipient={email:'other@example.com',activeRole:'LDC'};
const answers={proposalId:'A_P1',draftVersion:'',clarity:5,academicRelevance:5,pedagogicalNeed:5,quality:5,experimentDesign:5,jobRelevance:5,userExperience:5,overallRating:6};
test('domain sharing grants read/download only, rejects unauthorized and stale batches, and revokes access',async()=>{
 const portal=new Portal(settings,new TestDatabase(),null,async()=>{});
 const call=(action,data,user=owner)=>portal.execute(action,['cookie',data],user);
 await call('submitReview',answers);
 await assert.rejects(call('getReview','A_P1',recipient));await assert.rejects(call('downloadReview','A_P1',recipient));
 const change={shared:true,proposals:[{id:'A_P1',version:'',expectedShared:false}]};
 for(const user of [recipient,{email:'admin@example.com',activeRole:'Admin'},{...owner,activeRole:'PIC'},{email:'assistant@example.com',activeRole:'Assistant Reviewer'}])await assert.rejects(call('saveReviewSharing',change,user));
 await assert.rejects(call('saveReviewSharing',{...change,proposals:[...change.proposals,{id:'A_P2',version:'',expectedShared:false}]}));
 assert.equal((await call('getInitialData',undefined,recipient)).domain.shared.length,0);
 await call('saveReviewSharing',change);await assert.rejects(call('saveReviewSharing',change),/changed/);
 const data=await call('getInitialData',undefined,recipient);assert.deepEqual(data.domain.shared.map(r=>r.id),['A_P1']);assert.equal(data.domain.shared[0].downloadable,true);assert.equal(data.domain.shared[0].canShare,false);assert.equal(data.personal.reviewed.length,0);assert.equal(data.personal.selected.length,0);
 assert.equal((await call('getReview','A_P1',recipient)).id,'A_P1');assert.equal(Buffer.from((await call('downloadReview','A_P1',recipient)).base64,'base64').subarray(0,4).toString(),'%PDF');
 await assert.rejects(call('saveProposalSelections',{selections:[{id:'A_P1',selected:'Yes',expectedSelected:'-',version:''}]},recipient));
 const owned=(await call('getInitialData')).domain.reviewed.find(r=>r.id==='A_P1');await call('saveReviewSharing',{shared:false,proposals:[{id:'A_P1',version:owned.sharingVersion,expectedShared:true}]});
 assert.equal((await call('getInitialData',undefined,recipient)).domain.shared.length,0);await assert.rejects(call('getReview','A_P1',recipient));await assert.rejects(call('downloadReview','A_P1',recipient));
});
test('sharing follows current domain, active account and role; source ownership and domain changes fail closed',async()=>{
 const tables=fixtureTables(),h=tables.Users[0];
 tables.Users.push(h.map(k=>({Email:'outside@example.com',Name:'Outside',Role:'LDC',Status:'Active',Domain:'ECE'})[k]||''));
 const database=new TestDatabase(tables),portal=new Portal(settings,database,null,async()=>{});
 const call=(action,data,user=owner)=>portal.execute(action,['cookie',data],user);
 await call('submitReview',answers);await call('saveReviewSharing',{shared:true,proposals:[{id:'A_P1',version:'',expectedShared:false}]});
 await assert.rejects(call('getReview','A_P1',{email:'outside@example.com',activeRole:'LDC'}));await assert.rejects(call('getReview','A_P1',{email:'disabled@example.com',activeRole:'LDC'}));
 assert.equal((await call('getReview','A_P1',recipient)).id,'A_P1');
 const baseline=await database.checkpoint();
 const user=email=>`(select user_id from core.users where email='${email}')`,ece="(select domain_id from core.domains where name='ECE')";
 for(const change of [
  `update core.users set domain_id=${ece} where email='other@example.com'`,
  `update core.users set status='inactive' where email='other@example.com'`,
  `update core.user_roles set role_code='pic' where user_id=${user('other@example.com')} and role_code='ldc'`,
  `update core.users set domain_id=${ece} where email='ldc@example.com'`,
  `update core.users set status='inactive' where email='ldc@example.com'`,
  `update core.proposals set domain_id=${ece} where proposal_id='A_P1'`,
  `update review.reviews set reviewer_user_id=${user('outside@example.com')} where proposal_id='A_P1'`]){
  await database.restore(baseline);await database.sql(change);
  await assert.rejects(call('getReview','A_P1',recipient),change);await assert.rejects(call('downloadReview','A_P1',recipient),change);
 }
 await baseline.close();
});
