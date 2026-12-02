import test from 'node:test';
import assert from 'node:assert/strict';
import {picSummaryTables} from './pic-summary-fixture.js';
import {payload} from './fixtures.js';
import {SheetSnapshot} from '../src/sheets.js';
import {createDomain} from '../src/domain.js';
const read=(tables,filters={},role='PIC')=>createDomain(new SheetSnapshot(payload(tables)),{email:role==='Admin'?'admin@example.com':'ldc@example.com',activeRole:role}).getAdminData('cookie',filters);
test('PIC summaries count institute proposals and experiment sums by selection, not review status',()=>{
 const tables=picSummaryTables(),result=read(tables).picSummary;
 assert.deepEqual(result.institute.map(r=>[r.status,r.proposals,r.experiments,r.missingExperiments]),[['Submitted',6,27,1],['Selected',2,18,0],['On Hold',1,4,0],['Not Selected',1,3,0],['Selection Pending',2,2,1]]);
 assert.deepEqual(result.domains.map(r=>[r.domain,r.status,r.proposals,r.experiments]),[['CSE','Submitted',4,20],['CSE','Selected',2,18],['CSE','On Hold',0,0],['CSE','Not Selected',0,0],['CSE','Selection Pending',2,2],['ECE','Submitted',2,7],['ECE','Selected',0,0],['ECE','On Hold',1,4],['ECE','Not Selected',1,3],['ECE','Selection Pending',0,0]]);
 assert.deepEqual(read(tables,{status:'pending'}).picSummary,result);
 assert.equal(read(tables,{},'Admin').picSummary,undefined);
 assert.throws(()=>read(tables,{},'LDC'),/ADMIN_REQUIRED/);
});
test('PIC summaries follow domain/set, preserve zero statuses and ignore orphan reviews',()=>{
 const tables=picSummaryTables();
 assert.equal(read(tables,{set:'A'}).picSummary.institute[0].proposals,4);
 const filtered=read(tables,{domain:'ece',set:'B'}).picSummary;assert.equal(filtered.institute[0].experiments,7);assert.equal(filtered.domains.length,5);
 const empty=read(tables,{domain:'ece',set:'A'}).picSummary;assert.equal(empty.domains.length,0);assert.ok(empty.institute.every(r=>r.proposals===0&&r.experiments===0));
 const rh=tables['Completed Reviews'][0];tables['Completed Reviews'].push(rh.map(h=>h==='Proposal ID'?'ORPHAN':h==='Institute Name'?'IIT':h==='Selected'?'Yes':''));assert.equal(read(tables).picSummary.institute[0].proposals,6);
});


test('selection pending reconciles PIC and Admin totals for blank, dash, invalid and unreviewed selections',()=>{
 const tables=picSummaryTables(),rh=tables['Completed Reviews'][0];
 for(const value of ['', '-', 'unexpected']){
  tables['Completed Reviews'].find(r=>r[rh.indexOf('Proposal ID')]==='A_6')[rh.indexOf('Selected')]=value;
  for(const filters of [{},{set:'A'},{domain:'ece'},{domain:'ece',set:'A'}]){
   const summary=read(tables,filters).picSummary;
   for(const rows of [summary.institute,...[...new Set(summary.domains.map(r=>r.domain))].map(name=>summary.domains.filter(r=>r.domain===name))]){
    for(const key of ['proposals','experiments','missingExperiments'])assert.equal(rows[0][key],rows.slice(1).reduce((sum,r)=>sum+r[key],0));
   }
  }
  const admin=createDomain(new SheetSnapshot(payload(tables)),{email:'admin@example.com',activeRole:'Admin'});
  for(const filters of [{},{set:'A'},{set:'B'}])for(const rows of Object.values(admin.getSummaryData('cookie',filters)))for(const row of rows){
   assert.equal(row.labs,row.selectedLabs+row.onHoldLabs+row.notSelectedLabs+row.selectionPendingLabs);
   assert.equal(row.experiments,row.selectedExperiments+row.onHoldExperiments+row.notSelectedExperiments+row.selectionPendingExperiments);
   assert.equal(row.missingExperiments,row.missingSelectedExperiments+row.missingOnHoldExperiments+row.missingNotSelectedExperiments+row.missingSelectionPendingExperiments);
  }
 }
});


test('reviewer selection pending counts submitted undecided reviews, not unreviewed assignments',()=>{
 const tables=picSummaryTables();for(const role of ['Admin','PIC']){const reviewers=read(tables,{},role).reviewers;assert.equal(reviewers.reduce((n,r)=>n+r.selectionPending,0),1);for(const row of reviewers)assert.equal(row.reviewed,row.selected+row.notSelected+row.onHold+row.selectionPending);}
});
