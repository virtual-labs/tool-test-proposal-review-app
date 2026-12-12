// Development Tracking: Lab Planning (Stage 2, step 2).
// A PIC plans their institute's selected labs; an Admin can do the same for every
// institute. The database checks every rule again when the plan is saved or submitted.
import React,{useEffect,useMemo,useState} from 'react';
import {useResource} from '../hooks.js';
import {useViewState} from '../view-state.js';
import {Cards,Table} from './Common.jsx';
import {Dialog} from './Dialog.jsx';
import {workbook,download} from '../xlsx.js';
import {InSidebar} from './SidebarFilters.jsx';

export const LAB_STATUS={not_planned:'Not planned',planned:'Planned',under_development:'Under Development',partially_hosted:'Partially Hosted',hosted:'Hosted',deferred:'Deferred',shelved:'Shelved'};
const LAB_STATUS_COLOR={not_planned:'',planned:'peach',under_development:'peach',partially_hosted:'mint',hosted:'mint',deferred:'pink',shelved:'pink'};
const PLAN_STATUS={draft:'Draft — not submitted',submitted:'Waiting for approval',returned:'Returned for changes'};
// An experiment can be put in a plan unless work on it has already started.
const PLANNABLE=['','planned','deferred','shelved'];
const byText=(a,b)=>String(a).localeCompare(String(b),undefined,{sensitivity:'base'});

function Pill({tone,children,title}){return <span className={`status-pill ${tone||''}`} title={title}>{children}</span>;}

export function DevelopmentNotice({development}){
  if(!development||development.role!=='admin')return null;
  if(!development.enabled)return <p className="message dev-prerelease">Development Tracking is not released yet. Only Admins can see it; release it on the <em>Release</em> page.</p>;
  return development.pilot?.length?<p className="message dev-prerelease">Development Tracking is in pilot: only {development.pilot.join(' and ')} can see it, besides Admins.</p>:null;
}

export function LabPlanning({development,revision,onError,busy,run,onSaved,onDirty}){
  const [proposalId,setProposalId]=useViewState('devPlanning:proposal','');
  return proposalId
    ?<LabPlan proposalId={proposalId} onBack={()=>setProposalId('')} {...{development,revision,onError,busy,run,onSaved,onDirty}}/>
    :<LabList onOpen={setProposalId} {...{development,revision,onError,busy}}/>;
}

function LabList({development,revision,onError,busy,onOpen}){
  const {data,loading}=useResource('getDevLabs',[],revision,onError);
  const [query,setQuery]=useViewState('devPlanning:query',''),[institute,setInstitute]=useViewState('devPlanning:institute',''),[all,setAll]=useViewState('devPlanning:all',false),[state,setState]=useViewState('devPlanning:state','');
  const labs=data?.labs||[];
  const institutes=[...new Set(labs.map(l=>l.institute))].sort(byText);
  const shown=labs.filter(l=>(all||l.eligible)&&(!institute||l.institute===institute)&&(!state||(state==='open'?l.plan:l.labStatus===state))
    &&(!query||[l.id,l.name,l.domain].some(v=>v.toLowerCase().includes(query.toLowerCase()))));
  const eligible=labs.filter(l=>l.eligible);
  const cards=[['not_planned','Not planned'],['open','Plans in progress'],['planned','Planned'],['under_development','Under Development'],['hosted','Hosted']]
    .map(([key,label])=>({key,label,color:key==='not_planned'?'red':key==='hosted'?'mint':'peach',count:eligible.filter(l=>key==='open'?l.plan:key==='hosted'?['hosted','partially_hosted'].includes(l.labStatus):l.labStatus===key).length}));
  const columns=[
    {key:'id',label:'Proposal ID'},
    {key:'name',label:'Lab'},
    ...(development.role==='admin'?[{key:'institute',label:'Institute'}]:[]),
    {key:'domain',label:'Domain'},
    {key:'selection',label:'Selection',render:l=><Pill tone={l.eligible?'active':'removed'}>{l.selection}</Pill>},
    {key:'experiments',label:'Experiments',render:l=>l.inDevelopment?`${l.inDevelopment} of ${l.experiments} planned`:`${l.experiments}`},
    {key:'labStatus',label:'Lab Status',render:l=><Pill tone={LAB_STATUS_COLOR[l.labStatus]}>{LAB_STATUS[l.labStatus]}</Pill>,sort:l=>Object.keys(LAB_STATUS).indexOf(l.labStatus)},
    {key:'plan',label:'Plan',render:l=>l.plan?<Pill tone={l.plan.status==='returned'?'removed':'changed'}>{PLAN_STATUS[l.plan.status]}</Pill>:'—',sort:l=>l.plan?.status||''},
    {key:'open',label:'Actions',sortable:false,render:l=><button className="view-action" disabled={busy} onClick={()=>onOpen(l.id)}>{l.eligible&&(!l.plan||l.plan.status!=='submitted')?'Plan':'View'}</button>}
  ];
  return <section id="labPlanningPage">
    <DevelopmentNotice development={development}/>
    {data&&<div id="labPlanningCards"><Cards items={cards} selected={state} onSelect={key=>setState(state===key?'':key)}/></div>}
    <section className="card proposal-region">
      <div className="proposal-sticky-tools"><h2>Lab Planning</h2>
        <InSidebar>
          <label className="admin-search">Search<input type="search" value={query} disabled={busy} placeholder="Proposal ID, lab or domain" onChange={e=>setQuery(e.target.value)}/></label>
          {development.role==='admin'&&<label>Institute<select aria-label="Institute" value={institute} disabled={busy} onChange={e=>setInstitute(e.target.value)}><option value="">All institutes</option>{institutes.map(i=><option key={i}>{i}</option>)}</select></label>}
          <label className="checkbox-label"><input type="checkbox" checked={all} disabled={busy} onChange={e=>setAll(e.target.checked)}/>Show labs that were not selected</label>
        </InSidebar>
        <p className="muted small">Plan each selected lab: the whole lab or chosen experiments, with a financial year for each. {development.role==='admin'?'An Admin can allow a lab that was not selected.':'A lab that was not selected needs an Admin to allow it first.'}</p>
      </div>
      {loading?<p role="status">Loading labs…</p>:data&&<Table label="Labs" id="labPlanningTable" columns={columns} rows={shown}/>}
    </section>
  </section>;
}

function LabPlan({proposalId,onBack,development,revision,onError,busy,run,onSaved,onDirty}){
  const {data,loading}=useResource('getDevLab',[{proposalId}],revision,onError);
  const [rows,setRows]=useState({}),[scope,setScope]=useState('partial'),[confirm,setConfirm]=useState(null);
  // rows: experimentId → {include, fy, startDate, reason}
  const initial=useMemo(()=>{
    if(!data)return {rows:{},scope:'partial'};
    const items=Object.fromEntries((data.plan?.items||[]).map(i=>[i.experimentId,i]));
    const defaultFy=data.years[0]||'';
    return {scope:data.plan?.scope||'partial',rows:Object.fromEntries(data.experiments.map(e=>{const item=items[e.id];return [e.id,{include:!!item,fy:item?.fy||e.plannedFy&&data.years.includes(e.plannedFy)&&e.plannedFy||defaultFy,startDate:item?.startDate||'',reason:item?.reason||''}];}))};
  },[data]);
  useEffect(()=>{setRows(initial.rows);setScope(initial.scope);},[initial]);
  const dirty=!!data&&(scope!==initial.scope||JSON.stringify(rows)!==JSON.stringify(initial.rows));
  useEffect(()=>{onDirty(dirty);},[dirty,onDirty]);
  if(loading||!data)return <section id="labPlanPage"><p role="status">Loading lab…</p></section>;
  const {lab,plan,years}=data;
  const editable=lab.eligible&&(!plan||plan.status!=='submitted');
  const plannable=e=>!e.withdrawn&&PLANNABLE.includes(e.status);
  const replanning=e=>!!e.status;
  const set=(id,patch)=>setRows(all=>({...all,[id]:{...all[id],...patch}}));
  const chosen=data.experiments.filter(e=>plannable(e)&&rows[e.id]?.include);
  function chooseScope(next){
    setScope(next);
    if(next==='whole_lab')setRows(all=>Object.fromEntries(Object.entries(all).map(([id,row])=>{const e=data.experiments.find(x=>x.id===id);return [id,{...row,include:plannable(e)&&!['planned','deferred','shelved'].includes(e.status)?true:row.include}];})));
  }
  const setAllYears=fy=>setRows(all=>Object.fromEntries(Object.entries(all).map(([id,row])=>[id,row.include?{...row,fy}:row])));
  const items=()=>chosen.map(e=>({experimentId:e.id,fy:rows[e.id].fy,startDate:rows[e.id].startDate,reason:rows[e.id].reason}));
  async function save(){
    const result=await run('saveDevPlan',[{proposalId,scope,items:items(),revision:plan?.revision??null}]);
    if(result){onDirty(false);onSaved(`Draft plan saved for ${proposalId}. Submit it when it is ready.`);}
    return result;
  }
  async function submit(){
    setConfirm(null);
    const saved=dirty||!plan?await run('saveDevPlan',[{proposalId,scope,items:items(),revision:plan?.revision??null}]):{planId:plan.id,revision:plan.revision};
    if(!saved)return;
    onDirty(false);
    const result=await run('submitDevPlan',[{planId:saved.planId,revision:saved.revision}]);
    if(result)onSaved(result.status==='approved'?`The plan for ${proposalId} is in effect: ${chosen.length} experiment${chosen.length===1?'':'s'} planned.`:`The plan for ${proposalId} was sent for Admin approval.`);
  }
  async function discard(){
    setConfirm(null);
    const result=await run('discardDevPlan',[{planId:plan.id}]);
    if(result){onDirty(false);onSaved(`The draft plan for ${proposalId} was discarded.`);}
  }
  const missingReason=chosen.filter(e=>replanning(e)&&!rows[e.id].reason.trim());
  const columns=[
    {key:'include',label:'Include',sortable:false,render:e=>plannable(e)
      ?<input type="checkbox" aria-label={`Include ${e.id}`} checked={!!rows[e.id]?.include} disabled={busy||!editable} onChange={ev=>set(e.id,{include:ev.target.checked})}/>
      :<span className="muted small">{e.withdrawn?'Withdrawn':'In development'}</span>},
    {key:'id',label:'Experiment ID'},
    {key:'title',label:'Experiment'},
    {key:'current',label:'Now',sortable:false,render:e=>e.status?<>{e.statusLabel}{e.plannedFy&&<><br/><span className="muted small">FY {e.plannedFy}</span></>}</>:<span className="muted">Not planned</span>},
    {key:'fy',label:'Financial Year',sortable:false,render:e=>plannable(e)&&rows[e.id]?.include
      ?<select aria-label={`Financial year for ${e.id}`} value={rows[e.id].fy} disabled={busy||!editable} onChange={ev=>set(e.id,{fy:ev.target.value})}>{years.map(y=><option key={y}>{y}</option>)}</select>:'—'},
    {key:'startDate',label:'Planned Start',sortable:false,render:e=>plannable(e)&&rows[e.id]?.include
      ?<input type="date" aria-label={`Planned start for ${e.id}`} value={rows[e.id].startDate} disabled={busy||!editable} onChange={ev=>set(e.id,{startDate:ev.target.value})}/>:'—'},
    {key:'reason',label:'Reason (when planned again)',sortable:false,render:e=>plannable(e)&&rows[e.id]?.include&&replanning(e)
      ?<input aria-label={`Reason for ${e.id}`} value={rows[e.id].reason} maxLength={1000} disabled={busy||!editable} placeholder="Required" onChange={ev=>set(e.id,{reason:ev.target.value})}/>:''}
  ];
  return <section id="labPlanPage">
    <DevelopmentNotice development={development}/>
    <section className="card">
      <h2>Plan — {lab.name}</h2>
      <div className="admin-toolbar">
        <button id="backToLabsBtn" className="secondary compact" disabled={busy} onClick={onBack}>← All labs</button>
        <span className="muted">{lab.id} · {lab.institute} · {lab.domain} · {lab.selection} · Lab status: {LAB_STATUS[lab.labStatus]}</span>
      </div>
      {!lab.eligible&&<p className="warning-text">This lab was not selected. An Admin must allow it into development before it can be planned.</p>}
      {plan?.status==='returned'&&<p className="warning-text" id="returnedRemarks"><strong>Returned by the Admin:</strong> {plan.remarks}</p>}
      {plan?.status==='submitted'&&<p className="message" id="waitingApproval">This plan was submitted{plan.submittedBy?` by ${plan.submittedBy}`:''} and is waiting for Admin approval. It cannot be changed until it is approved or returned.</p>}
      {editable&&<fieldset className="plan-scope"><legend>What is being planned</legend>
        <label className="checkbox-label"><input type="radio" name="scope" checked={scope==='whole_lab'} disabled={busy} onChange={()=>chooseScope('whole_lab')}/>Whole lab</label>
        <label className="checkbox-label"><input type="radio" name="scope" checked={scope==='partial'} disabled={busy} onChange={()=>chooseScope('partial')}/>Chosen experiments</label>
        <label>Set the year for all chosen<select aria-label="Year for all chosen" value="" disabled={busy||!chosen.length} onChange={e=>e.target.value&&setAllYears(e.target.value)}><option value="">Choose…</option>{years.map(y=><option key={y}>{y}</option>)}</select></label>
      </fieldset>}
      <Table label="Experiments" id="labPlanTable" className="lab-plan-table" columns={columns} rows={data.experiments} stickyHeader={false} rowClassName={e=>rows[e.id]?.include&&plannable(e)?'changed-row':''}/>
      {!data.experiments.length&&<p className="muted">This lab has no experiments yet. An Admin can add them on the Experiments page.</p>}
      {editable&&<>
        <p className="muted small">{chosen.length} experiment{chosen.length===1?'':'s'} chosen. {data.approvalRequired?'After you submit, an Admin approves the plan before work starts.':'Plans take effect as soon as they are submitted.'} An experiment already in the plan can be planned again only when it is Planned, Deferred or Shelved, with a reason; its earlier year is kept.</p>
        <div className="actions plan-actions">
          {plan?.status==='draft'&&<button className="compact danger" disabled={busy} onClick={()=>setConfirm('discard')}>Discard draft</button>}
          <button className="secondary compact" disabled={busy||!dirty} onClick={()=>{setRows(initial.rows);setScope(initial.scope);}}>Undo changes</button>
          <button id="saveDraftBtn" className="secondary compact" disabled={busy||!chosen.length||!dirty} onClick={save}>Save draft</button>
          <button id="submitPlanBtn" className="compact" disabled={busy||!chosen.length||missingReason.length>0} title={missingReason.length?'Give a reason for each experiment planned again':undefined} onClick={()=>setConfirm('submit')}>{data.approvalRequired?'Submit for approval':'Submit plan'}</button>
        </div>
      </>}
    </section>
    <LabProgress data={data} revision={revision} onError={onError} busy={busy} run={run} onSaved={onSaved}/>
    <LabDevelopers data={data} busy={busy} run={run} onSaved={onSaved}/>
    {data.history.length>0&&<section className="card"><h2>Approved plans</h2>
      <Table label="Approved plans" id="planHistoryTable" stickyHeader={false} columns={[{key:'approvedAt',label:'Approved',render:h=>h.approvedAt?new Date(h.approvedAt).toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric'}):'—'},{key:'scope',label:'Scope',render:h=>h.scope==='whole_lab'?'Whole lab':'Chosen experiments'},{key:'items',label:'Experiments'},{key:'submittedBy',label:'Submitted by'}]} rows={data.history}/>
    </section>}
    {confirm==='submit'&&<Dialog id="submitPlanDialog" title={`Submit the plan for ${lab.id}?`} onClose={()=>setConfirm(null)} showClose={false}>
      <p>{chosen.length} experiment{chosen.length===1?'':'s'}: {Object.entries(chosen.reduce((acc,e)=>{acc[rows[e.id].fy]=(acc[rows[e.id].fy]||0)+1;return acc;},{})).map(([fy,n])=>`${n} in ${fy}`).join(', ')}.</p>
      <p>{data.approvalRequired?'An Admin will approve it or return it to you with remarks. You cannot change it while it waits.':'It takes effect straight away and the experiments become Planned.'}</p>
      <div className="actions"><button className="secondary compact" onClick={()=>setConfirm(null)}>Cancel</button><button id="confirmSubmitPlanBtn" className="compact" disabled={busy} onClick={submit}>Submit</button></div>
    </Dialog>}
    {confirm==='discard'&&<Dialog id="discardPlanDialog" title="Discard this draft plan?" onClose={()=>setConfirm(null)} showClose={false}>
      <p>The draft is deleted. Nothing that was already approved changes.</p>
      <div className="actions"><button className="secondary compact" onClick={()=>setConfirm(null)}>Cancel</button><button className="compact danger" disabled={busy} onClick={discard}>Discard draft</button></div>
    </Dialog>}
  </section>;
}

// ---- Admin: Plan Approvals ---------------------------------------------------------------

const fyCounts=items=>Object.entries(items.reduce((acc,i)=>{acc[i.fy]=(acc[i.fy]||0)+1;return acc;},{})).sort().map(([fy,n])=>`${n} in ${fy}`).join(', ');
const shortDate=value=>value?new Date(value).toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric'}):'—';

export function PlanApprovals({development,revision,onError,busy,run,onSaved}){
  const {data,loading}=useResource('getDevApprovals',[],revision,onError);
  const [open,setOpen]=useState(null),[confirmSwitch,setConfirmSwitch]=useState(false);
  async function setRequired(required){
    setConfirmSwitch(false);
    const result=await run('setDevApprovalRequired',[{required}]);
    if(result)onSaved(required?'Plans now need Admin approval.':'Plans now take effect as soon as a PIC submits them.');
  }
  const columns=[
    {key:'proposalId',label:'Proposal ID'},
    {key:'lab',label:'Lab'},
    {key:'institute',label:'Institute'},
    {key:'domain',label:'Domain'},
    {key:'scope',label:'Scope',render:p=>p.scope==='whole_lab'?'Whole lab':'Chosen experiments'},
    {key:'items',label:'Experiments',render:p=>`${p.items.length} of ${p.experiments}`,sort:p=>p.items.length},
    {key:'years',label:'Years',sortable:false,render:p=>fyCounts(p.items)},
    {key:'submittedAt',label:'Submitted',render:p=><>{shortDate(p.submittedAt)}<br/><span className="muted small">{p.submittedBy}</span></>},
    {key:'open',label:'Actions',sortable:false,render:p=><button className="view-action" disabled={busy} onClick={()=>setOpen(p)}>Review</button>}
  ];
  return <section id="planApprovalsPage">
    <DevelopmentNotice development={development}/>
    <section className="card proposal-region">
      <div className="proposal-sticky-tools"><h2>Plan Approvals</h2>
        {data&&<div className="admin-toolbar approval-switch">
          <span><strong>Plan approval is {data.approvalRequired?'on':'off'}.</strong> {data.approvalRequired?'A PIC’s submitted plan waits here until you approve or return it.':'A PIC’s plan takes effect as soon as it is submitted.'}</span>
          <div className="toolbar-buttons"><button id="approvalSwitchBtn" className="secondary compact" disabled={busy} onClick={()=>data.approvalRequired?setConfirmSwitch(true):setRequired(true)}>{data.approvalRequired?'Switch approval off':'Switch approval on'}</button></div>
        </div>}
      </div>
      {loading?<p role="status">Loading plans…</p>:data&&(data.plans.length
        ?<Table label="Plans waiting for approval" id="planApprovalsTable" columns={columns} rows={data.plans}/>
        :<p className="muted" id="noPlansWaiting">No plans are waiting for approval.</p>)}
    </section>
    {open&&<PlanReview plan={open} busy={busy} onClose={()=>setOpen(null)} onDone={async(approve,remarks)=>{
      const result=await run('reviewDevPlan',[{planId:open.id,approve,remarks,revision:open.revision}]);
      if(result){setOpen(null);onSaved(approve?`The plan for ${open.proposalId} is approved: ${open.items.length} experiment${open.items.length===1?'':'s'} planned.`:`The plan for ${open.proposalId} was returned to the PIC.`);}
    }}/>}
    {confirmSwitch&&<Dialog id="approvalSwitchDialog" title="Switch plan approval off?" onClose={()=>setConfirmSwitch(false)} showClose={false}>
      <p>From now on a PIC's plan takes effect as soon as it is submitted, without your review. You can switch approval back on at any time.</p>
      <div className="actions"><button className="secondary compact" onClick={()=>setConfirmSwitch(false)}>Cancel</button><button id="confirmApprovalOffBtn" className="compact" disabled={busy} onClick={()=>setRequired(false)}>Switch off</button></div>
    </Dialog>}
  </section>;
}

function PlanReview({plan,busy,onClose,onDone}){
  const [remarks,setRemarks]=useState(''),[returning,setReturning]=useState(false);
  return <Dialog id="planReviewDialog" title={`Plan for ${plan.proposalId} — ${plan.lab}`} onClose={onClose} showClose={false}>
    <p className="muted">{plan.institute} · {plan.domain} · {plan.scope==='whole_lab'?'Whole lab':'Chosen experiments'} · submitted {shortDate(plan.submittedAt)}{plan.submittedBy?` by ${plan.submittedBy}`:''}</p>
    <div className="table-wrap"><table aria-label="Planned experiments" className="plan-review-table"><thead><tr><th>Experiment</th><th>Year</th><th>Start</th><th>Note</th></tr></thead><tbody>
      {plan.items.map(i=><tr key={i.experimentId}><td>{i.experimentId}<br/><span className="muted small">{i.title}</span></td><td>{i.fy}</td><td>{i.startDate||'—'}</td>
        <td>{i.replan?<>Planned again{i.previousFy?` (was ${i.previousFy})`:''}: {i.reason}</>:''}</td></tr>)}
    </tbody></table></div>
    <p>{plan.items.length} of {plan.experiments} experiments: {fyCounts(plan.items)}.</p>
    {returning&&<label className="admin-form">What should the PIC change?<textarea id="returnRemarks" maxLength={2000} value={remarks} onChange={e=>setRemarks(e.target.value)}/></label>}
    <div className="actions">
      <button className="secondary compact" onClick={onClose}>Close</button>
      {returning
        ?<button id="confirmReturnBtn" className="compact danger" disabled={busy||!remarks.trim()} onClick={()=>onDone(false,remarks)}>Return to PIC</button>
        :<button id="returnPlanBtn" className="secondary compact" disabled={busy} onClick={()=>setReturning(true)}>Return with remarks</button>}
      {!returning&&<button id="approvePlanBtn" className="compact" disabled={busy} onClick={()=>onDone(true,'')}>Approve plan</button>}
    </div>
  </Dialog>;
}

// ---- Admin: labs allowed into development without selection -------------------------------

export function AllowedLabs({development,revision,onError,busy,run,onSaved}){
  const {data,loading}=useResource('getDevApprovals',[],revision,onError);
  const [proposalId,setProposalId]=useState(''),[reason,setReason]=useState(''),[confirm,setConfirm]=useState(null);
  async function grant(event){
    event.preventDefault();
    const result=await run('grantDevOverride',[{proposalId,reason}]);
    if(result){setProposalId('');setReason('');onSaved(`${proposalId} can now be planned for development.`);}
  }
  async function revoke(o){
    setConfirm(null);
    const result=await run('revokeDevOverride',[{overrideId:o.id}]);
    if(result)onSaved(`${o.proposalId} can no longer be planned unless it is selected.`);
  }
  const columns=[
    {key:'proposalId',label:'Proposal ID'},{key:'lab',label:'Lab'},{key:'institute',label:'Institute'},
    {key:'reason',label:'Reason'},
    {key:'grantedAt',label:'Allowed',render:o=><>{shortDate(o.grantedAt)}<br/><span className="muted small">{o.grantedBy}</span></>},
    {key:'actions',label:'Actions',sortable:false,render:o=>o.hasPlans?<span className="muted small" title="The lab already has a plan">In use</span>
      :<button className="view-action danger-link" disabled={busy} onClick={()=>setConfirm(o)}>Withdraw</button>}
  ];
  return <section id="allowedLabsPage">
    <DevelopmentNotice development={development}/>
    <section className="card">
      <h2>Allow a lab that was not selected</h2>
      <p className="muted small">Only selected labs can be planned. Allow another lab here, with the reason; the reason is kept with the lab.</p>
      {data&&<form className="admin-form allow-lab-form" onSubmit={grant}>
        <label>Lab<select id="allowLabSelect" required value={proposalId} disabled={busy} onChange={e=>setProposalId(e.target.value)}>
          <option value="">Choose a lab</option>{data.candidates.map(c=><option key={c.proposalId} value={c.proposalId}>{c.proposalId} — {c.lab} ({c.institute}, {c.decision})</option>)}</select></label>
        <label>Reason<textarea id="allowLabReason" required maxLength={1000} value={reason} disabled={busy} onChange={e=>setReason(e.target.value)}/></label>
        <div className="actions"><button id="allowLabBtn" type="submit" className="compact" disabled={busy||!proposalId||!reason.trim()}>Allow into development</button></div>
      </form>}
    </section>
    <section className="card"><h2>Labs allowed without selection</h2>
      {loading?<p role="status">Loading…</p>:data&&(data.overrides.length?<Table label="Allowed labs" id="allowedLabsTable" stickyHeader={false} columns={columns} rows={data.overrides}/>:<p className="muted">None yet.</p>)}
    </section>
    {confirm&&<Dialog id="withdrawAllowDialog" title={`Withdraw permission for ${confirm.proposalId}?`} onClose={()=>setConfirm(null)} showClose={false}>
      <p>The lab can no longer be planned unless it is selected. The record of this permission is kept.</p>
      <div className="actions"><button className="secondary compact" onClick={()=>setConfirm(null)}>Cancel</button><button className="compact danger" disabled={busy} onClick={()=>revoke(confirm)}>Withdraw</button></div>
    </Dialog>}
  </section>;
}

// ---- Developers: who has Lab Developer access ---------------------------------------------

export function Developers({development,revision,onError,busy,run,onSaved}){
  const {data,loading}=useResource('getDevDevelopers',[],revision,onError);
  const admin=development.role==='admin';
  const [form,setForm]=useState({name:'',email:'',institute:''}),[confirm,setConfirm]=useState(null),[query,setQuery]=useViewState('devDevelopers:query','');
  async function add(event){
    event.preventDefault();
    const result=await run('addDevDeveloper',[form]);
    if(result){setForm({name:'',email:'',institute:form.institute});onSaved(`${form.name||form.email} now has Lab Developer access.`);}
  }
  async function remove(d){
    setConfirm(null);
    const result=await run('removeDevDeveloper',[{userId:d.id}]);
    if(result)onSaved(`${d.name} no longer has Lab Developer access. What they developed stays in the history.`);
  }
  const rows=(data?.developers||[]).filter(d=>!query||[d.name,d.email,d.institute].some(v=>v.toLowerCase().includes(query.toLowerCase())));
  const columns=[
    {key:'name',label:'Name'},{key:'email',label:'Email'},
    ...(admin?[{key:'institute',label:'Institute'}]:[]),
    {key:'assigned',label:'Experiments now'},
    {key:'actions',label:'Actions',sortable:false,render:d=><button className="view-action danger-link" disabled={busy} onClick={()=>setConfirm(d)}>Remove access</button>}
  ];
  return <section id="developersPage">
    <DevelopmentNotice development={development}/>
    <section className="card"><h2>Give Lab Developer access</h2>
      <p className="muted small">A developer signs in with this email and sees only the experiments assigned to them. {admin?'':'They are added to your institute.'} Someone already in the portal keeps their other roles.</p>
      <form className="admin-form developer-form" onSubmit={add}>
        <label>Name<input id="developerName" maxLength={120} value={form.name} disabled={busy} onChange={e=>setForm({...form,name:e.target.value})} placeholder="Needed for someone new"/></label>
        <label>Email<input id="developerEmail" type="email" required maxLength={254} value={form.email} disabled={busy} onChange={e=>setForm({...form,email:e.target.value})}/></label>
        {admin&&data&&<label>Institute<select id="developerInstitute" required value={form.institute} disabled={busy} onChange={e=>setForm({...form,institute:e.target.value})}><option value="">Choose an institute</option>{data.institutes.map(i=><option key={i.code} value={i.code}>{i.code}</option>)}</select></label>}
        <div className="actions"><button id="addDeveloperBtn" type="submit" className="compact" disabled={busy||!form.email.trim()||(admin&&!form.institute)}>Give access</button></div>
      </form>
    </section>
    <section className="card proposal-region"><div className="proposal-sticky-tools"><h2>Lab Developers</h2>
      <InSidebar><label className="admin-search">Search<input type="search" value={query} disabled={busy} placeholder="Name, email or institute" onChange={e=>setQuery(e.target.value)}/></label></InSidebar></div>
      {loading?<p role="status">Loading developers…</p>:data&&(data.developers.length?<Table label="Lab Developers" id="developersTable" columns={columns} rows={rows}/>:<p className="muted">No Lab Developers yet.</p>)}
    </section>
    {confirm&&<Dialog id="removeDeveloperDialog" title={`Remove ${confirm.name}'s Lab Developer access?`} onClose={()=>setConfirm(null)} showClose={false}>
      <p>{confirm.assigned?`${confirm.name} is still assigned to ${confirm.assigned} experiment${confirm.assigned===1?'':'s'}. Assign ${confirm.assigned===1?'it':'them'} to someone else on the lab's page first.`:`${confirm.name} will no longer see any experiments. Their other roles in the portal, and the history of what they developed, stay.`}</p>
      <div className="actions"><button className="secondary compact" onClick={()=>setConfirm(null)}>Cancel</button>{!confirm.assigned&&<button id="confirmRemoveDeveloperBtn" className="compact danger" disabled={busy} onClick={()=>remove(confirm)}>Remove access</button>}</div>
    </Dialog>}
  </section>;
}

// One experiment's developer and team, saved on its own.
function AssignmentRow({experiment,developers,busy,run,onSaved}){
  const [userId,setUserId]=useState(experiment.developerId),[team,setTeam]=useState(experiment.team);
  useEffect(()=>{setUserId(experiment.developerId);setTeam(experiment.team);},[experiment.developerId,experiment.team]);
  const changed=userId!==experiment.developerId||team!==experiment.team;
  async function save(){
    const result=await run('assignDevDeveloper',[{experimentId:experiment.id,userId:userId||null,team}]);
    if(result)onSaved(userId?`${experiment.id} is assigned to ${developers.find(d=>d.id===userId)?.name||'the developer'}.`:`${experiment.id} has no developer now.`);
  }
  const options=experiment.developerId&&!developers.some(d=>d.id===experiment.developerId)?[{id:experiment.developerId,name:experiment.developer},...developers]:developers;
  return <tr className={changed?'changed-row':''}>
    <td>{experiment.id}<br/><span className="muted small">{experiment.title}</span></td>
    <td>{experiment.statusLabel}</td>
    <td><select aria-label={`Developer for ${experiment.id}`} value={userId} disabled={busy} onChange={e=>setUserId(e.target.value)}><option value="">— None —</option>{options.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></td>
    <td><input aria-label={`Team for ${experiment.id}`} value={team} maxLength={120} disabled={busy||!userId} placeholder="Optional" onChange={e=>setTeam(e.target.value)}/></td>
    <td><button className="compact" disabled={busy||!changed} onClick={save}>Save</button></td>
  </tr>;
}

export function LabDevelopers({data,busy,run,onSaved}){
  const working=data.experiments.filter(e=>e.status&&!e.withdrawn);
  if(!working.length)return null;
  return <section className="card" id="labDevelopers"><h2>Developers</h2>
    {data.developers.length===0&&<p className="warning-text">No one at {data.lab.institute} has Lab Developer access yet. Add developers on the Developers page.</p>}
    <div className="table-wrap"><table aria-label="Developer assignments" className="assign-developer-table"><thead><tr><th>Experiment</th><th>Status</th><th>Developer</th><th>Team</th><th></th></tr></thead>
      <tbody>{working.map(e=><AssignmentRow key={e.id} experiment={e} developers={data.developers} busy={busy} run={run} onSaved={onSaved}/>)}</tbody></table></div>
    <p className="muted small">Changing the developer keeps the earlier one in the experiment's history.</p>
  </section>;
}

// ---- Progress -----------------------------------------------------------------------------

const STATUS_TONE={planned:'',under_development:'changed',under_review:'changed',changes_required:'removed',approved:'active',hosted:'active',deferred:'removed',shelved:'removed'};
const when=value=>value?new Date(value).toLocaleString('en-IN',{day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit'}):'';
export function StatusPill({code,label}){return <Pill tone={STATUS_TONE[code]}>{label}</Pill>;}

// Moves one experiment to one of the statuses the role may choose next.
function StatusDialog({experiment,workflow,busy,onClose,onSave}){
  const next=workflow.transitions[experiment.status]||[];
  // Pre-select the forward step (e.g. Approved → Hosted), not a setback such as Changes Required.
  const order=code=>workflow.statuses.findIndex(s=>s.code===code);
  const forward=next.find(code=>order(code)>order(experiment.status)&&!['changes_required','deferred','shelved'].includes(code));
  const [to,setTo]=useState(forward||next[0]||''),[remarks,setRemarks]=useState(''),[hostedUrl,setHostedUrl]=useState(experiment.hostedUrl||'');
  const status=workflow.statuses.find(s=>s.code===to);
  const label=code=>workflow.statuses.find(s=>s.code===code)?.label||code;
  const missing=(status?.requiresReason&&!remarks.trim())||(to==='hosted'&&!/^https?:\/\/\S+$/i.test(hostedUrl.trim()));
  return <Dialog id="statusDialog" title={`Update ${experiment.id}`} onClose={onClose} showClose={false}>
    <p className="muted">{experiment.title} · now <strong>{label(experiment.status)}</strong></p>
    {next.length?<form className="admin-form" onSubmit={e=>{e.preventDefault();onSave({to,remarks,hostedUrl});}}>
      <label>Move to<select id="nextStatus" value={to} onChange={e=>setTo(e.target.value)}>{next.map(code=><option key={code} value={code}>{label(code)}</option>)}</select></label>
      {to==='hosted'&&<label>Hosted link<input id="hostedUrl" type="url" required value={hostedUrl} placeholder="https://" onChange={e=>setHostedUrl(e.target.value)}/></label>}
      <label>{status?.requiresReason?'Reason (required)':'Remarks (optional)'}<textarea id="statusRemarks" maxLength={2000} value={remarks} onChange={e=>setRemarks(e.target.value)}/></label>
      <div className="actions"><button type="button" className="secondary compact" onClick={onClose}>Cancel</button><button id="saveStatusBtn" type="submit" className="compact" disabled={busy||!to||missing}>Save</button></div>
    </form>:<><p>{experiment.status==='hosted'?'This experiment is hosted; its work is complete.':'There is no next step you can set for this experiment. An Admin or the PIC can move it.'}</p>
      <div className="actions"><button className="secondary compact" onClick={onClose}>Close</button></div></>}
  </Dialog>;
}

function HistoryDialog({experimentId,revision,onError,onClose}){
  const {data,loading}=useResource('getDevHistory',[{experimentId}],revision,onError);
  return <Dialog id="historyDialog" title={`History — ${experimentId}`} onClose={onClose} closeLabel="Close">
    {loading||!data?<p role="status">Loading history…</p>:<>
      <p className="muted">{data.experiment.title} · {data.experiment.proposalId}</p>
      <ol className="status-timeline" aria-label="Status changes">{data.changes.map((c,i)=><li key={i}>
        <div><strong>{c.from?`${c.from} → ${c.to}`:c.to}</strong>{c.bulk&&<span className="muted small"> · lab update</span>}</div>
        <div className="muted small">{when(c.at)}{c.by?` · ${c.by}`:''}{c.role?` (${c.role})`:''}</div>
        {c.remarks&&<div className="timeline-remarks">{c.remarks}</div>}
      </li>)}</ol>
      {data.developers.length>0&&<><h3>Developers</h3><ul className="plain-list">{data.developers.map((d,i)=><li key={i}>{d.name}{d.team?` (${d.team})`:''} · from {d.from}{d.to?` to ${d.to}`:' · now'}</li>)}</ul></>}
      {data.plans.length>0&&<><h3>Planned years</h3><ul className="plain-list">{data.plans.map((p,i)=><li key={i}>{p.fy}{p.current?' · current':''}{p.reason?` · ${p.reason}`:''}</li>)}</ul></>}
    </>}
  </Dialog>;
}

function useStatusSave(run,onSaved){
  return async(experiment,{to,remarks,hostedUrl},label)=>{
    const result=await run('setDevStatus',[{experimentId:experiment.id,toStatus:to,remarks,hostedUrl:to==='hosted'?hostedUrl:'',revision:experiment.revision}]);
    if(result)onSaved(`${experiment.id} is now ${label(to)}.`);
    return result;
  };
}

export function MyExperiments({development,revision,onError,busy,run,onSaved}){
  const {data,loading}=useResource('getDevWork',[],revision,onError);
  const [editing,setEditing]=useState(null),[history,setHistory]=useState(null),[state,setState]=useViewState('devWork:state','');
  const save=useStatusSave(run,onSaved);
  const label=code=>data?.statuses.find(s=>s.code===code)?.label||code;
  const list=data?.experiments||[];
  const cards=[['active','In progress',e=>['planned','under_development','changes_required'].includes(e.status),'peach'],['under_review','Under Review',e=>e.status==='under_review','peach'],
    ['done','Approved or Hosted',e=>['approved','hosted'].includes(e.status),'mint'],['parked','Deferred or Shelved',e=>['deferred','shelved'].includes(e.status),'red']];
  const filter=cards.find(c=>c[0]===state)?.[2];
  const columns=[
    {key:'id',label:'Experiment ID'},{key:'title',label:'Experiment'},
    {key:'lab',label:'Lab',render:e=><>{e.lab}<br/><span className="muted small">{e.proposalId}</span></>},
    {key:'plannedFy',label:'Year'},
    {key:'status',label:'Status',render:e=><StatusPill code={e.status} label={e.statusLabel}/>,sort:e=>data.statuses.findIndex(s=>s.code===e.status)},
    {key:'changedAt',label:'Last change',render:e=>when(e.changedAt)},
    {key:'actions',label:'Actions',sortable:false,render:e=><div className="row-actions">
      <button className="view-action" disabled={busy} onClick={()=>setEditing(e)}>Update</button>
      <button className="view-action" disabled={busy} onClick={()=>setHistory(e.id)}>History</button></div>}
  ];
  return <section id="myExperimentsPage">
    {data&&<Cards items={cards.map(([key,label,test,color])=>({key,label,color,count:list.filter(test).length}))} selected={state} onSelect={key=>setState(state===key?'':key)}/>}
    <section className="card proposal-region"><div className="proposal-sticky-tools"><h2>My Experiments</h2>
      <p className="muted small">Move your experiments forward as work progresses. Only an Admin marks an experiment Approved or Hosted.</p></div>
      {loading?<p role="status">Loading experiments…</p>:data&&(list.length?<Table label="My experiments" id="myExperimentsTable" columns={columns} rows={filter?list.filter(filter):list}/>
        :<p className="muted" id="noExperiments">No experiments are assigned to you yet. Your PIC assigns them.</p>)}
    </section>
    {editing&&<StatusDialog experiment={editing} workflow={data} busy={busy} onClose={()=>setEditing(null)} onSave={async values=>{if(await save(editing,values,label))setEditing(null);}}/>}
    {history&&<HistoryDialog experimentId={history} revision={revision} onError={onError} onClose={()=>setHistory(null)}/>}
  </section>;
}

// On a lab's page: every experiment in development, one at a time or several at once.
export function LabProgress({data,revision,onError,busy,run,onSaved}){
  const working=data.experiments.filter(e=>e.status&&!e.withdrawn);
  const [selected,setSelected]=useState([]),[target,setTarget]=useState(''),[remarks,setRemarks]=useState(''),[preview,setPreview]=useState(false);
  const [editing,setEditing]=useState(null),[history,setHistory]=useState(null);
  const save=useStatusSave(run,onSaved);
  useEffect(()=>{setSelected([]);setPreview(false);},[data]);
  if(!working.length)return null;
  const label=code=>data.statuses.find(s=>s.code===code)?.label||code;
  const targets=[...new Set(working.filter(e=>selected.includes(e.id)).flatMap(e=>data.transitions[e.status]||[]))]
    .sort((a,b)=>data.statuses.findIndex(s=>s.code===a)-data.statuses.findIndex(s=>s.code===b));
  const chosen=working.filter(e=>selected.includes(e.id));
  const movable=chosen.filter(e=>(data.transitions[e.status]||[]).includes(target)),blocked=chosen.filter(e=>!movable.includes(e));
  const needsReason=data.statuses.find(s=>s.code===target)?.requiresReason;
  const toggle=(id,on)=>setSelected(list=>on?[...list,id]:list.filter(x=>x!==id));
  async function bulk(){
    const result=await run('bulkDevStatus',[{proposalId:data.lab.id,experimentIds:movable.map(e=>e.id),toStatus:target,remarks}]);
    setPreview(false);
    if(result){setTarget('');setRemarks('');onSaved(`${result.count} experiment${result.count===1?'':'s'} of ${data.lab.id} moved to ${label(target)}.`);}
  }
  return <section className="card" id="labProgress"><h2>Progress</h2>
    <div className="table-wrap"><table aria-label="Experiment progress" className="progress-table"><thead><tr>
      <th><input type="checkbox" aria-label="Select all experiments" checked={selected.length===working.length} onChange={e=>setSelected(e.target.checked?working.map(x=>x.id):[])}/></th>
      <th>Experiment</th><th>Year</th><th>Status</th><th>Developer</th><th>Last change</th><th>Actions</th></tr></thead>
      <tbody>{working.map(e=><tr key={e.id} className={selected.includes(e.id)?'changed-row':''}>
        <td><input type="checkbox" aria-label={`Select ${e.id}`} checked={selected.includes(e.id)} onChange={ev=>toggle(e.id,ev.target.checked)}/></td>
        <td>{e.id}<br/><span className="muted small">{e.title}</span></td><td>{e.plannedFy}</td>
        <td><StatusPill code={e.status} label={e.statusLabel}/>{e.hostedUrl&&<><br/><a className="link small" href={e.hostedUrl} target="_blank" rel="noopener noreferrer">Hosted link</a></>}</td>
        <td>{e.developer||<span className="muted">—</span>}</td><td className="small">{when(e.changedAt)}</td>
        <td><div className="row-actions"><button className="view-action" disabled={busy} onClick={()=>setEditing(e)}>Update</button><button className="view-action" disabled={busy} onClick={()=>setHistory(e.id)}>History</button></div></td>
      </tr>)}</tbody></table></div>
    <div className="admin-toolbar bulk-toolbar">
      <span className="muted">{selected.length} selected</span>
      <label>Move selected to<select id="bulkTarget" aria-label="Move selected to" value={target} disabled={busy||!targets.length} onChange={e=>setTarget(e.target.value)}><option value="">{selected.length?'Choose a status':'Select experiments first'}</option>{targets.map(code=><option key={code} value={code}>{label(code)}</option>)}</select></label>
      <div className="toolbar-buttons"><button id="bulkPreviewBtn" className="compact" disabled={busy||!target||!movable.length} onClick={()=>setPreview(true)}>Review the update</button></div>
    </div>
    {preview&&<Dialog id="bulkDialog" title={`Move ${movable.length} experiment${movable.length===1?'':'s'} to ${label(target)}?`} onClose={()=>setPreview(false)} showClose={false}>
      <ul className="plain-list">{movable.map(e=><li key={e.id}>{e.id} · {e.title}: {e.statusLabel} → {label(target)}</li>)}</ul>
      {blocked.length>0&&<p className="warning-text">Not included, because they cannot move to {label(target)} from where they are: {blocked.map(e=>`${e.id} (${e.statusLabel})`).join(', ')}.</p>}
      <label className="admin-form">{needsReason?'Reason (required)':'Remarks (optional)'}<textarea id="bulkRemarks" maxLength={2000} value={remarks} onChange={e=>setRemarks(e.target.value)}/></label>
      <div className="actions"><button className="secondary compact" onClick={()=>setPreview(false)}>Cancel</button><button id="confirmBulkBtn" className="compact" disabled={busy||(needsReason&&!remarks.trim())} onClick={bulk}>Update {movable.length}</button></div>
    </Dialog>}
    {editing&&<StatusDialog experiment={editing} workflow={data} busy={busy} onClose={()=>setEditing(null)} onSave={async values=>{if(await save(editing,values,label))setEditing(null);}}/>}
    {history&&<HistoryDialog experimentId={history} revision={revision} onError={onError} onClose={()=>setHistory(null)}/>}
  </section>;
}

// ---- Development Dashboard ----------------------------------------------------------------

const PROGRESS_GROUPS=[['planned','Planned'],['under_development','Under Development'],['under_review','Under Review'],['changes_required','Changes Required'],['approved','Approved'],['hosted','Hosted'],['deferred','Deferred'],['shelved','Shelved']];
const pct=(a,b)=>b?Math.round(a*100/b):0;

// Counts per status for a list of experiments, with a total and the share hosted.
function tally(list){
  const counts=Object.fromEntries(PROGRESS_GROUPS.map(([code])=>[code,0]));
  for(const e of list)counts[e.status]=(counts[e.status]||0)+1;
  const included=list.length-counts.deferred-counts.shelved;
  return {...counts,total:list.length,included,hostedPct:pct(counts.hosted,included)};
}
function groupBy(list,key){const map=new Map();for(const e of list){const k=key(e);if(!map.has(k))map.set(k,[]);map.get(k).push(e);}return [...map.entries()].sort((a,b)=>byText(a[0],b[0]));}

const REPORTS=[['institute','By institute'],['domain','By domain'],['lab','By lab'],['fy','By financial year']];

export function DevDashboard({development,revision,onError,busy}){
  const {data,loading}=useResource('getDevDashboard',[],revision,onError);
  const admin=development.role==='admin';
  const [filters,setFilters]=useViewState('devDashboard:filters',{fy:'',institute:'',domain:'',set:'',status:'',query:''});
  const [report,setReport]=useViewState('devDashboard:report',admin?'institute':'lab');
  const set=(key,value)=>setFilters({...filters,[key]:value});
  const all=data?.experiments||[];
  const options=key=>[...new Set(all.map(e=>e[key]).filter(Boolean))].sort(byText);
  const base=all.filter(e=>(!filters.fy||e.fy===filters.fy)&&(!filters.institute||e.institute===filters.institute)&&(!filters.domain||e.domain===filters.domain)
    &&(!filters.set||e.set===filters.set)&&(!filters.query||[e.proposalId,e.lab,e.id,e.title].some(v=>v.toLowerCase().includes(filters.query.toLowerCase()))));
  const shown=filters.status?base.filter(e=>e.status===filters.status):base;
  const totals=tally(base);
  const labs=(data?.labs||[]).filter(l=>(!filters.institute||l.institute===filters.institute)&&(!filters.domain||l.domain===filters.domain)&&(!filters.set||l.set===filters.set)
    &&(!filters.query||[l.id,l.name].some(v=>v.toLowerCase().includes(filters.query.toLowerCase()))));
  const reportKey={institute:e=>e.institute,domain:e=>e.domain,lab:e=>`${e.proposalId}\u0000${e.lab}`,fy:e=>e.fy||'—'}[report];
  const reportRows=groupBy(shown,reportKey).map(([key,list])=>{const [id,lab]=key.split('\u0000');return {id:key,name:report==='lab'?lab:key,proposalId:report==='lab'?id:'',...tally(list),
    labStatus:report==='lab'?data.labs.find(l=>l.id===id)?.labStatus:''};});
  const parked=shown.filter(e=>['deferred','shelved'].includes(e.status));
  const years=groupBy(base,e=>e.fy||'—').map(([fy,list])=>({fy,...tally(list)}));
  const countColumns=[...PROGRESS_GROUPS.map(([code,label])=>({key:code,label})),{key:'total',label:'Total'},{key:'hostedPct',label:'% Hosted',render:r=>`${r.hostedPct}%`}];
  function exportExcel(){
    const header=['Experiment ID','Experiment','Proposal ID','Lab','Set','Institute','Domain','Financial Year','Planned Start','Status','Developer','Team','Started','Sent for Review','Approved','Hosted','Hosted Link','Last Change','Reason (Deferred/Shelved)'];
    const countHeader=PROGRESS_GROUPS.map(([,label])=>label).concat(['Total','% Hosted']);
    const countRow=r=>PROGRESS_GROUPS.map(([code])=>r[code]).concat([r.total,r.hostedPct]);
    const byKey=key=>[[{institute:'Institute',domain:'Domain',fy:'Financial Year'}[key],...countHeader],...groupBy(shown,{institute:e=>e.institute,domain:e=>e.domain,fy:e=>e.fy||'—'}[key]).map(([k,list])=>[k,...countRow(tally(list))])];
    const blob=workbook([
      {name:'Experiments',rows:[header,...shown.map(e=>[e.id,e.title,e.proposalId,e.lab,e.set,e.institute,e.domain,e.fy,e.plannedStart,e.statusLabel,e.developer,e.team,e.started,e.submitted,e.approved,e.hosted,e.hostedUrl,e.changedAt?new Date(e.changedAt).toLocaleString('en-IN'):'',e.reason])]},
      {name:'Labs',rows:[['Proposal ID','Lab','Set','Institute','Domain','Lab Status',...countHeader],...groupBy(shown,e=>e.proposalId).map(([id,list])=>{const lab=data.labs.find(l=>l.id===id)||{};return [id,list[0].lab,list[0].set,list[0].institute,list[0].domain,LAB_STATUS[lab.labStatus]||'',...countRow(tally(list))];})]},
      {name:'By Institute',rows:byKey('institute')},{name:'By Domain',rows:byKey('domain')},{name:'By Financial Year',rows:byKey('fy')},
      {name:'Deferred and Shelved',rows:[['Experiment ID','Experiment','Proposal ID','Lab','Institute','Financial Year','Status','Reason','Since'],...parked.map(e=>[e.id,e.title,e.proposalId,e.lab,e.institute,e.fy,e.statusLabel,e.reason,e.changedAt?new Date(e.changedAt).toLocaleDateString('en-IN'):''])]}
    ]);
    download(blob,`development-dashboard-${new Date().toISOString().slice(0,10)}.xlsx`);
  }
  if(loading||!data)return <section id="devDashboardPage"><DevelopmentNotice development={development}/><p role="status">Loading the dashboard…</p></section>;
  return <section id="devDashboardPage">
    <DevelopmentNotice development={development}/>
    <section className="card"><h2>Development Dashboard</h2>
      <InSidebar className="dev-filters">
        <label>Financial Year<select aria-label="Financial Year" value={filters.fy} onChange={e=>set('fy',e.target.value)}><option value="">All years</option>{data.years.map(y=><option key={y}>{y}</option>)}</select></label>
        {admin&&<label>Institute<select aria-label="Institute" value={filters.institute} onChange={e=>set('institute',e.target.value)}><option value="">All institutes</option>{options('institute').map(v=><option key={v}>{v}</option>)}</select></label>}
        <label>Domain<select aria-label="Domain" value={filters.domain} onChange={e=>set('domain',e.target.value)}><option value="">All domains</option>{options('domain').map(v=><option key={v}>{v}</option>)}</select></label>
        <label>Set<select aria-label="Set" value={filters.set} onChange={e=>set('set',e.target.value)}><option value="">All sets</option>{options('set').map(v=><option key={v}>{v}</option>)}</select></label>
        <label>Status<select aria-label="Status" value={filters.status} onChange={e=>set('status',e.target.value)}><option value="">All statuses</option>{data.statuses.map(s=><option key={s.code} value={s.code}>{s.label}</option>)}</select></label>
        <label className="admin-search">Lab or experiment<input type="search" value={filters.query} placeholder="Proposal ID, lab or EXP ID" onChange={e=>set('query',e.target.value)}/></label>
        <button className="secondary compact" disabled={busy} onClick={()=>setFilters({fy:'',institute:'',domain:'',set:'',status:'',query:''})}>Clear filters</button>
      </InSidebar>
      <div className="admin-toolbar"><div className="toolbar-buttons">
          <button id="exportDevBtn" className="compact" disabled={busy||!shown.length} onClick={exportExcel}>Export to Excel</button></div>
      </div>
      <p className="muted small" id="devSummary">{base.length} experiment{base.length===1?'':'s'} in {new Set(base.map(e=>e.proposalId)).size} lab{new Set(base.map(e=>e.proposalId)).size===1?'':'s'} · {totals.hosted} hosted ({totals.hostedPct}% of those not deferred or shelved) · {labs.filter(l=>l.inDevelopment===0).length} eligible lab{labs.filter(l=>l.inDevelopment===0).length===1?'':'s'} not planned yet</p>
    </section>
    <div id="devStatusCards"><Cards items={PROGRESS_GROUPS.map(([code,label])=>({key:code,label,count:totals[code],color:['hosted','approved'].includes(code)?'mint':['deferred','shelved','changes_required'].includes(code)?'red':'peach'}))} selected={filters.status} onSelect={key=>set('status',filters.status===key?'':key)}/></div>
    <section className="card"><h2>Planned versus hosted</h2>
      {years.length?<div className="table-wrap"><table aria-label="Planned versus hosted" className="planned-hosted"><thead><tr><th>Financial Year</th><th>Planned</th><th>Hosted</th><th>Deferred or Shelved</th><th className="bar-cell">Hosted of planned</th></tr></thead>
        <tbody>{years.map(y=><tr key={y.fy}><td>{y.fy}</td><td>{y.total}</td><td>{y.hosted}</td><td>{y.deferred+y.shelved}</td>
          <td className="bar-cell"><div className="progress-bar" role="img" aria-label={`${y.hostedPct}% hosted`}><span style={{width:`${y.hostedPct}%`}}/></div><span className="small">{y.hostedPct}%</span></td></tr>)}</tbody></table></div>
        :<p className="muted">Nothing is planned yet.</p>}
      <p className="muted small">Planned counts every experiment with a plan in that year; the share hosted leaves out those deferred or shelved.</p>
    </section>
    <section className="card proposal-region"><div className="proposal-sticky-tools"><h2>Reports</h2>
      <div className="report-tabs" role="tablist">{REPORTS.filter(([key])=>admin||key!=='institute').map(([key,label])=><button key={key} role="tab" aria-selected={report===key} className={`secondary compact${report===key?' active-tab':''}`} onClick={()=>setReport(key)}>{label}</button>)}</div></div>
      <Table label={`Report ${REPORTS.find(r=>r[0]===report)[1]}`} id="devReportTable" className="dev-report-table" defaultSort={{key:'',direction:0}}
        columns={[...(report==='lab'?[{key:'proposalId',label:'Proposal ID'},{key:'name',label:'Lab'},{key:'labStatus',label:'Lab Status',render:r=><Pill tone={LAB_STATUS_COLOR[r.labStatus]}>{LAB_STATUS[r.labStatus]}</Pill>}]
          :[{key:'name',label:{institute:'Institute',domain:'Domain',fy:'Financial Year'}[report]}]),...countColumns]} rows={reportRows}/>
    </section>
    <section className="card"><h2>Deferred and shelved</h2>
      {parked.length?<Table label="Deferred and shelved" id="parkedTable" stickyHeader={false} columns={[{key:'id',label:'Experiment',render:e=><>{e.id}<br/><span className="muted small">{e.title}</span></>},
        {key:'lab',label:'Lab',render:e=><>{e.lab}<br/><span className="muted small">{e.proposalId} · {e.institute}</span></>},{key:'fy',label:'Year'},
        {key:'statusLabel',label:'Status',render:e=><StatusPill code={e.status} label={e.statusLabel}/>},{key:'reason',label:'Reason'},{key:'changedAt',label:'Since',render:e=>shortDate(e.changedAt)}]} rows={parked}/>
        :<p className="muted">No experiments are deferred or shelved{filters.fy||filters.institute||filters.domain||filters.set||filters.query?' for these filters':''}.</p>}
    </section>
    <section className="card proposal-region"><div className="proposal-sticky-tools"><h2>Experiments ({shown.length})</h2></div>
      <Table label="Experiments in development" id="devExperimentsTable" columns={[{key:'id',label:'Experiment ID'},{key:'title',label:'Experiment'},
        {key:'lab',label:'Lab',render:e=><>{e.lab}<br/><span className="muted small">{e.proposalId}</span></>},...(admin?[{key:'institute',label:'Institute'}]:[]),{key:'domain',label:'Domain'},
        {key:'fy',label:'Year'},{key:'statusLabel',label:'Status',render:e=><StatusPill code={e.status} label={e.statusLabel}/>},{key:'developer',label:'Developer'},
        {key:'changedAt',label:'Last change',render:e=>shortDate(e.changedAt)}]} rows={shown}/>
    </section>
  </section>;
}

// ---- Admin: release ------------------------------------------------------------------------

export function Release({revision,onError,busy,run,onSaved}){
  const {data,loading}=useResource('getDevRelease',[],revision,onError);
  const [enabled,setEnabled]=useState(false),[pilot,setPilot]=useState([]),[mode,setMode]=useState('off'),[confirm,setConfirm]=useState(false);
  useEffect(()=>{if(!data)return;const ids=data.institutes.filter(i=>data.pilot.includes(i.code)).map(i=>i.id);setEnabled(data.enabled);setPilot(ids);setMode(!data.enabled?'off':ids.length?'pilot':'all');},[data]);
  if(loading||!data)return <section id="releasePage"><p role="status">Loading…</p></section>;
  const now=!data.enabled?'Off: only Admins can see Development Tracking.':data.pilot.length?`Pilot: open to ${data.pilot.join(' and ')}.`:'Released to every institute.';
  const next=mode==='off'?'Only Admins will see it.':mode==='pilot'?(pilot.length?`Only ${data.institutes.filter(i=>pilot.includes(i.id)).map(i=>i.code).join(' and ')} will see it, besides Admins.`:'Choose at least one institute.'):'Every PIC and Lab Developer will see it.';
  const changed=mode!==(!data.enabled?'off':data.pilot.length?'pilot':'all')||(mode==='pilot'&&JSON.stringify([...pilot].sort())!==JSON.stringify(data.institutes.filter(i=>data.pilot.includes(i.code)).map(i=>i.id).sort()));
  async function save(){
    setConfirm(false);
    const result=await run('saveDevRelease',[{enabled:mode!=='off',pilot:mode==='pilot'?pilot:[]}]);
    if(result)onSaved(mode==='off'?'Development Tracking is switched off. Only Admins can see it; nothing was deleted.':mode==='pilot'?'Development Tracking is open to the pilot institutes.':'Development Tracking is released to every institute.');
  }
  const c=data.checks;
  return <section id="releasePage">
    <section className="card"><h2>Release Development Tracking</h2>
      <p><strong>Now:</strong> <span id="releaseNow">{now}</span></p>
      <fieldset className="plan-scope release-modes"><legend>Who can see it</legend>
        {[['off','Off (Admins only)'],['pilot','Pilot institutes only'],['all','Every institute']].map(([key,label])=><label key={key} className="checkbox-label"><input type="radio" name="releaseMode" checked={mode===key} disabled={busy} onChange={()=>{setMode(key);setEnabled(key!=='off');}}/>{label}</label>)}
      </fieldset>
      {mode==='pilot'&&<div className="pilot-list" role="group" aria-label="Pilot institutes">{data.institutes.map(i=><label key={i.id} className="checkbox-label"><input type="checkbox" checked={pilot.includes(i.id)} disabled={busy} onChange={e=>setPilot(list=>e.target.checked?[...list,i.id]:list.filter(x=>x!==i.id))}/>{i.code}{i.name&&i.name!==i.code?` — ${i.name}`:''} <span className="muted small">({i.pics} PIC{i.pics===1?'':'s'}, {i.labs} eligible lab{i.labs===1?'':'s'})</span></label>)}</div>}
      <p className="muted">{next} Switching off hides the pages but keeps every plan, status and history.</p>
      <div className="actions"><button id="saveReleaseBtn" className="compact" disabled={busy||!changed||(mode==='pilot'&&!pilot.length)} onClick={()=>setConfirm(true)}>Save</button></div>
    </section>
    <section className="card"><h2>Before releasing</h2>
      <ul className="release-checks">
        <li className={c.statuses===8?'ok':'bad'}>{c.statuses} statuses set up (8 expected)</li>
        <li className={c.openYears?'ok':'bad'}>{c.openYears} financial year{c.openYears===1?'':'s'} open for planning</li>
        <li className={c.eligibleLabs?'ok':'bad'}>{c.eligibleLabs} lab{c.eligibleLabs===1?'':'s'} can be planned (selected or allowed)</li>
        <li className={c.picsMissing?'bad':'ok'}>{c.picsMissing?`${c.picsMissing} PIC${c.picsMissing===1?' has':'s have'} no Development Tracking role. Save them once in Manage Users.`:'Every PIC can use Development Tracking'}</li>
      </ul>
    </section>
    {confirm&&<Dialog id="releaseDialog" title="Change who can see Development Tracking?" onClose={()=>setConfirm(false)} showClose={false}>
      <p>{next}</p>
      <div className="actions"><button className="secondary compact" onClick={()=>setConfirm(false)}>Cancel</button><button id="confirmReleaseBtn" className="compact" disabled={busy} onClick={save}>Confirm</button></div>
    </Dialog>}
  </section>;
}
