// Admin pages: Manage Users, Assignments and Experiments.
// Hiding these pages from other roles is a convenience only; the server and the database check
// every change again. Each save sends the version the Admin saw, so a change someone else made
// in the meantime is refused instead of overwritten.
import React,{useEffect,useMemo,useState} from 'react';
import {useResource} from '../hooks.js';
import {useViewState} from '../view-state.js';
import {Table} from './Common.jsx';
import {Dialog} from './Dialog.jsx';
import {InSidebar} from './SidebarFilters.jsx';

const ROLES=['Admin','PIC','LDC','Assistant Reviewer'];
const byText=(a,b)=>String(a).localeCompare(String(b),undefined,{sensitivity:'base'});
const matches=(row,query,keys)=>!query||keys.some(key=>String(row[key]||'').toLowerCase().includes(query.toLowerCase()));

function Search({value,onChange,label,busy}){
  return <label className="admin-search">{label}<input type="search" value={value} disabled={busy} placeholder="Type to filter" onChange={e=>onChange(e.target.value)}/></label>;
}

// ---- Manage Users ------------------------------------------------------------------------

export function ManageUsers({revision,onError,busy,run,onSaved}){
  const {data,loading}=useResource('getManagedUsers',[],revision,onError);
  const [query,setQuery]=useViewState('manageUsers:query',''),[role,setRole]=useViewState('manageUsers:role',''),[showRemoved,setShowRemoved]=useViewState('manageUsers:removed',false),[editing,setEditing]=useState(null),[confirm,setConfirm]=useState(null);
  const rows=(data?.users||[]).filter(u=>(showRemoved||u.status==='Active')&&(!role||u.primaryRole===role||u.secondaryRole===role)&&matches(u,query,['name','email','institute','domain']));
  async function setStatus(user,active){
    const result=await run('setUserStatus',[{id:user.id,active,version:user.version}]);
    setConfirm(null);
    if(result)onSaved(active?`${user.name} can sign in again.`:`${user.name} was removed. They can no longer sign in; their reviews and history are kept.`);
  }
  const columns=[
    {key:'name',label:'Name'},
    {key:'email',label:'Email'},
    {key:'roles',label:'Role',render:u=>[u.primaryRole,u.secondaryRole].filter(Boolean).join(' + ')||'—',sort:u=>u.primaryRole},
    {key:'institute',label:'Institute'},
    {key:'domain',label:'Domain'},
    {key:'assignments',label:'Assigned Proposals'},
    {key:'status',label:'Status',render:u=><span className={`status-pill ${u.status==='Active'?'active':'removed'}`}>{u.status==='Active'?'Active':'Removed'}</span>},
    {key:'actions',label:'Actions',sortable:false,render:u=><div className="row-actions">
      <button className="view-action" disabled={busy} onClick={()=>setEditing(u)}>Edit</button>
      {u.id===data.me?null:u.status==='Active'
        ?<button className="view-action danger-link" disabled={busy} onClick={()=>setConfirm(u)}>Remove</button>
        :<button className="view-action" disabled={busy} onClick={()=>setStatus(u,true)}>Restore</button>}
    </div>}
  ];
  return <section id="manageUsersPage">
    <section className="card proposal-region">
      <div className="proposal-sticky-tools"><h2>Manage Users</h2>
        <InSidebar>
          <Search label="Search" value={query} onChange={setQuery} busy={busy}/>
          <label>Role<select aria-label="Role" value={role} disabled={busy} onChange={e=>setRole(e.target.value)}><option value="">All roles</option>{ROLES.map(r=><option key={r}>{r}</option>)}</select></label>
          <label className="checkbox-label"><input type="checkbox" checked={showRemoved} disabled={busy} onChange={e=>setShowRemoved(e.target.checked)}/>Show removed users</label>
        </InSidebar>
        <div className="admin-toolbar">
          <div className="toolbar-buttons"><button id="addUserBtn" className="compact" disabled={busy||!data} onClick={()=>setEditing({})}>Add user</button></div>
        </div>
        <p className="muted small">Removing a user stops their sign-in but keeps their reviews and history. You can restore them later.</p>
      </div>
      {loading?<p role="status">Loading users…</p>:data&&<Table label="Users" id="manageUsersTable" columns={columns} rows={rows} serialNumbers rowClassName={u=>u.status==='Active'?'':'removed-row'}/>}
    </section>
    {editing&&<UserEditor user={editing} lists={data} busy={busy} onClose={()=>setEditing(null)} onSave={async form=>{const result=await run('saveUser',[form]);if(result){setEditing(null);onSaved(form.id?`${form.name} was updated.`:`${form.name} was added. They can sign in with ${form.email}.`);}}}/>}
    {confirm&&<Dialog id="removeUserDialog" title={`Remove ${confirm.name}?`} onClose={()=>setConfirm(null)} showClose={false}>
      <p>{confirm.name} will no longer be able to sign in. Their reviews, rankings and history are kept, and you can restore them later.</p>
      {confirm.assignments>0&&<p className="warning-text">They are still assigned to {confirm.assignments} proposal{confirm.assignments===1?'':'s'}. Reassign {confirm.assignments===1?'it':'them'} on the Assignments page.</p>}
      <div className="actions"><button className="secondary compact" onClick={()=>setConfirm(null)}>Cancel</button><button id="confirmRemoveBtn" className="compact danger" disabled={busy} onClick={()=>setStatus(confirm,false)}>Remove user</button></div>
    </Dialog>}
  </section>;
}

function UserEditor({user,lists,busy,onClose,onSave}){
  const [form,setForm]=useState({id:user.id||'',version:user.version||'',name:user.name||'',email:user.email||'',primaryRole:user.primaryRole||'LDC',secondaryRole:user.secondaryRole||'',institute:user.institute||'',domain:user.domain||''});
  const set=(key,value)=>setForm(f=>({...f,[key]:value}));
  const roles=[form.primaryRole,form.secondaryRole];
  const needsInstitute=roles.some(r=>['PIC','LDC','Assistant Reviewer'].includes(r)),needsDomain=roles.some(r=>['LDC','Assistant Reviewer'].includes(r));
  const secondOptions=form.primaryRole==='PIC'?['LDC']:form.primaryRole==='LDC'?['PIC']:[];
  useEffect(()=>{if(form.secondaryRole&&!secondOptions.includes(form.secondaryRole))set('secondaryRole','');},[form.primaryRole]);// eslint-disable-line react-hooks/exhaustive-deps
  const isSelf=user.id&&user.id===lists.me;
  return <Dialog id="userDialog" title={user.id?`Edit ${user.name}`:'Add user'} onClose={onClose} showClose={false}>
    <form className="admin-form" onSubmit={e=>{e.preventDefault();onSave({...form,institute:needsInstitute?form.institute:'',domain:needsDomain?form.domain:''});}}>
      <label>Name<input id="userName" required maxLength={120} value={form.name} onChange={e=>set('name',e.target.value)}/></label>
      <label>Email<input id="userEmail" type="email" required maxLength={254} value={form.email} onChange={e=>set('email',e.target.value)}/></label>
      <label>Role<select id="userRole" value={form.primaryRole} disabled={isSelf} onChange={e=>set('primaryRole',e.target.value)}>{ROLES.map(r=><option key={r}>{r}</option>)}</select></label>
      {isSelf&&<p className="muted small">You cannot change your own Admin role.</p>}
      {secondOptions.length>0&&<label>Second role<select id="userSecondRole" value={form.secondaryRole} onChange={e=>set('secondaryRole',e.target.value)}><option value="">None</option>{secondOptions.map(r=><option key={r}>{r}</option>)}</select></label>}
      {needsInstitute&&<label>Institute<select id="userInstitute" required value={form.institute} onChange={e=>set('institute',e.target.value)}><option value="">Choose an institute</option>{lists.institutes.map(i=><option key={i.code} value={i.code}>{i.name&&i.name!==i.code?`${i.code} — ${i.name}`:i.code}</option>)}</select></label>}
      {needsDomain&&<label>Domain<select id="userDomain" required value={form.domain} onChange={e=>set('domain',e.target.value)}><option value="">Choose a domain</option>{lists.domains.map(d=><option key={d}>{d}</option>)}</select></label>}
      {user.otherRoles?.length>0&&<p className="muted small">Roles in other modules ({user.otherRoles.join(', ')}) are not changed here.</p>}
      <div className="actions"><button type="button" className="secondary compact" onClick={onClose}>Cancel</button><button id="saveUserBtn" type="submit" className="compact" disabled={busy}>{user.id?'Save changes':'Add user'}</button></div>
    </form>
  </Dialog>;
}

// ---- Assignments -------------------------------------------------------------------------

export function Assignments({revision,onError,busy,run,onSaved,onDirty}){
  const {data,loading}=useResource('getAssignments',[],revision,onError);
  const [edits,setEdits]=useState({}),[query,setQuery]=useViewState('assignments:query',''),[domain,setDomain]=useViewState('assignments:domain',''),[unassigned,setUnassigned]=useViewState('assignments:unassigned',false);
  useEffect(()=>{setEdits({});},[data]);
  const changed=Object.keys(edits).length;
  useEffect(()=>{onDirty(changed>0);},[changed,onDirty]);
  const proposals=useMemo(()=>(data?.proposals||[]).map(p=>({...p,...edits[p.id]})),[data,edits]);
  const domains=[...new Set(proposals.map(p=>p.domain))].sort(byText);
  const rows=proposals.filter(p=>(!domain||p.domain===domain)&&(!unassigned||!p.ldc)&&matches(p,query,['id','name','institute']));
  function change(p,key,value){
    const original=data.proposals.find(x=>x.id===p.id),next={...p,[key]:value};
    setEdits(all=>{const copy={...all};if(['ldc','secondLdc','assistant'].every(k=>next[k]===original[k]))delete copy[p.id];else copy[p.id]={ldc:next.ldc,secondLdc:next.secondLdc,assistant:next.assistant};return copy;});
  }
  // People in the proposal's domain come first; anyone else is listed after them.
  const options=(people,p,key)=>{const own=people.filter(x=>x.domain===p.domain),others=people.filter(x=>x.domain!==p.domain);
    return <select aria-label={`${{ldc:'LDC',secondLdc:'Second LDC',assistant:'Assistant Reviewer'}[key]} for ${p.id}`} value={p[key]} disabled={busy||p.reviewed} onChange={e=>change(p,key,e.target.value)}>
      <option value="">— None —</option>
      {own.length>0&&<optgroup label={p.domain}>{own.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</optgroup>}
      {others.length>0&&<optgroup label="Other domains">{others.map(x=><option key={x.id} value={x.id}>{x.name} ({x.domain||'no domain'})</option>)}</optgroup>}
    </select>;};
  async function save(){
    const changes=Object.entries(edits).map(([proposalId,value])=>({proposalId,version:data.proposals.find(p=>p.id===proposalId).version,...value}));
    const result=await run('saveAssignments',[{changes}]);
    if(result){onDirty(false);onSaved(`Assignments saved for ${result.saved} proposal${result.saved===1?'':'s'}.`);}
  }
  const columns=[
    {key:'id',label:'Proposal ID',render:p=><>{p.id}{p.reviewed?<><br/><span className="status-pill locked" title="The final review is in, so the assignment is fixed.">Reviewed</span></>:edits[p.id]?<><br/><span className="status-pill changed">Changed</span></>:null}</>},
    {key:'name',label:'Proposal Name'},
    {key:'institute',label:'Institute'},
    {key:'domain',label:'Domain'},
    {key:'ldc',label:'LDC',sortable:false,render:p=>options(data.ldcs,p,'ldc')},
    {key:'secondLdc',label:'Second LDC',sortable:false,render:p=>options(data.ldcs,p,'secondLdc')},
    {key:'assistant',label:'Assistant Reviewer',sortable:false,render:p=>options(data.assistants,p,'assistant')}
  ];
  return <section id="assignmentsPage"><section className="card proposal-region">
    <div className="proposal-sticky-tools"><h2>Assignments</h2>
      <InSidebar>
        <Search label="Search" value={query} onChange={setQuery} busy={busy}/>
        <label>Domain<select aria-label="Domain" value={domain} disabled={busy} onChange={e=>setDomain(e.target.value)}><option value="">All domains</option>{domains.map(d=><option key={d}>{d}</option>)}</select></label>
        <label className="checkbox-label"><input type="checkbox" checked={unassigned} disabled={busy} onChange={e=>setUnassigned(e.target.checked)}/>Only proposals without an LDC</label>
      </InSidebar>
      <div className="admin-toolbar">
        <div className="toolbar-buttons"><button className="secondary compact" disabled={busy||!changed} onClick={()=>setEdits({})}>Undo changes</button>
        <button id="saveAssignmentsBtn" className="compact" disabled={busy||!changed} onClick={save}>Save {changed||''} change{changed===1?'':'s'}</button></div>
      </div>
      <p className="muted small">Choose reviewers for each proposal, then save. Once a proposal has its final review, its reviewers can no longer be changed.</p>
    </div>
    {loading?<p role="status">Loading assignments…</p>:data&&<Table label="Assignments" id="assignmentsTable" className="assignments-table" columns={columns} rows={rows} rowClassName={p=>edits[p.id]?'changed-row':''}/>}
  </section></section>;
}

// ---- Experiments -------------------------------------------------------------------------

export function Experiments({revision,onError,busy,run,onSaved,onDirty}){
  const [proposalId,setProposalId]=useViewState('experiments:proposal','');
  const list=useResource('getExperiments',[{}],revision,onError);
  const detail=useResource('getExperiments',[{proposalId}],revision,onError,!!proposalId);
  const [items,setItems]=useState([]),[query,setQuery]=useViewState('experiments:query','');
  useEffect(()=>{setItems((detail.data?.experiments||[]).map(e=>({...e})));},[detail.data]);
  const original=JSON.stringify(detail.data?.experiments||[]),dirty=!!detail.data&&JSON.stringify(items)!==original;
  useEffect(()=>{onDirty(dirty);},[dirty,onDirty]);
  function choose(id){if(dirty&&!window.confirm('You have unsaved changes. Discard them and continue?'))return;onDirty(false);setProposalId(id);}
  const update=(index,patch)=>setItems(all=>all.map((e,i)=>i===index?{...e,...patch}:e));
  const move=(index,step)=>setItems(all=>{const copy=[...all],target=index+step;if(target<0||target>=copy.length)return all;[copy[index],copy[target]]=[copy[target],copy[index]];return copy;});
  async function save(){
    const result=await run('saveExperiments',[{proposalId,version:detail.data.version,experiments:items.map(({id,title,withdrawn})=>({id,title,withdrawn}))}]);
    if(result){onDirty(false);onSaved(`Experiments saved for ${proposalId}.`);}
  }
  if(!proposalId){
    const rows=(list.data?.proposals||[]).filter(p=>matches(p,query,['id','name','institute','domain']));
    const columns=[{key:'id',label:'Proposal ID'},{key:'name',label:'Proposal Name'},{key:'institute',label:'Institute'},{key:'domain',label:'Domain'},
      {key:'declared',label:'Declared',render:p=>p.declared??'—'},{key:'active',label:'Experiments',render:p=>p.total?`${p.active}${p.total>p.active?` (+${p.total-p.active} withdrawn)`:''}`:'None yet'},
      {key:'open',label:'Actions',sortable:false,render:p=><button className="view-action" disabled={busy} onClick={()=>choose(p.id)}>Edit experiments</button>}];
    return <section id="experimentsPage"><section className="card proposal-region">
      <div className="proposal-sticky-tools"><h2>Experiments</h2><InSidebar><Search label="Search" value={query} onChange={setQuery} busy={busy}/></InSidebar>
        <p className="muted small">Choose a proposal to list, rename, reorder or withdraw its experiments.</p></div>
      {list.loading?<p role="status">Loading proposals…</p>:<Table label="Proposals" id="experimentProposalsTable" columns={columns} rows={rows}/>}
    </section></section>;
  }
  const active=items.filter(e=>!e.withdrawn).length;
  return <section id="experimentsPage"><section className="card">
    <h2>Experiments — {detail.data?.proposal.name||proposalId}</h2>
    <div className="admin-toolbar">
      <button id="backToProposalsBtn" className="secondary compact" disabled={busy} onClick={()=>choose('')}>← All proposals</button>
      <span className="muted">{proposalId} · {active} active{detail.data?.proposal.declared!=null?` · ${detail.data.proposal.declared} declared in the proposal`:''}</span>
    </div>
    {detail.loading?<p role="status">Loading experiments…</p>:detail.data&&<>
      <ol className="experiment-list" id="experimentList">{items.map((e,i)=><li key={e.id||'new'+i} className={e.withdrawn?'withdrawn':''}>
        <span className="experiment-number">{i+1}</span>
        <input aria-label={`Experiment ${i+1} title`} value={e.title} maxLength={300} disabled={busy||e.withdrawn} onChange={ev=>update(i,{title:ev.target.value})}/>
        <span className="muted small experiment-id">{e.id||'New'}</span>
        <button className="secondary compact icon-button" aria-label={`Move experiment ${i+1} up`} disabled={busy||i===0} onClick={()=>move(i,-1)}>↑</button>
        <button className="secondary compact icon-button" aria-label={`Move experiment ${i+1} down`} disabled={busy||i===items.length-1} onClick={()=>move(i,1)}>↓</button>
        {e.id?<button className="secondary compact" disabled={busy} onClick={()=>update(i,{withdrawn:!e.withdrawn})}>{e.withdrawn?'Restore':'Withdraw'}</button>
          :<button className="secondary compact" disabled={busy} onClick={()=>setItems(all=>all.filter((_x,j)=>j!==i))}>Remove</button>}
      </li>)}</ol>
      {!items.length&&<p className="muted">No experiments yet. Add the first one.</p>}
      <p className="muted small">Experiments that already have an ID are never deleted; withdraw them instead, so their history is kept.</p>
      <div className="actions">
        <button id="addExperimentBtn" className="secondary compact" disabled={busy} onClick={()=>setItems(all=>[...all,{title:'',withdrawn:false,origin:'added'}])}>Add experiment</button>
        <button className="secondary compact" disabled={busy||!dirty} onClick={()=>setItems(JSON.parse(original))}>Undo changes</button>
        <button id="saveExperimentsBtn" className="compact" disabled={busy||!dirty} onClick={save}>Save experiments</button>
      </div>
    </>}
  </section></section>;
}
