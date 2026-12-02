import {useViewState} from '../view-state.js';
import {matchesSet,filterBoard} from '../../shared/proposal-set.js';
import React,{useState} from 'react';
import {Table,Cards,Filters,SetFilter,SelectionStatusFilter,Link,DisplayDate} from './Common.jsx';
import {Justification} from './Dialog.jsx';
import {useResource} from '../hooks.js';

function experimentCount(row){const raw=String(row.numberOfExperiments??'').trim(),count=Number(raw);return raw&&Number.isSafeInteger(count)&&count>=0?count:null;}

export function ProposalTable({rows,scope='personal',onOpen,onView,onDownload,busy=false,extra=[],defaultSort,showDate=true,dateLabel='Submitted on',selectionEditor,toolbarFilter,showSelected=false,showExperiments=false,selectedLayout=false,hideSubmitted=false,onShare,sharedView=false,title}){
  const [selected,setSelected]=useState([]);
  const allowed=rows.filter(r=>r.downloadable).map(r=>r.id),ids=selected.filter(id=>allowed.includes(id));
  let columns=[...(allowed.length?[{key:'select',label:<input type="checkbox" className="review-check" aria-label="Select all reviews in this list" checked={!!allowed.length&&allowed.every(id=>ids.includes(id))} onChange={e=>setSelected(e.target.checked?allowed:[])}/>,sortable:false,render:r=>r.downloadable?<input className="review-check" type="checkbox" aria-label={`Select review ${r.id}`} checked={ids.includes(r.id)} onChange={e=>setSelected(e.target.checked?[...selected,r.id]:selected.filter(id=>id!==r.id))}/>:null}]:[]),
    {key:'id',label:'Proposal ID'},{key:'name',label:'Proposal Name'},
    ...(scope!=='personal'?[{key:'reviewer',label:'Reviewer',render:r=>r.reviewer||(r.assignedReviewers||[]).join(', ')||'Not assigned'}]:[]),
    ...(scope==='admin'?[{key:'domain',label:'Domain'},{key:'institute',label:'Institute'}]:[]),
    ...extra,...(showExperiments?[{key:'numberOfExperiments',label:'Experiments',sort:r=>experimentCount(r)??-1,render:r=>experimentCount(r)??'Not recorded'}]:[]),...(showDate?[{key:'date',label:dateLabel,sort:r=>r.order||r.updatedAt||r.submittedAt,render:r=><DisplayDate value={r.submittedAt||r.updatedAt}/>}]:[]),
    ...(scope!=='domain'?[{key:'actions',label:'Action',sortable:false,render:r=><div className="row-actions">{r.state==='reviewed'?scope==='domain'?null:<button disabled={busy} className="view-action" onClick={()=>onView(r.id)}>View Review</button>:scope==='personal'?<button disabled={busy} className="view-action" onClick={()=>onOpen(r.id)}>{r.state==='draft'?'Resume Draft':'Start Review'}</button>:null}</div>}]:[]),...(selectionEditor?[{key:'selected',label:'Selected',sortable:false,render:r=><select aria-label={`Selected for ${r.id}`} value={selectionEditor.edits[r.id]?.selected??r.selected??'-'} disabled={busy||!r.downloadable} onChange={e=>selectionEditor.onChange(r,e.target.value)}><option value="-">-</option><option value="Yes">Yes</option><option value="No">No</option><option value="On Hold">On Hold</option></select>}]:[]),...(showSelected?[{key:'selected',label:'Selected',render:r=>r.selected||'-'}]:[])];
  const sharingColumn={key:'sharing',label:'Shared',sort:r=>r.shared,render:r=>r.shared?'Yes':'No'};
  const selectColumn=columns.find(c=>c.key==='select');
  if(sharedView)columns.push({key:'sharedAction',label:'Action',sortable:false,render:r=><button className="view-action" disabled={busy} onClick={()=>onView(r.id)}>View Review</button>});
  const shareRows=rows.filter(r=>ids.includes(r.id)&&r.canShare);
  const remarks={key:'remarks',label:'Remarks',sortable:false,render:r=><Justification label="Remarks" saveLabel="Save Selections" name={r.name} value={selectionEditor?.edits[r.id]?.remarks??r.remarks??''} busy={busy} onChange={selectionEditor&&r.downloadable?value=>selectionEditor.onChange(r,value,'remarks'):undefined}/>};
  if(selectionEditor)columns.push(remarks);
  if(selectedLayout){
    const selection=columns.find(c=>c.key==='selected')||{key:'selected',label:'Selected',render:r=>r.selected||'-'};
    columns=[{key:'id',label:'Proposal ID'},{key:'name',label:'Proposal Name'},
      {key:'numberOfExperiments',label:'Experiments',sort:r=>experimentCount(r)??-1,render:r=>experimentCount(r)??'Not recorded'},
      ...(scope==='domain'?[]:[{key:'actions',label:'Action',sortable:false,render:r=><button className="view-action" disabled={busy} onClick={()=>onView(r.id)}>View Review</button>}]),
      ...(scope==='monitor'?[]:[{key:'overallScore',label:'Overall Score',render:r=>r.overallScore==null?'-':`${r.overallScore}/42`}]),
      {key:'rank',label:'Rank',render:r=>r.rank??'-'},
      {key:'justification',label:'Justification',sortable:false,render:r=><Justification name={r.name} value={r.justification} busy={busy}/>},selection,remarks,
      {key:'date',label:'Submitted on',sort:r=>r.order,render:r=><DisplayDate value={r.submittedAt}/>}];
  }
  if(onShare){if(selectedLayout&&selectColumn)columns.unshift(selectColumn);columns.push(sharingColumn);}
  if(selectionEditor&&selectedLayout)columns=columns.filter(c=>!['numberOfExperiments','overallScore','justification'].includes(c.key));
  if(scope==='domain')columns=columns.filter(c=>c.key!=='justification');
  if(hideSubmitted)columns=columns.filter(c=>c.key!=='date');
  if(scope==='domain')columns=[...columns.filter(c=>c.key!=='date'),...columns.filter(c=>c.key==='date')];
  const counts=rows.map(experimentCount),total=counts.reduce((sum,count)=>sum+(count??0),0),missing=counts.filter(count=>count===null).length;
  const footer=(showExperiments||selectedLayout)&&columns.some(c=>c.key==='numberOfExperiments')?<tr><th scope="row" colSpan={columns.findIndex(c=>c.key==='numberOfExperiments')+1}>Total</th><td><strong>{total}</strong>{missing>0&&<span className="muted small"> (incomplete: {missing} lab(s) missing a valid count)</span>}</td>{columns.slice(columns.findIndex(c=>c.key==='numberOfExperiments')+1).map(c=><td key={c.key}/>)}</tr>:undefined;
  return <div className="proposal-region"><div className="proposal-sticky-tools">{title&&<h2>{title}</h2>}{(allowed.length>0||toolbarFilter)&&<div className="review-download-toolbar">{allowed.length>0&&<><button className="secondary compact" disabled={busy||!ids.length} onClick={async()=>{await onDownload(ids);setSelected([]);}}>Download Selected Reviews</button><button className="secondary compact" onClick={()=>setSelected(allowed)}>Select All</button><button className="secondary compact" onClick={()=>setSelected([])}>Clear</button><span>{ids.length} selected</span></>}{onShare&&<><button className="compact" disabled={busy||!shareRows.length||shareRows.length!==ids.length||!shareRows.some(r=>!r.shared)} onClick={async()=>{if(await onShare(shareRows,true))setSelected([]);}}>Share</button><button className="secondary compact" disabled={busy||!shareRows.length||shareRows.length!==ids.length||!shareRows.some(r=>r.shared)} onClick={async()=>{if(await onShare(shareRows,false))setSelected([]);}}>Revoke Sharing</button></>}{toolbarFilter&&<div className="toolbar-set-filter">{toolbarFilter}</div>}</div>}</div><Table stickyHeader serialNumbers className={scope==='admin'||scope==='monitor'?'admin-table':''} defaultSort={defaultSort} columns={columns} rows={rows} label="Proposals" footer={footer}/>{selectionEditor&&<button className="compact" disabled={busy||!Object.keys(selectionEditor.edits).length} onClick={selectionEditor.onSubmit}>Save Selections</button>}</div>;
}

export function Board({board:sourceBoard,scope='personal',filterPanel,initialCategory,selectionEditor,toolbarFilter,onCategoryChange,onShare,...props}){
  const [savedCategory,setCategory]=useViewState('board:'+scope+':category',scope==='personal'?'pending':'reviewed');
  const category=initialCategory||savedCategory;
  const [setFilter,setSetFilter]=useViewState('board:'+scope+':filters',{});
  const board=filterBoard(sourceBoard,setFilter.set);
  const [selectionStatus,setSelectionStatus]=useViewState('board:'+scope+':selection-status','');
  const categories=scope==='domain'?['reviewed','pending','ranked','selected','shared']:['reviewed','draft','pending','selected',...(onShare?['shared']:[])];
  const titles={reviewed:'Reviewed Proposals',draft:'Saved Draft Proposals',pending:'Pending Proposals',ranked:'Ranked Proposals',selected:'Selected Proposals',shared:'Shared Reviews'};
  const combined=['admin','domain'].includes(scope)?{...board,pending:[...(board.pending||[]),...(board.draft||[])]}:board;
  const visibleCategories=scope==='admin'?['reviewed','pending','selected']:scope==='monitor'?['reviewed','pending','selected']:categories;
  return <><Cards selected={category} onSelect={value=>{setCategory(value);onCategoryChange?.(value);}} items={visibleCategories.map(key=>({key,label:titles[key],count:(combined[key]||[]).length,total:key==='shared'?(sourceBoard.shared||[]).length:board.total,hint:key==='shared'?'Reviews shared by other LDCs in the same domain':['admin','monitor'].includes(scope)?'Count / Total Proposals':scope==='personal'?(key==='reviewed'?'Your submitted reviews':key==='draft'?'Your saved drafts':key==='selected'?'Your selected proposals':'Your unreviewed assignments'):'Proposals in this category / total'}))}/>{filterPanel}<section className="card"><ProposalTable title={titles[category]} onShare={['reviewed','ranked','selected'].includes(category)?onShare:undefined} sharedView={category==='shared'} toolbarFilter={<>{['admin','monitor'].includes(scope)&&category==='reviewed'&&<SelectionStatusFilter value={selectionStatus} onChange={setSelectionStatus} busy={props.busy}/>}{toolbarFilter||(!filterPanel?<SetFilter value={setFilter.set} onChange={set=>setSetFilter({set})} busy={props.busy}/>:undefined)}</>} selectionEditor={scope==='personal'&&['reviewed','selected'].includes(category)?selectionEditor:undefined} selectedLayout={category==='selected'} key={category} rows={(combined[category]||[]).filter(r=>!['admin','monitor'].includes(scope)||category!=='reviewed'||!selectionStatus||selectionStatus.split('|').includes(r.selected||'-'))} scope={category==='shared'?'domain':scope} showSelected={['domain','admin','monitor'].includes(scope)&&category==='reviewed'} showExperiments={scope==='domain'&&category==='selected'} showDate={category!=='pending'&&!(scope==='domain'&&category==='selected')} dateLabel={category==='draft'?'Updated on':'Submitted on'} defaultSort={scope==='domain'&&['reviewed','ranked'].includes(category)?{key:'rank',direction:1}:undefined} extra={scope==='domain'&&['reviewed','ranked'].includes(category)?[{key:'rank',label:'Rank',emptyFirst:true,render:r=>r.rank??'-'},{key:'justification',label:'Justification',sortable:false,render:r=><Justification name={r.name} value={r.justification} busy={props.busy}/>}]:[]} {...props}/></section></>;
}

export function AssistantWorkspace({app,onOpen,onView,busy}){
  const [category,setCategory]=useViewState('assistant:category','assigned'),[filters,setFilters]=useViewState('assistant:filters',{}),all=(app.assistantProposals||[]).filter(p=>matchesSet(p,filters.set));
  const groups={assigned:all.filter(p=>!p.sent&&!p.final&&!p.hasDraft),draft:all.filter(p=>!p.sent&&!p.final&&p.hasDraft),submitted:all.filter(p=>p.sent||p.final)};
  return <section id="dashboardPage"><div className="dashboard-intro"><h2 id="dashboardTitle">Assistant Reviewer Dashboard</h2><p className="muted">Save your work as a draft or submit it to the LDC. After handoff, your review is read-only. Final reviews appear under Submitted to LDC.</p></div><Cards selected={category} onSelect={setCategory} items={[['assigned','Assigned Proposals'],['draft','Draft Proposals'],['submitted','Submitted to LDC']].map(([key,label])=>({key,label,count:groups[key].length,total:all.length}))}/><Filters fields={['set']} values={filters} onChange={setFilters} busy={busy}/><section className="card"><Table label="Assistant proposals" rows={groups[category]} columns={[{key:'id',label:'Proposal ID'},{key:'name',label:'Proposal Name'},{key:'ldc',label:'Assigned LDC'},{key:'status',label:'Status'},{key:'actions',label:'Action',sortable:false,render:p=><div className="row-actions">{!p.sent&&!p.final&&<button className="view-action" disabled={busy} onClick={()=>onOpen(p.id)}>{p.hasDraft?'Resume Draft':'Start Review'}</button>}{p.sent&&<button className="view-action" disabled={busy} onClick={()=>onView(p.id,true)}>View Submitted Review</button>}{p.final&&<button className="view-action" disabled={busy} onClick={()=>onView(p.id)}>View Final Review</button>}</div>}]}/></section></section>;
}
export function AssistantInbox({rows,onOpen,onView,busy}){const [filters,setFilters]=useViewState('inbox:filters',{});return <section id="assistantPage" className="card"><div className="dashboard-intro"><h2>My Assistant Reviewers Dashboard</h2><p>Reviews submitted by your assistants arrive as your drafts. Check the answers, edit where needed, and submit the final review.</p></div><div className="review-download-toolbar"><div className="toolbar-set-filter"><SetFilter value={filters.set} onChange={set=>setFilters({set})} busy={busy}/></div></div><Table label="Assistant submissions" rows={(rows||[]).filter(p=>matchesSet(p,filters.set))} columns={[{key:'id',label:'Proposal ID'},{key:'name',label:'Proposal Name'},{key:'assistant',label:'Assistant Reviewer'},{key:'status',label:'Status'},{key:'actions',label:'Action',sortable:false,render:r=>r.ready?<button disabled={busy} className="view-action" onClick={()=>onOpen(r.id)}>Review Draft</button>:r.ownFinal?<button className="view-action" disabled={busy} onClick={()=>onView(r.id)}>View Review</button>:null}]}/></section>;}

export function Monitor({user,revision,onError,...props}){
  const [filters,setFilters]=useViewState('monitor:filters',{}),[category,setCategory]=useViewState('monitor:category','reviewed');const {data,loading}=useResource('getAdminData',[filters],revision,onError);
  const scopedOptions=user.role==='Admin'&&filters.domain?data?.filterOptions.byDomain?.[filters.domain]:null;
  const filterOptions={...data?.filterOptions,...scopedOptions};
  function changeFilters(next){
    if(user.role==='Admin'&&next.domain!==filters.domain){
      const available=next.domain?data?.filterOptions.byDomain?.[next.domain]:data?.filterOptions;
      next={...next};
      for(const [field,list] of [['institute','institutes'],['reviewer','reviewers']]){
        if(next[field]&&!available?.[list]?.some(option=>option.value===next[field]))next[field]='';
      }
    }
    setFilters(next);
  }
  return <section id="adminPage"><div className="dashboard-intro"><h2 id="adminTitle">{user.role==='PIC'?'PIC Dashboard':'Review Dashboard'}</h2><p className="muted">{user.role==='PIC'?'Select a card to view your institute’s proposals. Use the filters to narrow the results, or select View Review to read a submitted review.':'Select a card to view proposals, then use the filters to narrow the results. Select View Review to read a submitted review.'}</p></div>{loading?<p role="status">Loading dashboard…</p>:data&&<><Board toolbarFilter={<SetFilter value={filters.set} onChange={set=>setFilters({...filters,set})} busy={props.busy}/>} onCategoryChange={setCategory} filterPanel={<Filters id="adminFilterPanel" help={user.role==='PIC'?'Use Domain, Status and Set to narrow the proposals shown for your institute. Select Clear filters to restore the full list.':'Use one or more filters to narrow the results. Institute refers to the proposal’s institute. Filter by Reviewer, including the person who submitted the final review.'} count={`${data?.all.total||0} proposal(s) match the selected filters. Card totals use this filtered set.`} busy={props.busy} values={filters} onChange={changeFilters} options={{...filterOptions,statuses:[{value:'reviewed',label:'Reviewed'},{value:'pending',label:'Pending'}]}} fields={user.role==='PIC'?['domain','status']:['domain','institute','reviewer']}/>} initialCategory={filters.status||category} key={JSON.stringify(filters)} board={data.all} scope={user.role==='PIC'?'monitor':'admin'} {...props}/><section className="card proposal-region"><div className="proposal-sticky-tools"><h2>Domain Progress</h2></div><Table label="Domain progress" footer={<tr><th scope="row">Total</th><td>{data.domains.reduce((sum,r)=>sum+r.total,0)}</td><td>{data.domains.reduce((sum,r)=>sum+r.reviewed.length,0)}</td><td>{data.domains.reduce((sum,r)=>sum+r.pending.length+r.draft.length,0)}</td></tr>} rows={data.domains} columns={[{key:'name',label:'Domain'},{key:'total',label:'Total'},{key:'reviewed',label:'Reviewed',sort:r=>r.reviewed.length,render:r=>r.reviewed.length},{key:'pending',label:'Pending',sort:r=>r.pending.length+r.draft.length,render:r=>r.pending.length+r.draft.length}]}/></section>{user.role==='PIC'&&<><ReviewerProgress rows={data.reviewers}/></>}</>}</section>;
}

export function Directory({kind,revision,onError,busy}){
  const [filters,setFilters]=useViewState('directory:'+kind+':filters',{}),users=kind==='users';
  const {data,loading}=useResource(users?'getAdminUsers':'getAdminProposals',[filters],revision,onError);
  const fields=users?['domain','institute','role','status']:['domain','institute','status','set'];
  const columns=users?[{key:'name',label:'User Name (Email ID)',render:r=>`${r.name} (${r.email})`},{key:'institute',label:'Institute'},{key:'status',label:'Status'},{key:'roles',label:'Roles',render:r=>r.roles.join(', ')},{key:'domain',label:'Domain'}]:[{key:'id',label:'Proposal ID'},{key:'name',label:'Proposal Name'},{key:'institute',label:'Institute'},{key:'domain',label:'Domain'},{key:'status',label:'Status',render:r=>({reviewed:'Reviewed',pending:'Pending'})[r.status]||r.status},{key:'link',label:'Proposal Document',sortable:false,render:r=><Link href={r.link}>View Proposal</Link>}];
  return <section id={users?'usersPage':'proposalDashboardPage'}><h2>{users?'User Dashboard':'Proposal Dashboard'}</h2><Filters busy={busy} values={filters} onChange={setFilters} fields={fields} options={{...data?.filterOptions,statuses:users?['Active','Inactive']:[{value:'pending',label:'Pending'},{value:'reviewed',label:'Reviewed'}]}}/>{loading?<p role="status">Loading directory…</p>:data&&<section className="card proposal-region"><div className="proposal-sticky-tools"><h2>{users?'Users & roles':'Proposals'}</h2></div><Table serialNumbers className="admin-table" label={users?'Users & roles':'Proposal directory'} columns={columns} rows={data.rows}/></section>}</section>;
}

export function SelectionDashboard({user,revision,onError,selectionEditor,sharedRows=[],onShare,...props}){
 const [set,setSet]=useViewState('selection:set','');
 const monitor=user.role==='Admin';
 const {data,loading}=useResource(monitor?'getAdminData':'getInitialData',monitor?[{}]:[],revision,onError);
 const rows=(monitor?data?.all.selected:data?.personal.reviewed)||[];
 return <section id="selectionPage"><div className="dashboard-intro"><h2>My Selection Dashboard</h2><p className="muted">{monitor?'Saved Yes selections across all proposals.':'All your reviewed proposals. Update Selected and Remarks, then click Save Selections.'}</p></div>{loading?<p role="status">Loading selections…</p>:data&&<SharedReviewPanel ownSharedRows={rows.filter(r=>r.shared&&r.canShare)} onShare={onShare} rows={sharedRows} ownCount={rows.length} {...props}><section className="card"><ProposalTable onShare={onShare} rows={rows.filter(r=>matchesSet(r,set))} scope={monitor?'admin':'personal'} selectedLayout hideSubmitted selectionEditor={monitor?undefined:selectionEditor} toolbarFilter={<SetFilter value={set} onChange={setSet} busy={props.busy}/>} {...props}/></section></SharedReviewPanel>}</section>;
}

export function SharedReviewPanel({rows=[],ownCount,children,ownSharedRows,onShare,...props}){
 const [category,setCategory]=useViewState('shared:category','own'),[set,setSet]=useViewState('shared:set','');
 const visible=rows.filter(r=>matchesSet(r,set));
 const ownShared=ownSharedRows?.filter(r=>matchesSet(r,set));
 return <><Cards selected={category} onSelect={setCategory} items={[{key:'own',label:'Reviewed Proposals',count:ownCount,total:ownCount,hint:'Count / Total Proposals',color:'mint'},...(ownSharedRows?[{key:'sharedByMe',label:'Shared By Me',count:ownShared.length,total:ownSharedRows.length,hint:'Your reviews shared with other LDCs',color:'peach'}]:[]),{key:'shared',label:ownSharedRows?'Shared with Me':'Shared Reviews',count:visible.length,total:rows.length,hint:'Reviews shared by other LDCs in the same domain',color:'peach'}]}/><div hidden={category!=='own'}>{children}</div>{category==='sharedByMe'&&ownSharedRows&&<section className="card"><ProposalTable title="Shared By Me" rows={ownShared} onShare={onShare} showSelected toolbarFilter={<SetFilter value={set} onChange={setSet} busy={props.busy}/>} {...props}/></section>}{category==='shared'&&<section className="card"><ProposalTable title={ownSharedRows?'Shared with Me':'Shared Reviews'} rows={visible} scope="domain" sharedView toolbarFilter={<SetFilter value={set} onChange={setSet} busy={props.busy}/>} {...props}/></section>}</>;
}

function ReviewerProgress({rows,extended=false}){
 const counts=[['assigned','Assigned'],['open',extended?'Pending':'Open'],['reviewed',extended?'Reviewed':'Submitted'],...(extended?[['ranked','Ranked'],['selected','Selected'],['notSelected','Not Selected'],['onHold','On Hold']]:[]),['selectionPending','Selection Pending']];
 return <section className="card proposal-region"><div className="proposal-sticky-tools"><h2>Reviewer Progress</h2></div><Table className="reviewer-progress" label="Reviewer progress" defaultSort={{key:'name',direction:1}} rows={rows} getKey={r=>r.name+':'+r.domain} columns={[{key:'name',label:'Reviewer'},{key:'domain',label:'Domain'},...counts.map(([key,label])=>({key,label}))]} footer={<tr><th scope="row" colSpan={2}>Total</th>{counts.map(([key])=><td key={key}>{rows.reduce((sum,r)=>sum+(r[key]||0),0)}</td>)}</tr>}/></section>;
}
export function ReviewerDashboard({revision,onError,busy}){
 const [filters,setFilters]=useViewState('reviewers:filters',{});
 const {data,loading}=useResource('getAdminData',[filters],revision,onError);
 return <section id="reviewerDashboardPage"><div className="dashboard-intro"><h2>Reviewer Dashboard</h2><p className="muted">Monitor reviewer workloads, valid saved ranks and proposals selected Yes. Counts follow the filters below.</p></div><Filters fields={['domain','institute','reviewer','set']} values={filters} onChange={setFilters} options={data?.filterOptions} busy={busy}/>{loading?<p role="status">Loading reviewer progress…</p>:data&&<ReviewerProgress rows={data.reviewers} extended/>}</section>;
}
