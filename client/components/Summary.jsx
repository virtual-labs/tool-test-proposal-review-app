import {useViewState} from '../view-state.js';
import React from 'react';
import {SetFilter,Table} from './Common.jsx';
import {useResource} from '../hooks.js';

function TotalRow({rows,columns,labelColumns=2}){
  const total=rows.reduce((sum,row)=>{
    for(const key of ['labs','experiments','missingExperiments','reviewed','pending','selectedLabs','selectedExperiments','missingSelectedExperiments','onHoldLabs','onHoldExperiments','missingOnHoldExperiments','notSelectedLabs','notSelectedExperiments','missingNotSelectedExperiments','selectionPendingLabs','selectionPendingExperiments','missingSelectionPendingExperiments'])sum[key]+=row[key]||0;
    return sum;
  },{labs:0,experiments:0,missingExperiments:0,reviewed:0,pending:0,selectedLabs:0,selectedExperiments:0,missingSelectedExperiments:0,onHoldLabs:0,onHoldExperiments:0,missingOnHoldExperiments:0,notSelectedLabs:0,notSelectedExperiments:0,missingNotSelectedExperiments:0,selectionPendingLabs:0,selectionPendingExperiments:0,missingSelectionPendingExperiments:0});
  return <tr><th scope="row" colSpan={labelColumns}>Total</th>{columns.map(c=><td key={c.key} className={c.className}><strong className={c.className?'summary-value':undefined}>{c.render?c.render(total):total[c.key]}</strong></td>)}</tr>;
}

function SummaryTable({tableKey,title,label,revision,onError,busy}){
  const [filters,setFilters]=useViewState('summary:'+tableKey+':filters',{});
  const {data,loading}=useResource('getSummaryData',[filters],revision,onError);
  const columns=[{key:'labs',label:'Proposals'},{key:'experiments',label:'Experiments',render:r=><>{r.experiments}{r.missingExperiments>0&&<span className="muted small"> (incomplete: {r.missingExperiments} lab(s) missing a valid count)</span>}</>},{key:'reviewed',label:'Reviewed Proposals'},{key:'pending',label:'Pending Proposals'},{key:'selectedLabs',label:'Selected Proposals'},{key:'selectedExperiments',label:'Selected Experiments',render:r=><>{r.selectedExperiments}{r.missingSelectedExperiments>0&&<span className="muted small"> (incomplete: {r.missingSelectedExperiments} selected lab(s) missing a valid count)</span>}</>}];
  for(const [prefix,label,missing] of [['onHold','On Hold','missingOnHoldExperiments'],['notSelected','Not Selected','missingNotSelectedExperiments']])columns.push({key:prefix+'Labs',label:label+' Proposals'},{key:prefix+'Experiments',label:label+' Experiments',render:r=><>{r[prefix+'Experiments']}{r[missing]>0&&<span className="muted small"> (incomplete: {r[missing]} lab(s) missing a valid count)</span>}</>});
  const headerColumns=columns.map(column=>{const words=column.label.split(' '),metric=words.pop();return {...column,header:<span className="summary-header-label">{words.length>0&&<span>{words.join(' ')}</span>}<span>{metric}</span></span>};});
  return <section className="card proposal-region"><div className="proposal-sticky-tools"><div className="summary-table-heading"><h2>{title}</h2><SetFilter value={filters.set} onChange={set=>setFilters({set})} busy={busy}/></div></div>{loading?<p role="status">Loading summary…</p>:data&&<Table serialNumbers label={title} rows={data[tableKey]} footer={<TotalRow rows={data[tableKey]} columns={columns}/>} columns={[{key:'name',label},...headerColumns]}/>}</section>;
}

export function LdcSummary({user,revision,onError,busy}){
  const [filters,setFilters]=useViewState('ldc-summary:filters',{});
  const {data,loading}=useResource('getSummaryData',[filters],revision,onError);
  const domain=data?.domains.find(row=>row.name.trim().toLowerCase()===user.domain.trim().toLowerCase());
  const rows=domain?[['Submitted','labs','experiments','missingExperiments'],['Selected','selectedLabs','selectedExperiments','missingSelectedExperiments'],['On Hold','onHoldLabs','onHoldExperiments','missingOnHoldExperiments'],['Not Selected','notSelectedLabs','notSelectedExperiments','missingNotSelectedExperiments'],['Selection Pending','selectionPendingLabs','selectionPendingExperiments','missingSelectionPendingExperiments']].map(([status,proposals,experiments,missing])=>({status,domain:domain.name,proposals:domain[proposals],experiments:domain[experiments],missingExperiments:domain[missing]})):[];
  return <section id="ldcSummaryPage"><div className="dashboard-intro"><h2>Summary Dashboard</h2><p className="muted">Proposal and experiment totals for your domain. Submitted includes all proposals; Selection Pending includes proposals without a saved decision.</p></div><section className="card proposal-region pic-summary"><div className="proposal-sticky-tools summary-table-heading"><h2>Domain-wise Summary</h2><SetFilter value={filters.set} onChange={set=>setFilters({set})} busy={busy}/></div>{loading?<p role="status">Loading summary…</p>:data&&<Table rowClassName={row=>"summary-status summary-status--"+row.status.toLowerCase().replaceAll(" ","-")} label="Domain-wise Summary" rows={rows} getKey={row=>row.status} columns={[{key:'domain',label:'Domain',sortable:false,render:row=>row.status==='Submitted'?row.domain:<span className="sr-only">{row.domain}</span>},{key:'status',label:'Status',sortable:false},{key:'proposals',label:'Proposals',sortable:false},{key:'experiments',label:'Experiments',sortable:false,render:row=><>{row.experiments}{row.missingExperiments>0&&<span className="muted small"> (incomplete: {row.missingExperiments} proposal(s) missing a valid count)</span>}</>}]}/>}</section></section>;
}

export function Summary(props){
  return <section id="summaryPage"><div className="dashboard-intro"><h2>Summary Dashboard</h2><p className="muted">Portal-wide proposal totals by domain and institute. Each Proposal ID counts as one lab. Pending includes saved drafts.</p></div>{[['domains','Domain-wise Summary','Domain'],['institutes','Institute-wise Summary','Institute']].map(([key,title,label])=><SummaryTable key={key} tableKey={key} title={title} label={label} {...props}/>)}</section>;
}


export function AdminSummary({group,...props}){
 const title=(group==='domains'?'Domain':'Institute')+' Summary';
 return <section className="admin-summary" id={group==='domains'?'domainSummaryPage':'instituteSummaryPage'}><div className="dashboard-intro"><h2>{title}</h2><p className="muted">Portal-wide totals. Selected counts Yes, Not Selected counts No, and On Hold counts On Hold. Selection Pending counts proposals without a recorded decision. Each table has an independent Set filter.</p></div>{['Proposals','Experiments'].map(unit=><AdminSummaryTable key={group+unit} group={group} unit={unit} {...props}/>)}</section>;
}

function AdminSummaryTable({group,unit,revision,onError,busy}){
 const label=group==='domains'?'Domain':'Institute',title=label+' Summary';
 const [filters,setFilters]=useViewState('admin-summary:'+group+':'+unit+':filters',{});
 const {data,loading}=useResource('getSummaryData',[filters],revision,onError);
 const rows=data?.[group]||[];
      const experiments=unit==='Experiments';
      const columns=[
        {key:experiments?'experiments':'labs',label:'Total '+unit,missing:'missingExperiments'},
        {key:experiments?'selectedExperiments':'selectedLabs',label:'Selected',missing:'missingSelectedExperiments'},
        {key:experiments?'notSelectedExperiments':'notSelectedLabs',label:'Not Selected',missing:'missingNotSelectedExperiments'},
        {key:experiments?'onHoldExperiments':'onHoldLabs',label:'On Hold',missing:'missingOnHoldExperiments'},
        {key:experiments?'selectionPendingExperiments':'selectionPendingLabs',label:'Selection Pending',missing:'missingSelectionPendingExperiments'}
      ].map((column,index)=>({...column,className:'summary-status summary-status--'+['submitted','selected','not-selected','on-hold','selection-pending'][index],render:row=><>{row[column.key]}{experiments&&row[column.missing]>0&&<span className="muted small"> (incomplete: {row[column.missing]} proposal(s) missing a valid count)</span>}</>}));

 return <section className="card proposal-region"><div className="proposal-sticky-tools summary-table-heading"><h3>{unit}</h3><SetFilter title={`${unit} table`} value={filters.set} onChange={set=>setFilters({set})} busy={busy}/></div>{loading?<p role="status">Loading summary…</p>:data&&<Table label={title+' — '+unit} rows={rows} columns={[{key:'name',label},...columns]} footer={<TotalRow rows={rows} columns={columns} labelColumns={1}/>}/>}</section>;
}
