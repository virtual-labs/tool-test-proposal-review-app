import React from 'react';
import {Filters,Table} from './Common.jsx';
import {useViewState} from '../view-state.js';
import {useResource} from '../hooks.js';

export function PicSummaryDashboard({revision,onError,busy}){
 const [filters,setFilters]=useViewState('pic-summary:filters',{});
 const {data,loading}=useResource('getAdminData',[filters],revision,onError);
 return <section id="picSummaryPage"><div className="dashboard-intro"><h2>Summary Dashboard</h2><p className="muted">Proposal and experiment totals for your institute, grouped by selection status and domain.</p></div><Filters fields={['domain','set']} values={filters} onChange={setFilters} options={data?.filterOptions||{}} busy={busy} help="Use Domain and Set to filter both summary tables."/>{loading?<p role="status">Loading summary…</p>:data&&<PicSummary summary={data.picSummary}/>}</section>;
}

export function PicSummary({summary}){
 const columns=[{key:'status',label:'Status',sortable:false},{key:'proposals',label:'Proposals',sortable:false},{key:'experiments',label:'Experiments',sortable:false,render:row=><>{row.experiments}{row.missingExperiments>0&&<span className="muted small"> (incomplete: {row.missingExperiments} proposal(s) missing a valid count)</span>}</>}];
 return <>
  <section className="card proposal-region pic-summary"><div className="proposal-sticky-tools"><h2>Institute Summary</h2></div><p className="muted small">Submitted counts all institute proposals, including those awaiting review. Selection Pending counts proposals without a recorded Yes, No or On Hold decision. Both summaries follow the Domain and Set filters on this page.</p><Table rowClassName={row=>"summary-status summary-status--"+row.status.toLowerCase().replaceAll(" ","-")} label="Institute Summary" rows={summary.institute} getKey={row=>row.status} columns={columns}/></section>
  <section className="card proposal-region pic-summary"><div className="proposal-sticky-tools"><h2>Domain-wise Summary</h2></div><Table rowClassName={row=>"summary-status summary-status--"+row.status.toLowerCase().replaceAll(" ","-")} label="PIC Domain-wise Summary" rows={summary.domains} getKey={row=>JSON.stringify([row.domain,row.status])} columns={[{key:'domain',label:'Domain',sortable:false,render:row=>row.status==='Submitted'?row.domain:<span className="sr-only">{row.domain}</span>},...columns]}/></section>
 </>;
}
