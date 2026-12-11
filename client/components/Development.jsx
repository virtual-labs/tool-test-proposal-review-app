// Development Tracking: Lab Planning (Stage 2, step 2).
// A PIC plans their institute's selected labs; an Admin can do the same for every
// institute. The database checks every rule again when the plan is saved or submitted.
import React,{useEffect,useMemo,useState} from 'react';
import {useResource} from '../hooks.js';
import {useViewState} from '../view-state.js';
import {Cards,Table} from './Common.jsx';
import {Dialog} from './Dialog.jsx';

export const LAB_STATUS={not_planned:'Not planned',planned:'Planned',under_development:'Under Development',partially_hosted:'Partially Hosted',hosted:'Hosted',deferred:'Deferred',shelved:'Shelved'};
const LAB_STATUS_COLOR={not_planned:'',planned:'peach',under_development:'peach',partially_hosted:'mint',hosted:'mint',deferred:'pink',shelved:'pink'};
const PLAN_STATUS={draft:'Draft — not submitted',submitted:'Waiting for approval',returned:'Returned for changes'};
// An experiment can be put in a plan unless work on it has already started.
const PLANNABLE=['','planned','deferred','shelved'];
const byText=(a,b)=>String(a).localeCompare(String(b),undefined,{sensitivity:'base'});

function Pill({tone,children,title}){return <span className={`status-pill ${tone||''}`} title={title}>{children}</span>;}

export function DevelopmentNotice({development}){
  return development&&!development.enabled?<p className="message dev-prerelease">Development Tracking is not released yet. Only Admins can see it; PICs will see it once it is switched on.</p>:null;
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
        <div className="admin-toolbar">
          <label className="admin-search">Search<input type="search" value={query} disabled={busy} placeholder="Proposal ID, lab or domain" onChange={e=>setQuery(e.target.value)}/></label>
          {development.role==='admin'&&<label>Institute<select aria-label="Institute" value={institute} disabled={busy} onChange={e=>setInstitute(e.target.value)}><option value="">All institutes</option>{institutes.map(i=><option key={i}>{i}</option>)}</select></label>}
          <label className="checkbox-label"><input type="checkbox" checked={all} disabled={busy} onChange={e=>setAll(e.target.checked)}/>Show labs that were not selected</label>
        </div>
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
